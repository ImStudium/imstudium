import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

/**
 * The HTTP door: the same MCP server over Streamable HTTP, for an agent that
 * cannot start a local process, such as HuggingChat. It listens on this
 * computer only (127.0.0.1) unless --host says otherwise, and every request
 * carries the door's key, as `Authorization: Bearer <key>` or in the path
 * (`/mcp/<key>`) for clients that take a URL alone. A tunnel the student runs
 * (cloudflared, tailscale funnel) makes it reachable from outside.
 */
export interface HttpOptions {
  host: string;
  port: number;
  key: string;
  keyFile?: string;
  /** --huggingchat: start a Cloudflare quick tunnel and print the HuggingChat link. */
  huggingchat?: boolean;
  /** --public-url: the student's own tunnel; with --huggingchat no quick tunnel is started. */
  publicUrl?: string;
}

export const DEFAULT_PORT = 7468;

export function keyFilePath(): string {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "imstudium", "mcp-http.key");
}

/** The door's key: IMSTUDIUM_MCP_KEY, else the key file, made once with 0600. */
export function loadOrCreateKey(file = keyFilePath()): { key: string; file?: string } {
  const fromEnv = process.env.IMSTUDIUM_MCP_KEY?.trim();
  if (fromEnv) return { key: fromEnv };
  if (existsSync(file)) {
    const key = readFileSync(file, "utf-8").trim();
    if (key.length >= 32) return { key, file };
  }
  const key = randomBytes(24).toString("base64url");
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${key}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  return { key, file };
}

export function parseHttpArgs(argv: string[]): HttpOptions {
  const value = (flag: string) => {
    const i = argv.findIndex((a) => a === flag || a.startsWith(`${flag}=`));
    if (i < 0) return undefined;
    const a = argv[i]!;
    return a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[i + 1];
  };
  const port = Number(value("--port") ?? process.env.IMSTUDIUM_MCP_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`--port must be a port number, got ${value("--port")}`);
  const host = value("--host") ?? "127.0.0.1";
  if (argv.includes("--new-key") && !process.env.IMSTUDIUM_MCP_KEY) {
    const file = keyFilePath();
    if (existsSync(file)) writeFileSync(file, "");
  }
  const { key, file } = loadOrCreateKey();
  const publicUrl = value("--public-url");
  if (publicUrl && !/^https:\/\//.test(publicUrl)) throw new Error("--public-url must be an https:// address");
  return { host, port, key, keyFile: file, huggingchat: argv.includes("--huggingchat"), publicUrl };
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The key a request carries, from the Authorization header or the path, or null. */
export function requestKey(req: Pick<IncomingMessage, "headers" | "url">): string | null {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) return auth.slice(7).trim();
  const path = (req.url ?? "").split("?")[0]!;
  const m = /^\/mcp\/([A-Za-z0-9_-]+)\/?$/.exec(path);
  return m ? m[1]! : null;
}

export function isMcpPath(url: string | undefined): boolean {
  const path = (url ?? "").split("?")[0]!;
  return path === "/mcp" || path === "/mcp/" || /^\/mcp\/[A-Za-z0-9_-]+\/?$/.test(path);
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-session-id, mcp-protocol-version, last-event-id",
  "access-control-expose-headers": "mcp-session-id",
};

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json", ...CORS });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 4 * 1024 * 1024) throw new Error("request body over 4 MB");
    chunks.push(c as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf-8");
  return text ? JSON.parse(text) : undefined;
}

export function httpHandler(opts: Pick<HttpOptions, "key">, makeServer: () => Server) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, CORS);
      res.end();
      return;
    }
    if (!isMcpPath(req.url)) return send(res, 404, { error: "not found", hint: "the MCP endpoint is /mcp" });
    const key = requestKey(req);
    if (!key || !same(key, opts.key)) {
      return send(res, 401, { jsonrpc: "2.0", error: { code: -32001, message: "This door needs its key: Authorization: Bearer <key>, or /mcp/<key>" }, id: null });
    }
    // Stateless: no sessions to keep, so GET (a standing stream) and DELETE have nothing to do.
    if (req.method !== "POST") {
      return send(res, 405, { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed: this door answers POST" }, id: null });
    }
    let body: unknown;
    try {
      body = await readJson(req);
    } catch (e) {
      return send(res, 400, { jsonrpc: "2.0", error: { code: -32700, message: `Parse error: ${(e as Error).message}` }, id: null });
    }
    const server = makeServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (e) {
      if (!res.headersSent) send(res, 500, { jsonrpc: "2.0", error: { code: -32603, message: (e as Error).message }, id: null });
    }
  };
}

export async function serveHttp(opts: HttpOptions, makeServer: () => Server): Promise<void> {
  const http = createHttpServer(httpHandler(opts, makeServer));
  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(opts.port, opts.host, () => resolve());
  });
  if (opts.huggingchat) return announceHuggingChat(opts);
  const shown = opts.host === "0.0.0.0" || opts.host === "::" ? "localhost" : opts.host;
  const url = `http://${shown}:${opts.port}/mcp`;
  process.stderr.write(
    [
      `ImStudium MCP over HTTP on ${url}`,
      `Key: ${opts.keyFile ? `in ${opts.keyFile}` : "from IMSTUDIUM_MCP_KEY"} (send it as Authorization: Bearer <key>, or use ${url}/<key>)`,
      "Served: your semester, dates, tasks, exams, search and course material. Not served: messages, forum, member lists, raw Stud.IP routes.",
      "To reach it from HuggingChat, put a tunnel in front of it: imstudium setup huggingchat",
      "",
    ].join("\n"),
  );
}

async function announceHuggingChat(opts: HttpOptions): Promise<void> {
  const { huggingChatLink, startQuickTunnel } = await import("./huggingchat.js");
  let publicUrl = opts.publicUrl;
  if (!publicUrl) {
    process.stderr.write("Opening a Cloudflare quick tunnel to the door…\n");
    const tunnel = await startQuickTunnel(opts.port);
    publicUrl = tunnel.url;
    const stop = () => {
      tunnel.child.kill();
      process.exit(0);
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    tunnel.child.once("exit", () => {
      process.stderr.write("The tunnel closed, so HuggingChat can no longer reach ImStudium. Run this again for a new link.\n");
      process.exit(1);
    });
  }
  const link = huggingChatLink(publicUrl, opts.key);
  process.stderr.write(
    [
      "",
      "ImStudium is ready for HuggingChat. Open this link, check the form and press Add:",
      "",
      `  ${link}`,
      "",
      "Then pick a model with tools in HuggingChat and ask, for example: \"What is due this week?\" or \"Explain lecture 4 of Statistik with page citations.\"",
      "",
      "What leaves this computer: the answers to what HuggingChat asks, such as your dates, exams, search hits and the pages of course material it reads.",
      "They go to Hugging Face and the model provider it picks. Messages, forum posts, member lists and your Stud.IP session never do.",
      "Course material is licensed for your own study (UrhG §60a): use it for yourself, never share the chat publicly.",
      "The link holds the door's key. Keep it to yourself; imstudium-mcp --http --huggingchat --new-key makes a new one.",
      "Stop with Ctrl+C. HuggingChat reaches ImStudium only while this runs.",
      "",
    ].join("\n"),
  );
  process.stdout.write(`${link}\n`);
}
