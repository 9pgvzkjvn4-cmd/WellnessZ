// Shared UI components: badges, tier chips, tradition chips, claim rows and drawer, emergency card.
import { h, icon, t, api, link, state, openPanel, toast, showError, fmtDate, closeOverlay, getLang } from './core.js';

export const BADGE_ORDER = ['strong', 'moderate', 'limited', 'traditional_use', 'not_supported', 'safety_alert'];

export function badge(b, { describe = false } = {}) {
  if (!b) return null;
  const el = h('span.badge', { class: b, 'aria-label': `${t('claim.badge')}: ${t(`badge.${b}`)}` }, t(`badge.${b}`));
  if (describe) el.title = t(`badge.${b}.d`);
  return el;
}

export function tierChip(tier, { long = false } = {}) {
  if (!tier) return null;
  const chip = h('span.tier', { class: tier, 'aria-label': t('tier.label', { t: `${tier}, ${t(`tier.${tier}`)}` }), title: `${t(`tier.${tier}`)}: ${t(`tier.${tier}.d`)}` }, tier);
  return long ? h('span.tier-long', chip, t(`tier.${tier}`)) : chip;
}

export function tradInfo(slug) {
  return (state.traditions || []).find((x) => x.slug === slug) || { slug, name: slug, color: '#64748B', icon: 'leaf' };
}

export function tradChip(slug, { href = true } = {}) {
  const tr = tradInfo(slug);
  const inner = [h('span.trad-dot', { style: { background: tr.color }, 'aria-hidden': 'true' }), tr.name];
  return href ? h('a.chip', { href: link(`/tradition/${slug}`) }, inner) : h('span.chip', inner);
}

const KIND_ICON = { herb: 'leaf', formula: 'flask', condition: 'heart', practice: 'hand', concept: 'scroll', tradition: 'globe', mineral: 'drop' };

export function topicCard(tp) {
  return h('a.card.tight.card-link', { href: link(`/topic/${tp.slug}`) },
    h('div.topic-card',
      h('div.topic-icon', icon(tp.icon || KIND_ICON[tp.kind] || 'leaf', 22)),
      h('div', { style: { minWidth: 0, flex: 1 } },
        h('h3', tp.title),
        tp.tagline ? h('p', tp.tagline) : null,
        h('div.row.tight', { style: { marginTop: '8px' } },
          tp.has_safety_alert ? badge('safety_alert') : null,
          badge(tp.best_badge),
          tp.status !== 'published' ? h('span.status-chip', { class: tp.status }, tp.status === 'draft' ? t('topic.draft').split(',')[0] : t('topic.review').split(',')[0]) : null,
          tp.private ? h('span.status-chip.private', t('topic.private')) : null))));
}

export function claimRow(c, { showTradition = true, onOpen } = {}) {
  return h('button.claim-row', { type: 'button', onclick: () => (onOpen ? onOpen(c) : openClaim(c.id)), 'aria-label': `${c.statement}. ${t(`badge.${c.badge}`)}${c.tier ? `, ${t('tier.label', { t: c.tier })}` : ''}` },
    h('div.badges', badge(c.badge), c.tier ? tierChip(c.tier, { long: true }) : null),
    h('div',
      c.approach ? h('strong', { style: { display: 'block' } }, c.approach) : null,
      h('div', c.statement),
      h('div.meta', showTradition ? tradChip(c.tradition, { href: false }) : null,
        c.status && c.status !== 'published' ? h('span.status-chip', { class: c.status }, c.status.replace('_', ' ')) : null,
        c.lang_shown && c.lang_shown !== getLang() ? h('span.small.muted', t('topic.fallback')) : null)),
    icon('chev', 18));
}

function sourceItem(s) {
  return h('li',
    h('div.row.tight', tierChip(s.tier), h('span.small.muted', s.type.replace('_', ' ')), s.supports && s.supports !== 'supports' ? h('span.chip', t(`claim.${s.supports}`)) : null),
    h('div', { style: { marginTop: '4px' } }, s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.citation, ' ', icon('external', 14)) : s.citation),
    s.locator ? h('div.small.muted', `${t('topic.locator')}: ${s.locator}`) : null);
}

