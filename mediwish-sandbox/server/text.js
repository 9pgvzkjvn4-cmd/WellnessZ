// Text utilities shared by search, safety and the publish-time linters.

// --- Devanagari → Latin (simplified, for match keys only) -------------------------------
const CONS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l', 'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh',
  'फ़': 'f', 'य़': 'y',
};
const VOWELS = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ii', 'उ': 'u', 'ऊ': 'uu', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ॐ': 'om' };
const MATRAS = { 'ा': 'aa', 'ि': 'i', 'ी': 'ii', 'ु': 'u', 'ू': 'uu', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॅ': 'e', 'ॉ': 'o' };
const VIRAMA = '्';
const NUKTA = '़';
const DEV_DIGITS = '०१२३४५६७८९';

export function devanagariToLatin(input) {
  const s = input.normalize('NFC');
  let out = '';
  const chars = [...s];
  for (let i = 0; i < chars.length; i++) {
    let c = chars[i];
    if (chars[i + 1] === NUKTA) { c = c + NUKTA; i++; }
    if (CONS[c] !== undefined) {
      out += CONS[c];
      const n = chars[i + 1];
      if (n === VIRAMA) { i++; continue; }
      if (MATRAS[n] !== undefined) { out += MATRAS[n]; i++; continue; }
      out += 'a';
      continue;
    }
    if (VOWELS[c] !== undefined) { out += VOWELS[c]; continue; }
    if (MATRAS[c] !== undefined) { out += MATRAS[c]; continue; }
    if (c === 'ं' || c === 'ँ') { out += 'n'; continue; }
    if (c === 'ः') { out += 'h'; continue; }
    const d = DEV_DIGITS.indexOf(c);
    if (d >= 0) { out += String(d); continue; }
    if (c === VIRAMA || c === NUKTA || c === '।' || c === '॥') { out += ' '; continue; }
    out += c;
  }
  return out;
}

const HAS_DEVANAGARI = /[ऀ-ॿ]/;
const HAS_LATIN = /[a-z]/i;

/** NFKC, case fold, Devanagari transliterated, Latin diacritics removed. Keeps other scripts. */
export function normalize(input) {
  if (!input) return '';
  let s = String(input).normalize('NFKC').toLowerCase();
  if (HAS_DEVANAGARI.test(s)) s = devanagariToLatin(s);
  // Strip combining marks that follow a Latin letter (pinyin tones, IAST diacritics, accents)
  s = s.normalize('NFD').replace(/([a-z])[̀-ͯ]+/g, '$1').normalize('NFC');
  s = s.replace(/[’'`"“”‘]/g, '').replace(/[\s\-_.,;:!?()/\\[\]{}]+/g, ' ').trim();
  return s;
}

/** Compact phonetic key so "haridra", "Haridrā" and "हरिद्रा" meet; "jiāng huáng" and "jiang huang" too. */
export function matchKey(input) {
  let s = normalize(input);
  if (!HAS_LATIN.test(s)) return s.replace(/\s+/g, '');
  s = s.replace(/[^a-z0-9㐀-鿿஀-௿ༀ-࿿؀-ۿ]/g, '');
  s = s.replace(/[0-9]/g, '');
  s = s.replace(/chh/g, 'ch').replace(/sh/g, 's').replace(/w/g, 'v').replace(/ph/g, 'f')
    .replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/z/g, 'j');
  s = s.replace(/(.)\1+/g, '$1');
  if (s.length > 3 && s.endsWith('a')) s = s.slice(0, -1);
  return s;
}

export function trigrams(key) {
  const s = `  ${key} `;
  const set = new Set();
  for (let i = 0; i < s.length - 2; i++) set.add(s.slice(i, i + 3));
  return set;
}

export function similarity(a, b) {
  if (!a || !b) return 0;
  const A = trigrams(a); const B = trigrams(b);
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export function tokens(text) {
  return normalize(text).split(' ').filter((t) => t.length > 1);
}

// --- Publish-time linters ------------------------------------------------------------------

const CURE_EN = /\b(cures?|cured|curing|guarantee[sd]?|guaranteed|miracle|miraculous|proven to (?:treat|cure|heal)|eliminates?|reverses?|100% (?:safe|effective|natural cure))\b/i;
const CURE_HI = /(इलाज की गारंटी|गारंटी|चमत्कार|जड़ से (?:खत्म|ख़त्म|मिटा)|पूरी तरह ठीक|रामबाण)/;
const NEGATION_BEFORE = /\b(not|no|never|cannot|can't|isn't|aren't|doesn't|don't|without|nor|neither)\b[^.]{0,30}$/i;

/** Returns the offending phrase, or null. Negated uses ("is not a cure") are allowed. */
export function findCureLanguage(text) {
  if (!text) return null;
  const s = String(text);
  const re = new RegExp(CURE_EN.source, 'gi');
  let m;
  while ((m = re.exec(s))) {
    const before = s.slice(Math.max(0, m.index - 40), m.index);
    // Historical proper names ("nature cure", "water cure", "Nature Cure" the book) are not cure claims.
    if (/\b(?:nature|water)[\s-]$/i.test(before) && /^cure\b/i.test(m[0])) continue;
    if (!NEGATION_BEFORE.test(before)) return m[0];
  }
  const h = CURE_HI.exec(s);
  if (h) {
    const after = s.slice(h.index + h[0].length, h.index + h[0].length + 25);
    if (!/(नहीं|न ही)/.test(after)) return h[0];
  }
  return null;
}

const NUM = '(?:\\d+(?:[.,]\\d+)?|[०-९]+)';
const DOSE_UNITS_EN = '(?:mg|milligrams?|g|gm|grams?|mcg|µg|μg|ml|millilit(?:er|re)s?|drops?|capsules?|caps|tablets?|tabs?|pills?|cups?|teaspoons?|tsp|tablespoons?|tbsp|iu|units|sachets?|pinch(?:es)?)';
const DOSE_RE = [
  new RegExp(`${NUM}\\s?(?:-|to|–)?\\s?(?:${NUM}\\s?)?${DOSE_UNITS_EN}\\b`, 'i'),
  new RegExp(`\\b(?:take|use|consume|drink|swallow)\\b[^.]{0,40}\\b(?:${NUM}|one|two|three|four|five)\\s+(?:times|x)\\s+(?:a|per)\\s+(?:day|week)`, 'i'),
  new RegExp(`\\b(?:take|consume|drink|swallow)\\b[^.]{0,30}\\b(?:twice|thrice|once)\\s+(?:a|per)\\s+day`, 'i'),
  new RegExp(`${NUM}\\s?(?:मिलीग्राम|मि\\.ग्रा|ग्राम|चम्मच|गोलियाँ|गोली|कैप्सूल|बूँद|बूंद|कप)`),
  /(?:दिन में|रोज़|रोज)\s*(?:दो|तीन|चार|[०-९\d]+)\s*बार/,
];

/** Returns the offending dosing phrase, or null. */
export function findDose(text) {
  if (!text) return null;
  const s = String(text);
  for (const re of DOSE_RE) {
    const m = re.exec(s);
    if (m) return m[0].trim();
  }
  return null;
}

/** Collect learner-facing strings from nested i18n/JSON values. */
export function collectStrings(value, out = []) {
  if (value == null) return out;
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (typeof value === 'object') Object.values(value).forEach((v) => collectStrings(v, out));
  return out;
}
