// Typed NMR reports: more ways the literature values are written, labels without a number or in square brackets, masses and rotations
// after a list. Every report here is made up for the test; its numbers only have to come back as they were typed.

import { describe, it, expect } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peaks, couplings } from '../src/si/nmr';

const C = '13C NMR (101 MHz, CDCl3) ', H = '1H NMR (400 MHz, CDCl3) ';
const check = (t: string): number[][] => parsePeakLists(t).map((l) => l.peaks.map((p) => p.value));
const si = (t: string): number[] => peaks(t).map((p) => p.shift);
const js = (t: string): number[] => couplings(t).map((c) => c.value);
/** Both readers find just these shifts, as one list. */
const both = (t: string, shifts: number[]): void => { expect([t, check(t), si(t)]).toEqual([t, [shifts], shifts]); };

describe('Typed NMR reports ▸ values of the literature', () => {
  it('are left out however the word is written', () => {
    for (const lit of [', LIT. δ 5.32, 2.12', ', reported δ 5.32, 2.12', '; reported values δ 5.32, 2.12', '; lit. (CDCl3) 5.32, 2.12', '. The literature 1H data (400 MHz, CDCl3) δ 5.32, 2.12', ' (lit. 5.32 (d, J = 88.1 Hz))']) {
      both(`${H}δ 5.30 (d, J = 8.0 Hz, 1H), 2.10 (s, 3H)${lit}`, [5.3, 2.1]);
      expect(js(`${H}δ 5.30 (d, J = 8.0 Hz, 1H), 2.10 (s, 3H)${lit.replace('δ 5.32', 'δ 5.32 (d, J = 88.1 Hz)')}`)).toEqual([8]);
    }
    both(`${H}δ 5.30 (s, 1H) {lit. δ 5.32}, 2.10 (s, 3H)`, [5.3, 2.1]);
    // (the report's own list after the word stays)
    both(`${H}as reported (δ in ppm): δ 5.30 (s, 1H), 2.10 (s, 3H)`, [5.3, 2.1]);
    both(`${H}δ 5.30 (s, 1H), 2.10 (s, 3H), consistent with the reported data.`, [5.3, 2.1]);
  });
  it('are left out with decimal commas', () => {
    both(`${H}δ 5,30 (s, 1H), 2,10 (s, 3H), lit. δ 5,32, 2,12`, [5.3, 2.1]);
    both(`${H}δ 5,30 (s, 1H), lit. δ 5,32, 2,10 (s, 3H)`, [5.3, 2.1]);
  });
  it('are left out in whole numbers, and so are references', () => {
    both(`${C}δ 170, 128, 21, lit. 171, 129, 22`, [170, 128, 21]);
    both(`${C}δ 170 (C=O), 128, 21, lit. δ 171, 129, 22`, [170, 128, 21]);
    both(`${C}δ C1 – 170, C2 – 128, lit. δ 171, 129`, [170, 128]);
    both(`${C}δ 170.5, 128.4; lit. 12, 13`, [170.5, 128.4]);
    // (one shift compared, with more of the list after it)
    both(`${C}δ 170.5, lit. δ 171, 128.4, 21.0`, [170.5, 128.4, 21]);
  });
});

describe('Typed NMR reports ▸ labels of groups and in square brackets', () => {
  it('without a number give the shift in their brackets', () => {
    both(`${H}δ Ha (7.26, d, J = 8.0 Hz), Hb (6.85, d, J = 8.0 Hz)`, [7.26, 6.85]);
    both(`${H}δH NH (8.10, 1H, s), OCH3 (3.80, 3H, s), t-Bu (1.35, 9H, s), Ar-H (7.26–7.20, 5H, m)`.replace('Ar-H (7.26–7.20, 5H, m)', 'CH3 (0.95, 3H, t)'), [8.1, 3.8, 1.35, 0.95]);
    both(`${C}δ C=O (170.5), C-2 (128.4), OCH3 (55.2), CH3 (21.0)`, [170.5, 128.4, 55.2, 21]);
    // (not a solvent's, nor a word with a number that has no peak's details)
    both(`${H}δ 7.05 (s, 1H), CHCl3 (7.26, s), Rf (0.35, hexanes)`, [7.05]);
  });
  it('in square brackets are read as in round ones', () => {
    for (const start of ['δH ', 'δ = ', 'δ (ppm): ', 'δ ']) both(`${H}${start}H-2 [7.26, 2H, d, J = 8.0 Hz], H-3 [6.85, 2H, d, J = 8.0 Hz]`, [7.26, 6.85]);
    both(`${C}δC C1 [170.5], C2 [128.4]`, [170.5, 128.4]);
  });
});

