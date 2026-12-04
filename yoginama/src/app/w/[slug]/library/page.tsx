import { requireMember } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { PageTitle } from "@/components/ui";
import { Library } from "@/components/Library";

export const metadata = { title: "Free video library" };
const GROUPS = { styles: "Yoga styles", breath: "Breath, meditation and kriyas", conditions: "Health conditions" };

export default async function LibraryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireMember(slug);
  const practices = await prisma.libraryPractice.findMany({ orderBy: { sortOrder: "asc" }, include: { videos: { orderBy: { sortOrder: "asc" } } } });
  return (
    <div>
      <PageTitle title="Free video library" sub="Free yoga videos from other teachers on YouTube, grouped by practice. Videos open on YouTube in a new tab; Yoginama does not host or copy them." />
      <Library
        groups={GROUPS}
        practices={practices.map((p) => ({
          id: p.id, group: p.group, name: p.name, sanskrit: p.sanskrit,
          videos: p.videos.map((v) => ({ youtubeId: v.youtubeId, title: v.title, channel: v.channel, checked: v.checked, note: v.note })),
        }))}
      />
    </div>
  );
}
