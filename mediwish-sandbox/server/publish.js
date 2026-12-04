// Publish-time checks (build plan section 6, hard rules 1-6) and the review workflow.
import { getDb, J, tx, audit, now } from './db.js';
import { findCureLanguage, findDose, collectStrings } from './text.js';

const HUMAN_STUDY = new Set(['rct', 'observational', 'systematic_review', 'guideline']);
const REVIEW_TYPES = new Set(['systematic_review', 'guideline']);

export class RuleError extends Error {
  constructor(message, problems = []) { super(message); this.status = 422; this.problems = problems; }
}

function claimSources(db, claimId) {
  return db.prepare(`SELECT s.*, cs.supports, cs.locator, cs.quote FROM claim_sources cs
                     JOIN sources s ON s.id = cs.source_id WHERE cs.claim_id = ?`).all(claimId);
}

function approvals(db, objectType, objectId) {
  return db.prepare(`SELECT role, decision, reviewer_name, created_at FROM reviews
                     WHERE object_type = ? AND object_id = ? ORDER BY created_at DESC, id DESC`).all(objectType, String(objectId));
}

/** Latest decision per role. */
export function latestDecisions(db, objectType, objectId) {
  const out = {};
  for (const r of approvals(db, objectType, objectId)) if (!out[r.role]) out[r.role] = r;
  return out;
}

export function bestTier(sources) {
  const order = ['A', 'B', 'C', 'D'];
  let best = null;
  for (const s of sources) if (best === null || order.indexOf(s.tier) < order.indexOf(best)) best = s.tier;
  return best;
}

/** Evidence requirement per badge. Returns null if satisfied, or a message. */
export function badgeRequirement(badge, sources) {
  const counting = sources.filter((s) => s.supports !== 'context');
  const tierAReview = counting.some((s) => s.tier === 'A' && REVIEW_TYPES.has(s.type));
  const rcts = counting.filter((s) => s.type === 'rct').length;
  switch (badge) {
    case 'strong':
      return tierAReview || rcts >= 2 ? null : 'Strong needs at least one tier A systematic review or guideline, or two RCTs.';
    case 'moderate':
      return tierAReview || rcts >= 1 ? null : 'Moderate needs at least one RCT or one tier A systematic review.';
    case 'limited':
      return counting.some((s) => HUMAN_STUDY.has(s.type)) ? null : 'Limited needs at least one human study (RCT, observational study or review of them).';
    case 'traditional_use':
      return counting.some((s) => (s.tier === 'B' && s.type === 'classical_text') || s.tier === 'C' || s.tier === 'D' || s.type === 'pharmacopoeia')
        ? null : 'Traditional use needs a classical text (tier B), a pharmacopoeia, or a tier C/D source.';
    case 'not_supported':
      return counting.some((s) => s.tier === 'A') ? null : 'Not supported needs at least one tier A source showing no effect.';
    case 'safety_alert':
      return counting.length ? null : 'A safety alert needs a source.';
    default:
      return `Unknown badge ${badge}`;
  }
}

const TRAD_FORBIDDEN = /\b(treats?|treated|treating|cures?|proven|effective against)\b/i;

