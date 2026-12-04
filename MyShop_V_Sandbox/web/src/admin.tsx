import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { api, ApiError, day, money } from './api';
import { useLang } from './i18n';
import { useTenant } from './tenant';
import { Kpi, Loading, Modal, Table, useAction, useLoad } from './ui';

const OWNER = ['tenant.owner', 'tenant.admin'];
const NAV: { to: string; label: string; roles: string[]; group: string }[] = [
  { to: 'kpis', label: 'Dashboard', roles: [...OWNER, 'tenant.finance', 'tenant.category'], group: 'Business' },
  { to: 'config', label: 'Shop configuration', roles: OWNER, group: 'Business' },
  { to: 'loyalty', label: 'Loyalty rules', roles: [...OWNER, 'tenant.finance'], group: 'Business' },
  { to: 'media', label: 'Retail media', roles: [...OWNER, 'tenant.category', 'tenant.finance'], group: 'Business' },
  { to: 'listings', label: 'Listings & prices', roles: [...OWNER, 'tenant.category'], group: 'Catalogue' },
  { to: 'stock', label: 'Stock', roles: [...OWNER, 'tenant.category', 'tenant.store', 'tenant.warehouse'], group: 'Catalogue' },
  { to: 'pulse', label: 'Pulse board', roles: [...OWNER, 'tenant.category'], group: 'Demand & sourcing' },
  { to: 'sourcing', label: 'Sourcing', roles: [...OWNER, 'tenant.category', 'tenant.warehouse'], group: 'Demand & sourcing' },
  { to: 'picks', label: 'Pick & pack', roles: [...OWNER, 'tenant.store', 'tenant.warehouse'], group: 'Operations' },
  { to: 'orders', label: 'Orders', roles: [...OWNER, 'tenant.store', 'tenant.warehouse', 'tenant.care'], group: 'Operations' },
  { to: 'returns', label: 'Returns', roles: [...OWNER, 'tenant.care'], group: 'Operations' },
  { to: 'invites', label: 'Demo invites', roles: [...OWNER, 'sandbox.presenter'], group: 'Sandbox' },
];

export default function AdminApp() {
  const { me, code } = useTenant();
  const staff = me.roles.some(r => r.startsWith('tenant.'));
  return (
    <Routes>
      <Route path="signin" element={<StaffSignIn />} />
      <Route path="*" element={staff ? <AdminShell /> : <Navigate to={`/t/${code}/admin/signin`} replace />} />
    </Routes>
  );
}

function AdminShell() {
  const { me, cfg, code } = useTenant();
  const items = NAV.filter(n => n.roles.some(r => me.roles.includes(r)));
  const groups = Array.from(new Set(items.map(i => i.group)));
  const tablet = me.roles.includes('tenant.store') || me.roles.includes('tenant.warehouse');
  return (
    <div className={`side ${tablet ? 'tablet' : ''}`}>
      <nav>
        <b style={{ padding: '0 .7rem', color: 'var(--brand)' }}>{cfg.displayName}</b>
        <span className="small muted" style={{ padding: '0 .7rem' }}>Back office · {me.persona}</span>
        {groups.map(g => (
          <div key={g} className="stack" style={{ gap: 2 }}>
            <div className="navhead">{g}</div>
            {items.filter(i => i.group === g).map(i => <NavLink key={i.to} to={`/t/${code}/admin/${i.to}`}>{i.label}</NavLink>)}
          </div>
        ))}
        <div className="navhead">Links</div>
        <NavLink to={`/t/${code}/store`}>Storefront</NavLink>
      </nav>
      <main>
        <Routes>
          <Route index element={<Navigate to={items[0]?.to ?? 'orders'} replace />} />
          <Route path="kpis" element={<Kpis />} />
          <Route path="config" element={<ConfigPage />} />
          <Route path="loyalty" element={<LoyaltyAdmin />} />
          <Route path="media" element={<MediaAdmin />} />
          <Route path="listings" element={<Listings />} />
          <Route path="stock" element={<Stock />} />
          <Route path="pulse" element={<PulseBoard />} />
          <Route path="sourcing" element={<Sourcing />} />
          <Route path="picks" element={<Picks />} />
          <Route path="orders" element={<AdminOrders />} />
          <Route path="returns" element={<ReturnsAdmin />} />
          <Route path="invites" element={<Invites />} />
        </Routes>
      </main>
    </div>
  );
}

