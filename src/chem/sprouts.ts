// What the number and letter keys grow on an atom or a bond, as ChemDraw does it (checked in
// ChemDraw 25: what each key adds on an end atom, a middle atom and a branch point, and which
// atom the highlight moves to afterwards).

import { outsideValence, type Doc, type Atom, type BondDisplay } from '../model';
import { Vec, add, sub, mul, norm, dist, angleOf, fromAngle, DEG } from '../geom';
import { sproutDir, sproutPair, sprout, bondTo, bondLength, ringOnAtom, ringDir, placeRing } from './chemgeom';
import { templateById, fusePlacements, crowdingOf, placeTemplate } from './templates';
import { fusions3d } from './fuse3d';
import { drawnAsSingle } from './aromatic';
import { elementNumber, hasImplicitH, implicitHydrogens } from './elements';
import { labelHydrogens, labelWithoutCharge } from './hydrogen-count';

export type SproutKind =
  | 'bond' | 'ring-bond' | 'carbonyl' | 'phenyl' | 'wedge' | 'hash-wedge' | 'cyclohexyl' | 'cyclopentyl'
  | 'cyclobutyl' | 'cyclopropyl' | 'methylidene' | 'dimethyl' | 'tbu' | 'alkyne' | 'sulfonyl';

export const SPROUT_KINDS: readonly SproutKind[] = [
  'bond', 'ring-bond', 'carbonyl', 'phenyl', 'wedge', 'hash-wedge', 'cyclohexyl', 'cyclopentyl',
  'cyclobutyl', 'cyclopropyl', 'methylidene', 'dimethyl', 'tbu', 'alkyne', 'sulfonyl',
];

/**
 * The smallest number from 1 up that no other atom of the same structure uses, for a new atom
 * number or attachment point number.
 */
export function nextNumber(doc: Doc, id: number, numberOf: (a: Atom) => string | number | undefined): number {
  const used = new Set<number>();
  for (const aid of doc.fragmentOf(id)) {
    if (aid === id) continue;
    const a = doc.atoms.get(aid);
    const n = a ? Number(numberOf(a)) : NaN;
    if (Number.isInteger(n)) used.add(n);
  }
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/** An atom in a six-membered ring with a double or aromatic bond (a benzene-type carbon). */
export function isAromaticAtom(doc: Doc, id: number): boolean {
  for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    // (a ring closed by a hydrogen, dative or ionic bond is no ring of bonds: salicylaldehyde's C=O)
    if ((b.order === 2 || b.order === 1.5) && !outsideValence(b) && doc.ringThroughBond(bid, 6, (e) => !outsideValence(e))?.length === 6
      // (a 1½ bond that can only be single, every other bond of an old file's cyclohexane, is no aromatic one)
      && !(b.order === 1.5 && drawnAsSingle(doc, [bid]).has(bid))) return true;
  }
  return false;
}

/**
 * Whether an atom has room to be shared by a ring put on it: two hydrogens or more (`need`) to give for the ring's two bonds,
 * as its element, charge and bonds have it (an ether's or a hydroxyl's O and an imine's N have not, an amino group's N
 * has; one labeled OH or CH as well). One whose hydrogens aren't known takes a ring: a metal, and a label of more than its
 * element that has no more than two bonds.
 */
export function roomForRing(doc: Doc, id: number, need = 2): boolean {
  const a = doc.atoms.get(id)!;
  if (doc.degree(id) >= 3) return false;
  if (!hasImplicitH(a.z)) return true;
  // (a 1½ bond that can only be single, every other bond of an old file's cyclohexane, counts as one)
  const half = (doc.adj.get(id) ?? []).filter((b) => doc.bonds.get(b)!.order === 1.5);
  // (the whole ring system is told of: only this atom's own are counted)
  const single = half.length ? drawnAsSingle(doc, half) : null, over = 0.5 * half.filter((b) => single!.has(b)).length;
  const sum = doc.valenceSum(id) - over;
  if (a.group || (a.label && elementNumber(a.label) !== a.z && labelHydrogens(labelWithoutCharge(a.label, a.z), a.z) === null)) return sum <= 2;
  return implicitHydrogens(a.z, sum, a.charge) >= need;
}

/**
 * The direction for 0 ("ring mode"): on an end atom, the other of the two 120° directions from
 * the one 1 uses (so 1 zig-zags and 0 curls back, as for a ring); elsewhere the same widest gap.
 */
