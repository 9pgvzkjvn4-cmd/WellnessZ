// npm run seed [-- --force]
// Loads the core library from content/ into the database and creates the demo workspaces.
// --force reloads core content even if it is already there. Workspace data is never deleted.
import { parseArgs } from './_args.js';
import { openDb } from '../server/db.js';
import { seedCore } from '../server/seed.js';
import { seedWorkspaces } from '../server/workspaces.js';

const args = parseArgs();
openDb();
const r = seedCore({ force: !!args.force, log: () => {} });
seedWorkspaces({ log: () => {} });
if (r.skipped) { console.log('\n  Core library is already loaded. Use  npm run seed -- --force  to reload it from content/.\n'); process.exit(0); }
console.log(`\n  Core library: ${r.topics} topics (${r.published} published), ${r.claims} claims, ${r.sources} sources, ${r.paths} paths, ${r.lessons} lessons.`);
if (r.blocked?.length) {
  console.log(`  ${r.blocked.length} topic(s) stayed in draft because a hard rule failed:`);
  for (const b of r.blocked) for (const p of b.problems.filter((x) => x.level === 'error')) console.log(`    ${b.slug}: [${p.rule}] ${p.message}`);
}
if (r.warnings?.length) { console.log(`  ${r.warnings.length} warning(s):`); r.warnings.slice(0, 30).forEach((w) => console.log(`    ${w}`)); }
console.log('');
