import { PrismaClient } from "@prisma/client";
import { importContent, readJson } from "../src/lib/db/content";
import { ensureOwner, seedWorkspace, type WorkspaceSeed } from "../src/lib/db/workspaces";
import { config } from "../src/lib/config";

/** Idempotent seed: content, owner, and the three demo workspaces. Safe to run any number of times. */
async function main() {
  const prisma = new PrismaClient();
  const only = process.argv.includes("--content-only");
  const { ready } = await importContent(prisma, config.seedDir, config.mediaDir);
  console.log(`content imported (${ready} episodes ready)`);
  if (!only) {
    await ensureOwner(prisma);
    const workspaces = readJson<WorkspaceSeed[]>(config.seedDir, "workspaces.json");
    for (const ws of workspaces) {
      const existing = await prisma.workspace.findUnique({ where: { slug: ws.slug } });
      if (!existing) {
        await seedWorkspace(prisma, ws);
        console.log(`workspace created: ${ws.name}`);
      } else {
        console.log(`workspace kept: ${ws.name} (use reset to restore it)`);
      }
    }
  }
  const counts = {
    packages: await prisma.package.count(), episodes: await prisma.episode.count(),
    conditions: await prisma.condition.count(), flags: await prisma.safetyFlag.count(),
    poses: await prisma.pose.count(), practices: await prisma.libraryPractice.count(),
    videos: await prisma.libraryVideo.count(), workspaces: await prisma.workspace.count(),
  };
  console.log(counts);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
