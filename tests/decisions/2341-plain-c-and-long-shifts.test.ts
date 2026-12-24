// Decision (#2341 and #2342, the maintainer, 2026-12-24):
// a. In a 13C peak list a number with a plain C after it, "170.5 C" or "25.0 C", is a shift with its label, never a temperature. One
//    is a temperature only with a degree sign, after a word that says so ("at", "mp", "T ="), or in the header.
// b. A shift typed with too many digits, "0000128.4" or "128.400000000", is read, rounded to two decimals, with a note that says so.
// Both readers, Check NMR Data's and the SI Project's, read them alike. The numbers are made up and name no compound.
import { describe, expect, it } from 'vitest';
import { checkData, parsePeakLists, parsePeakReport } from '../../src/chem/nmr/check';
import { shortenLongNumbers } from '../../src/chem/nmr/long-numbers';
import * as siNmr from '../../src/si/nmr';
import { peakReadNote } from '../../src/ui/nmr-panel';
import { overBudget } from '../matrix';

const C = '13C NMR (101 MHz, CDCl3) δ ', H = '1H NMR (400 MHz, CDCl3) δ ';
/** The shifts of a report, which both readers must read the same. */
function shifts(text: string): number[] {
  const si = siNmr.peaks(text).map((p) => p.shift);
  expect([text, (parsePeakLists(text)[0]?.peaks ?? []).map((p) => p.value)]).toEqual([text, si]);
  return si;
}
/** What both readers say of the digits, which must be the same. */
function note(text: string): string | null {
  const si = siNmr.readPeaks(text).note;
  expect([text, parsePeakLists(text)[0]?.longNote ?? null]).toEqual([text, si]);
  return si;
}

