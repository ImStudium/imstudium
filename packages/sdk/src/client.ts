import type { JsonApiDocument, JsonApiResource, SessionData } from "./types.js";
import { ImstudiumError, readResponseError } from "./errors.js";

/** `https://Host:443/x/` → `https://host`; a non-URL is returned trimmed of its trailing slash. */
export function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return url.replace(/\/+$/, "");
  }
}

function originMismatch(sessionOrigin: string | undefined, target: string): ImstudiumError {
  return new ImstudiumError(
    `The stored session belongs to ${sessionOrigin ?? "an unknown instance"}, not ${originOf(target)} — it is not sent there.`,
    "SESSION_ORIGIN_MISMATCH",
    undefined,
    `Run: imstudium login --instance ${originOf(target)}`,
    { sessionOrigin: sessionOrigin ?? null, requestOrigin: originOf(target) },
  );
}

/** Throws SESSION_ORIGIN_MISMATCH unless the session was issued by the origin of `target`. */
export function assertSameOrigin(session: Pick<SessionData, "origin">, target: string): void {
  if (!session.origin || originOf(session.origin) !== originOf(target)) throw originMismatch(session.origin, target);
}

/** JSON:API query: include, sparse fieldsets, filters, paging, sort, plus raw params. */
export interface JsonApiQuery {
  include?: string | string[];
  fields?: Record<string, string | string[]>;
  filter?: Record<string, string | number | boolean | undefined>;
  page?: { limit?: number; offset?: number };
  sort?: string;
  [param: string]: unknown;
}

export interface StudIpClientOptions {
  baseUrl: string;
  getAuthHeaders?: () => Record<string, string>;
  getCookies?: () => Record<string, string>;
  /**
   * Origin the credentials from getCookies/getAuthHeaders were issued by.
   * When given, the client attaches them only to requests on that origin and
   * throws SESSION_ORIGIN_MISMATCH otherwise (no request is sent).
   */
  getSessionOrigin?: () => string | undefined;
  fetchImpl?: typeof fetch;
  /** Per-request timeout for JSON calls (default 30 s). Downloads get 10 min. */
  timeoutMs?: number;
  /** Retries on network errors, 429 and 5xx (default 3). */
  retries?: number;
  /** Parallel requests in flight against the instance (default 6). */
  concurrency?: number;
  /**
   * Called once on 401. Return true when the session was renewed
   * (e.g. silent browser refresh) and the request should be retried.
   */
  onUnauthorized?: () => Promise<boolean>;
  userAgent?: string;
}

export interface PageResult<T extends JsonApiResource> {
  data: T[];
  included: JsonApiResource[];
  total?: number;
}

const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

/** Small FIFO semaphore — keeps a sync of 30 courses polite to the instance. */
class Gate {
  private active = 0;
  private queue: Array<() => void> = [];
  constructor(private readonly limit: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function retryDelay(attempt: number, res?: Response): number {
  const header = res?.headers.get("retry-after");
  if (header) {
    const secs = Number(header);
    if (Number.isFinite(secs)) return Math.min(secs * 1000, 60_000);
    const at = Date.parse(header);
    if (Number.isFinite(at)) return Math.max(0, Math.min(at - Date.now(), 60_000));
  }
  const base = 400 * 2 ** attempt;
  return base + Math.floor(Math.random() * base * 0.25);
}

function isNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === "TimeoutError" ||
    err.name === "AbortError" ||
    err.name === "TypeError" ||
    /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket/i.test(err.message)
  );
}

/**
 * A route with ids in it: `apiPath\`/messages/${id}\``. Every value is one
 * path segment, percent-encoded, so an id with `/`, `\`, `?` or `#` cannot
 * reach another route (`x\..\..\users\me` read /users/me), and `.` or `..`
 * is refused because URL parsing would resolve it.
 */
