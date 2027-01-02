// @vitest-environment jsdom
//
// Suggestions: an HRMS adduct that isn't printed is settled by the structure, the name or the mass
// when they leave one reading; otherwise its box stays empty, nothing is calculated or printed from
// it, and it waits to be accepted, rejected or typed (src/si/suggestions.ts, hrms-evidence.ts).
// Masses: atomic masses of AME2020 (doi:10.1088/1674-1137/abddaf) less the electron's (CODATA 2018): C8H8Cl⁺ 139.0309,
// C8H10ClO⁺ 157.0415, C16H36N⁺ 242.2842, C8H9O⁺ 121.0648, C8H8NaO2⁺ 159.0417, C7H5Na2O2⁺ 167.0079,
// C8H7O⁺ 119.0491, C8H9ClNaO⁺ 179.0234; neutral C8H9ClO 156.0342, C8H8O2 136.0524, C16H10 202.0783.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, valuesOf } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import * as I from '../src/si/si-import';
import { applyPlan } from '../src/si/si-import-apply';
import { molFacts, type MolFacts } from '../src/si/chem';
import { hrmsAdduct, sameAdduct } from '../src/si/fields';
import { hrmsSentence } from '../src/si/blocks';
import { compoundHrms } from '../src/si/checks';
import { readingChecks, settleAdduct, withoutKnownFormula } from '../src/si/hrms-evidence';
import { accepted, isUndecided, rejected, reopened, suggestionOf, UNDECIDED_KEY, withTyped } from '../src/si/suggestions';
import { suggestionsOf } from '../src/ui/si-suggestions';
import { SiMode } from '../src/ui/si-mode';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const molOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { m.set_new_coords(); return m.get_molblock(); } finally { m.delete(); } };
const factsOf = (smiles: string): MolFacts => molFacts(RDKit, molOf(smiles));
const CHLORO = 'CC(O)c1ccc(Cl)cc1', LINE = 'HRMS (ESI) m/z: calcd for C8H8Cl 139.0309, found 139.0313.';

type Json = Record<string, unknown>;
function read(line: string, more: Partial<I.ImportedCompound> = {}): I.ImportedCompound {
  const c = I.newCompound('2d', '', more);
  I.parseData(line, c);
  return c;
}
const hrms = (c: I.ImportedCompound): Json => c.values.hrms as Json;

