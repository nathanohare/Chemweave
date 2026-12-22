// NMR report readers (Check NMR Data and the SI Project), vapor pressures and space groups: a second round of review findings.
// Reports are written here; no file made by another program is used. Tests named "still" hold readings that an earlier version
// of these fixes lost.
//
// Chemistry sources:
// - shifts: Fulmer et al., Organometallics 2010, 29, 2176, doi:10.1021/om100106e, Table 2 (13C, CDCl3): ethyl acetate 171.36 (CO),
//   60.49 (CH2), 21.04 (CH3CO), 14.19 (CH3); toluene 137.89 (C), 129.07 (2 CH), 128.26 (2 CH), 125.33 (CH), 21.46 (CH3). Residual
//   peaks, Table 1: CHCl3 7.26, C6D5H 7.16, DMSO 2.50. TMS is the 0 ppm reference. Whole
//   numbers here are these shifts rounded; the −63.5, −63 and −12 of the 19F and 31P lists are only numbers to read back.
// - vapor pressure: water, 17.5 mmHg at 20 °C (CRC Handbook of Chemistry and Physics, Vapor Pressure of Water).
// - space groups: International Tables for Crystallography, vol. A: P31m no. 157, P31c no. 159, R32 no. 155 (H32 its hexagonal
//   setting), P3(1) no. 144, P6(1) no. 169, P4(2)/mnm no. 136.
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import * as siNmr from '../src/si/nmr';
import { vpMmHg } from '../src/kb/compounds';
import { spaceGroupMarked } from '../src/chem/crystal';
import { overBudget } from './matrix';

const checkPeaks = (text: string) => parsePeakLists(text)[0]?.peaks ?? [];
const carbon = (list: string) => `13C NMR (101 MHz, CDCl3) δ ${list}`;
/** Both readers' shifts of a 13C list, which must be the same. */
function shifts(list: string): number[] {
  const text = carbon(list), si = siNmr.peaks(text).map((p) => p.shift);
  expect([text, checkPeaks(text).map((p) => p.value)]).toEqual([text, si]);
  return si;
}
const counts = (list: string) => checkPeaks(carbon(list)).map((p) => p.n);
/** Both readers' solvent of a 1H report with this header, which must be the same. */
function solvent(header: string): string {
  const text = `1H NMR (400 MHz, ${header}) δ 7.26 (s, 1H)`, si = siNmr.solventOf(text);
  expect([header, parsePeakLists(text)[0]?.solvent ?? '']).toEqual([header, si]);
  return si;
}
const fluorine = (list: string) => siNmr.peaks(`19F NMR (376 MHz, CDCl3) ${list}`).map((p) => p.shift);

describe('NMR: a standard with a word before "as"', () => {
  it('still leaves the solvent of the sample', () => {
    for (const word of ['used', 'added', 'sealed', 'solution', 'signal', 'residual peak']) expect([word, solvent(`THF, C6D6 ${word} as external standard`)]).toEqual([word, 'THF-d8']);
    expect(solvent('THF, TMS in C6D6 used as external standard')).toBe('THF-d8');
    expect(siNmr.solventOf('31P NMR (162 MHz, THF, C6D6 used as external standard) δ 0.0')).toBe('THF-d8');
    expect(solvent('C6D6 used as internal standard, CDCl3')).toBe('CDCl3');
  });
  it('names no solvent when it is kept outside the sample', () => {
    for (const h of ['TMS in C6D6 used as external standard', 'H2O, C6D6 used as external standard', 'CDCl3 as the external reference', 'CDCl3 as external lock', 'CDCl3 as external NMR standard', 'C6D6 (δ 7.16) as external standard']) expect([h, solvent(h)]).toEqual([h, '']);
  });
});

