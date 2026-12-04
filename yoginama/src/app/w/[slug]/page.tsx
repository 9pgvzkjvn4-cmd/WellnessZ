import Link from "next/link";
import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { enabledPackages, entitlementSet, parseList, streakDays } from "@/lib/queries";
import { Badge, ButtonLink, Card, EmptyState, ProgressBar, formatMinutes } from "@/components/ui";

export const metadata = { title: "Home" };

export default async function WorkspaceHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { user, workspace } = await requireMember(slug);
  const [packages, owned, progress, pathway, streak] = await Promise.all([
    enabledPackages(workspace.id),
    entitlementSet(user.id, workspace.id),
    prisma.progress.findMany({ where: { userId: user.id, workspaceId: workspace.id }, include: { episode: { include: { package: true } } }, orderBy: { updatedAt: "desc" } }),
    prisma.savedPathway.findFirst({ where: { userId: user.id, workspaceId: workspace.id }, orderBy: { createdAt: "desc" } }),
    streakDays(user.id, workspace.id),
  ]);
  const cont = progress.find((p) => !p.completedAt && p.episode.status === "ready" && p.positionSec > 1);
  const done = new Set(progress.filter((p) => p.completedAt).map((p) => p.episodeId));
  const pathIds = parseList(pathway?.packageIds);
  const byId = new Map(packages.map((p) => [p.id, p]));
  const catalogueNames = new Map((await prisma.package.findMany({ select: { id: true, name: true } })).map((p) => [p.id, p.name]));

  return (
    <div className="space-y-10">
      <section>
        <p className="text-muted">Namaste, {user.name.replace(/ \(sample\)$/, "")}</p>
        <h1 className="mt-1">Welcome to {workspace.name}</h1>
        {workspace.welcomeText ? <p className="mt-2 max-w-3xl text-lg">{workspace.welcomeText}</p> : null}
        <div className="mt-4 flex flex-wrap gap-3">
          <ButtonLink href={`/w/${slug}/advisor`}>Find my pathway</ButtonLink>
          <ButtonLink href={`/w/${slug}/packages`} variant="secondary">Browse packages</ButtonLink>
          {streak > 0 ? <Badge tone="brand" className="self-center">{streak}-day streak</Badge> : null}
        </div>
      </section>

      <section aria-labelledby="continue">
        <h2 id="continue" className="mb-3">Continue watching</h2>
        {cont ? (
          <Card className="flex flex-col gap-4 sm:flex-row sm:items-center" data-testid="continue-watching">
            {cont.episode.posterPath ? (
              <img src={`/api/media/${cont.episode.posterPath}`} alt="" className="w-full rounded-xl sm:w-56" />
            ) : null}
            <div className="flex-1">
              <p className="text-sm text-muted">{cont.episode.package.name} · Episode {cont.episode.number}</p>
              <h3 className="text-2xl">{cont.episode.title}</h3>
              <p className="text-sm text-muted">Stopped at {formatMinutes(cont.positionSec)} of {formatMinutes(cont.episode.durationSec)}</p>
              <div className="mt-2"><ProgressBar value={(cont.positionSec / (cont.episode.durationSec || 1)) * 100} label="Episode progress" /></div>
            </div>
            <ButtonLink href={`/w/${slug}/episodes/${cont.episode.slug}`}>Resume episode</ButtonLink>
          </Card>
        ) : (
          <EmptyState title="Nothing in progress yet">Start an episode and it will appear here so you can pick up where you left off.</EmptyState>
        )}
      </section>

      <section aria-labelledby="pathway">
        <h2 id="pathway" className="mb-3">My pathway</h2>
        {pathIds.length ? (
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="saved-pathway">
            {pathIds.map((id, i) => {
              const p = byId.get(id);
              return (
                <li key={id}>
                  <Card>
                    <p className="text-sm text-muted">Step {i + 1}</p>
                    {p ? <Link href={`/w/${slug}/packages/${p.id}`} className="font-serif text-xl text-maroon">{p.name}</Link> : <><span className="font-serif text-xl">{catalogueNames.get(id) ?? id}</span><p className="text-sm text-muted">Not offered here yet. Ask {workspace.name}.</p></>}
                  </Card>
                </li>
              );
            })}
          </ol>
        ) : (
          <EmptyState title="No pathway saved">Answer a few questions in the <Link className="underline" href={`/w/${slug}/advisor`}>Pathway Advisor</Link>. Your answers stay on this device.</EmptyState>
        )}
      </section>

      <section aria-labelledby="packages">
        <h2 id="packages" className="mb-3">Your packages</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {packages.map((p) => {
            const ready = p.episodes.filter((e) => e.status === "ready");
            const completed = p.episodes.filter((e) => done.has(e.id)).length;
            const pct = ready.length ? (completed / ready.length) * 100 : 0;
            return (
              <Card key={p.id} data-testid={`pkg-${p.id}`}>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <Link href={`/w/${slug}/packages/${p.id}`} className="font-serif text-2xl font-semibold text-maroon">{p.name}</Link>
                  {owned.has(p.id) ? <Badge tone={p.isFree ? "free" : "ready"}>{p.isFree ? "Free" : "Unlocked"}</Badge> : <Badge>Locked</Badge>}
                </div>
                <p className="text-sm text-muted">{p.sanskrit} · {p.episodes.length} episodes · {ready.length} ready</p>
                <div className="mt-3"><ProgressBar value={pct} label={`${p.name} progress`} /></div>
                <p className="mt-1 text-sm text-muted" data-testid={`pkg-progress-${p.id}`}>{completed} of {ready.length} ready episodes completed</p>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}
