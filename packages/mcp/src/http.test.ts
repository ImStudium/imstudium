import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer as createHttp, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer } from "./index.js";
import { httpHandler, isMcpPath, requestKey } from "./http.js";
import { huggingChatLink, tunnelUrlFrom } from "./huggingchat.js";
import { refuseArgs } from "./cli-bridge.js";

const KEY = "k".repeat(32);
let http: HttpServer;
let base = "";

beforeAll(async () => {
  http = createHttp(httpHandler({ key: KEY }, () => createServer({ remote: true })));
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => http.close(() => r())));

const rpc = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
  });
const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } };

describe("HTTP door", () => {
  it("refuses a request without the key", async () => {
    expect((await rpc(`${base}/mcp`, init)).status).toBe(401);
    expect((await rpc(`${base}/mcp/wrong`, init)).status).toBe(401);
    expect((await rpc(`${base}/elsewhere`, init, { authorization: `Bearer ${KEY}` })).status).toBe(404);
  });

  it("answers the handshake with the key in the header or the path", async () => {
    const a = await rpc(`${base}/mcp`, init, { authorization: `Bearer ${KEY}` });
    expect(a.status).toBe(200);
    expect(((await a.json()) as { result: { serverInfo: { name: string } } }).result.serverInfo.name).toBe("imstudium");
    const b = await rpc(`${base}/mcp/${KEY}`, init);
    expect(b.status).toBe(200);
  });

  it("lets a public page reach it from the browser (GWDG Chat AI)", async () => {
    const res = await fetch(`${base}/mcp`, { method: "OPTIONS", headers: { origin: "https://chat-ai.academiccloud.de", "access-control-request-private-network": "true" } });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-private-network")).toBe("true");
    expect(res.headers.get("access-control-allow-headers")).toMatch(/authorization/);
  });

  it("lists only the remote tools", async () => {
    const res = await rpc(`${base}/mcp/${KEY}`, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    const names = ((await res.json()) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
    expect(names).toContain("studium_read_material");
    expect(names).not.toContain("imstudium_whoami");
    expect(names).not.toContain("imstudium_list_courses");
  });

  it("refuses a local-only tool by name", async () => {
    const res = await rpc(`${base}/mcp/${KEY}`, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "imstudium_whoami", arguments: {} } });
    const body = (await res.json()) as { result: { isError: boolean; content: { text: string }[] } };
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0]!.text).toMatch(/stays on this computer/);
  });
});

describe("remote door commands", () => {
  it.each([["inbox"], ["message", "1"], ["forum", "stat"], ["people", "stat"], ["api", "/users/me"], ["routes", "forum"], ["feed"]])("keeps %s local", (...args) => {
    expect(refuseArgs(args, { remote: true })?.code).toBe("WRITE_NOT_ALLOWED");
    expect(refuseArgs(args)).toBeNull();
  });
  it.each([["context"], ["today"], ["search", "x"], ["klausuren"], ["news", "stat"]])("serves %s", (...args) => {
    expect(refuseArgs(args, { remote: true })).toBeNull();
  });
});

describe("HuggingChat link", () => {
  it("carries the door's url with its key", () => {
    const link = huggingChatLink("https://a-b.trycloudflare.com/", KEY);
    const u = new URL(link);
    expect(u.origin + u.pathname).toBe("https://huggingface.co/chat/");
    expect(u.searchParams.get("mcp")).toBe(`https://a-b.trycloudflare.com/mcp/${KEY}`);
    expect(u.searchParams.get("mcp_name")).toBe("ImStudium");
  });
  it("reads the tunnel address from cloudflared's output", () => {
    expect(tunnelUrlFrom("INF |  https://quiet-river-12.trycloudflare.com  |")).toBe("https://quiet-river-12.trycloudflare.com");
    expect(tunnelUrlFrom("nothing yet")).toBeNull();
  });
  it("parses keys and paths", () => {
    expect(requestKey({ headers: { authorization: "Bearer abc" }, url: "/mcp" })).toBe("abc");
    expect(requestKey({ headers: {}, url: "/mcp/abc_-1?x=1" })).toBe("abc_-1");
    expect(isMcpPath("/mcp/")).toBe(true);
    expect(isMcpPath("/mcpx")).toBe(false);
  });
});
