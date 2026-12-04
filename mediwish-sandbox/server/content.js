// Content service: learner-facing reads. Every query is scoped to the request's workspace:
// core rows (workspace_id IS NULL) plus that workspace's private rows, never another workspace's.
import { getDb, J } from './db.js';
import { BADGE_RANK, TRADITIONS } from './config.js';

/** Visibility of topics and claims for this request. */
export function scope(ctx) {
  const ws = ctx.workspace;
  const staff = !!ctx.user?.platform_role || ['workspace_admin', 'editor'].includes(ctx.role);
  const preview = !!ws.draft_preview || staff;
  return {
    wsId: ws.id,
    traditions: new Set(ws.enabled_traditions?.length ? ws.enabled_traditions : TRADITIONS),
    statuses: preview ? ['published', 'in_review', 'draft'] : ['published'],
    lang: ctx.lang || ws.default_language || 'en',
  };
}

const statusSql = (s) => `(${s.statuses.map((x) => `'${x}'`).join(',')})`;

export function pickLang(i18n, lang) {
  const obj = typeof i18n === 'string' ? J.parse(i18n, {}) : (i18n || {});
  const want = obj[lang];
  const en = obj.en || {};
  if (lang !== 'en' && want) {
    const merged = { ...en, ...Object.fromEntries(Object.entries(want).filter(([, v]) => v != null && v !== '')) };
    const missing = Object.keys(en).some((k) => !want[k]);
    return { value: merged, shown: lang, partial: missing };
  }
  return { value: en, shown: 'en', partial: false, fallback: lang !== 'en' };
}

function pickText(obj, lang) {
  if (obj == null) return { text: '', shown: lang };
  if (typeof obj === 'string') return { text: obj, shown: 'en' };
  if (obj[lang]) return { text: obj[lang], shown: lang };
  return { text: obj.en || Object.values(obj)[0] || '', shown: 'en' };
}

function topicVisible(row, s) {
  const trads = J.parse(row.traditions, []);
  return !trads.length || trads.some((t) => s.traditions.has(t));
}

export function topicRow(ctx, slug) {
  const s = scope(ctx);
  // Private (workspace) topic with the same slug wins over the core topic.
  const row = getDb().prepare(`SELECT * FROM topics WHERE slug = ? AND (workspace_id IS NULL OR workspace_id = ?)
                               AND status IN ${statusSql(s)} ORDER BY workspace_id IS NULL LIMIT 1`).get(slug, s.wsId);
  if (!row || !topicVisible(row, s)) return null;
  return row;
}

export function topicCard(row, lang) {
  const { value, shown } = pickLang(row.i18n, lang);
  const db = getDb();
  const best = db.prepare(`SELECT evidence_badge FROM claims WHERE topic_id = ? AND status <> 'retired'`).all(row.id)
    .map((c) => c.evidence_badge);
  const hasSafety = best.includes('safety_alert');
  const research = best.filter((b) => b !== 'safety_alert').sort((a, b) => BADGE_RANK[a] - BADGE_RANK[b]);
  return {
    slug: row.slug, kind: row.kind, title: value.title, tagline: value.tagline, icon: row.icon,
    traditions: J.parse(row.traditions, []), status: row.status, flagship: !!row.flagship, private: row.workspace_id != null,
    best_badge: research[0] || null, has_safety_alert: hasSafety, lang_shown: shown,
  };
}

function sourcesFor(claimId) {
  return getDb().prepare(`SELECT s.id, s.tier, s.type, s.citation, s.url, s.pmid, s.doi, s.verified_title, s.licence, s.reuse_allowed,
                                 cs.locator, cs.supports
                          FROM claim_sources cs JOIN sources s ON s.id = cs.source_id WHERE cs.claim_id = ?
                          ORDER BY s.tier, s.id`).all(claimId).map((r) => ({ ...r }));
}

export function reviewsFor(type, id) {
  return getDb().prepare(`SELECT role, reviewer_name, decision, created_at, seeded FROM reviews WHERE object_type = ? AND object_id = ?
                          ORDER BY created_at DESC`).all(type, String(id)).map((r) => ({ ...r, seeded: !!r.seeded }));
}

export function claimDto(c, lang, { withSources = true } = {}) {
  const st = pickText(J.parse(c.statement, {}), lang);
  return {
    id: c.id, statement: st.text, lang_shown: st.shown, badge: c.evidence_badge, tier: c.authenticity_tier,
    tradition: c.tradition, claim_type: c.claim_type, condition: c.condition_slug, approach: c.approach,
    approach_topic: c.approach_topic, rationale: c.badge_rationale, status: c.status, origin: c.origin,
    sources: withSources ? sourcesFor(c.id) : undefined,
  };
}

