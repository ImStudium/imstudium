import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { keyFilePath } from "./http.js";

/**
 * `imstudium chat`: a chat in the terminal whose model runs where the student
 * chooses (their university's AI service or a model on this computer) and
 * whose tools run here. The pages a tool reads go only to that model, so with
 * a university endpoint they stay under the university's contract, and with a
 * local model they never leave the machine.
 */
export interface Provider {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  /** Where the pages go, as the student reads it. */
  where: string;
  /** How to get a key, or null when none is needed. */
  keyHint: string | null;
  /** Local models see every read-only tool; remote ones the narrower HTTP profile. */
  local: boolean;
}

export const PROVIDERS: Record<string, Provider> = {
  gwdg: {
    id: "gwdg",
    label: "GWDG Chat AI (Academic Cloud)",
    baseUrl: "https://chat-ai.academiccloud.de/v1",
    model: "qwen3-30b-a3b-instruct-2507",
    where: "GWDG in Göttingen, under the Academic Cloud terms of your university",
    keyHint: "Book an API key with the KISSKI LLM Service form under your Academic Cloud email (docs.ai.gwdg.de), then: imstudium chat --provider gwdg --set-key. Without a key, imstudium setup gwdg puts ImStudium into the Chat AI web page instead",
    local: false,
  },
  kiconnect: {
    id: "kiconnect",
    label: "KI:connect.nrw",
    baseUrl: "https://chat.kiconnect.nrw/api/v1",
    model: "OpenAI GPT OSS 120B",
    where: "KI:connect.nrw, run by RWTH Aachen under your university's contract",
    keyHint: "Create a key in KI:connect.nrw under API-Schl\u00fcsselverwaltung (your university must allow it; keys last a month), then: imstudium chat --provider kiconnect --set-key",
    local: false,
  },
  ollama: {
    id: "ollama",
    label: "Ollama on this computer",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen3:8b",
    where: "this computer",
    keyHint: null,
    local: true,
  },
};

export interface ChatOptions {
  provider: Provider;
  model: string;
  key: string | null;
  question?: string;
}

export function parseChatArgs(argv: string[]): { provider: Provider; model: string; setKey: boolean; question?: string } {
  const value = (flag: string) => {
    const i = argv.findIndex((a) => a === flag || a.startsWith(`${flag}=`));
    if (i < 0) return undefined;
    const a = argv[i]!;
    return a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[i + 1];
  };
  const id = value("--provider") ?? process.env.IMSTUDIUM_CHAT_PROVIDER ?? "gwdg";
  const baseUrl = value("--base-url");
  let provider = PROVIDERS[id];
  if (!provider) {
    if (!baseUrl) throw new Error(`Unknown provider "${id}". Choose ${Object.keys(PROVIDERS).join(", ")}, or give any OpenAI-compatible endpoint with --base-url (Open WebUI, HAWKI, your own).`);
    const local = /^(localhost|127\.|\[::1\])/.test(new URL(baseUrl).host);
    provider = { id, label: id, baseUrl, model: "", where: local ? "this computer" : new URL(baseUrl).host, keyHint: local ? null : `imstudium chat --provider ${id} --base-url ${baseUrl} --set-key`, local };
  } else if (baseUrl) {
    provider = { ...provider, baseUrl };
  }
  const model = value("--model") ?? process.env.IMSTUDIUM_CHAT_MODEL ?? provider.model;
  if (!model) throw new Error("Name the model with --model, for example --model llama3.3:70b");
  const flags = new Set(["--provider", "--base-url", "--model"]);
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (flags.has(a)) {
      i++;
      continue;
    }
    if (a.startsWith("--")) continue;
    words.push(a);
  }
  return { provider, model, setKey: argv.includes("--set-key"), question: words.join(" ").trim() || undefined };
}

export function chatKeyFile(providerId: string): string {
  return join(dirname(keyFilePath()), "chat", `${providerId.replace(/[^a-z0-9_-]/gi, "_")}.key`);
}

export function loadChatKey(providerId: string): string | null {
  const env = process.env.IMSTUDIUM_CHAT_KEY?.trim();
  if (env) return env;
  const file = chatKeyFile(providerId);
  return existsSync(file) ? readFileSync(file, "utf-8").trim() || null : null;
}

