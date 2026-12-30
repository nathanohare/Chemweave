/**
 * Batch 15 of the low findings (coordinators #2413): the groups, labels, limits and remarks of a typed ¹H or ¹³C list,
 * read alike by Check NMR Data and an SI Project, with a note for what neither reads.
 */
import { describe, expect, it } from 'vitest';
import { parsePeakReport } from '../src/chem/nmr/check';
import { readPeaks } from '../src/si/nmr';

// The numbers only try how a list is typed: they are round values inside the usual ranges of each group (carbons 0 to 220 ppm, protons 0 to 12 ppm:
// E. Pretsch, P. Bühlmann, M. Badertscher, Structure Determination of Organic Compounds, 4th ed., Springer, 2009), of no measured compound. The
// reference of CDCl3, 77.16 ppm, is that of G. R. Fulmer et al., Organometallics 2010, 29, 2176 (doi:10.1021/om100106e).
const C = '13C NMR (101 MHz, CDCl3) δ ', H = '1H NMR (400 MHz, CDCl3) δ ';
type Shifts = (number | [number, number])[];
const check = (text: string): { shifts: Shifts; note: string | null } => {
  const { lists, leftOut } = parsePeakReport(text), list = lists[0];
  return { shifts: lists.flatMap((l) => l.peaks.map((p) => (p.lo === p.hi ? p.lo : [p.lo, p.hi] as [number, number]))), note: list?.longNote ?? (leftOut.join(' ') || null) };
};
const si = (text: string): { shifts: Shifts; note: string | null } => {
  const { peaks, note } = readPeaks(text);
  return { shifts: peaks.map((p) => (p.end === null ? p.shift : [p.shift, p.end])), note };
};
/** Both readers give these shifts and this note. */
const read = (text: string, shifts: Shifts, note: string | null = null) => {
  expect(check(text), `Check NMR Data: ${text}`).toEqual({ shifts, note });
  expect(si(text), `SI Project: ${text}`).toEqual({ shifts, note });
};
/** An item between two shifts of a carbon list, and of a proton list. */
const carbon = (item: string, shifts: number[], note: string | null = null) => read(`${C}170.0, ${item}, 14.1`, [170, ...shifts, 14.1], note);
const proton = (item: string, shifts: Shifts, note: string | null = null) => read(`${H}7.26 (s, 1H), ${item}, 1.20 (s, 3H)`, [7.26, ...shifts, 1.2], note);
const unread = (item: string, as: string) => `${item} was not read, or not in full: type each shift before its bracket, as in “${as}”.`;
const ofC = (item: string) => unread(item, '28.3 (tBu)'), ofH = (item: string) => unread(item, '8.10 (NH)');
const range = (n: string) => `${n} was left out: outside the range of this nucleus’s shifts.`;

