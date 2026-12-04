import { prisma, parseList } from "../db/client";
import type { AdvisorData, Gate } from "./index";

/** Loads the advisor content (global, not personal) to send to the browser. */
export async function loadAdvisorData(): Promise<AdvisorData> {
  const [conditions, flags, packages] = await Promise.all([
    prisma.condition.findMany({ orderBy: { sortOrder: "asc" }, include: { steps: { orderBy: { index: "asc" } } } }),
    prisma.safetyFlag.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.package.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  return {
    conditions: conditions.map((c) => ({
      id: c.id, label: c.label, group: c.group, packageId: c.packageId, evidence: c.evidence, evidenceNote: c.evidenceNote,
      avoid: parseList(c.avoid), refer: c.refer, note: c.note, switchesOn: parseList(c.switchesOn), library: parseList(c.library),
      steps: c.steps.map((s) => ({ label: s.label, minutes: s.minutes, poseKey: s.poseKey, tags: parseList(s.tags) })),
    })),
    flags: flags.map((f) => ({ id: f.id, label: f.label, gate: f.gate as Gate, message: f.message, rules: JSON.parse(f.rules) })),
    packages: packages.map((p) => ({ id: p.id, name: p.name, sanskrit: p.sanskrit })),
  };
}
