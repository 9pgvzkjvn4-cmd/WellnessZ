// Test helpers: each test file runs in its own process with its own temporary database and an in-process server.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-test-'));
process.env.NIGHTLY_RESET = '0';
process.env.LOG_REQUESTS = '0';
process.env.RATE_LIMIT_PER_MINUTE = '100000';

const { bootstrap, createServer } = await import('../server/index.js');
export const db = await import('../server/db.js');
bootstrap({ quiet: true });

const server = createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
export const base = `http://127.0.0.1:${server.address().port}`;
server.unref();

/** A browser-like client bound to one workspace, with its own cookie. */
export function client(ws) {
  let cookie = '';
  const call = async (method, p, body) => {
    const res = await fetch(`${base}/api/v1${p}`, {
      method,
      headers: { 'X-MediWish': '1', ...(ws ? { 'X-Workspace': ws } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };
  return {
    get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), put: (p, b = {}) => call('PUT', p, b), del: (p) => call('DELETE', p),
    get cookie() { return cookie; }, set cookie(v) { cookie = v; },
    async persona(p = 'student') { const r = await call('POST', '/auth/persona', { persona: p }); if (r.status !== 200) throw new Error(`persona sign-in ${r.status}`); return this; },
    async admin(code) { const r = await call('POST', '/auth/admin', { code }); if (r.status !== 200) throw new Error(`admin sign-in ${r.status} ${JSON.stringify(r.data)}`); return this; },
    async staff(persona) { const r = await call('POST', '/auth/staff', { persona, passcode: 'mediwish-presenter' }); if (r.status !== 200) throw new Error(`staff sign-in ${r.status}`); return this; },
  };
}
