import { useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, day, deviceId, money, when } from './api';
import { useLang, useT } from './i18n';
import { useTenant } from './tenant';
import { Loading, Modal, Stars, Table, useAction, useLoad } from './ui';

type Card = { gtin: string; name: string; brand: string; size: string; brick?: string; price: number; currency: string; imageUrl: string; rating?: number | null; placementId?: number };

export default function StoreApp() {
  return (
    <>
      <StoreHeader />
      <div className="page">
        <Routes>
          <Route index element={<Home />} />
          <Route path="search" element={<Search />} />
          <Route path="p/:gtin" element={<Product />} />
          <Route path="cart" element={<Cart />} />
          <Route path="checkout" element={<Checkout />} />
          <Route path="orders" element={<Orders />} />
          <Route path="orders/:id" element={<OrderDetail />} />
          <Route path="rewards" element={<Rewards />} />
          <Route path="pulse" element={<PulsePage />} />
          <Route path="returns/:id" element={<ReturnPage />} />
          <Route path="reviews" element={<ReviewPage />} />
          <Route path="signin" element={<SignIn />} />
        </Routes>
      </div>
    </>
  );
}

function StoreHeader() {
  const { code, base, cfg, me } = useTenant();
  const t = useT();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const shopper = me.roles.includes('shopper');
  const signOut = async () => { await api(`${base}/auth/signout`, { method: 'POST' }); window.location.href = `/t/${code}/store`; };
  return (
    <header className="topbar">
      <Link to={`/t/${code}/store`} className="logo">
        {cfg.brand.logoPath ? <img src={`${base}/brand/logo`} alt="" /> : null}{cfg.displayName}
      </Link>
      <form className="row grow" onSubmit={e => { e.preventDefault(); nav(`/t/${code}/store/search?q=${encodeURIComponent(q)}`); }}>
        <input style={{ flex: 1, minWidth: 160 }} placeholder={t('search')} value={q} onChange={e => setQ(e.target.value)} aria-label={t('search')} />
        <button className="primary">{t('searchBtn')}</button>
      </form>
      <nav>
        {cfg.modules.pulse && <NavLink to={`/t/${code}/store/pulse`}>{t('pulse')}</NavLink>}
        {shopper && <NavLink to={`/t/${code}/store/rewards`}>{t('rewards')}</NavLink>}
        {shopper && <NavLink to={`/t/${code}/store/orders`}>{t('orders')}</NavLink>}
        <NavLink to={`/t/${code}/store/cart`}>{t('cart')}</NavLink>
        {shopper ? <a href="#" onClick={e => { e.preventDefault(); signOut(); }}>{t('signOut')}</a> : <NavLink to={`/t/${code}/store/signin`}>{t('signIn')}</NavLink>}
      </nav>
    </header>
  );
}

export function ProductCard({ p, onAdd }: { p: Card; onAdd?: () => void }) {
  const { code, base } = useTenant();
  const t = useT();
  const { lang } = useLang();
  const click = () => { if (p.placementId) api(`${base}/sponsored/${p.placementId}/click`, { method: 'POST' }).catch(() => {}); };
  return (
    <div className="card product">
      {p.placementId ? <span className="badge sponsored">{t('sponsored')}</span> : null}
      <Link to={`/t/${code}/store/p/${p.gtin}`} onClick={click}><img src={p.imageUrl} alt="" loading="lazy" /></Link>
      <div className="brand">{p.brand}</div>
      <Link to={`/t/${code}/store/p/${p.gtin}`} onClick={click} className="name">{p.name}</Link>
      <div className="small muted">{p.size}{p.brick ? ` · ${p.brick}` : ''}</div>
      {p.rating ? <Stars value={p.rating} /> : null}
      <div className="row"><span className="price">{money(p.price, p.currency, lang)}</span><span className="grow" />{onAdd && <button onClick={onAdd}>+</button>}</div>
    </div>
  );
}

const answerLabel = (t: ReturnType<typeof useT>, a: string) => a === 'WouldBuy' ? t('wouldBuy') : a === 'WouldBuyLower' ? t('wouldBuyLower') : t('notForMe');

function useAddToCart() {
  const { base, code, me } = useTenant();
  const nav = useNavigate();
  const act = useAction();
  const t = useT();
  const add = async (gtin: string, qty = 1, offerId?: number) => {
    if (!me.roles.includes('shopper')) { nav(`/t/${code}/store/signin`); return; }
    const cart = await api<{ lines: { gtin: string; qty: number; offerId: number | null }[] }>(`${base}/cart`);
    const existing = cart.lines.find(l => l.gtin === gtin && (l.offerId ?? undefined) === offerId)?.qty ?? 0;
    await act.run(() => api(`${base}/cart/lines`, { method: 'PUT', body: { gtin, qty: existing + qty, offerId: offerId ?? null } }), t('added'));
  };
  return { add, node: act.node };
}

