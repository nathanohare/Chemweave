// no source needed: the shifts, couplings and solvents below are made-up numbers in the shape of a report's text; the tests are of how the text is read
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { namedSolvent, peaks } from '../src/si/nmr';

const H = '1H NMR (400 MHz, CDCl3) δ ', C = '13C NMR (101 MHz, CDCl3) δ ';
/** The shifts Check NMR Data and the SI Project read, list by list for the first. */
const checked = (t: string) => parsePeakLists(t).map((l) => l.peaks.map((p) => p.value));
const listed = (t: string) => peaks(t).map((p) => p.shift);
const both = (t: string, shifts: number[]) => { expect(checked(t)).toEqual([shifts]); expect(listed(t)).toEqual(shifts); };

describe('NMR report lows, 2026-12-22', () => {
  it('a number with a bracket inside a closed peak bracket is no peak', () => {
    both(`${H}7.26 (d, J = 8.0(2) Hz, 2H), 2.10 (s, 3H)`, [7.26, 2.1]);
    both(`${H}7.26 (d, J = 8.0 Hz, 2H, 3 (minor)), 2.10 (s, 3H)`, [7.26, 2.1]);
    expect(parsePeakLists(`${H}7.26 (d, J = 8.0(2) Hz, 2H), 2.10 (s, 3H)`)[0].peaks[0].n).toBe(2);
  });
  it('a peak list inside a bracket of its own is still read peak by peak', () => {
    both('1H NMR (400 MHz, δ 7.26 (d, J = 8 Hz, 2H, 1.25 (s, 3H))', [7.26, 1.25]);
    both(`${H}7.26 (d, J(H,H = 8.5 Hz, 2H), 6.85 (d, 2H)`, [7.26, 6.85]);
  });
  it('a compound note with a solvent, temperature or name in it is no peak', () => {
    for (const note of ['d6-DMSO', '298 K', 'p-tolyl, 60%']) both(`1H NMR (400 MHz, CDCl3) of 3 (${note}): 7.26 (s, 1H)`, [7.26]);
    both('1H NMR (400 MHz, CDCl3) 7 (s, 1H), 2 (br s, 1H)', [7, 2]);
  });
  it('lists of whole numbers with a spelled-out multiplicity or a carbon label stay apart', () => {
    const h = parsePeakLists('1H NMR (400 MHz, CDCl3) 7 (quint, 1H). 1H NMR (500 MHz, DMSO-d6) 8 (s, 1H)');
    expect(h.map((l) => [l.sf, l.solvent, l.peaks.map((p) => p.value)])).toEqual([[400, 'CDCl3', [7]], [500, 'DMSO-d6', [8]]]);
    const c = parsePeakLists('13C NMR (101 MHz, CDCl3) 170 (C=O). 13C NMR (126 MHz, DMSO-d6) 171 (C=O)');
    expect(c.map((l) => [l.sf, l.peaks.map((p) => p.value)])).toEqual([[101, [170]], [126, [171]]]);
  });
  it('a dr before a compound note leaves the header with its list', () => {
    const l = parsePeakLists('1H NMR (400 MHz, CDCl3), dr 3:1, compound 3 (major isomer) δH 7.26 (s, 1H)');
    expect(l.map((x) => [x.sf, x.solvent, x.peaks.map((p) => p.value)])).toEqual([[400, 'CDCl3', [7.26]]]);
  });
  it('a D2O exchange or a literature solvent is not the solvent of the spectrum', () => {
    expect(namedSolvent('1H NMR δ 5.1 ppm (s, 1H, exchanges in D2O)')).toBeNull();
    expect(namedSolvent('1H NMR δ 5.1 (s, 1H, exchanges in D2O')).toBeNull();
    expect(namedSolvent('1H NMR cf. lit. CD3OD, δ 5.1 (s, 1H)')).toBeNull();
    expect(namedSolvent('1H NMR solvent DMSO, exchange checked with D2O, δ 5.1 (s, 1H)')?.name).toBe('DMSO-d6');
    expect(namedSolvent('1H NMR in D2O, δ 5.1 (s, 1H)')?.name).toBe('D2O');
  });
  it('thousands of brackets never closed are read quickly', () => {
    const n = 20000, long = H + '1.2 (s, 1H, '.repeat(n), t0 = performance.now();
    expect(checked(long)[0]).toHaveLength(n);
    expect(listed(long)).toHaveLength(n);
    // (quadratic before, one pass now, with room for a slow machine)
    expect(performance.now() - t0).toBeLessThan(5000);
  }, 60000);
  it('shifts after a bracket never closed and with no J are read', () => {
    both('13C NMR δ 162.3 (2C, 128.5, 77.2', [162.3, 128.5, 77.2]);
    both(`${H}7.26 (dd, J = 8.0, 2.0, 2H, 1.20 (s, 3H)`, [7.26, 1.2]);
  });
  it('whole numbers glued to δH start a list of their own', () => {
    const l = parsePeakLists('1H NMR (400 MHz, CDCl3) δH7 (s, 1H). 1H NMR (500 MHz, DMSO-d6) δH8 (s, 2H)');
    expect(l.map((x) => [x.sf, x.peaks.map((p) => p.value)])).toEqual([[400, [7]], [500, [8]]]);
  });
  it('a J value between two Hz in a bracket never closed is no shift', () => {
    both(`${C}162.3 (d, J = 245.0 Hz, 21.0, 8.5 Hz, 128.5, 77.2`, [162.3, 128.5, 77.2]);
  });
  it('the number of an atom label is no shift in the SI Project', () => {
    for (const label of ['C 1: 171.36, C 2: 60.49', 'C1 171.36, C2 60.49', 'C1′: 171.36, C2′: 60.49', 'C1/C3: 171.36, C2: 60.49', 'C1/3: 171.36, C2: 60.49', 'C1 = 171.36, C2 = 60.49'])
      expect(listed(C + label), label).toEqual([171.36, 60.49]);
    expect(listed(`${H}H1 7.26 (s, 1H)`)).toEqual([7.26]);
    expect(listed('13C NMR (101 MHz, CDCl3) δC170, 128.4')).toEqual([170, 128.4]);
  });
  it('a four-digit number does not end a list of whole numbers', () => {
    expect(checked(`${C}170, 1234, 128, 21`)).toEqual([[170, 128, 21]]);
  });
  it('a solvent ratio with decimals or 100 is no shift', () => {
    for (const r of ['CDCl3/CD3OD 9.5/0.5', 'CDCl3–CD3OD 9.5:0.5', '9.5/0.5 CDCl3/CD3OD', 'CDCl3/CD3OD 100/1']) both(`${C}${r}, 170.5, 21.0`, [170.5, 21]);
    // (two shifts that make 10 with no mixture beside them are shifts)
    expect(listed(`${C}170.5, 7.3/2.7`)).toEqual([170.5, 7.3, 2.7]);
  });
  // The reviewers' cases: what these fixes must leave as it was.
  it('keeps what the solvent readers read right', () => {
    const solvent = (t: string) => namedSolvent(`1H NMR ${t}`)?.name;
    expect(solvent('δ 5.1 (s, 1H); residual DMSO at 2.62; recorded in CDCl3')).toBe('CDCl3');
    expect(solvent('cf. Figure S1. Spectrum in DMSO-d6: δ 5.1 (s, 1H)')).toBe('DMSO-d6');
    expect(solvent('(400 MHz) in agreement with the literature in CDCl3: δ 7.26 (s, 1H)')).toBe('CDCl3');
    expect(solvent('(400 MHz) in D2O exchangeable protons not observed δ 5.1 (s, 1H)')).toBe('D2O');
    expect(solvent('δ 5.1 (s, 1H); the sample was exchanged and dissolved in D2O')).toBe('D2O');
  });
  it('keeps peaks with details written another way', () => {
    both('1H NMR (400 MHz, CDCl3) δ 7,26 (d 8 Hz, 2H)', [7.26]);
    for (const d of ['d 8.2 Hz, 2H', 's each, 6H', 'm with shoulder, 2H', 't-like, 1H']) both(`1H NMR (400 MHz, CDCl3) 7 (${d}), 2 (s, 3H)`, [7, 2]);
    expect(checked('1H NMR (400 MHz, CDCl3) major isomer 7 (m), 2 (s)')).toEqual([[7, 2]]);
    expect(checked('13C NMR (101 MHz, CDCl3) of 3:170 (CO2Me), 128 (Ar). 13C NMR (126 MHz, DMSO-d6) of 4:171 (CO2Me), 129 (Ar)')).toHaveLength(2);
    both('1H NMR (400 MHz, CDCl3) δ H7 (s, 1H), 2.10 (s, 3H)', [7, 2.1]);
  });
  it('keeps the peaks of a list in a bracket with one ")" too few', () => {
    both('13C NMR (101 MHz, CDCl3, δ 170.5 (C=O), 128.4 (2C, 60.5 (CH2), 21.0 (CH3))', [170.5, 128.4, 60.5, 21]);
    both(`${H}7.26 (d, J = 8 Hz, 2H, 3.50 (sept, J = 7 Hz, 1H)), 0.90 (t, 3H)`, [7.26, 3.5, 0.9]);
    both(`${H}7.26 (d, J = 8.0(2) Hz, 2H, 2.10 (s, 3H)`, [7.26, 2.1]);
    both(`${C}162.3 (d, J = 245.0 Hz, 130.1, 2C, 115.4`, [162.3, 130.1, 115.4]);
    both(`${H}7.26 (dd, 8.0, 2.0, 1H, 1.20 (s, 3H)`, [7.26, 1.2]);
  });
  it('keeps two shifts with a slash between that make 100, and numbers that are no list', () => {
    both('13C NMR (101 MHz, DMSO-d6) δ 170.5, 55.3/44.7, 21.0', [170.5, 55.3, 44.7, 21]);
    both(`${C}170.5, major/minor 60.5/39.5, 21.0`, [170.5, 60.5, 39.5, 21]);
    expect(checked(`${C}171, 128, 21; 310 (M+), 105, 77`)).toEqual([[171, 128, 21]]);
    for (const r of ['CDCl3/CD3OD 4.0/1.0', 'CDCl3/CD3OD = 9.5/0.5 (v/v)']) both(`${C}${r}, 170.5, 21.0`, [170.5, 21]);
  });
  it('keeps the peaks the outside review found lost or invented', () => {
    both('13C NMR δ 162.3 (d, J = 245.0 Hz, 128.5 CH, 77.2 CH2, 30.1 CH3', [162.3, 128.5, 77.2, 30.1]);
    expect(listed('1H NMR (400 MHz, CDCl3) (δ 7.26 (d, J = 8.0 Hz, 2H, 3.50 (H-2, d, J = 7.0 Hz, 1H), 0.90 (t, 3H))')).toEqual([7.26, 3.5, 0.9]);
    both(`${H}7.26 (1H, dd, 8.0, 2.0, 1.20 (s, 3H)`, [7.26, 1.2]);
    both('13C NMR (101 MHz, CDCl3/CD3OD) 60.5/39.5 ppm, 21.0, 14.2', [60.5, 39.5, 21, 14.2]);
    expect(peaks('1H NMR (400 MHz, CDCl3) δH 7 -6.8 (m), 2.10 (s, 3H)').map((p) => [p.shift, p.end])).toEqual([[7, 6.8], [2.1, null]]);
    expect(listed('13C NMR δC170/169 ppm, 60.4, 21.0, 14.2')).toEqual([170, 169, 60.4, 21, 14.2]);
    both('1H NMR (400 MHz, CDCl3) major isomer 7 (ArH, 2H), 2 (CH3, 3H)', [7, 2]);
  });
  it('reads labels with whole shifts and lists of labels', () => {
    for (const label of ['C 1 171.36, C 2 60.49', 'C1 171, C2 60', 'C2, 6 = 128.4, 21.0']) expect(listed(C + label), label).toHaveLength(2);
  });
});
