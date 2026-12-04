import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { entitlementSet, isEnabled, parseList } from "@/lib/queries";
import { Badge, ButtonLink, Card, formatINR, formatMinutes } from "@/components/ui";

export default async function PackageDetail({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { user, workspace } = await requireMember(slug);
  if (!(await isEnabled(workspace.id, id))) notFound();
  const p = await prisma.package.findUnique({ where: { id }, include: { episodes: { orderBy: { number: "asc" } } } });
  if (!p) notFound();
  const owned = (await entitlementSet(user.id, workspace.id)).has(p.id) || user.isOwner;
  const conditionIds = parseList(p.conditions);
  const conditions = await prisma.condition.findMany({ where: { id: { in: conditionIds } }, orderBy: { sortOrder: "asc" } });
  const progress = await prisma.progress.findMany({ where: { userId: user.id, workspaceId: workspace.id, episodeId: { in: p.episodes.map((e) => e.id) } } });
  const prog = new Map(progress.map((x) => [x.episodeId, x]));
  const poses = await prisma.pose.findMany();
  const poseName = new Map(poses.map((x) => [x.key, x.name]));

  return (
    <div className="space-y-8">
      <div>
        <p className="text-muted"><Link href={`/w/${slug}/packages`} className="underline">Packages</Link> / {p.id}</p>
        <h1 className="mt-1">{p.name}</h1>
        <p className="font-serif text-2xl italic text-muted">{p.sanskrit}</p>
        <p className="mt-3 max-w-3xl text-lg">{p.summary}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {p.isFree ? <Badge tone="free">Free with every package</Badge> : owned ? <Badge tone="ready">Unlocked</Badge> : (
            <>
              <ButtonLink href={`/w/${slug}/checkout/${p.id}`}>Unlock for {formatINR(p.priceCents)} (sample price)</ButtonLink>
              <span className="text-sm text-muted">Mock checkout. No payment is taken in this demo.</span>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        <Card>
          <h2 className="mb-2 text-xl">Who it is for</h2>
          <p>{p.audience}</p>
          {conditions.length ? (
            <ul className="mt-2 space-y-1">
              {conditions.map((c) => <li key={c.id}><Link className="underline" href={`/w/${slug}/conditions/${c.id}`}>{c.label}</Link></li>)}
            </ul>
          ) : null}
        </Card>
        <Card>
          <h2 className="mb-2 text-xl">Evidence, in plain words</h2>
          <p data-testid="evidence">{p.evidence}</p>
          <p className="mt-2 text-sm text-muted">Approximate ratings; to be reviewed by a qualified yoga therapist before sale.</p>
        </Card>
        <Card>
          <h2 className="mb-2 text-xl">Main cautions</h2>
          <ul className="list-disc space-y-1 pl-5">{parseList(p.cautions).map((c) => <li key={c}>{c}</li>)}</ul>
        </Card>
      </div>

      <section>
        <h2 className="mb-3">Episodes</h2>
        <ol className="space-y-3">
          {p.episodes.map((e) => {
            const pr = prog.get(e.id);
            const ready = e.status === "ready";
            return (
              <li key={e.id} data-testid={`episode-${e.number}`}>
                <Card className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="font-serif text-3xl text-muted sm:w-12">{e.number}</div>
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xl">{e.title}</h3>
                      {ready ? <Badge tone="ready">Ready</Badge> : <Badge tone="production">In production</Badge>}
                      {pr?.completedAt ? <Badge tone="keep">Completed</Badge> : null}
                    </div>
                    {ready ? (
                      <p className="text-sm text-muted">{formatMinutes(e.durationSec)} · chapters for every pose</p>
                    ) : (
                      <p className="text-sm text-muted">
                        Planned length about {e.plannedMinutes} min · Poses: {parseList(e.outlinePoses).map((k) => poseName.get(k) ?? k).join(", ")}
                      </p>
                    )}
                  </div>
                  {ready ? (
                    owned ? <ButtonLink href={`/w/${slug}/episodes/${e.slug}`}>{pr && !pr.completedAt && pr.positionSec > 1 ? "Resume" : "Play episode"}</ButtonLink>
                      : <ButtonLink variant="secondary" href={`/w/${slug}/checkout/${p.id}`}>Unlock to play</ButtonLink>
                  ) : <span className="text-sm text-muted">Not playable yet</span>}
                </Card>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
