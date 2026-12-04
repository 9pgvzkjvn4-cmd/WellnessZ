import { PrismaClient } from "@prisma/client";
import { resetWorkspace } from "../src/lib/db/workspaces";

/** make reset: restores every workspace to its seeded state (sample members, progress, entitlements). */
async function main() {
  const prisma = new PrismaClient();
  const all = await prisma.workspace.findMany();
  for (const w of all) {
    await resetWorkspace(prisma, w.id);
    console.log(`reset: ${w.name}`);
  }
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
