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
    expect(c.warnings).toEqual([]);
    // (a 13C label, rare in nature, still makes a labeled compound: the test above)
    expect(I.mFormula('C[13C]H5O2', '[M+H]+', '62.0318')).toBe('C[13C]H4O2');
  });
});
