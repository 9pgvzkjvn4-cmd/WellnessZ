// npm run content:check
// Validates every file in content/ against the schema and the six hard rules, without touching your database.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-check-'));
process.env.DATA_DIR = tmp;
const { openDb } = await import('../server/db.js');
const { seedCore } = await import('../server/seed.js');
openDb();
const lines = [];
const r = seedCore({ force: true, log: (m) => lines.push(m) });
fs.rmSync(tmp, { recursive: true, force: true });
const want = new Set(fs.readdirSync(new URL('../content/topics/', import.meta.url)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(new URL(`../content/topics/${f}`, import.meta.url))).status === 'published' ? f.replace(/\.json$/, '') : null).filter(Boolean));
const blockedWanted = (r.blocked || []).filter((b) => want.has(b.slug));
console.log(`\n  ${r.topics} topics, ${r.published} published. ${r.warnings.length} warning(s). ${blockedWanted.length} topic(s) marked published but blocked.`);
r.warnings.forEach((w) => console.log(`  warning: ${w}`));
for (const b of blockedWanted) for (const p of b.problems.filter((x) => x.level === 'error')) console.log(`  BLOCKED ${b.slug}: [${p.rule}] ${p.message}`);
console.log('');
process.exit(blockedWanted.length ? 1 : 0);
