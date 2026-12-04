// App shell: workspace resolution, branding, routing, guards, navigation chrome.
import { h, icon, t, api, link, state, navigate, addRoute, matchCurrent, currentPath, toast, showError, $, setLang, getLang, closeOverlay } from './core.js';
import { showEmergency } from './components.js';
import * as narrator from './narrator.js';
import * as L from './views/learner.js';
import * as Learn from './views/learn.js';
import { adminView } from './views/admin.js';
import { studioView, studioTopicView } from './views/studio.js';
import { platformView, inviteView, expiredView, designView } from './views/platform.js';
import { initDemo, demoStepForPath } from './demo.js';
import { feedbackButton } from './feedback.js';

const BASE_DOMAIN = 'demo.localhost';

// ---------------------------------------------------------------- workspace resolution
function resolveWorkspace() {
  const m = /^\/w\/([a-z0-9-]{3,30})(\/|$)/.exec(location.pathname);
  if (m) return { ws: m[1], base: `/w/${m[1]}` };
  const host = location.hostname;
  if (host.endsWith(`.${BASE_DOMAIN}`)) {
    const sub = host.slice(0, -(BASE_DOMAIN.length + 1));
    if (/^[a-z0-9-]{3,30}$/.test(sub)) return { ws: sub, base: '' };
  }
  return { ws: null, base: '' };
}

// ---------------------------------------------------------------- branding and language
function hexOk(c) { return /^#[0-9a-f]{6}$/i.test(c || ''); }
export function applyBranding(ws) {
  const root = document.documentElement;
  if (hexOk(ws?.primary_color)) root.style.setProperty('--brand', ws.primary_color);
  if (hexOk(ws?.accent_color)) root.style.setProperty('--accent', ws.accent_color);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && hexOk(ws?.primary_color)) meta.content = ws.primary_color;
  if (ws?.name) document.title = `${ws.name} · MediWish`;
}

export function applyPrefsLanguage() {
  const ws = state.ctx?.workspace;
  const wanted = state.ctx?.prefs?.reading_lang || localStorage.getItem(`mw:lang:${state.ws}`) || ws?.default_language || 'en';
  setLang(ws?.languages?.includes(wanted) ? wanted : (ws?.default_language || 'en'));
}

export async function refreshContext() {
  state.ctx = await api('/context');
  if (state.ctx.workspace) applyBranding(state.ctx.workspace);
  applyPrefsLanguage();
  renderChrome();
  return state.ctx;
}

async function switchLanguage() {
  const ws = state.ctx.workspace;
  const next = ws.languages.find((l) => l !== getLang()) || 'en';
  setLang(next);
  localStorage.setItem(`mw:lang:${state.ws}`, next);
  if (state.ctx.user) {
    try { state.ctx.prefs = await api('/prefs', { method: 'PUT', body: { reading_lang: next, listening_lang: next } }); } catch { /* offline: keep local choice */ }
  }
  narrator.stop(true);
  state.traditions = null; // names are per language
  renderChrome();
  render();
}

// ---------------------------------------------------------------- chrome
const NAV = [['/', 'nav.home', 'home'], ['/search', 'nav.search', 'search'], ['/learn', 'nav.learn', 'book'], ['/compare', 'nav.compare', 'compare'], ['/map', 'nav.map', 'map'], ['/library', 'nav.library', 'library']];

function isCurrent(path) {
  const p = currentPath();
  return path === '/' ? p === '/' : p === path || p.startsWith(`${path}/`) || (path === '/learn' && p.startsWith('/lesson'));
}

