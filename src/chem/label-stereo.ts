// The stereo of a group kept as a label (MiniAtom.chiral and dbl, from an abbreviation's SMILES) in a
// molfile: a wedge or hash on a bond of each centre, and the layout of each double bond turned to its
// E or Z; and the same read back, to tell whether a file's group is the label's own stereoisomer.
// Places have y upwards, as a molfile's have.

import type { MiniAtom, MiniGraph, StereoRef } from './labels';

interface Place { x: number; y: number }
interface FlatBond { a: number; b: number; order: number; stereo: number }

/** A label's atoms in a molfile: `base + k` is the atom `k` of its graph `g`. */
export interface LabelAtoms { base: number; g: MiniGraph }

/** Does a label's graph have any stereo marks? */
export const hasStereoMarks = (g: MiniGraph): boolean => g.atoms.some((a) => a.chiral || a.dbl?.length);

/** Within this of a straight line (sine of the angle), a side or a half turn can't be told. */
const FLAT = 0.05;

/** Which side of the line from p to q the point r is on: +1 left, −1 right, 0 too near it to tell. */
function sideOfLine(p: Place, q: Place, r: Place): number {
  const ax = q.x - p.x, ay = q.y - p.y, bx = r.x - p.x, by = r.y - p.y;
  const s = (ax * by - ay * bx) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
  return Math.abs(s) < FLAT ? 0 : Math.sign(s);
}

/** Whether a file's double bond between atoms `a` and `b` is laid out cis or trans: written plain (3 is "either"), with an atom to one side at each end. */
export function laidOutDouble(atoms: readonly Place[], bonds: readonly FlatBond[], a: number, b: number): boolean {
  const bond = bonds.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  if (!bond || bond.order !== 2 || bond.stereo === 3) return false;
  const beside = (end: number, far: number) => bonds.some((x) => { const o = x.a === end ? x.b : x.b === end ? x.a : far; return o !== far && !!sideOfLine(atoms[a], atoms[b], atoms[o]); });
  return beside(a, b) && beside(b, a);
}

/** Do three atoms round `c` run anticlockwise in the order given (+1) or clockwise (−1)? 0 when two lie one over the other. */
function turnOf(c: Place, [p, q, r]: Place[]): number {
  const from = Math.atan2(p.y - c.y, p.x - c.x);
  const ang = (o: Place) => (Math.atan2(o.y - c.y, o.x - c.x) - from + 4 * Math.PI) % (2 * Math.PI);
  const u = ang(q), v = ang(r);
  if (Math.min(u, v, Math.abs(u - v), 2 * Math.PI - Math.max(u, v)) < FLAT) return 0;
  return u < v ? 1 : -1;
}

/**
 * The @ or @@ a centre at `c` has, its neighbours named in `refs` order (null: its hydrogen or lone
 * pair, not drawn), when the bond to `on` is a wedge (`up`) or a hash. Null where the picture can't
 * say: two bonds one over the other, or the middle one of three bonds all within half a turn, which
 * programs read either way (as the molfile writer's H-Dots take one of the outer two).
 */
function markOf(c: Place, refs: (number | null)[], at: (i: number) => Place, on: number, up: boolean): '@' | '@@' | null {
  const rest = refs.filter((r): r is number => r !== null && r !== on);
  const open = refs.includes(null);
  const three = open ? [on, ...rest] : rest;
  if (three.length !== 3 || refs.length !== 4) return null;
  const turn = turnOf(c, three.map(at));
  if (!turn) return null;
  if (open) {
    const angle = (i: number) => { const p = at(i); return Math.atan2(p.y - c.y, p.x - c.x); };
    const round = [...three].sort((p, q) => angle(p) - angle(q));
    for (let i = 0; i < 3; i++) {
      const gap = (angle(round[(i + 1) % 3]) - angle(round[i]) + 2 * Math.PI) % (2 * Math.PI);
      if (gap > Math.PI - FLAT && round[(i + 2) % 3] === on) return null;
    }
  }
  // (seen from the reader, the three run by `turn`; the fourth, the wedge itself or the atom not
  // drawn, is toward the reader or away: from it they run the same way or the other)
  const near = open ? !up : up;
  let ccw = (turn > 0) === near;
  const p = [open ? null : on, ...three].map((r) => refs.indexOf(r));
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (p[i] > p[j]) ccw = !ccw;
  return ccw ? '@' : '@@';
}

/** Each atom's bonded atoms. */
function neighbours(n: number, bonds: readonly { a: number; b: number }[]): number[][] {
  const out = Array.from({ length: n }, () => [] as number[]);
  for (const b of bonds) { out[b.a]?.push(b.b); out[b.b]?.push(b.a); }
  return out;
}

