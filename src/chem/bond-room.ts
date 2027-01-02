// Room for a bond between two atom labels in a structure seen at an angle. Foreshortened, the N and O
// of a tilted nitro group come so close on the page that their letters cover the bond between them. The
// part of the structure beyond such a bond is moved out along it, just far enough that a short piece of
// the bond shows. Every bond keeps its direction on the page, and none is drawn longer than it is in
// space, so a structure facing the reader is never changed. Only where atoms are drawn moves: their
// places in space are kept (Atom.nudge, atom-place.ts), so a later turn starts from the true shape.

import type { Atom, Doc } from '../model';
import { arialWidth } from '../text-metrics';
import { atomMargin } from '../style';
import { inkReach, labelInk, type Ink } from './label-ink';
import { labelBonds, labelLook, labelSpec, layoutLabel, type LabelSpec } from './labels';
import { cisTrans3d, IN_LINE_SINE, type V3 } from './perspective';
import { spaceOf } from './atom-place';

/** Whether bonds between labels are given room as a structure is turned (Settings ▸ Structure Drawing). */
export const bondRoomPrefs = { on: true };

/** How much of a bond shows between two labels, as a part of the bond length: about what a flat N–O bond shows. */
const SHOWN = 0.28;
/** A bond foreshortened to less than this part of its length points nearly at the reader: its room shrinks to none at end-on, so atoms never jump as it swings past. */
const END_ON = 0.3;
/** A bond drawn within this part of its length is as good as flat: its room grows from none over that part, rather than starting with a step. */
const NEARLY_FLAT = 0.08;
/** Smooth from 0 at 0 to 1 at 1, flat at both ends. */
const easeIn = (t: number): number => t * t * (3 - 2 * t);

/**
 * What a drag needn't work out again at each step, as turning a structure changes neither its labels' text nor its
 * bonds: what each label says, and the atoms that move for each bond (null for one in a ring).
 */
export interface RoomMemo { specs: Map<number, LabelSpec | null>; letters: Map<number, Ink[]>; sides: Map<number, { ids: Set<number>; out: boolean } | null> }
export const roomMemo = (): RoomMemo => ({ specs: new Map(), letters: new Map(), sides: new Map() });

/**
 * The letters of an atom's label (its charge left out), relative to the atom; none for a bare atom. A label
 * that runs either way (SiMe3 and Me3Si) gives the letters of both, so that the room a bond needs is the same
 * the moment a turn swings the label round: it is worked out once for a drag.
 */
function lettersOf(doc: Doc, a: Atom, memo: RoomMemo): Ink[] {
  if (a.multi || a.attach) return [];
  let spec = memo.specs.get(a.id);
  if (spec === undefined) {
    spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(a.id), doc.degree(a.id), !a.hideCharge, !!a.showCarbon);
    if (spec) Object.assign(spec, labelLook(a));
    memo.specs.set(a.id, spec);
  }
  if (!spec) return [];
  let got = memo.letters.get(a.id);
  if (!got) {
    const bonds = labelBonds(doc, a, false), size = doc.style.labelSize * (a.s ?? 1);
    // (a label the user has put on one side stays there, so only that side is allowed for)
    const ways = a.just && a.just !== 'auto' ? [a.just] : (['left', 'right'] as const);
    got = ways.flatMap((just) => {
      // (the signs beside it place only its own sign, which is left out)
      const layout = layoutLabel(spec!, bonds, size, (t, s) => arialWidth(t, s), just);
      const sign = layout.charge ?? layout.typedCharge;
      return labelInk(layout).filter((ink, i): ink is Ink => !!ink && i !== sign);
    });
    memo.letters.set(a.id, got);
  }
  return got;
}

/** The atoms on b's side of the bond a–b; null when a ring joins the two sides. */
function sideOf(doc: Doc, a: number, b: number): Set<number> | null {
  const seen = new Set([b]);
  for (const id of seen) {
    // (a metal bonded to a ring through its middle, or a group on a variable bond, is one structure with the ring: Doc.fragmentOf)
    const by = [...doc.neighbors(id).map((n) => n.id), ...(doc.atoms.get(id)?.multi ?? []), ...(doc.centresOf.get(id) ?? [])];
    for (const n of by) {
      if (n === a) { if (id === b) continue; return null; }
      if (doc.atoms.has(n)) seen.add(n);
    }
  }
  return seen;
}

/** The smaller side of the bond a–b, which moves, and whether that is b's; null for a bond in a ring. */
function moverOf(doc: Doc, bid: number, a: number, b: number, memo: RoomMemo): { ids: Set<number>; out: boolean } | null {
  let got = memo.sides.get(bid);
  if (got === undefined) {
    const far = sideOf(doc, a, b), near = far && sideOf(doc, b, a)!;
    got = far && near ? (far.size <= near.size ? { ids: far, out: true } : { ids: near, out: false }) : null;
    memo.sides.set(bid, got);
  }
  return got;
}

const minus = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const hand = (u: V3, v: V3, w: V3): number => (u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0])) / (Math.hypot(...u) * Math.hypot(...v) * Math.hypot(...w) || 1);