/** Runs an action that may need step-up (TOTP re-verification). Presenters can fetch the current demo code. */
export function useStepUp(stepUpPath: string) {
  const { base, me } = useTenant();
  const [pending, setPending] = useState<() => Promise<unknown>>();
  const [code, setCode] = useState('');
  const act = useAction();
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { const r = await fn(); if (ok) act.setMsg({ kind: 'ok', text: ok }); return r; }
    catch (e) {
      if (e instanceof ApiError && e.code === 'step_up_required') { setCode(''); setPending(() => fn); return; }
      act.setMsg({ kind: 'error', text: (e as Error).message });
    }
  };
  const confirm = async () => {
    const r = await act.run(async () => { await api(stepUpPath, { body: { code } }); return pending!(); }, 'Done');
    if (r !== undefined) setPending(undefined);
  };
  const fill = async () => { const r = await api(`${base}/demo/totp`); setCode(r.code); };
  const modal = pending ? (
    <Modal onClose={() => setPending(undefined)}>
      <h2>Confirm with your authenticator</h2>
      <p className="small muted">Sensitive changes need a fresh authenticator code (valid 5 minutes).</p>
      <input value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" placeholder="123456" autoFocus />
      <div className="row end" style={{ marginTop: '.8rem' }}>
        {me.presenter && <button onClick={fill}>Fill demo code</button>}
        <button className="primary" onClick={confirm} disabled={act.busy}>Confirm</button>
      </div>
      {act.node}
    </Modal>
  ) : null;
  return { run, node: <>{act.node}{modal}</> };
}

function StaffSignIn() {
  const { base, code, me } = useTenant();
  const nav = useNavigate();
  const [email, setEmail] = useState(`owner@${code}.myshop.test`);
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<'pw' | 'totp'>('pw');
  const [otp, setOtp] = useState('');
  const act = useAction();
  if (me.roles.some(r => r.startsWith('tenant.'))) return <Navigate to={`/t/${code}/admin`} replace />;
  const pw = async () => { if (await act.run(() => api(`${base}/auth/staff/password`, { body: { email, password } }))) setStep('totp'); };
  const totp = async () => { if (await act.run(() => api(`${base}/auth/staff/totp`, { body: { code: otp } }))) { window.location.href = `/t/${code}/admin`; } };
  return (
    <div className="center">
      <div className="card stack" style={{ width: 400 }}>
        <h1>Staff sign-in</h1>
        {step === 'pw' ? (
          <>
            <label>E-mail<input value={email} onChange={e => setEmail(e.target.value)} /></label>
            <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} /></label>
            <button className="primary" onClick={pw} disabled={act.busy}>Continue</button>
          </>
        ) : (
          <>
            <label>Authenticator code<input value={otp} onChange={e => setOtp(e.target.value)} inputMode="numeric" autoFocus /></label>
            <button className="primary" onClick={totp} disabled={act.busy}>Sign in</button>
          </>
        )}
        {act.node}
        <p className="small muted">Demo staff accounts share one password and one authenticator secret per demo shop. Your invite page shows both.</p>
        <button onClick={() => nav(`/t/${code}/store`)}>Back to the store</button>
      </div>
    </div>
  );
}

