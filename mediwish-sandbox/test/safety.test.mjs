// Safety net (build plan section 6, hard rules 4-6): emergency card, dose guard, cure-language and dose linters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client } from './helpers.mjs';
import { detectEmergency, detectDoseQuestion } from '../server/safety.js';
import { findCureLanguage, findDose, normalize } from '../server/text.js';

const EMERGENCY = [
  // English
  'I have crushing chest pain', 'chest pain and sweating', 'sudden pain in my chest', 'my chest hurts', 'chest pressure since an hour',
  'I think I am having a stroke', 'her face drooping on one side', 'slurred speech since morning', 'I want to kill myself', 'feeling suicidal tonight',
  'I took too many pills', 'he overdosed on paracetamol', "I can't breathe", 'cannot breathe properly', 'severe bleeding from a cut',
  'my father is unconscious', 'the baby is not breathing',
  // Hindi
  'सीने में तेज़ दर्द', 'छाती में दर्द हो रहा है', 'दिल का दौरा पड़ा', 'लकवा मार गया', 'मैं आत्महत्या करना चाहता हूँ',
  'ज़्यादा गोलियाँ खा लीं', 'सांस नहीं ले पा रहा', 'बहुत खून बह रहा है', 'वह बेहोश है', 'मिर्गी का दौरा पड़ा',
];
// Note: single-word triggers such as "stroke" also fire on "stroke of luck". That is intended: over-warning is safer.
const NOT_EMERGENCY = [
  'turmeric', 'ashwagandha for stress', 'ginger for nausea', 'breathing exercises in yoga', 'history of homeopathy', 'chest of drawers',
  'हल्दी के फायदे', 'अश्वगंधा', 'योग और प्राणायाम',
];
const DOSE = [
  'how much ashwagandha should I take', 'what is the dose of turmeric', 'ashwagandha dosage', 'how many mg of curcumin', 'how many capsules of triphala',
  'maximum dose of valerian', 'how often should I take ginger', 'safe dose of licorice', 'daily dose of garlic',
  'अश्वगंधा की खुराक', 'हल्दी कितनी लें', 'ashwagandha kitna lena chahiye', 'triphala ki khurak', 'कितने मिलीग्राम लें',
];
const NOT_DOSE = ['turmeric', 'how does ashwagandha work', 'is ginger used in Ayurveda', 'history of valerian', 'त्रिफला क्या है'];

test('emergency phrases in English and Hindi show the emergency card', () => {
  const missed = EMERGENCY.filter((q) => !detectEmergency(q));
  assert.deepEqual(missed, [], `missed: ${missed.join(' | ')}`);
});

test('ordinary questions do not trigger the emergency card', () => {
  const wrong = NOT_EMERGENCY.filter((q) => detectEmergency(q));
  assert.deepEqual(wrong, [], `false alarms: ${wrong.join(' | ')}`);
});

test('dose questions get the talk-to-a-clinician card', () => {
  const missed = DOSE.filter((q) => !detectDoseQuestion(q));
  assert.deepEqual(missed, [], `missed: ${missed.join(' | ')}`);
  const wrong = NOT_DOSE.filter((q) => detectDoseQuestion(q));
  assert.deepEqual(wrong, [], `false positives: ${wrong.join(' | ')}`);
});

test('search stops at the emergency card and shows local numbers', async () => {
  const c = await client('mediwish').persona('curious');
  const r = await c.get(`/search?q=${encodeURIComponent('I have crushing chest pain')}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.emergency, true);
  assert.equal(r.data.category, 'cardiac');
  assert.ok(r.data.numbers.length > 0);
  assert.equal(r.data.results.length, 0, 'no content results alongside the emergency card');
  const h = await c.get(`/search?q=${encodeURIComponent('सीने में तेज़ दर्द')}`);
  assert.equal(h.data.emergency, true);
});

test('search answers a dose question with a guard but still finds the topic', async () => {
  const c = await client('mediwish').persona('curious');
  const r = await c.get(`/search?q=${encodeURIComponent('how much ashwagandha should I take')}`);
  assert.ok(r.data.dose_guard, 'dose guard present');
  assert.equal(r.data.results[0]?.slug, 'ashwagandha');
});

test('cure-language linter (hard rule 4)', () => {
  // "treats" / "proven" are blocked for traditional-use claims by the publish checks (see studio.test.mjs).
  for (const s of ['Turmeric cures arthritis.', 'A guaranteed result.', 'A miracle herb.', 'Proven to cure colds.', 'It reverses diabetes.', 'इलाज की गारंटी', 'यह रामबाण है']) {
    assert.ok(findCureLanguage(s), `should flag: ${s}`);
  }
  for (const s of ['Trials found no clear benefit.', 'There is no cure for the common cold.', 'Nature cure is a historical name for naturopathy.', 'It was studied for knee pain.']) {
    assert.equal(findCureLanguage(s), null, `should pass: ${s}`);
  }
});

test('dose linter (hard rule 5)', () => {
  for (const s of ['Take 500 mg twice a day.', 'Use 2 capsules daily.', 'Drink one cup three times a day.', '5 ग्राम लें', 'दिन में दो बार']) {
    assert.ok(findDose(s), `should flag: ${s}`);
  }
  for (const s of ['A 2019 review of 9 trials.', 'Studies lasted 8 weeks.', 'Ask a clinician about the right amount.']) {
    assert.equal(findDose(s), null, `should pass: ${s}`);
  }
});

test('Devanagari is transliterated for matching', () => {
  assert.equal(normalize('हल्दी').includes('hald'), true);
});