describe('an HRMS line with no adduct', () => {
  it('is settled by the structure when one usual ion of it has the printed mass', () => {
    const c = read(LINE);
    settleAdduct(c, factsOf(CHLORO));
    expect(hrms(c)).toMatchObject({ adduct: '[M−H2O+H]+' });
    expect(isUndecided(hrms(c), 'adduct')).toBe(false);
    expect(c.warnings.filter((w) => /adduct/i.test(w))).toEqual([]);
  });
  it('is asked about when nothing says which of two readings it is, and nothing is filled in', () => {
    const c = read(LINE);
    settleAdduct(c, null, { file: 'Example SI.pdf' });
    expect(hrms(c).adduct).toBeUndefined();
    expect(hrms(c).formula).toBeUndefined();
    expect(hrmsAdduct(hrms(c))).toBe('');
    const s = suggestionOf(hrms(c), 'adduct')!;
    expect(s.readings.map((r) => r.set.adduct)).toEqual(['[M+H]+']);
    expect(s.readings[0].set.formula).toBe('C8H7Cl');
    expect(s.source).toMatchObject({ file: 'Example SI.pdf', mark: 'calcd for C8H8Cl 139.0309' });
    expect(s.source!.text).toContain(s.source!.mark!);
    expect(c.warnings.join(' ')).toContain('Review Suggestions');
    // the structure found later settles it, and takes the warning back
    settleAdduct(c, factsOf(CHLORO));
    expect(hrms(c).adduct).toBe('[M−H2O+H]+');
    expect(UNDECIDED_KEY in hrms(c)).toBe(false);
    expect(c.warnings.join(' ')).not.toContain('Review Suggestions');
  });
  it('asks which ion a formula with a radical’s dot is, unless the structure is that ion', () => {
    // C8H8⁺• 104.0621: AME2020 (doi:10.1088/1674-1137/abddaf), less the electron's. 1-Phenylethanol, C8H10O, loses water to give it; styrene is it.
    const line = 'HRMS (EI) m/z: calcd for C8H8•+ 104.0621, found 104.0622.';
    const offered = (smiles: string): unknown[] => { const c = read(line); settleAdduct(c, smiles ? factsOf(smiles) : null); return [hrms(c).adduct, suggestionOf(hrms(c), 'adduct')?.readings.map((r) => [r.set.adduct, r.set.formula])]; };
    expect(offered('')).toEqual([undefined, [['[M]+•', 'C8H8']]]);
    expect(offered('CC(O)c1ccccc1')).toEqual([undefined, [['[M−H2O]+•', 'C8H10O']]]);
    expect(offered('C=Cc1ccccc1')).toEqual(['[M]+•', undefined]);
  });
  it('reads the ion of a salt’s free amine or acid, however the salt is drawn or its mass is printed', () => {
    // AME2020 (doi:10.1088/1674-1137/abddaf), less the electron's for an ion: C10H16N⁺ 150.1277, C4H13N2⁺ 89.1073, C4H6NO2⁺ 100.0393, C16H36N⁺ 242.2842; C16H36BrN 321.2031
    const at = (smiles: string, line: string): unknown[] => { const c = read(`HRMS (ESI) m/z: calcd for ${line}.`); settleAdduct(c, factsOf(smiles)); return [hrms(c).adduct, hrms(c).formula, c.warnings.filter((w) => /^HRMS/.test(w))]; };
    for (const n of ['[N@H+]', '[N@@H+]']) expect(at(`C${n}(Cc1ccccc1)CC.[Cl-]`, 'C10H16N+ 150.1277, found 150.1278')).toEqual(['[M+H]+', 'C10H15N', []]);
    expect(at('[NH3+]CCCC[NH3+].[Cl-].[Cl-]', 'C4H13N2+ 89.1073, found 89.1075')).toEqual(['[M+H]+', 'C4H12N2', []]);
    expect(at('O=C1CCC(=O)[N-]1.[K+]', 'C4H6NO2+ 100.0393, found 100.0394')).toEqual(['[M+H]+', 'C4H5NO2', []]);
    // (calculated for the whole salt, found for its cation)
    expect(at('CCCC[N+](CCCC)(CCCC)CCCC.[Br-]', 'C16H36BrN 321.2031, found 242.2840')).toEqual(['[M]+', 'C16H36N+', []]);
  });
  it('offers every way to count a metal complex’s electrons', () => {
    // C10H10Fe⁺ 186.0126: AME2020, as above, less the electron's
    const c = read('HRMS (ESI) m/z: calcd for C10H10Fe 186.0126, found 186.0125.');
    settleAdduct(c, null);
    expect(suggestionOf(hrms(c), 'adduct')!.readings.map((r) => r.set.adduct)).toEqual(['[M+H]+', '[M]+', '[M]+•']);
  });
  it('offers no ion that the printed formula can’t give when the line has another', () => {
    // [C6H12O6+Cl]⁻ 215.0328: AME2020, as above, and the electron's mass added
    const c = read('HRMS (ESI−) m/z: calcd for C6H12O6 215.0328, found 215.0330.');
    settleAdduct(c, null);
    expect(suggestionOf(hrms(c), 'adduct')!.readings.map((r) => r.set.adduct)).toEqual(['[M+Cl]−']);
  });
  it('says nothing of a formula printed with the isotope of its peak', () => {
    // C8H8[⁸¹Br]O⁺ 200.9733: AME2020 (doi:10.1088/1674-1137/abddaf), less the electron's
    const c = read('HRMS (ESI) m/z: calcd for C8H8[81Br]O+ 200.9733, found 200.9735.');
    settleAdduct(c, factsOf('CC(=O)c1ccc(Br)cc1'));
    expect(hrms(c)).toMatchObject({ adduct: '[M+H]+', formula: 'C8H7BrO' });
    expect(c.warnings.join(' ')).not.toContain('check it');
  });
  it('checks a reading against the project’s own tolerance, and says when M isn’t known', () => {
    // C8H9O⁺ 121.0648: AME2020, as above; 121.0657 is 7.4 ppm more
    const at = (ppm: number) => readingChecks(null, { found: '121.0657' }, [{ label: '[M+H]⁺', set: { adduct: '[M+H]+', formula: 'C8H8O' } }], ppm).at(-1)!.isFor;
    expect([at(5), at(10)]).toEqual([false, true]);
    expect(readingChecks(factsOf('CC(=O)c1ccccc1'), { found: '121.0650' }, [{ label: '[M+H]⁺', set: { adduct: '[M+H]+' } }])[0]).toMatchObject({ isFor: null });
  });
  it('offers the ion itself too when its formula allows a quaternary one', () => {
    const c = read('HRMS (ESI) m/z: calcd for C16H36N 242.2842; found 242.2840.');
    settleAdduct(c, null);
    expect(suggestionOf(hrms(c), 'adduct')!.readings.map((r) => r.set)).toEqual([{ adduct: '[M+H]+', formula: 'C16H35N' }, { adduct: '[M]+', formula: 'C16H36N+' }]);
  });
  it('asks about the usual reading of an ion printed with its charge until the structure or the name bears it out', () => {
    const line = 'HRMS (ESI) m/z: calcd for C8H9O+ 121.0648, found 121.0650.', c = read(line), named = read(line);
    settleAdduct(c, null);
    expect(suggestionOf(hrms(c), 'adduct')!.readings.map((r) => r.set)).toEqual([{ adduct: '[M+H]+', formula: 'C8H8O' }]);
    settleAdduct(named, null, { named: factsOf('CC(=O)c1ccccc1') });
    expect(hrms(named).adduct).toBe('[M+H]+');
    // (settled stays settled when its page has nothing more to say, and a structure drawn there wins)
    settleAdduct(named, null);
    expect(hrms(named).adduct).toBe('[M+H]+');
    settleAdduct(named, factsOf('CC(O)(O)c1ccccc1'));
    expect(hrms(named).adduct).toBe('[M−H2O+H]+');
  });
  it('reads a quaternary ammonium ion as [M]+ from its drawing, and a protonated amine as [M+H]+', () => {
    const line = 'HRMS (ESI) m/z: calcd for C16H36N+ 242.2842; found 242.2840.';
    const salt = read(line), amine = read(line);
    settleAdduct(salt, factsOf('CCCC[N+](CCCC)(CCCC)CCCC'));
    expect(hrms(salt).adduct).toBe('[M]+');
    settleAdduct(amine, factsOf('CCCCCCCCN(CCCC)CCCC'));
    expect(hrms(amine).adduct).toBe('[M+H]+');
  });
  it('asks when the structure fits no usual ion', () => {
    const c = read(LINE);
    settleAdduct(c, factsOf('CC(O)c1ccccc1'));
    expect(hrms(c).adduct).toBeUndefined();
    expect(isUndecided(hrms(c), 'adduct')).toBe(true);
  });
  // the line, the structure on the page, the name's structure, and the adduct filled in (null: asked about)
  const PHENYL = 'CC(O)c1ccccc1', BENZOIC = 'O=C(O)c1ccccc1', BENZOATE = 'O=C([O-])c1ccccc1.[Na+]';
  it.each<[string, string, string, string, string | null, string[]]>([
    // (masses: AME2020, doi:10.1088/1674-1137/abddaf, added up, less the electron’s; no source needed: the SMILES are inputs)
    ['the mass calculated is M’s own, and the one found tells the ion', 'HRMS (ESI) m/z: calcd for C8H9ClO 156.0342, found 157.0418.', CHLORO, '', '[M+H]+', []],
    ['the same, with nothing but the formula', 'HRMS (ESI) m/z: calcd for C8H8O2 136.0524, found 137.0599.', '', '', null, ['[M+H]+']],
    ['EI with nothing known: the ion can be a fragment', 'HRMS (EI) m/z: calcd for C8H8 104.0621, found 104.0622.', '', '', null, ['[M]+•']],
    ['the found mass is the sodium ion’s, the calculated one the protonated', 'HRMS (ESI) m/z: calcd for C8H10ClO+ 157.0415, found 179.0236.', CHLORO, '', null, ['[M+H]+', '[M+Na]+']],
    ['a sodium ion of a compound without sodium', 'HRMS (ESI) m/z: calcd for C8H8NaO2+ 159.0417, found 159.0420.', 'COC(=O)c1ccccc1', '', '[M+Na]+', []],
    ['the same with no structure: both readings are asked about', 'HRMS (ESI) m/z: calcd for C8H8NaO2+ 159.0417, found 159.0420.', '', '', null, ['[M+Na]+', '[M+H]+']],
    ['an acid that lost its proton and took two sodium ions', 'HRMS (ESI) m/z: calcd for C7H5Na2O2+ 167.0079, found 167.0081.', BENZOIC, '', '[M−H+2Na]+', []],
    // (masses: AME2020, doi:10.1088/1674-1137/abddaf, added up, less the electron’s; no source needed: the SMILES are inputs)
    ['a hydride lost: rare, so it is asked about', 'HRMS (ESI) m/z: calcd for C8H7O+ 119.0491, found 119.0493.', 'O=CCc1ccccc1', '', null, ['[M−H]+']],
    ['the name is used when there is no structure', 'HRMS (ESI) m/z: calcd for C8H8Cl 139.0309, found 139.0313.', '', CHLORO, '[M−H2O+H]+', []],
    ['the structure wins over the name', 'HRMS (ESI) m/z: calcd for C8H9O 121.0648, found 121.0650.', 'CC(=O)c1ccccc1', PHENYL, '[M+H]+', []],
    ['a radical cation in EI', 'HRMS (EI) m/z: calcd for C16H10 202.0783, found 202.0780.', 'c1cc2ccc3cccc4ccc(c1)c2c34', '', '[M]+•', []],
    ['EI with a structure that isn’t what is printed', 'HRMS (EI) m/z: calcd for C16H10 202.0783, found 202.0780.', PHENYL, '', null, ['[M]+•']],
    // (masses: AME2020, doi:10.1088/1674-1137/abddaf, added up, less the electron’s; no source needed: the SMILES are inputs)
    ['a chloride adduct in negative mode', 'HRMS (ESI−) m/z: calcd 157.0062, found 157.0060.', BENZOIC, '', '[M+Cl]−', []],
    ['a fragment in EI, which isn’t the whole compound', 'HRMS (EI) m/z: calcd 104.0621, found 104.0622.', PHENYL, '', null, ['[M−H2O]+•']],
    ['a sugar’s chloride, with nothing known', 'HRMS (ESI−) m/z: calcd for C6H12ClO6 215.0328, found 215.0330.', '', '', null, ['[M−H]−', '[M+Cl]−', '[M+HCOO]−']],
    ['a borate’s anion, with nothing known', 'HRMS (ESI−) m/z: calcd for C6H5BF3 145.0442, found 145.0440.', '', '', null, ['[M−H]−', '[M]−']],
    ['a sulfonate salt as drawn', 'HRMS (ESI−) m/z: calcd 171.0121, found 171.0120.', 'Cc1ccc(S(=O)(=O)[O-])cc1.[Na+]', '', '[M]−', []],
    ['an amine’s hydrochloride drawn as ions', 'HRMS (ESI) m/z: calcd for C8H12N+ 122.0964, found 122.0965.', '[NH3+]CCc1ccccc1.[Cl-]', '', '[M+H]+', []],
    // (masses: AME2020, doi:10.1088/1674-1137/abddaf, added up, less the electron’s; no source needed: the SMILES are inputs)
    ['the strongest peak of two bromines, in EI', 'HRMS (EI) m/z: calcd for C6H4Br2 235.8654, found 235.8655.', 'Brc1ccc(Br)cc1', '', '[M]+•', []],
    ['the same in ESI', 'HRMS (ESI) m/z: calcd for C7H7Br2O 266.8838, found 266.8840.', 'OCc1cc(Br)cc(Br)c1', '', '[M+H]+', []],
    // (masses: AME2020, doi:10.1088/1674-1137/abddaf, added up, less the electron’s; no source needed: the SMILES are inputs)
    ['a carboxylate’s own mass and its sodium ion', 'HRMS (ESI+) m/z: calcd for C7H5NaO2 144.0187, found 167.0081.', BENZOATE, '', '[M+Na]+', []],
    ['an ion that is the salt’s or its acid’s', 'HRMS (ESI+) m/z: calcd for C7H6NaO2+ 145.0260, found 145.0262.', BENZOATE, '', null, ['[M+Na]+', '[M+H]+']],
    ['a carboxylate’s anion', 'HRMS (ESI−) m/z: calcd for C7H5O2 121.0295, found 121.0290.', BENZOATE, '', '[M]−', []],
    ['only the compound’s own mass', 'HRMS (ESI) m/z: calcd for C8H8O 120.0575.', 'CC(=O)c1ccccc1', '', null, ['[M+H]+']],
    ['a boronic acid with methoxide', 'HRMS (ESI−) m/z: calcd for C7H10BO3− 153.0728, found 153.0725.', 'OB(O)c1ccccc1', '', '[M+OCH3]−', []],
    ['a negative ion in a line that says positive mode', 'HRMS (ESI+) m/z: calcd for C7H5O2 121.0295, found 121.0290.', BENZOIC, '', null, []],
  ])('%s', (_what, line, structure, name, adduct, asked) => {
    const c = read(line, { name: 'Example' });
    settleAdduct(c, structure ? factsOf(structure) : null, { named: name ? factsOf(name) : null });
    expect([hrmsAdduct(hrms(c)) || null, suggestionOf(hrms(c), 'adduct')?.readings.map((r) => r.set.adduct) ?? []]).toEqual([adduct, asked]);
    if (!adduct) expect(hrms(c).formula).toBeUndefined();
  });
  it('never offers an M with an unpaired electron', () => {
    for (const line of [LINE, 'HRMS (ESI) m/z: calcd for C8H8NaO2+ 159.0417, found 159.0420.', 'HRMS (ESI) m/z: calcd for C8H8O2 136.0524, found 140.0000.']) {
      const c = read(line);
      settleAdduct(c, null);
      for (const r of suggestionOf(hrms(c), 'adduct')!.readings) expect(r.set.adduct).not.toMatch(/^\[M\][+−]$/);
    }
  });
  it('goes by what is known when the compound goes into its page, not by what was filled in before', () => {
    const named = read(LINE, { name: '1-(4-Chlorophenyl)ethanol' });
    settleAdduct(named, null, { named: factsOf(CHLORO) });
    settleAdduct(named, null);
    expect(hrms(named).adduct).toBe('[M−H2O+H]+');
    // (renamed in the import window: what the old name said no longer counts)
    named.name = 'Styrene';
    settleAdduct(named, null);
    expect(isUndecided(hrms(named), 'adduct')).toBe(true);
    // (a structure left out there: the same)
    const drawn = read(LINE);
    settleAdduct(drawn, factsOf(CHLORO));
    settleAdduct(drawn, null);
    expect(isUndecided(hrms(drawn), 'adduct')).toBe(true);
  });
  it('leaves an adduct emptied in the import window empty, and doesn’t keep another reading’s formula with one typed there', () => {
    const c = read(LINE), typed = read(LINE);
    for (const x of [c, typed]) { settleAdduct(x, factsOf(CHLORO)); x.adduct_doubt!.isEdited = true; }
    hrms(c).adduct = '';
    settleAdduct(c, factsOf(CHLORO));
    expect([hrmsAdduct(hrms(c)), hrms(c).formula]).toEqual(['', undefined]);
    expect(suggestionOf(hrms(c), 'adduct')!.readings.map((r) => r.set.adduct)).toEqual(['[M−H2O+H]+']);
    Object.assign(hrms(typed), { adduct: '[M+Na]+', adduct_typed: true });
    settleAdduct(typed, factsOf(CHLORO));
    expect([hrms(typed).adduct, hrms(typed).formula]).toEqual(['[M+Na]+', undefined]);
    // (the one offered, and one that wasn't but gives the printed mass, get their M)
    for (const [adduct, formula] of [['[M+H]+', 'C8H7Cl'], ['[M−H2O+H]+', 'C8H9ClO']]) {
      const x = read(LINE);
      settleAdduct(x, null);
      Object.assign(hrms(x), { adduct, adduct_typed: true });
      settleAdduct(x, null);
      expect(hrms(x)).toMatchObject({ adduct, formula });
      expect(x.warnings.join(' ')).not.toContain('Review Suggestions');
    }
  });
  it('leaves an adduct typed in the import window alone', () => {
    const c = read(LINE);
    hrms(c).adduct = '[M+H]+';
    hrms(c).adduct_typed = true;
    settleAdduct(c, factsOf(CHLORO));
    expect(hrms(c).adduct).toBe('[M+H]+');
  });
});

