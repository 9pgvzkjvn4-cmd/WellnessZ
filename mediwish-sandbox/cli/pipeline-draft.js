// npm run pipeline:draft -- --name Fenugreek --kind herb --traditions ayurveda,unani,modern [options]
//
// Drafts a new topic with AI from live evidence and saves it as a DRAFT for review in the Studio.
// Nothing is published: editors, evidence reviewers and the safety reviewer must approve it first.
//
//   --name         Topic name (required), e.g. "Fenugreek"
//   --slug         URL slug (default: from the name)
//   --scientific   Scientific name, e.g. "Trigonella foenum-graecum"
//   --kind         herb | mineral | formula | condition | practice | concept (default: herb)
//   --traditions   Comma-separated traditions to cover (default: modern)
//   --workspace    Save into one client workspace instead of the shared core library
//   --query        Your own PubMed query instead of the default
//   --max          Maximum PubMed records for the effect search (default 8)
//   --serious      Mark the topic as touching a serious condition (shows the clinician notice)
//   --offline      No network: use matching sources already in the register and the offline template
//   --template     Search the evidence but skip Claude (outline only)
//   --dry-run      Print the draft; do not save it
//
// Claude credentials: `ant auth login`, or ANTHROPIC_API_KEY. Model: CLAUDE_DRAFT_MODEL (default claude-opus-5-5).
// Without the SDK (npm install @anthropic-ai/sdk) or credentials, use --template or --offline.
import { parseArgs, die } from './_args.js';
import { openDb, getDb } from '../server/db.js';
import { seedCore } from '../server/seed.js';
import { seedWorkspaces, getWorkspace } from '../server/workspaces.js';
import { config, TRADITIONS } from '../server/config.js';
import {
  gatherEvidence, claudeDraft, templateDraft, checkDraft, toTopic, saveDraft, logJob, promptHash, costUsd,
} from '../server/pipeline.js';

const a = parseArgs();
if (!a.name || a.name === true) die('Usage: npm run pipeline:draft -- --name "Fenugreek" --kind herb --traditions ayurveda,unani,modern');
const name = String(a.name).trim();
const slug = String(a.slug || name).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').slice(0, 60);
const kind = String(a.kind || 'herb');
if (!['herb', 'mineral', 'formula', 'condition', 'practice', 'concept', 'drug'].includes(kind)) die(`Unknown kind "${kind}".`);
const traditions = String(a.traditions || 'modern').split(',').map((x) => x.trim()).filter(Boolean);
const badT = traditions.filter((t) => !TRADITIONS.includes(t));
if (badT.length) die(`Unknown tradition(s): ${badT.join(', ')}. Use: ${TRADITIONS.join(', ')}`);
const scientific = a.scientific && a.scientific !== true ? String(a.scientific) : '';
const offline = !!a.offline || config.pipelineOffline;

openDb();
seedCore({ log: () => {} });
seedWorkspaces({ log: () => {} });
const d = getDb();

let workspaceId = null;
if (a.workspace) {
  const w = getWorkspace(String(a.workspace));
  if (!w) die(`Workspace "${a.workspace}" not found. See: npm run workspace:list`);
  workspaceId = w.id;
}
const exists = d.prepare('SELECT 1 FROM topics WHERE slug = ? AND workspace_id IS ?').get(slug, workspaceId)
  || d.prepare('SELECT 1 FROM entities WHERE slug = ?').get(workspaceId ? `ws${workspaceId}-${slug}` : slug);
if (exists && !a['dry-run']) die(`A topic "${slug}" already exists here. Choose another --slug, or edit it in the Studio.`);

console.log(`\n  Drafting "${name}" (${kind}; ${traditions.join(', ')})${workspaceId ? ` for workspace ${a.workspace}` : ''}`);
const { evidence, trials, log } = await gatherEvidence({ name, scientific, query: a.query && String(a.query), offline, max: Number(a.max) || 8 });
log.forEach((l) => console.log(`  - ${l}`));
if (!evidence.length) {
  logJob(d, { slug, status: 'no_evidence', detail: log.join('; ') });
  die('No usable evidence found. Try --scientific, a broader --query, or check the network (or use --offline).');
}

const input = { name, scientific, kind, traditions, evidence, trials };
const hash = promptHash(input);
let draft; let model; let usage = {};
if (offline || a.template) {
  draft = templateDraft(input); model = 'offline-template';
  console.log('  - Claude skipped: outline built from the evidence list only');
} else {
  try {
    console.log(`  - Asking ${config.draftModel} for a draft (this can take a minute)…`);
    ({ draft, model, usage } = await claudeDraft(input));
  } catch (e) {
    logJob(d, { slug, model: config.draftModel, hash, status: 'failed', detail: e.message });
    if (e.code === 'NO_SDK') die(`${e.message}\n  Or run again with --template to save an outline without AI.`);
    die(`Draft failed: ${e.message}`);
  }
}

const { errors, warnings } = checkDraft(draft, new Set(evidence.map((s) => s.id)));
const cost = costUsd(model, usage.input_tokens, usage.output_tokens);
if (errors.length) {
  logJob(d, { slug, model, hash, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cost, status: 'invalid', detail: errors.slice(0, 10).join('; ') });
  die(`The draft did not match the schema:\n    ${errors.slice(0, 10).join('\n    ')}`);
}
const topic = toTopic(draft, { slug, kind, traditions, serious: !!a.serious });

if (a['dry-run']) {
  console.log(JSON.stringify(topic, null, 2));
  logJob(d, { slug, model, hash, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cost, status: 'dry_run', detail: warnings.join('; ') || null });
  process.exit(0);
}

const saved = saveDraft({ topic, evidence, workspaceId, model, hash });
const all = [...warnings, ...saved.warnings];
logJob(d, { slug, model, hash, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cost, status: 'ok', detail: all.join('; ') || null });

console.log(`\n  Saved draft "${slug}": ${topic.claims.length} claim(s), ${new Set(topic.claims.flatMap((c) => c.sources.map((s) => s.id))).size} source(s).`);
if (usage.input_tokens) console.log(`  Model ${model}: ${usage.input_tokens} input + ${usage.output_tokens} output tokens${cost != null ? `, about $${cost.toFixed(2)}` : ''}.`);
if (all.length) { console.log(`  ${all.length} item(s) for the reviewers:`); all.slice(0, 20).forEach((w) => console.log(`    ${w}`)); }
console.log(`  Review it in the Studio: sign in as Editor, open Studio > Topics > ${slug}. Pipeline log: Studio > Pipeline log.\n`);
