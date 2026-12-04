import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { config } from "@/lib/config";
import { createToken, SESSION_COOKIE, SESSION_DAYS } from "@/lib/auth/token";
import { grantDefaultEntitlements } from "@/lib/db/workspaces";
import { apiUser } from "@/lib/auth/api";
import { requestOrigin } from "@/lib/http";

/**
 * Demo link: signs the visitor in and opens their workspace.
 * Each visitor becomes a guest account in that workspace, so several people can use one link
 * without sharing progress. A returning visitor with a valid session keeps their account.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const base = requestOrigin(req);
  const link = await prisma.demoLink.findUnique({ where: { token }, include: { workspace: true } });
  if (!link) return NextResponse.redirect(new URL("/expired?reason=missing", base), 303);
  if (link.expiresAt < new Date() || (link.workspace.expiresAt && link.workspace.expiresAt < new Date())) {
    return NextResponse.redirect(new URL("/expired", base), 303);
  }
  const ws = link.workspace;
  const existing = await apiUser();
  if (existing) {
    const m = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: existing.id, workspaceId: ws.id } } });
    if (m && (m.role === link.role || m.role === "admin")) {
      return NextResponse.redirect(new URL(link.role === "admin" ? `/w/${ws.slug}/admin` : `/w/${ws.slug}`, base), 303);
    }
  }
  const n = (await prisma.membership.count({ where: { workspaceId: ws.id, isSample: false } })) + 1;
  const name = link.role === "admin" ? `Guest admin ${n}` : `Guest ${n}`;
  const user = await prisma.user.create({
    data: { email: `guest-${crypto.randomUUID()}@${ws.slug}.guest`, name, isGuest: true },
  });
  await prisma.membership.create({ data: { userId: user.id, workspaceId: ws.id, role: link.role, isSample: false } });
  await grantDefaultEntitlements(prisma, user.id, ws.id);
  await prisma.demoLink.update({ where: { token }, data: { uses: { increment: 1 } } });
  await prisma.event.create({ data: { workspaceId: ws.id, userId: user.id, type: "join", ref: token } });

  const res = NextResponse.redirect(new URL(link.role === "admin" ? `/w/${ws.slug}/admin` : `/w/${ws.slug}/welcome`, base), 303);
  res.cookies.set(SESSION_COOKIE, createToken(user.id, config.sessionSecret), {
    httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: "/", maxAge: SESSION_DAYS * 86_400,
  });
  return res;
}
