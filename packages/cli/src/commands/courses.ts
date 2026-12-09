import { existsSync } from "node:fs";
import type { Command } from "commander";
import { formatFileTree, ImstudiumError, parseCourseId, type EnrolmentResult } from "@imstudium/sdk";
import type { CoursesJoinOutput } from "@imstudium/contract";
import { act, getSdk, note, output } from "../runtime.js";
import { meId } from "../me.js";
import { resetCourseCache } from "../course-arg.js";
import { resolveCourse } from "../course-arg.js";
import { parseLimit } from "../kit/args.js";
import { table } from "../kit/format.js";
import { semesterSyncOptions } from "./workspace.js";

/**
 * Where `files download` writes without -o: the file's Stud.IP name as one
 * name in the current folder. Whoever uploaded the file chose that name, so
 * separators become "_" and "." or ".." is never a path.
 */
export function downloadName(name: string | undefined, fallback: string): string {
  const cleaned = (name ?? "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim();
  if (!cleaned) return fallback;
  // A leading dot would make a hidden file (.zshrc, .npmrc) that shells and tools load.
  return /^\.+$/.test(cleaned) ? "_" : cleaned.replace(/^\.+/, "_");
}

export function registerCourses(program: Command): void {
  const courses = program.command("courses").description("Your enrolled courses (live from Stud.IP)");

  courses
    .command("list")
    .description("List my courses (current semester by default)")
    .option("--semester <name>", "Semester title or slug (default: calendar current)")
    .option("--all-semesters", "List every enrollment")
    .action(
      act(async (opts: { semester?: string; allSemesters?: boolean }) => {
        const sdk = await getSdk();
        const me = await sdk.courses.getMe();
        const semOpts = semesterSyncOptions(sdk, opts);
        const ctx = await sdk.courses.resolveSemesterContext(semOpts);
        const list = await sdk.courses.listMine(me.id, {
          semesterId: "semesterId" in semOpts ? semOpts.semesterId : ctx?.semester.id,
          allSemesters: opts.allSemesters,
        });
        const rows = list.map((c) => ({
          id: c.id,
          title: c.attributes?.title,
          type: c.attributes?.["course-type"],
          number: c.attributes?.["course-number"],
        }));
        output(
          { courses: rows, semester: ctx ? { id: ctx.semester.id, title: ctx.title, slug: ctx.slug } : undefined, count: list.length },
          [
            ctx ? `${list.length} courses in ${ctx.title}` : `${list.length} courses (all semesters)`,
            "",
            ...table(rows.map((r) => [String(r.number ?? ""), String(r.title ?? ""), r.id]), { indent: "  ", maxWidths: [12, 60] }),
          ].join("\n"),
        );
      }),
    );

  courses
    .command("show <course>")
    .description("One course in detail (title fragment, shortcut, slug or id)")
    .action(
      act(async (query: string) => {
        const sdk = await getSdk();
        const ref = await resolveCourse(sdk, query);
        const full = await sdk.courses.get(ref.id);
        const fileCount = (await sdk.files.listAllFileRefs(ref.id)).length;
        const a = (full.attributes ?? {}) as Record<string, unknown>;
        output(
          { course: full, fileCount },
          [
            String(a.title ?? ref.title),
            ...table(
              [
                ["Number", String(a["course-number"] ?? "—")],
                ["Type", String(a["course-type"] ?? "—")],
                ["Files", String(fileCount)],
                ["Folder", ref.dir ?? "not in the workspace (imstudium sync)"],
                ["Id", ref.id],
              ],
              { indent: "  " },
            ),
          ].join("\n"),
        );
      }),
    );

  courses
    .command("join <courses...>")
    .description("Join courses on Stud.IP (needs --write) — ids or course links from imstudium catalog search")
    .option("--write", "Actually join; without it nothing changes and you see what would happen")
    .option("--binding", "Also confirm binding sign-ups (verbindliche Anmeldung)")
    .action(
      act(async (inputs: string[], opts: { write?: boolean; binding?: boolean }) => {
        const ids = inputs.map((raw) => {
          const id = parseCourseId(raw);
          if (!id) throw new ImstudiumError(`Not a Stud.IP course id or course link: ${raw}`, "BAD_ARGS", undefined, "Ids come from imstudium catalog search; a course URL with sem_id=… or cid=… works too");
          return id;
        });
        const sdk = await getSdk();
        const userId = await meId(sdk);
        const results: EnrolmentResult[] = [];
        // One course at a time: each join is its own confirmed request, and Stud.IP mails a notice per course.
        for (const id of [...new Set(ids)]) {
          const r = opts.write
            ? await sdk.enrolment.join(id, userId, { binding: opts.binding })
            : { ...(await sdk.enrolment.check(id, userId)), joined: false };
          results.push(r);
          note(`${joinVerb(r, !!opts.write, !!opts.binding)}  ${r.title ?? r.courseId}`);
        }
        if (opts.write && results.some((r) => r.joined)) resetCourseCache();
        const joined = results.filter((r) => r.joined).length;
        const payload: CoursesJoinOutput = { write: !!opts.write, joined, results };
        const open = results.filter((r) => r.state === "open" || (r.state === "binding" && opts.binding)).length;
        output(
          payload,
          [
            ...results.map((r) => `  ${joinVerb(r, !!opts.write, !!opts.binding).padEnd(16)} ${r.title ?? r.courseId}${r.message ? `\n                 ${r.message.slice(0, 160)}` : ""}`),
            "",
            opts.write
              ? `Joined ${joined} of ${results.length}. Next: imstudium semester start (new semester) or imstudium sync`
              : `Nothing changed. ${open} can be joined: add --write${results.some((r) => r.state === "binding") && !opts.binding ? " (binding sign-ups also need --binding)" : ""}`,
          ].join("\n"),
        );
      }),
    );

  const files = program.command("files").description("Course files: folder tree and single downloads");

  files
    .command("tree <course>")
    .description("Folder/file tree of a course with sizes and change dates")
    .option("--depth <n>", "Only show folders down to this depth")
    .action(
      act(async (courseName: string, opts: { depth?: string }) => {
        const sdk = await getSdk();
        const course = await resolveCourse(sdk, courseName);
        const tree = await sdk.files.buildFolderTree(course.id);
        const count = tree.reduce((n, r) => n + (r.fileCount ?? 0), 0);
        const bytes = tree.reduce((n, r) => n + r.size, 0);
        const lines = formatFileTree(tree, { rootLabel: course.title, maxDepth: opts.depth === undefined ? undefined : parseLimit(opts.depth, 0, "depth", 0) });
        output(
          { courseId: course.id, courseTitle: course.title, files: count, bytes, tree },
          count
            ? [...lines, "", `Download one: imstudium files download <id> · all: imstudium sync --course "${courseName}" --layout tree`].join("\n")
            : `${course.title}: no files`,
        );
      }),
    );

  files
    .command("download <fileRefId>")
    .description("Download a single file (writes to -o or the file's own name)")
    .option("-o, --output <path>", "Output file path (a write destination, not the workspace)")
    .option("--force", "Overwrite a file that is already there")
    .action(
      act(async (fileRefId: string, opts: { output?: string; force?: boolean }) => {
        const sdk = await getSdk();
        const meta = await sdk.files.getFileRef(fileRefId);
        const dest = opts.output || downloadName(meta.attributes?.name, fileRefId);
        if (!dest) throw new ImstudiumError("No output path", "BAD_ARGS");
        // Never replace an existing file unasked: a steered agent could otherwise overwrite ~/.zshrc and the like.
        if (!opts.force && existsSync(dest)) {
          throw new ImstudiumError(`${dest} already exists`, "BAD_ARGS", undefined, "Pick another -o path, or add --force to overwrite it");
        }
        const bytes = await sdk.files.downloadFileRef(fileRefId, dest);
        output({ path: dest, bytes }, `Downloaded ${dest} (${bytes} bytes)`);
      }),
    );
}

function joinVerb(r: EnrolmentResult, write: boolean, binding = false): string {
  if (r.joined) return "joined";
  switch (r.state) {
    case "member":
      return "already in";
    case "open":
      return write ? "not joined" : "can join";
    case "binding":
      return write ? (binding ? "not joined" : "binding: skipped") : "binding";
    case "closed":
      return "closed";
  }
}
