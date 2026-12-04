import { describe, expect, it } from 'vitest';
import { layoutBars, niceMax, scaleLinear, ticks } from './charts';

describe('chart scaling', () => {
  it('rounds the axis up to a nice maximum', () => {
    expect(niceMax(14)).toBe(20);
    expect(niceMax(6)).toBe(10);
    expect(niceMax(37)).toBe(50);
    expect(niceMax(144)).toBe(200);
    expect(niceMax(2.2)).toBe(2.5);
    expect(niceMax(100)).toBe(100);
    expect(niceMax(0)).toBe(1);
    expect(niceMax(-5)).toBe(1);
    expect(niceMax(Number.NaN)).toBe(1);
  });

  it('gives whole-number ticks for counts', () => {
    expect(ticks(14)).toEqual([0, 5, 10, 15, 20]);
    expect(ticks(6)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(ticks(37)).toEqual([0, 10, 20, 30, 40, 50]);
    expect(ticks(2)).toEqual([0, 1, 2]);
    expect(ticks(0.4)).toEqual([0, 0.125, 0.25, 0.375, 0.5]);
    expect(ticks(14, 2)).toEqual([0, 10, 20]);
    for (const max of [3, 7, 14, 37, 144, 999]) expect(ticks(max).every(Number.isInteger)).toBe(true);
  });

  it('scales linearly and clamps', () => {
    const x = scaleLinear(20, 300);
    expect(x(0)).toBe(0);
    expect(x(10)).toBe(150);
    expect(x(20)).toBe(300);
    expect(x(40)).toBe(300);
    expect(x(-3)).toBe(0);
    expect(scaleLinear(0, 100)(1)).toBe(100);
  });

  it('lays out one bar per item, widest for the largest value', () => {
    const { bars, height, max, ticks: t } = layoutBars([{ label: 'sepsis', count: 14 }, { label: 'delirium', count: 7, extra: 'x' }], 300, 28);
    expect(max).toBe(20);
    expect(height).toBe(56);
    expect(bars.map(b => b.y)).toEqual([0, 28]);
    expect(bars[0].width).toBeCloseTo(210);
    expect(bars[1].width).toBeCloseTo(105);
    expect(bars[1].extra).toBe('x');
    expect(t[t.length - 1]).toEqual({ value: 20, x: 300 });
  });

  it('copes with no data', () => {
    const { bars, height, max } = layoutBars([], 300, 28);
    expect(bars).toEqual([]);
    expect(height).toBe(0);
    expect(max).toBe(1);
  });
});