/** The file's atoms a label's marks name: `at` a mark's neighbour of atom `k` of the label, undefined where it isn't there. */
function namedAtoms({ base, g }: LabelAtoms, nbrs: number[][]): (k: number, r: StereoRef) => number | undefined {
  const n = g.atoms.length;
  return (k, r) => {
    const all = nbrs[base + k] ?? [];
    if (r === 'ext') {
      const out = all.filter((i) => i < base || i >= base + n);
      return out.length === 1 ? out[0] : undefined;
    }
    return r === 'H' ? undefined : all.find((i) => i >= base && i < base + n && g.atoms[i - base].sid === r);
  };
}

/** A centre's neighbours in the order its mark names them (null: its hydrogen or lone pair), or null when they aren't the atoms bonded to it. */
function centreRefs(label: LabelAtoms, k: number, chiral: NonNullable<MiniAtom['chiral']>, nbrs: number[][]): (number | null)[] | null {
  const named = namedAtoms(label, nbrs);
  const refs = chiral.ref.map((r) => (r === 'H' ? null : named(k, r)));
  if (refs.includes(undefined)) return null;
  const out = refs as (number | null)[];
  // (a centre with three neighbours and no hydrogen, a sulfoxide's S: its lone pair, last)
  if (out.length === 3 && !out.includes(null)) out.push(null);
  const heavy = out.filter((r) => r !== null);
  return out.length === 4 && new Set(heavy).size === heavy.length && heavy.length === nbrs[label.base + k].length ? out : null;
}

/**
 * The atoms of a label (`base` on, `n` of them) on `from`'s end of the bond to `not`, to turn that end over,
 * or null when they hold the label's joining atom, or go round to `not` (a ring).
 */
function endAtoms(nbrs: number[][], base: number, n: number, from: number, not: number): number[] | null {
  const seen = new Set([from]);
  for (const i of seen) for (const j of nbrs[i]) {
    if (i === from && j === not) continue;
    if (j === not || j < base || j >= base + n) return null;
    seen.add(j);
  }
  return [...seen];
}

/**
 * Put the stereo of labels' groups on a molfile's atoms and bonds, laid out already: a chain double
 * bond that has an E or Z laid out so (one end turned over) and written plain, each centre with a
 * wedge or hash on one of its bonds inside the label. What can't be shown is left as it was: the
 * double bond cis or trans, the centre with no wedge. So is a centre the drawing has a wedge at.
 */
export function writeLabelStereo(labels: readonly LabelAtoms[], atoms: Place[], bonds: FlatBond[]): void {
  if (!labels.length) return;
  const nbrs = neighbours(atoms.length, bonds);
  // (each atom's bonds, so a drawing of many labels isn't searched whole for every centre)
  const bondsAt = atoms.map(() => [] as FlatBond[]);
  for (const b of bonds) { bondsAt[b.a]?.push(b); bondsAt[b.b]?.push(b); }
  for (const label of labels) {
    const { base, g } = label, n = g.atoms.length;
    const named = namedAtoms(label, nbrs);
    const inside = (i: number) => i >= base && i < base + n;
    g.atoms.forEach((atom, k) => atom.dbl?.forEach((d) => {
      const a = base + k, b = nbrs[a].find((i) => inside(i) && g.atoms[i - base].sid === d.to);
      const bond = b === undefined ? undefined : bondsAt[a].find((x) => x.a === b || x.b === b);
      if (b === undefined || bond?.order !== 2) return;
      const x = named(k, d.mine), y = named(b - base, d.theirs);
      if (x === undefined || y === undefined) return;
      const sx = sideOfLine(atoms[a], atoms[b], atoms[x]), sy = sideOfLine(atoms[a], atoms[b], atoms[y]);
      if (!sx || !sy) return;
      if ((sx === sy) !== d.same) {
        const turn = endAtoms(nbrs, base, n, b, a) ?? endAtoms(nbrs, base, n, a, b);
        // (neither end can be turned, a trans double bond in a ring laid out cis: cis or trans, not the wrong one)
        if (!turn) { bond.stereo = 3; return; }
        const p = atoms[a], ux = atoms[b].x - p.x, uy = atoms[b].y - p.y, l = ux * ux + uy * uy;
        for (const i of turn) {
          const vx = atoms[i].x - p.x, vy = atoms[i].y - p.y, t = (2 * (vx * ux + vy * uy)) / l;
          atoms[i].x = p.x + t * ux - vx;
          atoms[i].y = p.y + t * uy - vy;
        }
      }
      bond.stereo = 0;
    }));
    // a bond in a ring, or to another centre, is used for a wedge only where there is no other
    const inRing = (a: number, b: number) => {
      const seen = new Set([a]);
      for (const i of seen) for (const j of nbrs[i]) if (inside(j) && !(i === a && j === b)) { if (j === b) return true; seen.add(j); }
      return false;
    };
    g.atoms.forEach((atom, k) => {
      const i = base + k;
      const refs = atom.chiral ? centreRefs(label, k, atom.chiral, nbrs) : null;
      if (!refs || bondsAt[i].some((b) => b.a === i && b.order === 1 && b.stereo)) return;
      const may = bondsAt[i].filter((b) => b.order === 1 && !b.stereo && inside(b.a) && inside(b.b)).map((b) => {
        const to = b.a === i ? b.b : b.a;
        return { b, to, cost: (inRing(i, to) ? 2 : 0) + (g.atoms[to - base].chiral ? 4 : 0) + (nbrs[to].length > 1 ? 1 : 0) };
      }).sort((p, q) => p.cost - q.cost);
      for (const { b, to } of may) {
        const up = markOf(atoms[i], refs, (j) => atoms[j], to, true);
        if (!up) continue;
        b.a = i;
        b.b = to;
        b.stereo = up === atom.chiral!.at ? 1 : 6;
        break;
      }
    });
  }
}

