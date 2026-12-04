import { useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api, day, money } from './api';
import { useLang } from './i18n';
import { useTenant } from './tenant';
import { Kpi, Loading, Table, useAction, useLoad } from './ui';

export default function PartnerApp() {
  const { me, code, cfg } = useTenant();
  const is = (r: string) => me.roles.includes(r);
  const items = [
    is('partner.supplier') && { to: 'bids', label: 'Sourcing requests' },
    is('partner.brand') && { to: 'campaigns', label: 'Pulse campaigns' },
    is('partner.brand') && { to: 'media', label: 'Sponsored listings' },
    (is('partner.brand') || is('partner.advisor')) && { to: 'insights', label: 'Brand insights' },
    is('partner.rider') && { to: 'rider', label: 'My deliveries' },
  ].filter(Boolean) as { to: string; label: string }[];
  if (items.length === 0) return <div className="page"><div className="notice">Partner sign-in is through the demo persona switcher (supplier, brand, rider, advisor).</div></div>;
  return (
    <div className="side">
      <nav>
        <b style={{ padding: '0 .7rem', color: 'var(--brand)' }}>{cfg.displayName}</b>
        <span className="small muted" style={{ padding: '0 .7rem' }}>Partner portal · {me.persona}</span>
        <div className="navhead">Partner</div>
        {items.map(i => <NavLink key={i.to} to={`/t/${code}/partner/${i.to}`}>{i.label}</NavLink>)}
      </nav>
      <main>
        <Routes>
          <Route index element={<Navigate to={items[0].to} replace />} />
          <Route path="bids" element={<SupplierBids />} />
          <Route path="campaigns" element={<BrandCampaigns />} />
          <Route path="media" element={<BrandMedia />} />
          <Route path="insights" element={<BrandInsights />} />
          <Route path="rider" element={<RiderJobs />} />
        </Routes>
      </main>
    </div>
  );
}

function SupplierBids() {
  const { base, cfg } = useTenant();
  const { lang } = useLang();
  const res = useLoad(() => api<any[]>(`${base}/partner/sourcing`), [base]);
  const [bid, setBid] = useState<Record<number, { unitCost: string; leadTimeDays: string; moq: string }>>({});
  const act = useAction();
  const submit = async (r: any) => {
    const b = bid[r.requestId] ?? { unitCost: (r.targetPrice * 0.95).toFixed(2), leadTimeDays: '7', moq: '100' };
    if (await act.run(() => api(`${base}/partner/sourcing/${r.requestId}/bids`, { body: { unitCost: Number(b.unitCost), leadTimeDays: Number(b.leadTimeDays), moq: Number(b.moq) } }), 'Sealed bid submitted. The shop cannot see it until the round closes.')) res.reload();
  };
  const field = (r: any, k: 'unitCost' | 'leadTimeDays' | 'moq', def: string) => (
    <input style={{ width: 80 }} value={bid[r.requestId]?.[k] ?? def} onChange={e => setBid({ ...bid, [r.requestId]: { ...(bid[r.requestId] ?? { unitCost: (r.targetPrice * 0.95).toFixed(2), leadTimeDays: '7', moq: '100' }), [k]: e.target.value } })} />
  );
  return (
    <div className="stack">
      <h1>Sourcing requests</h1>
      <p className="muted">Sealed bids: other suppliers' bids are never shown to you, and the shop sees amounts only after the round closes.</p>
      {act.node}
      <Loading {...res} />
      {res.data?.map(r => (
        <div key={r.requestId} className="card stack">
          <div className="row"><b className="grow">{r.title}</b><span className="badge">{r.status}</span>{r.won ? <span className="badge ok">Won · {r.poNo}</span> : null}</div>
          <span className="small muted">Quantity {r.quantity} · target {money(r.targetPrice, cfg.market.currency, lang)} · closes {day(r.closesAt, lang)}</span>
          {r.myBidId ? <span>Your bid: {money(r.myUnitCost, cfg.market.currency, lang)} · {r.myLeadTime} days · MOQ {r.myMoq}</span>
            : r.status === 'Open' && !r.closedAt ? (
              <div className="row">
                <label>Unit cost{field(r, 'unitCost', (r.targetPrice * 0.95).toFixed(2))}</label>
                <label>Lead time (days){field(r, 'leadTimeDays', '7')}</label>
                <label>MOQ{field(r, 'moq', '100')}</label>
                <button className="primary" onClick={() => submit(r)}>Submit sealed bid</button>
              </div>
            ) : <span className="muted small">Round closed.</span>}
        </div>
      ))}
    </div>
  );
}

