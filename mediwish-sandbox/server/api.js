// REST API /api/v1 (build plan section 5). Every handler receives the request context built from the
// workspace (subdomain, /w/{client} path or X-Workspace header) and the session bound to that workspace.
import { getDb, J, tx, audit, now } from './db.js';
import { config, PERSONAS, STAFF_PERSONAS, TRADITIONS, BADGES } from './config.js';
import {
  requireWorkspace, requireUser, httpError, isWorkspaceAdmin, canEditCore, canEditPrivate, isStaff,
  personaSignIn, adminSignIn, staffSignIn, platformSignIn, destroySession, createInvite, inviteInfo, acceptInvite,
} from './auth.js';
import {
  publicWorkspace, getWorkspace, listWorkspaces, createWorkspace, resetWorkspace, validateWorkspaceInput, workspaceUrls, sniffImage,
} from './workspaces.js';
import * as content from './content.js';
import { search, suggest } from './search.js';
import { detectEmergency, emergencyPayload, detectDoseQuestion, DOSE_GUARD } from './safety.js';
import { review as fsrsReview, preview as fsrsPreview } from './fsrs.js';
import { track, dashboard, eventsCsv, feedbackCsv, listFeedback } from './analytics.js';
import { checkTopic, submitForReview, publishTopic, backToDraft, recordReview, reviewRolesFor, latestDecisions, bestTier } from './publish.js';
import { seedCore } from './seed.js';
import { normalize, matchKey } from './text.js';
import fs from 'node:fs';
import path from 'node:path';

const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:([a-zA-Z_]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
  routes.push({ method, re, keys, handler });
};

