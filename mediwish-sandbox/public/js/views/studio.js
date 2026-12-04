// Content studio (C2): topic list, editor, claims, sources, reviews, publish checks, history, names, review queue, source register.
// Staff screens are English only.
import { h, icon, api, link, state, navigate, toast, showError, openPanel, closeOverlay, fmtDate } from '../core.js';
import { badge, tierChip, tradChip, BADGE_ORDER } from '../components.js';

const STATUS_LABEL = { draft: 'Draft', in_review: 'In review', published: 'Published', retired: 'Retired' };
const statusChip = (s) => h('span.status-chip', { class: s }, STATUS_LABEL[s] || s);

export async function studioView(params, query) {
  const tab = query.get('tab') || 'topics';
  const tabs = [['topics', 'Topics', 'book'], ['queue', 'Review queue', 'check'], ['sources', 'Source register', 'scroll'], ['issues', 'Reported issues', 'alert'], ['pipeline', 'AI pipeline log', 'flask']];
  const body = h('div.section');
  const roles = state.ctx.review_roles || [];
  const view = h('div',
    h('div.row', h('h1', { style: { margin: 0, flex: 1 } }, 'Content studio'),
      h('span.small.muted', `${state.ctx.user.display_name}`, roles.length ? ` · reviews as ${roles.join(', ').replace(/_/g, ' ')}` : '', state.ctx.can.edit_core ? ' · can edit core library' : ' · workspace-private content only')),
    h('div.tabs', { role: 'tablist' }, tabs.map(([k, label, ic]) => h('a.tab', { role: 'tab', 'aria-selected': String(k === tab), href: link(`/studio?tab=${k}`) }, icon(ic, 16), label))),
    body);
  const r = { topics: topicsTab, queue: queueTab, sources: sourcesTab, issues: issuesTab, pipeline: pipelineTab };
  body.append(await (r[tab] || topicsTab)(query));
  return view;
}

async function topicsTab(query) {
  const status = query.get('status') || '';
  const q = (query.get('q') || '').toLowerCase();
  const rows = (await api(`/studio/topics${status ? `?status=${status}` : ''}`)).filter((x) => !q || `${x.slug} ${x.title}`.toLowerCase().includes(q));
  const title = h('input', { placeholder: 'New topic title', maxlength: 100, 'aria-label': 'New topic title' });
  const kind = h('select', { 'aria-label': 'Kind' }, ['herb', 'condition', 'practice', 'concept', 'formula', 'mineral'].map((k) => h('option', { value: k }, k)));
  const priv = h('input', { type: 'checkbox', checked: true });
  const create = async () => {
    try { const r = await api('/studio/topics', { method: 'POST', body: { title: title.value, kind: kind.value, private: priv.checked } }); navigate(`/studio/topic/${r.slug}`); } catch (e) { showError(e); }
  };
  const search = h('input', { type: 'search', value: q, placeholder: 'Filter topics', 'aria-label': 'Filter topics', onchange: (e) => navigate(`/studio?tab=topics&q=${encodeURIComponent(e.target.value)}${status ? `&status=${status}` : ''}`, { replace: true }) });
  return h('div',
    h('div.row', search, h('div.segmented', ['', 'draft', 'in_review', 'published'].map((s) => h('button', { 'aria-pressed': String(s === status), onclick: () => navigate(`/studio?tab=topics${s ? `&status=${s}` : ''}`, { replace: true }) }, s ? STATUS_LABEL[s] : 'All')))),
    h('div.card.tight.row', { style: { margin: '14px 0' } }, title, kind,
      state.ctx.can.edit_core ? h('label.check', priv, 'Private to this workspace') : h('span.small.muted', 'Private to this workspace'),
      h('button.btn.primary', { onclick: create }, icon('plus', 16), 'New topic')),
    h('div.compare-table', h('table.data',
      h('thead', h('tr', h('th', 'Topic'), h('th', 'Kind'), h('th', 'Status'), h('th', 'Claims'), h('th', 'Origin'), h('th', 'Updated'))),
      h('tbody', rows.map((r) => h('tr.clickable', { tabindex: '0', onclick: () => navigate(`/studio/topic/${r.slug}`), onkeydown: (e) => { if (e.key === 'Enter') navigate(`/studio/topic/${r.slug}`); } },
        h('td', h('strong', r.title || r.slug), r.flagship ? h('span.chip', { style: { marginLeft: '6px' } }, 'flagship') : null, r.private ? h('span.status-chip.private', { style: { marginLeft: '6px' } }, 'private') : null,
          r.issues ? h('span.status-chip', { style: { marginLeft: '6px' } }, `${r.issues} issue${r.issues > 1 ? 's' : ''}`) : null, h('div.small.muted.mono', r.slug)),
        h('td', r.kind), h('td', statusChip(r.status)), h('td.num', String(r.claims)), h('td.small.mono', r.origin), h('td.small', fmtDate(r.updated_at))))))));
}

