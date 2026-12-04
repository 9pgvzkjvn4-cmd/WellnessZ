// Learner views: sign-in, onboarding/settings, home, tradition, search, topic, compare, trust, privacy.
import { h, icon, t, api, link, state, navigate, toast, showError, openPanel, closeOverlay, fmtDate, getLang, debounce } from '../core.js';
import { badge, tierChip, tradChip, tradInfo, topicCard, claimRow, openClaim, showEmergency, doseGuardCard, draftBanner, seriousBanner, machineBanner, sectionHead, flashcardDialog, BADGE_ORDER } from '../components.js';
import * as narrator from '../narrator.js';
import { downloadOffline, isOffline } from '../offline.js';
import { applyPrefsLanguage, refreshContext } from '../app.js';

// ---------------------------------------------------------------- sign-in
export function signinView() {
  const ws = state.ctx.workspace;
  const personas = state.ctx.personas;
  const code = h('input', { type: 'password', autocomplete: 'off', 'aria-label': t('signin.code') });
  const pass = h('input', { type: 'password', autocomplete: 'off', 'aria-label': t('signin.passcode') });
  const staffSel = h('select', { 'aria-label': t('signin.staff') }, state.ctx.staff_personas.map((p) => h('option', { value: p.key }, p.display_name)));
  const go = async (fn) => { try { await fn(); await refreshContext(); navigate('/', { replace: true }); } catch (e) { showError(e); } };
  return h('div.signin',
    h('div.hero', h('div.eyebrow', ws.name), h('h1', t('app.tagline').split('.')[0], '. ', h('em', t('app.tagline').split('.').slice(1).join('.').trim())),
      ws.welcome_message ? h('p', ws.welcome_message) : null),
    h('section.section', sectionHead(t('signin.persona')), h('p.muted', t('signin.persona.d')),
      h('div.grid.cols-2', personas.map((p) => h('button.persona', { type: 'button', 'data-persona': p.key, onclick: () => go(() => api('/auth/persona', { method: 'POST', body: { persona: p.key } })) },
        h('span.av', p.display_name[0]), h('span', h('strong', { style: { display: 'block' } }, t(`depth.${p.depth}`)), h('span.small.muted', t(`persona.${p.key}`))))))),
    h('section.section.grid.cols-2',
      h('form.card', { onsubmit: (e) => { e.preventDefault(); go(() => api('/auth/admin', { method: 'POST', body: { code: code.value } })); } },
        h('h3', t('signin.admin')), h('p.small.muted', t('signin.admin.d')), h('label.field', h('span', t('signin.code')), code), h('button.btn.primary', { type: 'submit' }, t('signin.go'))),
      h('form.card', { onsubmit: (e) => { e.preventDefault(); go(() => api('/auth/staff', { method: 'POST', body: { persona: staffSel.value, passcode: pass.value } })); } },
        h('h3', t('signin.staff')), h('p.small.muted', t('signin.staff.d')), h('label.field', h('span', t('signin.staff')), staffSel),
        h('label.field', h('span', t('signin.passcode')), pass), h('button.btn', { type: 'submit' }, t('signin.go')))));
}

export function educationNotice() {
  return new Promise((resolve) => {
    const panel = openPanel('dialog', t('notice.title'), h('div',
      h('p', t('notice.body')),
      h('button.btn.primary', { onclick: async () => { closeOverlay(); try { await api('/prefs', { method: 'PUT', body: { seen_notice: true } }); state.ctx.prefs.seen_notice = true; } catch { /* ignore */ } resolve(); } }, t('notice.ok'))));
    panel.querySelector('header button')?.remove();
  });
}

