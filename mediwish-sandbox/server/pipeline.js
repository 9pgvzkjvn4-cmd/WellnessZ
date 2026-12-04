// AI drafting pipeline (build plan section 9): evidence retrieval -> Claude draft -> validation -> saved as a DRAFT.
// Nothing this module writes is ever published automatically: every draft goes through the Studio review workflow.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, TRADITIONS, BADGES } from './config.js';
import { getDb, tx, audit } from './db.js';
import { findCureLanguage, findDose, collectStrings } from './text.js';
import { insertTopic, staffUser } from './seed.js';

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const CTGOV = 'https://clinicaltrials.gov/api/v2/studies';
const UA = 'mediwish-sandbox-pipeline/1.0';

// USD per million tokens (input, output), Anthropic first-party list prices.
export const PRICES = {
  'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5], 'claude-fable-5-2': [8, 40],
};
export function costUsd(model, inTok = 0, outTok = 0) {
  const p = PRICES[model];
  return p ? Math.round(((inTok * p[0]) + (outTok * p[1])) / 1e4) / 100 : null;
}

// ---------------------------------------------------------------------------
// Draft schema (also sent to Claude as the structured-output format)
// ---------------------------------------------------------------------------
const str = { type: 'string' };
export const DRAFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['canonical_name', 'scientific_name', 'en', 'hi', 'names', 'claims', 'practice_notes_en'],
  properties: {
    canonical_name: str,
    scientific_name: str,
    en: { type: 'object', additionalProperties: false, required: ['title', 'tagline', 'summary_short', 'summary_full'],
      properties: { title: str, tagline: str, summary_short: str, summary_full: str } },
    hi: { type: 'object', additionalProperties: false, required: ['title', 'tagline', 'summary_short'],
      properties: { title: str, tagline: str, summary_short: str } },
    names: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'lang', 'type', 'tradition'],
      properties: { name: str, lang: str, tradition: { type: 'string', enum: [...TRADITIONS, 'none'] },
        type: { type: 'string', enum: ['common', 'scientific', 'classical', 'pinyin', 'transliteration'] } } } },
    claims: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['claim_type', 'tradition', 'condition', 'statement_en', 'statement_hi', 'badge', 'rationale', 'source_ids'],
      properties: {
        claim_type: { type: 'string', enum: ['traditional_indication', 'clinical_effect', 'safety', 'mechanism', 'identity'] },
        tradition: { type: 'string', enum: TRADITIONS },
        condition: str,
        statement_en: str,
        statement_hi: str,
        badge: { type: 'string', enum: BADGES },
        rationale: str,
        source_ids: { type: 'array', items: str },
      } } },
    practice_notes_en: str,
  },
};

/** Minimal JSON-schema validator for the subset used above. Returns a list of error strings. */
export function validate(value, schema = DRAFT_SCHEMA, at = '$') {
  const errs = [];
  const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (schema.type && schema.type !== type) return [`${at}: expected ${schema.type}, got ${type}`];
  if (schema.enum && !schema.enum.includes(value)) errs.push(`${at}: "${value}" is not one of ${schema.enum.join(', ')}`);
  if (type === 'object') {
    for (const k of schema.required || []) if (!(k in value)) errs.push(`${at}.${k}: required`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties?.[k]) errs.push(...validate(v, schema.properties[k], `${at}.${k}`));
      else if (schema.additionalProperties === false) errs.push(`${at}.${k}: not allowed`);
    }
  }
  if (type === 'array' && schema.items) value.forEach((v, i) => errs.push(...validate(v, schema.items, `${at}[${i}]`)));
  return errs;
}

