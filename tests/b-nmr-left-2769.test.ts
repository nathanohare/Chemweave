/** Typed NMR lists in less usual ways, water lost beside a boiling point, densities with a dash or "about", and an er after a dr. */
import { describe, expect, it } from 'vitest';
import { parsePeakReport } from '../src/chem/nmr/check';
import { couplings, readPeaks } from '../src/si/nmr';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { readDensity } from '../src/chem/bench';
import { densityCell, tempCell } from '../src/kb/compounds';
import { parseCompound, parseData } from '../src/si/si-import';

const C = '13C NMR (101 MHz, CDCl3) δ ';
/** The shifts Check NMR Data and the SI reader take from the same list. */
const both = (text: string): number[][] => [parsePeakReport(text).lists[0].peaks.map((p) => p.value), readPeaks(text).peaks.map((p) => p.shift)];
const same = (list: string, shifts: number[]): void => { expect(both(C + list), list).toEqual([shifts, shifts]); };

// (no source needed: every shift is a made-up number that is read as typed; 77.16 and 49.00 ppm are the solvents' of Fulmer et al., Organometallics 2010, 29, 2176)
describe('typed carbon lists', () => {
  it('reads the reference of the shifts as no shift', () => {
    for (const ref of ['CDCl3 = 77.16 ppm', 'CDCl₃ = 77.16 ppm', 'residual CDCl3 set to 77.16', 'residual CDCl3 at 77.16 ppm', 'CD₃OD = 49.00']) same(`170.5, ${ref}, 21.0`, [170.5, 21]);
    same('170.5, 21.0, referenced to the solvent peak (CDCl3, 77.16 ppm)', [170.5, 21]);
    same('CDCl3 = 77.16 ppm, 170.5, 21.0', [170.5, 21]);
    // (a peak named as the solvent's with its shift in brackets is still a peak of the list)
    expect(parsePeakReport(`${C}170.5, CDCl3 (77.2, t), 21.0`).lists[0].peaks.map((p) => p.value)).toEqual([170.5, 77.2, 21]);
  });
  it('reads a relaxation time as no shift', () => { for (const t of ['T1 (0.8 s)', 'T1 (12.5 s)', 'T2 (350 ms)']) same(`170.5, ${t}, 21.0`, [170.5, 21]);
    // (a ring atom called T1 is one)
    expect(parsePeakReport(`${C}170.5, T1 (141.2), T2 (125.3), 21.0`).lists[0].peaks.map((p) => p.value)).toEqual([170.5, 141.2, 125.3, 21]);
  });
  it('takes Si(CH3)4 for the standard', () => { for (const t of ['Si(CH3)4 (0.0)', '(CH3)4Si (0.0)']) same(`170.5, ${t}, 21.0`, [170.5, 21]); });
  it('reads labels with the number before the C', () => {
    same('170.5, 2-C, 6-C (128.4), 21.0', [170.5, 128.4, 21]);
    same('170.5, 4-C (136.2), 21.0', [170.5, 136.2, 21]);
    for (const t of ['2,6-C (128.4)', '2,4,6-C (128.4)', '2-C and 6-C (128.4)', '2-C 128.4']) same(`170.5, ${t}, 21.0`, [170.5, 128.4, 21]);
    // (the carbon of an aryl fluoride)
    same('170.5, 4-F (162.5, d, J = 245.0 Hz), 21.0', [170.5, 162.5, 21]);
  });
  it('reads a label with the kind of signal before its shift', () => { same('170.5, C2,6 (br, 128.4), 21.0', [170.5, 128.4, 21]); });
  it('reads rings named in small letters', () => {
    same('170.5, 2-thienyl (128.4), 21.0', [170.5, 128.4, 21]);
    for (const t of ['2-Thienyl', 'thiophen-2-yl', '2-pyridinyl', 'tolyl']) same(`170.5, ${t} (128.4), 21.0`, [170.5, 128.4, 21]);
    same('170.5, pyridyl (150.1, 124.0), 21.0', [170.5, 150.1, 124, 21]);
  });
  it('reads a count before a shift as a count', () => {
    same('170.5, 2 × 128.4, 21.0', [170.5, 128.4, 21]);
    for (const t of ['2 × 128.4 (CH)', '2 × 128.4 (2 × CH)', '2 × 128.4 (d, J = 8.0 Hz)', '2 × 128.4 ppm', '2 X 128.4']) same(`170.5, ${t}, 21.0`, [170.5, 128.4, 21]);
    same('170.5, 2 × 128.4.', [170.5, 128.4]);
    same('171, 2 x 128, 21', [171, 128, 21]);
    expect(parsePeakReport(`${C}170.5, 2 × 128.4, 21.0`).lists[0].peaks[1].n).toBe(2);
  });
  it("keeps a minor isomer's list in square brackets out", () => { same('170.5, 128.4, [170.1, 128.0] (minor), 21.0', [170.5, 128.4, 21]);
    // (the main list, with words of the minor's)
    expect(parsePeakReport(`${C}[170.5, 128.4, 21.0] (minor rotamer signals omitted)`).lists[0].peaks.map((p) => p.value)).toEqual([170.5, 128.4, 21]);
  });
});