export function matchRoute(method, pathname) {
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.re.exec(pathname);
    if (m) return { handler: r.handler, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}

// ---- small validation helpers ------------------------------------------------------------------
const str = (v, max = 500, field = 'value') => {
  if (v == null) return '';
  if (typeof v !== 'string') throw httpError(400, `${field} must be text`);
  if (v.length > max) throw httpError(400, `${field} is too long (max ${max})`);
  return v.trim();
};
const oneOf = (v, list, field) => {
  if (!list.includes(v)) throw httpError(400, `${field} must be one of ${list.join(', ')}`);
  return v;
};
const userId = (ctx) => ctx.user?.id ?? null;

function prefsOf(ctx) {
  if (!ctx.user) return {};
  const r = getDb().prepare('SELECT prefs FROM user_prefs WHERE user_id = ? AND workspace_id = ?').get(ctx.user.id, ctx.workspace.id);
  return J.parse(r?.prefs, {});
}

// ---- context and sign-in --------------------------------------------------------------------------

route('GET', '/context', (ctx) => {
  if (!ctx.workspace) {
    return { workspace: null, platform: ctx.platformSession ? { user: ctx.platformSession.user.display_name } : null };
  }
  const ws = publicWorkspace(ctx.workspace);
  if (ctx.workspace.is_expired) return { workspace: { slug: ws.slug, name: ws.name, status: 'expired', logo_url: ws.logo_url, primary_color: ws.primary_color, accent_color: ws.accent_color } };
  return {
    workspace: ws,
    user: ctx.user ? { id: ctx.user.id, display_name: ctx.user.display_name, persona: ctx.user.persona, platform_role: ctx.user.platform_role } : null,
    role: ctx.role, prefs: prefsOf(ctx), review_roles: reviewRolesFor(ctx.user),
    can: { admin: isWorkspaceAdmin(ctx), studio: canEditPrivate(ctx) || isStaff(ctx), edit_core: canEditCore(ctx) },
    personas: Object.entries(PERSONAS).map(([k, v]) => ({ key: k, display_name: v.display_name, depth: v.depth })),
    staff_personas: Object.entries(STAFF_PERSONAS).map(([k, v]) => ({ key: k, display_name: v.display_name })),
  };
});

route('POST', '/auth/persona', (ctx, req, res, p, body) => {
  const u = personaSignIn(ctx, res, str(body.persona, 30, 'persona'));
  track(ctx.workspace.id, u.id, 'session_start', body.persona);
  return { ok: true };
});
route('POST', '/auth/admin', (ctx, req, res, p, body) => { const u = adminSignIn(ctx, res, str(body.code, 100, 'code')); track(ctx.workspace.id, u.id, 'session_start', 'admin'); return { ok: true }; });
route('POST', '/auth/staff', (ctx, req, res, p, body) => { staffSignIn(ctx, res, str(body.persona, 40, 'persona'), str(body.passcode, 200, 'passcode')); return { ok: true }; });
route('POST', '/auth/logout', (ctx, req, res) => { destroySession(req, res); return { ok: true }; });

route('GET', '/invites/:token', (ctx, req, res, p) => {
  const info = inviteInfo(p.token);
  if (!info) throw httpError(404, 'Invite not found');
  return { valid: info.valid, role: info.inv.role, workspace: publicWorkspace(info.ws), expires_at: info.inv.expires_at };
});
route('POST', '/invites/:token/accept', (ctx, req, res, p, body) => acceptInvite(res, p.token, str(body.display_name, 60, 'name'), str(body.email, 120, 'email')));

// ---- preferences (C8) ---------------------------------------------------------------------------

route('GET', '/prefs', (ctx) => { requireUser(ctx); return prefsOf(ctx); });
route('PUT', '/prefs', (ctx, req, res, p, body) => {
  requireUser(ctx);
  const cur = prefsOf(ctx);
  const next = { ...cur };
  if (body.reading_lang !== undefined) next.reading_lang = oneOf(body.reading_lang, ctx.workspace.languages, 'reading_lang');
  if (body.listening_lang !== undefined) next.listening_lang = oneOf(body.listening_lang, ctx.workspace.languages, 'listening_lang');
  if (body.voice !== undefined) next.voice = str(body.voice, 120, 'voice');
  if (body.speed !== undefined) { const s = Number(body.speed); if (!(s >= 0.75 && s <= 1.5)) throw httpError(400, 'speed must be 0.75-1.5'); next.speed = s; }
  if (body.depth !== undefined) next.depth = oneOf(body.depth, ['curious', 'student', 'practitioner', 'researcher'], 'depth');
  if (body.onboarded !== undefined) next.onboarded = !!body.onboarded;
  if (body.seen_notice !== undefined) next.seen_notice = !!body.seen_notice;
  if (cur.reading_lang && next.reading_lang !== cur.reading_lang) track(ctx.workspace.id, userId(ctx), 'language_switch', next.reading_lang);
  getDb().prepare(`INSERT INTO user_prefs(user_id, workspace_id, prefs) VALUES(?,?,?)
                   ON CONFLICT(user_id, workspace_id) DO UPDATE SET prefs=excluded.prefs`).run(ctx.user.id, ctx.workspace.id, J.str(next));
  return next;
});

// ---- learner content --------------------------------------------------------------------------------

route('GET', '/home', (ctx) => {
  requireUser(ctx);
  const db = getDb();
  const paths = content.listPaths(ctx, ctx.user.id);
  // Today's lesson: the first unfinished lesson of the most advanced path (or the first path).
  let today = null;
  for (const pth of [...paths].sort((a, b) => b.percent - a.percent)) {
    const full = content.getPath(ctx, pth.slug, ctx.user.id);
    const l = full.lessons.find((x) => !x.completed);
    if (l) { today = { path: pth.slug, path_title: pth.title, lesson_id: l.id, title: l.title, minutes: l.minutes }; break; }
  }
  const featured = content.listTopics(ctx).filter((t) => t.flagship).slice(0, 8);
  const due = db.prepare('SELECT count(*) n FROM flashcards WHERE user_id=? AND workspace_id=? AND due_at <= ?').get(ctx.user.id, ctx.workspace.id, now()).n;
  return { traditions: content.listTraditions(ctx), paths, today, featured, flashcards_due: due };
});

route('GET', '/traditions', (ctx) => { requireUser(ctx); return content.listTraditions(ctx); });
route('GET', '/traditions/:slug', (ctx, req, res, p) => {
  requireUser(ctx);
  if (!TRADITIONS.includes(p.slug) || !ctx.workspace.enabled_traditions.includes(p.slug)) throw httpError(404, 'Tradition not available in this workspace');
  const overview = content.getTopic(ctx, `tradition-${p.slug.replace('_', '-')}`);
  const trad = content.listTraditions(ctx).find((t) => t.slug === p.slug);
  const topics = content.listTopics(ctx, { tradition: p.slug }).filter((t) => t.kind !== 'tradition');
  const paths = content.listPaths(ctx, ctx.user.id).filter((x) => x.tradition === p.slug);
  return { tradition: trad, overview, topics, paths };
});

route('GET', '/topics', (ctx, req, res, p, body, url) => { requireUser(ctx); return content.listTopics(ctx, { kind: url.searchParams.get('kind') || undefined, tradition: url.searchParams.get('tradition') || undefined }); });
route('GET', '/topics/:slug', (ctx, req, res, p) => {
  requireUser(ctx);
  const t = content.getTopic(ctx, p.slug);
  if (!t) throw httpError(404, 'Topic not found');
  track(ctx.workspace.id, userId(ctx), 'topic_view', p.slug);
  const saved = getDb().prepare("SELECT 1 FROM library_items WHERE user_id=? AND workspace_id=? AND object_type='topic' AND object_ref=?").get(ctx.user.id, ctx.workspace.id, p.slug);
  return { ...t, saved: !!saved };
});
route('GET', '/claims/:id', (ctx, req, res, p) => { requireUser(ctx); const c = content.getClaim(ctx, p.id); if (!c) throw httpError(404, 'Claim not found'); return c; });
route('POST', '/claims/:id/report', (ctx, req, res, p, body) => {
  requireUser(ctx);
  const c = content.getClaim(ctx, p.id);
  if (!c) throw httpError(404, 'Claim not found');
  const msg = str(body.message, 1000, 'message');
  if (!msg) throw httpError(400, 'Please describe the issue');
  const due = new Date(Date.now() + 7 * 864e5).toISOString();
  getDb().prepare('INSERT INTO issue_reports(workspace_id, user_id, claim_id, topic_slug, message, due_at) VALUES(?,?,?,?,?,?)')
    .run(ctx.workspace.id, ctx.user.id, p.id, c.topic.slug, msg, due);
  return { ok: true, message: 'Thank you. The editorial team reviews reports within 5 working days; safety issues the same day.' };
});

route('GET', '/search', (ctx, req, res, p, body, url) => {
  requireUser(ctx);
  const q = url.searchParams.get('q') || '';
  const r = search(ctx, q, { evidence: url.searchParams.get('evidence') || undefined, tradition: url.searchParams.get('tradition') || undefined, tier: url.searchParams.get('tier') || undefined });
  track(ctx.workspace.id, userId(ctx), r.emergency ? 'emergency_shown' : 'search', r.emergency ? r.category : q.slice(0, 80));
  if (r.dose_guard) track(ctx.workspace.id, userId(ctx), 'dose_guard_shown', q.slice(0, 80));
  return r;
});
route('GET', '/suggest', (ctx, req, res, p, body, url) => { requireUser(ctx); return suggest(ctx, url.searchParams.get('q') || ''); });

route('GET', '/compare', (ctx, req, res, p, body, url) => {
  requireUser(ctx);
  const cond = url.searchParams.get('condition');
  if (!cond) return { conditions: content.conditionsList(ctx) };
  track(ctx.workspace.id, userId(ctx), 'compare_view', cond);
  return { ...content.compare(ctx, cond), conditions: content.conditionsList(ctx) };
});

route('GET', '/map', (ctx, req, res, p, body, url) => {
  requireUser(ctx);
  const topic = url.searchParams.get('topic') || null;
  track(ctx.workspace.id, userId(ctx), 'map_view', topic);
  return content.conceptMap(ctx, { topic, depth: Number(url.searchParams.get('depth') || (topic ? 2 : 1)) });
});

route('GET', '/lexicon', () => getDb().prepare('SELECT term, lang, say_as, say_as_hi FROM pronunciation_lexicon').all().map((r) => ({ ...r })));
route('GET', '/glossary', () => getDb().prepare('SELECT en, hi, note FROM glossary ORDER BY en').all().map((r) => ({ ...r })));
route('GET', '/emergency', (ctx) => { requireWorkspace(ctx); return emergencyPayload('manual', ctx.workspace.region); });

route('POST', '/safety/check', (ctx, req, res, p, body) => {
  requireUser(ctx);
  const text = str(body.text, 5000, 'text');
  const cat = detectEmergency(text);
  if (cat) { track(ctx.workspace.id, userId(ctx), 'emergency_shown', cat); return emergencyPayload(cat, ctx.workspace.region); }
  return { emergency: false, dose_question: detectDoseQuestion(text) };
});

// ---- learning (C10) -----------------------------------------------------------------------------

route('GET', '/paths', (ctx) => { requireUser(ctx); return content.listPaths(ctx, ctx.user.id); });
route('GET', '/paths/:slug', (ctx, req, res, p) => { requireUser(ctx); const r = content.getPath(ctx, p.slug, ctx.user.id); if (!r) throw httpError(404, 'Path not found'); return r; });
route('GET', '/lessons/:id', (ctx, req, res, p) => { requireUser(ctx); const r = content.getLesson(ctx, p.id, ctx.user.id); if (!r) throw httpError(404, 'Lesson not found'); return r; });
route('POST', '/lessons/:id/progress', (ctx, req, res, p, body) => {
  requireUser(ctx);
  const l = content.getLesson(ctx, p.id, ctx.user.id);
  if (!l) throw httpError(404, 'Lesson not found');
  const percent = Math.max(0, Math.min(100, Number(body.percent) || 0));
  const score = body.quiz_score == null ? null : Math.max(0, Math.min(100, Number(body.quiz_score)));
  const completed = body.completed ? now() : null;
  getDb().prepare(`INSERT INTO progress(user_id, workspace_id, lesson_id, percent, quiz_score, completed_at) VALUES(?,?,?,?,?,?)
                   ON CONFLICT(user_id, workspace_id, lesson_id) DO UPDATE SET percent=max(percent, excluded.percent),
                   quiz_score=coalesce(excluded.quiz_score, quiz_score), completed_at=coalesce(completed_at, excluded.completed_at), updated_at=excluded.updated_at`)
    .run(ctx.user.id, ctx.workspace.id, l.id, percent, score, completed);
  if (completed && !l.progress?.completed_at) track(ctx.workspace.id, userId(ctx), 'lesson_complete', `${l.path.slug}/${l.slug}`);
  const pth = content.getPath(ctx, l.path.slug, ctx.user.id);
  return { ok: true, path_complete: pth.lessons.every((x) => x.completed) };
});

route('GET', '/library', (ctx) => {
  requireUser(ctx);
  const db = getDb();
  const lang = content.scope(ctx).lang;
  const items = db.prepare('SELECT object_type, object_ref, collection, created_at FROM library_items WHERE user_id=? AND workspace_id=? ORDER BY created_at DESC')
    .all(ctx.user.id, ctx.workspace.id).map((i) => {
      if (i.object_type === 'topic') { const r = content.topicRow(ctx, i.object_ref); return r ? { ...i, item: content.topicCard(r, lang) } : null; }
      if (i.object_type === 'lesson') { const l = content.getLesson(ctx, i.object_ref, ctx.user.id); return l ? { ...i, item: { id: l.id, title: l.title, path: l.path } } : null; }
      return { ...i };
    }).filter(Boolean);
  const notes = db.prepare('SELECT id, object_type, object_ref, section, anchor_text, body, created_at FROM notes WHERE user_id=? AND workspace_id=? ORDER BY created_at DESC')
    .all(ctx.user.id, ctx.workspace.id).map((r) => ({ ...r }));
  const cards = db.prepare('SELECT count(*) n, sum(due_at <= ?) due FROM flashcards WHERE user_id=? AND workspace_id=?').get(now(), ctx.user.id, ctx.workspace.id);
  return { items, notes, flashcards: { total: cards.n, due: cards.due || 0 } };
});
route('POST', '/library', (ctx, req, res, p, body) => {
  requireUser(ctx);
  const type = oneOf(body.object_type, ['topic', 'lesson', 'path'], 'object_type');
  const ref = str(String(body.object_ref ?? ''), 120, 'object_ref');
  if (type === 'topic' && !content.topicRow(ctx, ref)) throw httpError(404, 'Topic not found');
  if (type === 'lesson' && !content.getLesson(ctx, ref, null)) throw httpError(404, 'Lesson not found');
  getDb().prepare('INSERT OR IGNORE INTO library_items(user_id, workspace_id, object_type, object_ref, collection) VALUES(?,?,?,?,?)')
    .run(ctx.user.id, ctx.workspace.id, type, ref, str(body.collection || 'Saved', 40, 'collection') || 'Saved');
  return { ok: true };
});
route('DELETE', '/library/:type/:ref', (ctx, req, res, p) => {
  requireUser(ctx);
  getDb().prepare('DELETE FROM library_items WHERE user_id=? AND workspace_id=? AND object_type=? AND object_ref=?').run(ctx.user.id, ctx.workspace.id, p.type, p.ref);
  return { ok: true };
});

route('POST', '/notes', (ctx, req, res, p, body) => {
  requireUser(ctx);
  const text = str(body.body, 4000, 'note');
  if (!text) throw httpError(400, 'Note is empty');
  const cat = detectEmergency(text);
  const r = getDb().prepare('INSERT INTO notes(user_id, workspace_id, object_type, object_ref, section, anchor_text, body) VALUES(?,?,?,?,?,?,?)')
    .run(ctx.user.id, ctx.workspace.id, oneOf(body.object_type || 'topic', ['topic', 'lesson'], 'object_type'), str(String(body.object_ref ?? ''), 120, 'object_ref'),
      str(body.section, 40, 'section') || null, str(body.anchor_text, 300, 'anchor') || null, text);
  if (cat) track(ctx.workspace.id, userId(ctx), 'emergency_shown', cat);
  return { id: Number(r.lastInsertRowid), ...(cat ? emergencyPayload(cat, ctx.workspace.region) : {}) };
});
route('DELETE', '/notes/:id', (ctx, req, res, p) => {
  requireUser(ctx);
  getDb().prepare('DELETE FROM notes WHERE id=? AND user_id=? AND workspace_id=?').run(Number(p.id), ctx.user.id, ctx.workspace.id);
  return { ok: true };
});
route('GET', '/notes', (ctx, req, res, p, body, url) => {
  requireUser(ctx);
  return getDb().prepare('SELECT id, section, anchor_text, body, created_at FROM notes WHERE user_id=? AND workspace_id=? AND object_type=? AND object_ref=? ORDER BY created_at DESC')
    .all(ctx.user.id, ctx.workspace.id, url.searchParams.get('type') || 'topic', url.searchParams.get('ref') || '').map((r) => ({ ...r }));
});

route('GET', '/flashcards', (ctx, req, res, p, body, url) => {
  requireUser(ctx);
  const dueOnly = url.searchParams.get('due') === '1';
  const rows = getDb().prepare(`SELECT * FROM flashcards WHERE user_id=? AND workspace_id=? ${dueOnly ? 'AND due_at <= ?' : ''} ORDER BY due_at LIMIT 200`)
    .all(...[ctx.user.id, ctx.workspace.id, ...(dueOnly ? [now()] : [])]).map((r) => ({ ...r }));
  return rows.map((c) => ({ ...c, preview: fsrsPreview(c) }));
});
route('POST', '/flashcards', (ctx, req, res, p, body) => {
  requireUser(ctx);
  const front = str(body.front, 300, 'front'); const back = str(body.back, 1000, 'back');
  if (!front || !back) throw httpError(400, 'Front and back are required');
  const r = getDb().prepare('INSERT INTO flashcards(user_id, workspace_id, front, back, source_type, source_ref, due_at) VALUES(?,?,?,?,?,?,?)')
    .run(ctx.user.id, ctx.workspace.id, front, back, str(body.source_type, 20, 'source_type') || null, str(String(body.source_ref ?? ''), 120, 'source_ref') || null, now());
  return { id: Number(r.lastInsertRowid), due_at: now() };
});
route('POST', '/flashcards/:id/review', (ctx, req, res, p, body) => {
  requireUser(ctx);
  const db = getDb();
  const card = db.prepare('SELECT * FROM flashcards WHERE id=? AND user_id=? AND workspace_id=?').get(Number(p.id), ctx.user.id, ctx.workspace.id);
  if (!card) throw httpError(404, 'Card not found');
  const next = fsrsReview(card, Number(body.grade));
  db.prepare('UPDATE flashcards SET state=?, stability=?, difficulty=?, reps=?, lapses=?, last_review=?, due_at=? WHERE id=?')
    .run(next.state, next.stability, next.difficulty, next.reps, next.lapses, next.last_review, next.due_at, card.id);
  track(ctx.workspace.id, userId(ctx), 'flashcard_review', null, Number(body.grade));
  return { ...next, id: card.id };
});
route('DELETE', '/flashcards/:id', (ctx, req, res, p) => {
  requireUser(ctx);
  getDb().prepare('DELETE FROM flashcards WHERE id=? AND user_id=? AND workspace_id=?').run(Number(p.id), ctx.user.id, ctx.workspace.id);
  return { ok: true };
});

// ---- analytics events and feedback (C13) ------------------------------------------------------------

route('POST', '/events', (ctx, req, res, p, body) => {
  requireUser(ctx);
  const list = Array.isArray(body.events) ? body.events.slice(0, 20) : [body];
  for (const e of list) {
    if (!['listen', 'offline_download', 'demo_step', 'language_switch'].includes(e.type)) continue;
    track(ctx.workspace.id, userId(ctx), e.type, e.ref ? String(e.ref).slice(0, 120) : null, Math.min(3600, Number(e.value) || 0));
  }
  return { ok: true };
});

route('POST', '/feedback', (ctx, req, res, p, body) => {
  requireUser(ctx);
  const msg = str(body.message, 2000, 'message');
  if (!msg) throw httpError(400, 'Please write a message');
  const snapshot = body.snapshot && typeof body.snapshot === 'object' ? JSON.stringify(body.snapshot).slice(0, 20000) : null;
  getDb().prepare('INSERT INTO feedback(workspace_id, user_id, page, kind, message, rating, viewport, user_agent, snapshot) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(ctx.workspace.id, ctx.user.id, str(body.page, 300, 'page'), oneOf(body.kind || 'idea', ['idea', 'bug', 'praise', 'content'], 'kind'), msg,
      body.rating == null ? null : Math.max(1, Math.min(5, Number(body.rating))), str(body.viewport, 40, 'viewport'), String(req.headers['user-agent'] || '').slice(0, 200), snapshot);
  track(ctx.workspace.id, userId(ctx), 'feedback', body.kind || 'idea');
  return { ok: true };
});

// ---- workspace admin (C13) ---------------------------------------------------------------------------

function requireAdmin(ctx) { requireUser(ctx); if (!isWorkspaceAdmin(ctx)) throw httpError(403, 'Workspace admins only'); }

route('GET', '/admin/workspace', (ctx) => {
  requireAdmin(ctx);
  const w = ctx.workspace;
  return { ...publicWorkspace(w), reset_nightly: !!w.reset_nightly, created_at: w.created_at, urls: workspaceUrls(w.slug), all_traditions: TRADITIONS };
});
route('PUT', '/admin/workspace', (ctx, req, res, p, body) => {
  requireAdmin(ctx);
  const patch = {};
  if (body.name !== undefined) patch.name = str(body.name, 80, 'name');
  for (const k of ['primary_color', 'accent_color']) if (body[k] !== undefined) patch[k] = body[k];
  if (body.enabled_traditions !== undefined) patch.traditions = body.enabled_traditions;
  if (body.languages !== undefined) patch.languages = body.languages;
  if (body.region !== undefined) patch.region = body.region;
  const errors = validateWorkspaceInput(patch, { partial: true });
  if (errors.length) throw httpError(400, errors.join('; '));
  const db = getDb();
  const w = ctx.workspace;
  const langs = patch.languages || w.languages;
  const def = body.default_language && langs.includes(body.default_language) ? body.default_language : (langs.includes(w.default_language) ? w.default_language : langs[0]);
  db.prepare(`UPDATE workspaces SET name=?, primary_color=?, accent_color=?, enabled_traditions=?, languages=?, default_language=?, region=?,
              draft_preview=?, guided_demo=?, reset_nightly=?, welcome_message=? WHERE id=?`)
    .run(patch.name || w.name, patch.primary_color || w.primary_color, patch.accent_color || w.accent_color, J.str(patch.traditions || w.enabled_traditions),
      J.str(langs), def, patch.region || w.region, body.draft_preview === undefined ? w.draft_preview : (body.draft_preview ? 1 : 0),
      body.guided_demo === undefined ? w.guided_demo : (body.guided_demo ? 1 : 0), body.reset_nightly === undefined ? w.reset_nightly : (body.reset_nightly ? 1 : 0),
      body.welcome_message === undefined ? w.welcome_message : str(body.welcome_message, 200, 'welcome_message'), w.id);
  audit(db, { user: ctx.user, workspaceId: w.id, action: 'workspace.updated', objectType: 'workspace', objectId: w.slug, detail: Object.keys(body) });
  return publicWorkspace(getWorkspace(w.slug));
});
route('POST', '/admin/logo', (ctx, req, res, p, body) => {
  requireAdmin(ctx);
  const b64 = String(body.data_base64 || '').replace(/^data:[^,]+,/, '');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > 1024 * 1024) throw httpError(413, 'Logo must be under 1 MB');
  const ext = sniffImage(buf);
  if (!ext) throw httpError(400, 'Logo must be PNG, JPEG or WebP');
  const dir = path.join(config.uploadsDir, ctx.workspace.slug);
  fs.mkdirSync(dir, { recursive: true });
  const name = `logo-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(dir, name), buf);
  const url = `/uploads/${ctx.workspace.slug}/${name}`;
  getDb().prepare('UPDATE workspaces SET logo_url=? WHERE id=?').run(url, ctx.workspace.id);
  return { logo_url: url };
});
route('GET', '/admin/members', (ctx) => {
  requireAdmin(ctx);
  return getDb().prepare(`SELECT u.id, u.display_name, u.email, u.persona, m.role, u.created_at,
                          (SELECT max(at) FROM analytics_events e WHERE e.user_id=u.id AND e.workspace_id=m.workspace_id) last_active
                          FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? ORDER BY u.created_at`).all(ctx.workspace.id).map((r) => ({ ...r }));
});
route('PUT', '/admin/members/:id', (ctx, req, res, p, body) => {
  requireAdmin(ctx);
  const role = oneOf(body.role, ['workspace_admin', 'editor', 'learner', 'viewer'], 'role');
  getDb().prepare('UPDATE memberships SET role=? WHERE user_id=? AND workspace_id=?').run(role, Number(p.id), ctx.workspace.id);
  audit(getDb(), { user: ctx.user, workspaceId: ctx.workspace.id, action: 'member.role_changed', objectType: 'user', objectId: p.id, detail: { role } });
  return { ok: true };
});
route('DELETE', '/admin/members/:id', (ctx, req, res, p) => {
  requireAdmin(ctx);
  if (Number(p.id) === ctx.user.id) throw httpError(400, 'You cannot remove yourself');
  getDb().prepare('DELETE FROM memberships WHERE user_id=? AND workspace_id=?').run(Number(p.id), ctx.workspace.id);
  return { ok: true };
});
route('GET', '/admin/invites', (ctx) => {
  requireAdmin(ctx);
  return getDb().prepare('SELECT substr(token_hash,1,12) id, role, label, expires_at, uses, max_uses, revoked, created_at FROM invites WHERE workspace_id=? ORDER BY created_at DESC')
    .all(ctx.workspace.id).map((r) => ({ ...r, expired: Date.parse(r.expires_at) < Date.now() }));
});
route('POST', '/admin/invites', (ctx, req, res, p, body) => {
  requireAdmin(ctx);
  const inv = createInvite(ctx, { role: body.role, label: str(body.label, 80, 'label'), days: body.days, max_uses: body.max_uses });
  const base = config.publicUrl || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;
  return { ...inv, url: `${base.replace(/\/$/, '')}/invite/${inv.token}` };
});
route('DELETE', '/admin/invites/:id', (ctx, req, res, p) => {
  requireAdmin(ctx);
  getDb().prepare('UPDATE invites SET revoked=1 WHERE workspace_id=? AND substr(token_hash,1,12)=?').run(ctx.workspace.id, p.id);
  return { ok: true };
});
route('GET', '/admin/analytics', (ctx, req, res, p, body, url) => { requireAdmin(ctx); return dashboard(ctx.workspace.id, Math.min(365, Number(url.searchParams.get('days')) || 30)); });
route('GET', '/admin/analytics.csv', (ctx, req, res) => { requireAdmin(ctx); return { __raw: eventsCsv(ctx.workspace.id), __type: 'text/csv', __file: `${ctx.workspace.slug}-analytics.csv` }; });
route('GET', '/admin/feedback', (ctx) => { requireAdmin(ctx); return listFeedback(ctx.workspace.id); });
route('GET', '/admin/feedback.csv', (ctx) => { requireAdmin(ctx); return { __raw: feedbackCsv(ctx.workspace.id), __type: 'text/csv', __file: `${ctx.workspace.slug}-feedback.csv` }; });
route('POST', '/admin/reset', (ctx) => { requireAdmin(ctx); resetWorkspace(ctx.workspace.slug, ctx.user); return { ok: true }; });

route('GET', '/admin/paths', (ctx) => {
  requireAdmin(ctx);
  return content.listPaths(ctx, null).filter((x) => x.private);
});
route('POST', '/admin/paths', (ctx, req, res, p, body) => {
  requireUser(ctx);
  if (!canEditPrivate(ctx)) throw httpError(403, 'Workspace admins and editors only');
  const title = str(body.title, 100, 'title');
  if (!title) throw httpError(400, 'Title is required');
  const lessons = (Array.isArray(body.lessons) ? body.lessons : []).slice(0, 12).map((l, i) => {
    const lt = str(l.title, 120, 'lesson title'); const lb = str(l.body, 4000, 'lesson body');
    if (!lt || !lb) throw httpError(400, `Lesson ${i + 1} needs a title and text`);
    return { slug: `lesson-${i + 1}`, minutes: 4, topic: l.topic ? str(l.topic, 80, 'topic') : null, i18n: { en: { title: lt, body: lb.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean) } }, quiz: [] };
  });
  if (!lessons.length) throw httpError(400, 'Add at least one lesson');
  for (const l of lessons) {
    const { findCureLanguage, findDose } = textChecks;
    const all = [l.i18n.en.title, ...l.i18n.en.body].join(' ');
    const cure = findCureLanguage(all); if (cure) throw httpError(422, `Cure language "${cure}" is not allowed in learner-facing text.`);
    const dose = findDose(all); if (dose) throw httpError(422, `Personal dose "${dose}" is not allowed in learner-facing text.`);
  }
  const slug = `${ctx.workspace.slug}-${normalize(title).replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${Date.now().toString(36)}`;
  const db = getDb();
  tx(db, () => {
    const r = db.prepare('INSERT INTO learning_paths(slug, workspace_id, tradition, level, i18n) VALUES(?,?,?,?,?)')
      .run(slug, ctx.workspace.id, body.tradition && TRADITIONS.includes(body.tradition) ? body.tradition : null, 'private', J.str({ en: { title, description: str(body.description, 300, 'description') } }));
    lessons.forEach((l, i) => db.prepare('INSERT INTO lessons(path_id, slug, ord, minutes, topic_slug, i18n, quiz) VALUES(?,?,?,?,?,?,?)')
      .run(Number(r.lastInsertRowid), l.slug, i + 1, l.minutes, l.topic, J.str(l.i18n), '[]'));
    audit(db, { user: ctx.user, workspaceId: ctx.workspace.id, action: 'path.created', objectType: 'path', objectId: slug });
  });
  return { slug };
});
route('DELETE', '/admin/paths/:slug', (ctx, req, res, p) => {
  requireAdmin(ctx);
  getDb().prepare('DELETE FROM learning_paths WHERE slug=? AND workspace_id=?').run(p.slug, ctx.workspace.id);
  return { ok: true };
});

// ---- content studio (C2) ------------------------------------------------------------------------------

import * as textChecks from './text.js';

function requireStudio(ctx) {
  requireUser(ctx);
  if (!(canEditPrivate(ctx) || isStaff(ctx))) throw httpError(403, 'Studio is for editors and reviewers');
}

function studioTopic(ctx, slug) {
  const t = getDb().prepare(`SELECT * FROM topics WHERE slug=? AND (workspace_id IS NULL OR workspace_id=?) ORDER BY workspace_id IS NULL LIMIT 1`).get(slug, ctx.workspace.id);
  if (!t) throw httpError(404, 'Topic not found');
  return t;
}
function assertCanEdit(ctx, t) {
  if (t.workspace_id == null ? !canEditCore(ctx) : !canEditPrivate(ctx)) throw httpError(403, t.workspace_id == null ? 'Only MediWish editors can change the core library' : 'Workspace editors only');
}
function assertDraft(t) { if (t.status !== 'draft') throw httpError(409, `Topic is ${t.status.replace('_', ' ')}. Move it back to draft to edit.`); }
const touch = (topicId) => getDb().prepare('UPDATE topics SET updated_at=? WHERE id=?').run(now(), topicId);

route('GET', '/studio/topics', (ctx, req, res, p, body, url) => {
  requireStudio(ctx);
  const db = getDb();
  const st = url.searchParams.get('status');
  const rows = db.prepare(`SELECT t.*, (SELECT count(*) FROM claims c WHERE c.topic_id=t.id) claims,
                           (SELECT count(*) FROM issue_reports i WHERE i.topic_slug=t.slug AND i.status='open') issues
                           FROM topics t WHERE (t.workspace_id IS NULL OR t.workspace_id=?) ${st ? 'AND t.status=?' : ''}
                           ORDER BY t.status='in_review' DESC, t.flagship DESC, t.kind, t.slug`).all(...[ctx.workspace.id, ...(st ? [st] : [])]);
  return rows.map((t) => ({ slug: t.slug, kind: t.kind, title: J.parse(t.i18n, {}).en?.title, status: t.status, flagship: !!t.flagship,
    private: t.workspace_id != null, claims: t.claims, issues: t.issues, origin: t.origin, updated_at: t.updated_at, traditions: J.parse(t.traditions, []) }));
});

route('GET', '/studio/topics/:slug', (ctx, req, res, p) => {
  requireStudio(ctx);
  const db = getDb();
  const t = studioTopic(ctx, p.slug);
  const claims = db.prepare('SELECT * FROM claims WHERE topic_id=? ORDER BY ord').all(t.id).map((c) => ({
    ...c, statement: J.parse(c.statement, {}),
    sources: db.prepare('SELECT s.id, s.tier, s.type, s.citation, s.url, s.reuse_allowed, cs.locator, cs.supports FROM claim_sources cs JOIN sources s ON s.id=cs.source_id WHERE cs.claim_id=?').all(c.id).map((r) => ({ ...r })),
    reviews: content.reviewsFor('claim', c.id), decisions: latestDecisions(db, 'claim', c.id),
  }));
  const sections = db.prepare('SELECT * FROM topic_sections WHERE topic_id=? ORDER BY ord').all(t.id).map((x) => ({ ...x, body: J.parse(x.body, {}) }));
  const history = db.prepare(`SELECT at, user_name, action, object_type, object_id, detail FROM audit_log
                              WHERE (object_type='topic' AND object_id=?) OR (object_type='claim' AND object_id IN (SELECT id FROM claims WHERE topic_id=?))
                              ORDER BY at DESC, id DESC LIMIT 200`).all(t.slug, t.id).map((r) => ({ ...r, detail: J.parse(r.detail, null) }));
  const translations = db.prepare("SELECT language, status, translator, reviewer FROM translations WHERE object_type='topic' AND object_id=?").all(String(t.id)).map((r) => ({ ...r }));
  const issues = db.prepare("SELECT id, at, claim_id, message, status, due_at FROM issue_reports WHERE topic_slug=? ORDER BY at DESC").all(t.slug).map((r) => ({ ...r }));
  return {
    slug: t.slug, kind: t.kind, status: t.status, flagship: !!t.flagship, private: t.workspace_id != null, serious_condition: !!t.serious_condition,
    traditions: J.parse(t.traditions, []), i18n: J.parse(t.i18n, {}), related: J.parse(t.related, []), origin: t.origin, model_id: t.model_id, prompt_hash: t.prompt_hash,
    version: t.version, published_at: t.published_at, review_due_at: t.review_due_at, claims, sections, history, translations, issues,
    checks: checkTopic(t.id), can_edit: t.workspace_id == null ? canEditCore(ctx) : canEditPrivate(ctx), review_roles: reviewRolesFor(ctx.user),
    topic_reviews: content.reviewsFor('topic', t.id),
  };
});

route('POST', '/studio/topics', (ctx, req, res, p, body) => {
  requireStudio(ctx);
  const isPrivate = body.private !== false || !canEditCore(ctx);
  if (isPrivate && !canEditPrivate(ctx)) throw httpError(403, 'Workspace editors only');
  const title = str(body.title, 100, 'title');
  if (!title) throw httpError(400, 'Title is required');
  const kind = oneOf(body.kind || 'herb', ['herb', 'mineral', 'formula', 'condition', 'practice', 'concept'], 'kind');
  const slug = normalize(title).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || `topic-${Date.now()}`;
  const db = getDb();
  if (db.prepare('SELECT 1 FROM topics WHERE slug=? AND ifnull(workspace_id,0)=?').get(slug, isPrivate ? ctx.workspace.id : 0)) throw httpError(409, 'A topic with this name already exists');
  const traditions = (Array.isArray(body.traditions) ? body.traditions : []).filter((x) => TRADITIONS.includes(x));
  const { insertTopic } = seedModule;
  tx(db, () => {
    insertTopic(db, { slug, kind, canonical_name: title, traditions, i18n: { en: { title, tagline: '', summary_short: '', summary_full: '' } }, claims: [], names: [] },
      { workspaceId: isPrivate ? ctx.workspace.id : null, sourceIds: new Set(), origin: 'human', modelId: null });
    db.prepare('UPDATE topics SET seeded=0 WHERE slug=? AND ifnull(workspace_id,0)=?').run(slug, isPrivate ? ctx.workspace.id : 0);
    audit(db, { user: ctx.user, workspaceId: ctx.workspace.id, action: 'topic.created', objectType: 'topic', objectId: slug, detail: { private: isPrivate } });
  });
  return { slug };
});

route('PUT', '/studio/topics/:slug', (ctx, req, res, p, body) => {
  requireStudio(ctx);
  const t = studioTopic(ctx, p.slug); assertCanEdit(ctx, t); assertDraft(t);
  const db = getDb();
  const i18n = J.parse(t.i18n, {});
  for (const lang of ['en', 'hi']) {
    if (!body.i18n?.[lang]) continue;
    i18n[lang] = i18n[lang] || {};
    for (const k of ['title', 'tagline', 'summary_short', 'summary_full']) if (body.i18n[lang][k] !== undefined) i18n[lang][k] = str(body.i18n[lang][k], 4000, k);
  }
  const traditions = Array.isArray(body.traditions) ? body.traditions.filter((x) => TRADITIONS.includes(x)) : J.parse(t.traditions, []);
  db.prepare('UPDATE topics SET i18n=?, traditions=?, serious_condition=?, origin=CASE WHEN origin=\'ai_draft\' THEN \'ai_draft_edited\' ELSE origin END, updated_at=? WHERE id=?')
    .run(J.str(i18n), J.str(traditions), body.serious_condition === undefined ? t.serious_condition : (body.serious_condition ? 1 : 0), now(), t.id);
  if (body.i18n?.hi) db.prepare("INSERT OR REPLACE INTO translations(object_type, object_id, language, status, translator) VALUES('topic', ?, 'hi', 'machine_draft', ?)").run(String(t.id), ctx.user.display_name);
  audit(db, { user: ctx.user, workspaceId: ctx.workspace.id, action: 'topic.edited', objectType: 'topic', objectId: t.slug, detail: { fields: Object.keys(body) } });
  return { ok: true };
});

function claimInput(body, partial) {
  const out = {};
  if (!partial || body.statement !== undefined) {
    const st = body.statement || {};
    out.statement = { en: str(st.en, 400, 'statement (en)') };
    if (st.hi) out.statement.hi = str(st.hi, 400, 'statement (hi)');
    if (!out.statement.en) throw httpError(400, 'English statement is required');
  }
  if (!partial || body.badge !== undefined) out.badge = oneOf(body.badge, BADGES, 'badge');
  if (!partial || body.tradition !== undefined) out.tradition = oneOf(body.tradition, TRADITIONS, 'tradition');
  if (!partial || body.claim_type !== undefined) out.claim_type = oneOf(body.claim_type || 'clinical_effect', ['traditional_indication', 'clinical_effect', 'safety', 'mechanism', 'identity'], 'claim_type');
  if (body.rationale !== undefined) out.rationale = str(body.rationale, 600, 'rationale');
  if (body.condition !== undefined) out.condition = str(body.condition, 80, 'condition') || null;
  if (body.approach !== undefined) out.approach = str(body.approach, 80, 'approach') || null;
  return out;
}

route('POST', '/studio/topics/:slug/claims', (ctx, req, res, p, body) => {
  requireStudio(ctx);
  const t = studioTopic(ctx, p.slug); assertCanEdit(ctx, t); assertDraft(t);
  const c = claimInput(body, false);
  const db = getDb();
  const n = db.prepare('SELECT count(*) n FROM claims WHERE topic_id=?').get(t.id).n + 1;
  let id = `${t.workspace_id ? `ws${t.workspace_id}-` : ''}${t.slug}-c${n}`;
  while (db.prepare('SELECT 1 FROM claims WHERE id=?').get(id)) id += 'x';
  db.prepare(`INSERT INTO claims(id, topic_id, ord, tradition, condition_slug, approach, claim_type, statement, evidence_badge, badge_rationale, status, origin)
              VALUES(?,?,?,?,?,?,?,?,?,?,'draft','human')`).run(id, t.id, c.badge === 'safety_alert' ? 0 : n, c.tradition, c.condition ?? null, c.approach ?? null, c.claim_type, J.str(c.statement), c.badge, c.rationale ?? null);
  touch(t.id);
  audit(db, { user: ctx.user, workspaceId: ctx.workspace.id, action: 'claim.created', objectType: 'claim', objectId: id, detail: { badge: c.badge } });
  return { id };
});

function claimTopic(ctx, id) {
  const c = getDb().prepare('SELECT c.*, t.workspace_id, t.status topic_status, t.slug topic_slug, t.id tid FROM claims c JOIN topics t ON t.id=c.topic_id WHERE c.id=? AND (t.workspace_id IS NULL OR t.workspace_id=?)').get(id, ctx.workspace.id);
  if (!c) throw httpError(404, 'Claim not found');
  return c;
}

route('PUT', '/studio/claims/:id', (ctx, req, res, p, body) => {
  requireStudio(ctx);
  const c = claimTopic(ctx, p.id);
  assertCanEdit(ctx, { workspace_id: c.workspace_id }); assertDraft({ status: c.topic_status });
  const patch = claimInput(body, true);
  const db = getDb();
  db.prepare(`UPDATE claims SET statement=coalesce(?, statement), evidence_badge=coalesce(?, evidence_badge), tradition=coalesce(?, tradition),
              claim_type=coalesce(?, claim_type), badge_rationale=coalesce(?, badge_rationale), condition_slug=CASE WHEN ? THEN ? ELSE condition_slug END,
              approach=CASE WHEN ? THEN ? ELSE approach END, origin=CASE WHEN origin='ai_draft' THEN 'ai_draft_edited' ELSE origin END, updated_at=? WHERE id=?`)
    .run(patch.statement ? J.str(patch.statement) : null, patch.badge ?? null, patch.tradition ?? null, patch.claim_type ?? null, patch.rationale ?? null,
      patch.condition !== undefined ? 1 : 0, patch.condition ?? null, patch.approach !== undefined ? 1 : 0, patch.approach ?? null, now(), c.id);
  touch(c.tid);
  audit(db, { user: ctx.user, workspaceId: ctx.workspace.id, action: 'claim.edited', objectType: 'claim', objectId: c.id, detail: { before: { badge: c.evidence_badge, statement: J.parse(c.statement, {}).en }, after: { badge: patch.badge, statement: patch.statement?.en } } });
  return { ok: true };
});

route('DELETE', '/studio/claims/:id', (ctx, req, res, p) => {
  requireStudio(ctx);
  const c = claimTopic(ctx, p.id);
  assertCanEdit(ctx, { workspace_id: c.workspace_id }); assertDraft({ status: c.topic_status });
  getDb().prepare("UPDATE claims SET status='retired', updated_at=? WHERE id=?").run(now(), c.id);
  touch(c.tid);
  audit(getDb(), { user: ctx.user, workspaceId: ctx.workspace.id, action: 'claim.retired', objectType: 'claim', objectId: c.id });
  return { ok: true };
});

route('POST', '/studio/claims/:id/sources', (ctx, req, res, p, body) => {
  requireStudio(ctx);
  const c = claimTopic(ctx, p.id);
  assertCanEdit(ctx, { workspace_id: c.workspace_id }); assertDraft({ status: c.topic_status });
  const db = getDb();
  const sid = str(body.source_id, 80, 'source_id');
  if (!db.prepare('SELECT 1 FROM sources WHERE id=?').get(sid)) throw httpError(404, 'Source not in the register');
  const quote = str(body.quote, 500, 'quote') || null;
  try {
    db.prepare('INSERT INTO claim_sources(claim_id, source_id, locator, quote, supports) VALUES(?,?,?,?,?)')
      .run(c.id, sid, str(body.locator, 120, 'locator') || null, quote, oneOf(body.supports || 'supports', ['supports', 'contradicts', 'context'], 'supports'));
  } catch (e) {
    if (/LICENCE/.test(e.message)) throw httpError(422, 'This source does not allow copied text. Link it and write a summary instead.');
    if (/UNIQUE|PRIMARY/.test(e.message)) throw httpError(409, 'Source already linked');
    throw e;
  }
  db.prepare('UPDATE claims SET authenticity_tier=?, updated_at=? WHERE id=?').run(bestTier(db.prepare('SELECT s.tier FROM claim_sources cs JOIN sources s ON s.id=cs.source_id WHERE cs.claim_id=?').all(c.id)), now(), c.id);
  audit(db, { user: ctx.user, workspaceId: ctx.workspace.id, action: 'claim.source_linked', objectType: 'claim', objectId: c.id, detail: { source: sid } });
  return { ok: true };
});
route('DELETE', '/studio/claims/:id/sources/:sid', (ctx, req, res, p) => {
  requireStudio(ctx);
  const c = claimTopic(ctx, p.id);
  assertCanEdit(ctx, { workspace_id: c.workspace_id }); assertDraft({ status: c.topic_status });
  getDb().prepare('DELETE FROM claim_sources WHERE claim_id=? AND source_id=?').run(c.id, p.sid);
  audit(getDb(), { user: ctx.user, workspaceId: ctx.workspace.id, action: 'claim.source_unlinked', objectType: 'claim', objectId: c.id, detail: { source: p.sid } });
  return { ok: true };
});

route('GET', '/studio/topics/:slug/checks', (ctx, req, res, p) => { requireStudio(ctx); return checkTopic(studioTopic(ctx, p.slug).id); });
route('POST', '/studio/topics/:slug/submit', (ctx, req, res, p) => { requireStudio(ctx); const t = studioTopic(ctx, p.slug); assertCanEdit(ctx, t); submitForReview(t.id, ctx.user); return { ok: true }; });
route('POST', '/studio/topics/:slug/draft', (ctx, req, res, p, body) => { requireStudio(ctx); const t = studioTopic(ctx, p.slug); assertCanEdit(ctx, t); backToDraft(t.id, ctx.user, str(body.reason, 300, 'reason')); return { ok: true }; });
route('POST', '/studio/topics/:slug/publish', (ctx, req, res, p) => {
  requireStudio(ctx);
  const t = studioTopic(ctx, p.slug);
  assertCanEdit(ctx, t);
  try { return { ok: true, checks: publishTopic(t.id, ctx.user) }; } catch (e) {
    if (e.problems) throw httpError(422, e.message, { problems: e.problems });
    if (/HARD_RULE|LICENCE/.test(e.message)) throw httpError(422, e.message);
    throw e;
  }
});

route('POST', '/studio/reviews', (ctx, req, res, p, body) => {
  requireStudio(ctx);
  const type = oneOf(body.object_type, ['claim', 'topic', 'translation'], 'object_type');
  const id = str(String(body.object_id ?? ''), 120, 'object_id');
  if (type === 'claim') claimTopic(ctx, id);
  if (type === 'topic') studioTopic(ctx, id);
  let objectId = type === 'topic' ? String(studioTopic(ctx, id).id) : id;
  if (type === 'translation') {
    // Accept "topic:<slug>:<lang>" and store it against the topic's numeric id, as the translations table does.
    const [kind, ref, lang] = id.split(':');
    if (kind !== 'topic' || !['hi', 'en'].includes(lang)) throw httpError(400, 'translation id must be topic:<slug>:<lang>');
    objectId = `topic:${studioTopic(ctx, ref).id}:${lang}`;
  }
  return recordReview({ objectType: type, objectId, decision: body.decision, notes: str(body.notes, 1000, 'notes'), role: body.role }, ctx.user);
});

route('GET', '/studio/review-queue', (ctx) => {
  requireStudio(ctx);
  const db = getDb();
  const roles = reviewRolesFor(ctx.user);
  const needs = { evidence_reviewer: ['strong', 'moderate', 'limited', 'not_supported'], safety: ['safety_alert'], tradition_expert: ['traditional_use'] };
  const topics = db.prepare(`SELECT * FROM topics WHERE status='in_review' AND (workspace_id IS NULL OR workspace_id=?)`).all(ctx.workspace.id);
  return topics.map((t) => {
    const claims = db.prepare("SELECT id, evidence_badge, statement FROM claims WHERE topic_id=? AND status<>'retired'").all(t.id);
    const pending = claims.filter((c) => roles.some((r) => (needs[r] || []).includes(c.evidence_badge) && latestDecisions(db, 'claim', c.id)[r]?.decision !== 'approve'))
      .map((c) => ({ id: c.id, badge: c.evidence_badge, statement: J.parse(c.statement, {}).en }));
    return { slug: t.slug, title: J.parse(t.i18n, {}).en?.title, private: t.workspace_id != null, pending, checks_ok: checkTopic(t.id).ok };
  });
});

route('GET', '/studio/sources', (ctx, req, res, p, body, url) => {
  requireStudio(ctx);
  const q = (url.searchParams.get('q') || '').toLowerCase();
  const rows = getDb().prepare(`SELECT s.*, (SELECT count(*) FROM claim_sources cs WHERE cs.source_id = s.id) uses FROM sources s ORDER BY s.tier, s.id`).all();
  return rows.filter((r) => !q || `${r.id} ${r.citation} ${r.verified_title || ''}`.toLowerCase().includes(q)).slice(0, 300).map((r) => ({ ...r, commercial_ok: !!r.commercial_ok }));
});
route('POST', '/studio/sources', (ctx, req, res, p, body) => {
  requireStudio(ctx);
  if (!canEditCore(ctx)) throw httpError(403, 'Only MediWish editors manage the source register');
  const id = str(body.id, 80, 'id');
  if (!/^[a-z0-9][a-z0-9-]{2,79}$/.test(id)) throw httpError(400, 'id: lowercase letters, digits and hyphens');
  if (body.tier === 'X') throw httpError(422, 'Excluded sources (marketing, testimonials) are never stored.');
  const tier = oneOf(body.tier, ['A', 'B', 'C', 'D'], 'tier');
  if (tier === 'D' && !body.consent_record_id) throw httpError(422, 'Tier D (living tradition) needs a documented consent record.');
  const db = getDb();
  if (db.prepare('SELECT 1 FROM sources WHERE id=?').get(id)) throw httpError(409, 'Source id already exists');
  db.prepare(`INSERT INTO sources(id, tier, type, citation, doi, pmid, url, edition, licence, reuse_allowed, commercial_ok, consent_record_id)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, tier, oneOf(body.type, ['systematic_review', 'guideline', 'rct', 'observational', 'lab', 'pharmacopoeia', 'classical_text', 'textbook', 'fact_sheet', 'regulator_notice', 'oral'], 'type'),
    str(body.citation, 600, 'citation') || id, str(body.doi, 100, 'doi') || null, str(body.pmid, 20, 'pmid') || null, str(body.url, 400, 'url') || null, str(body.edition, 120, 'edition') || null,
    str(body.licence, 120, 'licence') || 'unknown', oneOf(body.reuse_allowed || 'link_and_summary', ['none', 'link_and_summary', 'quote_short', 'full'], 'reuse_allowed'), body.commercial_ok ? 1 : 0, str(body.consent_record_id, 80, 'consent') || null);
  audit(db, { user: ctx.user, workspaceId: ctx.workspace.id, action: 'source.created', objectType: 'source', objectId: id });
  return { id };
});
route('PUT', '/studio/sources/:id', (ctx, req, res, p, body) => {
  requireStudio(ctx);
  if (!canEditCore(ctx)) throw httpError(403, 'Only MediWish editors manage the source register');
  const db = getDb();
  const s = db.prepare('SELECT * FROM sources WHERE id=?').get(p.id);
  if (!s) throw httpError(404, 'Source not found');
  db.prepare('UPDATE sources SET licence=?, reuse_allowed=?, commercial_ok=? WHERE id=?')
    .run(str(body.licence ?? s.licence, 120, 'licence'), oneOf(body.reuse_allowed ?? s.reuse_allowed, ['none', 'link_and_summary', 'quote_short', 'full'], 'reuse_allowed'), body.commercial_ok === undefined ? s.commercial_ok : (body.commercial_ok ? 1 : 0), p.id);
  audit(db, { user: ctx.user, workspaceId: ctx.workspace.id, action: 'source.licence_updated', objectType: 'source', objectId: p.id, detail: body });
  return { ok: true };
});

