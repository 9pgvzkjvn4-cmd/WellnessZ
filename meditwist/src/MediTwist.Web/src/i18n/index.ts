import { createContext, useContext } from 'react';
import { ar, en, hi, type StringKey, type StringTable } from './strings';

export type Language = 'en' | 'hi' | 'ar';

export const LANGUAGES: Record<Language, { name: string; nativeName: string; dir: 'ltr' | 'rtl'; speechLang: string }> = {
  en: { name: 'English', nativeName: 'English', dir: 'ltr', speechLang: 'en' },
  hi: { name: 'Hindi', nativeName: 'हिन्दी', dir: 'ltr', speechLang: 'hi' },
  ar: { name: 'Arabic', nativeName: 'العربية', dir: 'rtl', speechLang: 'ar' }
};

const tables: Record<Language, StringTable> = { en, hi, ar };

export function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'hi' || value === 'ar';
}

/** Text direction for a language code; anything unknown is left to right. */
export function dirFor(lang: string): 'ltr' | 'rtl' {
  return isLanguage(lang) ? LANGUAGES[lang].dir : 'ltr';
}

/** Picks the interface language: the preferred one if the workspace offers it, otherwise the first offered. */
export function chooseLanguage(preferred: string | null | undefined, offered: string[], fallback = 'en'): Language {
  const usable = offered.filter(isLanguage);
  if (preferred && isLanguage(preferred) && usable.includes(preferred)) return preferred;
  if (isLanguage(fallback) && usable.includes(fallback)) return fallback;
  return usable[0] ?? 'en';
}

/** Translates a key, falling back to English, and fills {placeholders}. */
export function translate(lang: string, key: StringKey, vars?: Record<string, string | number>): string {
  const table = isLanguage(lang) ? tables[lang] : en;
  let text = table[key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v));
  return text;
}

/** Sets lang and dir on the document element so logical CSS properties mirror the layout. */
export function applyDocumentLanguage(lang: string, doc: Document = document): void {
  doc.documentElement.lang = lang;
  doc.documentElement.dir = dirFor(lang);
}

export interface I18n {
  lang: Language;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
}

export const I18nContext = createContext<I18n>({ lang: 'en', t: (key, vars) => translate('en', key, vars) });

export function useI18n(): I18n {
  return useContext(I18nContext);
}

export type { StringKey };
