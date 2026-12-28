// Typed NMR reports: labels with a count or a range in their brackets, comma labels, couplings and literature values that the two
// readers (Check NMR Data and the SI Project) read wrongly. Every report here is made up for the test; its numbers only have to come
// back as they were typed.

import { describe, it, expect } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peaks, couplings } from '../src/si/nmr';

const C = '13C NMR (101 MHz, CDCl3) ', H = '1H NMR (400 MHz, CDCl3) ';
const check = (t: string): number[][] => parsePeakLists(t).map((l) => l.peaks.map((p) => p.value));
const si = (t: string): number[] => peaks(t).map((p) => p.shift);
const js = (t: string): number[] => couplings(t).map((c) => c.value);
/** Both readers find just these shifts, as one list. */
const both = (t: string, shifts: number[]): void => { expect([t, check(t), si(t)]).toEqual([t, [shifts], shifts]); };

describe('Typed NMR reports ▸ labels with their shift in brackets', () => {
  it('keep a count after the shift', () => {
    for (const start of ['δ ', 'δH ', ': ', '']) {
      const t = `${H}${start}H-2 (7.26, 2H, d, J = 8.0 Hz), H-3 (6.85, 2 H, d, J = 8.0 Hz), H-7 (3.80, 3H, s)`;
      both(t, [7.26, 6.85, 3.8]);
      expect(peaks(t).map((p) => p.details)).toEqual(['2H, d, J = 8.0 Hz', '2 H, d, J = 8.0 Hz', '3H, s']);
    }
    expect(si('19F NMR (376 MHz, CDCl3) δ F-2 (−113.2, 1F, m), F-3 (−120.1, 2F, d)')).toEqual([-113.2, -120.1]);
    both(`${H}δ H-2 (7,26, 2H, d, J = 8,0, 2,0 Hz), H-3 (6,85, 2H, d)`, [7.26, 6.85]);
  });
  it('keep the other end of a range', () => {
    const t = `${H}δ H-2 (7.26–7.20, 2H, m), H-3 (6.85, 2H, d)`;
    expect(peaks(t).map((p) => [p.shift, p.end])).toEqual([[7.26, 7.2], [6.85, null]]);
    expect(parsePeakLists(t)[0].peaks.map((p) => [p.lo, p.hi, p.n])).toEqual([[7.2, 7.26, 2], [6.85, 6.85, 2]]);
    expect(si(`${H}H-2 (7.26–7.20, 2H, m), H-3 (6.85, 2H, d)`)).toEqual([7.26, 6.85]);
  });
  it('with a space before the number, or a heading\'s letter before the label', () => {
    for (const start of ['δ ', 'δC ', '']) both(`${C}${start}C 1 (170.5, CO), C 2 (128.4), C 3 (21.0)`, [170.5, 128.4, 21]);
    both(`${C}δ C 1 (170,5), C 2 (128,4)`, [170.5, 128.4]);
    both(`${C}δC C-1 (170.5); C-2 (60.5)`, [170.5, 60.5]);
    // (a shift with its coupling is no label)
    both(`${C}δ C 163 (245.0 Hz), 128.4`, [163, 128.4]);
    both(`${H}δ H 7 (s, 1H), 2 (s, 3H)`, [7, 2]);
  });
  it('with primes', () => {
    both(`${C}δC1″ (170.5), C2″ (60.5)`, [170.5, 60.5]);
    both(`${C}C1″ (127.06), C2′ (46.39)`, [127.06, 46.39]);
    both(`${H}δ H1″ (4.91, 6H, d, J = 10.5 Hz), H2″ (3.58, m, 5H)`, [4.91, 3.58]);
  });
});

