// Sessions, persona sign-in, invites and role guards (build plan C1).
import crypto from 'node:crypto';
import { config, PERSONAS, STAFF_PERSONAS } from './config.js';
import { getDb, audit, now } from './db.js';
import { getWorkspace, getWorkspaceById, verifyCode } from './workspaces.js';
import { staffUser } from './seed.js';

const COOKIE = 'mw_session';

function sign(value) {
  const mac = crypto.createHmac('sha256', config.sessionSecret).update(value).digest('base64url');
  return `${value}.${mac}`;
}
function unsign(signed) {
  if (!signed) return null;
  const i = signed.lastIndexOf('.');
  if (i < 0) return null;
  const value = signed.slice(0, i);
  const expected = Buffer.from(sign(value));
  const given = Buffer.from(signed);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? value : null;
}

export function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookieHeader(name, value, maxAgeSec) {
  const attrs = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (config.secureCookies) attrs.push('Secure');
  return attrs.join('; ');
}

export function createSession(res, userId, workspaceId) {
  const db = getDb();
  const id = crypto.randomBytes(24).toString('base64url');
  const expires = new Date(Date.now() + config.sessionDays * 864e5).toISOString();
  db.prepare('INSERT INTO sessions(id, user_id, workspace_id, expires_at) VALUES(?,?,?,?)').run(id, userId, workspaceId, expires);
  res.setHeader('Set-Cookie', cookieHeader(COOKIE, sign(id), config.sessionDays * 86400));
  return id;
}

export function destroySession(req, res) {
  const id = unsign(parseCookies(req)[COOKIE]);
  if (id) getDb().prepare('DELETE FROM sessions WHERE id = ?').run(id);
  res.setHeader('Set-Cookie', cookieHeader(COOKIE, '', 0));
}

/** Load the session (if any) for this request. */
export function loadSession(req) {
  const id = unsign(parseCookies(req)[COOKIE]);
  if (!id) return null;
  const db = getDb();
  const s = db.prepare('SELECT * FROM sessions WHERE id = ? AND expires_at > ?').get(id, now());
  if (!s) return null;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id);
  if (!user) return null;
  return { id: s.id, user, workspaceId: s.workspace_id };
}

/** Resolve the workspace from the subdomain ({client}.BASE_DOMAIN) or the /w/{client} path or ?ws=. */
export function resolveWorkspaceSlug(req, url) {
  const host = (req.headers.host || '').split(':')[0].toLowerCase();
  const base = config.baseDomain.toLowerCase();
  if (host.endsWith(`.${base}`)) {
    const sub = host.slice(0, -(base.length + 1));
    if (sub && !sub.includes('.')) return sub;
  }
  const m = /^\/w\/([a-z0-9-]+)/.exec(url.pathname);
  if (m) return m[1];
  const h = req.headers['x-workspace'];
  if (typeof h === 'string' && /^[a-z0-9-]+$/.test(h)) return h;
  return url.searchParams.get('ws');
}

export function membership(userId, workspaceId) {
  return getDb().prepare('SELECT role FROM memberships WHERE user_id = ? AND workspace_id = ?').get(userId, workspaceId)?.role || null;
}

/**
 * Build the request context: workspace (from URL/host), user and role in that workspace.
 * A session only counts for the workspace it was created in (no cross-workspace reuse).
 */
export function buildContext(req, url) {
  const slug = resolveWorkspaceSlug(req, url);
  const workspace = slug ? getWorkspace(slug) : null;
  const session = loadSession(req);
  let user = null; let role = null;
  if (session && workspace && session.workspaceId === workspace.id) {
    user = session.user;
    role = membership(user.id, workspace.id);
    if (!role && user.platform_role) role = user.platform_role === 'platform_admin' ? 'workspace_admin' : 'viewer';
  }
  const platformSession = session && session.user.platform_role === 'platform_admin' ? session : null;
  return { workspace, user, role, session, platformSession, slug };
}

// ---- guards -------------------------------------------------------------------------------

export function httpError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

export function requireWorkspace(ctx) {
  if (!ctx.workspace) throw httpError(404, 'Workspace not found');
  if (ctx.workspace.is_expired) throw httpError(410, 'This demo workspace has ended', { code: 'workspace_expired' });
  if (ctx.workspace.status === 'paused') throw httpError(423, 'This demo workspace is paused', { code: 'workspace_paused' });
  return ctx.workspace;
}

export function requireUser(ctx) {
  requireWorkspace(ctx);
  if (!ctx.user) throw httpError(401, 'Please sign in', { code: 'signin_required' });
  return ctx.user;
}

export function requireRole(ctx, roles) {
  requireUser(ctx);
  if (!roles.includes(ctx.role)) throw httpError(403, 'You do not have permission for this action');
}

export const isWorkspaceAdmin = (ctx) => ctx.role === 'workspace_admin' || ctx.user?.platform_role === 'platform_admin';
export const canEditCore = (ctx) => ['platform_admin', 'editor'].includes(ctx.user?.platform_role);
export const canEditPrivate = (ctx) => canEditCore(ctx) || ['workspace_admin', 'editor'].includes(ctx.role);
export const isStaff = (ctx) => !!ctx.user?.platform_role;

// ---- sign-in flows --------------------------------------------------------------------------

