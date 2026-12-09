import type { StudIpClient } from "../client.js";
import { ImstudiumError } from "../errors.js";

/**
 * Joining a course ("Veranstaltung beitreten").
 *
 * Stud.IP's JSON:API lets only lecturers and admins add members
 * (`POST /courses/{id}/relationships/memberships` answers 403 to a student),
 * so a student joins the way the web page does: the enrolment dialog at
 * `dispatch.php/course/enrolment/apply/<course id>` and its confirmation form.
 * That dialog is core Stud.IP (4.x, 5.x, 6.x), so this works on any university's
 * instance. Its wording is the instance's language, so nothing here reads it:
 *
 * - the state comes from the page's structure (is there a confirmation form
 *   for this course?) plus one word list for binding sign-ups,
 * - whether a join worked comes from JSON:API (`/course-memberships/<course>_<user>`),
 *   never from the success message.
 */

export type EnrolmentState =
  /** Already a member (any status). */
  | "member"
  /** The dialog asks for a plain confirmation: joining is one click. */
  | "open"
  /** The dialog asks to confirm a binding sign-up (verbindliche Anmeldung). */
  | "binding"
  /** No confirmation form: sign-up window over, locked, by application, waiting list or lottery. */
  | "closed";

export interface EnrolmentCheck {
  courseId: string;
  state: EnrolmentState;
  /** The course title as the dialog names it, when it does. */
  title?: string;
  /** What Stud.IP said (its own words, shortened) when there is no plain confirmation. */
  message?: string;
}

export interface EnrolmentResult extends EnrolmentCheck {
  /** True only when JSON:API shows the membership after the request. */
  joined: boolean;
}

/** The parts of the enrolment dialog this module needs. Pure; exported for tests. */
export interface EnrolmentDialog {
  /** Confirmation form target (absolute or relative), with `apply=1`. */
  action?: string;
  securityToken?: string;
  title?: string;
  binding: boolean;
  /** Login page instead of the dialog: the web session is gone. */
  loginPage: boolean;
  text: string;
}

const BINDING_WORDS = /\b(verbindlich\w*|binding)\b/i;
const COURSE_ID = /^[a-f0-9]{32}$/;

/** A course id from an id, a course URL (`sem_id=`, `cid=`, `/course/details/<id>`) or null. */
export function parseCourseId(input: string): string | null {
  const s = input.trim();
  if (COURSE_ID.test(s)) return s;
  const fromQuery = /[?&](?:sem_id|cid|course_id)=([a-f0-9]{32})\b/i.exec(s);
  if (fromQuery) return fromQuery[1]!.toLowerCase();
  const fromPath = /\/(?:course\/details(?:\/index)?|enrolment\/apply)\/([a-f0-9]{32})\b/i.exec(s);
  return fromPath ? fromPath[1]!.toLowerCase() : null;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
}

function visibleText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The only address the confirmed POST may go to: this instance's
 * `<root>/dispatch.php/course/enrolment/apply/<courseId>` with no query but
 * `apply=1`. The form comes from a page others can put text into, so a form
 * whose action merely *contains* that path (in a query, on another host, under
 * another root) would carry the security token to a different action. Null when
 * the action is anything else. Pure; exported for tests.
 */
export function enrolmentPostTarget(action: string, instanceOrigin: string, courseId: string): string | null {
  const root = new URL(`${instanceOrigin.replace(/\/+$/, "")}/`);
  let url: URL;
  try {
    url = new URL(action, root);
  } catch {
    return null;
  }
  const expectedPath = `${root.pathname}dispatch.php/course/enrolment/apply/${courseId}`;
  if (url.origin !== root.origin || url.pathname !== expectedPath || url.hash) return null;
  const params = [...url.searchParams.entries()];
  if (params.length !== 1 || params[0]![0] !== "apply" || params[0]![1] !== "1") return null;
  return `${root.origin}${expectedPath}?apply=1`;
}

