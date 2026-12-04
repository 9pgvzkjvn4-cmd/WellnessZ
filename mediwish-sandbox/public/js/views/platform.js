// Presenter console at "/" (no workspace): sign in with the platform passcode, list, create, reset, extend and pause workspaces.
// Also: invite acceptance, expired workspace page and the design-system page.
import { h, icon, t, api, state, toast, showError, fmtDate } from '../core.js';
import { badge, tierChip, BADGE_ORDER } from '../components.js';

export async function platformView() {
  const root = h('div.platform');
  const ctx = await api('/context');
  if (!ctx.platform) return platformLogin(root);
  return platformConsole(root);
}

function platformLogin(root) {
  const pass = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Presenter passcode', placeholder: 'Presenter passcode' });
  root.append(h('div.card', { style: { maxWidth: '460px', margin: '8vh auto' } },
    h('div.row', h('img', { src: '/icons/icon.svg', alt: '', width: 44, height: 44 }), h('div', h('div.eyebrow', 'MediWish sandbox'), h('h1', { style: { margin: 0 } }, 'Presenter console'))),
    h('p.muted', 'Create and manage client demo workspaces. The passcode is PLATFORM_PASSCODE in your .env file (default: mediwish-presenter).'),
    h('form', { onsubmit: async (e) => { e.preventDefault(); try { await api('/platform/login', { method: 'POST', body: { passcode: pass.value } }); location.reload(); } catch (err) { showError(err); } } },
      h('label.field', h('span', 'Passcode'), pass), h('button.btn.primary', { type: 'submit' }, 'Sign in'))));
  return root;
}

async function platformConsole(root) {
  const [list, health] = await Promise.all([api('/platform/workspaces'), api('/platform/health')]);
  const reload = () => location.reload();
  const put = (slug, body, msg) => async () => { try { await api(`/platform/workspaces/${slug}`, { method: 'PUT', body }); toast(msg); reload(); } catch (e) { showError(e); } };
  root.append(
    h('div.row', h('img', { src: '/icons/icon.svg', alt: '', width: 40, height: 40 }), h('h1', { style: { margin: 0, flex: 1 } }, 'Presenter console'),
      h('span.small.muted', `${health.published}/${health.topics} topics published · ${health.workspaces} workspaces`),
      h('button.btn.sm', { onclick: async () => { if (!confirm('Reload core content from the content/ folder? Workspace data is kept.')) return; try { const r = await api('/platform/reseed', { method: 'POST' }); toast(`Reseeded: ${r.published} published, ${r.blocked.length} blocked, ${r.warnings} warnings`, 'info', 6000); } catch (e) { showError(e); } } }, icon('refresh', 16), 'Reseed content'),
      h('button.btn.sm.ghost', { onclick: async () => { await api('/platform/logout', { method: 'POST' }); reload(); } }, 'Sign out')),
    h('div.grid.cols-2.section', list.map((w) => h('div.card.ws-card', { style: { '--ws': w.primary_color, '--wa': w.accent_color } },
      h('div.row', w.logo_url ? h('img.ws-logo', { src: w.logo_url, alt: '' }) : h('span.ws-dot'), h('div', { style: { flex: 1 } }, h('h3', { style: { margin: 0 } }, w.name), h('div.small.muted.mono', w.slug)),
        h('span.status-chip', { class: w.status === 'active' ? 'published' : 'draft' }, w.status)),
      h('div.small.muted', { style: { margin: '8px 0' } }, `${w.archetype || 'client'} · ${w.region} · ${w.languages.join(', ')} · ${w.enabled_traditions.length} traditions · ${w.members} members · ${w.events_7d} events (7 days) · expires ${fmtDate(w.expires_at)}`),
      h('div.row.tight',
        h('a.btn.primary.sm', { href: w.urls.path, 'data-native': '1' }, 'Open'),
        h('a.btn.sm', { href: w.urls.subdomain, 'data-native': '1', title: 'Subdomain link (works with *.demo.localhost)' }, 'Subdomain'),
        h('button.btn.sm', { onclick: () => { navigator.clipboard?.writeText(location.origin + w.urls.path); toast('Link copied'); } }, icon('copy', 14), 'Copy link'),
        h('button.btn.sm', { onclick: put(w.slug, { extend_days: 30 }, 'Extended by 30 days') }, '+30 days'),
        w.raw_status === 'paused' ? h('button.btn.sm', { onclick: put(w.slug, { status: 'active' }, 'Resumed') }, 'Resume') : h('button.btn.sm', { onclick: put(w.slug, { status: 'paused' }, 'Paused') }, 'Pause'),
        h('button.btn.sm.danger', { onclick: async () => { if (!confirm(`Reset demo data in ${w.name}? Analytics and feedback are kept.`)) return; try { await api(`/platform/workspaces/${w.slug}/reset`, { method: 'POST' }); toast('Reset'); } catch (e) { showError(e); } } }, 'Reset'))))),
    h('section.section', createForm()));
  return root;
}