// ---------------------------------------------------------------------------
// Evidence retrieval
// ---------------------------------------------------------------------------
// NCBI allows 3 requests a second without an API key (10 with one): space the calls out.
let lastNcbi = 0;
async function throttle(url) {
  if (!url.startsWith(EUTILS)) return;
  const gap = config.ncbiApiKey ? 120 : 400;
  const wait = lastNcbi + gap - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNcbi = Date.now();
}
async function getJson(url) {
  await throttle(url);
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
  return res.json();
}
async function getText(url) {
  await throttle(url);
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
  return res.text();
}
const eu = (p, q) => `${EUTILS}/${p}?${new URLSearchParams({ db: 'pubmed', tool: 'mediwish-sandbox', ...(config.ncbiApiKey ? { api_key: config.ncbiApiKey } : {}), ...q })}`;
const decodeXml = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x?([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, /x/i.test(m) ? 16 : 10))).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Map PubMed publication types to the source register's type and authenticity tier. */
export function classifyPubTypes(types = []) {
  const t = types.map((x) => String(x).toLowerCase());
  if (t.some((x) => /systematic review|meta-analysis/.test(x))) return { type: 'systematic_review', tier: 'A' };
  if (t.some((x) => /guideline/.test(x))) return { type: 'guideline', tier: 'A' };
  if (t.some((x) => /randomized controlled trial/.test(x))) return { type: 'rct', tier: 'B' };
  if (t.some((x) => /observational|cohort|case-control|clinical trial|case reports/.test(x))) return { type: 'observational', tier: 'B' };
  return null; // narrative reviews, editorials, lab studies: not used for claims
}

