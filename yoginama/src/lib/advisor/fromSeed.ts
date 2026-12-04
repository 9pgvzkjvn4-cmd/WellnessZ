import type { AdvisorData } from "./index";

/** Builds advisor data from the seed JSON shapes (used by unit tests and the seed checks). */
export function advisorDataFromSeed(
  conditions: { id: string; label: string; group: string; packageId: string; evidence: string; evidenceNote: string; avoid: string[]; refer: string | null; note: string | null; switchesOn: string[]; library: string[]; sequence: { label: string; minutes: number; poseKey: string | null; tags: string[] }[] }[],
  flags: AdvisorData["flags"],
  packages: { id: string; name: string; sanskrit: string }[],
): AdvisorData {
  return {
    conditions: conditions.map(({ sequence, ...c }) => ({ ...c, steps: sequence })),
    flags,
    packages: packages.map((p) => ({ id: p.id, name: p.name, sanskrit: p.sanskrit })),
  };
}