function createForm() {
  const f = {
    name: h('input', { placeholder: 'Client name, e.g. Sunrise Hospital', maxlength: 80, required: true }),
    slug: h('input', { placeholder: 'slug, e.g. sunrise (lowercase, 3-30)', pattern: '[a-z0-9-]{3,30}', required: true }),
    archetype: h('select', ['hospital', 'college', 'insurer', 'wellness', 'pharmacy', 'other'].map((x) => h('option', { value: x }, x))),
    primary_color: h('input', { type: 'color', value: '#0F766E' }), accent_color: h('input', { type: 'color', value: '#F5B54A' }),
    region: h('select', ['IN', 'US', 'CA', 'GB', 'EU', 'AU', 'AE', 'SG', 'CN', 'JP'].map((x) => h('option', { value: x }, x))),
    expires_in_days: h('input', { type: 'number', min: 1, max: 365, value: 60 }),
    welcome_message: h('input', { maxlength: 200, placeholder: 'Optional welcome line' }),
  };
  const hi = h('input', { type: 'checkbox', checked: true });
  const drafts = h('input', { type: 'checkbox', checked: true });
  const logo = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
  f.name.addEventListener('input', () => { if (!f.slug.dataset.touched) f.slug.value = f.name.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30); });
  f.slug.addEventListener('input', () => { f.slug.dataset.touched = '1'; });
  const out = h('div');
  const lab = (label, el) => h('label.field', h('span', label), el);
  return h('form.card', { onsubmit: async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
    body.expires_in_days = Number(body.expires_in_days);
    body.languages = hi.checked ? ['en', 'hi'] : ['en'];
    body.traditions = 'all';
    body.draft_preview = drafts.checked;
    if (logo.files[0]) body.logo_base64 = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(logo.files[0]); });
    try {
      const r = await api('/platform/workspaces', { method: 'POST', body });
      out.replaceChildren(h('div.banner.info', icon('key', 20), h('div',
        h('strong', `Created ${body.name}. Admin code (shown once): `), h('code', r.admin_code),
        h('div.small', 'Path link: ', h('a', { href: r.urls.path, 'data-native': '1' }, location.origin + r.urls.path)),
        h('div.small', 'Subdomain link: ', h('code', r.urls.subdomain)),
        h('button.btn.sm', { type: 'button', style: { marginTop: '8px' }, onclick: () => location.reload() }, 'Refresh list'))));
    } catch (err) { showError(err); }
  } },
    h('h2', { style: { fontSize: '1.3rem' } }, 'Create a client workspace'),
    h('p.small.muted', 'Takes under a minute. The same is available from the command line: npm run workspace:create -- --slug sunrise --name "Sunrise Hospital".'),
    h('div.grid.cols-2', lab('Client name', f.name), lab('Slug (URL)', f.slug), lab('Type', f.archetype), lab('Region (emergency numbers)', f.region),
      h('div.row', lab('Primary colour', f.primary_color), lab('Accent colour', f.accent_color)), lab('Logo (PNG/JPEG/WebP, optional)', logo),
      lab('Expires in (days)', f.expires_in_days), lab('Welcome message', f.welcome_message)),
    h('label.check', hi, 'Offer Hindi (machine-draft translations)'), h('label.check', drafts, 'Show draft topics with a banner'),
    h('div.row', { style: { marginTop: '12px' } }, h('button.btn.primary', { type: 'submit' }, icon('plus', 16), 'Create workspace')), out);
}

