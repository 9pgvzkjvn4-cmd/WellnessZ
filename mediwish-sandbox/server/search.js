// Universal multi-script search (build plan C5).
// Query → normalise → alias resolution over entity_names (exact, prefix, trigram) → full-text over
// topics and claims → results grouped by tradition with best badge and tier; safety alerts pinned.
import { getDb, J } from './db.js';
import { BADGE_RANK, TRADITIONS } from './config.js';
import { normalize, matchKey, similarity, tokens } from './text.js';
import { scope, topicRow, topicCard, claimDto, pickLang } from './content.js';
import { detectEmergency, detectDoseQuestion, emergencyPayload, DOSE_GUARD } from './safety.js';

let index = null;
let indexVersion = null;

function currentVersion() {
  const db = getDb();
  const r = db.prepare("SELECT (SELECT max(updated_at) FROM topics) a, (SELECT count(*) FROM topics) b, (SELECT count(*) FROM entity_names) c, (SELECT max(updated_at) FROM claims) d").get();
  return `${r.a}|${r.b}|${r.c}|${r.d}`;
}

/** In-memory index, rebuilt when content changes. The demo corpus is small, so this stays well under 300 ms p95. */
function getIndex() {
  const v = currentVersion();
  if (index && indexVersion === v) return index;
  const db = getDb();
  const names = db.prepare(`SELECT n.name, n.normalized, n.match_key, n.name_type, n.tradition, n.script, e.slug entity_slug, e.id entity_id
                            FROM entity_names n JOIN entities e ON e.id = n.entity_id`).all().map((r) => ({ ...r }));
  const topics = db.prepare('SELECT id, slug, entity_id, workspace_id, i18n FROM topics').all();
  const docs = topics.map((t) => {
    const i = J.parse(t.i18n, {});
    const claims = db.prepare('SELECT statement FROM claims WHERE topic_id = ?').all(t.id).map((c) => Object.values(J.parse(c.statement, {})).join(' '));
    const text = [Object.values(i).map((x) => [x.title, x.tagline, x.summary_short].join(' ')).join(' '), claims.join(' ')].join(' ');
    return { topic_id: t.id, slug: t.slug, entity_id: t.entity_id, workspace_id: t.workspace_id, tokens: new Set(tokens(text)) };
  });
  index = { names, docs };
  indexVersion = v;
  return index;
}

export function invalidateSearch() { index = null; }

function scoreName(qNorm, qKey, n) {
  if (!qKey) return 0;
  if (n.normalized === qNorm) return 100;
  if (n.match_key === qKey) return 95;
  if (qKey.length >= 3 && n.match_key.startsWith(qKey)) return 80 - Math.min(20, n.match_key.length - qKey.length);
  if (qNorm.length >= 2 && n.normalized.split(' ').some((w) => w === qNorm)) return 75;
  if (qKey.length >= 4 && n.match_key.includes(qKey)) return 60;
  if (qKey.length >= 4) {
    const sim = similarity(qKey, n.match_key);
    if (sim >= 0.45) return Math.round(55 * sim + 20);
  }
  return 0;
}

const TIER_ORDER = ['A', 'B', 'C', 'D'];

/**
 * Search. filters: { evidence: badge, tradition, tier }.
 * Returns { query, emergency?, dose_guard?, blocked_brand?, top?, results: [...] }.
 */