function Home() {
  const { base, code, cfg } = useTenant();
  const t = useT();
  const { lang } = useLang();
  const home = useLoad(() => api(`${base}/home`), [base]);
  const featured = useLoad(() => api<{ items: Card[]; sponsored: Card[] }>(`${base}/search?sort=popular`), [base]);
  const cart = useAddToCart();
  const h = home.data;
  return (
    <div className="stack">
      <div className="card" style={{ background: 'color-mix(in srgb, var(--brand) 10%, white)' }}>
        <h1>{cfg.displayName}</h1>
        <p className="muted">{cfg.brand.tagline}</p>
        {h?.me && <p>{h.me.displayName} · {cfg.loyaltyName}: <b>{h.me.balance}</b> {t('points')} ({h.me.tierCode})</p>}
      </div>
      {cart.node}
      {h?.reorder?.length > 0 && (
        <section>
          <h2>{t('reorder')}</h2>
          <p className="small muted">{t('aiLabel')}</p>
          <div className="grid wide">
            {h.reorder.map((r: any) => (
              <div key={r.gtin} className="card row">
                <img src={`/img/p/${r.gtin}.svg`} alt="" style={{ width: 64, height: 64 }} onError={e => (e.currentTarget.style.display = 'none')} />
                <div className="grow stack" style={{ gap: 2 }}>
                  <Link to={`/t/${code}/store/p/${r.gtin}`}><b>{r.name}</b></Link>
                  <span className="small muted">{r.brand} · {t('reorderIn', { n: r.daysLeft })}</span>
                </div>
                <button className="primary" onClick={() => cart.add(r.gtin)}>{t('addToCart')}</button>
              </div>
            ))}
          </div>
        </section>
      )}
      {cfg.modules.pulse && h?.pulses?.length > 0 && (
        <section>
          <h2>{t('pulseTitle')}</h2>
          <div className="grid wide">
            {h.pulses.slice(0, 3).map((p: any) => (
              <div key={p.campaignId} className="card stack">
                {p.fundedBy === 'Brand' && <span className="badge sponsored">{t('sponsored')} · {p.brand}</span>}
                <b>{p.title}</b>
                <span className="muted small">{money(p.targetPrice, cfg.market.currency, lang)} · {p.votes} votes</span>
                <Link className="btn" to={`/t/${code}/store/pulse`}>{p.myAnswer ? `✓ ${answerLabel(t, p.myAnswer)}` : t('pulse')}</Link>
              </div>
            ))}
          </div>
        </section>
      )}
      <section>
        <h2>{t('all')}</h2>
        <Loading {...featured} />
        <div className="grid">
          {featured.data?.sponsored?.map(p => <ProductCard key={'s' + p.gtin} p={p} onAdd={() => cart.add(p.gtin)} />)}
          {featured.data?.items.slice(0, 16).map(p => <ProductCard key={p.gtin} p={p} onAdd={() => cart.add(p.gtin)} />)}
        </div>
      </section>
    </div>
  );
}

function Search() {
  const { base } = useTenant();
  const t = useT();
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') ?? '', brick = sp.get('brick') ?? '', brand = sp.get('brand') ?? '', sort = sp.get('sort') ?? '', page = Number(sp.get('page') ?? 0);
  const qs = new URLSearchParams({ q, ...(brick && { brick }), ...(brand && { brand }), ...(sort && { sort }), page: String(page) });
  const res = useLoad(() => api<{ total: number; items: Card[]; sponsored: Card[]; facets: any; searchMode: string }>(`${base}/search?${qs}`), [base, qs.toString()]);
  const cart = useAddToCart();
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete('page'); setSp(n); };
  const d = res.data;
  return (
    <div className="stack">
      <div className="row">
        <h1 className="grow">{q ? `“${q}”` : t('all')} <span className="muted small">{d && t('results', { n: d.total })}</span></h1>
        <label>{t('sort')}<select value={sort} onChange={e => set('sort', e.target.value)}>
          <option value="">{t('relevance')}</option><option value="price_asc">{t('priceLow')}</option><option value="price_desc">{t('priceHigh')}</option>
        </select></label>
      </div>
      {d && (
        <div className="row small">
          <span className="chips">{d.facets.bricks.map((b: any) => <button key={b.value} className={String(b.value) === brick ? 'on' : ''} onClick={() => set('brick', String(b.value) === brick ? '' : String(b.value))}>{b.label} ({b.count})</button>)}</span>
          <span className="chips">{d.facets.brands.map((b: any) => <button key={b.value} className={b.value === brand ? 'on' : ''} onClick={() => set('brand', b.value === brand ? '' : b.value)}>{b.value} ({b.count})</button>)}</span>
        </div>
      )}
      {cart.node}
      <Loading {...res} />
      <div className="grid">
        {d?.sponsored?.map(p => <ProductCard key={'s' + p.gtin} p={p} onAdd={() => cart.add(p.gtin)} />)}
        {d?.items.map(p => <ProductCard key={p.gtin} p={p} onAdd={() => cart.add(p.gtin)} />)}
      </div>
      {d && d.total > (page + 1) * 24 && <button onClick={() => { const n = new URLSearchParams(sp); n.set('page', String(page + 1)); setSp(n); }}>→</button>}
      {d && <p className="small muted">Search mode: {d.searchMode}</p>}
    </div>
  );
}

