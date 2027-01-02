// An SI project's warnings of a compound: correct data in the ways papers print them get none. The compounds are textbook ones; the peak lists are made up
// to have the right number of signals. A carbon on boron is often not seen in ¹³C NMR: B. Wrackmeyer, Prog. Nucl. Magn. Reson. Spectrosc. 1979, 12, 227.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { COMMON_ADDUCTS, ionMz, parseAdduct as analysisAdduct } from '../src/chem/hrms';
import { labeledIon } from '../src/chem/analysis';
import { molFacts } from '../src/si/chem';
import { allWarnings, compoundHrms } from '../src/si/checks';
import type { Json } from '../src/si/project';
import { openProject } from './review-batch06-helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

/** The compound's warnings of one check, and its calculated m/z or what is said in its place. */
async function check(smiles: string, key: string, values: Json, which: string): Promise<[string[], string]> {
  const { p } = await openProject(), c = p.compounds[0], m = RDKit.get_mol(smiles);
  c.data.fields = [{ key: 'structure' }, { key }];
  c.data.values = { [key]: values } as typeof c.data.values;
  const facts = molFacts(RDKit, m.get_molblock());
  m.delete();
  const [got, problem] = key === 'hrms' ? compoundHrms(p, c, facts) : [null, ''];
  return [allWarnings(p, c, p.idReport(), facts).filter((w) => w.check === which).map((w) => w.message), got ? got.matched!.mz.toFixed(4) : problem];
}
const nmr = (smiles: string, nucleus: string, peaks: string) => check(smiles, 'nmr', [{ id: 'a', nucleus, text: `${nucleus} NMR (400 MHz, CDCl3) δ ${peaks}.` }] as unknown as Json, nucleus === '1H' ? 'h1' : 'c13').then((x) => x[0]);
const BOC = 'CC(C)(C)OC(=O)N1CCCC1', GLUCOSIDE = 'CC(=O)OC[C@H]1O[C@@H](OC)[C@H](OC(C)=O)[C@@H](OC(C)=O)[C@@H]1OC(C)=O', BPIN = 'CC1(C)OB(OC1(C)C)c1ccccc1';

describe('the warnings of a compound in an SI project', () => {
  it('say nothing of a missing integral where two shifts of rotamers share one', async () => {
    for (const t of ['1.46 and 1.41 (2 × s, 9H, rotamers)', '1.46/1.41 (2s, 9H)', '1.46, 1.41 (2 × s, 9H)', '1.46 & 1.41 (s, 9H)', '1.50, 1.46 and 1.41 (3 × s, 9H)', '1.46 ppm and 1.41 (s, 9H)']) expect(await nmr(BOC, '1H', `3.35–3.28 (m, 4H), 1.90–1.80 (m, 4H), ${t}`), t).toEqual([]);
    for (const t of ['1.46, 1.41 (s, 9H)', '1.46; 1.41 (s, 9H)', '1.46, 1.43 and 1.41 (2 × s, 9H)']) expect((await nmr(BOC, '1H', `3.35–3.28 (m, 4H), 1.90–1.80 (m, 4H), ${t}`)).join(), t).toContain('1.46');
  });
  it('count two carbons for a (2C) where that makes every carbon listed', async () => {
    const list = '170.8, 170.4, 169.6, 169.5, 101.7, 73.0, 71.9, 71.4, 68.5, 62.0, 57.1, 20.9, 20.8, ';
    expect(await nmr(GLUCOSIDE, '13C', `${list}20.7 (2C)`)).toEqual([]);
    expect(await nmr(GLUCOSIDE, '13C', `${list}20.7`)).toHaveLength(1);
    // (a (2C) of two carbons that are alike makes up for no other: here a quaternary carbon is missing)
    expect(await nmr('COc1ccc(C(C)=O)cc1', '13C', '196.8, 163.5, 130.6 (2C), 113.7, 55.5, 26.3')).toHaveLength(1);
    expect(await nmr('OCc1ccccc1', '13C', '141.0, 128.7 (2C), 127.8, 127.1 (2C), 65.5')).toEqual([]);
  });
  it('let the carbon on boron be left out', async () => {
    expect(await nmr(BPIN, '13C', '134.9, 131.4, 127.8, 83.9, 25.0')).toEqual([]);
    expect(await nmr(BPIN, '13C', '134.9, 131.4, 128.5, 127.8, 83.9, 25.0')).toEqual([]);
    expect(await nmr(BPIN, '13C', '134.9, 131.4, 127.8, 83.9')).toHaveLength(1);
  });
  it('allow for the last digit of a small mass, and a thousands comma', async () => {
    // (4-methoxyacetophenone, C9H10O2, 150.18 g/mol from the IUPAC standard atomic weights)
    const words = async (mass: string, percent: string, mmol: string): Promise<string[]> => {
      const { p } = await openProject(), c = p.compounds[0], m = RDKit.get_mol('COc1ccc(C(C)=O)cc1');
      c.data.fields = [{ key: 'yield' }, { key: 'scale' }];
      c.data.values = { yield: { percent, mass, mass_unit: 'mg' }, scale: { value: mmol, unit: 'mmol' } };
      const facts = molFacts(RDKit, m.get_molblock());
      m.delete();
      return allWarnings(p, c, p.idReport(), facts).filter((w) => w.check === 'yield').map((w) => w.message);
    };
    const said = async (mass: string, percent: string, mmol: string): Promise<number> => (await words(mass, percent, mmol)).length;
    for (const [mass, pct, mmol] of [['1.4', '91', '0.01'], ['1,426', '95', '10'], ['28,5', '95', '0.2'], ['28.5', '95', '0.20']]) expect(await said(mass, pct, mmol), mass).toBe(0);
    expect((await words('1,426', '85', '10'))[0]).toContain('is 95.0%, not 85%');
    for (const [mass, pct, mmol] of [['1.4', '85', '0.01'], ['1,426', '85', '10'], ['28.5', '92', '0.20'], ['1', '50', '0.01']]) expect(await said(mass, pct, mmol), mass).toBe(1);
  });
});

