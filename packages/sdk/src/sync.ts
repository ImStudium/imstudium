import { readFile, realpath, rename, utimes, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { StudIpClient } from "./client.js";
import { CoursesResource } from "./resources/courses.js";
import { FilesResource } from "./resources/files.js";
import { ScheduleResource } from "./resources/courses.js";
import { paths, ensureDir, slugify } from "./config.js";
import { semesterFolderSlug } from "./workspace-path.js";
import type { SyncReport, SyncState, SyncStateEntry } from "./types.js";

export type SyncPart = "calendar" | "wiki" | "news" | "forum" | "courseware" | "tasks";

/** File kinds a sync can leave on Stud.IP (`sync --skip video,audio`, `config set skip video`). */
export type SkipKind = "video" | "audio";
export const SKIP_KINDS: readonly SkipKind[] = ["video", "audio"];

const KIND_EXTENSIONS: Record<SkipKind, readonly string[]> = {
  video: ["mp4", "m4v", "mov", "mkv", "webm", "avi", "wmv", "flv", "mpg", "mpeg", "m2ts", "mts", "3gp", "ogv"],
  audio: ["mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "wma", "aiff", "aif"],
};

/** "video" or "audio" by MIME type first, then by extension; null for everything else. */
export function fileMediaKind(name: string, mimeType?: unknown): SkipKind | null {
  if (typeof mimeType === "string") {
    if (mimeType.startsWith("video/")) return "video";
    if (mimeType.startsWith("audio/")) return "audio";
  }
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (!ext) return null;
  for (const kind of SKIP_KINDS) if (KIND_EXTENSIONS[kind].includes(ext)) return kind;
  return null;
}

/**
 * `video,audio`, `media` (both) or `none` → kinds; an unknown word is null so the
 * caller can say which one. Empty input means nothing is skipped.
 */
export function parseSkipKinds(input: string | readonly string[] | undefined): { kinds: SkipKind[]; unknown: string[] } {
  const words = (Array.isArray(input) ? input : String(input ?? "").split(","))
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
  const kinds = new Set<SkipKind>();
  const unknown: string[] = [];
  for (const w of words) {
    if (w === "none") continue;
    if (w === "media") SKIP_KINDS.forEach((k) => kinds.add(k));
    else if ((SKIP_KINDS as readonly string[]).includes(w)) kinds.add(w as SkipKind);
    else unknown.push(w);
  }
  return { kinds: SKIP_KINDS.filter((k) => kinds.has(k)), unknown };
}

export interface SyncOptions {
  outputDir: string;
  layout?: "flat" | "tree";
  dryRun?: boolean;
  concurrency?: number;
  /** calendar → calendar.ics. Course content (news, forum, wiki, courseware, tasks) runs in the CLI pipeline. */
  include?: SyncPart[];
  courseFilter?: (course: { id: string; title: string }) => boolean;
  /** Stud.IP semester id — default: calendar current semester. */
  semesterId?: string;
  /** Folder label override (default: semester title slug, e.g. SS2026). */
  semesterLabel?: string;
  /** Sync every enrollment across all semesters. */
  allSemesters?: boolean;
  /**
   * Relative folder per course (e.g. "WS2026-27" or "archive/SS2026").
   * Default: the resolved semester's slug for every course.
   */
  folderForCourse?: (course: { id: string; title: string; startSemesterId?: string }) => string;
  /** Leave these kinds on Stud.IP: not downloaded, counted as `excluded`. Copies already on disk stay. */
  skip?: readonly SkipKind[];
}

export class SyncEngine {
  private courses: CoursesResource;
  private files: FilesResource;
  private schedule: ScheduleResource;

  constructor(client: StudIpClient) {
    this.courses = new CoursesResource(client);
    this.files = new FilesResource(client);
    this.schedule = new ScheduleResource(client);
  }

  async loadState(): Promise<SyncState> {
    try {
      const raw = await readFile(paths.syncStateFile, "utf-8");
      return JSON.parse(raw) as SyncState;
    } catch {
      return { version: 1, entries: {} };
    }
  }

  async saveState(state: SyncState): Promise<void> {
    const dataDir = paths.syncStateFile.replace(/\/sync-state\.json$/, "");
    await ensureDir(dataDir);
    await writeFile(paths.syncStateFile, JSON.stringify(state, null, 2));
  }

  async sync(options: SyncOptions): Promise<SyncReport> {
    const report: SyncReport = {
      downloaded: 0,
      skipped: 0,
      failed: 0,
      bytes: 0,
      excluded: 0,
      excludedBytes: 0,
      errors: [],
      files: [],
    };
    const skip = new Set(options.skip ?? []);

    const state = await this.loadState();
    const me = await this.courses.getMe();
    const semesterCtx = await this.courses.resolveSemesterContext({
      semesterId: options.semesterId,
      semesterLabel: options.semesterLabel,
      allSemesters: options.allSemesters,
    });
    const allCourses = await this.courses.listMine(me.id, {
      semesterId: options.semesterId ?? semesterCtx?.semester.id,
      allSemesters: options.allSemesters,
    });
    const semesterFolder = semesterFolderSlug(semesterCtx, options.allSemesters);
    const layout = options.layout ?? "flat";
    const concurrency = options.concurrency ?? 4;

    const filtered = allCourses.filter((c) => {
      if (!options.courseFilter) return true;
      const title = c.attributes?.title || c.id;
      return options.courseFilter({ id: c.id, title });
    });

    if (options.include?.includes("calendar")) {
      try {
        const ics = await this.schedule.exportCalendarIcs(me.id);
        const dest = join(options.outputDir, "calendar.ics");
        if (!options.dryRun) {
          await ensureDir(options.outputDir);
          await writeFile(dest, ics);
        }
      } catch (e) {
        report.errors.push({
          fileRefId: "calendar",
          message: e instanceof Error ? e.message : String(e),
        });
      }
    }

    for (const course of filtered) {
      const title = course.attributes?.title || course.id;
      const courseSlug = slugify(title);
      const startRel = course.relationships?.["start-semester"]?.data;
      const folder = options.folderForCourse
        ? options.folderForCourse({
            id: course.id,
            title,
            startSemesterId: startRel && !Array.isArray(startRel) ? startRel.id : undefined,
          })
        : semesterFolder;
      const courseDir = join(options.outputDir, folder, courseSlug);
      // Folder names come from the instance (semester titles): never outside the workspace.
      if (!isInside(options.outputDir, courseDir)) {
        (report.courseErrors ??= []).push({ courseId: course.id, courseTitle: title, message: `folder "${folder}" would land outside the workspace; skipped` });
        continue;
      }

      let fileRefs: Awaited<ReturnType<FilesResource["listAllFileRefs"]>>;
      let folderPaths = new Map<string, string>();
      try {
        fileRefs = await this.files.listAllFileRefs(course.id);
        if (layout === "tree") {
          folderPaths = this.files.folderPathMap(await this.files.listAllFolders(course.id));
        }
      } catch (e) {
        // One locked or broken course must not stop the other twenty.
        (report.courseErrors ??= []).push({
          courseId: course.id,
          courseTitle: title,
          message: e instanceof Error ? e.message : String(e),
        });
        continue;
      }

      const tasks = fileRefs.map((fr) => async () => {
        const name = fr.attributes?.name || fr.id;
        const parentRel = fr.relationships?.parent?.data;
        const parentId =
          parentRel && !Array.isArray(parentRel) ? parentRel.id : null;
        const subPath =
          layout === "tree" && parentId && folderPaths.has(parentId)
            ? join("files", folderPaths.get(parentId)!)
            : "files";
        const destPath = join(courseDir, subPath, sanitizeFilename(name));

        const chdate = fr.attributes?.chdate;
        const existing = state.entries[fr.id];
        const meta = { courseId: course.id, courseTitle: title, name };
        const kind = skip.size ? fileMediaKind(name, fr.attributes?.["mime-type"]) : null;
        if (kind && skip.has(kind)) {
          report.excluded = (report.excluded ?? 0) + 1;
          report.excludedBytes = (report.excludedBytes ?? 0) + (Number(fr.attributes?.filesize) || 0);
          report.files.push({ fileRefId: fr.id, path: destPath, action: "exclude", ...meta });
          return;
        }
        // Names come from whoever may create folders in the course: a path
        // outside the course folder is never written, whatever the name.
        if (!isInside(courseDir, destPath)) {
          report.failed++;
          report.errors.push({ fileRefId: fr.id, message: `"${name}" would land outside the course folder; skipped` });
          report.files.push({ fileRefId: fr.id, path: destPath, action: "fail", ...meta });
          return;
        }
        if (existing && existing.chdate === chdate && (await samePath(existing.localPath, destPath))) {
          // Same file, maybe reached through a symlinked workspace path: record the path in use now.
          if (existing.localPath !== destPath && !options.dryRun) state.entries[fr.id] = { ...existing, localPath: destPath };
          report.skipped++;
          report.files.push({ fileRefId: fr.id, path: destPath, action: "skip", ...meta });
          return;
        }
        // Same version, new place (layout change or rollover): move instead of re-download.
        if (existing && existing.chdate === chdate && existing.localPath !== destPath && !options.dryRun) {
          try {
            await ensureDir(dirname(destPath));
            await rename(existing.localPath, destPath);
            state.entries[fr.id] = { ...existing, localPath: destPath };
            report.skipped++;
            report.files.push({ fileRefId: fr.id, path: destPath, action: "skip", ...meta });
            return;
          } catch {
            // old copy gone — download below
          }
        }
        const change = existing ? ("updated" as const) : ("new" as const);

        if (options.dryRun) {
          report.files.push({ fileRefId: fr.id, path: destPath, action: "download", change, ...meta });
          report.downloaded++;
          return;
        }

        try {
          const bytes = await this.files.downloadFileRef(fr.id, destPath);
          await stampChangeDate(destPath, chdate);
          const entry: SyncStateEntry = {
            fileRefId: fr.id,
            chdate,
            localPath: destPath,
            downloadedAt: new Date().toISOString(),
          };
          state.entries[fr.id] = entry;
          report.downloaded++;
          report.bytes += bytes;
          report.files.push({ fileRefId: fr.id, path: destPath, action: "download", change, ...meta });
        } catch (e) {
          report.failed++;
          const msg = friendlyDownloadError(e instanceof Error ? e.message : String(e), fr.attributes?.["mime-type"]);
          report.errors.push({ fileRefId: fr.id, message: msg });
          report.files.push({ fileRefId: fr.id, path: destPath, action: "fail", ...meta });
        }
      });

      await runPool(tasks, concurrency);
    }

    if (!options.dryRun) await this.saveState(state);
    return report;
  }
}

/**
 * Give a downloaded file Stud.IP's change date as its modification time, so
 * Finder, `ls -t` and file managers sort by when the lecturer uploaded it, not
 * when sync ran. A missing, unparsable or future date leaves the file as is.
 * Only fresh downloads are stamped: an existing copy keeps its time, which
 * extraction uses to recognise files it has read.
 */
export async function stampChangeDate(path: string, chdate: string | undefined): Promise<void> {
  const ms = chdate ? Date.parse(chdate) : NaN;
  if (!Number.isFinite(ms) || ms > Date.now() + 60_000) return;
  try {
    await utimes(path, new Date(), new Date(ms));
  } catch {
    // a date is a nicety; the download stands
  }
}

/** A local file name from a Stud.IP name; "." and ".." (or only dots) are never a path. */
export function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim();
  if (!cleaned) return "file";
  return /^\.+$/.test(cleaned) ? "_" : cleaned;
}

/** True when `path` lies inside `dir` (not `dir` itself, not beside it). */
export function isInside(dir: string, path: string): boolean {
  const rel = relative(resolve(dir), resolve(path));
  return !!rel && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

async function runPool(tasks: Array<() => Promise<void>>, concurrency: number): Promise<void> {
  const queue = [...tasks];
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const task = queue.shift();
      if (task) await task();
    }
  });
  await Promise.all(workers);
}

/**
 * Two paths to one file — e.g. a workspace reached through a symlink
 * (`echo/domains/studium → ~/Studium`). Plain string compare first; realpath
 * only when they differ and both exist.
 */
export async function samePath(a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  try {
    const [ra, rb] = await Promise.all([realpath(a), realpath(b)]);
    return ra === rb;
  } catch {
    return false;
  }
}

/**
 * Stud.IP sometimes answers a file download with a bare PHP location
 * (`…/FileRefsContentShow.php(83)`) — typically a link entry or a broken upload.
 * Say that instead of leaking the server's paths.
 */
export function friendlyDownloadError(message: string, mimeType?: unknown): string {
  if (!/\.php\(\d+\)/.test(message) && !/^\/var\//.test(message)) return message;
  const kind = mimeType === "0" || mimeType === 0 ? "probably an external link or a broken upload" : "a server-side error";
  return `Stud.IP can't deliver this file through its API (${kind}) — open it in Stud.IP`;
}
