/**
 * Copy lint (non-negotiable product rule): user-facing copy never says cure, treat, heal or reverse.
 * Scans pages, components, seed content, episode scripts and captions. The disclaimer is the only
 * exception, and it lives in one place: src/lib/disclaimer.ts (plus the "disclaimer" field of catalog.json).
 * Exits with code 1 when a forbidden word is found.
 */
import fs from "node:fs";
import path from "node:path";

export const FORBIDDEN = /\b(cure[sd]?|curing|treat(s|ed|ing)?|heal(s|ed|ing)?|revers(e|es|ed|ing))\b/i;

const ROOT = path.resolve(__dirname, "..");
const INCLUDE = [
  { dir: "src/app", ext: [".tsx", ".ts"] },
  { dir: "src/components", ext: [".tsx", ".ts"] },
  { dir: "seed", ext: [".json"] },
  { dir: "studio/scripts", ext: [".json"] },
  { dir: "media/episodes", ext: [".vtt", ".json"] },
  { dir: "docs", ext: [".md"] },
];
const EXEMPT_FILES = new Set(["src/lib/disclaimer.ts"]);

function walk(dir: string, ext: string[], out: string[] = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out);
    else if (ext.includes(path.extname(e.name))) out.push(p);
  }
  return out;
}

export function lintText(rel: string, text: string): string[] {
  const problems: string[] = [];
  let body = text;
  if (rel.endsWith("seed/catalog.json")) {
    const json = JSON.parse(text);
    delete json.disclaimer;
    body = JSON.stringify(json, null, 2);
  }
  body.split("\n").forEach((line, i) => {
    const m = FORBIDDEN.exec(line);
    if (m) problems.push(`${rel}:${i + 1}: "${m[0]}" → use "supports", "helps manage" or "for wellbeing"`);
  });
  return problems;
}

export function runCopyLint(): string[] {
  const problems: string[] = [];
  for (const { dir, ext } of INCLUDE) {
    for (const file of walk(path.join(ROOT, dir), ext)) {
      const rel = path.relative(ROOT, file);
      if (EXEMPT_FILES.has(rel)) continue;
      problems.push(...lintText(rel, fs.readFileSync(file, "utf8")));
    }
  }
  return problems;
}

if (require.main === module) {
  const problems = runCopyLint();
  if (problems.length) {
    console.error("Copy lint failed: forbidden claim words in user-facing copy\n" + problems.join("\n"));
    process.exit(1);
  }
  console.log("Copy lint passed: no cure, treat, heal or reverse claims outside the disclaimer.");
}
