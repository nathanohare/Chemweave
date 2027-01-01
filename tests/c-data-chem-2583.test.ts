// The full code sweep of estimates, the manuscript check, crystal captions and the HRMS line (coordinators #2583).
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { joback } from '../src/chem/analysis';
import { hammettSites } from '../src/chem/hammett-match';
import { defaultView, type XAtom } from '../src/design/xray';
import { ionMz, type MolInfo } from '../src/si/chem';
import { reagents, sameQuantity } from '../src/si/ms-parse';
import { xrayAutoCaption } from '../src/si/xray';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const jsonOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };


describe('Estimates', () => {
  it('gives no Joback boiling or melting point for a radical', () => {
    for (const s of ['[CH3]', 'C[CH2]', 'CC(C)[O]']) expect(joback(jsonOf(s)), s).toMatchObject({ tb: null, tm: null, missing: expect.stringContaining('unpaired electrons') });
    // (propane: 198.2 + 2 × 23.58 (CH3) + 22.88 (CH2) = 268.2 K, Joback and Reid, Chem. Eng. Commun. 1987, 57, 233)
    expect(joback(jsonOf('CCC')).tb).toBeCloseTo(268.2, 0);
  });
  it('counts no Hammett constants from a point between two rings', () => {
    expect(hammettSites(RDKit, 'Nc1ccc(*c2ccc(Cl)cc2)cc1', '*')).toEqual({ error: expect.stringContaining('joined to 2 atoms') });
    expect(hammettSites(RDKit, 'Nc1ccc(Cl)cc1', 'Nc1ccc(*c2ccccc2)cc1')).toEqual({ error: expect.stringContaining('end of one bond') });
    expect(hammettSites(RDKit, 'Nc1ccc(*)cc1', '*')).toHaveProperty('sites');
  });
});

describe('Check Against SI', () => {
  it('tells air from oxygen', () => {
    const [air] = reagents('under air'), [oxygen] = reagents('under O2'), [gas] = reagents('an oxygen balloon');
    expect([sameQuantity(air, oxygen), sameQuantity(oxygen, gas)]).toEqual([false, true]);
    // (each is found where a text names both)
    expect(reagents('under O2, then in air').map((q) => q.text)).toEqual(['O2', 'air']);
  });
});

describe('The automatic caption of a crystal structure', () => {
  const atom = (el: string, mol: number, more: Partial<XAtom> = {}): XAtom => ({ label: el, el, xyz: [0, 0, 0], u: [0, 0, 0, 0, 0, 0], mol, ...more });
  // (made up: a main molecule in two parts, a second one, dichloromethane)
  const atoms = [...'CCCCCCNO'].map((el) => atom(el, 0)).concat([atom('C', 0, { part: '1', occ: 0.7 }), atom('C', 0, { part: '2', occ: 0.3 })], [...'CCCCCCNO'].map((el) => atom(el, 1)), ['C', 'Cl', 'Cl'].map((el) => atom(el, 2)));
  const text = (hidden: { hiddenMolecules?: number[]; hiddenParts?: string[] }) => /ity; (.*) omitted for clarity\)/.exec(xrayAutoCaption({ ...defaultView(), ...hidden }, '', '', atoms))?.[1];
  it('says solvent only of a solvent', () => {
    expect([[2], [1], [1, 2]].map((hiddenMolecules) => text({ hiddenMolecules }))).toEqual(['solvent molecules', 'other molecules or ions', 'other molecules or ions']);
  });
  it('says minor only of the less occupied part', () => {
    expect([['2'], ['1'], ['1', '2']].map((hiddenParts) => text({ hiddenParts }))).toEqual(['the minor disorder component', 'one disorder component', 'some disorder components']);
  });
});

describe('The HRMS line', () => {
  it('does not depend on the order a labeled formula was written in', () => {
    const info = (iso: string[]): MolInfo => ({ formula: '', mw: 0, exact: 0, charge: 0, counts: new Map([['C', 2], ['H', 6], ...iso.map((k): [string, number] => [k, 1])]) } as unknown as MolInfo);
    const a = ionMz(info(['17O', '18O']), '[M+H-H2O]+'), b = ionMz(info(['18O', '17O']), '[M+H-H2O]+');
    expect([a.formula, a.mz]).toEqual([b.formula, b.mz]);
  });
});