// ---------------------------------------------------------------- onboarding & settings
export function prefsForm({ onboarding = false } = {}) {
  const ws = state.ctx.workspace;
  const p = { reading_lang: getLang(), listening_lang: state.ctx.prefs.listening_lang || getLang(), voice: state.ctx.prefs.voice || '', speed: state.ctx.prefs.speed || 1, depth: state.ctx.prefs.depth || 'student', ...{} };
  const seg = (key, options, label) => h('div', { role: 'group', 'aria-label': label }, h('div.segmented', options.map(([v, l]) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(p[key] === v), onclick: () => { p[key] = v; b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); if (key === 'listening_lang') fillVoices(); } }, l);
    return b;
  })));
  const langName = { en: 'English', hi: 'हिन्दी' };
  const voiceSel = h('select', { 'aria-label': t('settings.voice'), onchange: (e) => { p.voice = e.target.value; } });
  const fillVoices = () => {
    const list = narrator.voicesFor(p.listening_lang);
    voiceSel.replaceChildren(h('option', { value: '' }, t('onb.default_voice')), list.map((v) => h('option', { value: v.voiceURI, selected: v.voiceURI === p.voice }, `${v.name} (${v.lang})`)));
    if (!list.length) voiceSel.append(h('option', { disabled: true }, t('player.novoice', { lang: langName[p.listening_lang] })));
  };
  narrator.onVoices(fillVoices);
  const speedOut = h('output', `${p.speed}×`);
  const speed = h('input', { type: 'range', min: '0.75', max: '1.5', step: '0.05', value: String(p.speed), 'aria-label': t('settings.speed'), oninput: (e) => { p.speed = Number(e.target.value); speedOut.textContent = `${p.speed}×`; } });
  const preview = () => {
    if (!window.speechSynthesis) return toast(t('player.unsupported'), 'error');
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(p.listening_lang === 'hi' ? 'नमस्ते। मैं MediWish की वाचक हूँ। हल्दी, हरिद्रा, और जियांग हुआंग।' : 'Hello. I am your MediWish narrator. Turmeric, haridra, and jiang huang.');
    const v = narrator.voicesFor(p.listening_lang).find((x) => x.voiceURI === p.voice) || narrator.voicesFor(p.listening_lang)[0];
    if (v) u.voice = v; else if (p.listening_lang !== 'en') toast(t('player.novoice', { lang: langName[p.listening_lang] }));
    u.lang = v?.lang || (p.listening_lang === 'hi' ? 'hi-IN' : 'en-GB');
    u.rate = p.speed; speechSynthesis.speak(u);
  };
  const save = async () => {
    try {
      state.ctx.prefs = await api('/prefs', { method: 'PUT', body: { ...p, onboarded: true } });
      localStorage.setItem(`mw:prefs:${state.ws}:${state.ctx.user.id}`, JSON.stringify(state.ctx.prefs));
      applyPrefsLanguage();
      toast(t('settings.saved'));
      if (onboarding) navigate('/', { replace: true });
      else window.dispatchEvent(new Event('mw:navigate'));
    } catch (e) { showError(e); }
  };
  return h('div.card', { style: { maxWidth: '720px' } },
    h('label.field', h('span', t('settings.reading')), seg('reading_lang', ws.languages.map((l) => [l, langName[l]]), t('settings.reading'))),
    h('label.field', h('span', t('settings.listening')), seg('listening_lang', ws.languages.map((l) => [l, langName[l]]), t('settings.listening'))),
    h('label.field', h('span', t('settings.voice')), h('div.row', voiceSel, h('button.btn.sm', { type: 'button', onclick: preview }, icon('play', 16), t('settings.preview')))),
    h('label.field', h('span', t('settings.speed')), h('div.row', speed, speedOut)),
    h('div.field', h('span', { style: { fontWeight: 600, display: 'block', marginBottom: '6px' } }, t('settings.depth')),
      h('div.grid.cols-2', ['curious', 'student', 'practitioner', 'researcher'].map((d) => h('label.check', { style: { borderRadius: '12px', alignItems: 'flex-start', padding: '10px 12px' } },
        h('input', { type: 'radio', name: 'depth', value: d, checked: p.depth === d, onchange: () => { p.depth = d; } }),
        h('span', h('strong', t(`depth.${d}`)), h('br'), h('span.small.muted', t(`depth.${d}.d`))))))),
    h('div.row', { style: { marginTop: '16px' } }, h('button.btn.primary', { onclick: save }, onboarding ? t('onb.done') : t('settings.save'))));
}

export function onboardingView() {
  return h('div', h('h1', t('onb.title')), h('p.muted', t('onb.sub')), prefsForm({ onboarding: true }));
}

export function settingsView() {
  return h('div', h('h1', t('settings.title')), prefsForm(),
    h('div.section.row',
      h('button.btn', { onclick: async () => { await api('/auth/logout', { method: 'POST' }); localStorage.removeItem(`mw:guided:${state.ws}`); location.href = link('/'); } }, t('nav.signout')),
      h('a.btn.ghost', { href: link('/privacy') }, t('nav.privacy')), h('a.btn.ghost', { href: link('/design') }, t('nav.design'))));
}

