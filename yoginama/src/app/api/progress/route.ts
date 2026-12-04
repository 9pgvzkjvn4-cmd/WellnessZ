import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiMember, bad } from "@/lib/auth/api";
import { parseJson, progressSchema } from "@/lib/validation";

const COMPLETE_AT = 0.9;

/** Saves the playback position. Marks the episode complete at 90%. */
export async function POST(req: Request) {
  const p = await parseJson(req, progressSchema);
  if ("error" in p) return bad(p.error);
  const m = await apiMember(p.data.workspace);
  if ("error" in m) return m.error;
  const ep = await prisma.episode.findUnique({ where: { slug: p.data.episode } });
  if (!ep || ep.status !== "ready") return bad("Episode not found", 404);
  const ent = await prisma.entitlement.findUnique({
    where: { userId_workspaceId_packageId: { userId: m.user.id, workspaceId: m.workspace.id, packageId: ep.packageId } },
  });
  if (!ent && !m.user.isOwner) return bad("Not unlocked", 403);
  const duration = ep.durationSec || p.data.durationSec || 1;
  const done = p.data.positionSec / duration >= COMPLETE_AT;
  const key = { userId_workspaceId_episodeId: { userId: m.user.id, workspaceId: m.workspace.id, episodeId: ep.id } };
  const prev = await prisma.progress.findUnique({ where: key });
  const completedAt = prev?.completedAt ?? (done ? new Date() : null);
  await prisma.progress.upsert({
    where: key,
    create: { userId: m.user.id, workspaceId: m.workspace.id, episodeId: ep.id, positionSec: p.data.positionSec, completedAt },
    update: { positionSec: p.data.positionSec, completedAt },
  });
  if (done && !prev?.completedAt) {
    await prisma.event.create({ data: { workspaceId: m.workspace.id, userId: m.user.id, type: "complete", ref: ep.slug } });
  }
  return NextResponse.json({ ok: true, completed: Boolean(completedAt) });
}
