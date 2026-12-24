// Typed NMR reports: more ways the literature values, labels and the data after a list are written. Every report here is made up for the
// test (no source needed: its numbers only have to come back as they were typed).
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { couplings, peaks } from '../src/si/nmr';

const C = '13C NMR (101 MHz, CDCl3) ', H = '1H NMR (400 MHz, CDCl3) ';
const check = (t: string): number[][] => parsePeakLists(t).map((l) => l.peaks.map((p) => Number(p.value.toFixed(3))));
const si = (t: string): number[] => peaks(t).map((p) => p.shift);
/** Both readers find just these shifts, as one list. */
const both = (t: string, shifts: number[]): void => { expect([t, check(t), si(t)]).toEqual([t, [shifts], shifts]); };

describe('Typed NMR reports ▸ the literature', () => {
  it('its values are left out in more forms', () => {
    both(`${H}lit. δ 7.30 (d, J = 88.1 Hz); found δ 7.26 (d, J = 8.0 Hz, 1H), 2.10 (s, 3H)`, [7.26, 2.1]);
    expect(couplings(`${H}lit. δ 7.30 (d, J = 88.1 Hz); found δ 7.26 (d, J = 8.0 Hz, 1H)`).map((c) => c.value)).toEqual([8]);
    both(`${H}δ 5.30 (s, 1H), 2.10 (s, 3H), reported: 5.32, 2.12`, [5.3, 2.1]);
    both(`${H}δ 5.30 (s, 1H), 2.10 (s, 3H), lit. (CDCl3, 400 MHz) 5.32, 2.12`, [5.3, 2.1]);
    both(`${C}δ 170,5; 128,4; 21,0; lit. 170,6; 128,5; 21,1`, [170.5, 128.4, 21]);
    both(`${C}δ 170.5, lit. 171, 128.4`, [170.5, 128.4]);
    both(`${C}δ 170,5, lit. 171, 128,4, 21,0`, [170.5, 128.4, 21]);
    both(`${C}δ 170.500, lit. 171, 128.400`, [170.5, 128.4]);
    both(`${C}δ 170,5, 128,4, lit. 14: 170,4, 128,3`, [170.5, 128.4]);
    both(`${C}δ 170.5, 128.4, lit. C2 (128.5)`, [170.5, 128.4]);
    both(`${C}δ 170.5, 128.4, lit. 14: 170.4, 128.3`, [170.5, 128.4]);
    both(`${H}δ 5,30 (s, 1H), 2,10 (s, 3H), reported: 5,32, 2,12`, [5.3, 2.1]);
    both(`${H}δ 5,30 (s, 1H), 2,10 (s, 3H), lit. (CDCl3, 400 MHz) 5,32, 2,12`, [5.3, 2.1]);
    both(`${C}δ 170.5 ppm, 128.4 ppm, lit. 14: 170.4 ppm, 128.3 ppm`, [170.5, 128.4]);
    both(`${C}δ 170.5 ppm, lit. 171, 128.4 ppm`, [170.5, 128.4]);
    // (one compared with the shift before it, the list going on after a semicolon)
    both(`${C}δ 170.5; lit. 170.6; 128.4; 21.0`, [170.5, 128.4, 21]);
  });
  it('the list’s own shifts after them stay', () => {
    both(`${C}δ 128.6; 128.4; lit. 128.6; 77.2; 21.0`, [128.6, 128.4, 77.2, 21]);
    both(`${H}δ 7.30 (d, J = 8.0 Hz, 2H); 7.22 (d, J = 8.0 Hz, 2H); lit. 7.30; 3.80 (s, 3H)`, [7.3, 7.22, 3.8]);
    both(`${C}δ 170.5 (C=O); 170.1 (C=O); lit. 170.4; 128.4; 21.0`, [170.5, 170.1, 128.4, 21]);
    both(`${C}δ 170.5 (lit. δ 171.0), 128.4, 21.0; observed δ`, [170.5, 128.4, 21]);
    const two = `${H}δ 7.26 (s, 1H), 2.10 (s, 3H), in agreement with lit. δ 7.30, 2.12. ${C}δ 170.5, 128.4; observed δ values are averages.`;
    expect([check(two), si(two)]).toEqual([[[7.26, 2.1], [170.5, 128.4]], [7.26, 2.1, 170.5, 128.4]]);
    expect(si(`${H}δ 7.60 (minor). Major isomer, reported: 7.26, 2.10`)).toEqual([7.6, 7.26, 2.1]);
  });
  it('the numbers of references are no shifts', () => {
    for (const t of [', see ref. 12, 13 and 14.', ', lit. 12–14.', '. Data match ref. 14.', '. These data are in accordance with ref. 21 and 22.']) both(`${C}δ 170.5, 128.4, 21.0${t}`, [170.5, 128.4, 21]);
    both(`${C}δ 170, 128, 21, lit. 12–14`, [170, 128, 21]);
    for (const t of ['; see ref. 12, 13', ', as in lit. 12, 13 and 14', ', lit. 12–14', '; ref. [12]']) both(`${C}δ 170.5, 128.4, 21.0${t}`, [170.5, 128.4, 21]);
  });
});