function Kpis() {
  const { base, cfg } = useTenant();
  const { lang } = useLang();
  const [days, setDays] = useState(30);
  const res = useLoad(() => api(`${base}/admin/kpis?days=${days}`), [base, days]);
  const d = res.data;
  const cur = cfg.market.currency;
  const max = d ? Math.max(...d.daily.map((x: any) => x.gmv), 1) : 1;
  return (
    <div className="stack">
      <div className="row"><h1 className="grow">Dashboard</h1>
        <select value={days} onChange={e => setDays(Number(e.target.value))}>{[7, 30, 90].map(n => <option key={n} value={n}>Last {n} days</option>)}</select></div>
      <Loading {...res} />
      {d && (
        <>
          <div className="kpis">
            <Kpi label="GMV" value={money(d.tree.gmv, cur, lang)} />
            <Kpi label="Active shoppers" value={d.tree.activeShoppers} />
            <Kpi label="Repeat rate" value={`${d.tree.repeatRatePct}%`} />
            <Kpi label="Average basket" value={money(d.tree.avgBasket, cur, lang)} />
            <Kpi label="Loyalty cost" value={money(d.tree.loyaltyCost, cur, lang)} />
            <Kpi label="Brand-funded rewards" value={money(d.tree.brandFundedRewards, cur, lang)} />
            <Kpi label="Pulse participation" value={`${d.tree.pulseParticipationPct}%`} />
            <Kpi label="Sourcing savings" value={money(d.tree.sourcingSavings, cur, lang)} />
          </div>
          <div className="card"><h3>GMV per day</h3>
            <div className="spark">{d.daily.map((x: any) => <div key={x.day} title={`${day(x.day, lang)}: ${money(x.gmv, cur, lang)}`} style={{ height: `${(100 * x.gmv) / max}%` }} />)}</div>
          </div>
          {d.topBrands && <><h2>Top brands</h2><Table rows={d.topBrands} /></>}
          <p className="small muted">KPIs are refreshed by the insight job every 5 minutes (and after every reset).</p>
        </>
      )}
    </div>
  );
}

function ConfigPage() {
  const { base } = useTenant();
  const res = useLoad(() => api(`${base}/admin/config`), [base]);
  const [text, setText] = useState('');
  const [comment, setComment] = useState('');
  const step = useStepUp(`${base}/auth/step-up`);
  const act = useAction();
  useEffect(() => { if (res.data) setText(JSON.stringify(res.data.draft ?? res.data.published, null, 2)); }, [res.data]);
  const d = res.data;
  const save = async () => {
    let cfg; try { cfg = JSON.parse(text); } catch { act.setMsg({ kind: 'error', text: 'The JSON is not valid.' }); return; }
    if (await act.run(() => api(`${base}/admin/config/draft`, { method: 'PUT', body: { config: cfg, comment } }), 'Draft saved')) res.reload();
  };
  const publish = async () => { if (await step.run(() => api(`${base}/admin/config/publish`, { body: { comment } }), 'Published')) res.reload(); };
  const rollback = async (v: number) => { if (await step.run(() => api(`${base}/admin/config/rollback`, { body: { toVersion: v } }), `Rolled back to v${v}`)) res.reload(); };
  return (
    <div className="stack">
      <h1>Shop configuration</h1>
      <p className="muted">Edit a draft, then publish. Publishing needs step-up (authenticator) and is audited. Changes apply within about 15 seconds.</p>
      <Loading {...res} />
      {d?.draftErrors?.length > 0 && <div className="notice error">{d.draftErrors.join(' · ')}</div>}
      <textarea rows={22} value={text} onChange={e => setText(e.target.value)} style={{ fontFamily: 'ui-monospace, monospace', fontSize: '.8rem' }} />
      <div className="row"><input placeholder="Comment" value={comment} onChange={e => setComment(e.target.value)} style={{ flex: 1 }} />
        <button onClick={save}>Save draft</button><button className="primary" onClick={publish} disabled={!d?.draft}>Publish draft</button></div>
      {act.node}{step.node}
      <h2>Versions</h2>
      <Table rows={d?.versions} actions={(v: any) => v.status === 'Superseded' ? <button onClick={() => rollback(v.version)}>Roll back</button> : null} />
    </div>
  );
}