export async function openClaim(id) {
  const body = h('div', h('p.loading', t('common.loading')));
  openPanel('drawer', t('claim.title'), body);
  try {
    const c = await api(`/claims/${encodeURIComponent(id)}`);
    body.replaceChildren(
      h('p', { style: { fontSize: '1.15rem', fontFamily: 'var(--font-display)' } }, c.statement),
      h('p.small.muted', h('a', { href: link(`/topic/${c.topic.slug}`), onclick: closeOverlay }, `${t('claim.open')}: ${c.topic.title}`)),
      h('h3', { style: { marginTop: '20px', fontSize: '1.05rem' } }, t('claim.both')),
      h('div.grid.cols-2',
        h('div.card.tight.flat', h('div.eyebrow', t('claim.badge')), badge(c.badge), h('p.small', { style: { marginTop: '8px' } }, t(`badge.${c.badge}.d`))),
        h('div.card.tight.flat', h('div.eyebrow', t('claim.tier')), c.tier ? tierChip(c.tier, { long: true }) : '—', c.tier ? h('p.small', { style: { marginTop: '8px' } }, t(`tier.${c.tier}.d`)) : null)),
      c.rationale ? h('div', h('h3', { style: { marginTop: '20px', fontSize: '1.05rem' } }, t('claim.why')), h('p', c.rationale)) : null,
      h('h3', { style: { marginTop: '20px', fontSize: '1.05rem' } }, t('topic.sources')),
      h('ul.list', c.sources.map(sourceItem)),
      h('h3', { style: { marginTop: '20px', fontSize: '1.05rem' } }, t('claim.reviewers')),
      c.reviews.length ? h('ul.list', c.reviews.map((r) => h('li.small', h('b', r.reviewer_name), ` · ${r.role.replace('_', ' ')} · ${r.decision.replace('_', ' ')} · ${fmtDate(r.created_at)}`,
        r.seeded ? h('div.muted', t('topic.seeded_review')) : null))) : h('p.muted.small', '—'),
      h('div.row', { style: { marginTop: '20px' } },
        h('button.btn', { onclick: () => makeCardFromClaim(c) }, icon('card', 18), t('claim.card'))),
      reportForm(c.id));
  } catch (e) { body.replaceChildren(h('p', e.message)); }
}

function reportForm(claimId) {
  const ta = h('textarea', { placeholder: t('claim.report.ph'), 'aria-label': t('claim.report') });
  return h('details', { style: { marginTop: '20px' } }, h('summary', t('claim.report')),
    h('div', { style: { marginTop: '10px' } }, ta,
      h('button.btn.sm', { style: { marginTop: '8px' }, onclick: async () => {
        try { const r = await api(`/claims/${encodeURIComponent(claimId)}/report`, { method: 'POST', body: { message: ta.value } }); toast(r.message); ta.value = ''; } catch (e) { showError(e); }
      } }, t('claim.report.send'))));
}

export async function makeCardFromClaim(c) {
  try {
    await api('/flashcards', { method: 'POST', body: { front: `${c.topic?.title || c.approach || ''}: ${t(`badge.${c.badge}`)}?`.trim(), back: `${c.statement} (${t(`badge.${c.badge}`)}${c.tier ? `, tier ${c.tier}` : ''})`, source_type: 'claim', source_ref: c.id } });
    toast(t('cards.made'));
  } catch (e) { showError(e); }
}

export function flashcardDialog(front = '', back = '', source = {}) {
  const f = h('textarea', { 'aria-label': t('cards.front') }); f.value = front;
  const b = h('textarea', { 'aria-label': t('cards.back') }); b.value = back;
  openPanel('dialog', t('claim.card'), h('div',
    h('label.field', h('span', t('cards.front')), f), h('label.field', h('span', t('cards.back')), b),
    h('div.row', h('button.btn.primary', { onclick: async () => {
      try { await api('/flashcards', { method: 'POST', body: { front: f.value, back: b.value, ...source } }); closeOverlay(); toast(t('cards.made')); } catch (e) { showError(e); }
    } }, t('common.save')), h('button.btn', { onclick: closeOverlay }, t('common.cancel')))));
}

// ---- emergency card (C12): full screen, shown before any results ----
export function showEmergency(payload) {
  document.querySelector('.emergency')?.remove();
  const hi = getLang() === 'hi';
  const prev = document.activeElement;
  const box = h('div.emergency', { role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'em-title', 'aria-describedby': 'em-body' },
    h('div.box',
      icon('alert', 48),
      h('h1#em-title', t('emergency.title')),
      h('p#em-body', { style: { fontSize: '1.15rem' } }, t('emergency.body')),
      (payload.numbers || []).map((n) => h('a.num', { href: `tel:${n.number.replace(/[^\d+]/g, '')}`, 'data-native': '1' },
        h('span', hi && n.label_hi ? n.label_hi : n.label), h('strong', n.number))),
      h('p', { style: { marginTop: '20px', opacity: .85 } }, t('footer.notice')),
      h('button.btn', { style: { marginTop: '8px' }, onclick: () => { box.remove(); prev?.focus?.(); } }, t('emergency.continue'))));
  document.body.append(box);
  box.querySelector('a.num, button')?.focus();
}

export function doseGuardCard(dg) {
  return h('div.banner.info', { role: 'note' }, icon('shield', 22), h('div', h('strong', dg.title), h('p', { style: { margin: '4px 0 0' } }, dg.body)));
}

export function draftBanner(status) {
  if (status === 'published') return null;
  return h('div.banner.draft', { role: 'note' }, icon('alert', 20), h('div', h('strong', status === 'in_review' ? t('topic.review') : t('topic.draft')), h('div.small', t('topic.draft.d'))));
}

export function seriousBanner() {
  return h('div.banner.serious', { role: 'note' }, icon('heart', 20), h('div', h('strong', t('topic.serious')), h('div.small', t('topic.serious.d'))));
}

export function machineBanner(info) {
  if (info?.machine_draft) return h('div.banner.machine', { role: 'note' }, icon('globe', 20), h('div.small', t('topic.machine')));
  if (info?.fallback) return h('div.banner.machine', { role: 'note' }, icon('globe', 20), h('div.small', t('topic.fallback')));
  return null;
}

export function sectionHead(title, extra) {
  return h('div.section-head', h('h2', title), h('div.spacer'), extra || null);
}
