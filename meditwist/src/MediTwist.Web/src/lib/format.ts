export function formatDate(iso: string | null | undefined, lang = 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso.endsWith('Z') || /[+-]\d\d:\d\d$/.test(iso) ? iso : iso + 'Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(locale(lang), { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function formatDateTime(iso: string | null | undefined, lang = 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso.endsWith('Z') || /[+-]\d\d:\d\d$/.test(iso) ? iso : iso + 'Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(locale(lang), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function locale(lang: string): string {
  return lang === 'hi' ? 'hi-IN' : lang === 'ar' ? 'ar' : 'en-GB';
}

export function sectionLabel(section: string): string {
  return section === 'PlainLanguage' ? 'Plain language' : section;
}

/** The server sends ChangeClass as 0, 1 or 2 (Stricter, Neutral, Looser); names are accepted too. */
export function changeClassName(value: number | string): 'Stricter' | 'Neutral' | 'Looser' {
  if (typeof value === 'string') {
    if (value === 'Stricter' || value === 'Neutral' || value === 'Looser') return value;
    value = Number(value);
  }
  return value === 0 ? 'Stricter' : value === 2 ? 'Looser' : 'Neutral';
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}
