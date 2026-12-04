// Adducts that take away a salt's counter-anion ([M−OTf]+, [M−PF6]+, [M−SbF6]+, [M−OMs]+, [M−OTs]+,
// [M−NTf2]+…) in the Analysis panel and spreadsheet reader, and in the SI. Expected masses are
// worked out by hand from NIST monoisotopic masses (Atomic Weights and Isotopic Compositions, 2016
// AME): ¹²C 12, ¹H 1.00782503223, ¹⁴N 14.00307400443, ¹⁶O 15.99491461957, ¹⁹F 18.99840316273,
// ¹¹B 11.00930536, ³¹P 30.97376199842, ³²S 31.9720711744, ³⁵Cl 34.968852682, ¹²¹Sb 120.9038120.
//   CF3SO3 (OTf)  12 + 56.9952095 + 31.9720712 + 47.9847439 = 148.9520246
//   PF6           30.9737620 + 113.9904190 = 144.9641810
//   SbF6          120.9038120 + 113.9904190 = 234.8942310
//   CH3SO3 (OMs)  12 + 3.0234751 + 31.9720712 + 47.9847439 = 94.9802902
//   C7H7SO3 (OTs) 84 + 7.0547752 + 31.9720712 + 47.9847439 = 171.0115903
//   C2F6NO4S2 (NTf2) 24 + 113.9904190 + 14.0030740 + 63.9796585 + 63.9441423 = 279.9172938
//   ClO4          34.9688527 + 63.9796585 = 98.9485112
// Textbook example salts only.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { ELECTRON, COMMON_ADDUCTS, formulaMass, ionMz, parseAdduct } from '../src/chem/hrms';
import { formulaCounts } from '../src/chem/analysis';
import { molFacts } from '../src/si/chem';
import { hrmsCalc, hrmsSpecies, monoisotopic, suggestedSaltAdduct } from '../src/si/checks';

const ANIONS: [string, string, number][] = [
  ['OTf', 'CF3SO3', 148.9520246],
  ['TfO', 'CF3SO3', 148.9520246],
  ['PF6', 'PF6', 144.9641810],
  ['SbF6', 'SbF6', 234.8942310],
  ['OMs', 'CH3SO3', 94.9802902],
  ['OTs', 'C7H7SO3', 171.0115903],
  ['NTf2', 'C2F6NO4S2', 279.9172938],
  ['ClO4', 'ClO4', 98.9485112],
];