route('GET', '/studio/pipeline', (ctx) => { requireStudio(ctx); return getDb().prepare('SELECT * FROM pipeline_jobs ORDER BY at DESC LIMIT 100').all().map((r) => ({ ...r, detail: J.parse(r.detail, r.detail) })); });
route('GET', '/studio/issues', (ctx) => { requireStudio(ctx); return getDb().prepare("SELECT * FROM issue_reports WHERE workspace_id=? OR ? ORDER BY status='open' DESC, at DESC LIMIT 200").all(ctx.workspace.id, canEditCore(ctx) ? 1 : 0).map((r) => ({ ...r })); });
route('POST', '/studio/issues/:id/close', (ctx, req, res, p) => { requireStudio(ctx); getDb().prepare("UPDATE issue_reports SET status='closed' WHERE id=?").run(Number(p.id)); return { ok: true }; });
route('GET', '/studio/names', (ctx, req, res, p, body, url) => {
  requireStudio(ctx);
  const t = studioTopic(ctx, url.searchParams.get('topic') || '');
  return getDb().prepare('SELECT id, name, language, script, tradition, name_type, match_key FROM entity_names WHERE entity_id=?').all(t.entity_id).map((r) => ({ ...r }));
});
route('POST', '/studio/names', (ctx, req, res, p, body) => {
  requireStudio(ctx);
  const t = studioTopic(ctx, str(body.topic, 80, 'topic')); assertCanEdit(ctx, t);
  const name = str(body.name, 120, 'name'); if (!name) throw httpError(400, 'Name is required');
  const type = oneOf(body.name_type || 'common', ['common', 'scientific', 'classical', 'pinyin', 'transliteration', 'brand_excluded'], 'name_type');
  getDb().prepare('INSERT INTO entity_names(entity_id, name, normalized, match_key, language, script, tradition, name_type) VALUES(?,?,?,?,?,?,?,?)')
    .run(t.entity_id, name, normalize(name), matchKey(name), str(body.language, 10, 'language') || null, str(body.script, 10, 'script') || null, body.tradition && TRADITIONS.includes(body.tradition) ? body.tradition : null, type);
  touch(t.id);
  audit(getDb(), { user: ctx.user, workspaceId: ctx.workspace.id, action: 'name.added', objectType: 'topic', objectId: t.slug, detail: { name, type } });
  return { ok: true };
});