function Product() {
  const { gtin } = useParams();
  const { base, me } = useTenant();
  const t = useT();
  const { lang } = useLang();
  const [likeMe, setLikeMe] = useState(false);
  const res = useLoad(() => api(`${base}/products/${gtin}?likeMe=${likeMe}`), [base, gtin, likeMe]);
  const cart = useAddToCart();
  const act = useAction();
  const d = res.data;
  if (!d) return <Loading {...res} />;
  const p = d.product, img = d.images[0];
  const joinGroup = () => act.run(() => api(`${base}/group-buys/${d.groupBuy.groupBuyId}/join`, { body: { qty: 1, method: 'PayAtPickup', cardToken: null } }), 'Joined the group buy').then(res.reload);
  return (
    <div className="stack">
      <div className="split">
        <div className="card">
          <img src={img?.url} alt="" style={{ width: '100%', aspectRatio: '1', objectFit: 'contain' }} />
          {img?.attribution && <p className="small muted">Image: {img.attribution}</p>}
        </div>
        <div className="stack">
          <span className="brand muted">{p.brand}</span>
          <h1>{p.name}</h1>
          <span className="muted">{p.size} · {p.class} › {p.brick} · GTIN {p.gtin}</span>
          {p.source === 'OBF' ? <span className="badge brand">Open Beauty Facts (ODbL)</span> : <span className="badge">Synthetic sandbox product</span>}
          <span className="price" style={{ fontSize: '1.6rem' }}>{money(p.price, p.currency, lang)}</span>
          {p.minAge && <span className="badge bad">{p.minAge}+</span>}
          <div className="row">
            <button className="primary" onClick={() => cart.add(p.gtin)}>{t('addToCart')}</button>
          </div>
          {cart.node}
          <div className="small">{d.stock.map((s: any) => <div key={s.storeId}>{s.name}: {s.available > 0 ? <span className="badge ok">{t('inStock')} ({s.available})</span> : <span className="badge bad">{t('outOfStock')}</span>}</div>)}</div>
          {d.groupBuy && (
            <div className="card stack">
              <b>{t('groupBuy')}: {money(d.groupBuy.unlockedPrice, d.groupBuy.currency, lang)} <span className="muted">({money(d.groupBuy.regularPrice, d.groupBuy.currency, lang)})</span></b>
              <div className={`bar ${d.groupBuy.joined >= d.groupBuy.targetCount ? 'over' : ''}`}><div style={{ width: `${Math.min(100, (100 * d.groupBuy.joined) / d.groupBuy.targetCount)}%` }} /></div>
              <span className="small">{d.groupBuy.joined} / {d.groupBuy.targetCount} · {d.groupBuy.status} · {day(d.groupBuy.deadline, lang)}</span>
              {me.roles.includes('shopper') && !d.groupBuy.iJoined && <button onClick={joinGroup}>{t('join')}</button>}
              {act.node}
            </div>
          )}
          {d.offers.length > 0 && (
            <div className="card"><h3>{t('offers')}</h3>
              {d.offers.map((o: any) => <div key={o.offerId} className="row"><span className="grow">{o.seller}{o.isHouse ? '' : ' (marketplace)'} · {o.deliveryDays}d</span><b>{money(o.price, o.currency, lang)}</b><button onClick={() => cart.add(p.gtin, 1, o.offerId)}>+</button></div>)}
            </div>
          )}
          {p.ingredients && <details><summary>{t('ingredients')}</summary><p className="small">{p.ingredients}</p></details>}
        </div>
      </div>
      <section className="card">
        <div className="row"><h2 className="grow">{t('reviews')} {d.ratings.summary.reviews > 0 && <Stars value={d.ratings.summary.overall} />} <span className="muted small">({d.ratings.summary.reviews})</span></h2>
          {d.ratings.myTraits?.traitsConsent && <label className="row" style={{ flexDirection: 'row' }}><input type="checkbox" checked={likeMe} onChange={e => setLikeMe(e.target.checked)} /> {t('likeMe')}</label>}
        </div>
        <div className="kpis">{d.ratings.elementScores.map((e: any) => <div key={e.element} className="kpi"><div className="v">{e.score}</div><div className="l">{e.element} · {e.ratings}</div></div>)}</div>
        {d.ratings.reviews.map((r: any, i: number) => <div key={i} style={{ borderTop: '1px solid var(--line)', padding: '.5rem 0' }}><Stars value={r.overall} /> <b>{r.displayName}</b> <span className="muted small">{r.skinType} {r.ageBand} · {day(r.createdAt, lang)} · verified buyer</span><div>{r.body}</div></div>)}
      </section>
      {d.similar.length > 0 && <section><h2>{t('similar')} <span className="small muted">{t('aiLabel')}</span></h2><div className="grid">{d.similar.map((s: Card) => <ProductCard key={s.gtin} p={s} />)}</div></section>}
    </div>
  );
}

