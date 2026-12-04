import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { engagement } from "@/lib/engagement";
import { config } from "@/lib/config";
import { Badge, Card, PageTitle } from "@/components/ui";
import { BrandingForm, InviteForm, PackageToggles } from "@/components/AdminForms";

export const metadata = { title: "Admin" };

export default async function Admin({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { workspace } = await requireMember(slug, { admin: true, skipConsent: true });
  const [stats, members, packages, enabled, links] = await Promise.all([
    engagement(workspace.id),
    prisma.membership.findMany({ where: { workspaceId: workspace.id }, include: { user: true }, orderBy: [{ role: "asc" }, { createdAt: "asc" }] }),
    prisma.package.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.workspacePackage.findMany({ where: { workspaceId: workspace.id } }),
    prisma.demoLink.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "desc" } }),
  ]);
  const lastSeen = await prisma.event.groupBy({ by: ["userId"], where: { workspaceId: workspace.id }, _max: { createdAt: true } });
  const seen = new Map(lastSeen.map((l) => [l.userId, l._max.createdAt]));
  const progress = await prisma.progress.groupBy({ by: ["userId"], where: { workspaceId: workspace.id }, _count: { _all: true } });
  const prog = new Map(progress.map((p) => [p.userId, p._count._all]));

  return (
    <div className="space-y-8" data-testid="admin-console">
      <PageTitle title={`${workspace.name} admin`} sub="Members, packages, engagement and branding for your workspace. This console never shows health information." />

      <section aria-labelledby="eng">
        <h2 id="eng" className="mb-3">Engagement</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="engagement">
          {[
            ["Members", stats.members],
            ["Active this week", stats.activeThisWeek],
            ["Episodes started", stats.episodesStarted],
            ["Episodes completed", stats.episodesCompleted],
          ].map(([l, v]) => (
            <Card key={l as string}><p className="text-sm text-muted">{l}</p><p className="font-serif text-4xl text-maroon">{v}</p></Card>
          ))}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Card>
            <h3 className="mb-2 text-xl">Most played chapters</h3>
            {stats.topChapters.length ? <ol className="list-decimal space-y-1 pl-5">{stats.topChapters.map((c) => <li key={c.label}>{c.label} <span className="text-muted">({c.count})</span></li>)}</ol> : <p className="text-muted">No chapter plays yet.</p>}
          </Card>
          <Card>
            <h3 className="mb-2 text-xl">Most played episodes</h3>
            {stats.topEpisodes.length ? <ol className="list-decimal space-y-1 pl-5">{stats.topEpisodes.map((c) => <li key={c.label}>{c.label} <span className="text-muted">({c.count})</span></li>)}</ol> : <p className="text-muted">No plays yet.</p>}
          </Card>
        </div>
      </section>

      <section aria-labelledby="members">
        <h2 id="members" className="mb-3">Members</h2>
        <Card className="overflow-x-auto p-0" tabIndex={0} role="region" aria-labelledby="members">
          <table className="w-full min-w-[36rem] text-left">
            <thead className="border-b border-line text-sm text-muted">
              <tr><th className="p-3">Name</th><th className="p-3">Role</th><th className="p-3">Episodes started</th><th className="p-3">Last active</th></tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className="border-b border-line last:border-0">
                  <td className="p-3">{m.user.name} {m.isSample ? <Badge>sample</Badge> : null} {m.user.isGuest ? <Badge>demo guest</Badge> : null}<br /><span className="text-sm text-muted">{m.user.isGuest ? "via demo link" : m.user.email}</span></td>
                  <td className="p-3">{m.role}</td>
                  <td className="p-3">{prog.get(m.userId) ?? 0}</td>
                  <td className="p-3 text-sm">{seen.get(m.userId)?.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) ?? "Not yet"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <InviteForm slug={slug} />
          <Card>
            <h3 className="mb-2 text-xl">Demo links</h3>
            <ul className="space-y-2 text-sm">
              {links.map((l) => (
                <li key={l.token}>
                  <code className="break-all">{config.baseUrl}/d/{l.token}</code>
                  <br />
                  <span className="text-muted">{l.label} · {l.role} · used {l.uses}× · expires {l.expiresAt.toLocaleDateString("en-IN")}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </section>

      <section aria-labelledby="pk">
        <h2 id="pk" className="mb-3">Packages</h2>
        <PackageToggles
          slug={slug}
          packages={packages.map((p) => ({ id: p.id, name: p.name, isFree: p.isFree }))}
          enabled={enabled.map((e) => ({ id: e.packageId, included: e.included }))}
        />
      </section>

      <section aria-labelledby="br">
        <h2 id="br" className="mb-3">Branding</h2>
        <BrandingForm slug={slug} initial={{ name: workspace.name, brandColor: workspace.brandColor, welcomeText: workspace.welcomeText, logoUrl: workspace.logoUrl ?? "" }} />
      </section>
    </div>
  );
}
