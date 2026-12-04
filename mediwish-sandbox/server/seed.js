// Loads content/*.json into the database and validates it (build plan C2/C4).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, TRADITIONS, BADGES, STAFF_PERSONAS } from './config.js';
import { getDb, J, tx, audit, now } from './db.js';
import { normalize, matchKey } from './text.js';
import { submitForReview, publishTopic, RuleError } from './publish.js';
import { resetSafetyCache } from './safety.js';

const CONTENT = path.join(ROOT, 'content');
const SEED_MODEL = 'seed-authoring';

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`Cannot parse ${path.relative(ROOT, file)}: ${e.message}`); }
}
function readDir(dir) {
  const d = path.join(CONTENT, dir);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((f) => f.endsWith('.json')).sort().map((f) => ({ file: path.join(d, f), data: readJson(path.join(d, f)) }));
}

export function staffUser(db, key) {
  const p = STAFF_PERSONAS[key];
  const persona = `staff:${key}`;
  let u = db.prepare('SELECT * FROM users WHERE persona = ? AND home_workspace_id IS NULL').get(persona);
  if (!u) {
    const r = db.prepare('INSERT INTO users(display_name, persona, platform_role) VALUES(?,?,?)').run(p.display_name, persona, p.platform_role);
    u = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
  }
  return u;
}

function upsertSource(db, s, file, seen) {
  const key = JSON.stringify(s);
  if (seen.has(s.id) && seen.get(s.id).key !== key) {
    // Same id from two authors with different details: keep the first, report it.
    return `Source ${s.id} differs between ${seen.get(s.id).file} and ${path.basename(file)}; kept the first.`;
  }
  if (seen.has(s.id)) return null;
  seen.set(s.id, { key, file: path.basename(file) });
  if (s.tier === 'X') return `Source ${s.id} is tier X (excluded) and was rejected.`;
  db.prepare(`INSERT INTO sources(id,tier,type,citation,doi,pmid,url,edition,licence,reuse_allowed,commercial_ok,verified_title,consent_record_id)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
              ON CONFLICT(id) DO UPDATE SET tier=excluded.tier, type=excluded.type, citation=excluded.citation, doi=excluded.doi,
                pmid=excluded.pmid, url=excluded.url, edition=excluded.edition, licence=excluded.licence,
                reuse_allowed=excluded.reuse_allowed, commercial_ok=excluded.commercial_ok, verified_title=excluded.verified_title,
                consent_record_id=excluded.consent_record_id`)
    .run(s.id, s.tier, s.type, s.citation, s.doi ?? null, s.pmid ?? null, s.url ?? null, s.edition ?? null,
      s.licence ?? 'unknown', s.reuse_allowed ?? 'link_and_summary', s.commercial_ok ? 1 : 0, s.verified_title ?? null, s.consent_record_id ?? null);
  return null;
}

function insertEntity(db, e) {
  const r = db.prepare(`INSERT INTO entities(slug, kind, canonical_name, scientific_name, tradition, wikidata_qid, icd11_code, namaste_code, i18n)
                        VALUES(?,?,?,?,?,?,?,?,?)`).run(e.slug, e.kind, e.canonical_name, e.scientific_name ?? null, e.tradition ?? null,
    e.wikidata_qid ?? null, e.icd11_code ?? null, e.namaste_code ?? null, J.str(e.i18n || {}));
  const id = Number(r.lastInsertRowid);
  const names = [{ name: e.canonical_name, lang: 'en', type: 'common' }, ...(e.names || [])];
  if (e.i18n?.hi?.title) names.push({ name: e.i18n.hi.title, lang: 'hi', script: 'Deva', type: 'common' });
  const seen = new Set();
  for (const n of names) {
    if (!n?.name) continue;
    const k = `${n.name}|${n.type}`;
    if (seen.has(k)) continue;
    seen.add(k);
    db.prepare(`INSERT INTO entity_names(entity_id,name,normalized,match_key,language,script,tradition,name_type)
                VALUES(?,?,?,?,?,?,?,?)`).run(id, n.name, normalize(n.name), matchKey(n.name), n.lang ?? null, n.script ?? null,
      n.tradition ?? null, ['common', 'scientific', 'classical', 'pinyin', 'transliteration', 'brand_excluded'].includes(n.type) ? n.type : 'common');
  }
  return id;
}

const SECTION_ORDER = { classical_source: 2, monograph: 3, practice_notes: 5 };

