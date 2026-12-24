// A plain C after a number of a carbon list, and shifts typed with too many digits: both readers, Check NMR Data's and the SI
// Project's, read them alike. The shifts are those of ethyl acetate, toluene and other solvents in CDCl3 (Fulmer et al.,
// Organometallics 2010, 29, 2176, Table 2), or made-up numbers that name no compound.
import { describe, expect, it } from 'vitest';
import { checkData, parsePeakLists } from '../src/chem/nmr/check';
import { shortenLongNumbers } from '../src/chem/nmr/long-numbers';
import * as siNmr from '../src/si/nmr';
import { overBudget } from './matrix';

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

describe('A number with a plain C after it, in a 13C list', () => {
  it('is a shift, whatever its value and the labels before it', () => {
    for (const [list, read] of [
      ['128.4, 170.5 C', [128.4, 170.5]], ['60.49 CH2, 25.0 C', [60.49, 25]], ['60.49 OCH2, 25.0 C', [60.49, 25]],
      ['60.49 (CH2), 120.0 C', [60.49, 120]], ['60.49 (CH2), 80.0 C.', [60.49, 80]], ['171.36, 60.49, 25.0 C', [171.36, 60.49, 25]],
      ['170.5 C', [170.5]], ['170.5 C; 128.4 CH; 35 C', [170.5, 128.4, 35]], ['171.36, 60.49, 25 C', [171.36, 60.49, 25]], ['171, 60, 25 C', [171, 60, 25]],
    ] as [string, number[]][]) expect([list, shifts(C + list)]).toEqual([list, read]);
  });
  it('(guard) is a temperature after "at", "mp" or "T =", with a degree sign, in the header, and in a 1H list', () => {
    for (const end of [', at 25 C', ' at 25.0 C', '; mp 120 C', '; T = 25 C', ', 25.0 °C', ', 25 °C', '; 298 K']) expect([end, shifts(`${C}171.36, 60.49${end}`)]).toEqual([end, [171.36, 60.49]]);
    expect(shifts('13C NMR (101 MHz, CDCl3, 25 C) δ 171.36, 60.49')).toEqual([171.36, 60.49]);
    expect(shifts(`${H}7.26 (s, 1H), 25 C`)).toEqual([7.26]);
    // (and a count of carbons stays one)
    expect(shifts(`${C}129.07 2C, 21.46`)).toEqual([129.07, 21.46]);
    expect(shifts(`${C}170.5 ppm, 2 C, 97.0`)).toEqual([170.5, 97]);
  });
});

describe('A shift typed with too many digits', () => {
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
  it('is said among the findings of the check', () => {
    const list = parsePeakLists(`${C}128.400000000, 14.1`)[0];
    expect(checkData(list, [], []).findings.map((f) => f.text)).toContain('128.400000000 was read as 128.4: typed with more digits than a shift has.');
  });
  it('is left out, with a note, when it can be no shift', () => {
    expect(shifts(`${C}170.5, 123456789012, 14.1`)).toEqual([170.5, 14.1]);
    expect(note(`${C}170.5, 123456789012, 14.1`)).toBe('123456789012 was left out: too many digits for a shift.');
  });
  it('(guard) says nothing of other numbers, and leaves an ordinary shift as typed', () => {
    for (const t of [`${C}170.5, 14.1`, `${C}170.1234, 14.1`, `${C}170.5, 14.1. HRMS (ESI) m/z 299.123456789`]) expect([t, note(t)]).toEqual([t, null]);
    for (const t of ['1.2.128400000000', 'AB0000128.4', '10.1021/0000128456']) expect(shortenLongNumbers(t).text).toBe(t);
  });
  it('is found in time in step with the length of the text', () => {
    const { problems } = overBudget(() => { for (const t of [`${C}14.1, ${'9'.repeat(200000)}`, C + '128.400000000, '.repeat(4000)]) { parsePeakLists(t); siNmr.readPeaks(t); } }, { ms: 4000 });
    expect(problems).toEqual([]);
  });
});
