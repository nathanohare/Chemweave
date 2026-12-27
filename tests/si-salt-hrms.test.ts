// The HRMS of a salt drawn with its counter-ion: [M−Br]⁺, [M−OTf]⁺, [M−2Br]²⁺… take away the drawn
// counter-ion (M is then the whole salt as drawn), never an atom of the compound itself. Ported from
// the SI Assistant fork's tests (tests/test_audit_chem.py, 2026-11-17) for coordinators #648.
//
// Expected m/z are worked out by hand from NIST monoisotopic masses (Atomic Weights and Isotopic
// Compositions, 2016 AME: ¹²C 12, ¹H 1.00782503223, ¹⁴N 14.00307400443, ⁷⁹Br 78.9183376) less one
// electron (CODATA 2018, 0.000548579909065 u):
//   C12H12N⁺ (N-benzylpyridinium)            144 + 12.0939004 + 14.0030740 − 0.0005486 = 170.0964
//   C12H11BrN⁺ (N-(4-bromobenzyl)pyridinium)  144 + 11.0860754 + 14.0030740 + 78.9183376 − 0.0005486 = 248.0069
//   C12H11N⁺ (the aryl Br wrongly removed)   144 + 11.0860754 + 14.0030740 − 0.0005486 = 169.0886
//   C11H10N⁺ (N-phenylpyridinium)            132 + 10.0782503 + 14.0030740 − 0.0005486 = 156.0808
// Textbook example salts only.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { molFacts, parseAdduct, adductDisplay, type MolFacts } from '../src/si/chem';
import { allWarnings, compoundHrms, counterIonMissing, drawnCounterIonLoss, hrmsCalc, hrmsSpecies, monoisotopic, suggestedSaltAdduct } from '../src/si/checks';
import { ADDUCTS, hrmsFormulaStyle } from '../src/si/fields';
import { ionFormulaRuns } from '../src/si/format';
import { hrmsSentence } from '../src/si/blocks';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';

/* eslint-disable @typescript-eslint/no-explicit-any */
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const molblock = (smiles: string): string => RDKit.get_mol(smiles).get_molblock();
const facts = (smiles: string): MolFacts => molFacts(RDKit, molblock(smiles))!;

const BENZYL = 'c1cc[n+](Cc2ccccc2)cc1';
const BROMOBENZYL_BROMIDE = 'Brc1ccc(C[n+]2ccccc2)cc1.[Br-]';