function Cart() {
  const { base, code, me } = useTenant();
  const t = useT();
  const { lang } = useLang();
  const nav = useNavigate();
  const cart = useLoad(() => me.roles.includes('shopper') ? api(`${base}/cart`) : Promise.resolve(null), [base]);
  const act = useAction();
  if (!me.roles.includes('shopper')) return <div className="card"><p>{t('signIn')} → <Link to={`/t/${code}/store/signin`}>{t('signIn')}</Link></p></div>;
  const c = cart.data;
  const setQty = (l: any, qty: number) => act.run(() => api(`${base}/cart/lines`, { method: 'PUT', body: { gtin: l.gtin, qty, offerId: l.offerId } })).then(cart.reload);
  return (
    <div className="stack">
      <h1>{t('cart')}</h1>
      <Loading {...cart} />{act.node}
      {c && c.lines.length === 0 && <p className="muted">{t('empty')}</p>}
      {c?.lines.map((l: any) => (
        <div key={l.gtin + (l.offerId ?? '')} className="card row">
          <img src={l.imageUrl} alt="" style={{ width: 56, height: 56, objectFit: 'contain' }} />
          <div className="grow"><b>{l.name}</b><div className="small muted">{l.brand}{l.seller ? ` · ${l.seller}` : ''}</div></div>
          <input type="number" min={0} value={l.qty} style={{ width: 64 }} onChange={e => setQty(l, Number(e.target.value))} aria-label={t('qty')} />
          <b style={{ width: 90, textAlign: 'end' }}>{money(l.lineTotal, c.currency, lang)}</b>
          <button onClick={() => setQty(l, 0)}>{t('remove')}</button>
        </div>
      ))}
      {c?.lines.length > 0 && (
        <div className="row end"><b>{t('subtotal')}: {money(c.subtotal, c.currency, lang)}</b><button className="primary" onClick={() => nav(`/t/${code}/store/checkout`)}>{t('checkout')}</button></div>
      )}
    </div>
  );
}

