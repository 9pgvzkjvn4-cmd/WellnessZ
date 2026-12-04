/*
 * SmartTaxOnInvestment – calculation engine (pure functions, no DOM).
 * Works in the browser (window.STI_ENGINE) and in Node (module.exports) so it can be unit tested.
 *
 * Model of $1 invested (all values in the investor's home/residence currency, $1 = one unit):
 *   1. The $1 buys the asset in the MARKET country (less any purchase transaction tax).
 *   2. Each year the asset earns local nominal return R = (1+real)(1+market inflation)-1, split into an income
 *      yield (dividends / interest / distributions) and price growth.
 *   3. Income is taxed every year: source withholding (if market ≠ residence), residence tax with a foreign
 *      tax credit capped at the residence tax, and a citizenship top-up (US citizens abroad). Net income is reinvested.
 *   4. Annual value-based taxes (Netherlands Box 3, Swiss wealth tax, Italy IVAFE, Sweden ISK, NZ FIF) and
 *      Irish 8-year deemed disposal are charged on the value.
 *   5. The market currency drifts against the home currency by the difference in assumed depreciation vs USD.
 *   6. At exit: sale transaction tax, source capital-gains tax, residence capital-gains tax (long or short term by
 *      holding period, with credit for source tax), citizenship top-up; for wrappers the withdrawal rule applies.
 *   7. Money depreciation: the home-country inflation index converts the result into today's purchasing power.
 */
