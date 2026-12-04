// node --test test/engine.test.js   (or: npm test)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const FP = require('../src/engine.js');
const R = require('../src/report.js');
const { loadData } = require('../src/load-data.js');
const data = loadData();

test('data integrity: every plan references a known country, valid tier and feature set', () => {
  const codes = new Set(data.countries.map(c => c.code));
  const fk = Object.keys(data.featureKeys);
  const ids = new Set();
  for (const p of data.plans) {
    assert.ok(codes.has(p.country), p.id + ' country');
    assert.ok(!ids.has(p.id), 'duplicate id ' + p.id); ids.add(p.id);
    assert.ok(p.coverageLevel >= 1 && p.coverageLevel <= 4, p.id + ' tier');
    fk.forEach(k => assert.ok(typeof p.features[k] === 'number' && p.features[k] >= 0 && p.features[k] <= 1, p.id + ' feature ' + k));
    const c = data.countries.find(x => x.code === p.country);
    if (c.coverageModel === 'sum_insured' && p.pricing !== 'free') assert.ok(p.siRange && p.refSI, p.id + ' needs siRange');
  }
  for (const c of data.countries) {
    data.factors.forEach(f => assert.ok(c.factorRelevance[f.id], c.code + ' missing factor ' + f.id));
    assert.strictEqual(c.tiers.length, 4, c.code + ' tiers');
    ['1', '2', '3'].forEach(s => assert.ok(c.pedHandling[s], c.code + ' pedHandling ' + s));
  }
});

test('every scenario evaluates and is deterministic', () => {
  const dir = path.join(__dirname, '..', 'scenarios');
  for (const f of fs.readdirSync(dir)) {
    const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const a = FP.evaluate(data, s), b = FP.evaluate(data, s);
    assert.deepStrictEqual(a, b, f);
    assert.ok(a.summary.length >= 2, f);
    assert.ok(a.options.length || (a.strategy && a.strategy.split.every(g => g.plan)), f + ' has a recommendation');
    a.options.forEach(o => assert.ok(o.score >= 0 && o.score <= 100, f + ' score range'));
    assert.ok(R.markdown(a).includes('## Options compared'));
    assert.ok(R.csv(a).split('\n')[0].startsWith('rank,'));
  }
});

test('US: ACA guaranteed issue, tobacco surcharge, and Medicare for 65+', () => {
  const base = { country: 'US', residency: 'citizen', desiredTier: 2, members: [{ relation: 'self', age: 40 }] };
  const silver = r => r.options.find(o => o.id === 'us-silver');
  const healthy = FP.evaluate(data, base);
  const sick = FP.evaluate(data, Object.assign({}, base, { members: [{ relation: 'self', age: 40, conditions: ['heart', 'cancer'] }] }));
  const smoker = FP.evaluate(data, Object.assign({}, base, { members: [{ relation: 'self', age: 40, smoker: true }] }));
  assert.strictEqual(silver(sick).premium.annual, silver(healthy).premium.annual, 'health cannot change ACA price');
  assert.ok(Math.abs(silver(smoker).premium.annual - silver(healthy).premium.annual * 1.5) <= 1, 'tobacco 1.5x');
  const senior = FP.evaluate(data, Object.assign({}, base, { members: [{ relation: 'self', age: 67 }] }));
  assert.ok(senior.options.every(o => !o.id.startsWith('us-bronze')), 'no ACA at 67');
  assert.ok(senior.options.some(o => o.id === 'us-medigap'));
});

test('US: ACA age curve is capped at 3:1', () => {
  const p = age => FP.evaluate(data, { country: 'US', members: [{ relation: 'self', age }] }).options.find(o => o.id === 'us-bronze').premium.annual;
  assert.strictEqual(Math.round(p(64) / p(21) * 100) / 100, 2.71);
  assert.ok(p(64) / p(21) <= 3);
});

test('Australia: community rating ignores health; LHC loading applies after 30 without prior cover', () => {
  const gold = (m, prior) => FP.evaluate(data, { country: 'AU', residency: 'citizen', hasPriorCover: prior, members: [m] }).options.find(o => o.id === 'au-gold').premium.annual;
  assert.strictEqual(gold({ relation: 'self', age: 40 }, true), gold({ relation: 'self', age: 40, conditions: ['heart'] }, true));
  assert.strictEqual(gold({ relation: 'self', age: 40 }, false), Math.round(gold({ relation: 'self', age: 40 }, true) * 1.2));
  assert.strictEqual(gold({ relation: 'self', age: 80 }, false), Math.round(gold({ relation: 'self', age: 80 }, true) * 1.7), 'LHC capped at 70%');
});

test('India: pre-existing conditions add loading; tests triggered from 46; floater priced on eldest member', () => {
  const r1 = FP.evaluate(data, { country: 'IN', sumInsured: 1000000, members: [{ relation: 'self', age: 50, conditions: ['diabetes'] }] });
  const r0 = FP.evaluate(data, { country: 'IN', sumInsured: 1000000, members: [{ relation: 'self', age: 50 }] });
  const c = r => r.options.find(o => o.id === 'in-comprehensive').premium.annual;
  assert.ok(c(r1) > c(r0));
  assert.ok(r0.underwriting.members[0].medicalTestsLikely);
  const young = FP.evaluate(data, { country: 'IN', members: [{ relation: 'self', age: 30 }] });
  assert.ok(!young.underwriting.members[0].medicalTestsLikely);
  const chronic = r1.options.find(o => o.id === 'in-chronic');
  assert.strictEqual(chronic.scoreParts.preExisting, 15, 'chronic plan covers diabetes from day one');
});

test('India: separate policies recommended for young family plus older parents', () => {
  const s = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'scenarios', 'in-family-with-parents.json'), 'utf8'));
  const r = FP.evaluate(data, s);
  assert.strictEqual(r.strategy.prefer, 'split');
  assert.ok(r.strategy.splitTotal < r.strategy.combined.annual);
});

test('Germany: PKV requires income above threshold for employees; GKV co-insures family free', () => {
  const base = { country: 'DE', residency: 'citizen', employment: 'employee', members: [{ relation: 'self', age: 35 }, { relation: 'spouse', age: 33 }, { relation: 'child', age: 3 }] };
  const low = FP.evaluate(data, Object.assign({}, base, { annualIncome: 60000 }));
  assert.ok(low.ineligible.some(x => x.id === 'de-pkv'));
  const high = FP.evaluate(data, Object.assign({}, base, { annualIncome: 95000 }));
  const gkv = high.options.find(o => o.id === 'de-gkv');
  assert.strictEqual(gkv.premium.perMember[1].annual, 0);
  assert.strictEqual(gkv.premium.annual, Math.round(69750 * 0.106), 'capped at contribution ceiling');
  assert.ok(high.options.some(o => o.id === 'de-pkv'));
});

test('visitor-only and resident-only rules', () => {
  const ca = FP.evaluate(data, { country: 'CA', residency: 'visitor', members: [{ relation: 'parent', age: 66 }] });
  assert.deepStrictEqual(ca.options.map(o => o.id), ['ca-supervisa']);
  const sg = FP.evaluate(data, { country: 'SG', residency: 'work_visa', members: [{ relation: 'self', age: 30 }] });
  assert.ok(sg.options.every(o => !o.id.startsWith('sg-ip')));
});

test('engine rejects unknown country and empty household', () => {
  assert.throws(() => FP.evaluate(data, { country: 'ZZ', members: [{ age: 30 }] }), /Unknown country/);
  assert.throws(() => FP.evaluate(data, { country: 'IN', members: [] }), /at least one/);
});
