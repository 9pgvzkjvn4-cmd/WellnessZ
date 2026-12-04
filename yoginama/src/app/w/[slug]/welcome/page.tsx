import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { config } from "@/lib/config";
import { DISCLAIMER } from "@/lib/disclaimer";
import { Card } from "@/components/ui";
import { AcceptConsent } from "./AcceptConsent";

export const metadata = { title: "Before you begin" };

export default async function Welcome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { user, workspace } = await requireMember(slug, { skipConsent: true });
  const has = await prisma.consent.findFirst({ where: { userId: user.id, workspaceId: workspace.id, version: config.consentVersion } });
  if (has || user.isOwner) redirect(`/w/${slug}`);
  return (
    <div className="mx-auto max-w-2xl">
      <h1>Before you begin</h1>
      <p className="mt-2 text-lg">{workspace.name} uses Yoginama guided yoga programmes. Yoga supports health alongside medical care.</p>
      <Card className="mt-6 border-saffron">
        <h2 className="mb-2">Wellness disclaimer</h2>
        <p data-testid="disclaimer-text">{DISCLAIMER}</p>
      </Card>
      <AcceptConsent slug={slug} />
    </div>
  );
}
