// Client admin (C13): analytics, branding, content toggles, private paths, people and invites, feedback, reset.
// Staff screens are English only (the plan localises learner screens).
import { h, icon, t, api, link, state, navigate, toast, showError, openPanel, closeOverlay, fmtDate } from '../core.js';
import { refreshContext, applyBranding } from '../app.js';

const TABS = [['analytics', 'Analytics', 'chart'], ['branding', 'Branding', 'edit'], ['content', 'Content', 'book'], ['paths', 'Private paths', 'scroll'],
  ['people', 'People & invites', 'user'], ['feedback', 'Feedback', 'note'], ['reset', 'Reset', 'refresh']];

export async function adminView(params, query) {
  const tab = query.get('tab') || 'analytics';
  const body = h('div.section');
  const view = h('div',
    h('div.row', h('h1', { style: { margin: 0, flex: 1 } }, `${state.ctx.workspace.name} · Admin`), h('span.chip', icon('key', 14), state.ctx.role || 'admin')),
    h('div.tabs.admin-tabs', { role: 'tablist' }, TABS.map(([k, label, ic]) => h('a.tab', { role: 'tab', 'aria-selected': String(k === tab), href: link(`/admin?tab=${k}`) }, icon(ic, 16), label))),
    body);
  const renderers = { analytics, branding, content: contentTab, paths: pathsTab, people, feedback, reset };
  body.append(await (renderers[tab] || analytics)(query));
  return view;
}

// ---------------------------------------------------------------- analytics
async function analytics(query) {
  const days = Number(query.get('days')) || 30;
  const d = await api(`/admin/analytics?days=${days}`);
  const kpi = (label, value, ic) => h('div.kpi', icon(ic, 20), h('div.kpi-v', String(value)), h('div.kpi-l', label));
  const max = Math.max(1, ...d.daily.map((x) => x.events));
  const bars = h('div.bars', { role: 'img', 'aria-label': `Daily events over ${days} days` }, d.daily.map((x) => h('div.bar', { title: `${x.day}: ${x.events} events, ${x.users} users`, style: { height: `${Math.max(4, (x.events / max) * 100)}%` } })));
  const table = (title, rows, col) => h('div.card', h('h3', title), rows.length ? h('table.data', h('tbody', rows.map((r) => h('tr', h('td', col(r)), h('td.num', String(r.n)))))) : h('p.muted.small', 'No data yet'));
  return h('div',
    h('div.row', h('div.segmented', [7, 30, 90].map((n) => h('button', { 'aria-pressed': String(n === days), onclick: () => navigate(`/admin?tab=analytics&days=${n}`, { replace: true }) }, `${n} days`))),
      h('div.spacer'), h('a.btn.sm', { href: `/api/v1/admin/analytics.csv?ws=${state.ws}`, download: '', 'data-native': '1' }, icon('download', 16), 'Export events CSV')),
    h('div.kpis', { style: { marginTop: '16px' } },
      kpi('Active users', d.active_users, 'user'), kpi('Searches', d.searches, 'search'), kpi('Topic views', d.topic_views, 'book'),
      kpi('Listening minutes', d.listening_minutes, 'play'), kpi('Lessons completed', d.lessons_completed, 'check'), kpi('Compare views', d.compare_views, 'compare'),
      kpi('Emergency cards shown', d.emergency_cards, 'alert'), kpi('Feedback items', d.feedback, 'note')),
    h('div.card.section', h('h3', 'Activity per day'), d.daily.length ? bars : h('p.muted.small', 'No activity yet. Run the guided demo to generate some.'),
      d.daily.length ? h('div.row.small.muted', h('span', d.daily[0].day), h('div.spacer'), h('span', d.daily[d.daily.length - 1].day)) : null),
    h('div.grid.cols-2.section',
      table('Top topics', d.top_topics, (r) => h('a', { href: link(`/topic/${r.ref}`) }, r.ref)),
      table('Top searches', d.top_searches, (r) => h('a', { href: link(`/search?q=${encodeURIComponent(r.ref)}`) }, r.ref))),
    h('p.small.muted', 'Analytics hold no health data: only event type, a topic or search reference, and a pseudonymous user id. Kept when the demo data is reset.'));
}