// ---------------------------------------------------------------- topic editor
export async function studioTopicView({ slug }) {
  const d = await api(`/studio/topics/${encodeURIComponent(slug)}`);
  const editable = d.can_edit && d.status === 'draft';
  const reload = () => window.dispatchEvent(new Event('mw:navigate'));
  const act = (path, body, msg) => async () => { try { await api(`/studio/topics/${encodeURIComponent(slug)}/${path}`, { method: 'POST', body }); toast(msg); reload(); } catch (e) { showProblems(e); } };
  const en = d.i18n.en || {}; const hi = d.i18n.hi || {};
  const field = (lang, key, label, area) => {
    const v = (lang === 'en' ? en : hi)[key] || '';
    const el = area ? h('textarea', { rows: key === 'summary_full' ? 7 : 3, disabled: !editable, 'data-lang': lang, 'data-key': key, lang }) : h('input', { value: v, disabled: !editable, 'data-lang': lang, 'data-key': key, lang });
    if (area) el.value = v;
    return h('label.field', h('span', label), el);
  };
  const form = h('div.grid.cols-2',
    h('div', h('h3', 'English'), field('en', 'title', 'Title'), field('en', 'tagline', 'Tagline'), field('en', 'summary_short', 'Short summary', true), field('en', 'summary_full', 'Full summary', true)),
    h('div', h('h3', 'हिन्दी ', h('span.status-chip', 'machine draft')), field('hi', 'title', 'शीर्षक'), field('hi', 'tagline', 'टैगलाइन'), field('hi', 'summary_short', 'संक्षिप्त सार', true), field('hi', 'summary_full', 'पूरा सार', true)));
  const serious = h('input', { type: 'checkbox', checked: d.serious_condition, disabled: !editable });
  const saveTopic = async () => {
    const body = { i18n: { en: {}, hi: {} }, serious_condition: serious.checked };
    form.querySelectorAll('[data-key]').forEach((el) => { body.i18n[el.dataset.lang][el.dataset.key] = el.value; });
    if (!Object.values(body.i18n.hi).some(Boolean)) delete body.i18n.hi;
    try { await api(`/studio/topics/${encodeURIComponent(slug)}`, { method: 'PUT', body }); toast('Saved'); reload(); } catch (e) { showError(e); }
  };
  const checks = h('div.card', h('h3', 'Publish checks'),
    d.checks.ok ? h('p', icon('check', 16), ' All hard rules pass.') : null,
    h('ul.list.small', d.checks.problems.map((p) => h('li', h('span.status-chip', { class: p.level === 'error' ? 'draft' : 'in_review' }, p.level), ' ', h('code', p.rule), ' ', p.message, p.claim_id ? h('span.muted', ` (${p.claim_id})`) : null))));
  const workflow = h('div.row',
    statusChip(d.status), h('span.small.muted', `v${d.version}`), d.published_at ? h('span.small.muted', `published ${fmtDate(d.published_at)}`) : null,
    d.review_due_at ? h('span.small.muted', `review due ${fmtDate(d.review_due_at)}`) : null, h('div.spacer'),
    d.can_edit && d.status === 'draft' ? h('button.btn', { onclick: act('submit', {}, 'Submitted for review') }, 'Submit for review') : null,
    d.can_edit && d.status === 'in_review' ? h('button.btn.primary', { onclick: act('publish', {}, 'Published') }, icon('check', 16), 'Publish') : null,
    d.can_edit && d.status !== 'draft' ? h('button.btn.ghost', { onclick: () => { const reason = prompt('Reason for moving back to draft?'); if (reason !== null) act('draft', { reason }, 'Moved to draft')(); } }, 'Back to draft') : null,
    d.status === 'published' && !d.private ? h('a.btn.ghost', { href: link(`/topic/${slug}`) }, 'View live') : h('a.btn.ghost', { href: link(`/topic/${slug}`) }, 'Preview'));
  return h('div',
    h('a.small', { href: link('/studio') }, '← Studio'),
    h('div.row', { style: { marginTop: '10px' } }, h('h1', { style: { margin: 0, flex: 1 } }, en.title || slug), d.private ? h('span.status-chip.private', 'private') : h('span.chip', 'core library')),
    h('div.row.small.muted', h('span.mono', slug), h('span', d.kind), h('span', `origin: ${d.origin}`), d.model_id ? h('span.mono', `model: ${d.model_id}`) : null, d.prompt_hash ? h('span.mono', `prompt ${d.prompt_hash.slice(0, 10)}`) : null),
    h('div.card.section', workflow),
    !d.can_edit ? h('div.banner.info', icon('info', 20), h('div.small', 'You can review but not edit this topic. Core library topics are edited by MediWish editors; private topics by workspace editors.')) : null,
    d.can_edit && d.status !== 'draft' ? h('div.banner.info', icon('info', 20), h('div.small', 'Published and in-review topics are frozen. Move back to draft to edit; the hard-rule triggers in the database enforce this too.')) : null,
    h('div.grid.cols-2.section', checks, h('div.card', h('h3', 'Topic sign-off'), reviewWidget('topic', slug, d.topic_reviews, d.review_roles, reload))),
    h('section.section.card', h('h2', { style: { fontSize: '1.3rem' } }, 'Text'), form,
      h('label.check', serious, 'Serious condition: show the "do not stop prescribed treatment" notice'),
      editable ? h('button.btn.primary', { onclick: saveTopic }, 'Save text') : null),
    h('section.section', h('div.section-head', h('h2', 'Claims'), h('div.spacer'), editable ? h('button.btn.sm', { onclick: () => claimDialog(slug, null, reload) }, icon('plus', 16), 'Add claim') : null),
      d.claims.filter((c) => c.status !== 'retired').map((c) => claimCard(c, d, editable, reload))),
    h('section.section.grid.cols-2',
      h('div.card', h('h3', 'Names'), await namesBlock(slug, editable || (d.can_edit && d.status === 'draft'), reload)),
      h('div.card', h('h3', 'Translations'), d.translations.length ? h('ul.list.small', d.translations.map((tr) => h('li', `${tr.language}: ${tr.status.replace('_', ' ')}`, tr.translator ? ` · by ${tr.translator}` : '', tr.reviewer ? ` · reviewed by ${tr.reviewer}` : ''))) : h('p.small.muted', 'English only.'),
        d.translations.some((x) => x.status === 'machine_draft') && (d.review_roles || []).includes('language_reviewer')
          ? h('button.btn.sm', { onclick: async () => { try { await api('/studio/reviews', { method: 'POST', body: { object_type: 'translation', object_id: `topic:${slug}:hi`, decision: 'approve', role: 'language_reviewer' } }); toast('Translation approved'); reload(); } catch (e) { showError(e); } } }, 'Approve Hindi translation') : null)),
    d.issues.length ? h('section.section.card', h('h3', 'Reported issues'), h('ul.list.small', d.issues.map((i) => h('li', h('span.status-chip', i.status), ' ', i.message, i.claim_id ? h('span.muted', ` (${i.claim_id})`) : null, ` · ${fmtDate(i.at)}`)))) : null,
    h('section.section.card', h('h3', 'History (audit log)'), h('ul.list.small', d.history.slice(0, 60).map((x) => h('li', h('span.mono', x.at.replace('T', ' ').slice(0, 16)), ` · ${x.user_name || 'system'} · `, h('strong', x.action), ` · ${x.object_id}`,
      x.detail ? h('span.muted', ` ${JSON.stringify(x.detail).slice(0, 160)}`) : null)))));
}