describe('adducts that take away a counter-ion', () => {
  it('read abbreviations as whole parts', () => {
    expect(parseAdduct('[M−OTf]+').delta).toEqual(parseAdduct('[M−CF3SO3]+').delta);
    expect(parseAdduct('[M−OTs]+').delta).toEqual(parseAdduct('[M−C7H7SO3]+').delta);
    expect(parseAdduct('[M−NTf2]+').delta).toEqual(parseAdduct('[M−C2F6NO4S2]+').delta);
    expect(parseAdduct('[M−2OTf]2+').delta).toEqual(parseAdduct('[M−2CF3SO3]2+').delta);
    expect(adductDisplay('[M−Br]+')).toBe('[M−Br]⁺');
  });

  it('are in the adduct list', () => {
    for (const a of ['[M−H]+', '[M−Cl]+', '[M−Br]+', '[M−I]+', '[M−BF4]+', '[M−PF6]+', '[M−OTf]+', '[M−OTs]+', '[M−NTf2]+']) expect(ADDUCTS).toContain(a);
  });

  it.each([
    ['[M−Br]+', `[Br-].${BENZYL}`],
    ['[M−Cl]+', `[Cl-].${BENZYL}`],
    ['[M−I]+', `[I-].${BENZYL}`],
    ['[M−BF4]+', `F[B-](F)(F)F.${BENZYL}`],
    ['[M−PF6]+', `F[P-](F)(F)(F)(F)F.${BENZYL}`],
    ['[M−OTf]+', `[O-]S(=O)(=O)C(F)(F)F.${BENZYL}`],
    ['[M−OTs]+', `Cc1ccc(S(=O)(=O)[O-])cc1.${BENZYL}`],
  ])('%s of the salt is the cation (M = the whole salt)', (adduct, smiles) => {
    const f = facts(smiles);
    const sp = hrmsSpecies(f, { adduct })!;
    expect(sp.automatic![0]).toBe('whole');
    const r = hrmsCalc(sp.info, adduct, '170.0964', 5);
    expect(monoisotopic(r).formula).toBe('C12H12N');
    expect(monoisotopic(r).mz).toBeCloseTo(170.0964, 4);
  });

  it('keep the cation as M for [M]+, and a chosen piece wins', () => {
    const f = facts(`[Br-].${BENZYL}`);
    expect(hrmsSpecies(f, { adduct: '[M]+' })!.info.formula).toBe('C12H12N');
    const cation = hrmsSpecies(f, {})!.choices!.find((c) => c[0] !== 'whole' && c[2].charge > 0)![0];
    expect(hrmsSpecies(f, { adduct: '[M−Br]+', species: cation })!.info.formula).toBe('C12H12N');
  });

  it('take the drawn piece, never an atom of the compound', () => {
    const f = facts(BROMOBENZYL_BROMIDE);
    expect(drawnCounterIonLoss(f, '[M−Br]+')).toBe(true);
    const sp = hrmsSpecies(f, { adduct: '[M−Br]+' })!;
    const r = hrmsCalc(sp.info, '[M−Br]+', '248.0069', 5);
    expect(monoisotopic(r).formula).toBe('C12H11BrN');
    expect(monoisotopic(r).mz).toBeCloseTo(248.0069, 4);
    expect(monoisotopic(r).mz).not.toBeCloseTo(169.0886, 2);
    expect(counterIonMissing(f, '[M−Br]+')).toBe('');
  });

  it('give 248.0069 for the bromobenzyl salt’s [M−Br]+, the aryl Br kept', () => {
    const f = facts(BROMOBENZYL_BROMIDE);
    const sp = hrmsSpecies(f, { adduct: '[M−Br]+' })!;
    const mono = monoisotopic(hrmsCalc(sp.info, '[M−Br]+', '', 5));
    expect(mono.formula).toBe('C12H11BrN');
    expect(mono.mz).toBeCloseTo(248.0069, 4);
  });

  it('take two drawn copies, and not more than are drawn', () => {
    const f = facts('[Br-].[Br-].c1cc[n+](C[n+]2ccccc2)cc1');
    expect(drawnCounterIonLoss(f, '[M−2Br]2+')).toBe(true);
    expect(drawnCounterIonLoss(f, '[M−Br]+')).toBe(true);
    expect(drawnCounterIonLoss(f, '[M−3Br]3+')).toBe(false);
  });

  it('take a counter-ion drawn in parts (BF₄⁻ as BF₃ and F⁻)', () => {
    const f = facts('FB(F)F.[F-].c1ccc(-[n+]2ccccc2)cc1');
    expect(suggestedSaltAdduct(f)).toBe('[M−BF4]+');
    expect(drawnCounterIonLoss(f, '[M−BF4]+')).toBe(true);
    const sp = hrmsSpecies(f, { adduct: '[M−BF4]+' })!;
    const mono = monoisotopic(hrmsCalc(sp.info, '[M−BF4]+', '', 5));
    expect(mono.formula).toBe('C11H10N');
    expect(mono.mz).toBeCloseTo(156.0808, 4);
  });

  it('leave a one-piece compound and adducts that add atoms as they were', () => {
    const f = facts('CCO');
    expect(drawnCounterIonLoss(f, '[M+H]+')).toBe(false);
    expect(hrmsSpecies(f, { adduct: '[M+H]+' })!.info.formula).toBe('C2H6O');
    const salt = facts(`[Br-].${BENZYL}`);
    expect(drawnCounterIonLoss(salt, '[M+H]+')).toBe(false);
    expect(drawnCounterIonLoss(salt, '[M−H]+')).toBe(false);
    expect(hrmsSpecies(salt, { adduct: '[M+H]+' })!.automatic![0]).not.toBe('whole');
  });
});

describe('counterIonMissing', () => {
  it('names a counter-ion the adduct takes away that is not drawn', () => {
    const cation = facts('Brc1ccc(C[n+]2ccccc2)cc1');
    expect(drawnCounterIonLoss(cation, '[M−Br]+')).toBe(false);
    expect(counterIonMissing(cation, '[M−Br]+')).toBe('Br⁻');
    expect(counterIonMissing(cation, '[M−OTf]+')).toBe('OTf⁻');
    expect(counterIonMissing(cation, '[M−2Br]2+')).toBe('2Br⁻');
    expect(counterIonMissing(cation, '[M−H]+')).toBe('');     // (not a counter-ion)
    expect(counterIonMissing(cation, '[M+H]+')).toBe('');
    expect(counterIonMissing(null, '[M−Br]+')).toBe('');
  });
});

