import { describe, expect, it } from "vitest";
import { StudIpClient } from "../client.js";
import { EnrolmentResource, enrolmentPostTarget, parseCourseId, parseEnrolmentDialog } from "./enrolment.js";

// Synthetic instance, course and user ids only.
const ORIGIN = "https://studip.a.example";
const COURSE = "0123456789abcdef0123456789abcdef";
const OTHER = "fedcba9876543210fedcba9876543210";
const USER = "aaaabbbbccccddddeeeeffff00001111";

function dialog(opts: { course?: string; question?: string; token?: string; amp?: boolean } = {}): string {
  const course = opts.course ?? COURSE;
  const action = `${ORIGIN}/dispatch.php/course/enrolment/apply/${course}?apply=1${opts.amp ? "&amp;foo=bar" : ""}`;
  return `<!DOCTYPE html><html><body>
    <div role="dialog"><form action="${action}" method="post">
      <input type="hidden" name="security_token" value="${opts.token ?? "c3ludGhldGljLXRva2Vu"}">
      <input type="hidden" name="apply" value="1">
      <p>${opts.question ?? "Wollen Sie sich zu der Veranstaltung &quot;Beispielkurs I&quot; wirklich anmelden?"}</p>
      <button type="submit" class="accept button" name="yes">Ja</button>
    </form></div>
    <main><h1>Beispielkurs I - Details</h1></main></body></html>`;
}

const CLOSED = `<html><body><div class="messagebox messagebox_error">Die Anmeldung war nicht erfolgreich. Sie befinden sich nicht innerhalb des Anmeldezeitraums.</div><main>Details</main></body></html>`;
const LOGIN = `<html><body><form action="${ORIGIN}/index.php" method="post"><input name="loginname"><input name="password" type="password"></form></body></html>`;

describe("parseCourseId", () => {
  it("takes a bare id, a details URL, a cid link or a path id", () => {
    expect(parseCourseId(COURSE)).toBe(COURSE);
    expect(parseCourseId(`${ORIGIN}/dispatch.php/course/details?sem_id=${COURSE}&x=1`)).toBe(COURSE);
    expect(parseCourseId(`${ORIGIN}/seminar_main.php?auswahl=1&cid=${COURSE}`)).toBe(COURSE);
    expect(parseCourseId(`${ORIGIN}/dispatch.php/course/details/index/${COURSE}`)).toBe(COURSE);
    expect(parseCourseId(`  ${COURSE}  `)).toBe(COURSE);
  });
  it("refuses anything else", () => {
    expect(parseCourseId("Analysis I")).toBeNull();
    expect(parseCourseId("0123")).toBeNull();
    expect(parseCourseId(`${ORIGIN}/dispatch.php/course/details`)).toBeNull();
  });
});

describe("parseEnrolmentDialog", () => {
  it("finds the confirmation form, its token and the quoted title (German)", () => {
    const d = parseEnrolmentDialog(dialog(), COURSE);
    expect(d.action).toBe(`${ORIGIN}/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`);
    expect(d.securityToken).toBe("c3ludGhldGljLXRva2Vu");
    expect(d.title).toBe("Beispielkurs I");
    expect(d.binding).toBe(false);
    expect(d.loginPage).toBe(false);
  });

  it("does not depend on the language (English instance)", () => {
    const d = parseEnrolmentDialog(dialog({ question: 'Do you really want to sign up for "Example Course"?' }), COURSE);
    expect(d.action).toBeDefined();
    expect(d.title).toBe("Example Course");
    expect(d.binding).toBe(false);
  });

  it("flags binding sign-ups in either language", () => {
    expect(parseEnrolmentDialog(dialog({ question: "Die Anmeldung ist verbindlich. Wirklich anmelden?" }), COURSE).binding).toBe(true);
    expect(parseEnrolmentDialog(dialog({ question: "This sign-up is binding. Continue?" }), COURSE).binding).toBe(true);
  });

  it("ignores a form for another course and decodes &amp; in the action", () => {
    expect(parseEnrolmentDialog(dialog({ course: OTHER }), COURSE).action).toBeUndefined();
    expect(parseEnrolmentDialog(dialog({ amp: true }), COURSE).action).toContain("?apply=1&foo=bar");
  });

  it("no form: closed, with Stud.IP's own words kept as text", () => {
    const d = parseEnrolmentDialog(CLOSED, COURSE);
    expect(d.action).toBeUndefined();
    expect(d.text).toContain("Anmeldezeitraums");
  });

  it("recognises the login page", () => {
    expect(parseEnrolmentDialog(LOGIN, COURSE).loginPage).toBe(true);
  });
});