describe('Typed NMR reports ▸ more labels with their shift in brackets', () => {
  it('with large numbers', () => {
    for (const start of ['δ ', 'δC ']) both(`${C}${start}C-33 (170.5), C-1 (165.2)`, [170.5, 165.2]);
    both(`${C}δC C-33: 170.5, C-1: 165.2`, [170.5, 165.2]);
    both(`${H}δH H-31 (0.88, 3H, t, J = 7.0 Hz), H-2 (2.30, 2H, t)`, [0.88, 2.3]);
  });
  it('after a colon, "=" or "ppm"', () => {
    for (const start of ['δ: C', 'δ = C', 'δ (ppm): C', 'δ ppm: C ', 'δ: C ', 'δ = C ']) both(`${C}${start}1 (170.5), C2 (128.4)`, [170.5, 128.4]);
  });
  it('of several atoms, of groups and of other elements', () => {
    both(`${H}δ H-2/H-6 (7.26, 2H, d, J = 8.0 Hz), H-3,5 (6.85, 2H, d, J = 8.0 Hz), CH3-7 (2.31, 3H, s)`, [7.26, 6.85, 2.31]);
    both(`${H}δ H-1 (4.91, 1H, d, J = 3.7 Hz), Me-6 (1.25, 3H, d, J = 6.2 Hz), N-1 (8.05, 1H, br s)`, [4.91, 1.25, 8.05]);
    both(`${C}δ CH-2 (128.4), CH3-3 (21.0)`, [128.4, 21]);
  });
  it('with more spaces in them, or alone with a decimal comma', () => {
    both(`${C}δ C1 (170,5,  C=O), C2 (128,4, \nCH), C3 (21,0)`, [170.5, 128.4, 21]);
    both(`${H}δ H 1 (3,19, t, J = 8,6 Hz, 1H)`, [3.19]);
  });
  it('in a second list of one text', () => {
    expect(si(`${H}δ 4.91 (d, J = 3.7 Hz, 1H). ${C}δC C-1 (170.5), C-2 (128.4)`)).toEqual([4.91, 170.5, 128.4]);
  });
});

describe('Typed NMR reports ▸ counts of carbons', () => {
  it('written 2×C stand after a decimal comma', () => {
    const t = `${C}δ C1 (170,5, 2×C), C2 (128,4, 2C), C3 (21,0)`;
    both(t, [170.5, 128.4, 21]);
    expect(parsePeakLists(t)[0].peaks.map((p) => p.n)).toEqual([2, 2, undefined]);
    // (two shifts in one bracket, as of two rotamers, are both read, and neither is taken for the other's count)
    both(`${C}δ C1 (170,5, 128,4), C3 (21,0)`, [170.5, 128.4, 21]);
  });
  it('stand after "ppm"', () => {
    for (const t of [`${C}δ C1 (170,5 ppm, 2C), C2 (128,4 ppm, 2C)`, `${C}δ C1 (170.5 ppm, 2C), C2 (128.4 ppm, 2C)`, `${C}δ 170.5 ppm, 2C, 128.4 ppm, 2C`])
      expect([t, parsePeakLists(t)[0].peaks.map((p) => [p.value, p.n])]).toEqual([t, [[170.5, 2], [128.4, 2]]]);
  });
});

