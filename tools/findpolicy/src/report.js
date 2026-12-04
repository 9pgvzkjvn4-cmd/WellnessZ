// Turns an engine result into Markdown, CSV and plain text for review (Node and browser).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.FindPolicyReport = factory(root.FindPolicy);
})(typeof self !== 'undefined' ? self : this, function (FP) {
  'use strict';

  const DISCLAIMER = 'Indicative guidance only. Premiums are modelled estimates from typical market ranges, not quotes, and rules change every year. Confirm eligibility, price and policy wording with a licensed insurer or adviser before you buy.';

  function m(n, r) { return FP.money(n, r.country); }
  function prem(o, r) { return o.premium.annual ? m(o.premium.low, r) + ' – ' + m(o.premium.high, r) : 'Free'; }
  function cell(s) { return String(s === null || s === undefined ? '' : s).replace(/\|/g, '/').replace(/\n/g, ' '); }

  function markdown(r, title) {
    const L = [];
    L.push('# FindPolicy report' + (title ? ': ' + title : ''));
    L.push('');
    L.push('Country: **' + r.country.name + '** · Household: **' + r.household.description + '** · Data reviewed ' + r.dataReviewed + ' · Engine ' + r.version);
    L.push('');
    L.push('> ' + DISCLAIMER);
    L.push('');
    L.push('## Recommendation');
    r.summary.forEach(s => L.push('- ' + s));
    L.push('');
    L.push('## What you asked for');
    const inp = r.input;
    L.push('| Item | Value |', '|---|---|');
    L.push('| Residency | ' + inp.residency.replace('_', ' ') + ' |');
    L.push('| Coverage level | ' + r.country.tiers[inp.desiredTier - 1] + ' |');
    if (inp.sumInsured) L.push('| Sum insured | ' + m(inp.sumInsured, r) + ' |');
    L.push('| Budget a year | ' + (inp.budget ? m(inp.budget, r) : 'not set') + ' |');
    L.push('| Priorities | ' + (inp.priorities.length ? inp.priorities.join(', ') : 'none') + ' |');
    if (inp.annualIncome !== null) L.push('| Income | ' + m(inp.annualIncome, r) + ' |');
    L.push('');
    L.push('## People to insure and what the seller will check');
    L.push('| Name | Relation | Age | Age band | Declared | Likely underwriting outcome | Medical tests |', '|---|---|---:|---|---|---|---|');
    r.underwriting.members.forEach(u => {
      L.push('| ' + [u.name, u.relation, u.age, u.ageBand, u.conditions.map(c => c.name).join(', ') || 'none', u.outcome, u.medicalTestsLikely ? 'Likely: ' + u.tests.join(', ') : 'Not expected'].map(cell).join(' | ') + ' |');
    });
    r.underwriting.members.forEach(u => {
      if (!u.conditions.length && !u.flags.length) return;
      L.push('', '**' + u.name + '**');
      u.conditions.forEach(c => L.push('- ' + c.name + ': ' + c.sellerResponse + (c.typicalLoadingPct ? ' (typical loading ' + c.typicalLoadingPct + '%)' : '') + '. ' + c.note));
      u.flags.forEach(f => L.push('- ' + f));
    });
    L.push('');
    L.push('### Underwriting factors in ' + r.country.name);
    L.push('| Factor | Weight here | Applies to you | What the seller checks | Country note |', '|---|---|---|---|---|');
    r.underwriting.checklist.factors.forEach(f => L.push('| ' + [f.name, f.relevance, f.appliesToYou ? 'Yes' : '–', f.sellerChecks, f.countryNote].map(cell).join(' | ') + ' |'));
    L.push('', '### Documents to have ready');
    r.underwriting.checklist.documents.forEach(d => L.push('- [ ] ' + d));
    L.push('');
    L.push('## Options compared');
    L.push('| Rank | Plan | Type | Score | Est. premium a year | Coverage | Co-pay | PED wait | Labels |', '|---:|---|---|---:|---|---|---:|---|---|');
    r.options.forEach((o, i) => L.push('| ' + [i + 1, o.name, o.kind + (o.isAddOn ? ' (add-on)' : ''), o.score, prem(o, r), o.coverageLabel, o.copayPct + '%', o.pedExcluded ? 'Excluded' : o.pedWaitMonths + ' mo', o.labels.join(', ')].map(cell).join(' | ') + ' |'));
    L.push('');
    L.push('### Score breakdown');
    L.push('| Plan | Coverage | Needs | Pre-existing | Affordability | Suitability | Total |', '|---|---:|---:|---:|---:|---:|---:|');
    r.options.forEach(o => { const p = o.scoreParts; L.push('| ' + [o.name, p.coverage, p.needs, p.preExisting, p.affordability, p.suitability, o.score].map(cell).join(' | ') + ' |'); });
    r.options.slice(0, 5).forEach(o => {
      L.push('', '#### ' + o.name + (o.labels.length ? ' (' + o.labels.join(', ') + ')' : ''));
      if (o.why.length) L.push('- Why: ' + o.why.join('; '));
      if (o.watch.length) L.push('- Watch: ' + o.watch.join('; '));
      L.push('- Pros: ' + o.pros.join('; '));
      L.push('- Cons: ' + o.cons.join('; '));
      L.push('- Underwriting: ' + o.underwriting);
      if (o.premium.notes.length) L.push('- Premium notes: ' + o.premium.notes.join('; '));
    });
    if (r.strategy) {
      L.push('', '## One policy or separate policies?', '', r.strategy.verdict, '');
      L.push('| Option | Plan | Est. premium a year | Score |', '|---|---|---|---:|');
      if (r.strategy.combined) L.push('| Everyone together | ' + r.strategy.combined.plan + ' | ' + m(r.strategy.combined.annual, r) + ' | ' + r.strategy.combined.score + ' |');
      r.strategy.split.forEach(g => L.push('| Separate: ' + g.group + ' | ' + (g.plan || 'none') + ' | ' + (g.annual !== null ? m(g.annual, r) : '–') + ' | ' + (g.score === null ? '–' : g.score) + ' |'));
      L.push('| Separate: total |  | ' + m(r.strategy.splitTotal, r) + ' | ' + (r.strategy.splitScore === null ? '–' : r.strategy.splitScore) + ' |');
    }
    if (r.baselines.length) {
      L.push('', '## Public baseline you already have');
      r.baselines.forEach(b => L.push('- **' + b.name + '**: ' + b.pros.join('; ') + '. Limits: ' + b.cons.join('; ')));
    }
    if (r.ineligible.length) {
      L.push('', '## Not available to this household');
      r.ineligible.forEach(x => L.push('- ' + x.name + ': ' + x.reasons.join('; ')));
    }
    L.push('', '## Country rules to know');
    r.country.keyRules.forEach(k => L.push('- ' + k));
    L.push('- Waiting periods: ' + r.country.waiting.note);
    L.push('', '## Sources to confirm');
    r.country.sources.forEach(s => L.push('- [' + s.t + '](' + s.u + ')'));
    L.push('');
    return L.join('\n');
  }

  function csv(r) {
    const head = ['rank', 'plan_id', 'plan', 'type', 'add_on', 'eligibility', 'score', 'coverage', 'needs', 'pre_existing', 'affordability', 'suitability', 'premium_estimate', 'premium_low', 'premium_high', 'currency', 'coverage_level', 'copay_pct', 'ped_wait_months', 'labels', 'why', 'watch'];
    const q = v => { const s = String(v === null || v === undefined ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const rows = r.options.map((o, i) => [i + 1, o.id, o.name, o.kind, o.isAddOn ? 'yes' : 'no', o.eligibility, o.score, o.scoreParts.coverage, o.scoreParts.needs, o.scoreParts.preExisting, o.scoreParts.affordability, o.scoreParts.suitability, o.premium.annual, o.premium.low, o.premium.high, r.country.currency, o.coverageLabel, o.copayPct, o.pedExcluded ? 'excluded' : o.pedWaitMonths, o.labels.join('; '), o.why.join('; '), o.watch.join('; ')]);
    return [head].concat(rows).map(row => row.map(q).join(',')).join('\n') + '\n';
  }

  function text(r) {
    const L = [];
    L.push('FindPolicy · ' + r.country.name + ' · ' + r.household.description);
    L.push('');
    r.summary.forEach(s => L.push('* ' + s));
    L.push('', 'WHAT THE SELLER WILL CHECK');
    r.underwriting.members.forEach(u => L.push('  ' + u.name + ' (' + u.age + '): ' + u.outcome + (u.medicalTestsLikely ? ' · tests: ' + u.tests.join(', ') : '')));
    L.push('', 'TOP FACTORS: ' + r.underwriting.checklist.factors.filter(f => f.relevance === 'high').map(f => f.name).join('; '));
    L.push('', 'OPTIONS (score / est. premium a year)');
    r.options.forEach((o, i) => L.push('  ' + String(i + 1).padStart(2) + '. ' + String(o.score).padStart(3) + '  ' + prem(o, r).padEnd(26) + ' ' + o.name + (o.labels.length ? '  [' + o.labels.join(', ') + ']' : '')));
    if (r.strategy) {
      L.push('', 'ONE POLICY OR SEPARATE?  ' + r.strategy.verdict);
      r.strategy.split.forEach(g => L.push('  ' + g.group + ': ' + (g.plan || 'none') + (g.annual !== null ? ' · ' + m(g.annual, r) : '')));
    }
    if (r.ineligible.length) L.push('', 'NOT AVAILABLE: ' + r.ineligible.map(x => x.name).join('; '));
    L.push('', DISCLAIMER);
    return L.join('\n') + '\n';
  }

  return { markdown, csv, text, DISCLAIMER };
});
