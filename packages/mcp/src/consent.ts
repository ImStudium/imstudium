import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { keyFilePath } from "./http.js";

/**
 * Before any page of course material leaves the student's computer for a
 * service outside the university, the student reads what that means and says
 * yes once per service. The answer is kept beside the door's key.
 */
export const CONSENT_VERSION = 1;

export interface ConsentTarget {
  id: string;
  /** Who receives the pages, in the words the student reads. */
  recipient: string;
}

export function consentFile(): string {
  return join(dirname(keyFilePath()), "consent.json");
}

type Store = Record<string, { version: number; acceptedAt: string }>;

function readStore(file = consentFile()): Store {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf-8")) as Store) : {};
  } catch {
    return {};
  }
}

export function hasConsent(id: string, file = consentFile()): boolean {
  return readStore(file)[id]?.version === CONSENT_VERSION;
}

export function recordConsent(id: string, file = consentFile(), now = new Date()): void {
  const store = readStore(file);
  store[id] = { version: CONSENT_VERSION, acceptedAt: now.toISOString() };
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
}

export function riskNotice(target: ConsentTarget): string {
  return [
    "",
    `Before you continue: the pages ${target.recipient} reads leave your computer.`,
    "",
    "  Each answer sends what the model asked for: your dates, exams, search hits, and the pages of course material it opens.",
    `  They go to ${target.recipient}, outside your university's contract, and stay in the chat history there until you delete them.`,
    "  Lecture slides and scripts belong to their authors. German universities mostly hold that copying them into an AI service",
    "  is not covered by §60a UrhG, and many advise against US services. Check your university's and your Lehrstuhl's rules.",
    "  Messages, forum posts, member lists and your Stud.IP session never leave your computer.",
    "",
    "  Safer: imstudium chat --provider gwdg | kiconnect | ollama keeps the pages with your university or on this computer.",
    "",
  ].join("\n");
}

/**
 * Resolves when the student has agreed, now or before; throws when they have not.
 * `accept` (--accept-risk) agrees without asking, for scripts.
 */
export async function requireConsent(target: ConsentTarget, opts: { accept?: boolean; file?: string } = {}): Promise<void> {
  const file = opts.file ?? consentFile();
  if (hasConsent(target.id, file)) return;
  process.stderr.write(riskNotice(target));
  if (opts.accept) {
    recordConsent(target.id, file);
    return;
  }
  if (!process.stdin.isTTY) {
    throw new Error("Not confirmed. Run this in a terminal and type yes, or pass --accept-risk once you have read the notice above.");
  }
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const answer = (await rl.question("Type yes to continue: ")).trim().toLowerCase();
  rl.close();
  if (answer !== "yes" && answer !== "ja") throw new Error("Not confirmed, so nothing was opened.");
  recordConsent(target.id, file);
}
