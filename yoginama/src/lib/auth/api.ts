import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "../db/client";
import { config } from "../config";
import { readToken, SESSION_COOKIE } from "./token";

/** Session lookup for route handlers. Returns null when signed out. */
export async function apiUser() {
  const jar = await cookies();
  const payload = readToken(jar.get(SESSION_COOKIE)?.value, config.sessionSecret);
  if (!payload) return null;
  return prisma.user.findUnique({ where: { id: payload.uid } });
}

/** The user's workspace membership for API calls; owner counts as admin anywhere. */
export async function apiMember(workspaceSlug: string) {
  const user = await apiUser();
  if (!user) return { error: NextResponse.json({ error: "Sign in required" }, { status: 401 }) } as const;
  const workspace = await prisma.workspace.findUnique({ where: { slug: workspaceSlug } });
  if (!workspace) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) } as const;
  const m = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId: workspace.id } } });
  if (!m && !user.isOwner) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) } as const;
  return { user, workspace, role: m?.role ?? "admin" } as const;
}

export function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}
