import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiMember, bad } from "@/lib/auth/api";
import { parseJson } from "@/lib/validation";
import { inviteSchema } from "@/lib/adminSchemas";
import { addDays, newToken } from "@/lib/db/workspaces";
import { config } from "@/lib/config";

/** Invite = a personal member demo link plus a simulated email in the outbox. */
export async function POST(req: Request) {
  const p = await parseJson(req, inviteSchema);
  if ("error" in p) return bad(p.error);
  const m = await apiMember(p.data.workspace);
  if ("error" in m) return m.error;
  if (m.role !== "admin") return bad("Admins only", 403);
  const token = newToken();
  await prisma.demoLink.create({
    data: { token, workspaceId: m.workspace.id, role: "member", label: `Invite for ${p.data.name}`, expiresAt: addDays(config.demoLinkDays) },
  });
  const url = `${config.baseUrl}/d/${token}`;
  await prisma.outboxMessage.create({
    data: {
      workspaceId: m.workspace.id,
      to: p.data.email,
      subject: `${m.workspace.name} invites you to Yoginama`,
      body: `Namaste ${p.data.name},\n\n${m.workspace.name} has invited you to guided yoga programmes on Yoginama.\nOpen your private link: ${url}\n\nThis link expires in ${config.demoLinkDays} days.`,
    },
  });
  return NextResponse.json({ ok: true, url });
}
