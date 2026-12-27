// Typed peak lists in less common forms, read alike by Check NMR Data and the SI Project (coordination issues #2351 and #2375).
// The numbers are made up and name no compound.
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import * as siNmr from '../src/si/nmr';
import { overBudget } from './matrix';

const C = '13C NMR (101 MHz, CDCl3) δ ', H = '1H NMR (400 MHz, CDCl3) δ ', BARE = '13C NMR (101 MHz, CDCl3) ';
/** The shifts of a report, a range as its two ends, which both readers must read the same. */
function shifts(text: string): (number | string)[] {
  const si = siNmr.peaks(text).map((p) => (p.end === null ? p.shift : `${p.shift}–${p.end}`));
  expect([text, (parsePeakLists(text)[0]?.peaks ?? []).map((p) => (p.lo === p.hi ? p.value : `${p.hi}–${p.lo}`))]).toEqual([text, si]);
  return si;
}
const reads = (head: string, cases: [string, (number | string)[]][]): void => { for (const [list, read] of cases) expect([list, shifts(head + list)]).toEqual([list, read]); };

describe('typed NMR lists: labels and brackets', () => {
  it('reads every shift of a group in one bracket', () => {
    reads(C, [
      ['60.5, CH2 (8.5, 7.0)', [60.5, 8.5, 7]], ['SiMe (-4.5, -4.8)', [-4.5, -4.8]], ['NCH3 (34.1, 33.0), 60.5', [34.1, 33, 60.5]],
      ['tBu (34.1, 28.0), 60.5', [34.1, 28, 60.5]], ['ArC (4C, 140.2, 128.4), 60.5', [140.2, 128.4, 60.5]], ['ArC (140.2 (2C), 128.4), 60.5', [140.2, 128.4, 60.5]],
      ['Major (169.5, 60.4)', [169.5, 60.4]], ['Rotamer (169.5)', [169.5]], ['Major isomer (169.5)', [169.5]], ['OEt (61.2, 14.1)', [61.2, 14.1]], ['CH2 (14.1, 8.5)', [14.1, 8.5]], ['SMe (15.2, 2.40), 60.5', [15.2, 60.5]],
    ]);
  });
  it('leaves out a solvent and a minor isomer in small letters or two words', () => {
    reads(C, [['170.5, acetone (206.3)', [170.5]], ['170.5, minor (169.5)', [170.5]], ['170.5, minor isomer (169.5, 60.4)', [170.5]], ['170.5, chloroform-d (77.2)', [170.5]], ['minor (169.5), 170.5', [170.5]], ['170.5, 60.5, ethyl acetate (171.1, 60.4)', [170.5, 60.5]]]);
  });
  it('reads labels with whole-number shifts', () => {
    reads(C, [['C1 (170) quaternary, C2 (128)', [170, 128]], ['C1 (17)', [17]], ['C-1 145, C-2 136, C=O 101', [145, 136, 101]], ['C-1 145, C-2 136, and C-3 28 ppm.', [145, 136, 28]], ['C-1 101, C-2 (81)', [101, 81]], ['C-1 145, C-2 136. HRMS (ESI) m/z 299.1234', [145, 136]], ['C-1 145, C-2 136, C-3 28. HRMS (ESI) m/z 299.1234', [145, 136, 28]], ['C-1 (170) quaternary, C-2 (128)', [170, 128]], ['C1 (17). HRMS (ESI) m/z 299.1234', [17]]]);
    reads(BARE, [['C-1 145, C-2 136, C=O 101, CH (81)', [145, 136, 101, 81]]]);
  });
  it('goes on with whole numbers after a shift with its group, multiplicity or count', () => {
    for (const details of ['OMe', 'Ar', 's', '2C']) reads(C, [[`170.5 (${details}), 128, 60`, [170.5, 128, 60]]]);
  });
  it('reads a carbon before its protons in square brackets', () => {
    reads(C, [['C 170 [2.10], 21', [170, 21]], ['170.5 [H-2, 3.4], 60.5', [170.5, 60.5]]]);
  });
});