/** Whether a bond drawn longer by (dx, dy) at its far end still shows the same side of a pyramidal center, and the same E or Z, at its ends. */
function sameShape(doc: Doc, a: Atom, b: Atom, double: boolean, dx: number, dy: number): boolean {
  const p = spaceOf(a), q = spaceOf(b), others = (x: Atom, y: Atom) => doc.neighbors(x.id).filter((n) => n.id !== y.id).map(spaceOf);
  const na = others(a, b), nb = others(b, a), by: V3 = [dx, dy, 0];
  const add = (v: V3, k: number): V3 => [v[0] + k * by[0], v[1] + k * by[1], v[2]];
  const keeps = (at: V3, to: V3, k: number, ns: V3[]) => ns.every((m, i) => ns.slice(i + 1).every((n) => {
    const was = hand(minus(to, at), minus(m, at), minus(n, at));
    return Math.abs(was) < 0.1 || hand(add(minus(to, at), k), minus(m, at), minus(n, at)) * was > 0;
  }));
  if (!keeps(p, q, 1, na) || !keeps(q, p, -1, nb)) return false;
  // (a neighbor in line with the bond, as in an azide or across a square-drawn S or P, is on neither side of it)
  const beside = (at: V3, to: V3) => (m: V3) => { const v = minus(m, at), w = minus(to, at), cos = (v[0] * w[0] + v[1] * w[1] + v[2] * w[2]) / (Math.hypot(...v) * Math.hypot(...w) || 1); return 1 - cos * cos > IN_LINE_SINE ** 2; };
  return !double || na.filter(beside(p, q)).every((m) => nb.filter(beside(q, p)).every((n) => cisTrans3d(p, q, m, n, 0) === cisTrans3d(p, add(q, 1), m, add(n, 1), 0)));
}

/**
 * The room that bonds between two labels among `ids` need to be seen, as an update for each atom to move. The
 * atoms have their depths and are where they are in space (no nudge). The smaller side of the bond moves. A
 * bond in a ring stays as it is: opening it would bend the ring. The caller, which is turning the structure,
 * puts its repeat brackets round it afterwards (followBrackets). `memo` is kept for the length of a drag.
 */
export function bondRoom(doc: Doc, ids: Iterable<number>, memo = roomMemo()): Map<number, Partial<Atom>> {
  const updates = new Map<number, Partial<Atom>>();
  if (!bondRoomPrefs.on) return updates;
  const on = new Set(ids), by = new Map<number, { dx: number; dy: number }>();
  const labeled = (a: Atom) => !a.multi && !a.attach && (!!a.label || a.z !== 6 || !!a.showCarbon || !!a.isotope || !!a.charge);
  const seen = new Set<number>();
  for (const id of on) for (const bid of doc.adj.get(id) ?? []) {
    if (seen.has(bid)) continue;
    seen.add(bid);
    const bond = doc.bonds.get(bid)!;
    const a = doc.atoms.get(bond.a1)!, b = doc.atoms.get(bond.a2)!;
    if (!on.has(a.id) || !on.has(b.id) || bond.spokes || a.depth === undefined || b.depth === undefined || !labeled(a) || !labeled(b)) continue;
    const p = spaceOf(a), q = spaceOf(b), d = minus(q, p), len = Math.hypot(...d), r = Math.hypot(d[0], d[1]);
    if (r < 1e-6 || r >= len) continue;
    const side = moverOf(doc, bid, a.id, b.id, memo);
    if (!side) continue;
    // (an atom drawn since the turn has no place in space and is left where it is: its side stays whole, bond
    // lengths and all, rather than be pulled apart round it)
    if ([...side.ids].some((k) => !on.has(k) || doc.atoms.get(k)?.depth === undefined)) continue;
    const la = lettersOf(doc, a, memo), lb = lettersOf(doc, b, memo);
    if (!la.length || !lb.length) continue;
    const u = { x: d[0] / r, y: d[1] / r }, o = { x: 0, y: 0 };
    const need = Math.min(len, inkReach(o, u, la, atomMargin(doc.style, a)) + inkReach(o, { x: -u.x, y: -u.y }, lb, atomMargin(doc.style, b)) + SHOWN * len);
    if (need <= r) continue;
    const endOn = easeIn(Math.min(1, r / (END_ON * len))), flat = easeIn(Math.min(1, (len - r) / (NEARLY_FLAT * len)));
    const more = (need - r) * endOn * flat;
    if (!sameShape(doc, a, b, bond.order === 2, u.x * more, u.y * more)) continue;
    for (const k of side.ids) {
      const had = by.get(k) ?? { dx: 0, dy: 0 }, s = side.out ? more : -more;
      by.set(k, { dx: had.dx + s * u.x, dy: had.dy + s * u.y });
    }
  }
  for (const [id, n] of by) {
    const a = doc.atoms.get(id)!;
    // (an atom with no place in space, drawn on since or a ligand's middle, is not one the turn moved)
    if (on.has(id) && a.depth !== undefined && Math.hypot(n.dx, n.dy) > 1e-3) updates.set(id, { x: a.x + n.dx, y: a.y + n.dy, nudge: n });
  }
  return updates;
}
