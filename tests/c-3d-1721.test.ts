// 3-D models of rings drawn with a circle and of labels with aromatic rings.

import { beforeAll, describe, expect, it } from 'vitest';
import { Molecule, Resources } from 'openchemlib';
import { circleRing } from '../src/chem/aromatic';
import { buildModel, searchModel, type Model3d } from '../src/chem/model3d-build';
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
    const mol = labelled(6, ['Ph']); // toluene, C7H8 (PubChem CID 1140)
    const m = searchModel(mol, { starts: 4, rmsd: 0.5, window: 10 })!;
    expect(count(m, 1)).toBe(8);
    expect(moleculeAt(mol, m.conformers[0].xyz)?.getAllAtoms()).toBe(15);
    const cues = { xy: C6.map((_, i): [number, number] => [28.8 * Math.cos(i * Math.PI / 3), 28.8 * Math.sin(i * Math.PI / 3)]), wedges: [], near: [[0, 1]] as [number, number][], far: [] };
    expect(buildPose(ringMolfile(C6), cues, 28.8)).toEqual(buildPose(ringMolfile(C6, undefined, false), cues, 28.8));
  });
  it('is right on a metal', () => {
    // a ring with ZnCl, or Cr bonded to each carbon, and nothing more: C4H4N as in pyrrole less its H (PubChem CID 8027, C4H5N),
    // and C6H6 as in benzene (CID 241), whose hydrogens stay in (benzene)chromium complexes (Fischer and Hafner, Z. Naturforsch. B 1955, 10, 665)
    const zinc = built(ringMolfile([7, 6, 6, 6, 6], (d, ids) => { const zn = d.addAtom(60, 0, 30).id; d.addBond(ids[0], zn); d.addBond(zn, d.addAtom(88, 0, 17).id); }));
    expect(count(zinc, 1)).toBe(4);
    const chromium = built(ringMolfile(C6, (d, ids) => { const cr = d.addAtom(3, 2, 24).id; for (const a of ids) d.addBond(a, cr); }));
    expect(count(chromium, 1)).toBe(6);
    // lead(II) on benzene, its valence stated by the file: no hydrogens of its own (no source needed: it is drawn with none)
    const lead = built(ringMolfile(C6, (d, ids) => { const pb = d.addAtom(3, 2, 82).id; for (const a of ids.slice(0, 4)) d.addBond(a, pb); }));
    expect(count(lead, 1)).toBe(6);
    // o-phenylene: two carbons with their own bonds to the metal have no hydrogen (C6H4, IUPAC Recommendations 2013, P-29.3.3)
    const phenylene = built(ringMolfile(C6, (d, ids) => { const zr = d.addAtom(50, 28, 40).id; d.addBond(ids[0], zr); d.addBond(ids[1], zr); }));
    expect(count(phenylene, 1)).toBe(4);
  });
  it('is right for a boron anion in the ring', () => {
    // 1-H-boratabenzene, C5H6B− (Ashe and Shu, J. Am. Chem. Soc. 1971, 93, 1804, for the phenyl compound)
    const m = built(ringMolfile([5, 6, 6, 6, 6, 6], (d, ids) => d.updateAtom(ids[0], { label: 'BH', charge: -1 })));
    expect([count(m, 6), count(m, 1)]).toEqual([5, 6]);
  });
  it('is right for rings with Si, As, B and an N whose hydrogen the file leaves out', async () => {
    const { withDoubleBonds } = await import('../src/chem/model3d-rings');
    const hydrogens = (els: number[]) => {
      const m = new Molecule(16, 16);
      els.forEach((z) => m.addAtom(z));
      els.forEach((_, i) => m.setBondType(m.addBond(i, (i + 1) % els.length), Molecule.cBondTypeDelocalized));
      withDoubleBonds(m);
      return els.reduce((n, _, i) => n + m.getImplicitHydrogens(i), 0);
    };
    // PubChem: pyrrole C4H5N (CID 8027), imidazole C3H4N2 (CID 795), pyrazine C4H4N2 (CID 9261), borazine B3H6N3 (CID 138768);
    // silabenzene C5H6Si (Maier, Angew. Chem. Int. Ed. 1980, 19, 52), arsabenzene C5H5As (Ashe, J. Am. Chem. Soc. 1971, 93, 3293)
    expect([[7, 6, 6, 6, 6], [7, 6, 7, 6, 6], [7, 6, 6, 7, 6, 6], [5, 7, 5, 7, 5, 7], [14, 6, 6, 6, 6, 6], [33, 6, 6, 6, 6, 6]].map(hydrogens)).toEqual([5, 4, 4, 6, 6, 5]);
  });
  it('finds the double bonds of a large cage, however its atoms are numbered', async () => {
    const { withDoubleBonds } = await import('../src/chem/model3d-rings');
    // buckminsterfullerene, all carbon (Kroto et al., Nature 1985, 318, 162): its 60 atoms as rings of 5, 15, 20, 15 and 5
    const bonds: [number, number][] = [];
    const cycle = (from: number, n: number) => { for (let i = 0; i < n; i++) bonds.push([from + i, from + (i + 1) % n]); };
    cycle(0, 5); cycle(5, 15); cycle(20, 20); cycle(40, 15); cycle(55, 5);
    for (let i = 0; i < 5; i++) {
      bonds.push([i, 5 + 3 * i], [5 + 3 * i + 1, 20 + 4 * i], [5 + 3 * i + 2, 20 + 4 * i + 3]);
      bonds.push([20 + 4 * i + 1, 40 + 3 * i], [20 + 4 * i + 2, 40 + 3 * i + 1], [40 + 3 * i + 2, 55 + i]);
    }
    for (let turn = 1; turn < 60; turn += 6) {
      if (turn % 5 === 0) continue;
      const m = new Molecule(64, 96);
      for (let i = 0; i < 60; i++) m.addAtom(6);
      for (const [a, b] of bonds) m.setBondType(m.addBond(a * turn % 60, b * turn % 60), Molecule.cBondTypeDelocalized);
      expect(withDoubleBonds(m).getMolecularFormula().formula).toBe('C60');
    }
  });
  it('is refused where the ring has no pattern of double bonds', () => {
    // (a six-membered ring with one CH2 in it: five carbons to pair)
    const odd = ringMolfile(C6).replace(/^( +1 +2) +4/m, '$1  1').replace(/^( +6 +1) +4/m, '$1  1');
    expect(() => built(odd)).toThrow(/double bonds/);
  });
});
