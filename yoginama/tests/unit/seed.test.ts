import { describe, expect, it } from "vitest";
import catalog from "../../seed/catalog.json";
import conditions from "../../seed/conditions.json";
import advisor from "../../seed/advisor.json";
import poses from "../../seed/poses.json";
import library from "../../seed/library.json";
import workspaces from "../../seed/workspaces.json";
import fs from "node:fs";
import path from "node:path";

/* Step 1 "Done when": the seed holds 10 packages, 92 episodes, 17 conditions, 19 flags, 36 poses, 35 practices, 69 videos, 3 workspaces. */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const asList = (x: Any, key: string): Any[] => (Array.isArray(x) ? x : x[key]);

describe("seed content", () => {
  it("has the catalogue counts from the specification", () => {
    const pk = (catalog as Any).packages as Any[];
    expect(pk).toHaveLength(10);
    expect(pk.map((p) => p.episodes.length)).toEqual([10, 10, 8, 8, 10, 10, 8, 10, 8, 10]);
    expect(pk.reduce((n, p) => n + p.episodes.length, 0)).toBe(92);
  });

  it("has 17 conditions, 19 safety flags, 36 poses, 35 practices, 69 videos and 3 workspaces", () => {
    expect(asList(conditions, "conditions")).toHaveLength(17);
    expect(asList(advisor, "flags")).toHaveLength(19);
    expect(asList(poses, "poses")).toHaveLength(36);
    expect(asList(library, "practices")).toHaveLength(35);
    expect(asList(library, "practices").reduce((n: number, p: Any) => n + p.videos.length, 0)).toBe(69);
    expect(asList(workspaces, "workspaces")).toHaveLength(3);
  });

  it("has an illustration for every pose", () => {
    for (const p of asList(poses, "poses")) {
      expect(fs.existsSync(path.join(__dirname, "../../media/poses", `${p.key}.png`)), p.key).toBe(true);
    }
  });

  it("uses the section 11 defaults: INR 1,499 sample price, 30% off a bundle of three", () => {
    expect((catalog as Any).currency).toBe("INR");
    expect((catalog as Any).samplePriceCents).toBe(149900);
    expect((catalog as Any).bundleDiscountPct).toBe(30);
  });
});
