// The Listen button uses the browser's own speech synthesis. Quality depends on the device's voices.

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function voicesFor(lang: string, voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const prefix = lang.toLowerCase();
  return voices.filter(v => v.lang.toLowerCase() === prefix || v.lang.toLowerCase().startsWith(prefix + '-'));
}

/** Clamps a configured speed to what speechSynthesis accepts. */
export function clampRate(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return 1;
  return Math.min(2, Math.max(0.5, rate));
}

export function speak(text: string, lang: string, rate: number, onEnd: () => void): void {
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voice = voicesFor(lang, synth.getVoices())[0];
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? lang;
  u.rate = clampRate(rate);
  u.onend = onEnd;
  u.onerror = onEnd;
  synth.speak(u);
}

export function stopSpeaking(): void {
  if (speechSupported()) window.speechSynthesis.cancel();
}
