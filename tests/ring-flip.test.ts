// A six-membered ring turned into its other chair (coordinators #2960).

import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Molecule, Resources } from 'openchemlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildModel } from '../src/chem/model3d-build';
import { flipped, flipRings } from '../src/chem/ring-flip';

beforeAll(() => { Resources.registerFromNodejs(join(dirname(createRequire(import.meta.url).resolve('openchemlib')), 'resources.json')); });

describe('a ring flipped', () => {
  it('keeps every stereocenter, and does not take one that can not flip alone', { timeout: 60000 }, () => {
    // (no source needed: made-up patterns of groups, each read before and after)
    for (const smiles of ['C[C@H]1CCCC[C@@H]1O', 'C[C@H]1CN(C)C[C@@H](F)[C@@H]1Cl', 'O=C1C[C@@H](C)O[C@H](Cl)C1', 'C[C@@H]1CCC2(CC1)OCCO2', 'C[C@@H]1CCc2cc([C@H](C)O)ccc2C1']) {
      const m = Molecule.fromSmiles(smiles), { conformers, atoms, bonds } = buildModel(m.toMolfile(), 1, 1)!;
      const solid = new Molecule(atoms.length, bonds.length), xyz = conformers[0].xyz;
      atoms.forEach((a, i) => { solid.addAtom(a.z); solid.setAtomX(i, xyz[3 * i]); solid.setAtomY(i, -xyz[3 * i + 1]); solid.setAtomZ(i, -xyz[3 * i + 2]); });
      for (const b of bonds) solid.setBondType(solid.addBond(b.a, b.b), b.order === 2 ? Molecule.cBondTypeDouble : Molecule.cBondTypeSingle);
      const hands = (x: Molecule) => { const c = x.getCompactCopy(); c.ensureHelperArrays(Molecule.cHelperNeighbours); return centers(c); };
      const rings = flipRings(solid);
      expect(rings.length, smiles).toBe(1);
      expect(hands(flipped(solid, rings[0])!), smiles).toEqual(hands(solid));
    }
    for (const smiles of ['C1CCC2CCCCC2C1', 'C1CC2CCC1C2', 'c1ccccc1', 'C1CC2CC2C1', 'C1CC2CCC12', 'C1CCC2OC2C1']) expect(flipRings(Molecule.fromSmiles(smiles)), smiles).toEqual([]);
    // (benzoquinone is flat: its mirror image is itself)
    const flat = Molecule.fromSmiles('O=C1C=CC(=O)C=C1');
    expect(flipped(flat, flipRings(flat)[0])).toBeNull();
  });
  it('leaves a ring that a metal is bonded to twice', () => {
    // (no source needed: the ring of trans-1,2-diaminocyclohexane, alone and with a metal on both nitrogens)
    const m = Molecule.fromSmiles('N[C@@H]1CCCC[C@H]1N');
    expect(flipRings(m).length).toBe(1);
    const metal = m.addAtom(12);
    for (let i = 0; i < metal; i++) if (m.getAtomicNo(i) === 7) m.setBondType(m.addBond(i, metal), Molecule.cBondTypeMetalLigand);
    expect(flipRings(m)).toEqual([]);
  });
});

/** The sense of the first three neighbors round each atom of four, seen from the fourth: the sign of their volume. */
function centers(m: Molecule): number[] {
  const out: number[] = [];
  for (let i = 0; i < m.getAllAtoms(); i++) {
    if (m.getAllConnAtoms(i) !== 4) continue;
    const [a, b, c] = [0, 1, 2].map((k) => { const n = m.getConnAtom(i, k); return [m.getAtomX(n) - m.getAtomX(i), m.getAtomY(n) - m.getAtomY(i), m.getAtomZ(n) - m.getAtomZ(i)]; });
    out.push(Math.sign(a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])));
  }
  return out;
}