function claimsForTopic(topicId, s) {
  return getDb().prepare(`SELECT * FROM claims WHERE topic_id = ? AND status IN ${statusSql(s)} ORDER BY ord`).all(topicId)
    .filter((c) => c.evidence_badge === 'safety_alert' || s.traditions.has(c.tradition));
}

/** Full topic page in the fixed order of build plan C6. */
export function getTopic(ctx, slug) {
  const s = scope(ctx);
  const row = topicRow(ctx, slug);
  if (!row) return null;
  const db = getDb();
  const lang = s.lang;
  const { value, shown, partial, fallback } = pickLang(row.i18n, lang);
  const claims = claimsForTopic(row.id, s).map((c) => claimDto(c, lang));
  const sections = db.prepare('SELECT * FROM topic_sections WHERE topic_id = ? ORDER BY ord, id').all(row.id)
    .filter((x) => !x.tradition || s.traditions.has(x.tradition));
  const sourceById = (id) => (id ? db.prepare('SELECT id, tier, type, citation, url, verified_title, edition FROM sources WHERE id = ?').get(id) : null);
  const classical = sections.filter((x) => x.kind === 'classical_source').map((x) => {
    const b = J.parse(x.body, {});
    return {
      tradition: x.tradition, original_script_text: x.original_script_text, transliteration: x.transliteration,
      translation: pickText(b.translation, lang).text, locator: x.locator, source: sourceById(x.source_id),
    };
  });
  const monographs = sections.filter((x) => x.kind === 'monograph').flatMap((x) => (J.parse(x.body, {}).items || []).map((it) => ({
    text: pickText(it.text, lang).text, locator: it.locator, source: sourceById(it.source),
  })));
  const notes = sections.filter((x) => x.kind === 'practice_notes').map((x) => {
    const b = J.parse(x.body, {});
    return { tradition: x.tradition, title: b.title ? pickText(b.title, lang).text : null, body: pickText(b.body, lang).text };
  });
  const names = db.prepare(`SELECT name, language, script, tradition, name_type FROM entity_names WHERE entity_id = ?
                            AND name_type <> 'brand_excluded'`).all(row.entity_id).map((r) => ({ ...r }));
  const related = J.parse(row.related, []).map((sl) => topicRow(ctx, sl)).filter(Boolean).map((r) => topicCard(r, lang));
  const hiStatus = db.prepare("SELECT status FROM translations WHERE object_type='topic' AND object_id=? AND language='hi'").get(String(row.id));
  const entity = db.prepare('SELECT scientific_name, wikidata_qid, icd11_code, namaste_code FROM entities WHERE id = ?').get(row.entity_id);
  return {
    ...topicCard(row, lang),
    summary_short: value.summary_short, summary_full: value.summary_full, serious_condition: !!row.serious_condition,
    scientific_name: entity?.scientific_name, codes: { wikidata: entity?.wikidata_qid, icd11: entity?.icd11_code, namaste: entity?.namaste_code },
    lang_info: { requested: lang, shown, partial: !!partial, fallback: !!fallback, machine_draft: shown === 'hi' && hiStatus?.status === 'machine_draft' },
    names, safety: claims.filter((c) => c.badge === 'safety_alert'), research: claims.filter((c) => c.badge !== 'safety_alert'),
    classical, monographs, practice_notes: notes, related,
    reviews: reviewsFor('topic', row.id), claim_reviews: Object.fromEntries(claims.map((c) => [c.id, reviewsFor('claim', c.id)])),
    origin: row.origin, version: row.version, published_at: row.published_at, review_due_at: row.review_due_at, updated_at: row.updated_at,
  };
}

export function getClaim(ctx, id) {
  const s = scope(ctx);
  const c = getDb().prepare(`SELECT c.*, t.slug topic_slug, t.workspace_id, t.i18n topic_i18n FROM claims c JOIN topics t ON t.id = c.topic_id
                             WHERE c.id = ? AND (t.workspace_id IS NULL OR t.workspace_id = ?) AND c.status IN ${statusSql(s)}`).get(id, s.wsId);
  if (!c) return null;
  return { ...claimDto(c, s.lang), topic: { slug: c.topic_slug, title: pickLang(c.topic_i18n, s.lang).value.title }, reviews: reviewsFor('claim', c.id) };
}