export async function searchPubMed(term, retmax = 8) {
  const ids = (await getJson(eu('esearch.fcgi', { term, retmode: 'json', retmax: String(retmax), sort: 'relevance' }))).esearchresult?.idlist || [];
  if (!ids.length) return [];
  const sum = (await getJson(eu('esummary.fcgi', { id: ids.join(','), retmode: 'json' }))).result || {};
  const xml = await getText(eu('efetch.fcgi', { id: ids.join(','), retmode: 'xml', rettype: 'abstract' }));
  const abstracts = {};
  for (const art of xml.split('</PubmedArticle>')) {
    const pmid = /<PMID[^>]*>(\d+)<\/PMID>/.exec(art)?.[1];
    if (pmid) abstracts[pmid] = [...art.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)]
      .map((m) => { const label = /Label="([^"]+)"/.exec(m[1])?.[1]; return `${label ? `${label}: ` : ''}${decodeXml(m[2])}`; }).join(' ');
  }
  const out = [];
  for (const id of ids) {
    const s = sum[id];
    if (!s) continue;
    const cls = classifyPubTypes(s.pubtype);
    if (!cls) continue;
    const doi = (s.articleids || []).find((a) => a.idtype === 'doi')?.value || null;
    const authors = s.authors?.length ? `${s.authors[0].name}${s.authors.length > 1 ? ', et al' : ''}. ` : '';
    const title = decodeXml(s.title || '');
    out.push({
      id: `pmid-${id}`, pmid: id, doi, ...cls,
      citation: `${authors}${title} ${s.source || ''}. ${s.pubdate || ''}${s.volume ? `;${s.volume}` : ''}${s.issue ? `(${s.issue})` : ''}${s.pages ? `:${s.pages}` : ''}.`.replace(/\s+/g, ' ').trim(),
      url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`, verified_title: title, year: (s.pubdate || '').slice(0, 4),
      abstract: abstracts[id] || '', licence: 'Abstract copyright of publisher', reuse_allowed: 'link_and_summary',
    });
  }
  return out;
}

export async function searchTrials(term, pageSize = 5) {
  const j = await getJson(`${CTGOV}?${new URLSearchParams({ 'query.term': term, pageSize: String(pageSize), format: 'json' })}`);
  return (j.studies || []).map((s) => {
    const p = s.protocolSection || {};
    return { nct: p.identificationModule?.nctId, title: p.identificationModule?.briefTitle, status: p.statusModule?.overallStatus,
      phase: (p.designModule?.phases || []).join('/'), conditions: (p.conditionsModule?.conditions || []).slice(0, 4) };
  }).filter((x) => x.nct);
}

/** Offline evidence: entries already in the verified source register whose title mentions the topic. */
export function registerEvidence(terms, d = getDb()) {
  const words = terms.filter(Boolean).map((x) => x.toLowerCase());
  return d.prepare('SELECT * FROM sources').all()
    .filter((s) => words.some((w) => `${s.citation} ${s.verified_title || ''}`.toLowerCase().includes(w)))
    .map((s) => ({ ...s, abstract: '', fromRegister: true }));
}

export async function gatherEvidence({ name, scientific, query, offline, max = 8 }) {
  const log = [];
  if (offline) {
    const ev = registerEvidence([name, scientific?.split(' ').slice(0, 2).join(' ')]);
    log.push(`offline: ${ev.length} matching source(s) from the verified register`);
    return { evidence: ev, trials: [], log };
  }
  const label = [name, scientific].filter(Boolean).map((x) => `"${x}"[tiab]`).join(' OR ');
  const designs = '(systematic review[pt] OR meta-analysis[pt] OR randomized controlled trial[pt] OR guideline[pt])';
  const effect = query || `(${label}) AND ${designs}`;
  const safety = `(${label}) AND (adverse OR toxicity OR hepatotoxicity OR interaction*)[tiab] AND (systematic review[pt] OR case reports[pt] OR observational study[pt])`;
  const seen = new Map();
  for (const [what, term, n] of [['effect', effect, max], ['safety', safety, 4]]) {
    try {
      const r = await searchPubMed(term, n);
      r.forEach((x) => seen.has(x.id) || seen.set(x.id, x));
      log.push(`PubMed ${what}: ${r.length} usable record(s)`);
    } catch (e) { log.push(`PubMed ${what} failed: ${e.message}`); }
  }
  let trials = [];
  try { trials = await searchTrials(name); log.push(`ClinicalTrials.gov: ${trials.length} registered trial(s)`); }
  catch (e) { log.push(`ClinicalTrials.gov failed: ${e.message}`); }
  return { evidence: [...seen.values()], trials, log };
}

// ---------------------------------------------------------------------------
// Drafting
// ---------------------------------------------------------------------------
export const SYSTEM_PROMPT = `You draft entries for MediWish, an education-only knowledge base about medical traditions.
Every draft is checked by human editors, evidence reviewers, tradition experts and safety reviewers before anyone sees it.

The platform has hard rules. Your draft must follow them:
1. Every claim cites at least one source, and only by the source ids given in the evidence list. Never cite anything else, never invent a study, a number or a quotation. If the evidence list cannot support a claim, leave the claim out.
2. Two separate ratings: the source's authenticity tier is fixed by the register; you only propose an evidence badge per claim.
   Badges: strong (consistent results from a tier A systematic review or guideline, or several RCTs), moderate (at least one good RCT or review with some uncertainty),
   limited (small or mixed human studies), traditional_use (documented in a tradition, not tested), not_supported (good studies found no benefit), safety_alert (a risk, interaction or toxicity).
   Be conservative: when unsure, choose the weaker badge and say why in the rationale.
3. No cure language: never write "cures", "treats", "heals", "proven" or "effective against". Use "may help", "was studied for", "trials found".
4. No doses, amounts, frequencies or durations for a person to take.
5. Describe traditional uses in the tradition's own terms ("Ayurveda uses ... for ...") without implying they are proven.
6. If the topic touches a serious condition, say a clinician must be involved.

Style: plain English for a curious adult, short sentences, no marketing tone. summary_short is two or three sentences; summary_full two short paragraphs.
The rationale names the study type and size from the evidence (for example "a 2019 meta-analysis of 9 RCTs").
Put each safety concern in its own claim with the badge safety_alert and claim_type safety.
Hindi fields are a machine draft for a language reviewer: write natural, simple Hindi in Devanagari.
Use "none" for a name's tradition when it is not tied to one. condition is a lowercase slug such as "knee-osteoarthritis" or "" when not about a condition.`;

export function buildUserPrompt({ name, scientific, kind, traditions, evidence, trials }) {
  const ev = evidence.map((s) => [
    `<source id="${s.id}" type="${s.type}" tier="${s.tier}">`,
    `Citation: ${s.citation}`,
    s.abstract ? `Abstract: ${s.abstract}` : 'Abstract: (not available; use the citation title only)',
    '</source>',
  ].join('\n')).join('\n\n');
  const tr = trials.length
    ? trials.map((t) => `- ${t.nct} (${t.status}${t.phase ? `, ${t.phase}` : ''}): ${t.title}`).join('\n')
    : '(none found)';
  return `Draft a MediWish topic.

Topic: ${name}${scientific ? ` (${scientific})` : ''}
Kind: ${kind}
Traditions to cover: ${traditions.join(', ')}

<evidence>
${ev || '(no evidence records were found)'}
</evidence>

Registered trials on ClinicalTrials.gov (context only; not citable as sources):
${tr}

Return the draft as JSON matching the schema. Cite only the source ids listed in the evidence.`;
}

/** Deterministic outline used when no Claude credentials or SDK are available (and in tests). */
export function templateDraft({ name, scientific, traditions, evidence }) {
  const claims = evidence.slice(0, 8).map((s) => {
    const human = ['systematic_review', 'guideline', 'rct', 'observational'].includes(s.type);
    return {
      claim_type: human ? 'clinical_effect' : 'traditional_indication',
      tradition: human ? 'modern' : (traditions.find((t) => t !== 'modern') || 'modern'),
      condition: '',
      statement_en: `To be written by an editor from: ${s.verified_title || s.citation}`,
      statement_hi: '',
      badge: human ? 'limited' : 'traditional_use',
      rationale: 'Placeholder from the offline template. An editor writes the statement and an evidence reviewer sets the badge.',
      source_ids: [s.id],
    };
  });
  return {
    canonical_name: name, scientific_name: scientific || '',
    en: { title: name, tagline: `Draft outline for ${name}.`, summary_short: `Draft outline for ${name}, generated without AI from ${evidence.length} source(s). An editor must write this summary.`, summary_full: '' },
    hi: { title: name, tagline: '', summary_short: '' },
    names: scientific ? [{ name: scientific, lang: 'la', type: 'scientific', tradition: 'none' }] : [],
    claims, practice_notes_en: '',
  };
}

async function loadSdk() {
  try { return (await import('@anthropic-ai/sdk')).default; } catch { return null; }
}

/** Ask Claude for a draft. Returns { draft, model, usage }. Throws with a readable message. */
export async function claudeDraft(input, { model = config.draftModel } = {}) {
  const Anthropic = await loadSdk();
  if (!Anthropic) throw Object.assign(new Error('The Anthropic SDK is not installed. Run: npm install @anthropic-ai/sdk'), { code: 'NO_SDK' });
  const client = new Anthropic(); // ANTHROPIC_API_KEY, or a profile from `ant auth login`
  const params = {
    model,
    max_tokens: 32000,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: buildUserPrompt(input) }],
    output_config: { effort: 'high', format: { type: 'json_schema', schema: DRAFT_SCHEMA } },
  };
  let msg;
  try {
    // Server-side fallback: if a safety classifier declines, the API retries on a fallback model in the same call.
    msg = await client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }).finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('Claude rejected the credentials. Run `ant auth login` or set ANTHROPIC_API_KEY.');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Claude rate limit reached; try again in a minute.');
    if (e instanceof Anthropic.APIError) throw new Error(`Claude API error ${e.status ?? ''}: ${e.message}`);
    throw e;
  }
  if (msg.stop_reason === 'refusal') throw new Error(`Claude declined to draft this topic (${msg.stop_details?.category || 'no category'}).`);
  if (msg.stop_reason === 'max_tokens') throw new Error('The draft was cut off at max_tokens; narrow the topic and retry.');
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let draft;
  try { draft = JSON.parse(text); } catch { throw new Error('Claude returned text that is not valid JSON.'); }
  return { draft, model: msg.model || model, usage: msg.usage || {} };
}