describe('an adduct that loses a group by its name', () => {
  // (exact masses: C 12, H 1.00783, N 14.00307, O 15.99491, less an electron's 0.00055; IUPAC atomic masses 2016)
  it('is calculated as the group’s formula is', async () => {
    for (const [a, mz] of [['[M−Boc+2H]+', '72.0808'], ['[M−tBu+2H]+', '116.0706'], ['[M−t-Bu+2H]⁺', '116.0706'], ['[M−tBu]+', '114.0550'], ['[M−C4H8+H]+', '116.0706']]) expect((await check(BOC, 'hrms', { adduct: a, found: mz }, 'hrms'))[1], a).toBe(mz);
    // (the other hydrogen takes the group's place, so the charge is 1 where none is written; a TFA salt's anion goes as the acid)
    expect([analysisAdduct('M-Boc+2H').z, analysisAdduct('M-tBu+2H').label]).toEqual([1, '[M-tBu+2H]+']);
    for (const a of ['M-Boc', 'M-tBu+H']) expect(() => analysisAdduct(a), a).toThrow(/no charge/);
    const TFA = 12 * 2 + 1.00783 + 3 * 18.9984 + 2 * 15.99491, whole = 171.1259 + TFA;
    expect(ionMz(whole, '[M-TFA-Boc+2H]+')).toBeCloseTo(72.0808, 3);
    for (const a of ['[M-Boc+2H]+', '[M-tBu+2H]+']) expect(COMMON_ADDUCTS).toContain(a);
    expect(analysisAdduct('[M−Boc+2H]+').parts.map((p) => p.formula)).toEqual(['Boc', 'H']);
  });
  it('has no mass where a labeled atom may leave with the group, and that is said', async () => {
    for (const smiles of ['CC(C)(C)O[13C](=O)N1CCCC1', 'CC(C)(C)OC(=O)N1[13CH2]CCC1', '[2H]C([2H])([2H])C(C)(C)OC(=O)N1CCCC1']) {
      const [warnings, problem] = await check(smiles, 'hrms', { adduct: '[M−Boc+2H]+', found: '72.0808' }, 'hrms');
      expect([problem, warnings.length], smiles).toEqual([expect.stringContaining("whether it leaves with the Boc group isn't known"), 1]);
      expect(labeledIon(new Map(Object.entries(smiles.startsWith('[2H]') ? { C: 9, H: 14, D: 3, N: 1, O: 2 } : { C: 9, H: 17, N: 1, O: 2 })), analysisAdduct('[M−Boc+2H]+'), smiles)).toEqual({ counts: null, loss: null });
    }
    // (a label of an element the group has none of stays: pyrrolidine-¹⁵N, 72.0808 + 0.9970)
    expect((await check('CC(C)(C)OC(=O)[15N]1CCCC1', 'hrms', { adduct: '[M−Boc+2H]+', found: '73.0778' }, 'hrms'))[1]).toBe('73.0778');
  });
  it('is read with any spaces in it', async () => {
    for (const a of ['[M -  t-Bu + 2H]+', '[M  −  t-Bu  +  2H]+', '[M −  tBu + 2H]+']) expect((await check(BOC, 'hrms', { adduct: a, found: '116.0706' }, 'hrms'))[1], a).toBe('116.0706');
  });
  it('says so where a hydrogen too few leaves a radical', async () => {
    const said = async (smiles: string, adduct: string, found: string) => (await check(smiles, 'hrms', { adduct, found }, 'hrms'))[0].filter((t) => t.includes('radical'));
    for (const a of ['[M−Boc+H]+', '[M - Boc + H]+', '[M−tBu+Na]+', '[2M−Boc+H]+']) expect(await said(BOC, a, '71.0730'), a).toEqual([expect.stringContaining('+2H]⁺')]);
    for (const a of ['[M−Boc+2H]+', '[M−tBu+H]+•', '[M−Boc+H+Na]+', '[M−TFA−Boc+H]+', '[M−Boc]−', '[M−C4H8+H]+']) expect(await said(BOC, a, '71.0730'), a).toEqual([]);
    // (an ammonium's own charge: there [M−Boc+H]⁺ is right)
    expect(await said('CC(C)(C)OC(=O)NCC[N+](C)(C)C', '[M−Boc+H]+', '103.1230')).toEqual([]);
  });
});