describe('typed NMR lists: ranges, digits and a glued C or ppm', () => {
  it('reads a range in words, wide or with no details, and one with its letter before a group', () => {
    reads(H, [['8.50 to 4.00 (m, 2H)', ['8.5–4']], ['7.26 to 7.20, 2.10 (s, 3H)', ['7.26–7.2', 2.1]], ['7.26–7.20 m (ArH, 2H)', ['7.26–7.2']], ['7.26 to 7.20 (overlapping m, 2H)', ['7.26–7.2']]]);
  });
  it('reads a shift with C or ppm glued to it, but no count or mass number', () => {
    reads(C, [['170.5, 25.0C', [170.5, 25]], ['171, 60, 25C', [171, 60]], ['32.1, 29.8, 16C, 22.8', [32.1, 29.8, 22.8]], ['170.5, 60.5 at 25.0C', [170.5, 60.5]], ['170.5, -78.0C', [170.5]], ['170.5, 25.0C–50.0C', [170.5]], ['170.5, 128.4ppm and 14.1ppm', [170.5, 128.4, 14.1]], ['170.5, 60.5. Heated to 60C', [170.5, 60.5]], ['170.5, 128.4ppm, 14.1', [170.5, 128.4, 14.1]], ['170.5, 128.400000000ppm, 14.1', [170.5, 128.4, 14.1]], ['170.5 (2C), 60.5, 2C, 14.1', [170.5, 60.5, 14.1]]]);
    reads(H, [['7.26 (s, 1H), 2.10 (s, 3H), 25C', [7.26, 2.1]]]);
  });
  it('(guard) reads no temperature under -50, nor the first of two', () => {
    reads(C, [['170.5, -78 C', [170.5]], ['60.5, at 25 or 50 C', [60.5]], ['60.5, at 25 or 50C', [60.5]]]);
  });
  it('reads full-width digits and a raised decimal point, but not a hydrate\'s dot', () => {
    reads(C, [['170．5, １２８.4, 14·1', [170.5, 128.4, 14.1]], ['170·5, 128·4', [170.5, 128.4]], ['170·5, 128·4 and 14·1.', [170.5, 128.4, 14.1]], ['170·5C, 128·37C', [170.5, 128.37]], ['170.5, 60.5 (OCH2). CaCl2·2H2O', [170.5, 60.5]]]);
  });
});

describe('typed NMR lists: other data and the literature', () => {
  it('tells each carbon list\'s heading from its shifts, also after another carbon list', () => {
    const first = `${C}170.5, 60.5. `;
    expect(siNmr.peaks(`${first}13C NMR, 101 MHz, CDCl3, 25 C, 171.36, 14.1`).map((p) => p.shift)).toEqual([170.5, 60.5, 171.36, 14.1]);
    for (const heading of ['Carbon-13 NMR (101 MHz, CDCl3)', 'NMR 13C (101 MHz, CDCl3)']) expect([heading, siNmr.peaks(`${H}7.26 (s, 1H). ${heading} δ 170.5, 25.0 C`).map((p) => p.shift)]).toEqual([heading, [7.26, 170.5, 25]]);
  });
  it('ends the list at a retention time', () => { reads(H, [['7.26 (s, 1H). Retention 2.5 s', [7.26]], ['7.26 (s, 1H), retention isomer; 2.10 (s, 3H)', [7.26, 2.1]], ['7.26 (s, 1H). Referenced to TMS at 0ppm.', [7.26]]]); });
  it('leaves out a literature list with semicolons before the found one, and a reference\'s number', () => {
    reads(C, [['170.5 ref. 12, 60.5', [170.5, 60.5]], ['170.5, 60.5 ref. 12. HRMS (ESI) m/z 299.1234', [170.5, 60.5]], ['170.5 ppm ref. 12, 60.5', [170.5, 60.5]]]);
    for (const word of ['obscured', 'not observed']) reads(BARE, [[`lit. δ 175.0 (${word}), 61.0; found δ 170.5, 60.5`, [170.5, 60.5]]]);
    expect(siNmr.peaks('1H NMR (400 MHz, CDCl3) lit. δ 7.30, 2.12; found δ 7.26, 2.10. 13C NMR (101 MHz, CDCl3) lit. δ 175.0, 61.0; found δ 170.5, 60.5').map((p) => p.shift)).toEqual([7.26, 2.1, 170.5, 60.5]);
    reads(C, [['lit. δ 175.0; found δ 170.5; lit. (ref. 3) δ 61.0; found δ 60.5', [170.5, 60.5]]]);
    expect(shifts('13C NMR (101 MHz, CDCl3) lit. δ 175.0; 61.0; found δ 170.5; 60.5')).toEqual([170.5, 60.5]);
  });
  it('reads a long list in time in step with its length', () => {
    const { problems } = overBudget(() => { for (const t of ['lit. δ 7.30; ', '7.26 to 7.20, ', 'C-1 145, ', 'Major (169.5, ', '170·5, ', 'ArC (4C, 140.2 (2C), ']) { parsePeakLists(C + t.repeat(3000)); siNmr.peaks(C + t.repeat(3000)); } }, 6000);
    expect(problems).toEqual([]);
  });
});
