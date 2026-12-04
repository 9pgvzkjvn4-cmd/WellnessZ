import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { loadAdvisorData } from "@/lib/advisor/data";
import { enabledPackages } from "@/lib/queries";
import { PageTitle } from "@/components/ui";
import { AdvisorForm } from "@/components/AdvisorForm";

export const metadata = { title: "Pathway Advisor" };

export default async function AdvisorPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { workspace } = await requireMember(slug);
  const [data, enabled, practices, poses] = await Promise.all([
    loadAdvisorData(),
    enabledPackages(workspace.id),
    prisma.libraryPractice.findMany({ include: { videos: { orderBy: { sortOrder: "asc" } } } }),
    prisma.pose.findMany(),
  ]);
  return (
    <div>
      <PageTitle
        title="Pathway Advisor"
        sub="Tick what applies to you. Your answers stay on this device: they are never sent to the server or stored. You can save only the list of recommended packages."
      />
      <AdvisorForm
        slug={slug}
        workspaceName={workspace.name}
        data={data}
        enabled={enabled.map((p) => p.id)}
        practices={practices.map((p) => ({ id: p.id, name: p.name, videos: p.videos.map((v) => ({ youtubeId: v.youtubeId, title: v.title, channel: v.channel })) }))}
        poses={Object.fromEntries(poses.map((p) => [p.key, `/api/media/${p.imagePath}`]))}
      />
    </div>
  );
}
