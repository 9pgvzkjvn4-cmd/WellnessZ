#!/usr/bin/env node
// FindPolicy command line.
//
//   node cli/findpolicy.js --scenario scenarios/in-family-with-parents.json
//   node cli/findpolicy.js --country IN --member self:34 --member spouse:31 --member child:4 \
//        --member parent:63:diabetes+hypertension --si 1500000 --tier 3 --budget 90000 --priority maternity
//   node cli/findpolicy.js --interactive
//   node cli/findpolicy.js --all --out reports          (every scenario, every format)
//   node cli/findpolicy.js --list                       (countries, conditions, priorities)
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const FP = require('../src/engine.js');
const R = require('../src/report.js');
const { loadData } = require('../src/load-data.js');

const ROOT = path.join(__dirname, '..');
const data = loadData();

function parseArgs(argv) {
  const a = { member: [], priority: [], format: 'text' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    switch (k) {
      case '--scenario': a.scenario = v(); break;
      case '--country': a.country = v().toUpperCase(); break;
      case '--member': a.member.push(v()); break;
      case '--si': case '--sum-insured': a.si = Number(v()); break;
      case '--tier': a.tier = Number(v()); break;
      case '--budget': a.budget = Number(v()); break;
      case '--income': a.income = Number(v()); break;
      case '--residency': a.residency = v(); break;
      case '--employment': a.employment = v(); break;
      case '--prior-cover': a.prior = true; break;
      case '--new-resident': a.newResident = true; break;
      case '--priority': a.priority.push(...v().split(',')); break;
      case '--format': a.format = v(); break;
      case '--out': a.out = v(); break;
      case '--all': a.all = true; break;
      case '--list': a.list = true; break;
      case '--interactive': case '-i': a.interactive = true; break;
      case '--help': case '-h': a.help = true; break;
      default: console.error('Unknown option ' + k); process.exit(2);
    }
  }
  return a;
}

// member spec: relation:age[:cond1+cond2][:smoker][:bmi=31][:name=Asha]
function parseMember(spec) {
  const [relation, age, ...rest] = spec.split(':');
  const m = { relation, age: Number(age), conditions: [] };
  rest.forEach(p => {
    if (p === 'smoker') m.smoker = true;
    else if (p.startsWith('bmi=')) m.bmi = Number(p.slice(4));
    else if (p.startsWith('name=')) m.name = p.slice(5);
    else if (p) m.conditions.push(...p.split('+'));
  });
  return m;
}

function inputFromArgs(a) {
  if (a.scenario) return JSON.parse(fs.readFileSync(a.scenario, 'utf8'));
  return {
    country: a.country, members: a.member.map(parseMember), sumInsured: a.si, desiredTier: a.tier, budget: a.budget,
    annualIncome: a.income, residency: a.residency, employment: a.employment, hasPriorCover: a.prior, newResident: a.newResident, priorities: a.priority
  };
}

function emit(result, title, format, outDir, base) {
  const out = {
    text: () => R.text(result),
    md: () => R.markdown(result, title),
    csv: () => R.csv(result),
    json: () => JSON.stringify(result, null, 2) + '\n'
  };
  if (!outDir) { process.stdout.write((out[format] || out.text)()); return; }
  fs.mkdirSync(outDir, { recursive: true });
  const formats = format === 'all' ? ['md', 'csv', 'json', 'text'] : [format];
  formats.forEach(f => fs.writeFileSync(path.join(outDir, base + '.' + (f === 'text' ? 'txt' : f)), out[f]()));
}

function list() {
  console.log('Countries:');
  data.countries.forEach(c => console.log('  ' + c.code + '  ' + c.name + ' (' + c.currency + ', ' + (c.coverageModel === 'sum_insured' ? 'sum insured: ' + c.siOptions.join(', ') : 'coverage tiers') + ')'));
  console.log('\nCoverage tiers (--tier 1..4) differ by country, e.g. India: ' + data.countries[0].tiers.join(' / '));
  console.log('\nConditions: ' + data.conditions.map(c => c.id).join(', '));
  console.log('Priorities: ' + Object.keys(data.featureKeys).concat(['no_copay', 'low_premium']).join(', '));
  console.log('Residency: citizen, permanent_resident, work_visa, visitor');
  console.log('Employment (Germany): employee, self_employed, civil_servant, retired, student, not_working');
}