export function ringModeDir(doc: Doc, id: number): Vec {
  const a = doc.atoms.get(id)!;
  const nb = doc.neighbors(id);
  const zig = sproutDir(doc, id);
  if (nb.length !== 1) return zig;
  const back = angleOf(sub(nb[0], a));
  const c1 = fromAngle(back + 120 * DEG), c2 = fromAngle(back - 120 * DEG);
  return dist(c1, zig) < dist(c2, zig) ? c2 : c1;
}

/**
 * Grow a group from an atom (call inside an edit). Returns the atom the highlight moves to: the
 * new end of a bond, the =CH2 of 8 (so 1 or 0 next gives E or Z), the new methyl of 4, the far
 * side of a new ring.
 */
export function sproutGroup(doc: Doc, id: number, kind: SproutKind, ok?: (atomId: number) => boolean): number | null {
  const a = doc.atoms.get(id);
  if (!a) return null;
  const deg = doc.degree(id);
  const aromatic = isAromaticAtom(doc, id);
  const busy = deg >= 3 || aromatic;
  // (a =CH–, an O and an =N– have no room for two more groups either)
  const full = busy || !roomForRing(doc, id);
  // (nor, for the keys that put a double bond or two bonds on an atom, a C, N or O without the hydrogens for them; an S or P takes more)
  const short = (need: number) => (a.z === 6 || a.z === 7 || a.z === 8) && !roomForRing(doc, id, need);
  const L = bondLength(doc, a);
  // (what Lock Structures holds is never joined by a new atom: ok)
  const bond = (from: Atom, p: Vec, order = 1, display: BondDisplay = 'solid', z = 6): Atom => bondTo(doc, from, p, order, display, z, false, ok);
  const grow = (atomId: number, order = 1, display: BondDisplay = 'solid', z = 6): Atom => sprout(doc, atomId, order, display, z, undefined, ok);
  const far = (ids: number[]) => ids[Math.floor(ids.length / 2)];
  switch (kind) {
    case 'bond': return grow(id).id;
    case 'ring-bond': {
      // on an atom that already has two bonds, 0 reaches across a hexagon (√3 bond lengths)
      const len = deg >= 2 ? Math.sqrt(3) * L : L;
      return bond(a, add(a, mul(ringModeDir(doc, id), len))).id;
    }
    case 'carbonyl': {
      if (deg === 2 && !aromatic && !short(2)) { grow(id, 2, 'solid', 8); return id; }
      // an end atom becomes the C=O and the chain carries on past it (so 2 then o makes an ester
      // or acid); on a ring or branch point a new C=O is grown first
      const c = busy || short(deg === 1 ? 3 : 2) ? grow(id) : a;
      if (doc.degree(c.id) === 1) {
        // the chain carries on zig-zag and the O takes the other side
        const next = bond(c, add(c, mul(sproutDir(doc, c.id), L)));
        bond(c, add(c, mul(sproutDir(doc, c.id), L)), 2, 'solid', 8);
        return next.id;
      }
      const [d1, d2] = sproutPair(doc, c.id);
      bond(c, add(c, mul(d1, L)), 2, 'solid', 8);
      return bond(c, add(c, mul(d2, L))).id;
    }
    case 'phenyl': {
      const base = deg >= 2 || full ? grow(id) : a;
      return far(placeRing(doc, ringOnAtom(base, ringDir(doc, base.id), 6, L), { aromatic: true, existing: [base.id], scale: a.s, ok }));
    }
    case 'wedge':
    case 'hash-wedge': {
      const disp: BondDisplay = kind === 'wedge' ? 'wedge' : 'hashWedge';
      if (aromatic) return grow(grow(id).id, 1, disp).id;
      if (deg === 1 && !short(2)) {
        // an end atom gets a methyl on the zig-zag side and the wedge in the gap left
        const me = grow(id);
        grow(id, 1, disp);
        return me.id;
      }
      return grow(id, 1, disp).id;
    }
    case 'cyclohexyl':
    case 'cyclopentyl':
    case 'cyclobutyl':
    case 'cyclopropyl': {
      const n = kind === 'cyclohexyl' ? 6 : kind === 'cyclopentyl' ? 5 : kind === 'cyclobutyl' ? 4 : 3;
      // on a CH2 in a chain every size is a spiro ring; on an end atom the small rings hang off a bond
      // (a carbon with a double bond and another, or a hydroxyl's O, has no room to be in a ring as well)
      const base = full || n <= 4 && deg !== 2 ? grow(id) : a;
      return far(placeRing(doc, ringOnAtom(base, ringDir(doc, base.id), n, L), { existing: [base.id], scale: a.s, ok }));
    }
    case 'methylidene': {
      const base = busy || short(2) ? grow(id) : a;
      return grow(base.id, 2).id;
    }
    case 'dimethyl': {
      const base = full ? grow(id) : a;
      const [d1, d2] = sproutPair(doc, base.id);
      bond(base, add(base, mul(d1, L)));
      return bond(base, add(base, mul(d2, L))).id;
    }
    case 'tbu': {
      if (deg === 2 && !full) {
        // on a CH2 in a chain: a wedged and a plain methyl (a quaternary stereocentre)
        const [d1, d2] = sproutPair(doc, id);
        bond(a, add(a, mul(d1, L)), 1, 'wedge');
        return bond(a, add(a, mul(d2, L))).id;
      }
      const c = grow(id);
      const dir = norm(sub(c, a));
      for (const ang of [0, 90, -90]) bond(c, add(c, mul(fromAngle(angleOf(dir) + ang * DEG), L)));
      return c.id;
    }
    case 'alkyne': {
      const c1 = grow(id);
      return bond(c1, add(c1, mul(norm(sub(c1, a)), L)), 3).id;
    }
    case 'sulfonyl': {
      // An end atom becomes S with a methyl beyond it (R–SO2–Me); a middle atom becomes SO2
      // in place; on a ring or branch point a new SO2Me is grown.
      let s: Atom = a;
      let next = id;
      if (busy || deg === 0) {
        s = grow(id, 1, 'solid', 16);
        next = grow(s.id).id;
      } else {
        doc.updateAtom(id, { z: 16, label: null, fileLabel: false, charge: 0, isotope: a.z === 16 ? a.isotope : 0, attach: undefined, attachNum: undefined });
        if (deg === 1) next = grow(id).id;
      }
      const [d1, d2] = sproutPair(doc, s.id);
      bond(s, add(s, mul(d1, L)), 2, 'solid', 8);
      bond(s, add(s, mul(d2, L)), 2, 'solid', 8);
      return next;
    }
  }
}