function showProblems(e) {
  const probs = e.data?.problems;
  if (!probs) return showError(e);
  openPanel('dialog', 'Publishing blocked', h('div', h('p', e.message), h('ul', probs.filter((p) => p.level === 'error').map((p) => h('li', h('code', p.rule), ' ', p.message)))));
}

function claimCard(c, d, editable, reload) {
  const st = c.statement || {};
  return h('div.card.tight', { style: { marginBottom: '12px' } },
    h('div.row.tight', badge(c.evidence_badge), tierChip(c.authenticity_tier, { long: true }), tradChip(c.tradition, { href: false }), statusChip(c.status), h('span.small.muted.mono', c.id), h('div.spacer'),
      editable ? h('button.btn.sm', { onclick: () => claimDialog(d.slug, c, reload) }, icon('edit', 14), 'Edit') : null,
      editable ? h('button.btn.sm.ghost', { onclick: async () => { if (!confirm('Retire this claim?')) return; try { await api(`/studio/claims/${encodeURIComponent(c.id)}`, { method: 'DELETE' }); reload(); } catch (e) { showError(e); } } }, 'Retire') : null),
    h('p', { style: { margin: '8px 0 4px', fontWeight: 600 } }, st.en),
    st.hi ? h('p.small', { lang: 'hi', style: { margin: 0 } }, st.hi) : null,
    c.badge_rationale ? h('p.small.muted', `Why this badge: ${c.badge_rationale}`) : null,
    c.condition_slug ? h('div.small', `Condition: `, h('code', c.condition_slug), c.approach ? ` · approach: ${c.approach}` : '') : null,
    h('details', { open: !c.sources.length }, h('summary.small', `${c.sources.length} source${c.sources.length === 1 ? '' : 's'}`),
      h('ul.list.small', c.sources.map((s) => h('li.row', tierChip(s.tier), h('span', { style: { flex: 1 } }, s.citation, s.locator ? h('span.muted', ` · ${s.locator}`) : null, ` · ${s.supports}`),
        editable ? h('button.icon-btn', { 'aria-label': 'Unlink source', onclick: async () => { await api(`/studio/claims/${encodeURIComponent(c.id)}/sources/${encodeURIComponent(s.id)}`, { method: 'DELETE' }); reload(); } }, icon('x', 14)) : null))),
      editable ? sourceLinker(c.id, reload) : null),
    h('div.small', { style: { marginTop: '8px' } }, reviewWidget('claim', c.id, c.reviews, d.review_roles, reload)));
}

