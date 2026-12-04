// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applyBrand } from './session';

describe('branding', () => {
  it('sets the workspace colour as a CSS variable (no inline style attribute in HTML)', () => {
    const el = document.createElement('div');
    expect(applyBrand('#0B5C8C', el)).toBe('#0B5C8C');
    expect(el.style.getPropertyValue('--brand')).toBe('#0B5C8C');
  });

  it('falls back to the default for anything that is not a hex colour', () => {
    const el = document.createElement('div');
    expect(applyBrand('red; background:url(x)', el)).toBe('#0B6B57');
    expect(applyBrand(null, el)).toBe('#0B6B57');
  });
});
