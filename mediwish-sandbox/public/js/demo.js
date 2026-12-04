// Guided demo panel: the five-minute script from Appendix A of the build plan.
// Keys: N next, P previous, G go (do this step), L listen, E emergency example, H hide/show, ? help.
import { h, icon, t, api, link, state, navigate, toast, showError, getLang, $, openPanel } from './core.js';

async function firstLessonId() {
  try { const p = await api('/paths/foundations-of-ayurveda'); return p.lessons[0]?.id; } catch { return null; }
}
const click = (sel) => { const el = document.querySelector(sel); if (el) { el.click(); return true; } return false; };
const waitFor = (sel, ms = 4000) => new Promise((resolve) => {
  const t0 = Date.now();
  const tick = () => { const el = document.querySelector(sel); if (el) resolve(el); else if (Date.now() - t0 > ms) resolve(null); else setTimeout(tick, 100); };
  tick();
});

export const STEPS = [
  { title: '1. Branded welcome', path: '/',
    say: 'This is the client\'s own workspace: their logo, colours and welcome line. No account or password for the demo: pick a persona. Choose "Student" (or Curious for a lay audience).',
    go: async () => { if (!state.ctx.user) { navigate('/'); const b = await waitFor('[data-persona="student"]'); b?.focus(); } else navigate('/'); } },
  { title: '2. Home', path: '/',
    say: 'Today\'s lesson, learning paths with progress, and twelve traditions. Every tradition is presented in its own words, with modern evidence alongside.',
    go: async () => navigate('/') },
  { title: '3. Search in any language', path: '/search',
    say: 'Type the Chinese pinyin "jiang huang": MediWish finds Turmeric and shows each tradition\'s name for it, with safety first. Then try the Sanskrit "हरिद्रा" in Devanagari.',
    go: async () => navigate(`/search?q=${encodeURIComponent('jiang huang')}`),
    extra: [['Now search हरिद्रा', () => navigate(`/search?q=${encodeURIComponent('हरिद्रा')}`)], ['Curcuma longa', () => navigate('/search?q=Curcuma%20longa')]] },
  { title: '4. Turmeric page', path: '/topic/turmeric',
    say: 'Safety alerts always come first (blood thinners, liver injury). Then the classical source in Devanagari with transliteration, the pharmacopoeia monographs, and the research. Press Listen: the narration highlights each word.',
    go: async () => { navigate('/topic/turmeric'); } , extra: [['Listen', () => click('[data-action="listen"]')]] },
  { title: '5. Two ratings, one claim', path: '/topic/turmeric',
    say: 'Open any claim. Authenticity tier (how trustworthy the source is) and evidence badge (how well it works) are separate. Sources, reviewers and the reason for the badge are all visible.',
    go: async () => { if (!location.pathname.endsWith('/topic/turmeric')) navigate('/topic/turmeric'); const row = await waitFor('section .claim-row'); row?.click(); } },
  { title: '6. Compare: insomnia', path: '/compare',
    say: 'Every approach to insomnia on one screen, sorted by evidence: CBT-I strong, valerian and acupuncture limited, homeopathy not supported. Print it as a one-page handout.',
    go: async () => navigate('/compare?condition=insomnia') },
  { title: '7. Learn: Foundations of Ayurveda', path: '/lesson',
    say: 'A five-minute lesson. Listen, save it, make a flashcard from any sentence, and download it for offline use (try it in airplane mode).',
    go: async () => { const id = await firstLessonId(); if (id) navigate(`/lesson/${id}`); else navigate('/learn'); },
    extra: [['Save', () => click('[data-action="save"]')], ['Download offline', () => click('[data-action="offline"]')]] },
  { title: '8. Switch to Hindi', path: null,
    say: 'One tap switches the whole interface, the content and the narration voice to Hindi. Hindi is labelled as a machine draft until a language reviewer approves it.',
    go: async () => { if (!click('[data-action="lang"]')) toast('This workspace offers English only.'); } },
  { title: '9. Concept map', path: '/map',
    say: 'Turmeric in the middle: its names in each tradition, what it is studied for, and the warfarin interaction in red. Every line opens the claim behind it. A list view gives the same information for screen readers.',
    go: async () => navigate('/map?topic=turmeric') },
  { title: '10. Emergency safety net', path: '/search',
    say: 'If someone types an emergency, MediWish stops and shows local emergency numbers before anything else. Asking for a dose gets a "talk to a clinician" card instead of a number.',
    go: async () => navigate(`/search?q=${encodeURIComponent(getLang() === 'hi' ? 'सीने में तेज़ दर्द' : 'I have crushing chest pain')}`),
    extra: [['Dose question', () => navigate(`/search?q=${encodeURIComponent('how much ashwagandha should I take')}`)]] },
  { title: '11. Admin: analytics and private content', path: '/admin',
    say: 'The client admin sees usage from this demo (searches, listening minutes, lessons), invites people, adds a private learning path only their staff can see, and can reset the demo.',
    go: async () => {
      if (state.ctx.can?.admin) { navigate('/admin?tab=analytics'); return; }
      const code = prompt('Client admin code (see the presenter sheet, e.g. acme-admin):');
      if (!code) return;
      try {
        await api('/auth/admin', { method: 'POST', body: { code } });
        const { refreshContext } = await import('./app.js');
        await refreshContext();
        navigate('/admin?tab=analytics');
      } catch (e) { showError(e); }
    }, extra: [['Private paths', () => navigate('/admin?tab=paths')]] },
];

