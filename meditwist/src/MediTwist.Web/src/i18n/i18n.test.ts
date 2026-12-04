// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applyDocumentLanguage, chooseLanguage, dirFor, isLanguage, LANGUAGES, translate } from './index';
import { ar, en, hi } from './strings';

const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe('string tables', () => {
  it('Hindi and Arabic use only keys that exist in English', () => {
    for (const table of [hi, ar]) for (const key of Object.keys(table)) expect(en).toHaveProperty(key);
  });

  it('translations keep the same placeholders as English', () => {
    for (const table of [hi, ar])
      for (const [key, value] of Object.entries(table)) expect(placeholders(value!), key).toEqual(placeholders(en[key as keyof typeof en]));
  });

  it('the chrome is translated: navigation, banner, footer and access notice', () => {
    const chrome = Object.keys(en).filter(k => /^(nav|banner|footer|header|access)\./.test(k));
    for (const table of [hi, ar]) for (const key of chrome) expect(table, key).toHaveProperty(key);
  });

  it('no string carries a numeric dose', () => {
    const dose = /\d+(\.\d+)?\s?(mg|mcg|µg|ml|mL|units?)\b/i;
    for (const table of [en, hi, ar]) for (const value of Object.values(table)) expect(value).not.toMatch(dose);
  });
});

describe('language helpers', () => {
  it('only Arabic is right to left', () => {
    expect(dirFor('ar')).toBe('rtl');
    expect(dirFor('hi')).toBe('ltr');
    expect(dirFor('en')).toBe('ltr');
    expect(dirFor('fr')).toBe('ltr');
    expect(LANGUAGES.ar.dir).toBe('rtl');
  });

  it('recognises supported languages', () => {
    expect(isLanguage('hi')).toBe(true);
    expect(isLanguage('de')).toBe(false);
    expect(isLanguage(undefined)).toBe(false);
  });

  it('chooses a language the workspace offers', () => {
    expect(chooseLanguage('ar', ['en', 'ar'])).toBe('ar');
    expect(chooseLanguage('hi', ['en', 'ar'])).toBe('en');
    expect(chooseLanguage(null, ['ar'], 'ar')).toBe('ar');
    expect(chooseLanguage('hi', ['ar', 'fr'], 'en')).toBe('ar');
    expect(chooseLanguage(undefined, [])).toBe('en');
  });

  it('translates with English fallback and fills placeholders', () => {
    expect(translate('ar', 'nav.home')).toBe(ar['nav.home']);
    expect(translate('hi', 'search.results', { count: 3 })).toContain('3');
    expect(translate('en', 'tour.step', { n: 2, total: 7 })).toBe('Step 2 of 7');
    expect(translate('xx', 'nav.home')).toBe('Home');
  });

  it('sets lang and dir on the document', () => {
    applyDocumentLanguage('ar', document);
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
    applyDocumentLanguage('en', document);
    expect(document.documentElement.dir).toBe('ltr');
  });
});
