import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiMember, bad } from "@/lib/auth/api";
import { parseJson } from "@/lib/validation";
import { packagesSchema } from "@/lib/adminSchemas";
import { FREE_PACKAGE } from "@/lib/db/workspaces";

export async function POST(req: Request) {
  const p = await parseJson(req, packagesSchema);
  if ("error" in p) return bad(p.error);
  const m = await apiMember(p.data.workspace);
  if ("error" in m) return m.error;
  if (m.role !== "admin") return bad("Admins only", 403);
  const list = p.data.packages.filter((x) => x.id !== FREE_PACKAGE);
  await prisma.$transaction([
    prisma.workspacePackage.deleteMany({ where: { workspaceId: m.workspace.id } }),
    prisma.workspacePackage.createMany({
      data: [...list.map((x) => ({ workspaceId: m.workspace.id, packageId: x.id, included: x.included })), { workspaceId: m.workspace.id, packageId: FREE_PACKAGE, included: false }],
    }),
  ]);
  // Newly included packages are granted to every current member.
  const members = await prisma.membership.findMany({ where: { workspaceId: m.workspace.id } });
  for (const inc of list.filter((x) => x.included)) {
    for (const mem of members) {
      await prisma.entitlement.upsert({
        where: { userId_workspaceId_packageId: { userId: mem.userId, workspaceId: m.workspace.id, packageId: inc.id } },
        create: { userId: mem.userId, workspaceId: m.workspace.id, packageId: inc.id, source: "granted" },
        update: {},
      });
    }
  }
  return NextResponse.json({ ok: true });
}