describe('decision: a number with a plain C after it, in a 13C list', () => {
  it('is a shift, whatever its value and the labels before it', () => {
    for (const [list, read] of [
      ['128.4, 170.5 C', [128.4, 170.5]], ['60.49 CH2, 25.0 C', [60.49, 25]], ['60.49 OCH2, 25.0 C', [60.49, 25]],
      ['60.49 (CH2), 120.0 C', [60.49, 120]], ['60.49 (CH2), 80.0 C.', [60.49, 80]], ['171.36, 60.49, 25.0 C', [171.36, 60.49, 25]],
      ['170.5 C', [170.5]], ['170.5 C; 128.4 CH; 35 C', [170.5, 128.4, 35]], ['171.36, 60.49, 25 C', [171.36, 60.49, 25]], ['171, 60, 25 C', [171, 60, 25]],
    ] as [string, number[]][]) expect([list, shifts(C + list)]).toEqual([list, read]);
  });
  it('is one with a note after a dash, and in a report that gives its nucleus another way', () => {
    expect(shifts(`${C}170.5 C - ester, 60.5`)).toEqual([170.5, 60.5]);
    expect(shifts(`${C}60.5, 0.6 CDCl3, 25.0 C`)).toEqual([60.5, 0.6, 25]);
    // (no heading: the SI Project knows the nucleus from the report's own box)
    const bare = '(101 MHz, CDCl3) δ 170.5, 25.0 C';
    expect(siNmr.readPeaks(bare, '13C{1H}').peaks.map((p) => p.shift)).toEqual([170.5, 25]);
    expect(siNmr.readPeaks(bare, '1H').peaks.map((p) => p.shift)).toEqual([170.5]);
    expect(parsePeakLists(bare)[0].peaks.map((p) => p.value)).toEqual([170.5, 25]);
    // (after another nucleus's list, and before one)
    const two = parsePeakLists(`${H}7.26 (s, 1H). ${C}170.5, 25.0 C`);
    expect(two[1].peaks.map((p) => p.value)).toEqual([170.5, 25]);
    expect(siNmr.peaks(`${H}7.26 (s, 1H). ${C}170.5, 25.0 C`).map((p) => p.shift)).toContain(25);
    expect(siNmr.peaks(`${C}170.5, 25.0 C. 19F NMR (376 MHz, CDCl3) δ -62.1`).map((p) => p.shift).slice(0, 2)).toEqual([170.5, 25]);
  });
  it('is one after a heading in raised digits, and as the only shift right after its heading', () => {
    const raised = '¹H NMR (400 MHz, CDCl₃) δ 7.26 (s, 1H). ¹³C NMR (101 MHz, CDCl₃) δ 170.5, 25.0 C';
    expect(siNmr.peaks(raised).map((p) => p.shift)).toContain(25);
    expect(parsePeakLists(raised)[1].peaks.map((p) => p.value)).toEqual([170.5, 25]);
    for (const head of ['13C NMR (101 MHz, CDCl3) ', '13C NMR (101 MHz, CDCl3): ', '¹³C NMR (101 MHz, CDCl₃) ', '13C NMR: ']) for (const list of ['25.0 C', '25.0 C, 14.1']) expect([head, shifts(head + list)]).toEqual([head, list.includes(',') ? [25, 14.1] : [25]]);
  });
  it('(guard) is a temperature after "at", "mp" or "T =", with a degree sign, in the header, and in a 1H list', () => {
    for (const end of [', at 25 C', ' at 25.0 C', '; mp 120 C', '; T = 25 C', ', 25.0 °C', ', 25 °C', '; 298 K']) expect([end, shifts(`${C}171.36, 60.49${end}`)]).toEqual([end, [171.36, 60.49]]);
    expect(shifts('13C NMR (101 MHz, CDCl3, 25 C) δ 171.36, 60.49')).toEqual([171.36, 60.49]);
    expect(shifts(`${H}7.26 (s, 1H), 25 C`)).toEqual([7.26]);
    // (words that name a temperature, a bracket's note, a range, the second of two)
    for (const end of ['; melting point 120 C', '; mp > 250 C', '; mp (dec.) 250 C', ', at about 50 C', '; T = +25 C', ', at 25 C and 50 C', ', at 25–50 C', ', from 25 C to 50 C', '; Tm 120 C', '. Measured at room temperature (25 C).', '; kept at a temperature of 25 C', '; heated to 80 C', ', 25 C–30 C', '; VT, 80 C'])
      expect([end, shifts(`${C}171.36, 60.49${end}`)]).toEqual([end, [171.36, 60.49]]);
    // (a header with no frequency, with no brackets, or with its temperature after the δ)
    for (const head of ['13C NMR (CDCl3, 25 C) ', '13C NMR (DMSO-d6, 80 C): ', '13C NMR, 101 MHz, CDCl3, 25 C, ', '13C NMR, 101 MHz, CDCl3, 120.0 C, δ ', '13C NMR δ (CDCl3, 25.0 C) ', '13C NMR (101 MHz, DMSO-d6) δ (ppm, 80 C): '])
      expect([head, shifts(`${head}171.36, 60.49`)]).toEqual([head, [171.36, 60.49]]);
    expect(shifts('13C NMR δ 170.5 (C=O), 60.5 (CH2) (101 MHz, CDCl3), 25.0 C')).toEqual([170.5, 60.5]);
    // (in a list of its own whose heading has no brackets, whatever δ another nucleus's list has)
    const after = `${H}7.26 (s, 1H). 13C NMR, 101 MHz, CDCl3, 25 C, 171.36, 60.49`;
    expect(siNmr.peaks(after).map((p) => p.shift)).not.toContain(25);
    expect(parsePeakLists(after)[1].peaks.map((p) => p.value)).toEqual([171.36, 60.49]);
    // (and a count of carbons stays one)
    expect(shifts(`${C}129.07 2C, 21.46`)).toEqual([129.07, 21.46]);
    expect(shifts(`${C}170.5 ppm, 2 C, 97.0`)).toEqual([170.5, 97]);
  });
});

