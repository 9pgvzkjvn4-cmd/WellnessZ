import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiMember, bad } from "@/lib/auth/api";
import { parseJson } from "@/lib/validation";
import { brandingSchema } from "@/lib/adminSchemas";

export async function POST(req: Request) {
  const p = await parseJson(req, brandingSchema);
  if ("error" in p) return bad(p.error);
  const m = await apiMember(p.data.workspace);
  if ("error" in m) return m.error;
  if (m.role !== "admin") return bad("Admins only", 403);
  await prisma.workspace.update({
    where: { id: m.workspace.id },
    data: { name: p.data.name, brandColor: p.data.brandColor.toLowerCase(), welcomeText: p.data.welcomeText, logoUrl: p.data.logoUrl || null },
  });
  return NextResponse.json({ ok: true });
}
