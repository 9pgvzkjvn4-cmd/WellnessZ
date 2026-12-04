// Tenancy, search, compare, review workflow, database hard rules, reset and analytics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, db } from './helpers.mjs';
import { saveDraft, toTopic, registerEvidence } from '../server/pipeline.js';

const d = db.getDb();

test('workspaces are isolated: private paths and sessions do not cross clients', async () => {
  const acme = await client('acme').persona('student');
  const show = await client('mediwish').persona('student');
  const acmePaths = (await acme.get('/paths')).data.map((p) => p.slug);
  const showPaths = (await show.get('/paths')).data.map((p) => p.slug);
  assert.ok(acmePaths.includes('acme-herb-drug-interactions'), 'acme sees its private path');
  assert.ok(!showPaths.includes('acme-herb-drug-interactions'), 'other workspace does not');
  assert.equal((await show.get('/paths/acme-herb-drug-interactions')).status, 404);

  // An admin adds a private path; it appears only in that workspace.
  const admin = await client('acme').admin('acme-admin');
  const created = await admin.post('/admin/paths', { title: 'Our onboarding', lessons: [{ title: 'Welcome', body: 'How we use MediWish with our staff.' }] });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  assert.ok((await acme.get('/paths')).data.some((p) => p.slug === created.data.slug));
  assert.ok(!(await show.get('/paths')).data.some((p) => p.slug === created.data.slug));

  // A session cookie from one workspace is not valid in another.
  const stolen = client('mediwish');
  stolen.cookie = admin.cookie;
  assert.equal((await stolen.get('/admin/analytics')).status >= 400, true);
  assert.equal((await stolen.get('/home')).status >= 400, true);
});

test('admin text is checked for cure language and doses', async () => {
  const admin = await client('acme').admin('acme-admin');
  const r = await admin.post('/admin/paths', { title: 'Bad path', lessons: [{ title: 'x', body: 'This tea cures anxiety.' }] });
  assert.equal(r.status, 422);
  const r2 = await admin.post('/admin/paths', { title: 'Bad path', lessons: [{ title: 'x', body: 'Take 500 mg twice a day.' }] });
  assert.equal(r2.status, 422);
});

test('multilingual search finds turmeric by any of its names', async () => {
  const c = await client('mediwish').persona('student');
  for (const q of ['turmeric', 'Curcuma longa', 'haridra', 'हरिद्रा', 'jiang huang', '姜黄', 'haldi', 'tumeric']) {
    const r = await c.get(`/search?q=${encodeURIComponent(q)}`);
    assert.equal(r.data.results[0]?.slug, 'turmeric', `query "${q}" -> ${r.data.results[0]?.slug}`);
  }
  for (const [q, slug] of [['ashwagandha', 'ashwagandha'], ['Withania somnifera', 'ashwagandha'], ['अश्वगंधा', 'ashwagandha'], ['ginger', 'ginger'], ['valerian', 'valerian']]) {
    const r = await c.get(`/search?q=${encodeURIComponent(q)}`);
    assert.equal(r.data.results[0]?.slug, slug, `query "${q}"`);
  }
});

test('topic pages put safety first and never mix the two ratings', async () => {
  const c = await client('mediwish').persona('student');
  const t = (await c.get('/topics/turmeric')).data;
  assert.ok(t.safety?.length > 0, 'turmeric has safety alerts');
  for (const cl of [...t.safety, ...(t.claims || [])]) {
    assert.ok(cl.badge, 'every claim has an evidence badge');
    assert.ok(cl.tier, 'and a separate authenticity tier');
  }
});

test('compare puts safety alerts first, then sorts by strength of evidence', async () => {
  const c = await client('mediwish').persona('student');
  const r = (await c.get('/compare?condition=insomnia')).data;
  const RANK = { safety_alert: 0, strong: 1, moderate: 2, limited: 3, traditional_use: 4, not_supported: 5 };
  const ranks = r.rows.map((x) => RANK[x.badge]);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  const by = Object.fromEntries(r.rows.map((x) => [x.approach, x.badge]));
  assert.equal(Object.entries(by).find(([k]) => /CBT-I|cognitive behavioural/i.test(k))?.[1], 'strong');
  assert.equal(Object.entries(by).find(([k]) => /homeopath/i.test(k))?.[1], 'not_supported');
});