export function listTopics(ctx, { kind, tradition } = {}) {
  const s = scope(ctx);
  const rows = getDb().prepare(`SELECT * FROM topics WHERE (workspace_id IS NULL OR workspace_id = ?) AND status IN ${statusSql(s)}
                                ORDER BY flagship DESC, slug`).all(s.wsId);
  return rows.filter((r) => topicVisible(r, s))
    .filter((r) => !kind || r.kind === kind)
    .filter((r) => !tradition || J.parse(r.traditions, []).includes(tradition))
    .map((r) => topicCard(r, s.lang));
}

export function listTraditions(ctx) {
  const s = scope(ctx);
  const db = getDb();
  return db.prepare('SELECT * FROM traditions ORDER BY ord').all().filter((t) => s.traditions.has(t.slug)).map((t) => {
    const i = pickLang(t.i18n, s.lang).value;
    const count = listTopics(ctx, { tradition: t.slug }).filter((x) => x.kind !== 'tradition').length;
    return { slug: t.slug, name: i.name, short: i.short, icon: t.icon, color: t.color, region: t.region, topic_count: count };
  });
}

/** Compare view (C7): approaches across traditions for one condition, sorted by badge strength then tradition. */
export function compare(ctx, condition) {
  const s = scope(ctx);
  const db = getDb();
  const condTopic = topicRow(ctx, condition);
  const rows = db.prepare(`SELECT c.*, t.slug topic_slug, t.i18n topic_i18n, t.traditions topic_traditions FROM claims c JOIN topics t ON t.id = c.topic_id
                           WHERE (t.workspace_id IS NULL OR t.workspace_id = ?) AND c.status IN ${statusSql(s)} AND t.status IN ${statusSql(s)}
                             AND (c.condition_slug = ? OR (t.slug = ? AND c.approach IS NOT NULL))`).all(s.wsId, condition, condition);
  const seen = new Set();
  const out = [];
  for (const c of rows) {
    if (c.evidence_badge !== 'safety_alert' && !s.traditions.has(c.tradition)) continue;
    const approachTopic = c.approach_topic || (c.topic_slug !== condition ? c.topic_slug : null);
    const approachTitle = c.approach || (approachTopic ? pickLang(db.prepare('SELECT i18n FROM topics WHERE slug=? AND workspace_id IS NULL').get(approachTopic)?.i18n || '{}', s.lang).value.title : null);
    const key = `${(approachTitle || '').toLowerCase()}|${c.tradition}|${c.evidence_badge}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...claimDto(c, s.lang), approach: approachTitle || pickLang(c.topic_i18n, s.lang).value.title, approach_topic: approachTopic, from_topic: c.topic_slug });
  }
  const tradOrder = Object.fromEntries(TRADITIONS.map((t, i) => [t, i]));
  out.sort((a, b) => BADGE_RANK[a.badge] - BADGE_RANK[b.badge] || tradOrder[a.tradition] - tradOrder[b.tradition]);
  const entity = db.prepare('SELECT canonical_name, i18n FROM entities WHERE slug = ?').get(condition);
  const title = condTopic ? pickLang(condTopic.i18n, s.lang).value.title : (entity ? (pickText(J.parse(entity.i18n, {}).hi?.title ? { en: entity.canonical_name, hi: J.parse(entity.i18n, {}).hi.title } : entity.canonical_name, s.lang).text) : condition);
  return { condition, title, serious_condition: !!condTopic?.serious_condition, rows: out };
}

export function conditionsList(ctx) {
  const s = scope(ctx);
  const db = getDb();
  const counts = db.prepare(`SELECT c.condition_slug slug, count(*) n FROM claims c JOIN topics t ON t.id=c.topic_id
                             WHERE c.condition_slug IS NOT NULL AND (t.workspace_id IS NULL OR t.workspace_id = ?) AND c.status IN ${statusSql(s)}
                             GROUP BY c.condition_slug`).all(s.wsId);
  const condTopics = listTopics(ctx, { kind: 'condition' });
  const map = new Map(condTopics.map((t) => [t.slug, { slug: t.slug, title: t.title, count: 0, topic: true }]));
  for (const r of counts) {
    if (!map.has(r.slug)) {
      const e = db.prepare('SELECT canonical_name, i18n FROM entities WHERE slug = ?').get(r.slug);
      if (!e) continue;
      const hi = J.parse(e.i18n, {}).hi?.title;
      map.set(r.slug, { slug: r.slug, title: s.lang === 'hi' && hi ? hi : e.canonical_name, count: 0, topic: false });
    }
    map.get(r.slug).count += r.n;
  }
  for (const t of condTopics) {
    const own = db.prepare(`SELECT count(*) n FROM claims c JOIN topics t ON t.id=c.topic_id WHERE t.slug=? AND c.approach IS NOT NULL AND c.status IN ${statusSql(s)}`).get(t.slug).n;
    map.get(t.slug).count = Math.max(map.get(t.slug).count, own);
  }
  return [...map.values()].filter((c) => c.count >= 2).sort((a, b) => b.topic - a.topic || b.count - a.count);
}

/** Concept map (C11): neighbourhood graph around a topic, or the whole graph. */
export function conceptMap(ctx, { topic, depth = 2 } = {}) {
  const s = scope(ctx);
  const db = getDb();
  const edges = db.prepare(`SELECT e.from_slug, e.to_slug, e.relation, e.claim_id, c.evidence_badge badge, c.status claim_status
                            FROM concept_edges e JOIN topics t ON t.id = e.topic_id
                            LEFT JOIN claims c ON c.id = e.claim_id
                            WHERE (t.workspace_id IS NULL OR t.workspace_id = ?) AND t.status IN ${statusSql(s)}`).all(s.wsId);
  // Also derive edges from claims with a condition (studied_for) so the map stays in sync with claims.
  const claimEdges = db.prepare(`SELECT t.slug from_slug, c.condition_slug to_slug, c.id claim_id, c.evidence_badge badge, c.tradition
                                 FROM claims c JOIN topics t ON t.id = c.topic_id
                                 WHERE c.condition_slug IS NOT NULL AND (t.workspace_id IS NULL OR t.workspace_id = ?)
                                   AND c.status IN ${statusSql(s)} AND t.status IN ${statusSql(s)}`).all(s.wsId);
  const all = [];
  const key = new Set();
  const push = (e) => {
    if (!e.to_slug || e.from_slug === e.to_slug) return;
    const k = `${e.from_slug}>${e.to_slug}`;
    if (key.has(k)) return;
    key.add(k);
    all.push(e);
  };
  edges.forEach((e) => push({ from: e.from_slug, to: e.to_slug, from_slug: e.from_slug, to_slug: e.to_slug, relation: e.relation, claim_id: e.claim_id, badge: e.badge }));
  claimEdges.forEach((e) => push({ from: e.from_slug, to: e.to_slug, from_slug: e.from_slug, to_slug: e.to_slug, relation: e.badge === 'safety_alert' ? 'interacts_with' : (e.badge === 'traditional_use' ? 'treats_traditionally' : 'studied_for'), claim_id: e.claim_id, badge: e.badge }));

  let picked = all;
  if (topic) {
    const keep = new Set([topic]);
    let frontier = new Set([topic]);
    for (let d = 0; d < depth; d++) {
      const next = new Set();
      for (const e of all) {
        if (frontier.has(e.from) && !keep.has(e.to)) next.add(e.to);
        if (frontier.has(e.to) && !keep.has(e.from) && d === 0) next.add(e.from);
      }
      next.forEach((n) => keep.add(n));
      frontier = next;
    }
    picked = all.filter((e) => keep.has(e.from) && keep.has(e.to) && (e.from === topic || e.to === topic || depth > 1));
    if (picked.length > 60) picked = all.filter((e) => e.from === topic || e.to === topic);
  }
  const nodeSlugs = new Set(picked.flatMap((e) => [e.from, e.to]));
  if (topic) nodeSlugs.add(topic);
  const nodes = [];
  for (const slug of nodeSlugs) {
    const t = topicRow(ctx, slug);
    if (t) {
      const card = topicCard(t, s.lang);
      nodes.push({ id: slug, label: card.title, kind: t.kind, traditions: card.traditions, topic: true });
      continue;
    }
    const e = db.prepare('SELECT * FROM entities WHERE slug = ?').get(slug);
    if (e) {
      const hi = J.parse(e.i18n, {}).hi?.title;
      nodes.push({ id: slug, label: s.lang === 'hi' && hi ? hi : e.canonical_name, kind: e.kind, traditions: e.tradition ? [e.tradition] : [], topic: false });
    } else {
      nodes.push({ id: slug, label: slug.replace(/-/g, ' '), kind: 'concept', traditions: [], topic: false });
    }
  }
  return { center: topic || null, nodes, edges: picked.map((e) => ({ from: e.from, to: e.to, relation: e.relation, claim_id: e.claim_id, badge: e.badge || null })) };
}

// ---- learning paths --------------------------------------------------------------------------

export function listPaths(ctx, userId) {
  const s = scope(ctx);
  const db = getDb();
  return db.prepare(`SELECT * FROM learning_paths WHERE (workspace_id IS NULL OR workspace_id = ?) AND status='published'
                     ORDER BY workspace_id IS NULL, id`).all(s.wsId)
    .filter((p) => !p.tradition || s.traditions.has(p.tradition))
    .map((p) => {
      const lessons = db.prepare('SELECT id FROM lessons WHERE path_id = ?').all(p.id);
      const done = userId ? db.prepare(`SELECT count(*) n FROM progress WHERE user_id=? AND workspace_id=? AND completed_at IS NOT NULL
                                        AND lesson_id IN (SELECT id FROM lessons WHERE path_id=?)`).get(userId, s.wsId, p.id).n : 0;
      const i = pickLang(p.i18n, s.lang).value;
      return { slug: p.slug, title: i.title, description: i.description, tradition: p.tradition, level: p.level,
        private: p.workspace_id != null, lessons: lessons.length, completed: done, percent: lessons.length ? Math.round((done / lessons.length) * 100) : 0 };
    });
}

export function getPath(ctx, slug, userId) {
  const s = scope(ctx);
  const db = getDb();
  const p = db.prepare(`SELECT * FROM learning_paths WHERE slug = ? AND (workspace_id IS NULL OR workspace_id = ?) ORDER BY workspace_id IS NULL LIMIT 1`).get(slug, s.wsId);
  if (!p) return null;
  const i = pickLang(p.i18n, s.lang).value;
  const lessons = db.prepare('SELECT * FROM lessons WHERE path_id = ? ORDER BY ord').all(p.id).map((l) => {
    const li = pickLang(l.i18n, s.lang);
    const pr = userId ? db.prepare('SELECT percent, completed_at, quiz_score FROM progress WHERE user_id=? AND workspace_id=? AND lesson_id=?').get(userId, s.wsId, l.id) : null;
    return { id: l.id, slug: l.slug, ord: l.ord, minutes: l.minutes, title: li.value.title, lang_shown: li.shown, percent: pr?.percent || 0, completed: !!pr?.completed_at, quiz_score: pr?.quiz_score ?? null };
  });
  return { slug: p.slug, title: i.title, description: i.description, tradition: p.tradition, level: p.level, private: p.workspace_id != null, lessons };
}

export function getLesson(ctx, id, userId) {
  const s = scope(ctx);
  const db = getDb();
  const l = db.prepare(`SELECT l.*, p.slug path_slug, p.i18n path_i18n FROM lessons l JOIN learning_paths p ON p.id = l.path_id
                        WHERE l.id = ? AND (p.workspace_id IS NULL OR p.workspace_id = ?)`).get(Number(id), s.wsId);
  if (!l) return null;
  const li = pickLang(l.i18n, s.lang);
  const quiz = J.parse(l.quiz, []).map((q) => ({
    q: pickText(q.q, s.lang).text, options: q.options.map((o) => pickText(o, s.lang).text), answer: q.answer, explain: pickText(q.explain, s.lang).text,
  }));
  const siblings = db.prepare('SELECT id, ord FROM lessons WHERE path_id = ? ORDER BY ord').all(l.path_id);
  const idx = siblings.findIndex((x) => x.id === l.id);
  const pr = userId ? db.prepare('SELECT percent, completed_at, quiz_score FROM progress WHERE user_id=? AND workspace_id=? AND lesson_id=?').get(userId, s.wsId, l.id) : null;
  const topic = l.topic_slug ? topicRow(ctx, l.topic_slug) : null;
  return {
    id: l.id, slug: l.slug, ord: l.ord, minutes: l.minutes, title: li.value.title, body: li.value.body || [], lang_shown: li.shown,
    machine_draft: li.shown === 'hi', path: { slug: l.path_slug, title: pickLang(l.path_i18n, s.lang).value.title, total: siblings.length },
    prev: siblings[idx - 1]?.id || null, next: siblings[idx + 1]?.id || null, quiz,
    topic: topic ? topicCard(topic, s.lang) : null, progress: pr ? { ...pr } : null,
  };
}
