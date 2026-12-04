import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiMember, bad } from "@/lib/auth/api";
import { feedbackSchema, parseJson } from "@/lib/validation";

export async function POST(req: Request) {
  const p = await parseJson(req, feedbackSchema);
  if ("error" in p) return bad(p.error);
  const m = await apiMember(p.data.workspace);
  if ("error" in m) return m.error;
  await prisma.feedback.create({
    data: { workspaceId: m.workspace.id, userId: m.user.id, page: p.data.page, rating: p.data.rating, text: p.data.text.trim() },
  });
  return NextResponse.json({ ok: true });
}
