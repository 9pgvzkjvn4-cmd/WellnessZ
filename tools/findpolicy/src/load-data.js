// Loads /data/*.json into the single object the engine expects (Node only).
'use strict';
const fs = require('fs');
const path = require('path');

function loadData(dir) {
  dir = dir || path.join(__dirname, '..', 'data');
  const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const c = read('countries.json'), p = read('plans.json'), f = read('factors.json'), k = read('conditions.json');
  return { lastReviewed: c.lastReviewed, countries: c.countries, plans: p.plans, featureKeys: p.featureKeys, factors: f.factors, conditions: k.conditions };
}
module.exports = { loadData };
