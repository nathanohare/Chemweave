/** Values and NMR lists read from text: references without ppm, a minor isomer's own list, labels of hydrogens and fluorines, couplings with no J, water lost,
 *  vapor pressures on lines of their own, densities, an er in brackets and condensed HRMS formulas. The shifts and values are made up to show a way of writing them. */
import { describe, expect, it } from 'vitest';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { readDensity, readMeltingPoint } from '../src/chem/bench';
import { parsePeakReport } from '../src/chem/nmr/check';
import { densityCell, tempCell } from '../src/kb/compounds';
import { couplings, peaks } from '../src/si/nmr';
import { parseCompound, parseData } from '../src/si/si-import';

const C = '13C NMR (101 MHz, CDCl3) δ ', H = '1H NMR (400 MHz, CDCl3) δ ', F = '19F NMR (376 MHz, CDCl3) δ ';
const checked = (text: string): number[] => parsePeakReport(text).lists.flatMap((l) => l.peaks.map((p) => p.value));
const imported = (text: string): number[] => peaks(text).map((p) => p.shift);
const same = (list: string, shifts: number[]): void => { expect([checked(C + list), imported(C + list)], list).toEqual([shifts, shifts]); };
const read = (text: string): ReturnType<typeof parseCompound> => { const c = parseCompound('1', 'Example', []); parseData(text, c); return c; };

describe('NMR lists', () => {
  it('leaves the shift of a solvent the list is referenced to out, however it is written', () => {
    // CDCl3 at 77.16: G. R. Fulmer et al., Organometallics 2010, 29, 2176, Table 2.
    for (const t of ['CDCl3: 77.16, 170.5, 21.0', 'CDCl3 = 77.16 (t), 170.5, 21.0', 'CDCl3 = 77, 170.5, 21.0', '170.5, 21.0; CDCl3: 77.2']) same(t, [170.5, 21]);
    // (a list in that solvent, not its reference)
    same('CDCl3: 170.5, 21.0', [170.5, 21]);
    same('CDCl3: 77.3, 75.1, 72.0', [77.3, 75.1, 72]);
    same('CDCl3 = 77.16 (t, J = 32.0 Hz), 21.0', [21]);
  });

  it('leaves out a minor isomer\'s list in brackets of its own', () => {
    for (const t of ['170.5, 21.0; [170.1, 128.0] minor', '170.5, 21.0; minor: [170.1, 20.8]', '170.5, 21.0; (170.1, 128.0) (minor)']) same(t, [170.5, 21]);
    for (const t of ['major: [170.5, 21.0]; minor: [170.1, 20.8]', '[170.5, 21.0] major, [170.1, 20.8] minor', '170.5, 21.0. minor: [170.1, 20.8]', '[170.1, 128.0] minor; 170.5, 21.0', '170.5 (2C), [170.1, 128.0] minor, 21.0']) same(t, [170.5, 21]);
    same('170.5 (major), 170.1 (minor), 21.0', [170.5, 170.1, 21]);
  });

  it('reads a broad signal\'s shift after what it is, and a count after a shift', () => {
    same('Ar (br, 128.4), 21.0', [128.4, 21]);
    same('Cq (br, 128.4), 21.0', [128.4, 21]);
    for (const t of ['128.4 × 2, 21.0', '128.4 X 2, 21.0', '128.4 × 2 (CH), 21.0', '128.4 (CH) × 2, 21.0']) same(t, [128.4, 21]);
  });

  it('takes no number of a label for a shift', () => {
    for (const t of ['2-C, 6-C (128), 21.0', 'C-2, C-6 (128), 21.0', 'C-2,6 (128), 21.0', 'C-2/C-6 (128), 21.0']) same(t, [128, 21]);
    expect(imported(`${H}2-H, 6-H (7.10), 2.10 (s, 3H)`)).toEqual([7.1, 2.1]);
  });

  it('reads a range whose ends each have their hydrogens as one, with both counts', () => {
    const t = `${H}7.30 (2H, d)–7.26 (2H, d), 2.10 (s, 3H)`;
    expect(checked(t).map((x) => Number(x.toFixed(2)))).toEqual([7.28, 2.1]);
    expect(peaks(t).map((p) => [p.shift, p.end])).toEqual([[7.3, 7.26], [2.1, null]]);
    for (const [one, two] of [['d, 2H', 'd, 2H'], ['2H, br s', '2H, br s'], ['2H, d, J = 8.0 Hz', '2H, d, J = 8.0 Hz'], ['2H', '2H']]) expect(imported(`${H}7.30 (${one})–7.26 (${two})`), one).toEqual([7.3]);
    expect(imported(`${H}3.80 (3H, s) - 3.75 (3H, s)`)).toEqual([3.8, 3.75]);
    // (two signals far apart, or a silyl group's below zero, are no range)
    expect(imported(`${H}7.30 (2H, d), 0.30 (9H, s)`)).toEqual([7.3, 0.3]);
  });

  it('reads the shift of a fluorine or CF3 told by its place', () => {
    for (const [t, x] of [['4-CF3 (−62.5)', -62.5], ['p-F (−115.2)', -115.2], ['4-F: −115.2', -115.2], ['ArF (−115.2, m)', -115.2], ['4-CF3 (s, −62.5)', -62.5], ['4-CF3: −62.5', -62.5], ['3,5-(CF3)2 (−63.0)', -63]] as const) expect(imported(F + t), t).toEqual([x]);
  });

  it('reads the couplings of a peak with no J', () => {
    const t = `${H}7.20 (ddd, 10.2 Hz, 7.5 Hz, 2.0 Hz, 1H), 2.10 (d, J = 6.5 Hz, 3H)`;
    expect(couplings(t).map((c) => c.value)).toEqual([10.2, 7.5, 2, 6.5]);
    // (more values than the multiplicity has, or a frequency, are none)
    expect(couplings(`${H}7.20 (d, 10.2 Hz, 7.5 Hz, 1H)`)).toEqual([]);
  });

  it('reads a whole report in square brackets', () => {
    expect(imported(`[${C}170.5 (C=O), 21.0]`)).toEqual([170.5, 21]);
    expect(imported(`[${C}170.5, 21.0 [2C]]`)).toEqual([170.5, 21]);
    const c = read(`[${C}170.5, 21.0].`);
    expect([c.values.nmr?.[0].text, c.unrecognised]).toEqual([`${C}170.5, 21.0.`, []]);
  });
});