describe('NMR: a solvent named after the internal standard', () => {
  it('still is the sample\'s in the SI Project', () => {
    for (const [h, s] of [['C6D6 as internal standard in CDCl3', 'CDCl3'], ['DMSO-d6 as internal standard in D2O', 'D2O'], ['benzene-d6 as internal standard in toluene-d8', 'toluene-d8']]) expect([h, siNmr.solventOf(`1H NMR (400 MHz, ${h}) δ 7.26 (s, 1H)`)]).toEqual([h, s]);
  });
  it('is the sample\'s in Check NMR Data too', () => {
    for (const [h, s] of [['C6D6 as internal standard in CDCl3', 'CDCl3'], ['TMS as internal standard in CDCl3', 'CDCl3'], ['DMSO-d6 as internal standard in D2O', 'D2O'], ['benzene-d6 as internal standard in toluene-d8', 'toluene-d8'], ['C6D6 as internal standard (CDCl3)', 'CDCl3']]) expect([h, solvent(h)]).toEqual([h, s]);
  });
});

describe('NMR: a solvent as its own internal standard', () => {
  it('is read with a note in brackets after it, or its residual form before it', () => {
    for (const h of ['CDCl3 (0.03% TMS) as internal standard', 'CDCl3 (7.26 ppm) as internal standard', 'CDCl3(7.26 ppm) as internal standard', 'residual CHCl3 in CDCl3 as internal standard', 'CDCl3 (residual CHCl3) as internal standard']) expect([h, solvent(h)]).toEqual([h, 'CDCl3']);
    expect(solvent('DMSO-d6 (δ 2.50) as internal standard')).toBe('DMSO-d6');
    expect(solvent('(CD3)2SO (δ 2.50) as internal standard')).toBe('DMSO-d6');
  });
  it('is no solvent of a neat sample, one in a solvent with no deuterium, or when only a little of it is there', () => {
    for (const h of ['neat, CDCl3', 'CCl4, CDCl3', 'CS2, C6D6', 'TFA, D2O', 'AcOH, CDCl3', 'dioxane, CDCl3', 'H2O, CD3OD', 'C6D6 (0.05%)', 'C6D6 (5 µL)']) expect([h, solvent(`${h} as internal standard`)]).toEqual([h, '']);
  });
  it('is found in time in step with the length of the header', () => {
    const { problems } = overBudget(() => solvent(`${'CDCl3 '.repeat(8000)}as internal standard`), { ms: 1500 });
    expect(problems).toEqual([]);
  });
});

describe('NMR: a decimal with a bare C after a labeled shift', () => {
  it('is a shift above 100, whichever way the labels are written', () => {
    expect(shifts('128.26 (ArCH), 137.89 C.')).toEqual([128.26, 137.89]);
    expect(shifts('21.46 (CH3), 125.33 (CH), 137.89 C')).toEqual([21.46, 125.33, 137.89]);
    expect(shifts('21.46 ArCH3, 137.89 C')).toEqual([21.46, 137.89]);
  });
  it('still is a temperature at 20 to 30, after any label but C, CH, CH2 and CH3', () => {
    for (const list of ['60.49 OCH2, 25.0 C', '60.49 OCH2, 22.5 C.', '60.49 (CH2), 25.0 C', '60.49 OCH2 and 25.0 C']) expect([list, shifts(list)]).toEqual([list, [60.49]]);
    expect(shifts('14.19 CH3, 171.36 C=O, 25.0 C')).toEqual([14.19, 171.36]);
    expect(shifts('30.1 Cs2CO3, 25.0 C')).toEqual([30.1]);
    // (these four labels are read as before)
    expect(shifts('60.49 CH2, 25.0 C')).toEqual([60.49, 25]);
  });
  it('is read by the list\'s own way of labeling between the two', () => {
    expect(shifts('60.49 OCH2, 80.0 C')).toEqual([60.49, 80]);
    expect(shifts('60.49 (CH2), 80.0 C')).toEqual([60.49]);
    expect(shifts('60.49 OCH2, 25.0 C, 14.19 CH3')).toEqual([60.49, 25, 14.19]);
  });
});

