// npm run workspace:create -- --slug sunrise --name "Sunrise Hospital" [--logo ./logo.png] [--colors "#1D4ED8,#F59E0B"]
//   [--traditions all|ayurveda,tcm,modern] [--languages en,hi] [--default-language en] [--region IN]
//   [--expires 2027-03-31 | --days 60] [--archetype hospital] [--welcome "Staff learning library"] [--no-drafts] [--admin-code CODE]
import { parseArgs, die } from './_args.js';
import { openDb } from '../server/db.js';
import { seedCore } from '../server/seed.js';
import { createWorkspace } from '../server/workspaces.js';

const a = parseArgs();
if (!a.slug || !a.name) die('Usage: npm run workspace:create -- --slug sunrise --name "Sunrise Hospital" [--logo file.png] [--colors "#hex,#hex"] [--traditions all|list] [--languages en,hi] [--region IN] [--expires YYYY-MM-DD]');
openDb();
seedCore({ log: () => {} }); // makes sure the core library exists (no-op if already loaded)
const [primary, accent] = String(a.colors || '').split(',').map((s) => s.trim()).filter(Boolean);
const list = (v) => (v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : undefined);
try {
  const r = createWorkspace({
    slug: a.slug, name: a.name, archetype: a.archetype, logo_file: a.logo, primary_color: primary, accent_color: accent,
    traditions: a.traditions === 'all' || !a.traditions ? 'all' : list(a.traditions), languages: list(a.languages),
    default_language: a['default-language'], region: a.region, expires_at: a.expires, expires_in_days: a.days ? Number(a.days) : undefined,
    draft_preview: !a['no-drafts'], welcome_message: a.welcome, admin_code: a['admin-code'],
  });
    console.log(`\n  Created ${r.workspace.name} (${r.workspace.slug}), expires ${r.workspace.expires_at.slice(0, 10)}.`);
  console.log(`  Path link:       ${r.urls.full}`);
  console.log(`  Subdomain link:  ${r.urls.subdomain}`);
  console.log(`  Admin code:      ${r.adminCode}   (shown once; store it in your password manager)\n`);
} catch (e) { die(e.message); }
