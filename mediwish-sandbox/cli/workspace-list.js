// npm run workspace:list
import { openDb } from '../server/db.js';
import { listWorkspaces, workspaceUrls } from '../server/workspaces.js';

openDb();
const rows = listWorkspaces();
console.log('');
for (const w of rows) {
  const status = w.is_expired ? 'expired' : w.status;
  console.log(`  ${w.slug.padEnd(16)} ${w.name.padEnd(30)} ${status.padEnd(8)} expires ${String(w.expires_at).slice(0, 10)}  ${w.region}  ${w.languages.join('+')}`);
  console.log(`  ${''.padEnd(16)} ${workspaceUrls(w.slug).full}`);
}
console.log(`\n  ${rows.length} workspace(s). Admin codes are shown only when a workspace is created.\n`);
