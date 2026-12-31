// Lows of values and NMR lists read from text (coordinators #2534, #2824, #2834). The temperatures, pressures, densities and shifts are
// made up: each test is of how a text is read, not of a compound.
import { describe, expect, it } from 'vitest';
import { readDensity, readMeltingPoint } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { parsePeakReport } from '../src/chem/nmr/check';
import { densityCell, tempCell } from '../src/kb/compounds';
import { readPeaks } from '../src/si/nmr';
import { parseCompound, parseData, parseEe, parseHrms } from '../src/si/si-import';

const C13 = '13C NMR (101 MHz, CDCl3)';
const check = (t: string): number[] => parsePeakReport(t).lists.flatMap((l) => l.peaks.map((p) => p.value));
const project = (t: string): number[] => readPeaks(t, '').peaks.map((p) => p.shift);
const both = (t: string, want: number[]): void => { expect(check(t), t).toEqual(want); expect(project(t), t).toEqual(want); };

describe('NMR lists', () => {
  it('a range of times of a pulse delay is no shift', () => {
    for (const d of ['2.0–3.0 s recycle delay', '2.0 to 3.0 s delay', 'delay 2.0-3.0 s', 'd1 = 2.0–3.0 s', '2.0 – 3.0 s recycle delay']) both(`${C13}, ${d}: 170.5, 21.0`, [170.5, 21]);
    // (a shift before a delay stays)
    both(`${C13} δ 170.5, 21.0 – 30 s delay was used.`, [170.5, 21]);
    for (const d of ['21.0 – 2 s relaxation delay was used', '21.0 to 2.0 s delay was used']) both(`${C13} δ 170.5, ${d}.`, [170.5, 21]);
    // (a range of shifts stays one)
    expect(check(`${C13} δ 129.0–128.0, 21.0`)).toEqual([128.5, 21]);
  });
  it('the shift a spectrum was referenced to is not the list’s first where the list has its own δ', () => {
    for (const r of ['ref. δ 77.16', 'ref. acetone-d6 δ 29.84', 'referenced to residual CHCl3 δ 77.16', 'calibrated to δ = 77.16 ppm', 'ref: δ 77.16', 'referenced to CDCl3 (δ 77.16)', 'referenced to the residual solvent peak at δ 77.16', 'ref. δC 77.16', 'ref. δ 77.16 (CDCl3)', 'ref. CDCl3, δ 77.16']) both(`${C13} ${r}; δ 170.5, 21.0`, [170.5, 21]);
    both(`${C13} ref. δ 77.16; δ 170, 128, 21`, [170, 128, 21]);
    // (the compound's own shift near it stays, and one with no other list after it)
    both(`${C13} ref. δ 77.16; δ 77.0, 21.0`, [77, 21]);
    both(`${C13} δ 77.16, 21.0`, [77.16, 21]);
    both(`${C13} (ref. δ 77.16) δ 170.5, 21.0`, [170.5, 21]);
    both(`${C13} ref. δC 77.16; δC 170.5, 21.0`, [170.5, 21]);
    expect(parsePeakReport(`${C13} ref. δC 77.16; δC 170.5, 21.0`).lists).toHaveLength(1);
    // (inside the heading's brackets the solvent is read still)
    for (const [s, v, name] of [['CD3OD', '49.00', 'CD3OD'], ['CD2Cl2', '53.84', 'CD2Cl2'], ['CDCl3', '77.16', 'CDCl3'], ['CDCl3/CD3OD', '77.16', 'CDCl3']]) {
      const l = parsePeakReport(`13C NMR (101 MHz, ${s}, ref. δ ${v}) δ 170.5, 21.0`).lists;
      expect([l[0].peaks.map((p) => p.value), l[0].solvent], s).toEqual([[170.5, 21], parsePeakReport(`13C NMR (101 MHz, ${s}) δ 170.5, 21.0`).lists[0].solvent]);
      expect(l[0].solvent, name).toBeTruthy();
    }
    // (a peak with its details is one of the compound's)
    both('1H NMR (400 MHz, CD3CN) ref. CD3CN δ 1.20 (t, 3H), δ 3.45 (q, 2H)', [1.2, 3.45]);
    // (a δ before each shift, after a reference with none)
    for (const r of [', ref. TMS)', ', ref. CDCl3)', ') ref. TMS']) both(`13C NMR (101 MHz, CDCl3${r} δ 170.5, δ 128.4, δ 21.0`, [170.5, 128.4, 21]);
  });
  it('a range with how many carbons after each end has no negative shift', () => {
    for (const r of ['29.3 (2C)–29.7 (2C)', '29.3 (2 C) – 29.7 (2 C)', '29.3 (2CH2)–29.7 (2CH2)', '29.3 (2×C)–29.7 (2×C)', '29.3 (2 x CH2)–29.7 (2 x CH2)']) { expect(check(`${C13} δ ${r}, 21.0`), r).toEqual([29.5, 21]); expect(parsePeakReport(`${C13} δ ${r}, 21.0`).lists[0].peaks[0].n, r).toBe(4); expect(project(`${C13} δ ${r}, 21.0`), r).toEqual([29.3, 21]); }
    both(`${C13} δ 129.3 (2C), 128.4 (2C)`, [129.3, 128.4]);
  });
  it('a list in square brackets after a header in square brackets is read in SI Project', () => {
    both('13C NMR [101 MHz, CDCl3]: [170.5, 128.4, 21.0]', [170.5, 128.4, 21]);
    for (const h of [C13, '13C NMR (101 MHz, [D6]DMSO)', '13C NMR (101 MHz, CDCl3 [0.1 M])', '13C NMR [101 MHz, [D6]DMSO]']) both(`${h}: [170.5, 128.4, 21.0]`, [170.5, 128.4, 21]);
  });
});