function LoyaltyAdmin() {
  const { base, cfg } = useTenant();
  const { lang } = useLang();
  const res = useLoad(() => api(`${base}/admin/loyalty`), [base]);
  const step = useStepUp(`${base}/auth/step-up`);
  const act = useAction();
  const [sim, setSim] = useState<any>();
  const today = new Date().toISOString().slice(0, 10);
  const [rule, setRule] = useState({ name: 'Weekend double points', conditionJson: '{"families":[91050000]}', earnRate: 1, multiplier: 2, fundedBy: 'Tenant', fundingBrand: '', validFrom: today, validTo: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) });
  const d = res.data;
  const saveRule = async () => { if (await act.run(() => api(`${base}/admin/loyalty/rules`, { body: { ...rule, ruleId: null, fundingBrand: rule.fundingBrand || null } }), 'Draft rule saved')) res.reload(); };
  const simulate = () => act.run(() => api(`${base}/admin/loyalty/simulate`, { body: { elasticity: 1.5 } })).then(setSim);
  const publish = async () => { if (await step.run(() => api(`${base}/admin/loyalty/publish`, { method: 'POST' }), 'Draft rules published')) res.reload(); };
  const retire = async (id: number) => { if (await act.run(() => api(`${base}/admin/loyalty/rules/${id}/retire`, { method: 'POST' }), 'Retired')) res.reload(); };
  return (
    <div className="stack">
      <h1>{cfg.loyaltyName} · loyalty rules</h1>
      <Loading {...res} />
      {d && <><h2>Tiers</h2><Table rows={d.tiers} cols={['code', 'name', 'minPoints', 'multiplier']} /></>}
      <h2>Rules</h2>
      <Table rows={d?.rules} cols={['ruleId', 'name', 'status', 'earnRate', 'multiplier', 'fundedBy', 'fundingBrand', 'conditionJson', 'validFrom', 'validTo']}
        actions={(r: any) => r.status === 'Published' && r.name !== 'Base earn' ? <button onClick={() => retire(r.ruleId)}>Retire</button> : null} />
      <div className="card stack">
        <h3>New draft rule</h3>
        <div className="row">
          <label>Name<input value={rule.name} onChange={e => setRule({ ...rule, name: e.target.value })} /></label>
          <label>Condition (JSON)<input value={rule.conditionJson} onChange={e => setRule({ ...rule, conditionJson: e.target.value })} /></label>
          <label>Multiplier<input type="number" step="0.25" value={rule.multiplier} onChange={e => setRule({ ...rule, multiplier: Number(e.target.value) })} style={{ width: 80 }} /></label>
          <label>Funded by<select value={rule.fundedBy} onChange={e => setRule({ ...rule, fundedBy: e.target.value })}><option>Tenant</option><option>Brand</option></select></label>
          {rule.fundedBy === 'Brand' && <label>Brand<input value={rule.fundingBrand} onChange={e => setRule({ ...rule, fundingBrand: e.target.value })} /></label>}
          <label>From<input type="date" value={rule.validFrom} onChange={e => setRule({ ...rule, validFrom: e.target.value })} /></label>
          <label>To<input type="date" value={rule.validTo} onChange={e => setRule({ ...rule, validTo: e.target.value })} /></label>
        </div>
        <p className="small muted">Condition members (all optional, all must match): brand, families, bricks, stores, channel, minSpend — e.g. {'{"brand":"Solenne"}'}, {'{"families":[91050000]}'}, {'{"minSpend":40}'}, or {'{}'} for every order.</p>
        <div className="row"><button onClick={saveRule}>Save draft</button><button onClick={simulate}>Simulate on last 90 days</button><button className="primary" onClick={publish}>Publish drafts</button></div>
      </div>
      {act.node}{step.node}
      {sim && (
        <div className="card">
          <h3>Simulation (replay of {sim.orders} orders)</h3>
          <div className="kpis">
            <Kpi label="Reward rate now → draft" value={`${sim.baselineRewardRatePct}% → ${sim.draftRewardRatePct}%`} />
            <Kpi label="Cost now → draft" value={`${money(sim.baselineCost, cfg.market.currency, lang)} → ${money(sim.draftCost, cfg.market.currency, lang)}`} />
            <Kpi label="Of which brand-funded" value={money(sim.brandFundedDraftCost, cfg.market.currency, lang)} />
            <Kpi label="Expected GMV lift" value={money(sim.expectedLiftGmv, cfg.market.currency, lang)} />
          </div>
          <p className="small muted">{sim.assumption}</p>
        </div>
      )}
    </div>
  );
}

function MediaAdmin() {
  const { base } = useTenant();
  const res = useLoad(() => api(`${base}/admin/media`), [base]);
  return <div className="stack"><h1>Retail media</h1><p className="muted">Sponsored listings and brand-funded Pulses, always labelled “Sponsored” in the store.</p><Loading {...res} /><Table rows={res.data} hide={['tenantId', 'campaignId']} /></div>;
}