export function apiPath(strings: TemplateStringsArray, ...ids: Array<string | number>): string {
  return strings.reduce((path, part, i) => {
    if (i === 0) return part;
    const id = String(ids[i - 1]);
    if (!id.trim() || id === "." || id === "..") throw new ImstudiumError(`Not a valid id: "${id}"`, "BAD_ARGS", undefined, "Pass the id as the list command shows it");
    return path + encodeURIComponent(id) + part;
  }, "");
}

/** Serialise a JsonApiQuery (or a flat record) into URLSearchParams. */
export function toSearchParams(query?: JsonApiQuery | Record<string, string>): URLSearchParams {
  const qs = new URLSearchParams();
  if (!query) return qs;
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (key === "include") {
      qs.set("include", Array.isArray(value) ? value.join(",") : String(value));
    } else if (key === "fields" && typeof value === "object") {
      for (const [type, f] of Object.entries(value as Record<string, string | string[]>)) {
        qs.set(`fields[${type}]`, Array.isArray(f) ? f.join(",") : f);
      }
    } else if (key === "filter" && typeof value === "object") {
      for (const [name, v] of Object.entries(value as Record<string, unknown>)) {
        if (v !== undefined) qs.set(`filter[${name}]`, String(v));
      }
    } else if (key === "page" && typeof value === "object") {
      const page = value as { limit?: number; offset?: number };
      if (page.limit !== undefined) qs.set("page[limit]", String(page.limit));
      if (page.offset !== undefined) qs.set("page[offset]", String(page.offset));
    } else {
      qs.set(key, String(value));
    }
  }
  return qs;
}

/** Hard stop for one paginated listing (100 items a page → 100 000 items). */
const MAX_PAGES = 1000;

export class StudIpClient {
  private readonly baseUrl: string;
  private readonly getAuthHeaders?: () => Record<string, string>;
  private readonly getCookies?: () => Record<string, string>;
  private readonly getSessionOrigin?: () => string | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly gate: Gate;
  private readonly onUnauthorized?: () => Promise<boolean>;
  private readonly userAgent?: string;
  private renewing: Promise<boolean> | null = null;

  constructor(options: StudIpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.getAuthHeaders = options.getAuthHeaders;
    this.getCookies = options.getCookies;
    this.getSessionOrigin = options.getSessionOrigin;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.retries = options.retries ?? 3;
    this.gate = new Gate(options.concurrency ?? 6);
    this.onUnauthorized = options.onUnauthorized;
    this.userAgent = options.userAgent;
  }

  /** API base, e.g. https://digicampus.uni-augsburg.de/jsonapi.php/v1 */
  get apiBase(): string {
    return this.baseUrl;
  }

  /**
   * Whether the request may go out as an authenticated one: true when the
   * client carries a cookie or token, and for clients built without any
   * credential source (anonymous use, fixtures).
   */
  private hasSession(): boolean {
    if (!this.getCookies && !this.getAuthHeaders) return true;
    const auth = this.getAuthHeaders?.() ?? {};
    const cookies = this.getCookies?.() ?? {};
    return Object.keys(auth).length > 0 || Object.keys(cookies).length > 0;
  }