function renderChrome() {
  const header = $('#topbar');
  const footer = $('#footer');
  const tabbar = $('#tabbar');
  const ctx = state.ctx;
  if (!ctx?.workspace || ctx.workspace.status === 'expired') {
    header.replaceChildren(h('div.topbar-inner', h('a.brand', { href: '/', 'data-native': '1' }, h('img.brand-logo', { src: ctx?.workspace?.logo_url || '/icons/icon.svg', alt: '' }),
      h('span.brand-name', ctx?.workspace?.name || 'MediWish', h('span.brand-sub', 'Sandbox')))));
    tabbar.replaceChildren();
    footer.replaceChildren(h('div', h('strong', 'MediWish sandbox. '), 'Education only. Not medical advice.'));
    return;
  }
  const ws = ctx.workspace;
  const signedIn = !!ctx.user;
  const q = h('input', { type: 'search', placeholder: t('search.placeholder'), 'aria-label': t('search.title') });
  header.replaceChildren(h('div.topbar-inner',
    h('a.brand', { href: link('/') }, ws.logo_url ? h('img.brand-logo', { src: ws.logo_url, alt: '' }) : h('span.brand-dot'),
      h('span.brand-name', ws.name, h('span.brand-sub', 'MediWish'))),
    signedIn ? h('form.top-search', { role: 'search', onsubmit: (e) => { e.preventDefault(); if (q.value.trim()) navigate(`/search?q=${encodeURIComponent(q.value.trim())}`); } }, icon('search', 18), q) : null,
    signedIn ? h('nav.topnav', { 'aria-label': 'Main' }, NAV.slice(2).map(([p, k]) => h('a', { href: link(p), 'aria-current': isCurrent(p) ? 'page' : null }, t(k))),
      ctx.can.admin ? h('a', { href: link('/admin'), 'aria-current': isCurrent('/admin') ? 'page' : null }, t('nav.admin')) : null,
      ctx.can.studio ? h('a', { href: link('/studio'), 'aria-current': isCurrent('/studio') ? 'page' : null }, t('nav.studio')) : null) : h('div.spacer'),
    h('div.top-actions',
      ws.languages.length > 1 ? h('button.lang-toggle', { onclick: switchLanguage, 'aria-label': getLang() === 'hi' ? 'Switch to English' : 'हिन्दी में बदलें', 'data-action': 'lang' }, getLang() === 'hi' ? 'EN' : 'हिं') : null,
      h('button.icon-btn', { 'aria-label': t('nav.emergency'), title: t('nav.emergency'), onclick: async () => { try { showEmergency(await api('/emergency')); } catch (e) { showError(e); } } }, icon('alert', 20)),
      signedIn ? h('a.icon-btn', { href: link('/settings'), 'aria-label': t('nav.settings'), title: t('nav.settings') }, icon('settings', 20)) : null)));
  tabbar.replaceChildren(...(signedIn ? [...NAV.filter(([p]) => p !== '/compare'), ...(ctx.can.admin ? [['/admin', 'nav.admin', 'chart']] : [])].map(([p, k, ic]) =>
    h('a', { href: link(p), 'aria-current': isCurrent(p) ? 'page' : null }, icon(ic, 22), t(k))) : []));
  footer.replaceChildren(
    h('p', { style: { margin: '0 0 6px' } }, h('strong', t('footer.notice'))),
    h('p', { style: { margin: 0 } }, h('a', { href: link('/trust') }, t('nav.trust')), h('a', { href: link('/privacy') }, t('nav.privacy')),
      signedIn ? h('a', { href: link('/settings') }, t('nav.settings')) : null, h('a', { href: link('/design') }, t('nav.design'))));
  $('#watermark').textContent = t('watermark', { name: ws.name });
  feedbackButton(signedIn);
}

// ---------------------------------------------------------------- routes
function routes() {
  addRoute('/', L.homeView, { auth: true });
  addRoute('/search', L.searchView, { auth: true });
  addRoute('/topic/:slug', L.topicView, { auth: true });
  addRoute('/tradition/:slug', L.traditionView, { auth: true });
  addRoute('/compare', L.compareView, { auth: true, wide: true });
  addRoute('/trust', L.trustView, {});
  addRoute('/privacy', L.privacyView, {});
  addRoute('/design', designView, {});
  addRoute('/settings', L.settingsView, { auth: true });
  addRoute('/onboarding', L.onboardingView, { auth: true, skipOnboarding: true });
  addRoute('/learn', Learn.learnView, { auth: true });
  addRoute('/learn/:slug', Learn.pathView, { auth: true });
  addRoute('/lesson/:id', Learn.lessonView, { auth: true });
  addRoute('/library', Learn.libraryView, { auth: true });
  addRoute('/map', Learn.mapView, { auth: true, wide: true });
  addRoute('/admin', adminView, { auth: true, wide: true });
  addRoute('/studio', studioView, { auth: true, wide: true });
  addRoute('/studio/topic/:slug', studioTopicView, { auth: true, wide: true });
  addRoute('/signin', L.signinView, {});
}