describe('a suggestion', () => {
  const value = (): Json => { const c = read(LINE); settleAdduct(c, null); return hrms(c); };
  it('is accepted, rejected and opened again without touching the rest of its field', () => {
    const v = value(), s = suggestionOf(v, 'adduct')!;
    const yes = accepted(v, 'adduct', s.readings[0]);
    expect(yes).toMatchObject({ adduct: '[M+H]+', found: '139.0313' });
    expect(isUndecided(yes, 'adduct')).toBe(false);
    // (emptied again, it waits again, without the formula it had brought)
    const emptied = withTyped(yes, 'adduct', '');
    expect([hrmsAdduct(emptied), emptied.formula]).toEqual(['', undefined]);
    // (typed out, it is the same as accepted, its formula too)
    expect(withTyped(v, 'adduct', '[M+H]⁺', sameAdduct)).toMatchObject({ adduct: '[M+H]⁺', formula: 'C8H7Cl' });
    expect(withTyped(yes, 'adduct', '[M+Na]+', sameAdduct).formula).toBeUndefined();
    // (a formula typed by hand stays, even when it is the reading's)
    for (const formula of ['C8H7Cl', 'C8H9ClO']) {
      let own: Json = { ...v, formula };
      for (const adduct of ['[M+H]+', '[M+Na]+', '', '[M+H]+']) own = withTyped(own, 'adduct', adduct, sameAdduct);
      expect(own).toMatchObject({ adduct: '[M+H]+', formula });
    }
    const no = rejected(v, 'adduct', 'Researcher', '2027-01-02T00:00:00');
    expect(hrmsAdduct(no)).toBe('');
    expect(suggestionOf(no, 'adduct')).toMatchObject({ rejected: { by: 'Researcher' } });
    // (its line stays, to decide again with)
    expect(suggestionOf(no, 'adduct')!.source).toEqual(s.source);
    expect(suggestionOf(reopened(no, 'adduct'), 'adduct')!.rejected).toBeUndefined();
    expect(v).toEqual(value());
  });
  it('no longer counts once its box is filled, by an older version too', () => {
    const v = { ...value(), adduct: '[M+Na]+' };
    expect(isUndecided(v, 'adduct')).toBe(false);
    expect(hrmsAdduct(v)).toBe('[M+Na]+');
  });
  it('reads a damaged one as none, or without what is damaged', () => {
    for (const bad of [null, 3, 'x', [], { adduct: null }, { adduct: [] }, { adduct: 'x' }]) expect(suggestionOf({ [UNDECIDED_KEY]: bad }, 'adduct')).toBeNull();
    expect(suggestionOf({ [UNDECIDED_KEY]: {} }, 'constructor')).toBeNull();
    expect(suggestionOf({ [UNDECIDED_KEY]: { adduct: { why: 4, readings: [null, { label: 'x' }, { label: 'y', set: { formula: 'C' } }], source: 7 } } }, 'adduct')).toEqual({ why: '4', readings: [] });
  });
  it('drops the formula of a reading that the structure gives by itself', () => {
    const f = factsOf(CHLORO);
    const took = (formula: string): Json => accepted({ [UNDECIDED_KEY]: { adduct: { why: '', readings: [] } } }, 'adduct', { label: '', set: { adduct: '[M+H]+', formula } });
    expect(withoutKnownFormula(f, took('C8H9ClO')).formula).toBeUndefined();
    expect(withoutKnownFormula(f, took('C8H7Cl')).formula).toBe('C8H7Cl');
    // (never one that was typed, the same or not: nor does a change of the adduct take it off)
    const typed = withTyped(took('C8H9ClO'), 'formula', 'C8H9ClO');
    expect(withoutKnownFormula(f, typed).formula).toBe('C8H9ClO');
    expect(withTyped(typed, 'adduct', '[M+Na]+').formula).toBe('C8H9ClO');
  });
});

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function project(compounds: I.ImportedCompound[]): Promise<{ p: SiProject; result: Awaited<ReturnType<typeof applyPlan>> }> {
  const p = await SiProject.create(new JournalFolder(new MemoryFolder('Suggestions')), 'Example');
  const plan = { ...I.newPlan(), compounds };
  const result = await applyPlan(p, plan, 'Example SI.pdf', { factsOf: async (m) => molFacts(RDKit, m) });
  return { p, result };
}

