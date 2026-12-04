// Illustrative calculators as pure functions, matching the Domain project (section E7) so the
// tools also work offline. Non-numeric, zero and negative input is refused; rounding is for display only.

export interface CalculatorDef {
  code: string;
  name: string;
  formula: string;
  resultUnit: string;
  inputs: string[];
}

export const CALCULATORS: CalculatorDef[] = [
  { code: 'bmi', name: 'Body mass index (illustrative)', formula: 'weight (kg) ÷ height (m)²', resultUnit: 'kg/m²', inputs: ['weightKg', 'heightM'] },
  { code: 'map', name: 'Mean arterial pressure (illustrative)', formula: '(systolic + 2 × diastolic) ÷ 3', resultUnit: 'mmHg', inputs: ['systolic', 'diastolic'] },
  { code: 'bsa', name: 'Body surface area, Mosteller (illustrative)', formula: '√( height (cm) × weight (kg) ÷ 3600 )', resultUnit: 'm²', inputs: ['heightCm', 'weightKg'] }
];

export const INPUT_LABELS: Record<string, { label: string; unit: string }> = {
  weightKg: { label: 'Weight', unit: 'kg' },
  heightM: { label: 'Height', unit: 'm' },
  heightCm: { label: 'Height', unit: 'cm' },
  systolic: { label: 'Systolic pressure', unit: 'mmHg' },
  diastolic: { label: 'Diastolic pressure', unit: 'mmHg' }
};

export class CalculatorInputError extends Error {}

/** Parses a typed value; accepts a decimal comma. Refuses empty, non-numeric, zero and negative input. */
export function parsePositive(raw: string | number, name: string): number {
  const text = typeof raw === 'number' ? String(raw) : raw.trim().replace(',', '.');
  if (text === '' || !/^[+]?\d*\.?\d+(e[+-]?\d+)?$/i.test(text)) throw new CalculatorInputError(`${name} must be a number.`);
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) throw new CalculatorInputError(`${name} must be greater than zero.`);
  return value;
}

export const bodyMassIndex = (weightKg: number, heightM: number) => weightKg / (heightM * heightM);
export const meanArterialPressure = (systolic: number, diastolic: number) => (systolic + 2 * diastolic) / 3;
export const bodySurfaceAreaMosteller = (heightCm: number, weightKg: number) => Math.sqrt((heightCm * weightKg) / 3600);

export function compute(code: string, inputs: Record<string, string | number>): number {
  const v = (name: string) => {
    if (!(name in inputs)) throw new CalculatorInputError(`${INPUT_LABELS[name]?.label ?? name} is required.`);
    return parsePositive(inputs[name], INPUT_LABELS[name]?.label ?? name);
  };
  switch (code) {
    case 'bmi': return bodyMassIndex(v('weightKg'), v('heightM'));
    case 'map': return meanArterialPressure(v('systolic'), v('diastolic'));
    case 'bsa': return bodySurfaceAreaMosteller(v('heightCm'), v('weightKg'));
    default: throw new CalculatorInputError(`There is no calculator ${code}.`);
  }
}

/** Display rounding: two decimals for body surface area, one for the others. */
export function display(code: string, value: number): string {
  return value.toFixed(code === 'bsa' ? 2 : 1);
}
