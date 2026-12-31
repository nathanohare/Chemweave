// The other chair of a six-membered ring: OpenChemLib's conformer generator takes a ring's shape from its
// library with the groups on it where they are best, so a methylcyclohexane comes only with its methyl equatorial.

import { Molecule } from 'openchemlib';

/** A six-membered ring that can flip by itself, and the atoms that go with each of its atoms, itself among them. */
interface FlipRing { ring: number[]; sides: number[][] }

/** The six-membered rings of a molecule, not flat aromatic ones nor one fused or bridged to another ring (which can't flip alone). */
export function flipRings(mol: Molecule): FlipRing[] {
  mol.ensureHelperArrays(Molecule.cHelperRings);
  const set = mol.getRingSet(), out: FlipRing[] = [];
  for (let r = 0; r < set.getSize(); r++) {
    const ring = [...set.getRingAtoms(r)];
    if (ring.length !== 6 || set.isAromatic(r)) continue;
    const owner = new Map(ring.map((a, i) => [a, i])), sides = ring.map((a) => [a]);
    let alone = true;
    for (let i = 0; i < 6 && alone; i++) {
      for (let k = 0; k < sides[i].length && alone; k++) { // bounded: each atom is added once
        const a = sides[i][k];
        for (let j = 0; j < mol.getAllConnAtoms(a); j++) {
          const b = mol.getConnAtom(a, j), at = owner.get(b);
          if (at === undefined) { owner.set(b, i); sides[i].push(b); } else if (at !== i && !(k === 0 && ring.includes(b))) alone = false;
        }
      }
    }
    if (alone) out.push({ ring, sides });
  }
  return out;
}

type Vec = [number, number, number];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec): Vec | null => { const n = Math.hypot(...a); return n > 1e-3 ? [a[0] / n, a[1] / n, a[2] / n] : null; };
/** A point's mirror image in the plane through `o` across `n`. */
const mirror = (p: Vec, o: Vec, n: Vec): Vec => { const d = 2 * dot(sub(p, o), n); return [p[0] - d * n[0], p[1] - d * n[1], p[2] - d * n[2]]; };

/**
 * The molecule with a ring flipped: the ring's mirror image in its mean plane, and the groups on each ring atom first mirrored in the plane of that atom
 * and its two ring neighbors. The two mirrors make a turn, so every stereocenter stays as it is, and what was axial is
 * equatorial. Null where the ring's atoms give no plane.
 */
export function flipped(mol: Molecule, { ring, sides }: FlipRing): Molecule | null {
  const at = (a: number): Vec => [mol.getAtomX(a), mol.getAtomY(a), mol.getAtomZ(a)], points = ring.map(at);
  const middle = points.reduce<Vec>((s, p) => [s[0] + p[0] / 6, s[1] + p[1] / 6, s[2] + p[2] / 6], [0, 0, 0]);
  // (the mean plane's normal: the ring's area as a vector)
  const normal = unit(points.reduce<Vec>((s, p, i) => { const c = cross(sub(p, middle), sub(points[(i + 1) % 6], middle)); return [s[0] + c[0], s[1] + c[1], s[2] + c[2]]; }, [0, 0, 0]));
  if (!normal) return null;
  const out = mol.getCompactCopy();
  for (let i = 0; i < 6; i++) {
    const local = unit(cross(sub(points[(i + 5) % 6], points[i]), sub(points[(i + 1) % 6], points[i])));
    if (!local) return null;
    for (const a of sides[i]) {
      const p = mirror(mirror(at(a), points[i], local), middle, normal);
      out.setAtomX(a, p[0]); out.setAtomY(a, p[1]); out.setAtomZ(a, p[2]);
    }
  }
  return out;
}