describe("enrolmentPostTarget", () => {
  const good = `${ORIGIN}/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`;
  it("accepts exactly this course's enrolment address, absolute or relative", () => {
    expect(enrolmentPostTarget(good, ORIGIN, COURSE)).toBe(good);
    expect(enrolmentPostTarget(`/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`, ORIGIN, COURSE)).toBe(good);
    expect(enrolmentPostTarget(`dispatch.php/course/enrolment/apply/${COURSE}?apply=1`, `${ORIGIN}/`, COURSE)).toBe(good);
  });

  it.each([
    ["the path smuggled into a query", `${ORIGIN}/dispatch.php/messages/write?x=/course/enrolment/apply/${COURSE}&apply=1`],
    ["another host", `https://evil.example/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`],
    ["http instead of https", `http://studip.a.example/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`],
    ["another course", `${ORIGIN}/dispatch.php/course/enrolment/apply/${OTHER}?apply=1`],
    ["a longer path", `${ORIGIN}/dispatch.php/course/enrolment/apply/${COURSE}/../../admin/x?apply=1`],
    ["an extra parameter", `${good}&delete=1`],
    ["no apply", `${ORIGIN}/dispatch.php/course/enrolment/apply/${COURSE}`],
    ["a fragment", `${good}#x`],
    ["another root on the same host", `${ORIGIN}/other/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`],
  ])("refuses %s", (_, action) => {
    expect(enrolmentPostTarget(action, ORIGIN, COURSE)).toBeNull();
  });

  it("respects an instance under a path", () => {
    const root = "https://uni.b.example/studip";
    expect(enrolmentPostTarget(`/studip/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`, root, COURSE)).toBe(
      `${root}/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`,
    );
    expect(enrolmentPostTarget(`/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`, root, COURSE)).toBeNull();
  });
});

interface Call {
  method: string;
  url: string;
  body?: string;
  cookie?: string;
}

/** A fake Stud.IP: membership via JSON:API, the dialog and its POST via dispatch.php. */
function fakeStudip(opts: { origin?: string; member?: boolean; page?: string; joinWorks?: boolean } = {}) {
  const origin = opts.origin ?? ORIGIN;
  let member = opts.member ?? false;
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ method, url, body: init?.body ? String(init.body) : undefined, cookie: headers.Cookie });
    if (url.includes(`/course-memberships/${COURSE}_${USER}`)) {
      return member
        ? new Response(JSON.stringify({ data: { type: "course-memberships", id: `${COURSE}_${USER}`, attributes: { permission: "autor" } } }), { status: 200, headers: { "content-type": "application/vnd.api+json" } })
        : new Response(JSON.stringify({ errors: [{ status: "404", title: "Not Found" }] }), { status: 404, headers: { "content-type": "application/vnd.api+json" } });
    }
    if (url.startsWith(`${origin}/dispatch.php/course/enrolment/apply/${COURSE}`)) {
      if (method === "POST") {
        if (opts.joinWorks !== false) member = true;
        return new Response("<html><body>ok</body></html>", { status: 200, headers: { "content-type": "text/html" } });
      }
      return new Response(opts.page ?? dialog(), { status: 200, headers: { "content-type": "text/html" } });
    }
    return new Response("not here", { status: 404 });
  }) as typeof fetch;
  const client = new StudIpClient({
    baseUrl: `${origin}/jsonapi.php/v1`,
    getCookies: () => ({ Studip_Session: "synthetic-session" }),
    getAuthHeaders: () => ({}),
    getSessionOrigin: () => new URL(origin).origin,
    fetchImpl,
    retries: 0,
  });
  return { enrolment: new EnrolmentResource(client, origin), calls };
}

