// MediWish service worker (C11): app shell cached, API network-first with offline fallback, explicit "download for offline".
const SHELL = 'mw-shell-v1';
const RUNTIME = 'mw-api';
const OFFLINE = 'mw-offline';
const SHELL_FILES = [
  '/index.html', '/manifest.webmanifest', '/icons/icon.svg', '/css/tokens.css', '/css/app.css',
  '/js/app.js', '/js/core.js', '/js/i18n.js', '/js/components.js', '/js/narrator.js', '/js/offline.js', '/js/demo.js', '/js/feedback.js',
  '/js/views/learner.js', '/js/views/learn.js', '/js/views/admin.js', '/js/views/studio.js', '/js/views/platform.js',
  '/fonts/inter-latin-wght-normal.woff2', '/fonts/fraunces-latin-wght-normal.woff2', '/fonts/fraunces-latin-wght-italic.woff2', '/fonts/noto-sans-devanagari-devanagari-wght-normal.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('mw-shell') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const NEVER_CACHE = /\/api\/v1\/(auth|platform|admin|studio|events|feedback|prefs|context)/;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== location.origin || req.method !== 'GET') return;

  if (url.pathname.startsWith('/api/')) {
    if (NEVER_CACHE.test(url.pathname)) return;
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) {
          const copy = res.clone();
          caches.open(RUNTIME).then((c) => c.put(req, copy));
          // Keep explicitly downloaded items fresh.
          caches.open(OFFLINE).then(async (c) => { if (await c.match(req)) c.put(req, res.clone()); }).catch(() => {});
        }
        return res;
      } catch {
        const hit = (await caches.match(req, { cacheName: OFFLINE })) || (await caches.match(req, { cacheName: RUNTIME }));
        return hit || new Response(JSON.stringify({ error: 'You are offline and this item was not downloaded.', offline: true }), { status: 503, headers: { 'Content-Type': 'application/json' } });
      }
    })());
    return;
  }

  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(async () => (await caches.match('/index.html', { cacheName: SHELL })) || Response.error()));
    return;
  }

  if (/^\/(css|js|fonts|icons|logos)\//.test(url.pathname) || url.pathname === '/manifest.webmanifest') {
    // Stale-while-revalidate, ignoring the ?v= cache-buster so the shell works offline.
    e.respondWith((async () => {
      const cache = await caches.open(SHELL);
      const hit = await cache.match(req, { ignoreSearch: true });
      const net = fetch(req).then((res) => { if (res.ok) cache.put(url.pathname, res.clone()); return res; }).catch(() => null);
      return hit || (await net) || Response.error();
    })());
  }
});

// "Download for offline": the page sends a list of API URLs; we store them in the offline cache.
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'download') return;
  const port = e.ports[0];
  e.waitUntil((async () => {
    try {
      const cache = await caches.open(OFFLINE);
      for (const u of e.data.urls) {
        const res = await fetch(u, { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`${res.status} for ${u}`);
        await cache.put(u, res);
      }
      port?.postMessage({ ok: true });
    } catch (err) { port?.postMessage({ ok: false, error: err.message }); }
  })());
});