describe('after an import', () => {
  it('is in the project and its saved file, listed, and never calculated or printed', async () => {
    const { p, result } = await project([read(LINE, { cid: '2d' })]);
    const c = p.compounds[0];
    expect(result.undecided).toEqual([{ compound: c.id, field: 'hrms', part: 'adduct' }]);
    expect(suggestionsOf(p)).toHaveLength(1);
    await p.reload();
    expect(suggestionsOf(p)).toHaveLength(1);
    const v = valuesOf(p.compounds[0]).hrms as Json;
    expect(compoundHrms(p, p.compounds[0], factsOf(CHLORO))).toEqual([null, '']);
    expect(v.found).toBe('139.0313');
    expect(hrmsSentence(p, p.compounds[0], null).map((r) => r.text).join('')).toBe('HRMS (ESI) m/z: found 139.0313.');
  });
  it('is settled by the structure of the page it is merged into', async () => {
    const first = read('', { cid: '2d', structure: molOf(CHLORO), use_structure: true });
    const { p } = await project([first]);
    await applyPlan(p, { ...I.newPlan(), compounds: [read(LINE, { cid: '2d' })] }, 'Example SI.pdf', { factsOf: async (m) => molFacts(RDKit, m), sectionId: p.dataSections[0].id });
    expect(p.compounds).toHaveLength(1);
    expect(hrmsAdduct(valuesOf(p.compounds[0]).hrms as Json)).toBe('[M−H2O+H]+');
  });
});

