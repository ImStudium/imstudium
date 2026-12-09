import { describe, expect, it } from "vitest";
import type { StudIpClient } from "./client.js";
import { fileMediaKind, parseSkipKinds, SyncEngine } from "./sync.js";

describe("fileMediaKind", () => {
  it("MIME type first, then the extension", () => {
    expect(fileMediaKind("Vorlesung 01.mp4")).toBe("video");
    expect(fileMediaKind("Kapitel 2.MOV")).toBe("video");
    expect(fileMediaKind("aufzeichnung", "video/webm")).toBe("video");
    expect(fileMediaKind("Podcast.m4a")).toBe("audio");
    expect(fileMediaKind("whatever.bin", "audio/mpeg")).toBe("audio");
    expect(fileMediaKind("Folien.pdf", "application/pdf")).toBeNull();
    expect(fileMediaKind("Blatt 3.mp4.pdf")).toBeNull();
    expect(fileMediaKind("README")).toBeNull();
  });
});

describe("parseSkipKinds", () => {
  it("reads lists, media, none and reports unknown words", () => {
    expect(parseSkipKinds("video")).toEqual({ kinds: ["video"], unknown: [] });
    expect(parseSkipKinds(" Audio , video ")).toEqual({ kinds: ["video", "audio"], unknown: [] });
    expect(parseSkipKinds("media")).toEqual({ kinds: ["video", "audio"], unknown: [] });
    expect(parseSkipKinds("none")).toEqual({ kinds: [], unknown: [] });
    expect(parseSkipKinds("")).toEqual({ kinds: [], unknown: [] });
    expect(parseSkipKinds(["video", "slides"])).toEqual({ kinds: ["video"], unknown: ["slides"] });
  });
});

describe("SyncEngine with skip", () => {
  function engineWith(files: Array<{ id: string; name: string; mime?: string; size?: number }>) {
    const engine = new SyncEngine({} as StudIpClient);
    // Synthetic course and files; the engine's two data sources stubbed.
    Object.assign(engine as unknown as Record<string, unknown>, {
      courses: {
        getMe: async () => ({ id: "u1" }),
        resolveSemesterContext: async () => null,
        listMine: async () => [{ id: "c1", type: "courses", attributes: { title: "Beispielkurs" } }],
      },
      files: {
        listAllFileRefs: async () =>
          files.map((f) => ({ id: f.id, type: "file-refs", attributes: { name: f.name, "mime-type": f.mime, filesize: f.size, chdate: "2026-10-01T10:00:00+02:00" } })),
        listAllFolders: async () => [],
        folderPathMap: () => new Map(),
      },
    });
    return engine;
  }

  const FILES = [
    { id: "f1", name: "Folien 01.pdf", mime: "application/pdf", size: 1_000 },
    { id: "f2", name: "Vorlesung 01.mp4", mime: "video/mp4", size: 250_000_000 },
    { id: "f3", name: "Interview.mp3", mime: "audio/mpeg", size: 5_000_000 },
  ];

  it("leaves skipped kinds on Stud.IP and counts them", async () => {
    const report = await engineWith(FILES).sync({ outputDir: "/nonexistent-imstudium-test", dryRun: true, skip: ["video"] });
    expect(report.downloaded).toBe(2);
    expect(report.excluded).toBe(1);
    expect(report.excludedBytes).toBe(250_000_000);
    expect(report.files.find((f) => f.fileRefId === "f2")?.action).toBe("exclude");
    expect(report.files.find((f) => f.fileRefId === "f3")?.action).toBe("download");
  });

  it("without skip everything is downloaded as before", async () => {
    const report = await engineWith(FILES).sync({ outputDir: "/nonexistent-imstudium-test", dryRun: true });
    expect(report.downloaded).toBe(3);
    expect(report.excluded).toBe(0);
  });
});
