// SI checks ask for a ¹⁹F, ³¹P or ¹¹B spectrum only for atoms of that nucleus: fluorine and
// phosphorus are all ¹⁹F and ³¹P in nature and boron mostly ¹¹B (IUPAC, Isotopic compositions of
// the elements 2013, Pure Appl. Chem. 2016, 88, 293), so an ¹⁸F, ³²P or ¹⁰B label is another
// nucleus. Structures: fluorobenzene, trimethyl phosphate and phenylboronic acid, as textbook formulas.
import { describe, it, expect } from 'vitest';
import { heteroatomNuclei } from '../src/si/checks';
import { infoFromCounts } from '../src/si/chem';

const settings = { auto_nmr_31P: true, auto_nmr_11B: true };
const info = (entries: [string, number][]) => infoFromCounts(new Map(entries));

describe('SI checks: spectra asked for by the nuclei a structure has (coordinators #651)', () => {
  it('asks for ¹⁹F and ³¹P for fluorine and phosphorus as found in nature, or labeled with those masses', () => {
    expect(heteroatomNuclei(settings, info([['C', 6], ['H', 5], ['F', 1]]))).toEqual(['19F']);
    expect(heteroatomNuclei(settings, info([['C', 6], ['H', 5], ['19F', 1]]))).toEqual(['19F']);
    expect(heteroatomNuclei(settings, info([['C', 3], ['H', 9], ['O', 4], ['P', 1]]))).toEqual(['31P']);
  });

  it('asks for none for an ¹⁸F, ³²P or ¹⁰B label', () => {
    expect(heteroatomNuclei(settings, info([['C', 6], ['H', 5], ['18F', 1]]))).toEqual([]);
    expect(heteroatomNuclei(settings, info([['C', 3], ['H', 9], ['O', 4], ['32P', 1]]))).toEqual([]);
    expect(heteroatomNuclei(settings, info([['C', 6], ['H', 7], ['10B', 1], ['O', 2]]))).toEqual([]);
  });
});