// ---------------------------------------------------------------------------
// Checks and conversion to the content format
// ---------------------------------------------------------------------------
export function checkDraft(draft, evidenceIds) {
  const errors = validate(draft);
  const warnings = [];
  if (errors.length) return { errors, warnings };
  draft.claims.forEach((c, i) => {
    const bad = c.source_ids.filter((id) => !evidenceIds.has(id));
    if (bad.length) warnings.push(`claim ${i + 1}: removed source id(s) not in the evidence list: ${bad.join(', ')}`);
    c.source_ids = c.source_ids.filter((id) => evidenceIds.has(id));
    if (!c.source_ids.length) warnings.push(`claim ${i + 1}: no valid source, it will stay in draft (hard rule 1)`);
  });
  for (const s of collectStrings(draft)) {
    const cure = findCureLanguage(s);
    if (cure) warnings.push(`cure language "${cure}": ${s.slice(0, 80)}…`);
    const dose = findDose(s);
    if (dose) warnings.push(`dose "${dose}": ${s.slice(0, 80)}…`);
  }
  return { errors, warnings };
}

export function toTopic(draft, { slug, kind, traditions, serious = false }) {
  const claims = draft.claims.map((c, i) => ({
    id: `${slug}-ai${i + 1}`, claim_type: c.claim_type, tradition: c.tradition, condition: c.condition || null, approach: null,
    statement: { en: c.statement_en, ...(c.statement_hi ? { hi: c.statement_hi } : {}) },
    badge: c.badge, rationale: c.rationale, sources: c.source_ids.map((id) => ({ id, locator: 'Abstract', supports: 'supports' })),
  }));
  const hi = draft.hi?.title && draft.hi?.summary_short ? { hi: draft.hi } : {};
  return {
    slug, kind, canonical_name: draft.canonical_name, scientific_name: draft.scientific_name || null, traditions,
    status: 'draft', serious_condition: serious, icon: kind === 'condition' ? 'pulse' : 'leaf',
    names: draft.names.map((n) => ({ name: n.name, lang: n.lang, type: n.type, ...(n.tradition !== 'none' ? { tradition: n.tradition } : {}) })),
    i18n: { en: draft.en, ...hi },
    sections: draft.practice_notes_en ? [{ kind: 'practice_notes', title: { en: 'Notes for practitioners' }, body: { en: draft.practice_notes_en } }] : [],
    claims,
    edges: claims.filter((c) => c.condition).map((c) => ({ to: c.condition, relation: c.badge === 'safety_alert' ? 'interacts_with' : 'studied_for', claim: c.id })),
  };
}

