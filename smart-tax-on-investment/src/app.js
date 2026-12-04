/* SmartTaxOnInvestment – UI. Depends on STI_DATA, STI_CHAPTERS, STI_GUIDES, STI_ENGINE. */
{
  const E = window.STI_ENGINE, BASE = window.STI_DATA, CH = window.STI_CHAPTERS, G = window.STI_GUIDES;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sti.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sti.' + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const CODES = Object.keys(BASE.COUNTRIES);
  const NAMES = {}; CODES.forEach((c) => (NAMES[c] = CH[c] ? CH[c].name.replace(' (generic framework)', ' (generic)') : c));
  const nm = (c) => NAMES[c] || c;
  const assetOf = (id) => BASE.ASSETS.find((a) => a.id === id);

  const DEFAULT = { cit: 'IN', res: 'AE', mkt: 'IN', status: 'individual', wrapper: 'free', band: 1, risk: 'moderate', asset: 'equities', years: 10, amount: 10000, treaty: true };
  const PRESETS = [
    ['Indian NRI in Dubai buying Indian shares', { cit: 'IN', res: 'AE', mkt: 'IN', status: 'individual', band: 1, risk: 'moderate', asset: 'equities', years: 10 }],
    ['US expat in London buying UK funds', { cit: 'US', res: 'GB', mkt: 'GB', status: 'individual', band: 2, risk: 'moderate', asset: 'funds', years: 10 }],
    ['Singapore resident buying US shares', { cit: 'SG', res: 'SG', mkt: 'US', status: 'individual', band: 1, risk: 'aggressive', asset: 'equities', years: 15 }],
    ['German saver in German ETFs', { cit: 'DE', res: 'DE', mkt: 'DE', status: 'individual', band: 1, risk: 'moderate', asset: 'funds', years: 20 }],
    ['British retiree in Spain holding gilts', { cit: 'GB', res: 'ES', mkt: 'GB', status: 'individual', band: 1, risk: 'conservative', asset: 'bonds', years: 7 }],
    ['Canadian couple, joint account, index funds', { cit: 'CA', res: 'CA', mkt: 'CA', status: 'joint', band: 1, risk: 'moderate', asset: 'funds', years: 25 }],
    ['Australian super fund member', { cit: 'AU', res: 'AU', mkt: 'AU', status: 'retirement', wrapper: 'free', band: 1, risk: 'aggressive', asset: 'funds', years: 30 }],
    ['UK charity investing in US shares', { cit: 'GB', res: 'GB', mkt: 'US', status: 'exempt', band: 1, risk: 'moderate', asset: 'equities', years: 10 }],
    ['Mainland China resident buying Hong Kong shares', { cit: 'CN', res: 'CN', mkt: 'HK', status: 'individual', band: 1, risk: 'moderate', asset: 'equities', years: 5 }],
    ['Brazilian resident holding crypto', { cit: 'BR', res: 'BR', mkt: 'BR', status: 'individual', band: 1, risk: 'aggressive', asset: 'crypto', years: 3 }],
    ['Japanese holding cash at home (inflation check)', { cit: 'JP', res: 'JP', mkt: 'JP', status: 'individual', band: 1, risk: 'conservative', asset: 'cash', years: 10 }],
    ['Dutch investor in a family holding company', { cit: 'NL', res: 'NL', mkt: 'US', status: 'entity', band: 1, risk: 'moderate', asset: 'equities', years: 12 }]
  ];

  let S = Object.assign({}, DEFAULT, store.get('persona', {}));
  let A = store.get('assump', null) || E.defaultAssumptions(BASE);
  let TO = store.get('taxov', {});
  let D = buildData();
  let view = 'calculator';
  let R, F, TL;

  function buildData() {
    const d = clone(BASE);
    Object.keys(TO).forEach((c) => { if (d.COUNTRIES[c]) d.COUNTRIES[c] = Object.assign({}, d.COUNTRIES[c], TO[c]); });
    return d;
  }

  /* ---------- formatting ---------- */
  const money = (x, dp = 2) => (x < 0 ? '−$' : '$') + Math.abs(x).toFixed(dp);
  const cents = (x) => { const c = x * 100; return (c >= 10 ? c.toFixed(1) : c.toFixed(2)).replace(/\.0+$/, '') + '¢'; };
  const pct = (x, dp = 1) => (x * 100).toFixed(dp) + '%';
  const amt = (x) => (x < 0 ? '−' : '') + '$' + Math.round(Math.abs(x)).toLocaleString('en-US');
  const rateTxt = (r) => (Math.round(r * 1000) / 1000) + '%';

  /* ---------- persona controls ---------- */
  function fillSelects() {
    const opts = CODES.map((c) => `<option value="${c}">${esc(nm(c))}</option>`).join('');
    ['cit', 'res', 'mkt', 'rsCountry', 'cmpA', 'cmpB', 'cmpC', 'asTaxCountry'].forEach((id) => ($(id).innerHTML = opts));
    $('preset').innerHTML = '<option value="">Example personas…</option>' + PRESETS.map((p, i) => `<option value="${i}">${esc(p[0])}</option>`).join('');
    $('status').innerHTML = BASE.STATUSES.map((s) => `<button type="button" data-v="${s.id}">${esc(s.name)}</button>`).join('');
    $('asset').innerHTML = BASE.ASSETS.map((a) => `<button type="button" data-v="${a.id}">${esc(a.short)}<small>Risk: ${esc(a.risk)}</small></button>`).join('');
  }

  function segBind(id, key, conv) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button[data-v]'); if (!b) return;
      S[key] = conv ? conv(b.dataset.v) : b.dataset.v; update();
    });
  }
  const segSet = (id, v) => $(id).querySelectorAll('button[data-v]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));

  function renderPersona() {
    $('cit').value = S.cit; $('res').value = S.res; $('mkt').value = S.mkt;
    segSet('status', S.status); segSet('wrapper', S.wrapper); segSet('band', S.band); segSet('risk', S.risk); segSet('asset', S.asset);
    $('years').value = S.years; $('yearsOut').textContent = S.years + (S.years === 1 ? ' year' : ' years');
    $('amount').value = S.amount; $('treaty').checked = S.treaty !== false;
    const wrap = S.status === 'retirement' || S.asset === 'retirement';
    $('wrapField').hidden = !wrap;
    const st = F.residency, hz = F.horizon;
    $('statusBox').innerHTML = `<b>${esc(st.name)}</b><br><span class="muted">${esc(nm(S.cit))} citizen, tax resident in ${esc(nm(S.res))}, investing in ${esc(nm(S.mkt))}.</span>`;
    $('statusHint').textContent = G.status[S.status];
    $('horizonHint').textContent = `${E.HORIZON_NAME[hz]}: ${G.horizon[hz]}`;
  }

  /* ---------- compute ---------- */
  function compute() {
    R = E.simulate(S, A, D);
    F = E.flags(S, R, D, NAMES);
    TL = E.timeline(S, A, D, 30);
  }

  function update(skipSave) {
    S.years = Math.min(30, Math.max(1, +S.years || 1));
    compute();
    renderPersona();
    renderSticky();
    renderView();
    if (!skipSave) store.set('persona', S);
  }

  function renderSticky() {
    $('stickyResult').innerHTML = `<span>Tax per $1: <b>${cents(R.totalTax)}</b></span><span>Net ${money(R.net)}</span><span>Today ${money(R.realNet)}</span><span>Grade ${esc(R.grade)}</span>`;
  }

  function renderView() {
    ({ calculator: renderCalc, timeline: renderTimeline, compare: renderCompare, portfolio: renderPortfolio, research: renderResearch, assumptions: renderAssumptions })[view]();
  }

  /* ---------- calculator ---------- */
  function taxParts(r) {
    const c = r.comp;
    return {
      src: c.srcInc + c.srcGain,
      home: c.resInc + c.resGain + c.withdrawal - c.relief + c.deemed,
      other: c.txBuy + c.txSell + c.annual + c.citInc + c.citGain
    };
  }

  function renderCalc() {
    const a = assetOf(S.asset);
    const N = R.years;
    $('calcTitle').textContent = R.totalTax > 0.00005
      ? `Exit after ${N} ${N === 1 ? 'year' : 'years'}: ${cents(R.totalTax)} of every $1 goes to tax`
      : `Exit after ${N} ${N === 1 ? 'year' : 'years'}: no tax on this $1`;
    $('calcSub').textContent = `${a.name} in ${nm(S.mkt)}. $1 grows to ${money(R.gross)} before tax and ${money(R.net)} after tax, worth ${money(R.realNet)} in today’s money in ${nm(S.res)}.`;
    const v = $('verdict'); v.className = 'verdict ' + F.verdict; v.textContent = { feasible: 'Feasible', caution: 'Feasible with cautions', blocked: 'Not permitted' }[F.verdict];

    /* dollar bar */
    const p = taxParts(R);
    const forgone = Math.max(0, R.gross - R.net - R.totalTax);
    const inflLoss = Math.max(0, R.net - R.realNet);
    const realNet = Math.max(0, Math.min(R.realNet, R.net));
    const segs = [
      ['seg-net', realNet, 'Kept in today’s money', 'var(--net)'],
      ['seg-infl', inflLoss, 'Lost to inflation', 'var(--infl)'],
      ['seg-tax', p.home, 'Home-country tax', 'var(--brick)'],
      ['seg-tax2', p.src, 'Tax at source (market)', 'var(--brick2)'],
      ['seg-tax3', p.other + forgone, 'Other taxes and growth forgone on tax', 'var(--brick3)']
    ];
    const scale = Math.max(R.gross, 1, segs.reduce((s, x) => s + x[1], 0));
    $('dbar').innerHTML = segs.map(([cls, val, lab]) => `<div class="${cls}" style="width:${(Math.max(0, val) / scale) * 100}%" title="${esc(lab)}: ${money(val, 3)}"></div>`).join('') +
      `<div class="dmark" style="left:${(1 / scale) * 100}%"></div>`;
    const lastRight = (R.gross / scale) * 100;
    $('dscale').innerHTML = `<span style="left:${Math.min(96, (1 / scale) * 100)}%">your $1</span>` + (Math.abs(lastRight - 100 / scale) > 14 ? `<span style="left:${Math.min(94, lastRight)}%">${money(R.gross)} before tax</span>` : '');
    $('dscaleTop').innerHTML = '';
    $('barTitle').textContent = `Where $1 ends up after ${N} ${N === 1 ? 'year' : 'years'}`;
    $('legend').innerHTML = segs.filter((s) => s[1] > 0.0004).map(([cls, val, lab, col]) =>
      `<span><i style="background:${cls === 'seg-infl' ? 'repeating-linear-gradient(135deg,var(--infl) 0 3px,transparent 3px 6px);border:1px solid var(--infl)' : col}"></i>${esc(lab)} <b>${money(val)}</b></span>`).join('');

    /* KPIs */
    const fxTxt = S.res === S.mkt ? 'same currency' : `${CH[S.mkt].currency} vs ${CH[S.res].currency}`;
    const k = [
      ['tax', 'Tax per $1 invested', cents(R.totalTax), `${pct(R.totalTax)} of principal`],
      ['', 'Effective rate on the gain', R.grossGain > 0 ? pct(R.effRate) : 'n/a', `gain before tax ${money(R.grossGain)}`],
      ['', 'Net at exit', money(R.net), `${pct(R.netCAGR)} a year after tax`],
      ['', 'In today’s money', money(R.realNet), `${pct(R.realCAGR)} a year real`],
      ['', 'Tax drag', (R.drag * 100).toFixed(2) + ' pts', `${pct(R.grossCAGR)} → ${pct(R.netCAGR)} a year`],
      ['', 'Money depreciation', '×' + (1 / R.inflIndex).toFixed(2), `$1 buys ${cents(1 / R.inflIndex)} of today’s goods`],
      ['', 'Currency drift', (R.fxDrift >= 0 ? '+' : '') + pct(R.fxDrift), fxTxt],
      ['', 'Tax efficiency', R.grade, 'A best, E worst']
    ];
    $('kpis').innerHTML = k.map(([c, kk, vv, d]) => `<div class="kpi ${c}"><div class="k">${esc(kk)}</div><div class="v">${esc(vv)}</div><div class="d">${esc(d)}</div></div>`).join('');

    renderNote();
    drawTimeline();
    $('flags').innerHTML = F.list.map((f) => `<li class="${f.level}">${esc(f.text)}${f.est ? ' <a href="#assumptions">Review</a>' : ''}</li>`).join('') || '<li>No special restrictions found for this persona.</li>';
  }

  function renderNote() {
    const r = R.rates, c = R.comp, m = S.amount || 1;
    const lt = R.longTerm;
    const L = [];
    const add = (item, rate, v, cls) => L.push({ item, rate, v, cls });
    add('Invested', '', 1, '');
    add(`Value at exit before tax (${pct(R.localReturn)} a year in ${CH[S.mkt].currency}${S.res !== S.mkt ? ', currency drift ' + pct(R.fxStep - 1) + ' a year' : ''})`, '', R.gross, '');
    const t = (item, rate, v) => { if (v > 0.000005) add(item, rate, -v, 'taxrow'); };
    t(`Purchase tax in ${nm(S.mkt)}`, rateTxt(r.txBuy), c.txBuy);
    t(`Withholding at source on income (${nm(S.mkt)})`, rateTxt(r.srcInc), c.srcInc);
    t(`Home tax on income (${nm(S.res)}${r.domestic ? '' : ', after foreign tax credit'})`, rateTxt(r.resInc), c.resInc);
    t(`Citizenship top-up on income (${nm(S.cit)})`, r.cit ? rateTxt(r.cit.inc) : '', c.citInc);
    t('Annual value taxes (wealth, deemed return, IVAFE, ISK or FIF)', r.fif ? rateTxt(r.fif) + ' of value' : rateTxt(r.annual) + ' of value', c.annual);
    t('Deemed disposal every 8 years', rateTxt(r.resLT), c.deemed);
    t(`Sale tax in ${nm(S.mkt)}`, rateTxt(r.txSell), c.txSell);
    t(`Capital-gains tax at source (${nm(S.mkt)}, ${R.srcLongTerm ? 'long' : 'short'} term)`, rateTxt(R.srcLongTerm ? r.srcLT : r.srcST), c.srcGain);
    t(`Capital-gains tax at home (${nm(S.res)}, ${lt ? 'long' : 'short'} term${r.realGains ? ', real gain only' : ''})`, rateTxt(lt ? r.resLT : r.resST), c.resGain);
    t(`Citizenship top-up on gains (${nm(S.cit)})`, r.cit ? rateTxt(R.years > r.cit.ltY ? r.cit.lt : r.cit.st) : '', c.citGain);
    t('Wrapper withdrawal tax on gains', rateTxt(r.withdrawRate), c.withdrawal);
    add('Total tax paid', R.grossGain > 0 ? pct(R.effRate) + ' of gain' : '', -R.totalTax, 'total taxrow');
    const forgone = Math.max(0, R.gross - R.net - R.totalTax);
    if (forgone > 0.0005) add('Growth forgone on tax paid along the way', '', -forgone, '');
    add('Net proceeds', pct(R.netCAGR) + ' a year', R.net, 'total');
    add(`In today’s money (÷ ${R.inflIndex.toFixed(3)} inflation index, ${rateTxt(A.infl[S.res])} a year)`, pct(R.realCAGR) + ' a year', R.realNet, '');
    $('note').innerHTML = `<thead><tr><th>Item</th><th class="n">Rate</th><th class="n">Per $1</th><th class="n">On ${amt(m)}</th></tr></thead><tbody>` +
      L.map((x) => `<tr class="${x.cls}"><td>${esc(x.item)}</td><td class="n">${esc(x.rate)}</td><td class="n">${money(x.v, 3)}</td><td class="n">${amt(x.v * m)}</td></tr>`).join('') + '</tbody>';
    const yl = (y) => `${y} ${y === 1 ? 'year' : 'years'}`;
    const thrOf = (y) => (y === Infinity ? 'always short-term' : y ? `long-term rates after more than ${yl(y)}` : 'no holding-period distinction');
    const thr = `${nm(S.res)}: ${thrOf(r.ltY)}` + (!r.domestic && (r.srcLT || r.srcST) ? `; ${nm(S.mkt)}: ${thrOf(r.srcLtY)}` : '');
    $('noteRule').textContent = `Rates from the report. ${thr}. Allowances that do not scale to $1 are ignored.`;
  }

  /* ---------- charts ---------- */
  const observers = {};
  function chart(figId, drawFn) {
    const fig = $(figId), svg = fig.querySelector('svg');
    const draw = () => { const W = svg.clientWidth, H = svg.clientHeight; if (W > 0 && H > 0) drawFn(svg, W, H); };
    if (!observers[figId]) { observers[figId] = new ResizeObserver(draw); observers[figId].observe(svg); }
    fig._draw = draw; draw();
  }
  const niceMax = (v) => { const p = Math.pow(10, Math.floor(Math.log10(v || 1))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; };

  function lineChart(svg, W, H, o) {
    const narrow = W < 520;
    const m = { l: 46, r: narrow ? 14 : 118, t: 14, b: 30 };
    const xs = (t) => m.l + ((t - 1) / 29) * (W - m.l - m.r);
    const ymax = niceMax(o.ymax), ymin = o.ymin || 0;
    const lead = ymax / Math.pow(10, Math.floor(Math.log10(ymax)));
    const divs = lead === 2.5 || lead === 5 || lead === 10 ? 5 : 4;
    const ys = (v) => H - m.b - ((v - ymin) / (ymax - ymin)) * (H - m.t - m.b);
    let s = '';
    for (let i = 0; i <= divs; i++) { const v = ymin + (i * (ymax - ymin)) / divs; s += `<line x1="${m.l}" x2="${W - m.r}" y1="${ys(v)}" y2="${ys(v)}" stroke="var(--rule)"/><text x="${m.l - 6}" y="${ys(v) + 4}" text-anchor="end">${o.fmtY(v)}</text>`; }
    [1, 5, 10, 15, 20, 25, 30].filter((t, i) => !narrow || i % 2 === 0 || t === 30).forEach((t) => (s += `<text x="${xs(t)}" y="${H - 8}" text-anchor="middle">${t}${t === 30 ? (narrow ? 'y' : ' yrs') : ''}</text>`));
    if (o.base != null) s += `<line x1="${m.l}" x2="${W - m.r}" y1="${ys(o.base)}" y2="${ys(o.base)}" stroke="var(--brick)" stroke-dasharray="4 4"/>`;
    (o.areas || []).forEach((a) => {
      const top = a.top.map((v, i) => `${xs(i + 1)},${ys(v)}`).join(' ');
      const bot = a.bot.map((v, i) => `${xs(i + 1)},${ys(v)}`).reverse().join(' ');
      s += `<polygon points="${top} ${bot}" fill="${a.fill}" opacity="${a.op || 1}"/>`;
    });
    const ends = [];
    o.series.forEach((se) => {
      s += `<polyline points="${se.v.map((v, i) => `${xs(i + 1)},${ys(v)}`).join(' ')}" fill="none" stroke="${se.col}" stroke-width="${se.w || 2}" ${se.dash ? 'stroke-dasharray="5 4"' : ''}/>`;
      ends.push({ y: ys(se.v[29]), lab: se.lab, cls: se.cls || '' });
    });
    if (!narrow) {
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 16) ends[i].y = ends[i - 1].y + 16;
      ends.forEach((e) => (s += `<text x="${W - m.r + 8}" y="${e.y + 4}" class="${e.cls}">${esc(e.lab)}</text>`));
    }
    const N = S.years;
    s += `<line x1="${xs(N)}" x2="${xs(N)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink)" stroke-width="1.5"/>`;
    o.dots.forEach((d) => (s += `<circle cx="${xs(N)}" cy="${ys(d.v)}" r="4.5" fill="${d.col}" stroke="var(--panel)" stroke-width="2"/>`));
    const lx = xs(N) + (xs(N) > (W - m.r) * 0.7 ? -8 : 8), anchor = xs(N) > (W - m.r) * 0.7 ? 'end' : 'start';
    s += `<text x="${lx}" y="${m.t + 12}" text-anchor="${anchor}" class="lab">${esc(o.markLab)}</text>`;
    s += `<rect x="${m.l}" y="${m.t}" width="${Math.max(0, W - m.l - m.r)}" height="${Math.max(0, H - m.t - m.b)}" fill="transparent" style="cursor:pointer" data-hit="1"/>`;
    svg.innerHTML = s;
    svg.querySelector('[data-hit]').onclick = (e) => {
      const bb = svg.getBoundingClientRect(); const t = Math.round(1 + ((e.clientX - bb.left - m.l) / (W - m.l - m.r)) * 29);
      S.years = Math.min(30, Math.max(1, t)); update();
    };
  }

  function drawTimeline() {
    chart('tlFig', (svg, W, H) => {
      const g = TL.map((x) => x.gross), n = TL.map((x) => x.net), rl = TL.map((x) => x.realNet);
      lineChart(svg, W, H, {
        ymax: Math.max(...g, 1.2), fmtY: (v) => '$' + (Number.isInteger(v) ? v : v.toFixed(v * 4 % 1 ? 2 : 1)), base: 1,
        areas: [{ top: g, bot: n, fill: 'var(--brick)', op: 0.28 }],
        series: [{ v: g, col: 'var(--brick)', w: 1.5, lab: 'Before tax', cls: 'labr' }, { v: n, col: 'var(--ink)', w: 3, lab: 'After tax', cls: 'lab' }, { v: rl, col: 'var(--mute)', w: 2, dash: true, lab: 'Today’s money' }],
        dots: [{ v: R.gross, col: 'var(--brick)' }, { v: R.net, col: 'var(--ink)' }, { v: R.realNet, col: 'var(--mute)' }],
        markLab: `Year ${S.years}: ${money(R.net)} after tax`
      });
    });
  }

  /* ---------- timeline view ---------- */
  function renderTimeline() {
    const best = TL.reduce((b, x) => (x.effRate < b.effRate ? x : b), TL[0]);
    const lowYear = TL.findIndex((x) => x.rates.ltY !== Infinity && x.longTerm) + 1;
    $('tlTitle').textContent = `Exiting in year ${S.years}, tax takes ${pct(R.effRate)} of the gain; inflation takes ${pct(R.depreciation)} of purchasing power`;
    $('tlSub').textContent = `Lowest effective rate in the next 30 years: ${pct(best.effRate)} in year ${best.years}.` + (R.rates.ltY && R.rates.ltY !== Infinity && lowYear > 0 ? ` Long-term rates start in year ${lowYear}.` : '') + ' Click a chart to change the exit year.';
    chart('taxFig', (svg, W, H) => {
      const tp = TL.map((x) => x.totalTax * 100), er = TL.map((x) => x.effRate * 100), dp = TL.map((x) => x.depreciation * 100);
      lineChart(svg, W, H, {
        ymax: Math.max(...tp, ...er, ...dp, 5), fmtY: (v) => v.toFixed(0) + '%',
        series: [{ v: tp, col: 'var(--brick)', w: 3, lab: 'Tax % of $1', cls: 'labr' }, { v: er, col: 'var(--ink)', w: 2, lab: 'Rate on gain', cls: 'lab' }, { v: dp, col: 'var(--mute)', w: 2, dash: true, lab: 'Inflation loss' }],
        dots: [{ v: R.totalTax * 100, col: 'var(--brick)' }, { v: R.effRate * 100, col: 'var(--ink)' }],
        markLab: `Year ${S.years}: ${cents(R.totalTax)} per $1`
      });
    });
    $('deprRule').textContent = `${nm(S.res)} inflation assumed at ${rateTxt(A.infl[S.res])} a year: $1 kept as notes buys ${cents(1 / R.inflIndex)} of today’s goods after ${S.years} years. Black: your $1 after tax, in today’s money.`;
    chart('deprFig', (svg, W, H) => {
      const pp = TL.map((x) => 1 / x.inflIndex), rl = TL.map((x) => x.realNet);
      lineChart(svg, W, H, {
        ymax: Math.max(...rl, 1.1), fmtY: (v) => '$' + (Number.isInteger(v) ? v : v.toFixed(v * 4 % 1 ? 2 : 1)), base: 1,
        areas: [{ top: TL.map(() => 1), bot: pp, fill: 'var(--infl)', op: 0.5 }],
        series: [{ v: pp, col: 'var(--mute)', w: 2, lab: '$1 in cash' }, { v: rl, col: 'var(--ink)', w: 3, lab: 'Invested, real', cls: 'lab' }],
        dots: [{ v: 1 / R.inflIndex, col: 'var(--mute)' }, { v: R.realNet, col: 'var(--ink)' }],
        markLab: `×${(1 / R.inflIndex).toFixed(2)}`
      });
    });
    const m = S.amount || 1;
    $('ytable').innerHTML = '<thead><tr><th>Year</th><th class="n">Value held</th><th class="n">Income</th><th class="n">Tax on income</th><th class="n">Value taxes</th><th class="n">Tax if sold now</th><th class="n">Net if sold</th><th class="n">Today’s money</th></tr></thead><tbody>' +
      R.rows.map((row, i) => { const x = TL[i]; return `<tr${row.t === S.years ? ' class="sel"' : ''}><td>${row.t}</td><td class="n">${amt(row.value * m)}</td><td class="n">${amt(row.income * m)}</td><td class="n">${amt(row.incomeTax * m)}</td><td class="n">${amt(row.annualTax * m)}</td><td class="n">${amt(x.totalTax * m)}</td><td class="n">${amt(x.net * m)}</td><td class="n">${amt(x.realNet * m)}</td></tr>`; }).join('') + '</tbody>';
  }

  /* ---------- compare ---------- */
  function barRow(o, scale, sel, key) {
    const p = taxParts(o.r);
    const tax = Math.max(0, o.r.gross - o.r.realNet - Math.max(0, o.r.net - o.r.realNet));
    const w = (v) => Math.max(0, (v / scale) * 100);
    return `<div class="r${sel ? ' sel' : ''}" data-k="${key}" role="button" tabindex="0"><div>${esc(o.label)}<span class="tag ${o.f.verdict}">${{ feasible: 'ok', caution: 'caution', blocked: 'blocked' }[o.f.verdict]}</span></div>
      <div class="track${o.f.verdict === 'blocked' ? ' x' : ''}"><div style="width:${w(Math.min(o.r.realNet, o.r.net))}%;background:var(--net)"></div><div class="seg-infl" style="width:${w(Math.max(0, o.r.net - o.r.realNet))}%"></div><div style="width:${w(tax)}%;background:var(--brick)"></div></div>
      <div class="n">${cents(o.r.totalTax)}</div><div class="n">${money(o.r.realNet)}</div></div>`;
  }
  const sorters = { real: (a, b) => b.r.realNet - a.r.realNet, tax: (a, b) => a.r.totalTax - b.r.totalTax, eff: (a, b) => a.r.effRate - b.r.effRate };

  function renderCompare() {
    const sort = $('cmpSort').value;
    const rows = CODES.map((c) => { const p = Object.assign({}, S, { mkt: c }); const r = E.simulate(p, A, D); return { key: c, label: nm(c), r, f: E.flags(p, r, D, NAMES) }; });
    rows.sort((a, b) => (a.f.verdict === 'blocked') - (b.f.verdict === 'blocked') || sorters[sort](a, b));
    const ok = rows.filter((x) => x.f.verdict !== 'blocked');
    const top = ok[0];
    $('cmpTitle').textContent = top ? `For this persona, ${top.label} keeps the most: ${money(top.r.realNet)} in today’s money from $1 after ${S.years} years` : 'No market is open to this persona for this asset';
    const scale = Math.max(...rows.map((x) => x.r.gross), 1);
    const head = '<div class="r head"><div>Market</div><div>Real value | inflation | tax and drag</div><div class="n">Tax / $1</div><div class="n">Today</div></div>';
    $('mktBars').innerHTML = head + rows.map((o) => barRow(o, scale, o.key === S.mkt, o.key)).join('');
    const arows = BASE.ASSETS.map((a) => { const p = Object.assign({}, S, { asset: a.id }); const r = E.simulate(p, A, D); return { key: a.id, label: a.short, r, f: E.flags(p, r, D, NAMES) }; });
    arows.sort((a, b) => (a.f.verdict === 'blocked') - (b.f.verdict === 'blocked') || sorters[sort](a, b));
    $('assetCmpTitle').textContent = `Asset classes in ${nm(S.mkt)} for the same persona`;
    const sc2 = Math.max(...arows.map((x) => x.r.gross), 1);
    $('assetBars').innerHTML = head.replace('Market', 'Asset class') + arows.map((o) => barRow(o, sc2, o.key === S.asset, o.key)).join('') +
      '<p class="rule">Asset returns are assumptions (Assumptions tab); risk differs widely, so compare tax efficiency, not just the end value.</p>';
  }

  /* ---------- portfolio ---------- */
  let PF = store.get('pf', null);
  if (!PF) PF = { name: 'My plan', amount: 100000, holdings: modelHoldings() };

  function modelHoldings() {
    const m = E.modelAllocation(S.risk, E.horizonOf(S.years), BASE);
    const h = [
      { asset: 'funds', mkt: S.mkt, w: m.growth * 0.6 }, { asset: 'equities', mkt: S.mkt, w: m.growth * 0.25 }, { asset: 'realEstate', mkt: S.res, w: m.growth * 0.15 },
      { asset: 'bonds', mkt: S.res, w: m.defensive * 0.85 }, { asset: 'gold', mkt: S.res, w: m.defensive * 0.15 }, { asset: 'cash', mkt: S.res, w: m.cash }
    ].map((x) => Object.assign(x, { w: Math.round(x.w * 10) / 10 }));
    const diff = Math.round((100 - h.reduce((s, x) => s + x.w, 0)) * 10) / 10; h[0].w = Math.round((h[0].w + diff) * 10) / 10;
    return h.filter((x) => x.w > 0);
  }

  function pfCompute() {
    return PF.holdings.map((h) => { const p = Object.assign({}, S, { asset: h.asset, mkt: h.mkt }); const r = E.simulate(p, A, D); return { h, r, f: E.flags(p, r, D, NAMES) }; });
  }

  function renderPortfolio() {
    const rows = pfCompute();
    const tw = PF.holdings.reduce((s, h) => s + (+h.w || 0), 0);
    const amtTot = PF.amount || 0;
    const tot = rows.reduce((s, x) => { const v = amtTot * (+x.h.w || 0) / 100; s.inv += v; s.gross += v * x.r.gross; s.tax += v * x.r.totalTax; s.net += v * x.r.net; s.real += v * x.r.realNet; return s; }, { inv: 0, gross: 0, tax: 0, net: 0, real: 0 });
    $('pfTitle').textContent = tot.inv > 0 ? `${PF.name}: ${cents(tot.tax / tot.inv)} of every $1 goes to tax over ${S.years} years` : 'Build a portfolio';
    $('pfSub').textContent = `${amt(tot.inv)} invested becomes ${amt(tot.net)} after tax (${amt(tot.real)} in today’s money). Tax paid ${amt(tot.tax)}. Persona: ${F.residency.name.toLowerCase()}, ${nm(S.res)} tax resident, ${BASE.RISK[S.risk].name.toLowerCase()} risk.`;
    $('pfName').value = PF.name; $('pfAmount').value = PF.amount;
    const aopts = (v) => BASE.ASSETS.map((a) => `<option value="${a.id}"${a.id === v ? ' selected' : ''}>${esc(a.short)}</option>`).join('');
    const mopts = (v) => CODES.map((c) => `<option value="${c}"${c === v ? ' selected' : ''}>${esc(nm(c))}</option>`).join('');
    $('pfTable').innerHTML = '<thead><tr><th>Asset class</th><th>Market</th><th class="n">Weight %</th><th class="n">Invested</th><th class="n">Tax / $1</th><th class="n">Tax paid</th><th class="n">Net</th><th class="n">Today</th><th></th></tr></thead><tbody>' +
      rows.map((x, i) => { const v = amtTot * (+x.h.w || 0) / 100; return `<tr><td><select data-i="${i}" data-f="asset" aria-label="Asset class">${aopts(x.h.asset)}</select></td><td><select data-i="${i}" data-f="mkt" aria-label="Market">${mopts(x.h.mkt)}</select></td>
        <td class="n"><input type="number" data-i="${i}" data-f="w" value="${x.h.w}" min="0" max="100" step="0.5" style="width:6em" aria-label="Weight"></td><td class="n">${amt(v)}</td><td class="n">${cents(x.r.totalTax)}${x.f.verdict !== 'feasible' ? `<span class="tag ${x.f.verdict}">${x.f.verdict}</span>` : ''}</td><td class="n">${amt(v * x.r.totalTax)}</td><td class="n">${amt(v * x.r.net)}</td><td class="n">${amt(v * x.r.realNet)}</td>
        <td><button class="btn sm ghost" type="button" data-del="${i}" aria-label="Remove holding">Remove</button></td></tr>`; }).join('') +
      `<tr class="total"><td colspan="2">Total${Math.abs(tw - 100) > 0.05 ? ` <span class="tag blocked">weights sum to ${tw.toFixed(1)}%</span>` : ''}</td><td class="n">${tw.toFixed(1)}</td><td class="n">${amt(tot.inv)}</td><td class="n">${tot.inv ? cents(tot.tax / tot.inv) : ''}</td><td class="n">${amt(tot.tax)}</td><td class="n">${amt(tot.net)}</td><td class="n">${amt(tot.real)}</td><td></td></tr></tbody>`;
    /* allocation check */
    const kind = { growth: 0, defensive: 0, cash: 0 };
    PF.holdings.forEach((h) => (kind[assetOf(h.asset).kind] += +h.w || 0));
    const m = E.modelAllocation(S.risk, E.horizonOf(S.years), BASE);
    const lab = ['Growth', 'Defensive', 'Cash'], keys = ['growth', 'defensive', 'cash'];
    $('pfAlloc').innerHTML = `<div class="alloc">${keys.map((k, i) => `<div class="a-${['growth', 'def', 'cash'][i]}" style="width:${kind[k]}%">${kind[k] >= 9 ? lab[i] + ' ' + kind[k].toFixed(0) + '%' : ''}</div>`).join('')}</div>
      <table><thead><tr><th>Bucket</th><th class="n">Yours</th><th class="n">Range</th><th>Check</th></tr></thead><tbody>${keys.map((k, i) => { const [lo, hi] = m.ranges[i]; const okk = kind[k] >= lo - 0.05 && kind[k] <= hi + 0.05; return `<tr><td>${lab[i]}</td><td class="n">${kind[k].toFixed(1)}%</td><td class="n">${lo}–${hi}%</td><td>${okk ? 'Within range' : '<b style="color:var(--brick)">Outside range</b>'}</td></tr>`; }).join('')}</tbody></table>
      <p class="rule">${esc(BASE.RISK[S.risk].name)} profile, ${esc(E.HORIZON_NAME[E.horizonOf(S.years)].toLowerCase())} horizon. Ranges are the report’s educational reference points (Part C.3), not recommendations.</p>`;
    renderSaved();
  }

  function renderSaved() {
    const list = store.get('pfs', []);
    $('pfSaved').innerHTML = list.length ? '<table><tbody>' + list.map((p, i) => `<tr><td>${esc(p.name)}<div class="rule">${p.holdings.length} holdings, ${amt(p.amount)}, saved ${esc(p.saved || '')}</div></td><td class="n"><button class="btn sm" type="button" data-load="${i}">Load</button> <button class="btn sm ghost" type="button" data-rm="${i}">Delete</button></td></tr>`).join('') + '</tbody></table>'
      : '<p class="muted small">Nothing saved yet. Save keeps portfolios in this browser only.</p>';
  }

  function pfChanged() { store.set('pf', PF); renderPortfolio(); }

  function pfCsv() {
    const rows = pfCompute();
    const head = 'asset,market,weight_pct,invested,tax_per_dollar,tax_paid,net,real_today,verdict';
    return [head].concat(rows.map((x) => { const v = PF.amount * x.h.w / 100; return [assetOf(x.h.asset).short, nm(x.h.mkt), x.h.w, v.toFixed(2), x.r.totalTax.toFixed(4), (v * x.r.totalTax).toFixed(2), (v * x.r.net).toFixed(2), (v * x.r.realNet).toFixed(2), x.f.verdict].map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','); })).join('\n');
  }

  /* ---------- research ---------- */
  const TOPICS = [['regulators', 'Regulators'], ['advice', 'Advice and licensing'], ['protection', 'Investor and deposit protection'], ['wrappers', 'Tax-advantaged accounts'], ['cgt', 'Capital-gains taxation'], ['dividends', 'Dividend and interest taxation'], ['nonResidents', 'Non-residents and expats'], ['capitalControls', 'Investing abroad / capital controls'], ['crypto', 'Crypto-assets'], ['kyc', 'Account opening and KYC'], ['markets', 'Markets and retail channels'], ['source', 'Official source']];
  const link = (u) => /^https?:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>` : esc(u);

  function renderResearch() {
    const st = F.residency;
    const gr = G.residency[st.id];
    const c = CH[S.res], m = CH[S.mkt], a = G.assets[S.asset];
    const rg = BASE.ALLOC[S.risk][F.horizon];
    $('pbTitle').textContent = `Playbook: ${st.name}`;
    $('playbook').innerHTML = `<div class="cards">
      <div class="card"><h3>Rules to know</h3><p>${esc(gr.rules)}</p></div>
      <div class="card"><h3>Process</h3><ol style="padding-left:18px;margin:0">${gr.process.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>
      <div class="card"><h3>Your tax home: ${esc(c.name)}</h3><p><b>Gains:</b> ${esc(c.cgt)}</p><p><b>Income:</b> ${esc(c.dividends)}</p><p><b>Wrappers:</b> ${esc(c.wrappers)}</p></div>
      <div class="card"><h3>The market: ${esc(m.name)}</h3><p><b>Non-residents:</b> ${esc(m.nonResidents)}</p><p><b>Protection:</b> ${esc(m.protection)}</p><p><b>KYC:</b> ${esc(m.kyc)}</p></div>
      ${S.cit !== S.res && S.cit !== S.mkt ? `<div class="card"><h3>Your citizenship: ${esc(CH[S.cit].name)}</h3><p>${esc(CH[S.cit].nonResidents)}</p></div>` : ''}
      <div class="card"><h3>Moving money out of ${esc(c.name)}</h3><p>${esc(c.capitalControls)}</p></div>
      <div class="card"><h3>${esc(BASE.STATUSES.find((x) => x.id === S.status).long)}</h3><p>${esc(G.status[S.status])}</p></div>
      <div class="card"><h3>${esc(BASE.RISK[S.risk].name)}, ${esc(E.HORIZON_NAME[F.horizon])}</h3><p>${esc(BASE.RISK[S.risk].text)} ${esc(G.horizon[F.horizon])}</p><p class="rule">Illustrative ranges: growth ${rg[0][0]}–${rg[0][1]}%, defensive ${rg[1][0]}–${rg[1][1]}%, cash ${rg[2][0]}–${rg[2][1]}%.</p></div>
      <div class="card"><h3>${esc(assetOf(S.asset).name)}</h3><p>${esc(a.what)} Liquidity: ${esc(a.liq)}.</p><p><b>Key risks:</b> ${esc(a.risks)}</p><p><b>Process:</b> ${esc(a.process)}</p></div></div>`;
    if (!$('rsCountry').dataset.touched) $('rsCountry').value = S.mkt;
    renderChapter();
    if (!$('cmpA').dataset.touched) { $('cmpA').value = S.res; $('cmpB').value = S.mkt; $('cmpC').value = S.cit !== S.res && S.cit !== S.mkt ? S.cit : (S.res === 'XX' ? 'US' : 'XX'); }
    renderCmpTable();
    $('assetGuides').innerHTML = BASE.ASSETS.map((x) => { const g = G.assets[x.id]; return `<details${x.id === S.asset ? ' open' : ''}><summary>${esc(x.name)} <span class="muted small">risk ${esc(x.risk)}, liquidity ${esc(g.liq)}</span></summary><p>${esc(g.what)}</p><p><b>Key risks:</b> ${esc(g.risks)}</p><p><b>Process:</b> ${esc(g.process)}</p><p><b>Evidence:</b> ${esc(g.evidence)}</p></details>`; }).join('');
    $('crossBorder').innerHTML = G.crossBorder.map(([h, t]) => `<div class="card"><h3>${esc(h)}</h3><p>${esc(t)}</p></div>`).join('') + `<div class="card"><h3>Costs, behaviour and evidence</h3><ul style="padding-left:18px;margin:0">${G.evidence.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
    $('process').innerHTML = '<thead><tr><th>Step</th><th>What to do</th><th>Why it matters</th></tr></thead><tbody>' + G.process.map((r, i) => `<tr><td>${i + 1}. ${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`).join('') + '</tbody>';
    $('redFlags').textContent = G.redFlags;
    runSearch();
  }

  function renderChapter() {
    const c = CH[$('rsCountry').value];
    $('chapter').innerHTML = `<div class="card"><h3>${esc(c.name)}</h3><p>Region: ${esc(c.region)}. Currency: ${esc(c.currency)}.</p><p class="rule">${esc((D.COUNTRIES[c.code] || {}).access || '')}</p></div>` +
      TOPICS.map(([k, l]) => `<div class="card"><h3>${esc(l)}</h3><p>${k === 'source' ? link(c[k]) : esc(c[k])}</p></div>`).join('');
  }

  function renderCmpTable() {
    const cs = ['cmpA', 'cmpB', 'cmpC'].map((id) => CH[$(id).value]);
    $('cmpTable').innerHTML = `<thead><tr><th>Topic</th>${cs.map((c) => `<th>${esc(c.name)}</th>`).join('')}</tr></thead><tbody>` +
      TOPICS.map(([k, l]) => `<tr><td><b>${esc(l)}</b></td>${cs.map((c) => `<td>${k === 'source' ? link(c[k]) : esc(c[k])}</td>`).join('')}</tr>`).join('') + '</tbody>';
  }

  function runSearch() {
    const q = $('rsSearch').value.trim();
    if (q.length < 2) { $('rsHits').innerHTML = '<p class="rule">Type at least two letters to search all 36 country chapters.</p>'; return; }
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const hits = [];
    CODES.forEach((code) => TOPICS.forEach(([k, l]) => { const t = CH[code][k] || ''; if (re.test(t)) hits.push({ code, l, t }); re.lastIndex = 0; }));
    $('rsHits').innerHTML = `<p class="rule">${hits.length} ${hits.length === 1 ? 'match' : 'matches'}${hits.length > 60 ? ', first 60 shown' : ''}.</p>` +
      '<div class="scroll"><table class="stack"><thead><tr><th>Country</th><th>Topic</th><th>Text</th></tr></thead><tbody>' +
      hits.slice(0, 60).map((h) => `<tr><td>${esc(nm(h.code))}</td><td>${esc(h.l)}</td><td>${esc(h.t).replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (x) => `<mark>${x}</mark>`)}</td></tr>`).join('') + '</tbody></table></div>';
  }

  /* ---------- assumptions ---------- */
  function renderAssumptions() {
    $('asReturns').innerHTML = '<thead><tr><th>Asset class</th><th class="n">Real return %</th><th class="n">Income yield</th></tr></thead><tbody>' +
      BASE.ASSETS.map((a) => `<tr><td>${esc(a.name)}</td><td class="n"><input type="number" step="0.1" data-real="${a.id}" value="${A.real[a.id]}" style="width:6em" aria-label="Real return for ${esc(a.short)}"></td><td class="n">${a.yield === 'all' ? 'all income' : a.yield + '%'}</td></tr>`).join('') + '</tbody>';
    $('asCountries').innerHTML = '<thead><tr><th>Country</th><th>Currency</th><th class="n">Inflation % a year</th><th class="n">Currency drift % a year</th></tr></thead><tbody>' +
      CODES.map((c) => `<tr><td>${esc(nm(c))}</td><td>${esc(CH[c].currency)}</td><td class="n"><input type="number" step="0.1" data-infl="${c}" value="${A.infl[c]}" style="width:6em" aria-label="Inflation ${esc(nm(c))}"></td><td class="n"><input type="number" step="0.1" data-fx="${c}" value="${A.fx[c]}" style="width:6em" aria-label="Currency drift ${esc(nm(c))}"></td></tr>`).join('') + '</tbody>';
    if (!$('asTaxCountry').dataset.touched) $('asTaxCountry').value = S.res;
    renderTaxJson();
    $('sources').innerHTML = '<thead><tr><th>Country</th><th>Official source</th></tr></thead><tbody>' + CODES.map((c) => `<tr><td>${esc(nm(c))}</td><td>${link(CH[c].source)}</td></tr>`).join('') +
      '<tr><td>Global</td><td>IOSCO, OECD CRS, IADI, FATF</td></tr></tbody>';
  }

  function renderTaxJson() {
    const c = $('asTaxCountry').value;
    const o = Object.assign({}, D.COUNTRIES[c]); delete o.infl;
    const est = o.est || []; delete o.est;
    $('asTaxJson').value = JSON.stringify(o, null, 1);
    $('asEst').textContent = (TO[c] ? 'Edited values in use. ' : 'Report values in use. ') + (est.length ? `Estimated fields (report says “marginal rate” or “verify”): ${est.join(', ')}.` : 'All figures as stated in the report.');
  }

  /* ---------- misc ---------- */
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600); }
  async function copy(text, okMsg) {
    try { await navigator.clipboard.writeText(text); toast(okMsg); }
    catch (e) { showOut(text); toast('Copy was blocked: the text is in the box below the table.'); }
  }
  function showOut(text) {
    let ta = $('pfOut');
    if (!ta) { ta = document.createElement('textarea'); ta.id = 'pfOut'; ta.setAttribute('aria-label', 'Export'); $('pfTable').parentNode.after(ta); }
    ta.value = text; ta.focus(); ta.select();
  }

  function route() {
    const h = (location.hash || '#calculator').slice(1);
    view = ['calculator', 'timeline', 'compare', 'portfolio', 'research', 'assumptions'].includes(h) ? h : 'calculator';
    document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== 'v-' + view));
    document.querySelectorAll('.tabs a').forEach((a) => (a.getAttribute('href') === '#' + view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    renderView();
  }

  /* ---------- events ---------- */
  function bind() {
    ['cit', 'res', 'mkt'].forEach((id) => $(id).addEventListener('change', () => { S[id] = $(id).value; update(); }));
    $('mktHome').onclick = () => { S.mkt = S.res; update(); };
    $('mktCit').onclick = () => { S.mkt = S.cit; update(); };
    segBind('status', 'status'); segBind('wrapper', 'wrapper'); segBind('band', 'band', Number); segBind('risk', 'risk'); segBind('asset', 'asset');
    $('years').addEventListener('input', () => { S.years = +$('years').value; update(); });
    $('amount').addEventListener('input', () => { S.amount = Math.max(1, +$('amount').value || 1); update(); });
    $('treaty').addEventListener('change', () => { S.treaty = $('treaty').checked; update(); });
    $('reset').onclick = () => { S = Object.assign({}, DEFAULT); update(); toast('Persona reset'); };
    $('preset').addEventListener('change', () => { const p = PRESETS[+$('preset').value]; if (p) { S = Object.assign({}, DEFAULT, { amount: S.amount }, p[1]); update(); toast(p[0]); } $('preset').value = ''; });
    $('copyLink').onclick = () => copy(`SmartTaxOnInvestment scenario: ${nm(S.cit)} citizen, ${nm(S.res)} resident (${F.residency.name}), ${assetOf(S.asset).name} in ${nm(S.mkt)}, ${BASE.STATUSES.find((x) => x.id === S.status).long}, exit after ${S.years} years. Tax per $1: ${cents(R.totalTax)} (${R.grossGain > 0 ? pct(R.effRate) : 'n/a'} of the gain). $1 becomes ${money(R.net)} after tax, ${money(R.realNet)} in today’s money. Verdict: ${F.verdict}.`, 'Scenario summary copied');
    window.addEventListener('hashchange', route);
    $('cmpSort').addEventListener('change', renderCompare);
    const pickRow = (box, key) => $(box).addEventListener('click', (e) => { const r = e.target.closest('.r[data-k]'); if (r) { S[key] = r.dataset.k; update(); } });
    pickRow('mktBars', 'mkt'); pickRow('assetBars', 'asset');
    ['mktBars', 'assetBars'].forEach((b) => $(b).addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.k) { e.preventDefault(); e.target.click(); } }));
    /* portfolio */
    $('pfName').addEventListener('change', () => { PF.name = $('pfName').value.trim() || 'My plan'; pfChanged(); });
    $('pfAmount').addEventListener('change', () => { PF.amount = Math.max(0, +$('pfAmount').value || 0); pfChanged(); });
    $('pfModel').onclick = () => { PF.holdings = modelHoldings(); pfChanged(); toast('Model allocation applied from Part C.3'); };
    $('pfAdd').onclick = () => { PF.holdings.push({ asset: 'funds', mkt: S.mkt, w: 0 }); pfChanged(); };
    $('pfTable').addEventListener('change', (e) => { const t = e.target; if (t.dataset.i == null) return; const h = PF.holdings[+t.dataset.i]; h[t.dataset.f] = t.dataset.f === 'w' ? Math.max(0, +t.value || 0) : t.value; pfChanged(); });
    $('pfTable').addEventListener('click', (e) => { const b = e.target.closest('[data-del]'); if (b) { PF.holdings.splice(+b.dataset.del, 1); pfChanged(); } });
    $('pfSave').onclick = () => { const list = store.get('pfs', []); const d = new Date(); const rec = Object.assign(clone(PF), { saved: d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }); const i = list.findIndex((p) => p.name === PF.name); if (i >= 0) list[i] = rec; else list.push(rec); store.set('pfs', list); renderSaved(); toast('Saved in this browser'); };
    $('pfSaved').addEventListener('click', (e) => { const list = store.get('pfs', []); const l = e.target.closest('[data-load]'), r = e.target.closest('[data-rm]'); if (l) { PF = clone(list[+l.dataset.load]); delete PF.saved; pfChanged(); toast('Loaded ' + PF.name); } if (r) { list.splice(+r.dataset.rm, 1); store.set('pfs', list); renderSaved(); } });
    $('pfCsv').onclick = () => copy(pfCsv(), 'CSV copied');
    $('pfJson').onclick = () => { const text = JSON.stringify({ persona: S, portfolio: PF }, null, 2); try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = (PF.name || 'portfolio').replace(/[^\w-]+/g, '_') + '.json'; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { /* downloads blocked */ } showOut(text); toast('JSON ready (also shown below the table)'); };
    $('pfImport').addEventListener('change', async (e) => { const f = e.target.files[0]; if (!f) return; try { const o = JSON.parse(await f.text()); const p = o.portfolio || o; if (!Array.isArray(p.holdings)) throw new Error('no holdings'); PF = { name: String(p.name || 'Imported'), amount: +p.amount || 0, holdings: p.holdings.filter((h) => assetOf(h.asset) && CH[h.mkt]).map((h) => ({ asset: h.asset, mkt: h.mkt, w: +h.w || 0 })) }; pfChanged(); toast('Imported ' + PF.name); } catch (err) { toast('That file is not a SmartTax portfolio JSON'); } e.target.value = ''; });
    /* research */
    $('rsSearch').addEventListener('input', runSearch);
    $('rsCountry').addEventListener('change', () => { $('rsCountry').dataset.touched = '1'; renderChapter(); });
    ['cmpA', 'cmpB', 'cmpC'].forEach((id) => $(id).addEventListener('change', () => { $('cmpA').dataset.touched = '1'; renderCmpTable(); }));
    /* assumptions */
    $('v-assumptions').addEventListener('change', (e) => {
      const t = e.target; const v = parseFloat(t.value);
      if (t.dataset.real) A.real[t.dataset.real] = isNaN(v) ? BASE.ASSETS.find((a) => a.id === t.dataset.real).real : v;
      else if (t.dataset.infl) A.infl[t.dataset.infl] = isNaN(v) ? 0 : Math.max(-5, Math.min(100, v));
      else if (t.dataset.fx) A.fx[t.dataset.fx] = isNaN(v) ? 0 : Math.max(-20, Math.min(60, v));
      else return;
      store.set('assump', A); compute(); renderSticky(); toast('Assumption updated');
    });
    $('asReset').onclick = () => { A = E.defaultAssumptions(BASE); TO = {}; store.set('assump', A); store.set('taxov', TO); D = buildData(); update(); toast('All assumptions reset'); };
    $('asTaxCountry').addEventListener('change', () => { $('asTaxCountry').dataset.touched = '1'; renderTaxJson(); });
    $('asTaxApply').onclick = () => { const c = $('asTaxCountry').value; try { const o = JSON.parse($('asTaxJson').value); if (typeof o !== 'object' || Array.isArray(o) || o === null) throw new Error(); TO[c] = o; store.set('taxov', TO); D = buildData(); update(); toast('Tax table updated for ' + nm(c)); } catch (e) { toast('Not valid JSON: nothing changed'); } };
    $('asTaxReset').onclick = () => { const c = $('asTaxCountry').value; delete TO[c]; store.set('taxov', TO); D = buildData(); update(); toast('Report values restored for ' + nm(c)); };
  }

  fillSelects();
  bind();
  compute();
  renderPersona();
  renderSticky();
  route();
}
