import type { WorkspaceSeed } from "./db/workspaces";

const SAMPLE_NAMES: Record<string, string[]> = {
  studio: ["Ravi", "Meera", "Kabir"],
  clinic: ["Lakshmi", "Arjun", "Fatima"],
  corporate: ["Sam", "Neha", "Tom"],
  individual: ["Anita", "Vikram", "Joseph"],
};

const WELCOME: Record<string, (n: string) => string> = {
  studio: (n) => `Welcome to ${n}'s home practice space. Your teacher has chosen these programmes for you.`,
  clinic: (n) => `${n} recommends these guided programmes to support your care plan. Practise alongside the advice of your doctor.`,
  corporate: (n) => `${n}'s wellbeing benefit: short, guided yoga for desk backs, busy minds and better sleep.`,
  individual: (n) => `Welcome, ${n}. Your personal Yoginama space.`,
};

export function slugify(name: string) {
  return name.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 48) || "workspace";
}

/** Builds a complete workspace seed (admin plus three sample members) from four choices. */
export function workspaceFromTemplate(input: {
  name: string; slug: string; kind: WorkspaceSeed["kind"]; brandColor: string; packages: string[]; included: string[]; welcomeText?: string;
}): WorkspaceSeed {
  const domain = `${input.slug}.demo`;
  const names = SAMPLE_NAMES[input.kind];
  const first = input.packages.find((p) => p !== "P10");
  return {
    slug: input.slug,
    name: input.name,
    kind: input.kind,
    brandColor: input.brandColor.toLowerCase(),
    welcomeText: input.welcomeText || WELCOME[input.kind](input.name),
    packages: input.packages,
    included: input.included.length ? input.included : first ? [first, "P10"] : ["P10"],
    admin: { name: "Admin (sample)", email: `admin@${domain}` },
    members: names.map((n, i) => ({
      name: `${n} (sample)`,
      email: `${n.toLowerCase()}@${domain}`,
      progress: i === 0 && input.packages.includes("P1") ? [{ episode: "healthy-back-02", positionSec: 120 }] : [],
    })),
  };
}
