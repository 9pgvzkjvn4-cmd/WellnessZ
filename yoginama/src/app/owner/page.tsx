import Link from "next/link";
import { requireOwner } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { config } from "@/lib/config";
import { Brand } from "@/components/Chrome";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Badge, Card, PageTitle } from "@/components/ui";
import { CreateWorkspace, ResetAll, WorkspaceActions } from "@/components/OwnerForms";

export const metadata = { title: "Owner console" };
export const dynamic = "force-dynamic";

const EVENT_LABEL: Record<string, string> = {
  page: "viewed", play: "played", complete: "completed", chapter: "jumped to chapter", purchase: "mock-bought",
  pathway_saved: "saved a pathway", consent: "accepted the disclaimer", join: "joined via link",
};

export default async function Owner({ searchParams }: { searchParams: Promise<{ ws?: string }> }) {
  await requireOwner();
  const { ws: filter } = await searchParams;
  const [workspaces, packages, feedback, outbox] = await Promise.all([
    prisma.workspace.findMany({
      orderBy: { createdAt: "asc" },
      include: { _count: { select: { memberships: true, feedback: true, events: true } }, demoLinks: { orderBy: { createdAt: "asc" } }, packages: true },
    }),
    prisma.package.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.feedback.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { workspace: true, user: true } }),
    prisma.outboxMessage.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const filterWs = workspaces.find((w) => w.slug === filter);
  const events = await prisma.event.findMany({
    where: filterWs ? { workspaceId: filterWs.id } : {},
    orderBy: { createdAt: "desc" },
    take: 80,
    include: { user: true, workspace: true },
  });

  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Brand name="Owner console" href="/owner" />
          <div className="flex items-center gap-1 text-sm">
            <ThemeToggle />
            <form action="/logout" method="post"><button className="min-h-11 rounded-full px-3 text-muted hover:bg-surface">Sign out</button></form>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl space-y-10 px-4 py-8">
        <PageTitle title="Owner console" sub="Create a workspace per prospective client, share its demo link, watch activity, read feedback, and reset after each call.">
          <ResetAll />
        </PageTitle>

        <section aria-labelledby="ws-h">
          <h2 id="ws-h" className="mb-3">Workspaces</h2>
          <div className="space-y-4" data-testid="workspace-list">
            {workspaces.map((w) => (
              <Card key={w.id} data-testid={`ws-${w.slug}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-block h-4 w-4 rounded-full" style={{ background: w.brandColor }} aria-hidden />
                      <h3 className="text-2xl">{w.name}</h3>
                      <Badge>{w.kind}</Badge>
                      {w.expiresAt && w.expiresAt < new Date() ? <Badge tone="skip">expired</Badge> : null}
                    </div>
                    <p className="text-sm text-muted">
                      /w/{w.slug} · {w._count.memberships} members · {w.packages.length} packages · {w._count.feedback} feedback ·
                      expires {w.expiresAt ? w.expiresAt.toLocaleDateString("en-IN", { dateStyle: "medium" }) : "never"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/w/${w.slug}`} className="flex min-h-11 items-center rounded-full border border-line px-4">Open</Link>
                    <Link href={`/w/${w.slug}/admin`} className="flex min-h-11 items-center rounded-full border border-line px-4">Admin view</Link>
                    <Link href={`/owner?ws=${w.slug}#activity`} className="flex min-h-11 items-center rounded-full border border-line px-4">Activity</Link>
                  </div>
                </div>
                <WorkspaceActions
                  id={w.id}
                  name={w.name}
                  links={w.demoLinks.map((l) => ({ url: `${config.baseUrl}/d/${l.token}`, label: l.label, role: l.role, uses: l.uses, expires: l.expiresAt.toISOString(), expired: l.expiresAt < new Date() }))}
                />
              </Card>
            ))}
          </div>
        </section>

        <section aria-labelledby="new-h">
          <h2 id="new-h" className="mb-3">Create a workspace for a client</h2>
          <CreateWorkspace packages={packages.map((p) => ({ id: p.id, name: p.name, isFree: p.isFree }))} />
        </section>

        <section aria-labelledby="activity" id="activity">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <h2>Activity {filterWs ? `· ${filterWs.name}` : "· all workspaces"}</h2>
            <nav aria-label="Filter activity" className="flex flex-wrap gap-2 text-sm">
              <Link className={`rounded-full border px-3 py-2 ${!filterWs ? "border-brand" : "border-line"}`} href="/owner#activity">All</Link>
              {workspaces.map((w) => <Link key={w.id} className={`rounded-full border px-3 py-2 ${filterWs?.id === w.id ? "border-brand" : "border-line"}`} href={`/owner?ws=${w.slug}#activity`}>{w.name}</Link>)}
            </nav>
          </div>
          <Card className="max-h-[28rem] overflow-y-auto p-0" tabIndex={0} role="region" aria-label="Recent activity">
            {events.length ? (
              <ol data-testid="activity-list">
                {events.map((e) => (
                  <li key={e.id} className="flex flex-wrap gap-x-3 border-b border-line px-4 py-2 text-sm last:border-0">
                    <time className="w-36 shrink-0 text-muted">{e.createdAt.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</time>
                    <span className="font-medium">{e.user?.name ?? "Removed user"}</span>
                    <span>{EVENT_LABEL[e.type] ?? e.type}</span>
                    <code className="break-all text-muted">{e.ref}</code>
                    {!filterWs ? <span className="ml-auto text-muted">{e.workspace.name}</span> : null}
                  </li>
                ))}
              </ol>
            ) : <p className="p-4 text-muted">No activity yet.</p>}
          </Card>
        </section>

        <section aria-labelledby="fb-h">
          <h2 id="fb-h" className="mb-3">Feedback inbox</h2>
          {feedback.length ? (
            <div className="grid gap-3 md:grid-cols-2" data-testid="feedback-inbox">
              {feedback.map((f) => (
                <Card key={f.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{f.workspace.name}</span>
                    <Badge tone="brand">{"★".repeat(f.rating)}{"☆".repeat(5 - f.rating)}</Badge>
                  </div>
                  <p className="mt-2">{f.text || <span className="text-muted">No comment</span>}</p>
                  <p className="mt-2 text-sm text-muted">{f.user?.name ?? "Visitor"} · {f.page} · {f.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
                </Card>
              ))}
            </div>
          ) : <Card><p className="text-muted">No feedback yet. Every member page has a Feedback button.</p></Card>}
        </section>

        <section aria-labelledby="ob-h">
          <h2 id="ob-h" className="mb-3">Email outbox (simulated)</h2>
          {outbox.length ? (
            <div className="space-y-3">
              {outbox.map((o) => (
                <Card key={o.id}>
                  <p className="text-sm text-muted">To {o.to} · {o.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
                  <p className="font-medium">{o.subject}</p>
                  <pre className="mt-2 whitespace-pre-wrap font-sans text-sm">{o.body}</pre>
                </Card>
              ))}
            </div>
          ) : <Card><p className="text-muted">No messages. Invites created in a client admin console appear here instead of being emailed.</p></Card>}
        </section>
      </main>
    </>
  );
}
