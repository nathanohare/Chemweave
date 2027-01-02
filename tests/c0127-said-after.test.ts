// Import SI: a sentence after a compound's HRMS or CCDC number that gives none of their values is shown under Not recognized.
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';

const para = (markup: string): Rd.Para => ({ ...Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0]?.runs ?? [])) });
// (no source needed: a printed line, read back)
const HRMS = 'HRMS (ESI) m/z: [M+H]+ calcd for C8H9O 121.0648, found 121.0650.';
const left = (text: string): string[] => I.analyse(['**Acetophenone (1)**', text].map(para)).compounds[0].unrecognised;

describe('a sentence after an HRMS or CCDC value', () => {
  it('is kept when it only has a word such as "requires", "found" or "ion" in it', () => {
    for (const t of ['The reaction requires dry solvent.', 'The crystals were found in hexanes.', 'The molecular ion was not observed.', 'Compound 2 was found as a side product.', 'The product requires storage at –20 °C.', 'The reaction requires dry 1,2-dichloroethane.', 'The dimer was found in 1,4-dioxane.', 'This step requires 0.5 mL of 1,3,5-trimethylbenzene.', 'The reaction requires 1.5 equivalents of base.', 'The hydrogenation requires 1.0 µmol of catalyst.', 'The reaction requires 1.5 hours.', 'No peak was observed.', 'The dimer was found in 1,4\u2011dioxane.', 'The product requires storage at 0.5 mbar.']) {
      expect(left(`${HRMS} ${t}`)).toEqual([t]);
      expect(left(`CCDC 1234567. ${t}`)).toEqual([t]);
    }
  });

  it('is not listed when it gives the values', () => {
    expect(left('HRMS (EI) m/z: M+ calcd for C8H8O 120.0570. Found 120.0572.')).toEqual([]);
    expect(left('HRMS (ESI) m/z: [M+Na]+ calcd for C8H8ONa 143.0467. Found 143.0469 M + Na.')).toEqual([]);
    for (const t of ['Found 120.0572 (1.7 ppm).', 'Found 120.0572 (radical cation).', 'Also found 143.0469 [M+Na]+.', 'For the sodium adduct, calcd 143.0467, found 143.0469.']) expect(left(`HRMS (EI) m/z: M+ calcd for C8H8O 120.0570. ${t}`), t).toEqual([]);
    expect(left('HRMS (ESI) m/z: [M+H]+ calcd for C8H9O 121.0648. The mass found was 121.0650.')).toEqual([]);
    expect(left('Anal. Calcd for C8H8O: C, 79.97; H, 6.71. Found: C, 79.90; H, 6.70.')).toEqual([]);
  });
});