async function interactive() {
  // queue lines so piped answers (echo ... | findpolicy -i) work as well as typed ones
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const queue = [], waiting = [];
  let closed = false;
  rl.on('line', l => (waiting.length ? waiting.shift()(l.trim()) : queue.push(l.trim())));
  rl.on('close', () => { closed = true; while (waiting.length) waiting.shift()(''); });
  const ask = q => { process.stdout.write(q); if (queue.length) { const a = queue.shift(); process.stdout.write(a + '\n'); return Promise.resolve(a); } return closed ? Promise.resolve('') : new Promise(res => waiting.push(res)); };
  console.log('FindPolicy: answer a few questions (press Enter for the default).\n');
  data.countries.forEach(c => console.log('  ' + c.code + '  ' + c.name));
  const code = ((await ask('\nCountry of residence [IN]: ')) || 'IN').toUpperCase();
  const c = data.countries.find(x => x.code === code);
  if (!c) { console.error('Unknown country'); process.exit(2); }
  const residency = (await ask('Residency (citizen, permanent_resident, work_visa, visitor) [citizen]: ')) || 'citizen';
  const members = [];
  console.log('\nWho do you want to insure? Enter one person per line as relation age [conditions], e.g. "self 34", "parent 63 diabetes+hypertension". Blank line to finish.');
  console.log('Relations: self, spouse, child, parent. Conditions: ' + data.conditions.map(x => x.id).join(', '));
  for (;;) {
    const line = await ask('  person: ');
    if (!line) break;
    const [rel, age, conds] = line.split(/\s+/);
    members.push({ relation: rel, age: Number(age), conditions: conds ? conds.split('+') : [], smoker: /smoker/.test(line) });
  }
  if (!members.length) members.push({ relation: 'self', age: 35 });
  c.tiers.forEach((t, i) => console.log('  ' + (i + 1) + '. ' + t));
  const tier = Number(await ask('Coverage level 1-4 [2]: ')) || 2;
  let si = null;
  if (c.coverageModel === 'sum_insured') si = Number(await ask('Sum insured in ' + c.currency + ' (options ' + c.siOptions.join(', ') + ') [' + c.defaultSI + ']: ')) || c.defaultSI;
  const budget = Number(await ask('Budget a year in ' + c.currency + ' (blank for none): ')) || null;
  const income = Number(await ask('Annual income in ' + c.currency + ' (optional, used for subsidies and eligibility): ')) || null;
  console.log('Priorities: ' + Object.keys(data.featureKeys).concat(['no_copay', 'low_premium']).join(', '));
  const pr = (await ask('Priorities, comma-separated (blank for none): ')).split(',').map(s => s.trim()).filter(Boolean);
  rl.close();
  return { country: code, residency, members, desiredTier: tier, sumInsured: si, budget, annualIncome: income, priorities: pr };
}

function help() {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 10).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
  console.log('Options: --format text|md|csv|json|all  --out DIR  --residency  --employment  --income  --prior-cover  --new-resident  --priority a,b');
}

(async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) return help();
  if (a.list) return list();
  if (a.all) {
    const dir = path.join(ROOT, 'scenarios');
    const out = a.out || path.join(ROOT, 'reports');
    const index = [];
    fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().forEach(f => {
      const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const r = FP.evaluate(data, s);
      const base = f.replace(/\.json$/, '');
      emit(r, s.title, 'all', out, base);
      index.push({ file: base, title: s.title, country: r.country.name, summary: r.summary[0] });
    });
    fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 2) + '\n');
    console.log('Wrote ' + index.length + ' scenario reports to ' + path.relative(process.cwd(), out));
    return;
  }
  const input = a.interactive ? await interactive() : inputFromArgs(a);
  if (!input.country) { help(); process.exit(2); }
  const r = FP.evaluate(data, input);
  emit(r, input.title, a.format, a.out, 'findpolicy-' + input.country.toLowerCase());
  if (a.out) console.log('Wrote report to ' + a.out);
})().catch(e => { console.error('Error: ' + e.message); process.exit(1); });
