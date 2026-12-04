// Audio narration (build plan C9) using the device's speech engine (Web Speech API), which works offline
// with on-device voices. Highlighted transcript follows word-boundary events; when a voice gives no
// boundary events, highlighting falls back to a timing estimate. Lexicon substitution fixes pronunciation.
import { h, icon, t, api, state, getLang, toast } from './core.js';

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
let lexicon = null;
const S = {
  title: '', ref: '', lang: 'en', sentences: [], idx: 0, playing: false, rate: 1, voice: null, utter: null,
  sleepAt: null, listenStart: null, listened: 0, gotBoundary: false, estTimer: null, fallbackNote: null,
};

export function voicesFor(lang) {
  if (!synth) return [];
  const all = synth.getVoices();
  return all.filter((v) => v.lang && v.lang.toLowerCase().startsWith(lang));
}
export function onVoices(cb) { if (synth) { cb(); synth.addEventListener?.('voiceschanged', cb); } }

async function loadLexicon() {
  if (lexicon) return lexicon;
  try { lexicon = (await api('/lexicon')).sort((a, b) => b.term.length - a.term.length); } catch { lexicon = []; }
  return lexicon;
}

/** Build spoken text plus a map from spoken offsets to original offsets. */
function substitute(text, lang) {
  let spoken = ''; const map = [];
  let i = 0;
  const lower = text.toLowerCase();
  while (i < text.length) {
    let hit = null;
    if (/[\p{L}]/u.test(text[i]) && (i === 0 || !/[\p{L}]/u.test(text[i - 1]))) {
      for (const l of lexicon || []) {
        const term = l.term.toLowerCase();
        if (lower.startsWith(term, i) && !/[\p{L}]/u.test(text[i + term.length] || ' ')) {
          const rep = lang === 'hi' ? (l.say_as_hi || null) : (/[a-z]/i.test(l.term) ? l.say_as : null);
          if (rep) { hit = { len: term.length, rep }; break; }
        }
      }
    }
    if (hit) {
      for (let k = 0; k < hit.rep.length; k++) map.push(i + Math.min(k, hit.len - 1));
      spoken += hit.rep; i += hit.len;
    } else { map.push(i); spoken += text[i]; i++; }
  }
  return { spoken, map };
}

