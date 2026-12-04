/**
 * Same-origin API client. Cookies carry the session; every state-changing call carries the
 * antiforgery token in the header the server names (X-XSRF-TOKEN). Tokens are bound to the
 * signed-in user, so the token from POST /sandbox/persona replaces the old one, and a 400
 * "antiforgery" answer triggers one refresh and one retry.
 */

export interface ApiErrorBody {
  title: string;
  code: string;
  status: number;
  traceId?: string | null;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly traceId: string | null;

  constructor(body: ApiErrorBody) {
    super(body.title);
    this.name = 'ApiError';
    this.status = body.status;
    this.code = body.code;
    this.traceId = body.traceId ?? null;
  }

  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isUnsafe(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

/** Reads an error body in the API's { title, code, status, traceId } shape, or makes one. */
export async function readError(res: Response): Promise<ApiError> {
  let body: Partial<ApiErrorBody> | null = null;
  try {
    const text = await res.text();
    body = text ? (JSON.parse(text) as Partial<ApiErrorBody>) : null;
  } catch {
    body = null;
  }
  return new ApiError({
    title: body?.title ?? (res.status === 401 ? 'Please sign in again.' : `The request failed (${res.status}).`),
    code: body?.code ?? `http.${res.status}`,
    status: body?.status ?? res.status,
    traceId: body?.traceId ?? null
  });
}

export interface RequestOptions {
  /** Do not call the unauthorised handler on 401 (used while probing the session). */
  quiet401?: boolean;
}

export class ApiClient {
  private token: string | null = null;
  private headerName = 'X-XSRF-TOKEN';
  private tokenRequest: Promise<string> | null = null;
  onUnauthorized: (() => void) | null = null;

  constructor(private readonly fetchImpl: FetchLike = (input, init) => fetch(input, init)) {}

  get currentToken(): string | null {
    return this.token;
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  /** GET /api/antiforgery: a token for the current user (anonymous or signed in). */
  refreshToken(): Promise<string> {
    if (!this.tokenRequest) {
      this.tokenRequest = (async () => {
        const res = await this.send('GET', '/api/antiforgery', undefined, false);
        if (!res.ok) throw await readError(res);
        const json = (await res.json()) as { token: string; headerName?: string };
        this.token = json.token;
        if (json.headerName) this.headerName = json.headerName;
        return json.token;
      })().finally(() => {
        this.tokenRequest = null;
      });
    }
    return this.tokenRequest;
  }

  async request<T>(method: string, path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    const unsafe = isUnsafe(method);
    if (unsafe && !this.token) await this.refreshToken();
    let res = await this.send(method, path, body, unsafe);
    if (res.status === 400 && unsafe) {
      const err = await readError(res.clone());
      if (err.code === 'antiforgery') {
        await this.refreshToken();
        res = await this.send(method, path, body, unsafe);
      }
    }
    if (!res.ok) {
      const err = await readError(res);
      if (err.status === 401 && !options.quiet401) this.onUnauthorized?.();
      throw err;
    }
    if (res.status === 204) return undefined as T;
    const type = res.headers.get('content-type') ?? '';
    if (type.includes('application/json')) return (await res.json()) as T;
    return (await res.text()) as unknown as T;
  }

  get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('GET', path, undefined, options);
  }

  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('POST', path, body ?? {}, options);
  }

  put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('PUT', path, body ?? {});
  }

  private async send(method: string, path: string, body: unknown, unsafe: boolean): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (unsafe && this.token) headers[this.headerName] = this.token;
    try {
      return await this.fetchImpl(path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin'
      });
    } catch {
      throw new ApiError({ title: 'The server could not be reached. Check the connection.', code: 'network', status: 0 });
    }
  }
}

/** Builds a query string from defined values only. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export const api = new ApiClient();
