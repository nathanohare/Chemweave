/** Typed NMR lists in less usual ways, water lost beside a boiling point, densities with a dash or "about", and an er after a dr. */
import { describe, expect, it } from 'vitest';
import { parsePeakReport } from '../src/chem/nmr/check';
import { couplings, readPeaks } from '../src/si/nmr';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { readDensity } from '../src/chem/bench';
import { densityCell, tempCell } from '../src/kb/compounds';
import { parseCompound } from '../src/si/si-import';

const C = '13C NMR (101 MHz, CDCl3) δ ';
/** The shifts Check NMR Data and the SI reader take from the same list. */
const both = (text: string): number[][] => [parsePeakReport(text).lists[0].peaks.map((p) => p.value), readPeaks(text).peaks.map((p) => p.shift)];
const same = (list: string, shifts: number[]): void => { expect(both(C + list), list).toEqual([shifts, shifts]); };

// (no source needed: every shift is a made-up number that is read as typed)
describe('typed carbon lists', () => {
  it('reads the reference of the shifts as no shift', () => {
    for (const ref of ['CDCl3 = 77.16 ppm', 'residual CDCl3 set to 77.16']) same(`170.5, ${ref}, 21.0`, [170.5, 21]);
    same('170.5, 21.0, referenced to the solvent peak (CDCl3, 77.16 ppm)', [170.5, 21]);
    // (a peak named as the solvent's with its shift in brackets is still a peak of the list)
    expect(parsePeakReport(`${C}170.5, CDCl3 (77.2, t), 21.0`).lists[0].peaks.map((p) => p.value)).toEqual([170.5, 77.2, 21]);
  });
  it('reads a relaxation time as no shift', () => { same('170.5, T1 (12.5), 21.0', [170.5, 21]); });
  it('takes Si(CH3)4 for the standard', () => { same('170.5, Si(CH3)4 (0.0), 21.0', both(`${C}170.5, SiMe4 (0.0), 21.0`)[0]); });
  it('reads labels with the number before the C', () => {
    same('170.5, 2-C, 6-C (128.4), 21.0', [170.5, 128.4, 21]);
    same('170.5, 4-C (136.2), 21.0', [170.5, 136.2, 21]);
  });
  it('reads a label with the kind of signal before its shift', () => { same('170.5, C2,6 (br, 128.4), 21.0', [170.5, 128.4, 21]); });
  it('reads rings named in small letters', () => {
    same('170.5, 2-thienyl (128.4), 21.0', [170.5, 128.4, 21]);
    same('170.5, pyridyl (150.1, 124.0), 21.0', [170.5, 150.1, 124, 21]);
  });
  it('reads a count before a shift as a count', () => {
    same('170.5, 2 × 128.4, 21.0', [170.5, 128.4, 21]);
    same('171, 2 x 128, 21', [171, 128, 21]);
    expect(parsePeakReport(`${C}170.5, 2 × 128.4, 21.0`).lists[0].peaks[1].n).toBe(2);
  });
  it("keeps a minor isomer's list in square brackets out", () => { same('170.5, 128.4, [170.1, 128.0] (minor), 21.0', [170.5, 128.4, 21]); });
});

describe('typed proton lists', () => {
  it('reads a range with TO in capitals', () => {
    for (const to of ['TO', 'to']) expect(parsePeakReport(`1H NMR (400 MHz, CDCl3) δ 7.26 ${to} 7.20 (m, 5H), 2.10 (s, 3H)`).lists[0].peaks.map((p) => [p.value, p.n]), to).toEqual([[7.23, 5], [2.1, 3]]);
  });
});

describe('typed fluorine lists and couplings', () => {
  it('reads 4-F as a label', () => {
    for (const list of ['4-F (−115.2)', '4-F −115.2']) expect(readPeaks(`19F NMR (376 MHz, CDCl3) δ −113.4, ${list}`).peaks.map((p) => p.shift), list).toEqual([-113.4, -115.2]);
  });
  it('reads every coupling before the J', () => {
    expect(couplings('1H NMR (400 MHz, CDCl3) δ 7.40 (ddd, 10.2 Hz, 7.5 Hz, J = 2.0 Hz, 1H)').map((j) => j.value)).toEqual([10.2, 7.5, 2]);
    expect(couplings('1H NMR (400 MHz, CDCl3) δ 7.40 (dd, 7.5 Hz, J = 2.0 Hz, 1H)').map((j) => j.value)).toEqual([7.5, 2]);
  });
});

// (no source needed: made-up temperatures, densities and ratios, read as typed)
describe('typed values', () => {
  it('takes the loss of water for no boiling point', () => {
    for (const t of ['120 °C (loses H2O)', '120 °C (248 °F) (loses H2O)', '393 K (loses water)']) {
      expect(tempCell(t, 'bp')?.value, t).toBeNull();
      expect(readBoilingPoint([t]), t).toBeNull();
    }
    expect(readBoilingPoint(['120 °C (loses H2O); 210 °C'])?.c).toBe(210);
    expect(readBoilingPoint(['boils at 120 °C (loses H2O)'])?.c).toBe(120);
  });
  it('reads a density with a dash before its temperature', () => {
    for (const t of ['0.98 – 20 °C', 'Density: 0.98 - 20 °C']) { expect(readDensity([t]), t).toBe(0.98); expect(densityCell(t)?.value, t).toBe(0.98); }
    expect(readDensity(['0.98 – 1.02'])).toBe(0.98);
  });
  it('reads a density said with "about" or after the temperature', () => {
    for (const t of ['Density at 25 about 1.08', 'Density at 25: 1.08', 'Density at 25 °C about 1.08', 'Density about 1.08']) expect(readDensity([t]), t).toBe(1.08);
    expect(readDensity(['Density at 4 °C'])).toBeNull();
  });
  it('reads an er in brackets after a dr', () => {
    for (const t of ['10:1 dr (97:3 er)', '10:1 dr (97 to 3 er)']) {
      const c = parseCompound('1', 'x', [{ runs: [{ text: t }], text: t } as never]);
      expect([c.values.dr, c.values.ee, c.unrecognised], t).toEqual([{ value: '10:1' }, { value: '97:3 er' }, []]);
    }
  });
});