  private buildHeaders(url: string, extra?: Record<string, string>): Record<string, string> {
    const auth = this.getAuthHeaders?.() ?? {};
    const cookies = this.getCookies?.();
    const hasCredentials = Object.keys(auth).length > 0 || (!!cookies && Object.keys(cookies).length > 0);
    if (hasCredentials && this.getSessionOrigin) {
      assertSameOrigin({ origin: this.getSessionOrigin() }, url);
    }
    const headers: Record<string, string> = {
      Accept: "application/vnd.api+json",
      ...(this.userAgent ? { "User-Agent": this.userAgent } : {}),
      ...auth,
      ...extra,
    };
    if (cookies && Object.keys(cookies).length > 0) {
      headers.Cookie = Object.entries(cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    }
    return headers;
  }

  resolveUrl(path: string): string {
    if (path.startsWith("http")) return path;
    const normalized = path.startsWith("/") ? path : `/${path}`;
    if (normalized.startsWith("/v1/")) {
      return `${this.baseUrl}${normalized.replace(/^\/v1/, "")}`;
    }
    return `${this.baseUrl}${normalized}`;
  }

  /** Renew the session at most once at a time, however many requests hit 401 together. */
  private async renewOnce(): Promise<boolean> {
    if (!this.onUnauthorized) return false;
    if (!this.renewing) {
      this.renewing = this.onUnauthorized().finally(() => {
        setTimeout(() => (this.renewing = null), 0);
      });
    }
    return this.renewing;
  }

  /**
   * One HTTP exchange with timeout, retry/backoff (network, 429, 5xx) and a
   * single session renewal on 401. Returns the raw Response (ok only).
   */
  async fetchRaw(
    method: string,
    path: string,
    init?: { body?: string; headers?: Record<string, string>; timeoutMs?: number; public?: boolean },
  ): Promise<Response> {
    const url = this.resolveUrl(path);
    if (!init?.public && !this.hasSession()) {
      // Signed out: say so before anything goes over the wire (no request
      // that would only come back as the HTML login page).
      throw new ImstudiumError("Not signed in to Stud.IP.", "AUTH_REQUIRED", undefined, "Run: imstudium login", {
        origin: originOf(url),
      });
    }
    let renewed = false;

    return this.gate.run(async () => {
      for (let attempt = 0; ; attempt++) {
        // Outside the try: an origin mismatch is not a network error.
        const headers = this.buildHeaders(url, init?.headers);
        let res: Response;
        try {
          res = await this.fetchImpl(url, {
            method,
            headers,
            body: init?.body,
            signal: AbortSignal.timeout(init?.timeoutMs ?? this.timeoutMs),
          });
        } catch (err) {
          if (attempt < this.retries && isNetworkError(err)) {
            await sleep(retryDelay(attempt));
            continue;
          }
          throw new ImstudiumError(
            `Network error: ${err instanceof Error ? err.message : String(err)}`,
            "NETWORK",
            undefined,
            "Check your connection. Local commands (studium, klausuren, search, today) work offline.",
          );
        }

        if (res.status === 401 && !renewed && (await this.renewOnce())) {
          renewed = true;
          continue;
        }
        if (RETRY_STATUS.has(res.status) && attempt < this.retries) {
          await res.body?.cancel().catch(() => undefined);
          await sleep(retryDelay(attempt, res));
          continue;
        }
        if (!res.ok) throw await readResponseError(res);
        return res;
      }
    });
  }

  async request<T extends JsonApiResource = JsonApiResource>(
    method: string,
    path: string,
    options?: { body?: unknown; headers?: Record<string, string>; raw?: boolean; public?: boolean },
  ): Promise<JsonApiDocument<T>> {
    const headers = { ...options?.headers };
    if (options?.body) headers["Content-Type"] = "application/vnd.api+json";
    const res = await this.fetchRaw(method, path, {
      public: options?.public,
      headers,
      body: options?.body ? JSON.stringify(options.body) : undefined,
    });

    if (options?.raw) {
      return res as unknown as JsonApiDocument<T>;
    }
    if (res.status === 204) return {} as JsonApiDocument<T>;

    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("json")) {
      await res.body?.cancel().catch(() => undefined);
      throw new ImstudiumError(
        "Expected JSON from Stud.IP but got a web page — the session has most likely expired.",
        "AUTH_REQUIRED",
        undefined,
        "Run imstudium login",
      );
    }
    return (await res.json()) as JsonApiDocument<T>;
  }

  async get<T extends JsonApiResource = JsonApiResource>(
    path: string,
    params?: JsonApiQuery | Record<string, string>,
    options?: { public?: boolean },
  ): Promise<JsonApiDocument<T>> {
    const qs = toSearchParams(params).toString();
    const url = qs ? `${path}${path.includes("?") ? "&" : "?"}${qs}` : path;
    return this.request<T>("GET", url, { public: options?.public });
  }