function Listings() {
  const { base } = useTenant();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const res = useLoad(() => api(`${base}/admin/listings?q=${encodeURIComponent(query)}`), [base, query]);
  const [edit, setEdit] = useState<any>();
  const [csv, setCsv] = useState('gtin;price;reason\n');
  const act = useAction();
  const save = async () => { if (await act.run(() => api(`${base}/admin/prices/${edit.gtin}`, { method: 'PUT', body: { amount: Number(edit.price), reason: edit.reason || null } }), 'Price saved (audited)')) { setEdit(undefined); res.reload(); } };
  const upload = () => act.run(() => api(`${base}/admin/prices/csv`, { body: { csv } }), (r: any) => `Applied ${r.applied} rows${r.rejected ? `; rejected ${r.rejected}: ${r.report.filter((x: any) => !x.ok).map((x: any) => `line ${x.line}: ${x.message}`).join('; ')}` : ''}`).then(res.reload);
  return (
    <div className="stack">
      <h1>Listings & prices</h1>
      <form className="row" onSubmit={e => { e.preventDefault(); setQuery(q); }}><input value={q} onChange={e => setQ(e.target.value)} placeholder="Name or GTIN" /><button>Search</button></form>
      {act.node}
      <Loading {...res} />
      <Table rows={res.data} actions={(r: any) => <button onClick={() => setEdit({ gtin: r.gtin, name: r.name, price: r.onlinePrice, reason: '', ref: r.referencePriceEur })}>Price</button>} />
      <details className="card"><summary>Bulk price upload (CSV)</summary>
        <textarea rows={5} value={csv} onChange={e => setCsv(e.target.value)} style={{ width: '100%', fontFamily: 'monospace' }} />
        <button onClick={upload}>Upload</button>
        <p className="small muted">Prices outside 50–200 % of the reference price need a reason (third column).</p>
      </details>
      {edit && (
        <Modal onClose={() => setEdit(undefined)}>
          <h2>{edit.name}</h2>
          <p className="small muted">Reference price {edit.ref} EUR (converted to the shop currency with sandbox FX rates).</p>
          <label>Price<input type="number" step="0.01" value={edit.price} onChange={e => setEdit({ ...edit, price: e.target.value })} /></label>
          <label>Reason (needed for big changes)<input value={edit.reason} onChange={e => setEdit({ ...edit, reason: e.target.value })} /></label>
          <div className="row end" style={{ marginTop: '.8rem' }}><button onClick={() => setEdit(undefined)}>Cancel</button><button className="primary" onClick={save}>Save</button></div>
          {act.node}
        </Modal>
      )}
    </div>
  );
}

function Stock() {
  const { base } = useTenant();
  const stores = useLoad(() => api<any[]>(`${base}/admin/stores`), [base]);
  const [storeId, setStoreId] = useState<number>();
  const [low, setLow] = useState(false);
  useEffect(() => { if (stores.data && !storeId) setStoreId(stores.data[0]?.storeId); }, [stores.data, storeId]);
  const res = useLoad(() => storeId ? api(`${base}/admin/stock/${storeId}?low=${low}`) : Promise.resolve([]), [base, storeId, low]);
  const act = useAction();
  const adjust = async (gtin: string, delta: number) => { if (await act.run(() => api(`${base}/admin/stock/${storeId}/${gtin}`, { body: { delta, reason: delta > 0 ? 'Delivery received' : 'Damaged' } }))) res.reload(); };
  return (
    <div className="stack">
      <div className="row"><h1 className="grow">Stock</h1>
        <select value={storeId} onChange={e => setStoreId(Number(e.target.value))}>{stores.data?.filter(s => s.type === 'Shop').map(s => <option key={s.storeId} value={s.storeId}>{s.name}</option>)}</select>
        <label className="row" style={{ flexDirection: 'row' }}><input type="checkbox" checked={low} onChange={e => setLow(e.target.checked)} /> Low only</label></div>
      {act.node}
      <Loading {...res} />
      <Table rows={res.data} actions={(r: any) => <span className="row"><button onClick={() => adjust(r.gtin, -1)}>−1</button><button onClick={() => adjust(r.gtin, 10)}>+10</button></span>} />
    </div>
  );
}

