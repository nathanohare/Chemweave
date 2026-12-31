import { describe, expect, it } from 'vitest';
import { parsePeakReport } from '../src/chem/nmr/check';
import { holdsAnotherShift } from '../src/chem/nmr/shift-labels';
import { readPeaks } from '../src/si/nmr';

// The numbers only try how a list is typed: they are round values inside the usual ranges of each group (carbons 0 to 220 ppm, protons 0 to 12 ppm:
// E. Pretsch, P. Bühlmann, M. Badertscher, Structure Determination of Organic Compounds, 4th ed., Springer, 2009), of no measured compound. The
// solvents' are those of G. R. Fulmer et al., Organometallics 2010, 29, 2176 (doi:10.1021/om100106e).
const C = '13C NMR (101 MHz, CDCl3) δ ', H = '1H NMR (400 MHz, CDCl3) δ ';
/** What Check NMR Data and an SI Project each read of a list, and what each says of the rest. */
function both(text: string) {
  const list = parsePeakReport(text).lists[0], si = readPeaks(text);
  return {
    check: { shifts: list.peaks.map((p) => p.value), note: list.longNote ?? null },
    si: { shifts: si.peaks.map((p) => p.shift), note: si.note },
  };
}
const read = (text: string, shifts: number[], note: string | null = null) => {
  const r = both(text);
  expect(r.check, `Check NMR Data: ${text}`).toEqual({ shifts, note });
  expect(r.si, `SI Project: ${text}`).toEqual({ shifts, note });
};

