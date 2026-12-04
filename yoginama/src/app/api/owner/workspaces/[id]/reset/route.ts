import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiUser, bad } from "@/lib/auth/api";
import { resetWorkspace } from "@/lib/db/workspaces";

/** Owner only: restores one workspace (or "all") to its seeded state. */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await apiUser();
  if (!user) return bad("Sign in required", 401);
  if (!user.isOwner) return bad("Owner only", 403);
  const { id } = await params;
  const ids = id === "all" ? (await prisma.workspace.findMany({ select: { id: true } })).map((w) => w.id) : [id];
  for (const wid of ids) {
    const exists = await prisma.workspace.findUnique({ where: { id: wid } });
    if (!exists) return bad("Workspace not found", 404);
    await resetWorkspace(prisma, wid);
  }
  return NextResponse.json({ ok: true, reset: ids.length });
}
