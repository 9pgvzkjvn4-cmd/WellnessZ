import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api, ApiError, day, money, when } from './api';
import { Kpi, Loading, Modal, Table, useAction, useLoad } from './ui';

const P = '/api/platform';
type PMe = { userId: number | null; persona: string; roles: string[]; stepUpAt: string | null };

export default function PlatformApp() {
  const [me, setMe] = useState<PMe>();
  const reload = () => api<PMe>(`${P}/me`).then(setMe).catch(() => setMe({ userId: null, persona: 'guest', roles: [], stepUpAt: null }));
  useEffect(() => { reload(); document.documentElement.style.setProperty('--brand', '#24324a'); document.title = 'MyShop Platform · Sandbox'; document.documentElement.dir = 'ltr'; }, []);
  if (!me) return <p className="page muted">Loading…</p>;
  const signedIn = me.roles.some(r => r.startsWith('platform.'));
  const op = me.roles.includes('platform.superadmin');
  const trust = me.roles.includes('platform.trust') || op;
  const analyst = me.roles.includes('platform.analyst') || op;
  return (
    <>
      <div className="ribbon">⚠ SANDBOX · platform console · all tenants are demo shops with test data<span className="grow" />{signedIn && <><span>{me.persona}</span><button onClick={() => api(`${P}/auth/signout`, { method: 'POST' }).then(reload)}>Sign out</button></>}</div>
      {!signedIn ? <PlatformSignIn onDone={reload} /> : (
        <div className="side">
          <nav>
            <b style={{ padding: '0 .7rem' }}>MyShop Platform</b>
            <div className="navhead">Demo clients</div>
            <NavLink to="/platform/clients">Clients</NavLink>
            {op && <NavLink to="/platform/new">New demo client</NavLink>}
            <NavLink to="/platform/usage">Demo usage</NavLink>
            <div className="navhead">Governance</div>
            {trust && <NavLink to="/platform/trust">Trust queue</NavLink>}
            {trust && <NavLink to="/platform/audit">Audit log</NavLink>}
            <NavLink to="/platform/market-rules">Market rules</NavLink>
            {analyst && <NavLink to="/platform/insights">Brand insights</NavLink>}
            <NavLink to="/platform/catalog">Global catalogue</NavLink>
          </nav>
          <main>
            <Routes>
              <Route index element={<Navigate to="clients" replace />} />
              <Route path="clients" element={<Clients op={op} />} />
              <Route path="new" element={<NewClient />} />
              <Route path="usage" element={<Usage />} />
              <Route path="trust" element={<Trust />} />
              <Route path="audit" element={<Audit />} />
              <Route path="market-rules" element={<MarketRules canEdit={me.roles.includes('platform.trust')} />} />
              <Route path="insights" element={<Insights />} />
              <Route path="catalog" element={<Catalog />} />
            </Routes>
          </main>
        </div>
      )}
    </>
  );
}

function PlatformSignIn({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('operator@platform.myshop.test');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<'pw' | 'totp'>('pw');
  const [code, setCode] = useState('');
  const act = useAction();
  return (
    <div className="center">
      <div className="card stack" style={{ width: 400 }}>
        <h1>Platform sign-in</h1>
        {step === 'pw' ? (
          <>
            <label>E-mail<input value={email} onChange={e => setEmail(e.target.value)} /></label>
            <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} /></label>
            <button className="primary" disabled={act.busy} onClick={async () => { if (await act.run(() => api(`${P}/auth/password`, { body: { email, password } }))) setStep('totp'); }}>Continue</button>
          </>
        ) : (
          <>
            <label>Authenticator code<input value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" autoFocus /></label>
            <button className="primary" disabled={act.busy} onClick={async () => { if (await act.run(() => api(`${P}/auth/totp`, { body: { code } }))) onDone(); }}>Sign in</button>
          </>
        )}
        {act.node}
        <p className="small muted">Accounts: operator@, trust@ and analyst@platform.myshop.test. Password and authenticator secret are set by the installer (see the deployment guide).</p>
      </div>
    </div>
  );
}

function useStepUpPlatform() {
  const [pending, setPending] = useState<() => Promise<unknown>>();
  const [code, setCode] = useState('');
  const act = useAction();
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { const r = await fn(); act.setMsg({ kind: 'ok', text: ok }); return r; }
    catch (e) {
      if (e instanceof ApiError && e.code === 'step_up_required') { setCode(''); setPending(() => fn); return; }
      act.setMsg({ kind: 'error', text: (e as Error).message });
    }
  };
  const modal = pending ? (
    <Modal onClose={() => setPending(undefined)}>
      <h2>Confirm with your authenticator</h2>
      <input value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" autoFocus />
      <div className="row end" style={{ marginTop: '.8rem' }}><button className="primary" onClick={async () => { if (await act.run(async () => { await api(`${P}/auth/step-up`, { body: { code } }); return pending(); }, 'Done') !== undefined) setPending(undefined); }}>Confirm</button></div>
      {act.node}
    </Modal>
  ) : null;
  return { run, node: <>{act.node}{modal}</> };
}

