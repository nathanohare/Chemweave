import { describe, expect, it } from 'vitest';
import { parsePeakReport } from '../src/chem/nmr/check';
import { readPeaks } from '../src/si/nmr';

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
      ['aryl carbons (140.2, 128.4)', [140.2, 128.4]], ['C4 (128.4, 128.1)', [128.4, 128.1]],
    ] as [string, number[]][]) read(`${C}170.0, ${item}, 14.1.`, [170, ...shifts, 14.1]);
  });
  it('a carbon’s type glued to its shift leaves the shift', () => {
    read(`${C}170.0, 128.4Cq, 14.1.`, [170, 128.4, 14.1]);
  });
  it('a number no carbon can have is named', () => {
    read(`${C}170.0, 401.0, 14.1.`, [170, 14.1], '401.0 was left out: outside the range of this nucleus’s shifts.');
    read(`${C}170.0, 401.0, 402.0, 14.1.`, [170, 14.1], '401.0 and 402.0 were left out: outside the range of this nucleus’s shifts.');
  });
  it('a group whose numbers may be something else is named', () => {
    read(`${H}7.26 (s, 1H), NH (8.10), 2.10 (s, 3H)`, [7.26, 2.1], 'NH (8.10) was left out: not clear that the numbers in brackets are shifts.');
    expect(both(`${C}170.0, Ar (7.40, 7.30), 14.1.`).si).toEqual({ shifts: [170, 14.1], note: 'Ar (7.40, 7.30) was left out: not clear that the numbers in brackets are shifts.' });
  });
  it('solvents, minor isomers, other data and the literature are neither read nor named', () => {
    for (const item of ['CDCl3 (77.2)', 'DMSO (39.5)', 'TMS (0.0)', 'minor (169.5)', 'minor isomer (169.5, 80.2)', 'J (245.0)']) read(`${C}170.0, ${item}, 14.1.`, [170, 14.1]);
    for (const item of ['acetone (29.8)', 'benzene (128.4)', 'grease (29.7)', 'impurity (29.7)', 'residual solvent (77.2, 29.8)', 'F-2 (141.2)']) expect(both(`${C}170.0, ${item}, 14.1.`).si, item).toEqual({ shifts: [170, 14.1], note: null });
    for (const item of ['H2O (1.56)', 'water (3.33)', 'acetone (2.17)', 'CDCl3 (7.26)']) read(`${H}7.80 (s, 1H), ${item}, 2.10 (s, 3H)`, [7.8, 2.1]);
    read(`${C}C=O (170.5), OMe (55.2); lit. C=O (171.0), OMe (55.9)`, [170.5, 55.2]);
    read(`${C}170.0, 14.1; HRMS (ESI) m/z calcd for C12H12 299.1234, found 299.1230; purity (98.5).`, [170, 14.1]);
    read(`${H}7.26 (s, 1H), 2.10 (s, 3H); Rf (0.35); HPLC (98.5)`, [7.26, 2.1]);
  });
  it('a long list of groups is read quickly', () => {
    const t = performance.now();
    for (const item of ['Ar (', 'aryl carbons (140.2, 128.4', 'NH (8.10), ', 'Rotamers (80.1, 79.5), ', 'a (1.1,', 'lit ']) both(C + '170.0, ' + item.repeat(4000));
    expect(performance.now() - t).toBeLessThan(8000);
  });
});
