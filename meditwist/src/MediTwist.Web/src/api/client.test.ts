import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError, isUnsafe, qs, readError } from './client';

type Call = { url: string; init: RequestInit };

function json(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** A fake fetch that answers from a queue and records what was sent. */
function fakeFetch(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const impl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init: init ?? {} });
    const next = answers.shift();
    if (!next) throw new Error(`unexpected call to ${url}`);
    if (next instanceof Error) throw next;
    return next;
  });
  return { impl, calls };
}

const header = (c: Call, name: string) => (c.init.headers as Record<string, string>)[name];

describe('ApiClient antiforgery handling', () => {
  it('fetches a token before the first unsafe call and sends it in the named header', async () => {
    const f = fakeFetch(json(200, { token: 'T1', headerName: 'X-XSRF-TOKEN' }), json(200, { ok: true }));
    const client = new ApiClient(f.impl);
    const result = await client.post<{ ok: boolean }>('/api/changes', { a: 1 });
    expect(result).toEqual({ ok: true });
    expect(f.calls.map(c => c.url)).toEqual(['/api/antiforgery', '/api/changes']);
    expect(header(f.calls[1], 'X-XSRF-TOKEN')).toBe('T1');
    expect(header(f.calls[1], 'Content-Type')).toBe('application/json');
    expect(f.calls[1].init.body).toBe('{"a":1}');
    expect(f.calls[1].init.credentials).toBe('same-origin');
  });

  it('never sends the token on safe methods', async () => {
    const f = fakeFetch(json(200, [1, 2]));
    const client = new ApiClient(f.impl);
    client.setToken('T1');
    await client.get('/api/pathways');
    expect(header(f.calls[0], 'X-XSRF-TOKEN')).toBeUndefined();
  });

  it('refreshes the token once and retries after a 400 antiforgery answer', async () => {
    const f = fakeFetch(
      json(400, { title: 'Bad token', code: 'antiforgery', status: 400 }),
      json(200, { token: 'T2' }),
      json(200, { done: true })
    );
    const client = new ApiClient(f.impl);
    client.setToken('stale');
    await expect(client.put('/api/config', { key: 'x' })).resolves.toEqual({ done: true });
    expect(f.calls.map(c => c.url)).toEqual(['/api/config', '/api/antiforgery', '/api/config']);
    expect(header(f.calls[0], 'X-XSRF-TOKEN')).toBe('stale');
    expect(header(f.calls[2], 'X-XSRF-TOKEN')).toBe('T2');
    expect(client.currentToken).toBe('T2');
  });

  it('does not retry other 400 answers', async () => {
    const f = fakeFetch(json(400, { title: 'Nothing was changed.', code: 'change.empty', status: 400, traceId: 'abc' }));
    const client = new ApiClient(f.impl);
    client.setToken('T');
    const err = await client.post('/api/changes', {}).catch(e => e as ApiError);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 400, code: 'change.empty', message: 'Nothing was changed.', traceId: 'abc' });
    expect(f.calls).toHaveLength(1);
  });

  it('shares one token request between concurrent callers', async () => {
    const f = fakeFetch(json(200, { token: 'T' }), json(204, undefined), json(204, undefined));
    const client = new ApiClient(f.impl);
    await Promise.all([client.post('/a'), client.post('/b')]);
    expect(f.calls.filter(c => c.url === '/api/antiforgery')).toHaveLength(1);
  });

  it('uses the token returned when a persona is chosen', async () => {
    const f = fakeFetch(json(204, undefined));
    const client = new ApiClient(f.impl);
    client.setToken('from-persona');
    await client.post('/sandbox/leave');
    expect(header(f.calls[0], 'X-XSRF-TOKEN')).toBe('from-persona');
  });
});

describe('ApiClient errors', () => {
  it('turns a 403 into an ApiError with the server code and trace id', async () => {
    const f = fakeFetch(json(403, { title: 'You cannot approve a change you wrote.', code: 'change.selfApproval', status: 403, traceId: 't-1' }));
    const client = new ApiClient(f.impl);
    client.setToken('T');
    const err = (await client.post('/api/changes/1/decision', { approve: true }).catch(e => e)) as ApiError;
    expect(err.status).toBe(403);
    expect(err.code).toBe('change.selfApproval');
    expect(err.traceId).toBe('t-1');
  });

  it('calls the unauthorised handler on 401 unless asked to stay quiet', async () => {
    const f = fakeFetch(json(401, { title: 'Sign in', code: 'auth', status: 401 }), json(401, { title: 'Sign in', code: 'auth', status: 401 }));
    const client = new ApiClient(f.impl);
    const handler = vi.fn();
    client.onUnauthorized = handler;
    await client.get('/sandbox/context', { quiet401: true }).catch(() => undefined);
    expect(handler).not.toHaveBeenCalled();
    await client.get('/api/me').catch(() => undefined);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('reports a network failure as status 0', async () => {
    const f = fakeFetch(new TypeError('Failed to fetch'));
    const client = new ApiClient(f.impl);
    const err = (await client.get('/api/me').catch(e => e)) as ApiError;
    expect(err.isNetwork).toBe(true);
    expect(err.code).toBe('network');
  });

  it('reads errors that are not JSON', async () => {
    const err = await readError(new Response('<html>gateway</html>', { status: 502 }));
    expect(err).toMatchObject({ status: 502, code: 'http.502' });
  });

  it('returns text for non-JSON answers and undefined for 204', async () => {
    const f = fakeFetch(new Response('a,b\n1,2', { status: 200, headers: { 'content-type': 'text/csv' } }), json(204, undefined));
    const client = new ApiClient(f.impl);
    expect(await client.get('/api/audit.csv')).toBe('a,b\n1,2');
    client.setToken('T');
    expect(await client.post('/api/sandbox/feedback', {})).toBeUndefined();
  });
});

describe('helpers', () => {
  it('knows which methods change state', () => {
    expect(['POST', 'put', 'DELETE', 'PATCH'].every(isUnsafe)).toBe(true);
    expect(['GET', 'head', 'OPTIONS'].some(isUnsafe)).toBe(false);
  });

  it('builds query strings from defined values only', () => {
    expect(qs({ q: 'blood pressure', lang: 'ar', specialty: '', departmentId: null, x: undefined })).toBe('?q=blood%20pressure&lang=ar');
    expect(qs({})).toBe('');
  });
});