describe('Typed NMR reports ▸ what follows a list', () => {
  it('as a rotation with its wavelength is no shift', () => {
    for (const a of ['α²⁵₅₈₉ +25.3', 'α ²⁰D +25.3', '[α]²⁵₅₈₉ +25.3']) both(`${C}δ 170.5, 128.4, 21.0; ${a} (c 1.0, CHCl3)`, [170.5, 128.4, 21]);
  });
  it('as the mass of a small ion is no shift', () => {
    for (const m of ['[M+H]+ 123.0441, found 123.0443', '123.0441 [M+H]+', '[C7H7O2]+ 123.0441', '[M]+ 122.0368', '122.0368 [M]+•', '[M−H]− 121.0295']) both(`${C}δC 170.5, 128.4, 21.0; ${m}`, [170.5, 128.4, 21]);
  });
});

describe('Typed NMR reports ▸ lists', () => {
  it('of two headings are both read where only the second has a δ', () => {
    expect(si(`${H.trim()}: 8.75 (s, 1H), 5.90 (s, 1H). ${C}δ 170.5, 128.4`)).toEqual([8.75, 5.9, 170.5, 128.4]);
  });
  it('of whole numbers go on after shifts with a label in brackets', () => {
    both(`${C}δ 170.5 (C1), 14 (C2), 21, 128.4 (C3), 130`, [170.5, 14, 21, 128.4, 130]);
  });
  it('of protons keep a range with no details', () => {
    for (const r of ['7.26–7.20', '7,26–7,20']) expect(parsePeakLists(`${H}δ ${r}, 2.10 (s, 3H)`)[0].peaks.map((p) => [p.lo, p.hi])).toEqual([[7.2, 7.26], [2.1, 2.1]]);
    both(`${H}δ 5.30 (d, J = 7.26–7.20 Hz, 1H), 2.10 (s, 3H)`, [5.3, 2.1]);
  });
});

describe('Typed NMR reports ▸ numbers after a coupling', () => {
  it('are shifts when the bracket is never closed', () => {
    expect(js(`${C}δ 162.1 (dd, J = 245.3(2), 8.1(1) Hz, 128.9, 115.3`)).toEqual([245.3, 8.1]);
    expect(js(`${H}δ 7.26 (dd, J = 8.0, 2.0 Hz, 1H), 6.85 (dd, J = 8.0 Hz, 2.0 Hz, 1H)`)).toEqual([8, 2, 8, 2]);
  });
  it('are none beside a reference\'s number', () => {
    expect(js(`${H}δ 7.26 (d, J = 8.0 Hz, 1H), 2.10 (s, 3H) (ref 12, J 2019, 7 Hz)`)).toEqual([8]);
  });
});

describe('Typed NMR reports ▸ long texts', () => {
  it('of labels, literature words and ions are read in one pass', () => {
    for (const part of ['NH (8.10, ', 'C1 [170.5, ', 'lit. 171, ', 'LIT. (CDCl3) ', 'literature 13C data (', 'reported δ 171, ', '[M+H]+ ', '123.0441 [', 'α²⁵', '{lit. ', '7.26–7.20, ', '1H NMR: 7.26 ', 'lit. 12, 13, ', ') (lit. (']) {
      const t = `${H}δ 7.26 (s, 1H), ${part.repeat(3000)}`, t0 = performance.now();
      check(t); si(t); js(t);
      expect([part, performance.now() - t0 < 4000]).toEqual([part, true]);
    }
  });
});