export function search(ctx, q, filters = {}) {
  const started = process.hrtime.bigint();
  const s = scope(ctx);
  const query = String(q || '').slice(0, 200).trim();
  const out = { query, results: [], groups: [], took_ms: 0 };
  if (!query) return out;

  const emergency = detectEmergency(query);
  if (emergency) return { ...out, ...emergencyPayload(emergency, ctx.workspace.region) };
  if (detectDoseQuestion(query)) out.dose_guard = DOSE_GUARD[s.lang] || DOSE_GUARD.en;

  // Strip dosing words so "dose of ashwagandha" still finds Ashwagandha.
  const cleaned = query.replace(/\b(dose|dosage|of|how much|should i take|to take|mg|maximum|safe|daily)\b/gi, ' ')
    .replace(/(खुराक|मात्रा|कितना लें|कितनी लें|की|का|के)/g, ' ').trim() || query;
  const qNorm = normalize(cleaned);
  const qKey = matchKey(cleaned);
  const qTokens = tokens(cleaned);
  const idx = getIndex();

  const byEntity = new Map();
  let blockedBrand = false;
  for (const n of idx.names) {
    const sc = scoreName(qNorm, qKey, n);
    if (!sc) continue;
    if (n.name_type === 'brand_excluded') { if (sc >= 80) blockedBrand = true; continue; }
    const prev = byEntity.get(n.entity_id);
    if (!prev || prev.score < sc) byEntity.set(n.entity_id, { score: sc, matched: { name: n.name, type: n.name_type, tradition: n.tradition, script: n.script }, entity_slug: n.entity_slug });
  }
  // Full text over topics and claims (lower weight than names).
  const textHits = new Map();
  if (qTokens.length) {
    for (const d of idx.docs) {
      if (d.workspace_id != null && d.workspace_id !== s.wsId) continue;
      let hit = 0;
      for (const t of qTokens) {
        if (d.tokens.has(t)) hit += 1;
        else if (t.length >= 4) { for (const w of d.tokens) if (w.startsWith(t)) { hit += 0.6; break; } }
      }
      if (hit > 0) textHits.set(d.topic_id, (hit / qTokens.length) * 40);
    }
  }

  const db = getDb();
  const candidates = new Map();
  for (const [entityId, m] of byEntity) {
    const t = db.prepare(`SELECT id, slug FROM topics WHERE entity_id = ?`).get(entityId);
    if (t) candidates.set(t.slug, { score: m.score, matched: m.matched });
    else candidates.set(`entity:${m.entity_slug}`, { score: m.score - 10, matched: m.matched, entity_slug: m.entity_slug });
  }
  for (const [topicId, sc] of textHits) {
    const t = db.prepare('SELECT slug FROM topics WHERE id = ?').get(topicId);
    const prev = candidates.get(t.slug);
    if (!prev) candidates.set(t.slug, { score: sc, matched: null });
    else prev.score += sc / 4;
  }

  const results = [];
  for (const [slug, c] of candidates) {
    if (slug.startsWith('entity:')) {
      // A non-topic entity (e.g. a drug): show the topics whose claims point to it.
      const related = db.prepare(`SELECT DISTINCT t.slug FROM claims cl JOIN topics t ON t.id = cl.topic_id WHERE cl.condition_slug = ?`).all(c.entity_slug);
      for (const r of related) if (!candidates.has(r.slug)) results.push({ slug: r.slug, score: c.score - 5, matched: c.matched, via: c.entity_slug });
      continue;
    }
    results.push({ slug, score: c.score, matched: c.matched });
  }

  const final = [];
  const seen = new Set();
  for (const r of results.sort((a, b) => b.score - a.score)) {
    if (seen.has(r.slug)) continue;
    const row = topicRow(ctx, r.slug);
    if (!row) continue;
    seen.add(r.slug);
    const card = topicCard(row, s.lang);
    const claims = db.prepare(`SELECT * FROM claims WHERE topic_id = ? AND status IN (${s.statuses.map((x) => `'${x}'`).join(',')}) ORDER BY ord`).all(row.id)
      .filter((cl) => cl.evidence_badge === 'safety_alert' || s.traditions.has(cl.tradition));
    const tiers = claims.map((cl) => cl.authenticity_tier).filter(Boolean).sort((a, b) => TIER_ORDER.indexOf(a) - TIER_ORDER.indexOf(b));
    const item = { ...card, score: Math.round(r.score), matched: r.matched, via: r.via || null, best_tier: tiers[0] || null,
      safety: claims.filter((cl) => cl.evidence_badge === 'safety_alert').map((cl) => claimDto(cl, s.lang, { withSources: false })),
      claims: claims.filter((cl) => cl.evidence_badge !== 'safety_alert').map((cl) => claimDto(cl, s.lang, { withSources: false })) };
    // Filters (as in the search screen): evidence, tradition, source tier.
    if (filters.tradition && !item.traditions.includes(filters.tradition) && !item.claims.some((cl) => cl.tradition === filters.tradition)) continue;
    if (filters.evidence && !item.claims.some((cl) => cl.badge === filters.evidence) && !(filters.evidence === 'safety_alert' && item.safety.length)) continue;
    if (filters.tier && !claims.some((cl) => cl.authenticity_tier === filters.tier)) continue;
    final.push(item);
    if (final.length >= 25) break;
  }
  out.results = final;
  if (blockedBrand && !final.length) out.blocked_brand = true;

  // Group the top entity's claims by tradition, each with its best badge and tier (the search screen layout).
  const top = final[0];
  if (top && top.score >= 60) {
    const groups = new Map();
    for (const cl of top.claims) {
      if (filters.tradition && cl.tradition !== filters.tradition) continue;
      if (!groups.has(cl.tradition)) groups.set(cl.tradition, []);
      groups.get(cl.tradition).push(cl);
    }
    const names = getDb().prepare(`SELECT name, tradition, name_type, script FROM entity_names WHERE entity_id = (SELECT entity_id FROM topics WHERE slug=? AND (workspace_id IS NULL OR workspace_id=?) LIMIT 1)
                                   AND name_type <> 'brand_excluded' AND tradition IS NOT NULL`).all(top.slug, s.wsId);
    out.groups = [...groups.entries()].map(([tradition, list]) => {
      list.sort((a, b) => BADGE_RANK[a.badge] - BADGE_RANK[b.badge] || TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier));
      const localName = names.find((n) => n.tradition === tradition);
      return { tradition, local_name: localName?.name || null, best_badge: list[0].badge, best_tier: list[0].tier, claims: list.slice(0, 3) };
    }).sort((a, b) => TRADITIONS.indexOf(a.tradition) - TRADITIONS.indexOf(b.tradition));
    out.top = top.slug;
  }
  out.took_ms = Number(process.hrtime.bigint() - started) / 1e6;
  return out;
}

/** Quick suggestions for the search box. */
export function suggest(ctx, q) {
  const s = scope(ctx);
  const qNorm = normalize(q); const qKey = matchKey(q);
  if (!qKey) return [];
  const seen = new Set(); const out = [];
  for (const n of getIndex().names) {
    if (n.name_type === 'brand_excluded') continue;
    const sc = scoreName(qNorm, qKey, n);
    if (sc < 60) continue;
    const t = getDb().prepare('SELECT * FROM topics WHERE entity_id = ?').get(n.entity_id);
    if (!t || seen.has(t.slug)) continue;
    const row = topicRow(ctx, t.slug);
    if (!row) continue;
    seen.add(t.slug);
    out.push({ slug: t.slug, title: pickLang(row.i18n, s.lang).value.title, matched: n.name, score: sc });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 6);
}
