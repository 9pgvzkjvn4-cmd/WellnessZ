import fs from "node:fs";
import path from "node:path";

export const MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".vtt": "text/vtt; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".json": "application/json",
};

/** Resolves a media path safely inside the media folder, or null. */
export function resolveMedia(mediaDir: string, parts: string[]): string | null {
  if (parts.some((p) => p === ".." || p.includes("\0") || p.startsWith("."))) return null;
  const full = path.resolve(mediaDir, ...parts);
  if (!full.startsWith(path.resolve(mediaDir) + path.sep)) return null;
  if (!MIME[path.extname(full).toLowerCase()]) return null;
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
  return full;
}

/** Parses a single "bytes=start-end" range. Returns null for an unsatisfiable range. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | "none" | null {
  if (!header) return "none";
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null;
  let start: number;
  let end: number;
  if (m[1] === "" && m[2] === "") return null;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start > end || start >= size) return null;
  return { start, end };
}
