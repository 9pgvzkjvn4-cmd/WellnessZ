import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiMember, bad } from "@/lib/auth/api";
import { parseJson, pathwaySchema } from "@/lib/validation";

/** Saves the recommended package list. Package ids only; conditions and flags are rejected by the strict schema. */
export async function POST(req: Request) {
  const p = await parseJson(req, pathwaySchema);
  if ("error" in p) return bad(p.error);
  const m = await apiMember(p.data.workspace);
  if ("error" in m) return m.error;
  await prisma.savedPathway.deleteMany({ where: { userId: m.user.id, workspaceId: m.workspace.id } });
  await prisma.savedPathway.create({
    data: { userId: m.user.id, workspaceId: m.workspace.id, packageIds: JSON.stringify(Array.from(new Set(p.data.packageIds))) },
  });
  await prisma.event.create({ data: { workspaceId: m.workspace.id, userId: m.user.id, type: "pathway_saved", ref: "home" } });
  return NextResponse.json({ ok: true });
}
