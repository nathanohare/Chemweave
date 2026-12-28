// @vitest-environment jsdom
//
// Import SI: an ion printed with its own charge (a quaternary ammonium, phosphonium or sulfonium ion, a borate) is M itself, not
// a neutral compound that took up or lost a proton.
//
// The formulas are the printed groups' atoms, counted by hand. Every m/z is worked out by hand from the atomic masses of NIST
// (Atomic Weights and Isotopic Compositions: C 12, H 1.00782503, B 11.00930536, N 14.00307400, O 15.99491462, F 18.99840316,
// P 30.97376200, S 31.97207117) less or plus one electron, 0.00054858 (CODATA 2018).
import { describe, expect, it } from 'vitest';
import * as I from '../src/si/si-import';

const read = (ion: string, name = 'Compound 7', mode = 'ESI') => {
  const into = I.newCompound('7', name);
  I.parseData(`HRMS (${mode}) m/z: calcd for ${ion}; found 100.0000.`, into);
  const { adduct, formula } = (into.values.hrms ?? {}) as { adduct?: string; formula?: string };
  return { adduct, formula, warnings: into.warnings.filter((w) => w.startsWith('HRMS')) };
};
const itself = (formula: string, sign = '+') => ({ adduct: `[M]${sign}`, formula, warnings: [] });

describe('an ion whose groups show its charge', () => {
  it('is M itself for a quaternary ammonium ion, however its groups are printed', () => {
    // (hexadecyltrimethylammonium, C19H42N+: PubChem, cetrimonium)
    for (const ion of ['C16H33N(CH3)3+', 'C₁₆H₃₃N(CH₃)₃⁺', '[C16H33N(CH3)3]+', '(C16H33N(CH3)3)+', 'CH3(CH2)15N(CH3)3+', '(CH3)3NC16H33+', '(CH3)3N(CH2)15CH3+', 'C16H33(CH3)3N+', 'C16H33N(Me)3+'])
      expect(read(`${ion} 284.3312`), ion).toEqual(itself('C19H42N+'));
    // (tetrabutylammonium, C16H36N+)
    for (const ion of ['(C4H9)4N+', 'N(C4H9)4+', '[N(C4H9)4]+', '[(CH3CH2CH2CH2)4N]+']) expect(read(`${ion} 242.2842`), ion).toEqual(itself('C16H36N+'));
    // (choline, C5H14NO+, and benzyltrimethylammonium, C10H16N+)
    expect(read('(CH3)3NCH2CH2OH+ 104.1070')).toEqual(itself('C5H14NO+'));
    expect(read('HOCH2CH2N(CH3)3+ 104.1070')).toEqual(itself('C5H14NO+'));
    expect(read('C6H5CH2N(CH3)3+ 150.1277')).toEqual(itself('C10H16N+'));
  });
  it('is M itself for a phosphonium, a sulfonium and a borate', () => {
    // (methyltriphenylphosphonium C19H18P+, trimethylsulfonium C3H9S+, tetraphenylborate C24H20B−, phenyltrifluoroborate C6H5BF3−)
    expect(read('CH3P(C6H5)3+ 277.1141')).toEqual(itself('C19H18P+'));
    expect(read('(CH3)3S+ 77.0419')).toEqual(itself('C3H9S+'));
    expect(read('B(C6H5)4− 319.1664', 'Compound 7', 'ESI−')).toEqual(itself('C24H20B-', '−'));
    expect(read('C6H5BF3− 145.0442', 'Compound 7', 'ESI−')).toEqual(itself('C6H5BF3-', '−'));
  });
  it('is M itself with two charges', () => {
    // (hexamethonium, C12H30N2 with two charges: 202.2398/2)
    expect(read('[(CH3)3N(CH2)6N(CH3)3]2+ 101.1199')).toEqual({ adduct: '[M]2+', formula: 'C12H30N2²⁺', warnings: [] });
    // (hexane-1,6-diamine with two protons, C6H18N2: 118.1459/2)
    expect(read('[H3N(CH2)6NH3]2+ 59.0730')).toMatchObject({ adduct: '[M+2H]2+', formula: 'C6H16N2' });
  });
});

describe('an ion that took up a proton', () => {
  it('stays [M+H]+ of the neutral compound', () => {
    // (tributylamine C12H27N, N,N-dimethylaniline C8H11N, butylamine C4H11N, triphenylphosphine oxide C18H15OP)
    expect(read('(C4H9)3NH+ 186.2216')).toEqual({ adduct: '[M+H]+', formula: 'C12H27N', warnings: [] });
    expect(read('HN(C4H9)3+ 186.2216')).toEqual({ adduct: '[M+H]+', formula: 'C12H27N', warnings: [] });
    expect(read('C6H5NH(CH3)2+ 122.0964')).toEqual({ adduct: '[M+H]+', formula: 'C8H11N', warnings: [] });
    expect(read('CH3(CH2)3NH3+ 74.0964')).toEqual({ adduct: '[M+H]+', formula: 'C4H11N', warnings: [] });
    expect(read('(C6H5)3POH+ 279.0933')).toEqual({ adduct: '[M+H]+', formula: 'C18H15OP', warnings: [] });
    // (N,N-dimethylacetamide, C4H9NO, protonated on its oxygen)
    expect(read('CH3C(OH)N(CH3)2+ 88.0757')).toMatchObject({ adduct: '[M+H]+', formula: 'C4H9NO' });
    // (betaine is an inner salt, C5H11NO2)
    expect(read('(CH3)3NCH2COOH+ 118.0863', 'Betaine')).toMatchObject({ adduct: '[M+H]+', formula: 'C5H11NO2' });
    // (a printed adduct is kept)
    expect(read('[M+H]+ C16H33N(CH3)3+ 284.3312').adduct).toBe('[M+H]+');
  });
  it('stays [M−H]− of an acid', () => {
    // (benzoic acid, C7H6O2)
    expect(read('C6H5COO− 121.0295', 'Compound 7', 'ESI−')).toMatchObject({ adduct: '[M−H]−', formula: 'C7H6O2' });
  });
});

describe('an ion with only its atoms counted', () => {
  it('that can be a quaternary ammonium ion too says so', () => {
    const got = read('C19H42N+ 284.3312');
    expect(got).toMatchObject({ adduct: '[M+H]+', formula: 'C19H41N' });
    expect(got.warnings).toHaveLength(1);
    expect(got.warnings[0]).toContain('C₁₉H₄₂N⁺ can be [M+H]⁺ of the amine C₁₉H₄₁N or a quaternary ammonium ion');
    // (a name that says it is one settles it)
    expect(read('C19H42N+ 284.3312', 'Hexadecyltrimethylammonium bromide')).toEqual(itself('C19H42N+'));
  });
  it('says nothing for an ordinary protonated compound', () => {
    // (N,N-dimethylaniline)
    expect(read('C8H12N+ 122.0964')).toEqual({ adduct: '[M+H]+', formula: 'C8H11N', warnings: [] });
  });
});

it('reads a thousand such lines, and one very long formula, without slowing down', () => {
  const start = performance.now();
  for (let k = 0; k < 1000; k++) expect(read('C16H33N(CH3)3+ 284.3312').adduct).toBe('[M]+');
  read(`${'(CH3)'.repeat(5000)}N+ 284.3312`);
  read(`${'('.repeat(5000)}N+ 284.3312`);
  // (a few hundred ms here; only a runaway reading takes this long)
  expect(performance.now() - start).toBeLessThan(30_000);
});
