// Turns what a user typed in the configuration explorer into the JSON value the API expects.

export class ConfigValueError extends Error {}

export function parseConfigInput(valueType: string, raw: string): unknown {
  const text = raw.trim();
  switch (valueType) {
    case 'number': {
      if (text === '' || Number.isNaN(Number(text))) throw new ConfigValueError('Enter a number.');
      return Number(text);
    }
    case 'stringList':
      return text === '' ? [] : text.split(',').map(s => s.trim()).filter(Boolean);
    case 'bool':
    case 'boolean':
      if (text !== 'true' && text !== 'false') throw new ConfigValueError('Enter true or false.');
      return text === 'true';
    case 'colour':
      if (!/^#[0-9a-fA-F]{6}$/.test(text)) throw new ConfigValueError('Enter a colour like #0B6B57.');
      return text;
    default:
      if (text === '') throw new ConfigValueError('Enter a value.');
      return text;
  }
}

/** The editable text for a stored value (the inverse of parseConfigInput). */
export function toInputText(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ');
  if (value === null || value === undefined) return '';
  return String(value);
}

/** A short readable form of a stored JSON text. */
export function displayJson(valueJson: string | null | undefined): string {
  if (valueJson === null || valueJson === undefined) return '—';
  try {
    const v = JSON.parse(valueJson) as unknown;
    if (Array.isArray(v)) return v.join(', ');
    return String(v);
  } catch {
    return valueJson;
  }
}
