import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { enabledPackages, parseList } from "@/lib/queries";
import { Badge, Card } from "@/components/ui";

export default async function PosePage({ params }: { params: Promise<{ slug: string; key: string }> }) {
  const { slug, key } = await params;
  const { workspace } = await requireMember(slug);
  const pose = await prisma.pose.findUnique({ where: { key } });
  if (!pose) notFound();
  const enabled = new Set((await enabledPackages(workspace.id)).map((p) => p.id));
  const [chapters, steps, outline] = await Promise.all([
    prisma.chapter.findMany({ where: { poseKey: key }, include: { episode: { include: { package: true } } } }),
    prisma.conditionStep.findMany({ where: { poseKey: key }, include: { condition: true } }),
    prisma.episode.findMany({ where: { outlinePoses: { contains: `"${key}"` } }, include: { package: true }, orderBy: [{ packageId: "asc" }, { number: "asc" }] }),
  ]);
  const episodes = new Map<string, (typeof outline)[number]>();
  for (const c of chapters) episodes.set(c.episode.slug, { ...c.episode });
  for (const e of outline) episodes.set(e.slug, e);
  const eps = Array.from(episodes.values()).filter((e) => enabled.has(e.packageId));
  const conditions = Array.from(new Map(steps.map((s) => [s.conditionId, s.condition])).values());
  return (
    <div className="space-y-6">
      <p className="text-muted"><Link className="underline" href={`/w/${slug}/poses`}>Pose library</Link> / {pose.name}</p>
      <div className="grid gap-6 md:grid-cols-2">
        <img src={`/api/media/${pose.imagePath}`} alt={`Illustration of ${pose.name}, ${pose.sanskrit}`} className="w-full rounded-2xl border border-line" />
        <div>
          <h1>{pose.name}</h1>
          <p className="font-serif text-2xl italic text-muted">{pose.sanskrit}</p>
          <Card className="mt-4">
            <h2 className="mb-1 text-xl">Cautions</h2>
            <p>{pose.cautions}</p>
          </Card>
          {parseList(pose.tags).length ? <div className="mt-3 flex flex-wrap gap-2">{parseList(pose.tags).map((t) => <Badge key={t}>{t}</Badge>)}</div> : null}
        </div>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="mb-2 text-xl">Episodes that use it</h2>
          {eps.length ? (
            <ul className="space-y-1">
              {eps.map((e) => (
                <li key={e.slug}>
                  <Link className="underline" href={e.status === "ready" ? `/w/${slug}/episodes/${e.slug}` : `/w/${slug}/packages/${e.packageId}`}>
                    {e.package.name} {e.number}: {e.title}
                  </Link>{" "}
                  {e.status === "ready" ? <Badge tone="ready">Ready</Badge> : <Badge tone="production">In production</Badge>}
                </li>
              ))}
            </ul>
          ) : <p className="text-muted">Not used in an episode offered here yet.</p>}
        </Card>
        <Card>
          <h2 className="mb-2 text-xl">Condition guides that use it</h2>
          {conditions.length ? (
            <ul className="space-y-1">{conditions.map((c) => <li key={c.id}><Link className="underline" href={`/w/${slug}/conditions/${c.id}`}>{c.label}</Link></li>)}</ul>
          ) : <p className="text-muted">Not part of a condition sequence.</p>}
        </Card>
      </div>
    </div>
  );
}
