// Core: state, API client, router, DOM helpers. No framework, no build step.
import { t, setLang, getLang } from './i18n.js';

export const state = {
  ws: null,          // workspace slug
  base: '',          // URL prefix: "/w/<slug>" or "" on a client subdomain
  ctx: null,         // /context response
  online: navigator.onLine,
};

// ---- DOM helper: h('div.card#id', {attrs}, ...children). Text is always set as text (no innerHTML). ----
export function h(tag, attrs, ...children) {
  const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(tag) || [];
  const el = document.createElement(m[1] || 'div');
  for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1);
  }
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className += ` ${v}`;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') throw new Error('raw html is not allowed');
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
export const $ = (sel, root = document) => root.querySelector(sel);

// ---- SVG icons (simple 24px stroke set) ----
const ICONS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  play: 'M7 4l13 8-13 8z', pause: 'M7 4h4v16H7zM13 4h4v16h-4z',
  back: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5', fwd: 'M21 12a9 9 0 1 1-3-6.7M21 4v5h-5',
  bookmark: 'M6 3h12v18l-6-4-6 4z', compare: 'M4 6h7M4 12h7M4 18h7M14 6h6M14 12h6M14 18h6',
  map: 'M5 6a2 2 0 1 0 0 .1M19 5a2 2 0 1 0 0 .1M12 19a2 2 0 1 0 0 .1M18 17a2 2 0 1 0 0 .1M6.5 7.3 11 17.5M7 6h10M13.6 18.4l3-1M18.5 7l-.3 8',
  note: 'M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h6', card: 'M3 6h18v12H3zM7 10h6M7 14h10', download: 'M12 4v12M6 11l6 6 6-6M5 20h14',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', alert: 'M12 3l10 18H2zM12 10v5M12 18v.01',
  check: 'M4 12l5 5L20 6', x: 'M6 6l12 12M18 6 6 18', chev: 'M9 6l6 6-6 6', menu: 'M4 7h16M4 12h16M4 17h16',
  home: 'M3 11l9-8 9 8M5 10v10h14V10', book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5', library: 'M5 4v16M10 4v16M15 5l4 15',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L6 7.5 4 7 3 10l2 1v2l-2 1 1 3 2-.5 1.5 1.5L7 20l3 1 1-2h2l1 2 3-1-.5-2 1.5-1.5 2 .5 1-3-2-1z',
  moon: 'M20 14a8 8 0 1 1-10-10 7 7 0 0 0 10 10z', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.01', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  leaf: 'M5 19C5 9 11 4 20 4c0 9-5 15-15 15zM5 19l8-8', flask: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7 15h10',
  yin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3a4.5 4.5 0 0 0 0 9 4.5 4.5 0 0 1 0 9M12 7.5v.01M12 16.5v.01',
  scale: 'M12 4v16M5 20h14M4 8h16M7 8l-3 6a3 3 0 0 0 6 0zM17 8l-3 6a3 3 0 0 0 6 0z', lotus: 'M12 20c-4 0-8-2-9-6 3 0 6 1 9 6zM12 20c4 0 8-2 9-6-3 0-6 1-9 6zM12 20c-3-3-3-9 0-14 3 5 3 11 0 14z',
  mountain: 'M3 20l6-11 4 6 3-4 5 9z', cup: 'M5 8h12v5a6 6 0 0 1-12 0zM17 9h2a2 2 0 0 1 0 4h-2M8 3c0 1.5 1 1.5 1 3M12 3c0 1.5 1 1.5 1 3',
  drop: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z', flower: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3a3 3 0 0 1 0 6 3 3 0 0 1 0-6zM12 15a3 3 0 0 1 0 6 3 3 0 0 1 0-6zM3 12a3 3 0 0 1 6 0 3 3 0 0 1-6 0zM15 12a3 3 0 0 1 6 0 3 3 0 0 1-6 0z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5',
  person: 'M12 6a2 2 0 1 0 0-.1M12 9v6M6 11l6-2 6 2M9 21l3-6 3 6', hand: 'M8 13V5a1.5 1.5 0 0 1 3 0v6M11 10V4a1.5 1.5 0 0 1 3 0v6M14 10V5a1.5 1.5 0 0 1 3 0v8c0 4-3 8-7 8s-6-3-7-6l-1-3a1.5 1.5 0 0 1 3-1l1 2',
  root: 'M12 3v8M12 11c-3 2-4 6-5 10M12 11c3 2 4 6 5 10M12 11v10', seed: 'M12 4c4 3 6 7 6 10a6 6 0 0 1-12 0c0-3 2-7 6-10zM12 10v8', bark: 'M7 3v18M12 3v18M17 3v18M7 8l5 2M12 14l5 2',
  heart: 'M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-3 4.5 4.5 0 0 1 8 3c0 6-8 11-8 11z', brain: 'M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1',
  bone: 'M7 17l10-10M5 15a2 2 0 1 0 2 4 2 2 0 1 0 0-2M19 9a2 2 0 1 0-2-4 2 2 0 1 0 0 2', lungs: 'M12 4v8M12 12c-2-2-4-1-5 1-1 3-2 6-1 7s4 0 5-2 1-4 1-6M12 12c2-2 4-1 5 1 1 3 2 6 1 7s-4 0-5-2-1-4-1-6',
  stomach: 'M9 3v4c0 2-4 3-4 8a6 6 0 0 0 11 3c1-2 4-2 4-6s-4-5-6-3-2 1-2-1V3', needle: 'M4 20 16 8M14 6l4 4M17 3l4 4M8 16l-2 2', scroll: 'M7 4h11a2 2 0 0 1 2 2v1H9v11a2 2 0 0 1-4 0v-2h2M9 18h9a2 2 0 0 0 2-2V7',
  wind: 'M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h8', copy: 'M8 8h12v12H8zM4 16V4h12', external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  plus: 'M12 5v14M5 12h14', chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', key: 'M8 14a4 4 0 1 1 3.5-6H22v3h-3v3h-3v-3h-4.5A4 4 0 0 1 8 14z', refresh: 'M20 11a8 8 0 0 0-14-5L4 8M4 4v4h4M4 13a8 8 0 0 0 14 5l2-2M20 20v-4h-4',
  keyboard: 'M3 7h18v10H3zM6 10h1M9 10h1M12 10h1M15 10h1M18 10h1M7 14h10', star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
};
export function icon(name, size = 20, title) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  if (title) { const tt = document.createElementNS(NS, 'title'); tt.textContent = title; svg.append(tt); svg.setAttribute('role', 'img'); } else svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ICONS[name] || ICONS.leaf); svg.append(p);
  return svg;
}

