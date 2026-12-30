// Lows of values and NMR lists read from text (coordinators #2534, #2824, #2834). The temperatures, pressures, densities and shifts are
// made up: each test is of how a text is read, not of a compound.
import { describe, expect, it } from 'vitest';
import { readMeltingPoint } from '../src/chem/bench';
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
    for (const d of ['2.0–3.0 s recycle delay', '2.0 to 3.0 s delay', 'delay 2.0-3.0 s', 'd1 = 2.0–3.0 s']) both(`${C13}, ${d}: 170.5, 21.0`, [170.5, 21]);
    // (a range of shifts stays one)
    expect(check(`${C13} δ 129.0–128.0, 21.0`)).toEqual([128.5, 21]);
  });
  it('the shift a spectrum was referenced to is not the list’s first where the list has its own δ', () => {
    for (const r of ['ref. δ 77.16', 'ref. acetone-d6 δ 29.84', 'referenced to residual CHCl3 δ 77.16', 'calibrated to δ = 77.16 ppm']) both(`${C13} ${r}; δ 170.5, 21.0`, [170.5, 21]);
    both(`${C13} ref. δ 77.16; δ 170, 128, 21`, [170, 128, 21]);
    // (the compound's own shift near it stays, and one with no other list after it)
    both(`${C13} ref. δ 77.16; δ 77.0, 21.0`, [77, 21]);
    both(`${C13} δ 77.16, 21.0`, [77.16, 21]);
  });
  it('a range with how many carbons after each end has no negative shift', () => {
    for (const r of ['29.3 (2C)–29.7 (2C)', '29.3 (2 C) – 29.7 (2 C)', '29.3 (2CH2)–29.7 (2CH2)']) { expect(check(`${C13} δ ${r}, 21.0`), r).toEqual([29.5, 21]); expect(project(`${C13} δ ${r}, 21.0`), r).toEqual([29.3, 21]); }
    both(`${C13} δ 129.3 (2C), 128.4 (2C)`, [129.3, 128.4]);
  });
  it('a list in square brackets after a header in square brackets is read in SI Project', () => {
    both('13C NMR [101 MHz, CDCl3]: [170.5, 128.4, 21.0]', [170.5, 128.4, 21]);
    both(`${C13}: [170.5, 128.4, 21.0]`, [170.5, 128.4, 21]);
  });
});

describe('physical data', () => {
  it('the temperature of a vapor pressure is no boiling point', () => {
    for (const t of ['vapor pressure: 25 °C, 10 mm Hg', 'vapour pressure 25 °C (77 °F): 10 mm Hg', 'VP: 25 °C, 10 mm Hg']) { expect(readBoilingPoint([t]), t).toBeNull(); expect(tempCell(t, 'bp')?.value, t).toBeNull(); }
    expect(readBoilingPoint(['bp 100 °C; vapor pressure: 25 °C, 10 mm Hg'])).toMatchObject({ c: 100, estimate: false });
    expect(readBoilingPoint(['100 °C, 10 mm Hg'])).toMatchObject({ estimate: true });
  });
  it('a heating rate in capitals is no melting point', () => {
    for (const t of ['10 K/H', '10 K/S']) { expect(readMeltingPoint([t]), t).toBeNull(); expect(tempCell(t)?.value, t).toBeNull(); }
    expect(readMeltingPoint(['120 °C (10 K/H)'])).toEqual({ c: 120 });
  });
  it('a density at a temperature below zero is read, and not that temperature', () => {
    for (const t of ['Density (liquid, 20/-4) 1.05', 'Density (liquid, at -20 deg C/4 deg C) 1.05', 'Density (liquid, 20/4) 1.05']) expect(densityCell(t)?.value, t).toBe(1.05);
  });
  it('a density against a gas at a pressure in mbar is a gas’s', () => {
    expect(densityCell('1.5 (H2, 1000 mbar = 1)')?.value).toBeNull();
    expect(densityCell('1.5 (water = 1)')?.value).toBe(1.5);
  });
});

describe('Import SI', () => {
  it('an eluent of two parts joined by “and” is read whole', () => {
    expect(parseEe('97% ee (HPLC, 5% iPrOH and 95% hexane, 1.0 mL/min)')).toMatchObject({ value: '97% ee', eluent: '5% iPrOH and 95% hexane', flow: '1.0' });
    expect(parseEe('99% ee, 5% iPrOH and 90% yield').eluent).toBe('5% iPrOH');
  });
  it('what a melting point’s brackets say of the melting is not its solvent', () => {
    for (const [t, solvent] of [['CH2Cl2, melts', 'CH2Cl2'], ['from EtOH, melts to a red oil', 'from EtOH'], ['CH2Cl2/hexane', 'CH2Cl2/hexane']]) {
      const c = parseCompound('1', 'Example', []);
      parseData(`mp 120 °C (${t}).`, c);
      expect(c.values.mp, t).toMatchObject({ value: '120', solvent });
    }
  });
  it('an iodine or fluorine in brackets at the end of a formula, twice on a carbon or after silicon is counted', () => {
    const formula = (f: string): string => parseHrms(`HRMS (EI): calcd for ${f} 200.1234, found 200.1230.`)[2];
    expect(['CH3CH(I)CH(I)', 'CH3C(F)(F)CH3', 'Me3SiCH(F)CH2NH3+'].map(formula)).toEqual(['CH3CHICHI', 'CH3CFFCH3', 'Me3SiCHFCH2NH3+']);
  });
});
