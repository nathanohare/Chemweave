// @vitest-environment jsdom
//
// File-name nucleus and adduct leftovers (coordinators #664). File names are made up. Nuclei
// follow IUPAC NMR nomenclature (2001), Pure Appl. Chem. 73, 1795–1818. Chlorobenzene, C6H5Cl
// (PubChem CID 7964), stands in for an ion.

import { describe, expect, it, vi } from 'vitest';
import { guessSpectrum } from '../src/ui/si-mode';
import { nmrNucleus, nucleiInFileName } from '../src/si/spectra';
import { ChemError, infoFromCounts, isotopePattern, parseAdduct } from '../src/si/chem';

describe('a compound number after a prefix word and a separator', () => {
  it('is used only when nothing else is named, as right after SI', () => {
    for (const [n, want] of [['SI_13c_1H.pdf', '1H'], ['SI-13c_1H.pdf', '1H'], ['SI 13c_1H.pdf', '1H'], ['ESI_13c_1H.pdf', '1H'], ['Fig_13c_1H.pdf', '1H'], ['_13c_1H.pdf', '1H'], ['batch_SI_11b_13C.pdf', '13C']] as const) {
      expect(guessSpectrum(n), n).toBe(want);
    }
  });
  it('is still read when nothing else is named', () => {
    expect(guessSpectrum('SI_13c.pdf')).toBe('13C');
    expect(guessSpectrum('Fig_31p.pdf')).toBe('31P');
  });
  it('is a compound number only after the word on its own, not one run on from a word', () => {
    // (batch is no prefix word: its 13c is read as before)
    expect(nucleiInFileName('batch_13c_1H.pdf')).toEqual(['13C', '1H']);
    // (a prefix word after something already named starts nothing: 13c stays the compound's number)
    for (const [n, want] of [['13c_SI_1h.pdf', '1H'], ['13c_ESI_1h.pdf', '1H'], ['13c_Fig 1h.pdf', '1H'], ['2H_SI_13c.pdf', '13C'], ['SI13c_SI1h.pdf', '1H'], ['13c_SI11b.pdf', '11B'], ['SI_1h_13c.pdf', '13C']] as const) expect(guessSpectrum(n), n).toBe(want);
  });
  it('is read after ESI run on, as after SI', () => {
    expect(nucleiInFileName('ESI13c_1H.pdf')).toEqual(['1H']);
  });
  it('is read after "Fig." with or without a space, the way the abbreviation is written', () => {
    for (const n of ['Fig.13c_1H.pdf', 'Fig. 13c_1H.pdf', 'fig._13c_1H.pdf']) expect(nucleiInFileName(n), n).toEqual(['1H']);
    expect(nucleiInFileName('Fig.13c.pdf')).toEqual(['13C']);
  });
});

describe('SI run on from a letter written as more than one UTF-16 unit', () => {
  it('is not the word after a decomposed accent or a letter outside the Basic Multilingual Plane', () => {
    // "Cafe" + combining acute (NFD), and a mathematical bold capital A (U+1D400)
    for (const n of ['CaféSI13C.pdf', '\u{1D400}SI13C.pdf']) expect(nucleiInFileName(n), n).toEqual([]);
  });
});

describe('a file typed Other NMR, read leniently', () => {
  it('reads a compound number after SI as weak, so another named nucleus wins', () => {
    // the name names 13C, which is a type of its own: nothing is left for Other NMR, not the compound's 2H
    expect(nmrNucleus({ file: 'batch_SI2H_13C.pdf', type: 'Other NMR' })).toBeNull();
    expect(nmrNucleus({ file: 'SI2h_13C.pdf', type: 'Other NMR' })).toBeNull();
    // (the same rule for any compound's number after SI: "11b" and "15n" here are compounds' numbers, not 11B or 15N;
    // 15N is no type of its own, so this one took 15N before)
    expect(nmrNucleus({ file: 'SI11b_19F.pdf', type: 'Other NMR' })).toBeNull();
    expect(nmrNucleus({ file: 'SI_15n_13C.pdf', type: 'Other NMR' })).toBeNull();
    // (a lone 2H is still read, and one that starts the name before another nucleus, as before)
    expect(nmrNucleus({ file: '2H.pdf', type: 'Other NMR' })).toBe('2H');
    for (const f of ['2H_1H.pdf', '2H_13C.pdf', '2h_13C.pdf']) expect(nmrNucleus({ file: f, type: 'Other NMR' }), f).toBe('2H');
  });
});

describe('isotope patterns for an adduct written with many spaces', () => {
  it('works out the pattern but keeps no cache key the size of the text', () => {
    const info = infoFromCounts(new Map([['C', 6], ['H', 5], ['Cl', 1]]));
    const plain = isotopePattern(info, '[M+H]+', 1, 6);
    const padded = '[M' + ' '.repeat(5000) + '+H]+';
    const set = vi.spyOn(Map.prototype, 'set');
    try {
      expect(isotopePattern(info, padded, 1, 6)).toEqual(plain);
      expect(set.mock.calls.some(([key]) => typeof key === 'string' && key.length > 1000)).toBe(false);
    } finally {
      set.mockRestore();
    }
    // (an adduct longer than one can be written, as chem/hrms.ts's MAX_ADDUCT_LENGTH says, is refused: never kept)
    const many = '[M+' + 'H'.repeat(150) + ']+';
    const set2 = vi.spyOn(Map.prototype, 'set');
    try {
      expect(() => isotopePattern(info, many, 1, 6)).toThrow(ChemError);
      expect(() => parseAdduct(many)).toThrow(/too long/);
      expect(set2.mock.calls.some(([key]) => typeof key === 'string' && key.includes('H'.repeat(150)))).toBe(false);
    } finally {
      set2.mockRestore();
    }
    // (a tab inside is no space to the reader: it is refused, not answered from the cache)
    expect(() => isotopePattern(info, '[M+\tH]+', 1, 6)).toThrow();
  });
});
