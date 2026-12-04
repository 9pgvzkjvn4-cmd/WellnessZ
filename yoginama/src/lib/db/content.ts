import fs from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";

/** Shapes of the seed files (see scripts/build-seed.py). */
export interface SeedEpisode { number: number; slug: string; title: string; plannedMinutes: number; poses: string[]; status: string }
export interface SeedPackage {
  id: string; slug: string; name: string; sanskrit: string; summary: string; audience: string; wave: number;
  priceCents: number; isFree: boolean; evidence: string; cautions: string[]; conditions: string[]; episodes: SeedEpisode[];
}
export interface SeedStep { label: string; minutes: number; poseKey: string | null; tags: string[] }
export interface SeedCondition {
  id: string; label: string; group: string; packageId: string; forms: string; evidence: string; evidenceNote: string;
  practices: string; avoid: string[]; refer: string | null; note: string | null; switchesOn: string[]; library: string[];
  sequence: SeedStep[];
}
export interface SeedFlag { id: string; label: string; gate: "stop" | "clear" | "none"; message: string | null; rules: Record<string, [string, string]> }
export interface SeedPose { key: string; name: string; sanskrit: string; cautions: string; tags: string[]; imagePath: string }
export interface SeedVideo { youtubeId: string; title: string; channel: string | null; checked: boolean; note: string | null }
export interface SeedPractice { id: string; group: string; name: string; sanskrit: string | null; videos: SeedVideo[] }

/** Timeline produced by the content studio (Appendix D target format). */
export interface Timeline {
  slug: string;
  durationSec: number;
  chapters: { index: number; title: string; sanskrit?: string; startSec: number; endSec: number; pose?: string }[];
  captions?: { startSec: number; endSec: number; text: string }[];
}

export function readJson<T>(seedDir: string, name: string): T {
  return JSON.parse(fs.readFileSync(path.join(seedDir, name), "utf8")) as T;
}

/** Reads media/episodes/<slug>/timeline.json when the episode has been produced. */
export function readTimeline(mediaDir: string, slug: string): Timeline | null {
  const dir = path.join(mediaDir, "episodes", slug);
  const tl = path.join(dir, "timeline.json");
  if (!fs.existsSync(tl) || !fs.existsSync(path.join(dir, "video.mp4"))) return null;
  return JSON.parse(fs.readFileSync(tl, "utf8")) as Timeline;
}

/**
 * Imports all global content. Idempotent: running it twice leaves the same rows.
 * An episode is "ready" when media/episodes/<slug>/ holds video.mp4 and timeline.json.
 */
export async function importContent(prisma: PrismaClient, seedDir: string, mediaDir: string) {
  const catalog = readJson<{ packages: SeedPackage[] }>(seedDir, "catalog.json");
  const conditions = readJson<SeedCondition[]>(seedDir, "conditions.json");
  const { flags } = readJson<{ flags: SeedFlag[] }>(seedDir, "advisor.json");
  const poses = readJson<SeedPose[]>(seedDir, "poses.json");
  const library = readJson<{ practices: SeedPractice[] }>(seedDir, "library.json");

  for (const p of poses) {
    const data = { name: p.name, sanskrit: p.sanskrit, imagePath: p.imagePath, cautions: p.cautions, tags: JSON.stringify(p.tags) };
    await prisma.pose.upsert({ where: { key: p.key }, create: { key: p.key, ...data }, update: data });
  }

  let ready = 0;
  for (const [i, p] of catalog.packages.entries()) {
    const data = {
      slug: p.slug, name: p.name, sanskrit: p.sanskrit, summary: p.summary, audience: p.audience, wave: p.wave,
      priceCents: p.priceCents, isFree: p.isFree, evidence: p.evidence, cautions: JSON.stringify(p.cautions),
      conditions: JSON.stringify(p.conditions), sortOrder: i,
    };
    await prisma.package.upsert({ where: { id: p.id }, create: { id: p.id, ...data }, update: data });
    for (const e of p.episodes) {
      const tl = readTimeline(mediaDir, e.slug);
      const base = `episodes/${e.slug}`;
      const posterExists = fs.existsSync(path.join(mediaDir, base, "poster.jpg"));
      const data = {
        packageId: p.id, number: e.number, title: e.title, plannedMinutes: e.plannedMinutes,
        outlinePoses: JSON.stringify(e.poses), status: tl ? "ready" : "in_production",
        durationSec: tl ? tl.durationSec : null,
        videoPath: tl ? `${base}/video.mp4` : null,
        posterPath: tl && posterExists ? `${base}/poster.jpg` : null,
        captionsPath: tl && fs.existsSync(path.join(mediaDir, base, "captions.vtt")) ? `${base}/captions.vtt` : null,
        chaptersPath: tl && fs.existsSync(path.join(mediaDir, base, "chapters.vtt")) ? `${base}/chapters.vtt` : null,
      };
      const ep = await prisma.episode.upsert({ where: { slug: e.slug }, create: { slug: e.slug, ...data }, update: data });
      await prisma.chapter.deleteMany({ where: { episodeId: ep.id } });
      if (tl) {
        ready++;
        await prisma.chapter.createMany({
          data: tl.chapters.map((c) => ({
            episodeId: ep.id, index: c.index, title: c.title, sanskrit: c.sanskrit ?? null,
            startSec: c.startSec, endSec: c.endSec, poseKey: c.pose ?? null,
          })),
        });
      }
    }
  }

  for (const [i, c] of conditions.entries()) {
    const data = {
      label: c.label, group: c.group, packageId: c.packageId, forms: c.forms, evidence: c.evidence,
      evidenceNote: c.evidenceNote, practices: c.practices, avoid: JSON.stringify(c.avoid), refer: c.refer,
      note: c.note, switchesOn: JSON.stringify(c.switchesOn), library: JSON.stringify(c.library), sortOrder: i,
    };
    await prisma.condition.upsert({ where: { id: c.id }, create: { id: c.id, ...data }, update: data });
    await prisma.conditionStep.deleteMany({ where: { conditionId: c.id } });
    await prisma.conditionStep.createMany({
      data: c.sequence.map((s, index) => ({
        conditionId: c.id, index, label: s.label, minutes: s.minutes, poseKey: s.poseKey, tags: JSON.stringify(s.tags),
      })),
    });
  }

  for (const [i, f] of flags.entries()) {
    const data = { label: f.label, gate: f.gate, message: f.message, rules: JSON.stringify(f.rules), sortOrder: i };
    await prisma.safetyFlag.upsert({ where: { id: f.id }, create: { id: f.id, ...data }, update: data });
  }

  for (const [i, p] of library.practices.entries()) {
    const data = { group: p.group, name: p.name, sanskrit: p.sanskrit, sortOrder: i };
    await prisma.libraryPractice.upsert({ where: { id: p.id }, create: { id: p.id, ...data }, update: data });
    for (const [j, v] of p.videos.entries()) {
      const vd = { practiceId: p.id, title: v.title, channel: v.channel, checked: v.checked, note: v.note, sortOrder: j };
      await prisma.libraryVideo.upsert({ where: { youtubeId: v.youtubeId }, create: { youtubeId: v.youtubeId, ...vd }, update: vd });
    }
  }
  return { ready };
}