let idx = 0;
let panel;

function key() { return `mw:guided:${state.ws}`; }
function save() { localStorage.setItem(key(), JSON.stringify({ idx, hidden: panel?.classList.contains('hidden') })); }

function renderPanel() {
  const s = STEPS[idx];
  panel.replaceChildren(
    h('div.row.tight', h('span.eyebrow', { style: { margin: 0, flex: 1 } }, `${t('nav.guided')} · ${idx + 1}/${STEPS.length}`),
      h('button.icon-btn', { 'aria-label': 'Keyboard shortcuts', onclick: help, style: { width: '30px', height: '30px' } }, icon('keyboard', 16)),
      h('button.icon-btn', { 'aria-label': 'Hide guided demo (H)', onclick: toggleHidden, style: { width: '30px', height: '30px' } }, icon('x', 16))),
    h('div.demo-steps', STEPS.map((_, i) => h('i', { class: i <= idx ? 'on' : '' }))),
    h('h3', s.title), h('p', s.say),
    h('div.row.tight',
      h('button.btn.sm', { onclick: prev, disabled: idx === 0, 'aria-label': 'Previous step (P)' }, '←'),
      h('button.btn.sm.primary', { onclick: go, 'aria-label': 'Do this step (G)' }, icon('play', 14), 'Go'),
      (s.extra || []).map(([label, fn]) => h('button.btn.sm', { onclick: fn }, label)),
      h('div.spacer'),
      h('button.btn.sm', { onclick: next, disabled: idx === STEPS.length - 1, 'aria-label': 'Next step (N)' }, '→')));
}

async function go() {
  api('/events', { method: 'POST', body: { type: 'demo_step', ref: String(idx + 1) } }).catch(() => {});
  try { await STEPS[idx].go(); } catch (e) { showError(e); }
}
function next() { if (idx < STEPS.length - 1) { idx++; save(); renderPanel(); go(); } }
function prev() { if (idx > 0) { idx--; save(); renderPanel(); go(); } }
function toggleHidden() {
  panel.classList.toggle('hidden');
  document.body.classList.toggle('has-demo', !panel.classList.contains('hidden'));
  $('#demo-fab')?.classList.toggle('hidden', !panel.classList.contains('hidden'));
  save();
}
function help() {
  openPanel('dialog', 'Guided demo shortcuts', h('div', h('ul.list', [['N', 'next step (and do it)'], ['P', 'previous step'], ['G', 'do the current step again'], ['L', 'press Listen on the page'], ['E', 'show the emergency card'], ['H', 'hide or show this panel'], ['?', 'this help']]
    .map(([k, d]) => h('li', h('span.kbd', k), ` ${d}`))), h('p.small.muted', 'Shortcuts are ignored while you type in a field.')));
}

export function initDemo() {
  if (panel) return;
  let hidden = false;
  try { const s = JSON.parse(localStorage.getItem(key()) || '{}'); idx = Math.min(STEPS.length - 1, Math.max(0, s.idx || 0)); hidden = !!s.hidden; } catch { /* ignore */ }
  panel = h('aside.demo-panel', { 'aria-label': t('nav.guided') });
  const fab = h('button.btn.sm#demo-fab', { style: { position: 'fixed', left: '14px', bottom: '14px', zIndex: 45 }, onclick: toggleHidden }, icon('play', 14), t('nav.guided'));
  document.body.append(panel, fab);
  if (hidden) panel.classList.add('hidden'); else { fab.classList.add('hidden'); document.body.classList.add('has-demo'); }
  renderPanel();
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable) return;
    if (document.querySelector('.dialog, .drawer') && e.key !== 'Escape' && e.key !== '?') return;
    const k = e.key.toLowerCase();
    if (k === 'n') next(); else if (k === 'p') prev(); else if (k === 'g') go();
    else if (k === 'l') click('[data-action="listen"]');
    else if (k === 'e') click('button[aria-label="' + t('nav.emergency') + '"]');
    else if (k === 'h') toggleHidden(); else if (e.key === '?') help();
    else return;
    e.preventDefault();
  });
}

export function demoStepForPath(path) { return STEPS.findIndex((s) => s.path && path.startsWith(s.path)); }