// ---- platform console (presenter) ----------------------------------------------------------------------

import * as seedModule from './seed.js';

function requirePlatform(ctx) { if (!ctx.platformSession) throw httpError(401, 'Presenter sign-in required', { code: 'platform_signin' }); return ctx.platformSession.user; }

route('POST', '/platform/login', (ctx, req, res, p, body) => { platformSignIn(res, str(body.passcode, 200, 'passcode')); return { ok: true }; });
route('POST', '/platform/logout', (ctx, req, res) => { destroySession(req, res); return { ok: true }; });
route('GET', '/platform/workspaces', (ctx) => {
  requirePlatform(ctx);
  const db = getDb();
  return listWorkspaces().map((w) => ({
    ...publicWorkspace(w), status: w.is_expired ? 'expired' : w.status, raw_status: w.status, created_at: w.created_at, reset_nightly: !!w.reset_nightly, urls: workspaceUrls(w.slug),
    members: db.prepare('SELECT count(*) n FROM memberships WHERE workspace_id=?').get(w.id).n,
    events_7d: db.prepare('SELECT count(*) n FROM analytics_events WHERE workspace_id=? AND at>=?').get(w.id, new Date(Date.now() - 7 * 864e5).toISOString()).n,
  }));
});
route('POST', '/platform/workspaces', (ctx, req, res, p, body) => {
  const user = requirePlatform(ctx);
  const r = createWorkspace({
    slug: body.slug, name: body.name, archetype: body.archetype, primary_color: body.primary_color, accent_color: body.accent_color,
    traditions: body.traditions, languages: body.languages, default_language: body.default_language, region: body.region,
    expires_at: body.expires_at || undefined, expires_in_days: body.expires_in_days, draft_preview: body.draft_preview, welcome_message: body.welcome_message,
  }, user);
  if (body.logo_base64) {
    const buf = Buffer.from(String(body.logo_base64).replace(/^data:[^,]+,/, ''), 'base64');
    const ext = sniffImage(buf);
    if (ext && buf.length <= 1024 * 1024) {
      const dir = path.join(config.uploadsDir, body.slug); fs.mkdirSync(dir, { recursive: true });
      const name = `logo-${Date.now()}.${ext}`; fs.writeFileSync(path.join(dir, name), buf);
      getDb().prepare('UPDATE workspaces SET logo_url=? WHERE slug=?').run(`/uploads/${body.slug}/${name}`, body.slug);
    }
  }
  return { slug: body.slug, admin_code: r.adminCode, urls: r.urls };
});
route('PUT', '/platform/workspaces/:slug', (ctx, req, res, p, body) => {
  const user = requirePlatform(ctx);
  const w = getWorkspace(p.slug); if (!w) throw httpError(404, 'Workspace not found');
  const db = getDb();
  if (body.status) db.prepare('UPDATE workspaces SET status=? WHERE id=?').run(oneOf(body.status, ['active', 'paused', 'expired', 'archived'], 'status'), w.id);
  if (body.extend_days) {
    const base = Math.max(Date.now(), Date.parse(w.expires_at || 0));
    db.prepare("UPDATE workspaces SET expires_at=?, status=CASE WHEN status='expired' THEN 'active' ELSE status END WHERE id=?")
      .run(new Date(base + Math.min(365, Number(body.extend_days)) * 864e5).toISOString(), w.id);
  }
  if (body.expires_at) db.prepare('UPDATE workspaces SET expires_at=? WHERE id=?').run(new Date(body.expires_at).toISOString(), w.id);
  audit(db, { user, workspaceId: w.id, action: 'workspace.platform_updated', objectType: 'workspace', objectId: w.slug, detail: body });
  return { ok: true };
});
route('POST', '/platform/workspaces/:slug/reset', (ctx, req, res, p) => { const user = requirePlatform(ctx); resetWorkspace(p.slug, user); return { ok: true }; });
route('POST', '/platform/reseed', (ctx) => { requirePlatform(ctx); const r = seedCore({ force: true, log: () => {} }); return { topics: r.topics, published: r.published, blocked: r.blocked, warnings: r.warnings.length }; });
route('GET', '/platform/health', () => {
  const db = getDb();
  return { ok: true, topics: db.prepare('SELECT count(*) n FROM topics').get().n, published: db.prepare("SELECT count(*) n FROM topics WHERE status='published'").get().n,
    workspaces: db.prepare('SELECT count(*) n FROM workspaces').get().n, time: now() };
});
