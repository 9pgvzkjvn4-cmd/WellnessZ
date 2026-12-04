import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from './api';
import { LANG_NAMES, useLang, useT, type Lang } from './i18n';
import { TenantProvider, useTenant } from './tenant';
import { Modal, useAction } from './ui';
import StoreApp from './store';
import AdminApp from './admin';
import PartnerApp from './partner';
import PlatformApp from './platform';
import { InboxPage, InvitePage } from './demo';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/platform/*" element={<PlatformApp />} />
      <Route path="/t/:code/*" element={<TenantRoot />} />
      <Route path="*" element={<div className="page"><h1>Not found</h1><Link to="/">Home</Link></div>} />
    </Routes>
  );
}

function Landing() {
  return (
    <>
      <div className="ribbon">SANDBOX · test data · nothing here is real</div>
      <div className="page center">
        <div className="card stack" style={{ maxWidth: 560 }}>
          <h1>MyShop Sandbox</h1>
          <p>This is a demonstration environment. Every shop, shopper, order and payment here is test data.</p>
          <p className="muted">If you are a client, open the invite link you were sent: it signs you in to your own demo shop. Demo shops are separate from each other and are not listed here.</p>
          <div className="row"><Link className="btn primary" to="/platform">Platform console (operators)</Link></div>
        </div>
      </div>
    </>
  );
}

function TenantRoot() {
  const { code } = useParams();
  return (
    <TenantProvider code={code!.toLowerCase()}>
      <Routes>
        <Route path="invite/:token" element={<InvitePage />} />
        <Route path="store/*" element={<Chrome><StoreApp /></Chrome>} />
        <Route path="admin/*" element={<Chrome><AdminApp /></Chrome>} />
        <Route path="partner/*" element={<Chrome><PartnerApp /></Chrome>} />
        <Route path="inbox" element={<Chrome><InboxPage /></Chrome>} />
        <Route path="*" element={<Navigate to="store" replace />} />
      </Routes>
    </TenantProvider>
  );
}

/** Wraps every tenant app: the sandbox ribbon (always visible), usage logging and the attribution footer. */
function Chrome({ children }: { children: React.ReactNode }) {
  const { base, cfg } = useTenant();
  const loc = useLocation();
  useEffect(() => { api(`${base}/demo/usage`, { body: { path: loc.pathname } }).catch(() => {}); }, [base, loc.pathname]);
  return (
    <>
      <Ribbon />
      {children}
      <footer className="footer">
        {cfg.attribution} · Search: {cfg.searchMode} · Forecasts and recommendations: {cfg.forecaster}
      </footer>
    </>
  );
}

function Ribbon() {
  const { code, base, cfg, me } = useTenant();
  const { lang, setLang } = useLang();
  const t = useT();
  const nav = useNavigate();
  const [personas, setPersonas] = useState<{ code: string; name: string; group: string; app: string }[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);
  const act = useAction();
  const langs = Array.from(new Set([...cfg.market.languages, 'en'])) as Lang[];

  useEffect(() => {
    if (me.presenter) api(`${base}/demo/personas`).then(setPersonas).catch(() => setPersonas([]));
  }, [base, me.presenter]);

  const switchTo = async (persona: string) => {
    const r = await act.run(() => api<{ app: string }>(`${base}/demo/switch`, { body: { persona } }));
    if (r) { window.location.href = `/t/${code}/${r.app === 'store' ? 'store' : r.app}`; }
  };
  const reset = async () => {
    const r = await act.run(() => api<{ seconds: number }>(`${base}/demo/reset`, { method: 'POST' }), x => `Demo reset in ${x.seconds} s`);
    setConfirmReset(false);
    if (r) setTimeout(() => window.location.reload(), 600);
  };

  return (
    <div className="ribbon" role="banner">
      <span>⚠ {t('sandbox')}</span>
      <span className="grow" />
      <span>{cfg.displayName}</span>
      <span>· {t('persona')}: <b>{me.persona}</b></span>
      {me.presenter && personas.length > 0 && (
        <select aria-label={t('switchTo')} value="" onChange={e => e.target.value && switchTo(e.target.value)}>
          <option value="">{t('switchTo')}…</option>
          {['Shopper', 'Tenant team', 'Partner'].map(g => (
            <optgroup key={g} label={g}>{personas.filter(p => p.group === g).map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</optgroup>
          ))}
        </select>
      )}
      {(me.presenter || me.roles.some(r => r.startsWith('tenant.'))) && <button onClick={() => nav(`/t/${code}/inbox`)}>{t('inbox')}</button>}
      {me.presenter && <button onClick={() => setConfirmReset(true)}>{t('reset')}</button>}
      <select aria-label={t('language')} value={lang} onChange={e => setLang(e.target.value as Lang)}>
        {langs.map(l => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
      </select>
      {act.node && <span style={{ flexBasis: '100%' }}>{act.node}</span>}
      {confirmReset && (
        <Modal onClose={() => setConfirmReset(false)}>
          <h2>{t('reset')}?</h2>
          <p>This restores this demo shop to its starting data. Orders, votes and changes made during the demo are removed. Other clients' shops are not affected.</p>
          <div className="row end"><button onClick={() => setConfirmReset(false)}>Cancel</button><button className="primary" disabled={act.busy} onClick={reset}>{act.busy ? '…' : t('reset')}</button></div>
        </Modal>
      )}
    </div>
  );
}