describe('typed proton lists', () => {
  it('reads a range with TO in capitals', () => {
    for (const to of ['TO', 'to']) expect(parsePeakReport(`1H NMR (400 MHz, CDCl3) δ 7.26 ${to} 7.20 (m, 5H), 2.10 (s, 3H)`).lists[0].peaks.map((p) => [p.value, p.n]), to).toEqual([[7.23, 5], [2.1, 3]]);
  });
});

describe('typed fluorine lists and couplings', () => {
  it('reads 4-F as a label', () => {
    for (const list of ['4-F (−115.2)', '4-F −115.2', '2,6-F (−115.2)', '2-F, 6-F (−115.2)', '4′-F (−115.2)', 'F-2,6 (−115.2)']) expect(readPeaks(`19F NMR (376 MHz, CDCl3) δ −113.4, ${list}`).peaks.map((p) => p.shift), list).toEqual([-113.4, -115.2]);
  });
  it('reads every coupling before the J', () => {
    expect(couplings('1H NMR (400 MHz, CDCl3) δ 7.40 (ddd, 10.2 Hz, 7.5 Hz, J = 2.0 Hz, 1H)').map((j) => j.value)).toEqual([10.2, 7.5, 2]);
    expect(couplings('1H NMR (400 MHz, CDCl3) δ 7.40 (ddd, 10.2, 7.5 Hz, J = 2.0 Hz, 1H)').map((j) => j.value)).toEqual([10.2, 7.5, 2]);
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
    // (one it decomposes at is kept)
    expect(readBoilingPoint(['250 °C (loses water, decomposes)'])).toMatchObject({ c: 250 });
    expect(tempCell('250 °C (loses water, decomposes)', 'bp')?.value).toBe(250);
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
    for (const t of ['10:1 dr (97:3 er)', '10:1 dr (97 to 3 er)', 'dr = 10:1 (97:3 er)', '10:1 dr (er 97:3)']) {
      const c = parseCompound('1', 'x', [{ runs: [{ text: t }], text: t } as never]);
      expect([c.values.dr, c.values.ee, c.unrecognised], t).toEqual([{ value: '10:1' }, { value: '97:3 er' }, []]);
    }
  });
});

describe('what the outside review found', () => {
  it('keeps an aryl fluoride’s carbon in the ¹³C list beside a ¹⁹F list', () => {
    const c = '13C NMR (101 MHz, CDCl3) δ 198.1, 4-F (160.2, d, J = 245.0 Hz), 137.1, 26.6.';
    for (const t of [c, `${c} 19F NMR (376 MHz, CDCl3) δ −115.2.`]) expect(both(t).map((l) => l.slice(0, 4))).toEqual([[198.1, 160.2, 137.1, 26.6], [198.1, 160.2, 137.1, 26.6]]);
  });
  it('reads the main isomer’s list in square brackets after its name', () => {
    for (const t of ['major: [170.5, 128.4], [170.1, 128.0] (minor)', 'major isomer: [170.5, 128.4]; [170.1, 128.0] (minor isomer)', '(major) [170.5, 128.4], [170.1, 128.0] (minor)', '[major: 170.5, 128.4]'])
      for (const sep of [' δ ', ': ']) expect(both(`13C NMR (101 MHz, CDCl3)${sep}${t}`), t + sep).toEqual([[170.5, 128.4], [170.5, 128.4]]);
  });
  it('takes no temperature range for a density, and no other isomer’s er for the compound’s', () => {
    for (const t of ['20.0 – 25 °C: 1.08', 'Density: 20.0 – 25 °C, 1.08']) expect(readDensity([t]), t).toBeNull();
    const ee = (t: string) => { const c = parseCompound('1', 'Example', []); parseData(t, c); return c.values.ee?.value; };
    expect(['dr 10:1 (75:25 er)', 'dr 10:1 (75:25 er) for the minor diastereomer.', 'dr 10:1 (75:25 er), minor isomer'].map(ee)).toEqual(['75:25 er', undefined, undefined]);
  });
});
