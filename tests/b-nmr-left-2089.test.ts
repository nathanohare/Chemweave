// Typed NMR reports: what the two readers (Check NMR Data and the SI Project) still read wrongly after the third part of the
// report fixes. Every report here is made up for the test; its numbers only have to come back as they were typed.

import { describe, it, expect } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peaks, couplings } from '../src/si/nmr';

const C = '13C NMR (101 MHz, CDCl3) ', H = '1H NMR (400 MHz, CDCl3) ';
const check = (t: string): number[][] => parsePeakLists(t).map((l) => l.peaks.map((p) => p.value));
const si = (t: string): number[] => peaks(t).map((p) => p.shift);
/** Both readers find just these shifts, as one list. */
const both = (t: string, shifts: number[]): void => { expect([t, check(t), si(t)]).toEqual([t, [shifts], shifts]); };

describe('Typed NMR reports ▸ literature values', () => {
  it('are left out however they are written', () => {
    for (const lit of ['lit. δ 5.32~5.35', 'lit. δ 5.32 ppm–5.35 ppm', 'lit. δ 5.32–δ 5.35', 'lit. δ 5.32 to δ 5.35', 'lit. δ 5.32 and 5.35', 'lit. δ: 5.32', 'lit. δ = 5.32', 'lit δ 5.32', 'Lit: 5.32', 'lit. δH 5.32', 'lit. 5.32'])
      both(`${H}δ 5.30 (s, 1H), ${lit} (m, 1H), 2.10 (s, 3H)`, [5.3, 2.1]);
    for (const lit of ['lit δ 171.5, 60.7', 'Lit: 171.5, 60.7', 'lit. δC 171.5, 60.7', 'lit. 171.5, 60.7']) both(`${C}δ 171.4, 60.5; ${lit}`, [171.4, 60.5]);
    both(`${C}δ 171.4, 60.5, in agreement with the lit. in CDCl3: δ 171.6, 60.8, 14.3`, [171.4, 60.5]);
  });
  it('take no measured shift with them', () => {
    // (a number too far from the literature's to end one multiplet is the list's own next shift)
    both(`${H}δ 5.30 (s, 1H), lit. δ 5.32 and 2.10 (s, 3H)`, [5.3, 2.1]);
    both(`${H}δ 7.26 (s, 1H), 2.10 (s, 3H), as in the literature. δ 1.25 (s, 9H)`, [7.26, 2.1, 1.25]);
    both(`${H}δ 5.30 (s, 1H), lit. δ 5.32 – 4.50 (s, 1H)`, [5.3, 4.5]);
    both(`${H}δ 5.30 (s, 1H), lit. δ 7.80–6.50 (m, 5H), 2.10 (s, 3H)`, [5.3, 2.1]);
    // (compared with the shift just before it, not with the whole list)
    both(`${H}δ 7.26 (s, 1H), consistent with lit. δ 7.30, 2.10 (s, 3H), 1.25 (s, 9H)`, [7.26, 2.1, 1.25]);
    both(`${C}δ 171.4, 60.5, lit. δC 171.0, 60.1, 14.0`, [171.4, 60.5]);
    // (a second compound's list with a header of its own)
    expect(check('δC (101 MHz, CDCl3) 128.4. Compound 4: known, lit. δH (400 MHz, CDCl3) 5.30 (s, 1H), 2.10 (s, 3H)')).toEqual([[128.4], [5.3, 2.1]]);
    expect(check('1H NMR (400 MHz, CDCl3) δH 7.26 (s, 1H); lit. δH 7.30 (s, 1H). δC 171.4, 60.5')).toEqual([[7.26], [171.4, 60.5]]);
  });
  it('leave a list with no δ of its own as it is', () => {
    both('1H NMR (400 MHz, CDCl3): 7.26 (s, 1H), 2.10 (s, 3H); lit. δH 7.30, 2.12.', [7.26, 2.1]);
    both('13C NMR (101 MHz, CDCl3) 171.4, 60.5; lit. δC 171.5, 60.7', [171.4, 60.5]);
    both('13C NMR (101 MHz, CDCl3): 62.7. Lit. 63.0', [62.7]);
  });
  it('never take the next list of the text with them', () => {
    const list = `${H}δ 7.26 (m, 5H), 3.70 (s, 3H), 2.10 (s, 3H)`, next = '13C NMR (101 MHz, CDCl3) δ 171.5, 128.4, 21.0';
    for (const between of ['; mp 120–121 °C; lit. 119.5–121 °C, ', '; Rf 0.35 (hexanes/EtOAc 4:1); lit. 0.40, ', '; lit. δH 7.25, 3.71, 2.11 ', ', in agreement with the lit. in CDCl3 7.25, 3.71, 2.11 ', ', lit. δH 7.25, '])
      expect([between, check(`${list}${between}${next}`)]).toEqual([between, [[7.26, 3.7, 2.1], [171.5, 128.4, 21]]]);
    expect(couplings(`${list}; mp 120 °C; lit. 119.5–121 °C, 13C NMR (101 MHz, CDCl3) δ 162.5 (d, J = 245.0 Hz)`).map((c) => c.value)).toEqual([245]);
  });
  it('compared with one shift in the list leave the shifts after it', () => {
    both(`${H}δ 7.30 (m, 2H), 7.26 (m, 3H), lit. δ 7.29, 3.70 (s, 3H), 2.10 (s, 3H)`, [7.3, 7.26, 3.7, 2.1]);
    both(`${H}δ 7.30 (m, 2H), 7.26 (m, 3H), lit. δH 7.29, 3.70 (s, 3H), 2.10 (s, 3H)`, [7.3, 7.26, 3.7, 2.1]);
    both(`${H}δ 4.15 (q, J = 7.1 Hz, 2H), cf. lit. δ 4.12 and 4.05 (t, J = 6.7 Hz, 2H), 1.25 (t, J = 7.1 Hz, 3H)`, [4.15, 4.05, 1.25]);
  });
  it('in square brackets are left out', () => {
    both(`${C}δ 171.4 [lit. δ 171.5], 60.5`, [171.4, 60.5]);
    both(`${H}δ 5.30 (s, 1H) [lit. δ 5.32 (s, 1H)], 2.10 (s, 3H)`, [5.3, 2.1]);
  });
});