/** Run every check for a topic. Returns { ok, problems: [{level, rule, message, claim_id?}] }. */
export function checkTopic(topicId, d = getDb()) {
  const db = d;
  const topic = db.prepare('SELECT * FROM topics WHERE id = ?').get(topicId);
  if (!topic) throw new RuleError('Topic not found');
  const problems = [];
  const add = (level, rule, message, claim_id) => problems.push({ level, rule, message, claim_id });

  const i18n = J.parse(topic.i18n, {});
  if (!i18n.en?.title || !i18n.en?.summary_short) add('error', 'content', 'English title and short summary are required.');

  const sections = db.prepare('SELECT * FROM topic_sections WHERE topic_id = ?').all(topicId);
  const texts = [...collectStrings(i18n)];
  for (const s of sections) {
    texts.push(...collectStrings(J.parse(s.body, {})));
    if (s.original_script_text && s.source_id) {
      const src = db.prepare('SELECT reuse_allowed FROM sources WHERE id = ?').get(s.source_id);
      if (!src || !['quote_short', 'full'].includes(src.reuse_allowed)) {
        add('error', 'licence', `Section quotes original text but source ${s.source_id} does not allow quoting.`);
      }
    }
  }
  for (const t of texts) {
    const cure = findCureLanguage(t);
    if (cure) add('error', 'cure_language', `Cure language "${cure}" in topic text: "${t.slice(0, 90)}…"`);
    const dose = findDose(t);
    if (dose) add('error', 'dose', `Personal dose "${dose}" in topic text: "${t.slice(0, 90)}…"`);
  }

  const claims = db.prepare("SELECT * FROM claims WHERE topic_id = ? AND status <> 'retired' ORDER BY ord").all(topicId);
  if (!claims.length && topic.kind !== 'tradition') add('warning', 'content', 'Topic has no claims.');
  for (const c of claims) {
    const srcs = claimSources(db, c.id);
    if (!srcs.length) add('error', 'rule1_source', 'Claim has no source (hard rule 1).', c.id);
    const req = badgeRequirement(c.evidence_badge, srcs);
    if (srcs.length && req) add('error', 'badge_evidence', req, c.id);
    const dec = latestDecisions(db, 'claim', c.id);
    if (['strong', 'moderate'].includes(c.evidence_badge) && dec.evidence_reviewer?.decision !== 'approve') {
      add('error', 'rule3_approval', 'Strong and Moderate need an evidence reviewer approval (hard rule 3).', c.id);
    }
    if (c.evidence_badge === 'not_supported' && dec.evidence_reviewer?.decision !== 'approve') {
      add('error', 'rule3_approval', 'Not supported needs an evidence reviewer approval.', c.id);
    }
    if (c.evidence_badge === 'safety_alert' && dec.safety?.decision !== 'approve') {
      add('error', 'rule3_approval', 'Safety alerts need a safety reviewer approval (hard rule 3).', c.id);
    }
    if (c.evidence_badge === 'traditional_use' && dec.tradition_expert?.decision !== 'approve') {
      add('error', 'tradition_approval', 'Traditional use claims need a tradition expert approval.', c.id);
    }
    if (c.evidence_badge === 'limited' && dec.evidence_reviewer?.decision !== 'approve') {
      add('error', 'evidence_approval', 'Research claims need an evidence reviewer approval.', c.id);
    }
    for (const r of Object.values(dec)) {
      if (r.decision === 'reject' || r.decision === 'request_changes') {
        add('error', 'review_open', `${r.role.replace('_', ' ')} asked for changes or rejected this claim.`, c.id);
      }
    }
    const stmt = J.parse(c.statement, {});
    const strongApproved = c.evidence_badge === 'strong' && dec.evidence_reviewer?.decision === 'approve';
    for (const t of collectStrings([stmt, c.badge_rationale])) {
      const cure = findCureLanguage(t);
      if (cure && !strongApproved) add('error', 'cure_language', `Cure language "${cure}" (hard rule 4).`, c.id);
      const dose = findDose(t);
      if (dose) add('error', 'dose', `Personal dose "${dose}" (hard rule 5).`, c.id);
    }
    if (c.evidence_badge === 'traditional_use') {
      for (const t of collectStrings(stmt)) {
        const m = TRAD_FORBIDDEN.exec(t);
        if (m) add('error', 'traditional_wording', `Traditional use cannot say "${m[0]}". Use "is described in …" or "is traditionally used for …".`, c.id);
      }
    }
    for (const s of srcs) {
      if (s.quote && !['quote_short', 'full'].includes(s.reuse_allowed)) add('error', 'licence', `Source ${s.id} does not allow quotes.`, c.id);
    }
  }
  if (topic.serious_condition) add('info', 'rule6_notice', 'Serious condition: the "do not stop prescribed treatment" notice is added automatically.');
  const hi = db.prepare("SELECT status FROM translations WHERE object_type='topic' AND object_id=? AND language='hi'").get(String(topicId));
  if (hi && hi.status === 'machine_draft') add('warning', 'translation', 'Hindi is a machine draft (shown with a label until a language reviewer approves it).');
  return { ok: !problems.some((p) => p.level === 'error'), problems };
}

function refreshTiers(db, topicId) {
  for (const c of db.prepare('SELECT id FROM claims WHERE topic_id = ?').all(topicId)) {
    const tier = bestTier(claimSources(db, c.id));
    db.prepare('UPDATE claims SET authenticity_tier = ? WHERE id = ?').run(tier, c.id);
  }
}

