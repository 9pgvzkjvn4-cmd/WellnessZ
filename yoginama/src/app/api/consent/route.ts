import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiMember, bad } from "@/lib/auth/api";
import { consentSchema, parseJson } from "@/lib/validation";
import { config } from "@/lib/config";

export async function POST(req: Request) {
  const p = await parseJson(req, consentSchema);
  if ("error" in p) return bad(p.error);
  const m = await apiMember(p.data.workspace);
  if ("error" in m) return m.error;
  await prisma.consent.create({ data: { userId: m.user.id, workspaceId: m.workspace.id, version: config.consentVersion } });
  await prisma.event.create({ data: { workspaceId: m.workspace.id, userId: m.user.id, type: "consent", ref: config.consentVersion } });
  return NextResponse.json({ ok: true });
}