/**
 * Whether the atoms of a file's group, in its label's own order (`base` 0 on), have the stereo of the
 * label: each centre's wedge or hash (`bonds`: 1 wedge, 6 hash from atom `a`, else 0 or 4) the way the
 * label's mark says, none at any other atom, and each double bond on the label's side. A centre with no
 * wedge, or a double bond marked cis or trans (3), isn't the label's, whose next save would claim an R/S
 * or E/Z the file never gave: only one writeLabelStereo itself can't show passes. Nor is a double bond the
 * file lays out cis or trans where the label says neither (`open`: the label's bonds that could be either,
 * by the molfile writer's rule, which marks them 3): the label would lose the file's E or Z.
 */
export function hasLabelStereo(g: MiniGraph, atoms: readonly Place[], bonds: readonly FlatBond[], open: readonly { a: number; b: number }[] = []): boolean {
  const label = { base: 0, g }, n = g.atoms.length;
  const nbrs = neighbours(atoms.length, bonds);
  const named = namedAtoms(label, nbrs);
  const wedges = bonds.filter((b) => b.order === 1 && b.stereo && b.a < n && b.b < n);
  if (wedges.some((b) => (b.stereo !== 1 && b.stereo !== 6) || !g.atoms[b.a].chiral)) return false;
  const said = (a: number, b: number) => !!g.atoms[a].dbl?.some((d) => d.to === g.atoms[b].sid);
  if (open.some(({ a, b }) => !said(a, b) && !said(b, a) && laidOutDouble(atoms, bonds, a, b))) return false;
  return g.atoms.every((atom, k) => {
    if (atom.chiral) {
      const refs = centreRefs(label, k, atom.chiral, nbrs);
      const mine = wedges.filter((b) => b.a === k);
      // (a centre the writer had no bond to show at, two of a bridged ring's drawn one over the other, says
      // nothing, nor does one whose mark names a bond that isn't there, a label on its own)
      if (!refs && !mine.length) return true;
      if (refs && !mine.length && !bonds.some((b) => b.order === 1 && !b.stereo && (b.a === k || b.b === k) && b.a < n && b.b < n && markOf(atoms[k], refs, (j) => atoms[j], b.a === k ? b.b : b.a, true))) return true;
      if (!refs || !mine.length || mine.some((b) => markOf(atoms[k], refs, (j) => atoms[j], b.b, b.stereo === 1) !== atom.chiral!.at)) return false;
    }
    return (atom.dbl ?? []).every((d) => {
      const b = nbrs[k].find((i) => i < n && g.atoms[i].sid === d.to);
      const bond = b === undefined ? undefined : bonds.find((x) => (x.a === k && x.b === b) || (x.a === b && x.b === k));
      if (b === undefined || !bond) return true;
      const x = named(k, d.mine), y = named(b, d.theirs);
      if (x === undefined || y === undefined) return true;
      const sx = sideOfLine(atoms[k], atoms[b], atoms[x]), sy = sideOfLine(atoms[k], atoms[b], atoms[y]);
      if (!sx || !sy) return true;
      if (bond.stereo !== 3) return (sx === sy) === d.same;
      return (sx === sy) !== d.same && !endAtoms(nbrs, 0, n, b, k) && !endAtoms(nbrs, 0, n, k, b);
    });
  });
}
