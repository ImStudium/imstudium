import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createServer } from "./index.js";
import { connectTools, openAiTools, parseChatArgs, PROVIDERS, runTurn, SYSTEM_PROMPT } from "./chat.js";
import { hasConsent, recordConsent, requireConsent } from "./consent.js";

describe("imstudium chat", () => {
  it("picks a provider, a model and the question", () => {
    const a = parseChatArgs(["--provider", "kiconnect", "what", "is", "due?"]);
    expect(a.provider.id).toBe("kiconnect");
    expect(a.model).toBe(PROVIDERS.kiconnect!.model);
    expect(a.question).toBe("what is due?");
    const b = parseChatArgs(["--provider", "uni", "--base-url", "http://localhost:3000/api", "--model", "m1"]);
    expect(b.provider.local).toBe(true);
    expect(b.model).toBe("m1");
    expect(() => parseChatArgs(["--provider", "nowhere"])).toThrow(/Unknown provider/);
  });

  it("runs the model's tool calls here and returns its answer", async () => {
    const client = await connectTools(() => createServer({ remote: true }));
    const tools = await openAiTools(client);
    expect(tools.map((t) => t.function.name)).not.toContain("imstudium_whoami");
    const sent: { url: string; auth: string | null; body: { messages: { role: string; content: string | null }[] } }[] = [];
    const replies = [
      { choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "imstudium", arguments: JSON.stringify({ args: ["inbox"] }) } }] } }] },
      { choices: [{ message: { role: "assistant", content: "Your messages stay on your computer." } }] },
    ];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      sent.push({ url, auth: new Headers(init.headers).get("authorization"), body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(replies[sent.length - 1]), { status: 200 });
    }) as typeof fetch;
    const messages = [{ role: "system" as const, content: SYSTEM_PROMPT }, { role: "user" as const, content: "Any new mail?" }];
    const answer = await runTurn(messages, { client, tools, fetch: fakeFetch, opts: { provider: PROVIDERS.gwdg!, model: "m", key: "k1" } });
    expect(answer).toBe("Your messages stay on your computer.");
    expect(sent[0]!.url).toBe("https://chat-ai.academiccloud.de/v1/chat/completions");
    expect(sent[0]!.auth).toBe("Bearer k1");
    const toolMsg = sent[1]!.body.messages.find((m) => m.role === "tool");
    expect(toolMsg?.content).toMatch(/stays on the student's computer/);
    await client.close();
  });

  it("names a refused key with the way to get one", async () => {
    const client = await connectTools(() => createServer({ remote: true }));
    const fakeFetch = (async () => new Response("no", { status: 401 })) as unknown as typeof fetch;
    await expect(
      runTurn([{ role: "user", content: "hi" }], { client, tools: [], fetch: fakeFetch, opts: { provider: PROVIDERS.gwdg!, model: "m", key: "bad" } }),
    ).rejects.toThrow(/refused the key/);
    await client.close();
  });
});

describe("risk consent", () => {
  const file = () => join(mkdtempSync(join(tmpdir(), "ims-consent-")), "consent.json");

  it("is asked once and kept with 0600", async () => {
    const f = file();
    expect(hasConsent("huggingchat", f)).toBe(false);
    recordConsent("huggingchat", f);
    expect(hasConsent("huggingchat", f)).toBe(true);
    expect(statSync(f).mode & 0o777).toBe(0o600);
    await expect(requireConsent({ id: "huggingchat", recipient: "x" }, { file: f })).resolves.toBeUndefined();
  });

  it("refuses without a terminal or --accept-risk, and records --accept-risk", async () => {
    const f = file();
    const err = process.stderr.write;
    process.stderr.write = (() => true) as typeof process.stderr.write;
    try {
      if (!process.stdin.isTTY) await expect(requireConsent({ id: "huggingchat", recipient: "x" }, { file: f })).rejects.toThrow(/Not confirmed/);
      await requireConsent({ id: "huggingchat", recipient: "x" }, { file: f, accept: true });
    } finally {
      process.stderr.write = err;
    }
    expect(hasConsent("huggingchat", f)).toBe(true);
  });
});
