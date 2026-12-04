// Multi-client workspaces (build plan C1, C13, section 8): create, reset, expire, purge.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, TRADITIONS, config } from './config.js';
import { getDb, J, tx, audit, now } from './db.js';
import { insertPath, insertTopic } from './seed.js';
import { submitForReview, publishTopic } from './publish.js';

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const REGIONS = ['IN', 'US', 'CA', 'GB', 'EU', 'AU', 'AE', 'SG', 'CN', 'JP'];

export function hashCode(code) {
  return crypto.createHash('sha256').update(`mediwish:${code}`).digest('hex');
}

export function verifyCode(code, hash) {
  if (!code || !hash) return false;
  const a = Buffer.from(hashCode(code)); const b = Buffer.from(hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function validateWorkspaceInput(o, { partial = false } = {}) {
  const errors = [];
  if (!partial || o.slug !== undefined) if (!SLUG_RE.test(o.slug || '')) errors.push('slug: 3-40 lowercase letters, digits or hyphens');
  if (!partial || o.name !== undefined) if (!o.name || String(o.name).length > 80) errors.push('name: required, max 80 characters');
  for (const k of ['primary_color', 'accent_color']) if (o[k] !== undefined && !COLOR_RE.test(o[k])) errors.push(`${k}: use #RRGGBB`);
  if (o.traditions !== undefined && o.traditions !== 'all') {
    if (!Array.isArray(o.traditions) || !o.traditions.length || o.traditions.some((t) => !TRADITIONS.includes(t))) errors.push(`traditions: "all" or a list of ${TRADITIONS.join(', ')}`);
  }
  if (o.languages !== undefined && (!Array.isArray(o.languages) || !o.languages.length || o.languages.some((l) => !['en', 'hi'].includes(l)))) errors.push('languages: en and/or hi');
  if (o.region !== undefined && !REGIONS.includes(o.region)) errors.push(`region: one of ${REGIONS.join(', ')}`);
  if (o.expires_at !== undefined && o.expires_at && Number.isNaN(Date.parse(o.expires_at))) errors.push('expires_at: use YYYY-MM-DD');
  return errors;
}

function expiresFrom(o) {
  if (o.expires_at) return new Date(`${o.expires_at.length === 10 ? `${o.expires_at}T23:59:59Z` : o.expires_at}`).toISOString();
  const days = Number(o.expires_in_days ?? 90);
  return new Date(Date.now() + days * 864e5).toISOString();
}

export function copyLogo(slug, file) {
  if (!file) return null;
  const buf = fs.readFileSync(file);
  const ext = sniffImage(buf);
  if (!ext) throw new Error('Logo must be a PNG, JPEG or WebP image');
  if (buf.length > 1024 * 1024) throw new Error('Logo must be under 1 MB');
  const dir = path.join(config.uploadsDir, slug);
  fs.mkdirSync(dir, { recursive: true });
  const name = `logo-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(dir, name), buf);
  return `/uploads/${slug}/${name}`;
}

export function sniffImage(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

function publishPrivateTopics(db, wsId) {
  for (const t of db.prepare("SELECT id FROM topics WHERE workspace_id = ? AND status = 'draft'").all(wsId)) {
    try { submitForReview(t.id, null, db); publishTopic(t.id, null, db); } catch { /* stays in review */ }
  }
}

function applyPrivateContent(db, wsId, snapshot) {
  const sourceIds = new Set(db.prepare('SELECT id FROM sources').all().map((r) => r.id));
  for (const p of snapshot.private_paths || []) insertPath(db, p, wsId);
  for (const t of snapshot.private_topics || []) insertTopic(db, { ...t, status: 'draft' }, { workspaceId: wsId, sourceIds });
  publishPrivateTopics(db, wsId);
}

/**
 * Create a client workspace. Returns { workspace, adminCode, urls }.
 * o: { slug, name, archetype, primary_color, accent_color, traditions ('all'|[]), languages, default_language,
 *      region, expires_at | expires_in_days, draft_preview, admin_code, welcome_message, logo_file, private_paths, private_topics }
 */
export function createWorkspace(o, user = null) {
  const db = getDb();
  const errors = validateWorkspaceInput(o);
  if (errors.length) throw Object.assign(new Error(errors.join('; ')), { status: 400 });
  if (db.prepare('SELECT 1 FROM workspaces WHERE slug=?').get(o.slug)) throw Object.assign(new Error(`Workspace ${o.slug} already exists`), { status: 409 });
  const adminCode = o.admin_code || `${o.slug}-${crypto.randomBytes(3).toString('hex')}`;
  const traditions = o.traditions === 'all' || !o.traditions ? TRADITIONS : o.traditions;
  const languages = o.languages || ['en', 'hi'];
  const logo = o.logo_url || (o.logo_file ? copyLogo(o.slug, o.logo_file) : null);
  const settings = {
    name: o.name, archetype: o.archetype || 'client', logo_url: logo,
    primary_color: o.primary_color || '#0F766E', accent_color: o.accent_color || '#F5B54A',
    enabled_traditions: traditions, languages, default_language: languages.includes(o.default_language) ? o.default_language : languages[0],
    region: o.region || 'IN', draft_preview: o.draft_preview === false ? 0 : 1, reset_nightly: o.reset_nightly === false ? 0 : 1,
    guided_demo: o.guided_demo === false ? 0 : 1, welcome_message: o.welcome_message || null,
  };
  const snapshot = { settings, private_paths: o.private_paths || [], private_topics: o.private_topics || [] };
  let wsId;
  tx(db, () => {
    const r = db.prepare(`INSERT INTO workspaces(slug, name, archetype, logo_url, primary_color, accent_color, enabled_traditions, languages,
            default_language, region, expires_at, draft_preview, reset_nightly, guided_demo, welcome_message, admin_code_hash, seed_snapshot)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(o.slug, settings.name, settings.archetype, settings.logo_url, settings.primary_color, settings.accent_color, J.str(traditions),
        J.str(languages), settings.default_language, settings.region, expiresFrom(o), settings.draft_preview, settings.reset_nightly,
        settings.guided_demo, settings.welcome_message, hashCode(adminCode), J.str(snapshot));
    wsId = Number(r.lastInsertRowid);
    applyPrivateContent(db, wsId, snapshot);
    audit(db, { user, workspaceId: wsId, action: 'workspace.created', objectType: 'workspace', objectId: o.slug });
  });
  return { workspace: getWorkspace(o.slug), adminCode, urls: workspaceUrls(o.slug) };
}