function Checkout() {
  const { base, code, cfg } = useTenant();
  const t = useT();
  const { lang } = useLang();
  const nav = useNavigate();
  const opts = useLoad(() => api(`${base}/checkout/options`), [base]);
  const cart = useLoad(() => api(`${base}/cart`), [base]);
  const [delivery, setDelivery] = useState('');
  const [slotId, setSlotId] = useState<number>();
  const [storeId, setStoreId] = useState<number>();
  const [method, setMethod] = useState('Card');
  const [pan, setPan] = useState('4242 4242 4242 4242');
  const [points, setPoints] = useState(0);
  const [challenge, setChallenge] = useState<any>();
  const [idem] = useState(() => crypto.randomUUID());
  const act = useAction();
  const o = opts.data, c = cart.data;
  useEffect(() => {
    if (!o || delivery) return;
    setDelivery(cfg.delivery.home && o.slots.length ? 'Home' : cfg.delivery.clickCollect ? 'ClickCollect' : 'Locker');
    setSlotId(o.slots[0]?.slotId); setStoreId(o.stores[0]?.storeId);
  }, [o, delivery, cfg]);
  if (!o || !c) return <Loading error={opts.error ?? cart.error} loading />;

  const place = async () => {
    const r = await act.run(async () => {
      let cardToken: string | null = null;
      if (method === 'Card') cardToken = (await api(`${base}/psp/tokenize`, { body: { pan, expiry: '12/30', cvc: '123' } })).token;
      return api(`${base}/orders`, {
        body: {
          deliveryType: delivery, slotId: delivery === 'Home' ? slotId : null,
          storeId: delivery === 'ClickCollect' ? storeId : delivery === 'Locker' ? o.lockers[0]?.storeId : null,
          paymentMethod: method, cardToken, pointsToBurn: points, idempotencyKey: idem,
        },
      });
    });
    if (!r) return;
    if (r.challenge) setChallenge(r);
    else nav(`/t/${code}/store/orders/${r.orderId}?placed=1`);
  };
  const complete = async (success: boolean) => {
    const r = await act.run(() => api(`${base}/payments/${challenge.challenge.paymentId}/challenge`, { body: { success } }));
    setChallenge(undefined);
    if (r) nav(`/t/${code}/store/orders/${r.orderId}?placed=1`);
  };
  const fee = delivery === 'Home' ? (c.subtotal >= o.freeAbove ? 0 : (o.slots.find((s: any) => s.slotId === slotId)?.fee ?? o.homeFee)) : 0;
  return (
    <div className="split">
      <div className="stack">
        <h1>{t('checkout')}</h1>
        <div className="card stack">
          <h3>{t('delivery')}</h3>
          <div className="chips">
            {cfg.delivery.home && <button className={delivery === 'Home' ? 'on' : ''} onClick={() => setDelivery('Home')}>{t('homeDelivery')}</button>}
            {cfg.delivery.clickCollect && <button className={delivery === 'ClickCollect' ? 'on' : ''} onClick={() => setDelivery('ClickCollect')}>{t('clickCollect')}</button>}
            {cfg.delivery.lockers && o.lockers.length > 0 && <button className={delivery === 'Locker' ? 'on' : ''} onClick={() => setDelivery('Locker')}>{t('locker')}</button>}
          </div>
          {delivery === 'Home' && <label>{t('slot')}<select value={slotId} onChange={e => setSlotId(Number(e.target.value))}>{o.slots.map((s: any) => <option key={s.slotId} value={s.slotId}>{when(s.startsAt, lang)} – {new Date(s.endsAt + 'Z').toLocaleTimeString(lang, { timeStyle: 'short' })} ({s.free} free)</option>)}</select></label>}
          {delivery === 'ClickCollect' && <label>{t('stores')}<select value={storeId} onChange={e => setStoreId(Number(e.target.value))}>{o.stores.map((s: any) => <option key={s.storeId} value={s.storeId}>{s.name} {s.allInStock ? '✓' : '(partial stock)'}</option>)}</select></label>}
          {delivery === 'Locker' && <p className="small">{o.lockers[0]?.name} · {o.lockers[0]?.freeCompartments} free compartments</p>}
        </div>
        <div className="card stack">
          <h3>{t('payment')}</h3>
          <div className="chips">{o.payments.filter((p: string) => p !== 'Points').map((p: string) => <button key={p} className={method === p ? 'on' : ''} onClick={() => setMethod(p)}>{p}</button>)}</div>
          {method === 'Card' && (
            <>
              <label>{t('cardNumber')}<input value={pan} onChange={e => setPan(e.target.value)} inputMode="numeric" /></label>
              <div className="notice small"><b>{t('testCards')}</b>{o.testCards.map((tc: any) => <div key={tc.number}><a href="#" onClick={e => { e.preventDefault(); setPan(tc.number); }}><span className="code">{tc.number}</span></a> → {tc.outcome}</div>)}</div>
            </>
          )}
          {c.maxPointsBurn > 0 && <label>{t('usePoints')} (max {c.maxPointsBurn} = {money(c.maxPointsBurn * c.pointValue, c.currency, lang)})<input type="number" min={0} max={c.maxPointsBurn} value={points} onChange={e => setPoints(Math.min(c.maxPointsBurn, Number(e.target.value)))} /></label>}
        </div>
      </div>
      <div className="stack">
        <div className="card stack">
          {c.lines.map((l: any) => <div key={l.gtin + (l.offerId ?? '')} className="row"><span className="grow">{l.qty} × {l.name}</span><span>{money(l.lineTotal, c.currency, lang)}</span></div>)}
          <hr />
          <div className="row"><span className="grow">{t('subtotal')}</span>{money(c.subtotal, c.currency, lang)}</div>
          <div className="row"><span className="grow">{t('delivery')}</span>{fee === 0 ? t('free') : money(fee, c.currency, lang)}</div>
          {points > 0 && <div className="row"><span className="grow">{t('usePoints')}</span>−{money(points * c.pointValue, c.currency, lang)}</div>}
          <div className="row"><b className="grow">{t('total')}</b><b>{money(c.subtotal + fee - points * c.pointValue, c.currency, lang)}</b></div>
          <button className="primary" disabled={act.busy || c.lines.length === 0} onClick={place}>{act.busy ? '…' : t('placeOrder')}</button>
          {act.node}
        </div>
      </div>
      {challenge && (
        <Modal onClose={() => {}}>
          <h2>{t('challenge')}</h2>
          <p className="small muted">Simulated bank page (FakePsp). Reference {challenge.challenge.pspReference}. No real bank is contacted.</p>
          <div className="row end"><button className="danger" onClick={() => complete(false)}>{t('decline')}</button><button className="primary" onClick={() => complete(true)}>{t('approve')}</button></div>
        </Modal>
      )}
    </div>
  );
}

