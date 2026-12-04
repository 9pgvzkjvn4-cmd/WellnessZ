import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [packages, episodes, ready] = await Promise.all([
      prisma.package.count(),
      prisma.episode.count(),
      prisma.episode.count({ where: { status: "ready" } }),
    ]);
    return NextResponse.json({ status: "ok", packages, episodes, readyEpisodes: ready });
  } catch (e) {
    return NextResponse.json({ status: "error", message: (e as Error).message }, { status: 503 });
  }
}
