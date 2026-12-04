import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiUser, bad } from "@/lib/auth/api";
import { parseJson } from "@/lib/validation";
import { createWorkspaceSchema } from "@/lib/adminSchemas";
import { addDays, seedWorkspace } from "@/lib/db/workspaces";
import { slugify, workspaceFromTemplate } from "@/lib/templates";
import { config } from "@/lib/config";

/** Owner only: creates a workspace from a template, ready to use through its demo link. */
export async function POST(req: Request) {
  const user = await apiUser();
  if (!user) return bad("Sign in required", 401);
  if (!user.isOwner) return bad("Owner only", 403);
  const p = await parseJson(req, createWorkspaceSchema);
  if ("error" in p) return bad(p.error);
  let slug = slugify(p.data.name);
  for (let i = 2; await prisma.workspace.findUnique({ where: { slug } }); i++) slug = `${slugify(p.data.name)}-${i}`;
  const seed = workspaceFromTemplate({ ...p.data, slug });
  const ws = await seedWorkspace(prisma, seed, { expiresAt: addDays(p.data.expiresInDays) });
  return NextResponse.json({
    ok: true,
    workspace: { id: ws.id, slug: ws.slug },
    memberLink: `${config.baseUrl}/d/${slug}-demo`,
    adminLink: `${config.baseUrl}/d/${slug}-admin`,
  });
}