export function workspaceUrls(slug) {
  const base = config.publicUrl || `http://localhost:${config.port}`;
  const u = new URL(base);
  return {
    path: `/w/${slug}/`,
    full: `${base.replace(/\/$/, '')}/w/${slug}/`,
    subdomain: `${u.protocol}//${slug}.${config.baseDomain}${u.port ? `:${u.port}` : ''}/`,
  };
}

export function getWorkspace(slug) {
  const w = getDb().prepare('SELECT * FROM workspaces WHERE slug = ?').get(slug);
  return w ? decorate(w) : null;
}

export function getWorkspaceById(id) {
  const w = getDb().prepare('SELECT * FROM workspaces WHERE id = ?').get(id);
  return w ? decorate(w) : null;
}

function decorate(w) {
  const out = { ...w, enabled_traditions: J.parse(w.enabled_traditions, []), languages: J.parse(w.languages, ['en']) };
  out.is_expired = w.status === 'expired' || w.status === 'archived' || (w.expires_at && Date.parse(w.expires_at) < Date.now());
  delete out.admin_code_hash;
  delete out.seed_snapshot;
  return out;
}

export function publicWorkspace(w) {
  if (!w) return null;
  return {
    slug: w.slug, name: w.name, archetype: w.archetype, logo_url: w.logo_url, primary_color: w.primary_color, accent_color: w.accent_color,
    enabled_traditions: w.enabled_traditions, languages: w.languages, default_language: w.default_language, region: w.region,
    draft_preview: !!w.draft_preview, guided_demo: !!w.guided_demo, welcome_message: w.welcome_message,
    status: w.is_expired ? 'expired' : w.status, expires_at: w.expires_at,
  };
}

export function listWorkspaces() {
  return getDb().prepare('SELECT * FROM workspaces ORDER BY created_at').all().map(decorate);
}

const USER_DATA_TABLES = ['progress', 'library_items', 'notes', 'flashcards', 'user_prefs'];