function Clients({ op }: { op: boolean }) {
  const [days, setDays] = useState(30);
  const res = useLoad(() => api(`${P}/overview?days=${days}`), [days]);
  const [sel, setSel] = useState<any>();
  const d = res.data;
  return (
    <div className="stack">
      <div className="row"><h1 className="grow">Demo clients</h1><select value={days} onChange={e => setDays(Number(e.target.value))}>{[7, 30, 90].map(n => <option key={n} value={n}>Last {n} days</option>)}</select></div>
      <Loading {...res} />
      {d && (
        <>
          <div className="kpis">
            <Kpi label="Demo clients" value={d.tenants.length} />
            <Kpi label="Active" value={d.tenants.filter((t: any) => t.status === 'Active').length} />
            <Kpi label="Orders (period)" value={d.tenants.reduce((a: number, t: any) => a + (t.orders ?? 0), 0)} />
          </div>
          <div className="tablewrap"><table>
            <thead><tr><th>Shop</th><th>Code</th><th>Market</th><th>Status</th><th>GMV</th><th>Orders</th><th>Expires</th><th>Last reset</th><th /></tr></thead>
            <tbody>{d.tenants.map((t: any) => (
              <tr key={t.tenantId}>
                <td><b>{t.name}</b></td><td className="code">{t.code}</td><td>{t.market} · {t.currency}</td>
                <td><span className={`badge ${t.status === 'Active' ? 'ok' : 'bad'}`}>{t.status}</span></td>
                <td>{money(t.gmv, t.currency)}</td><td>{t.orders}</td><td>{day(t.expiresAt)}</td>
                <td className="small">{when(t.lastResetAt)} {t.lastResetMs ? `(${(t.lastResetMs / 1000).toFixed(1)} s)` : ''}</td>
                <td>{op && <button onClick={() => setSel(t)}>Manage</button>}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {d.streams && <><h2>Event streams</h2><Table rows={d.streams} /></>}
        </>
      )}
      {sel && <ClientPanel t={sel} onClose={() => { setSel(undefined); res.reload(); }} />}
    </div>
  );
}

function ClientPanel({ t, onClose }: { t: any; onClose: () => void }) {
  const base = `${P}/clients/${t.tenantId}`;
  const creds = useLoad(() => api(`${base}/credentials`), [base]);
  const urls = useLoad(() => api(`${base}/urls`), [base]);
  const invites = useLoad(() => api(`${base}/invites`), [base]);
  const step = useStepUpPlatform();
  const act = useAction();
  const [label, setLabel] = useState('Client demo');
  const [persona, setPersona] = useState('everyday');
  const [days, setDays] = useState(7);
  const [link, setLink] = useState<string>();
  const status = (action: string) => act.run(() => api(`${base}/status`, { body: { action } }), `${action}: done`);
  const reset = () => act.run(() => api(`${base}/reset`, { method: 'POST' }), (r: any) => `Reset in ${r.seconds} s`);
  const invite = async () => { const r = await act.run(() => api(`${base}/invites`, { body: { label, persona, days } })); if (r) { setLink(r.link); invites.reload(); } };
  const revoke = async (id: number) => { if (await act.run(() => api(`${base}/invites/${id}`, { method: 'DELETE' }), 'Revoked') !== undefined) invites.reload(); };
  const switchTo = async (p: string) => { const r = await act.run(() => api(`${base}/switch`, { body: { persona: p } })); if (r) window.open(new URL(r.url).pathname, '_blank'); };
  const del = () => { if (confirm(`Delete ${t.name}? Its data is removed and its links stop working.`)) step.run(() => api(base, { method: 'DELETE' }), 'Deleted').then(r => { if (r !== undefined) onClose(); }); };
  return (
    <div className="card stack">
      <div className="row"><h2 className="grow">{t.name} <span className="code small">{t.code}</span></h2><button onClick={onClose}>Close</button></div>
      <div className="row">
        <button className="primary" onClick={reset} disabled={act.busy}>Reset demo data</button>
        {t.status === 'Active' ? <button onClick={() => status('suspend')}>Suspend</button> : <button onClick={() => status('resume')}>Resume</button>}
        <button onClick={() => status('extend')}>Extend expiry</button>
        <button className="danger" onClick={del}>Delete…</button>
      </div>
      {act.node}{step.node}
      {urls.data && <div className="small">Store <span className="code">{urls.data.store}</span> · Back office <span className="code">{urls.data.admin}</span> · Partner <span className="code">{urls.data.partner}</span></div>}
      <h3>Open as persona (new tab)</h3>
      <div className="chips">{['everyday', 'loyal', 'owner', 'category', 'store', 'warehouse', 'care', 'finance', 'supplier', 'brand', 'rider'].map(p => <button key={p} onClick={() => switchTo(p)}>{p}</button>)}</div>
      <h3>Invites</h3>
      <div className="row">
        <input value={label} onChange={e => setLabel(e.target.value)} />
        <select value={persona} onChange={e => setPersona(e.target.value)}>{['everyday', 'loyal', 'owner', 'category', 'supplier', 'brand'].map(p => <option key={p}>{p}</option>)}</select>
        <select value={days} onChange={e => setDays(Number(e.target.value))}>{[1, 7, 14, 30].map(n => <option key={n} value={n}>{n} days</option>)}</select>
        <button onClick={invite}>Create invite link</button>
      </div>
      {link && <div className="notice ok">Send this link to the client (shown once): <span className="code">{link}</span> <button onClick={() => navigator.clipboard.writeText(link)}>Copy</button></div>}
      <Table rows={invites.data} actions={(i: any) => !i.revokedAt ? <button className="danger" onClick={() => revoke(i.inviteId)}>Revoke</button> : null} />
      <h3>Demo staff credentials</h3>
      {creds.data && <div className="small">Password <span className="code">{creds.data.staffPassword}</span> · authenticator secret <span className="code">{creds.data.totpSecret}</span></div>}
      <Table rows={creds.data?.staff} />
    </div>
  );
}

function NewClient() {
  const templates = useLoad(() => api<any[]>(`${P}/templates`), []);
  const [f, setF] = useState({ code: 'acme-lyon', name: 'Acme Pharmacie', templateCode: 'parapharmacy-fr', primaryColour: '#2563EB', tier: 'Growth', inviteDays: 14 });
  const [logo, setLogo] = useState<string | null>(null);
  const act = useAction();
  const [done, setDone] = useState<any>();
  const pick = (file?: File) => { if (!file) return; const r = new FileReader(); r.onload = () => setLogo(String(r.result).split(',')[1]); r.readAsDataURL(file); };
  const create = async () => {
    const r = await act.run(async () => {
      const c = await api(`${P}/clients`, { body: { ...f, logoBase64: logo } });
      const inv = await api(`${P}/clients/${c.tenantId}/invites`, { body: { label: `${f.name} demo`, persona: 'everyday', days: f.inviteDays } });
      return { ...c, link: inv.link };
    });
    if (r) setDone(r);
  };
  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1>New demo client</h1>
      <p className="muted">Creates an isolated demo shop from a market template, seeds it with test data (about 2 seconds) and returns an invite link.</p>
      <label>Short code (used in the URL)<input value={f.code} onChange={e => setF({ ...f, code: e.target.value.toLowerCase() })} /></label>
      <label>Shop name<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
      <label>Template<select value={f.templateCode} onChange={e => setF({ ...f, templateCode: e.target.value })}>{templates.data?.map(t => <option key={t.templateCode} value={t.templateCode}>{t.name} · {t.currency} · {t.languages}</option>)}</select></label>
      <div className="row">
        <label>Brand colour<input type="color" value={f.primaryColour} onChange={e => setF({ ...f, primaryColour: e.target.value })} /></label>
        <label>Logo (PNG/JPEG/SVG, optional)<input type="file" accept="image/png,image/jpeg,image/svg+xml" onChange={e => pick(e.target.files?.[0])} /></label>
        <label>Invite valid (days)<input type="number" value={f.inviteDays} onChange={e => setF({ ...f, inviteDays: Number(e.target.value) })} style={{ width: 80 }} /></label>
      </div>
      <button className="primary" onClick={create} disabled={act.busy}>{act.busy ? 'Creating and seeding…' : 'Create demo client'}</button>
      {act.node}
      {done && <div className="notice ok stack"><b>{f.name} is ready (seeded in {done.seconds} s).</b><span>Invite link for the client (shown once): <span className="code">{done.link}</span></span><span className="small">Store {done.storeUrl} · Back office {done.adminUrl}</span></div>}
    </div>
  );
}

function Usage() {
  const res = useLoad(() => api(`${P}/usage`), []);
  return <div className="stack"><h1>Demo usage</h1><p className="muted">Pages opened per demo shop and persona (sandbox analytics; no personal data).</p><Loading {...res} /><Table rows={res.data} /></div>;
}

function Trust() {
  const res = useLoad(() => api(`${P}/trust`), []);
  const d = res.data;
  return (
    <div className="stack">
      <h1>Trust queue</h1>
      <Loading {...res} />
      {d && Object.entries(d).map(([k, v]) => <div key={k}><h2>{k}</h2><Table rows={v as any[]} /></div>)}
    </div>
  );
}

function Audit() {
  const [tenant, setTenant] = useState('');
  const [action, setAction] = useState('');
  const [q, setQ] = useState({ tenant: '', action: '' });
  const res = useLoad(() => api(`${P}/audit?take=200${q.tenant ? `&tenant=${q.tenant}` : ''}${q.action ? `&action=${q.action}` : ''}`), [q]);
  return (
    <div className="stack">
      <h1>Audit log</h1>
      <p className="muted">Append-only and hash-chained: each row stores the hash of the previous one, so edits are detectable.</p>
      <form className="row" onSubmit={e => { e.preventDefault(); setQ({ tenant, action }); }}><input placeholder="tenant code" value={tenant} onChange={e => setTenant(e.target.value)} /><input placeholder="action (e.g. config.published)" value={action} onChange={e => setAction(e.target.value)} /><button>Filter</button></form>
      <Loading {...res} />
      <Table rows={res.data} />
    </div>
  );
}

function MarketRules({ canEdit }: { canEdit: boolean }) {
  const res = useLoad(() => api(`${P}/market-rules`), []);
  const [f, setF] = useState({ country: 'FR', brickCode: '', gtin: '', action: 'Hide', minAge: '', reason: '' });
  const act = useAction();
  const add = async () => { if (await act.run(() => api(`${P}/market-rules`, { body: { country: f.country, brickCode: f.brickCode ? Number(f.brickCode) : null, gtin: f.gtin || null, action: f.action, minAge: f.minAge ? Number(f.minAge) : null, reason: f.reason } }), 'Rule added')) res.reload(); };
  const del = async (id: number) => { if (await act.run(() => api(`${P}/market-rules/${id}`, { method: 'DELETE' }), 'Removed') !== undefined) res.reload(); };
  return (
    <div className="stack">
      <h1>Market rules</h1>
      <p className="muted">Country rules hide products or add an age gate in every shop of that market.</p>
      <Loading {...res} />
      <Table rows={res.data} actions={(r: any) => canEdit ? <button className="danger" onClick={() => del(r.ruleId)}>Remove</button> : null} />
      {canEdit && (
        <div className="card row">
          {(['country', 'brickCode', 'gtin', 'minAge', 'reason'] as const).map(k => <label key={k}>{k}<input value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} style={{ width: k === 'reason' ? 220 : 110 }} /></label>)}
          <label>action<select value={f.action} onChange={e => setF({ ...f, action: e.target.value })}><option>Hide</option><option>AgeGate</option></select></label>
          <button className="primary" onClick={add}>Add rule</button>
        </div>
      )}
      {act.node}
    </div>
  );
}

function Insights() {
  const [brand, setBrand] = useState('Solenne');
  const [b, setB] = useState('Solenne');
  const res = useLoad(() => api(`${P}/brand-insights?brand=${encodeURIComponent(b)}`), [b]);
  const d = res.data;
  return (
    <div className="stack">
      <h1>Brand insights</h1>
      <form className="row" onSubmit={e => { e.preventDefault(); setB(brand); }}><input value={brand} onChange={e => setBrand(e.target.value)} /><button>Show</button></form>
      {d && <div className="notice small">Anonymised across all demo shops. Groups smaller than {d.kAnonymityFloor} are suppressed.</div>}
      <Loading {...res} />
      {d && Object.entries(d).filter(([k, v]) => k !== 'kAnonymityFloor' && Array.isArray(v)).map(([k, v]) => <div key={k}><h2>{k}</h2><Table rows={v as any[]} /></div>)}
    </div>
  );
}

function Catalog() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const res = useLoad(() => api(`${P}/catalog/products?q=${encodeURIComponent(query)}`), [query]);
  return (
    <div className="stack">
      <h1>Global catalogue</h1>
      <p className="muted">Real products from Open Beauty Facts (ODbL) plus synthetic sandbox products, classified with GS1 GPC-style bricks.</p>
      <form className="row" onSubmit={e => { e.preventDefault(); setQuery(q); }}><input value={q} onChange={e => setQ(e.target.value)} placeholder="Name, brand or GTIN" /><button>Search</button></form>
      <Loading {...res} />
      <Table rows={Array.isArray(res.data) ? res.data : res.data?.items} />
    </div>
  );
}
