/** JSON:API resource object */
export interface JsonApiResource<T extends string = string> {
  type: T;
  id: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, JsonApiRelationship>;
  links?: Record<string, string>;
  meta?: Record<string, unknown>;
}

export interface JsonApiRelationship {
  data?: JsonApiIdentifier | JsonApiIdentifier[] | null;
  links?: Record<string, string>;
}

export interface JsonApiIdentifier {
  type: string;
  id: string;
}

export interface JsonApiDocument<T extends JsonApiResource = JsonApiResource> {
  data?: T | T[] | null;
  errors?: JsonApiError[];
  meta?: {
    page?: { offset: number; limit: number; total: number };
    [key: string]: unknown;
  };
  links?: Record<string, string | null>;
  included?: JsonApiResource[];
}

export interface JsonApiError {
  status?: string;
  title?: string;
  detail?: string;
  code?: string;
}

export interface CourseAttributes {
  "course-number"?: string;
  title?: string;
  subtitle?: string;
  "course-type"?: string;
  description?: string;
  location?: string;
  miscellaneous?: string;
  audience?: string;
  requirements?: string;
  "teaching-method"?: string;
  achievement?: string;
  credits?: number;
  capacity?: number;
  visible?: boolean;
}

export interface FileRefAttributes {
  name?: string;
  description?: string;
  mkdate?: string;
  chdate?: string;
  downloads?: number;
  filesize?: number;
}

export interface FolderAttributes {
  "folder-type"?: string;
  name?: string;
  description?: string;
  mkdate?: string;
  chdate?: string;
  "is-visible"?: boolean;
  "is-readable"?: boolean;
}

export interface UserAttributes {
  "formatted-name"?: string;
  "family-name"?: string;
  "given-name"?: string;
  username?: string;
  email?: string;
}

export interface EventAttributes {
  title?: string;
  description?: string;
  "start-date"?: string;
  "end-date"?: string;
  location?: string;
  category?: string;
}

export interface NewsAttributes {
  title?: string;
  content?: string;
  mkdate?: string;
  chdate?: string;
  "publication-start"?: string;
  "publication-end"?: string;
  "comments-allowed"?: boolean;
}

export interface WikiPageAttributes {
  keyword?: string;
  content?: string;
  chdate?: string;
  version?: number;
}

export interface StudiumCourse {
  id: string;
  title: string;
  courseNumber?: string;
  courseType?: string;
  subtitle?: string;
  description?: string;
  achievement?: string;
  credits?: number;
  semester?: string;
  semesterId?: string;
  lecturers?: string[];
  schedule: StudiumScheduleEntry[];
  examDates: StudiumExamDate[];
  fileCount: number;
  folderCount: number;
  lastSynced?: string;
  slug: string;
  /** Relative path under workspace root, e.g. `SS2026/Data-Engineering`. */
  path?: string;
  /** Page index for agent grep/semantic search — `<course.path>/search/corpus.jsonl`. */
  search?: { corpusPath: string; chunkCount: number; indexedAt?: string };
}

export interface StudiumScheduleEntry {
  title: string;
  start?: string;
  end?: string;
  location?: string;
  courseId?: string;
  courseTitle?: string;
}

export interface StudiumExamDate {
  courseId: string;
  courseTitle: string;
  date?: string;
  title: string;
  location?: string;
  confirmed: boolean;
  source: "event" | "achievement" | "miscellaneous";
  daysRemaining?: number;
}

/** Temporal context so agents default to "now" instead of the oldest enrollment. */
export interface StudiumSemesterInfo {
  id: string;
  title: string;
  slug: string;
  isCurrent: boolean;
  start?: string;
  end?: string;
  /** ISO-week-ish counter within the semester, e.g. "week 5". */
  weekNumber?: number;
  daysElapsed?: number;
  daysTotal?: number;
  progressPercent?: number;
}

export interface StudiumSemesterSummary {
  id: string;
  title: string;
  slug: string;
  isCurrent: boolean;
  synced: boolean;
}

export interface StudiumWorkspace {
  schemaVersion: "2";
  generatedAt: string;
  instanceUrl: string;
  user?: { id: string; name: string };
  /** The semester this workspace snapshot focuses on — always check this first. */
  activeSemester: StudiumSemesterInfo;
  /** Nearby semesters not synced by default; sync explicitly with --semester. */
  otherSemesters: StudiumSemesterSummary[];
  /** Relative folder holding course dirs for this snapshot, e.g. "SS2026" or "archive/WS2025-26". */
  workspaceFolder: string;
  /** @deprecated kept for backward compat; use activeSemester.title */
  semesters: string[];
  /** @deprecated kept for backward compat; use activeSemester.id */
  semesterId?: string;
  /** @deprecated kept for backward compat; use activeSemester.slug */
  semesterSlug?: string;
  courses: StudiumCourse[];
  nextDeadlines: StudiumExamDate[];
  /** Search index stats — corpora live per course at `{course.path}/search/corpus.jsonl`. */
  search?: { chunkCount: number; courseCount: number; indexedAt?: string };
}

export interface SyncStateEntry {
  fileRefId: string;
  chdate?: string;
  etag?: string;
  localPath: string;
  sha256?: string;
  downloadedAt: string;
}

export interface SyncState {
  version: 1;
  entries: Record<string, SyncStateEntry>;
}