/** Restore a workspace to its seed state. Keeps analytics, feedback and the audit log (C13). */
export function resetWorkspace(slug, user = null) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM workspaces WHERE slug=?').get(slug);
  if (!row) throw Object.assign(new Error('Workspace not found'), { status: 404 });
  const snap = J.parse(row.seed_snapshot, { settings: {} });
  const s = snap.settings || {};
  tx(db, () => {
    for (const t of USER_DATA_TABLES) db.prepare(`DELETE FROM ${t} WHERE workspace_id = ?`).run(row.id);
    db.prepare('DELETE FROM learning_paths WHERE workspace_id = ?').run(row.id);
    const topicIds = db.prepare('SELECT id, entity_id FROM topics WHERE workspace_id = ?').all(row.id);
    db.prepare('DELETE FROM topics WHERE workspace_id = ?').run(row.id);
    for (const t of topicIds) db.prepare('DELETE FROM entities WHERE id = ?').run(t.entity_id);
    if (s.name) {
      db.prepare(`UPDATE workspaces SET name=?, logo_url=?, primary_color=?, accent_color=?, enabled_traditions=?, languages=?, default_language=?,
                  region=?, draft_preview=?, guided_demo=?, welcome_message=? WHERE id=?`)
        .run(s.name, s.logo_url ?? null, s.primary_color, s.accent_color, J.str(s.enabled_traditions), J.str(s.languages), s.default_language,
          s.region, s.draft_preview, s.guided_demo ?? 1, s.welcome_message ?? null, row.id);
    }
    applyPrivateContent(db, row.id, snap);
    audit(db, { user, workspaceId: row.id, action: 'workspace.reset', objectType: 'workspace', objectId: slug });
  });
  return getWorkspace(slug);
}

/** Data deletion on expiry (C14 privacy): remove learner data and accounts, anonymise analytics. */
export function purgeExpiredData() {
  const db = getDb();
  const graceMs = config.expiredDataGraceDays * 864e5;
  const rows = db.prepare('SELECT * FROM workspaces WHERE data_purged_at IS NULL AND expires_at IS NOT NULL').all()
    .filter((w) => Date.parse(w.expires_at) + graceMs < Date.now());
  for (const w of rows) {
    tx(db, () => {
      for (const t of USER_DATA_TABLES) db.prepare(`DELETE FROM ${t} WHERE workspace_id = ?`).run(w.id);
      db.prepare('DELETE FROM sessions WHERE workspace_id = ?').run(w.id);
      db.prepare('DELETE FROM invites WHERE workspace_id = ?').run(w.id);
      db.prepare('UPDATE analytics_events SET user_id = NULL WHERE workspace_id = ?').run(w.id);
      db.prepare('UPDATE feedback SET user_id = NULL, user_agent = NULL WHERE workspace_id = ?').run(w.id);
      db.prepare('DELETE FROM users WHERE home_workspace_id = ? AND platform_role IS NULL').run(w.id);
      db.prepare("UPDATE workspaces SET status='archived', data_purged_at=? WHERE id=?").run(now(), w.id);
      audit(db, { workspaceId: w.id, action: 'workspace.data_purged', objectType: 'workspace', objectId: w.slug });
    });
  }
  return rows.map((w) => w.slug);
}

/** Create the demo client workspaces from content/workspaces.json on first run. */
export function seedWorkspaces({ log = console.log } = {}) {
  const db = getDb();
  if (db.prepare('SELECT count(*) n FROM workspaces').get().n > 0) return [];
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'workspaces.json'), 'utf8'));
  const out = [];
  for (const w of list) {
    const logo = path.join(ROOT, 'content', 'logos', `${w.slug}.png`);
    const res = createWorkspace({ ...w, logo_url: fs.existsSync(path.join(ROOT, 'public', 'logos', `${w.slug}.svg`)) ? `/logos/${w.slug}.svg` : null, logo_file: fs.existsSync(logo) ? logo : null });
    out.push({ slug: w.slug, name: w.name, adminCode: res.adminCode, urls: res.urls });
  }
  log(`Demo workspaces: ${out.map((w) => w.slug).join(', ')}`);
  return out;
}

export function nightlyMaintenance({ log = console.log } = {}) {
  const db = getDb();
  const reset = [];
  for (const w of db.prepare("SELECT slug FROM workspaces WHERE reset_nightly = 1 AND status = 'active'").all()) {
    resetWorkspace(w.slug);
    reset.push(w.slug);
  }
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
  const purged = purgeExpiredData();
  log(`[maintenance] reset: ${reset.join(', ') || 'none'}; purged expired: ${purged.join(', ') || 'none'}`);
  return { reset, purged };
}
