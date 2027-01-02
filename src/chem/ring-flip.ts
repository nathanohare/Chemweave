// The other chair of a six-membered ring: OpenChemLib's conformer generator takes a ring's shape from its
// library with the groups on it where they are best, so a methylcyclohexane comes only with its methyl equatorial.

import { Molecule } from 'openchemlib';
import { sub3, type V3 } from './crystal';
import { cross3 } from './perspective';

/** A group on a ring: its atoms, and the ring atoms it is on by place in the ring (one, or both ends of a flat bond another ring shares). */
interface Side { atoms: number[]; on: number[] }
/** A six-membered ring that can flip by itself, and all that is on it. */
interface FlipRing { ring: number[]; sides: Side[] }

/**
 * The six-membered rings of a molecule that can flip alone: not an aromatic one, nor one bridged or fused to another ring, except at a double or aromatic
 * bond (a tetralin's half-chair flips and leaves its benzene as it is).
 */
export function flipRings(mol: Molecule): FlipRing[] {
  mol.ensureHelperArrays(Molecule.cHelperRings);
  const set = mol.getRingSet(), out: FlipRing[] = [];
  for (let r = 0; r < set.getSize(); r++) {
    const ring = [...set.getRingAtoms(r)];
    if (ring.length !== 6 || set.isAromatic(r)) continue;
    const place = new Map(ring.map((a, i) => [a, i])), seen = new Set(ring), sides: Side[] = [];
    // (a metal's dative bonds too: a chelate ring's bonds hold it)
    const beside = (a: number) => Array.from({ length: mol.getAllConnAtomsPlusMetalBonds(a) }, (_, j) => mol.getConnAtom(a, j));
    // (a bond across the ring makes two smaller rings of it: a bicyclo[3.1.0]hexane's six outer atoms are no ring that flips)
    let alone = ring.every((a, i) => beside(a).every((b) => { const k = place.get(b); return k === undefined || (k - i + 6) % 6 === 1 || (k - i + 6) % 6 === 5; }));
    for (const first of alone ? ring.flatMap(beside) : []) {
      if (seen.has(first)) continue;
      const atoms = [first], on = new Set<number>();
      seen.add(first);
      for (let k = 0; k < atoms.length; k++) { // bounded: each atom is added once
        for (const b of beside(atoms[k])) {
          const at = place.get(b);
          if (at !== undefined) on.add(at); else if (!seen.has(b)) { seen.add(b); atoms.push(b); }
        }
      }
      const [i, j] = [...on], bond = on.size === 2 ? mol.getBond(ring[i], ring[j]) : -1;
      if (on.size > 1 && (bond < 0 || !(mol.isAromaticBond(bond) || mol.getBondOrder(bond) === 2))) alone = false;
      sides.push({ atoms, on: [...on] });
    }
    if (alone) out.push({ ring, sides });
  }
  return out;
}

const unit = (a: V3): V3 | null => { const n = Math.hypot(...a); return n > 1e-3 ? [a[0] / n, a[1] / n, a[2] / n] : null; };
/** A point's mirror image in the plane through `o` across `n`. */
const mirror = (p: V3, o: V3, n: V3): V3 => { const d = 2 * sub3(p, o).reduce((t, v, k) => t + v * n[k], 0); return [p[0] - d * n[0], p[1] - d * n[1], p[2] - d * n[2]]; };

/** A ring whose atoms all lie this near its mean plane (Å) is flat, as a quinone or a pyridone: its mirror image is itself. A chair's lie 0.25 Å off it. */
const FLAT = 0.1;

/**
 * The molecule with a ring flipped: the ring's mirror image in its mean plane, and the groups on each ring atom first mirrored in the plane of that atom
 * and its two ring neighbors (one on both ends of a flat bond, in the plane of that bond and the ring atoms beside it). The two mirrors make a turn, so every
 * stereocenter stays as it is, and what was axial is equatorial. Null for a flat ring.
 */
export function flipped(mol: Molecule, { ring, sides }: FlipRing): Molecule | null {
  const at = (a: number): V3 => [mol.getAtomX(a), mol.getAtomY(a), mol.getAtomZ(a)], points = ring.map(at);
  const middle = points.reduce<V3>((s, p) => [s[0] + p[0] / 6, s[1] + p[1] / 6, s[2] + p[2] / 6], [0, 0, 0]);
  // (the mean plane's normal: the ring's area as a vector)
  const normal = unit(points.reduce<V3>((s, p, i) => { const c = cross3(sub3(p, middle), sub3(points[(i + 1) % 6], middle)); return [s[0] + c[0], s[1] + c[1], s[2] + c[2]]; }, [0, 0, 0]));
  if (!normal || points.every((p) => Math.abs(sub3(p, middle).reduce((t, v, k) => t + v * normal[k], 0)) < FLAT)) return null;
  const out = mol.getCompactCopy();
  const put = (a: number, p: V3) => { out.setAtomX(a, p[0]); out.setAtomY(a, p[1]); out.setAtomZ(a, p[2]); };
  ring.forEach((a, i) => put(a, mirror(points[i], middle, normal)));
  for (const { atoms, on } of sides) {
    // the group's own plane: of the ring atoms before, at and after it
    const i = on.length > 1 && (on[1] + 1) % 6 === on[0] ? on[1] : on[0], j = on.length > 1 ? (i + 1) % 6 : i;
    const local = unit(cross3(sub3(points[(i + 5) % 6], points[i]), sub3(points[(j + 1) % 6], points[i])));
    if (!local) return null;
    for (const a of atoms) put(a, mirror(mirror(at(a), points[i], local), middle, normal));
  }
  return out;
}
