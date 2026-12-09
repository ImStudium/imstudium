import { describe, expect, it } from "vitest";
import { idPart, instanceUrls } from "./config.js";
import { semesterSlug } from "./semesters.js";

describe("semester folder names from the instance", () => {
  it("keeps the usual titles", () => {
    expect(semesterSlug("WS 2026/27")).toBe("WS2026-27");
    expect(semesterSlug("SS 2026")).toBe("SS2026");
  });
  it.each(["..", ".", "../../x", "a\\b", "/", "WS 2026/../.."])("never yields a path from %j", (title) => {
    const slug = semesterSlug(title);
    expect(slug).toMatch(/^[\p{L}\p{N}_-]+$/u);
  });
});

describe("instance URLs", () => {
  it.each([
    "https://uni.example/$(touch x)",
    "https://uni.example/a`b`",
    "https://uni.example/a;b",
  ])("refuses shell or dot characters in the path: %s", (url) => {
    expect(() => instanceUrls(url)).toThrow();
  });
  it("refuses credentials in the URL", () => {
    expect(() => instanceUrls("https://user:pw@uni.example")).toThrow();
  });
  it("keeps a plain path root", () => {
    expect(instanceUrls("https://uni.example/studip").instanceOrigin).toBe("https://uni.example/studip");
  });
});

describe("server ids in file names", () => {
  it("strips separators and dots", () => {
    expect(idPart("../../etc/passwd", 12)).toBe("______etc_pa");
    expect(idPart("abc123", 6)).toBe("abc123");
    expect(idPart("", 6)).toBe("_");
  });
});