describe('decision: a shift typed with too many digits', () => {
  it('is read, rounded, and the note names it as typed', () => {
    for (const [typed, read] of [['0000128.4', 128.4], ['128.400000000', 128.4], ['170.123456789', 170.12], ['0000128', 128]] as [string, number][]) {
      const text = `${C}${typed}, 14.1`;
      expect([typed, shifts(text)]).toEqual([typed, [read, 14.1]]);
      expect(note(text)).toBe(`${typed} was read as ${read}: typed with more digits than a shift has.`);
    }
    expect(shifts(`${H}7.260000000 (s, 1H), 2.10 (s, 3H)`)).toEqual([7.26, 2.1]);
    expect(shifts(`13C NMR (101 MHz, CDCl3) δ 128,400000000, 14,1`)).toEqual([128.4, 14.1]);
    expect(shifts('13C NMR (101 MHz, CDCl3) δ −5.300000000, 14.1')).toEqual([-5.3, 14.1]);
  });
  it('is read beside others with points, unspaced, with its minus, and rounded half up', () => {
    expect(shifts(`${C}170.5, 128,400000000, 14.1`)).toEqual([170.5, 128.4, 14.1]);
    expect(shifts(`${C}170.5, 5.000000000 C, 14.1`)).toEqual([170.5, 5, 14.1]);
    expect(shifts(`${C}0000170,5, 0000128,4`)).toEqual([170.5, 128.4]);
    expect(shifts(`${C}0000170,0000128`)).toEqual([170, 128]);
    expect(shifts(`${H}7.265000000 (s, 1H), 1.005000000 (s, 3H)`)).toEqual([7.27, 1.01]);
    expect(note(`${C}−0000005.3, 14.1`)).toContain('−0000005.3 was read as −5.3');
  });
  it('is read glued to its δC or δH, and with zeros before and three decimals after a comma', () => {
    expect(shifts('13C NMR (101 MHz, CDCl3) δC128.400000000, 14.1')).toEqual([128.4, 14.1]);
    expect(shifts('13C NMR (101 MHz, CDCl3) δC0000128, 14.1')).toEqual([128, 14.1]);
    expect(shifts('1H NMR (400 MHz, CDCl3) δH7.260000000 (s, 1H), 2.10 (s, 3H)')).toEqual([7.26, 2.1]);
    for (const list of ['0000128,400, 14,1', '000128,4, 14,1', '000128,400, 14,1']) expect([list, shifts(C + list)]).toEqual([list, [128.4, 14.1]]);
  });
  it('is said to be left out where it was the only number of the list', () => {
    const gone = '123456789012 was left out: too many digits for a shift.';
    expect(parsePeakReport(`${C}123456789012`)).toEqual({ lists: [], leftOut: [gone] });
    expect(siNmr.readPeaks(`${C}123456789012`).note).toBe(gone);
    expect(peakReadNote(`${C}123456789012`)).toBe(gone);
    expect(peakReadNote(`${H}7.26 (s, 1H). ${C}123456789012`)).toMatch(/1 peak.*\. 123456789012 was left out/);
  });
  it('is said among the findings of the check', () => {
    const list = parsePeakLists(`${C}128.400000000, 14.1`)[0];
    expect(checkData(list, [], []).findings.map((f) => f.text)).toContain('128.400000000 was read as 128.4: typed with more digits than a shift has.');
  });
  it('is left out, with a note, when it can be no shift', () => {
    expect(shifts(`${C}170.5, 123456789012, 14.1`)).toEqual([170.5, 14.1]);
    expect(note(`${C}170.5, 123456789012, 14.1`)).toBe('123456789012 was left out: too many digits for a shift.');
  });
  it('(guard) says nothing of other numbers, and leaves an ordinary shift as typed', () => {
    for (const t of [`${C}170.5, 14.1`, `${C}170.1234, 14.1`, `${C}170.5, 14.1. HRMS (ESI) m/z 299.123456789`,
      `${H}8.00 (d, J = 8.000000000 Hz, 1H), 2.10 (s, 3H)`, `${C}128.4 (d, J = 7.260000000 Hz), 7.26`, '13C NMR (101.000000000 MHz, CDCl3) δ 170.5, 101.0, 14.1', `${C}170.5, 14.1. Sample 0000128.`]) expect([t, note(t)]).toEqual([t, null]);
    for (const t of ['1.2.128400000000', 'AB0000128.4', '10.1021/0000128456', 'CAS 0000128-37-0', 'batch 0000128', '1.0; 0000128-37-0']) expect(shortenLongNumbers(t, [])).toBe(t);
    expect(shifts(`${C}170.5, 14.1. Sample 0000128.`)).toEqual([170.5, 14.1]);
  });
  it('is found in time in step with the length of the text', () => {
    const { problems } = overBudget(() => { for (const t of [`${C}14.1, ${'9'.repeat(200000)}`, C + '128.400000000, '.repeat(4000), '13C NMR δ 128.400000000, 25.0 C. 1H NMR δ 7.26 (s, 1H). '.repeat(4000), `${C}14.1, ${'25.0 C, '.repeat(20000)}`]) { parsePeakLists(t); siNmr.readPeaks(t); } }, { ms: 4000 });
    expect(problems).toEqual([]);
  });
});