describe('Typed NMR lists (coordinators #2413)', () => {
  it('proton shifts in a group’s bracket are not read as carbons', () => {
    for (const item of ['Ar (7.40, 7.30)', 'NH (8.10)', 'OMe (55.3, 3.80, 3.79)']) carbon(item, [], ofC(item));
    // (labels and groups with carbons keep theirs)
    read(`${C}C1 (170.5), C–2/6 (128.4), signals (77.2, 60.5), 14.1`, [170.5, 128.4, 77.2, 60.5, 14.1]);
    for (const [item, shifts] of [
      ['CH2 (29.7–29.1)', [[29.1, 29.7]]], ['Ar (140.2, 128.4, etc.)', [140.2, 128.4]], ['C=O (170.5 major, 169.8 minor)', [170.5, 169.8]], ['C6H5 (136.2, 128.4)', [136.2, 128.4]],
      ['N-CH3 (35.2)', [35.2]], ['C(O) (169.1)', [169.1]], ['CH(OMe)2 (104.5, 53.2)', [104.5, 53.2]], ['Cα (55.2)', [55.2]], ['CH=CH2 (136.1, 114.2)', [136.1, 114.2]], ['N(nBu)4 (58.5, 23.9)', [58.5, 23.9]],
    ] as [string, Shifts][]) expect([item, check(`${C}170.0, ${item}, 14.1`).shifts]).toEqual([item, [170, ...shifts, 14.1]]);
  });
  it('another atom’s shift and the literature’s in brackets are not read as carbons', () => {
    carbon('F-2 (141.2)', []);
    carbon('lit. Rotamer 1 (80.1, 79.5)', []);
    carbon('lit. Si(iPr)3 (18.2)', []);
  });
  it('a salt’s formula is no group of the compound', () => {
    carbon('Pd(OAc)2 (23.1, 180.2)', [], ofC('Pd(OAc)2 (23.1, 180.2)'));
  });
  it('an SI Project has the limits of Check NMR Data', () => {
    read(`${H}21.5 (s, 1H), 7.26 (s, 1H)`, [7.26], range('21.5'));
    read(`${C}170.0, -60.5, 14.1`, [170, 14.1], range('−60.5'));
    // (each list by its own nucleus)
    expect(si(`${H}7.26 (s, 1H). ${C}170.0, -60.5, 401.0, 14.1`)).toEqual({ shifts: [7.26, 170, 14.1], note: '−60.5 and 401.0 were left out: outside the range of this nucleus’s shifts.' });
    // (a hydride’s shift stays)
    read(`${H}7.26 (s, 1H), -25.3 (d, J = 8.0 Hz, 1H)`, [7.26, -25.3]);
  });
  it('a range with an end outside the limits is named whole', () => {
    proton('25.0–24.5 (m, 2H)', [], range('25.0–24.5'));
    proton('24.0–25.0 (m, 1H)', [], range('24.0–25.0'));
    read(`${C}170.0, 390.0–410.0, 14.1`, [170, 14.1], range('390.0–410.0'));
  });
  it('a number outside the limits is named at an end of the list, with its group or its multiplicity', () => {
    read(`${C}401, 170.0, 14.1`, [170, 14.1], range('401'));
    read(`${C}170.0, 14.1, 401`, [170, 14.1], range('401'));
    carbon('401 (C=O)', [], range('401'));
    for (const item of ['401.0 s', '401.0s']) carbon(item, [], range('401.0'));
  });
  it('a group’s whole numbers under 10 are named', () => {
    proton('NH (8)', [], ofH('NH (8)'));
    read(`${H}NH (8), 7.26 (s, 1H)`, [7.26], ofH('NH (8)'));
    for (const item of ['SiMe3 (0)', 'CH2 (8, 9)']) carbon(item, [], ofC(item));
  });
  it('O–H, N–H, “br” and “~” before a proton’s shift are named', () => {
    for (const item of ['NH (br, 8.10)', 'NH (~8.10)', 'O-H (5.10)', 'N-H (8.10)']) proton(item, [], ofH(item));
  });
  it('a group right after δH or δ = is named', () => {
    for (const d of ['δH', 'δ =']) read(`1H NMR (400 MHz, CDCl3) ${d} NH (8.10), 7.26 (s, 1H)`, [7.26], ofH('NH (8.10)'));
  });
  it('more groups give their carbons', () => {
    for (const [item, shifts] of [
      ['CH2CH3 (14.1, 8.5)', [14.1, 8.5]], ['mixture of rotamers (80.1, 79.5)', [80.1, 79.5]], ['COOMe (51.2, 170.3)', [51.2, 170.3]], ['CO2H (172.5, 171.2)', [172.5, 171.2]],
      ['O-SiMe3 (0.5, 1.2)', [0.5, 1.2]], ['CO2-tBu (80.1, 28.3)', [80.1, 28.3]], ['Et3Si (6.8, 4.9)', [6.8, 4.9]], ['SiMe2Ph (-1.5, -2.2)', [-1.5, -2.2]],
      ['carbonyls (170.5, 169.8)', [170.5, 169.8]], ['esters (170.5, 169.8)', [170.5, 169.8]], ['OMs (37.5, 38.5)', [37.5, 38.5]], ['OTf (118.5, 121.2)', [118.5, 121.2]],
      ['SO2Me (42.5, 44.2)', [42.5, 44.2]], ['CN (118.5, 117.2)', [118.5, 117.2]], ['Cy (33.5, 26.1)', [33.5, 26.1]], ['THP (98.5, 62.1)', [98.5, 62.1]], ['NH-Boc (28.3, 80.1)', [28.3, 80.1]],
    ] as [string, number[]][]) carbon(item, shifts);
  });
  it('a formula written from its methyls, an amide’s and a phosphonate’s give their carbons', () => {
    for (const [item, shifts] of [['(CH3)3C (28.3, 80.1)', [28.3, 80.1]], ['(CH3)3Si (1.3, -0.5)', [1.3, -0.5]], ['CON(CH3)2 (35.5, 38.1)', [35.5, 38.1]], ['PO(OEt)2 (62.5, 16.4)', [62.5, 16.4]]] as [string, number[]][]) carbon(item, shifts);
  });
  it('a methyl below 0 is read', () => {
    carbon('CH3 (-1.1)', [-1.1]);
  });
  it('a group’s bracket is read with a count, “br”, “~”, a last comma or more decimals in it', () => {
    for (const [item, shifts] of [
      ['Boc (28.3 × 3, 80.1)', [28.3, 80.1]], ['ArC (140.2, 128.4, br)', [140.2, 128.4]], ['Ar (~128.3, 140.1)', [128.3, 140.1]], ['Boc (80.1, 28.3,)', [80.1, 28.3]],
      ['Ar (140.2 [2C], 128.4)', [140.2, 128.4]], ['Boc (28.3000)', [28.3]],
    ] as [string, number[]][]) carbon(item, shifts);
    expect(readPeaks(`${C}170.0, Boc (28.3 × 3, 80.1)`).peaks[1].details).toBe('3C');
  });
  it('a whole number beside a shift in a bracket is read, not dropped', () => {
    carbon('Boc (80.1, -28)', [80.1, -28]);
    carbon('C=O (170.5, 169)', [170.5, 169]);
  });
  it('half a proton in a group’s bracket is its count', () => {
    proton('CH2 (2.45, 0.5H)', [2.45]);
  });
  it('the place of a group is no shift', () => {
    carbon('2-Py (149.9, 123.8)', [149.9, 123.8]);
    carbon('3,5-Me (21.0)', [21]);
    proton('3-H (8.10)', [], ofH('3-H (8.10)'));
    for (const r of [check, si]) expect(r(`${C}170.0, 5-CH3 (18), 14.1`).shifts).not.toContain(5);
  });
  it('infrared bands after a list are none of its shifts', () => {
    read(`${H}7.26 (s, 1H); ν = 2950 (m), 1715 (s) cm–1.`, [7.26]);
    read(`${C}170.0, 14.1; νmax/cm−1 2950, 1715`, [170, 14.1]);
    // (a frequency or a coupling written with ν is no end of a list)
    read(`${H}7.26 (s, 1H), ν = 150 Hz, 2.10 (s, 3H)`, [7.26, 2.1]);
    read('1H NMR (ν = 400 MHz, CDCl3) δ 7.26 (s, 1H), 1.20 (s, 3H)', [7.26, 1.2]);
  });
  it('a remark on the literature or on the isomers hides no group after it', () => {
    carbon('C=O (170.5, lit. 170.9), Boc (80.1, 28.3)', [170.5, 80.1, 28.3]);
    for (const remark of ['in agreement with lit. values', 'reported as 2 rotamers']) carbon(`${remark}, Boc (80.1, 28.3)`, [80.1, 28.3]);
    // (a list of the literature's still does: named where its own shifts can't be told)
    expect(si(`${C}170.5, 28.3, 14.1, lit. 170.4, Boc (28.4, 80.0)`).shifts).toEqual([170.5, 28.3, 14.1]);
  });
  it('one number after “cf.” or “lit.” is no shift', () => {
    for (const remark of ['cf. 14.2', 'lit. 12']) carbon(`${remark}, Boc (80.1, 28.3)`, [80.1, 28.3]);
  });
  it('what follows the literature\'s list stays apart from the list before it', () => {
    const lit = 'lit. 13C NMR (101 MHz, CDCl3) δ 170.4, 14.5';
    expect(check(`${C}170.0, 14.1; ${lit}; ${H}7.26 (s, 1H)`).shifts).toEqual([170, 14.1, 7.26]);
    expect(check(`13C NMR (101 MHz, CDCl3) δ 58.4, 18.3; lit. 13C NMR (101 MHz, CDCl3) δ 58.9, 18.6\n${H}7.26 (s, 1H)`).shifts).toEqual([58.4, 18.3, 7.26]);
    for (const rest of ['; IR (neat) 1740 cm-1', '; HRMS (ESI) m/z calcd for C9H10O2Na 173.0573, found 173.0570', '. IR (neat) 1740 cm-1']) read(`${C}170.0, 14.1; ${lit}${rest}`, [170, 14.1]);
  });
  it('the literature’s own list after the measured one is left out', () => {
    read(`${C}170.0, 14.1; cf. lit. ${C}170.4, 14.5`, [170, 14.1]);
    // (all of it, with a “;”, a line's end, a reference or a journal in it, and other data after it)
    for (const lit of ['lit. 13C NMR (101 MHz; CDCl3) δ 170.4; 60.9; 14.5.', 'cf. lit. 13C NMR (101 MHz, CDCl3): δ 170.4, 60.5,\n21.0, 14.5', 'lit. 13C NMR (ref. 12): δ 170.4, 162.3 (d; J = 245 Hz), 14.5 (ref. 12).',
      'lit. 13C NMR (J. Org. Chem. 2010, 75, 1234) δ 170.4, 14.5.', 'lit. 13C NMR, J. Org. Chem. 2010, 75, 1234, δ 170.4, 60.9, 14.5.', 'lit. 13C NMR, Angew. Chem. Int. Ed. 2011, 50, 1234, δ 170.4, 60.9, 14.5.', 'lit. ¹³C NMR (101 MHz, CDCl3) δ 170.4, 14.5']) read(`${C}170.0, 14.1; ${lit}`, [170, 14.1]);
    read(`${H}7.26 (s, 1H); lit. 1H NMR (400 MHz, CDCl3) δ 7.30 (s, 1H); 1.25 (s, 3H). ${C}170.0, 14.1`, [7.26, 170, 14.1]);
  });
  it('a reference’s shift after a list is no shift of it', () => {
    read(`${C}170.0, 14.1; referenced to 77.16 ppm`, [170, 14.1]);
    read(`${C}170,0, 128,4, 14,1; referenced to 77.16 ppm`, [170, 128.4, 14.1]);
  });
  it('a temperature with a point leaves decimal commas decimal', () => {
    read('13C NMR 101 MHz, 25.0 C, CDCl3, δC 170,0, 128,4, 14,1', [170, 128.4, 14.1]);
    expect(si(`${C}170,0, Boc (80,1, 28,3), 14,1, 25.0 C.`).shifts.slice(0, 4)).toEqual([170, 80.1, 28.3, 14.1]);
  });
  it('decimal commas with no spaces between the shifts are read', () => {
    read(`${C}170,0,128,4, Boc (80,1), 14,1`, [170, 128.4, 80.1, 14.1]);
    // (whole numbers stay whole)
    read(`${C}171,60,21`, [171, 60, 21]);
  });
  it('the note names an item as it was typed, with an example of the same nucleus', () => {
    read(`${H}7.26 (s, 1H), C(CH3)3 (1.25)`, [7.26], ofH('C(CH3)3 (1.25)'));
    carbon('OMe (3.80)', [], ofC('OMe (3.80)'));
  });
  it('counts and ratios in brackets are not named as unread shifts', () => {
    for (const item of ['carbons (12)', 'mixture of rotamers (80.0/20.0)', 'mixture of diastereomers (75.0/25.0)', 'rotamers (85, 15)', 'C(CH3)3 (9)']) carbon(item, []);
  });
});
