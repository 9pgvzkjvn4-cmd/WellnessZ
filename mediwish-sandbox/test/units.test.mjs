// Pure units: FSRS flashcard scheduling and the AI pipeline's schema and citation guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers.mjs';
import { review, retrievability, intervalDays } from '../server/fsrs.js';
import { validate, checkDraft, classifyPubTypes, templateDraft, toTopic, costUsd, buildUserPrompt } from '../server/pipeline.js';

test('FSRS: better grades give longer intervals; a lapse resets', () => {
  const t0 = new Date('2026-01-01T09:00:00Z');
  const fresh = { state: 'new' };
  const due = (c) => (Date.parse(c.due_at) - Date.parse(c.last_review)) / 864e5;
  const again = review(fresh, 1, t0); const hard = review(fresh, 2, t0); const good = review(fresh, 3, t0); const easy = review(fresh, 4, t0);
  assert.ok(due(again) < due(hard) && due(hard) < due(good) && due(good) < due(easy));
  const later = new Date(Date.parse(good.due_at));
  const good2 = review(good, 3, later);
  assert.ok(due(good2) > due(good), 'second success grows the interval');
  const lapse = review(good2, 1, new Date(Date.parse(good2.due_at)));
  assert.equal(lapse.state, 'relearning');
  assert.equal(lapse.lapses, 1);
  assert.ok(Math.abs(retrievability(intervalDays(good.stability), good.stability) - 0.9) < 0.02, 'interval targets 90% recall');
  assert.throws(() => review(fresh, 5, t0));
});

const evidence = [
  { id: 'pmid-1', type: 'systematic_review', tier: 'A', citation: 'A review', verified_title: 'A review' },
  { id: 'pmid-2', type: 'rct', tier: 'B', citation: 'A trial', verified_title: 'A trial' },
];

test('pipeline: template draft is schema-valid', () => {
  const draft = templateDraft({ name: 'Fenugreek', scientific: 'Trigonella foenum-graecum', traditions: ['ayurveda', 'modern'], evidence });
  assert.deepEqual(validate(draft), []);
  assert.equal(draft.claims.length, 2);
});

test('pipeline: schema errors are reported', () => {
  const errs = validate({ canonical_name: 1, extra: true });
  assert.ok(errs.some((e) => e.includes('canonical_name')));
  assert.ok(errs.some((e) => e.includes('extra: not allowed')));
  assert.ok(errs.some((e) => e.includes('claims: required')));
});

test('pipeline: invented citations are removed and cure/dose language is flagged', () => {
  const draft = templateDraft({ name: 'X', traditions: ['modern'], evidence });
  draft.claims[0].source_ids = ['pmid-1', 'pmid-999999'];
  draft.claims[1].source_ids = ['made-up'];
  draft.en.summary_full = 'This herb cures colds. Take 500 mg twice a day.';
  const { errors, warnings } = checkDraft(draft, new Set(evidence.map((e) => e.id)));
  assert.deepEqual(errors, []);
  assert.deepEqual(draft.claims[0].source_ids, ['pmid-1']);
  assert.deepEqual(draft.claims[1].source_ids, []);
  assert.ok(warnings.some((w) => w.includes('pmid-999999')));
  assert.ok(warnings.some((w) => w.includes('stay in draft')));
  assert.ok(warnings.some((w) => w.startsWith('cure language')));
  assert.ok(warnings.some((w) => w.startsWith('dose')));
});

test('pipeline: draft converts to the content format with safety edges', () => {
  const draft = templateDraft({ name: 'X', traditions: ['modern'], evidence });
  draft.claims[0].badge = 'safety_alert'; draft.claims[0].condition = 'warfarin';
  const t = toTopic(draft, { slug: 'x', kind: 'herb', traditions: ['modern'] });
  assert.equal(t.status, 'draft');
  assert.equal(t.claims[0].id, 'x-ai1');
  assert.deepEqual(t.edges, [{ to: 'warfarin', relation: 'interacts_with', claim: 'x-ai1' }]);
});

test('pipeline: PubMed publication types map to register type and tier', () => {
  assert.deepEqual(classifyPubTypes(['Journal Article', 'Meta-Analysis']), { type: 'systematic_review', tier: 'A' });
  assert.deepEqual(classifyPubTypes(['Randomized Controlled Trial']), { type: 'rct', tier: 'B' });
  assert.equal(classifyPubTypes(['Review']), null);
  assert.equal(classifyPubTypes(['Editorial']), null);
});

test('pipeline: prompt lists only the given evidence and costs are computed', () => {
  const p = buildUserPrompt({ name: 'X', scientific: '', kind: 'herb', traditions: ['modern'], evidence, trials: [] });
  assert.ok(p.includes('id="pmid-1"') && p.includes('id="pmid-2"'));
  assert.equal(costUsd('claude-opus-5-5', 1e6, 1e6), 24);
  assert.equal(costUsd('unknown-model', 1, 1), null);
});
