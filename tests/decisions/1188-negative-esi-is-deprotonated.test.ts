// Decision (coordinators #1188, maintainer 2026-12-21): a negative-mode ESI HRMS entry with no adduct
// typed is read as [M−H]−, never [M+H]+. It is automatic: one typed is always kept. Only for ESI (or
// "negative" with no method named): EI gives the radical ion, and another method named stays as it was.
import { describe, expect, it } from 'vitest';
import { defaultAdduct, hrmsAdduct } from '../../src/si/fields';
import { hrmsCalc, monoisotopic } from '../../src/si/checks';
import { infoFromCounts, parseMFormulaAndCharge } from '../../src/si/chem';

describe('decision: negative ESI with no adduct is [M−H]− (coordinators #1188)', () => {
  it('however the negative mode is written', () => {
    for (const ion of ['ESI−', 'ESI-', 'ESI–', 'ESI⁻', 'ESI (−)', 'ESI(-)', 'ESI (-ve)', 'ESI -ve', '(−)-ESI', '(-)ESI', '−ESI', '-ESI', 'HRESIMS (−)', 'ESI-MS-', 'ESI-, TOF', 'ESI− mode',
      'nano-ESI (−)', 'ES-', 'ES⁻', 'ESI, negative', 'negative ESI', 'ESI neg.', 'ESI negative ion mode', 'ESI NI', 'electrospray, negative', 'negative', 'negative ion mode']) {
      expect(defaultAdduct(ion), ion).toBe('[M−H]−');
    }
  });
  it('but not a dash between words, positive or both modes, or another method', () => {
    for (const ion of ['', 'ESI', 'ESI+', 'ESI (+)', 'ESI-TOF', 'ESI - TOF', 'ESI–Orbitrap', 'ESI-MS', 'HR-ESI-MS', 'ESI-Q-TOF', 'ESI+/−', 'ESI±', 'ESI positive', 'ESI, positive and negative', 'APCI−', 'APCI negative', 'MALDI (−)', 'negative CI', 'DART negative']) {
      expect(defaultAdduct(ion), ion).toBe('[M+H]+');
    }
    expect(defaultAdduct('EI−')).toBe('[M]−•');
  });
  it('and a typed adduct is kept', () => {
    expect(hrmsAdduct({ ionization: 'ESI−', adduct: '[M+Cl]−' })).toBe('[M+Cl]−');
    expect(hrmsAdduct({ ionization: 'ESI−', adduct: '[M+H]+' })).toBe('[M+H]+');
  });
  it('so benzoic acid is calculated as the benzoate anion', () => {
    // benzoate, C7H5O2−: monoisotopic mass 121.02950 (PubChem CID 242, computed by PubChem)
    const info = infoFromCounts(parseMFormulaAndCharge('C7H6O2')[0], 0);
    const r = hrmsCalc(info, hrmsAdduct({ ionization: 'ESI (−)', adduct: '' }), '', 5);
    expect(Math.abs(monoisotopic(r).mz - 121.0295)).toBeLessThan(0.0001);
  });
  it('and reads a very long ionization at once', () => {
    const t = performance.now();
    for (const s of ['- '.repeat(50000), 'ESI ' + ' '.repeat(100000) + 'x', '('.repeat(100000)]) defaultAdduct(s);
    expect(performance.now() - t).toBeLessThan(500);
  });
});