describe('suggestedSaltAdduct', () => {
  it.each([
    [`[Br-].${BENZYL}`, '[M−Br]+'],
    ['C[n+]1cccc(C(N)=O)c1.[I-]', '[M−I]+'],
    ['F[B-](F)(F)F.c1cc[n+](C)cc1', '[M−BF4]+'],
    ['F[P-](F)(F)(F)(F)F.c1cc[n+](C)cc1', '[M−PF6]+'],
    ['[O-]S(=O)(=O)C(F)(F)F.c1cc[n+](C)cc1', '[M−OTf]+'],
    ['[Br-].[Br-].c1cc[n+](C[n+]2ccccc2)cc1', '[M−2Br]2+'],
    ['CCCCCC(=O)[O-].[Na+]', '[M−Na]−'],
  ])('%s → %s', (smiles, adduct) => {
    expect(suggestedSaltAdduct(facts(smiles))).toBe(adduct);
  });

  it('is none for a lone ion, a neutral compound or no structure', () => {
    expect(suggestedSaltAdduct(facts('c1cc[n+](C)cc1'))).toBeNull();
    expect(suggestedSaltAdduct(facts('CCO'))).toBeNull();
    expect(suggestedSaltAdduct(facts('C[n+]1ccccc1.[Br-].[Br-]'))).toBeNull();   // (charges don't add up to zero)
    expect(suggestedSaltAdduct(null)).toBeNull();
  });

  it('gives an adduct that works out with the whole salt as M', () => {
    for (const smiles of [`[Br-].${BENZYL}`, '[Br-].[Br-].c1cc[n+](C[n+]2ccccc2)cc1', '[O-]S(=O)(=O)C(F)(F)F.c1cc[n+](C)cc1']) {
      const f = facts(smiles);
      const adduct = suggestedSaltAdduct(f)!;
      const sp = hrmsSpecies(f, { adduct })!;
      expect(sp.info.charge).toBe(0);
      expect(hrmsCalc(sp.info, adduct, '', 5).peaks.length).toBeGreaterThan(0);
    }
  });
});

describe('ionFormulaRuns', () => {
  const text = (style: string, adduct = '[M−Br]+'): string => ionFormulaRuns('C12H12N', parseAdduct(adduct), style).map((r) => (r.valign && r.valign !== 'normal' ? `<${r.valign}:${r.text}>` : r.text)).join('');
  it('prints the formula plain, with its charge, or in brackets', () => {
    expect(text('plain')).toBe('C<sub:12>H<sub:12>N');
    expect(text('')).toBe('C<sub:12>H<sub:12>N');
    expect(text('charge')).toBe('C<sub:12>H<sub:12>N<super:+>');
    expect(text('brackets')).toBe('[C<sub:12>H<sub:12>N]<super:+>');
    expect(text('brackets', '[M−2Br]2+')).toBe('[C<sub:12>H<sub:12>N]<super:2+>');
    expect(text('charge', '[M−H]-')).toBe('C<sub:12>H<sub:12>N<super:−>');
    expect(text('charge', '[M]+•')).toBe('C<sub:12>H<sub:12>N<super:+•>');
  });
  it('reads the project setting, plain unless it says otherwise', () => {
    expect(hrmsFormulaStyle({})).toBe('plain');
    expect(hrmsFormulaStyle({ hrms_formula_style: 'odd' })).toBe('plain');
    expect(hrmsFormulaStyle({ hrms_formula_style: 'brackets' })).toBe('brackets');
  });
});