describe('Typed NMR reports ▸ 13C lists', () => {
  it('go on after a shift over 260 with a word before it', () => {
    both(`${C}δ 128.4, 21.0 and 340.4, 14.2`, [128.4, 21, 340.4, 14.2]);
    both(`${C}δ 220.1, NHC 280.3, 128.4`, [220.1, 280.3, 128.4]);
    both(`${C}δ 170.5, carbene 285.0, 128.4`, [170.5, 285, 128.4]);
    // (another datum still ends the list)
    both(`${C}δ 170.5, 128.4; ESI 311.2, 333.2, 105.0`, [170.5, 128.4]);
    both(`${C}δ 170.5, 128.4; MW 310.4, 120.1`, [170.5, 128.4]);
    both(`${C}δ 171, 128, 21; 310 (M+), 105, 77`, [171, 128, 21]);
  });
  it('with a raised mass number in the heading keep their decimal commas', () => {
    expect(si('Rf = 0.35. RMN de ¹³C (101 MHz, CDCl3) δ 171,4, 60,5')).toEqual([171.4, 60.5]);
  });
  it('are read past their labels', () => {
    both(`${C}δ C-1 (170,5 ppm, CH2), C-2 (60,5 ppm, CH3)`, [170.5, 60.5]);
    both(`${C}δ C1 (170.5 ppm, 2C), C2 (60.5, 1C)`, [170.5, 60.5]);
    both(`${C}δC1, 14, C2, 21, C3, 60.5`, [14, 21, 60.5]);
    both(`${C}δC1, 171.4, C2, 60`, [171.4, 60]);
    // (the heading's C before a first shift, a label only after it)
    expect(si(`${C}δC14, 22, C3, 31`)).toEqual([14, 22, 31]);
    expect(si(`${C}δC14, 22, C31, 128`)).toEqual([14, 22, 128]);
    // (a compound's code is no label)
    both('13C NMR of compound A1 (25.0, TFA salt) (101 MHz, CDCl3): 170.5, 60.5', [170.5, 60.5]);
  });
  it('end at an optical rotation and at a mass', () => {
    expect(si(`${C}δ 170.5, 128.4, 21.0; α²⁰D +25.3`)).toEqual([170.5, 128.4, 21]);
    expect(si(`${C}δ 170.5, 128.4, 21.0; 298.2 [M+H]+, 120.1`)).toEqual([170.5, 128.4, 21]);
  });
  it('are read past the locants of a name with a capital', () => {
    both(`${C}δ 170, 128, 1,2-Dichloroethane 43, 21`, [170, 128, 43, 21]);
    expect(si(`${C}δ 170, 128, 43,21-Bis 14`)).toEqual([170, 128, 43, 21, 14]);
  });
  it('before their header are read whole', () => {
    both('13C NMR C1 (170.5, C=O), C2 (60.5, CH2) (101 MHz, CDCl3)', [170.5, 60.5]);
    both('13C NMR C1 (170.5), C2 (60.5) (101 MHz, CDCl3)', [170.5, 60.5]);
  });
});

