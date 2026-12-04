import { describe, expect, it } from 'vitest';
import { changeClassName, formatDate, sectionLabel } from './format';

describe('formatting', () => {
  it('reads the numeric change class the API sends', () => {
    expect(changeClassName(0)).toBe('Stricter');
    expect(changeClassName(1)).toBe('Neutral');
    expect(changeClassName(2)).toBe('Looser');
    expect(changeClassName('Looser')).toBe('Looser');
    expect(changeClassName('2')).toBe('Looser');
  });

  it('treats server times without an offset as UTC', () => {
    expect(formatDate('2026-11-20T23:30:00')).toBe('20 Nov 2026');
    expect(formatDate(null)).toBe('—');
    expect(formatDate('nonsense')).toBe('nonsense');
  });

  it('labels sections', () => {
    expect(sectionLabel('PlainLanguage')).toBe('Plain language');
    expect(sectionLabel('Dose')).toBe('Dose');
  });
});