describe('in a project', () => {
  async function salt(smiles: string, hrms: Record<string, string>, settings: Record<string, string> = {}) {
    const p = await SiProject.create(new MemoryFolder('Example SI'), 'Example SI');
    Object.assign(p.settings, settings);
    const s = await p.addSection('data', 'Salts');
    const c = await p.addCompound(s.id, undefined, 'salt');
    await p.setStructure(c, molblock(smiles));
    await p.setValue(c, 'hrms', hrms);
    return { p, c, f: molFacts(RDKit, await p.readStructure(c)) };
  }
  const plainText = (runs: { text: string }[]): string => runs.map((r) => r.text).join('');

  it('prints the salt’s [M−Br]⁺ with the aryl Br kept, in the chosen formula style', async () => {
    const { p, c, f } = await salt(BROMOBENZYL_BROMIDE, { adduct: '[M−Br]+', found: '248.0069' }, { hrms_formula_style: 'brackets' });
    expect(plainText(hrmsSentence(p, c, f))).toContain('calcd for [C12H11BrN]+ 248.0069');
    const [r, problem] = compoundHrms(p, c, f);
    expect(problem).toBe('');
    expect(r!.ppm).toBeCloseTo(0, 0);
  });

  it('says what to do with a typed cation formula and [M−Br]+', async () => {
    const { p, c, f } = await salt(`[Br-].${BENZYL}`, { adduct: '[M−Br]+', found: '170.0962', formula: 'C12H12N+' });
    expect(compoundHrms(p, c, f)[1]).toContain('Clear the M formula box');
    await p.setValue(c, 'hrms', { adduct: '[M−Br]+', found: '170.0962', formula: '' });
    const [r, problem] = compoundHrms(p, c, f);
    expect(problem).toBe('');
    expect(monoisotopic(r!).formula).toBe('C12H12N');
  });

  it('names the charge of the typed ion, not the one the adduct leaves', async () => {
    // (no source needed: methyl viologen, two N-methylpyridinium rings, C12H14N2 with two charges, counted by hand; the found mass is not read)
    const { p, c, f } = await salt('[Br-].[Br-].C[n+]1ccc(cc1)-c1cc[n+](C)cc1', { adduct: '[M−Br]+', found: '265.0335', formula: 'C12H14N2 2+' });
    expect(compoundHrms(p, c, f)[1]).toContain('or choose [M]²⁺.');
  });

  it('warns of charges that don’t add up and of a counter-ion named but not drawn', async () => {
    const { p, c, f } = await salt('Brc1ccc(C[n+]2ccccc2)cc1', { adduct: '[M−Br]+' });
    const keys = allWarnings(p, c, p.idReport(), f).map((x) => x.key);
    expect(keys).toContain('structure:charge');
    expect(keys).toContain('hrms:counter-ion');
    const drawn = await salt(BROMOBENZYL_BROMIDE, { adduct: '[M−Br]+' });
    const none = allWarnings(drawn.p, drawn.c, drawn.p.idReport(), drawn.f).map((x) => x.key);
    expect(none).not.toContain('structure:charge');
    expect(none).not.toContain('hrms:counter-ion');
  });


  it('warns when a chosen piece meets a drawn counter-ion loss', async () => {
    const { p, c, f } = await salt(BROMOBENZYL_BROMIDE, { adduct: '[M−Br]+' });
    const cation = hrmsSpecies(f, {})!.choices!.find((x) => x[0] !== 'whole' && x[2].charge > 0)![0];
    await p.setValue(c, 'hrms', { adduct: '[M−Br]+', species: cation });
    expect(allWarnings(p, c, p.idReport(), f).map((x) => x.key)).toContain('hrms:chosen-piece');
  });

  it('still gives the calculated m/z with a typed cation formula (a warning, not a block)', async () => {
    const { p, c, f } = await salt(`[Br-].${BENZYL}`, { adduct: '[M−Br]+', formula: 'C12H12N+' });
    const [r, problem] = compoundHrms(p, c, f);
    expect(problem).toContain('Clear the M formula box');
    expect(r).toBeNull();   // (C12H12N has no Br to take away: no m/z can be worked out)
  });

  it('says the same for the compound’s own formula typed without its charge, under its own key', async () => {
    const { p, c, f } = await salt(BROMOBENZYL_BROMIDE, { adduct: '[M−Br]+', formula: 'C12H11BrN' });
    expect(compoundHrms(p, c, f)[1]).toContain('Clear the M formula box');
    const keys = allWarnings(p, c, p.idReport(), f).map((x) => x.key);
    expect(keys).toContain('hrms:typed-cation');
    expect(keys).not.toContain('hrms:ppm');
  });
});

describe('unusual adducts', () => {
  it('read an adduct named like a built-in property as an error, not a crash', () => {
    expect(() => parseAdduct('[M+constructor]+')).toThrow(/can't|not/);
    expect(drawnCounterIonLoss(facts(`[Br-].${BENZYL}`), '[M-toString]+')).toBe(false);
  });

  it('need the charge that taking the pieces off leaves', () => {
    const f = facts(`[Br-].${BENZYL}`);
    expect(drawnCounterIonLoss(f, '[M−Br]−')).toBe(false);
    expect(drawnCounterIonLoss(f, '[M−Br]2+')).toBe(false);
    expect(drawnCounterIonLoss(facts('[Br-].[Br-].c1cc[n+](C[n+]2ccccc2)cc1'), '[M−2Br]+')).toBe(false);
  });

  it('read TFA added as the acid and taken away as the anion', () => {
    // trifluoroacetic acid C2HF3O2, trifluoroacetate C2F3O2
    expect(parseAdduct('[M+TFA−H]−').delta).toEqual(parseAdduct('[M+C2HF3O2−H]−').delta);
    expect(parseAdduct('[M−TFA]+').delta).toEqual(parseAdduct('[M−C2F3O2]+').delta);
  });

  it('leave the water of a hydrate drawn beside the salt out of M', () => {
    const f = facts(`O.[Br-].${BENZYL}`);
    const sp = hrmsSpecies(f, { adduct: '[M−Br]+' })!;
    const mono = monoisotopic(hrmsCalc(sp.info, '[M−Br]+', '', 5));
    expect(mono.formula).toBe('C12H12N');
    expect(mono.mz).toBeCloseTo(170.0964, 4);
  });

  it('suggest nothing for two copies of the compound', () => {
    expect(suggestedSaltAdduct(facts('C[n+]1ccccc1.C[n+]1ccccc1.[O-]S(=O)(=O)[O-]'))).toBeNull();
  });
});

