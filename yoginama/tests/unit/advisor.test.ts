import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { actionLetter, judge, runAdvisor } from "../../src/lib/advisor";
import { advisorDataFromSeed } from "../../src/lib/advisor/fromSeed";

const seed = (n: string) => JSON.parse(fs.readFileSync(path.join(__dirname, "../../seed", n), "utf8"));
const data = advisorDataFromSeed(seed("conditions.json"), seed("advisor.json").flags, seed("catalog.json").packages);

// Appendix C reference test cases: conditions ticked, flags ticked, expected steps of the main condition.
const CASES: [string[], string[], string][] = [
  [["back"], [], "K K K K K K K K K K"],
  [["back", "htn"], [], "K K K K K K K K K K"],
  [["back"], ["pregnant"], "M M M M K M S M M M"],
  [["htn"], [], "K K K K M K K"],
  [["anxiety"], ["pregnant"], "K K M M K K M"],
  [["diabetes"], ["eyes"], "K M K K M K K K"],
  [["gut"], ["hernia", "period"], "M K K K K K S K"],
  [["knee"], ["osteo"], "K K K K K K K"],
  [["asthma"], ["panic"], "K K K K K K K"],
  [["sleep"], ["bp", "glucose"], "K M M K K K"],
  [["weight"], ["heart", "knees"], "S K K M K S K K"],
  [["pcos"], ["period", "hyper"], "K K K K K K K K K"],
];

describe("Pathway Advisor reference cases (Appendix C)", () => {
  for (const [conditions, flags, expected] of CASES) {
    it(`${conditions.join(", ")} / ${flags.join(", ") || "none"} → ${expected}`, () => {
      const r = runAdvisor(data, { conditions, flags, experience: "some" });
      expect(r.steps.map((s) => actionLetter(s.action)).join(" ")).toBe(expected);
    });
  }
});

describe("advisor rules", () => {
  it("a Skip from any flag wins over a Modify, whatever the order", () => {
    const mod = { rules: { prone: ["mod", "gentle"] as [string, string] } };
    const skip = { rules: { prone: ["skip", "not now"] as [string, string] } };
    expect(judge({ tags: ["prone"] }, [mod, skip])).toEqual({ action: "skip", why: ["not now"] });
    expect(judge({ tags: ["prone"] }, [skip, mod])).toEqual({ action: "skip", why: ["not now"] });
  });

  it("low back pain plus high blood pressure recommends Healthy Back, then Heart and Pressure Balance", () => {
    const r = runAdvisor(data, { conditions: ["back", "htn"], flags: [], experience: "new" });
    expect(r.packages.slice(0, 2)).toEqual(["P1", "P4"]);
    expect(r.steps.every((s) => s.action === "keep")).toBe(true);
    expect(r.plan[0].packageId).toBe("P10");
    expect(r.plan[1]).toMatchObject({ packageId: "P1", weeks: "Weeks 3–8" });
    expect(r.plan[2]).toMatchObject({ packageId: "P4", weeks: "From week 5" });
  });

  it("regular practitioners get 4 weeks of the main package and no Foundations phase", () => {
    const r = runAdvisor(data, { conditions: ["back"], flags: [], experience: "regular" });
    expect(r.plan[0]).toMatchObject({ packageId: "P1", weeks: "Weeks 1–4" });
  });

  it("ticking chest pain hides the plan until a doctor has cleared the user", () => {
    const r = runAdvisor(data, { conditions: ["back", "htn"], flags: ["chest"], experience: "new" });
    expect(r.blocked).toBe(true);
    expect(r.stopFlags.map((f) => f.id)).toEqual(["chest"]);
    const cleared = runAdvisor(data, { conditions: ["back", "htn"], flags: ["chest"], experience: "new", cleared: true });
    expect(cleared.blocked).toBe(false);
  });

  it("pregnancy skips every step tagged fast breath or hold", () => {
    const pregnant = data.flags.find((f) => f.id === "pregnant")!;
    expect(judge({ tags: ["fastbreath"] }, [pregnant]).action).toBe("skip");
    expect(judge({ tags: ["hold"] }, [pregnant]).action).toBe("skip");
  });

  it("conditions marked auto switch on their linked flag", () => {
    const r = runAdvisor(data, { conditions: ["htn"], flags: [], experience: "some" });
    expect(r.activeFlags.map((f) => f.id)).toContain("bp");
    const k = runAdvisor(data, { conditions: ["knee"], flags: [], experience: "some" });
    expect(k.activeFlags.map((f) => f.id)).toContain("knees");
  });

  it("pregnancy is a clear gate: its message shows above the plan without hiding it", () => {
    const r = runAdvisor(data, { conditions: ["back"], flags: ["pregnant"], experience: "some" });
    expect(r.blocked).toBe(false);
    expect(r.clearFlags.map((f) => f.id)).toEqual(["pregnant"]);
  });

  it("with no condition ticked it recommends Foundations", () => {
    const r = runAdvisor(data, { conditions: [], flags: [], experience: "new" });
    expect(r.packages).toEqual(["P10"]);
    expect(r.steps).toEqual([]);
  });

  it("the user may pick another main condition", () => {
    const r = runAdvisor(data, { conditions: ["back", "htn"], flags: [], experience: "some", main: "htn" });
    expect(r.main?.id).toBe("htn");
    expect(r.packages[0]).toBe("P4");
  });
});
