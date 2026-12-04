// Feedback widget (C13): available on every page; stores the message with a small page snapshot (no personal data).
import { h, icon, t, api, state, toast, showError, openPanel, closeOverlay, currentPath, getLang } from './core.js';

function snapshot() {
  const main = document.querySelector('#main');
  return {
    path: currentPath(), lang: getLang(), title: main?.querySelector('h1')?.textContent?.slice(0, 120) || null,
    headings: [...(main?.querySelectorAll('h2') || [])].slice(0, 10).map((x) => x.textContent.slice(0, 80)),
    text: (main?.innerText || '').replace(/\s+/g, ' ').slice(0, 1200),
    at: new Date().toISOString(),
  };
}

function openFeedback() {
  let kind = 'idea'; let rating = null;
  const kinds = h('div.segmented', { role: 'group', 'aria-label': t('feedback.kind') }, ['idea', 'bug', 'praise', 'content'].map((k) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(k === kind), onclick: () => { kind = k; kinds.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); } }, t(`fb.${k}`));
    return b;
  }));
  const stars = h('div.feedback-stars', { role: 'group', 'aria-label': t('feedback.rating') }, [1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', 'aria-label': `${n}/5`, 'aria-pressed': 'false', onclick: () => {
    rating = n; stars.querySelectorAll('button').forEach((x, i) => x.setAttribute('aria-pressed', String(i < n)));
  } }, '★')));
  const msg = h('textarea', { rows: 4, 'aria-label': t('feedback.msg'), placeholder: t('feedback.msg') });
  openPanel('dialog', t('feedback.title'), h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api('/feedback', { method: 'POST', body: { kind, rating, message: msg.value, page: currentPath(), viewport: `${innerWidth}x${innerHeight}`, snapshot: snapshot() } });
      closeOverlay(); toast(t('feedback.thanks'));
    } catch (err) { showError(err); }
  } }, h('div.field', kinds), h('div.field', stars), h('label.field', h('span', t('feedback.msg')), msg),
    h('p.small.muted', 'We attach the page you are on and its visible text, never personal or health details.'),
    h('button.btn.primary', { type: 'submit' }, t('feedback.send'))));
}

export function feedbackButton(show) {
  let b = document.querySelector('#feedback-fab');
  if (!show || !state.ctx?.user) { b?.remove(); return; }
  if (b) { b.lastChild.textContent = t('feedback.btn'); return; }
  b = h('button.btn.fab#feedback-fab', { onclick: openFeedback, 'aria-label': t('feedback.title') }, icon('note', 16), h('span', t('feedback.btn')));
  document.body.append(b);
}