export function promptHash(input) {
  return crypto.createHash('sha256').update(SYSTEM_PROMPT).update(buildUserPrompt(input)).digest('hex').slice(0, 16);
}

export function logJob(d, job) {
  d.prepare(`INSERT INTO pipeline_jobs(kind, topic_slug, model_id, prompt_hash, input_tokens, output_tokens, cost_usd, status, detail)
             VALUES(?,?,?,?,?,?,?,?,?)`).run(job.kind || 'draft_topic', job.slug ?? null, job.model ?? null, job.hash ?? null,
    job.inputTokens ?? null, job.outputTokens ?? null, job.cost ?? null, job.status, job.detail ?? null);
}

/** Save a checked draft: register cited sources, insert the topic as a draft, write a copy to data/drafts/. */
export function saveDraft({ topic, evidence, workspaceId = null, model, hash }, d = getDb()) {
  const cited = new Set(topic.claims.flatMap((c) => c.sources.map((s) => s.id)));
  const ids = new Set(d.prepare('SELECT id FROM sources').all().map((r) => r.id));
  return tx(d, () => {
    for (const s of evidence.filter((e) => cited.has(e.id) && !ids.has(e.id))) {
      d.prepare(`INSERT INTO sources(id,tier,type,citation,doi,pmid,url,licence,reuse_allowed,commercial_ok,verified_title)
                 VALUES(?,?,?,?,?,?,?,?,?,0,?)`).run(s.id, s.tier, s.type, s.citation, s.doi, s.pmid, s.url, s.licence, s.reuse_allowed, s.verified_title);
      ids.add(s.id);
    }
    const { topicId, warnings } = insertTopic(d, topic, { workspaceId, sourceIds: ids, origin: 'ai_draft', modelId: model, promptHash: hash });
    d.prepare('UPDATE topics SET seeded = 0 WHERE id = ?').run(topicId);
    const editor = staffUser(d, 'editor');
    audit(d, { user: editor, workspaceId, action: 'pipeline.draft', objectType: 'topic', objectId: String(topicId), detail: { model, hash } });
    const dir = path.join(config.dataDir, 'drafts');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${topic.slug}.json`), JSON.stringify(topic, null, 2));
    return { topicId, warnings };
  });
}
