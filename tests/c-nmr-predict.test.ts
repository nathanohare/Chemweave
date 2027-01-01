// The predicted NMR spectrum: faults found with about 200 textbook molecules.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { namerGraph, type NamerGraph } from '../src/chem/namer-graph';
import { predictCouplings } from '../src/chem/nmr/coupling';
import { ShiftTable } from '../src/chem/nmr/lookup';
import { MeasuredStore } from '../src/chem/nmr/measured';
import { ShiftNet, blendNet } from '../src/chem/nmr/net';
import { predictedGaps } from '../src/chem/nmr/spectrum';
import { nmrRows, splitRows } from '../src/ui/nmr-panel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const graphOf = (smiles: string): NamerGraph => { const m = RDKit.get_mol(smiles); try { return namerGraph(m); } finally { m.delete(); } };
const data = (file: string): ArrayBuffer => { const b = readFileSync(new URL(`../public/nmr/${file}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
/** The CH2 carbons of a structure that keep a gap of 0.1 ppm the networks gave each of them. */
function apart(smiles: string): number[] {
  const g = graphOf(smiles), gap = predictedGaps(g, g.atoms.map((_, atom) => ({ atom, h1gap: 0.1 })), g.atoms.map(() => 2));
  return Object.keys(gap).map(Number);
}

describe('the two H of a CH2', () => {
  // Homotopic and enantiotopic H have one shift, diastereotopic H two (Mislow & Raban, Top. Stereochem. 1967, 1, 1;
  // Eliel & Wilen, Stereochemistry of Organic Compounds, 1994, ch. 8); rings that flip are averaged
  it('are one signal where a mirror or an axis changes them over', () => {
    for (const s of ['CCBr', 'OCC(F)(F)F', 'CC(C)(C)CO', 'CC(C)CO', 'C1CCOC1', 'O=C1CCCCC1', 'C1CCCCC1', 'C1CC1', 'C1CCNCC1', 'CC1(C)CC(=O)CC(=O)C1', 'C1CN2CCN1CC2', 'CCOP(=O)(OCC)OCC', 'CCS(=O)(=O)CC',
      'C=C(C)C', 'C=C1CCCCC1', 'C1C2CC3CC1CC(C2)C3', 'COC(=O)CNC(=O)OC(C)(C)C', 'CSCc1ccccc1', 'C1O[C@H](C)[C@@H](C)O1',
      // a trimethoxybenzamide and a salt, and a phosphate's two ethyl groups beside O- and =O
      'COc1cc(C(=O)N2CCOCC2)cc(OC)c1OC', '[Na+].[O-]S(=O)(=O)CCN1CCOCC1', 'CCOP(=O)([O-])OCC',
      // DBU, whose amidine N is flat, and a tin alkyl
      'C1CCC2=NCCCN2CC1', 'CCCC[Sn](C)(C)C']) expect(apart(s), s).toEqual([]);
  });
  it('are two signals where they are diastereotopic', () => {
    // acetaldehyde diethyl acetal, diethyl sulfoxide and a phosphonate's ethyl esters have no stereocentre and still show two (Eliel & Wilen, ch. 8)
    expect(apart('CCOC(C)OCC')).toEqual([1, 6]);
    expect(apart('CCS(=O)CC')).toEqual([1, 4]);
    expect(apart('CCOP(C)(=O)OCC')).toEqual([1, 7]);
    expect(apart('C[S+]([O-])Cc1ccccc1')).toEqual([3]);
    // next to a stereocentre, drawn with its wedge or flat
    expect(apart('CC[C@H](C)O')).toEqual([1]);
    expect(apart('CCC(C)O')).toEqual([1]);
    // cis and trans to a ring's group, and a meso ring's CH2 between its two centres
    expect(apart('CC1CCCCC1')).toEqual([2, 3, 4, 5, 6]);
    expect(apart('C1O[C@H](C)[C@H](C)O1')).toEqual([0]);
    // a CH2= with two kinds of group at the other end, as methyl methacrylate's
    expect(apart('C=C(C)C(=O)OC')).toEqual([0]);
    // cis-1,3-dimethylcyclobutane and cis-bicyclo[3.3.0]octane, each CH2 with a face toward the groups and one away
    expect(apart('C[C@H]1C[C@@H](C)C1')).toEqual([2, 5]);
    expect(apart('C1C[C@H]2CCC[C@H]2C1')).toEqual([0, 1, 3, 4, 5, 7]);
    // bicyclo[2.1.1]hexane: its one-carbon bridges, not the two-carbon one
    expect(apart('C1CC2CC1C2')).toEqual(expect.arrayContaining([3, 5]));
    // a stereocentre on a cyclohexylidene group: its ring can't turn round on the C=C
    expect(apart('C[C@H](O)C=C1CCCCC1')).toEqual([5, 6, 7, 8, 9]);
    // norbornane: exo and endo, but not its bridge
    expect(apart('C1CC2CCC1C2')).toEqual([0, 1, 3, 4]);
    // Tröger's base: its bridging N can't turn inside out
    expect(apart('Cc1ccc2c(c1)CN1CN2Cc2cc(C)ccc21')).toEqual(expect.arrayContaining([7]));
  });
  it('keep a predicted gap where symmetry can’t tell: a crowded biaryl, a metal', () => {
    // (no source needed: both are left as they were)
    expect(apart('CCOc1ccc2ccccc2c1-c1c(OC)ccc2ccccc12')).toEqual([1]);
    expect(apart('CC[Pt](Cl)(C)Br')).toEqual([1]);
    // the same axis in a ring, as in a binaphthol's phosphoramidite, and an anilide's and diazepam's N-aryl one (two doublets each:
    // Shvo et al., J. Am. Chem. Soc. 1967, 89, 4910; Linscheid and Lehn, Bull. Soc. Chim. Fr. 1967, 992)
    expect(apart('C1CCCCN1P1Oc2ccc3ccccc3c2-c2c(ccc3ccccc23)O1')).toEqual(expect.arrayContaining([0, 4]));
    expect(apart('CC(=O)N(Cc1ccccc1)c1ccccc1C')).toEqual([4]);
    expect(apart('CN1C(=O)CN=C(c2ccccc2)c2cc(Cl)ccc12')).toEqual([4]);
    // trans-cyclooctene, whose chain can't swing round its double bond (Cope et al., J. Am. Chem. Soc. 1963, 85, 3276), and the cis one
    expect(apart('C1CCC/C=C/CC1')).toHaveLength(6);
    expect(apart('C1CCC/C=C\\CC1')).toEqual([]);
  });
  it('have no coupling to each other where they are one signal, also in a chiral structure', () => {
    // (a C2 axis goes through the OCH2O of trans-4,5-dimethyl-1,3-dioxolane, and none through the cis one's; Mislow & Raban, as above)
    const g = graphOf('C1O[C@H](C)[C@@H](C)O1');
    expect(predictCouplings(g).filter((c) => c.a === c.b)).toEqual([]);
    expect(predictCouplings(graphOf('C1O[C@H](C)[C@H](C)O1')).filter((c) => c.a === c.b)).toHaveLength(1);
  });
});

describe('couplings in three-membered rings', () => {
  // 5.5 Hz between the two H of ethylene oxide's CH2, -4 in cyclopropane (Reich, Notes on NMR, 5-HMR-4.2, organicchemistrydata.org);
  // across an epoxide about 5 (cis) and 2 Hz (trans), averaged (Clayden, Greeves & Warren, Organic Chemistry, 2nd ed., ch. 32)
  it('an epoxide’s are small', () => {
    const js = (s: string) => predictCouplings(graphOf(s)).filter((c) => c.kind === 'gem-sp3' || c.kind === 'vic').map((c) => [c.a, c.b, c.j]);
    expect(js('c1ccccc1[C@@H]1CO1')).toEqual([[7, 7, 5.5], [6, 7, 3.5]]);
    expect(js('OC(=O)[C@H]1C[C@@H]1c1ccccc1').find(([a, b]) => a === b)).toEqual([4, 4, -4]);
  });
  it('also in the table’s two rows of a CH2', () => {
    const g = graphOf('CC1CO1'), hit = (value: number) => ({ value, spread: 0.1, radius: 3, n: 9 });
    const rows = nmrRows(g, g.atoms.map((a, atom) => ({ atom, c13: null, h1: a.h ? hit(3) : null, hCount: a.h })));
    for (const r of rows) if (r.atoms[0] === 2) { r.mult = 'd'; r.j = [3.5]; }
    expect(splitRows(rows, { 2: 0.3 }, g).filter((r) => r.atoms[0] === 2).map((r) => [r.mult, r.j])).toEqual([['dd', [5.5, 3.5]], ['dd', [5.5, 3.5]]]);
  });
});

describe('the shifts shown', () => {
  const predict = (smiles: string, solvent: string) => {
    const g = graphOf(smiles), shifts = new ShiftTable(data('nmr-hose.dat')).predictAll(g, solvent), net = new ShiftNet(data('nmr-net.dat'));
    blendNet(net.blend, g, shifts, net.predict(g, solvent)!);
    new MeasuredStore(data('nmr-measured.dat')).apply(g, shifts, solvent);
    return shifts;
  };
  it('a measured list with its peaks on the wrong atoms is not used', () => {
    // its dimer in DMSO-d6: 7.57 and 6.93 (ring H), 2.03 (CH3) (J. Pharm. Biomed. Anal. 2023, 223, 115123, Table 4, doi:10.1016/j.jpba.2022.115123)
    const s = predict('CC(=O)Nc1ccc(O)cc1', 'DMSO-d6');
    expect(s[0].h1!.value).toBeCloseTo(2, 0);
    expect([s[5].h1!.value, s[6].h1!.value].every((v) => v > 6.5 && v < 7.6)).toBe(true);
    expect(s[0].h1!.measured).toBeUndefined();
    expect(s[0].c13!.measured).toBeDefined();
    // vanillin's H5 is an ortho H of a phenol, not one at 5.43 ppm
    expect(predict('COc1cc(C=O)ccc1O', 'CDCl3')[8].h1!.value).toBeGreaterThan(6.8);
    // (ethanol's list is right and stays)
    expect(predict('CCO', 'CDCl3')[0].h1!.measured).toBeDefined();
  });
  it('an isocyanide’s carbons are not a nitrile’s', () => {
    // alkyl isocyanides: C≡N near 156, CH2 on N near 41 (propyl isocyanide 156.3 and 43.4, NMRShiftDB2 10017078); pentyl isocyanide is not in the store
    const s = predict('CCCCC[N+]#[C-]', 'CDCl3');
    expect(Math.abs(s[6].c13!.value - 156.3)).toBeLessThan(3);
    expect(Math.abs(s[4].c13!.value - 43.4)).toBeLessThan(4);
    // (a nitrile stays as it was: propionitrile's 120.8 and 10.8, NMRShiftDB2)
    expect(Math.abs(predict('CCCCCC#N', 'CDCl3')[5].c13!.value - 120)).toBeLessThan(2);
  });
});
