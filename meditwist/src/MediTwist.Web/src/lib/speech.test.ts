import { describe, expect, it } from 'vitest';
import { clampRate, voicesFor } from './speech';

const voice = (lang: string) => ({ lang, name: lang }) as SpeechSynthesisVoice;

describe('speech helpers', () => {
  it('finds voices for a language, with or without a region', () => {
    const voices = [voice('en-GB'), voice('ar-SA'), voice('hi-IN'), voice('en')];
    expect(voicesFor('en', voices).map(v => v.lang)).toEqual(['en-GB', 'en']);
    expect(voicesFor('ar', voices).map(v => v.lang)).toEqual(['ar-SA']);
    expect(voicesFor('fr', voices)).toEqual([]);
    expect(voicesFor('e', voices)).toEqual([]);
  });

  it('keeps the configured speed within what speech synthesis accepts', () => {
    expect(clampRate(1)).toBe(1);
    expect(clampRate(0.9)).toBe(0.9);
    expect(clampRate(5)).toBe(2);
    expect(clampRate(0.1)).toBe(0.5);
    expect(clampRate(0)).toBe(1);
    expect(clampRate(Number.NaN)).toBe(1);
  });
});