function sourceLinker(claimId, reload) {
  const input = h('input', { placeholder: 'Search the source register (id, title, PMID)', 'aria-label': 'Find source', list: `src-${claimId}` });
  const dl = h('datalist', { id: `src-${claimId}` });
  const loc = h('input', { placeholder: 'Locator (page, section)', 'aria-label': 'Locator', style: { maxWidth: '180px' } });
  const sup = h('select', { 'aria-label': 'Supports' }, ['supports', 'contradicts', 'context'].map((x) => h('option', { value: x }, x)));
  input.addEventListener('input', async () => {
    if (input.value.length < 2) return;
    const rows = await api(`/studio/sources?q=${encodeURIComponent(input.value)}`);
    dl.replaceChildren(...rows.slice(0, 20).map((r) => h('option', { value: r.id }, `${r.tier} · ${r.citation.slice(0, 90)}`)));
  });
  return h('div.row.tight', { style: { marginTop: '8px' } }, input, dl, loc, sup, h('button.btn.sm', { onclick: async () => {
    try { await api(`/studio/claims/${encodeURIComponent(claimId)}/sources`, { method: 'POST', body: { source_id: input.value.trim(), locator: loc.value, supports: sup.value } }); reload(); } catch (e) { showError(e); }
  } }, 'Link source'));
}

