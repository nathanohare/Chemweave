// An HRMS report whose printed ion formula carries an isotope label ([13C]). (The .xlsx unpack
// limit is tested in si-ms-reports.test.ts, beside the other Excel report tests, and Add Series
// names in sheet-series-name.test.ts.)

import { describe, expect, it } from 'vitest';
import * as I from '../src/si/si-import';

describe('Import SI: an HRMS report with an isotope-labeled ion formula', () => {
  // [1-13C]acetic acid, CH3(13C)OOH, M = C[13C]H4O2. Its [M+H]+ ion C[13C]H5O2+ = 12 + 13.00335484
  // + 5 × 1.00782503 + 2 × 15.99491462 − 0.00054858 = 62.03176 (C 12 by definition; 13C, H, O:
  // Atomic Mass Evaluation 2020, as in NIST's Atomic Weights and Isotopic Compositions; e⁻:
  // CODATA 2018). Unlabeled acetic acid, C2H4O2, would give [M+H]+ 61.02841.
  it('takes the labeled M off the labeled ion formula', () => {
    expect(I.mFormula('C[13C]H5O2', '[M+H]+', '62.0318')).toBe('C[13C]H4O2');
    expect(I.mFormula('C[13C]H5O2+', '[M+H]+', '')).toBe('C[13C]H4O2');
  });

  it('reads the labeled formula printed after "calcd for"', () => {
    for (const printed of ['C[13C]H5O2', '[C[13C]H5O2]+', '(C[13C]H5O2)+']) {
      const [value, calcd, formula] = I.parseHrms(`HRMS (ESI) m/z: [M+H]+ calcd for ${printed} 62.0318; found 62.0316.`);
      expect(value.adduct, printed).toBe('[M+H]+');
      expect([calcd, formula.replace(/\+$/, '')], printed).toEqual(['62.0318', 'C[13C]H5O2']);
    }
    // (unlabeled formulas are read as before)
    expect(I.parseHrms('HRMS (ESI) m/z: [M+H]+ calcd for [C12H12N]+ 170.0964; found 170.0960.')[2]).toBe('C12H12N+');
  });

  it('gives the compound its labeled formula on import', () => {
    const c = I.parseCompound('1', '[1-13C]acetic acid', []);
    I.parseData('HRMS (ESI) m/z: [M+H]+ calcd for C[13C]H5O2 62.0318; found 62.0316.', c);
    expect(c.values.hrms?.formula).toBe('C[13C]H4O2');
    expect(c.warnings).toEqual([]);
  });
});

describe('Import SI: outside reviews of #921', () => {
  // Masses: 12C 12 by definition; 1H 1.00782503, 2H 2.01410178, 13C 13.00335484, 16O 15.99491462,
  // 81Br 80.9162897 (Atomic Mass Evaluation 2020, as in NIST's Atomic Weights and Isotopic
  // Compositions); e⁻ 0.00054858 (CODATA 2018).

  it('reads a labeled formula with no count after any element ([13C]O)', () => {
    // [13C]O+, the M+ of carbon monoxide-13C: 13.00335484 + 15.99491462 − 0.00054858 = 28.99772
    const [, calcd, formula] = I.parseHrms('HRMS (EI) m/z: [M]+ calcd for [13C]O 28.9977; found 28.9977.');
    expect([calcd, formula]).toEqual(['28.9977', '[13C]O']);
  });

  it('takes the D of [M+D]+ off an ion written with [2H]', () => {
    // [M+D]+ of ethanol (C2H6O): C2H6[2H]O+ = 24 + 6 × 1.00782503 + 2.01410178 + 15.99491462
    // − 0.00054858 = 48.05542
    expect(I.mFormula('C2H6[2H]O', '[M+D]+', '48.0554')).toBe('C2H6O');
  });

  it('a natural isotope peak (calcd for C2H5[81Br]) gives the unlabeled compound', () => {
    // bromoethane's 81Br peak: C2H5[81Br]+ = 24 + 5 × 1.00782503 + 80.9162897 − 0.00054858 = 109.95487
    expect(I.mFormula('C2H5[81Br]', '[M]+', '109.9549')).toBe('C2H5Br');
    const c = I.parseCompound('1', 'bromoethane', []);
    I.parseData('HRMS (EI) m/z: [M]+ calcd for C2H5[81Br] 109.9549; found 109.9547.', c);
    expect(c.values.hrms?.formula).toBe('C2H5Br');
    // (and says so, so a labeled compound read this way can be put right)
    expect(c.warnings).toEqual(['HRMS: C2H5[81Br] was read as the ⁸¹Br peak of the natural compound, C2H5Br. If the compound is labeled, add the label to its formula or name.']);
    // (a 13C label, rare in nature, still makes a labeled compound: the test above)
    expect(I.mFormula('C[13C]H5O2', '[M+H]+', '62.0318')).toBe('C[13C]H4O2');
  });
});