let renderSeq = 0;
let noticeOpen = false;
async function render() {
  const seq = ++renderSeq;
  const main = $('#main');
  closeOverlay();
  const path = currentPath();
  const finish = (node, wide) => {
    if (seq !== renderSeq) return;
    main.classList.toggle('wide', !!wide);
    main.replaceChildren(...[L.isOfflineNotice(), node].filter(Boolean));
    renderChrome();
    const h1 = main.querySelector('h1');
    if (h1) { h1.setAttribute('tabindex', '-1'); if (document.activeElement === document.body || !main.contains(document.activeElement)) h1.focus({ preventScroll: true }); }
    window.dispatchEvent(new CustomEvent('mw:rendered', { detail: { path } }));
  };

  // No workspace: presenter console or invite acceptance.
  if (!state.ws) {
    const inv = /^\/invite\/([\w-]+)$/.exec(path);
    try { finish(inv ? await inviteView({ token: inv[1] }) : await platformView(), true); } catch (e) { finish(errorView(e)); }
    return;
  }
  const ctx = state.ctx;
  if (!ctx.workspace) return finish(h('div.card', h('h1', 'Workspace not found'), h('p', 'Check the link, or open the presenter console at '), h('a', { href: '/', 'data-native': '1' }, '/')));
  if (ctx.workspace.status === 'expired') return finish(expiredView());
  if (ctx.workspace.status === 'paused') return finish(h('div.card', h('h1', ctx.workspace.name), h('p', 'This demo workspace is paused by the presenter.')));

  const m = matchCurrent();
  if (!m) return finish(h('div.card', h('h1', '404'), h('p', h('a', { href: link('/') }, t('nav.home')))));
  if (m.route.opts.auth && !ctx.user) {
    return finish(L.signinView());
  }
  if (ctx.user && !ctx.prefs?.onboarded && !m.route.opts.skipOnboarding && !ctx.user.platform_role && ctx.role !== 'workspace_admin') {
    navigate('/onboarding', { replace: true });
    return;
  }
  if (path === '/signin' && ctx.user) { navigate('/', { replace: true }); return; }
  main.setAttribute('aria-busy', 'true');
  if (ctx.user && !state.traditions) { try { state.traditions = await api('/traditions'); } catch { /* offline: chips fall back to slugs */ } }
  try {
    const node = await m.route.view(m.params, m.query);
    finish(node, m.route.opts.wide);
  } catch (e) {
    if (e.status === 401) { await refreshContext(); finish(L.signinView()); return; }
    finish(errorView(e));
  } finally { main.removeAttribute('aria-busy'); }
  if (ctx.user && !ctx.prefs?.seen_notice && !m.route.opts.skipOnboarding && !noticeOpen && !ctx.user.platform_role && ctx.role !== 'workspace_admin') {
    noticeOpen = true;
    L.educationNotice().finally(() => { noticeOpen = false; });
  }
}

function errorView(e) {
  return h('div.card', h('h1', e.status === 0 ? t('offline.unavailable') : t('common.error')), h('p', e.message),
    h('button.btn', { onclick: () => render() }, icon('refresh', 16), 'Retry'));
}

// ---------------------------------------------------------------- boot
async function boot() {
  const r = resolveWorkspace();
  state.ws = r.ws; state.base = r.base;
  setLang(localStorage.getItem(`mw:lang:${state.ws}`) || 'en');
  routes();
  if (state.ws) {
    try {
      state.ctx = await api('/context');
    } catch (e) {
      // Offline first load: use the last context we saw.
      const cached = localStorage.getItem(`mw:ctx:${state.ws}`);
      if (!cached) { $('#main').replaceChildren(errorView(e)); return; }
      state.ctx = JSON.parse(cached);
    }
    if (state.ctx.workspace) {
      localStorage.setItem(`mw:ctx:${state.ws}`, JSON.stringify(state.ctx));
      applyBranding(state.ctx.workspace);
    }
    applyPrefsLanguage();
  } else {
    state.ctx = { workspace: null };
  }
  renderChrome();
  window.addEventListener('mw:navigate', render);
  window.addEventListener('popstate', render);
  const onNet = () => { state.online = navigator.onLine; render(); };
  window.addEventListener('online', onNet); window.addEventListener('offline', onNet);
  await render();
  if (state.ws && state.ctx.workspace?.guided_demo) initDemo();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  }
}

boot();
export { render, demoStepForPath };