// ---- API client ----
export class ApiError extends Error { constructor(msg, status, data) { super(msg); this.status = status; this.data = data; } }

export async function api(path, { method = 'GET', body, raw = false } = {}) {
  const headers = { 'X-Lang': getLang() };
  if (state.ws) headers['X-Workspace'] = state.ws;
  if (method !== 'GET') { headers['X-MediWish'] = '1'; headers['Content-Type'] = 'application/json'; }
  // Workspace and language are also in the query so the offline cache keys are unique.
  const sep = path.includes('?') ? '&' : '?';
  const url = method === 'GET' && state.ws ? `/api/v1${path}${sep}ws=${encodeURIComponent(state.ws)}&lang=${getLang()}` : `/api/v1${path}`;
  let res;
  try {
    res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  } catch {
    throw new ApiError(t('offline.unavailable'), 0, { offline: true });
  }
  if (raw) return res;
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  if (!res.ok) throw new ApiError(data?.error || t('common.error'), res.status, data);
  return data;
}
export function apiUrl(path) {
  const sep = path.includes('?') ? '&' : '?';
  return `/api/v1${path}${sep}ws=${encodeURIComponent(state.ws)}&lang=${getLang()}`;
}

// ---- router ----
const routes = [];
export function addRoute(pattern, view, opts = {}) {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}/?$`);
  routes.push({ re, keys, view, opts });
}
export function link(path) { return `${state.base}${path}`; }
export function navigate(path, { replace = false } = {}) {
  const url = path.startsWith('/') && !path.startsWith(state.base || '/__none__') ? link(path) : path;
  if (replace) history.replaceState({}, '', url); else history.pushState({}, '', url);
  window.dispatchEvent(new Event('mw:navigate'));
  window.scrollTo(0, 0);
}
export function currentPath() {
  let p = location.pathname;
  if (state.base && p.startsWith(state.base)) p = p.slice(state.base.length) || '/';
  return p;
}
export function matchCurrent() {
  const p = currentPath();
  for (const r of routes) {
    const m = r.re.exec(p);
    if (m) return { route: r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])), query: new URLSearchParams(location.search) };
  }
  return null;
}
// Intercept same-origin link clicks for SPA navigation.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || a.target || a.hasAttribute('download') || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  const href = a.getAttribute('href');
  if (!href.startsWith('/') || href.startsWith('/api/') || href.startsWith('/uploads/') || a.dataset.native) return;
  e.preventDefault();
  history.pushState({}, '', href);
  window.dispatchEvent(new Event('mw:navigate'));
  if (!href.includes('#')) window.scrollTo(0, 0);
});

// ---- feedback UI ----
export function toast(msg, kind = 'info', ms = 3500) {
  const root = $('#toasts');
  const el = h('div.toast', { role: kind === 'error' ? 'alert' : 'status', class: kind === 'error' ? 'error' : '' }, msg);
  root.append(el);
  setTimeout(() => el.remove(), ms);
}
export function showError(e) { toast(e?.message || t('common.error'), 'error', 5000); }

let lastFocus = null;
export function closeOverlay() {
  document.querySelectorAll('.scrim, .drawer, .dialog').forEach((n) => n.remove());
  document.removeEventListener('keydown', escClose);
  if (lastFocus?.focus) lastFocus.focus();
}
function escClose(e) { if (e.key === 'Escape') closeOverlay(); }
function trapFocus(panel) {
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = [...panel.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });
}
export function openPanel(kind, title, body, { label } = {}) {
  closeOverlay();
  lastFocus = document.activeElement;
  const scrim = h('div.scrim', { onclick: closeOverlay });
  const panel = h(`div.${kind}`, { role: 'dialog', 'aria-modal': 'true', 'aria-label': label || title, tabindex: '-1' },
    h('header', h('h2', { style: { flex: 1, margin: 0, fontSize: '1.4rem' } }, title), h('button.icon-btn', { 'aria-label': t('common.close'), onclick: closeOverlay }, icon('x'))),
    body);
  document.body.append(scrim, panel);
  trapFocus(panel);
  document.addEventListener('keydown', escClose);
  setTimeout(() => panel.focus(), 10);
  return panel;
}

export function fmtDate(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString(getLang() === 'hi' ? 'hi-IN' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return iso.slice(0, 10); }
}
export function fmtRelative(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  const hr = Math.round(m / 60);
  if (hr < 36) return `${hr} h`;
  return `${Math.round(hr / 24)} d`;
}
export function debounce(fn, ms) { let tm; return (...a) => { clearTimeout(tm); tm = setTimeout(() => fn(...a), ms); }; }
export { t, setLang, getLang };