// ---------------------------------------------------------------- branding
async function branding() {
  const w = await api('/admin/workspace');
  const name = h('input', { value: w.name, maxlength: 80, 'aria-label': 'Workspace name' });
  const welcome = h('input', { value: w.welcome_message || '', maxlength: 200, 'aria-label': 'Welcome message' });
  const p1 = h('input', { type: 'color', value: w.primary_color, 'aria-label': 'Primary colour' });
  const p2 = h('input', { type: 'color', value: w.accent_color, 'aria-label': 'Accent colour' });
  const preview = () => applyBranding({ ...state.ctx.workspace, primary_color: p1.value, accent_color: p2.value });
  p1.addEventListener('input', preview); p2.addEventListener('input', preview);
  const logoImg = h('img.logo-preview', { src: w.logo_url || '/icons/icon.svg', alt: 'Current logo' });
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': 'Upload logo', onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 1024 * 1024) return toast('Logo must be under 1 MB', 'error');
    const data = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); });
    try { const r = await api('/admin/logo', { method: 'POST', body: { data_base64: data } }); logoImg.src = r.logo_url; await refreshContext(); toast('Logo updated'); } catch (err) { showError(err); }
  } });
  const save = async () => {
    try {
      await api('/admin/workspace', { method: 'PUT', body: { name: name.value, welcome_message: welcome.value, primary_color: p1.value, accent_color: p2.value } });
      await refreshContext(); toast('Branding saved');
    } catch (e) { showError(e); }
  };
  return h('div.grid.cols-2',
    h('div.card',
      h('label.field', h('span', 'Workspace name'), name),
      h('label.field', h('span', 'Welcome message (shown on the home screen)'), welcome),
      h('div.row', h('label.field', h('span', 'Primary colour'), p1), h('label.field', h('span', 'Accent colour'), p2)),
      h('p.small.muted', 'Colours preview live. Text contrast is adjusted automatically; pick a darker primary if the header looks washed out.'),
      h('label.field', h('span', 'Logo (PNG, JPEG or WebP, under 1 MB)'), logoImg, file),
      h('button.btn.primary', { onclick: save }, 'Save branding')),
    h('div.card', h('h3', 'Workspace links'),
      h('ul.list.small', Object.entries(w.urls).map(([k, v]) => h('li', h('strong', k.replace('_', ' ')), h('br'), h('code', v)))),
      h('p.small.muted', 'Subdomain links work on a laptop with *.demo.localhost (Chrome, Edge and Firefox resolve it automatically). Path links work everywhere.'),
      h('p.small', `Expires ${fmtDate(w.expires_at)}`)));
}

// ---------------------------------------------------------------- content toggles
async function contentTab() {
  const w = await api('/admin/workspace');
  const tradNames = Object.fromEntries((state.traditions || await api('/traditions').catch(() => [])).map((x) => [x.slug, x.name]));
  const chosen = new Set(w.enabled_traditions);
  const langs = new Set(w.languages);
  const toggles = { draft_preview: w.draft_preview, guided_demo: w.guided_demo, reset_nightly: w.reset_nightly };
  const region = h('select', { 'aria-label': 'Region' }, ['IN', 'US', 'CA', 'GB', 'EU', 'AU', 'AE', 'SG', 'CN', 'JP'].map((r) => h('option', { value: r, selected: r === w.region }, r)));
  const def = h('select', { 'aria-label': 'Default language' }, ['en', 'hi'].map((l) => h('option', { value: l, selected: l === w.default_language }, l === 'en' ? 'English' : 'हिन्दी')));
  const save = async () => {
    try {
      await api('/admin/workspace', { method: 'PUT', body: { enabled_traditions: [...chosen], languages: [...langs], default_language: def.value, region: region.value, ...toggles } });
      await refreshContext(); toast('Settings saved');
    } catch (e) { showError(e); }
  };
  const check = (label, on, set, desc) => h('label.check', { style: { alignItems: 'flex-start' } }, h('input', { type: 'checkbox', checked: on, onchange: (e) => set(e.target.checked) }), h('span', h('strong', label), desc ? h('div.small.muted', desc) : null));
  return h('div.grid.cols-2',
    h('div.card', h('h3', 'Traditions shown to learners'),
      h('div.grid.cols-2', w.all_traditions.map((s) => check(tradNames[s] || s, chosen.has(s), (v) => (v ? chosen.add(s) : chosen.delete(s))))),
      h('p.small.muted', 'Modern medicine and safety alerts are always shown, whatever you choose here.')),
    h('div.card', h('h3', 'Languages and region'),
      check('English', langs.has('en'), (v) => (v ? langs.add('en') : langs.delete('en'))),
      check('हिन्दी (Hindi, machine draft)', langs.has('hi'), (v) => (v ? langs.add('hi') : langs.delete('hi'))),
      h('label.field', h('span', 'Default language'), def),
      h('label.field', h('span', 'Region (sets emergency numbers)'), region),
      h('h3', { style: { marginTop: '18px' } }, 'Demo options'),
      check('Show drafts to learners', toggles.draft_preview, (v) => { toggles.draft_preview = v; }, 'Draft topics appear with a yellow "Draft, not reviewed" banner.'),
      check('Guided demo panel', toggles.guided_demo, (v) => { toggles.guided_demo = v; }, 'Shows the presenter panel with the five-minute script.'),
      check('Reset learner data nightly', toggles.reset_nightly, (v) => { toggles.reset_nightly = v; }, 'Clears notes, flashcards and progress at the reset hour. Analytics are kept.'),
      h('button.btn.primary', { style: { marginTop: '12px' }, onclick: save }, 'Save settings')));
}

