import { describe, expect, it } from "vitest";
import { instanceUrls } from "./config.js";

// Synthetic hosts: any university's Stud.IP, however the student pastes its address.
describe("instanceUrls", () => {
  it("origin, bare host, API URL and a page URL all give origin + /jsonapi.php/v1", () => {
    const want = { instanceOrigin: "https://studip.a.example", baseUrl: "https://studip.a.example/jsonapi.php/v1" };
    expect(instanceUrls("https://studip.a.example")).toEqual(want);
    expect(instanceUrls("https://studip.a.example/")).toEqual(want);
    expect(instanceUrls("studip.a.example")).toEqual(want);
    expect(instanceUrls("https://studip.a.example/jsonapi.php/v1")).toEqual(want);
    expect(instanceUrls("https://studip.a.example/dispatch.php/my_courses")).toEqual(want);
  });

  it("keeps a Stud.IP that lives under a path", () => {
    expect(instanceUrls("https://uni.b.example/studip/jsonapi.php/v1/")).toEqual({
      instanceOrigin: "https://uni.b.example/studip",
      baseUrl: "https://uni.b.example/studip/jsonapi.php/v1",
    });
    expect(instanceUrls("https://uni.b.example/studip/index.php")).toEqual({
      instanceOrigin: "https://uni.b.example/studip",
      baseUrl: "https://uni.b.example/studip/jsonapi.php/v1",
    });
  });

  it("refuses plain http (the session would travel unencrypted) and non-URLs", () => {
    expect(() => instanceUrls("http://studip.a.example")).toThrow(/https/);
    expect(() => instanceUrls("https://")).toThrow();
  });
});
