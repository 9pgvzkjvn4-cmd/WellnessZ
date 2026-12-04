import { describe, expect, it } from 'vitest';
import { CalculatorInputError, compute, display, parsePositive } from './calculators';

// Expected values from the brief, section E7 (the same tests run against the Domain project).
describe('calculators (illustrative)', () => {
  it('body mass index: 70 kg, 1.75 m gives 22.9', () => {
    expect(display('bmi', compute('bmi', { weightKg: '70', heightM: '1.75' }))).toBe('22.9');
  });

  it('mean arterial pressure: 120/80 gives 93.3', () => {
    expect(display('map', compute('map', { systolic: 120, diastolic: 80 }))).toBe('93.3');
  });

  it('body surface area (Mosteller): 170 cm, 70 kg gives 1.82', () => {
    expect(display('bsa', compute('bsa', { heightCm: '170', weightKg: '70' }))).toBe('1.82');
  });

  it('accepts a decimal comma', () => {
    expect(parsePositive('1,75', 'Height')).toBe(1.75);
  });

  it.each(['', 'abc', '0', '-70', '1e', '7O'])('refuses %j', raw => {
    expect(() => parsePositive(raw, 'Weight')).toThrow(CalculatorInputError);
  });

  it('refuses missing inputs and unknown calculators', () => {
    expect(() => compute('bmi', { weightKg: '70' })).toThrow(/Height is required/);
    expect(() => compute('egfr', {})).toThrow(/no calculator/);
  });
});
