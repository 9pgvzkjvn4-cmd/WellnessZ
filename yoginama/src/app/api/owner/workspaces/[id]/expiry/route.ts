import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiUser, bad } from "@/lib/auth/api";
import { parseJson } from "@/lib/validation";
import { expirySchema } from "@/lib/adminSchemas";
import { addDays } from "@/lib/db/workspaces";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser();
  if (!user) return bad("Sign in required", 401);
  if (!user.isOwner) return bad("Owner only", 403);
  const p = await parseJson(req, expirySchema);
  if ("error" in p) return bad(p.error);
  const { id } = await params;
  const expiresAt = addDays(p.data.days);
  await prisma.workspace.update({ where: { id }, data: { expiresAt } });
  await prisma.demoLink.updateMany({ where: { workspaceId: id, expiresAt: { lt: expiresAt } }, data: { expiresAt } });
  return NextResponse.json({ ok: true, expiresAt });
}
