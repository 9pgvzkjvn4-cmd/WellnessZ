/**
 * Pathway Advisor rules engine (specification Appendix C). Pure functions only.
 * This module runs in the browser: health answers (conditions and safety flags) never leave it.
 */

export type Gate = "stop" | "clear" | "none";
export type Action = "keep" | "modify" | "skip";
export type Experience = "new" | "some" | "regular";

export interface AdvisorStep { label: string; minutes: number; poseKey: string | null; tags: string[] }
export interface AdvisorCondition {
  id: string; label: string; group: string; packageId: string; evidence: string; evidenceNote: string;
  avoid: string[]; refer: string | null; note: string | null; switchesOn: string[]; library: string[];
  steps: AdvisorStep[];
}
export interface AdvisorFlag { id: string; label: string; gate: Gate; message: string | null; rules: Record<string, [string, string]> }
export interface AdvisorPackage { id: string; name: string; sanskrit: string }
export interface AdvisorData { conditions: AdvisorCondition[]; flags: AdvisorFlag[]; packages: AdvisorPackage[] }

export interface AdvisorInput {
  conditions: string[]; // in the order ticked
  flags: string[];
  experience: Experience;
  main?: string | null;
  cleared?: boolean;
}

export interface Judgement { action: Action; why: string[] }
export interface JudgedStep extends AdvisorStep, Judgement {}
export interface PlanPhase { title: string; detail: string; packageId: string | null; weeks: string }

export interface AdvisorResult {
  activeFlags: AdvisorFlag[];
  stopFlags: AdvisorFlag[];
  clearFlags: AdvisorFlag[];
  blocked: boolean;
  main: AdvisorCondition | null;
  packages: string[];
  plan: PlanPhase[];
  steps: JudgedStep[];
  avoid: { conditionId: string; label: string; items: string[]; refer: string | null; note: string | null }[];
  flagNotes: { flagId: string; label: string; message: string }[];
  libraryPractices: string[];
}

export const FOUNDATIONS = "P10";

/** Exact port of judge() from Appendix C. A Skip from any flag wins over Modify. */
export function judge(step: { tags: string[] }, flags: Pick<AdvisorFlag, "rules">[]): Judgement {
  let result: Judgement = { action: "keep", why: [] };
  for (const flag of flags) {
    for (const tag of step.tags) {
      const rule = flag.rules?.[tag];
      if (!rule) continue;
      if (rule[0] === "skip") {
        if (result.action !== "skip") result = { action: "skip", why: [] };
        result.why.push(rule[1]);
      } else if (result.action !== "skip") {
        result.action = "modify";
        if (!result.why.includes(rule[1])) result.why.push(rule[1]);
      }
    }
  }
  return result;
}

/** Ticked flags plus every flag a ticked condition switches on, in the data's order. */
export function activeFlagIds(data: AdvisorData, input: Pick<AdvisorInput, "conditions" | "flags">): string[] {
  const ids = new Set(input.flags);
  for (const cid of input.conditions) {
    const c = data.conditions.find((x) => x.id === cid);
    c?.switchesOn.forEach((f) => ids.add(f));
  }
  return data.flags.filter((f) => ids.has(f.id)).map((f) => f.id);
}

export function buildPlan(data: AdvisorData, conds: AdvisorCondition[], main: AdvisorCondition | null, experience: Experience): PlanPhase[] {
  const name = (id: string) => data.packages.find((p) => p.id === id)?.name ?? id;
  if (!main) {
    return [
      { title: "Foundations", weeks: "Weeks 1–4", packageId: FOUNDATIONS, detail: "All 10 Foundations episodes, about 3 sessions a week." },
      { title: "Home practice", weeks: "After week 4", packageId: null, detail: "Keep a short daily practice with your favourite episodes." },
    ];
  }
  const plan: PlanPhase[] = [];
  let week = 1;
  if (experience === "new" && main.packageId !== FOUNDATIONS) {
    plan.push({ title: "Foundations", weeks: "Weeks 1–2", packageId: FOUNDATIONS, detail: "Foundations episodes 1 to 5, about 3 sessions a week." });
    week = 3;
  }
  const len = experience === "regular" ? 4 : 6;
  const end = week + len - 1;
  plan.push({ title: name(main.packageId), weeks: `Weeks ${week}–${end}`, packageId: main.packageId, detail: `${name(main.packageId)}, about 3 sessions a week.` });
  const others = Array.from(new Set(conds.filter((c) => c.id !== main.id).map((c) => c.packageId))).filter((p) => p !== main.packageId);
  for (const p of others) {
    plan.push({ title: `Add ${name(p)}`, weeks: `From week ${week + 2}`, packageId: p, detail: `One session a week of ${name(p)} alongside your main package.` });
  }
  plan.push({ title: "Home practice", weeks: `After week ${end}`, packageId: null, detail: "Repeat the full-length practice of your packages at home, 3 to 5 times a week." });
  return plan;
}

export function runAdvisor(data: AdvisorData, input: AdvisorInput): AdvisorResult {
  const conds = input.conditions
    .map((id) => data.conditions.find((c) => c.id === id))
    .filter((c): c is AdvisorCondition => Boolean(c));
  const active = activeFlagIds(data, input).map((id) => data.flags.find((f) => f.id === id)!) ;
  const stopFlags = active.filter((f) => f.gate === "stop");
  const clearFlags = active.filter((f) => f.gate === "clear");
  const main = conds.find((c) => c.id === input.main) ?? conds[0] ?? null;

  let packages: string[];
  if (!main) packages = [FOUNDATIONS];
  else {
    const ordered = [main.packageId, ...conds.filter((c) => c.id !== main.id).map((c) => c.packageId)];
    if (input.experience === "new") ordered.push(FOUNDATIONS);
    packages = Array.from(new Set(ordered));
  }

  const steps: JudgedStep[] = main ? main.steps.map((s) => ({ ...s, ...judge(s, active) })) : [];
  const avoid = conds.map((c) => ({ conditionId: c.id, label: c.label, items: c.avoid, refer: c.refer, note: c.note }));
  const flagNotes = active
    .filter((f) => f.gate === "none" && f.message)
    .map((f) => ({ flagId: f.id, label: f.label, message: f.message! }));
  const libraryPractices = Array.from(new Set(conds.flatMap((c) => c.library)));

  return {
    activeFlags: active,
    stopFlags,
    clearFlags,
    blocked: stopFlags.length > 0 && !input.cleared,
    main,
    packages,
    plan: buildPlan(data, conds, main, input.experience),
    steps,
    avoid,
    flagNotes,
    libraryPractices,
  };
}

export function actionLetter(a: Action): "K" | "M" | "S" {
  return a === "keep" ? "K" : a === "modify" ? "M" : "S";
}