describe('the Analysis panel and spreadsheet adduct reader', () => {
  it.each(ANIONS)('weighs %s as %s', (name, _formula, mass) => {
    expect(formulaMass(name)).toBeCloseTo(mass, 4);
  });

  it.each(ANIONS)('reads [M−%s]+ as losing that anion, the charge +1 even when not written', (name, _formula, mass) => {
    const a = parseAdduct(`[M-${name}]+`);
    expect(a.z).toBe(1);
    expect(parseAdduct(`M-${name}`).z).toBe(1);
    expect(ionMz(500, a)).toBeCloseTo(500 - mass - ELECTRON, 4);
  });

  it('counts the atoms of an abbreviation, never O + Ts', () => {
    expect(Object.fromEntries(formulaCounts('OTs')!)).toEqual({ C: 7, H: 7, S: 1, O: 3 });
    expect(Object.fromEntries(formulaCounts('NTf2')!)).toEqual({ C: 2, F: 6, N: 1, O: 4, S: 2 });
  });

  it('reads a name like a built-in property as an error, not a crash', () => {
    expect(formulaMass('constructor')).toBeNull();
    expect(formulaCounts('toString')).toBeNull();
    expect(() => parseAdduct('[M+constructor]+')).toThrow(/weigh|read/);
  });

  it('never reads an abbreviation as a superheavy or other unlisted element', () => {
    for (const a of ['[M-Ts]+', '[M-Og]+', '[M+Pr]+', '[M-BArF4]+']) expect(() => parseAdduct(a)).toThrow(/weigh/);
    // tosic acid C7H8O3S: 84 + 8.0626003 + 47.9847439 + 31.9720712 = 172.0194154
    expect(formulaMass('TsOH')).toBeCloseTo(172.0194154, 4);
    expect(formulaMass('HOTs')).toBeCloseTo(172.0194154, 4);
    expect(parseAdduct('[M-OTF]+').z).toBe(1);
    // acetate C2H3O2: 24 + 3.0234751 + 31.9898292 = 59.0133043 (never actinium + O)
    expect(formulaMass('AcO')).toBeCloseTo(59.0133043, 4);
  });

  it('reads TFA added as the acid and taken away as the anion', () => {
    // C2HF3O2 = 24 + 1.0078250 + 56.9952095 + 31.9898292 = 113.9928637; less H: 112.9850387
    expect(ionMz(500, '[M+TFA-H]-')).toBeCloseTo(500 + 112.9850387 + ELECTRON, 4);
    // CF3CO2⁻ taken away: 500 − 112.9850387 − e
    const a = parseAdduct('M-TFA');
    expect(a.z).toBe(1);
    expect(ionMz(500, a)).toBeCloseTo(500 - 112.9850387 - ELECTRON, 4);
  });

  it('leaves the usual adducts as they were', () => {
    // Na 22.989769282, HCOO = CHO2 = 12 + 1.0078250 + 31.9898292 = 44.9976542
    expect(ionMz(500, '[M+Na]+')).toBeCloseTo(500 + 22.989769282 - ELECTRON, 5);
    expect(ionMz(500, '[M+HCOO]-')).toBeCloseTo(500 + 44.9976542 + ELECTRON, 4);
    expect(parseAdduct('[M+⁷Li]+').z).toBe(1);
    expect(parseAdduct('[M‐OTf]+').z).toBe(1);   // (U+2010 hyphen)
  });

  it('lists the counter-ion losses', () => {
    for (const a of ['[M-Cl]+', '[M-Br]+', '[M-I]+', '[M-BF4]+', '[M-PF6]+', '[M-OTf]+', '[M-OTs]+', '[M-NTf2]+']) {
      expect(COMMON_ADDUCTS).toContain(a);
      expect(() => parseAdduct(a)).not.toThrow();
    }
  });
});

/* eslint-disable @typescript-eslint/no-explicit-any */
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const facts = (smiles: string) => molFacts(RDKit, RDKit.get_mol(smiles).get_molblock())!;

describe('SI salts with other counter-anions', () => {
  // N-benzylpyridinium C12H12N⁺: 144 + 12.0939004 + 14.0030740 − 0.0005486 = 170.0964
  const CATION = 'c1cc[n+](Cc2ccccc2)cc1';
  it.each([
    ['[M−PF6]+', 'F[P-](F)(F)(F)(F)F'],
    ['[M−SbF6]+', 'F[Sb-](F)(F)(F)(F)F'],
    ['[M−OMs]+', 'CS(=O)(=O)[O-]'],
    ['[M−OTs]+', 'Cc1ccc(S(=O)(=O)[O-])cc1'],
    ['[M−OTf]+', '[O-]S(=O)(=O)C(F)(F)F'],
    ['[M−NTf2]+', 'O=S(=O)([N-]S(=O)(=O)C(F)(F)F)C(F)(F)F'],
    ['[M−ClO4]+', '[O-]Cl(=O)(=O)=O'],
    ['[M−BF4]+', 'F[B-](F)(F)F'],
  ])('%s of the drawn salt is the cation, and is the suggested adduct', (adduct, anion) => {
    const f = facts(`${anion}.${CATION}`);
    const sp = hrmsSpecies(f, { adduct })!;
    expect(sp.automatic![0]).toBe('whole');
    const mono = monoisotopic(hrmsCalc(sp.info, adduct, '', 5));
    expect(mono.formula).toBe('C12H12N');
    expect(mono.mz).toBeCloseTo(170.0964, 4);
    expect(suggestedSaltAdduct(f)).toBe(adduct);
  });
});