describe('physical data', () => {
  it('the temperature of a vapor pressure is no boiling point', () => {
    for (const t of ['vapor pressure: 25 °C, 10 mm Hg', 'vapour pressure 25 °C (77 °F): 10 mm Hg', 'VP: 25 °C, 10 mm Hg', 'vapor pressure: 25 °C, 10 mmHg', 'vapor pressure (25 °C): 10 mm Hg', 'Vapor pressure, 25 °C: 10 mm Hg', 'vapor pressure 25 °C 10 mm Hg', 'vapor pressure: 25 °C; 10 mm Hg', 'vapor pressure: 20 to 25 °C, 10 mm Hg', 'VP (25 °C): 10 mm Hg', 'vapor pressure: 25 °C, 10-12 mm Hg', 'vapor pressure: 25 °C, 1,013 hPa', 'vapor pressure at 25 °C is 10 mm Hg', 'VP at 25 °C: 10 mm Hg']) { expect(readBoilingPoint([t]), t).toBeNull(); expect(tempCell(t, 'bp')?.value, t).toBeNull(); }
    expect(readBoilingPoint(['bp 100 °C; vapor pressure: 25 °C, 10 mm Hg'])).toMatchObject({ c: 100, estimate: false });
    for (const v of ['Vapor pressure: 25 °C, 10 mm Hg', 'VP (25 °C): 10-12 mm Hg', 'VP at 25 °C is 1,013 hPa']) expect(readBoilingPoint([`${v}, bp 135 °C`]), v).toMatchObject({ c: 135, estimate: false });
    expect(readBoilingPoint(['100 °C, 10 mm Hg'])).toMatchObject({ estimate: true });
  });
  it('a heating rate in capitals is no melting point', () => {
    for (const t of ['10 K/H', '10 K/S']) { expect(readMeltingPoint([t]), t).toBeNull(); expect(tempCell(t)?.value, t).toBeNull(); }
    expect(readMeltingPoint(['120 °C (10 K/H)'])).toEqual({ c: 120 });
    expect(readMeltingPoint(['200 °C/H₂O'])).toEqual({ c: 200 });
  });
  it('a density at a temperature below zero is read, and not that temperature', () => {
    for (const t of ['Density (liquid, 20/-4) 1.05', 'Density (liquid, at -20 deg C/4 deg C) 1.05', 'Density (liquid, 20/4) 1.05', 'Density (liquid, -20 °C) 1.05', 'Density (-20 °C) 1.05']) expect(densityCell(t)?.value, t).toBe(1.05);
    expect(readDensity(['Density (liquid, 20/-4) 1.05'])).toBe(1.05);
  });
  it('a density against a gas at a pressure in mbar is a gas’s', () => {
    expect(densityCell('1.5 (H2, 1000 mbar = 1)')?.value).toBeNull();
    expect(densityCell('1.5 (water = 1)')?.value).toBe(1.5);
  });
});

describe('Import SI', () => {
  it('an eluent of two parts joined by “and” is read whole', () => {
    expect(parseEe('97% ee (HPLC, 5% iPrOH and 95% hexane, 1.0 mL/min)')).toMatchObject({ value: '97% ee', eluent: '5% iPrOH and 95% hexane', flow: '1.0' });
    for (const e of ['5% MeOH and 95% CO2', '10% CH3CN and 90% CH2Cl2', '5% iPrOH and 95% hexane', '5% iPrOH and 94% hexane and 1% DEA']) for (const x of [' at 3.0 mL/min', ', flow rate 1.0 mL/min', ' (v/v)', ', 1.0 mL/min']) expect(parseEe(`97% ee (HPLC, ${e}${x})`).eluent, e + x).toBe(e);
    for (const x of ['90% yield', '90% isolated yield', '95% recovery', '3% minor enantiomer', '95% of the product', '95% major', '95% recovered', '5% of the other']) expect(parseEe(`99% ee, 5% iPrOH and ${x}`).eluent, x).toBe('5% iPrOH');
  });
  it('what a melting point’s brackets say of the melting is not its solvent', () => {
    for (const [t, solvent] of [['CH2Cl2, melts', 'CH2Cl2'], ['from EtOH, melts to a red oil', 'from EtOH'], ['EtOH and melts to a red oil', 'EtOH'], ['CH2Cl2/hexane', 'CH2Cl2/hexane']]) {
      const c = parseCompound('1', 'Example', []);
      parseData(`mp 120 °C (${t}).`, c);
      expect(c.values.mp, t).toMatchObject({ value: '120', solvent });
    }
    const c = parseCompound('1', 'Example', []);
    parseData('mp 120 °C (melts to a red oil) (hexane).', c);
    expect(c.values.mp).toMatchObject({ value: '120', solvent: 'hexane' });
  });
  it('an iodine or fluorine in brackets at the end of a formula, twice on a carbon or after silicon is counted', () => {
    const formula = (f: string): string => parseHrms(`HRMS (EI): calcd for ${f} 200.1234, found 200.1230.`)[2];
    expect(['CH3CH(I)CH(I)', 'CH3C(F)(F)CH3', 'CH3C(F)(F)(F)', 'CH(I)(I)CH3', 'Me3SiCH(F)CH2NH3+'].map(formula)).toEqual(['CH3CHICHI', 'CH3CFFCH3', 'CH3CFFF', 'CHIICH3', 'Me3SiCHFCH2NH3+']);
  });
});
