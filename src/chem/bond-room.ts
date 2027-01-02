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
import { labelBonds, labelDir, labelLook, labelSpec, layoutLabel, type LabelSpec } from './labels';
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
export interface RoomMemo { specs: Map<number, LabelSpec | null>; sides: Map<number, { ids: Set<number>; out: boolean } | null> }
export const roomMemo = (): RoomMemo => ({ specs: new Map(), sides: new Map() });

/** How far a label's bonds have to lean before it will not swing round: nearer than that, both sides are allowed for. */
const SWINGS_AT = 0.3;

/** The letters of an atom's label (its charge left out), relative to the atom. */
interface Letters {
  /** As they are drawn now; none for a bare atom. */
  drawn: Ink[];
  /** Were the label to run the other way (Me3Si for SiMe3); the same letters where it will not (put on one side, stacked, or its bonds leaning far enough). */
  other: Ink[];
  /** 1 where the label will not swing round, falling to 0 as its bonds come to the lean that turns it over. */
  steady: number;
}

/**
 * What an atom's label covers, as it is drawn and as it would be the other way round. A turn swings a label
 * round as its bonds lean the other way (SiMe3 is written Me3Si), which would move the room its bond needs in
 * one step; near that lean the room allows for the letters either way, so that it changes smoothly instead.
 */
function lettersOf(doc: Doc, a: Atom, memo: RoomMemo): Letters {
  const none: Letters = { drawn: [], other: [], steady: 1 };
  if (a.multi || a.attach) return none;
  let spec = memo.specs.get(a.id);
  if (spec === undefined) {
    spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(a.id), doc.degree(a.id), !a.hideCharge, !!a.showCarbon);
    if (spec) Object.assign(spec, labelLook(a));
    memo.specs.set(a.id, spec);
  }
  if (!spec) return none;
  const bonds = labelBonds(doc, a, false), size = doc.style.labelSize * (a.s ?? 1);
  const ink = (just: 'auto' | 'left' | 'right'): Ink[] => {
    // (the signs beside it place only its own sign, which is left out)
    const layout = layoutLabel(spec!, bonds, size, (t, s) => arialWidth(t, s), just);
    const sign = layout.charge ?? layout.typedCharge;
    return labelInk(layout).filter((ink, i): ink is Ink => !!ink && i !== sign);
  };
  const drawn = ink(a.just ?? 'auto');
  const way = a.just && a.just !== 'auto' ? a.just : labelDir(spec, bonds, 'auto');
  // (a label stacked above or below its atom, or one the user has put on a side, does not swing round here)
  if (way !== 'left' && way !== 'right') return { drawn, other: drawn, steady: 1 };
  // (labelDir turns the label over as the lean of its bonds crosses nothing)
  const lean = Math.abs(bonds.reduce((sum, d) => sum + d.x, 0));
  if (a.just === 'left' || a.just === 'right' || lean >= SWINGS_AT) return { drawn, other: drawn, steady: 1 };
  return { drawn, other: ink(way === 'left' ? 'right' : 'left'), steady: lean / SWINGS_AT };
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
  const letters = new Map<number, Letters>();
  const inkOf = (a: Atom) => { let l = letters.get(a.id); if (!l) letters.set(a.id, (l = lettersOf(doc, a, memo))); return l; };
  /** How far the letters stand out along `d`, allowing for the label swinging round where it is about to. */
  const reach = (at: Atom, l: Letters, d: { x: number; y: number }) => {
    const gap = atomMargin(doc.style, at), now = inkReach({ x: 0, y: 0 }, d, l.drawn, gap);
    return l.other === l.drawn ? now : now + (1 - l.steady) * Math.max(0, inkReach({ x: 0, y: 0 }, d, l.other, gap) - now);
  };
  /** Whether every atom of a side has a place in space to be moved from (a ring's middle on a metal follows its ring). */
  const canMove = (ids: Iterable<number>) => { for (const k of ids) { const at = doc.atoms.get(k); if (at && !at.multi && at.depth === undefined) return false; } return true; };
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
    const la = inkOf(a), lb = inkOf(b);
    if (!la.drawn.length || !lb.drawn.length) continue;
    const u = { x: d[0] / r, y: d[1] / r };
    const need = Math.min(len, reach(a, la, u) + reach(b, lb, { x: -u.x, y: -u.y }) + SHOWN * len);
    if (need <= r) continue;
    // (an atom with no place in space, drawn since the turn, is left where it is: its side stays whole, bond
    // lengths and all, rather than be pulled apart round it. A ring's middle on a metal follows its ring.)
    if (!canMove(side.ids)) continue;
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
    if (a.depth === undefined || Math.hypot(n.dx, n.dy) <= 1e-3) continue;
    // (room it was already given adds to this, so that its place in space is the same either way)
    const had = a.nudge ?? { dx: 0, dy: 0 };
    updates.set(id, { x: a.x + n.dx, y: a.y + n.dy, nudge: { dx: had.dx + n.dx, dy: had.dy + n.dy } });
  }
  return updates;
}