/** Insert one topic (core when workspaceId is null). Returns { topicId, warnings }. */
export function insertTopic(db, t, { workspaceId = null, sourceIds, origin = 'ai_draft', modelId = SEED_MODEL, promptHash = null } = {}) {
  const warnings = [];
  const entitySlug = workspaceId ? `ws${workspaceId}-${t.slug}` : t.slug;
  const traditions = (t.traditions || []).filter((x) => TRADITIONS.includes(x));
  const kind = t.kind;
  const entityId = insertEntity(db, {
    slug: entitySlug, kind, canonical_name: t.canonical_name || t.i18n?.en?.title || t.slug,
    scientific_name: t.scientific_name, tradition: traditions.length === 1 ? traditions[0] : null,
    wikidata_qid: t.wikidata_qid, icd11_code: t.icd11_code, namaste_code: t.namaste_code,
    i18n: { hi: { title: t.i18n?.hi?.title } }, names: t.names,
  });
  const r = db.prepare(`INSERT INTO topics(entity_id, slug, workspace_id, kind, traditions, status, flagship, serious_condition, icon, i18n, related,
                        origin, model_id, prompt_hash, seeded) VALUES(?,?,?,?,?,'draft',?,?,?,?,?,?,?,?,1)`)
    .run(entityId, t.slug, workspaceId, kind, J.str(traditions), t.flagship ? 1 : 0, t.serious_condition ? 1 : 0, t.icon || 'leaf',
      J.str(t.i18n), J.str(t.related || []), origin, modelId, promptHash);
  const topicId = Number(r.lastInsertRowid);
  if (t.i18n?.hi) {
    db.prepare(`INSERT OR REPLACE INTO translations(object_type, object_id, language, status, translator) VALUES('topic', ?, 'hi', 'machine_draft', 'AI draft')`)
      .run(String(topicId));
  }
  for (const s of t.sections || []) {
    if (!SECTION_ORDER[s.kind]) { warnings.push(`${t.slug}: unknown section kind ${s.kind}`); continue; }
    let src = s.source ?? null;
    if (src && !sourceIds.has(src)) { warnings.push(`${t.slug}: section source ${src} not found`); src = null; }
    const body = s.kind === 'classical_source' ? { translation: s.translation || {} }
      : s.kind === 'monograph' ? { items: s.items || [] } : { body: s.body || {}, title: s.title || null };
    let original = s.original_script_text || null;
    if (original && src) {
      const allowed = db.prepare('SELECT reuse_allowed FROM sources WHERE id=?').get(src)?.reuse_allowed;
      if (!['quote_short', 'full'].includes(allowed)) { warnings.push(`${t.slug}: original text dropped, source ${src} does not allow quotes`); original = null; }
    }
    db.prepare(`INSERT INTO topic_sections(topic_id, kind, ord, tradition, body, original_script_text, transliteration, source_id, locator)
                VALUES(?,?,?,?,?,?,?,?,?)`).run(topicId, s.kind, SECTION_ORDER[s.kind], s.tradition ?? null, J.str(body), original,
      original ? (s.transliteration ?? null) : (s.transliteration ?? null), src, s.locator ?? null);
  }
  let ord = 0;
  for (const c of t.claims || []) {
    ord++;
    if (!BADGES.includes(c.badge)) { warnings.push(`${c.id}: unknown badge ${c.badge}`); continue; }
    const claimId = workspaceId ? `ws${workspaceId}-${c.id}` : c.id;
    const tradition = TRADITIONS.includes(c.tradition) ? c.tradition : (traditions[0] || 'modern');
    db.prepare(`INSERT INTO claims(id, topic_id, ord, tradition, condition_slug, approach, approach_topic, claim_type, statement,
                evidence_badge, badge_rationale, status, origin, model_id, prompt_hash) VALUES(?,?,?,?,?,?,?,?,?,?,?,'draft',?,?,?)`)
      .run(claimId, topicId, c.badge === 'safety_alert' ? 0 : ord, tradition, c.condition ?? null, c.approach ?? null, c.approach_topic ?? null,
        ['traditional_indication', 'clinical_effect', 'safety', 'mechanism', 'identity'].includes(c.claim_type) ? c.claim_type : 'clinical_effect',
        J.str(c.statement), c.badge, c.rationale ?? null, origin, modelId, promptHash);
    let linked = 0;
    for (const cs of c.sources || []) {
      if (!sourceIds.has(cs.id)) { warnings.push(`${c.id}: source ${cs.id} not in any source file`); continue; }
      db.prepare(`INSERT OR IGNORE INTO claim_sources(claim_id, source_id, locator, supports) VALUES(?,?,?,?)`)
        .run(claimId, cs.id, cs.locator ?? null, ['supports', 'contradicts', 'context'].includes(cs.supports) ? cs.supports : 'supports');
      linked++;
    }
    if (!linked) warnings.push(`${c.id}: no valid source (claim stays draft)`);
  }
  for (const e of t.edges || []) {
    const claimId = e.claim ? (workspaceId ? `ws${workspaceId}-${e.claim}` : e.claim) : null;
    const exists = claimId ? db.prepare('SELECT 1 FROM claims WHERE id=?').get(claimId) : null;
    db.prepare('INSERT INTO concept_edges(from_slug, to_slug, relation, claim_id, topic_id) VALUES(?,?,?,?,?)')
      .run(t.slug, e.to, e.relation, exists ? claimId : null, topicId);
  }
  return { topicId, warnings };
}

