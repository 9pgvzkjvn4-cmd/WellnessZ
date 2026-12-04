import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { entitlementSet, isEnabled, parseList } from "@/lib/queries";
import { DISCLAIMER } from "@/lib/disclaimer";
import { Player } from "@/components/Player";

export default async function EpisodePage({ params }: { params: Promise<{ slug: string; episode: string }> }) {
  const { slug, episode } = await params;
  const { user, workspace } = await requireMember(slug);
  const ep = await prisma.episode.findUnique({
    where: { slug: episode },
    include: { package: true, chapters: { orderBy: { index: "asc" } } },
  });
  if (!ep || !(await isEnabled(workspace.id, ep.packageId))) notFound();
  if (ep.status !== "ready") redirect(`/w/${slug}/packages/${ep.packageId}`);
  const owned = (await entitlementSet(user.id, workspace.id)).has(ep.packageId) || user.isOwner;
  if (!owned) redirect(`/w/${slug}/checkout/${ep.packageId}`);

  const poseKeys = Array.from(new Set(ep.chapters.map((c) => c.poseKey).filter((k): k is string => Boolean(k))));
  const poses = await prisma.pose.findMany({ where: { key: { in: poseKeys } } });
  const progress = await prisma.progress.findUnique({
    where: { userId_workspaceId_episodeId: { userId: user.id, workspaceId: workspace.id, episodeId: ep.id } },
  });
  const siblings = await prisma.episode.findMany({ where: { packageId: ep.packageId, status: "ready" }, orderBy: { number: "asc" }, select: { slug: true, number: true, title: true } });
  const idx = siblings.findIndex((s) => s.slug === ep.slug);
  const nextEp = siblings[idx + 1] ?? null;

  return (
    <div>
      <p className="text-muted">
        <Link className="underline" href={`/w/${slug}/packages/${ep.packageId}`}>{ep.package.name}</Link> / Episode {ep.number}
      </p>
      <h1 className="mt-1 mb-5">{ep.title}</h1>
      <Player
        workspace={slug}
        userId={user.id}
        packageId={ep.packageId}
        episode={{
          slug: ep.slug,
          title: ep.title,
          durationSec: ep.durationSec ?? 0,
          video: `/api/media/${ep.videoPath}`,
          poster: ep.posterPath ? `/api/media/${ep.posterPath}` : undefined,
          captions: ep.captionsPath ? `/api/media/${ep.captionsPath}` : undefined,
          chaptersVtt: ep.chaptersPath ? `/api/media/${ep.chaptersPath}` : undefined,
        }}
        chapters={ep.chapters.map((c) => ({ index: c.index, title: c.title, sanskrit: c.sanskrit, startSec: c.startSec, endSec: c.endSec, poseKey: c.poseKey }))}
        poses={poses.map((p) => ({ key: p.key, name: p.name, sanskrit: p.sanskrit, cautions: p.cautions, tags: parseList(p.tags), image: `/api/media/${p.imagePath}` }))}
        startAt={progress && !progress.completedAt ? progress.positionSec : 0}
        disclaimer={DISCLAIMER}
        next={nextEp ? { href: `/w/${slug}/episodes/${nextEp.slug}`, title: `Episode ${nextEp.number}: ${nextEp.title}` } : null}
      />
    </div>
  );
}