function splitSentences(text) {
  const parts = text.match(/[^.!?।]+[.!?।]+["')\]]*\s*|[^.!?।]+$/g) || [text];
  return parts.map((p) => p).filter((p) => p.trim());
}

/**
 * Render a transcript into container and prepare narration.
 * paragraphs: array of strings in the reading language.
 */
export function renderTranscript(container, paragraphs, ref) {
  container.replaceChildren();
  container.classList.add('transcript');
  container.dataset.narr = ref;
  let si = 0;
  const sentences = [];
  for (const para of paragraphs) {
    const p = h('p');
    for (const sent of splitSentences(para)) {
      const sEl = h('span.s', { 'data-si': si });
      const re = /\S+|\s+/g; let m; let ci = 0;
      while ((m = re.exec(sent))) {
        if (/\s/.test(m[0])) sEl.append(m[0]);
        else sEl.append(h('span.w', { 'data-si': si, 'data-ci': ci, 'data-len': m[0].length, onclick: (e) => { e.stopPropagation(); seek(Number(e.target.dataset.si), Number(e.target.dataset.ci)); } }, m[0]));
        ci += m[0].length;
      }
      sentences.push(sent);
      p.append(sEl);
      si++;
    }
    container.append(p);
  }
  return sentences;
}

function highlight(si, origChar) {
  document.querySelectorAll('.transcript .on').forEach((n) => n.classList.remove('on'));
  const root = document.querySelector(`.transcript[data-narr="${CSS.escape(S.ref)}"]`);
  if (!root) return;
  const sEl = root.querySelector(`.s[data-si="${si}"]`);
  if (!sEl) return;
  sEl.classList.add('on');
  if (origChar == null) return;
  let best = null;
  for (const w of sEl.querySelectorAll('.w')) {
    if (Number(w.dataset.ci) <= origChar) best = w; else break;
  }
  if (best) {
    best.classList.add('on');
    const r = best.getBoundingClientRect();
    if (r.top < 80 || r.bottom > window.innerHeight - 120) best.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function pickVoice(lang) {
  const prefs = state.ctx?.prefs || {};
  const list = voicesFor(lang);
  if (prefs.voice) { const v = list.find((x) => x.voiceURI === prefs.voice); if (v) return v; }
  return list.find((v) => v.localService) || list[0] || null;
}

function stopEstimate() { if (S.estTimer) { clearInterval(S.estTimer); S.estTimer = null; } }
function startEstimate(sentence) {
  stopEstimate();
  const cps = 14 * S.rate * (S.lang === 'hi' ? 0.85 : 1);
  const startedAt = performance.now();
  S.estTimer = setInterval(() => {
    if (S.gotBoundary || !S.playing) return stopEstimate();
    const ch = Math.floor(((performance.now() - startedAt) / 1000) * cps);
    highlight(S.idx, Math.min(ch, sentence.length - 1));
  }, 120);
}

function flushListen(force) {
  if (S.listenStart) { S.listened += (Date.now() - S.listenStart) / 1000; S.listenStart = S.playing ? Date.now() : null; }
  if ((force || S.listened >= 30) && S.listened >= 1 && state.ws) {
    const value = Math.round(S.listened); S.listened = 0;
    api('/events', { method: 'POST', body: { type: 'listen', ref: S.ref, value } }).catch(() => {});
  }
}

function speakCurrent(fromChar = 0) {
  if (!synth) return;
  if (S.idx >= S.sentences.length) { stop(true); return; }
  if (S.sleepAt && Date.now() >= S.sleepAt) { pause(); S.sleepAt = null; renderPlayer(); return; }
  const sentence = S.sentences[S.idx];
  const tail = sentence.slice(fromChar);
  const { spoken, map } = substitute(tail, S.lang);
  const u = new SpeechSynthesisUtterance(spoken);
  u.lang = S.voice?.lang || (S.lang === 'hi' ? 'hi-IN' : 'en-GB');
  if (S.voice) u.voice = S.voice;
  u.rate = S.rate;
  S.gotBoundary = false;
  u.onstart = () => { highlight(S.idx, fromChar); startEstimate(sentence.slice(fromChar)); };
  u.onboundary = (e) => {
    if (e.name && e.name !== 'word') return;
    S.gotBoundary = true; stopEstimate();
    highlight(S.idx, fromChar + (map[e.charIndex] ?? 0));
  };
  u.onend = () => {
    if (S.utter !== u) return;
    stopEstimate();
    if (!S.playing) return;
    S.idx++; renderProgress(); flushListen(false);
    speakCurrent(0);
  };
  u.onerror = (e) => {
    if (S.utter !== u || e.error === 'interrupted' || e.error === 'canceled') return;
    stopEstimate(); S.playing = false; renderPlayer();
    toast(`${t('player.unsupported')} (${e.error})`, 'error');
  };
  S.utter = u;
  synth.speak(u);
}

export async function load({ title, ref, paragraphs, lang, fallback }) {
  await loadLexicon();
  stop(false);
  S.title = title; S.ref = ref; S.lang = lang; S.idx = 0; S.fallbackNote = null;
  S.rate = Number(state.ctx?.prefs?.speed) || 1;
  if (!synth) { S.sentences = []; renderPlayer(t('player.unsupported')); return false; }
  let voice = pickVoice(lang);
  let paras = paragraphs;
  if (!voice && lang !== 'en') {
    // Graceful fallback: read the English text with an English voice and say so (never fail silently).
    voice = pickVoice('en');
    S.fallbackNote = t('player.novoice', { lang: lang === 'hi' ? 'हिन्दी / Hindi' : lang });
    if (fallback) { try { paras = await fallback(); S.lang = 'en'; } catch { /* keep original */ } }
  }
  S.voice = voice;
  S.sentences = paras.flatMap((p) => splitSentences(p));
  renderPlayer();
  return true;
}

export function play() {
  if (!synth || !S.sentences.length) return;
  if (synth.paused && S.playing === false && S.utter) { synth.resume(); S.playing = true; S.listenStart = Date.now(); renderPlayer(); return; }
  synth.cancel();
  S.playing = true; S.listenStart = Date.now();
  setTimeout(() => speakCurrent(0), 60);
  renderPlayer();
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: S.title, artist: 'MediWish' });
      navigator.mediaSession.setActionHandler('play', play); navigator.mediaSession.setActionHandler('pause', pause);
    } catch { /* optional */ }
  }
}
export function pause() {
  if (!synth) return;
  S.playing = false; stopEstimate(); synth.cancel(); flushListen(true); renderPlayer();
}
export function toggle() { if (S.playing) pause(); else play(); }
export function stop(close = true) {
  if (synth) { S.playing = false; S.utter = null; synth.cancel(); }
  stopEstimate(); flushListen(true);
  document.querySelectorAll('.transcript .on').forEach((n) => n.classList.remove('on'));
  if (close) { S.sentences = []; document.querySelector('.player')?.remove(); }
  else renderPlayer();
}
export function seek(si, ci = 0) {
  if (!S.sentences.length) return;
  S.idx = Math.max(0, Math.min(S.sentences.length - 1, si));
  synth.cancel();
  S.playing = true; S.listenStart = S.listenStart || Date.now();
  setTimeout(() => speakCurrent(ci), 60);
  renderPlayer();
}
export function skip(seconds) {
  const chars = Math.abs(seconds) * 14 * S.rate;
  let acc = 0; let i = S.idx;
  if (seconds > 0) { while (i < S.sentences.length - 1 && acc < chars) { acc += S.sentences[i].length; i++; } }
  else { while (i > 0 && acc < chars) { i--; acc += S.sentences[i].length; } }
  seek(i, 0);
}
export function setRate(r) { S.rate = r; if (S.playing) seek(S.idx, 0); }
export function isLoaded(ref) { return S.ref === ref && S.sentences.length > 0; }
export function isPlaying() { return S.playing; }

