// no source needed: the shifts, couplings and solvents below are made-up numbers in the shape of a report's text; the tests are of how the text is read
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { headerSolventOf } from '../src/chem/nmr/known-peaks';
import { couplings, headerWritten, peaks, solventOf } from '../src/si/nmr';

const H = '1H NMR (400 MHz, CDCl3) δ ', C = '13C NMR (101 MHz, CDCl3) δ';
/** The shifts Check NMR Data and the SI Project read, list by list for the first. */
const checked = (t: string) => parsePeakLists(t).map((l) => l.peaks.map((p) => p.value));
const listed = (t: string) => peaks(t).map((p) => p.shift);
const both = (t: string, shifts: number[]) => { expect(checked(t), t).toEqual([shifts]); expect(listed(t), t).toEqual(shifts); };

describe('how NMR reports are read, second part', () => {
  it('an entry number with a temperature before the colon is no shift', () => {
    both('13C NMR (101 MHz, CDCl3) Entry 3, 25 °C: 170.5, 128.4', [170.5, 128.4]);
    both('13C NMR (101 MHz, CDCl3) δ entry 3, 25 °C: 170.5, 128.4', [170.5, 128.4]);
    // (a shift before the colon is one)
    expect(checked('13C NMR (101 MHz, CDCl3) isomer 170.5, 128.4, minor: 60.1')).toEqual([[170.5, 128.4, 60.1]]);
  });
  it('a list inside the header bracket is read', () => {
    both('13C NMR (101 MHz, CDCl3, δ 170.5 (C=O))', [170.5]);
    both('13C NMR (101 MHz, CDCl3, δ 170.5, 128.4)', [170.5, 128.4]);
    both('1H NMR (400 MHz, CDCl3, δ 7.26 (s, 1H), 2.10 (s, 3H))', [7.26, 2.1]);
    expect(parsePeakLists('1H NMR (400 MHz, CDCl3, δ 7.26 (s, 1H))')[0]).toMatchObject({ sf: 400, solvent: 'CDCl3' });
    // (never a reference's shift, or a header with its list after it)
    expect(listed('13C NMR (101 MHz, CDCl3, δ 77.16 as reference)')).toEqual([]);
    both('13C NMR (101 MHz, CDCl3, δ 77.2) δ 170.5, 21.0', [170.5, 21]);
    for (const ref of ['δ 77.0', 'δ 77.16, t', '; δ 77.0', 'δ 77.0 ppm']) both(`13C NMR (101 MHz, CDCl3, ${ref}) 170, 128, 60, 21.`, [170, 128, 60, 21]);
    for (const t of ['Figure S1. 13C NMR (101 MHz, CDCl3, δ 77.16) spectrum of 3a', '1H NMR (400 MHz, CDCl3, δ 7.26 (CHCl3))', '1H NMR (400 MHz, CDCl3, δ 0.00 (TMS))', '1H NMR (400 MHz, DMSO-d6, δ 2.50 (quint))']) expect([checked(t), listed(t)], t).toEqual([[], []]);
    // (nor with decimal commas, which a header's own commas can't be told from)
    expect(listed('13C NMR (101 MHz, CDCl3, δ 170,5, 128,4)')).toEqual([]);
    // (and up to the data after it)
    both('1H NMR (400 MHz, CDCl3, δ 7.26 (s, 1H), 2.10 (s, 3H)), HRMS found 200.1234', [7.26, 2.1]);
    both('13C NMR (101 MHz, CDCl3, δ 170.5, 128.4) [α]D 25.3 (c 1.0, CHCl3)', [170.5, 128.4]);
  });
  it('the locants of a solvent in a header with a δ are no shifts', () => {
    both('13C NMR (δ, ppm, 1,2,3-trichlorobenzene): 170.5, 128.4', [170.5, 128.4]);
  });
  it('the words chemical shift (ppm) in a header are no solvent', () => {
    expect(headerWritten('2H NMR (61 MHz, chemical shift (ppm), CHCl3) δ 7.26 (s)')).toBe('CHCl3');
  });
  it('CHCl3 beside D2O and another deuterated solvent is not taken for CDCl3', () => {
    expect(headerSolventOf('', 'D2O + CD3OD + CHCl3', true)?.solvent).toBe('D2O');
    expect(headerSolventOf('', 'CHCl3-d + D2O + CD3OD', true)?.solvent).toBe('CDCl3');
    expect(headerSolventOf('', 'D2O + CHCl3', true)?.solvent).toBe('CDCl3');
    expect(headerSolventOf('', 'd-CHCl3 + D2O', true)?.note).toBe(headerSolventOf('', 'CHCl3-d + D2O', true)?.note);
  });
  it('a whole-number shift before labeled ones is kept', () => {
    both(`${C} 14, C2: 128.4, C3: 170.5`, [14, 128.4, 170.5]);
    both(`${C}C 170, C2: 128.4`, [170, 128.4]);
    both(`${C}C 170, 128, C1″: 60`, [170, 128, 60]);
    both(`${C}C 170, C1–C3: 60`, [170, 60]);
    both(`${C} 170, C2: -1.5`, [170, -1.5]);
    // (the first of two labels of one shift is none)
    both(`${C}C1, C2: 128.4, C3: 60.1`, [128.4, 60.1]);
    both(`${C}C 1, C 2: 128.4`, [128.4]);
    both(`${C}C 2, C6: 129.0, C3, C5: 115.2`, [129, 115.2]);
    both(`${C}C 14, 22, C3: 31`, [14, 22, 31]);
    both(`${C} C10, C11 29.7; C12 14.1`, [29.7, 14.1]);
    expect(checked(`${C} C2, 6, 129.0, C4, 128.0`)).toEqual([[129, 128]]);
    both(`${C} C7 −5.2, C8 −4.9, C9 18.3`, [-5.2, -4.9, 18.3]);
    both(`${H.trim()} H1 – 7.26 (s, 1H), H2 – 3.50 (s, 2H)`, [7.26, 3.5]);
  });
  it('shifts after labels of every form are read', () => {
    both(`${C}C1 – 171.36, C2 – 60.5`, [171.36, 60.5]);
    both(`${C} C1 – 171, C2 – 60`, [171, 60]);
    both(`${C}C14 – 17.2, C15 – 22.6`, [17.2, 22.6]);
    for (const [a, b] of [['C1″:', 'C2″:'], ['C1–C3:', 'C4:'], ['CH3-1:', 'CH2-2:']]) both(`${C} ${a} 171, ${b} 60`, [171, 60]);
  });
  it('labels with a comma after them are no shifts', () => {
    both(`${C}C1, 171.36, C2, 60.5`, [171.36, 60.5]);
    both(`${C} C1, 171.36, C2, 60.5`, [171.36, 60.5]);
    both(`${C}C1, 171.36 (C=O), C2, 60.5`, [171.36, 60.5]);
  });
  it('a range from low to high right after δC is one', () => {
    expect(peaks(`${C}C76 – 77.5 (m), 21.0`).map((p) => [p.shift, p.end])).toEqual([[76, 77.5], [21, null]]);
    expect(peaks(`${C}C20 – 21.5 (m), 14.0`)[0]).toMatchObject({ shift: 20, end: 21.5 });
    for (const w of ['C20 – 30 (m), 14.0', 'C20 – 29.7 (m), 14.0']) expect(peaks(`${C}${w}`)[0].shift, w).toBe(20);
    both(`${C} C5 – 9.8, 128.4`, [9.8, 128.4]);
  });
  it('couplings with an uncertainty on some, or with decimal commas, are all read', () => {
    for (const [j, v] of [['8.0(2), 2.0, 1.5', [8, 2, 1.5]], ['8,0(2), 3,1(1)', [8, 3.1]]] as const) {
      const t = `${H}7.26 (dd, J = ${j} Hz, 1H), 2.10 (s, 3H)`;
      expect(parsePeakLists(t)[0].peaks[0].j, t).toEqual(v);
      expect(couplings(peaks(t)[0].details).map((x) => x.value), t).toEqual(v);
    }
  });
  it('couplings with uncertainties after an unclosed bracket are no peaks', () => {
    both(`${H}3.50 (dd, J = 8.0 Hz, 2.0(1), 1.5(1) Hz, 2H, 1.20 (s, 3H)`, [3.5, 1.2]);
  });
  it('a shift glued to a solvent ratio is kept, and ratios of three with slashes are none', () => {
    both('13C NMR (101 MHz) CDCl3/CD3OD 9.5:0.5:77.0, 21.0', [77, 21]);
    both('13C NMR (101 MHz) CDCl3/CD3OD/D2O 9.5/0.5/0.1 77.0, 21.0', [77, 21]);
    both('13C NMR (101 MHz) CDCl3/CD3OD/D2O 9.5:0.5:90.0 77.0, 21.0', [77, 21]);
    both('13C NMR (101 MHz) CDCl3/CD3OD/D2O 0.5:0.5:9.0 170.5', [170.5]);
    both('13C NMR (101 MHz) CDCl3/CD3OD 70.5/29.5/21.0, 128.4', [21, 128.4]);
    both('13C NMR (101 MHz) CDCl3/CD3OD 9,5:0,5:77,0, 21,0', [77, 21]);
  });
  it('a ratio written ratio of 3:1, or 100:1 before its solvents, is no shift', () => {
    both(`${C} 170.5, 21.0, ratio of 3:1`, [170.5, 21]);
    both('13C NMR (101 MHz, CDCl3) in a ratio of 3:1: 170.5, 128.4', [170.5, 128.4]);
    both('13C NMR (101 MHz) 100:1 CDCl3/CD3OD 170.5, 21.0', [170.5, 21]);
  });
  it('the solvent of a comparison with cf. or lit. alone is not the sample\'s', () => {
    for (const w of ['cf.', 'lit.', 'cf. lit.']) expect(solventOf(`1H NMR (400 MHz) ${w} CDCl3: δ 7.26 (s, 1H)`), w).toBe('');
    expect(solventOf('1H NMR (400 MHz) CDCl3: δ 7.26 (s, 1H)')).toBe('CDCl3');
    expect(solventOf('1H NMR (400 MHz) in accord with lit. in CDCl3 δ 7.26 (s, 1H)')).toBe('CDCl3');
  });
  it('2 drops of D2O are neither a shift nor the solvent', () => {
    const t = '1H NMR (400 MHz) δ 7.26 (s, 1H), addition of 2 drops of D2O, 2.10 (s, 3H)';
    both(t, [7.26, 2.1]);
    expect(solventOf(t)).toBe('');
  });
  it('two shifts of rotamers that add up to 100 are read', () => {
    both(`${C} 60/40, 21.0`, [60, 40, 21]);
    both(`${C} 60/40 CDCl3/CD3OD 170.5`, [170.5]);
  });
  it('a rotation or a mass after the shifts of an SI report is no shift', () => {
    both(`${H}7.26 (s, 1H); [α]D 25.3 (c 1.0, CHCl3)`, [7.26]);
    both(`${H}7.26 (s, 1H); HRMS calcd 123.0441, Found: 123.0443`, [7.26]);
    expect(listed(`${C} 170.5,[a] 128.4, 60.1`)).toEqual([170.5, 128.4, 60.1]);
    // (a word in a peak's brackets ends nothing)
    both(`${C} 128.4 (C-F, 19F NMR coupled), 21.0`, [128.4, 21]);
  });
  it('a label with its shift and ppm in brackets is read', () => {
    both(`${C} 170.5, C1 (−5.2 ppm)`, [170.5, -5.2]);
  });
  it('long texts are read in linear time', () => {
    for (const t of [`${H}7.26 (d, J = ${'8.0(2), '.repeat(20000)}`, `${C}${'C1 – 171, '.repeat(20000)}`, `${C}${'C1, '.repeat(20000)}`, `13C NMR (101 MHz, CDCl3, δ ${'170, '.repeat(50)})`, `${C} ${'('.repeat(30000)}`, `${C} ${'MS '.repeat(60000)}`, `${C}C ${'14, '.repeat(20000)}`]) {
      const start = performance.now();
      peaks(t); parsePeakLists(t);
      expect(performance.now() - start, t.slice(0, 60)).toBeLessThan(4000);
    }
  });
});