function reviewWidget(type, id, reviews, roles, reload) {
  const list = h('ul.list.small', reviews.length ? reviews.map((r) => h('li', h('strong', r.reviewer_name), ` · ${r.role.replace(/_/g, ' ')} · `, h('span', { style: { color: r.decision === 'approve' ? '#15803d' : '#b91c1c' } }, r.decision.replace('_', ' ')),
    ` · ${fmtDate(r.created_at)}`, r.notes ? h('div.muted', r.notes) : null, r.seeded ? h('div.muted', 'Seeded demo sign-off. Replace with a real expert review before client use.') : null)) : h('li.muted', 'No reviews yet.'));
  if (!roles?.length) return list;
  const role = h('select', { 'aria-label': 'Review as' }, roles.map((r) => h('option', { value: r }, r.replace(/_/g, ' '))));
  const notes = h('input', { placeholder: 'Notes (optional)', 'aria-label': 'Review notes' });
  const send = (decision) => async () => { try { await api('/studio/reviews', { method: 'POST', body: { object_type: type, object_id: id, decision, role: role.value, notes: notes.value } }); toast('Review recorded'); reload(); } catch (e) { showError(e); } };
  return h('div', list, h('div.row.tight', role, notes, h('button.btn.sm', { onclick: send('approve') }, icon('check', 14), 'Approve'),
    h('button.btn.sm.ghost', { onclick: send('request_changes') }, 'Request changes'), h('button.btn.sm.ghost', { onclick: send('reject') }, 'Reject')));
}

function claimDialog(slug, c, reload) {
  const st = c?.statement || {};
  const en = h('textarea', { rows: 3, 'aria-label': 'Statement (English)' }); en.value = st.en || '';
  const hi = h('textarea', { rows: 3, lang: 'hi', 'aria-label': 'Statement (Hindi)' }); hi.value = st.hi || '';
  const b = h('select', { 'aria-label': 'Evidence badge' }, BADGE_ORDER.map((x) => h('option', { value: x, selected: c?.evidence_badge === x }, x.replace('_', ' '))));
  const tr = h('select', { 'aria-label': 'Tradition' }, (state.traditions || []).map((x) => h('option', { value: x.slug, selected: c?.tradition === x.slug }, x.name)));
  const type = h('select', { 'aria-label': 'Claim type' }, ['clinical_effect', 'traditional_indication', 'safety', 'mechanism', 'identity'].map((x) => h('option', { value: x, selected: c?.claim_type === x }, x.replace('_', ' '))));
  const why = h('textarea', { rows: 2, 'aria-label': 'Badge rationale' }); why.value = c?.badge_rationale || '';
  const cond = h('input', { value: c?.condition_slug || '', placeholder: 'condition slug, e.g. insomnia', 'aria-label': 'Condition' });
  const appr = h('input', { value: c?.approach || '', placeholder: 'approach label for the compare table', 'aria-label': 'Approach' });
  openPanel('dialog', c ? 'Edit claim' : 'Add claim', h('div',
    h('label.field', h('span', 'Statement (English)'), en), h('label.field', h('span', 'Statement (Hindi, optional)'), hi),
    h('div.row', h('label.field', h('span', 'Evidence badge'), b), h('label.field', h('span', 'Tradition'), tr), h('label.field', h('span', 'Type'), type)),
    h('label.field', h('span', 'Why this badge (shown to researchers)'), why),
    h('div.row', h('label.field', h('span', 'Condition'), cond), h('label.field', h('span', 'Approach'), appr)),
    h('p.small.muted', 'Cure language and personal doses are blocked at publish. Strong/Moderate need an evidence reviewer; Safety alerts need a safety reviewer. The badge and statement freeze once published.'),
    h('div.row', h('button.btn.primary', { onclick: async () => {
      const body = { statement: { en: en.value, ...(hi.value ? { hi: hi.value } : {}) }, badge: b.value, tradition: tr.value, claim_type: type.value, rationale: why.value, condition: cond.value, approach: appr.value };
      try {
        if (c) await api(`/studio/claims/${encodeURIComponent(c.id)}`, { method: 'PUT', body }); else await api(`/studio/topics/${encodeURIComponent(slug)}/claims`, { method: 'POST', body });
        closeOverlay(); reload();
      } catch (e) { showError(e); }
    } }, 'Save claim'), h('button.btn', { onclick: closeOverlay }, 'Cancel'))));
}

