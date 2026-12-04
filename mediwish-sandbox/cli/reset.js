// npm run reset -- <slug> | --all
// Clears learner data in a workspace and restores its original settings and private content. Analytics and feedback are kept.
import { parseArgs, die } from './_args.js';
import { openDb } from '../server/db.js';
import { resetWorkspace, listWorkspaces } from '../server/workspaces.js';

const args = parseArgs();
openDb();
const slugs = args.all ? listWorkspaces().map((w) => w.slug) : args._;
if (!slugs.length) die('Usage: npm run reset -- <workspace-slug>   or   npm run reset -- --all');
for (const s of slugs) {
  try { resetWorkspace(s); console.log(`  reset ${s}`); } catch (e) { console.error(`  ${s}: ${e.message}`); process.exitCode = 1; }
}