/** Learner persona sign-in (Curious learner, Student, Practitioner, Researcher). */
export function personaSignIn(ctx, res, personaKey) {
  const ws = requireWorkspace(ctx);
  const p = PERSONAS[personaKey];
  if (!p) throw httpError(400, 'Unknown persona');
  const db = getDb();
  let user = db.prepare('SELECT * FROM users WHERE home_workspace_id = ? AND persona = ?').get(ws.id, personaKey);
  if (!user) {
    const r = db.prepare('INSERT INTO users(display_name, persona, home_workspace_id) VALUES(?,?,?)').run(p.display_name, personaKey, ws.id);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
    db.prepare('INSERT INTO memberships(user_id, workspace_id, role) VALUES(?,?,?)').run(user.id, ws.id, p.role);
    db.prepare('INSERT OR IGNORE INTO user_prefs(user_id, workspace_id, prefs) VALUES(?,?,?)')
      .run(user.id, ws.id, JSON.stringify({ depth: p.depth }));
  }
  createSession(res, user.id, ws.id);
  return user;
}

/** Client admin sign-in with the workspace admin code. */
export function adminSignIn(ctx, res, code) {
  const ws = requireWorkspace(ctx);
  const db = getDb();
  const row = db.prepare('SELECT admin_code_hash FROM workspaces WHERE id = ?').get(ws.id);
  if (!verifyCode(String(code || ''), row.admin_code_hash)) throw httpError(401, 'Wrong admin code');
  let user = db.prepare("SELECT * FROM users WHERE home_workspace_id = ? AND persona = 'client_admin'").get(ws.id);
  if (!user) {
    const r = db.prepare("INSERT INTO users(display_name, persona, home_workspace_id) VALUES(?, 'client_admin', ?)").run(`${ws.name} admin`, ws.id);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
    db.prepare("INSERT INTO memberships(user_id, workspace_id, role) VALUES(?,?,'workspace_admin')").run(user.id, ws.id);
  }
  createSession(res, user.id, ws.id);
  audit(db, { user, workspaceId: ws.id, action: 'auth.admin_signin' });
  return user;
}

/** MediWish staff sign-in (editors, reviewers, platform admin) with the platform passcode. */
export function staffSignIn(ctx, res, key, passcode) {
  const ws = requireWorkspace(ctx);
  if (!STAFF_PERSONAS[key]) throw httpError(400, 'Unknown staff persona');
  const a = Buffer.from(String(passcode || '')); const b = Buffer.from(config.platformPasscode);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw httpError(401, 'Wrong presenter passcode');
  const db = getDb();
  const user = staffUser(db, key);
  createSession(res, user.id, ws.id);
  audit(db, { user, workspaceId: ws.id, action: 'auth.staff_signin' });
  return user;
}

/** Platform console sign-in (presenter): a platform_admin session bound to the first workspace. */
export function platformSignIn(res, passcode) {
  const a = Buffer.from(String(passcode || '')); const b = Buffer.from(config.platformPasscode);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw httpError(401, 'Wrong presenter passcode');
  const db = getDb();
  const user = staffUser(db, 'platform_admin');
  const ws = db.prepare('SELECT id FROM workspaces ORDER BY id LIMIT 1').get();
  if (!ws) throw httpError(500, 'No workspace exists yet');
  createSession(res, user.id, ws.id);
  return user;
}

// ---- invites ------------------------------------------------------------------------------------

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

export function createInvite(ctx, { role = 'learner', label = '', days = 30, max_uses = 25 }) {
  if (!['workspace_admin', 'editor', 'learner', 'viewer'].includes(role)) throw httpError(400, 'Invalid role');
  const d = Math.min(Math.max(Number(days) || 30, 1), 90);
  const token = crypto.randomBytes(18).toString('base64url');
  const expires = new Date(Date.now() + d * 864e5).toISOString();
  getDb().prepare('INSERT INTO invites(token_hash, workspace_id, role, label, expires_at, max_uses, created_by) VALUES(?,?,?,?,?,?,?)')
    .run(hashToken(token), ctx.workspace.id, role, String(label).slice(0, 80), expires, Math.min(Math.max(Number(max_uses) || 25, 1), 500), ctx.user.id);
  audit(getDb(), { user: ctx.user, workspaceId: ctx.workspace.id, action: 'invite.created', detail: { role, label, days: d } });
  return { token, expires_at: expires, role };
}

export function inviteInfo(token) {
  const inv = getDb().prepare('SELECT * FROM invites WHERE token_hash = ?').get(hashToken(String(token)));
  if (!inv) return null;
  const ws = getWorkspaceById(inv.workspace_id);
  const valid = !inv.revoked && inv.uses < inv.max_uses && Date.parse(inv.expires_at) > Date.now() && !ws.is_expired;
  return { inv, ws, valid };
}

export function acceptInvite(res, token, displayName, email) {
  const info = inviteInfo(token);
  if (!info || !info.valid) throw httpError(410, 'This invite link has expired or is no longer valid');
  const name = String(displayName || '').trim().slice(0, 60);
  if (!name) throw httpError(400, 'Please enter your name');
  const mail = email ? String(email).trim().slice(0, 120) : null;
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw httpError(400, 'Please enter a valid email address or leave it empty');
  const db = getDb();
  const r = db.prepare('INSERT INTO users(display_name, email, home_workspace_id) VALUES(?,?,?)').run(name, mail, info.ws.id);
  const userId = Number(r.lastInsertRowid);
  db.prepare('INSERT INTO memberships(user_id, workspace_id, role) VALUES(?,?,?)').run(userId, info.ws.id, info.inv.role);
  db.prepare('UPDATE invites SET uses = uses + 1 WHERE token_hash = ?').run(info.inv.token_hash);
  createSession(res, userId, info.ws.id);
  audit(db, { user: { id: userId, display_name: name }, workspaceId: info.ws.id, action: 'invite.accepted', detail: { role: info.inv.role } });
  return { workspace: info.ws.slug };
}
