// MediWish sandbox server. Zero runtime dependencies: Node.js 22+ only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { config, ROOT } from './config.js';
import { getDb } from './db.js';
import { buildContext } from './auth.js';
import { matchRoute } from './api.js';
import { seedCore } from './seed.js';
import { seedWorkspaces, nightlyMaintenance, listWorkspaces, workspaceUrls } from './workspaces.js';

const PUBLIC = path.join(ROOT, 'public');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};

// ---- rate limiting (token bucket per client IP) ---------------------------------------------------
const buckets = new Map();
// Two buckets per client IP: all API calls, and the much smaller sign-in/feedback bucket (brute-force protection).
// Static files are not limited, so a classroom sharing one Wi-Fi address is not throttled by page loads.
function rateLimited(req, kind = 'api') {
  const ip = req.socket.remoteAddress || 'unknown';
  const t = Date.now();
  const cap = kind === 'auth' ? 60 : config.rateLimitPerMinute;
  const key = `${kind}:${ip}`;
  const b = buckets.get(key) || { tokens: cap, at: t };
  b.tokens = Math.min(cap, b.tokens + ((t - b.at) / 60000) * cap);
  b.at = t;
  b.tokens -= 1;
  buckets.set(key, b);
  if (buckets.size > 5000) for (const [k, v] of buckets) if (t - v.at > 600000) buckets.delete(k);
  return b.tokens < 0;
}

function send(req, res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const headers = { ...SECURITY_HEADERS, 'Content-Type': type, ...extra };
  if (buf.length > 1024 && /gzip/.test(req.headers['accept-encoding'] || '') && /json|javascript|css|html|svg|csv|text/.test(type)) {
    buf = zlib.gzipSync(buf);
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
  }
  headers['Content-Length'] = buf.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : buf);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Request body too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, url) {
  const apiPath = url.pathname.slice('/api/v1'.length) || '/';
  const m = matchRoute(req.method === 'HEAD' ? 'GET' : req.method, apiPath);
  if (!m) return send(req, res, 404, { error: 'Not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    // CSRF defence: cross-site forms cannot set custom headers; SameSite=Lax cookies add a second layer.
    if (req.headers['x-mediwish'] !== '1') return send(req, res, 403, { error: 'Missing X-MediWish header' });
    if (/\/auth\/|\/platform\/login|\/invites\/|\/feedback/.test(apiPath) && rateLimited(req, 'auth')) return send(req, res, 429, { error: 'Too many attempts. Please wait a minute.' });
  }
  const ctx = buildContext(req, url);
  const lang = url.searchParams.get('lang') || req.headers['x-lang'];
  ctx.lang = ctx.workspace && typeof lang === 'string' && ctx.workspace.languages.includes(lang) ? lang : ctx.workspace?.default_language;
  try {
    const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await readBody(req);
    const out = await m.handler(ctx, req, res, m.params, body, url);
    if (out && out.__raw !== undefined) {
      return send(req, res, 200, out.__raw, `${out.__type}; charset=utf-8`, { 'Content-Disposition': `attachment; filename="${out.__file}"`, 'Cache-Control': 'no-store' });
    }
    return send(req, res, 200, out ?? { ok: true }, 'application/json; charset=utf-8', { 'Cache-Control': 'no-store' });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error(`[error] ${req.method} ${url.pathname}:`, e);
    const msg = status >= 500 ? (/HARD_RULE|LICENCE|PUBLISHED_FROZEN/.test(e.message) ? e.message : 'Something went wrong. Please try again.') : e.message;
    return send(req, res, /HARD_RULE|LICENCE|PUBLISHED_FROZEN/.test(e.message) ? 422 : status, { error: msg, code: e.code, problems: e.problems });
  }
}

const etags = new Map();
function serveFile(req, res, file, { cache = 'no-cache' } = {}) {
  const ext = path.extname(file).toLowerCase();
  const stat = fs.statSync(file);
  const key = `${file}:${stat.mtimeMs}:${stat.size}`;
  let etag = etags.get(key);
  if (!etag) { etag = `"${crypto.createHash('sha1').update(key).digest('hex').slice(0, 16)}"`; etags.set(key, etag); }
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, ...SECURITY_HEADERS }); return res.end(); }
  const extra = { ETag: etag, 'Cache-Control': cache };
  if (file.startsWith(config.uploadsDir)) extra['Content-Security-Policy'] = "default-src 'none'; sandbox";
  if (path.basename(file) === 'sw.js') extra['Service-Worker-Allowed'] = '/';
  return send(req, res, 200, fs.readFileSync(file), MIME[ext] || 'application/octet-stream', extra);
}

