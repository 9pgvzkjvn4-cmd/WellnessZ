// Learning (C10), library and flashcards (C10), concept map (C9).
import { h, icon, t, api, link, state, navigate, toast, showError, openPanel, closeOverlay, fmtDate, fmtRelative, getLang } from '../core.js';
import { badge, tradChip, tradInfo, topicCard, openClaim, machineBanner, sectionHead, flashcardDialog } from '../components.js';
import * as narrator from '../narrator.js';
import { downloadOffline } from '../offline.js';
import { noteDialog } from './learner.js';

// ---------------------------------------------------------------- paths
export async function learnView() {
  const paths = await api('/paths');
  if (!state.traditions) { try { state.traditions = await api('/traditions'); } catch { /* ignore */ } }
  return h('div',
    h('h1', t('learn.title')),
    paths.length ? h('div.grid.cols-2', paths.map((p) => h('a.card.card-link', { href: link(`/learn/${p.slug}`) },
      h('div.row.tight', p.tradition ? tradChip(p.tradition, { href: false }) : null, h('span.chip', p.level), p.private ? h('span.status-chip.private', t('learn.private')) : null),
      h('h3', { style: { marginTop: '10px' } }, p.title), h('p.small.muted', p.description),
      h('div.row', h('div.progress', { style: { flex: 1 }, role: 'progressbar', 'aria-valuenow': p.percent, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': p.title }, h('i', { style: { width: `${p.percent}%` } })),
        h('span.small.muted', `${p.completed}/${p.lessons} ${t('learn.lessons')}`))))) : h('p.empty', '—'));
}

export async function pathView({ slug }) {
  const p = await api(`/paths/${encodeURIComponent(slug)}`);
  const done = p.lessons.filter((l) => l.completed).length;
  return h('div',
    h('a.small', { href: link('/learn') }, `← ${t('learn.title')}`),
    h('div.row.tight', { style: { marginTop: '12px' } }, p.tradition ? tradChip(p.tradition) : null, h('span.chip', p.level), p.private ? h('span.status-chip.private', t('learn.private')) : null),
    h('h1', p.title), h('p.prose', p.description),
    h('div.row', { style: { margin: '12px 0 20px' } },
      h('div.progress', { style: { flex: 1, maxWidth: '420px' } }, h('i', { style: { width: `${p.lessons.length ? Math.round((done / p.lessons.length) * 100) : 0}%` } })),
      h('span.small.muted', `${done}/${p.lessons.length}`),
      h('button.btn.sm', { onclick: () => downloadOffline([`/paths/${encodeURIComponent(slug)}`, ...p.lessons.map((l) => `/lessons/${l.id}`)], `path:${slug}`) }, icon('download', 16), t('topic.offline'))),
    h('ol.lesson-list', p.lessons.map((l) => h('li', h('a.card.tight.card-link.row', { href: link(`/lesson/${l.id}`) },
      h('span.lesson-num', { class: l.completed ? 'done' : '' }, l.completed ? icon('check', 16) : String(l.ord)),
      h('span', { style: { flex: 1 } }, h('strong', l.title), h('div.small.muted', t('learn.minutes', { n: l.minutes }), l.quiz_score != null ? ` · ${t('learn.quiz')}: ${l.quiz_score}%` : '')),
      icon('chev', 18))))));
}

// ---------------------------------------------------------------- lesson
export async function lessonView({ id }) {
  const l = await api(`/lessons/${encodeURIComponent(id)}`);
  const ref = `lesson:${l.id}:${getLang()}`;
  const transcript = h('div');
  const paras = [l.title, ...l.body];
  narrator.renderTranscript(transcript, paras, ref);
  let quizScore = l.progress?.quiz_score ?? null;
  const listen = async () => {
    await narrator.load({ title: l.title, ref, paragraphs: paras, lang: state.ctx.prefs.listening_lang || getLang(),
      fallback: async () => { const r = await fetch(`/api/v1/lessons/${l.id}?ws=${state.ws}&lang=en`, { headers: { 'X-Workspace': state.ws, 'X-Lang': 'en' } }); const en = await r.json(); return [en.title, ...en.body]; } });
    narrator.play();
  };
  const complete = async (btn) => {
    try {
      const r = await api(`/lessons/${l.id}/progress`, { method: 'POST', body: { percent: 100, completed: true, quiz_score: quizScore } });
      btn.replaceChildren(icon('check', 18), t('learn.completed')); btn.disabled = true;
      toast(r.path_complete ? t('learn.path_done') : t('learn.completed'));
    } catch (e) { showError(e); }
  };
  const completeBtn = h('button.btn.primary', { onclick: (e) => complete(e.currentTarget), disabled: !!l.progress?.completed_at, 'data-action': 'complete' },
    icon('check', 18), l.progress?.completed_at ? t('learn.completed') : t('learn.complete'));
  // Record reading progress once the reader has scrolled through most of the lesson.
  let reported = false;
  const onScroll = () => {
    if (reported) return;
    const pct = (window.scrollY + innerHeight) / document.body.scrollHeight;
    if (pct > 0.8) { reported = true; api(`/lessons/${l.id}/progress`, { method: 'POST', body: { percent: 80 } }).catch(() => {}); }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('mw:navigate', () => window.removeEventListener('scroll', onScroll), { once: true });

  return h('article',
    h('a.small', { href: link(`/learn/${l.path.slug}`) }, `← ${l.path.title}`),
    h('div.eyebrow', { style: { marginTop: '12px' } }, `${l.ord} / ${l.path.total} · ${t('learn.minutes', { n: l.minutes })}`),
    h('h1', l.title),
    l.machine_draft ? machineBanner({ machine_draft: true }) : (l.lang_shown !== getLang() ? machineBanner({ fallback: true }) : null),
    h('div.actionbar', { role: 'toolbar', 'aria-label': 'Lesson actions' },
      h('button.btn.primary', { onclick: listen, 'data-action': 'listen' }, icon('play', 18), t('topic.listen')),
      h('button.btn', { 'data-action': 'save', onclick: async (e) => { try { await api('/library', { method: 'POST', body: { object_type: 'lesson', object_ref: String(l.id) } }); e.currentTarget.lastChild.textContent = t('topic.saved'); toast(t('topic.saved')); } catch (err) { showError(err); } } }, icon('bookmark', 18), h('span', t('topic.save'))),
      h('button.btn', { 'data-action': 'card', onclick: () => { const sel = String(window.getSelection() || '').trim(); flashcardDialog(sel ? `${l.title}: ?` : `${l.title}?`, sel || l.body[0] || '', { source_type: 'lesson', source_ref: String(l.id) }); } }, icon('card', 18), t('topic.card')),
      h('button.btn', { onclick: () => noteDialog('lesson', String(l.id), [l.title]) }, icon('note', 18), t('topic.note')),
      h('button.btn', { 'data-action': 'offline', onclick: () => downloadOffline([`/lessons/${l.id}`], `lesson:${l.id}`) }, icon('download', 18), t('topic.offline'))),
    h('div.prose.lesson-body', transcript),
    l.topic ? h('section.section', h('div.eyebrow', t('topic.related')), topicCard(l.topic)) : null,
    l.quiz.length ? quizBlock(l.quiz, (s) => { quizScore = s; }) : null,
    h('div.row', { style: { marginTop: '28px', justifyContent: 'space-between' } },
      l.prev ? h('a.btn', { href: link(`/lesson/${l.prev}`) }, `← ${t('learn.prev')}`) : h('span'),
      completeBtn,
      l.next ? h('a.btn', { href: link(`/lesson/${l.next}`) }, `${t('learn.next')} →`) : h('a.btn', { href: link(`/learn/${l.path.slug}`) }, t('learn.back'))));
}

function quizBlock(quiz, onScore) {
  const answers = new Array(quiz.length).fill(null);
  const score = h('p.small', { 'aria-live': 'polite' });
  const update = () => {
    const answered = answers.filter((a) => a != null).length;
    if (answered === quiz.length) {
      const s = Math.round((answers.filter((a, i) => a === quiz[i].answer).length / quiz.length) * 100);
      score.textContent = `${t('learn.quiz')}: ${s}%`;
      onScore(s);
    }
  };
  return h('section.section.card', h('h2', { style: { fontSize: '1.3rem' } }, t('learn.quiz')),
    quiz.map((q, qi) => {
      const fb = h('div.small', { 'aria-live': 'polite' });
      return h('fieldset.quiz', h('legend', `${qi + 1}. ${q.q}`),
        q.options.map((o, oi) => h('label.check', h('input', { type: 'radio', name: `q${qi}`, value: String(oi), onchange: () => {
          answers[qi] = oi;
          const ok = oi === q.answer;
          fb.replaceChildren(h('strong', { style: { color: ok ? 'var(--ok, #15803d)' : 'var(--safety-ink)' } }, ok ? t('learn.correct') : t('learn.wrong')), q.explain ? ` ${q.explain}` : '');
          update();
        } }), h('span', o))), fb);
    }), score);
}

// ---------------------------------------------------------------- library
export async function libraryView(params, query) {
  const tab = query.get('tab') || 'saved';
  const d = await api('/library');
  const tabs = [['saved', t('library.saved'), d.items.length], ['notes', t('library.notes'), d.notes.length], ['cards', t('library.cards'), d.flashcards.due]];
  const body = h('div');
  const view = h('div', h('h1', t('library.title')),
    h('div.tabs', { role: 'tablist' }, tabs.map(([k, label, n]) => h('a.tab', { role: 'tab', 'aria-selected': String(k === tab), href: link(`/library?tab=${k}`) }, label, n ? h('span.count', String(n)) : null))),
    body);
  if (tab === 'saved') {
    if (!d.items.length) body.append(h('p.empty', t('library.empty')));
    body.append(h('div.grid.cols-2', d.items.map((i) => i.object_type === 'topic' ? topicCard(i.item)
      : h('a.card.tight.card-link', { href: link(`/lesson/${i.item?.id}`) }, h('div.eyebrow', i.item?.path?.title || ''), h('h3', i.item?.title || i.object_ref)))));
  } else if (tab === 'notes') {
    if (!d.notes.length) body.append(h('p.empty', t('library.empty')));
    body.append(h('ul.list.card', d.notes.map((n) => h('li',
      h('div.row.tight', h('a', { href: link(n.object_type === 'topic' ? `/topic/${n.object_ref}` : `/lesson/${n.object_ref}`), style: { fontWeight: 600 } }, n.object_ref), n.section ? h('span.chip', n.section) : null, h('span.small.muted', fmtDate(n.created_at)),
        h('div.spacer'), h('button.icon-btn', { 'aria-label': t('common.delete'), onclick: async (e) => { await api(`/notes/${n.id}`, { method: 'DELETE' }); e.currentTarget.closest('li').remove(); } }, icon('x', 16))),
      n.anchor_text ? h('blockquote.small.muted', { style: { borderLeft: '3px solid var(--accent)', margin: '6px 0', paddingLeft: '10px' } }, n.anchor_text) : null,
      h('p', { style: { margin: '6px 0 0', whiteSpace: 'pre-wrap' } }, n.body)))));
  } else {
    body.append(await reviewSession());
  }
  return view;
}

async function reviewSession() {
  const all = await api('/flashcards');
  const due = all.filter((c) => c.due_at <= new Date().toISOString());
  const wrap = h('div');
  const summary = h('p.small.muted', `${t('cards.due')}: ${due.length} · ${all.length} total`);
  wrap.append(summary);
  if (!all.length) { wrap.append(h('p.empty', t('cards.none'))); return wrap; }
  let i = 0;
  const stage = h('div');
  const showCard = () => {
    if (i >= due.length) {
      const next = all.filter((c) => !due.includes(c)).sort((a, b) => a.due_at.localeCompare(b.due_at))[0];
      stage.replaceChildren(h('div.card', h('p', t('cards.none')), next ? h('p.small.muted', `${t('cards.next_due')}: ${fmtDate(next.due_at)}`) : null));
      return;
    }
    const c = due[i];
    const back = h('div.flash-back.hidden', h('hr'), h('p', c.back));
    const grades = h('div.grade-row.hidden', [[1, 'again'], [2, 'hard'], [3, 'good'], [4, 'easy']].map(([g, k]) => h('button.btn', { 'data-grade': g, onclick: async () => {
      try { await api(`/flashcards/${c.id}/review`, { method: 'POST', body: { grade: g } }); i++; showCard(); } catch (e) { showError(e); }
    } }, h('strong', t(`cards.${k}`)), h('span.small.muted', c.preview?.[g] ? fmtRelative(c.preview[g]) : ''))));
    const showBtn = h('button.btn.primary', { onclick: () => { back.classList.remove('hidden'); grades.classList.remove('hidden'); showBtn.remove(); grades.querySelector('button')?.focus(); } }, t('cards.show'));
    stage.replaceChildren(h('div.card.flashcard', h('div.eyebrow', `${i + 1} / ${due.length}`), h('p', { style: { fontSize: '1.25rem', fontFamily: 'var(--font-display)' } }, c.front), back, showBtn, grades,
      h('button.btn.ghost.sm', { style: { marginTop: '10px' }, onclick: async () => { await api(`/flashcards/${c.id}`, { method: 'DELETE' }); due.splice(i, 1); showCard(); } }, t('common.delete'))));
  };
  showCard();
  wrap.append(stage);
  return wrap;
}

// ---------------------------------------------------------------- concept map (C9)
const REL_COLOR = { treats_traditionally: '#B45309', studied_for: '#2563EB', contains: '#64748B', related_concept: '#7C3AED', same_as_in_tradition: '#0D9488', interacts_with: '#DC2626' };

export async function mapView(params, query) {
  const center = query.get('topic') || '';
  const mode = query.get('view') || 'graph';
  const rel = query.get('rel') || '';
  const trad = query.get('tradition') || '';
  const d = await api(`/map${center ? `?topic=${encodeURIComponent(center)}&depth=2` : ''}`);
  if (!state.traditions) { try { state.traditions = await api('/traditions'); } catch { /* ignore */ } }
  let edges = d.edges.filter((e) => !rel || e.relation === rel);
  let nodes = d.nodes;
  if (trad) {
    const keep = new Set(nodes.filter((n) => !n.traditions.length || n.traditions.includes(trad)).map((n) => n.id));
    edges = edges.filter((e) => keep.has(e.from) && keep.has(e.to));
  }
  const used = new Set(edges.flatMap((e) => [e.from, e.to]));
  if (center) used.add(center);
  nodes = nodes.filter((n) => used.has(n.id));
  const go = (patch) => {
    const q = new URLSearchParams({ ...(center ? { topic: center } : {}), view: mode, ...(rel ? { rel } : {}), ...(trad ? { tradition: trad } : {}), ...patch });
    for (const [k, v] of [...q]) if (!v) q.delete(k);
    navigate(`/map?${q}`, { replace: true });
  };
  const centerLabel = d.nodes.find((n) => n.id === center)?.label;
  return h('div',
    h('div.row', h('h1', { style: { margin: 0, flex: 1 } }, t('map.title'), centerLabel ? h('span.muted', ` · ${centerLabel}`) : null),
      h('div.segmented', h('button', { 'aria-pressed': String(mode === 'graph'), onclick: () => go({ view: 'graph' }) }, t('map.graph')), h('button', { 'aria-pressed': String(mode === 'list'), onclick: () => go({ view: 'list' }) }, t('map.list')))),
    h('div.filters', { style: { margin: '12px 0' } },
      h('select', { 'aria-label': t('map.relation'), onchange: (e) => go({ rel: e.target.value }) }, h('option', { value: '' }, `${t('map.relation')}: ${t('filter.any')}`),
        Object.keys(REL_COLOR).map((r) => h('option', { value: r, selected: r === rel }, t(`rel.${r}`)))),
      h('select', { 'aria-label': t('filter.tradition'), onchange: (e) => go({ tradition: e.target.value }) }, h('option', { value: '' }, `${t('filter.tradition')}: ${t('filter.any')}`),
        (state.traditions || []).map((tr) => h('option', { value: tr.slug, selected: tr.slug === trad }, tr.name))),
      center ? h('a.btn.sm', { href: link('/map') }, t('map.all')) : null),
    h('div.legend.small', Object.entries(REL_COLOR).map(([r, c]) => h('span.row.tight', { style: { display: 'inline-flex', marginRight: '14px' } }, h('i', { style: { width: '18px', height: '3px', background: c, display: 'inline-block', borderRadius: '2px' } }), t(`rel.${r}`)))),
    mode === 'list' || !nodes.length ? mapList(nodes, edges, center) : mapGraph(nodes, edges, center),
    h('p.small.muted', t('map.legend')));
}

function mapList(nodes, edges, center) {
  const label = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const nodeLink = (id) => (label[id]?.topic ? h('a', { href: link(`/topic/${id}`) }, label[id]?.label || id) : h('span', label[id]?.label || id));
  if (!edges.length) return h('p.empty', '—');
  return h('div.compare-table', h('table.data',
    h('thead', h('tr', h('th', t('map.from')), h('th', t('map.relation')), h('th', t('map.to')), h('th', t('compare.evidence')))),
    h('tbody', [...edges].sort((a, b) => (a.from === center ? -1 : 0) - (b.from === center ? -1 : 0)).map((e) => h('tr',
      h('td', nodeLink(e.from)), h('td', h('span', { style: { color: REL_COLOR[e.relation] } }, t(`rel.${e.relation}`))), h('td', nodeLink(e.to)),
      h('td', e.claim_id ? h('button.linklike', { onclick: () => openClaim(e.claim_id) }, badge(e.badge)) : badge(e.badge)))))));
}

function mapGraph(nodes, edges, center) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 900; const H = Math.max(520, Math.min(900, 260 + nodes.length * 14));
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'map-svg'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${t('map.title')}: ${nodes.length} nodes, ${edges.length} links. ${t('map.list')} view gives the same information as a table.`);
  // Deterministic force layout (seeded positions on a circle, then iterate).
  const P = new Map();
  nodes.forEach((n, i) => {
    const a = (i / nodes.length) * Math.PI * 2;
    const r = n.id === center ? 0 : Math.min(W, H) * 0.35;
    P.set(n.id, { x: W / 2 + Math.cos(a) * r, y: H / 2 + Math.sin(a) * r, vx: 0, vy: 0, fixed: n.id === center });
  });
  const L = edges.map((e) => [P.get(e.from), P.get(e.to)]).filter(([a, b]) => a && b);
  for (let it = 0; it < 300; it++) {
    const arr = [...P.values()];
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const a = arr[i]; const b = arr[j];
      let dx = a.x - b.x; let dy = a.y - b.y; let d2 = dx * dx + dy * dy || 1;
      const f = 9000 / d2; const d = Math.sqrt(d2);
      dx /= d; dy /= d; a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const [a, b] of L) {
      const dx = b.x - a.x; const dy = b.y - a.y; const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - 150) * 0.02; a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
    }
    for (const p of arr) {
      p.vx += (W / 2 - p.x) * 0.004; p.vy += (H / 2 - p.y) * 0.004;
      if (!p.fixed) { p.x += Math.max(-20, Math.min(20, p.vx)); p.y += Math.max(-20, Math.min(20, p.vy)); }
      p.vx *= 0.5; p.vy *= 0.5;
      p.x = Math.max(70, Math.min(W - 70, p.x)); p.y = Math.max(30, Math.min(H - 30, p.y));
    }
  }
  const g = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
  const defs = g('defs', {});
  for (const [r, c] of Object.entries(REL_COLOR)) {
    const m = g('marker', { id: `arr-${r}`, viewBox: '0 0 10 10', refX: '22', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' });
    m.append(g('path', { d: 'M0 0L10 5L0 10z', fill: c })); defs.append(m);
  }
  svg.append(defs);
  for (const e of edges) {
    const a = P.get(e.from); const b = P.get(e.to);
    if (!a || !b) continue;
    const line = g('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: REL_COLOR[e.relation] || '#94A3B8', 'stroke-width': e.relation === 'interacts_with' ? 3 : 2, 'marker-end': `url(#arr-${e.relation})`, opacity: '.8' });
    if (e.relation === 'treats_traditionally') line.setAttribute('stroke-dasharray', '6 4');
    const tt = g('title', {}); tt.textContent = `${e.from} → ${t(`rel.${e.relation}`)} → ${e.to}`; line.append(tt);
    if (e.claim_id) { line.style.cursor = 'pointer'; line.addEventListener('click', () => openClaim(e.claim_id)); }
    svg.append(line);
  }
  for (const n of nodes) {
    const p = P.get(n.id);
    const via = edges.find((e) => e.to === n.id || e.from === n.id);
    const color = n.traditions.length ? tradInfo(n.traditions[0]).color : (REL_COLOR[via?.relation] || '#64748B');
    const grp = g('g', { class: 'map-node', tabindex: n.topic ? '0' : '-1', role: n.topic ? 'link' : 'img', 'aria-label': n.label, transform: `translate(${p.x},${p.y})` });
    grp.append(g('circle', { r: n.id === center ? 18 : (n.topic ? 12 : 8), fill: n.topic ? color : '#fff', stroke: color, 'stroke-width': '3' }));
    const tx = g('text', { y: n.id === center ? 34 : 26, 'text-anchor': 'middle', 'font-size': n.id === center ? '15' : '12.5', 'font-weight': n.topic ? '600' : '400', fill: 'currentColor' });
    tx.textContent = n.label.length > 26 ? `${n.label.slice(0, 25)}…` : n.label;
    grp.append(tx);
    if (n.topic) {
      grp.style.cursor = 'pointer';
      const open = () => navigate(`/map?topic=${encodeURIComponent(n.id)}`);
      grp.addEventListener('click', open);
      grp.addEventListener('dblclick', () => navigate(`/topic/${n.id}`));
      grp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') navigate(`/topic/${n.id}`); if (ev.key === ' ') { ev.preventDefault(); open(); } });
    }
    svg.append(grp);
  }
  return h('div.map-wrap', svg, h('p.small.muted', 'Click a node to re-centre, double-click (or Enter) to open the topic. Click a line to see the claim behind it.'));
}
