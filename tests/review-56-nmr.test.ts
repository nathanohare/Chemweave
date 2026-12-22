// NMR report readers (Check NMR Data and the SI Project), vapor pressures, space groups, crystal formulas and hydrogen-first
// labels: findings of a review, one describe for each. Reports, drawings and CIF text are written here; no file made by
// another program is used.
//
// Chemistry sources:
// - shifts: Fulmer et al., Organometallics 2010, 29, 2176, doi:10.1021/om100106e, Table 2 (13C, CDCl3): ethyl acetate
//   171.36 (CO), 60.49 (CH2), 21.04 (CH3CO), 14.19 (CH3); toluene 137.89 (C), 129.07 (2 CH), 128.26 (2 CH), 125.33 (CH),
//   21.46 (CH3); acetonitrile 116.43 (CN), 1.89 (CH3). Table 1 (1H): CHCl3 7.26. TMS is the 0 ppm reference.
// - vapor pressures: water, 17.5 mmHg at 20 °C (CRC Handbook of Chemistry and Physics, Vapor Pressure of Water); 760 mmHg
//   is 1 atm by definition.
// - space groups: International Tables for Crystallography, vol. A: P4(1)22 no. 91, P4(3)32 no. 212, P3(1)21 no. 152,
//   P6(5)22 no. 179, C222(1) no. 20, P2(1)2(1)2(1) no. 19, F23 no. 196, R32 no. 155.
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { withoutReference } from '../src/chem/nmr/frequency';
import * as siNmr from '../src/si/nmr';
import { vpMmHg } from '../src/kb/compounds';
import { spaceGroupMarked } from '../src/chem/crystal';
import { overBudget } from './matrix';

const checkPeaks = (text: string) => parsePeakLists(text)[0]?.peaks ?? [];
const carbon = (list: string) => `13C NMR (101 MHz, CDCl3) δ ${list}`;
/** Both readers' shifts of a 13C list, which must be the same. */
function shifts(text: string): number[] {
  const si = siNmr.peaks(text).map((p) => p.shift);
  expect([text, checkPeaks(text).map((p) => p.value)]).toEqual([text, si]);
  return si;
}
/** Both readers' solvent of a report, which must be the same. */
function solvent(text: string): string {
  const si = siNmr.solventOf(text);
  expect([text, parsePeakLists(text)[0]?.solvent ?? '']).toEqual([text, si]);
  return si;
}
const proton = (header: string) => `1H NMR (400 MHz, ${header}) δ 7.26 (s, 1H)`;

describe('NMR: the solvent of a header with an internal standard', () => {
  it('is the deuterated solvent named as the standard itself, when nothing else is named', () => {
    for (const h of ['CDCl3 as internal standard', 'residual CDCl3 as an internal standard', 'CDCl3 as the internal reference', 'TMS in CDCl3 as internal standard']) expect([h, solvent(proton(h))]).toEqual([h, 'CDCl3']);
    expect(solvent('13C NMR (101 MHz, (CD3)2CO as internal standard) δ 206.26')).toBe('acetone-d6');
    expect(solvent('1H NMR, 400 MHz, CDCl3 as internal standard, δ 7.26 (s, 1H)')).toBe('CDCl3');
  });
  it('is the sample\'s, before "relative to", "vs." or the name of the standard', () => {
    for (const h of ['CDCl3 relative to TMS as internal standard', 'CDCl3 vs. TMS as internal standard', 'CDCl3 against TMS as internal standard', 'CDCl3 TMS as internal standard', 'CDCl3 dimethyl sulfone as internal standard']) {
      expect([h, solvent(proton(h))]).toEqual([h, 'CDCl3']);
      expect([h, withoutReference(h)]).toEqual([h, 'CDCl3']);
    }
    expect(withoutReference('(CD3)2CO TMS as internal standard')).toBe('(CD3)2CO');
    expect(withoutReference('dimethyl sulfoxide-d6 TMS as internal standard')).toBe('dimethyl sulfoxide-d6');
    expect(withoutReference('D2O TSP-d4 as internal standard')).toBe('D2O');
  });
  it('is not the standard when another solvent is named, in a 2H report, or when it is kept outside the sample', () => {
    expect(solvent(proton('CD3OD, C6D6 as internal standard'))).toBe('CD3OD');
    expect(solvent(proton('H2O, CD3OD as internal standard'))).toBe('');
    expect(solvent(proton('C6D6 as internal standard in acetone'))).toBe('');
    expect(solvent(proton('CDCl3 as external reference'))).toBe('');
    expect(siNmr.solventOf(proton('C6D6 as external standard, D2O'))).toBe('D2O');
    expect(siNmr.solventOf(proton('TMS as external reference (CDCl3)'))).toBe('');
    expect(siNmr.solventOf('2H NMR (61 MHz, CDCl3 as internal standard) δ 7.26 (s)')).toBe('');
    expect(siNmr.headerWritten('2H NMR (61 MHz, CHCl3, C6D6 as internal standard) δ 7.26 (s)')).toBe('CHCl3');
  });
  it('reads a long header of words in time in step with its length', () => {
    const { problems } = overBudget(() => withoutReference(`${'dx '.repeat(30000)}as internal standard`), { ms: 1500 });
    expect(problems).toEqual([]);
  });
});

