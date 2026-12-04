import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { prisma } from "../db/client";
import { config } from "../config";
import { createToken, readToken, SESSION_COOKIE, SESSION_DAYS } from "./token";

export async function setSession(userId: string) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, createToken(userId, config.sessionSecret), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

export async function getUser() {
  const jar = await cookies();
  const payload = readToken(jar.get(SESSION_COOKIE)?.value, config.sessionSecret);
  if (!payload) return null;
  return prisma.user.findUnique({ where: { id: payload.uid } });
}

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getUser>>>;

export async function requireUser(next?: string) {
  const user = await getUser();
  if (!user) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return user;
}

/**
 * Resolves the workspace for a member page. A user who is not a member gets a 404,
 * so one client's workspace can never be seen from another's. The owner may view any workspace as admin.
 */
export async function requireMember(slug: string, opts: { admin?: boolean; skipConsent?: boolean } = {}) {
  const user = await requireUser(`/w/${slug}`);
  const workspace = await prisma.workspace.findUnique({ where: { slug } });
  if (!workspace) notFound();
  const membership = await prisma.membership.findUnique({
    where: { userId_workspaceId: { userId: user.id, workspaceId: workspace.id } },
  });
  if (!membership && !user.isOwner) notFound();
  const role = membership?.role ?? "admin";
  if (opts.admin && role !== "admin") notFound();
  if (workspace.expiresAt && workspace.expiresAt < new Date() && !user.isOwner) redirect("/expired");
  if (!opts.skipConsent && !user.isOwner) {
    const consent = await prisma.consent.findFirst({
      where: { userId: user.id, workspaceId: workspace.id, version: config.consentVersion },
    });
    if (!consent) redirect(`/w/${slug}/welcome`);
  }
  return { user, workspace, role, isAdmin: role === "admin" };
}

export async function requireOwner() {
  const user = await requireUser("/owner");
  if (!user.isOwner) notFound();
  return user;
}
