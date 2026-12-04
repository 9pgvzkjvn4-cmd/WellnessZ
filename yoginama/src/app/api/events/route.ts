import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiMember, bad } from "@/lib/auth/api";
import { eventSchema, parseJson } from "@/lib/validation";

/** Page and play events for the engagement views. Never health data. */
export async function POST(req: Request) {
  const p = await parseJson(req, eventSchema);
  if ("error" in p) return bad(p.error);
  const m = await apiMember(p.data.workspace);
  if ("error" in m) return m.error;
  await prisma.event.create({ data: { workspaceId: m.workspace.id, userId: m.user.id, type: p.data.type, ref: p.data.ref } });
  return NextResponse.json({ ok: true });
}