describe('NMR: the number of a label after a shift', () => {
  it('still leaves a shift glued to its heading', () => {
    for (const list of ['δF-63 (s, 3F)', 'δF−63', 'δP–12']) expect([list, fluorine(list).length]).toEqual([list, 1]);
  });
  it('and that shift keeps its minus sign', () => {
    expect(fluorine('δF-63 (s, 3F)')).toEqual([-63]);
    expect(fluorine('δF−63.5 (s, 3F)')).toEqual([-63.5]);
    expect(fluorine('δP–12')).toEqual([-12]);
    expect(fluorine('δF -63.5 (s, 3F)')).toEqual([-63.5]);
  });
  it('is no shift for a label of any kind', () => {
    for (const label of ['C-3', 'C–3', 'Cq-4', 'Ar-2', 'Ha-2', 'CH2-3', 'OMe-4']) expect([label, shifts(`60.49 ${label}, 14.19`)]).toEqual([label, [60.49, 14.19]]);
    expect(shifts('60.49, C-3')).toEqual([60.49]);
  });
});

describe('NMR: a count of carbons, or another word that starts with a number', () => {
  it('is the count of the shift written after it, in a list with its labels first', () => {
    expect(shifts('C=O 171.36, 2CH 129.07')).toEqual([171.36, 129.07]);
    expect(counts('C=O 171.36, 2CH 129.07')).toEqual([undefined, 2]);
    expect(counts('2CH 129.07, 2CH 128.26, CH 125.33')).toEqual([2, 2, undefined]);
    expect(counts('129.07 2CH, 128.26 2C, 125.33')).toEqual([2, 2, undefined]);
  });
  it('ends no list of whole numbers', () => {
    expect(shifts('171, 162d, 115, 21')).toEqual([171, 162, 115, 21]);
    for (const count of ['2C', '2xC', '2×C', '2 × CH', '2 C']) {
      expect([count, shifts(`138, 129 ${count}, 125, 21`)]).toEqual([count, [138, 129, 125, 21]]);
      expect([count, shifts(`129.1 ${count}, 125, 21`)]).toEqual([count, [129.1, 125, 21]]);
      expect([count, counts(`129.1 ${count}, 125, 21`)]).toEqual([count, [2, undefined, undefined]]);
    }
    expect(shifts('129.1, 2×C, 125, 21')).toEqual([129.1, 125, 21]);
    // (a temperature or a count of scans still does)
    expect(shifts('138, 129, 25 °C, 16 scans')).toEqual([138, 129]);
  });
});

describe('Knowledge Base: a comma in a vapor pressure', () => {
  it('is part of the number only before three digits', () => {
    expect(vpMmHg('25,17.5 mmHg')).toBeNull();
    expect(vpMmHg('1,2,3 mmHg')).toBeNull();
    expect(vpMmHg('1,234.5 mmHg')).toBeCloseTo(1234.5, 9);
    expect(vpMmHg('17.5 mmHg')).toBeCloseTo(17.5, 9);
    expect(vpMmHg('101325 Pa')).toBeCloseTo(760, 1);
  });
});

describe('Crystal data: space groups with a threefold axis and no spaces', () => {
  it('have no screw axis in P31m, P31c and H32', () => {
    // (no source needed: space groups' symbols, not SMILES; their numbers in International Tables are above)
    expect(spaceGroupMarked('P31m')).toBe('*P*31*m*');
    expect(spaceGroupMarked('P31c')).toBe('*P*31*c*');
    expect(spaceGroupMarked('H32')).toBe('*H*32');
    expect(spaceGroupMarked('P 31 m')).toBe('*P*31*m*');
  });
  it('and keep the ones they have', () => {
    expect(spaceGroupMarked('P31')).toBe('*P*3_{1}');
    expect(spaceGroupMarked('P61')).toBe('*P*6_{1}');
    expect(spaceGroupMarked('P42/mnm')).toBe('*P*4_{2}/*mnm*');
    // (P4_32_12, no. 96, with an underscore on one axis only)
    expect(spaceGroupMarked('P 4_3 21 2')).toBe('*P*4_{3}2_{1}2');
  });
  it('reads a long made-up one in one pass', () => {
    const start = performance.now();
    spaceGroupMarked('P' + '31a'.repeat(40000));
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
