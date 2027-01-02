// Where chemical names and words of chemistry break at the end of a line. (no source needed: no chemistry values)
import { describe, expect, it } from 'vitest';
import { hyphenPoints } from '../src/text/hyphenate';

const shown = (w: string) => Array.from(w).map((c, i) => (hyphenPoints(w).includes(i) ? `-${c}` : c)).join('');

describe('hyphenation of chemical names', () => {
  it('breaks a name between its parts only', () => {
    for (const w of ['cyclo-hexane', 'Cyclo-hexanone', 'tri-phenyl-phosphine', 'hexa-methyl-di-silazide', 'phenyl-acetylene', 'di-iso-propyl-ethyl-amine', 'tetra-hydro-furan',
      'tri-fluoro-methane-sulfonate', 'hydro-chloride', 'tolu-ene-sulfonyl', 'phenyl-alanine', 'regio-selec-tiv-ity', 'intra-molec-ular', 'hexane', 'ace-tone', 'photo-cata-lyst']) {
      expect(shown(w.replaceAll('-', ''))).toBe(w);
    }
  });
  it('breaks a plural, and a name whose end is not in the list, the same way', () => {
    for (const w of ['tri-phenyl-phosphines', 'methyl-cyclo-hexanes', 'di-chloro-methanes', 'butyl-tri-methyl-plumbane', 'tetra-ethyl-lead', 'di-phenyl-hy-dan-toin', 'hexa-chloro-phene', 'tetra-hydro-cannabi-nol']) {
      expect(shown(w.replaceAll('-', ''))).toBe(w);
    }
  });
  it('leaves other words to the patterns', () => {
    // (the breaks of these words in Liang's own list, as before)
    expect(shown('chromatography')).toBe('chro-matog-ra-phy');
    for (const w of ['monopoly', 'decade', 'decode', 'electrode', 'photography', 'interest', 'dimension', 'hydrogen', 'isolated']) expect(shown(w)).not.toMatch(/mono-|deca-|electro-|photo-|^i-|-.$/);
    for (const w of ['in-ter-dict', 'ad-di-tion', 'car-bon-ate', 'sodi-um', 'alu-minum', 'nondis-clo-sure']) expect(shown(w.replaceAll('-', ''))).toBe(w);
  });
});
