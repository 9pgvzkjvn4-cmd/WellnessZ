import { prisma } from "./db/client";

/** Engagement summary for a workspace. Built from progress and page/play events only: no health data. */
export async function engagement(workspaceId: string, now = new Date()) {
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const [activeUsers, started, completed, chapterEvents, playEvents, members] = await Promise.all([
    prisma.event.findMany({ where: { workspaceId, createdAt: { gte: weekAgo }, userId: { not: null } }, distinct: ["userId"], select: { userId: true } }),
    prisma.progress.count({ where: { workspaceId } }),
    prisma.progress.count({ where: { workspaceId, completedAt: { not: null } } }),
    prisma.event.groupBy({ by: ["ref"], where: { workspaceId, type: "chapter" }, _count: { ref: true }, orderBy: { _count: { ref: "desc" } }, take: 5 }),
    prisma.event.groupBy({ by: ["ref"], where: { workspaceId, type: "play" }, _count: { ref: true }, orderBy: { _count: { ref: "desc" } }, take: 5 }),
    prisma.membership.count({ where: { workspaceId } }),
  ]);
  const chapterRefs = chapterEvents.map((c) => {
    const [slug, idx] = c.ref.split("#");
    return { slug, index: Number(idx), count: c._count.ref };
  });
  const eps = await prisma.episode.findMany({
    where: { slug: { in: [...chapterRefs.map((c) => c.slug), ...playEvents.map((p) => p.ref)] } },
    include: { chapters: true, package: true },
  });
  const epBySlug = new Map(eps.map((e) => [e.slug, e]));
  return {
    members,
    activeThisWeek: activeUsers.length,
    episodesStarted: started,
    episodesCompleted: completed,
    topChapters: chapterRefs.map((c) => {
      const e = epBySlug.get(c.slug);
      const ch = e?.chapters.find((x) => x.index === c.index);
      return { label: e ? `${e.package.name} ${e.number} · ${ch?.title ?? `chapter ${c.index + 1}`}` : c.slug, count: c.count };
    }),
    topEpisodes: playEvents.map((p) => {
      const e = epBySlug.get(p.ref);
      return { label: e ? `${e.package.name} ${e.number}: ${e.title}` : p.ref, count: p._count.ref };
    }),
  };
}