/** Seed demo review sign-offs for published content. Reviewers are clearly named demo personas. */
function seedReviews(db, topicId) {
  const ev = staffUser(db, 'evidence_reviewer');
  const sf = staffUser(db, 'safety');
  const te = staffUser(db, 'tradition_expert');
  const ed = staffUser(db, 'editor');
  const ins = db.prepare(`INSERT INTO reviews(object_type, object_id, reviewer_id, reviewer_name, role, decision, notes, seeded)
                          VALUES(?,?,?,?,?,'approve',?,1)`);
  ins.run('topic', String(topicId), ed.id, ed.display_name, 'editor', 'Seeded demo sign-off. Replace with a real expert review before client use.');
  for (const c of db.prepare('SELECT id, evidence_badge FROM claims WHERE topic_id=?').all(topicId)) {
    if (c.evidence_badge === 'safety_alert') ins.run('claim', c.id, sf.id, sf.display_name, 'safety', 'Seeded demo sign-off.');
    else if (c.evidence_badge === 'traditional_use') ins.run('claim', c.id, te.id, te.display_name, 'tradition_expert', 'Seeded demo sign-off.');
    else ins.run('claim', c.id, ev.id, ev.display_name, 'evidence_reviewer', 'Seeded demo sign-off.');
  }
}

function seedTraditions(db) {
  db.exec('DELETE FROM traditions');
  for (const t of readJson(path.join(CONTENT, 'traditions.json'))) {
    db.prepare('INSERT INTO traditions(slug, ord, icon, color, region, i18n) VALUES(?,?,?,?,?,?)').run(t.slug, t.ord, t.icon, t.color, t.region, J.str(t.i18n));
  }
}

function seedSafety(db) {
  db.exec('DELETE FROM safety_rules; DELETE FROM emergency_numbers;');
  const s = readJson(path.join(CONTENT, 'safety.json'));
  const ins = db.prepare('INSERT INTO safety_rules(language, phrase, normalized, category) VALUES(?,?,?,?)');
  for (const t of s.triggers) for (const lang of ['en', 'hi']) for (const p of t[lang] || []) ins.run(lang, p, normalize(p), t.category);
  for (const lang of ['en', 'hi']) for (const p of s.dose_patterns[lang] || []) ins.run(lang, p, normalize(p), '__dose__');
  for (const [region, list] of Object.entries(s.emergency_numbers)) {
    list.forEach((n, i) => db.prepare('INSERT INTO emergency_numbers(region, ord, label, label_hi, number) VALUES(?,?,?,?,?)')
      .run(region, i, n.label, n.label_hi ?? null, n.number));
  }
  resetSafetyCache();
}

export function insertPath(db, p, workspaceId = null) {
  const r = db.prepare('INSERT INTO learning_paths(slug, workspace_id, tradition, level, i18n, seeded) VALUES(?,?,?,?,?,1)')
    .run(p.slug, workspaceId, p.tradition ?? null, p.level ?? null, J.str(p.i18n));
  const pathId = Number(r.lastInsertRowid);
  (p.lessons || []).forEach((l, i) => {
    db.prepare('INSERT INTO lessons(path_id, slug, ord, minutes, topic_slug, i18n, quiz) VALUES(?,?,?,?,?,?,?)')
      .run(pathId, l.slug, i + 1, l.minutes ?? 5, l.topic ?? null, J.str(l.i18n), J.str(l.quiz || []));
  });
  return pathId;
}

