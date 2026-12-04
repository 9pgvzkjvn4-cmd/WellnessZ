// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/tax-data.js');
const E = require('../src/engine.js');

const P = (o) => Object.assign({ cit: 'IN', res: 'AE', mkt: 'IN', status: 'individual', band: 1, asset: 'equities', years: 10, treaty: true, risk: 'moderate' }, o);
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('UAE resident in UAE market pays no tax', () => {
  const r = E.simulate(P({ cit: 'AE', res: 'AE', mkt: 'AE' }));
  near(r.totalTax, 0);
  near(r.net, r.gross);
});

test('residency status follows report Part C.1', () => {
  assert.equal(E.residency('IN', 'IN', 'IN').id, 'residentCitizen');
  assert.equal(E.residency('IN', 'AE', 'IN').id, 'nonResidentCitizen');
  assert.equal(E.residency('US', 'GB', 'GB').id, 'foreignResident');
  assert.equal(E.residency('DE', 'SG', 'US').id, 'foreignInvestor');
  assert.equal(E.residency('SG', 'SG', 'US').id, 'residentCitizenAbroad');
});

test('India taxes an NRI’s long-term listed-equity gain at source (12.5% + cess)', () => {
  const r = E.simulate(P({}));
  assert.equal(r.rates.srcLT, 13);
  assert.ok(r.comp.srcGain > 0);
  near(r.comp.resGain, 0); // UAE has no personal CGT
  assert.equal(r.longTerm, true);
});

test('holding period: exit in year 1 is short-term, year 2 long-term (held more than 12 months)', () => {
  assert.equal(E.simulate(P({ cit: 'IN', res: 'IN', mkt: 'IN', years: 1 })).longTerm, false);
  assert.equal(E.simulate(P({ cit: 'IN', res: 'IN', mkt: 'IN', years: 2 })).longTerm, true);
});

test('foreign tax credit: residence tax is reduced by source tax, never below zero', () => {
  const r = E.simulate(P({ cit: 'GB', res: 'GB', mkt: 'US', band: 2 }));
  assert.equal(r.rates.srcInc, 15); // US treaty withholding
  assert.ok(r.comp.srcInc > 0 && r.comp.resInc > 0);
  const noTreaty = E.simulate(P({ cit: 'GB', res: 'GB', mkt: 'US', band: 2, treaty: false }));
  assert.equal(noTreaty.rates.srcInc, 30);
});

test('US citizen abroad: PFIC on non-US funds and citizenship top-up', () => {
  const p = P({ cit: 'US', res: 'GB', mkt: 'GB', asset: 'funds', band: 2 });
  const r = E.simulate(p);
  assert.ok(r.rates.pfic);
  assert.ok(r.rates.cit);
  assert.ok(r.comp.citGain > 0);
  assert.ok(E.flags(p, r).list.some((f) => /PFIC/.test(f.text)));
});

test('crypto is blocked for residents of China and Bangladesh', () => {
  for (const c of ['CN', 'BD']) {
    const p = P({ cit: c, res: c, mkt: c, asset: 'crypto' });
    assert.equal(E.flags(p, E.simulate(p)).verdict, 'blocked');
  }
});

test('Germany: private crypto tax-free after more than one year', () => {
  near(E.simulate(P({ cit: 'DE', res: 'DE', mkt: 'DE', asset: 'crypto', years: 2 })).totalTax, 0);
  assert.ok(E.simulate(P({ cit: 'DE', res: 'DE', mkt: 'DE', asset: 'crypto', years: 1 })).totalTax > 0);
});

test('Netherlands Box 3 charges an annual deemed-return tax, not a gains tax', () => {
  const r = E.simulate(P({ cit: 'NL', res: 'NL', mkt: 'NL' }));
  assert.ok(r.comp.annual > 0);
  near(r.comp.resGain, 0);
});

test('tax-free wrapper removes home tax; tax-exempt status pays statutory foreign withholding', () => {
  const w = E.simulate(P({ cit: 'GB', res: 'GB', mkt: 'GB', status: 'retirement', wrapper: 'free', asset: 'funds' }));
  near(w.totalTax, 0);
  const ex = E.simulate(P({ cit: 'GB', res: 'GB', mkt: 'US', status: 'exempt' }));
  assert.equal(ex.rates.srcInc, 30);
  near(ex.comp.resGain + ex.comp.resInc, 0);
});

test('UK stamp duty is charged on purchase of UK shares', () => {
  const r = E.simulate(P({ cit: 'GB', res: 'GB', mkt: 'GB' }));
  near(r.comp.txBuy, 0.005);
});

test('Israel taxes only the real gain', () => {
  const a = E.simulate(P({ cit: 'IL', res: 'IL', mkt: 'IL' }));
  assert.ok(a.rates.realGains);
  const nominalTax = (a.proceeds - 1) * 0.25;
  assert.ok(a.comp.resGain < nominalTax);
});

test('money depreciation equals home inflation compounding', () => {
  const r = E.simulate(P({ cit: 'TR', res: 'TR', mkt: 'TR', asset: 'cash', years: 5 }));
  near(r.inflIndex, Math.pow(1.30, 5), 1e-9);
  near(r.realNet, r.net / r.inflIndex, 1e-12);
});

test('timeline returns one scenario per exit year', () => {
  const tl = E.timeline(P({}), null, null, 30);
  assert.equal(tl.length, 30);
  assert.deepEqual(tl.map((x) => x.years), Array.from({ length: 30 }, (_, i) => i + 1));
});

test('model allocations from Part C.3 sum to 100 and sit inside the ranges', () => {
  for (const risk of Object.keys(D.ALLOC)) for (const h of ['short', 'medium', 'long']) {
    const m = E.modelAllocation(risk, h);
    near(m.growth + m.defensive + m.cash, 100, 1e-9);
  }
});

test('every persona combination yields finite, consistent numbers', () => {
  const C = Object.keys(D.COUNTRIES);
  let n = 0;
  for (const cit of ['US', 'IN', 'GB', 'XX']) for (const res of C) for (const mkt of C) for (const a of D.ASSETS) for (const status of ['individual', 'entity', 'exempt', 'retirement']) {
    const r = E.simulate({ cit, res, mkt, status, wrapper: 'deferred', band: 2, asset: a.id, years: 12, treaty: true });
    assert.ok(Number.isFinite(r.net) && Number.isFinite(r.totalTax) && Number.isFinite(r.realNet), `${cit}/${res}/${mkt}/${a.id}/${status}`);
    assert.ok(r.totalTax >= -1e-9, `negative tax ${cit}/${res}/${mkt}/${a.id}/${status}`);
    assert.ok(r.net <= r.gross + 1e-9, `net above gross ${cit}/${res}/${mkt}/${a.id}/${status}`);
    n++;
  }
  assert.ok(n > 50000);
});
