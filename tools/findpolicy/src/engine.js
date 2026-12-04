/*
 * FindPolicy engine: one implementation shared by the command line (Node) and the web app (browser).
 *
 *   const result = FindPolicy.evaluate(data, input)
 *
 * data  = { countries, plans, factors, conditions, featureKeys }   (from /data/*.json)
 * input = see docs/METHODOLOGY.md and scenarios/*.json
 *
 * Everything is deterministic: the same data and input always give the same output, so reviewers can
 * rerun a scenario and get identical numbers.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FindPolicy = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = '1.0.0';
  const SI_EXPONENT = 0.4;           // doubling the sum insured raises premium by about 32%
  const ESTIMATE_LOW = 0.8;          // indicative range shown around the point estimate
  const ESTIMATE_HIGH = 1.25;
  const US_FPL_FIRST = 15650;        // HHS poverty guideline, 48 states (2025), used for the Medicaid screen
  const US_FPL_EXTRA = 5500;
  const DE = { threshold: 77400, ceiling: 69750, floor: 14980, employeeRate: 0.106, fullRate: 0.211, assumedIncome: 50000 };
  const IN_PMJAY_INCOME = 250000;
  const AE_EBP_SALARY = 48000;       // AED 4,000 a month

  const LEVEL_ORDER = { high: 0, medium: 1, low: 2, 'not used': 3 };
  const RESIDENT = ['citizen', 'permanent_resident'];

  function bandFactor(bands, age) {
    for (const b of bands) if (age >= b[0] && age <= b[1]) return b[2];
    return bands[bands.length - 1][2];
  }

  function relationOf(m) {
    const r = (m.relation || 'self').toLowerCase();
    if (r === 'parent_in_law' || r === 'parent-in-law' || r === 'grandparent') return 'parent';
    if (r === 'partner') return 'spouse';
    return r;
  }

  function isChild(m) { return relationOf(m) === 'child' && m.age < 18; }

  function normaliseInput(input, country) {
    const raw = input.members || [];
    const relCount = {}, relSeen = {};
    raw.forEach(m => { const r = relationOf(m); relCount[r] = (relCount[r] || 0) + 1; });
    const members = raw.map(m => ({
      name: m.name || defaultName(relationOf(m), relCount, relSeen),
      relation: relationOf(m),
      age: Math.max(0, Math.round(Number(m.age) || 0)),
      smoker: !!m.smoker,
      bmi: m.bmi ? Number(m.bmi) : null,
      conditions: (m.conditions || []).filter(c => c && c !== 'none')
    }));
    const tier = Math.min(4, Math.max(1, Number(input.desiredTier) || 2));
    return {
      country: country.code,
      residency: input.residency || (country.code === 'XX' ? 'work_visa' : 'citizen'),
      employment: input.employment || 'employee',
      annualIncome: input.annualIncome === undefined || input.annualIncome === null || input.annualIncome === '' ? null : Number(input.annualIncome),
      hasPriorCover: !!input.hasPriorCover,
      newResident: !!input.newResident,
      members,
      desiredTier: tier,
      sumInsured: country.coverageModel === 'sum_insured' ? (Number(input.sumInsured) || country.defaultSI) : null,
      budget: input.budget ? Number(input.budget) : null,
      priorities: (input.priorities || []).filter(Boolean)
    };
  }

  function defaultName(rel, count, seen) {
    seen[rel] = (seen[rel] || 0) + 1;
    const base = { self: 'You', spouse: 'Spouse', child: 'Child', parent: 'Parent' }[rel] || rel;
    return count[rel] > 1 ? base + ' ' + seen[rel] : base;
  }

  function householdTypes(members) {
    const t = new Set();
    const adults = members.filter(m => !isChild(m));
    const kids = members.filter(isChild);
    const parents = members.filter(m => m.relation === 'parent');
    const others = members.filter(m => m.relation !== 'parent');
    if (members.length && members.every(m => m.age >= 60)) t.add('seniors');
    if (parents.length && others.length) t.add('mixed');
    if (members.length === 1) t.add(kids.length ? 'child' : 'individual');
    else if (kids.length && adults.length) t.add('family');
    else if (!kids.length && adults.length === 2) t.add('couple');
    else if (!adults.length) t.add('child');
    else t.add('family');
    if (parents.length === members.length && members.length > 0) { t.add(members.length === 1 ? 'individual' : 'couple'); }
    return [...t];
  }

  function describeHousehold(members) {
    const n = { self: 0, spouse: 0, child: 0, parent: 0 };
    members.forEach(m => { n[m.relation] = (n[m.relation] || 0) + 1; });
    const parts = [];
    if (n.self) parts.push('you');
    if (n.spouse) parts.push('your spouse');
    if (n.child) parts.push(n.child === 1 ? '1 child' : n.child + ' children');
    if (n.parent) parts.push(n.parent === 1 ? '1 parent' : n.parent + ' parents');
    if (!parts.length) return 'no members';
    return parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
  }

  function conditionMap(data) { const m = {}; data.conditions.forEach(c => { m[c.id] = c; }); return m; }

  function memberSeverity(m, cmap) {
    let s = 0;
    m.conditions.forEach(c => { if (cmap[c]) s = Math.max(s, cmap[c].severity); });
    if (m.bmi && m.bmi >= 35) s = Math.max(s, 1);
    return s;
  }

  // ---------- underwriting: what the seller checks ----------

  function ageBandLabel(country, age, m) {
    if (isChild(m)) return 'child rate';
    if (!country.ageBands || country.ageBands.length === 1) return 'not age-rated';
    for (const b of country.ageBands) if (age >= b[0] && age <= b[1]) return b[1] >= 120 ? b[0] + '+' : b[0] + '–' + b[1];
    return '';
  }

  function assessMember(m, country, input, cmap) {
    const sev = memberSeverity(m, cmap);
    let points = m.age < 35 ? 0 : m.age < 45 ? 1 : m.age < 55 ? 2 : m.age < 65 ? 3 : m.age < 75 ? 4 : 5;
    m.conditions.forEach(c => { const cc = cmap[c]; if (cc) points += cc.severity === 3 ? 4 : cc.severity; });
    if (m.smoker) points += 1;
    if (m.bmi && m.bmi >= 40) points += 2; else if (m.bmi && m.bmi >= 35) points += 1;

    let outcome, level;
    if (country.healthRating === 'none') {
      outcome = 'Accepted at standard price: the law does not allow health-based pricing here';
      if (m.conditions.length && country.waiting.pedMonths > 0) outcome += '; ' + country.waiting.pedMonths + '-month waiting period for pre-existing conditions';
      level = 'standard';
    } else if (points <= 1) { outcome = 'Standard acceptance'; level = 'standard'; }
    else if (points <= 3) { outcome = sev ? 'Accepted with waiting period or exclusion for declared conditions' : 'Standard acceptance; age-related tests possible'; level = 'conditions'; }
    else if (points <= 5) { outcome = 'Loading, exclusions or extra tests likely'; level = 'loading'; }
    else { outcome = 'Referral to an underwriter; exclusion or decline possible'; level = 'referral'; }
    if (country.healthRating === 'limited' && level !== 'standard') outcome += ' (mandatory basic plans must still accept)';

    const mt = country.medicalTest;
    const needTests = country.healthRating !== 'none' && !isChild(m) &&
      (m.age >= mt.age || (input.sumInsured && mt.si && input.sumInsured >= mt.si) || sev >= 2);
    const tests = new Set();
    if (needTests) {
      mt.tests.forEach(t => tests.add(t));
      m.conditions.forEach(c => (cmap[c] ? cmap[c].tests : []).forEach(t => {
        const words = t.toLowerCase().split(/\W+/).filter(w => w.length > 2);
        if (![...tests].some(x => words.every(w => x.toLowerCase().includes(w)))) tests.add(t);
      }));
    }
    const conds = m.conditions.map(c => {
      const cc = cmap[c] || { name: c, severity: 1, note: '' };
      const h = country.pedHandling[String(cc.severity)];
      return { id: c, name: cc.name, severity: cc.severity, sellerResponse: h.action, typicalLoadingPct: country.healthRating === 'none' ? 0 : h.loadingPct, note: h.note + (cc.note ? ' ' + cc.note : '') };
    });
    const flags = [];
    if (m.smoker && country.smokerLoading > 1) flags.push('Tobacco: loading up to ' + Math.round((country.smokerLoading - 1) * 100) + '% where allowed');
    if (m.smoker && country.smokerLoading <= 1) flags.push('Tobacco: declare it, although it is not priced here');
    if (m.bmi && m.bmi >= 35 && country.healthRating !== 'none') flags.push('BMI ' + m.bmi + ': loading or tests likely');
    if (m.conditions.includes('pregnancy')) flags.push('Current pregnancy is normally excluded; maternity cover waits ' + (country.waiting.maternityMonths ? country.waiting.maternityMonths + ' months' : 'per plan'));
    if (m.relation === 'child' && m.age >= 18) flags.push('Adult child: check the dependent-child age limit (often 18 to 26)');
    if (country.code === 'US' && m.age >= 65) flags.push('Medicare-eligible: ACA Marketplace plans are not the route; enrol in Medicare');
    if (country.code === 'US' && m.age >= 65 && m.conditions.length) flags.push('Buy Medigap inside the 6-month open-enrolment window (from the month you are 65 and in Part B): afterwards most states let insurers ask health questions');
    if (country.code === 'US' && m.age >= 63 && m.age < 65) flags.push('Turns 65 soon: plan the Medicare Initial Enrollment Period and Medigap window');
    if (country.code === 'AU' && !isChild(m) && m.age > 30 && !input.hasPriorCover) flags.push('Lifetime Health Cover loading about ' + Math.min(70, 2 * (m.age - 30)) + '% on hospital cover');
    if (country.code === 'DE' && m.age >= 55) flags.push('Over 55: moving from private back to statutory insurance is almost impossible');

    return {
      name: m.name, relation: m.relation, age: m.age, ageBand: ageBandLabel(country, m.age, m),
      riskPoints: points, outcome, outcomeLevel: level,
      medicalTestsLikely: needTests, tests: [...tests], conditions: conds, flags
    };
  }

  function sellerChecklist(data, country, input) {
    const fmap = {}; data.factors.forEach(f => { fmap[f.id] = f; });
    const rows = Object.keys(country.factorRelevance).map(id => {
      const [level, note] = country.factorRelevance[id];
      const f = fmap[id];
      return { id, name: f.name, relevance: level, countryNote: note, sellerChecks: f.sellerChecks, evidence: f.evidence, impact: f.impact, appliesToYou: appliesToYou(id, input, country) };
    }).sort((a, b) => LEVEL_ORDER[a.relevance] - LEVEL_ORDER[b.relevance] || (b.appliesToYou ? 1 : 0) - (a.appliesToYou ? 1 : 0));
    const docs = new Set();
    rows.filter(r => r.relevance === 'high' || (r.relevance === 'medium' && r.appliesToYou)).forEach(r => r.evidence.forEach(e => docs.add(e)));
    return { factors: rows, documents: [...docs] };
  }

  function appliesToYou(id, input, country) {
    const ms = input.members;
    switch (id) {
      case 'pre_existing': return ms.some(m => m.conditions.length);
      case 'medical_tests': return ms.some(m => m.age >= country.medicalTest.age) || (input.sumInsured && country.medicalTest.si && input.sumInsured >= country.medicalTest.si) || ms.some(m => m.conditions.length);
      case 'tobacco': return ms.some(m => m.smoker);
      case 'bmi': return ms.some(m => m.bmi && m.bmi >= 30);
      case 'pregnancy': return ms.some(m => m.conditions.includes('pregnancy')) || input.priorities.includes('maternity');
      case 'relationship': return ms.length > 1;
      case 'prior_cover': return input.hasPriorCover;
      case 'income_eligibility': return input.annualIncome !== null;
      case 'area_of_cover': return input.priorities.includes('international');
      case 'sum_insured_income': return !!(input.sumInsured && country.siOptions.length && input.sumInsured >= country.siOptions[Math.max(0, country.siOptions.length - 2)]);
      default: return true;
    }
  }

  // ---------- eligibility ----------

  function eligibility(plan, country, input, hhTypes) {
    const reasons = [];
    let status = 'eligible';
    const ms = input.members;
    if (!plan.forWhom.some(t => hhTypes.includes(t))) reasons.push('Not sold for this kind of household (' + hhTypes.join(', ') + ')');
    const badRel = ms.filter(m => !plan.members.includes(m.relation));
    if (badRel.length) reasons.push('Cannot include ' + [...new Set(badRel.map(m => m.relation))].join(', ') + ' on this plan');
    const badAge = ms.filter(m => m.age < plan.entryAge[0] || m.age > plan.entryAge[1]);
    if (badAge.length) reasons.push('Entry age ' + plan.entryAge[0] + '–' + plan.entryAge[1] + '; outside it: ' + badAge.map(m => m.name + ' (' + m.age + ')').join(', '));

    const res = input.residency;
    const n = ms.length;
    const inc = input.annualIncome;
    switch (plan.rule) {
      case 'pmjay':
        if (ms.every(m => m.age >= 70)) { /* eligible: every member 70+ */ }
        else if (ms.some(m => m.age >= 70)) { status = 'check'; reasons.push('Members aged 70+ qualify; younger members only if the family meets the scheme criteria'); }
        else if (inc !== null && inc <= IN_PMJAY_INCOME) { status = 'check'; reasons.push('May qualify on the scheme\'s deprivation criteria: check your name on the beneficiary list'); }
        else reasons.push('Under 70 and not shown as a low-income household');
        if (!RESIDENT.includes(res)) reasons.push('Citizens only');
        break;
      case 'catastrophic':
        if (!ms.every(m => m.age < 30)) reasons.push('Everyone must be under 30 (or hold a hardship exemption)');
        break;
      case 'medicare':
        if (!RESIDENT.includes(res)) reasons.push('Citizens and permanent residents (5+ years) only');
        break;
      case 'medicaid': {
        const limit = 1.38 * (US_FPL_FIRST + US_FPL_EXTRA * Math.max(0, n - 1));
        if (inc === null) { status = 'check'; reasons.push('Enter household income to screen; limit about ' + Math.round(limit) + ' USD for ' + n + ' people in expansion states'); }
        else if (inc > limit) reasons.push('Household income above about 138% of the poverty level (' + Math.round(limit) + ' USD for ' + n + ')');
        if (!RESIDENT.includes(res)) reasons.push('Most non-citizens need 5 years of qualified status');
        break;
      }
      case 'ae_ebp':
        if (inc !== null && inc > AE_EBP_SALARY) reasons.push('Meant for salaries up to AED 4,000 a month; higher earners need an enhanced plan');
        break;
      case 'sg_citizen_pr':
        if (!RESIDENT.includes(res)) reasons.push('Citizens and permanent residents only');
        break;
      case 'foreigner':
        if (RESIDENT.includes(res)) reasons.push('For foreigners; citizens and PRs use MediShield Life and Integrated Shield Plans');
        break;
      case 'resident_only':
        if (res === 'visitor') reasons.push('Visitors are not covered by provincial plans; use a visitor plan');
        break;
      case 'visitor':
        if (res !== 'visitor') reasons.push('Only for visitors and temporary entrants');
        break;
      case 'newcomer':
        if (res === 'visitor' || res === 'citizen' || !input.newResident) reasons.push('Only for new residents waiting for a provincial health card');
        break;
      case 'au_resident':
        if (!RESIDENT.includes(res)) reasons.push('Needs Medicare eligibility (citizens and permanent residents)');
        break;
      case 'au_visa':
        if (RESIDENT.includes(res)) reasons.push('For temporary visa holders without Medicare');
        break;
      case 'de_gkv':
        if (res === 'visitor') reasons.push('Visitors cannot join statutory insurance');
        break;
      case 'de_pkv': {
        const emp = input.employment;
        if (emp === 'self_employed' || emp === 'civil_servant') { /* free choice */ }
        else if (emp === 'employee' && inc !== null && inc >= DE.threshold) { /* above threshold */ }
        else if (emp === 'employee' && inc === null) { status = 'check'; reasons.push('Employees need income above about EUR 77,400 (2026); enter income to confirm'); }
        else reasons.push('Employees need income above about EUR 77,400 (2026); otherwise only self-employed people and civil servants may choose PKV');
        if (res === 'visitor') reasons.push('Residents only');
        break;
      }
      default: break;
    }
    if (country.code === 'US' && plan.pricing === 'aca' && res === 'visitor') reasons.push('Marketplace plans need lawful presence in the US');

    if (reasons.length && status === 'check') {
      // a "check" plan only keeps that status when every reason is a soft one
      const hard = reasons.filter(r => !/qualify|screen|confirm/.test(r));
      if (hard.length) status = 'ineligible';
    } else if (reasons.length) status = 'ineligible';
    return { status, reasons };
  }

  // ---------- premium ----------

  function premium(plan, country, input, cmap) {
    const notes = [];
    const ms = input.members;
    if (plan.pricing === 'free') return { annual: 0, low: 0, high: 0, perMember: ms.map(m => ({ name: m.name, annual: 0 })), notes: ['Free or tax-funded'] };

    let siF = 1;
    let siUsed = null;
    if (country.coverageModel === 'sum_insured' && plan.siRange) {
      siUsed = Math.min(plan.siRange[1], Math.max(plan.siRange[0], input.sumInsured));
      siF = Math.pow(siUsed / plan.refSI, SI_EXPONENT);
      if (siUsed !== input.sumInsured) notes.push('Priced at the nearest available sum insured');
    }
    const loadAllowed = country.healthRating !== 'none' && ['age'].includes(plan.pricing) && !['ae_ebp', 'medicare', 'visitor', 'newcomer'].includes(plan.rule);

    function loadingFor(m) {
      if (!loadAllowed) return 1;
      let l = 1;
      if (m.smoker) l *= country.smokerLoading;
      const covered = plan.pedConditions && m.conditions.length && m.conditions.every(c => plan.pedConditions.includes(c));
      if (!covered) {
        const sev = memberSeverity(m, cmap);
        if (sev) l *= 1 + country.pedHandling[String(sev)].loadingPct / 100;
      }
      if (m.bmi && m.bmi >= 40) l *= 1.3; else if (m.bmi && m.bmi >= 35 && !m.conditions.includes('obesity')) l *= 1.15;
      return l;
    }

    let per = [];
    if (plan.pricing === 'age') {
      per = ms.map(m => {
        let af;
        if (plan.childFree && m.age < 18) af = 0;
        else if (plan.ageCurve) af = bandFactor(plan.ageCurve, m.age);
        else af = isChild(m) ? country.childFactor : bandFactor(country.ageBands, m.age);
        return { name: m.name, annual: plan.basePremium * af * siF * loadingFor(m) };
      });
      const fm = country.floaterModel;
      if (ms.length > 1 && plan.floaterDiscount && fm && fm.type === 'eldest') {
        // floater: the eldest (most expensive) member's rate, plus a share for each extra adult and child
        const top = per.reduce((a, b) => (b.annual > a.annual ? b : a));
        const extraAdults = ms.filter(m => !isChild(m)).length - (isChild(ms[per.indexOf(top)]) ? 0 : 1);
        const kids = ms.filter(isChild).length;
        const total = top.annual * (1 + fm.perExtraAdult * Math.max(0, extraAdults) + fm.perChild * kids);
        const sum = per.reduce((s, p) => s + p.annual, 0) || 1;
        per = per.map(p => ({ name: p.name, annual: total * p.annual / sum }));
        notes.push(fm.note);
      } else if (ms.length > 1 && plan.floaterDiscount) {
        per = per.map(p => ({ name: p.name, annual: p.annual * (1 - plan.floaterDiscount) }));
        notes.push('Family/floater discount of ' + Math.round(plan.floaterDiscount * 100) + '% applied');
      }
    } else if (plan.pricing === 'aca') {
      const kids = ms.filter(m => m.age < 21).sort((a, b) => b.age - a.age);
      const charged = new Set(kids.slice(0, 3));
      if (kids.length > 3) notes.push('ACA rule: only the 3 oldest children under 21 are charged');
      per = ms.map(m => {
        if (m.age < 21 && !charged.has(m)) return { name: m.name, annual: 0 };
        const af = bandFactor(country.ageBands, m.age);
        const tob = m.smoker && m.age >= 18 ? country.smokerLoading : 1;
        const pedExcl = plan.pedWaitMonths === 999 ? 1 : 1;
        return { name: m.name, annual: plan.basePremium * af * tob * pedExcl };
      });
      notes.push('Before premium tax credits; credits can lower this a lot at moderate incomes');
    } else if (plan.pricing === 'community') {
      const adults = ms.filter(m => !isChild(m));
      const kids = ms.filter(isChild);
      const mult = adults.length >= 2 ? 2 : (kids.length ? 1.7 : 1);
      const hospital = !plan.isAddOn && plan.rule !== 'au_visa';
      let lhc = 0, youth = 0;
      if (hospital && adults.length) {
        lhc = adults.reduce((s, m) => s + (!input.hasPriorCover && m.age > 30 ? Math.min(70, 2 * (m.age - 30)) : 0), 0) / adults.length;
        youth = adults.reduce((s, m) => s + (m.age >= 18 && m.age <= 29 ? Math.min(10, 2 * (30 - m.age)) : 0), 0) / adults.length;
        if (lhc) notes.push('Lifetime Health Cover loading about ' + Math.round(lhc) + '% included');
        if (youth) notes.push('Age-based discount about ' + Math.round(youth) + '% included');
      }
      const total = plan.basePremium * mult * (1 + lhc / 100) * (1 - youth / 100);
      notes.push('Community rated: health and age (beyond LHC) do not change the price; before the government rebate');
      per = ms.map(m => ({ name: m.name, annual: isChild(m) ? 0 : total / Math.max(1, adults.length) }));
    } else if (plan.pricing === 'income_pct') {
      const incKnown = input.annualIncome !== null;
      const income = incKnown ? input.annualIncome : DE.assumedIncome;
      if (!incKnown) notes.push('Income not given: assumed EUR ' + DE.assumedIncome.toLocaleString('en') + ' a year');
      const rate = input.employment === 'self_employed' ? DE.fullRate : DE.employeeRate;
      const base = Math.min(DE.ceiling, Math.max(DE.floor, income));
      const contrib = base * rate;
      notes.push(input.employment === 'self_employed' ? 'Self-employed pay the full rate (health plus long-term care)' : 'Your share only; the employer pays about the same again');
      notes.push('Dependants without own income are co-insured free');
      per = ms.map((m, i) => ({ name: m.name, annual: i === 0 ? contrib : 0 }));
      if (plan.addOnPerPerson) per = per.map((p, i) => ({ name: p.name, annual: p.annual + plan.basePremium * (isChild(ms[i]) ? 0.5 : 1) * loadingFor(ms[i]) }));
    }
    const annual = Math.round(per.reduce((s, p) => s + p.annual, 0));
    return {
      annual,
      low: Math.round(annual * ESTIMATE_LOW),
      high: Math.round(annual * ESTIMATE_HIGH),
      sumInsuredPriced: siUsed,
      perMember: per.map(p => ({ name: p.name, annual: Math.round(p.annual) })),
      notes
    };
  }

  // ---------- scoring ----------

  function featureValue(plan, key, input, cmap) {
    if (key === 'no_copay') return 1 - Math.min(40, plan.copayPct) / 40;
    if (key === 'ped_fast' && plan.pedConditions) {
      const withPed = input.members.filter(m => m.conditions.length);
      if (withPed.length && withPed.every(m => m.conditions.every(c => plan.pedConditions.includes(c)))) return 1;
    }
    return plan.features[key] !== undefined ? plan.features[key] : 0;
  }

  function scorePlan(plan, country, input, prem, cheapest, elig, cmap) {
    const lowFirst = input.priorities.includes('low_premium');
    const W = lowFirst ? { coverage: 25, needs: 20, preExisting: 15, affordability: 30, suitability: 10 } : { coverage: 30, needs: 25, preExisting: 15, affordability: 20, suitability: 10 };
    const why = [], watch = [];

    // coverage
    const diff = plan.coverageLevel - input.desiredTier;
    let cov = diff >= 0 ? 1 - 0.1 * diff : Math.max(0, 1 + 0.34 * diff);
    if (diff < 0) watch.push('Below the coverage level you asked for (' + country.tiers[plan.coverageLevel - 1] + ')');
    if (diff === 0) why.push('Matches your coverage level: ' + country.tiers[plan.coverageLevel - 1]);
    if (diff > 0) why.push('Above the coverage level you asked for');
    if (country.coverageModel === 'sum_insured' && plan.siRange && input.sumInsured > plan.siRange[1]) {
      cov = Math.max(0, cov - 0.3);
      watch.push('Maximum cover ' + plan.siRange[1].toLocaleString('en') + ' is below the ' + input.sumInsured.toLocaleString('en') + ' you want');
    }
    if (plan.isAddOn) { cov = Math.max(0, cov - 0.2); watch.push('Add-on: pair it with a base plan'); }

    // needs
    const wanted = input.priorities.filter(p => p !== 'low_premium');
    let needs;
    if (wanted.length) {
      const vals = wanted.map(k => ({ k, v: featureValue(plan, k, input, cmap) }));
      needs = vals.reduce((s, x) => s + x.v, 0) / vals.length;
      const strong = vals.filter(x => x.v >= 0.75).map(x => label(x.k));
      const weak = vals.filter(x => x.v < 0.35).map(x => label(x.k));
      if (strong.length) why.push('Strong on ' + strong.join(', '));
      if (weak.length) watch.push('Weak on ' + weak.join(', '));
    } else {
      needs = (featureValue(plan, 'high_limit', input, cmap) + featureValue(plan, 'broad_network', input, cmap) + featureValue(plan, 'wellness', input, cmap)) / 3;
    }

    // pre-existing conditions
    const withPed = input.members.filter(m => m.conditions.length);
    let ped = 1;
    if (withPed.length) {
      const wait = plan.pedWaitMonths;
      const covers = plan.pedConditions && withPed.every(m => m.conditions.every(c => plan.pedConditions.includes(c)));
      if (covers) { ped = 1; why.push('Covers the declared conditions from day one'); }
      else if (wait >= 999) { ped = plan.pedStableOption ? 0.35 : 0; watch.push(plan.pedStableOption ? 'Pre-existing conditions only if stable and bought as an option' : 'Pre-existing conditions are excluded'); }
      else {
        const effWait = plan.pedWaitBuydownMonths && input.priorities.includes('ped_fast') ? plan.pedWaitBuydownMonths : wait;
        ped = 0.5 * featureValue(plan, 'ped_fast', input, cmap) + 0.5 * (1 - Math.min(36, effWait) / 36);
        if (effWait === 0) why.push('No waiting period for pre-existing conditions');
        else watch.push(effWait + '-month waiting period for pre-existing conditions');
      }
      const maxSev = Math.max(...withPed.map(m => memberSeverity(m, cmap)));
      if (maxSev >= 3 && country.healthRating === 'full' && /underwriting|questionnaire|declaration|Moratorium/i.test(plan.underwriting) && wait < 999 && !covers) {
        ped = Math.max(0, ped - 0.35);
        watch.push('Serious condition: insurer may exclude it or decline');
      }
    }

    // affordability
    let afford;
    if (prem.annual === 0) afford = 1;
    else if (input.budget) {
      const r = prem.annual / input.budget;
      afford = r <= 1 ? 1 : Math.max(0, 1 - (r - 1) * 1.5);
      if (r <= 1) why.push('Within your budget'); else watch.push('About ' + Math.round((r - 1) * 100) + '% over your budget');
    } else afford = Math.sqrt(Math.min(1, (cheapest || prem.annual) / prem.annual));

    // fit
    let fit = 1;
    if (elig.status === 'check') { fit -= 0.4; watch.push('Eligibility must be confirmed'); }
    if (plan.isAddOn) fit -= 0.3;
    if (input.members.some(m => m.age >= 60) && plan.copayPct >= 20 && plan.kind !== 'Senior plan') watch.push(plan.copayPct + '% co-pay on claims');
    if (plan.kind === 'Senior plan' && input.members.every(m => m.age >= 60)) why.push('Designed for older entrants');
    if (plan.kind === 'Non-ACA') { fit -= 0.6; watch.push('Not ACA-compliant: limited protection'); }
    fit = Math.max(0, fit);

    const parts = {
      coverage: round1(cov * W.coverage), needs: round1(needs * W.needs), preExisting: round1(ped * W.preExisting),
      affordability: round1(afford * W.affordability), suitability: round1(fit * W.suitability)
    };
    const total = Math.round(parts.coverage + parts.needs + parts.preExisting + parts.affordability + parts.suitability);
    return { total, parts, weights: W, why, watch };
  }

  let FEATURE_LABELS = {};
  function label(k) { return k === 'no_copay' ? 'no co-pay' : (FEATURE_LABELS[k] || k).toLowerCase(); }
  function round1(x) { return Math.round(x * 10) / 10; }

  // ---------- main ----------

  function evaluate(data, rawInput, opts) {
    opts = opts || {};
    const country = data.countries.find(c => c.code === rawInput.country);
    if (!country) throw new Error('Unknown country code: ' + rawInput.country);
    FEATURE_LABELS = Object.assign({}, data.featureKeys || {});
    const input = normaliseInput(rawInput, country);
    if (!input.members.length) throw new Error('Add at least one person to insure');
    const cmap = conditionMap(data);
    const hh = householdTypes(input.members);

    const plans = data.plans.filter(p => p.country === country.code);
    const evaluated = plans.map(p => {
      const elig = eligibility(p, country, input, hh);
      const prem = premium(p, country, input, cmap);
      return { plan: p, elig, prem };
    });
    const rankable = evaluated.filter(e => e.elig.status !== 'ineligible' && !e.plan.baseline);
    const paid = rankable.filter(e => e.prem.annual > 0).map(e => e.prem.annual);
    const cheapest = paid.length ? Math.min(...paid) : 0;

    const options = rankable.map(e => {
      const s = scorePlan(e.plan, country, input, e.prem, cheapest, e.elig, cmap);
      return summarise(e, s, country);
    }).sort((a, b) => b.score - a.score || (a.eligibility === 'eligible' ? 0 : 1) - (b.eligibility === 'eligible' ? 0 : 1) || a.premium.annual - b.premium.annual);

    labelOptions(options);

    const baselines = evaluated.filter(e => e.plan.baseline && e.elig.status !== 'ineligible').map(e => ({ id: e.plan.id, name: e.plan.name, pros: e.plan.pros, cons: e.plan.cons }));
    const ineligible = evaluated.filter(e => e.elig.status === 'ineligible').map(e => ({ id: e.plan.id, name: e.plan.name, kind: e.plan.kind, reasons: e.elig.reasons }));

    const result = {
      tool: 'FindPolicy', version: VERSION, dataReviewed: data.lastReviewed || country.lastReviewed || '2026-12',
      country: { code: country.code, name: country.name, currency: country.currency, locale: country.locale, regulator: country.regulator, publicSystem: country.publicSystem, keyRules: country.keyRules, waiting: country.waiting, sources: country.sources, tiers: country.tiers, coverageModel: country.coverageModel },
      input,
      household: { types: hh, description: describeHousehold(input.members), size: input.members.length },
      underwriting: {
        members: input.members.map(m => assessMember(m, country, input, cmap)),
        checklist: sellerChecklist(data, country, input)
      },
      options,
      addOns: options.filter(o => o.isAddOn),
      baselines,
      ineligible,
      strategy: null,
      summary: []
    };

    if (!opts.noSplit) result.strategy = splitStrategy(data, rawInput, input, options);
    result.summary = summaryLines(result, country);
    return result;
  }

  function summarise(e, s, country) {
    const p = e.plan;
    return {
      id: p.id, name: p.name, kind: p.kind, isAddOn: !!p.isAddOn, eligibility: e.elig.status, eligibilityNotes: e.elig.reasons,
      coverageLevel: p.coverageLevel, coverageLabel: country.tiers[p.coverageLevel - 1], siRange: p.siRange || null,
      copayPct: p.copayPct, pedWaitMonths: p.pedWaitMonths >= 999 ? null : p.pedWaitMonths, pedExcluded: p.pedWaitMonths >= 999,
      underwriting: p.underwriting, features: p.features,
      premium: e.prem, score: s.total, scoreParts: s.parts, weights: s.weights,
      why: s.why, watch: s.watch, pros: p.pros, cons: p.cons, labels: []
    };
  }

  function labelOptions(options) {
    const base = options.filter(o => !o.isAddOn);
    if (!base.length) return;
    const firm = base.find(o => o.eligibility === 'eligible');
    if (firm && firm !== base[0] && firm.score >= base[0].score - 5) { base.splice(base.indexOf(firm), 1); base.unshift(firm); options.splice(options.indexOf(firm), 1); options.unshift(firm); }
    base[0].labels.push('Best match');
    const top = base.slice(0, Math.min(5, base.length));
    const comp = top.slice().sort((a, b) => b.coverageLevel - a.coverageLevel || b.score - a.score)[0];
    if (comp && comp.coverageLevel > base[0].coverageLevel) comp.labels.push('Most comprehensive');
    const decent = base.filter(o => o.score >= 50 && o.premium.annual > 0);
    if (decent.length) {
      const low = decent.slice().sort((a, b) => a.premium.annual - b.premium.annual)[0];
      if (low !== base[0]) low.labels.push('Lowest cost');
      const val = decent.slice().sort((a, b) => (b.score / b.premium.annual) - (a.score / a.premium.annual))[0];
      if (val !== base[0] && val !== low) val.labels.push('Best value');
    }
    base.filter(o => o.premium.annual === 0 && o.eligibility === 'eligible').forEach(o => o.labels.push('Free public option'));
  }

  function splitStrategy(data, rawInput, input, options) {
    const ms = rawInput.members || [];
    const older = ms.filter(m => Number(m.age) >= 60 || relationOf(m) === 'parent' && Number(m.age) >= 55);
    const younger = ms.filter(m => !older.includes(m));
    if (!older.length || !younger.length) return null;
    const sub = members => evaluate(data, Object.assign({}, rawInput, { members, budget: null }), { noSplit: true });
    const a = sub(younger), b = sub(older);
    const pick = r => r.options.find(o => !o.isAddOn) || null;
    const pa = pick(a), pb = pick(b), pc = options.find(o => !o.isAddOn) || null;
    const splitTotal = (pa ? pa.premium.annual : 0) + (pb ? pb.premium.annual : 0);
    const splitScore = pa && pb ? Math.round((pa.score * younger.length + pb.score * older.length) / ms.length) : null;
    let verdict, prefer = 'combined';
    if (!pc && pa && pb) { verdict = 'No single plan covers everyone: buy separate policies.'; prefer = 'split'; }
    else if (pa && pb && pc) {
      if (splitTotal < pc.premium.annual * 0.97 || (splitScore !== null && splitScore > pc.score + 3)) prefer = 'split';
      if (prefer === 'split') verdict = 'Separate policies are better: ' + (splitTotal < pc.premium.annual ? 'cheaper in total' : 'better fit') + ', and the older members\' claims will not use up the family\'s cover.';
      else verdict = 'One combined policy is reasonable here; separate policies do not save money.';
    } else verdict = 'Check the options for each group below.';
    return {
      verdict, prefer,
      combined: pc ? { plan: pc.name, id: pc.id, annual: pc.premium.annual, score: pc.score } : null,
      split: [
        { group: a.household.description, members: younger.map(m => m.name || relationOf(m)), plan: pa ? pa.name : null, id: pa ? pa.id : null, annual: pa ? pa.premium.annual : null, score: pa ? pa.score : null },
        { group: b.household.description, members: older.map(m => m.name || relationOf(m)), plan: pb ? pb.name : null, id: pb ? pb.id : null, annual: pb ? pb.premium.annual : null, score: pb ? pb.score : null }
      ],
      splitTotal, splitScore,
      groups: [a, b].map(r => ({ description: r.household.description, options: r.options.slice(0, 4) }))
    };
  }

  function money(n, c) {
    try { return new Intl.NumberFormat(c.locale, { style: 'currency', currency: c.currency, maximumFractionDigits: 0 }).format(n); }
    catch (e) { return c.currency + ' ' + Math.round(n).toLocaleString('en'); }
  }

  function summaryLines(r, country) {
    const out = [];
    const best = r.options.find(o => !o.isAddOn);
    const st = r.strategy;
    if (st && st.prefer === 'split' && st.split.every(g => g.plan)) {
      out.push('Recommended for ' + r.household.description + ' in ' + country.name + ': separate policies, ' + st.split.map(g => g.plan + ' for ' + g.group + ' (about ' + money(g.annual, country) + ' a year)').join(', and ') +
        '. Total about ' + money(st.splitTotal, country) + (st.combined ? ' against ' + money(st.combined.annual, country) + ' for one combined policy.' : '.'));
    } else if (best) {
      out.push('Best match for ' + r.household.description + ' in ' + country.name + ': ' + best.name + ' (score ' + best.score + '/100), about ' +
        (best.premium.annual ? money(best.premium.low, country) + ' to ' + money(best.premium.high, country) + ' a year' : 'no premium') + '.');
    } else out.push('No plan in the catalogue fits this household; see the ineligible list for reasons.');
    const levels = r.underwriting.members.map(m => m.outcomeLevel);
    if (levels.includes('referral')) out.push('At least one member is likely to be referred to an underwriter: apply with full disclosure and medical records ready.');
    else if (levels.includes('loading')) out.push('Expect loadings, exclusions or tests for at least one member.');
    else out.push('Underwriting looks straightforward for everyone declared.');
    const tests = r.underwriting.members.filter(m => m.medicalTestsLikely).map(m => m.name);
    if (tests.length) out.push('Pre-policy medical tests likely for: ' + tests.join(', ') + '.');
    if (st && st.prefer !== 'split') out.push(st.verdict);
    else if (st) out.push(st.verdict.replace(/^Separate policies are better: /, 'Why separate: '));
    return out;
  }

  return { VERSION, evaluate, money, householdTypes, _internal: { premium, eligibility, scorePlan, normaliseInput, assessMember } };
});