// ---------------------------------------------------------------- private paths
async function pathsTab() {
  const paths = await api('/admin/paths');
  const title = h('input', { placeholder: 'e.g. Herb-drug interactions for ward nurses', maxlength: 100, 'aria-label': 'Path title' });
  const desc = h('input', { placeholder: 'One sentence description', maxlength: 300, 'aria-label': 'Path description' });
  const lessons = h('div');
  const addLesson = () => {
    const n = lessons.children.length + 1;
    lessons.append(h('fieldset.card.tight.flat', { style: { marginBottom: '10px' } }, h('legend', `Lesson ${n}`),
      h('input.lt', { placeholder: 'Lesson title', maxlength: 120, 'aria-label': `Lesson ${n} title` }),
      h('textarea.lb', { placeholder: 'Lesson text. Leave a blank line between paragraphs. No doses and no cure language: the server checks.', rows: 5, 'aria-label': `Lesson ${n} text` }),
      h('input.ltopic', { placeholder: 'Optional linked topic slug, e.g. turmeric', maxlength: 80, 'aria-label': `Lesson ${n} topic` })));
  };
  addLesson();
  const create = async () => {
    try {
      const ls = [...lessons.children].map((f) => ({ title: f.querySelector('.lt').value, body: f.querySelector('.lb').value, topic: f.querySelector('.ltopic').value || null }));
      const r = await api('/admin/paths', { method: 'POST', body: { title: title.value, description: desc.value, lessons: ls } });
      toast('Private path created'); navigate(`/learn/${r.slug}`);
    } catch (e) { showError(e); }
  };
  return h('div.grid.cols-2',
    h('div.card', h('h3', 'Private paths in this workspace'),
      paths.length ? h('ul.list', paths.map((p) => h('li.row', h('a', { href: link(`/learn/${p.slug}`), style: { flex: 1 } }, p.title), h('span.small.muted', `${p.lessons} lessons`),
        h('button.btn.sm.danger', { onclick: async (e) => { if (!confirm(`Delete "${p.title}"?`)) return; await api(`/admin/paths/${p.slug}`, { method: 'DELETE' }); e.currentTarget.closest('li').remove(); } }, 'Delete')))) : h('p.muted', 'None yet.'),
      h('p.small.muted', 'Private paths are visible only inside this workspace. Other clients never see them.')),
    h('div.card', h('h3', 'Create a private path'), h('label.field', h('span', 'Title'), title), h('label.field', h('span', 'Description'), desc), lessons,
      h('div.row', h('button.btn.sm', { onclick: addLesson }, icon('plus', 16), 'Add lesson'), h('div.spacer'), h('button.btn.primary', { onclick: create }, 'Create path'))));
}

