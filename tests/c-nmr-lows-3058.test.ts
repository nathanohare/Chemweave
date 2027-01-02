// Two hydrogens of a CH2 that the predicted NMR told apart wrongly: a pseudo-asymmetric center on either side of a
// double bond, and a phosphate diester whose gap came back when the Accurate setting fell back to the conformer trees.
// No chemistry value is checked here: every test hands each CH2 the same made-up gap of 0.1 ppm and asks which carbons
// keep it, so the answer is which hydrogens are alike, never a shift.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { namerGraph, type NamerGraph } from '../src/chem/namer-graph';
import { diastereotopicGaps, predictedGaps } from '../src/chem/nmr/spectrum';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const graphOf = (smiles: string): NamerGraph => { const m = RDKit.get_mol(smiles); try { return namerGraph(m); } finally { m.delete(); } };
/** The CH2 carbons of a structure that keep a gap of 0.1 ppm the networks gave each of them. */
function apart(smiles: string): number[] {
  const g = graphOf(smiles), gap = predictedGaps(g, g.atoms.map((_, atom) => ({ atom, h1gap: 0.1 })), g.atoms.map(() => 2));
  return Object.keys(gap).map(Number);
}

describe('a pseudo-asymmetric center (r or s) on each side of a double bond', () => {
  // r and s keep their labels in a mirror, which is what sets them apart from R and S (Prelog & Helmchen, Angew. Chem.
  // Int. Ed. Engl. 1982, 21, 567), so no symmetry changes an r group over with an s one and the two hydrogens of the
  // =CH2 between them differ (Mislow & Raban, Top. Stereochem. 1967, 1, 1; Eliel & Wilen, Stereochemistry of Organic
  // Compounds, 1994, ch. 8).
  it('leaves the two hydrogens of the =CH2 different, with the centers in rings', () => {
    expect(apart('C=C([C@H]1C[C@H](C)C1)[C@H]1C[C@@H](C)C1')).toContain(0);
  });

  it('leaves them different with the centers in open chains, which also carry R and S labels', () => {
    expect(apart('C=C([C@H]([C@H](C)O)[C@@H](C)O)[C@@H]([C@H](C)O)[C@@H](C)O')).toContain(0);
  });

  it('keeps them alike where both sides are the same centre', () => {
    expect(apart('C=C([C@H]1C[C@H](C)C1)[C@H]1C[C@H](C)C1')).not.toContain(0);
  });

  it('keeps them alike where neither side has a label', () => {
    expect(apart('C=C(C1CC(C)C1)C1CC(C)C1')).not.toContain(0);
  });

  it('keeps them alike where only one side is drawn with its stereochemistry, which says nothing about the other', () => {
    expect(apart('C=C(C1CC(C)C1)[C@H]1C[C@@H](C)C1')).not.toContain(0);
  });

  it('still tells apart the hydrogens of a ring whose two centers carry such labels', () => {
    // cis-1,3-dimethylcyclobutane: one hydrogen of each ring CH2 is on the methyls' side, the other away from them
    expect(apart('C[C@H]1C[C@@H](C)C1')).toEqual([2, 5]);
  });
});

describe('a gap read from one arrangement of the molecule', () => {
  const gapsOf = (smiles: string) => {
    const g = graphOf(smiles);
    const every = Object.fromEntries(g.atoms.map((a, i) => (a.el === 'C' && a.h === 2 ? [i, 0.1] : [])).filter((e) => e.length));
    return Object.keys(diastereotopicGaps(g, every as Record<number, number>)).map(Number);
  };

  it('is dropped for a CH2 whose two hydrogens a symmetry changes over: a phosphate diester', () => {
    expect(gapsOf('CCOP(=O)(O)OCC')).toEqual([]);
    expect(gapsOf('CCOP(=O)([O-])OCC')).toEqual([]);
  });

  it('is kept where the two hydrogens really differ', () => {
    // the phosphorus of a phosphonate diester carries a methyl as well, and no symmetry changes either CH2 over
    expect(gapsOf('CCOP(C)(=O)OCC')).toHaveLength(2);
  });
});

// The hydrogen of a phosphoric, phosphonic, phosphinic, sulfonic or sulfinic acid moves from one of its oxygens to the
// other far faster than a spectrum is measured, so the two are one kind of oxygen in the spectrum and the groups on
// either side of the atom are alike (Eliel & Wilen, Stereochemistry of Organic Compounds, 1994, ch. 8, on groups made
// alike by a fast process).
describe('the =O and the O-H of an acid on the same atom', () => {
  it('are alike, since the hydrogen moves from one to the other far faster than the spectrum is measured', () => {
    expect(apart('CCOP(=O)(O)OCC')).toEqual([]);
    expect(apart('CCOP(=O)([O-])OCC')).toEqual([]);
  });

  it('are alike in the other acids written that way as well', () => {
    expect(apart('CCS(=O)O')).toEqual([]);
    expect(apart('CCOP(=O)(O)O')).toEqual([]);
  });

  it('leaves an ester, whose oxygens carry different groups, as it was', () => {
    expect(apart('CCOP(C)(=O)OCC')).toHaveLength(2);
  });

  it('leaves an acid written with one oxygen and one sulfur as it was, where the change is a tautomerism and not a swap', () => {
    expect(apart('CCOP(=S)(O)OCC')).toHaveLength(2);
  });
});