/**
 * Fuse a chair cyclohexane onto a bond: `second` picks the other chair (ChemDraw's 9 and 0).
 * On a bond of a ring drawn as a chair, 9 fuses it trans and 0 cis; elsewhere the chair goes on
 * whichever way round is least crowded. Call inside an edit.
 */
export function fuseChair(doc: Doc, bondId: number, second: boolean, ok?: (atomId: number) => boolean): number[] | null {
  const t = templateById('chair');
  const b = doc.bonds.get(bondId);
  if (!t?.fuse || !b) return null;
  // on a ring drawn as a chair (or other conformer): the best fusion in 3-D (trans), or the next (cis)
  const in3d = fusions3d(doc, t, bondId);
  if (in3d?.length) {
    const f = in3d[second && in3d.length > 1 ? 1 : 0];
    return placeTemplate(doc, t, { origin: { x: 0, y: 0 }, scale: f.len, angle: 0, mirror: false, pts: f.pts }, { existing: f.existing, move: f.move, depth: f.depth, atomDepth: f.atomDepth, scale: b.s, noMerge: true, ok });
  }
  const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
  const ends = [[b.a1, b.a2], [b.a2, b.a1]];
  let best: { pl: ReturnType<typeof fusePlacements>[number]; ends: number[]; crowd: number } | null = null;
  fusePlacements(t, p, q).forEach((pl, i) => {
    if (pl.mirror !== second) return;
    const e = ends[i % 2];
    const crowd = crowdingOf(doc, t, pl, new Set(e), ok);
    if (!best || crowd < best.crowd - 1e-9) best = { pl, ends: e, crowd };
  });
  if (!best) return null;
  const { pl, ends: e } = best;
  return placeTemplate(doc, t, pl, { existing: new Map([[t.fuse[0], e[0]], [t.fuse[1], e[1]]]), scale: b.s, ok });
}