describe('Typed NMR reports ▸ labels and couplings', () => {
  it('a label with its shift and details in brackets, and a label with brackets of its own', () => {
    both(`${H}δ H-2 (7.26, d, J = 8.0 Hz), H-3 (6.85, d, J(H,H) = 8.0 Hz)`, [7.26, 6.85]);
    expect(parsePeakLists(`${H}δ H-2 (7.26, d, J = 8.0 Hz)`)[0].peaks[0]).toMatchObject({ mult: 'd', j: [8] });
    both(`${C}δ 170 ((C=O) ester), 128 (2C), 21`, [170, 128, 21]);
  });
  it('couplings with semicolons and commas are all read, and the literature\'s are not', () => {
    const t = `${C}δ 160.5 (dd, J = 245.0; 21.0, 8.0 Hz), 128.4`;
    expect(parsePeakLists(t)[0].peaks[0].j).toEqual([245, 21, 8]);
    expect(couplings(t).map((c) => c.value)).toEqual([245, 21, 8]);
    expect(couplings(`${H}δ 7.26 (d, J = 8.0 Hz, 1H); lit. δ 7.30 (d, J = 8.3 Hz, 1H)`).map((c) => c.value)).toEqual([8]);
  });
  it('couplings stay where a literature word stands before the list', () => {
    expect(couplings('1H NMR (400 MHz, CDCl3), in agreement with lit.: δ 7.26 (d, J = 8.0 Hz, 2H)').map((c) => c.value)).toEqual([8]);
    expect(couplings('mp 120 °C; lit. 121.5 °C, 1H NMR (400 MHz, CDCl3) δ 7.26 (d, J = 8.0 Hz, 2H)').map((c) => c.value)).toEqual([8]);
  });
  it('long texts of these forms are read in one pass', () => {
    for (const part of ['lit. δ 5.32 to ', '; lit. δH 5.32 ', 'ligand 285.0, ', 'lit in ', 'C1, 14, ', '1,2-', '[lit. ', 'J = 8; ', 'C1 (170,5, ']) {
      const from = performance.now();
      const t = `${C}δ 170.5, ${part.repeat(4000)}`;
      check(t); si(t); couplings(t);
      expect(performance.now() - from, part).toBeLessThan(4000);
    }
  });
});