export interface SyncReport {
  downloaded: number;
  skipped: number;
  failed: number;
  bytes: number;
  /** Files left on Stud.IP because their kind is in `skip` (video, audio). */
  excluded?: number;
  /** Their size as Stud.IP reports it. */
  excludedBytes?: number;
  errors: Array<{ fileRefId: string; message: string }>;
  files: Array<{
    fileRefId: string;
    path: string;
    action: "download" | "skip" | "fail" | "exclude";
    /** For downloads: first time seen, or a newer version of a known file. */
    change?: "new" | "updated";
    courseId?: string;
    courseTitle?: string;
    name?: string;
  }>;
  /** Courses whose listing failed — the rest of the sync still ran. */
  courseErrors?: Array<{ courseId: string; courseTitle: string; message: string }>;
}

export interface ImstudiumConfig {
  baseUrl: string;
  workspacePath: string;
  instanceOrigin: string;
  oauth?: {
    clientId?: string;
    redirectUri?: string;
  };
  /** Override Stud.IP semester id for sync/studium (default: calendar current). */
  semesterId?: string;
  /** Your own course shortcuts, e.g. { "nlp": "natural language processing" }. */
  courseAliases?: Record<string, string>;
  /** File kinds every sync leaves on Stud.IP (`config set skip video`); `sync --skip` overrides per run. */
  skip?: Array<"video" | "audio">;
  user?: { id: string; name: string };
}

export interface SessionData {
  type: "cookie" | "oauth";
  /**
   * Stud.IP origin that issued the session (e.g. https://digicampus.uni-augsburg.de).
   * The client never sends the cookie or token anywhere else. Always set
   * since 0.2.0; sessions stored before are migrated to the configured origin.
   */
  origin?: string;
  cookies?: Record<string, string>;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
}

export type MaterialKind = "pdf" | "office" | "image" | "text" | "media" | "unsupported";

/** A recording's transcript, as the extraction result and manifest.json report it. */
export interface ExtractTranscriptInfo {
  /** The model that wrote it: SPEECH_MODEL for a transcript made here, or whatever a runner outside ImStudium used. */
  model: string;
  /** true: transcribed on the student's machine; false: transcript.json came from a service elsewhere. */
  onDevice: boolean;
  /** Seconds of audio. */
  duration: number;
  /** Speech segments the VAD cut and the model read. */
  segments: number;
  /** content.md sections of about two minutes (the search unit, like pages). */
  sections: number;
  /** true: read from a transcript.json already next to content.md (a runner's, or an earlier run's); false: transcribed in this run. */
  cached: boolean;
  transcribedAt: string;
}

export interface ExtractResult {
  source: string;
  outDir: string;
  kind: MaterialKind;
  pages: number;
  hasImages?: boolean;
  tool?: string;
  skipped?: boolean;
  error?: string;
  hint?: string;
  /** Pages (0-based) whose text came from on-device OCR. */
  ocrPages?: number[];
  /** Of the OCR pages, those below the confidence threshold. */
  ocrLowConfidencePages?: number[];
  /** Pages still without text. */
  imageOnlyPages?: number[];
  /** Pages whose own text layer was recovered through PDFium on the OCR path (not OCR). */
  recoveredPages?: number[];
  /** Display formulas read into LaTeX on this machine (set when math ran). */
  mathFormulas?: number;
  /** Those formulas by their check (corrections count as they checked): against the PDF's text, needing a look, or not fully checkable (scans, pictures, partly pictures). */
  mathChecks?: { checked: number; needLook: number; unchecked: number };
  /** Audio and video: the transcript content.md was rendered from. */
  transcript?: ExtractTranscriptInfo;
  /** Audio or video left without a transcript and without anything written: no speech runtime (`imstudium setup speech`), switched off, or `--no-transcribe`. */
  pending?: boolean;
}

export interface ExtractMathInfo {
  model: string;
  layoutModel: string;
  /** Pages (0-based) the layout pass looked at. */
  pages: number[];
  formulas: number;
  ms: number;
  /** MATH_DECISION the file was read under; absent: one reading per box. */
  decision?: number;
}

export interface ExtractOcrInfo {
  model: string;
  pages: number[];
  lowConfidencePages: number[];
  /** Pages whose own text layer the OCR call recovered through PDFium (not OCR). */
  recoveredPages?: number[];
  /** OCR_MERGE of the extraction; missing means 1, which dropped recovered text. */
  merge?: number;
}

export interface ExtractManifest {
  schemaVersion: "1";
  source: string;
  kind: MaterialKind;
  pages: number;
  tool?: string;
  error?: string;
  extractedAt: string;
  sourceMtimeMs: number;
  sourceSize: number;
  /** Pages (0-based) left without a text layer. */
  imageOnlyPages?: number[];
  /** Native page rule the PDF was extracted under (NATIVE_RULE); absent: 1. */
  nativeRule?: number;
  /** Set when on-device OCR ran for this file. */
  ocr?: ExtractOcrInfo;
  /** OCR was available but failed; the native text was kept. */
  ocrError?: string;
  /** Set when on-device math recognition ran (formulas in math.json). */
  math?: ExtractMathInfo;
  /** Math was available but failed; the text was kept. */
  mathError?: string;
  /** Audio and video: the transcript content.md was rendered from (transcript.json). */
  transcript?: ExtractTranscriptInfo;
}

export interface FileTreeNode {
  id: string;
  name: string;
  type: "folder" | "file";
  children?: FileTreeNode[];
  fileRefId?: string;
  filesize?: number;
  chdate?: string;
}