describe('Check NMR Data: a count of carbons written with no bracket', () => {
  it('is no shift, but the count of the shift before it', () => {
    for (const list of ['137.89, 129.07 2C, 128.26 2C, 125.33, 21.46', '137.89, 129.07, 2C, 128.26, 2C, 125.33, 21.46', '137.89 C, 129.07 CH, 2C, 128.26 2CH, 125.33 CH, 21.46 CH3']) {
      expect(shifts(carbon(list))).toEqual([137.89, 129.07, 128.26, 125.33, 21.46]);
      expect([list, checkPeaks(carbon(list)).map((p) => p.n)]).toEqual([list, [undefined, 2, 2, undefined, undefined]]);
    }
  });
  it('keeps the rest of a list of whole numbers', () => {
    expect(shifts(carbon('138, 129 2C, 128, 125, 21'))).toEqual([138, 129, 128, 125, 21]);
    // (ethyl acetate's shifts, rounded: the unit straight after one, and a C too big for a count)
    expect(checkPeaks(carbon('171, 60, 21, 14ppm')).map((p) => p.value)).toEqual([171, 60, 21, 14]);
    expect(checkPeaks(carbon('60, 21, 14, 171C')).map((p) => [p.value, p.n])).toEqual([[60, undefined], [21, undefined], [14, undefined], [171, undefined]]);
  });
  it('still reads a count in brackets, and a whole-number shift', () => {
    expect(checkPeaks(carbon('129.07 (2C), 21')).map((p) => [p.value, p.n])).toEqual([[129.07, 2]]);
    expect(shifts(carbon('171, 60, 21, 14'))).toEqual([171, 60, 21, 14]);
  });
});

describe('NMR: a carbon shift labeled with a bare C after another label', () => {
  it('is kept after a label of any kind, a label in brackets or "and"', () => {
    expect(shifts(carbon('60.49 OCH2, 171.36 C.'))).toEqual([60.49, 171.36]);
    expect(shifts(carbon('21.46 ArCH3, 137.89 C'))).toEqual([21.46, 137.89]);
    expect(shifts(carbon('14.19 Me, 171.36 C'))).toEqual([14.19, 171.36]);
    expect(shifts(carbon('125.33 CH and 137.89 C.'))).toEqual([125.33, 137.89]);
    expect(shifts(carbon('14.19 (CH3), 21.04 (CH3), 60.49 (CH2), 171.36 C.'))).toEqual([14.19, 21.04, 60.49, 171.36]);
    expect(shifts(carbon('14.19 (CH3), 60.49 (CH2) and 171.36 C'))).toEqual([14.19, 60.49, 171.36]);
  });
  it('is still a temperature where one is given', () => {
    const list = [171.36, 60.49];
    for (const t of ['171.36, 60.49, 25.0 C', '171.36 (C=O), 60.49 (CH2), 25.0 C', '171.36 (C=O), 60.49 (CH2), 80.0 C.', '171.36, 60.49; mp 120 C', '171.36 (C=O), 60.49 (CH2); mp 185.5 C', '171.36, 60.49, at 25 C', '171.36, 60.49, 25.0 C–30.0 C']) expect([t, shifts(carbon(t))]).toEqual([t, list]);
    for (const t of ['13C NMR (101 MHz, CDCl3, 25 C) δ 171.36, 60.49', '13C NMR (101 MHz, CDCl3, 25.0 C) 171.36, 60.49', '13C NMR, 101 MHz, CDCl3, 120.0 C, δ 171.36, 60.49']) expect([t, shifts(t)]).toEqual([t, list]);
    // (a solvent's name after an amount is no carbon's label)
    expect(siNmr.peaks(carbon('171.36, 60.49, 0.6 CDCl3, 25.0 C')).map((p) => p.shift)).not.toContain(25);
  });
});