/** Load the shared core library (workspace_id IS NULL). */
export function seedCore({ force = false, log = console.log } = {}) {
  const db = getDb();
  const done = db.prepare("SELECT value FROM meta WHERE key='core_seeded_at'").get();
  if (done && !force) return { skipped: true };
  const report = { topics: 0, published: 0, claims: 0, sources: 0, paths: 0, lessons: 0, warnings: [], blocked: [] };
  const system = { id: null, display_name: 'seed' };

  tx(db, () => {
    db.exec(`DELETE FROM concept_edges WHERE topic_id IN (SELECT id FROM topics WHERE workspace_id IS NULL);
             DELETE FROM reviews WHERE seeded = 1;
             DELETE FROM translations WHERE object_type='topic' AND object_id IN (SELECT CAST(id AS TEXT) FROM topics WHERE workspace_id IS NULL);
             DELETE FROM topics WHERE workspace_id IS NULL;
             DELETE FROM entities WHERE id NOT IN (SELECT entity_id FROM topics);
             DELETE FROM learning_paths WHERE workspace_id IS NULL;
             DELETE FROM pronunciation_lexicon; DELETE FROM glossary;`);
    seedTraditions(db);
    seedSafety(db);
    for (const k of Object.keys(STAFF_PERSONAS)) staffUser(db, k);

    const seen = new Map();
    for (const { file, data } of readDir('sources')) {
      for (const s of data) {
        const w = upsertSource(db, s, file, seen);
        if (w) report.warnings.push(w);
      }
    }
    const sourceIds = new Set(db.prepare('SELECT id FROM sources').all().map((r) => r.id));
    report.sources = sourceIds.size;

    const entitySlugs = new Set();
    const topicFiles = readDir('topics');
    const topicSlugs = new Set(topicFiles.map((t) => t.data.slug));
    for (const { data } of readDir('entities')) {
      for (const e of data) {
        if (topicSlugs.has(e.slug) || entitySlugs.has(e.slug)) continue;
        entitySlugs.add(e.slug);
        insertEntity(db, e);
      }
    }

    const toPublish = [];
    for (const { file, data: t } of topicFiles) {
      if (!t.slug || !t.kind || !t.i18n?.en) { report.warnings.push(`${path.basename(file)}: missing slug, kind or i18n.en`); continue; }
      try {
        const { topicId, warnings } = insertTopic(db, t, { sourceIds });
        report.warnings.push(...warnings);
        report.topics++;
        report.claims += (t.claims || []).length;
        if (t.status === 'published') toPublish.push({ topicId, slug: t.slug });
      } catch (e) {
        report.warnings.push(`${path.basename(file)}: ${e.message}`);
      }
    }
    for (const { topicId, slug } of toPublish) {
      seedReviews(db, topicId);
      submitForReview(topicId, system, db);
      try {
        publishTopic(topicId, system, db);
        report.published++;
      } catch (e) {
        if (e instanceof RuleError) report.blocked.push({ slug, problems: e.problems.filter((p) => p.level === 'error') });
        else throw e;
      }
    }

    const pathsFile = path.join(CONTENT, 'paths.json');
    if (fs.existsSync(pathsFile)) {
      for (const p of readJson(pathsFile)) {
        insertPath(db, p, null);
        report.paths++;
        report.lessons += (p.lessons || []).length;
      }
    }
    const lex = path.join(CONTENT, 'lexicon.json');
    if (fs.existsSync(lex)) {
      for (const l of readJson(lex)) {
        db.prepare('INSERT INTO pronunciation_lexicon(term, lang, say_as, say_as_hi, ipa, tradition) VALUES(?,?,?,?,?,?)')
          .run(l.term, l.lang ?? null, l.say_as, l.say_as_hi ?? null, l.ipa ?? null, l.tradition ?? null);
      }
    }
    const glo = path.join(CONTENT, 'glossary.json');
    if (fs.existsSync(glo)) for (const g of readJson(glo)) db.prepare('INSERT INTO glossary(en, hi, note) VALUES(?,?,?)').run(g.en, g.hi, g.note ?? null);

    db.prepare("INSERT INTO meta(key,value) VALUES('core_seeded_at', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(now());
    audit(db, { user: system, action: 'core.seeded', detail: { topics: report.topics, published: report.published } });
  });

  log(`Core library: ${report.topics} topics (${report.published} published), ${report.claims} claims, ${report.sources} sources, ${report.paths} paths, ${report.lessons} lessons.`);
  for (const b of report.blocked) log(`  ! ${b.slug} not published: ${b.problems.map((p) => `${p.claim_id || ''} ${p.message}`).join(' | ')}`);
  if (report.warnings.length) log(`  ${report.warnings.length} content warning(s); run "npm run content:check" for details.`);
  return report;
}