// ---------------------------------------------------------------- people & invites
async function people() {
  const [members, invites] = await Promise.all([api('/admin/members'), api('/admin/invites')]);
  const role = h('select', { 'aria-label': 'Invite role' }, ['learner', 'editor', 'viewer', 'workspace_admin'].map((r) => h('option', { value: r }, r.replace('_', ' '))));
  const label = h('input', { placeholder: 'Label, e.g. "Pilot nurses"', maxlength: 80, 'aria-label': 'Invite label' });
  const days = h('input', { type: 'number', min: 1, max: 90, value: 14, 'aria-label': 'Days valid', style: { width: '90px' } });
  const uses = h('input', { type: 'number', min: 1, max: 500, value: 25, 'aria-label': 'Maximum uses', style: { width: '90px' } });
  const out = h('div');
  const make = async () => {
    try {
      const r = await api('/admin/invites', { method: 'POST', body: { role: role.value, label: label.value, days: Number(days.value), max_uses: Number(uses.value) } });
      out.replaceChildren(h('div.banner.info', icon('key', 20), h('div', h('strong', 'Invite link (shown once):'), h('div', h('code', { style: { wordBreak: 'break-all' } }, r.url)),
        h('button.btn.sm', { style: { marginTop: '6px' }, onclick: () => { navigator.clipboard?.writeText(r.url); toast(t('common.copied')); } }, icon('copy', 14), t('common.copy')))));
    } catch (e) { showError(e); }
  };
  return h('div',
    h('div.card', h('h3', 'Members'), h('div.compare-table', h('table.data',
      h('thead', h('tr', h('th', 'Name'), h('th', 'Persona'), h('th', 'Role'), h('th', 'Last active'), h('th', ''))),
      h('tbody', members.map((m) => h('tr', h('td', m.display_name, m.email ? h('div.small.muted', m.email) : null), h('td', m.persona || '—'),
        h('td', h('select', { 'aria-label': `Role for ${m.display_name}`, onchange: async (e) => { try { await api(`/admin/members/${m.id}`, { method: 'PUT', body: { role: e.target.value } }); toast('Role updated'); } catch (err) { showError(err); } } },
          ['workspace_admin', 'editor', 'learner', 'viewer'].map((r) => h('option', { value: r, selected: r === m.role }, r.replace('_', ' '))))),
        h('td.small', m.last_active ? fmtDate(m.last_active) : '—'),
        h('td', m.id === state.ctx.user.id ? null : h('button.btn.sm.ghost', { onclick: async (e) => { if (!confirm(`Remove ${m.display_name}?`)) return; await api(`/admin/members/${m.id}`, { method: 'DELETE' }); e.currentTarget.closest('tr').remove(); } }, 'Remove')))))))),
    h('div.grid.cols-2.section',
      h('div.card', h('h3', 'Invite people'), h('label.field', h('span', 'Role'), role), h('label.field', h('span', 'Label'), label),
        h('div.row', h('label.field', h('span', 'Valid for (days)'), days), h('label.field', h('span', 'Max uses'), uses)),
        h('button.btn.primary', { onclick: make }, 'Create invite link'), out),
      h('div.card', h('h3', 'Invites'), invites.length ? h('ul.list.small', invites.map((i) => h('li.row',
        h('div', { style: { flex: 1 } }, h('strong', i.label || i.role), h('div.muted', `${i.role} · ${i.uses}/${i.max_uses} used · expires ${fmtDate(i.expires_at)}`)),
        i.revoked ? h('span.status-chip', 'revoked') : (i.expired ? h('span.status-chip', 'expired') : h('button.btn.sm.ghost', { onclick: async (e) => { await api(`/admin/invites/${i.id}`, { method: 'DELETE' }); e.currentTarget.replaceWith(h('span.status-chip', 'revoked')); } }, 'Revoke'))))) : h('p.muted.small', 'No invites yet.'))));
}

// ---------------------------------------------------------------- feedback
async function feedback() {
  const items = await api('/admin/feedback');
  return h('div',
    h('div.row', h('p.muted', { style: { flex: 1 } }, `${items.length} items`), h('a.btn.sm', { href: `/api/v1/admin/feedback.csv?ws=${state.ws}`, download: '', 'data-native': '1' }, icon('download', 16), 'Export CSV')),
    items.length ? h('ul.list.card', items.map((f) => h('li',
      h('div.row.tight', h('span.chip', f.kind), f.rating ? h('span.small', '★'.repeat(f.rating)) : null, h('span.small.muted', `${f.user || 'anonymous'} · ${fmtDate(f.at)} · ${f.page || ''}`)),
      h('p', { style: { margin: '6px 0' } }, f.message),
      f.snapshot ? h('details.small', h('summary', 'Page snapshot'), h('pre.mono', { style: { whiteSpace: 'pre-wrap', maxHeight: '200px', overflow: 'auto' } }, JSON.stringify(f.snapshot, null, 2))) : null))) : h('p.empty', 'No feedback yet. The feedback button is at the bottom right of every page.'));
}

// ---------------------------------------------------------------- reset
async function reset() {
  return h('div.card', { style: { maxWidth: '640px' } },
    h('h3', 'Reset demo data'),
    h('p', 'This clears learner notes, flashcards, saved items, progress and preferences in this workspace, removes private content added since the workspace was created, and restores the original settings and seeded private paths.'),
    h('p', h('strong', 'Kept: '), 'analytics events, feedback and the audit log, so you can still report on the demo.'),
    h('button.btn.danger', { onclick: async () => {
      if (!confirm(`Reset ${state.ctx.workspace.name}? This cannot be undone.`)) return;
      try { await api('/admin/reset', { method: 'POST' }); toast('Workspace reset'); await refreshContext(); navigate('/'); } catch (e) { showError(e); }
    } }, icon('refresh', 18), 'Reset this workspace now'));
}
