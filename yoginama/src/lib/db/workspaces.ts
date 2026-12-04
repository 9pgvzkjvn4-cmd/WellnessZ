import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { hashPassword } from "../auth/password";
import { config } from "../config";

export interface WorkspaceSeed {
  slug: string;
  name: string;
  kind: "studio" | "clinic" | "corporate" | "individual";
  brandColor: string;
  welcomeText?: string;
  logoUrl?: string | null;
  packages: string[];
  included?: string[];
  admin: { name: string; email: string };
  members: {
    name: string;
    email: string;
    progress?: { episode: string; positionSec: number; completed?: boolean }[];
    pathway?: string[];
  }[];
}

export const FREE_PACKAGE = "P10";

export function newToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export function addDays(days: number, from = new Date()): Date {
  return new Date(from.getTime() + days * 86_400_000);
}

let cachedHash: Promise<string> | null = null;
function samplePasswordHash() {
  cachedHash ??= hashPassword(config.samplePassword);
  return cachedHash;
}

/** Grants the free package and the workspace's included packages to one member. */
export async function grantDefaultEntitlements(prisma: PrismaClient, userId: string, workspaceId: string) {
  const included = await prisma.workspacePackage.findMany({ where: { workspaceId, included: true } });
  const ids = new Set<string>([FREE_PACKAGE, ...included.map((p) => p.packageId)]);
  for (const packageId of ids) {
    await prisma.entitlement.upsert({
      where: { userId_workspaceId_packageId: { userId, workspaceId, packageId } },
      create: { userId, workspaceId, packageId, source: packageId === FREE_PACKAGE ? "free" : "granted" },
      update: {},
    });
  }
}

/**
 * Removes all member data of a workspace (users that belong only to it, progress, entitlements,
 * pathways, consents, events, outbox). Demo links and the feedback inbox are kept.
 */
export async function clearWorkspaceMembers(prisma: PrismaClient, workspaceId: string) {
  const memberships = await prisma.membership.findMany({ where: { workspaceId }, include: { user: { include: { memberships: true } } } });
  const toDelete = memberships
    .filter((m) => !m.user.isOwner && m.user.memberships.every((x) => x.workspaceId === workspaceId))
    .map((m) => m.userId);
  await prisma.progress.deleteMany({ where: { workspaceId } });
  await prisma.entitlement.deleteMany({ where: { workspaceId } });
  await prisma.savedPathway.deleteMany({ where: { workspaceId } });
  await prisma.consent.deleteMany({ where: { workspaceId } });
  await prisma.event.deleteMany({ where: { workspaceId } });
  await prisma.outboxMessage.deleteMany({ where: { workspaceId } });
  await prisma.membership.deleteMany({ where: { workspaceId } });
  await prisma.user.deleteMany({ where: { id: { in: toDelete } } });
}

/** Creates or restores one workspace exactly as described by its seed. Idempotent. */
export async function seedWorkspace(prisma: PrismaClient, seed: WorkspaceSeed, opts: { expiresAt?: Date | null } = {}) {
  const existing = await prisma.workspace.findUnique({ where: { slug: seed.slug } });
  const data = {
    name: seed.name,
    kind: seed.kind,
    brandColor: seed.brandColor,
    welcomeText: seed.welcomeText ?? "",
    logoUrl: seed.logoUrl ?? null,
    seedJson: JSON.stringify(seed),
  };
  const ws = existing
    ? await prisma.workspace.update({ where: { id: existing.id }, data })
    : await prisma.workspace.create({
        data: { slug: seed.slug, ...data, expiresAt: opts.expiresAt === undefined ? addDays(config.demoLinkDays * 2) : opts.expiresAt },
      });

  await clearWorkspaceMembers(prisma, ws.id);

  await prisma.workspacePackage.deleteMany({ where: { workspaceId: ws.id } });
  const pkgs = Array.from(new Set([...seed.packages, FREE_PACKAGE]));
  await prisma.workspacePackage.createMany({
    data: pkgs.map((packageId) => ({ workspaceId: ws.id, packageId, included: (seed.included ?? []).includes(packageId) })),
  });

  const passwordHash = await samplePasswordHash();
  const people = [
    { ...seed.admin, role: "admin", progress: [], pathway: undefined },
    ...seed.members.map((m) => ({ ...m, role: "member" })),
  ];
  for (const p of people) {
    const user = await prisma.user.upsert({
      where: { email: p.email.toLowerCase() },
      create: { email: p.email.toLowerCase(), name: p.name, passwordHash },
      update: { name: p.name, passwordHash },
    });
    await prisma.membership.create({ data: { userId: user.id, workspaceId: ws.id, role: p.role, isSample: true } });
    await grantDefaultEntitlements(prisma, user.id, ws.id);
    await prisma.consent.create({ data: { userId: user.id, workspaceId: ws.id, version: config.consentVersion } });
    for (const pr of p.progress ?? []) {
      const ep = await prisma.episode.findUnique({ where: { slug: pr.episode } });
      if (!ep) continue;
      await prisma.progress.create({
        data: {
          userId: user.id, workspaceId: ws.id, episodeId: ep.id, positionSec: pr.positionSec,
          completedAt: pr.completed ? new Date() : null,
        },
      });
    }
    if (p.pathway?.length) {
      await prisma.savedPathway.create({ data: { userId: user.id, workspaceId: ws.id, packageIds: JSON.stringify(p.pathway) } });
    }
  }

  // Every seeded workspace has a member demo link and an admin demo link with readable tokens.
  for (const role of ["member", "admin"] as const) {
    const token = `${seed.slug}-${role === "member" ? "demo" : "admin"}`;
    const found = await prisma.demoLink.findUnique({ where: { token } });
    if (!found) {
      await prisma.demoLink.create({
        data: { token, workspaceId: ws.id, role, label: role === "member" ? "Client demo link" : "Client admin link", expiresAt: addDays(config.demoLinkDays) },
      });
    }
  }
  return ws;
}

/** One-click reset: restores sample members, progress and entitlements from the stored template. */
export async function resetWorkspace(prisma: PrismaClient, workspaceId: string) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
  const seed = JSON.parse(ws.seedJson) as WorkspaceSeed;
  seed.slug = ws.slug;
  return seedWorkspace(prisma, seed);
}

export async function ensureOwner(prisma: PrismaClient) {
  const passwordHash = await hashPassword(config.ownerPassword);
  return prisma.user.upsert({
    where: { email: config.ownerEmail },
    create: { email: config.ownerEmail, name: "Yoginama owner", passwordHash, isOwner: true },
    update: { passwordHash, isOwner: true },
  });
}
