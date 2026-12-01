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
import { predictSpectrum } from '../src/chem/nmr/spectrum';
import { integration } from '../src/si/nmr';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const json = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };
const sites = (smiles: string): PkaSite[] => estimatePka(json(smiles));

describe('pKa: a ring N substituent with a double bond is not an amino group', () => {
  // Chem. Rev. 1991, 91, 165, Table I (σp) and Table V (σp⁻), as in src/kb/hammett-data.ts:
  // N(CH3)2 σp −0.83; N3 σp 0.08; N=NC6H5 σp 0.39; N=C=O σp 0.19; N=CHC6H5 σp⁻ 0.22. These groups
  // were taken for NR2 (N=C=O for NHCOR, σp 0.00 in the same table, row NHCOCH3). Each has the
  // larger σ, so its acid should come out stronger (a lower pKa) than with the group it was taken for.
  const acid = (smi: string) => sites(smi).find((s) => s.group === 'carboxylic acid' || s.group === 'phenol OH')?.pka;
  const nme2Acid = 'OC(=O)c1ccc(N(C)C)cc1';
  it('gives 4-azidobenzoic acid an estimate below 4-(dimethylamino)benzoic acid', () => {
    expect(acid('OC(=O)c1ccc(N=[N+]=[N-])cc1')).toBeLessThan(acid(nme2Acid)!);
  });
  it('gives 4-(phenylazo)benzoic acid an estimate below 4-(dimethylamino)benzoic acid', () => {
    expect(acid('OC(=O)c1ccc(N=Nc2ccccc2)cc1')).toBeLessThan(acid(nme2Acid)!);
  });
  it('gives 4-isocyanatobenzoic acid an estimate below 4-acetamidobenzoic acid', () => {
    expect(acid('OC(=O)c1ccc(N=C=O)cc1')).toBeLessThan(acid('OC(=O)c1ccc(NC(C)=O)cc1')!);
  });
  it('gives 4-(benzylideneamino)phenol an estimate below 4-(dimethylamino)phenol', () => {
    expect(acid('Oc1ccc(N=Cc2ccccc2)cc1')).toBeLessThan(acid('Oc1ccc(N(C)C)cc1')!);
  });
  it('gives no Hammett estimate for an N with a double bond that Table I has no row for', () => {
    // 4-(methylazo)benzoic acid: Table I lists phenylazo but no alkylazo group
    expect(acid('OC(=O)c1ccc(N=NC)cc1')).toBeUndefined();
  });
  it('takes an azide drawn [N-][N+]#N as azido, as N=[N+]=[N-]', () => {
    expect(acid('OC(=O)c1ccc([N-][N+]#N)cc1')).toBe(acid('OC(=O)c1ccc(N=[N+]=[N-])cc1'));
  });
  it('does not give azidoacetic or isocyanoacetic acid the value of acetic acid', () => {
    // both are far stronger acids than acetic acid (pKa 4.76, CRC Handbook of Chemistry and
    // Physics, Dissociation constants of organic acids and bases): with no Taft value for the
    // group on the α-carbon, no estimate is given rather than acetic acid's
    const acetic = acid('CC(=O)O');
    expect(acid('OC(=O)CN=[N+]=[N-]')).not.toBe(acetic);
    expect(acid('OC(=O)C[N+]#[C-]')).not.toBe(acetic);
  });
  it('still estimates an acid or amine with such a group several carbons away', () => {
    // 5-azidopentanoic acid, 2-azidoethylamine: the azide is counted as a neutral group on the
    // carbon chain (no Taft σ* for it here), not as a reason for no estimate
    expect(sites('OC(=O)CCCCN=[N+]=[N-]').some((s) => s.group === 'carboxylic acid')).toBe(true);
    expect(sites('NCCN=[N+]=[N-]').some((s) => s.group === 'primary amine')).toBe(true);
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
  // the CH) and δ 5.23 (dd, J = 10.9, 0.9 Hz, the cis one) (Structure Determination of Organic
  // Compounds, 4th ed., Springer 2009, 1H NMR of alkenes): no one proton has both the trans and
  // the cis coupling
  const g: JGraph = { atoms: [{ el: 'C', arom: false, h: 1 }, { el: 'C', arom: false, h: 2 }, { el: 'C', arom: false, h: 0 }], bonds: [{ u: 0, v: 1, o: 2 }, { u: 0, v: 2, o: 1 }] };
  it('does not give the 2H group both couplings', () => {
    const ch2 = protonGroups(g, [6.7, 5.5, NaN], ['a', 'b', 'c']).find((x) => x.atoms.includes(1))!;
    expect(ch2.n).toBe(2);
    expect(ch2.mult).toBe('m');
    expect(ch2.j.filter((j) => j >= 6).length).toBeLessThan(2);
  });
  it('does not give either proton both couplings in the Fast spectrum', () => {
    // the lines about the =CH2's shift reach no wider than the trans coupling plus a small
    // geminal one (17.6 + 0.9 Hz in styrene), not trans + cis (28.5 Hz)
    const s = predictSpectrum(g, [6.7, 5.5, NaN], ['a', 'b', 'c'], 400, 'fast');
    const near = [...s.lines.hz].filter((hz, i) => Math.abs(hz - 5.5 * 400) < 40 && s.lines.intensity[i] > 0);
    expect(Math.max(...near) - Math.min(...near)).toBeLessThan(24);
  });
  it('leaves ethylene a singlet', () => {
    // ethylene's four protons are equivalent, so they do not split each other
    const e: JGraph = { atoms: [{ el: 'C', arom: false, h: 2 }, { el: 'C', arom: false, h: 2 }], bonds: [{ u: 0, v: 1, o: 2 }] };
    expect(protonGroups(e, [5.28, 5.28], ['a', 'a'])[0].mult).toBe('s');
  });
});

describe('Gaussian route lines', () => {
  it('reads the method and basis after an IOp', () => {
    expect(gaussianTheory('#p IOp(3/76=1000007400) b3lyp/6-31g(d) opt')).toBe('B3LYP/6-31G(d)');
  });
  it('names a composite method', () => {
    expect(gaussianTheory('#p CBS-QB3')).toBe('CBS-QB3');
    expect(gaussianTheory('#p opt freq G4')).toBe('G4');
    expect(gaussianTheory('#p ROCBS-QB3')).toBe('ROCBS-QB3');
    expect(gaussianTheory('#p G3MP2B3')).toBe('G3MP2B3');
    expect(gaussianTheory('#p CBS-4O')).toBe('CBS-4O');
    expect(gaussianTheory('#p cbs-lq')).toBe('CBS-LQ');
  });
  it('does not take a composite name inside an option', () => {
    expect(gaussianTheory('#p pm6 external=g4.sh')).not.toMatch(/G4/);
    expect(gaussianTheory('#p geom=(g2,x)')).not.toMatch(/G2/);
    expect(gaussianTheory('#p scrf=(solvent=g1)')).not.toMatch(/G1/);
  });
  it('skips an IOp with a space inside', () => {
    expect(gaussianTheory('#p iop(3/76=0500 3/77=0400) b3lyp/6-31g(d)')).toBe('B3LYP/6-31G(d)');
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
  it('gives no estimate for N(OH)2 or nitric acid', () => {
    // neither has a nitro group on carbon, and an OH on N is no alcohol group
    expect(joback(json('CN(O)O')).tb).toBeNull();
    expect(joback(json('O[N+](=O)[O-]')).tb).toBeNull();
    expect(joback(json('ON(=O)=O')).tb).toBeNull();
  });
  it('says why a nitramine or a nitrate ester gets no estimate', () => {
    for (const smi of ['CN(C)[N+](=O)[O-]', 'CO[N+](=O)[O-]']) {
      const r = joback(json(smi));
      expect(r.tb).toBeNull();
      expect(r.missing).toMatch(/nitro group on nitrogen or oxygen/);
    }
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
  it('still reads 2x1H as 1H', () => {
    const [h] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 4.10 (m, 2x1H), 1.20 (d, J = 6.2 Hz, 3H)');
    expect(h.peaks.map((p) => p.n)).toEqual([1, 3]);
  });
});

describe('SI Project: integrals beside assignment labels', () => {
  it('reads 1H, not the 3 of C3H', () => {
    expect(integration({ shift: 4.1, end: null, details: 'm, C3H, 1H' })).toBe(1);
  });
  it('still reads 2x1H as 1H', () => {
    expect(integration({ shift: 4.1, end: null, details: 'm, 2x1H' })).toBe(1);
  });
});