// ---------------------------------------------------------------- home
export async function homeView() {
  const d = await api('/home');
  state.traditions = d.traditions;
  const ws = state.ctx.workspace;
  const searchInput = h('input', { type: 'search', placeholder: t('search.placeholder'), 'aria-label': t('search.title'), name: 'q' });
  return h('div',
    h('div.hero',
      h('div.eyebrow', ws.name),
      h('h1', t('home.hello', { name: state.ctx.user.display_name })),
      h('p', ws.welcome_message || t('app.tagline')),
      h('form.hero-search', { role: 'search', onsubmit: (e) => { e.preventDefault(); navigate(`/search?q=${encodeURIComponent(searchInput.value)}`); } },
        searchInput, voiceButton(searchInput, (q) => navigate(`/search?q=${encodeURIComponent(q)}`)), h('button.btn.accent', { type: 'submit' }, icon('search', 18), t('search.go'))),
      d.flashcards_due ? h('a.chip', { href: link('/library?tab=cards'), style: { marginTop: '14px', background: 'rgba(255,255,255,.15)', color: '#fff', borderColor: 'rgba(255,255,255,.3)' } }, icon('card', 16), t('home.cards_due', { n: d.flashcards_due })) : null),
    h('div.section.grid.cols-2',
      d.today ? h('a.card.card-link', { href: link(`/lesson/${d.today.lesson_id}`) },
        h('div.eyebrow', t('home.today')), h('h3', d.today.title), h('p.muted', `${d.today.path_title} · ${t('learn.minutes', { n: d.today.minutes })}`),
        h('span.btn.primary.sm', icon('play', 16), t('home.start'))) : h('div.card', h('div.eyebrow', t('home.today')), h('p', t('home.all_done'))),
      h('div.card', h('div.eyebrow', t('home.paths')),
        h('ul.list', d.paths.map((p) => h('li', h('a', { href: link(`/learn/${p.slug}`), style: { fontWeight: 600 } }, p.title), p.private ? h('span.status-chip.private', { style: { marginLeft: '8px' } }, t('learn.private')) : null,
          h('div.row', { style: { marginTop: '6px' } }, h('div.progress', { style: { flex: 1 }, role: 'progressbar', 'aria-valuenow': p.percent, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': p.title }, h('i', { style: { width: `${p.percent}%` } })),
            h('span.small.muted', `${p.completed}/${p.lessons}`))))))),
    h('section.section', sectionHead(t('home.traditions'), h('a', { href: link('/trust') }, t('nav.trust'))),
      h('div.grid.cols-4', d.traditions.map((tr) => h('a.trad-tile', { href: link(`/tradition/${tr.slug}`), style: { '--tc': tr.color } },
        h('span.ti', icon(tr.icon, 22)), h('strong', tr.name), h('span', tr.short), h('span', t('trad.topics', { n: tr.topic_count })))))),
    d.featured.length ? h('section.section', sectionHead(t('home.featured')), h('div.grid.cols-2', d.featured.map(topicCard))) : null);
}

// ---------------------------------------------------------------- voice search
export function voiceButton(input, onResult) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  return h('button.icon-btn', { type: 'button', 'aria-label': t('search.voice'), title: t('search.voice'), style: { background: '#fff', color: 'var(--brand-ink)', width: '48px', height: '48px' }, onclick: () => {
    const r = new SR();
    r.lang = getLang() === 'hi' ? 'hi-IN' : 'en-IN';
    r.interimResults = false;
    toast(t('search.listening'), 'info', 2500);
    r.onresult = (e) => { const q = e.results[0][0].transcript; input.value = q; onResult(q); };
    r.onerror = (e) => toast(`${t('search.voice')}: ${e.error}`, 'error');
    r.start();
  } }, icon('mic', 20));
}

// ---------------------------------------------------------------- tradition
export async function traditionView({ slug }) {
  const d = await api(`/traditions/${slug}`);
  const tr = d.tradition;
  return h('div',
    h('div.row', h('span.ti', { style: { width: '52px', height: '52px', borderRadius: '14px', display: 'grid', placeItems: 'center', background: tr.color, color: '#fff' } }, icon(tr.icon, 28)),
      h('div', h('div.eyebrow', tr.region), h('h1', { style: { margin: 0 } }, tr.name))),
    d.overview ? h('div.section',
      draftBanner(d.overview.status), machineBanner(d.overview.lang_info),
      h('div.prose', (d.overview.summary_full || d.overview.summary_short || '').split(/\n+/).map((p) => h('p', p))),
      d.overview.practice_notes.map((n) => h('div.card.tight', { style: { marginTop: '12px' } }, n.title ? h('h3', n.title) : null, (n.body || '').split(/\n+/).map((p) => h('p', p)))),
      d.overview.research.length ? h('div.section', sectionHead(t('topic.research')), d.overview.research.map((c) => claimRow(c, { showTradition: false }))) : null,
      h('p', h('a', { href: link(`/topic/${d.overview.slug}`) }, `${t('trad.overview')} →`))) : null,
    d.paths.length ? h('section.section', sectionHead(t('home.paths')), h('div.grid.cols-2', d.paths.map((p) => h('a.card.tight.card-link', { href: link(`/learn/${p.slug}`) }, h('h3', p.title), h('p.small.muted', p.description))))) : null,
    h('section.section', sectionHead(t('trad.topics', { n: d.topics.length })), d.topics.length ? h('div.grid.cols-2', d.topics.map(topicCard)) : h('p.empty', '—')));
}

// ---------------------------------------------------------------- search (C5)
export async function searchView(params, query) {
  const q = query.get('q') || '';
  const filters = { evidence: query.get('evidence') || '', tradition: query.get('tradition') || '', tier: query.get('tier') || '' };
  const input = h('input', { type: 'search', value: q, placeholder: t('search.placeholder'), 'aria-label': t('search.title'), autofocus: true });
  const go = (patch = {}) => {
    const f = { ...filters, ...patch, q: patch.q ?? input.value };
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    navigate(`/search?${qs}`, { replace: true });
  };
  const sel = (key, label, options) => h('select', { 'aria-label': label, onchange: (e) => go({ [key]: e.target.value }) },
    h('option', { value: '' }, `${label}: ${t('filter.any')}`), options.map(([v, l]) => h('option', { value: v, selected: filters[key] === v }, l)));
  if (!state.traditions) { try { state.traditions = await api('/traditions'); } catch { /* ignore */ } }
  const results = h('div', { 'aria-live': 'polite' });
  const view = h('div',
    h('h1', t('search.title')),
    h('form.search-bar', { role: 'search', onsubmit: (e) => { e.preventDefault(); go(); } }, input, voiceButton(input, (v) => go({ q: v })), h('button.btn.primary', { type: 'submit' }, t('search.go'))),
    h('div.filters',
      sel('evidence', t('filter.evidence'), BADGE_ORDER.map((b) => [b, t(`badge.${b}`)])),
      sel('tradition', t('filter.tradition'), (state.traditions || []).map((tr) => [tr.slug, tr.name])),
      sel('tier', t('filter.tier'), ['A', 'B', 'C', 'D'].map((x) => [x, `${x} · ${t(`tier.${x}`)}`]))),
    results);
  if (!q) return view;
  const r = await api(`/search?${new URLSearchParams(Object.entries({ q, ...filters }).filter(([, v]) => v))}`);
  if (r.emergency) { showEmergency(r); results.append(h('p.muted', t('emergency.title'))); return view; }
  if (r.dose_guard) results.append(doseGuardCard(r.dose_guard));
  if (r.blocked_brand) results.append(h('div.banner.info', icon('info', 20), h('div', t('search.brand'))));
  if (!r.results.length) { results.append(h('p.empty', t('search.none'))); return view; }
  results.append(h('p.small.muted', `${t('search.results', { n: r.results.length })} · ${t('search.took', { ms: r.took_ms.toFixed(1) })}`));
  const top = r.results[0];
  if (r.top && top) {
    results.append(h('div.card', { style: { marginBottom: '20px' } },
      h('div.row', h('div.topic-icon', icon(top.icon || 'leaf', 22)), h('div', { style: { flex: 1 } },
        h('h2', { style: { margin: 0 } }, h('a', { href: link(`/topic/${top.slug}`) }, top.title)),
        top.matched ? h('div.matched', `${t('search.matched')}: `, h('b', top.matched.name), top.matched.tradition ? ` · ${tradInfo(top.matched.tradition).name}` : '', ` · ${top.matched.type}`) : null),
        top.status !== 'published' ? h('span.status-chip', { class: top.status }, top.status.replace('_', ' ')) : null),
      top.safety.length ? h('div', { style: { margin: '14px 0' } }, top.safety.map((c) => h('div.safety-card', icon('alert', 20), h('button', { onclick: () => openClaim(c.id) }, h('strong', `${t('badge.safety_alert')}: `), c.statement)))) : null,
      h('div.eyebrow', { style: { marginTop: '12px' } }, t('search.grouped')),
      r.groups.map((g) => h('div.group-row',
        h('div', tradChip(g.tradition), g.local_name ? h('div.small', { style: { marginTop: '6px' } }, h('b', g.local_name)) : null),
        h('div', g.claims.map((c) => h('div.row.tight', { style: { marginBottom: '6px' } }, badge(c.badge), tierChip(c.tier), h('a', { href: '#', onclick: (e) => { e.preventDefault(); openClaim(c.id); } }, c.statement))))))));
  }
  const rest = r.top ? r.results.slice(1) : r.results;
  if (rest.length) {
    results.append(sectionHead(r.top ? t('search.other') : t('search.results', { n: rest.length })));
    results.append(h('div.grid.cols-2', rest.map((x) => h('div',
      topicCard(x),
      x.safety.length ? h('div.small', { style: { color: 'var(--safety-ink)', marginTop: '4px' } }, `⚠ ${x.safety[0].statement}`) : null,
      x.via ? h('div.small.muted', `${t('search.matched')}: ${x.matched?.name}`) : null))));
  }
  return view;
}

// ---------------------------------------------------------------- topic page (C6)
function narrationParagraphs(tp) {
  const depth = state.ctx.prefs.depth || 'student';
  const paras = [tp.title + (tp.tagline ? `. ${tp.tagline}` : '')];
  if (tp.safety.length) paras.push(...tp.safety.map((c) => `${t('badge.safety_alert')}: ${c.statement}`));
  paras.push(...(depth === 'curious' ? [tp.summary_short] : (tp.summary_full || tp.summary_short || '').split(/\n+/)).filter(Boolean));
  for (const c of tp.research) paras.push(`${t(`badge.${c.badge}`)}. ${c.statement}`);
  return paras;
}

export async function topicView({ slug }) {
  const tp = await api(`/topics/${encodeURIComponent(slug)}`);
  const depth = state.ctx.prefs.depth || 'student';
  const ref = `topic:${slug}:${getLang()}`;
  const transcript = h('div');
  const transcriptWrap = h('section.section.card.hidden', h('div.eyebrow', t('player.transcript')), transcript);
  const listen = async () => {
    const paras = narrationParagraphs(tp);
    renderTranscriptInto(transcript, paras, ref);
    transcriptWrap.classList.remove('hidden');
    const lang = state.ctx.prefs.listening_lang || getLang();
    await narrator.load({ title: tp.title, ref, paragraphs: paras, lang,
      fallback: async () => narrationParagraphs(await (await fetch(`/api/v1/topics/${encodeURIComponent(slug)}?ws=${state.ws}&lang=en`, { headers: { 'X-Workspace': state.ws, 'X-Lang': 'en' } })).json()) });
    narrator.play();
    transcriptWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  let saved = tp.saved;
  const saveBtn = h('button.btn', { 'aria-pressed': String(saved), onclick: async () => {
    try {
      if (saved) await api(`/library/topic/${encodeURIComponent(slug)}`, { method: 'DELETE' }); else await api('/library', { method: 'POST', body: { object_type: 'topic', object_ref: slug } });
      saved = !saved; saveBtn.setAttribute('aria-pressed', String(saved)); saveBtn.lastChild.textContent = saved ? t('topic.saved') : t('topic.save');
    } catch (e) { showError(e); }
  } }, icon('bookmark', 18), h('span', saved ? t('topic.saved') : t('topic.save')));
  const hasCompare = tp.kind === 'condition' || tp.research.some((c) => c.condition);
  const compareTarget = tp.kind === 'condition' ? slug : tp.research.find((c) => c.condition)?.condition;
  const names = tp.names.filter((n) => n.name.toLowerCase() !== tp.title.toLowerCase());
  const reviewer = tp.reviews.find((r) => r.decision === 'approve');
  const researchClaims = tp.research;

  const view = h('article',
    draftBanner(tp.status), machineBanner(tp.lang_info), tp.serious_condition ? seriousBanner() : null,
    h('header.topic-head',
      h('div.row.tight', h('span.eyebrow', { style: { margin: 0 } }, t(`kind.${tp.kind}`)), tp.flagship ? h('span.chip', icon('star', 14), 'Flagship') : null, tp.private ? h('span.status-chip.private', t('topic.private')) : null),
      h('h1', tp.title),
      tp.scientific_name ? h('div.sci', tp.scientific_name) : null,
      tp.tagline ? h('p', { style: { fontSize: '1.15rem', color: 'var(--ink-2)', margin: 0 } }, tp.tagline) : null,
      h('div.row.tight', tp.traditions.map((x) => tradChip(x))),
      names.length ? h('div', h('div.small.muted', { style: { marginBottom: '6px' } }, t('topic.names')), h('div.names', names.slice(0, 14).map((n) => h('span.name-chip', { lang: n.language || undefined },
        n.name, h('small', [n.tradition ? tradInfo(n.tradition).name : null, n.name_type].filter(Boolean).join(' · ')))))) : null),
    // 1. Safety alerts first
    tp.safety.length ? h('section.section', { 'aria-labelledby': 'safety-h' }, h('h2#safety-h', { style: { fontSize: '1.2rem' } }, t('topic.safety')),
      tp.safety.map((c) => h('div.safety-card', icon('alert', 22), h('button', { onclick: () => openClaim(c.id), 'aria-label': `${t('badge.safety_alert')}: ${c.statement}` },
        h('div.row.tight', badge('safety_alert'), tierChip(c.tier)), h('div', { style: { marginTop: '6px', fontWeight: 600 } }, c.statement))))) : null,
    // 2. Actions
    h('div.actionbar', { role: 'toolbar', 'aria-label': 'Topic actions' },
      h('button.btn.primary', { onclick: listen, 'data-action': 'listen' }, icon('play', 18), t('topic.listen')),
      saveBtn,
      hasCompare ? h('a.btn', { href: link(`/compare?condition=${encodeURIComponent(compareTarget)}`) }, icon('compare', 18), t('topic.compare')) : null,
      h('a.btn', { href: link(`/map?topic=${encodeURIComponent(slug)}`) }, icon('map', 18), t('topic.map')),
      h('button.btn', { onclick: () => noteDialog('topic', slug, [t('topic.summary'), t('topic.classical'), t('topic.research')]) }, icon('note', 18), t('topic.note')),
      h('button.btn', { onclick: () => { const sel = String(window.getSelection() || '').trim(); flashcardDialog(sel ? `${tp.title}: ?` : `${tp.title}?`, sel || tp.summary_short, { source_type: 'topic', source_ref: slug }); } }, icon('card', 18), t('topic.card')),
      h('button.btn', { onclick: async (e) => { await downloadOffline([`/topics/${encodeURIComponent(slug)}`], `topic:${slug}`); e.currentTarget.lastChild.textContent = t('topic.offline.done'); } }, icon('download', 18), h('span', t('topic.offline')))),
    // 3. Summary
    h('section.section', h('h2', { style: { fontSize: '1.4rem' } }, t('topic.summary')),
      h('div.prose', (depth === 'curious' ? [tp.summary_short] : (tp.summary_full || tp.summary_short || '').split(/\n+/)).filter(Boolean).map((p) => h('p', p)))),
    transcriptWrap,
    // 4. Classical source
    tp.classical.length && depth !== 'curious' ? h('section.section', h('h2', { style: { fontSize: '1.4rem' } }, t('topic.classical')),
      tp.classical.map((c) => h('div.classical', { style: { marginBottom: '12px' } },
        h('div.row.tight', { style: { marginBottom: '10px' } }, tradChip(c.tradition), c.source ? tierChip(c.source.tier, { long: true }) : null),
        c.original_script_text ? h('div.orig', { lang: /[ऀ-ॿ]/.test(c.original_script_text) ? 'sa' : undefined }, c.original_script_text) : null,
        c.transliteration ? h('div.translit', c.transliteration) : null,
        c.translation ? h('div.trans', h('span.small.muted', `${t('topic.translation')}: `), c.translation) : null,
        h('div.small.muted', { style: { marginTop: '10px' } }, c.source ? (c.source.url ? h('a', { href: c.source.url, target: '_blank', rel: 'noopener noreferrer' }, c.source.citation) : c.source.citation) : null, c.locator ? ` · ${c.locator}` : '')))) : null,
    // 5. Monographs
    tp.monographs.length && depth !== 'curious' ? h('section.section', h('h2', { style: { fontSize: '1.4rem' } }, t('topic.monographs')),
      h('ul.list.card.tight', tp.monographs.map((m) => h('li', h('div', m.text), m.source ? h('div.small.muted.row.tight', tierChip(m.source.tier), m.source.url ? h('a', { href: m.source.url, target: '_blank', rel: 'noopener noreferrer' }, m.source.citation) : m.source.citation, m.locator ? ` · ${m.locator}` : '') : null)))) : null,
    // 6. Research
    h('section.section', h('h2', { style: { fontSize: '1.4rem' } }, t('topic.research')),
      researchClaims.length ? researchClaims.map((c) => h('div', claimRow(c), depth === 'researcher' && c.rationale ? h('p.small.muted', { style: { margin: '6px 4px 0' } }, c.rationale) : null)) : h('p.muted', t('topic.no_claims'))),
    tp.practice_notes.length && depth !== 'curious' ? h('section.section', h('h2', { style: { fontSize: '1.4rem' } }, t('topic.notes')),
      tp.practice_notes.map((n) => h('div.card.tight', { style: { marginBottom: '10px' } }, n.tradition ? tradChip(n.tradition) : null, n.title ? h('h3', { style: { marginTop: '8px' } }, n.title) : null, h('div.prose', (n.body || '').split(/\n+/).map((p) => h('p', p)))))) : null,
    tp.related.length ? h('section.section', h('h2', { style: { fontSize: '1.4rem' } }, t('topic.related')), h('div.grid.cols-2', tp.related.map(topicCard))) : null,
    h('footer.reviewed',
      reviewer ? h('span', icon('check', 16), ' ', t('topic.reviewed', { name: reviewer.reviewer_name }), ` · ${fmtDate(reviewer.created_at)}`) : null,
      reviewer?.seeded ? h('span.chip', t('topic.seeded_review')) : null,
      h('span', t('topic.version', { v: tp.version })),
      tp.published_at ? h('span', t('topic.updated', { d: fmtDate(tp.updated_at) })) : null,
      h('span.mono', `origin: ${tp.origin}`),
      tp.codes?.wikidata ? h('a', { href: `https://www.wikidata.org/wiki/${tp.codes.wikidata}`, target: '_blank', rel: 'noopener noreferrer' }, `Wikidata ${tp.codes.wikidata}`) : null));
  return view;
}

function renderTranscriptInto(container, paras, ref) { narrator.renderTranscript?.(container, paras, ref); }

export function noteDialog(type, ref, sections) {
  const sel = h('select', { 'aria-label': t('notes.section') }, sections.map((s) => h('option', { value: s }, s)));
  const anchor = String(window.getSelection() || '').trim().slice(0, 280);
  const ta = h('textarea', { placeholder: t('notes.ph'), 'aria-label': t('notes.add') });
  openPanel('dialog', t('notes.add'), h('div',
    anchor ? h('blockquote.small.muted', { style: { borderLeft: '3px solid var(--accent)', margin: '0 0 12px', paddingLeft: '10px' } }, anchor) : null,
    h('label.field', h('span', t('notes.section')), sel), h('label.field', h('span', t('notes.add')), ta),
    h('div.row', h('button.btn.primary', { onclick: async () => {
      try {
        const r = await api('/notes', { method: 'POST', body: { object_type: type, object_ref: ref, section: sel.value, anchor_text: anchor, body: ta.value } });
        closeOverlay(); toast(t('notes.saved'));
        if (r.emergency) showEmergency(r);
      } catch (e) { showError(e); }
    } }, t('common.save')), h('button.btn', { onclick: closeOverlay }, t('common.cancel')))));
}

// ---------------------------------------------------------------- compare (C7)
export async function compareView(params, query) {
  const cond = query.get('condition') || 'insomnia';
  const d = await api(`/compare?condition=${encodeURIComponent(cond)}`);
  if (!state.traditions) { try { state.traditions = await api('/traditions'); } catch { /* ignore */ } }
  const picker = h('select', { 'aria-label': t('compare.pick'), onchange: (e) => navigate(`/compare?condition=${encodeURIComponent(e.target.value)}`, { replace: true }) },
    d.conditions.map((c) => h('option', { value: c.slug, selected: c.slug === cond }, c.title)));
  const ws = state.ctx.workspace;
  return h('div',
    h('div.print-only', h('h2', `${ws.name} · MediWish`), h('p.small', t('compare.handout'))),
    h('div.row', h('h1', { style: { margin: 0, flex: 1 } }, t('compare.title')), h('button.btn.no-print', { onclick: () => window.print() }, icon('download', 18), t('compare.print'))),
    h('div.row.no-print', { style: { margin: '12px 0' } }, h('label', { style: { fontWeight: 600 } }, t('compare.pick')), picker),
    h('h2', { style: { marginTop: '20px' } }, d.title),
    d.serious_condition ? seriousBanner() : null,
    h('p.small.muted', t('compare.sorted')),
    d.rows.length ? null : h('p.empty', t('topic.no_claims')),
    h('div.compare-table', h('table.data',
      h('thead', h('tr', h('th', t('compare.approach')), h('th', t('compare.tradition')), h('th', t('compare.evidence')), h('th', t('compare.tier')), h('th', t('compare.claim')))),
      h('tbody', d.rows.map((r) => h('tr.clickable', { tabindex: '0', onclick: () => openClaim(r.id), onkeydown: (e) => { if (e.key === 'Enter') openClaim(r.id); } },
        h('td', h('strong', r.approach_topic ? h('a', { href: link(`/topic/${r.approach_topic}`), onclick: (e) => e.stopPropagation() }, r.approach) : r.approach)),
        h('td', tradChip(r.tradition, { href: false })), h('td', badge(r.badge)), h('td', tierChip(r.tier, { long: true })),
        h('td', r.statement, h('div.small.muted.print-only', (r.sources || []).map((s) => s.citation).join(' | ')))))))),
    h('div.compare-cards', d.rows.map((r) => claimRow(r))),
    h('p.small.muted', { style: { marginTop: '16px' } }, t('footer.notice')));
}

// ---------------------------------------------------------------- trust framework
export function trustView() {
  const rules = [
    'A claim cannot be published with zero linked sources.',
    'Authenticity tier and evidence badge are separate columns; neither is computed from the other.',
    'Strong and Moderate need an evidence reviewer approval; Safety alerts need a safety reviewer.',
    'A copy linter blocks cure language ("cures", "guaranteed", "miracle", "proven to treat").',
    'No numeric dose for personal use may appear in learner-facing text.',
    'Every topic about a serious condition carries the "do not stop prescribed treatment" notice.',
  ];
  const rulesHi = [
    'बिना स्रोत के कोई दावा प्रकाशित नहीं हो सकता।',
    'प्रामाणिकता टियर और साक्ष्य बैज अलग-अलग हैं; कोई भी दूसरे से गणना नहीं होता।',
    'मज़बूत और मध्यम के लिए साक्ष्य समीक्षक की स्वीकृति; सुरक्षा चेतावनी के लिए सुरक्षा समीक्षक की।',
    'इलाज के दावे वाली भाषा ("ठीक कर देता है", "गारंटी", "चमत्कार") प्रकाशन से पहले रोकी जाती है।',
    'सीखने वाले के लिए किसी भी पाठ में व्यक्तिगत खुराक नहीं हो सकती।',
    'गंभीर स्थिति के हर विषय पर "निर्धारित उपचार बंद न करें" सूचना अपने आप आती है।',
  ];
  const hi = getLang() === 'hi';
  return h('div',
    h('h1', t('trust.title')), h('p.prose', t('trust.intro')),
    h('div.grid.cols-2.section',
      h('div.card', h('div.eyebrow', t('trust.scale1')), h('p', t('trust.scale1.d')),
        h('ul.list', ['A', 'B', 'C', 'D'].map((x) => h('li.row', tierChip(x), h('div', { style: { flex: 1 } }, h('strong', t(`tier.${x}`)), h('div.small.muted', t(`tier.${x}.d`))))),
          h('li.row', h('span.tier.X', '×'), h('div', { style: { flex: 1 } }, h('strong', hi ? 'बहिष्कृत' : 'Excluded'), h('div.small.muted', hi ? 'विज्ञापन, उत्पाद पृष्ठ, गुमनाम दावे। कभी नहीं दिखाए जाते; डेटाबेस इन्हें अस्वीकार करता है।' : 'Marketing, product pages, anonymous claims, testimonials. Never displayed; the database rejects them.'))))),
      h('div.card', h('div.eyebrow', t('trust.scale2')), h('p', t('trust.scale2.d')),
        h('ul.list', BADGE_ORDER.map((b) => h('li.row', h('div', { style: { minWidth: '140px' } }, badge(b)), h('div.small', { style: { flex: 1 } }, t(`badge.${b}.d`))))))),
    h('section.section.card', h('h2', { style: { fontSize: '1.3rem' } }, t('trust.rules')), h('ol', (hi ? rulesHi : rules).map((r) => h('li', { style: { marginBottom: '6px' } }, r)))),
    h('section.section.card', h('h2', { style: { fontSize: '1.3rem' } }, hi ? 'उदाहरण: हल्दी' : 'Example: turmeric'),
      h('p', hi ? 'आयुर्वेद में हरिद्रा का वर्णन भावप्रकाश निघण्टु में है (टियर B, पारंपरिक उपयोग)। घुटने के दर्द पर छोटे अध्ययन हैं (टियर A समीक्षा, सीमित)। रक्त पतला करने वाली दवाओं के साथ जोखिम (सुरक्षा चेतावनी) सबसे पहले दिखाया जाता है।' : 'Ayurveda describes haridra in the Bhavaprakasha Nighantu (tier B, Traditional use). Small trials have studied knee pain (tier A review, Limited). The risk with blood thinners (Safety alert) is always shown first.'),
      h('a.btn', { href: link('/topic/turmeric') }, hi ? 'हल्दी खोलें' : 'Open Turmeric')));
}

export function privacyView() {
  const hi = getLang() === 'hi';
  const items = hi ? [
    'हम केवल प्रदर्शन नाम, वैकल्पिक ईमेल (आमंत्रण स्वीकार करते समय) और आपकी पसंद (भाषा, आवाज़, गति, गहराई) रखते हैं।',
    'हम कोई स्वास्थ्य डेटा, लक्षण या निदान नहीं माँगते और नहीं रखते।',
    'उपयोग आँकड़े (खोज, देखे गए विषय, सुनने के मिनट) केवल इस वर्कस्पेस के डेमो विश्लेषण के लिए हैं।',
    'डेमो पर्सोना साझा खाते हैं; उनके नोट्स और फ़्लैशकार्ड रात में रीसेट होते हैं।',
    'वर्कस्पेस की समाप्ति के बाद सीखने वालों का डेटा हटा दिया जाता है और विश्लेषण गुमनाम कर दिए जाते हैं।',
  ] : [
    'We store only a display name, an optional email (when you accept an invite) and your preferences (language, voice, speed, depth).',
    'We never ask for or store health data, symptoms or diagnoses.',
    'Usage events (searches, topics viewed, listening minutes) are used only for this workspace\'s demo analytics.',
    'Demo personas are shared accounts; their notes and flashcards are reset nightly.',
    'When a workspace expires, learner data is deleted and analytics are anonymised.',
  ];
  return h('div.prose', h('h1', t('privacy.title')), h('ul', items.map((i) => h('li', i))), h('p.muted', t('footer.more')));
}

export function isOfflineNotice() { return isOffline() ? h('div.banner.offline', icon('info', 20), h('div', t('offline.banner'))) : null; }
