import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { PageTitle } from "@/components/ui";
import { PoseGrid } from "@/components/PoseGrid";

export const metadata = { title: "Pose library" };

export default async function Poses({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireMember(slug);
  const poses = await prisma.pose.findMany({ orderBy: { name: "asc" } });
  return (
    <div>
      <PageTitle title="Pose library" sub={`${poses.length} poses, each with its English and Sanskrit name and the cautions to keep in mind.`} />
      <PoseGrid slug={slug} poses={poses.map((p) => ({ key: p.key, name: p.name, sanskrit: p.sanskrit, image: `/api/media/${p.imagePath}` }))} />
    </div>
  );
}
