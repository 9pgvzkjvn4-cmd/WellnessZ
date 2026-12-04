// Same-origin API client. Auth lives in HttpOnly cookies scoped to /api/t/{code}; the X-MyShop header is the CSRF guard.
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown; form?: FormData }): Promise<T> {
  const headers: Record<string, string> = { 'X-MyShop': '1' };
  let body: BodyInit | undefined;
  if (init?.form) body = init.form;
  else if (init?.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(init.body); }
  const res = await fetch(path, { method: init?.method ?? (body ? 'POST' : 'GET'), headers, body, credentials: 'same-origin' });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new ApiError(res.status, data?.code ?? data?.title ?? 'error', data?.detail ?? data?.title ?? res.statusText);
  return data as T;
}

export const t$ = (code: string) => `/api/t/${code}`;

export function money(amount: number | null | undefined, currency: string, lang = 'en') {
  if (amount === null || amount === undefined) return '–';
  try { return new Intl.NumberFormat(lang, { style: 'currency', currency, maximumFractionDigits: currency === 'INR' ? 0 : 2 }).format(amount); }
  catch { return `${amount.toFixed(2)} ${currency}`; }
}

export function when(iso: string | null | undefined, lang = 'en') {
  if (!iso) return '–';
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z');
  return d.toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
}

export function day(iso: string | null | undefined, lang = 'en') {
  if (!iso) return '–';
  return new Date(iso.endsWith('Z') ? iso : iso + 'Z').toLocaleDateString(lang, { dateStyle: 'medium' });
}

export function deviceId() {
  let id = localStorage.getItem('ms_device');
  if (!id) { id = 'web-' + crypto.randomUUID().slice(0, 12); localStorage.setItem('ms_device', id); }
  return id;
}