// ---------------------------------------------------------------- invite acceptance
export async function inviteView({ token }) {
  let info;
  try { info = await api(`/invites/${encodeURIComponent(token)}`); } catch (e) { return h('div.card', h('h1', 'Invite not found'), h('p', e.message)); }
  if (!info.valid) return h('div.card', h('h1', 'This invite has expired'), h('p', `Ask the ${info.workspace.name} admin for a new link.`));
  const name = h('input', { maxlength: 60, required: true, 'aria-label': 'Your name' });
  const email = h('input', { type: 'email', maxlength: 120, 'aria-label': 'Email (optional)' });
  return h('div.card', { style: { maxWidth: '520px', margin: '6vh auto' } },
    info.workspace.logo_url ? h('img', { src: info.workspace.logo_url, alt: '', style: { height: '48px' } }) : null,
    h('h1', `Join ${info.workspace.name}`), h('p.muted', `You are invited as ${info.role.replace('_', ' ')}. This is an education sandbox; it never asks for health information.`),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      try { const r = await api(`/invites/${encodeURIComponent(token)}/accept`, { method: 'POST', body: { display_name: name.value, email: email.value } }); location.href = r.redirect || `/w/${info.workspace.slug}/`; } catch (err) { showError(err); }
    } }, h('label.field', h('span', 'Your name'), name), h('label.field', h('span', 'Email (optional)'), email), h('button.btn.primary', { type: 'submit' }, 'Join')));
}

// ---------------------------------------------------------------- expired
export function expiredView() {
  const ws = state.ctx.workspace;
  return h('div.card', { style: { maxWidth: '560px', margin: '10vh auto', textAlign: 'center' } },
    ws.logo_url ? h('img', { src: ws.logo_url, alt: '', style: { height: '56px' } }) : null,
    h('h1', t('expired.title')), h('p', t('expired.body', { name: ws.name })));
}

// ---------------------------------------------------------------- design system page
export function designView() {
  const sw = (name, v) => h('div.swatch', h('i', { style: { background: `var(${v})` } }), h('code.small', name));
  return h('div',
    h('h1', 'Design system'), h('p.muted', 'Tokens, type and components used across MediWish. Brand and accent colours come from the workspace.'),
    h('section.section.card', h('h2', { style: { fontSize: '1.2rem' } }, 'Colour'), h('div.swatches',
      sw('brand', '--brand'), sw('brand-ink', '--brand-ink'), sw('accent', '--accent'), sw('ink', '--ink'), sw('ink-2', '--ink-2'), sw('surface', '--surface'), sw('bg', '--bg'), sw('line', '--line'), sw('safety', '--safety'))),
    h('section.section.card', h('h2', { style: { fontSize: '1.2rem' } }, 'Type'),
      h('div', { style: { fontFamily: 'var(--font-display)', fontSize: '2.4rem' } }, 'Fraunces display · हल्दी'), h('p', 'Inter body text for reading on small screens. Noto Sans Devanagari: हरिद्रा, आयुर्वेद, अश्वगंधा.')),
    h('section.section.card', h('h2', { style: { fontSize: '1.2rem' } }, 'Evidence badges and authenticity tiers'),
      h('div.row', BADGE_ORDER.map((b) => badge(b))), h('div.row', { style: { marginTop: '10px' } }, ['A', 'B', 'C', 'D'].map((x) => tierChip(x, { long: true })))),
    h('section.section.card', h('h2', { style: { fontSize: '1.2rem' } }, 'Buttons and banners'),
      h('div.row', h('button.btn.primary', 'Primary'), h('button.btn.accent', 'Accent'), h('button.btn', 'Default'), h('button.btn.ghost', 'Ghost'), h('button.btn.danger', 'Danger')),
      h('div.banner.draft', { style: { marginTop: '12px' } }, icon('alert', 20), h('div', 'Draft banner')),
      h('div.banner.serious', icon('heart', 20), h('div', 'Serious-condition notice')),
      h('div.banner.machine', icon('globe', 20), h('div', 'Machine translation notice')),
      h('div.safety-card', icon('alert', 20), h('div', 'Safety alert card'))),
    h('section.section.card', h('h2', { style: { fontSize: '1.2rem' } }, 'Accessibility'),
      h('ul', h('li', 'WCAG 2.2 AA colour contrast for text and badges; badges always carry a text label, never colour alone.'),
        h('li', 'Every screen works by keyboard; dialogs trap focus and close with Esc.'), h('li', 'The concept map has an equivalent list view.'),
        h('li', 'Narration has a synchronised, tappable transcript.'), h('li', 'Respects reduced-motion settings.'))));
}
