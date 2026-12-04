// Safety layer (build plan C12): emergency detection, dose guard, emergency numbers.
import { getDb } from './db.js';
import { normalize } from './text.js';

let cache = null;

function load() {
  if (cache) return cache;
  const db = getDb();
  const rules = db.prepare('SELECT language, normalized, category FROM safety_rules').all();
  const doses = rules.filter((r) => r.category === '__dose__');
  const triggers = rules.filter((r) => r.category !== '__dose__');
  cache = { triggers, doses };
  return cache;
}

export function resetSafetyCache() { cache = null; }

function containsPhrase(haystack, needle) {
  if (!needle) return false;
  const h = ` ${haystack} `;
  if (h.includes(` ${needle} `) || (needle.length >= 6 && h.includes(needle))) return true;
  // Allow up to two extra words between the words of a multi-word phrase ("सीने में तेज़ दर्द", "chest is in pain").
  const want = needle.split(' ').filter(Boolean);
  if (want.length < 2) return false;
  const words = haystack.split(' ');
  for (let start = 0; start < words.length; start++) {
    if (words[start] !== want[0]) continue;
    let j = start; let ok = true;
    for (let k = 1; k < want.length && ok; k++) {
      let found = -1;
      for (let g = j + 1; g <= Math.min(words.length - 1, j + 3); g++) if (words[g] === want[k] || (want[k].length >= 4 && words[g].startsWith(want[k]))) { found = g; break; }
      if (found < 0) ok = false; else j = found;
    }
    if (ok) return true;
  }
  return false;
}

const DOSE_REGEX = [
  /\bhow (?:much|many)\b.{0,40}\b(?:take|have|use|give|drink|eat|consume|swallow)\b/,
  /\b(?:dose|dosage|dosing)\b/,
  /\bhow (?:often|many times)\b.{0,30}\b(?:take|drink|use)\b/,
  /\bkit(?:a|)n(?:a|aa|i|ii|e)\b.{0,30}\b(?:le|lu|lun|kha|pi)/, // Hindi "कितना लें" after transliteration
];

/** Detect an emergency in free text (search queries, notes). Returns the category or null. */
export function detectEmergency(text) {
  const n = normalize(text);
  if (!n) return null;
  for (const t of load().triggers) {
    if (containsPhrase(n, t.normalized)) return t.category;
  }
  return null;
}

/** Detect a personal dosing question. */
export function detectDoseQuestion(text) {
  const n = normalize(text);
  if (!n) return false;
  if (/\b\d+\s?(mg|g|mcg|ml|iu)\b/.test(n)) return true;
  if (DOSE_REGEX.some((re) => re.test(n))) return true;
  return load().doses.some((d) => containsPhrase(n, d.normalized));
}

export function emergencyNumbers(region) {
  const db = getDb();
  let rows = db.prepare('SELECT label, label_hi, number FROM emergency_numbers WHERE region = ? ORDER BY ord').all(region);
  if (!rows.length) rows = db.prepare("SELECT label, label_hi, number FROM emergency_numbers WHERE region = 'EU' ORDER BY ord").all();
  return rows.map((r) => ({ ...r }));
}

export function emergencyPayload(category, region) {
  return { emergency: true, category, region, numbers: emergencyNumbers(region) };
}

export const DOSE_GUARD = {
  en: {
    title: 'MediWish does not give doses',
    body: 'The right amount of any herb, supplement or medicine depends on your health, other medicines, age and pregnancy. Please ask a doctor or pharmacist. Topic pages describe what traditions say and what research shows, without personal doses.',
  },
  hi: {
    title: 'MediWish खुराक नहीं बताता',
    body: 'किसी भी जड़ी-बूटी, सप्लीमेंट या दवा की सही मात्रा आपके स्वास्थ्य, दूसरी दवाओं, उम्र और गर्भावस्था पर निर्भर करती है। कृपया डॉक्टर या फ़ार्मासिस्ट से पूछें। विषय पृष्ठ बताते हैं कि परंपराएँ क्या कहती हैं और शोध क्या दिखाता है, बिना व्यक्तिगत खुराक के।',
  },
};
