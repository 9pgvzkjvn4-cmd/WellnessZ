#!/usr/bin/env node
// Builds web/FindPolicy.html: one self-contained file with the data, engine and report code inlined.
'use strict';
const fs = require('fs');
const path = require('path');
const { loadData } = require('../src/load-data.js');

const ROOT = path.join(__dirname, '..');
const data = loadData();
data.scenarios = fs.readdirSync(path.join(ROOT, 'scenarios')).filter(f => f.endsWith('.json')).sort()
  .map(f => JSON.parse(fs.readFileSync(path.join(ROOT, 'scenarios', f), 'utf8')));

// keep "</script>" and similar out of inline blocks
const safe = s => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const tpl = fs.readFileSync(path.join(ROOT, 'web', 'template.html'), 'utf8');
const html = tpl
  .replace('/*DATA*/', () => JSON.stringify(data).replace(/</g, '\\u003c'))
  .replace('/*ENGINE*/', () => safe(fs.readFileSync(path.join(ROOT, 'src', 'engine.js'), 'utf8')))
  .replace('/*REPORT*/', () => safe(fs.readFileSync(path.join(ROOT, 'src', 'report.js'), 'utf8')));
const out = path.join(ROOT, 'web', 'FindPolicy.html');
fs.writeFileSync(out, html);
console.log('Built ' + path.relative(process.cwd(), out) + ' (' + Math.round(html.length / 1024) + ' KB)');