  /** GET a single resource; throws NOT_FOUND when data is empty. */
  async getOne<T extends JsonApiResource = JsonApiResource>(
    path: string,
    params?: JsonApiQuery,
  ): Promise<{ data: T; included: JsonApiResource[] }> {
    const doc = await this.get<T>(path, params);
    if (!doc.data || Array.isArray(doc.data)) {
      throw new ImstudiumError(`No resource at ${path}`, "NOT_FOUND", 404);
    }
    return { data: doc.data, included: doc.included ?? [] };
  }

  async head(path: string): Promise<Response> {
    return this.fetchRaw("HEAD", path);
  }

  async download(path: string): Promise<Response> {
    return this.fetchRaw("GET", path, { timeoutMs: 10 * 60_000 });
  }

  /** Follow links.next until exhausted; keeps every `included` resource. */
  async paginate<T extends JsonApiResource = JsonApiResource>(
    initialPath: string,
    params?: JsonApiQuery | Record<string, string>,
    options?: { max?: number },
  ): Promise<PageResult<T>> {
    const data: T[] = [];
    const included: JsonApiResource[] = [];
    const seen = new Set<string>();
    let total: number | undefined;
    const query = toSearchParams(params);
    if (!query.has("page[limit]")) query.set("page[limit]", "100");

    let nextPath: string | null = initialPath;
    let nextQuery: URLSearchParams = query;
    // links.next comes from the server: a page that points at itself (or a cycle)
    // must not loop forever, and no listing a student has needs 1000 pages.
    const visited = new Set<string>();
    let pages = 0;

    while (nextPath) {
      const pageKey = `${nextPath}?${nextQuery.toString()}`;
      if (visited.has(pageKey) || ++pages > MAX_PAGES) break;
      visited.add(pageKey);
      const qs = nextQuery.toString();
      const fullPath: string = qs ? `${nextPath}?${qs}` : nextPath;
      let doc: JsonApiDocument<T>;
      try {
        doc = await this.request<T>("GET", fullPath);
      } catch (e) {
        // Some Stud.IP 6 routes (e.g. /courseware-tasks) aren't paginated and answer
        // 400 "Page parameter limit is not allowed." — fetch them once, unpaged.
        if (!isPagingRejected(e) || ![...nextQuery.keys()].some((k) => k.startsWith("page["))) throw e;
        const unpaged = new URLSearchParams([...nextQuery].filter(([k]) => !k.startsWith("page[")));
        const rest = unpaged.toString();
        doc = await this.request<T>("GET", rest ? `${nextPath}?${rest}` : nextPath);
        doc = { ...doc, links: undefined };
      }
      if (Array.isArray(doc.data)) data.push(...doc.data);
      else if (doc.data) data.push(doc.data);
      for (const inc of doc.included ?? []) {
        const key = `${inc.type}:${inc.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          included.push(inc);
        }
      }
      total = doc.meta?.page?.total ?? total;
      if (options?.max && data.length >= options.max) break;

      const nextLink: string | null | undefined = doc.links?.next;
      if (!nextLink || typeof nextLink !== "string") break;

      try {
        const base = this.baseUrl.replace(/\/jsonapi\.php\/v1$/, "");
        const nextUrl = new URL(nextLink, `${base}/jsonapi.php/v1/`);
        nextPath = nextUrl.pathname.replace(/^.*\/jsonapi\.php\/v1/, "") || "/";
        nextQuery = nextUrl.searchParams;
      } catch {
        break;
      }
    }

    return { data: options?.max ? data.slice(0, options.max) : data, included, total };
  }

  async paginateAll<T extends JsonApiResource = JsonApiResource>(
    initialPath: string,
    params?: JsonApiQuery | Record<string, string>,
  ): Promise<T[]> {
    return (await this.paginate<T>(initialPath, params)).data;
  }
}

/** Stud.IP's 400 for a route that takes no `page[…]` parameters. */
export function isPagingRejected(e: unknown): boolean {
  return (
    e instanceof ImstudiumError &&
    (e.status === undefined || e.status === 400) &&
    /page parameter \w+ is not allowed/i.test(e.message)
  );
}