describe('temperatures', () => {
  it('takes no temperature at which water is lost for a boiling point', () => {
    for (const t of ['120 °C / 248 °F (loses H2O)', '120 °C (with loss of water)', '120 °C (lit.) (loses H2O)', '120 °C / 393 K (loses H2O)', '120 °C (loses 0.5 H2O; remelts 200 °C)']) {
      expect(readBoilingPoint([t]), t).toBeNull();
      expect(tempCell(t, 'bp')?.value, t).toBeNull();
    }
    expect(readBoilingPoint(['120 °C (boils with loss of water)'])?.c).toBe(120);
  });

  it('takes no vapor pressure on a line of its own for a boiling point under vacuum', () => {
    const t = 'vapor pressure: 20 °C, 5 mm Hg\n25 °C, 10 mm Hg';
    expect(readBoilingPoint([t])).toBeNull();
    expect(tempCell(t, 'bp')?.value ?? null).toBeNull();
    expect(readBoilingPoint(['vapor pressure: 20 °C, 5 mm Hg\nBoiling point: 118 °C at 760 mm Hg'])?.c).toBe(118);
    expect(readBoilingPoint(['vapor pressure: 20 °C, 5 mm Hg\n25 °C: 10 mm Hg; 30 °C (14 mm Hg)'])).toBeNull();
    expect(readBoilingPoint(['vapor pressure: 20 °C, 5 mm Hg\n118 °C, 760 mm Hg'])?.c).toBe(118);
  });

  it('keeps the sign of a melting point that is only a limit', () => {
    expect(readMeltingPoint(['>300 °C'])).toEqual({ c: 300, q: '>' });
    expect(readMeltingPoint(['>300 °C (sublimes)'])).toEqual({ c: 300, how: 'sublimes', q: '>' });
    expect(readMeltingPoint(['300 °C'])).toEqual({ c: 300 });
  });

  it('reads the temperature it remelts at after water is lost', () => {
    expect(read('mp 120 °C (loses 0.5 H2O, remelts at 200 °C)').values.mp?.value).toBe('200');
    expect(readMeltingPoint(['120 °C (loses 0.5 H2O, remelts at 200 °C)'])?.c).toBe(200);
  });
});

describe('densities, ratios and HRMS formulas', () => {
  it('reads a density with a dash or no unit at its temperature', () => {
    for (const t of ['0.98 – 4 °C', '0.98 – 293 K']) expect([readDensity([t]), densityCell(t)?.value], t).toEqual([0.98, 0.98]);
    expect([readDensity(['Density at 20 1.08']), densityCell('Density at 20 1.08')?.value]).toEqual([1.08, 1.08]);
    expect([readDensity(['Density at 100 about 1.08']), densityCell('Density at 100 about 1.08')?.value]).toEqual([1.08, '~1.08']);
  });

  it('reads an er in square brackets, or of the major isomer, after a dr', () => {
    for (const t of ['10:1 dr [97:3 er]', '10:1 dr (97:3 er, major)']) {
      const c = read(t);
      expect([c.values.dr?.value, c.values.ee?.value, c.unrecognised], t).toEqual(['10:1', '97:3 er', []]);
    }
    // (the minor isomer's is not the compound's)
    expect(read('10:1 dr (98:2 er, minor)').values.ee).toBeUndefined();
  });

  it('counts the atoms of a condensed formula across its bonds', () => {
    // (no source needed: the formulas read are counted from the text; the m/z only picks the ion)
    for (const [f, mz, formula] of [['C6H5-CH=CH2', '105.0699', 'C8H8'], ['CH3CH(F)–CH3', '63.0605', 'C3H7F'], ['CH3CH(F)-OH', '65.0397', 'C2H5FO'], ['C6H5-CH2-CH=CH2', '119.0855', 'C9H10']]) {
      const c = read(`HRMS (ESI) calcd for ${f} [M+H]+ ${mz}, found ${mz}`);
      expect([c.values.hrms?.formula, c.warnings], f).toEqual([formula, []]);
    }
    // (a loss after the formula of the whole molecule stays one)
    expect(read('HRMS (ESI) m/z [M-OH]+ calcd for C7H7OF-OH 109.0448, found 109.0450').values.hrms?.formula).toBe('C7H7FO');
  });
});