describe("EnrolmentResource", () => {
  it("already a member: says so without opening the dialog", async () => {
    const { enrolment, calls } = fakeStudip({ member: true });
    expect(await enrolment.check(COURSE, USER)).toEqual({ courseId: COURSE, state: "member" });
    expect(calls.some((c) => c.url.includes("dispatch.php"))).toBe(false);
  });

  it("check only reads: no POST", async () => {
    const { enrolment, calls } = fakeStudip();
    const r = await enrolment.check(COURSE, USER);
    expect(r.state).toBe("open");
    expect(r.title).toBe("Beispielkurs I");
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("join confirms the dialog with its token and trusts only JSON:API for the result", async () => {
    const { enrolment, calls } = fakeStudip();
    const r = await enrolment.join(COURSE, USER);
    expect(r).toMatchObject({ courseId: COURSE, state: "member", joined: true, title: "Beispielkurs I" });
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe(`${ORIGIN}/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`);
    expect(new URLSearchParams(post.body)).toEqual(new URLSearchParams({ security_token: "c3ludGhldGljLXRva2Vu", apply: "1", yes: "" }));
    expect(post.cookie).toContain("Studip_Session=synthetic-session");
    // the last call verifies the membership
    expect(calls.at(-1)!.url).toContain(`/course-memberships/${COURSE}_${USER}`);
  });

  it("a POST that Stud.IP accepts but does not enrol is not reported as joined", async () => {
    const { enrolment } = fakeStudip({ joinWorks: false });
    const r = await enrolment.join(COURSE, USER);
    expect(r.joined).toBe(false);
    expect(r.state).toBe("open");
  });

  it("closed courses are never posted to", async () => {
    const { enrolment, calls } = fakeStudip({ page: CLOSED });
    const r = await enrolment.join(COURSE, USER);
    expect(r).toMatchObject({ state: "closed", joined: false });
    expect(r.message).toContain("Anmeldezeitraums");
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("binding sign-ups need { binding: true }", async () => {
    const page = dialog({ question: "Die Anmeldung ist verbindlich. Wirklich anmelden?" });
    const without = fakeStudip({ page });
    expect(await without.enrolment.join(COURSE, USER)).toMatchObject({ state: "binding", joined: false });
    expect(without.calls.some((c) => c.method === "POST")).toBe(false);
    const withFlag = fakeStudip({ page });
    expect(await withFlag.enrolment.join(COURSE, USER, { binding: true })).toMatchObject({ joined: true });
  });

  it("a login page instead of the dialog is SESSION/AUTH, not 'closed'", async () => {
    const { enrolment } = fakeStudip({ page: LOGIN });
    await expect(enrolment.check(COURSE, USER)).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
  });

  it("works for an instance that lives under a path (any university's Stud.IP)", async () => {
    const origin = "https://uni.b.example/studip";
    const { enrolment, calls } = fakeStudip({ origin, page: dialog().replaceAll(ORIGIN, origin) });
    expect((await enrolment.join(COURSE, USER)).joined).toBe(true);
    expect(calls.find((c) => c.method === "POST")!.url.startsWith(`${origin}/dispatch.php/`)).toBe(true);
  });

  it("a dialog whose form points elsewhere is refused before anything is posted", async () => {
    const page = dialog().replace(
      `${ORIGIN}/dispatch.php/course/enrolment/apply/${COURSE}?apply=1`,
      `${ORIGIN}/dispatch.php/messages/write?to=all&amp;x=enrolment/apply/${COURSE}&amp;apply=1`,
    );
    const { enrolment, calls } = fakeStudip({ page });
    await expect(enrolment.join(COURSE, USER)).rejects.toMatchObject({ code: "UPSTREAM_ERROR" });
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("refuses a malformed course id before any request", async () => {
    const { enrolment, calls } = fakeStudip();
    await expect(enrolment.check("not-an-id", USER)).rejects.toMatchObject({ code: "BAD_ARGS" });
    expect(calls).toHaveLength(0);
  });
});