describe('Typed NMR shifts are read or named, never lost in silence', () => {
  it('a group with its shifts in a bracket gives them in both readers', () => {
    for (const [item, shifts] of [
      ['SiMe3 (-1.1)', [-1.1]], ['SiMe3 (−1.1)', [-1.1]], ['Rotamers (80.1, 79.5)', [80.1, 79.5]], ['CH2 (35.2, 8.5)', [35.2, 8.5]],
      ['Boc (28.3, 80.1)', [28.3, 80.1]], ['TBS (25.9, 18.2, -4.5)', [25.9, 18.2, -4.5]], ['TBS (-4.5)', [-4.5]], ['acetal (101.2)', [101.2]],
      ['aryl carbons (140.2, 128.4)', [140.2, 128.4]], ['Rotamers (80.1/79.5)', [80.1, 79.5]], ['Boc (28.3 and 80.1)', [28.3, 80.1]],
      ['ArC (140.2,128.4)', [140.2, 128.4]], ['and Boc (28.3, 80.1)', [28.3, 80.1]],
    ] as [string, number[]][]) read(`${C}170.0, ${item}, 14.1.`, [170, ...shifts, 14.1]);
  });
  it('a group typed as its formula gives its shift, not its last 3', () => {
    for (const [item, shift] of [['C(CH3)3 (28.3)', 28.3], ['Si(CH3)3 (-1.1)', -1.1], ['CH(CH3)2 (22.5)', 22.5], ['OC(CH3)3 (80.1)', 80.1]] as [string, number][]) read(`${C}170.0, ${item}, 14.1.`, [170, shift, 14.1]);
  });
  it('a carbon’s type glued to its shift leaves the shift', () => {
    read(`${C}170.0, 128.4Cq, 14.1.`, [170, 128.4, 14.1]);
  });
  it('a number no carbon can have is named', () => {
    read(`${C}170.0, 401.0, 14.1.`, [170, 14.1], '401.0 was left out: outside the range of this nucleus’s shifts.');
    read(`${C}170.0, 401.0, 402.0, 14.1.`, [170, 14.1], '401.0 and 402.0 were left out: outside the range of this nucleus’s shifts.');
  });
  it('a group whose numbers may be something else is named', () => {
    read(`${H}7.26 (s, 1H), NH (8.10), 2.10 (s, 3H)`, [7.26, 2.1], 'NH (8.10) was not read, or not in full: type each shift before its bracket, as in “8.10 (NH)”.');
    expect(both(`${C}170.0, Ar (7.40, 7.30), 14.1.`).si).toEqual({ shifts: [170, 14.1], note: 'Ar (7.40, 7.30) was not read, or not in full: type each shift before its bracket, as in “28.3 (tBu)”.' });
  });
  it('solvents, minor isomers, other data and the literature are neither read nor named', () => {
    for (const item of ['CDCl3 (77.2)', 'DMSO (39.5)', 'TMS (0.0)', 'minor (169.5)', 'minor isomer (169.5, 80.2)', 'J (245.0)']) read(`${C}170.0, ${item}, 14.1.`, [170, 14.1]);
    for (const item of ['acetone (29.8)', 'benzene (128.4)', 'grease (29.7)', 'impurity (29.7)', 'residual solvent (77.2, 29.8)', 'F-2 (141.2)']) expect(both(`${C}170.0, ${item}, 14.1.`).si, item).toEqual({ shifts: [170, 14.1], note: null });
    for (const item of ['H2O (1.56)', 'water (3.33)', 'acetone (2.17)', 'CDCl3 (7.26)']) read(`${H}7.80 (s, 1H), ${item}, 2.10 (s, 3H)`, [7.8, 2.1]);
    read(`${C}C=O (170.5), OMe (55.2); lit. C=O (171.0), OMe (55.9)`, [170.5, 55.2]);
    read(`${C}170.0, 14.1; HRMS (ESI) m/z calcd for C12H12 299.1234, found 299.1230; purity (98.5).`, [170, 14.1]);
    read(`${H}7.26 (s, 1H), 2.10 (s, 3H); Rf (0.35); HPLC (98.5)`, [7.26, 2.1]);
  });
  it('a word that names no group of the compound is not read as one', () => {
    for (const item of ['exact mass (299.12)', 'retention time (12.4)']) read(`${C}170.0, 14.1; ${item}.`, [170, 14.1]);
    for (const item of ['melting point (120.5)', 'isolated yield (85.0)', 'minor conformer (79.5)', 'vacuum grease (29.7)', 'coupling (245.0)', 'predicted (170.2)']) expect(both(`${C}170.0, ${item}, 14.1.`).si, item).toEqual({ shifts: [170, 14.1], note: null });
    for (const item of ['silicone grease (0.07)', 'minor conformer (5.10)', 'HPLC purity (98.5)']) read(`${H}7.80 (s, 1H), 2.10 (s, 3H); ${item}.`, [7.8, 2.1]);
    read(`${C}170.0, 14.1; [M+H]+ 421.2.`, [170, 14.1]);
    expect(both(`${H}7.26 (s, 1H), 2.10 (s, 3H); ν = 2950 (m), 1715 (s) cm–1.`).check).toEqual({ shifts: [7.26, 2.1], note: null });
  });
  it('a fluorinated carbon or a peak’s own literature value before a group loses nothing', () => {
    read(`${C}170.0, 162.0 (d, J = 245.0 Hz, CF), ArC (140.2, 128.4), 14.1.`, [170, 162, 140.2, 128.4, 14.1]);
    read(`${C}170.0 (lit. 170.9), ArC (140.2, 128.4), 21.0.`, [170, 140.2, 128.4, 21]);
    expect(both('Known compound (lit. 12). 13C NMR (101 MHz, CDCl3): 170.0, CH3 (21.0, 14.1), 60.2.').si).toEqual({ shifts: [170, 21, 14.1, 60.2], note: null });
  });
  it('an SI Project report’s own nucleus tells a list with no heading', () => {
    expect(readPeaks('δ 170.0, Boc (28.3, 80.1), 14.1', '13C').peaks.map((p) => p.shift)).toEqual([170, 28.3, 80.1, 14.1]);
  });
  it('labels with a number, a point or an O or S before them are read', () => {
    read(`${C}170.0, Rotamer 1 (80.1, 79.5), Rotamer 2 (28.3), 14.1.`, [170, 80.1, 79.5, 28.3, 14.1]);
    for (const item of ['arom. C (140.2, 128.4)', 'arom. (140.2, 128.4)']) read(`${C}170.0, ${item}, 14.1.`, [170, 140.2, 128.4, 14.1]);
    for (const [item, shift] of [['OSiMe3 (-1.1)', -1.1], ['OSi(CH3)3 (-1.1)', -1.1], ['SC(CH3)3 (28.3)', 28.3], ['SCH(CH3)2 (22.5)', 22.5], ['ON(CH3)2 (45.5)', 45.5], ['NC(CH3)3 (28.3)', 28.3], ['and C(CH3)3 (28.3)', 28.3]] as [string, number][]) read(`${C}170.0, ${item}, 14.1.`, [170, shift, 14.1]);
    read('13C NMR (101 MHz, CDCl3): C(CH3)3 (28.3), 14.1.', [28.3, 14.1]);
    read(`${C}170.0, 14.1 and SiMe3 (-1.1) and Boc (28.3, 80.1).`, [170, 14.1, -1.1, 28.3, 80.1]);
    read(`${C}170.0, CH3 (14.1/13.8), C=O (170.5 and 169.8), 14.1.`, [170, 14.1, 13.8, 170.5, 169.8, 14.1]);
  });
  it('a list with decimal commas keeps them under a frequency with a point', () => {
    read('13C NMR (100.6 MHz, CDCl3): ArC (140,2, 128,4), 60,5, 14,1.', [140.2, 128.4, 60.5, 14.1]);
  });
  it('a proton’s shift beside a carbon’s, or alone, is no carbon’s', () => {
    for (const item of ['OMe (55.3, 3.80)', 'OMe (55.3/3.80)', 'OMe (55.3 and 3.80)', 'OMe (55.3,3.80)', 'and OMe (55.3, 3.80)', 'OMe (55.3, 3.801)']) read(`${C}170.0, ${item}, 14.1.`, [170, 55.3, 14.1]);
    for (const item of ['OMe (3.80)', 'Cp (4.15)']) expect(both(`${C}170.0, ${item}, 14.1.`).si, item).toEqual({ shifts: [170, 14.1], note: `${item} was not read, or not in full: type each shift before its bracket, as in “28.3 (tBu)”.` });
  });
  it('a remark in one peak’s bracket stops no later group', () => {
    for (const remark of ['C=O, lit. 170.9', 'C=O, assigned by HMBC', 'NOE']) read(`${C}170.0 (${remark}), Boc (28.3, 80.1), 14.1.`, [170, 28.3, 80.1, 14.1]);
  });
  it('a number out of range is named however it is typed', () => {
    for (const n of ['401.0 ppm', '401.0Cq', '401.0 (C-1)']) read(`${C}170.0, ${n}, 14.1.`, [170, 14.1], '401.0 was left out: outside the range of this nucleus’s shifts.');
    read(`${C}170.0, 14.1 and 401.0.`, [170, 14.1], '401.0 was left out: outside the range of this nucleus’s shifts.');
    read(`${C}170.0, 401, 14.1.`, [170, 14.1], '401 was left out: outside the range of this nucleus’s shifts.');
    expect(both(`${H}7.26 (s, 1H), 25 (s, 1H), 2.10 (s, 3H)`).check.note).toBe('25 was left out: outside the range of this nucleus’s shifts.');
    for (const nucleus of ['13C', '13C{1H}', '13c', 'Carbon']) expect(readPeaks('δ 170.0, 401.0, C=O (170.5), Boc (28.3, 80.1), 14.1', nucleus), nucleus).toMatchObject({ peaks: [170, 170.5, 28.3, 80.1, 14.1].map((shift) => ({ shift })), note: '401.0 was left out: outside the range of this nucleus’s shifts.' });
  });
  it('a word for other data is read by neither reader', () => {
    for (const item of ['melting point (120.5)', 'vacuum grease (29.7)', 'minor conformer (79.5)', 'isolated yield (85.0)', 'impurity (29.7)', 'purity (98.5)']) read(`${C}170.0, ${item}, 14.1.`, [170, 14.1]);
  });
  it('numbered isomers and other formulas are read, and their digits are no shifts', () => {
    for (const [item, shifts] of [
      ['Diastereomer 1 (80.1)', [80.1]], ['Isomer 2 (80.1, 79.5)', [80.1, 79.5]], ['Major 1 (80.1)', [80.1]], ['Rotamer 3 (80.1)', [80.1]],
      ['C(CH3)2 (28.3)', [28.3]], ['Si(CH3)2 (-1.1)', [-1.1]], ['N(Me)2 (45.5)', [45.5]], ['C(Me)3 (28.3)', [28.3]], ['Si(Et)3 (6.5, 4.4)', [6.5, 4.4]],
      ['p-C(CH3)3 (28.3)', [28.3]], ['Boc (28.3, 80.1) and Rotamer 1 (79.5)', [28.3, 80.1, 79.5]],
    ] as [string, number[]][]) read(`${C}170.0, ${item}, 14.1.`, [170, ...shifts, 14.1]);
    expect(both(`${C}170.0, C(CH3)3 (3C, 28.3), 14.1.`).si.shifts).toEqual([170, 28.3, 14.1]);
    read(`${C}170,0, Rotamer 1 (80,1), 60,5, 14,1.`, [170, 80.1, 60.5, 14.1]);
    read(`${H}7.80 (s, 1H), Rotamer 1 (7.26), 2.10 (s, 3H)`, [7.8, 2.1], 'Rotamer 1 (7.26) was not read, or not in full: type each shift before its bracket, as in “8.10 (NH)”.');
  });
  it('several proton shifts in one bracket are named, with their details too', () => {
    for (const item of ['ArH (7.40, 7.30, m, 2H)', 'CH2 (2.45, 2.31)', 'NH2 (5.20, 4.80)']) read(`${H}7.80 (s, 1H), ${item}, 2.10 (s, 3H)`, [7.8, 2.1], `${item} was not read, or not in full: type each shift before its bracket, as in “8.10 (NH)”.`);
    read(`${H}7.80 (s, 1H), ArH (7.40, 0.5H, s), 2.10 (s, 3H)`, [7.8, 7.4, 2.1]);
    read(`${H}7.80 (s, 1H), NH (8.10) and OH (5.20), 2.10 (s, 3H)`, [7.8, 2.1], 'NH (8.10) and OH (5.20) were not read, or not in full: type each shift before its bracket, as in “8.10 (NH)”.');
  });
  it('a header’s other decimals and the literature’s own list change nothing', () => {
    for (const header of ['100.6 MHZ, CDCl3', '101 MHz, CDCl3, 25.0 °C', '100.6 MHz, CDCl3, 298.1 K']) read(`13C NMR (${header}): ArC (140,2, 128,4), 60,5, 14,1.`, [140.2, 128.4, 60.5, 14.1]);
    for (const text of [`${C}170.0, 14.1; lit. 13C NMR: Boc (28.3, 80.1).`]) expect(both(text).si.shifts, text).toEqual([170, 14.1]);
  });
  it('two groups joined by “and”, each with its proton’s shift too, give their carbons’', () => {
    read(`${C}170.0, OMe (55.3, 3.80) and OMe (55.1, 3.75), 14.1.`, [170, 55.3, 55.1, 14.1]);
    for (const item of ['OMe (3.80, 3.75)', 'Cp (4.15, 4.10)', 'CH3 (1.25, 0.88)']) expect(both(`${C}170.0, ${item}, 14.1.`).si, item).toEqual({ shifts: [170, 14.1], note: `${item} was not read, or not in full: type each shift before its bracket, as in “28.3 (tBu)”.` });
  });
  it('every formula of a group is read by its symbol', () => {
    for (const item of [
      'N(CH3)3', 'OC(CH3)2', 'SC(CH3)2', 'NC(CH3)2', 'C(Et)3', 'CH(Et)2', 'ON(Et)2', 'O-C(CH3)3', '4-C(CH3)3', 'CO2C(CH3)3', 'C(CH3)2(OH)', 'C(CH3)2OH', 'C(OH)(CH3)2',
    ]) read(`${C}170.0, ${item} (70.5, 28.3), 14.1.`, [170, 70.5, 28.3, 14.1]);
    read(`${C}170.0, O-Si(CH3)3 (-1.1), 14.1.`, [170, -1.1, 14.1]);
    read(`${C}170.0, 14.1; lit. C(CH3)3 (28.9).`, [170, 14.1]);
  });
  it('a numbered isomer is read with any bracket, space, number and whole shift', () => {
    for (const item of ['Rotamer 1 [80.1]', 'Rotamer  1 (80.1)', 'Rotamer 10 (80.1)', 'Conformer 1 (80.1)', 'Major isomer A (80.1)', 'Isomer (80.1)']) read(`${C}170.0, ${item}, 14.1.`, [170, 80.1, 14.1]);
    read(`${C}170.0, Rotamer 1 (80), 14.1.`, [170, 80, 14.1]);
    read(`${C}170.0, Minor 1 (80.1), 14.1.`, [170, 14.1]);
  });
  it('a first shift out of range is named after any form of the δ', () => {
    for (const delta of ['δ ', 'δC ', 'δ: ', 'δ = ']) read(`13C NMR (101 MHz, CDCl3) ${delta}401.0, 170.0, 14.1.`, [170, 14.1], '401.0 was left out: outside the range of this nucleus’s shifts.');
  });
  it('a group is named though its number stands elsewhere in the list too', () => {
    read(`${H}7.26 (s, 1H), NH (7.26), 2.10 (s, 3H)`, [7.26, 2.1], 'NH (7.26) was not read, or not in full: type each shift before its bracket, as in “8.10 (NH)”.');
    expect(both(`${H}7.40–7.30 (m, 2H), ArH (7.40, 7.30), 2.10 (s, 3H)`).si.note).toContain('ArH (7.40, 7.30) was not read');
    for (const item of ['NH2 (5.20)', 'CH2 (2.45, -0.10)']) read(`${H}7.26 (s, 1H), ${item}, 2.10 (s, 3H)`, [7.26, 2.1], `${item} was not read, or not in full: type each shift before its bracket, as in “8.10 (NH)”.`);
  });
  it('a group with decimal commas is named too', () => {
    read(`${H}7,80 (s, 1H), ArH (7,40, 7,30), 2,10 (s, 3H)`, [7.8, 2.1], 'ArH (7,40, 7,30) was not read, or not in full: type each shift before its bracket, as in “8.10 (NH)”.');
    expect(both(`${H}7,80 (s, 1H), Rotamer 1 (7,26), 2,10 (s, 3H)`).si.note).toMatch(/Rotamer 1 \(7[.,]26\) was not read/);
  });
  it('a header with no brackets, with a temperature or a concentration, keeps decimal commas', () => {
    for (const header of ['100.6 MHz, CDCl3, 25.0 C', '101 MHz, 0.1 M, CDCl3']) read(`13C NMR, ${header}: ArC (140,2, 128,4), 60,5, 14,1.`, [140.2, 128.4, 60.5, 14.1]);
  });
  it('whole shifts of a group or a numbered isomer are read, in a list with points or commas', () => {
    for (const [item, shifts] of [
      ['Rotamer 1 (80, 79)', [80, 79]], ['Rotamer 1 (80, 3C)', [80]], ['Rotamer 1 (2C, 80)', [80]], ['Rotamer 1 (80, 14.1)', [80, 14.1]],
      ['C(CH3)3 (28)', [28]], ['C(CH3)3 (28 ppm)', [28]], ['C(CH3)3 (28, 3C)', [28]], ['C(CH3)3 (28, 31)', [28, 31]], ['2 x C(CH3)3 (28.3)', [28.3]],
      ['NHC(CH3)3 (28.3)', [28.3]], ['Si(CH3)2(tBu) (25.9, 18.2, -4.5)', [25.9, 18.2, -4.5]], ['methyl (14.1, 8.5)', [14.1, 8.5]],
    ] as [string, number[]][]) read(`${C}170.0, ${item}, 14.1.`, [170, ...shifts, 14.1]);
    read('13C NMR (101 MHz, CDCl3): 170,5, Rotamer 1 (80), 60,5, 14,1.', [170.5, 80, 60.5, 14.1]);
    for (const [item, shifts] of [['CH3 (21)', [21]], ['CH2 (45, 2C)', [45]]] as [string, number[]][]) expect(both(`${C}170.0, ${item}, 14.1.`).si.shifts, item).toEqual([170, ...shifts, 14.1]);
    // (another formula's count is no shift either)
    for (const item of ['P(OEt)2 (62.1)', 'B(OH)2 (128.4)']) { const r = both(`${C}170.0, ${item}, 14.1.`); expect([r.check.shifts.includes(2), r.si.shifts.includes(2)], item).toEqual([false, false]); }
  });
  it('a header with no brackets keeps decimal commas whatever else it says', () => {
    for (const header of ['100.6 MHz, CDCl3 with 0.03% TMS', '100.6 MHz, CDCl3, 25.0 deg C']) read(`13C NMR, ${header}: ArC (140,2, 128,4), 60,5, 14,1.`, [140.2, 128.4, 60.5, 14.1]);
  });
  it('the literature’s groups after the list are read by neither reader, whatever they are called', () => {
    for (const item of ['iPr-methyl (22.5)', 'tBu (28.9)', 'nBu (13.8)', 'Si(CH3)3 (-1.1)']) read(`${C}170.0, 14.1; lit. ${item}.`, [170, 14.1]);
  });
  it('a bracket is read whole or not at all: counts, commas and slashes make up no shift', () => {
    for (const [item, shifts] of [
      ['CH3 (28.3, 12C)', [28.3]], ['CH3 (28.3, 2C)', [28.3]], ['C(CH3)3 (12C, 28.3)', [28.3]], ['ArC (140.2, 12C, 128.4)', [140.2, 128.4]], ['ArC (140.2 (12C), 128.4)', [140.2, 128.4]],
    ] as [string, number[]][]) read(`${C}170.0, ${item}, 14.1.`, [170, ...shifts, 14.1]);
    for (const [item, shifts] of [
      ['Rotamers (80,1/79,5)', [80.1, 79.5]], ['ArC (140,2,128,4)', [140.2, 128.4]], ['OMe (55,3,3,80)', [55.3]], ['OMe (55,3/3,80)', [55.3]], ['SiMe3 (-1.1)', [-1.1]], ['ArC (140.2, 128.4)', [140.2, 128.4]], ['ArC (140,2, 12C, 128,4)', [140.2, 128.4]],
    ] as [string, number[]][]) read(`${C}170,0, ${item}, 14,1.`, [170, ...shifts, 14.1]);
    // (in a list with points "28,80" may be two whole shifts)
    for (const item of ['Boc (28,80)', 'ArC (140,2,128,4)']) { const r = both(`${C}170.0, ${item}, 14.1.`); expect(r.si, item).toMatchObject({ shifts: [170, 14.1] }); expect(r.si.note, item).toContain('was not read'); }
    for (const item of ['Boc (28.3, 80,1)', 'SiMe3 (3,80 and 8)', 'Si(iPr)3 (3.80; 3.80; 8)']) expect(both(`${C}170.0, ${item}, 14.1.`).si.note, item).toContain(`${item} was not read`);
  });
  it('a methyl’s carbon under 10 ppm, or named in words, is told from its proton', () => {
    for (const [item, shift] of [['methyl (21.0, 2.35)', 21], ['methyl carbon (14.1, 0.90)', 14.1], ['CH3 (9.8, 1.25)', 9.8], ['CH3 (1.25, 9.8)', 9.8], ['O-Me (55.3, 3.80)', 55.3], ['methoxy (55.3, 3.80)', 55.3]] as [string, number][]) read(`${C}170.0, ${item}, 14.1.`, [170, shift, 14.1]);
  });
  it('a formula with a propyl or butyl in its brackets gives its shifts and not its count', () => {
    for (const [item, shifts] of [['Si(iPr)3 (18.2, 12.5)', [18.2, 12.5]], ['P(iPr)2 (18.2)', [18.2]], ['Si(tBu)2 (25.9)', [25.9]], ['B(n-Bu)2 (25.0)', [25]], ['Sn(nBu)3 (25.0, 13.8, 9.1)', [25, 13.8, 9.1]], ['P(OEt)2 (62.1)', [62.1]]] as [string, number[]][]) read(`${C}170.0, ${item}, 14.1.`, [170, ...shifts, 14.1]);
  });
  it('the literature’s shift after a long label stops nothing', () => {
    for (const gap of ['', ' ', '   ']) expect(() => both(`${C}170.0, 14.1; lit. nBu-methyl''${gap}(${gap}-128.456), 21.0.`)).not.toThrow();
  });
  it('a ratio, a share or a count of isomers is no shift', () => {
    for (const item of ['rotamers (60/40)', 'diastereomers (85/15)', 'rotamers (85, 15)', 'rotamers (60.0/40.0)', 'rotamers (2)', 'C(CH3)3 (9)', 'major (60)', 'CH3 (3, 0.90)']) expect(both(`${C}170.0, ${item}, 14.1.`).si.shifts, item).toEqual([170, 14.1]);
    read(`${C}170.0, Rotamers (80.1/79.5), 14.1.`, [170, 80.1, 79.5, 14.1]);
  });
  it('a dotted number of other data, a peak’s details or the header leaves a list its decimal commas', () => {
    for (const text of [
      `${C}170,0, Boc (28,3, 80,1), 14,1; HRMS calcd 299.1234.`, `${C}170,0 (d, J = 8.0 Hz), Boc (28,3, 80,1), 14,1.`, `${C}170,0, Boc (28,3, 80,1), 14,1 (d, J = 8.0 Hz).`,
      '13C NMR δ (100.6 MHz, CDCl3): 170,0, Boc (28,3, 80,1), 14,1.',
    ]) expect(both(text).si.shifts, text).toEqual([170, 28.3, 80.1, 14.1]);
    read(`${C}170, 128, 120, 60, Boc (28,3, 80,1), 14.`, [170, 128, 120, 60, 28.3, 80.1, 14]);
  });
  it('a count first, a second shift later in a bracket and a glued label before a large shift lose nothing', () => {
    for (const [item, shifts] of [['CH3 (2C, 28.3)', [28.3]], ['C=O (2C, 170.5)', [170.5]], ['ArC (140.2, 2×C, 128.4)', [140.2, 128.4]], ['MeO (55.3, 3.80)', [55.3]]] as [string, number[]][]) read(`${C}170.0, ${item}, 14.1.`, [170, ...shifts, 14.1]);
    for (const item of ['ArH (7.40, d, 7.30, d)', 'CH2 (2.45, 2H, 2.31)']) { const r = both(`${H}7.80 (s, 1H), ${item}, 2.10 (s, 3H)`); expect([r.check, r.si], item).toEqual([r.si, r.si]); expect(r.si.note, item).toContain(`${item} was not read`); }
    read(`${H}7.80 (s, 1H), ArH (7.40, ddd, J = 8.0, 1.5, 0.5 Hz, 1H), 2.10 (s, 3H)`, [7.8, 7.4, 2.1]);
    for (const glued of ['128.4Cq', '128.4CH', '128.4CH2']) read(`${C}170.0, ${glued}, 310.2, 14.1.`, [170, 128.4, 310.2, 14.1]);
  });
  it('the list’s decimal sign is that of its shifts outside brackets', () => {
    read(`${C}CO2Et (137,3); 2×CH2 (139,0; 66,4); 81,0.`, [137.3, 139, 66.4, 81]);
    read(`${C}C(CH3)3 (106,1, 2×C, 27,1 (d, J = 8.0 Hz)), 28,0; mp 121.5 °C.`, [106.1, 27.1, 28]);
    read('13C NMR (101 MHz, CDCl3): C-1 (119.9), 134.0.', [119.9, 134]);
    for (const text of [`${C}170,0, Boc (28,3, 80,1), 14,1, HRMS 123.4567`, `${C}170,0, Boc (28,3, 80,1), 14,1, mp 121.5 °C.`, `${C}170,0, Boc (28,3, 80,1), ArC (140.2, 128.4), 14,1.`]) {
      const r = both(text), more = text.includes('ArC') ? [140.2, 128.4] : [];
      expect([r.check.shifts, r.si.shifts], text).toEqual([[170, 28.3, 80.1, ...more, 14.1], [170, 28.3, 80.1, ...more, 14.1]]);
    }
  });
  it('a shift’s own bracket inside its group’s, and how many of a group there are, lose no shift and make up none', () => {
    for (const [item, shifts] of [
      ['ArC (140.2 (2×C), 128.4)', [140.2, 128.4]], ['ArC (140.2 (CH), 128.4)', [140.2, 128.4]], ['ArC (140.2 (d, J = 8.0 Hz), 128.4)', [140.2, 128.4]],
      ['2×Boc (28.3, 80.1)', [28.3, 80.1]], ['2 x SiMe3 (-1.1)', [-1.1]], ['2×Boc (28.3)', [28.3]], ['SiMe3 (-4)', [-4]], ['Major (170)', [170]],
    ] as [string, number[]][]) read(`${C}170.0, ${item}, 14.1.`, [170, ...shifts, 14.1]);
    for (const item of ['C-1 (140.2, 2C, 128.4)', 'C-1 (140.2/128.4)', 'Cq (140.2 (2C)), C2 (128.4)']) read(`${C}170.0, ${item}, 14.1.`, [170, 140.2, 128.4, 14.1]);
    expect(both(`${C}170.0, C-1 (140.2, d, 128.4), 14.1.`).si.note).toContain('was not read');
  });
  it('couplings typed without Hz are as many as the multiplicity says, and a number after them is a shift', () => {
    for (const more of ['d, J = 8.0, 2H', 'dd, J = 8.0, 1.5, 2H', '2H, dd, J = 8.0, 1.5', 'd, J = 8.0, 1.5, 0.5 Hz', 'dd, J1 = 8.0, J2 = 1.5, 2H', 'J = 8.0, 2H']) expect(holdsAnotherShift(more), more).toBe(false);
    for (const more of ['d, J = 8.0, 7.30, 2H', 'd, J = 8.0, 7.30', 'd, J = 8.0 Hz, 7.30', 'dd, J1 = 8.0, J2 = 1.5, 7.30', 'J = 8.0, 7.30, d', 'd, J = 245.1, 128.4']) expect(holdsAnotherShift(more), more).toBe(true);
    read(`${H}H-2 (7.26, d, J = 8.0, 2H), 2.10 (s, 3H)`, [7.26, 2.1]);
    read(`${H}H-2 (7.26, 2H, dd, J = 8.0, 1.5), 2.10 (s, 3H)`, [7.26, 2.1]);
    const lost = both(`${H}H-2 (7.26, d, J = 8.0, 7.30, 2H), 2.10 (s, 3H)`);
    for (const r of [lost.check, lost.si]) expect(r.note ?? r.shifts).toEqual(r.note ? expect.stringContaining('was not read') : [7.26, 7.3, 2.1]);
  });
  it('how many of a group of more words there are makes up no shift', () => {
    for (const item of ['2×aryl carbons (128.4)', '2 x aromatic CH (128.4)', '2×aryl C (128.4)', '2 × quaternary carbons (128.4)']) read(`${C}170.0, ${item}, 14.1.`, [170, 128.4, 14.1]);
    read(`${C}2×aryl carbons (140.2, 128.4), 14.1.`, [140.2, 128.4, 14.1]);
    read('13C NMR (101 MHz, CDCl3): 2×Boc (28.3, 80.1), 14.1.', [28.3, 80.1, 14.1]);
  });
  it('a dotted number that is no shift of the list, after a “;” or before Hz, leaves its decimal commas', () => {
    for (const end of ['; J = 8.0 Hz, 7.5 Hz, 1.5 Hz', '; 1JCF = 245.1 Hz, 3JCF = 8.0 Hz', '; tR = 3.45 min, 2.5 mg/mL']) {
      const r = both(`${C}170,0, Boc (28,3, 80,1), 14,1${end}`);
      expect([r.check.shifts.slice(0, 4), r.si.shifts.slice(0, 4)], end).toEqual([[170, 28.3, 80.1, 14.1], [170, 28.3, 80.1, 14.1]]);
    }
  });
  it('a proton list that starts with CH or CH3 is no carbon list', () => {
    const note = (item: string) => `${item} was not read, or not in full: type each shift before its bracket, as in “8.10 (NH)”.`;
    read(`${H}CH3 2.10 (s, 3H), Rotamer 1 (7.40, 7.30)`, [2.1], note('Rotamer 1 (7.40, 7.30)'));
    read(`${H}CH 7.26 (s, 1H), SiMe3 (0.07)`, [7.26], note('SiMe3 (0.07)'));
  });
  it('the number of a label whose bracket is not read is no shift', () => {
    const note = 'H-2 (7.26, d, 7.30, d) was not read, or not in full: type each shift before its bracket, as in “8.10 (NH)”.';
    read(`${H}H-2 (7.26, d, 7.30, d), 2.10 (s, 3H)`, [2.1], note);
    read(`${H}2.10 (s, 3H) and H-2 (7.26, d, 7.30, d)`, [2.1], note);
    expect(both(`${C}C-1 (140.2, d, 128.4), 14.1`).si.shifts).toEqual([14.1]);
  });
  it('more formulas, numbered isomers and isomer ratios', () => {
    for (const [item, shifts] of [
      ['P(O)(OEt)2 (62.1, 16.4)', [62.1, 16.4]], ['(CH2)3 (28.3)', [28.3]], ['Si(CH3)2t-Bu (25.9)', [25.9]], ['2×Rotamer 1 (80.1)', [80.1]],
      ['Major isomer 1 (80)', [80]], ['Rotamers (170/169)', [170, 169]], ['rotamers (60.0/40.0)', []], ['rotamers (60/40)', []], ['C-1 (-1.1)', [-1.1]],
    ] as [string, number[]][]) read(`${C}170.0, ${item}, 14.1.`, [170, ...shifts, 14.1]);
    read('13C NMR (101 MHz, CDCl3) 2×Boc (28.3, 80.1), 14.1.', [28.3, 80.1, 14.1]);
  });
  it('spaces between the numbers of a bracket that never closes take no time', () => {
    const t = performance.now();
    for (const gap of [' ', '  ', '   ']) for (const sep of [',', ' and', '/', ' ppm,']) for (const n of ['7.40', '128', '7,4', '80, 2C']) for (const name of ['ArH', 'Rotamer 1', 'C(CH3)3']) {
      const list = `${name} (${`${n}${gap}${sep}${gap}`.repeat(60)}`;
      for (const head of [C, H]) for (const end of ['', `x${'y'.repeat(90)})`]) { parsePeakReport(head + list + end); readPeaks(head + list + end); }
    }
    expect(performance.now() - t).toBeLessThan(8000);
  });
  it('a long list of groups is read quickly', () => {
    const t = performance.now();
    for (const item of ['Ar (', 'aryl carbons (140.2, 128.4', 'NH (8.10), ', 'Rotamers (80.1, 79.5), ', 'a (1.1,', 'lit ', 'C(CH3)3 (', 'Rotamer 1 (', 'lit. 13C NMR ', '[', 'NH (8.10) and ', 'ArH (7.40, a', '2×aryl c ', '(CH2)3 ', 'rotamers (60', 'P(O)(OEt)2 ', '(101 MHz) 2×']) both(C + '170.0, ' + item.repeat(4000));
    expect(performance.now() - t).toBeLessThan(8000);
  });
});

describe('after the two readers were joined with later changes', () => {
  it('couplings with no Hz typed before their multiplicity are not taken for a second shift', () => {
    const t = `${H}7.60, H-2 (7.40, J = 8.0, 1.5, dd, 2H), 1.00.`;
    expect(readPeaks(t).peaks.map((p) => p.shift)).toEqual([7.6, 7.4, 1]);
  });
  it('an isomer ratio followed by more text is no pair of shifts', () => {
    read(`${C}170.0, 14.1; rotamers (60.0/40.0). Data for the major isomer.`, [170, 14.1]);
  });
});

describe('counts before a group and a ratio at a line’s end', () => {
  it('a count before a group with a whole shift is no shift', () => {
    read(`${C}170.0, 2×Boc (28), 14.1.`, [170, 28, 14.1]);
  });
  it('an isomer ratio at the end of a line is no pair of shifts', () => {
    expect(parsePeakReport(`${C}170.0, 14.1, rotamers (60.0/40.0)\nHRMS (ESI) m/z 100.`).lists[0].peaks.map((p) => p.value)).toEqual([170, 14.1]);
  });
});