function renderProgress() {
  const bar = document.querySelector('.player .bar i');
  if (bar) bar.style.width = `${S.sentences.length ? (S.idx / S.sentences.length) * 100 : 0}%`;
}

export function renderPlayer(message) {
  let el = document.querySelector('.player');
  if (!S.sentences.length && !message) { el?.remove(); return; }
  const fresh = !el;
  if (!el) el = h('div.player', { role: 'region', 'aria-label': t('topic.listen') });
  const speed = h('select', { 'aria-label': t('player.speed'), onchange: (e) => setRate(Number(e.target.value)) },
    [0.75, 0.9, 1, 1.1, 1.25, 1.5].map((r) => h('option', { value: r, selected: Math.abs(r - S.rate) < 0.01 }, `${r}×`)));
  const sleep = h('select', { 'aria-label': t('player.sleep'), onchange: (e) => { const m = Number(e.target.value); S.sleepAt = m ? Date.now() + m * 60000 : null; } },
    h('option', { value: 0 }, `${t('player.sleep')}: ${t('player.off')}`), [5, 10, 15, 30].map((m) => h('option', { value: m, selected: S.sleepAt && Math.round((S.sleepAt - Date.now()) / 60000) === m }, `${m} min`)));
  el.replaceChildren(
    h('div.bar', h('i')),
    h('button.icon-btn', { 'aria-label': t('player.back'), onclick: () => skip(-15) }, icon('back', 20)),
    h('button.icon-btn', { 'aria-label': S.playing ? t('player.pause') : t('player.play'), onclick: toggle, style: { background: 'var(--accent)', color: '#231600' } }, icon(S.playing ? 'pause' : 'play', 20)),
    h('button.icon-btn', { 'aria-label': t('player.fwd'), onclick: () => skip(15) }, icon('fwd', 20)),
    h('div.title', h('b', S.title), h('span.small', { style: { opacity: .8 } }, message || S.fallbackNote || `${S.voice?.name || ''}`)),
    speed, sleep,
    h('button.icon-btn', { 'aria-label': t('player.close'), onclick: () => stop(true) }, icon('x', 18)));
  if (fresh) document.body.append(el);
  renderProgress();
}

export function currentLangIsHi() { return getLang() === 'hi'; }
