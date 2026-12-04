import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { prisma } from "@/lib/db/client";
import { apiUser } from "@/lib/auth/api";
import { config } from "@/lib/config";
import { MIME, parseRange, resolveMedia } from "@/lib/media";

export const dynamic = "force-dynamic";

/**
 * Range-capable media stream. Requires a session. Episode videos and captions also require an
 * entitlement to the episode's package in one of the user's workspaces.
 */
export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const user = await apiUser();
  if (!user) return new Response("Sign in required", { status: 401 });
  const { path: parts } = await params;
  const file = resolveMedia(config.mediaDir, parts);
  if (!file) return new Response("Not found", { status: 404 });

  if (parts[0] === "episodes") {
    const ep = await prisma.episode.findUnique({ where: { slug: parts[1] } });
    if (!ep) return new Response("Not found", { status: 404 });
    const isPoster = parts[2] === "poster.jpg";
    if (!isPoster && !user.isOwner) {
      const ent = await prisma.entitlement.findFirst({ where: { userId: user.id, packageId: ep.packageId } });
      if (!ent) return new Response("This package is not unlocked", { status: 403 });
    }
  } else if (parts[0] !== "poses" && parts[0] !== "brand") {
    return new Response("Not found", { status: 404 });
  }

  const stat = fs.statSync(file);
  const type = MIME[path.extname(file).toLowerCase()];
  const common = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "Last-Modified": stat.mtime.toUTCString(),
  };
  const range = parseRange(req.headers.get("range"), stat.size);
  if (range === null) {
    return new Response(null, { status: 416, headers: { ...common, "Content-Range": `bytes */${stat.size}` } });
  }
  if (range === "none") {
    const body = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
    return new Response(body, { status: 200, headers: { ...common, "Content-Length": String(stat.size) } });
  }
  const { start, end } = range;
  const body = Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream;
  return new Response(body, {
    status: 206,
    headers: { ...common, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${stat.size}` },
  });
}

export async function HEAD(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const res = await GET(req, ctx);
  return new Response(null, { status: res.status, headers: res.headers });
}