async function namesBlock(slug, editable, reload) {
  const names = await api(`/studio/names?topic=${encodeURIComponent(slug)}`);
  const name = h('input', { placeholder: 'Name', 'aria-label': 'Name' });
  const type = h('select', { 'aria-label': 'Name type' }, ['common', 'scientific', 'classical', 'pinyin', 'transliteration', 'brand_excluded'].map((x) => h('option', { value: x }, x.replace('_', ' '))));
  const lang = h('input', { placeholder: 'lang (hi, sa, zh)', maxlength: 10, style: { maxWidth: '110px' }, 'aria-label': 'Language' });
  const tr = h('select', { 'aria-label': 'Tradition' }, h('option', { value: '' }, '—'), (state.traditions || []).map((x) => h('option', { value: x.slug }, x.name)));
  return h('div',
    h('ul.list.small', names.map((n) => h('li', h('strong', { lang: n.language || undefined }, n.name), h('span.muted', ` · ${n.name_type}${n.language ? ` · ${n.language}` : ''}${n.tradition ? ` · ${n.tradition}` : ''} · key `), h('code', n.match_key)))),
    editable ? h('div.row.tight', name, type, lang, tr, h('button.btn.sm', { onclick: async () => {
      try { await api('/studio/names', { method: 'POST', body: { topic: slug, name: name.value, name_type: type.value, language: lang.value, tradition: tr.value } }); reload(); } catch (e) { showError(e); }
    } }, 'Add name')) : null,
    h('p.small.muted', 'Brand names are stored as "brand excluded": searching for them explains that MediWish does not list products.'));
}

// ---------------------------------------------------------------- queue, sources, issues, pipeline
async function queueTab() {
  const q = await api('/studio/review-queue');
  if (!q.length) return h('p.empty', 'Nothing is waiting for review. Submit a draft topic to see it here.');
  return h('div.grid.cols-2', q.map((x) => h('a.card.card-link', { href: link(`/studio/topic/${x.slug}`) },
    h('div.row.tight', h('h3', { style: { margin: 0, flex: 1 } }, x.title || x.slug), x.private ? h('span.status-chip.private', 'private') : null, x.checks_ok ? h('span.chip', icon('check', 14), 'checks pass') : h('span.status-chip.draft', 'checks fail')),
    x.pending.length ? h('ul.list.small', x.pending.map((c) => h('li.row.tight', badge(c.badge), h('span', c.statement)))) : h('p.small.muted', 'No claims need your role.'))));
}