export function submitForReview(topicId, user, d = getDb()) {
  const t = d.prepare('SELECT * FROM topics WHERE id = ?').get(topicId);
  if (!t) throw new RuleError('Topic not found');
  if (t.status !== 'draft') throw new RuleError(`Topic is ${t.status}, not draft.`);
  tx(d, () => {
    d.prepare("UPDATE topics SET status='in_review', updated_at=? WHERE id=?").run(now(), topicId);
    d.prepare("UPDATE claims SET status='in_review' WHERE topic_id=? AND status='draft'").run(topicId);
    audit(d, { user, workspaceId: t.workspace_id, action: 'topic.submit_for_review', objectType: 'topic', objectId: t.slug });
  });
}

export function backToDraft(topicId, user, reason, d = getDb()) {
  const t = d.prepare('SELECT * FROM topics WHERE id = ?').get(topicId);
  if (!t) throw new RuleError('Topic not found');
  tx(d, () => {
    d.prepare("UPDATE topics SET status='draft', updated_at=? WHERE id=?").run(now(), topicId);
    d.prepare("UPDATE claims SET status='draft' WHERE topic_id=? AND status IN ('in_review','published')").run(topicId);
    audit(d, { user, workspaceId: t.workspace_id, action: 'topic.back_to_draft', objectType: 'topic', objectId: t.slug, detail: { reason } });
  });
}

/** Publish a topic: every check must pass; database triggers check rules 1 and 3 again. */
export function publishTopic(topicId, user, d = getDb()) {
  const t = d.prepare('SELECT * FROM topics WHERE id = ?').get(topicId);
  if (!t) throw new RuleError('Topic not found');
  if (t.status !== 'in_review') throw new RuleError('Submit the topic for review before publishing.');
  refreshTiers(d, topicId);
  const result = checkTopic(topicId, d);
  if (!result.ok) {
    audit(d, { user, workspaceId: t.workspace_id, action: 'topic.publish_blocked', objectType: 'topic', objectId: t.slug, detail: { problems: result.problems.filter((p) => p.level === 'error') } });
    throw new RuleError('Publishing blocked by publish-time checks.', result.problems);
  }
  tx(d, () => {
    d.prepare("UPDATE claims SET status='published', updated_at=? WHERE topic_id=? AND status='in_review'").run(now(), topicId);
    const due = new Date(Date.now() + 365 * 864e5).toISOString();
    d.prepare("UPDATE topics SET status='published', published_at=?, review_due_at=?, version=version+1, updated_at=? WHERE id=?")
      .run(now(), due, now(), topicId);
    audit(d, { user, workspaceId: t.workspace_id, action: 'topic.published', objectType: 'topic', objectId: t.slug, detail: { version: t.version + 1 } });
  });
  return result;
}

const ROLE_FOR_PLATFORM = {
  evidence_reviewer: ['evidence_reviewer'],
  tradition_expert: ['tradition_expert'],
  safety: ['safety'],
  language_reviewer: ['language_reviewer'],
  editor: ['editor'],
  platform_admin: ['editor'],
};

export function reviewRolesFor(user) {
  return ROLE_FOR_PLATFORM[user?.platform_role] || [];
}

/** Record a review decision. The reviewer's role comes from their account, never from the request. */
export function recordReview({ objectType, objectId, decision, notes, role }, user, d = getDb()) {
  const allowed = reviewRolesFor(user);
  const useRole = role && allowed.includes(role) ? role : allowed[0];
  if (!useRole) throw Object.assign(new Error('Your account has no reviewer role.'), { status: 403 });
  if (!['approve', 'request_changes', 'reject'].includes(decision)) throw Object.assign(new Error('Invalid decision'), { status: 400 });
  if (objectType === 'claim') {
    const c = d.prepare('SELECT evidence_badge, topic_id FROM claims WHERE id = ?').get(objectId);
    if (!c) throw Object.assign(new Error('Claim not found'), { status: 404 });
  }
  d.prepare(`INSERT INTO reviews(object_type, object_id, reviewer_id, reviewer_name, role, decision, notes)
             VALUES(?,?,?,?,?,?,?)`).run(objectType, String(objectId), user.id, user.display_name, useRole, decision, notes || null);
  if (objectType === 'translation' && decision === 'approve') {
    const [type, id, lang] = String(objectId).split(':');
    d.prepare(`INSERT INTO translations(object_type, object_id, language, status, reviewer) VALUES(?,?,?,?,?)
               ON CONFLICT(object_type, object_id, language) DO UPDATE SET status='bilingual_reviewed', reviewer=excluded.reviewer`)
      .run(type, id, lang, 'bilingual_reviewed', user.display_name);
  }
  audit(d, { user, action: `review.${decision}`, objectType, objectId, detail: { role: useRole, notes } });
  return { role: useRole };
}