function BrandCampaigns() {
  const { base, cfg } = useTenant();
  const res = useLoad(() => api(`${base}/partner/campaigns`), [base]);
  const [f, setF] = useState({ title: 'Would you try our new SPF30 tinted fluid?', conceptName: 'Solenne tinted fluid SPF30', segmentName: 'Sun care', districts: '', targetPrice: '19.99', days: '14', mediaBudget: '300' });
  const act = useAction();
  const create = async () => {
    if (await act.run(() => api(`${base}/partner/campaigns`, { body: { ...f, gtin: null, targetPrice: Number(f.targetPrice), days: Number(f.days), mediaBudget: Number(f.mediaBudget), districts: f.districts || 'all' } }), 'Pulse published (labelled “Sponsored” in the store)')) res.reload();
  };
  return (
    <div className="stack">
      <h1>Pulse campaigns</h1>
      <p className="muted">Aggregated answers only; individual shoppers are never shown. Threshold for sourcing: {res.data?.threshold} committed buyers per district.</p>
      <Loading {...res} />
      <Table rows={res.data?.rows} />
      <div className="card stack">
        <h3>Test a new concept</h3>
        <div className="row">
          {(['title', 'conceptName', 'segmentName', 'targetPrice', 'days', 'mediaBudget'] as const).map(k => <label key={k}>{k}<input value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>)}
        </div>
        <button className="primary" onClick={create}>Publish Pulse ({cfg.market.currency})</button>
        {act.node}
      </div>
    </div>
  );
}

function BrandMedia() {
  const { base } = useTenant();
  const res = useLoad(() => api(`${base}/partner/media`), [base]);
  const [f, setF] = useState({ gtin: '', budget: '200', costPerClick: '0.30', days: '14' });
  const act = useAction();
  const create = async () => { if (await act.run(() => api(`${base}/partner/media`, { body: { gtin: f.gtin, budget: Number(f.budget), costPerClick: Number(f.costPerClick), days: Number(f.days) } }), 'Sponsored listing live')) res.reload(); };
  return (
    <div className="stack">
      <h1>Sponsored listings</h1>
      <Loading {...res} />
      <Table rows={res.data} hide={['tenantId', 'campaignId']} />
      <div className="card row">
        {(['gtin', 'budget', 'costPerClick', 'days'] as const).map(k => <label key={k}>{k}<input value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>)}
        <button className="primary" onClick={create}>Create</button>
      </div>
      {act.node}
    </div>
  );
}

export function BrandInsights({ path }: { path?: string }) {
  const { base } = useTenant();
  const res = useLoad(() => api(path ?? `${base}/partner/insights`), [base, path]);
  const d = res.data;
  return (
    <div className="stack">
      <h1>Brand insights</h1>
      <Loading {...res} />
      {d && <div className="notice small">Cross-shop, anonymised. Any group smaller than {d.kAnonymityFloor} reviewers or shoppers is suppressed (k-anonymity).</div>}
      {d && Object.entries(d).filter(([k, v]) => k !== 'kAnonymityFloor' && k !== 'brands' && Array.isArray(v)).map(([k, v]) => <div key={k}><h2>{k}</h2><Table rows={v as any[]} /></div>)}
    </div>
  );
}

function RiderJobs() {
  const { base } = useTenant();
  const res = useLoad(() => api<any[]>(`${base}/partner/rider/jobs`), [base]);
  const act = useAction();
  const advance = async (s: any, photo?: File) => {
    const f = new FormData(); if (photo) f.append('photo', photo);
    if (await act.run(() => api(`${base}/partner/rider/shipments/${s.shipmentId}/advance`, { form: f }), (r: any) => `Shipment ${r.status ?? 'updated'}`)) res.reload();
  };
  return (
    <div className="stack" style={{ maxWidth: 520 }}>
      <h1>My deliveries</h1>
      {act.node}
      <Loading {...res} />
      {res.data?.length === 0 && <p className="muted">No jobs right now. Ready home-delivery orders are assigned to you automatically.</p>}
      {res.data?.map(s => (
        <div key={s.shipmentId} className="card stack tablet">
          <div className="row"><b className="grow">{s.orderNo}</b><span className="badge brand">{s.status}</span></div>
          <span>{s.pickupFrom} → {s.dropDistrict} · {s.customer}</span>
          <span className="small muted">{day(s.slotStart)} · pick status {s.pickStatus}</span>
          {s.status === 'Assigned' && <button className="primary" onClick={() => advance(s)}>Picked up</button>}
          {s.status === 'PickedUp' && <button className="primary" onClick={() => advance(s)}>Out for delivery</button>}
          {s.status === 'OutForDelivery' && <label>Proof photo, then delivered<input type="file" accept="image/*" capture="environment" onChange={e => advance(s, e.target.files?.[0])} /></label>}
          {s.status === 'OutForDelivery' && <button onClick={() => advance(s)}>Delivered (no photo)</button>}
        </div>
      ))}
      <div className="kpis"><Kpi label="Open jobs" value={res.data?.length ?? 0} /></div>
    </div>
  );
}