describe('NMR: a shift labeled with a bond written with an en dash', () => {
  it('is read as with a hyphen, by either reader', () => {
    for (const dash of ['-', '‐', '‑', '–', '—', '−']) expect(shifts(carbon(`60.49 C${dash}O, 14.19 CH3`))).toEqual([60.49, 14.19]);
    expect(shifts(carbon('14.19 CH3, 60.49 C–O'))).toEqual([14.19, 60.49]);
    expect(shifts(carbon('116.43 C≡N, 1.89'))).toEqual([116.43, 1.89]);
  });
});

describe('SI Project: the number of a label after a shift', () => {
  it('is no shift, as in Check NMR Data', () => {
    expect(shifts(carbon('171.36 C-1, 60.49 C–3, 14.19'))).toEqual([171.36, 60.49, 14.19]);
    // (a negative shift and a range stay)
    expect(siNmr.peaks('1H NMR (400 MHz, CDCl3) δ 7.40-7.28 (m, 5H), -0.05 (s, 9H)').map((p) => [p.shift, p.end])).toEqual([[7.4, 7.28], [-0.05, null]]);
  });
});

describe('Knowledge Base: a vapor pressure written straight after a comma', () => {
  it('is read whole', () => {
    expect(vpMmHg('at 20 °C,17.5 mm Hg')).toBeCloseTo(17.5, 9);
    expect(vpMmHg('At 25 °C,760 mmHg')).toBeCloseTo(760, 9);
    expect(vpMmHg('20 °C,1,000 Pa')).toBeCloseTo(7.50062, 4);
  });
  it('and never from inside a number', () => {
    expect(vpMmHg('1,000 Pa')).toBeCloseTo(7.50062, 4);
    expect(vpMmHg(`1${'0'.repeat(45)}.5 mmHg`)).toBeNull();
    expect(vpMmHg(`1,${'0'.repeat(45)},760 mmHg`)).toBeNull();
    expect(vpMmHg('')).toBeNull();
  });
});

describe('Crystal data: a space group with underscores and no spaces', () => {
  it('has only its screw axes subscripted', () => {
    expect(spaceGroupMarked('P6_522')).toBe('*P*6_{5}22');
    expect(spaceGroupMarked('P4_122')).toBe('*P*4_{1}22');
    expect(spaceGroupMarked('P3_121')).toBe('*P*3_{1}21');
    expect(spaceGroupMarked('P4_332')).toBe('*P*4_{3}32');
    expect(spaceGroupMarked('C222_1')).toBe('*C*222_{1}');
    expect(spaceGroupMarked('P2_12_12_1')).toBe('*P*2_{1}2_{1}2_{1}');
    expect(spaceGroupMarked('P4_12_12')).toBe('*P*4_{1}2_{1}2');
  });
  it('and one with spaces, or two rotation axes and no underscore, is as printed', () => {
    expect(spaceGroupMarked('P 65 2 2')).toBe('*P*6_{5}22');
    expect(spaceGroupMarked('P 21/c')).toBe('*P*2_{1}/*c*');
    // (no source needed: a space group's symbol, not a SMILES; F23 is No. 196 and R32 No. 155 in International Tables for
    // Crystallography, Volume A, their digits rotation axes)
    expect(spaceGroupMarked('F23')).toBe('*F*23');
    expect(spaceGroupMarked('R32')).toBe('*R*32');
  });
});

describe('NMR: the solvent before "with capillary"', () => {
  it('is the sample\'s, as before "with a capillary"', () => {
    for (const h of ['CDCl3 with capillary of D3PO4', 'CDCl3 with a capillary of D3PO4', 'CDCl3 using capillary of D3PO4']) {
      expect([h, withoutReference(h)]).toEqual([h, 'CDCl3']);
      expect(siNmr.solventOf(`31P NMR (162 MHz, ${h}) δ 0.0`)).toBe('CDCl3');
      expect(solvent(proton(h))).toBe('CDCl3');
    }
    expect(withoutReference('CDCl3 capillary')).toBe('');
    expect(withoutReference('H2O with D2O capillary')).toBe('H2O');
  });
});
