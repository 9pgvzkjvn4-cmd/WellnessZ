import { describe, expect, it } from "vitest";
import path from "node:path";
import { parseRange, resolveMedia } from "../../src/lib/media";

describe("media range parsing", () => {
  it("parses open and closed ranges", () => {
    expect(parseRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=500-", 1000)).toEqual({ start: 500, end: 999 });
    expect(parseRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange(null, 1000)).toBe("none");
  });
  it("rejects unsatisfiable ranges", () => {
    expect(parseRange("bytes=2000-", 1000)).toBeNull();
    expect(parseRange("bytes=5-1", 1000)).toBeNull();
    expect(parseRange("items=0-1", 1000)).toBeNull();
  });
  it("never resolves outside the media folder", () => {
    const dir = path.join(__dirname, "../../media");
    expect(resolveMedia(dir, ["..", "package.json"])).toBeNull();
    expect(resolveMedia(dir, ["poses", "..", "..", "package.json"])).toBeNull();
    expect(resolveMedia(dir, ["poses", "tadasana.png"])).not.toBeNull();
  });
});

import { requestOrigin } from "../../src/lib/http";
describe("requestOrigin", () => {
  it("uses the Host header, not the bind address", () => {
    const r = new Request("http://0.0.0.0:3000/d/x", { headers: { host: "localhost:3000" } });
    expect(requestOrigin(r)).toBe("http://localhost:3000");
  });
  it("honours a reverse proxy", () => {
    const r = new Request("http://0.0.0.0:3000/d/x", { headers: { host: "app:3000", "x-forwarded-host": "demo.example.com", "x-forwarded-proto": "https" } });
    expect(requestOrigin(r)).toBe("https://demo.example.com");
  });
});