async function sourcesTab(query) {
  const q = query.get('q') || '';
  const rows = await api(`/studio/sources${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const search = h('input', { type: 'search', value: q, placeholder: 'Search id, citation or PMID', 'aria-label': 'Search sources', onchange: (e) => navigate(`/studio?tab=sources&q=${encodeURIComponent(e.target.value)}`, { replace: true }) });
  const add = state.ctx.can.edit_core ? h('details.card.tight', h('summary', 'Add a source to the register'), sourceForm()) : null;
  return h('div', h('div.row', search, h('span.small.muted', `${rows.length} shown`)), add,
    h('div.compare-table', { style: { marginTop: '12px' } }, h('table.data',
      h('thead', h('tr', h('th', 'Tier'), h('th', 'Source'), h('th', 'Type'), h('th', 'Licence / reuse'), h('th', 'Used'))),
      h('tbody', rows.map((s) => h('tr', h('td', tierChip(s.tier)), h('td', h('div', s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.citation) : s.citation), h('div.small.muted.mono', s.id, s.pmid ? ` · PMID ${s.pmid}` : '', s.doi ? ` · ${s.doi}` : ''),
        s.verified_title ? h('div.small.muted', `Verified title: ${s.verified_title}`) : null),
        h('td.small', s.type.replace('_', ' ')), h('td.small', `${s.licence} · ${s.reuse_allowed.replace(/_/g, ' ')}${s.commercial_ok ? ' · commercial ok' : ''}`), h('td.num', String(s.uses))))))));
}

function sourceForm() {
  const f = {};
  const inp = (k, ph) => (f[k] = h('input', { placeholder: ph, 'aria-label': ph }));
  const tier = h('select', { 'aria-label': 'Tier' }, ['A', 'B', 'C', 'D'].map((x) => h('option', { value: x }, x)));
  const type = h('select', { 'aria-label': 'Type' }, ['systematic_review', 'guideline', 'rct', 'observational', 'lab', 'pharmacopoeia', 'classical_text', 'textbook', 'fact_sheet', 'regulator_notice', 'oral'].map((x) => h('option', { value: x }, x.replace('_', ' '))));
  const reuse = h('select', { 'aria-label': 'Reuse allowed' }, ['link_and_summary', 'quote_short', 'full', 'none'].map((x) => h('option', { value: x }, x.replace(/_/g, ' '))));
  return h('div', { style: { marginTop: '10px' } },
    h('div.row', inp('id', 'id, e.g. pmid-12345678'), tier, type), inp('citation', 'Full citation'), h('div.row', inp('pmid', 'PMID'), inp('doi', 'DOI'), inp('url', 'URL')),
    h('div.row', inp('licence', 'Licence'), reuse, inp('consent_record_id', 'Consent record (tier D only)')),
    h('p.small.muted', 'Tier X (marketing, product pages, testimonials) is never stored. Tier D needs a documented consent record.'),
    h('button.btn.primary', { onclick: async () => {
      const body = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
      try { await api('/studio/sources', { method: 'POST', body: { ...body, tier: tier.value, type: type.value, reuse_allowed: reuse.value } }); toast('Source added'); window.dispatchEvent(new Event('mw:navigate')); } catch (e) { showError(e); }
    } }, 'Add source'));
}

async function issuesTab() {
  const rows = await api('/studio/issues');
  if (!rows.length) return h('p.empty', 'No issues reported. Learners report problems from the claim drawer.');
  return h('ul.list.card', rows.map((i) => h('li.row', h('div', { style: { flex: 1 } }, h('span.status-chip', i.status), ' ', h('a', { href: link(`/studio/topic/${i.topic_slug}`) }, i.topic_slug), i.claim_id ? h('span.mono.small', ` ${i.claim_id}`) : null,
    h('p', { style: { margin: '4px 0' } }, i.message), h('div.small.muted', `${fmtDate(i.at)}${i.due_at ? ` · respond by ${fmtDate(i.due_at)}` : ''}`)),
    i.status === 'open' ? h('button.btn.sm', { onclick: async (e) => { await api(`/studio/issues/${i.id}/close`, { method: 'POST' }); e.currentTarget.replaceWith(h('span.status-chip', 'closed')); } }, 'Close') : null)));
}

async function pipelineTab() {
  const rows = await api('/studio/pipeline');
  return h('div',
    h('div.banner.info', icon('flask', 20), h('div.small', 'The AI drafting pipeline runs from the command line: ', h('code', 'npm run pipeline:draft -- --topic "holy basil"'),
      '. It searches PubMed and ClinicalTrials.gov, asks Claude for a structured draft (when ANTHROPIC_API_KEY is set), validates it against the content schema, and saves it as a private-to-core draft with origin "ai_draft", the model id and a prompt hash. Nothing it writes can be published without human review.')),
    rows.length ? h('div.compare-table', h('table.data', h('thead', h('tr', h('th', 'When'), h('th', 'Kind'), h('th', 'Topic'), h('th', 'Model'), h('th', 'Status'), h('th', 'Detail'))),
      h('tbody', rows.map((r) => h('tr', h('td.small', fmtDate(r.at)), h('td', r.kind), h('td', r.topic_slug || '—'), h('td.small.mono', r.model_id || '—'), h('td', h('span.status-chip', r.status)), h('td.small.mono', typeof r.detail === 'string' ? r.detail.slice(0, 160) : JSON.stringify(r.detail).slice(0, 160)))))))
      : h('p.empty', 'No pipeline runs yet.'));
}
