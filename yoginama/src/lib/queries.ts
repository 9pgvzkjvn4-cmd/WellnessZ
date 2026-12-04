import { prisma, parseList } from "./db/client";

export async function enabledPackages(workspaceId: string) {
  const rows = await prisma.workspacePackage.findMany({
    where: { workspaceId },
    include: { package: { include: { episodes: { orderBy: { number: "asc" } } } } },
  });
  return rows.map((r) => ({ ...r.package, included: r.included })).sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function entitlementSet(userId: string, workspaceId: string) {
  const rows = await prisma.entitlement.findMany({ where: { userId, workspaceId } });
  return new Set(rows.map((r) => r.packageId));
}

export async function isEnabled(workspaceId: string, packageId: string) {
  return Boolean(await prisma.workspacePackage.findUnique({ where: { workspaceId_packageId: { workspaceId, packageId } } }));
}

/** Consecutive days (ending today or yesterday) with at least one play. */
export async function streakDays(userId: string, workspaceId: string, now = new Date()) {
  const plays = await prisma.event.findMany({
    where: { userId, workspaceId, type: { in: ["play", "complete"] } },
    select: { createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const progress = await prisma.progress.findMany({ where: { userId, workspaceId }, select: { updatedAt: true } });
  const days = new Set([...plays.map((p) => p.createdAt), ...progress.map((p) => p.updatedAt)].map((d) => d.toISOString().slice(0, 10)));
  let streak = 0;
  const d = new Date(now);
  if (!days.has(d.toISOString().slice(0, 10))) d.setUTCDate(d.getUTCDate() - 1);
  while (days.has(d.toISOString().slice(0, 10))) {
    streak++;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return streak;
}

export { parseList };