function makeMode(): { mode: SiMode; said: string[] } {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const said: string[] = [];
  const base: Record<string, unknown> = {
    flash: (t: string) => { said.push(t); }, hint: () => {}, changed: () => {}, contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
    siFacts: async (ms: string[]) => ms.map((m) => (m ? molFacts(RDKit, m) : null)),
  };
  return { mode: new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never), said };
}
const press = (key: string): void => { document.querySelector('.si-sug-body')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };
const shown = (): string => document.querySelector('.si-sug')?.textContent ?? '';

describe('Review Suggestions', () => {
  const two = (): I.ImportedCompound[] => [read(LINE, { cid: '2d' }), read('HRMS (ESI) m/z: calcd for C8H9O 121.0648, found 121.0650.', { cid: '2a' })];
  async function open(list: I.ImportedCompound[], pick: object = { kind: 'suggestions' }): Promise<{ p: SiProject; mode: SiMode; said: string[] }> {
    const { p } = await project(list), { mode, said } = makeMode();
    mode.show({ id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick } } as never);
    await tick(50);
    return { p, mode, said };
  }
  const adductOf = (p: SiProject, i: number): unknown => (valuesOf(p.compounds[i]).hrms as Json).adduct;

  it('goes through them by key, each one step of Undo', async () => {
    const { p, mode } = await open(two());
    expect(shown()).toContain('0 of 2 decided');
    expect(document.querySelector('.si-sug mark')?.textContent).toBe('calcd for C8H8Cl 139.0309');
    press('a');
    await tick(50);
    expect(adductOf(p, 0)).toBe('[M+H]+');
    expect(shown()).toContain('1 of 2 decided');
    // (on to the next one)
    expect(document.querySelector('.si-sug mark')?.textContent).toContain('C8H9O');
    press('r');
    await tick(50);
    expect(adductOf(p, 1)).toBeUndefined();
    expect(suggestionsOf(p)).toHaveLength(0);
    expect(shown()).toContain('2 of 2 decided');
    await mode.undo();
    await tick(50);
    expect(suggestionsOf(p)).toHaveLength(1);
    await mode.undo();
    await tick(50);
    expect(suggestionsOf(p)).toHaveLength(2);
    expect(adductOf(p, 0)).toBeUndefined();
  });
  it('takes each key press for one value, however fast they come', async () => {
    const { p } = await open([...two(), read(LINE, { cid: '2e' })]);
    press('a');
    press('r');
    await tick(80);
    expect([0, 1, 2].map((i) => adductOf(p, i))).toEqual(['[M+H]+', undefined, undefined]);
    expect(suggestionsOf(p).map((x) => x.compound)).toEqual([p.compounds[2].id]);
  });
  it('takes a double-click for one value', async () => {
    const { p } = await open(two());
    for (const detail of [1, 2]) document.querySelector('.si-sug-reading')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
    await tick(80);
    expect([0, 1].map((i) => adductOf(p, i))).toEqual(['[M+H]+', undefined]);
  });
  it('changes nothing that was typed or decided since it was shown', async () => {
    const { p } = await open(two());
    const late = [...document.querySelectorAll<HTMLElement>('.si-sug-reading')][0];
    await p.setPart(p.compounds[0], 'hrms', 'adduct', '[M+Na]+');
    late.click();
    await tick(50);
    expect(valuesOf(p.compounds[0]).hrms).toMatchObject({ adduct: '[M+Na]+' });
    expect((valuesOf(p.compounds[0]).hrms as Json).formula).toBeUndefined();
  });
  it('doesn’t list one whose field was taken off its page', async () => {
    const { p } = await open(two());
    await p.removeField(p.compounds[0], 'hrms');
    expect(suggestionsOf(p)).toHaveLength(1);
  });
  it('takes a value typed in place of the readings', async () => {
    const { p } = await open(two());
    press('e');
    await tick(20);
    const input = document.querySelector<HTMLInputElement>('.si-sug-decide input')!;
    input.value = '[M−H2O+H]+';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await tick(50);
    expect(adductOf(p, 0)).toBe('[M−H2O+H]+');
    expect(suggestionsOf(p)).toHaveLength(1);
  });
  it('accepts one kind at once, as one step', async () => {
    const { p, mode } = await open(two());
    [...document.querySelectorAll<HTMLElement>('.si-sug button')].find((b) => b.textContent === 'Show Together')!.click();
    [...document.querySelectorAll<HTMLElement>('.si-sug button')].find((b) => b.textContent === 'Accept All (2)')!.click();
    await tick(80);
    expect([adductOf(p, 0), adductOf(p, 1)]).toEqual(['[M+H]+', '[M+H]+']);
    await mode.undo();
    await tick(50);
    expect(suggestionsOf(p)).toHaveLength(2);
  });
  it('leaves out of Accept All one that the structure on the page speaks against', async () => {
    const wrong = read(LINE, { cid: '2f', structure: molOf('CC(O)c1ccccc1'), use_structure: true });
    const { p } = await open([...two(), wrong]);
    await tick(100);
    [...document.querySelectorAll<HTMLElement>('.si-sug button')].find((b) => b.textContent === 'Show Together')!.click();
    [...document.querySelectorAll<HTMLElement>('.si-sug button')].find((b) => b.textContent === 'Accept All (2)')!.click();
    await tick(80);
    expect(suggestionsOf(p).map((x) => x.compound)).toEqual([p.compounds[2].id]);
  });
  it('shows it beside the empty box of the compound’s page, typing there decides it, and emptying the box brings it back', async () => {
    const { p, mode } = await open(two());
    (mode as unknown as { go(x: object): void }).go({ kind: 'compound', id: p.compounds[0].id });
    await tick(50);
    const chip = document.querySelector<HTMLElement>('.si-sug-chip')!;
    expect(chip.textContent).toContain('No adduct is printed');
    const box = document.querySelector<HTMLInputElement>('input[aria-label="HRMS Adduct"]')!;
    expect([box.value, box.placeholder]).toEqual(['', '']);
    await p.setPart(p.compounds[0], 'hrms', 'adduct', '[M+Na]+');
    expect(suggestionsOf(p)).toHaveLength(1);
    await p.setPart(p.compounds[0], 'hrms', 'adduct', '');
    expect(suggestionsOf(p)).toHaveLength(2);
    expect(hrmsAdduct(valuesOf(p.compounds[0]).hrms as Json)).toBe('');
  });
  it('shows the M formula that an adduct typed on the page brings with it, and takes it off the box again', async () => {
    const { p, mode } = await open(two());
    (mode as unknown as { go(x: object): void }).go({ kind: 'compound', id: p.compounds[0].id });
    await tick(50);
    const box = document.querySelector<HTMLInputElement>('input[aria-label="HRMS Adduct"]')!, m = document.querySelector<HTMLInputElement>('input[aria-label="M formula"]')!;
    const type = async (t: string): Promise<void> => { box.value = t; box.dispatchEvent(new Event('change')); await tick(80); };
    await type('[M+H]+');
    expect((valuesOf(p.compounds[0]).hrms as Json).formula).toBe('C8H7Cl');
    expect(m.value).toBe('C8H7Cl');
    await type('[M+Na]+');
    expect(m.value).toBe('');
  });
  it('changes nothing in a project open read-only', async () => {
    const { p } = await open(two());
    Object.defineProperty(p, 'readOnly', { get: () => true });
    press('1');
    await tick(50);
    expect(suggestionsOf(p)).toHaveLength(2);
  });
});
