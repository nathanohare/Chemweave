// Typed NMR reports in less common forms: labels joined to shifts, ranges, literature values and the data beside a list. Every report here is made up for
// the test (no source needed: its numbers only have to come back as they were typed).
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { couplings, peaks } from '../src/si/nmr';

const C = '13C NMR (101 MHz, CDCl3) ', H = '1H NMR (400 MHz, CDCl3) ';
type Shift = number | [number, number];
const plain = (lo: number, hi: number): Shift => (lo === hi ? lo : [lo, hi]);
const check = (t: string): Shift[][] => parsePeakLists(t).map((l) => l.peaks.map((p) => plain(p.lo, p.hi)));
const si = (t: string): Shift[] => peaks(t).map((p) => plain(Math.min(p.shift, p.end ?? p.shift), Math.max(p.shift, p.end ?? p.shift)));
/** Both readers find just these shifts, as one list. */
const both = (t: string, shifts: Shift[]): void => { expect([t, check(t), si(t)]).toEqual([t, [shifts], shifts]); };

describe('Typed NMR reports in less common forms', () => {
  it('labels joined to whole-number shifts, with commas or glued to them, are read past', () => {
    both(`${C}δ C1 81,3, C2 21,0`, [81.3, 21]);
    both(`${C}C-1 81,3, C-2 21,0`, [81.3, 21]);
    both(`${C}δ C1, 14, C2 (21.0)`, [14, 21]);
    both(`${C}δ C1 (170)`, [170]);
    both(`${C}δ C=O (170), CH3 (21)`, [170, 21]);
    both(`${C}δ C=O (176,0), CH3 (21,0)`, [176, 21]);
    both(`${C}δC C-1a – 98,44, C-2 – 70,12`, [98.44, 70.12]);
    both(`${C}δC C-1a – 98.44, C-2 – 70.12`, [98.44, 70.12]);
    both(`${C}δ 170, 128, 1,2-Dichloroethane(43), 21`, [170, 128, 43, 21]);
    both(`δC 170.5, 128.4, 21.0`, [170.5, 128.4, 21]);
    both(`δC C1 (170), C2 (128)`, [170, 128]);
    both(`δC 170, 128, 21`, [170, 128, 21]);
    both(`13C NMR, CDCl3, 101 MHz: 170.5, 128.4, 21.0`, [170.5, 128.4, 21]);
    both(`NMR 13C (101 MHz, CDCl3) δ 170.5, 128.4, 21.0`, [170.5, 128.4, 21]);
    both(`RMN 13C (101 MHz, CDCl3) δ 170,5, 128,4, 21,0`, [170.5, 128.4, 21]);
    both(`${H}δ 5,32 (s, 1H); 1,27 (s, 3H)`, [5.32, 1.27]);
    both(`${C}C1170,5, C2 128,4`, [170.5, 128.4]);
    both(`${C}δC14, 22, C15, 28`, [22, 28]);
  });
  it('several shifts in one bracket are all read', () => {
    both(`${C}δ ArC (140.2, 128.4, 2C)`, [140.2, 128.4]);
    both(`${C}δ ArC (140,2, 128,4, 2C), CH3 (21,0)`, [140.2, 128.4, 21]);
    both(`${C}ArC (140.2, 128.4), 21.0`, [140.2, 128.4, 21]);
    both(`${C}δ 170.5, CH3 (14.1, 8.5)`, [170.5, 14.1, 8.5]);
    both(`${C}δ Cp* (95.4, 9.8), 21.0`, [95.4, 9.8, 21]);
    both(`13C NMR (101 MHz, CDCl3, assigned by HMBC) δ ArC (140.2, 128.4), 21.0`, [140.2, 128.4, 21]);
  });
  it('ranges in words, with a letter or with no details are read whole', () => {
    both(`${H}δ 8.50–6.00, 2.10 (s, 3H)`, [[6, 8.5], 2.1]);
    both(`${H}δ 7.26 to 7.20 (m, 2H), 2.10 (s, 3H)`, [[7.2, 7.26], 2.1]);
    both(`${H}δ 7.26–7.20 m (2H), 2.10 (s, 3H)`, [[7.2, 7.26], 2.1]);
    both(`${H}δ 7.26–7.20 m, 5.10 (s, 1H), 2.10 (s, 3H)`, [[7.2, 7.26], 5.1, 2.1]);
  });
  it('whole numbers after a shift with its group are read', () => {
    both(`${C}δ 170 (C=O), 128, 60, 21`, [170, 128, 60, 21]);
    both(`${C}δ 170.5 (C=O), 128, 60, 21`, [170.5, 128, 60, 21]);
  });
  it('solvents, other data and coupled partners are no shifts', () => {
    both(`${H}δ 7.26 (d, J = 8.0 Hz, 1H) [2.10], 2.10 (s, 3H)`, [7.26, 2.1]);
    both(`${C}δ 170.5 [2.10], 21.0`, [170.5, 21]);
    both(`${C}δ 170.5 (C=O) [H-2, 3.4], 128.4`, [170.5, 128.4]);
    both(`${C}δ 170.5, 128.4, Acetone (206.3)`, [170.5, 128.4]);
    both(`${C}δ 170.5, 128.4, 21.0, Minor (169.5)`, [170.5, 128.4, 21]);
    both(`${C}δ 170.5, 128.4, 21.0; HPLC (12.4, 13.5)`, [170.5, 128.4, 21]);
    both(`${C}δ 170.5, 128.4, 21.0; DEPT (128.4, 21.0)`, [170.5, 128.4, 21]);
    both(`${C}δ 170.5, 128.4, 21.0; J (12.4, 13.5)`, [170.5, 128.4, 21]);
    both(`${C}δ 170.5, 128.4, 21.0; HMBC (128.4, 21.0)`, [170.5, 128.4, 21]);
    both(`${C}δ 170.5, 21.0, Acetone (206.3, 29.8)`, [170.5, 21]);
    both(`${C}δ 170.5, 21.0, DMSO (39.5 ppm, 40.1 ppm)`, [170.5, 21]);
  });
  it('the literature is left out in more forms', () => {
    both(`${C}δ 21.4, 19.2, lit. C2 (21.0), C3 (19.0)`, [21.4, 19.2]);
    both(`${C}δ 170.5, lit. 168, 128.4`, [170.5, 128.4]);
    both(`${C}lit. δ 170.5, 128.4, found δ 170.9, 128.8`, [170.9, 128.8]);
    both(`${H}lit. δ 7.30 (s, 1H), 2.12 (s, 3H), found δ 7.26 (s, 1H), 2.10 (s, 3H)`, [7.26, 2.1]);
    both(`${C}δ 170.5, 60.5; lit. 171.0 ppm; 60.9 ppm`, [170.5, 60.5]);
    both(`${C}δ 170.5, 60.5; lit. 171.0; 60.9`, [170.5, 60.5]);
    both(`${C}lit. (ref. 12) δ 170.9, 60.9; found δ 170.5, 60.5`, [170.5, 60.5]);
    both(`${C}lit. ref. 12 δ 170.9, 60.9; found δ 170.5, 60.5`, [170.5, 60.5]);
    both(`${C}δ 170.5, −3.4, 60.5; lit. 171.0; −3.5; 60.9`, [170.5, -3.4, 60.5]);
    both(`${C}δ 170.5, 60.5; lit. 171.0; 61`, [170.5, 60.5]);
  });
  it('a remark after the list adds no shift', () => {
    both(`${C}δ 170.5 (C2), 128.4, 21.0; C1 (15) was assigned`, [170.5, 128.4, 21]);
  });
  it('whole numbers in square brackets and straight after the header too, a proton list\'s as they were', () => {
    both(`${C}C1 (184), C2 (168), C3 (115)`, [184, 168, 115]);
    both(`${C}C=O [184], OMe (146), CH 95`, [184, 146, 95]);
    expect(check(`${C}δ 170.5, 21.0. ${H}δ 7.26 (s, 1H), OH (15), CH3 (3)`)).toEqual([[170.5, 21], [7.26]]);
  });
  it('a word after a shift takes nothing away, and a remark adds nothing', () => {
    expect(si(`${C}170.5, C2 (128) br, C3 (21) br`)).toEqual([170.5, 128, 21]);
    both(`${C}δ 170, 128, 21, C=O (165) not observed`, [170, 128, 21]);
    expect(si(`${C}δ 170, 51, C3 (21) is broad`)).toEqual([170, 51, 21]);
    // (a heading glued to its first shift is no label)
    expect(si(`13C NMR (101 MHz, CDCl3) δC170.5, C2 128.4, C3 21.0`)).toContain(170.5);
    expect(check(`13C NMR (101 MHz, CDCl3) δC170.5, C2 128.4, C3 21.0`)[0]).toContain(170.5);
    both(`${C}δ 170, 128, 21; C1 (150) was assigned by HMBC.`, [170, 128, 21]);
    expect(check(`${C}δ 170, 128, 30, 21; CH3 (1), CH2 (2)`)).toEqual([[170, 128, 30, 21]]);
    both(`${C}δ 170, 128. Purity: CO (95)`, [170, 128]);
    expect(si(`${C}δ 170.5, 128.4. CHN (calcd, found): C (65.20, 65.41); H (5.10, 5.22)`)).toEqual([170.5, 128.4]);
  });
  it('the compound\'s own groups and isomer stay, and a proton\'s shift beside a carbon\'s is none', () => {
    expect(check(`${C}δ Major (170.5, 60.2)`)).toEqual([[170.5, 60.2]]);
    expect(check(`${C}δ Pyridine (150.1, 124.0, 136.2), 21.0`)).toEqual([[150.1, 124, 136.2, 21]]);
    both(`${C}δ 128.4, OMe (55.3, 3.80)`, [128.4, 55.3]);
    both(`${C}δ 128,4, OMe (3,80, 55,3)`, [128.4, 55.3]);
    both(`${H}δ 7.26 (s, 1H), 2.10 (s, 3H); 1,2-Dichloroethane(5) was used`, [7.26, 2.1]);
  });
  it('longer and other forms of the same', () => {
    both(`${C}C1170,5, C2 128,4, C3 21,0`, [170.5, 128.4, 21]);
    both(`${C}δ C1170.5, C2128.4`, [170.5, 128.4]);
    both(`${C}C181,3, C2 128,4`, [81.3, 128.4]);
    both(`13C NMR (101 MHz, CDCl3, int. Std) δ ArC (140.2, 128.4), 21.0`, [140.2, 128.4, 21]);
    both(`${C}δ 170.9, 128.8; lit. δ 170.5, 128.4, found δ 170.9, 128.8`, [170.9, 128.8]);
    both(`${H}δ 7.26 d (J = 8.0 Hz, 1H), 2.10 s (3H)`, [7.26, 2.1]);
    both(`${H}δ 7.26 to 7.20 (dd, 2H)`, [[7.2, 7.26]]);
    both(`${H}δ 7,26–7,20 m, 2,10 (s, 3H)`, [[7.2, 7.26], 2.1]);
    expect(check(`${H}δ 7.26–7.20 m,\n2.10 s, 1.00 s.`)).toEqual([]);
    expect(couplings(`${H}δ 7.26 (m, 400 Hz, J = 2.0 Hz, 1H)`).map((c) => c.value)).toEqual([2]);
  });
  it('a coupling with no J before one that has it is read', () => {
    expect(couplings(`${H}δ 7.26 (dd, 7.5 Hz, J = 2.0 Hz, 1H)`).map((c) => c.value)).toEqual([7.5, 2]);
    expect(parsePeakLists(`${H}δ 7.26 (dd, 7.5 Hz, J = 2.0 Hz, 1H)`)[0].peaks[0].j).toEqual([7.5, 2]);
  });
  it('a range with no bracket is read whatever another list has', () => {
    expect(check(`${H}δ 7.26–7.20 m, 2.10 (s, 3H). Retention 2.5 s, 3 mL`)).toEqual([[[7.2, 7.26], 2.1]]);
  });
  it('the solvent named with its shift in the header stays', () => {
    expect(parsePeakLists('1H NMR (400 MHz, CDCl3 (7.26 ppm) as internal standard) δ 7.26 (s, 1H)')[0].solvent).toBe('CDCl3');
  });
});