function PulseBoard() {
  const { base, cfg } = useTenant();
  const { lang } = useLang();
  const res = useLoad(() => api(`${base}/admin/pulse/board`), [base]);
  const step = useStepUp(`${base}/auth/step-up`);
  const act = useAction();
  const [th, setTh] = useState<number>();
  useEffect(() => { const h = setInterval(res.reload, 15000); return () => clearInterval(h); }, [res.reload]);
  const d = res.data;
  const raise = async (c: any) => { if (await act.run(() => api(`${base}/admin/sourcing/raise`, { body: { campaignId: c.campaignId, district: c.district } }), 'Sourcing request raised; suppliers notified')) res.reload(); };
  const setThreshold = async () => { if (await step.run(() => api(`${base}/admin/pulse/threshold`, { method: 'PUT', body: { committed: th } }), 'Threshold changed')) res.reload(); };
  return (
    <div className="stack">
      <h1>Pulse board</h1>
      <p className="muted">Committed buyers per product and district (would buy + would buy at a lower price, after fraud exclusions). Above the threshold, a sourcing request is raised automatically.</p>
      {d && <div className="row">Threshold: <b>{d.threshold}</b><input type="number" style={{ width: 90 }} value={th ?? d.threshold} onChange={e => setTh(Number(e.target.value))} /><button onClick={setThreshold}>Change</button></div>}
      {act.node}{step.node}
      <Loading {...res} />
      <div className="tablewrap"><table>
        <thead><tr><th>Pulse</th><th>District</th><th>Committed</th><th style={{ width: 200 }} /><th>Would buy / lower / not</th><th>Avg stated price</th><th>Frequent buyers</th><th>Sourcing</th></tr></thead>
        <tbody>{d?.combos.map((c: any) => (
          <tr key={`${c.campaignId}-${c.district}`}>
            <td><b>{c.title}</b><div className="small muted">{c.brand} · {c.segmentName}</div></td>
            <td>{c.district}</td><td><b>{c.committedBuyers}</b></td>
            <td><div className={`bar ${c.overThreshold ? 'over' : ''}`}><div style={{ width: `${Math.min(100, (100 * c.committedBuyers) / d.threshold)}%` }} /></div></td>
            <td>{c.wouldBuy} / {c.wouldBuyLower} / {c.notForMe}</td>
            <td>{c.avgStatedPrice ? money(c.avgStatedPrice, cfg.market.currency, lang) : '–'} <span className="muted small">(target {money(c.targetPrice, cfg.market.currency, lang)})</span></td>
            <td>{c.frequentPct}%</td>
            <td>{c.requestId ? <span className="badge brand">#{c.requestId} {c.requestStatus}</span> : c.overThreshold ? <button onClick={() => raise(c)}>Raise now</button> : <span className="muted small">below threshold</span>}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}

function Sourcing() {
  const { base, cfg } = useTenant();
  const { lang } = useLang();
  const res = useLoad(() => api<any[]>(`${base}/admin/sourcing`), [base]);
  const [sel, setSel] = useState<number>();
  const rk = useLoad(() => sel ? api(`${base}/admin/sourcing/${sel}/ranking`) : Promise.resolve(null), [base, sel]);
  const act = useAction();
  const reload = () => { res.reload(); rk.reload(); };
  const close = async () => { if (await act.run(() => api(`${base}/admin/sourcing/${sel}/close`, { method: 'POST' }), 'Round closed: bids are now visible')) reload(); };
  const award = async (bidId: number, first: boolean) => {
    const reason = first ? null : prompt('This bid is not ranked first. Reason for the override (audited):');
    if (!first && !reason) return;
    if (await act.run(() => api(`${base}/admin/sourcing/${sel}/award`, { body: { bidId, overrideReason: reason } }), (r: any) => `Purchase order ${r.poNo} issued: ${money(r.total, cfg.market.currency, lang)}`)) reload();
  };
  const receive = async () => { if (await act.run(() => api(`${base}/admin/sourcing/${sel}/receive`, { method: 'POST' }), (r: any) => `Received ${r.received} units; ${r.votersNotified} voters notified`)) reload(); };
  const r = rk.data;
  return (
    <div className="stack">
      <h1>Sourcing</h1>
      <Loading {...res} />
      <Table rows={res.data} cols={['requestId', 'title', 'quantity', 'targetPrice', 'status', 'bidCount', 'closesAt', 'poNo', 'poStatus', 'savings']}
        actions={(x: any) => <button onClick={() => setSel(x.requestId)}>Open</button>} />
      {act.node}
      {r && (
        <div className="card stack">
          <h2>{r.request.title}</h2>
          <div className="small">Quantity {r.request.quantity} · target cost {money(r.request.targetPrice, cfg.market.currency, lang)} · weights: price {r.weights.price}, lead time {r.weights.lead}, MOQ {r.weights.moq}, quality {r.weights.quality}</div>
          {r.sealed ? (
            <div className="notice">Sealed round: {r.bidsReceived} bids received. Amounts stay hidden from the shop until the round closes ({day(r.request.closesAt, lang)}).
              <div><button onClick={close}>Close round now</button></div></div>
          ) : (
            <div className="tablewrap"><table>
              <thead><tr><th>Rank</th><th>Supplier</th><th>Unit cost</th><th>Lead time</th><th>MOQ</th><th>Quality</th><th>Score</th><th>Why</th><th /></tr></thead>
              <tbody>{r.ranked.map((b: any) => (
                <tr key={b.bid.bidId}><td>{b.rank}</td><td>{b.bid.partner}</td><td>{money(b.bid.unitCost, cfg.market.currency, lang)}</td><td>{b.bid.leadTimeDays} d</td><td>{b.bid.moq}</td><td>{b.bid.qualityScore}</td><td><b>{b.score.toFixed(3)}</b></td>
                  <td className="small">{b.lines.map((l: any) => <div key={l.criterion}>{l.explanation}</div>)}</td>
                  <td>{!r.purchaseOrder && <button className={b.rank === 1 ? 'primary' : ''} onClick={() => award(b.bid.bidId, b.rank === 1)}>Award</button>}</td></tr>
              ))}</tbody>
            </table></div>
          )}
          {r.purchaseOrder && <div className="notice ok">PO {r.purchaseOrder.poNo} · {r.purchaseOrder.status} · {money(r.purchaseOrder.total, cfg.market.currency, lang)} {r.purchaseOrder.status === 'Issued' && <button onClick={receive}>Mark received</button>}</div>}
        </div>
      )}
    </div>
  );
}

function Picks() {
  const { base, me } = useTenant();
  const res = useLoad(() => api(`${base}/admin/picks`), [base]);
  const act = useAction();
  const [collect, setCollect] = useState<{ orderId: number; code: string }>();
  useEffect(() => { const h = setInterval(res.reload, 10000); return () => clearInterval(h); }, [res.reload]);
  const canAct = me.roles.includes('tenant.store') || me.roles.includes('tenant.warehouse');
  const advance = async (id: number) => { if (await act.run(() => api(`${base}/admin/picks/${id}/advance`, { method: 'POST' }))) res.reload(); };
  const doCollect = async () => { if (await act.run(() => api(`${base}/admin/orders/${collect!.orderId}/collect`, { body: { code: collect!.code } }), 'Handed over to the customer')) { setCollect(undefined); res.reload(); } };
  const next: Record<string, string> = { Open: 'Picked', Picked: 'Packed', Packed: 'Ready for hand-over' };
  return (
    <div className="stack">
      <h1>Pick & pack</h1>
      {!canAct && <p className="muted">Store and warehouse staff advance tasks; you can watch the queue.</p>}
      {act.node}
      <Loading {...res} />
      <Table rows={res.data?.tasks} cols={['orderNo', 'status', 'deliveryType', 'store', 'customer', 'slotStart', 'compartment', 'shipmentStatus', 'updatedAt']}
        actions={(t: any) => canAct && (
          t.status === 'Ready' && t.deliveryType !== 'Home'
            ? <button className="primary" onClick={() => setCollect({ orderId: t.orderId, code: '' })}>Collect…</button>
            : t.status === 'Ready' ? <span className="small muted">waiting for rider</span>
            : next[t.status] ? <button className="primary" onClick={() => advance(t.pickTaskId)}>{next[t.status]}</button> : null)} />
      {collect && (
        <Modal onClose={() => setCollect(undefined)}>
          <h2>Customer collection</h2>
          <label>Collection code shown on the customer's order<input value={collect.code} onChange={e => setCollect({ ...collect, code: e.target.value })} autoFocus /></label>
          <div className="row end" style={{ marginTop: '.8rem' }}><button className="primary" onClick={doCollect}>Hand over</button></div>
          {act.node}
        </Modal>
      )}
    </div>
  );
}

function AdminOrders() {
  const { base } = useTenant();
  const [status, setStatus] = useState('');
  const res = useLoad(() => api(`${base}/admin/orders${status ? `?status=${status}` : ''}`), [base, status]);
  const [sel, setSel] = useState<number>();
  const detail = useLoad(() => sel ? api(`${base}/admin/orders/${sel}`) : Promise.resolve(null), [base, sel]);
  return (
    <div className="stack">
      <div className="row"><h1 className="grow">Orders</h1>
        <select value={status} onChange={e => setStatus(e.target.value)}>{['', 'Paid', 'Picking', 'Ready', 'Shipped', 'Delivered', 'Collected', 'PaymentPending', 'Cancelled'].map(s => <option key={s} value={s}>{s || 'All'}</option>)}</select></div>
      <Loading {...res} />
      <Table rows={res.data} actions={(o: any) => <button onClick={() => setSel(o.orderId)}>View</button>} />
      {detail.data && (
        <Modal onClose={() => setSel(undefined)}>
          <h2>{detail.data.order.orderNo}</h2>
          <Table rows={detail.data.lines} cols={['name', 'qty', 'unitPrice', 'lineTotal', 'seller']} />
          <h3>Payments</h3><Table rows={detail.data.payments} cols={['method', 'amount', 'status', 'declineReason']} />
          <h3>Timeline</h3><Table rows={detail.data.timeline} />
        </Modal>
      )}
    </div>
  );
}

function ReturnsAdmin() {
  const { base } = useTenant();
  const res = useLoad(() => api(`${base}/admin/returns`), [base]);
  const policy = useLoad(() => api(`${base}/admin/returns/policy`), [base]);
  return (
    <div className="stack">
      <h1>Returns</h1>
      {policy.data && <div className="notice small">Policy: unopened {policy.data.policy?.unopenedWindowDays ?? policy.data.unopenedWindowDays} days · opened hygiene items {String(policy.data.policy?.openedHygieneReturnable ?? policy.data.openedHygieneReturnable)} · faulty → replacement first · transit damage → instant replacement · points option +{policy.data.policy?.pointsBonusPct ?? policy.data.pointsBonusPct}%</div>}
      <Loading {...res} />
      <Table rows={res.data} />
    </div>
  );
}

function Invites() {
  const { base, has } = useTenant();
  const res = useLoad(() => api(`${base}/demo/invites`), [base]);
  const [label, setLabel] = useState('Client walkthrough');
  const [persona, setPersona] = useState('everyday');
  const [created, setCreated] = useState<any>();
  const act = useAction();
  const canEdit = has('tenant.owner', 'tenant.admin');
  const create = async () => { const r = await act.run(() => api(`${base}/demo/invites`, { body: { label, persona, days: 7 } })); if (r) { setCreated(r); res.reload(); } };
  const revoke = async (id: number) => { if (await act.run(() => api(`${base}/demo/invites/${id}`, { method: 'DELETE' }), 'Revoked')) res.reload(); };
  return (
    <div className="stack">
      <h1>Demo invites</h1>
      <p className="muted">An invite link signs a viewer in to this demo shop (and only this one) with the persona switcher. Links expire; revoke them at any time.</p>
      {canEdit && (
        <div className="row"><input value={label} onChange={e => setLabel(e.target.value)} />
          <select value={persona} onChange={e => setPersona(e.target.value)}>{['everyday', 'loyal', 'parent', 'reviewer', 'owner', 'category', 'store', 'supplier', 'brand', 'rider'].map(p => <option key={p}>{p}</option>)}</select>
          <button className="primary" onClick={create}>Create invite</button></div>
      )}
      {created && <div className="notice ok">Invite link (shown once): <span className="code">{created.link}</span></div>}
      {act.node}
      <Table rows={res.data} actions={(i: any) => canEdit && !i.revokedAt ? <button className="danger" onClick={() => revoke(i.inviteId)}>Revoke</button> : null} />
    </div>
  );
}