describe('Typed NMR reports ▸ labels', () => {
  it('less usual labels, and several before one shift, give the shift alone', () => {
    both(`${H}δ N(CH3)2 (2.95, s, 6H), 7-CH3 (2.35, s, 3H), 2×CH3 (1.35, s, 6H), =CH (5.35, s, 1H)`, [2.95, 2.35, 1.35, 5.35]);
    both(`${H}δ Cp* (1.80, s, 15H), 7.26 (d, 1H)`, [1.8, 7.26]);
    both(`${H}δ H 2/H 6 (7.26, 2H, d), 2.10 (s, 3H)`, [7.26, 2.1]);
    both(`${C}δ Cq 3 (99.0), C4 (21.0)`, [99, 21]);
    both(`${C}δ CH3-1, CH3-2 (21.0), C1 (170.5)`, [21, 170.5]);
    both(`${C}δ CH₃-1, CH₃-2 (21.0), C1 (170.5)`, [21, 170.5]);
    both(`${C}δ CH3-1,  CH3-2 (21.0),  C1 (170.5)`, [21, 170.5]);
    both(`${C}δ C-1 [170.5], C-2,6 [128.4], C-4 [21.0]`, [170.5, 128.4, 21]);
    both(`${C}δ C-1 [170.5], C-2,6,8 [128.4], C-4 [21.0]`, [170.5, 128.4, 21]);
    both(`${C}δ 170.5 ppm, 2 C, 97.0, 21.0`, [170.5, 97, 21]);
  });
  it('whole-number shifts in the brackets of labels are read', () => {
    both(`${C}δ C1 (170), C2 (128), C3 (21)`, [170, 128, 21]);
    // (after a ¹H list, whose own shifts have decimals; and with no δ, after a header with a frequency in decimals)
    for (const c of [`${C}δ`, '¹³C NMR (101 MHz, CDCl3) δ', '13C NMR (CDCl3, 100.6 MHz):']) {
      const two = `${H}δ 7.26 (s, 1H), 2.10 (s, 3H). ${c} C1 (170), C2 (128), C3 (21)`;
      expect([two, check(two), si(two)]).toEqual([two, [[7.26, 2.1], [170, 128, 21]], [7.26, 2.1, 170, 128, 21]]);
    }
    const words = `${H}δ 7.26 (s, 1H). ${C}δ 170.5 (C1), 128.4 (C2), 21.0; C1 (15), C2 (20) were assigned`;
    expect(check(words)[1].slice(0, 3)).toEqual([170.5, 128.4, 21]);
    both(`${C}δ C1, 14, C2, 21, C3, 28, 128, 170`, [14, 21, 28, 128, 170]);
  });
  it('a multiplicity after a range with no brackets', () => {
    expect(check(`${H}δ 7.26–7.20 m, 2.10 (s, 3H)`)).toEqual([[7.23, 2.1]]);
    expect(check(`${H}δ H-2 (7.26 to 7.20, 2H, m), 2.10 (s, 3H)`)).toEqual([[7.23, 2.1]]);
  });
  it('several shifts in one bracket, and a list that starts with a group and no δ', () => {
    both(`${C}δ C=O (170.5), ArC (140.2, 128.4), 21.0`, [170.5, 140.2, 128.4, 21]);
    both(`${C}C=O (176.0), CH3 (23.2)`, [176, 23.2]);
    // (a solvent's are none of the compound's)
    both(`${C}δ 170.5, DMSO (39.5, 40.1), 21.0`, [170.5, 21]);
    both(`${C}δ C=O (170.5 ppm), ArC (140.2 ppm, 128.4 ppm), 21.0 ppm`, [170.5, 140.2, 128.4, 21]);
    both(`${C}δ ArC [140.2, 128.4], aromatic (127.0; 126.1), 21.0`, [140.2, 128.4, 127, 126.1, 21]);
  });
  it('the numbers in the brackets of other data are no shifts', () => {
    for (const t of ['; HMBC: H2 (170.5, 128.4)', '; Acetone (206.3, 29.8)', '; Minor (169.8, 127.9)', '; HPLC: Rt (12.5, 14.3)', '; DEPT: CH (128.4, 127.9), CH3 (21.0, 14.1)', ', J (245.2, 21.0)']) expect(si(`${C}δ 170.5, 128.4, 21.0${t}`), t).toEqual([170.5, 128.4, 21]);
    both(`${C}δ 170.5, 128.4, 21.0; Found: C (73.15, 73.10)`, [170.5, 128.4, 21]);
    expect(si(`${H}δ 7.26 (s, 1H), HMBC: C2 (170.5, 128.4), 2.10 (s, 3H)`)).toEqual([7.26, 2.1]);
  });
  it('a carbon’s proton partners in square brackets are none of its list', () => {
    both(`${C}δ 170.5 [H-2, 3.4], 21.0 [2.10, 5.30]`, [170.5, 21]);
    both(`${C}δ 170.5 ppm [H-2, 3.4], 21.0 ppm [2.10, 5.30]`, [170.5, 21]);
  });
});

describe('Typed NMR reports ▸ what ends a list', () => {
  it('a rotation or an ion’s mass in more forms', () => {
    for (const t of ['. α_D^20 +25.3', '. α²⁵₄₀₅ +25.3', '. α^{20}_D +25.3', '. α(25 °C, 589 nm) +25.3', '; specific rotation +25.3', '. [a]²⁰₅₈₉ +25.3', '; (M+H)+ 123.0441', '; M+ 122.0368', '; ESI+ 123.0441']) both(`${C}δ 128.4, 21.0${t}`, [128.4, 21]);
    expect(check(`${C}δ 128.4 (C-F, (M+H)+ 123.0441), 21.0`)).toEqual([[128.4, 21]]);
    // (after decimal commas too)
    for (const t of ['. α²⁵₄₀₅ +25,3', '. α^{20}_D +25,3']) both(`${C}δ 128,4, 21,0${t}`, [128.4, 21]);
  });
  it('a rotation named with no value ends no list', () => {
    expect(si(`${H}δ 7.26 (s, 1H). No specific rotation was measured. ${C}δ 128.4, 21.0`)).toEqual([7.26, 128.4, 21]);
  });
});