describe('Typed NMR reports ▸ lists with labels', () => {
  it('with a comma after each label and small shifts', () => {
    for (const start of ['δ', 'δ ', '']) both(`${C}${start}C1, 14, C2, 21, C3, 28`, [14, 21, 28]);
    both(`${C}δC1, 14, C2, 21`, [14, 21]);
    // (labels in order are labels from any atom on)
    both(`${C}δC14, 22, C15, 28`, [22, 28]);
  });
  it('for a range of atoms or several of them', () => {
    both(`${C}δC1–C3, C4: 128.4`, [128.4]);
    both(`${C}δC1-3, 5: 128.4, C6: 60.1`, [128.4, 60.1]);
    both(`${C}δ C1: 170.5, CH3-1, CH3-2: 21.0`, [170.5, 21]);
    both(`${C}δ 170.5, CH3-1/CH3-2: 21.0`, [170.5, 21]);
  });
  it('after a range of shifts', () => {
    const t = `${C}δC76 – 77.5, C1: 170.5`;
    expect(peaks(t).map((p) => [p.shift, p.end])).toEqual([[76, 77.5], [170.5, null]]);
    expect(parsePeakLists(t)[0].peaks.map((p) => [p.lo, p.hi])).toEqual([[76, 77.5], [170.5, 170.5]]);
    // (a number a label may have is one)
    both(`${C}δC32 – 33.1, C1: 38.2, C2: 27.4`, [33.1, 38.2, 27.4]);
    both(`${C}δC C1 – 142.1; C 2 – 22.4`, [142.1, 22.4]);
    // (labels in order are labels, however large)
    both(`${C}δC45 – 171.3, C46 – 60.5`, [171.3, 60.5]);
  });
  it('with decimal commas and a space in each label', () => {
    both(`${C}δ C 1: 93,70 (2C), C 2: 80,74, C 3: 21,44`, [93.7, 80.74, 21.44]);
  });
  it('go on after a name with a digit at its end', () => {
    both(`${C}δ 170, 128, 1,2-Dichloroethane-d4 43, 21`, [170, 128, 43, 21]);
    both(`${C}δ 170, 128, 1,2-Dichloroethane 43, 21`, [170, 128, 43, 21]);
    both(`${C}δ 170, 128, 1,2-Dichloroethane(43), 21`, [170, 128, 43, 21]);
  });
});

describe('Typed NMR reports ▸ other numbers', () => {
  it('of a rotation with raised digits after [a]', () => {
    for (const rotation of ['[a]²⁰D 25.3', '[a]²⁰_D 25.3', '[α]²⁰D 25.3', '[a]20D 25.3']) both(`${C}δ 170.5, 21.0; ${rotation} (c 1.0, CHCl3)`, [170.5, 21]);
  });
  it('of a small third solvent', () => {
    both('13C NMR (101 MHz) CDCl3/CD3OD/D2O 80.0:20.0:0.1 170.5, 21.0', [170.5, 21]);
    // (a larger one is the first shift)
    both('13C NMR (101 MHz) CDCl3/CD3OD 80.0:20.0:77.0, 170.5, 21.0', [77, 170.5, 21]);
  });
});

describe('Typed NMR reports ▸ couplings', () => {
  it('are all read with semicolons, commas and an Hz each', () => {
    for (const j of ['8.0 Hz, 2.0 Hz; 1.0 Hz', '8.0 Hz; 2.0 Hz, 1.0 Hz', '8.0, 2.0 Hz; 1.0 Hz', '8.0; 2.0; 1.0 Hz', '8.0 Hz, 2.0 Hz, 1.0 Hz', '8,0 Hz, 2,0 Hz; 1,0 Hz']) {
      const t = `${H}δ 7.26 (ddd, J = ${j}, 1H)`;
      expect([t, parsePeakLists(t)[0].peaks[0].j, js(t)]).toEqual([t, [8, 2, 1], [8, 2, 1]]);
    }
  });
  it('are both read when they are equal', () => {
    expect(parsePeakLists(`${H}δ 7.26 (ddd, J = 13.1 Hz, 13.1 Hz, 7.4 Hz, 1H)`)[0].peaks[0].j).toEqual([13.1, 13.1, 7.4]);
  });
  it('of the literature are left out however they are written', () => {
    for (const [start, own, lit] of [
      ['δ ', '7.26 (d, J = 8.0 Hz, 1H)', ' [lit. δ 7.30 (d, J = 88.1 Hz)]'], ['δ ', '7.26 (d, J = 8.0 Hz, 1H)', ' (lit. δ 7.30, d, J = 88.1 Hz)'],
      ['δ ', '7.26 (d, J = 8.0 Hz, 1H)', ', lit. δ 7.30 (d, J(H,H) = 88.1 Hz)'], ['δ ', '7,26 (d, J = 8,0 Hz, 1H)', ', lit. δ 7,30 (d, J = 88,1 Hz)']])
      expect([lit, js(`${H}${start}${own}${lit}, 2.10 (s, 3H)`)]).toEqual([lit, [8]]);
    expect(js('𝛿 7.26 (d, J = 8.0 Hz, 1H), 2.10 (s, 3H); lit. 𝛿 7.30 (d, J = 88.1 Hz), 2.12 (s)')).toEqual([8]);
    expect(js(`${H}δ 7.26 (d, J = 8.0 Hz, 1H) [reported δ 7.30 (d, J = 88.1 Hz)]`)).toEqual([8]);
    expect(js(`${H}δ 7.26 (d, J = 8.0 Hz, 1H); cf. δ 7.30 (d, J = 88.1 Hz)`)).toEqual([8]);
    // (those after the comparison are still the report's own)
    expect(js(`${H}δ 7.26 (d, J = 8.0 Hz, 1H) [lit. δ 7.30 (d, J = 88.1 Hz)], 2.10 (d, J = 6.5 Hz, 3H)`)).toEqual([8, 6.5]);
  });
});

