// FSRS v4.5 spaced repetition (the algorithm behind ts-fsrs), implemented without dependencies.
// Grades: 1 = again, 2 = hard, 3 = good, 4 = easy.
const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const DECAY = -0.5;
const FACTOR = 19 / 81;
export const REQUEST_RETENTION = 0.9;
const MAX_INTERVAL_DAYS = 365;

const clampD = (d) => Math.min(10, Math.max(1, d));
const initStability = (g) => Math.max(W[g - 1], 0.1);
const initDifficulty = (g) => clampD(W[4] - (g - 3) * W[5]);

export function retrievability(elapsedDays, stability) {
  return (1 + (FACTOR * elapsedDays) / stability) ** DECAY;
}

export function intervalDays(stability) {
  const i = (stability / FACTOR) * (REQUEST_RETENTION ** (1 / DECAY) - 1);
  return Math.min(MAX_INTERVAL_DAYS, Math.max(1, Math.round(i)));
}

function nextDifficulty(d, g) {
  const next = d - W[6] * (g - 3);
  return clampD(W[7] * initDifficulty(4) + (1 - W[7]) * next);
}

function recallStability(d, s, r, g) {
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  return s * (1 + Math.exp(W[8]) * (11 - d) * s ** -W[9] * (Math.exp((1 - r) * W[10]) - 1) * hard * easy);
}

function forgetStability(d, s, r) {
  return W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp((1 - r) * W[14]);
}

/**
 * Schedule a card. card: { state, stability, difficulty, last_review, reps, lapses }.
 * Returns the updated fields plus due_at.
 */
export function review(card, grade, at = new Date()) {
  const g = Number(grade);
  if (![1, 2, 3, 4].includes(g)) throw new Error('grade must be 1-4');
  let { stability: s, difficulty: d } = card;
  let { reps = 0, lapses = 0 } = card;
  let state;
  let dueMs;
  if (card.state === 'new' || s == null) {
    s = initStability(g);
    d = initDifficulty(g);
    if (g === 1) { state = 'learning'; dueMs = 60e3; } else if (g === 2) { state = 'learning'; dueMs = 5 * 60e3; } else if (g === 3) { state = 'review'; dueMs = intervalDays(s) * 864e5; } else { state = 'review'; dueMs = intervalDays(s) * 864e5; }
  } else {
    const elapsed = card.last_review ? Math.max(0, (at - new Date(card.last_review)) / 864e5) : 0;
    const r = retrievability(elapsed, s);
    d = nextDifficulty(d, g);
    if (g === 1) {
      s = forgetStability(d, s, r);
      lapses += 1;
      state = 'relearning';
      dueMs = 10 * 60e3;
    } else {
      s = recallStability(d, s, r, g);
      state = 'review';
      dueMs = intervalDays(s) * 864e5;
    }
  }
  reps += 1;
  return {
    state, stability: Number(s.toFixed(4)), difficulty: Number(d.toFixed(4)), reps, lapses,
    last_review: at.toISOString(), due_at: new Date(at.getTime() + dueMs).toISOString(),
  };
}

/** Preview of the next interval for each grade (for the review buttons). */
export function preview(card, at = new Date()) {
  const out = {};
  for (const g of [1, 2, 3, 4]) {
    const r = review(card, g, at);
    out[g] = Date.parse(r.due_at) - at.getTime();
  }
  return out;
}
