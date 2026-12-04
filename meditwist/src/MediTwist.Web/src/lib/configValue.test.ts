import { describe, expect, it } from 'vitest';
import { ConfigValueError, displayJson, parseConfigInput, toInputText } from './configValue';

describe('configuration values', () => {
  it('parses each value type', () => {
    expect(parseConfigInput('number', ' 1.25 ')).toBe(1.25);
    expect(parseConfigInput('stringList', 'en, ar ,, hi')).toEqual(['en', 'ar', 'hi']);
    expect(parseConfigInput('stringList', '')).toEqual([]);
    expect(parseConfigInput('bool', 'true')).toBe(true);
    expect(parseConfigInput('colour', '#0B6B57')).toBe('#0B6B57');
    expect(parseConfigInput('string', '+00 1234 5000')).toBe('+00 1234 5000');
  });

  it('refuses values of the wrong type', () => {
    expect(() => parseConfigInput('number', 'fast')).toThrow(ConfigValueError);
    expect(() => parseConfigInput('number', '')).toThrow(ConfigValueError);
    expect(() => parseConfigInput('bool', 'yes')).toThrow(ConfigValueError);
    expect(() => parseConfigInput('colour', 'red')).toThrow(ConfigValueError);
    expect(() => parseConfigInput('string', '  ')).toThrow(ConfigValueError);
  });

  it('round-trips through the input text', () => {
    expect(toInputText(['pathways', 'search'])).toBe('pathways, search');
    expect(parseConfigInput('stringList', toInputText(['pathways', 'search']))).toEqual(['pathways', 'search']);
    expect(toInputText(null)).toBe('');
    expect(toInputText(1)).toBe('1');
  });

  it('shows stored JSON briefly', () => {
    expect(displayJson('["en","ar"]')).toBe('en, ar');
    expect(displayJson('"#0B6B57"')).toBe('#0B6B57');
    expect(displayJson('1')).toBe('1');
    expect(displayJson(null)).toBe('—');
    expect(displayJson('not json')).toBe('not json');
  });
});
