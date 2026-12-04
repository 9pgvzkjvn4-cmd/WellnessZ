import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as v from "../../src/lib/validation";
import conditions from "../../seed/conditions.json";
import advisor from "../../seed/advisor.json";

/* Non-negotiable rule: health answers stay in the browser. No API schema accepts condition or flag ids. */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const list = (x: Any, k: string): Any[] => (Array.isArray(x) ? x : x[k]);

describe("privacy of advisor answers", () => {
  const conditionIds = list(conditions, "conditions").map((c) => c.id);
  const flagIds = list(advisor, "flags").map((f) => f.id);

  it("rejects condition or flag ids sent to the pathway route", () => {
    expect(v.pathwaySchema.safeParse({ workspace: "prana-studio", packageIds: ["P1"] }).success).toBe(true);
    expect(v.pathwaySchema.safeParse({ workspace: "prana-studio", packageIds: ["P1"], conditions: conditionIds }).success).toBe(false);
    expect(v.pathwaySchema.safeParse({ workspace: "prana-studio", packageIds: ["P1"], flags: flagIds }).success).toBe(false);
    expect(v.pathwaySchema.safeParse({ workspace: "prana-studio", packageIds: [conditionIds[0]] }).success).toBe(false);
    expect(v.pathwaySchema.safeParse({ workspace: "prana-studio", packageIds: [flagIds[0]] }).success).toBe(false);
  });

  it("every request schema is strict", () => {
    for (const [name, s] of Object.entries(v)) {
      if (!name.endsWith("Schema")) continue;
      const r = (s as Any).safeParse({ workspace: "prana-studio", conditions: ["c1"] });
      expect(r.success, name).toBe(false);
    }
  });

  it("no API route reads conditions, flags or advisor answers", () => {
    const dir = path.join(__dirname, "../../src/app/api");
    const files: string[] = [];
    const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name))));
    walk(dir);
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""); // code only, not comments
      expect(src, f).not.toMatch(/\b(conditions|flags|safetyFlag|SafetyFlag|condition)\b/);
      expect(src, f).not.toMatch(/req\.json\(\)/); // every body goes through a strict schema via parseJson
    }
  });
});
