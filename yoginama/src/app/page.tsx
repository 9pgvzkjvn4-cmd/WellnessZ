import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";

export default async function Home() {
  const user = await getUser();
  if (!user) redirect("/login");
  if (user.isOwner) redirect("/owner");
  const m = await prisma.membership.findFirst({ where: { userId: user.id }, include: { workspace: true } });
  if (!m) redirect("/login");
  redirect(`/w/${m.workspace.slug}`);
}