(function (root) {
  const D0 = (typeof module !== 'undefined' && module.exports) ? require('./tax-data.js') : root.STI_DATA;

  const pick = (v, band) => (v == null ? 0 : Array.isArray(v) ? (v[band] ?? v[v.length - 1]) : v);
  const clamp0 = (x) => (x > 0 ? x : 0);

  function residency(cit, res, mkt) {
    if (cit === res && res === mkt) return { id: 'residentCitizen', name: 'Resident citizen' };
    if (cit === mkt && res !== mkt) return { id: 'nonResidentCitizen', name: 'Non-resident citizen / expat' };
    if (cit !== mkt && res === mkt) return { id: 'foreignResident', name: 'Foreign resident (non-citizen living in the country)' };
    if (cit === res) return { id: 'residentCitizenAbroad', name: 'Resident citizen investing abroad (foreign investor in the market)' };
    return { id: 'foreignInvestor', name: 'Foreign investor (non-citizen, non-resident)' };
  }

  const horizonOf = (y) => (y < 3 ? 'short' : y < 7 ? 'medium' : 'long');
  const HORIZON_NAME = { short: 'Short (< 3 years)', medium: 'Medium (3–7 years)', long: 'Long (7+ years)' };

  const INCOME_ASSETS_DIV = ['equities', 'funds', 'private', 'retirement'];
  const GAIN_SOURCE_ASSETS = ['equities', 'funds', 'realEstate', 'private', 'bonds', 'retirement'];

  /* Rates a given tax country applies to a resident on this asset (individual). */
  function residentRates(T, asset, band, foreign, years) {
    const ao = (T.assets || {})[asset] || {};
    let lt = pick(T.eqLT, band), st = pick(T.eqST, band), ltY = T.ltY || 0;
    let inc;
    if (asset === 'bonds' || asset === 'cash' || asset === 'realEstate') inc = pick(T.int, band);
    else inc = pick(foreign && T.divForeign ? T.divForeign : T.div, band);
    if (asset === 'derivatives') { lt = st; ltY = Infinity; }
    if (ao.lt != null) lt = pick(ao.lt, band);
    if (ao.gain != null) { lt = pick(ao.gain, band); st = lt; }
    if (ao.ltY != null) ltY = ao.ltY;
    if (ao.inc != null) inc = pick(ao.inc, band);
    if (ao.incByYears) { const r = ao.incByYears.find(([y]) => years <= y) || ao.incByYears[ao.incByYears.length - 1]; inc = r[1]; }
    if (foreign && T.foreign && asset !== 'crypto') {
      if (T.foreign.gain != null) { lt = pick(T.foreign.gain, band); st = lt; }
      if (T.foreign.inc != null) inc = pick(T.foreign.inc, band);
    }
    let cryptoBlocked = false;
    if (asset === 'crypto') {
      const c = T.crypto || {};
      if (c.banned) cryptoBlocked = true;
      if (!c.cgt) {
        const r = pick(c.rate, band);
        lt = r; st = r; ltY = 0;
        if (c.zeroAfterYears != null) { lt = 0; ltY = c.zeroAfterYears; }
        if (c.zeroUntilYear != null && D0.BASE_YEAR + years <= c.zeroUntilYear) { lt = 0; st = 0; }
      }
      inc = 0;
    }
    return { lt, st, ltY, inc, cryptoBlocked, deemedEvery: ao.deemedEvery || 0 };
  }

  /* Build every rate the scenario needs. */
  function buildRates(p, D) {
    D = D || D0;
    const C = D.COUNTRIES, R = C[p.res], M = C[p.mkt], Z = C[p.cit];
    const domestic = p.res === p.mkt;
    const band = p.band ?? 1;
    const asset = p.asset;
    const wrapper = p.status === 'retirement' || (asset === 'retirement' && (p.status === 'individual' || p.status === 'joint'));
    const rr = residentRates(R, asset, band, !domestic, p.years);
    const r = { domestic, wrapper, band, notes: [], est: new Set() };
    r.resLT = rr.lt; r.resST = rr.st; r.ltY = rr.ltY; r.resInc = rr.inc; r.deemedEvery = rr.deemedEvery;
    r.cryptoBlocked = rr.cryptoBlocked || (asset === 'crypto' && (M.crypto || {}).banned);

    if (p.status === 'entity') { r.resLT = r.resST = r.resInc = R.corp; r.ltY = 0; r.deemedEvery = 0; }
    if (p.status === 'exempt') { r.resLT = r.resST = r.resInc = 0; r.deemedEvery = 0; }
    if (wrapper) { r.resLT = r.resST = r.resInc = 0; r.deemedEvery = 0; }

    /* Source (market) taxes for a non-resident */
    r.srcInc = 0; r.srcLT = 0; r.srcST = 0; r.srcLtY = 0;
    if (!domestic) {
      const nr = M.nr || {};
      const treatyOk = p.treaty !== false && p.status !== 'exempt';
      const divW = treatyOk ? Math.min(nr.div ?? 0, nr.treaty ?? nr.div ?? 0) : (nr.div ?? 0);
      if (asset === 'bonds' || asset === 'cash') r.srcInc = nr.int ?? 0;
      else if (INCOME_ASSETS_DIV.includes(asset) || asset === 'realEstate') r.srcInc = divW;
      if (asset === 'cash' && nr.citizenCashExempt && p.cit === p.mkt) r.srcInc = 0;
      if (GAIN_SOURCE_ASSETS.includes(asset) || (asset === 'derivatives' && p.mkt === 'IN')) {
        const g = nr.cgt ?? 0;
        r.srcLT = typeof g === 'object' ? g.lt : g; r.srcST = typeof g === 'object' ? g.st : g;
        if (treatyOk && nr.cgtTreaty != null) { r.srcLT = nr.cgtTreaty; r.srcST = nr.cgtTreaty; }
        if (asset === 'derivatives') r.srcLT = r.srcST;
        r.srcLtY = residentRates(M, asset, band, false, p.years).ltY; /* the market's own holding-period rule */
      }
    }

    /* Transaction taxes in the market */
    const tx = M.tx || {};
    r.txBuy = ((tx.buy || {})[asset] || 0);
    r.txSell = ((tx.sell || {})[asset] || 0);

    /* Annual value taxes at residence */
    r.annual = 0;
    const indiv = p.status === 'individual' || p.status === 'joint';
    if (indiv && !wrapper && R.annual) r.annual = (asset === 'cash') ? R.annual.savings : R.annual.growth;
    if (indiv && !wrapper && !domestic && R.foreignAnnual && asset !== 'crypto') r.annual += R.foreignAnnual;
    if (wrapper && p.res === 'SE' && R.isk) r.annual = R.isk;
    r.fif = 0;
    if (indiv && !wrapper && R.fif && !domestic && ['equities', 'funds', 'realEstate', 'private'].includes(asset)) {
      r.fif = R.fif.rate * pick(R.fif.marg, band) / 100; r.resLT = r.resST = r.resInc = 0;
    }
    r.realGains = !!R.realGains && !wrapper && p.status !== 'exempt';

    /* Wrapper withdrawal */
    r.wrapperMode = p.wrapper || 'free';
    r.withdrawRate = wrapper && r.wrapperMode === 'deferred' ? pick(R.int, band) : 0;

    /* Citizenship-based taxation (US citizens living elsewhere) and PFIC */
    r.cit = null;
    const usPerson = (Z && Z.citizenTax) || p.res === 'US';
    if (Z && Z.citizenTax && p.res !== p.cit && indiv && !wrapper) {
      const cr = residentRates(Z, asset, band, p.mkt !== p.cit, p.years);
      r.cit = { lt: cr.lt, st: cr.st, ltY: cr.ltY, inc: cr.inc };
    }
    r.pfic = usPerson && asset === 'funds' && p.mkt !== 'US' && indiv && !wrapper;
    if (r.pfic) {
      const top = pick((C.US).eqST, 2);
      if (p.res === 'US') { r.resLT = r.resST = top; r.resInc = top; }
      if (r.cit) { r.cit.lt = r.cit.st = top; r.cit.inc = top; }
    }

    /* Estimate flags used */
    const est = (T, cc) => (T.est || []).forEach((f) => r.est.add(cc + ':' + f));
    est(R, p.res); if (!domestic) est(M, p.mkt); if (r.cit) est(Z, p.cit);
    return r;
  }

  function simulate(p, A, D) {
    D = D || D0;
    A = A || defaultAssumptions(D);
    const N = Math.max(1, Math.round(p.years));
    const asset = D.ASSETS.find((a) => a.id === p.asset);
    const r = buildRates(Object.assign({}, p, { years: N }), D);
    const realRet = (A.real[p.asset] ?? asset.real) / 100;
    const inflM = (A.infl[p.mkt] ?? D.COUNTRIES[p.mkt].infl) / 100;
    const inflR = (A.infl[p.res] ?? D.COUNTRIES[p.res].infl) / 100;
    const fxM = (A.fx[p.mkt] ?? 0) / 100;
    const fxR = (A.fx[p.res] ?? 0) / 100;
    const Rm = (1 + realRet) * (1 + inflM) - 1;
    const yld = asset.yield === 'all' ? clamp0(Rm) : Math.min(asset.yield / 100, clamp0(Rm));
    const g = (1 + Rm) / (1 + yld) - 1;
    const fxStep = (1 - fxM) / (1 - fxR);
    const amt = p.amount || 1;

    const comp = { txBuy: 0, txSell: 0, srcInc: 0, resInc: 0, citInc: 0, annual: 0, deemed: 0, srcGain: 0, resGain: 0, citGain: 0, withdrawal: 0, relief: 0 };
    let X = 1;
    let Vl = 1 - r.txBuy / 100; comp.txBuy = r.txBuy / 100;
    let Br = 1, Bl = 1;
    const rows = [];
    let cumTax = comp.txBuy;
    for (let t = 1; t <= N; t++) {
      X *= fxStep;
      const open = Vl * X;
      Vl *= (1 + g);
      const incL = Vl * yld; /* (1+g)(1+y) = 1+R, so a zero-tax path matches the gross value exactly */
      const incR = incL * X;
      let sI = 0, rI = 0, cI = 0;
      if (r.domestic) { rI = incR * r.resInc / 100; }
      else { sI = incR * r.srcInc / 100; rI = clamp0(incR * r.resInc / 100 - sI); }
      if (r.cit) cI = clamp0(incR * r.cit.inc / 100 - sI - rI);
      const tI = sI + rI + cI;
      comp.srcInc += sI; comp.resInc += rI; comp.citInc += cI;
      Vl += incL - tI / X; Br += incR - tI; Bl += incL - tI / X;
      let ann = (Vl * X) * r.annual / 100 + open * r.fif / 100;
      let dd = 0;
      if (r.deemedEvery && t % r.deemedEvery === 0 && t < N) {
        dd = clamp0(Vl * X - ann - Br) * r.resLT / 100;
      }
      if (ann + dd > 0) {
        const before = Vl;
        Vl -= (ann + dd) / X;
        const f = Vl / before; Br *= f; Bl *= f;
        if (dd > 0) { Br = Vl * X; Bl = Vl; }
      }
      comp.annual += ann; comp.deemed += dd;
      cumTax += tI + ann + dd;
      rows.push({ t, value: Vl * X, income: incR, incomeTax: tI, annualTax: ann + dd, cumTax, infl: Math.pow(1 + inflR, t) });
    }
    const valR = Vl * X;
    const sell = valR * r.txSell / 100; comp.txSell = sell;
    const proceeds = valR - sell;
    const gainR = proceeds - Br;
    const gainL = Vl * (1 - r.txSell / 100) - Bl;
    const long = N > r.ltY; /* report rules are 'held more than' the threshold */
    const srcLong = N > r.srcLtY;
    const srcRate = srcLong ? r.srcLT : r.srcST;
    const srcG = r.domestic ? 0 : clamp0(gainL) * X * srcRate / 100;
    let resG = 0, citG = 0;
    const inflIndex = Math.pow(1 + inflR, N);
    if (r.wrapper) {
      if (r.withdrawRate) comp.withdrawal = clamp0(proceeds - srcG - 1) * r.withdrawRate / 100;
    } else {
      const base = r.realGains ? proceeds - Br * inflIndex : gainR;
      const resTot = clamp0(base) * (long ? r.resLT : r.resST) / 100;
      resG = r.domestic ? resTot : clamp0(resTot - srcG);
      if (r.cit) { const cl = N > r.cit.ltY; citG = clamp0(clamp0(gainR) * (cl ? r.cit.lt : r.cit.st) / 100 - srcG - resG); }
    }
    comp.srcGain = srcG; comp.resGain = resG; comp.citGain = citG;
    const totalTax = comp.txBuy + comp.txSell + comp.srcInc + comp.resInc + comp.citInc + comp.annual + comp.deemed + srcG + resG + citG + comp.withdrawal - comp.relief;
    const net = proceeds - srcG - resG - citG - comp.withdrawal + comp.relief;
    const gross = Math.pow(1 + Rm, N) * Math.pow(fxStep, N);
    const grossGain = gross - 1;
    const cagr = (v) => (v > 0 ? Math.pow(v, 1 / N) - 1 : -1);
    const out = {
      years: N, asset: p.asset, rates: r, comp, rows,
      localReturn: Rm, yield: yld, growth: g, fxStep,
      gross, grossGain, net, proceeds, totalTax,
      taxPerDollar: totalTax, taxPctOfDollar: totalTax * 100,
      effRate: grossGain > 0 ? totalTax / grossGain : (totalTax > 0 ? 1 : 0),
      grossCAGR: cagr(gross), netCAGR: cagr(net), drag: cagr(gross) - cagr(net),
      inflIndex, depreciation: 1 - 1 / inflIndex, realNet: net / inflIndex, realGross: gross / inflIndex,
      realCAGR: cagr(net / inflIndex), fxDrift: Math.pow(fxStep, N) - 1, longTerm: long, srcLongTerm: srcLong, amount: amt
    };
    out.grade = grade(out);
    return out;
  }

  function grade(o) {
    const e = o.effRate * 100;
    if (o.grossGain <= 0) return 'n/a';
    return e < 5 ? 'A' : e < 15 ? 'B' : e < 25 ? 'C' : e < 35 ? 'D' : 'E';
  }

  function timeline(p, A, D, maxYears) {
    const out = [];
    for (let t = 1; t <= (maxYears || 30); t++) out.push(simulate(Object.assign({}, p, { years: t }), A, D));
    return out;
  }

  function defaultAssumptions(D) {
    D = D || D0;
    const real = {}, infl = {}, fx = {};
    D.ASSETS.forEach((a) => (real[a.id] = a.real));
    /* Currency drift default = relative purchasing-power parity against the USD, so a high-inflation market
       does not look better or worse in home-currency terms merely because of the inflation assumption. */
    const us = D.COUNTRIES.US.infl / 100;
    Object.keys(D.COUNTRIES).forEach((c) => { infl[c] = D.COUNTRIES[c].infl; fx[c] = Math.round((1 - (1 + us) / (1 + D.COUNTRIES[c].infl / 100)) * 1000) / 10; });
    return { real, infl, fx };
  }

  /* Feasibility and rule flags (policy report Parts A–D). level: block | warn | info */
  function flags(p, res, D, names) {
    D = D || D0;
    const C = D.COUNTRIES, R = C[p.res], M = C[p.mkt], Z = C[p.cit];
    const nm = (c) => (names && names[c]) || c;
    const asset = D.ASSETS.find((a) => a.id === p.asset);
    const st = residency(p.cit, p.res, p.mkt);
    const f = [];
    const r = res.rates;
    if (p.asset === 'crypto') {
      if ((R.crypto || {}).banned) f.push({ level: 'block', text: `Crypto trading is not permitted for residents of ${nm(p.res)} (report, Part D).` });
      else if ((M.crypto || {}).banned) f.push({ level: 'block', text: `Crypto trading is banned in ${nm(p.mkt)}; there is no local market to invest in.` });
      if ((R.crypto || {}).restricted || (M.crypto || {}).restricted) f.push({ level: 'warn', text: 'Regulatory stance on crypto is restrictive (banks barred from crypto dealings).' });
    }
    if (!r.domestic && R.controls && R.controls.level !== 'none') {
      f.push({ level: R.controls.level === 'restricted' ? 'warn' : 'info', text: `Capital controls in ${nm(p.res)}: ${R.controls.note}` });
    }
    if (!r.domestic && M.access) f.push({ level: 'info', text: `Access route into ${nm(p.mkt)}: ${M.access}` });
    if (r.pfic) f.push({ level: 'warn', text: 'US persons holding non-US mutual funds/ETFs face punitive PFIC rules: gains are modelled at the top ordinary rate with no long-term relief.' });
    if (p.mkt === 'US' && p.res !== 'US' && p.cit !== 'US') f.push({ level: 'warn', text: 'US estate tax can apply to US-situs assets above $60,000 held by non-residents.' });
    if (r.cit) f.push({ level: 'info', text: `${nm(p.cit)} taxes its citizens on worldwide income: a citizenship top-up applies after foreign tax credits, plus FBAR/FATCA reporting.` });
    if (st.id === 'nonResidentCitizen' && Z && Z.exitTax) f.push({ level: 'info', text: `${nm(p.cit)} levies a departure (exit) tax on emigration; check whether a deemed disposal applied when you left.` });
    if ((st.id === 'foreignResident') && R.exitTax) f.push({ level: 'info', text: `If you later leave ${nm(p.res)}, a departure tax on unrealised gains may apply.` });
    if (r.wrapper && (st.id === 'nonResidentCitizen' || p.cit !== p.res)) f.push({ level: 'warn', text: 'Many domestic tax wrappers cannot be funded while non-resident; confirm eligibility for this wrapper.' });
    if (r.wrapper && !r.domestic && r.srcInc > 0) f.push({ level: 'info', text: `Foreign withholding of ${fmtPct(r.srcInc)} on income is usually not reclaimable inside a wrapper.` });
    if (p.asset === 'derivatives') f.push({ level: 'warn', text: 'Regulator studies (e.g. SEBI 2023/2024) found roughly 9 in 10 individual F&O traders lost money. Appropriateness test and margin account required.' });
    if (p.asset === 'private') f.push({ level: 'info', text: 'Private markets are usually restricted to accredited / qualified investors; very low liquidity and lock-ups.' });
    const hz = horizonOf(p.years);
    if (hz === 'short' && asset.riskN >= 4) f.push({ level: 'warn', text: 'Short horizon (< 3 years): equity-type risk is generally unsuitable regardless of risk appetite (Part C.3).' });
    if (p.risk && D.RISK[p.risk] && asset.riskN > D.RISK[p.risk].maxRisk) f.push({ level: 'warn', text: `${asset.short} (risk: ${asset.risk}) is above a ${D.RISK[p.risk].name.toLowerCase()} risk profile.` });
    if (r.annual && R.annual) f.push({ level: 'info', text: p.res === 'NL' ? 'Netherlands Box 3 taxes a deemed return on net assets each year instead of actual gains (move to actual returns planned for 2028).' : `${nm(p.res)} levies an annual tax on net assets (cantonal wealth tax, modelled at ${fmtPct(R.annual.growth)} a year).` });
    if (r.fif) f.push({ level: 'info', text: 'NZ foreign investment fund rules: 5% fair dividend rate on foreign shares above NZ$50,000 cost, taxed at your marginal rate instead of dividends and gains.' });
    if (r.deemedEvery) f.push({ level: 'info', text: 'Irish/EU-domiciled funds: exit tax and 8-year deemed disposal (tax charged on unrealised gains every 8 years).' });
    if (r.realGains) f.push({ level: 'info', text: 'Israel taxes real (inflation-adjusted) capital gains: only growth above inflation is taxed.' });
    if (p.res === 'TH' && !r.domestic) f.push({ level: 'info', text: 'Thailand taxes foreign income remitted by residents; this model assumes proceeds are remitted.' });
    if (p.res === 'KR' && !r.domestic) f.push({ level: 'info', text: 'Korea taxes residents’ overseas share gains at 22% (modelled).' });
    if (p.res === 'BR' && !r.domestic) f.push({ level: 'info', text: 'Brazil taxes residents’ offshore investment income at 15% (2024 law).' });
    if (p.res === 'SA' || p.mkt === 'SA') f.push({ level: 'info', text: C.SA.note });
    if (p.status === 'entity') f.push({ level: 'info', text: `Entity rate used: ${fmtPct(R.corp)} corporate/trust rate in ${nm(p.res)}; participation exemptions, CFC and passive-income rules may change this.` });
    if (p.status === 'exempt') f.push({ level: 'info', text: 'Tax-exempt entities may still bear non-reclaimable foreign withholding (statutory rate modelled, no treaty).' });
    if (r.est.size) f.push({ level: 'info', text: 'Some rates are illustrative estimates where the report says “marginal rate” or “verify”; see the Assumptions tab.', est: true });
    const verdict = f.some((x) => x.level === 'block') ? 'blocked' : f.some((x) => x.level === 'warn') ? 'caution' : 'feasible';
    return { list: f, verdict, residency: st, horizon: hz };
  }

  function fmtPct(x) { return (Math.round(x * 100) / 100) + '%'; }

  /* Model allocation midpoints from Part C.3, normalised to 100. */
  function modelAllocation(risk, horizon, D) {
    D = D || D0;
    const rg = D.ALLOC[risk][horizon];
    const mid = rg.map(([a, b]) => (a + b) / 2);
    const s = mid.reduce((x, y) => x + y, 0);
    const [gw, df, cs] = mid.map((m) => (m * 100) / s);
    return { growth: gw, defensive: df, cash: cs, ranges: rg };
  }

  const api = { residency, horizonOf, HORIZON_NAME, buildRates, simulate, timeline, flags, defaultAssumptions, modelAllocation, pick, grade };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.STI_ENGINE = api;
})(typeof window !== 'undefined' ? window : globalThis);
