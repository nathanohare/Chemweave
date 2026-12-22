// 3-D models of rings drawn with a circle and of labels with aromatic rings.

import { beforeAll, describe, expect, it } from 'vitest';
import { Molecule, Resources } from 'openchemlib';
import { circleRing } from '../src/chem/aromatic';
import { buildModel, searchModel, type Model3d } from '../src/chem/model3d-build';
import { withDoubleBonds } from '../src/chem/model3d-rings';
import { toMolfile } from '../src/chem/molfile';
import { buildPose } from '../src/chem/pose3d';
import { moleculeAt } from '../src/chem/torsion-scan';
import { Doc } from '../src/model';

beforeAll(() => { Resources.registerFromNodejs(); });

/** A regular ring of these elements, its bonds circled or alternating, and what `more` adds. */
function ringMolfile(els: number[], more?: (d: Doc, ids: number[]) => void, circled = true): string {
  const d = new Doc();
  const ids: number[] = [];
  d.edit('draw', () => {
    els.forEach((z, i) => ids.push(d.addAtom(28.8 * Math.cos(i * 2 * Math.PI / els.length), 28.8 * Math.sin(i * 2 * Math.PI / els.length), z).id));
    ids.forEach((a, i) => d.addBond(a, ids[(i + 1) % ids.length], circled ? 1 : 1 + (i % 2)));
    if (circled) circleRing(d, ids);
    more?.(d, ids);
  });
  return toMolfile(d, d.atoms.keys()).molblock;
}
/** An atom with labels on it. */
function labelled(z: number, labels: string[]): string {
  const d = new Doc();
  d.edit('draw', () => {
    const c = d.addAtom(0, 0, z).id;
    labels.forEach((label, i) => d.addBond(c, d.addAtom(28.8 * Math.cos(i * 2.1), 28.8 * Math.sin(i * 2.1), 6, { label }).id));
  });
  return toMolfile(d, d.atoms.keys()).molblock;
}
const count = (m: Model3d | null, z: number) => m!.atoms.filter((a) => a.z === z).length;
const C6 = [6, 6, 6, 6, 6, 6];
const built = (molblock: string) => buildModel(molblock, 1, 1);

describe('a 3-D model of circled rings and Ph labels', () => {
  // Formulas: PubChem, benzene C6H6 (CID 241), pyridine C5H5N (CID 1049), furan C4H4O (CID 8029)
  it('has the hydrogens of the aromatic ring', () => {
    expect(count(built(ringMolfile(C6)), 1)).toBe(6);
    expect(count(built(ringMolfile([7, 6, 6, 6, 6, 6])), 1)).toBe(5);
    expect(count(built(ringMolfile([8, 6, 6, 6, 6])), 1)).toBe(4);
  });
  // PubChem: toluene C7H8 (CID 1140), diphenylmethane C13H12 (CID 7580), anisole C7H8O (CID 7519), triphenylphosphine C18H15P (CID 11776)
  it('has them in the rings of labels', () => {
    for (const [mol, c, h] of [[labelled(6, ['Ph']), 7, 8], [labelled(6, ['Ph', 'Ph']), 13, 12], [labelled(6, ['OPh']), 7, 8], [labelled(15, ['Ph', 'Ph', 'Ph']), 18, 15]] as const) {
      const m = built(mol);
      expect([count(m, 6), count(m, 1)]).toEqual([c, h]);
    }
  });
  it('is flat, with bonds as long as those of the ring drawn with double bonds', () => {
    const shape = (m: Model3d) => {
      const at = (i: number) => m.conformers[0].xyz.slice(3 * i, 3 * i + 3);
      return m.bonds.filter((b) => m.atoms[b.a].z === 6 && m.atoms[b.b].z === 6).map((b) => Math.hypot(...at(b.a).map((x, k) => x - at(b.b)[k])));
    };
    const lengths = shape(built(ringMolfile(C6))!);
    expect(lengths).toHaveLength(6);
    // (Stoicheff, Can. J. Phys. 1954, 32, 339: C–C 1.397 Å in benzene)
    for (const l of lengths) expect(Math.abs(l - 1.397)).toBeLessThan(0.02);
    expect(Math.max(...shape(built(ringMolfile(C6, undefined, false))!)) - Math.max(...lengths)).toBeCloseTo(0, 2);
  });
  it('keeps the hand of a stereocenter beside the ring', () => {
    const chiral = (circled: boolean) => ringMolfile(C6, (d, ids) => {
      const c = d.addAtom(57.6, 0, 6).id;
      d.addBond(ids[0], c);
      d.addBond(c, d.addAtom(72, 25, 6).id);
      d.addBond(c, d.addAtom(72, -25, 8).id, 1, 'wedge');
    }, circled);
    /** Which way round the ring carbon, methyl and oxygen stand about the stereocenter. */
    const hand = (m: Model3d) => {
      const v = (i: number) => [0, 1, 2].map((k) => m.conformers[0].xyz[3 * i + k] - m.conformers[0].xyz[18 + k]);
      const [a, b, c] = [v(0), v(7), v(8)];
      return Math.sign(a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]));
    };
    expect(hand(built(chiral(true))!)).toBe(hand(built(chiral(false))!));
  });
  it('is the same in a conformer search, a torsion scan and the drawn pose', () => {
    const mol = labelled(6, ['Ph']);
    const m = searchModel(mol, { starts: 4, rmsd: 0.5, window: 10 })!;
    expect(count(m, 1)).toBe(8);
    expect(moleculeAt(mol, m.conformers[0].xyz)?.getAllAtoms()).toBe(15);
    const cues = { xy: C6.map((_, i): [number, number] => [28.8 * Math.cos(i * Math.PI / 3), 28.8 * Math.sin(i * Math.PI / 3)]), wedges: [], near: [[0, 1]] as [number, number][], far: [] };
    expect(buildPose(ringMolfile(C6), cues, 28.8)).toEqual(buildPose(ringMolfile(C6, undefined, false), cues, 28.8));
  });
  it('finds the double bonds of large fused rings', () => {
    // (coronene and hexa-peri-hexabenzocoronene; no source needed: the formula is compared with the one before the bonds were changed)
    for (const smiles of ['c1cc2ccc3ccc4ccc5ccc6ccc1c1c2c3c4c5c61', 'c1cc2c3cccc4c3c3c5c2c(c1)c1cccc2c1c5c1c5c2cccc5c2cccc5c2c1c3c1c4cccc51']) {
      const mol = Molecule.fromSmiles(smiles);
      const h = mol.getMolecularFormula().formula;
      mol.ensureHelperArrays(Molecule.cHelperRings);
      for (let b = 0; b < mol.getAllBonds(); b++) if (mol.isAromaticBond(b)) mol.setBondType(b, Molecule.cBondTypeDelocalized);
      expect(mol.getMolecularFormula().formula).not.toBe(h);
      expect(withDoubleBonds(mol).getMolecularFormula().formula).toBe(h);
    }
  });
  it('is refused where the ring has no pattern of double bonds', () => {
    // (a radical cation drawn on one atom: C–H with + and an unpaired electron leaves five carbons to pair)
    const lone = ringMolfile(C6).replace(/^( +1 +2) +4/m, '$1  1').replace(/^( +6 +1) +4/m, '$1  1');
    expect(() => built(lone)).toThrow(/double bonds/);
  });
});
