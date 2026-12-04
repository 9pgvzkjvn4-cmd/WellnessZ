import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { isEnabled, parseList } from "@/lib/queries";
import { Card } from "@/components/ui";

export default async function ConditionPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { workspace } = await requireMember(slug);
  const c = await prisma.condition.findUnique({ where: { id }, include: { steps: { orderBy: { index: "asc" } } } });
  if (!c) notFound();
  const pkg = await prisma.package.findUnique({ where: { id: c.packageId } });
  const offered = await isEnabled(workspace.id, c.packageId);
  const poses = await prisma.pose.findMany();
  const pose = new Map(poses.map((p) => [p.key, p]));
  const total = c.steps.reduce((a, s) => a + s.minutes, 0);
  return (
    <div className="space-y-6">
      <p className="text-muted"><Link className="underline" href={`/w/${slug}/conditions`}>Condition guides</Link> / {c.label}</p>
      <h1>{c.label}</h1>
      <div className="grid gap-5 md:grid-cols-3">
        <Card><h2 className="mb-1 text-xl">Evidence</h2><p>{c.evidenceNote}</p><p className="mt-1 text-sm text-muted">Approximate; expert review is required before sale.</p></Card>
        <Card><h2 className="mb-1 text-xl">Main forms</h2><p>{c.forms}</p></Card>
        <Card>
          <h2 className="mb-1 text-xl">Package</h2>
          {pkg ? (offered ? <Link className="underline" href={`/w/${slug}/packages/${pkg.id}`}>{pkg.name} ({pkg.sanskrit})</Link> : <p>{pkg.name} (ask {workspace.name})</p>) : null}
        </Card>
      </div>
      <Card>
        <h2 className="mb-1 text-xl">Practices</h2>
        <p>{c.practices}</p>
      </Card>
      <Card>
        <h2 className="mb-3 text-xl">Sequence ({total} minutes)</h2>
        <ol className="grid gap-3 sm:grid-cols-2" data-testid="condition-sequence">
          {c.steps.map((s) => {
            const p = s.poseKey ? pose.get(s.poseKey) : undefined;
            return (
              <li key={s.id} className="flex gap-3 rounded-xl border border-line p-2">
                {p ? (
                  <Link href={`/w/${slug}/poses/${p.key}`} className="shrink-0"><img src={`/api/media/${p.imagePath}`} alt={p.name} className="h-16 w-24 rounded-lg object-cover" /></Link>
                ) : <div className="h-16 w-24 shrink-0 rounded-lg bg-bg" aria-hidden />}
                <div><p className="font-medium">{s.index + 1}. {s.label}</p><p className="text-sm text-muted">{s.minutes} min</p></div>
              </li>
            );
          })}
        </ol>
      </Card>
      <Card>
        <h2 className="mb-1 text-xl">Avoid</h2>
        <ul className="list-disc pl-5">{parseList(c.avoid).map((a) => <li key={a}>{a}</li>)}</ul>
        {c.refer ? <p className="mt-2"><strong>See a doctor first:</strong> {c.refer}</p> : null}
        {c.note ? <p className="mt-2 rounded-lg bg-bg p-3"><strong>Important:</strong> {c.note}</p> : null}
      </Card>
    </div>
  );
}