function Orders() {
  const { base, code } = useTenant();
  const t = useT();
  const { lang } = useLang();
  const res = useLoad(() => api<any[]>(`${base}/orders`), [base]);
  return (
    <div className="stack">
      <div className="row"><h1 className="grow">{t('orders')}</h1><Link to={`/t/${code}/store/reviews`}>{t('writeReview')}</Link></div>
      <Loading {...res} />
      {res.data?.map(o => (
        <Link key={o.orderId} to={`/t/${code}/store/orders/${o.orderId}`} className="card row" style={{ color: 'inherit' }}>
          <b>{o.orderNo}</b><span className="muted">{day(o.placedAt, lang)}</span><span className="badge">{o.status}</span><span className="small">{o.deliveryType}</span>
          <span className="grow" /><b>{money(o.total, o.currency, lang)}</b>
        </Link>
      ))}
    </div>
  );
}

function OrderDetail() {
  const { id } = useParams();
  const { base, code } = useTenant();
  const t = useT();
  const { lang } = useLang();
  const [sp] = useSearchParams();
  const res = useLoad(() => api(`${base}/orders/${id}`), [base, id]);
  useEffect(() => { const h = setInterval(res.reload, 8000); return () => clearInterval(h); }, [res.reload]);
  const d = res.data;
  if (!d) return <Loading {...res} />;
  const o = d.order;
  return (
    <div className="stack">
      {sp.get('placed') && <div className="notice ok">{t('orderPlaced')}: {o.orderNo}</div>}
      <div className="row"><h1 className="grow">{o.orderNo}</h1><span className="badge brand">{o.status}</span></div>
      <div className="split">
        <div className="card stack">
          {d.lines.map((l: any) => <div key={l.orderLineId} className="row"><span className="grow">{l.qty} × {l.name}</span>{money(l.lineTotal, o.currency, lang)}</div>)}
          <div className="row"><b className="grow">{t('total')}</b><b>{money(o.total, o.currency, lang)}</b></div>
          <div className="small muted">+{o.pointsEarned} {t('points')} {o.pointsBurned ? `· −${o.pointsBurned}` : ''}</div>
          {o.collectionCode && <div className="notice">Collection code: <span className="code">{o.collectionCode}</span></div>}
          {o.lockerCode && <div className="notice">Locker {o.compartment}: code <span className="code">{o.lockerCode}</span></div>}
          {['Delivered', 'Collected'].includes(o.status) && <Link className="btn" to={`/t/${code}/store/returns/${o.orderId}`}>{t('returnItems')}</Link>}
        </div>
        <div className="card stack">
          <h3>{t('track')}</h3>
          <div className="small">{o.deliveryType} · {o.storeName ?? o.district} {o.slotStart && `· ${when(o.slotStart, lang)}`}</div>
          <Table rows={d.timeline} />
          <h3>{t('payment')}</h3>
          <Table rows={d.payments} cols={['method', 'amount', 'status', 'declineReason']} />
        </div>
      </div>
    </div>
  );
}

function Rewards() {
  const { base, cfg } = useTenant();
  const t = useT();
  const { lang } = useLang();
  const res = useLoad(() => api(`${base}/loyalty/me`), [base]);
  const d = res.data;
  if (!d) return <Loading {...res} />;
  return (
    <div className="stack">
      <h1>{cfg.loyaltyName}</h1>
      <div className="kpis">
        <div className="kpi"><div className="v">{d.balance}</div><div className="l">{t('balance')} ≈ {money(d.value, cfg.market.currency, lang)}</div></div>
        <div className="kpi"><div className="v">{d.tier}</div><div className="l">{t('tier')}</div></div>
        <div className="kpi"><div className="v">{d.lifetime}</div><div className="l">Lifetime</div></div>
      </div>
      {d.nextTier && <><div className="bar"><div style={{ width: `${Math.max(3, 100 - (100 * d.nextTier.pointsToGo) / (d.tiers.find((x: any) => x.code === d.nextTier.code)?.minPoints || 1))}%` }} /></div><p>{t('nextTier', { n: d.nextTier.pointsToGo, tier: d.nextTier.name })}</p></>}
      {d.bonuses.length > 0 && <div className="card"><h3>Bonuses</h3>{d.bonuses.map((b: any) => <div key={b.name}>{b.name} {b.fundedBy === 'Brand' && <span className="badge sponsored">{t('sponsored')} · {b.fundingBrand}</span>} <span className="muted small">→ {day(b.validTo, lang)}</span></div>)}</div>}
      <h2>History</h2>
      <Table rows={d.ledger} />
    </div>
  );
}