function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, rel));
  return p.startsWith(base + path.sep) || p === base ? p : null;
}

let indexHtml = null;
function serveIndex(req, res) {
  if (!indexHtml || process.env.NODE_ENV !== 'production') indexHtml = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replace(/__VERSION__/g, VERSION);
  return send(req, res, 200, indexHtml, MIME['.html'], { 'Cache-Control': 'no-cache' });
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const started = Date.now();
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return send(req, res, 400, { error: 'Bad request' }); }
    try {
      if (url.pathname.startsWith('/api/v1/')) {
        if (rateLimited(req)) return send(req, res, 429, { error: 'Too many requests. Please wait a moment.' });
        return await handleApi(req, res, url);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 405, { error: 'Method not allowed' });
      if (url.pathname === '/healthz') return send(req, res, 200, { ok: true, version: VERSION });
      if (url.pathname.startsWith('/uploads/')) {
        const f = safeJoin(config.uploadsDir, decodeURIComponent(url.pathname.slice('/uploads/'.length)));
        if (f && fs.existsSync(f) && fs.statSync(f).isFile()) return serveFile(req, res, f, { cache: 'public, max-age=86400' });
        return send(req, res, 404, 'Not found', 'text/plain');
      }
      const rel = decodeURIComponent(url.pathname);
      if (rel !== '/' && !rel.startsWith('/w/') && !rel.startsWith('/invite/')) {
        const f = safeJoin(PUBLIC, rel);
        if (f && fs.existsSync(f) && fs.statSync(f).isFile()) return serveFile(req, res, f, { cache: rel.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
        if (path.extname(rel)) return send(req, res, 404, 'Not found', 'text/plain');
      }
      return serveIndex(req, res);
    } catch (e) {
      console.error('[error]', e);
      return send(req, res, 500, { error: 'Server error' });
    } finally {
      if (config.logRequests) console.log(`${req.method} ${url?.pathname} ${res.statusCode} ${Date.now() - started}ms`);
    }
  });
}

function scheduleNightly() {
  if (!config.resetEnabled) return;
  const next = new Date();
  next.setHours(config.resetHour, 0, 0, 0);
  if (next <= new Date()) next.setDate(next.getDate() + 1);
  setTimeout(() => {
    try { nightlyMaintenance(); } catch (e) { console.error('[maintenance] failed', e); }
    scheduleNightly();
  }, next - new Date()).unref();
}

export function bootstrap({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  getDb();
  seedCore({ log });
  const created = seedWorkspaces({ log });
  return created;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const created = bootstrap();
  const server = createServer();
  server.listen(config.port, config.host, () => {
    const base = config.publicUrl || `http://localhost:${config.port}`;
    console.log('');
    console.log(`  MediWish sandbox ${VERSION} is running.`);
    console.log(`  Presenter console:  ${base}/   (passcode: ${config.platformPasscode === 'mediwish-presenter' ? 'mediwish-presenter, change it in .env' : 'set in .env'})`);
    for (const w of listWorkspaces()) console.log(`  ${w.name.padEnd(22)} ${workspaceUrls(w.slug).full}${w.is_expired ? '  (expired)' : ''}`);
    if (created.length) {
      console.log('');
      console.log('  Workspace admin codes (shown once, also in content/workspaces.json):');
      for (const w of created) console.log(`    ${w.slug.padEnd(14)} ${w.adminCode}`);
    }
    console.log('');
    console.log('  Press Ctrl+C to stop.');
  });
  scheduleNightly();
  const stop = () => { server.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
