// Small helpers for the hand-drawn SVG charts on the Insights screen.

/** A "nice" upper bound for an axis: 1, 2, 2.5 or 5 times a power of ten, at least the max. */
export function niceMax(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 1;
  const exp = Math.floor(Math.log10(max));
  const base = 10 ** exp;
  for (const m of [1, 2, 2.5, 5, 10]) if (m * base >= max) return m * base;
  return 10 * base;
}

/**
 * Evenly spaced tick values from 0 to niceMax(max). Without an explicit count, four, five or two
 * steps are tried so that whole-number axes (counts) get whole-number ticks.
 */
export function ticks(max: number, count?: number): number[] {
  const top = niceMax(max);
  if (count === undefined) count = [4, 5, 2].find(c => Number.isInteger(top / c)) ?? 4;
  return Array.from({ length: count + 1 }, (_, i) => Number(((top / count) * i).toPrecision(6)));
}

/** Linear scale from [0, domainMax] to [0, rangeMax]; negatives are clamped to 0. */
export function scaleLinear(domainMax: number, rangeMax: number): (v: number) => number {
  const d = domainMax > 0 ? domainMax : 1;
  return v => Math.max(0, Math.min(rangeMax, (Math.max(0, v) / d) * rangeMax));
}

export interface BarLayout {
  label: string;
  value: number;
  extra: string | null;
  y: number;
  width: number;
}

/** Horizontal bar layout: one row per item, widths scaled to a nice maximum. */
export function layoutBars(items: { label: string; count: number; extra?: string | null }[], plotWidth: number, rowHeight: number) {
  const max = niceMax(Math.max(0, ...items.map(i => i.count)));
  const x = scaleLinear(max, plotWidth);
  const bars: BarLayout[] = items.map((i, n) => ({ label: i.label, value: i.count, extra: i.extra ?? null, y: n * rowHeight, width: x(i.count) }));
  return { max, bars, height: items.length * rowHeight, ticks: ticks(max).map(t => ({ value: t, x: x(t) })) };
}