describe('Typed NMR reports ▸ literature values after labeled shifts', () => {
  it('do not take the place of the measured ones', () => {
    both(`${C}C-1 (155.55), C-2 (124.99); lit. δ 155.57, 125.01`, [155.55, 124.99]);
    both(`${C}δ C1 (155.55), C2 (124.99), C3 (60.10), lit. δ 155.57, 125.01, 60.12`, [155.55, 124.99, 60.1]);
    // (a coupling in the last label's bracket is no shift of the list, whichever way the list goes)
    both(`${C}δ 30.1, 160.1, C-3 (60.2, d, J = 21.3 Hz), lit. δ 30.2, 160.2, 60.3`, [30.1, 160.1, 60.2]);
    both(`${C}C 1 (155.55), C 2 (124.99); lit. δ 155.57, 125.01`, [155.55, 124.99]);
  });
});

describe('Typed NMR reports ▸ labels of groups, half counts and lists of whole numbers', () => {
  it('a group\'s label with its shift in brackets in decimal commas', () => {
    both(`${H}δ H-2 (7,26, 2H, d), CH3-7 (2,31, 3H, s)`, [7.26, 2.31]);
    both(`${C}δ CH2-3 (28,5), CH3-7 (21,0)`, [28.5, 21]);
  });
  it('a count with a decimal', () => {
    both(`${H}δ H-2 (7.26, 1.0H, d), H-3 (6.85, 0.5H, s)`, [7.26, 6.85]);
  });
  it('comma labels with whole-number and decimal shifts together', () => {
    both(`${C}δ C1, 14, C2, 21, C3, 28.5, C4, 35.2`, [14, 21, 28.5, 35.2]);
    both(`${C}δ C1, 14.5, C2, 21.2, C3, 18, C4, 25`, [14.5, 21.2, 18, 25]);
  });
  it('a whole-number shift with its coupling, spaced later labels and a heading\'s letter before the colon', () => {
    both(`${C}δ C 63 (21.5, J = 3.0 Hz), 128.4`, [63, 128.4]);
    both(`${C}δC 31 – 170.5, C 32 – 128.4`, [170.5, 128.4]);
    both(`${C}δC: C1 (170.5), C2 (128.4)`, [170.5, 128.4]);
  });
});

describe('Typed NMR reports ▸ long texts', () => {
  it('of repeated labels are read in one pass', () => {
    for (const part of ['C 1 (', 'C-1/C-2,', 'C-1 (170,5, ', 'δ C C1: ', '8.0 Hz, ', 'J = 8.0 Hz, 2.0 Hz; ', 'lit. δ 7.30 (C1 (', '1,2-Dichloroethane-d4 ', 'C1, 14, ']) {
      const t = `${C}δ ${part.repeat(3000)}`, t0 = performance.now();
      check(t); si(t); js(t);
      expect([part, performance.now() - t0 < 4000]).toEqual([part, true]);
    }
  });
});
