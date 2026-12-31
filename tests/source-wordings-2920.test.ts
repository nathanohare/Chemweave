// Vapor pressures and densities worded in less common ways. The texts are made up: each expected value is the text's own number.
import { describe, expect, it } from 'vitest';
import { readDensity } from '../src/chem/bench';
import { anotherDensity, readVaporPressure } from '../src/chem/source-values';

describe('a vapor pressure', () => {
  const read = (t: string) => { const p = readVaporPressure(t); return p && [p.low, p.v, p.unit]; };
  it('is read as a range whose first number is a power of ten, has its own unit or a limit after "to"', () => {
    for (const t of ['10^2 Pa to 500 Pa', '10^2 to <500 Pa', '10^2 to ca. 500 Pa', '10^2 — 500 Pa', '100 Pa - 500 Pa']) expect(read(t), t).toEqual([100, 500, 'Pa']);
    expect(read('8.10^2 to 900 Pa')).toEqual([800, 900, 'Pa']);
  });
  it('is read as a range of numbers with commas in their thousands', () => {
    for (const t of ['1,000 Pa to 2,000 Pa', '1,000 to 2,000 Pa', '1,000 Pa - 2,000 Pa']) expect(read(t), t).toEqual([1000, 2000, 'Pa']);
  });
  it('is read with a comma for its decimal point after a zero, not as thousands', () => {
    expect(read('0,133 kPa')).toEqual([0.133, 0.133, 'kPa']);
    for (const t of ['0,133 kPa to 0,266 kPa', '0,133–0,266 kPa at 20 °C']) expect(read(t), t).toEqual([0.133, 0.266, 'kPa']);
  });
  it('is read where it is a bare power of ten', () => {
    expect(read('10^2 Pa')).toEqual([100, 100, 'Pa']);
    expect(read('10^2 to 10^3 Pa')).toEqual([100, 1000, 'Pa']);
    expect(read('10^+2 to 10^+3 Pa')).toEqual([100, 1000, 'Pa']);
  });
  it('has the number before its power of ten, whatever sign joins the two', () => {
    for (const t of ['1.5·10^3 Pa', '1.5*10^3 Pa', '1.5 ⋅ 10^3 Pa', '1.5 • 10^3 Pa', '1.5 times 10^3 Pa', '1.5 x 10^3 Pa', '1.5 × 10^3 Pa']) expect(read(t), t).toEqual([1500, 1500, 'Pa']);
    expect(read('3 multiplied by 10^2 Pa')).toEqual([300, 300, 'Pa']);
    expect(read('1.5·10^3 to 2·10^3 Pa')).toEqual([1500, 2000, 'Pa']);
    for (const t of ['log10^2 Pa', '0.10^2 Pa', 'A10^3 Pa']) expect(read(t)?.[1], t).not.toBe(t.startsWith('A') ? 1000 : t.startsWith('l') ? 100 : 0);
  });
  it('keeps the readings it had', () => {
    expect(read('1.5 mm Hg at 20 °C to 3 mm Hg at 30 °C')).toEqual([1.5, 1.5, 'mm Hg']);
    expect(read('5x10^2 Pa')).toEqual([500, 500, 'Pa']);
    expect(read('10^-7 mm Hg')).toEqual([1e-7, 1e-7, 'mm Hg']);
    expect(readVaporPressure('<500 Pa')?.q).toBe('<');
  });
});

describe('a density', () => {
  it('is a solution’s where a dissolved acid and its strength follow a comma', () => {
    for (const t of [' g/mL, 37% HCl', ', 37% HCl', ' g/mL at 20 °C, 37% w/w HCl', ', 30% NaOH']) expect(anotherDensity(t), t).toBe(true);
    for (const t of [' g/mL, 98% H2SO4', ' g/mL, 99% pure', ' g/mL at 20 °C, 101 kPa', ' g/mL, 10% NaOH soluble', ' g/mL, 0.5% HF impurity']) expect(anotherDensity(t), t).toBe(false);
  });
  it('is a solution’s where its temperature stands between it and the strength', () => {
    for (const t of [' g/mL, 20 °C, 37% HCl', ' g/mL, at 20 °C, 37% HCl', ' g/mL, 20 °C, for 37% HCl', ' g/mL, 20 deg C, 37% HCl', ' g/mL, 20/4 °C, 1 atm, 37% HCl', ' g/mL, 20 °C, for 30% HNO3; 1.51 g/mL (pure)', ', 25 °C, 30% NaOH']) expect(anotherDensity(t), t).toBe(true);
    expect(anotherDensity(' g/mL, 20 °C, 98% H2SO4')).toBe(false);
  });
  it('is its own before the strength that names the next value', () => {
    // (no source needed: made-up texts, whose numbers are only told apart)
    for (const t of [': 1.11 g/mL', ' = 1.11 g/mL', ' solution: 1.11 g/mL', ' at 20 °C: 1.11 g/mL', ' it is 1.11 g/mL']) expect(readDensity([`1.45 g/mL at 20 °C, for 30% H2O2${t}`]), t).toBe(1.45);
    expect(readDensity(['1.45 g/mL at 20 °C, for 30% aq. H2O2: 1.11 g/mL'])).toBe(1.45);
    for (const t of ['', ': see note', ' = 9.26 lb/gal', ' at 20 °C', ', 1.45 g/mL pure']) expect(anotherDensity(` g/mL at 20 °C, for 30% H2O2${t}`), t).toBe(true);
  });
  it('is read in g/cubic cm', () => {
    expect(readDensity(['0.98 g/cubic cm at 20 °C'])).toBe(0.98);
    expect(readDensity(['0.98 grams per cubic centimeter'])).toBe(0.98);
    expect(readDensity(['980 kg/cubic meter'])).toBeCloseTo(0.98, 6);
  });
});
