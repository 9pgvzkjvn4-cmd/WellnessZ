import Link from "next/link";
import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { Badge, Card, PageTitle } from "@/components/ui";

export const metadata = { title: "Condition guides" };
const EVIDENCE_TONE = { strong: "keep", moderate: "modify", emerging: "neutral" } as const;

export default async function Conditions({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireMember(slug);
  const conditions = await prisma.condition.findMany({ orderBy: { sortOrder: "asc" } });
  const groups = Array.from(new Set(conditions.map((c) => c.group)));
  return (
    <div>
      <PageTitle title="Condition guides" sub="How yoga can support each of 17 common health concerns alongside medical care: a timed sequence, what to avoid, and how strong the evidence is." />
      {groups.map((g) => (
        <section key={g} className="mb-8">
          <h2 className="mb-3">{g}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {conditions.filter((c) => c.group === g).map((c) => (
              <li key={c.id}>
                <Card className="h-full">
                  <Link href={`/w/${slug}/conditions/${c.id}`} className="font-serif text-xl font-semibold text-maroon">{c.label}</Link>
                  <p className="mt-1"><Badge tone={EVIDENCE_TONE[c.evidence as keyof typeof EVIDENCE_TONE] ?? "neutral"}>Evidence: {c.evidence}</Badge></p>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
