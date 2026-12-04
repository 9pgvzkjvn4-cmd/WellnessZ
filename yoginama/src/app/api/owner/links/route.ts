import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiUser, bad } from "@/lib/auth/api";
import { parseJson } from "@/lib/validation";
import { linkSchema } from "@/lib/adminSchemas";
import { addDays, newToken } from "@/lib/db/workspaces";
import { config } from "@/lib/config";

export async function POST(req: Request) {
  const user = await apiUser();
  if (!user) return bad("Sign in required", 401);
  if (!user.isOwner) return bad("Owner only", 403);
  const p = await parseJson(req, linkSchema);
  if ("error" in p) return bad(p.error);
  const ws = await prisma.workspace.findUnique({ where: { id: p.data.workspaceId } });
  if (!ws) return bad("Workspace not found", 404);
  const token = newToken();
  await prisma.demoLink.create({
    data: { token, workspaceId: ws.id, role: p.data.role, label: p.data.label || `${p.data.role === "admin" ? "Admin" : "Member"} link`, expiresAt: addDays(p.data.days) },
  });
  return NextResponse.json({ ok: true, url: `${config.baseUrl}/d/${token}` });
}
