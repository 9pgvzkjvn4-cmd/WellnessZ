// Offline support (C11): asks the service worker to cache API responses for a topic, lesson or path.
import { state, apiUrl, api, toast, t } from './core.js';

export function isOffline() { return !navigator.onLine; }

// paths: API paths such as "/topics/turmeric" or "/lessons/12". They are cached for the current workspace and language.
export async function downloadOffline(paths, ref) {
  const urls = paths.map(apiUrl);
  try {
    if (navigator.serviceWorker?.controller) {
      await new Promise((resolve, reject) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => (e.data?.ok ? resolve() : reject(new Error(e.data?.error || 'cache failed')));
        navigator.serviceWorker.controller.postMessage({ type: 'download', urls }, [ch.port2]);
        setTimeout(() => reject(new Error('timeout')), 15000);
      });
    } else {
      // No service worker (e.g. private window): warm the HTTP cache at least.
      await Promise.all(urls.map((u) => fetch(u, { headers: { 'X-Workspace': state.ws } })));
    }
    toast(t('topic.offline.done'));
    api('/events', { method: 'POST', body: { type: 'offline_download', ref } }).catch(() => {});
    const saved = JSON.parse(localStorage.getItem(`mw:offline:${state.ws}`) || '[]');
    if (!saved.includes(ref)) { saved.push(ref); localStorage.setItem(`mw:offline:${state.ws}`, JSON.stringify(saved.slice(-50))); }
  } catch (e) {
    toast(`${t('topic.offline')}: ${e.message}`, 'error');
  }
}

export function offlineList() {
  try { return JSON.parse(localStorage.getItem(`mw:offline:${state.ws}`) || '[]'); } catch { return []; }
}