describe('Import SI: second reviews of the #921 fixes', () => {
  // Masses: 12C 12 by definition; 1H 1.00782503, 10B 10.01293686, 16O 15.99491462, 23Na 22.98976928,
  // 37Cl 36.96590260 (Atomic Mass Evaluation 2020, as in NIST's Atomic Weights and Isotopic
  // Compositions); e⁻ 0.00054858 (CODATA 2018).

  it('keeps a ³⁷Cl label when the compound is named as labeled', () => {
    // chlorobenzene-37Cl, C6H5[37Cl]+ = 72 + 5 × 1.00782503 + 36.96590260 − 0.00054858 = 114.00448
    const c = I.parseCompound('1', 'chlorobenzene-37Cl', []);
    I.parseData('HRMS (EI) m/z: [M]+ calcd for C6H5[37Cl] 114.0045; found 114.0043.', c);
    expect(c.values.hrms?.formula).toBe('C6H5[37Cl]');
    expect(c.warnings).toEqual([]);
    // (unnamed, the same line is the natural compound's ³⁷Cl peak)
    expect(I.mFormula('C6H5[37Cl]', '[M]+', '114.0045')).toBe('C6H5Cl');
  });

  it('keeps a ¹⁰B label, which is enriched on purpose', () => {
    // phenylboronic acid-10B, C6H7[10B]O2+ = 72 + 7 × 1.00782503 + 10.01293686 + 2 × 15.99491462
    // − 0.00054858 = 121.05699
    expect(I.mFormula('C6H7[10B]O2', '[M]+', '121.0570')).toBe('C6H7[10B]O2');
  });

  it('keeps the label when no m/z is printed', () => {
    expect(I.mFormula('C2H5[81Br]', '[M]+', '')).toBe('C2H5[81Br]');
  });

  it('reads two labels on a natural peak alike (1,4-dichlorobenzene\'s [37Cl]2 peak)', () => {
    // C6H4[37Cl]2+ = 72 + 4 × 1.00782503 + 2 × 36.96590260 − 0.00054858 = 149.96256
    expect(I.mFormula('C6H4[37Cl]2', '[M]+', '149.9626')).toBe('C6H4Cl2');
  });

  it('takes the Na of [M+Na]+ off an ion written with [23Na]', () => {
    // phenol + Na: C6H6O[23Na]+ = 72 + 6 × 1.00782503 + 15.99491462 + 22.98976928 − 0.00054858 = 117.03109
    expect(I.mFormula('C6H6O[23Na]', '[M+Na]+', '117.0311')).toBe('C6H6O');
  });
});

describe('Import SI: re-check of the #921 fixes', () => {
  // Masses: 12C 12 by definition; 1H 1.00782503, 10B 10.01293686, 11B 11.00930517, 16O 15.99491462,
  // 79Br 78.9183376, 81Br 80.9162897 (Atomic Mass Evaluation 2020, as in NIST's Atomic Weights and
  // Isotopic Compositions); e⁻ 0.00054858 (CODATA 2018).

  it('reads an ¹¹B label as the natural peak, and says when a ¹⁰B label is kept', () => {
    // phenylboronic acid's 11B peak: C6H7[11B]O2+ = 72 + 7 × 1.00782503 + 11.00930517
    // + 2 × 15.99491462 − 0.00054858 = 122.05336 (11B is boron's most common isotope: no note)
    const b11 = I.parseCompound('1', 'phenylboronic acid', []);
    I.parseData('HRMS (EI) m/z: [M]+ calcd for C6H7[11B]O2 122.0534; found 122.0531.', b11);
    expect(b11.values.hrms?.formula).toBe('C6H7BO2');
    expect(b11.warnings).toEqual([]);
    // its 10B peak: 72 + 7 × 1.00782503 + 10.01293686 + 2 × 15.99491462 − 0.00054858 = 121.05699
    const b10 = I.parseCompound('2', 'phenylboronic acid', []);
    I.parseData('HRMS (EI) m/z: [M]+ calcd for C6H7[10B]O2 121.0570; found 121.0568.', b10);
    expect(b10.values.hrms?.formula).toBe('C6H7[10B]O2');
    expect(b10.warnings).toEqual(['HRMS: C6H7[10B]O2 is taken as ¹⁰B-labeled, as printed. If the m/z is the natural compound\'s ¹⁰B peak, take the label off its formula.']);
  });

  it('takes a name\'s mark as a label only when it is an isotope, written so', () => {
    // bromoethane's 81Br peak: 24 + 5 × 1.00782503 + 80.9162897 − 0.00054858 = 109.95487
    const line = 'HRMS (EI) m/z: [M]+ calcd for C2H5[81Br] 109.9549; found 109.9547.';
    const formulaFor = (name: string) => { const c = I.parseCompound('1', name, []); I.parseData(line, c); return c.values.hrms?.formula; };
    // (a locant, 81-Br, is no mass number)
    expect(formulaFor('bromide 81-Br')).toBe('C2H5Br');
    expect(formulaFor('[81Br]bromoethane')).toBe('C2H5[81Br]');
    expect(formulaFor('⁸¹Br-bromoethane')).toBe('C2H5[81Br]');
    expect(formulaFor('bromoethane-81Br')).toBe('C2H5[81Br]');
  });

  it('says nothing for a label on the most common isotope ([79Br])', () => {
    // bromoethane's 79Br peak: 24 + 5 × 1.00782503 + 78.9183376 − 0.00054858 = 107.95691
    const c = I.parseCompound('1', 'bromoethane', []);
    I.parseData('HRMS (EI) m/z: [M]+ calcd for C2H5[79Br] 107.9569; found 107.9567.', c);
    expect(c.values.hrms?.formula).toBe('C2H5Br');
    expect(c.warnings).toEqual([]);
  });
});

