// Fixes from an outside review of the NMR, properties and pKa code: Hammett groups for
// unsaturated nitrogens, substructure search with bracket atoms, the terminal =CH2 in the NMR
// table, Gaussian route lines, Joback groups, Taft σ* round a three-membered ring and integrals
// beside assignment labels.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { estimatePka, type PkaSite } from '../src/chem/pka';
import { substructureMatches, libraryMatches, structureLibrary } from '../src/chem/props';
import { protonGroups, type JGraph } from '../src/chem/nmr/coupling';
import { gaussianTheory } from '../src/chem/qm-output';
import { joback } from '../src/chem/analysis';
import { parsePeakLists } from '../src/chem/nmr/check';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const json = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };
const sites = (smiles: string): PkaSite[] => estimatePka(json(smiles));

describe('pKa: a ring N substituent with a double bond is not an amino group', () => {
  // Azido, phenylazo, isocyanato and benzylideneamino groups draw electrons from a benzene ring
  // or barely give any, unlike dimethylamino (σp −0.83, Hansch, Leo and Taft, Chem. Rev. 1991, 91,
  // 165, Table I), whose constant they were given. With no constant for them here, the ring's
  // acid gets no Hammett estimate at all rather than one several units off.
  for (const [smi, name] of [
    ['OC(=O)c1ccc(N=[N+]=[N-])cc1', '4-azidobenzoic acid'],
    ['OC(=O)c1ccc(N=Nc2ccccc2)cc1', '4-(phenylazo)benzoic acid'],
    ['OC(=O)c1ccc(N=C=O)cc1', '4-isocyanatobenzoic acid'],
  ] as const) {
    it(`gives ${name} no carboxylic acid estimate`, () => {
      expect(sites(smi).filter((s) => s.group === 'carboxylic acid')).toEqual([]);
    });
  }
  it('gives 4-(benzylideneamino)phenol no phenol estimate', () => {
    expect(sites('Oc1ccc(N=Cc2ccccc2)cc1').filter((s) => s.group === 'phenol OH')).toEqual([]);
  });
  it('still estimates 4-(dimethylamino)benzoic acid', () => {
    expect(sites('OC(=O)c1ccc(N(C)C)cc1').some((s) => s.group === 'carboxylic acid')).toBe(true);
  });
});

describe('pKa: Taft σ* round a three-membered ring', () => {
  // The walk out from the acid's carbon goes round cyclopropane's two other carbons once each and
  // does not come back to the ring carbon bearing the acid, and so to the acid group itself: the
  // ring's carbons count as the same carbons in a chain do (2-ethylbutanoic acid: the α-carbon
  // with two CH2, each with one more carbon beyond it).
  it('gives cyclopropanecarboxylic acid the value of the chain with the same carbons', () => {
    const ring = sites('OC(=O)C1CC1').find((s) => s.group === 'carboxylic acid')!;
    const chain = sites('OC(=O)C(CC)CC').find((s) => s.group === 'carboxylic acid')!;
    expect(ring.pka).toBe(chain.pka);
  });
});

describe('substructure search: hydrogens on bracket atoms are open places', () => {
  it('finds N-methylindole with indole', () => {
    // indole's SMILES writes its N as [nH]
    expect(substructureMatches(RDKit, 'c1ccc2[nH]ccc2c1', ['Cn1ccc2ccccc21', 'c1ccc2[nH]ccc2c1', 'c1ccccc1']).results).toEqual([true, true, false]);
  });
  it('finds a quaternary ammonium with an ammonium ion', () => {
    expect(substructureMatches(RDKit, 'C[NH3+]', ['C[N+](C)(C)C', 'CN']).results).toEqual([true, false]);
  });
  it('finds the other enantiomer and an α-methyl compound from a drawn stereocentre', () => {
    expect(substructureMatches(RDKit, 'C[C@H](N)C(=O)O', ['C[C@@H](N)C(=O)O', 'C[C@](C)(N)C(=O)O']).results).toEqual([true, true]);
  });
  it('does the same in a library search', () => {
    const L = structureLibrary(RDKit, ['c1ccccc1', 'Cn1ccc2ccccc21', 'c1ccc2[nH]ccc2c1']);
    expect(libraryMatches(RDKit, L, 'c1ccc2[nH]ccc2c1').results).toEqual([1, 2]);
  });
  it('keeps hydrogen atoms and mercury as they are', () => {
    expect(substructureMatches(RDKit, '[2H]C', ['[2H]C', 'CC']).results).toEqual([true, false]);
    expect(substructureMatches(RDKit, 'C[Hg]C', ['C[Hg]C', 'CCC']).results).toEqual([true, false]);
  });
});

describe('NMR table: a terminal =CH2 at one shift', () => {
  // styrene's =CH2 protons are two multiplets, δ 5.75 (dd, J = 17.6, 0.9 Hz, the proton trans to
  // the CH) and δ 5.23 (dd, J = 10.9, 0.9 Hz, the cis one) (Pretsch, Bühlmann and Badertscher,
  // Structure Determination of Organic Compounds, 4th ed., Springer 2009, 1H NMR of alkenes):
  // no one proton has both the trans and the cis coupling
  it('does not give the 2H group both couplings', () => {
    const g: JGraph = { atoms: [{ el: 'C', arom: false, h: 1 }, { el: 'C', arom: false, h: 2 }, { el: 'C', arom: false, h: 0 }], bonds: [{ u: 0, v: 1, o: 2 }, { u: 0, v: 2, o: 1 }] };
    const ch2 = protonGroups(g, [6.7, 5.5, NaN], ['a', 'b', 'c']).find((x) => x.atoms.includes(1))!;
    expect(ch2.n).toBe(2);
    expect(ch2.mult).toBe('m');
    expect(ch2.j.filter((j) => j >= 6).length).toBeLessThan(2);
  });
});

describe('Gaussian route lines', () => {
  it('reads the method and basis after an IOp', () => {
    expect(gaussianTheory('#p IOp(3/76=1000007400) b3lyp/6-31g(d) opt')).toBe('B3LYP/6-31G(d)');
  });
  it('names a composite method', () => {
    expect(gaussianTheory('#p CBS-QB3')).toBe('CBS-QB3');
    expect(gaussianTheory('#p opt freq G4')).toBe('G4');
  });
  it('reads a method with options in brackets', () => {
    expect(gaussianTheory('#p CCSD(T,MaxCyc=100)/cc-pVTZ')).toBe('CCSD(T)/cc-pVTZ');
  });
});

describe('Joback groups', () => {
  it('does not count N(OH)2 as a nitro group', () => {
    expect(joback(json('CN(O)O')).groups['-NO2']).toBeUndefined();
    // nitromethane is still one
    expect(joback(json('C[N+](=O)[O-]')).groups['-NO2']).toBe(1);
  });
  it('gives no estimate for a hypervalent iodine', () => {
    // (diacetoxyiodo)benzene: I with three bonds, no organic iodide
    const r = joback(json('CC(=O)OI(OC(C)=O)c1ccccc1'));
    expect(r.tb).toBeNull();
    expect(r.groups['-I']).toBeUndefined();
  });
  it('still counts a chloride on carbon', () => {
    expect(joback(json('CCCl')).groups['-Cl']).toBe(1);
  });
});

describe('Check Data: integrals beside assignment labels', () => {
  it('reads 1H, not the 3 of C3H', () => {
    const [h] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 4.10 (m, C3H, 1H), 1.20 (d, J = 6.2 Hz, 3H)');
    expect(h.peaks.map((p) => p.n)).toEqual([1, 3]);
  });
});
