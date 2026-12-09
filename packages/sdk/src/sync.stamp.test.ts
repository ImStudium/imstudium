import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stampChangeDate } from "./sync.js";

describe("stampChangeDate", () => {
  it("gives a download Stud.IP's change date", async () => {
    const f = join(await mkdtemp(join(tmpdir(), "imst-stamp-")), "a.pdf");
    await writeFile(f, "x");
    await stampChangeDate(f, "2026-10-13T20:46:24+02:00");
    expect((await stat(f)).mtime.toISOString()).toBe("2026-10-13T18:46:24.000Z");
  });

  it.each([undefined, "not a date", "2999-01-01T00:00:00Z"])("leaves the file as is for %j", async (chdate) => {
    const f = join(await mkdtemp(join(tmpdir(), "imst-stamp-")), "a.pdf");
    await writeFile(f, "x");
    const before = (await stat(f)).mtimeMs;
    await stampChangeDate(f, chdate);
    expect((await stat(f)).mtimeMs).toBe(before);
  });
});
