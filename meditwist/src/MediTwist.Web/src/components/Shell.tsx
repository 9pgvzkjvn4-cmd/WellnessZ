import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { LANGUAGES, isLanguage, useI18n } from '../i18n';
import { formatDate } from '../lib/format';
import { navFor, isPatientOnly } from '../lib/roles';
import { useSession } from '../state/session';
import { useTour } from './Tour';
import { Icon, InlineError } from './ui';
import { useAction } from '../lib/useApi';

export function useOnline(): boolean {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export function SandboxBanner() {
  const { context, language } = useSession();
  const { t } = useI18n();
  const text = language === 'en' && context?.bannerText ? context.bannerText : t('banner.default');
  return (
    <div className="sandbox-banner" role="region" aria-label="Sandbox notice" data-testid="sandbox-banner">
      <strong>{text}</strong>
      {context && (
        <span className="banner-meta">
          {context.displayName}
          {context.workspaceCode !== 'platform' && <> · {t('banner.expires', { date: formatDate(context.expiresUtc, language) })}</>}
        </span>
      )}
    </div>
  );
}

export function Footer() {
  const { t } = useI18n();
  const { status, isPlatform } = useSession();
  const tour = useTour();
  return (
    <footer className="app-footer">
      <p><strong>{t('footer.notClinical')}</strong></p>
      {status === 'ready' && !isPlatform && (
        <p className="footer-links">
          <NavLink to="/demo">{t('footer.presenter')}</NavLink>
          {tour.tour && <button type="button" className="btn-link" onClick={() => tour.start(0)}>{t('footer.tour')}</button>}
          <NavLink to="/offline">{t('nav.offline')}</NavLink>
        </p>
      )}
    </footer>
  );
}

function PersonaSwitcher() {
  const { context, choosePersona } = useSession();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!context || context.personas.length === 0) return <span className="persona-current">{context?.personaName}</span>;
  const current = context.personas.find(p => p.code === context.personaCode);
  return (
    <div className="persona-switcher" ref={ref}>
      <button type="button" className="btn persona-button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(o => !o)} data-testid="persona-switcher">
        <Icon name="user" />
        <span className="persona-name">{current?.displayName ?? context.personaName}</span>
        <span className="persona-role">{current?.shownAs}</span>
      </button>
      {open && (
        <div className="menu" role="menu" aria-label={t('header.switchPersona')}>
          {context.personas.map(p => (
            <button
              key={p.code}
              type="button"
              role="menuitemradio"
              aria-checked={p.code === context.personaCode}
              className="menu-item"
              disabled={busy}
              data-persona={p.code}
              onClick={() => void run(async () => {
                await choosePersona(p.code);
                setOpen(false);
                navigate('/');
              })}
            >
              <span>{p.displayName}</span>
              <span className="muted small">{p.shownAs}</span>
            </button>
          ))}
          <InlineError error={error} />
        </div>
      )}
    </div>
  );
}

function LanguageSwitch() {
  const { context, language, setLanguage } = useSession();
  const { t } = useI18n();
  const offered = (context?.languages ?? []).filter(isLanguage);
  if (offered.length < 2) return null;
  return (
    <div className="lang-switch" role="group" aria-label={t('header.language')} data-tour="lang-switch">
      {offered.map(l => (
        <button key={l} type="button" lang={l} className="seg" aria-pressed={l === language} onClick={() => setLanguage(l)}>
          {LANGUAGES[l].nativeName}
        </button>
      ))}
    </div>
  );
}

function DepartmentSelect() {
  const { me, departmentId, setDepartmentId, roles } = useSession();
  const { t } = useI18n();
  if (!me || me.departments.length < 2 || isPatientOnly(roles)) return null;
  return (
    <div className="dept-select">
      <label htmlFor="dept" className="sr-only">{t('header.department')}</label>
      <select id="dept" value={departmentId ?? ''} onChange={e => setDepartmentId(e.target.value)}>
        {me.departments.map(d => <option key={d.departmentId} value={d.departmentId}>{d.name}</option>)}
      </select>
    </div>
  );
}

function Nav() {
  const { roles } = useSession();
  const { t } = useI18n();
  const items = navFor(roles);
  const [more, setMore] = useState(false);
  const location = useLocation();
  useEffect(() => setMore(false), [location.pathname]);
  const primary = items.length > 5 ? items.slice(0, 4) : items;
  const rest = items.length > 5 ? items.slice(4) : [];
  return (
    <nav className="app-nav" aria-label={t('nav.main')}>
      <ul className="nav-list nav-desktop">
        {items.map(i => (
          <li key={i.key}>
            <NavLink to={i.path} end={i.path === '/'} data-nav={i.key}><Icon name={i.icon} /><span>{t(i.label)}</span></NavLink>
          </li>
        ))}
      </ul>
      <ul className="nav-list nav-mobile">
        {primary.map(i => (
          <li key={i.key}>
            <NavLink to={i.path} end={i.path === '/'}><Icon name={i.icon} /><span>{t(i.label)}</span></NavLink>
          </li>
        ))}
        {rest.length > 0 && (
          <li className="nav-more">
            <button type="button" aria-expanded={more} onClick={() => setMore(m => !m)}><Icon name="more" /><span>{t('header.menu')}</span></button>
            {more && (
              <ul className="nav-more-menu">
                {rest.map(i => <li key={i.key}><NavLink to={i.path}><Icon name={i.icon} /><span>{t(i.label)}</span></NavLink></li>)}
              </ul>
            )}
          </li>
        )}
      </ul>
    </nav>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { context, leave } = useSession();
  const { t } = useI18n();
  const online = useOnline();
  const navigate = useNavigate();
  return (
    <div className="app">
      <a className="skip-link" href="#main">{t('app.skip')}</a>
      <SandboxBanner />
      <header className="app-header">
        <div className="brand">
          <span className="logo" aria-hidden="true">{context?.logoText ?? 'MT'}</span>
          <span className="brand-name">{context?.displayName ?? t('app.name')}</span>
        </div>
        <div className="header-tools">
          {!online && <span className="chip chip-bad" role="status"><Icon name="offline" /> {t('common.offline')}</span>}
          <DepartmentSelect />
          <LanguageSwitch />
          <PersonaSwitcher />
          <button type="button" className="btn btn-quiet" onClick={() => void leave().then(() => navigate('/'))}>{t('header.leave')}</button>
        </div>
      </header>
      <div className="app-body">
        <Nav />
        <main id="main" tabIndex={-1}>{children}</main>
      </div>
      <Footer />
    </div>
  );
}