export function saveChatKey(providerId: string, key: string): string {
  const file = chatKeyFile(providerId);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${key.trim()}\n`, { mode: 0o600 });
  return file;
}

export const SYSTEM_PROMPT = [
  "You help one student study from their own Stud.IP semester through the ImStudium tools.",
  "Start a new topic with the imstudium tool and [\"context\"] when you need the semester, dates or what is due.",
  "Answer course questions from the student's own material: search first (imstudium [\"search\", words]), then read the page with studium_read_material.",
  "Cite every fact from material as: course · file · page. Say plainly when the material does not cover something; never guess what a lecture says.",
  "Formulas in extracted text are model output: say so when you copy one.",
  "Help the student learn; never write graded work for submission.",
  "Answer in the student's language.",
].join(" ");

interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}
interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

const MAX_TOOL_TEXT = 24_000;
const MAX_ROUNDS = 8;

export async function connectTools(makeServer: () => Server): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await makeServer().connect(serverSide);
  const client = new Client({ name: "imstudium-chat", version: "1" });
  await client.connect(clientSide);
  return client;
}

export async function openAiTools(client: Client) {
  const { tools } = await client.listTools();
  return tools.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description ?? "", parameters: t.inputSchema },
  }));
}

type Fetch = typeof fetch;

/** One turn: the model may call tools up to MAX_ROUNDS times before it answers. */
export async function runTurn(
  messages: Message[],
  ctx: { client: Client; tools: Awaited<ReturnType<typeof openAiTools>>; opts: ChatOptions; fetch?: Fetch; onTool?: (name: string, args: string) => void },
): Promise<string> {
  const doFetch = ctx.fetch ?? fetch;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await doFetch(`${ctx.opts.provider.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(ctx.opts.key ? { authorization: `Bearer ${ctx.opts.key}` } : {}) },
      body: JSON.stringify({ model: ctx.opts.model, messages, tools: ctx.tools, tool_choice: "auto", temperature: 0.2 }),
    });
    if (!res.ok) {
      const text = (await res.text()).slice(0, 400);
      if (res.status === 401 || res.status === 403) throw new Error(`${ctx.opts.provider.label} refused the key (${res.status}). ${ctx.opts.provider.keyHint ?? ""}`);
      if (res.status === 404 && /model/i.test(text)) throw new Error(`${ctx.opts.provider.label} has no model "${ctx.opts.model}". Pick one with --model. ${text}`);
      throw new Error(`${ctx.opts.provider.label} answered ${res.status}: ${text}`);
    }
    const body = (await res.json()) as { choices?: { message?: Message }[] };
    const msg = body.choices?.[0]?.message;
    if (!msg) throw new Error(`${ctx.opts.provider.label} sent no answer`);
    messages.push({ role: "assistant", content: msg.content ?? null, ...(msg.tool_calls?.length ? { tool_calls: msg.tool_calls } : {}) });
    if (!msg.tool_calls?.length) return msg.content ?? "";
    for (const call of msg.tool_calls) {
      ctx.onTool?.(call.function.name, call.function.arguments);
      let args: Record<string, unknown> = {};
      try {
        args = call.function.arguments ? (JSON.parse(call.function.arguments) as Record<string, unknown>) : {};
      } catch {
        messages.push({ role: "tool", tool_call_id: call.id, content: "The arguments were not valid JSON. Send them again as a JSON object." });
        continue;
      }
      const result = await ctx.client.callTool({ name: call.function.name, arguments: args });
      const text = ((result.content as { type: string; text?: string }[]) ?? [])
        .map((c) => (c.type === "text" ? c.text ?? "" : `[${c.type}]`))
        .join("\n");
      messages.push({ role: "tool", tool_call_id: call.id, content: text.length > MAX_TOOL_TEXT ? `${text.slice(0, MAX_TOOL_TEXT)}\n[cut at ${MAX_TOOL_TEXT} characters: ask for one page]` : text });
    }
  }
  return "I stopped after eight tool calls without an answer. Ask a narrower question, for example about one lecture.";
}

export async function runChat(argv: string[], makeServer: (local: boolean) => Server): Promise<void> {
  const parsed = parseChatArgs(argv);
  const { provider } = parsed;
  if (parsed.setKey) {
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    const key = (await rl.question(`API key for ${provider.label}: `)).trim();
    rl.close();
    if (!key) throw new Error("No key given, nothing saved.");
    process.stderr.write(`Saved in ${saveChatKey(provider.id, key)} (0600).\n`);
    return;
  }
  const key = loadChatKey(provider.id);
  if (!key && provider.keyHint) throw new Error(`No API key for ${provider.label}. ${provider.keyHint}`);
  const opts: ChatOptions = { provider, model: parsed.model, key, question: parsed.question };
  const client = await connectTools(() => makeServer(provider.local));
  const tools = await openAiTools(client);
  const messages: Message[] = [{ role: "system", content: SYSTEM_PROMPT }];
  const onTool = (name: string, args: string) => process.stderr.write(`  · ${name} ${args.length > 120 ? `${args.slice(0, 120)}…` : args}\n`);
  process.stderr.write(`ImStudium chat · ${provider.label} · ${opts.model}\n${provider.local ? "Pages the model reads stay on this computer." : `Pages the model reads go to ${provider.where}.`}\n`);
  const ask = async (q: string) => {
    messages.push({ role: "user", content: q });
    const answer = await runTurn(messages, { client, tools, opts, onTool });
    process.stdout.write(`\n${answer.trim()}\n\n`);
  };
  if (opts.question) {
    await ask(opts.question);
    await client.close();
    return;
  }
  process.stderr.write("Ask about your semester. An empty line or Ctrl+D ends the chat.\n\n");
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    for (;;) {
      const q = (await rl.question("> ")).trim();
      if (!q) break;
      try {
        await ask(q);
      } catch (e) {
        process.stderr.write(`${(e as Error).message}\n`);
      }
    }
  } catch {
    // Ctrl+D
  } finally {
    rl.close();
    await client.close();
  }
}