/** Read the enrolment dialog for `courseId`. Pure. */
export function parseEnrolmentDialog(html: string, courseId: string): EnrolmentDialog {
  const loginPage = /name=["']loginname["']|name=["']password["'][^>]*type=["']password["']|Shibboleth\.sso\/Login/i.test(html);
  let action: string | undefined;
  let securityToken: string | undefined;
  let formText = "";
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const attrs = m[1] ?? "";
    const target = decodeEntities(/\baction=["']([^"']*)["']/i.exec(attrs)?.[1] ?? "");
    const isPost = /\bmethod=["']post["']/i.test(attrs);
    if (!isPost || !target.includes(`enrolment/apply/${courseId}`)) continue;
    const body = m[2] ?? "";
    const hasApply = /[?&]apply=1\b/.test(target) || /name=["']apply["'][^>]*value=["']1["']|value=["']1["'][^>]*name=["']apply["']/i.test(body);
    if (!hasApply) continue;
    const token =
      /name=["']security_token["'][^>]*value=["']([^"']+)["']/i.exec(body)?.[1] ??
      /value=["']([^"']+)["'][^>]*name=["']security_token["']/i.exec(body)?.[1];
    if (!token) continue;
    action = target;
    securityToken = decodeEntities(token);
    formText = visibleText(body);
    break;
  }
  const text = visibleText(html);
  // The question quotes the course title: „…" / "…" / »…« in whatever language.
  const title = action ? /["„“»]([^"“”«]{2,200})["“”«]/.exec(text)?.[1]?.trim() : undefined;
  const around = action ? `${formText} ${text.slice(0, 600)}` : "";
  return { action, securityToken, title, binding: !!action && BINDING_WORDS.test(around), loginPage, text };
}

export class EnrolmentResource {
  constructor(
    private client: StudIpClient,
    /** Stud.IP origin, e.g. https://studip.example-uni.de (the web pages live there, not under jsonapi.php). */
    private origin: string,
  ) {}

  private applyUrl(courseId: string): string {
    return `${this.origin.replace(/\/$/, "")}/dispatch.php/course/enrolment/apply/${courseId}`;
  }

  /** True when `userId` is a member of the course (any status), by JSON:API. */
  async isMember(courseId: string, userId: string): Promise<boolean> {
    try {
      await this.client.getOne(`/course-memberships/${courseId}_${userId}`);
      return true;
    } catch (e) {
      if (e instanceof ImstudiumError && (e.code === "NOT_FOUND" || e.status === 404 || e.status === 403)) return false;
      throw e;
    }
  }

  private async readDialog(courseId: string): Promise<EnrolmentDialog> {
    // Opening the dialog changes nothing: Stud.IP only enrols on the confirmed POST.
    const res = await this.client.fetchRaw("GET", this.applyUrl(courseId), {
      headers: { Accept: "text/html", "X-Requested-With": "XMLHttpRequest" },
    });
    const dialog = parseEnrolmentDialog(await res.text(), courseId);
    if (dialog.loginPage && !dialog.action) {
      throw new ImstudiumError("Stud.IP showed its login page instead of the enrolment dialog — the session has expired.", "AUTH_REQUIRED", undefined, "Run imstudium login");
    }
    return dialog;
  }

  private toCheck(courseId: string, dialog: EnrolmentDialog): EnrolmentCheck {
    if (!dialog.action) return { courseId, state: "closed", message: dialog.text.slice(0, 280) || undefined };
    return { courseId, state: dialog.binding ? "binding" : "open", title: dialog.title };
  }

  /** What joining would do — reads only. */
  async check(courseId: string, userId: string): Promise<EnrolmentCheck> {
    if (!COURSE_ID.test(courseId)) throw new ImstudiumError(`Not a Stud.IP course id: ${courseId}`, "BAD_ARGS", undefined, "Pass the 32-character id from imstudium catalog search, or the course's URL");
    if (await this.isMember(courseId, userId)) return { courseId, state: "member" };
    return this.toCheck(courseId, await this.readDialog(courseId));
  }

  /**
   * Join one course through its enrolment dialog. Confirms only a plain
   * confirmation, or a binding one when `binding` is set; anything else is
   * returned as `closed` with Stud.IP's own words. `joined` comes from JSON:API.
   */
  async join(courseId: string, userId: string, opts: { binding?: boolean } = {}): Promise<EnrolmentResult> {
    const before = await this.check(courseId, userId);
    if (before.state === "member") return { ...before, joined: false };
    if (before.state === "closed" || (before.state === "binding" && !opts.binding)) return { ...before, joined: false };

    // Fresh dialog for a fresh security token.
    const dialog = await this.readDialog(courseId);
    if (!dialog.action || !dialog.securityToken) return { ...this.toCheck(courseId, dialog), joined: false };
    if (dialog.binding && !opts.binding) return { ...this.toCheck(courseId, dialog), joined: false };

    const target = enrolmentPostTarget(dialog.action, this.origin, courseId);
    if (!target) {
      throw new ImstudiumError(
        "The enrolment dialog's form points somewhere other than this course's enrolment address — nothing was sent.",
        "UPSTREAM_ERROR",
        undefined,
        "Join this course on the Stud.IP web page",
        { courseId },
      );
    }
    const body = new URLSearchParams({ security_token: dialog.securityToken, apply: "1", yes: "" }).toString();
    const res = await this.client.fetchRaw("POST", target, {
      body,
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "text/html", "X-Requested-With": "XMLHttpRequest" },
    });
    const answer = visibleText(await res.text());
    const joined = await this.isMember(courseId, userId);
    return {
      courseId,
      state: joined ? "member" : before.state,
      title: dialog.title ?? before.title,
      message: joined ? undefined : answer.slice(0, 280) || undefined,
      joined,
    };
  }
}