test('database hard rules: no source, no reviewer, no silent edits', () => {
  const topic = d.prepare("SELECT id FROM topics WHERE slug='turmeric' AND workspace_id IS NULL").get();
  const ins = d.prepare(`INSERT INTO claims(id, topic_id, ord, tradition, claim_type, statement, evidence_badge, status) VALUES(?,?,99,'modern','clinical_effect','{"en":"x"}',?, ?)`);
  assert.throws(() => ins.run('t-rule1a', topic.id, 'limited', 'published'), /HARD_RULE_1/);
  ins.run('t-rule1b', topic.id, 'limited', 'draft');
  assert.throws(() => d.prepare("UPDATE claims SET status='published' WHERE id='t-rule1b'").run(), /HARD_RULE_1/);

  ins.run('t-rule3', topic.id, 'strong', 'draft');
  d.prepare("INSERT INTO claim_sources(claim_id, source_id) VALUES('t-rule3', (SELECT id FROM sources WHERE tier='A' LIMIT 1))").run();
  assert.throws(() => d.prepare("UPDATE claims SET status='published' WHERE id='t-rule3'").run(), /HARD_RULE_3/);

  const pub = d.prepare("SELECT id FROM claims WHERE status='published' LIMIT 1").get();
  assert.throws(() => d.prepare("UPDATE claims SET evidence_badge='strong' WHERE id=?").run(pub.id), /PUBLISHED_FROZEN/);
  d.prepare("DELETE FROM claim_sources WHERE claim_id LIKE 't-rule%'").run();
  d.prepare("DELETE FROM claims WHERE id LIKE 't-rule%'").run();
});

test('an AI draft cannot be published until reviewers sign off', async () => {
  const evidence = registerEvidence(['turmeric']).filter((s) => s.tier === 'A' && s.type === 'systematic_review');
  assert.ok(evidence.length, 'register has turmeric reviews');
  const draft = {
    canonical_name: 'Test herb', scientific_name: '', en: { title: 'Test herb', tagline: 't', summary_short: 'A test draft.', summary_full: '' },
    hi: { title: '', tagline: '', summary_short: '' }, names: [], practice_notes_en: '',
    claims: [{ claim_type: 'clinical_effect', tradition: 'modern', condition: '', statement_en: 'Trials found a small benefit.', statement_hi: '', badge: 'strong', rationale: 'test', source_ids: [evidence[0].id] }],
  };
  const topic = toTopic(draft, { slug: 'test-ai-herb', kind: 'herb', traditions: ['modern'] });
  saveDraft({ topic, evidence, model: 'test-model', hash: 'abc' });
  const row = d.prepare("SELECT status, origin, model_id FROM topics WHERE slug='test-ai-herb'").get();
  assert.deepEqual({ ...row }, { status: 'draft', origin: 'ai_draft', model_id: 'test-model' });

  const editor = await client('mediwish').staff('editor');
  assert.equal((await editor.post('/studio/topics/test-ai-herb/submit')).status, 200);
  const blocked = await editor.post('/studio/topics/test-ai-herb/publish');
  assert.ok(blocked.status >= 400, 'publish is blocked');
  assert.match(JSON.stringify(blocked.data), /rule3_approval/);

  const reviewer = await client('mediwish').staff('evidence_reviewer');
  const r = await reviewer.post('/studio/reviews', { object_type: 'claim', object_id: 'test-ai-herb-ai1', decision: 'approve', notes: 'ok' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const checks = (await editor.get('/studio/topics/test-ai-herb/checks')).data;
  assert.ok(!checks.problems.some((p) => p.rule === 'rule3_approval'), 'approval recorded');
});

test('workspace reset clears learner data but keeps analytics', async () => {
  const learner = await client('harbor').persona('student');
  await learner.get('/search?q=ginger');
  await learner.get('/search?q=turmeric');
  await learner.post('/library', { type: 'topic', ref: 'ginger' });
  const admin = await client('harbor').admin('harbor-admin');
  const before = (await admin.get('/admin/analytics')).data;
  assert.ok(before.searches >= 2);
  assert.equal((await admin.post('/admin/reset')).status, 200);
  const admin2 = await client('harbor').admin('harbor-admin');
  const after = (await admin2.get('/admin/analytics')).data;
  assert.ok(after.searches >= before.searches, 'analytics survive a reset');
  const library = d.prepare("SELECT count(*) n FROM library_items WHERE workspace_id=(SELECT id FROM workspaces WHERE slug='harbor')").get();
  assert.equal(library.n, 0, 'learner library cleared');
});