function PulsePage() {
  const { base, code, cfg, me } = useTenant();
  const t = useT();
  const { lang } = useLang();
  const res = useLoad(() => api<any[]>(`${base}/pulse/live`), [base]);
  const [lower, setLower] = useState<{ id: number; price: string }>();
  const act = useAction();
  const vote = async (id: number, answer: string, statedPrice?: number) => {
    if (!me.roles.includes('shopper')) { window.location.href = `/t/${code}/store/signin`; return; }
    const r = await act.run(() => api(`${base}/pulse/${id}/vote`, { body: { answer, statedPrice: statedPrice ?? null, frequency: 'Monthly', deviceFingerprint: deviceId() } }),
      (x: any) => x.counted ? t('thanksVote') : `${t('thanksVote')} (${x.reason})`);
    if (r) { setLower(undefined); res.reload(); }
  };
  return (
    <div className="stack">
      <h1>{t('pulseTitle')}</h1>
      {act.node}
      <Loading {...res} />
      <div className="grid wide">
        {res.data?.map(p => (
          <div key={p.campaignId} className="card stack">
            {p.fundedBy === 'Brand' && <span className="badge sponsored">{t('sponsored')} · {p.brand}</span>}
            {p.imageUrl && <img src={p.imageUrl} alt="" style={{ width: '100%', maxHeight: 160, objectFit: 'contain' }} />}
            <b>{p.title}</b>
            <span className="small muted">{p.segmentName} · {money(p.targetPrice, cfg.market.currency, lang)} · → {day(p.endsAt, lang)}</span>
            {p.myAnswer ? <span className="badge ok">✓ {answerLabel(t, p.myAnswer)}</span> : (
              <div className="stack">
                <button className="primary" onClick={() => vote(p.campaignId, 'WouldBuy')}>{t('wouldBuy')}</button>
                {lower && lower.id === p.campaignId
                  ? <div className="row"><input type="number" step="0.01" value={lower.price} onChange={e => setLower({ id: p.campaignId, price: e.target.value })} style={{ width: 100 }} /><button onClick={() => vote(p.campaignId, 'WouldBuyLower', Number(lower.price))}>{t('submit')}</button></div>
                  : <button onClick={() => setLower({ id: p.campaignId, price: (p.targetPrice * 0.85).toFixed(2) })}>{t('wouldBuyLower')}</button>}
                <button onClick={() => vote(p.campaignId, 'NotForMe')}>{t('notForMe')}</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const REASONS = ['Unopened', 'OpenedHygiene', 'Faulty', 'TransitDamage', 'ChangedMind'];
const OUTCOMES = ['Refund', 'Points', 'Replacement'];

function ReturnPage() {
  const { id } = useParams();
  const { base, code } = useTenant();
  const t = useT();
  const nav = useNavigate();
  const [reason, setReason] = useState('Unopened');
  const [opened, setOpened] = useState(false);
  const [picked, setPicked] = useState<Record<number, boolean>>({});
  const [outcome, setOutcome] = useState('Refund');
  const [photo, setPhoto] = useState<File>();
  const res = useLoad(() => api(`${base}/returns/options?orderId=${id}&reason=${reason}&opened=${opened}`), [base, id, reason, opened]);
  const act = useAction();
  const d = res.data;
  const submit = async () => {
    const lines = d.lines.filter((l: any) => picked[l.line.orderLineId]).map((l: any) => ({ orderLineId: l.line.orderLineId, qty: l.line.qty - l.line.returned }));
    const r = await act.run(() => api(`${base}/returns`, { body: { orderId: Number(id), reason, opened, outcome, method: 'StoreDropOff', lines } }));
    if (r && photo) { const f = new FormData(); f.append('file', photo); await act.run(() => api(`${base}/returns/${r.caseId}/evidence`, { form: f })); }
    if (r) act.setMsg({ kind: 'ok', text: `Case ${r.caseId}: ${r.status} · ${r.outcome}${r.refund ? ` · refund ${r.refund}` : ''}${r.bonusPoints ? ` · +${r.bonusPoints} points` : ''}` });
  };
  return (
    <div className="stack">
      <h1>{t('returnItems')}</h1>
      <div className="row">
        <label>{t('reason')}<select value={reason} onChange={e => setReason(e.target.value)}>{REASONS.map(r => <option key={r}>{r}</option>)}</select></label>
        <label className="row" style={{ flexDirection: 'row' }}><input type="checkbox" checked={opened} onChange={e => setOpened(e.target.checked)} /> Opened</label>
      </div>
      <Loading {...res} />
      {d?.lines.map((l: any) => (
        <div key={l.line.orderLineId} className="card row">
          <input type="checkbox" disabled={l.decision.isRefused || l.line.returned >= l.line.qty} checked={!!picked[l.line.orderLineId]} onChange={e => setPicked({ ...picked, [l.line.orderLineId]: e.target.checked })} />
          <div className="grow"><b>{l.line.name}</b><div className="small">{l.decision.explanation}</div></div>
          {l.decision.photoRequired && <span className="badge">photo</span>}
        </div>
      ))}
      <div className="row">
        <label>Outcome<select value={outcome} onChange={e => setOutcome(e.target.value)}>{OUTCOMES.map(o => <option key={o}>{o}</option>)}</select></label>
        <label>Photo<input type="file" accept="image/*" onChange={e => setPhoto(e.target.files?.[0])} /></label>
        <button className="primary" disabled={act.busy} onClick={submit}>{t('submit')}</button>
        <button onClick={() => nav(`/t/${code}/store/orders/${id}`)}>{t('back')}</button>
      </div>
      {act.node}
    </div>
  );
}

function ReviewPage() {
  const { base } = useTenant();
  const t = useT();
  const res = useLoad(() => api<any[]>(`${base}/reviews/reviewable`), [base]);
  const [sel, setSel] = useState<any>();
  const [overall, setOverall] = useState(5);
  const [body, setBody] = useState('');
  const [els, setEls] = useState<Record<string, number>>({});
  const [share, setShare] = useState(false);
  const act = useAction();
  const elements: string[] = sel?.elements ? JSON.parse(sel.elements) : [];
  const submit = async () => {
    const r = await act.run(() => api(`${base}/reviews`, { body: { orderLineId: sel.orderLineId, overall, body, elements: els, shareTraits: share, skinType: share ? 'Combination' : null, ageBand: share ? '25-34' : null } }), 'Thanks — review published');
    if (r) { setSel(undefined); res.reload(); }
  };
  return (
    <div className="stack">
      <h1>{t('writeReview')}</h1>
      {act.node}
      <Loading {...res} />
      {!sel && res.data?.map(r => <div key={r.orderLineId} className="card row"><span className="grow">{r.name} <span className="muted small">{r.orderNo}</span></span><button onClick={() => { setSel(r); setEls({}); }}>{t('writeReview')}</button></div>)}
      {sel && (
        <div className="card stack">
          <b>{sel.name}</b>
          <label>Overall<select value={overall} onChange={e => setOverall(Number(e.target.value))}>{[5, 4, 3, 2, 1].map(n => <option key={n}>{n}</option>)}</select></label>
          {elements.map(e => <label key={e}>{e}<select value={els[e] ?? ''} onChange={x => setEls({ ...els, [e]: Number(x.target.value) })}><option value="">–</option>{[5, 4, 3, 2, 1].map(n => <option key={n}>{n}</option>)}</select></label>)}
          <textarea rows={3} value={body} onChange={e => setBody(e.target.value)} />
          <label className="row" style={{ flexDirection: 'row' }}><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} /> Share my skin type and age band (optional, for “people like me”)</label>
          <div className="row"><button className="primary" onClick={submit}>{t('submit')}</button><button onClick={() => setSel(undefined)}>{t('back')}</button></div>
        </div>
      )}
    </div>
  );
}

function SignIn() {
  const { base, code } = useTenant();
  const t = useT();
  const [contact, setContact] = useState('+999 600 000 001');
  const [codeSent, setCodeSent] = useState(false);
  const [otp, setOtp] = useState('');
  const act = useAction();
  const send = async () => {
    const r = await act.run(() => api(`${base}/auth/code`, { body: { contact } }), (x: any) => `Code sent to the Demo Inbox — no real SMS or e-mail is sent.${x.demoCode ? ` Sandbox code: ${x.demoCode}` : ''}`);
    if (r) { setCodeSent(true); if (r.demoCode) setOtp(r.demoCode); }
  };
  const verify = async () => { if (await act.run(() => api(`${base}/auth/verify`, { body: { contact, code: otp } }))) window.location.href = `/t/${code}/store`; };
  return (
    <div className="center">
      <div className="card stack" style={{ width: 380 }}>
        <h1>{t('signIn')}</h1>
        <label>{t('contact')}<input value={contact} onChange={e => setContact(e.target.value)} /></label>
        {!codeSent ? <button className="primary" onClick={send} disabled={act.busy}>{t('sendCode')}</button> : (
          <>
            <label>{t('code')}<input value={otp} onChange={e => setOtp(e.target.value)} inputMode="numeric" autoFocus /></label>
            <button className="primary" onClick={verify} disabled={act.busy}>{t('verify')}</button>
            <Link to={`/t/${code}/inbox`} target="_blank">{t('inbox')} ↗</Link>
          </>
        )}
        {act.node}
        <hr />
        <Link to={`/t/${code}/admin/signin`} className="small">Staff sign-in</Link>
      </div>
    </div>
  );
}
