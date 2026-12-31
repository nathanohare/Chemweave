// Electron-pushing arrows for mechanisms. Drawn with the curved-arrow tools from an atom (its
// lone pair) or a bond (its electrons) to an atom or a bond, the arrow snaps the way chemists
// draw them: it starts just outside the lone pair or on the middle of the bond, bends away from
// the structure, and stops short of the atom it points at. The result is an ordinary curved
// arrow, so its ends and bend can still be changed by hand. Where one curve can't get round the
// structure (or an S-shaped arrow is asked for) it is drawn as an S: one Bézier curve that bends
// one way and then the other. The ends are pinned to what they start and end on (pins.ts), so
// the arrow goes with the structure when it is moved.

import { isMetalAtom } from '../model';
import type { Arrow, Atom, Bond, Doc, Pin, Shape } from '../model';
import { atomMargin, bondWidths, doubleBondGap } from '../style';
import type { Rect, Vec } from '../geom';
import { add, angleOf, arcCenter, crosses, DEG, dist, distToSegment, dot, fromAngle, mul, norm, normAngle, perp, sub } from '../geom';
import type { Measure } from '../editor/arrange';
import { type ArcSpan, arcSpan, bezPathAt, bezPoints, boxOf, chordLocal, chordPoint, isElbow, padRect, spanArrow } from '../objects';
import { pairMoves, pairsMissing } from './lone-pairs';
import { makePin, shapeAxis, symbolOwner } from './pins';
import { pushAll } from '../io/min-max';
import { SYMBOLS } from './elements';
import { inkReach, type Ink } from './label-ink';
import { arrowDrawn, atomDrawn, atomPickable } from '../editor/frames';
import { throughPoints } from '../arrow-path';
import { RADICAL_DOT, radicalDotSpots, radicalSigns } from '../render/radical-dots';

/**
 * Where an electron-pushing arrow starts or ends: an atom, a bond, a drawn lone pair, radical
 * dot or negative charge (a symbol shape), the gap between two atoms where a new bond will form,
 * or a free point. An atom's `way`: from the lone pair (or a radical's dot) to be drawn on it pointing that way.
 */
export type PushEnd =
  | { kind: 'atom'; id: number; way?: Vec } | { kind: 'bond'; id: number } | { kind: 'pair'; id: number }
  | { kind: 'gap'; a1: number; a2: number } | { kind: 'point'; p: Vec };

/** Heads on a tight loop are smaller (in line widths), so they fit the curl. */
export const SMALL_HEAD = { length: 7, width: 2 };

/** A tight loop's head for a line `lw` wide, never larger than the drawing's usual one. */
export function smallHead(lw: number, usual: { headLength?: number | null; headWidth?: number | null }): { headLength: number; headWidth: number } {
  return { headLength: Math.min(lw * SMALL_HEAD.length, usual.headLength ?? Infinity), headWidth: Math.min(lw * SMALL_HEAD.width, usual.headWidth ?? Infinity) };
}

export interface PushArrow {
  tail: Vec; head: Vec; sweep: number;
  /** An S-shaped arrow's control points (as Arrow.bez); sweep is 0 then. */
  bez?: Vec[];
  /** A short arrow's U: `bez` is this arc of an ellipse (as Arrow.ellipse). */
  ellipse?: Arrow['ellipse'];
  /** A tight loop, drawn with a smaller head. */
  small?: boolean;
  /** What it was drawn from and to, as worked out (to pin its ends there). */
  start?: PushEnd;
  end?: PushEnd;
  /** The lone pair to draw on its atom for it to start from (PushOpts.addPair): the middle of its dots, and the way it points; `dot`: a radical's single electron instead. */
  pair?: { at: Vec; dir: Vec; dot?: boolean };
}

/** Choices for pushArrow: which side it bends to, and whether it is S-shaped. */
export interface PushOpts {
  /** +1 or −1: bend (the first bend, for an S) to the left or right of the line from start to end. */
  side?: number;
  /**
   * Where the pointer went on its way, from its press to where it is (when it swung out, and no
   * `side` is given): bend to the side of the line from the arrow's tail to what it points at that
   * the path's point farthest from the pointer's own line (its first point to its last) is on.
   */
  swungPath?: readonly Vec[];
  /** Draw it as an S (two bends); otherwise an S only where one curve can't keep clear. */
  s?: boolean;
  /** Never an S (a single curve, even through the structure). */
  arcOnly?: boolean;
  /** The width of the arrow's line, which its head is sized by (the drawing's where none is given). */
  lineWidth?: number;
  /** The arrow being redrawn, which keeps clear of every other arrow but not of itself. */
  self?: number;
  /**
   * Started at an atom that has a lone pair but shows none, it starts from one to be drawn where the
   * arrow leaves best (PushArrow.pair), unless arrows may start from the atom's minus charge (arrowRules).
   */
  addPair?: boolean;
  /** A fishhook, which moves one electron: it starts from an unpaired electron's dot where there is one (true); a full arrow (false) never does. */
  fishhook?: boolean;
  /**
   * Keep this shape (Bézier controls in the frame of the line from tail to head, as an arrow's
   * `bez`) instead of finding one: an arrow whose end is moved keeps the curve it was drawn with.
   */
  keep?: Vec[];
}

/** Whether an arrow's Bézier controls make an S (two bends, one to each side), not one curve or a longer path. */
export function isSBez(bez: readonly Vec[] | undefined): boolean {
  return !!bez && bez.length === 2 && Math.sign(bez[0].y) !== Math.sign(bez[1].y) && Math.abs(bez[0].y) > 1e-6 && Math.abs(bez[1].y) > 1e-6;
}

/** How far past an atom's label (or from a bare carbon) an arrow stops, in bond lengths. */
const CLEAR = 0.14;
const BARE = 0.24;

/** How far from an atom's centre its label reaches in direction d (0 for a bare carbon). */
function labelReach(c: Vec, boxes: Rect[], d: Vec): number {
  // where the way out along d last leaves a part of the label (O, H, charge...), worked out from each part's sides
  let reach = 0;
  for (const b of boxes) {
    let into = 0, out = Infinity;
    for (const [at, way, lo, hi] of [[c.x, d.x, b.x1, b.x2], [c.y, d.y, b.y1, b.y2]] as const) {
      if (Math.abs(way) < 1e-9) { if (at < lo || at > hi) out = -1; continue; }
      const t1 = (lo - at) / way, t2 = (hi - at) / way;
      into = Math.max(into, Math.min(t1, t2));
      out = Math.min(out, Math.max(t1, t2));
    }
    if (out > into && Number.isFinite(out)) reach = Math.max(reach, out);
  }
  return reach;
}

/**
 * The middle an arrow points at: the atom, or for a symbol of two letters on its own (Br, Cl) the
 * middle of the letters, as the atom sits under the first one.
 */
function aimPoint(doc: Doc, m: Measure, id: number): Vec {
  const a = doc.atoms.get(id)!;
  const boxes = m.atomBoxes(a);
  if (a.label || boxes.length !== 1 || (SYMBOLS[a.z] ?? '').length !== 2 || boxes[0].x2 - boxes[0].x1 > 1.2 * doc.style.bondLength) return a;
  return { x: (boxes[0].x1 + boxes[0].x2) / 2, y: (boxes[0].y1 + boxes[0].y2) / 2 };
}

/** Which way a lone pair or dot is from the middle of its atom's symbol (of Cl, not of the letter its bond goes to). */
export const pairWay = (doc: Doc, m: Measure, id: number, s: Shape): Vec => norm(sub(shapeCentre(s), aimPoint(doc, withoutCharge(m), id)));

/** The space between a mechanism arrow's head and what it points at, the same at a letter, a carbon's corner and a bond's line. */
const headGap = (doc: Doc): number => arrowGaps.end ?? 0.1 * doc.style.bondLength;

/** The outlines of an atom's label's letters (its boxes less the margin round them, where the letters aren't measured). */
function lettersOf(doc: Doc, m: Measure, a: Atom): Ink[] {
  if (m.atomInk) return m.atomInk(a);
  const g = atomMargin(doc.style, a);
  return m.atomBoxes(a).map((b) => {
    const [x1, y1, x2, y2] = [Math.min(b.x1 + g, a.x), Math.min(b.y1 + g, a.y), Math.max(b.x2 - g, a.x), Math.max(b.y2 - g, a.y)];
    return b.x1 <= a.x && b.x2 >= a.x ? [x1, y1, x2, y1, x2, y2, x1, y2] : [b.x1 + g, b.y1 + g, b.x2 - g, b.y1 + g, b.x2 - g, b.y2 - g, b.x1 + g, b.y2 - g];
  });
}

/** How far out along d from a bare carbon's corner a head clears the lines of its bonds by the head's space (not one it nearly runs along: that can't be). */
function cornerReach(doc: Doc, m: Measure, a: Atom, d: Vec): number {
  let reach = headGap(doc);
  for (const n of doc.neighbors(a.id)) {
    const b = doc.bondBetween(a.id, n.id), u = norm(sub(n, a));
    if (!b || dot(u, d) <= 0) continue;
    const side = Math.sign(dot(perp(u), d)) || 1, across = mul(perp(u), side);
    // (a double bond's lines are beside the one from atom to atom)
    const mid = { x: (a.x + n.x) / 2, y: (a.y + n.y) / 2 }, wide = dot(sub(bondMiddle(doc, m, b.id), mid), across) + bondHalfWidth(doc, b);
    reach = Math.max(reach, (wide + doc.style.lineWidth / 2 + headGap(doc)) / Math.max(0.6, dot(across, d)));
  }
  return reach;
}

/** How far from an atom an arrow should stop when it leaves or reaches it along d. */
function stopAt(doc: Doc, m: Measure, id: number, d: Vec, end: 'start' | 'end' = 'end', at?: Vec): number {
  const a = doc.atoms.get(id)!;
  const L = doc.style.bondLength;
  // (a head stops the same way from whatever is drawn: the letters themselves, or a bare carbon's corner)
  if (end === 'end') return Math.max(inkReach(at ?? a, d, lettersOf(doc, m, a), headGap(doc)), m.atomBoxes(a).length ? 0 : cornerReach(doc, m, a, d));
  const boxes = m.atomBoxes(a);
  const gap = arrowGaps.start;
  // a bare carbon's corner keeps the same extra room beyond the gap as it has by default
  if (gap !== null) return boxes.length ? labelReach(at ?? a, boxes, d) + gap : (BARE - CLEAR) * L + gap;
  return boxes.length ? labelReach(at ?? a, boxes, d) + CLEAR * L : BARE * L;
}

/**
 * The space left between a mechanism arrow's end and the atom label (or bare atom) or lone pair it
 * starts or ends at, in points (Settings ▸ Drawing). Null: the usual space, which scales with the
 * bond length.
 */
export const arrowGaps: { start: number | null; end: number | null } = { start: null, end: null };
/** The gap an automatic one leaves between an arrow's end and a label at this bond length, in points. */
export const autoArrowGap = (bondLength: number): number => CLEAR * bondLength;
/** The widest gap Settings allows between an arrow's end and what it starts or ends at, in points. */
export const ARROW_GAP_MAX = 20;

/** Rules for curved arrows set in Settings: whether one may start from a minus charge where no lone pair is drawn. */
export const arrowRules: { fromMinus: boolean; /** Where the curved arrows that shift a ring's double bonds round go where there is room (ring-arrows.ts). */ ring: 'inside' | 'outside' } = { fromMinus: false, ring: 'inside' };

/** A lone pair symbol's size as symbolSpot counts it, and how far each dot is from its middle, in points. */
export const PAIR_SIZE = 2.6;
export const PAIR_HALF = 1.12;
/** The same for a radical's dot. */
export const DOT_SIZE = 1.4;
/** How far the middle of a lone pair is from the letters of its atom's label, in bond lengths. */
const PAIR_OUT = 0.2;

/** The two ends of a lone pair symbol centred at `at` and pointing along `dir`. */
export function pairBox(at: Vec, dir: Vec): Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'> {
  const n = perp(dir);
  return { x1: at.x - n.x * PAIR_HALF, y1: at.y - n.y * PAIR_HALF, x2: at.x + n.x * PAIR_HALF, y2: at.y + n.y * PAIR_HALF };
}

const shapeCentre = (s: Shape): Vec => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });

/** Is this shape a drawn lone pair, as two dots or as a bar (Lone Pair Style)? */
export const isLonePair = (s: Shape | undefined): s is Shape => !!s && s.kind === 'symbol' && (s.symbol === 'LonePair' || s.symbol === 'LonePairBar');

/** Is this shape drawn electrons an arrow can start from: a lone pair (dots or bar), a radical's dot or a circled minus? */
export const isElectrons = (s: Shape | undefined): s is Shape =>
  !!s && s.kind === 'symbol' && (s.symbol === 'LonePair' || s.symbol === 'LonePairBar' || s.symbol === 'Electron' || s.symbol === 'CircleMinus');

/** Is this shape a symbol that sits on an atom (lone pair, radical dot, circled charge)? */
export const isAtomSymbol = (s: Shape | undefined): s is Shape =>
  !!s && s.kind === 'symbol' && (s.symbol === 'CirclePlus' || isElectrons(s));

/**
 * Who a drawn lone pair, dot or sign belongs to. Its pin first, when it is pinned to an atom (that atom, or none when it
 * can't be picked); else the nearest atom that is drawn within most of a bond length (a multicentre point or a point of
 * attachment is not an atom, so it has no lone pairs of its own; nor is an atom of a hidden figure or of a hidden
 * ChemDraw object one that is there, though a symbol with only such atoms near it is theirs). `held`: it is an atom of a
 * locked figure's (or only of a hidden one's) that it belongs to, which no pick reaches, so it is no visible atom's.
 */
function ownerOf(doc: Doc, pair: Shape): { owner: number | null; held: boolean } {
  const at = symbolAtom(doc, pair);
  if (at.unseen) return { owner: null, held: true };
  if (at.id === null) return { owner: null, held: false };
  return atomPickable(doc, at.id) ? { owner: at.id, held: false } : { owner: null, held: true };
}

/**
 * The atom a drawn lone pair, dot or sign sits on, whether that atom can be picked or not (an atom of a locked figure
 * is drawn, and its own symbols are its own): its pin's atom, else the nearest drawn atom within most of a bond length.
 * `unseen`: the only atoms there are ones that aren't drawn (a hidden figure's).
 */
export function symbolAtom(doc: Doc, pair: Shape): { id: number | null; unseen: boolean } {
  if (pair.pin?.on === 'atom') {
    const a = doc.atoms.get(pair.pin.ref[0]);
    if (a && !a.multi && !a.attach) return atomDrawn(doc, a.id) ? { id: a.id, unseen: false } : { id: null, unseen: true };
  }
  const c = shapeCentre(pair);
  let best: number | null = null, bestD = 0.7 * doc.style.bondLength;
  let unseen = false;
  for (const a of doc.atomsNear(c, bestD)) {
    if (a.multi || a.attach) continue;
    if (!atomDrawn(doc, a.id)) { unseen = true; continue; }
    const d = dist(a, c);
    if (d < bestD) { bestD = d; best = a.id; }
  }
  // (no atom that is drawn is there, but one of a hidden figure is: the symbol is that figure's)
  return { id: best, unseen: best === null && unseen };
}

/** Is this a sign, dot or shape of a structure that isn't drawn, a hidden figure's: stuck to an atom or bond of it, or with only its atoms near? */
export const undrawn = (doc: Doc, s: Shape): boolean =>
  (s.pin ? s.pin.ref.slice(0, s.pin.on === 'atom' ? 1 : 2).some((id) => doc.atoms.has(id) && !atomDrawn(doc, id)) : s.kind === 'symbol' && symbolAtom(doc, s).unseen);

/**
 * The atom a drawn lone pair belongs to: its pin's atom, else the nearest drawn atom within most of a bond length. A pair
 * whose nearest atom is one of a locked figure's belongs to it, so it is no visible neighbour's (null), not the next atom
 * out's.
 */
export function pairOwner(doc: Doc, pair: Shape): number | null {
  return ownerOf(doc, pair).owner;
}

/**
 * Is this drawn symbol one that is shown and an arrow or a reading may use: not hidden (in the Layers panel or as
 * a ChemDraw object hidden in PowerPoint) and not on an atom of a locked figure?
 */
export function symbolShown(doc: Doc, s: Shape): boolean {
  return !(s.hidden || s.ole?.hidden) && !ownerOf(doc, s).held;
}

/** The drawing's lone pairs, radical dots and circled minus signs (picked out once for each version of the drawing). */
const electronShapes = new WeakMap<Doc, { stamp: string; list: Shape[]; asked: number; byAtom?: Map<number, Shape[]> }>();
function electronsDrawn(doc: Doc) {
  let got = electronShapes.get(doc);
  if (got?.stamp !== doc.stamp) electronShapes.set(doc, got = { stamp: doc.stamp, list: [...doc.shapes.values()].filter(isElectrons), asked: 0 });
  return got;
}

/** The lone pairs (and radical dots and circled minus signs) drawn on an atom and shown (not hidden in the Layers panel or in PowerPoint). */
export function pairsOn(doc: Doc, id: number): Shape[] {
  const a = doc.atoms.get(id);
  if (!a) return [];
  const L = doc.style.bondLength, drawn = electronsDrawn(doc);
  // (asked for atom after atom of a drawing that isn't changing: sorted out by atom once)
  if (++drawn.asked > 8 && !drawn.byAtom) {
    drawn.byAtom = new Map();
    for (const s of drawn.list) {
      const on = s.hidden || s.ole?.hidden ? null : pairOwner(doc, s);
      if (on !== null) drawn.byAtom.set(on, [...(drawn.byAtom.get(on) ?? []), s]);
    }
  }
  if (drawn.byAtom) return [...(drawn.byAtom.get(id) ?? [])];
  return drawn.list.filter((s) => !s.hidden && !s.ole?.hidden
    // (stuck to it, it may be farther off, past the H of its label)
    && (dist(shapeCentre(s), a) < 0.7 * L || (s.pin?.on === 'atom' && s.pin.ref[0] === id)) && pairOwner(doc, s) === id);
}

/** The middle of what an arrow end is on: a lone pair's dots, an atom, a bond's or new bond's middle. */
export const endCentre = (doc: Doc, e: PushEnd): Vec => centreOf(doc, e);

const centreOf = (doc: Doc, e: PushEnd): Vec => {
  if (e.kind === 'point') return e.p;
  if (e.kind === 'pair') return shapeCentre(doc.shapes.get(e.id)!);
  if (e.kind === 'atom') { const { x, y } = doc.atoms.get(e.id)!; return { x, y }; }
  const [p, q] = endPair(doc, e)!.map((id) => doc.atoms.get(id)!);
  return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
};

/** The two atoms of a bond end or a gap end. */
function endPair(doc: Doc, e: PushEnd): [number, number] | null {
  if (e.kind === 'gap') return [e.a1, e.a2];
  if (e.kind !== 'bond') return null;
  const b = doc.bonds.get(e.id)!;
  return [b.a1, b.a2];
}

/** A bond drawn with a π bond beside its σ line: a double bond, or an aromatic one drawn with a dashed second line (not one drawn as a plain line, `plain`). */
const drawnDouble = (b: Bond): boolean => !b.sigma && (b.order === 2 || (b.order === 1.5 && !b.circle && !b.plain)) && (b.display ?? 'solid') === 'solid';

/** Which side a double bond's second line is on when the renderer isn't there to say: as set, else inside its ring, else centred. */
function sideOf(doc: Doc, b: Bond): number {
  if (b.dpos === 'right') return 1;
  if (b.dpos === 'left') return -1;
  if (b.dpos === 'center') return 0;
  const ring = doc.ringThroughBond(b.id);
  if (!ring) return 0;
  const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
  const cen = ring.reduce((t, id) => add(t, mul(doc.atoms.get(id)!, 1 / ring.length)), { x: 0, y: 0 });
  return dot(sub(cen, p), perp(norm(sub(q, p)))) >= 0 ? 1 : -1;
}

/**
 * The middle of a bond as drawn: for a double bond with its second line off to one side (in a
 * ring), half way between its two lines, where a π bond's arrow starts or ends.
 */
export function bondMiddle(doc: Doc, m: Measure, id: number): Vec {
  const b = doc.bonds.get(id)!;
  const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
  const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  if (!drawnDouble(b)) return mid;
  const side = m.bondSide ? m.bondSide(b) : sideOf(doc, b);
  return add(mid, mul(perp(norm(sub(q, p))), (side * doubleBondGap({ ...doc.style, ...bondWidths(doc.style, b) })) / 2));
}

/**
 * How far an arrow leaves its start at a slant (0 when it sets off within 40° of the way it
 * should: out from the lone pair, or straight off a bond on the side it bends to).
 */
function slant(first: Vec, t0: Vec, want: Vec | null): number {
  if (!want) return 0;
  const a = angleBetween(sub(first, t0), want);
  return Math.max(0, a - 40 * DEG) / (50 * DEG);
}

/**
 * How badly an arrow's head comes in on an atom along one of its bonds (hiding in the bond), or
 * lies across the atom's bonds: 0 when it comes in through open space.
 */
function headOnBonds(doc: Doc, id: number, c1: Vec, head: Vec, near: Vec[], hl: number): number {
  const L = doc.style.bondLength;
  const d = norm(sub(head, c1));
  let bad = bondDirs(doc, id).reduce((t, b) => t + Math.max(0, dot(d, b) - Math.cos(55 * DEG)), 0);
  const own = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).map((b) => [doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!] as const);
  for (const p of near) {
    if (dist(p, head) > hl) continue;
    for (const [p1, p2] of own) { const g = distToSegment(p, p1, p2); if (g < 0.08 * L) bad += ((0.08 * L - g) / (0.08 * L)) ** 2; }
  }
  return bad;
}

/** Directions of the bonds round an atom. */
export const bondDirs = (doc: Doc, id: number): Vec[] => doc.neighbors(id).map((n) => norm(sub(n, doc.atoms.get(id)!)));

/** The angle between two directions, 0 to π. */
const angleBetween = (a: Vec, b: Vec) => { const d = normAngle(angleOf(a) - angleOf(b)); return Math.min(d, 2 * Math.PI - d); };

/**
 * Which way a lone pair on this atom points: into the widest open space between its bonds,
 * leaning towards where the arrow is going.
 */
export function lonePairDir(doc: Doc, id: number, toward: Vec): Vec {
  const a = doc.atoms.get(id)!;
  const dirs = bondDirs(doc, id);
  const want = norm(sub(toward, a));
  let best = want, bestScore = -Infinity;
  for (let k = 0; k < 24; k++) {
    const d = fromAngle(k * 15 * DEG);
    const open = dirs.length ? Math.min(...dirs.map((b) => angleBetween(d, b))) : Math.PI;
    const score = Math.min(open, 80 * DEG) - 0.45 * angleBetween(d, want);
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

/** The middle of the drawn atoms near a point (the structure an arrow should bend away from). */
function localCentre(doc: Doc, around: Vec, reach: number, skip: Set<number>): Vec | null {
  let x = 0, y = 0, n = 0;
  for (const a of doc.atoms.values()) {
    if (skip.has(a.id) || dist(a, around) > reach || !atomDrawn(doc, a.id)) continue;
    x += a.x; y += a.y; n++;
  }
  return n ? { x: x / n, y: y / n } : null;
}

/** Which side of the line from tail to head an arrow bends to (an S: its first bend), as pushArrow's `side` counts it. */
export function bendSide(r: Pick<Arrow, 'tail' | 'head' | 'sweep'> & Partial<Pick<Arrow, 'bez'>>): number {
  // an S: the way its first bend goes
  if (r.bez?.length) return r.bez[0].y >= 0 ? 1 : -1;
  const u = norm(sub(r.head, r.tail));
  const mid = { x: (r.tail.x + r.head.x) / 2, y: (r.tail.y + r.head.y) / 2 };
  return dot(sub(arcMid(r.tail, r.head, r.sweep), mid), perp(u)) >= 0 ? 1 : -1;
}

/** The middle of an arc's span (to see which side it bends to). */
function arcMid(tail: Vec, head: Vec, sweep: number): Vec {
  const { center, radius } = arcCenter(tail, head, sweep);
  return add(center, fromAngle(angleOf(sub(tail, center)) + sweep / 2, radius));
}

/**
 * The electron-pushing arrow from one end to the other. `opts.side` (+1 or −1) bends it towards
 * the left or right of the line from start to end; leave it out to bend it away from the
 * structure. (A number for `opts` is the side.)
 */
export function pushArrow(doc: Doc, m: Measure, from: PushEnd, to: PushEnd, opts: number | PushOpts = {}): PushArrow | null {
  const o: PushOpts = typeof opts === 'number' ? { side: opts } : opts;
  const r = pushArrowAt(doc, m, from, to, o);
  return r && { ...r, start: r.start ?? from, end: to };
}

function pushArrowAt(doc: Doc, m: Measure, from: PushEnd, to: PushEnd, o: PushOpts): PushArrow | null {
  // a shape to keep is drawn as given (through the S branch, which takes its controls)
  if (o.keep?.length) o = { ...o, s: true, arcOnly: false };
  let side = o.side;
  const L = doc.style.bondLength;
  // (the charges in labels make way for a new arrow: chargesByAtoms)
  const full = m;
  if (o.addPair) m = withoutCharge(m);
  let c0 = centreOf(doc, from);
  const c1 = centreOf(doc, to);
  if (dist(c0, c1) < 1e-6 && from.kind !== 'atom') return null;

  // an atom with lone pairs (or a radical's dot, or a circled minus) drawn on it: the arrow
  // starts from the one facing where it goes
  let facing: Shape[] = [];
  let toDraw: ArrowStart[] = [];
  // (a drawn minus sign is not where electrons start, unless Settings say so)
  if (o.addPair && !arrowRules.fromMinus && from.kind === 'pair' && doc.shapes.get(from.id)?.symbol === 'CircleMinus') {
    const owner = pairOwner(doc, doc.shapes.get(from.id)!);
    if (owner !== null) { from = { kind: 'atom', id: owner }; c0 = centreOf(doc, from); }
  }
  if (from.kind === 'atom') {
    ({ facing, toDraw } = electronsToward(doc, full, from.id, c1, { ...o, way: from.way }));
    if (facing.length) { from = { kind: 'pair', id: facing[0].id }; c0 = centreOf(doc, from); }
  }

  // where the arrow starts: at a drawn lone pair, outside the lone pair, or on the middle of the bond
  let tail = c0;
  let lean: Vec | null = null;
  if (toDraw.length) {
    tail = toDraw[0].at;
    lean = toDraw[0].out;
  } else if (from.kind === 'atom') {
    const d = lonePairDir(doc, from.id, c1);
    tail = add(c0, mul(d, stopAt(doc, m, from.id, d, 'start')));
    lean = d;
  } else if (from.kind === 'pair') {
    const at = besidePair(doc, doc.shapes.get(from.id)!, c1);
    tail = at.at;
    lean = at.out;
  }
  const chord = dist(tail, c1);
  if (chord < 1e-6) return null;
  const u = norm(sub(c1, tail));
  const left = perp(u);
  // (a swing of the pointer: where it swung out to is the path's point farthest from the pointer's
  // own line, from where it was pressed to where it is, so a long bond end the arrow snaps to does
  // not pick another point; the side is the side of this line, the one the arrow bends from, that
  // point is on, so the two never disagree; coordinators #1174)
  if (side === undefined && o.swungPath?.length) {
    const path = o.swungPath, p0 = path[0], p1 = path[path.length - 1];
    const along = Math.hypot(p1.x - p0.x, p1.y - p0.y) > 1e-6 ? perp(norm(sub(p1, p0))) : left;
    let far: Vec | null = null, most = 0;
    for (const q of path) { const v = Math.abs(dot(sub(q, p0), along)); if (v > most) { most = v; far = q; } }
    const v = far ? dot(sub(far, tail), left) : 0;
    if (Number.isFinite(v) && v !== 0) side = Math.sign(v);
  }

  // which way it bends: as asked; else the way the lone pair points; else away from the structure
  let bend = side;
  if (bend === undefined && lean && Math.abs(dot(lean, left)) > 0.2) bend = Math.sign(dot(lean, left));
  if (bend === undefined) {
    const skip = new Set<number>();
    const pr = endPair(doc, from);
    if (pr) skip.add(pr[0]).add(pr[1]);
    const mid = { x: (tail.x + c1.x) / 2, y: (tail.y + c1.y) / 2 };
    const centre = localCentre(doc, mid, 1.6 * L, skip);
    bend = centre && Math.abs(dot(sub(centre, mid), left)) > 0.05 * L ? -Math.sign(dot(sub(centre, mid), left)) : 1;
  }
  // two bonds of one atom (C–H to C–C in an elimination, a π bond to the gap beside it in a
  // Diels–Alder): bend into the open angle between them
  const p0 = endPair(doc, from), p1 = endPair(doc, to);
  if (side === undefined && p0 && p1) {
    const shared = p0.find((x) => x === p1[0] || x === p1[1]);
    if (shared !== undefined) {
      const v = doc.atoms.get(shared)!;
      bend = dot(sub(v, tail), left) > 0 ? -1 : 1;
    }
  }
  const usual = bend ?? 1;
  const sides = side !== undefined ? [side] : [usual, -usual];
  const skip = endAtoms(doc, from, to);
  const lw = o.lineWidth ?? doc.style.arrowWidth ?? doc.style.lineWidth, hl = doc.style.arrowHeadLength ?? lw * 10;
  const starts = toDraw.length ? toDraw : arrowStarts(doc, m, from, c1, tail, lean, facing);
  // (from one of the atom's own bonds onto it: there is little room between them)
  const target = to.kind === 'atom' ? to.id : -1, by = from.kind === 'bond' ? from.id : -1, close = by >= 0 && !!p0?.includes(target);
  // (from an atom's lone pair onto one of its own bonds: a compact path, not a loop out past the structure)
  const ownPair = !!p1 && (from.kind === 'atom' ? p1.includes(from.id) : from.kind === 'pair' && p1.includes(pairOwner(doc, doc.shapes.get(from.id)!) ?? -1));
  const nearby = ownPair ? p1!.flatMap((id) => doc.neighbors(id).filter((n) => !p1!.includes(n.id)).map((n) => [doc.atoms.get(id)!, n] as const)) : [];
  const loops = (pts: Vec[], t: ArrowStart) => (ownPair && t.out ? 2 * Math.max(0, Math.max(...pts.map((p) => dot(sub(p, t.at), t.out!))) / L - 0.45)
    // (its head clear of the bonds beside that one)
    + 2 * Math.max(0, 1 - Math.min(L, ...pts.slice(-10).flatMap((p) => nearby.map(([a, b]) => distToSegment(p, a, b)))) / (0.25 * L)) : 0);
  const around = arrowHeads(doc, m, to, o.fishhook ? tail : null, close);
  // (not across another of the atom's bonds)
  const open = close ? around.filter((h) => !acrossBond(doc, target, by, h.at)) : around;
  const heads = open.length ? open : around;
  // (two fishhooks that make a bond meet where it forms)
  const meets = !!o.fishhook && to.kind === 'gap';
  /** Where a side's S or longer way round starts and what it points at (a new bond from the side it comes from). */
  const ends = (sd: number) => {
    const t0 = from.kind === 'bond' ? starts.reduce((x, y) => (dot(y.out!, left) * sd > dot(x.out!, left) * sd ? y : x)).at : tail;
    if (!p1) return { t0, end: c1 };
    return { t0, end: heads.reduce((x, y) => (dist(y.at, t0) < dist(x.at, t0) ? y : x)).at };
  };
  /** The way an arrow should set off: out from its lone pair, or straight off its bond on the side it bends to. */
  const departure = (sd: number): Vec | null => (from.kind !== 'bond' ? lean
    : starts.reduce((x, y) => (dot(y.out!, left) * sd > dot(x.out!, left) * sd ? y : x)).out);
  // one curve: every start, head and curl worth trying, scored by how it looks (cheap to work out),
  // then the best-looking ones checked for running into things
  let best: PushArrow | null = null, bestScore = Infinity, bestClash = Infinity;
  if (!o.s) {
    const tries: { t: ArrowStart; h: Vec; sweep: number; looks: number; small: boolean; tall: number; lean?: LeaningU }[] = [];
    // (any curl, where none points a head right at the atom)
    for (const loose of [false, true]) if (!tries.length) for (const t of starts) for (const h of heads) {
      const chordLen = dist(t.at, h.at);
      if (chordLen < (close ? 0.22 : 0.12) * L) continue;
      const along = angleOf(sub(h.at, t.at));
      const curl = usualSweep(chordLen / L);
      const small = chordLen < 0.8 * L;
      const headLen = 0.8 * (small ? Math.min(lw * SMALL_HEAD.length, hl) : hl);
      // (a short one is a U, taller than a circle's arc, so that it is nearly straight where its head is)
      const tallest = uShape(chordLen / L);
      // (too low for its line to show beyond its head)
      const low = (high: number) => !small ? 0 : 2 * Math.max(0, 1.7 - high / headLen);
      // a U that sets off straight from its lone pair or bond and comes in straight at what it points to
      // (the line still bends under the head, which so points short of the way the line ends: tried with the end turned to make up for it)
      // (from one of the atom's own bonds it may be a narrower hook: nearly straight out, one tight bend, nearly straight back to the atom)
      if (tallest > 1.02 && t.out && h.aim) for (const more of close || ownPair ? [0, 10, 20, 30] : [0]) for (const full of close || ownPair ? [tallest, 2.4, 3.4] : [tallest]) {
        const way = Math.sign(t.out.x * h.aim.y - t.out.y * h.aim.x);
        const u = leaningU(t.at, t.out, h.at, more ? fromAngle(angleOf(h.aim) + way * more * DEG) : h.aim, full, 1.7 * headLen);
        if (!u || u.wide <= (close ? 0.2 : ownPair ? 0.3 : 0.45) * L || (side !== undefined && u.side !== side)) continue;
        let looks = 0.35 * Math.abs(u.turn - (close || ownPair ? HOOK_TURN : curl)) / (90 * DEG) + 0.18 * chordLen / L + t.cost + h.cost + (to.kind === 'atom' ? 2.4 : 1.2) * past(u.miss, 0);
        if (close || ownPair) {
          // as drawn: which way its head points, how much line shows behind the head, and no farther out than it needs
          const line = arrowPath(spanArrow({ tail: t.at, head: h.at }, u.span), 24), seen = behindHead(line, headLen);
          // (its way back is long enough to show beyond the head, or it is a J, not a U)
          const back = Math.max(...line.map((p) => dot(sub(h.at, p), h.aim!)));
          looks += (close ? 7 : 5) * past(angleBetween(sub(h.at, seen.base), h.aim), 4) + 4 * Math.max(0, 0.75 - seen.line / L) + 1.5 * Math.max(0, chordLen / L - 0.62) + 2 * Math.max(0, u.reach / L - (close ? 0.8 : 0.75)) + (close ? 2.5 * Math.max(0, 1.9 - back / headLen) : 1.5 * Math.max(0, 1.7 - back / headLen));
        } else looks += 2 * Math.max(0, headLen * u.endCurve - 0.35) + 1.4 * past(u.lean, 25) + low(u.rise);
        if (u.side !== usual) looks += lean ? 0.08 : 0.2;
        tries.push({ t, h: h.at, sweep: 0, looks, small, tall: 1, lean: u });
      }
      // (from one of the atom's own bonds only those, unless none fits)
      if (close && !loose) continue;
      for (const tall of tallest > 1.02 ? [tallest, (1 + tallest) / 2] : [1]) {
        // how far a curl turns the head from the straight line, as drawn (from the head's base on the curve to its tip)
        const turned = (size: number) => size / 2 - Math.min(size / 2, headLen * endCurve(chordLen, size, tall)) / 2;
        const curls: [number, number][] = [];
        if (to.kind === 'atom' && h.aim && !loose) {
          // onto an atom: just the curls that point the head at its middle, or a hair off it
          const off = normAngle(angleOf(h.aim) - along), want = off > Math.PI ? off - 2 * Math.PI : off;
          for (const more of close ? [0, 8, -8, -16, -24, -32, -40] : [0, 6, -6, -14]) {
            const w = Math.abs(want) + more * DEG, most = (tall > 1 ? 215 : 230) * DEG;
            let lo = 25 * DEG, hi = most;
            if (w < turned(lo) || w > turned(hi)) continue;
            for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (turned(mid) < w) lo = mid; else hi = mid; }
            curls.push([lo, Math.sign(want) || 1]);
          }
        } else for (let deg = 45; deg <= (tall > 1 && !loose ? 195 : 225); deg += 15) for (const sg of [1, -1]) curls.push([deg * DEG, sg]);
        for (const [size, sg] of curls) {
          // (a sweep clockwise on the page bends to the right of the way it goes)
          if (side !== undefined && -sg !== side) continue;
          // the way it sets off, and the way its head points as drawn (from the head's base on the curve to its tip)
          const off = along - (sg * size) / 2;
          const inward = along + sg * turned(size);
          let looks = (tallest > 1.02 ? 0.1 : 0) + (tall < tallest ? 0.15 : 0) + 0.35 * Math.abs(size - curl) / (90 * DEG) + 0.18 * chordLen / L + t.cost + h.cost;
          // (too short to show its curve and its head)
          if (close) looks += 1.5 * Math.max(0, 0.6 - chordLen / L) + 1.5 * Math.max(0, chordLen / L - 0.62);
          // (a short one from its own bond leaves square to it and comes in right at the atom, or it looks tipped over)
          if (t.out) looks += close || ownPair ? 1.8 * past(angleBetween(fromAngle(off), t.out), 8) : 1.4 * past(angleBetween(fromAngle(off), t.out), 20) ** 2;
          if (h.aim) looks += close || ownPair ? 1.8 * past(angleBetween(fromAngle(inward), h.aim), 6) : h.pull * past(angleBetween(fromAngle(inward), h.aim), to.kind === 'atom' ? 0 : 15) ** 2;
          if (-sg !== usual) looks += lean ? 0.08 : 0.2;
          // (the line bending away under the head, which hides one of its barbs)
          looks += 2 * Math.max(0, headLen * endCurve(chordLen, size, tall) - 0.35) + (tallest > 1.02 ? low(0.5 * chordLen * tall * Math.tan(arcOfU(size, tall) / 4)) : 0);
          tries.push({ t, h: h.at, sweep: sg * size, looks, small, tall });
        }
      }
    }
    tries.sort((x, y) => x.looks - y.looks);
    const room = Math.max(...tries.map((x) => dist(x.t.at, x.h)), 0);
    const scene = clashScene(doc, m, padRect(boxOf([...starts.map((x) => x.at), ...heads.map((x) => x.at)]), room), o.addPair, from.kind === 'bond');
    // (the charge beside an atom makes way for the arrow, but a side where it needn't is better)
    const signs = close ? [...doc.shapes.values()].filter((q) => !q.hidden && !q.ole?.hidden && (q.symbol === 'Plus' || q.symbol === 'Minus') && !undrawn(doc, q)).map((q) => ({ x: (q.x1 + q.x2) / 2, y: (q.y1 + q.y2) / 2 })).filter((q) => dist(q, c1) < 1.2 * L) : [];
    // (two arrows from one bond look better one on each side)
    const others = from.kind === 'bond' ? otherArrows(doc).filter((r) => r.id !== o.self) : [];
    // (nor does one start under another's head)
    const beside = (p: Vec) => (others.some((r) => dist(r.pts[0], p) < 0.15 * L) ? 0.5 : 0) + (others.some((r) => r.heads && dist(r.head, p) < 0.35 * L) ? 0.8 : 0);
    for (const [i, x] of tries.entries()) {
      // (nothing further down can beat what was found)
      if (x.looks >= bestScore || i > 240) break;
      const shape = x.lean ? spanArrow({ tail: x.t.at, head: x.h }, x.lean.span) : uArrow(x.t.at, x.h, x.sweep, x.tall);
      const pts = arrowPath(shape, 28).slice(1, -1);
      const clash = pathClash(doc, m, pts, x.t.at, x.h, skip, { self: o.self, bond: from.kind === 'bond', meets, scene, limit: bestScore - x.looks });
      if (x.looks + clash >= bestScore) continue;
      const score = x.looks + clash + loops(pts, x.t) + beside(x.t.at) + (signs.some((q) => pts.some((w) => dist(w, q) < 0.3 * L)) ? 0.7 : 0) + 1.2 * crossings(doc, skip, [x.t.at, ...pts, x.h]) + (meets ? 0 : 1.5 * arrowsCrossed(doc, [x.t.at, ...pts, x.h], o.self)) + (to.kind === 'atom' ? 3 * headOnBonds(doc, to.id, c1, x.h, pts, hl) : 0);
      if (score < bestScore) { bestScore = score; bestClash = clash; best = { ...shape, start: x.t.end ?? from, ...(x.t.pair ? { pair: x.t.pair } : {}), ...(x.small ? { small: true } : {}) }; }
    }
  }
  // an S: asked for, or the only way round (one curve would run into the structure)
  // (not for a cramped one, whose head would hide in the second bend)
  // (unless its head would land on another arrow's)
  const onHead = (p: Vec) => !meets && otherArrows(doc).some((r) => r.id !== o.self && r.heads && dist(r.head, p) < 0.25 * L);
  const cramped = !!best && (close || (dist(best.tail, best.head) < 0.9 * L && !onHead(best.head)));
  if ((o.s || (bestClash > 0.3 && !cramped)) && !o.arcOnly) {
    let bestS: PushArrow | null = null, sScore = Infinity, sClash = Infinity;
    for (const sd of sides) {
      const { t0, end } = ends(sd);
      for (const c of o.keep?.length ? [o.keep.map((q) => ({ ...q }))] : sCandidates(t0, end, sd, from.kind === 'atom' || from.kind === 'pair' ? lean : null)) {
        const shaped = to.kind === 'atom' ? sToAtom(doc, m, t0, c1, c, to.id) : { head: end, bez: c };
        if (!shaped) continue;
        const pts = bezPoints({ tail: t0, head: shaped.head, bez: shaped.bez })!;
        const line = sampleBez(pts);
        const clash = pathClash(doc, m, line, t0, shaped.head, skip, { self: o.self, bond: from.kind === 'bond', meets }) + (to.kind === 'atom' ? 3 * headOnBonds(doc, to.id, c1, shaped.head, line, hl) : 0);
        // coming in along one of the atom's bonds hides the head in the bond
        const along = to.kind === 'atom' ? bondDirs(doc, to.id).reduce((t, b) => t + Math.max(0, dot(norm(sub(shaped.head, c1)), b) - Math.cos(55 * DEG)), 0) : 0;
        const off = slant(chordPoint(t0, shaped.head, shaped.bez[0]), t0, departure(sd));
        const score = clash + 3 * along + (sd !== usual ? 0.25 : 0) + 0.1 * Math.abs(Math.abs(shaped.bez[0].y) - 0.8) + 0.6 * off;
        if (score < sScore) { sScore = score; sClash = clash; bestS = { tail: t0, head: shaped.head, sweep: 0, bez: shaped.bez, start: from, ...(from.kind === 'atom' && toDraw[0]?.pair ? { pair: toDraw[0].pair } : {}) }; }
      }
    }
    // an S when asked for; otherwise only when it is clearly clearer than the best curve
    if (bestS && (o.s || !best || sClash < bestClash - 0.25)) { best = bestS; bestClash = sClash; }
  }
  // nearly straight: a gentle S shows better which electrons go where (as textbooks draw them), if it is as clear
  if (!o.s && !o.arcOnly && !o.fishhook && side === undefined && best && !best.bez && from.kind !== 'bond' && lean && to.kind === 'atom' && Math.abs(best.sweep) < NEARLY_STRAIGHT && dist(best.tail, best.head) > 0.9 * L) {
    let bestS: PushArrow | null = null, sScore = Infinity;
    for (const t of starts) for (const h of heads) {
      const chord = sub(h.at, t.at), len = Math.hypot(chord.x, chord.y), out = t.out ?? lean;
      if (!h.aim || len < 0.9 * L) continue;
      const a = norm(chord), n = perp(a), off1 = angleBetween(out, a), off2 = angleBetween(h.aim, a);
      // (off to one side as it leaves, and to the other as it arrives)
      if (dot(out, n) * dot(h.aim, n) <= 0 || off1 < 20 * DEG || off2 < 20 * DEG || off1 > 80 * DEG || off2 > 80 * DEG) continue;
      const path = [t.at, add(t.at, mul(out, 0.45 * len)), sub(h.at, mul(h.aim, 0.45 * len)), h.at], line = sampleBez(path);
      const clash = pathClash(doc, m, line, t.at, h.at, skip, { self: o.self, meets }) + 3 * headOnBonds(doc, to.id, c1, h.at, line, hl) + 1.2 * crossings(doc, skip, [t.at, ...line, h.at]) + 1.5 * arrowsCrossed(doc, [t.at, ...line, h.at], o.self);
      const score = clash + t.cost + h.cost + 0.5 * (Math.abs(off1 - 45 * DEG) + Math.abs(off2 - 45 * DEG)) + 0.18 * len / L;
      if (clash <= bestClash + 0.05 && h.cost < 0.3 && score < sScore) {
        sScore = score;
        bestS = { tail: t.at, head: h.at, sweep: 0, bez: [path[1], path[2]].map((q) => chordLocal(t.at, h.at, q)), start: t.end ?? from, ...(t.pair ? { pair: t.pair } : {}) };
      }
    }
    if (bestS) return bestS;
  }
  // still running into something: a longer way round, through a point or two off to one side
  if (bestClash > 0.3 && !cramped && !o.arcOnly && !o.keep?.length) {
    let bestD: PushArrow | null = null, dScore = Infinity, dClash = Infinity;
    for (const sd of sides) {
      const { t0, end } = ends(sd);
      for (const anchors of detourAnchors(t0, end, sd, L)) {
        const pts = throughPoints(anchors);
        const bez = pts.slice(1, -1).map((q) => chordLocal(t0, end, q));
        const shaped = to.kind === 'atom' ? sToAtom(doc, m, t0, c1, pts.slice(1, -1).map((q) => chordLocal(t0, c1, q)), to.id) : { head: end, bez };
        if (!shaped) continue;
        const path = bezPoints({ tail: t0, head: shaped.head, bez: shaped.bez })!;
        const clash = pathClash(doc, m, sampleBez(path, 10 * (anchors.length - 1)), t0, shaped.head, skip, { self: o.self, bond: from.kind === 'bond', meets });
        // the shortest way round that is clear, on the usual side
        const length = sampleBez(path, 16).reduce((t, q, i, a) => (i ? t + dist(q, a[i - 1]) : t), 0) / Math.max(dist(t0, shaped.head), 1e-6);
        const score = clash + 0.15 * length + (sd !== usual ? 0.25 : 0);
        if (score < dScore) { dScore = score; dClash = clash; bestD = { tail: t0, head: shaped.head, sweep: 0, bez: shaped.bez, start: from, ...(from.kind === 'atom' && toDraw[0]?.pair ? { pair: toDraw[0].pair } : {}) }; }
      }
    }
    if (bestD && dClash < bestClash - 0.25) return bestD;
  }
  return best;
}

/** Somewhere an arrow may start: the point, the way it should set off, and how much worse than the best it is. */
interface ArrowStart { at: Vec; out: Vec | null; cost: number; end?: PushEnd; pair?: PushArrow['pair'] }

/** An atom's unpaired electrons: a doublet's one, a triplet's two (a singlet's two are a lone pair). */
export const unpairedOn = (doc: Doc, id: number): number => ({ doublet: 1, triplet: 2, singlet: 0 })[doc.atoms.get(id)?.radical ?? 'singlet'];

/** A way (an angle) turned to straight up, down, left or right when it is within a few degrees of it, so a pair there isn't drawn all but level. */
export const nearSide = (t: number): number => { const s = Math.round(t / (90 * DEG)) * 90 * DEG; return Math.abs(t - s) < 8 * DEG ? s : t; };

/**
 * Which way the one lone pair of an sp2 or sp atom points: midway between its two bonds on the outside (pyridine's
 * nitrogen, an imine's), or straight on from its triple bond (a nitrile's). Null for any other.
 */
export function hybridPair(doc: Doc, id: number): Vec | null {
  const bonds = (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!);
  if (bonds.length === 1 && bonds[0].order === 3) { const [d] = bondDirs(doc, id); return d ? mul(d, -1) : null; }
  if (bonds.length !== 2 || !bonds.some((b) => b.order === 2 || b.order === 1.5) || bonds.some((b) => b.order > 2)) return null;
  const [p, q] = bondDirs(doc, id), out = p && q ? { x: -p.x - q.x, y: -p.y - q.y } : { x: 0, y: 0 };
  // (two double bonds in a line have no outside)
  return Math.hypot(out.x, out.y) > 0.3 ? norm(out) : null;
}

/**
 * Places round an atom to draw the lone pair an arrow to `c1` starts from, those facing it first, in standard
 * orientation (lone-pairs.ts): square to a letter on a side that is open, or at 90° to its own bond where the arrow
 * goes to that bond; else in the middle of the space between two bonds, astride the point of a
 * carbon's corner. At the end of a chain a carbon's may be where another bond would go too. Never inside a corner or
 * a ring when there is room outside it.
 */
function pairStarts(doc: Doc, m: Measure, id: number, c1: Vec): ArrowStart[] {
  const a = doc.atoms.get(id)!;
  const L = doc.style.bondLength;
  const taken = [...doc.shapes.values()].filter((s) => s.kind === 'symbol' && !s.hidden && !s.ole?.hidden && dist(shapeCentre(s), a) < 0.8 * L && pairOwner(doc, s) === id).map(shapeCentre);
  const around = [...bondDirs(doc, id), ...labelParts(doc, withoutCharge(m), id), ...taken.map((p) => norm(sub(p, a)))];
  const want = norm(sub(c1, a));
  const way = (d: Vec) => ({ d, open: around.length ? Math.min(...around.map((x) => angleBetween(d, x))) : Math.PI, off: angleBetween(d, want) });
  const walls = around.map((d) => normAngle(angleOf(d))).sort((x, y) => x - y);
  const spaces = walls.map((from, i) => ({ from, width: walls.length === 1 ? 2 * Math.PI : normAngle(walls[(i + 1) % walls.length] - from) }));
  const bonds = bondDirs(doc, id), wide = Math.max(0, ...spaces.map((x) => x.width));
  const inside = (d: Vec) => bonds.length === 2 && angleBetween(d, bonds[0]) + angleBetween(d, bonds[1]) < 160 * DEG;
  // (`more`: how much less good a place is than the first choice)
  let sides: { d: Vec; more: number }[] = [], own = false;
  if (m.atomBoxes(a).length || !walls.length) {
    const to = bonds.length ? bonds.reduce((x, y) => (angleBetween(y, want) < angleBetween(x, want) ? y : x)) : null;
    const square = [-90, 0, 90, 180].map((d) => fromAngle(d * DEG)).filter((d) => way(d).open > 55 * DEG);
    const across = to && bonds.length < 3 ? [90, -90].map((d) => fromAngle(angleOf(to) + d * DEG)).filter((d) => way(d).open > 70 * DEG) : [];
    // (onto its own bond: at 90° to it on either side, square to the letter where the rest of its label is in the way there)
    const side = (d: Vec) => Math.sign(Math.round(dot(d, perp(to!)) * 10));
    own = !!to && across.length > 0 && angleBetween(to, want) < 25 * DEG && dist(c1, a) < L;
    const used = own ? [...across.map((d) => ({ d, more: 0 })), ...square.filter((d) => side(d) && !across.some((x) => side(x) === side(d))).map((d) => ({ d, more: 0.45 }))]
      : square.map((d) => ({ d, more: 0 }));
    // (a ring N–H has no other room on one side)
    sides = used.map((x) => ({ d: x.d, more: x.more + (inside(x.d) ? 0.6 : 0) }));
    if (bonds.length === 2 && labelParts(doc, withoutCharge(m), id).length) pushAll(sides, spaces.map((x) => fromAngle(x.from + x.width / 2)).filter((d) => inside(d)).map((d) => ({ d, more: 0 })));
    const bent = hybridPair(doc, id);
    if (bent) sides = [{ d: bent, more: 0 }];
    // (to another atom: tilted toward it where an arrow from a side would have to go a long way round)
    if (!own) pushAll(sides, Array.from({ length: 24 }, (_, k) => fromAngle(k * 15 * DEG)).filter((d) => !sides.some((x) => angleBetween(d, x.d) < 10 * DEG) && !inside(d) && way(d).open > 60 * DEG).map((d) => ({ d, more: bent && bonds.length === 2 ? 0.3 : 0.12 })));
  }
  const middles = sides.length ? [] : spaces.filter((x) => x.width > wide - 30 * DEG).map((x) => ({ d: fromAngle(x.from + x.width / 2), more: 0 }));
  const ends = !sides.length && walls.length === 1 ? [90, 120, 240, 270].map((d) => ({ d: fromAngle(walls[0] + d * DEG), more: 0 })) : [];
  const standard = [...sides, ...middles, ...ends].map((x) => ({ ...way(x.d), more: x.more })).filter((w) => w.open > 44 * DEG);
  // (crowded all round: the most open way there is)
  const ways = standard.length ? standard : Array.from({ length: 24 }, (_, k) => way(fromAngle(k * 15 * DEG))).map((w) => ({ ...w, more: 0 }));
  const clear = ways.filter((w) => w.open > 44 * DEG);
  return (clear.length ? clear : ways.sort((x, y) => y.open - x.open).slice(0, 1))
    .sort((x, y) => x.off - y.off).slice(0, 12)
    .flatMap(({ d, open, more, off }) => {
      const at = symbolAt(doc, m, id, d, PAIR_SIZE), turn = Math.sign(d.x * want.y - d.y * want.x);
      // (past the end of a wide label it would look like no pair of the atom's)
      const cost = more + 0.3 * Math.max(0, 1 - open / (75 * DEG)) + 0.6 * Math.max(0, dist(at, a) / L - 0.65);
      // (from one well round from where it goes the arrow may set off a little toward that, for a rounder curve)
      return (own && off > 80 * DEG && off < 100 * DEG ? [0, 25, 45] : [0]).map((t) => { const out = fromAngle(angleOf(d) + turn * t * DEG); return { at: add(at, mul(out, pairGap(doc, 2 * PAIR_HALF))), out, cost, pair: { at, dir: d } }; });
    });
}

/** A radical's unpaired electron, where its dot is drawn with no symbol of its own (one read from a SMILES or molfile). */
function radicalStarts(doc: Doc, m: Measure, id: number): ArrowStart[] {
  const a = doc.atoms.get(id)!;
  // (the dot of a radical cation's or anion's symbol, drawn at the symbol's first point: left on any side but toward its sign)
  const ion = radicalSigns(doc, a).find((s) => (s.symbol === 'RadicalCation' || s.symbol === 'RadicalAnion') && !s.hidden && !s.ole?.hidden);
  if (ion) {
    const p = { x: ion.x1, y: ion.y1 }, sign = norm(sub({ x: ion.x2, y: ion.y2 }, p));
    const ways = dotWays(dist(p, a) > 1e-6 ? norm(sub(p, a)) : mul(sign, -1)).filter((d) => angleBetween(d, sign) > 60 * DEG);
    // (the dot is drawn two ninths as big as the symbol is long)
    const gap = pairGap(doc, (4 * dist(p, { x: ion.x2, y: ion.y2 })) / 9);
    return ways.map((d) => ({ at: add(p, mul(d, gap)), out: d, cost: 0 }));
  }
  return radicalDotSpots(doc, a, m.atomBoxes(a).map((b) => ({ x1: b.x1 - a.x, y1: b.y1 - a.y, x2: b.x2 - a.x, y2: b.y2 - a.y })), doc.style.labelSize * (a.s ?? 1)).map((p) => {
    return dotWays(norm(sub(p, a))).map((d) => ({ at: add(p, mul(d, pairGap(doc, 0))), out: d, cost: 0 }));
  }).flat();
}

/**
 * The electrons of an atom an arrow to `c1` starts from: the lone pairs, dots or signs drawn on it
 * (`facing`, the one facing `c1` first), or where the arrow starts when none is drawn (`toDraw`: at a
 * lone pair to be drawn for it, beside its minus charge, or at a radical's own dot). A drawn lone pair
 * is always used, even one facing away. Without `addPair`, whatever electrons are drawn facing `c1`.
 */
function electronsToward(doc: Doc, m: Measure, id: number, c1: Vec, o: Pick<PushOpts, 'addPair' | 'fishhook'> & { way?: Vec }): { facing: Shape[]; toDraw: ArrowStart[] } {
  const a = doc.atoms.get(id)!;
  // (a lone pair picked before it is drawn: that one, wherever the arrow goes)
  if (o.way && o.addPair) {
    const dot = !!o.fishhook && unpairedOn(doc, id) > 0, at = symbolAt(doc, m, id, o.way, dot ? DOT_SIZE : PAIR_SIZE), pair = { at, dir: o.way, ...(dot ? { dot } : {}) };
    return { facing: [], toDraw: (dot ? dotWays(o.way) : [o.way]).map((out) => ({ at: add(at, mul(out, pairGap(doc, dot ? 0 : 2 * PAIR_HALF))), out, cost: 0, pair })) };
  }
  const want = norm(sub(c1, a));
  const on = pairsOn(doc, id);
  const dots = on.filter((s) => s.symbol === 'Electron'), drawn = on.filter(isLonePair), signs = on.filter((s) => s.symbol === 'CircleMinus');
  let use = o.fishhook && dots.length ? dots : o.fishhook === false && drawn.length ? drawn
    // (a full arrow moves a pair: never one dot, a radical's)
    : o.fishhook === false && dots.length === 1 ? signs : on;
  if (o.addPair) {
    if (o.fishhook && !dots.length && unpairedOn(doc, id)) return { facing: [], toDraw: radicalStarts(doc, m, id) };
    use = o.fishhook && dots.length ? dots : drawn.length ? drawn : arrowRules.fromMinus ? signs : [];
  }
  const pairs = use.map((s) => ({ s, d: norm(sub(shapeCentre(s), a)) })).sort((x, y) => dot(y.d, want) - dot(x.d, want));
  const near = pairs.filter((x) => dot(x.d, want) > Math.cos(110 * DEG));
  // (no atom has more than four; a crafted file could pile up hundreds)
  const facing = (near.length || !o.addPair ? near : pairs).slice(0, 8).map((x) => x.s);
  if (facing.length || !o.addPair) return { facing, toDraw: [] };
  if (a.charge < 0 && arrowRules.fromMinus) return { facing, toDraw: minusStarts(doc, m, id) };
  return { facing, toDraw: pairsMissing(doc, id) ? pairStarts(doc, m, id, c1) : [] };
}

/**
 * Where an arrow drawn by hand (freehand, or through points) starts from an atom, going toward
 * `toward`: at the electrons a dragged arrow would start from (electronsToward), with the lone pair
 * to draw for it (PushArrow.pair) when none is drawn. Null for another end, or an atom with neither.
 */
export function handStart(doc: Doc, m: Measure, from: PushEnd, toward: Vec, fishhook: boolean): { tail: Vec; start: PushEnd; pair?: PushArrow['pair'] } | null {
  if (from.kind !== 'atom' || !doc.atoms.has(from.id)) return null;
  const { facing, toDraw } = electronsToward(doc, m, from.id, toward, { addPair: true, fishhook, way: from.way });
  if (facing.length) return { tail: besidePair(doc, facing[0], toward).at, start: { kind: 'pair', id: facing[0].id } };
  if (!toDraw.length) return null;
  const s = toDraw.reduce((x, y) => (dist(y.at, toward) + y.cost * doc.style.bondLength < dist(x.at, toward) + x.cost * doc.style.bondLength ? y : x));
  return { tail: s.at, start: from, ...(s.pair ? { pair: s.pair } : {}) };
}

/** Beside an atom's minus sign, where it is drawn plain in or by its label: above it, to its right and between. */
function minusStarts(doc: Doc, m: Measure, id: number): ArrowStart[] {
  const a = doc.atoms.get(id)!;
  const L = doc.style.bondLength;
  // (a sign of its own, moved off the label; else the highest part of a label; a bare carbon's stands where symbolSpot puts one)
  const own = [...doc.shapes.values()].find((s) => (s.symbol === 'Minus' || s.symbol === 'RadicalAnion') && a.hideCharge && !s.hidden && !s.ole?.hidden && (s.pin ? s.pin.on === 'atom' && s.pin.ref[0] === id : symbolOwner(doc, s) === id));
  const boxes = m.atomBoxes(a);
  // (a radical anion's symbol has its sign at its second point, past its dot)
  const half = own?.symbol === 'RadicalAnion' ? (4 * dist({ x: own.x1, y: own.y1 }, { x: own.x2, y: own.y2 })) / 9 : 0;
  const b = own && half ? { x1: own.x2 - half, y1: own.y2 - half, x2: own.x2 + half, y2: own.y2 + half } : own ? { x1: Math.min(own.x1, own.x2), y1: Math.min(own.y1, own.y2), x2: Math.max(own.x1, own.x2), y2: Math.max(own.y1, own.y2) } : boxes.length > 1 ? boxes.reduce((x, y) => (y.y1 + y.y2 < x.y1 + x.y2 ? y : x)) : null;
  const c = b ? { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 } : boxes.length ? { x: boxes[0].x2, y: boxes[0].y1 } : symbolSpot(doc, m, id, [], 4).at;
  return [-90, -45, 0, -135, 45].map((deg) => {
    const d = fromAngle(deg * DEG);
    return { at: add(c, mul(d, (b ? labelReach(c, [b], d) : 0.16 * L) + (arrowGaps.start ?? 0.05 * L))), out: d, cost: 0 };
  });
}

/** How far an angle is past what is let go (in degrees), in units of 60°. */
const past = (angle: number, free: number): number => Math.max(0, angle - free * DEG) / (60 * DEG);

/**
 * The usual curl of a mechanism arrow for its length in bond lengths: short ones are nearly half
 * circles or more, long ones are shallow.
 */
function usualSweep(length: number): number {
  const at = [[0.4, 195], [0.85, 165], [1.45, 115], [2.6, 100], [4, 80]] as const;
  if (length <= at[0][0]) return at[0][1] * DEG;
  for (let i = 1; i < at.length; i++) {
    const [x0, y0] = at[i - 1], [x1, y1] = at[i];
    if (length <= x1) return (y0 + ((y1 - y0) * (length - x0)) / (x1 - x0)) * DEG;
  }
  return at[at.length - 1][1] * DEG;
}

/**
 * How much taller than a circle's arc a curved arrow is drawn, for the length between its ends in bond
 * lengths: a short one is a U (half an ellipse on end), whose head stands clear of its line; a long one is a circle's arc.
 */
const uShape = (length: number): number => 1 + 0.6 * Math.max(0, Math.min(1, (1.35 - length) / 0.6));

/** The angle of the circle's arc that, made `tall` times as tall, turns through `size` in all. */
const arcOfU = (size: number, tall: number): number => 2 * Math.atan2(Math.sin(size / 2), tall * Math.cos(size / 2));

/** How sharply such an arrow bends at its ends (1 over the radius there). */
function endCurve(chord: number, size: number, tall: number): number {
  const a = arcOfU(size, tall) / 2, c = Math.cos(a), s = Math.sin(a);
  return ((2 * s) / chord) * tall / (c * c + tall * tall * s * s) ** 1.5;
}

/** The arrow that turns through `sweep` in all, `tall` times as tall as a circle's arc: along an ellipse, unless that is a circle. */
function uArrow(tail: Vec, head: Vec, sweep: number, tall: number): Pick<PushArrow, 'tail' | 'head' | 'sweep' | 'bez' | 'ellipse'> {
  const arc = arcOfU(Math.abs(sweep), tall) * Math.sign(sweep);
  const span = tall > 1.02 ? arcSpan({ tail, head, sweep: arc }) : null;
  if (!span) return { tail, head, sweep };
  const r = spanArrow({ tail, head }, { ...span, top: mul(span.top, tall) });
  return r.bez ? r : { tail, head, sweep };
}

/** An arrow between two species that turns through less than this in all is nearly straight. */
const NEARLY_STRAIGHT = 62 * DEG;

/** How far an arrow from one of an atom's own bonds onto the atom turns in all: square off the bond, then back at the atom at a slant. */
const HOOK_TURN = 150 * DEG;

/** Where the base of an arrow's head sits on its line (its head goes from there to the tip, so that is the way it points), and how much line shows behind it. */
function behindHead(path: Vec[], headLen: number): { base: Vec; line: number } {
  const tip = path[path.length - 1];
  let i = path.length - 2;
  while (i > 0 && dist(path[i], tip) < headLen) i--;
  const p = path[i], q = path[i + 1], d0 = dist(p, tip), d1 = dist(q, tip);
  const f = d0 > d1 ? Math.max(0, Math.min(1, (d0 - headLen) / (d0 - d1))) : 0;
  const base = add(p, mul(sub(q, p), f));
  let line = dist(p, base);
  for (let k = 1; k <= i; k++) line += dist(path[k - 1], path[k]);
  return { base, line };
}

interface LeaningU { span: ArcSpan; side: number; turn: number; lean: number; rise: number; reach: number; wide: number; miss: number; endCurve: number }

/**
 * The arc of an ellipse that leaves `tail` just the way `out` points and reaches `head` just the way `aim` points,
 * leaning if it must, `tall` times as full as a circle's (a narrow U at least `least` high): null where they don't face each other round one bend of 40° to 180°. `miss`: how far off `aim` its head points.
 */
function leaningU(tail: Vec, out: Vec, head: Vec, aim: Vec, tall: number, least: number): LeaningU | null {
  const chord = sub(head, tail), half = mul(chord, 0.5), mid = add(tail, half), n = perp(norm(chord));
  const turn = angleBetween(out, aim), side = Math.sign(dot(out, n));
  // (nearly back the way it came: its sides run level, and the head may be a little off)
  const level = turn > 170 * DEG;
  if (!side || turn < 40 * DEG || (dot(aim, n) * side > 0 && !level)) return null;
  let top: Vec, angle: number, rise: number, reach: number, endCurve: number, wide = 2 * Math.hypot(half.x, half.y);
  if (level) {
    // half an ellipse: its sides run the way it sets off (a hair less than half, so that which way round it goes can be told from its ends)
    angle = 89.5 * DEG;
    // (as far past the end that is farther out as a level one's top would be)
    const w = Math.abs(dot(half, perp(out))), off = Math.abs(dot(half, out)), past = Math.max(0.85 * tall * w, Math.min(least, 2.6 * w));
    wide = 2 * w;
    const high = Math.sqrt(past * past + 2 * past * off);
    top = mul(out, high);
    rise = past;
    reach = past + Math.max(0, dot(chord, out));
    endCurve = w / (high * high);
  } else {
    // the lines it leaves and comes in along meet at x, beyond the top
    const det = out.x * aim.y - out.y * aim.x;
    const s = (chord.x * aim.y - chord.y * aim.x) / det, r = (out.x * chord.y - out.y * chord.x) / det;
    if (!(s > 0 && r > 0) || Math.max(s, r) > 3 * Math.min(s, r)) return null;
    angle = arcOfU(turn, tall) / 2;
    const w = Math.cos(angle);
    top = mul(sub(add(tail, mul(out, s)), mid), w / (1 + w));
    rise = Math.abs(dot(top, n));
    // (how far it goes the way it set off, along the same curve as a weighted Bézier)
    reach = 0;
    for (let k = 1; k < 12; k++) {
      const t = k / 12, b1 = 2 * t * (1 - t) * w, b2 = t * t;
      reach = Math.max(reach, (b1 * s + b2 * dot(chord, out)) / ((1 - t) * (1 - t) + b1 + b2));
    }
    endCurve = (s * Math.abs(det)) / (2 * w * w * r * r);
  }
  if (!(Math.hypot(top.x, top.y) > 1e-6)) return null;
  return { span: { mid, half, top, angle }, side, turn, lean: angleBetween(top, mul(n, side)), rise, reach, wide, miss: level ? Math.PI - turn : 0, endCurve };
}

/** The middle of the part of a bond that shows between its atoms' labels (of C=O, nearer the C than the O). */
function shownMiddle(doc: Doc, m: Measure, id: number): Vec {
  const b = doc.bonds.get(id)!;
  const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
  const u = norm(sub(q, p));
  const reach = (a: Atom, d: Vec) => Math.min(dist(p, q) / 2, labelReach(a, m.atomBoxes(a), d));
  // (no farther off the middle than an arrow drawn there, beside the bond's lines, is still read as the bond's: pushEndAt)
  const L = doc.style.bondLength;
  const most = Math.min(0.2 * L, Math.sqrt(Math.max(0, (0.27 * L) ** 2 - bondGap(L) ** 2)));
  return add(bondMiddle(doc, m, id), mul(u, Math.max(-most, Math.min(most, (reach(p, u) - reach(q, mul(u, -1))) / 2))));
}

/** How far a bond's drawn lines reach either side of its middle as drawn (bondMiddle). */
function bondHalfWidth(doc: Doc, b: Bond): number {
  const gap = doubleBondGap({ ...doc.style, ...bondWidths(doc.style, b) });
  if (drawnDouble(b)) return gap / 2;
  if (b.order === 3 && (b.display ?? 'solid') === 'solid') return b.sigma ? gap / 2 : gap;
  return 0;
}

/** Whether another bond of an atom lies between its bond `bond` and the point `p`, the short way round the atom. */
function acrossBond(doc: Doc, id: number, bond: number, p: Vec): boolean {
  const a = doc.atoms.get(id)!, b = doc.bonds.get(bond)!, far = b.a1 === id ? b.a2 : b.a1;
  const from = angleOf(sub(doc.atoms.get(far)!, a));
  // (each angle from the bond, −180° to 180°)
  const turn = (q: Vec) => { const t = normAngle(angleOf(sub(q, a)) - from); return t > Math.PI ? t - 2 * Math.PI : t; };
  const to = turn(p);
  return doc.neighbors(id).some((n) => { if (n.id === far) return false; const t = turn(n); return Math.sign(t) === Math.sign(to) && Math.abs(t) < Math.abs(to); });
}

/** The two ways straight off a bond (or the gap of a new one). */
function offBond(doc: Doc, e: PushEnd): [Vec, Vec] {
  const [q1, q2] = endPair(doc, e)!.map((id) => doc.atoms.get(id)!);
  const n = perp(norm(sub(q2, q1)));
  return [n, mul(n, -1)];
}

/** The space between a bond's line and an arrow that starts from it: enough to see (Settings can set it), but near enough that the arrow is still read as the bond's (pushEndAt). */
const bondGap = (L: number): number => Math.min(0.2 * L, arrowGaps.start ?? 0.13 * L);

/** Either side of a bond's middle as drawn: the way there, and where an arrow from the bond starts and one to it ends. */
export function besideBond(doc: Doc, m: Measure, id: number): { way: Vec; start: Vec; head: Vec }[] {
  const e = { kind: 'bond', id } as const, heads = arrowHeads(doc, m, e, null);
  return arrowStarts(doc, m, e, { x: 0, y: 0 }, { x: 0, y: 0 }, null, []).map((s, k) => ({ way: s.out!, start: s.at, head: heads[k].at }));
}

/** How far from the middle of a lone pair (or sign) `size` across an arrow starts; from a single electron's dot (0) past its edge by as much as from a bond's line, or the arrow hides it. */
const pairGap = (doc: Doc, size: number): number => {
  const L = doc.style.bondLength, edge = size ? size / 2 : RADICAL_DOT;
  return edge + (arrowGaps.start ?? (size ? 0.05 : 0.13) * L);
};

/**
 * Just outside a drawn lone pair's dots (or a radical's dot, or a circled charge), away from its
 * atom, and the way that is; for one on no atom, toward `to`.
 */
function besidePair(doc: Doc, pair: Shape, to: Vec): { at: Vec; out: Vec } {
  const owner = pairOwner(doc, pair);
  const pc = shapeCentre(pair);
  let out = owner !== null ? norm(sub(pc, doc.atoms.get(owner)!)) : norm(sub(to, pc));
  // (straight off its two dots, which face the middle of a two-letter symbol rather than the atom's own place)
  if (owner !== null && isLonePair(pair)) { const n = perp(norm({ x: pair.x2 - pair.x1, y: pair.y2 - pair.y1 })), k = dot(n, out); if (Math.abs(k) > Math.cos(45 * DEG)) out = mul(n, Math.sign(k)); }
  // (a single electron is a dot: the arrow leaves it whichever way it goes, only not back through the atom)
  if (owner !== null && pair.symbol === 'Electron') out = dotWays(out).reduce((x, y) => (dot(y, sub(to, pc)) > dot(x, sub(to, pc)) + 1e-9 ? y : x));
  return { at: add(pc, mul(out, pairGap(doc, pair.symbol === 'Electron' ? 0 : Math.hypot(pair.x2 - pair.x1, pair.y2 - pair.y1)))), out };
}

/** The ways an arrow may leave a single electron's dot, which its atom is behind: straight out first, then up to 90° to either side. */
const dotWays = (out: Vec): Vec[] => [0, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75, 90, -90].map((t) => fromAngle(angleOf(out) + t * DEG));

/**
 * Where an arrow may start: beside the middle of its bond as drawn, on either side; at any of the
 * drawn lone pairs of its atom that don't face away from where it goes (`from` is the one that
 * faces it best); else at `tail`.
 */
function arrowStarts(doc: Doc, m: Measure, from: PushEnd, c1: Vec, tail: Vec, lean: Vec | null, facing: Shape[]): ArrowStart[] {
  const L = doc.style.bondLength;
  if (from.kind === 'bond') {
    const mid = shownMiddle(doc, m, from.id), half = bondHalfWidth(doc, doc.bonds.get(from.id)!);
    return offBond(doc, from).map((n) => ({ at: add(mid, mul(n, half + bondGap(L))), out: n, cost: 0 }));
  }
  // (from a single electron the arrow sets off from the dot itself, whichever way it leaves)
  if (facing.some((s) => s.symbol === 'Electron')) {
    return facing.flatMap((s, i): ArrowStart[] => {
      const at = besidePair(doc, s, c1), owner = pairOwner(doc, s), pc = shapeCentre(s), end = { kind: 'pair', id: s.id } as const, cost = i ? 0.15 : 0;
      if (s.symbol !== 'Electron' || owner === null) return [{ ...at, cost, end }];
      const gap = dist(at.at, pc);
      return dotWays(norm(sub(pc, doc.atoms.get(owner)!))).map((out) => ({ at: add(pc, mul(out, gap)), out, cost, end }));
    });
  }
  // (one well round to the side of its atom from where the arrow goes only where one facing there won't do: its arrow
  // swings out wide, across where the next one goes)
  const aside = (s: Shape) => {
    const owner = pairOwner(doc, s), a = owner === null ? null : doc.atoms.get(owner);
    return a ? Math.max(0, Math.cos(50 * DEG) - dot(norm(sub(shapeCentre(s), a)), norm(sub(c1, a)))) : 0;
  };
  // (the first is the one `from` names)
  return facing.length < 2 ? [{ at: tail, out: lean, cost: 0 }]
    : facing.map((s, i) => ({ ...besidePair(doc, s, c1), cost: i ? 0.15 + aside(s) : 0, end: { kind: 'pair', id: s.id } as const }));
}

/**
 * Where an arrow's head may go: all round an atom, just clear of its label and out of the way of
 * its bonds, pointing at its middle; beside the middle of a bond on either side; or in the gap of
 * a new bond (a fishhook's a little toward where it comes `from`, so the two that make a bond meet
 * without covering each other). `aim`: the way it should point there, and `pull`: how much that matters.
 */
function arrowHeads(doc: Doc, m: Measure, to: PushEnd, from: Vec | null, close = false): { at: Vec; aim: Vec | null; pull: number; cost: number }[] {
  const L = doc.style.bondLength;
  if (to.kind === 'point' || to.kind === 'pair') return [{ at: centreOf(doc, to), aim: null, pull: 0, cost: 0 }];
  if (to.kind === 'atom') {
    const c = aimPoint(doc, m, to.id);
    const bonds = bondDirs(doc, to.id);
    // (the rest of its label: its hydrogens, a charge after them)
    const at = doc.atoms.get(to.id)!, others = m.atomBoxes(at).filter((b) => b.x1 > at.x || b.x2 < at.x || b.y1 > at.y || b.y2 < at.y);
    const beyond = behindLabel(doc, m, to.id);
    return Array.from({ length: 24 }, (_, k) => {
      const d = fromAngle(k * 15 * DEG);
      // (along one of the atom's bonds the head would hide in it)
      const hides = bonds.reduce((t, b) => t + Math.max(0, dot(d, b) - Math.cos((close ? 45 : 50) * DEG)), 0);
      const off = stopAt(doc, m, to.id, d, 'end', c);
      // (at the far end of a long label, or by its hydrogens, it would point at the wrong part of it)
      const by = others.length ? Math.min(...others.map((b) => dist(add(c, mul(d, off)), { x: Math.max(b.x1, Math.min(b.x2, c.x + d.x * off)), y: Math.max(b.y1, Math.min(b.y2, c.y + d.y * off)) }))) : Infinity;
      const wrong = Math.max(0, 1 - by / (0.3 * L));
      return { at: add(c, mul(d, off)), aim: mul(d, -1), pull: close ? 2.4 : 1.6, cost: (close ? 6 : 2.5) * hides + 1.5 * wrong + (beyond(d) ? 1.5 : 0) + 0.8 * Math.max(0, off / L - 0.65) };
    });
  }
  const [q1, q2] = endPair(doc, to)!.map((id) => doc.atoms.get(id)!);
  if (to.kind === 'gap') {
    const mid = centreOf(doc, to), along = norm(sub(q2, q1));
    const short = from ? 0.1 * L * Math.sign(dot(sub(from, mid), along)) : 0;
    return offBond(doc, to).map((n) => {
      // (a new bond to a labelled atom, PdLn…: point at the open part of the gap, clear of the label)
      const at = clearOfLabels(doc, m, add(add(mid, mul(along, short)), mul(n, 0.06 * L)), q1, q2, [to.a1, to.a2]);
      return { at, aim: mul(n, -1), pull: 0.4, cost: 0 };
    });
  }
  const mid = shownMiddle(doc, m, to.id), half = bondHalfWidth(doc, doc.bonds.get(to.id)!);
  return offBond(doc, to).map((n) => ({ at: add(mid, mul(n, half + doc.style.lineWidth / 2 + headGap(doc))), aim: mul(n, -1), pull: 0.8, cost: 0 }));
}

/**
 * Ways round to try between two points: through one point off to side `sd` of the middle, or
 * through two (a third and two thirds of the way along), the same distance off to one side or one each way,
 * at a few distances (in bond lengths).
 */
function detourAnchors(t0: Vec, end: Vec, sd: number, L: number): Vec[][] {
  const u = sub(end, t0), n = mul(perp(norm(u)), sd);
  const at = (f: number, k: number) => add(add(t0, mul(u, f)), mul(n, k * L));
  const out: Vec[][] = [];
  for (const k of [0.8, 1.3, 1.8, 2.4]) out.push([t0, at(0.5, k), end]);
  for (const k of [1, 1.6, 2.2]) {
    out.push([t0, at(1 / 3, k), at(2 / 3, k), end]);
    out.push([t0, at(1 / 3, k), at(2 / 3, -k), end]);
  }
  return out;
}

/**
 * S shapes to try between two points: the first control point off to side `sd` (or along the way
 * a lone pair points), the second off to the other side, at a few sizes.
 */
function sCandidates(t0: Vec, end: Vec, sd: number, lean: Vec | null): Vec[][] {
  const out: Vec[][] = [];
  // (a cubic bends out about a third as far as its control points)
  for (const k of [0.6, 0.85, 1.1]) {
    for (const a of [0.2, 0.35]) {
      out.push([{ x: a, y: sd * k }, { x: 1 - a, y: -sd * k }]);
    }
  }
  // leaving the way the lone pair points
  if (lean) {
    const chord = dist(t0, end);
    for (const k of [0.6, 0.9]) {
      const c1 = chordLocal(t0, end, add(t0, mul(lean, k * chord)));
      // (only where that makes a real bend, to the side asked for)
      if (Math.sign(c1.y) !== sd || Math.abs(c1.y) < 0.45) continue;
      out.push([c1, { x: 1 - Math.max(0.2, c1.x), y: -c1.y }]);
    }
  }
  return out;
}

/**
 * An S ending on an atom: the head stops short of the atom (clear of its label) where the curve
 * comes in, with its control points kept where they are on the page.
 */
function sToAtom(doc: Doc, m: Measure, t0: Vec, c1: Vec, bez: Vec[], id: number): { head: Vec; bez: Vec[] } | null {
  const ctrl = bez.map((q) => chordPoint(t0, c1, q));
  const last = ctrl[ctrl.length - 1];
  // it comes in through open space round the atom (not along one of its bonds), from about
  // where its last bend is, and points straight at the atom
  const d = lonePairDir(doc, id, last);
  const head = add(c1, mul(d, stopAt(doc, m, id, d)));
  if (dist(head, t0) < 1e-6) return null;
  ctrl[ctrl.length - 1] = add(head, mul(d, Math.max(0.25 * dist(t0, head), dist(last, c1) * 0.8)));
  return { head, bez: ctrl.map((p) => chordLocal(t0, head, p)) };
}

/** A point on the way from q1 to q2 moved along it, out of the labels of the atoms `ids` (no further than the last fifth of the way). */
function clearOfLabels(doc: Doc, m: Measure, p: Vec, q1: Vec, q2: Vec, ids: number[]): Vec {
  const L = doc.style.bondLength;
  const boxes = ids.map((id) => ({ a: doc.atoms.get(id)!, b: m.atomBoxes(doc.atoms.get(id)!) }));
  const inside = (x: Vec) => boxes.some(({ b }) => b.some((r) => x.x >= r.x1 - 0.06 * L && x.x <= r.x2 + 0.06 * L && x.y >= r.y1 - 0.06 * L && x.y <= r.y2 + 0.06 * L));
  if (!inside(p)) return p;
  const u = norm(sub(q2, q1)), span = dist(q1, q2);
  // try either way along the gap, a step at a time (no more than 200 steps: a file's tiny bond length would
  // otherwise make the steps endless)
  const step = Math.max(0.05 * L, (0.4 * span) / 200);
  if (!(step > 0) || !Number.isFinite(step)) return p;
  for (let t = step; t < 0.4 * span; t += step) {
    for (const s of [1, -1]) {
      const x = add(p, mul(u, s * t));
      if (!inside(x)) return x;
    }
  }
  return p;
}

/** Points along a run of Bézier curves, without its two ends. */
function sampleBez(pts: Vec[], n = 28): Vec[] {
  const k = (pts.length - 1) / 3;
  return Array.from({ length: n - 1 }, (_, i) => bezPathAt(pts, (k * (i + 1)) / n));
}

/** The atoms an arrow starts or ends on (it is meant to be near those). */
function endAtoms(doc: Doc, ...ends: PushEnd[]): Set<number> {
  const out = new Set<number>();
  for (const e of ends) {
    if (e.kind === 'atom') out.add(e.id);
    else if (e.kind === 'bond') { const b = doc.bonds.get(e.id); if (b) out.add(b.a1).add(b.a2); }
    else if (e.kind === 'pair') { const s = doc.shapes.get(e.id); const o = s && pairOwner(doc, s); if (o != null) out.add(o); }
  }
  return out;
}

/**
 * How badly an arc runs into things: atoms (and their labels), bonds and lone pairs and other
 * symbols it passes too close to, away from its own two ends. 0 when it is clear of everything.
 */
export function arcClash(doc: Doc, m: Measure, tail: Vec, head: Vec, sweep: number, own: Set<number> = new Set(), self?: number): number {
  return pathClash(doc, m, arcPoints(tail, head, sweep), tail, head, own, { self });
}

/** How many other arrows a line crosses, and for each it runs close by without crossing, up to half. */
function arrowsCrossed(doc: Doc, line: Vec[], self?: number): number {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of line) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
  const room = 0.25 * doc.style.bondLength;
  let n = 0;
  for (const o of otherArrows(doc)) {
    if (o.id === self || o.pts.every((p) => p.x < x1 - room) || o.pts.every((p) => p.x > x2 + room) || o.pts.every((p) => p.y < y1 - room) || o.pts.every((p) => p.y > y2 + room)) continue;
    if (o.pts.some((q, j) => j > 0 && line.some((p, i) => i > 0 && crosses(line[i - 1], p, o.pts[j - 1], q)))) { n++; continue; }
    let gap = room;
    for (const p of line) for (const q of o.pts) gap = Math.min(gap, dist(p, q));
    n += 0.5 * (1 - gap / room);
  }
  return n;
}

/** How many bonds of the atoms at an arrow's ends its line crosses (the one it starts beside too). */
export function crossings(doc: Doc, own: Set<number>, line: Vec[]): number {
  const seen = new Set<number>();
  let n = 0;
  for (const id of own) for (const bid of doc.adj.get(id) ?? []) {
    if (seen.has(bid)) continue;
    seen.add(bid);
    const b = doc.bonds.get(bid)!;
    const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
    for (let i = 1; i < line.length; i++) if (crosses(line[i - 1], line[i], p, q)) n++;
  }
  return n;
}

/** Points along an arc, without its two ends. */
function arcPoints(tail: Vec, head: Vec, sweep: number, N = 28): Vec[] {
  if (!sweep) return Array.from({ length: N - 1 }, (_, i) => add(tail, mul(sub(head, tail), (i + 1) / N)));
  const { center, radius } = arcCenter(tail, head, sweep);
  const a0 = angleOf(sub(tail, center));
  return Array.from({ length: N - 1 }, (_, i) => add(center, fromAngle(a0 + (sweep * (i + 1)) / N, radius)));
}

/** Points along an arrow's line, ends included. */
export function arrowPath(r: Pick<Arrow, 'tail' | 'head' | 'sweep'> & Partial<Pick<Arrow, 'bez'>>, n = 20): Vec[] {
  const bz = bezPoints(r);
  return [r.tail, ...(bz ? sampleBez(bz, n) : arcPoints(r.tail, r.head, r.sweep, n)), r.head];
}

/** Every arrow's line and head (worked out once for each version of the drawing). */
const arrowLines = new WeakMap<Doc, { version: string; lines: { id: number; pts: Vec[]; head: Vec; heads: boolean; half: boolean }[] }>();
function otherArrows(doc: Doc): { id: number; pts: Vec[]; head: Vec; heads: boolean; half: boolean }[] {
  const got = arrowLines.get(doc);
  if (got && got.version === doc.stamp) return got.lines;
  const lines = [...doc.arrows.values()].filter((r) => !isElbow(r) && arrowDrawn(doc, r)).map((r) => ({ id: r.id, pts: arrowPath(r), head: r.head, heads: r.headStyle !== 'none', half: halfHead(r) }));
  arrowLines.set(doc, { version: doc.stamp, lines });
  return lines;
}

/** What an arrow may run into near a stretch of the page (pathClash). */
interface ClashScene {
  atoms: { a: Atom; boxes: Rect[] }[];
  bonds: [Atom, Atom, Bond][];
  /** Each symbol's middle, and how far a charge's sign reaches from it as drawn (0 for lone pairs and dots, and the rest). */
  symbols: (Vec & { r: number })[];
  /** Charges that make way for a new arrow, but are better left where they are. */
  soft: (Vec & { r: number })[];
}

/**
 * Does this sign or lone pair make way for a new arrow? Kept for each version of the drawing (`true` and `false` for one
 * from a bond or not): an arrow being drawn asks it of the same symbols at every move of the pointer.
 */
const waysGiven = new WeakMap<Doc, { stamp: string; got: Map<string, boolean> }>();
function givesWay(doc: Doc, m: Measure, s: Shape, bond: boolean): boolean {
  let kept = waysGiven.get(doc);
  if (kept?.stamp !== doc.stamp) waysGiven.set(doc, kept = { stamp: doc.stamp, got: new Map() });
  const key = `${s.id}/${bond}`;
  let is = kept.got.get(key);
  if (is === undefined) kept.got.set(key, is = placedSign(doc, m, s) !== null || (bond && pairMoves(doc, m, s)));
  return is;
}

/** The atoms, bonds and symbols drawn within 1.5 bond lengths of a rectangle. */
function clashScene(doc: Doc, m: Measure, r: Rect, making = false, bond = false): ClashScene {
  const pad = 1.5 * doc.style.bondLength;
  const soft: ClashScene['soft'] = [];
  const spot = (s: Shape) => ({ ...shapeCentre(s), r: signReach(doc, s) });
  const near = (p: Vec) => p.x > r.x1 - pad && p.x < r.x2 + pad && p.y > r.y1 - pad && p.y < r.y2 + pad;
  return {
    atoms: [...doc.atoms.values()].filter((a) => near(a) && atomDrawn(doc, a.id)).map((a) => ({ a, boxes: m.atomBoxes(a) })),
    bonds: [...doc.bonds.values()].map((b): [Atom, Atom, Bond] => [doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!, b]).filter(([p, q]) => (near(p) || near(q)) && atomDrawn(doc, p.id) && atomDrawn(doc, q.id)),
    symbols: [...doc.shapes.values()].filter((s) => s.kind === 'symbol' && !s.hidden && !s.ole?.hidden && near(shapeCentre(s)) && !undrawn(doc, s)
      // (a charge's sign placed for its atom makes way for a new arrow: chargesByAtoms)
      // (and so does a lone pair the program placed, for one from a bond: pairsClearOf)
      && !(making && givesWay(doc, m, s, bond) && soft.push(spot(s)))).map(spot),
    soft,
  };
}

/**
 * How badly a line through `pts` (from tail to head) runs into things, as arcClash counts it:
 * also other arrows (except `self`, the arrow being redrawn), whose lines it shouldn't run
 * along and whose heads its own head shouldn't sit on (`bond`: it starts from a bond; `meets`: a fishhook to a new bond, whose head
 * meets the other one's there), and labels its head shouldn't hide under. `scene` is what is
 * near (clashScene), worked out once for many lines; past `limit` it stops counting.
 */
export function pathClash(doc: Doc, m: Measure, pts: Vec[], tail: Vec, head: Vec, own: Set<number> = new Set(), o: { self?: number; meets?: boolean; scene?: ClashScene; limit?: number; drawn?: boolean; bond?: boolean } = {}): number {
  const L = doc.style.bondLength;
  const box = boxOf([tail, head, ...pts]);
  const all = o.scene ?? clashScene(doc, m, box);
  // (only what is close enough to the line itself to count)
  const by = (r: Rect, gap: number) => r.x1 < box.x2 + gap && r.x2 > box.x1 - gap && r.y1 < box.y2 + gap && r.y2 > box.y1 - gap;
  const near = (p: Vec, gap = 1.5 * L) => p.x > box.x1 - gap && p.x < box.x2 + gap && p.y > box.y1 - gap && p.y < box.y2 + gap;
  const atoms = all.atoms.filter(({ a, boxes }) => (boxes.length ? boxes.some((b) => by(b, 0.15 * L)) : near(a, 0.15 * L)));
  const bonds = all.bonds.filter(([p, q]) => by(boxOf([p, q]), 0.12 * L));
  const symbols = all.symbols.filter((c) => near(c, 0.25 * L));
  const { self, meets, limit = Infinity } = o;
  // (right by the lone pair it starts from is where it should be; one from a bond starts from none, however near a pair is)
  const source = (c: Vec) => !o.bond && dist(c, tail) < 0.3 * L;
  let bad = 0;
  for (const p of pts) {
    if (bad > limit) return bad;
    // right by its ends, an arrow is meant to touch what it starts and ends on
    const endGap = Math.min(dist(p, tail), dist(p, head));
    if (endGap < 0.16 * L) continue;
    const hurt = (gap: number, want: number) => { if (gap < want) bad += ((want - gap) / want) ** 2; };
    for (const { a, boxes } of atoms) {
      if (boxes.length) {
        // inside or close to a label
        const g = Math.min(...boxes.map((b) => Math.hypot(Math.max(b.x1 - p.x, 0, p.x - b.x2), Math.max(b.y1 - p.y, 0, p.y - b.y2))));
        hurt(g, own.has(a.id) && endGap < 0.4 * L ? 0.04 * L : 0.12 * L);
      } else if (!own.has(a.id) || endGap > 0.4 * L) hurt(dist(p, a), 0.14 * L);
    }
    for (const [p1, p2, b] of bonds) {
      const mine = own.has(b.a1) || own.has(b.a2);
      if (mine && endGap < 0.4 * L) continue;
      hurt(distToSegment(p, p1, p2), 0.1 * L);
    }
    for (const c of symbols) hurt(dist(p, c) - c.r, o.drawn || source(c) ? 0.1 * L : 0.18 * L);
  }
  for (const c of all.soft) if (near(c)) bad += 0.7 * Math.max(0, 1 - (Math.min(...pts.map((p) => dist(p, c))) - c.r) / (0.4 * L));
  // its head clear of drawn lone pairs, dots and signs
  const neck = [head, ...pts.filter((p) => dist(p, head) < 0.3 * L)];
  if (!o.drawn) for (const c of symbols) { const g = Math.min(...neck.map((p) => dist(p, c))) - c.r; if (g < 0.24 * L && !source(c)) bad += 2 * ((0.24 * L - g) / (0.24 * L)) ** 2; }
  // other arrows: keep off their lines, and keep the head off their heads (where two would show as one)
  const hurt = (gap: number, want: number, k = 1) => { if (gap < want) bad += k * ((want - gap) / want) ** 2; };
  for (const o of otherArrows(doc)) {
    if (o.id === self || !o.pts.some((p) => near(p))) continue;
    for (const p of pts) {
      if (Math.min(dist(p, tail), dist(p, head)) < 0.16 * L) continue;
      for (const q of o.pts) hurt(dist(p, q), 0.07 * L, 0.3);
    }
    // (two fishhooks' heads meet where the bond they make forms)
    if (meets && o.half) continue;
    if (o.heads) hurt(dist(head, o.head), 0.4 * L, 3);
    for (const q of o.pts) hurt(dist(head, q), 0.1 * L, 0.5);
  }
  // the head out in the open, not under another atom's label (its own atom's is seen to as it is drawn)
  for (const { a, boxes } of atoms) if (!own.has(a.id)) for (const b of boxes) {
    const g = Math.hypot(Math.max(b.x1 - head.x, 0, head.x - b.x2), Math.max(b.y1 - head.y, 0, head.y - b.y2));
    hurt(g, 0.03 * L, 3);
  }
  return bad;
}

/**
 * What an arrow end sits on: a drawn lone pair (or radical dot or circled charge), a bond or an
 * atom near the point, the gap between two atoms where a new bond would go, else the point
 * itself (Clean Up Arrow works out what an arrow was drawn from and to this way). `drawn`: the point is the tail or head
 * of an arrow already drawn, whose gap may be wider than today's Settings give (up to ARROW_GAP_MAX), so a lone pair,
 * radical dot or circled minus that far off, on the side of its atom the point is on, is the one it is at. For a tail
 * that pair is looked for before a gap between two atoms, which that wide a tail can land near the middle of, unless
 * that gap is between two other atoms and clearly nearer. For a head a gap comes first: a head at the middle of two
 * atoms points at the bond forming there, even when a pair of one of them is in reach. Only electrons, never a circled
 * plus, so a head near one is not taken for its atom.
 */
export function pushEndAt(doc: Doc, m: Measure, p: Vec, drawn: 'tail' | 'head' | false = false): PushEnd {
  const L = doc.style.bondLength;
  let best: PushEnd = { kind: 'point', p }, bestD = Infinity;
  for (const s of doc.shapes.values()) {
    if (!isAtomSymbol(s)) continue;
    // (the distance first: whether it is shown is asked only of the few symbols at the point)
    const d = dist(shapeCentre(s), p);
    if (d < 0.3 * L && d < bestD && symbolShown(doc, s)) { bestD = d; best = { kind: 'pair', id: s.id }; }
  }
  // (a head at the middle of two atoms points at the bond forming between them, even on a pair of one of them in reach:
  // the same as a head a little farther off, where only a wide search would reach the pair)
  if (best.kind === 'pair') return drawn === 'head' ? gapAt(doc, p) ?? best : best;
  for (const a of doc.atoms.values()) {
    // (an atom of a hidden figure or a hidden ChemDraw object is not drawn, so nothing sits on it)
    // (nor on the middle of an η-bonded ligand or a variable attachment, a point that is no atom: its C=C is there)
    if (a.multi || a.attach || !atomDrawn(doc, a.id)) continue;
    const boxes = m.atomBoxes(a);
    // a labelled atom is hit on or near its label's boxes (not in a circle as wide as the label,
    // which would cover the gaps beside a long label such as CO2Me); the atoms hit are then
    // ranked, against each other and against a bond's middle, by how far the atom itself is, so
    // a point inside a label is not taken as nearer than a bond's middle it is closer to, and two
    // overlapping labels go to the atom nearer the point
    const onLabel = boxes.length ? Math.min(dist(a, p), ...boxes.map((b) => Math.hypot(Math.max(b.x1 - p.x, 0, p.x - b.x2), Math.max(b.y1 - p.y, 0, p.y - b.y2)))) : dist(a, p);
    const reach = (boxes.length ? 0.35 : 0.3) * L;
    const d = dist(a, p);
    if (onLabel < reach && d < bestD) { bestD = d; best = { kind: 'atom', id: a.id }; }
  }
  // a point near the middle of a bond is on the bond, even when an end atom is also near
  for (const b of doc.bonds.values()) {
    const p1 = doc.atoms.get(b.a1)!, p2 = doc.atoms.get(b.a2)!;
    const midB = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    const d = dist(midB, p);
    if (d >= 0.55 * L || !atomDrawn(doc, b.a1)) continue;
    // (measured from the lines of a double or triple bond, which an arrow starts a gap beyond)
    const off = sub(p, midB), u = norm(sub(p2, p1)), across = Math.max(0, Math.abs(dot(off, perp(u))) - (b.order > 1 ? bondHalfWidth(doc, b) : 0));
    // (the nearest bond: one found later replaces an earlier one only when it is nearer)
    if (Math.hypot(dot(off, u), across) < 0.3 * L && (best.kind === 'point' || d < bestD)) { bestD = d; best = { kind: 'bond', id: b.id }; }
  }
  if (best.kind !== 'point') return best;
  // (a tail drawn with a wide gap sits that far beyond its pair's dots, on nothing else, and may be near the middle of two atoms)
  const gap = gapAt(doc, p);
  if (drawn === 'head' && gap) return gap;
  const far = drawn ? widePair(doc, p) : null;
  if (far) {
    // (the gap of a pair's own atom and another is where that pair's arrow goes, so the pair keeps it; a gap between two
    // other atoms, clearly nearer the tail than the pair is, is what the tail is at)
    if (gap && gap.kind === 'gap' && gap.a1 !== far.owner && gap.a2 !== far.owner) {
      const a = doc.atoms.get(gap.a1)!, b = doc.atoms.get(gap.a2)!;
      if (dist({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, p) + 0.1 * L < far.d) return gap;
    }
    return far.end;
  }
  return gap ?? best;
}

/**
 * The lone pair, radical dot or circled minus a tail `p` drawn with a wide gap starts from: the nearest in reach, outward
 * from its atom, unless an atom is nearer the tail than the pair is and within half a bond of it (a tail by an atom is at
 * that atom, not at a pair beyond it).
 */
export function widePair(doc: Doc, p: Vec): { end: PushEnd; d: number; owner: number } | null {
  let far: { end: PushEnd; d: number; owner: number } | null = null, farD = 0.3 * doc.style.bondLength + ARROW_GAP_MAX;
  for (const s of doc.shapes.values()) {
    if (!isElectrons(s)) continue;
    const c = shapeCentre(s), d = dist(c, p);
    if (d >= farD || s.hidden || s.ole?.hidden) continue;
    const { owner, held } = ownerOf(doc, s);
    // (the tail lies outward from the pair, as pushArrow builds it, not on the atom's far side)
    if (held || owner === null || dot(sub(p, c), sub(c, doc.atoms.get(owner)!)) <= 0) continue;
    farD = d;
    far = { end: { kind: 'pair', id: s.id }, d, owner };
  }
  if (far) {
    const near = Math.min(far.d, 0.5 * doc.style.bondLength);
    for (const a of doc.atomsNear(p, near)) if (!a.multi && !a.attach && atomDrawn(doc, a.id) && dist(a, p) < near) return null;
  }
  return far;
}

/**
 * The gap between two atoms that aren't bonded whose middle is near `p` (where an arrow points
 * at a bond about to form: a nucleophile's new bond, the new σ bonds of a Diels–Alder), if the
 * space there is open.
 */
export function gapAt(doc: Doc, p: Vec): PushEnd | null {
  const L = doc.style.bondLength;
  const near = [...doc.atomsNear(p, 2 * L)].filter((a) => !a.multi && atomDrawn(doc, a.id));
  let best: PushEnd | null = null, bestD = 0.35 * L;
  for (let i = 0; i < near.length; i++) {
    for (let j = i + 1; j < near.length; j++) {
      const a = near[i], b = near[j];
      const span = dist(a, b);
      if (span < 1.1 * L || span > 3.6 * L || doc.bondBetween(a.id, b.id)) continue;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const d = dist(mid, p);
      if (d >= bestD) continue;
      // open space: nothing else drawn on the way from one to the other (a hidden figure's atom is not there)
      const blocked = [...doc.atomsNear(mid, span / 2)].some((c) => c.id !== a.id && c.id !== b.id && !c.multi && distToSegment(c, a, b) < 0.35 * L && atomDrawn(doc, c.id));
      if (blocked) continue;
      bestD = d;
      best = { kind: 'gap', a1: a.id, a2: b.id };
    }
  }
  return best;
}

/** An end an arrow points at: a lone pair or charge there stands for its atom. */
export function headEnd(doc: Doc, e: PushEnd, at: Vec): PushEnd {
  if (e.kind !== 'pair') return e;
  const o = pairOwner(doc, doc.shapes.get(e.id)!);
  return o !== null ? { kind: 'atom', id: o } : { kind: 'point', p: at };
}

/** An end an arrow starts from: electrons drawn there, or else the atom a circled plus is on. */
export function tailEnd(doc: Doc, e: PushEnd, at: Vec): PushEnd {
  return e.kind === 'pair' && !isElectrons(doc.shapes.get(e.id)) ? headEnd(doc, e, at) : e;
}

/**
 * Where an arrow drawn through waypoints starts (or ends) on what it was clicked on, coming from
 * (or going to) `toward`: just outside a lone pair's dots, clear of an atom's label, beside a
 * bond's middle, or in the gap of a new bond, with the gap set in Settings.
 */
export function endPointToward(doc: Doc, m: Measure, e: PushEnd, toward: Vec, end: 'start' | 'end'): Vec {
  const L = doc.style.bondLength;
  if (e.kind === 'point') return e.p;
  if (e.kind === 'pair') return besidePair(doc, doc.shapes.get(e.id)!, toward).at;
  if (e.kind === 'atom') {
    const a = doc.atoms.get(e.id)!;
    const d = norm(sub(toward, a));
    return add(a, mul(d, stopAt(doc, m, e.id, d, end)));
  }
  const c = centreOf(doc, e);
  const [q1, q2] = endPair(doc, e)!.map((id) => doc.atoms.get(id)!);
  let n = perp(norm(sub(q2, q1)));
  if (dot(sub(toward, c), n) < 0) n = mul(n, -1);
  return add(c, mul(n, (e.kind === 'gap' ? 0.06 : end === 'start' ? 0.08 : 0.12) * L));
}

/** Are two ends the same thing (an arrow can't run from a thing to itself)? */
export function sameEnd(a: PushEnd, b: PushEnd): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'point' || b.kind === 'point') return false;
  if (a.kind === 'gap' && b.kind === 'gap') return (a.a1 === b.a1 && a.a2 === b.a2) || (a.a1 === b.a2 && a.a2 === b.a1);
  return (a as { id: number }).id === (b as { id: number }).id;
}

/**
 * Clean Up Arrow: a curved arrow redrawn from what its tail sits on (a lone pair, a bond, an
 * atom) to what its head points at, at a curl and on a side where it doesn't run into the
 * structure (as an S where one curve can't; an S-shaped arrow stays one). Null when it can't
 * tell what the arrow is drawn between.
 */
export function cleanUpArrow(doc: Doc, m: Measure, r: Pick<Arrow, 'tail' | 'head' | 'sweep'> & Partial<Pick<Arrow, 'bez' | 'id' | 'headStyle' | 'pin' | 'lineWidth'>>, addPair = false): PushArrow | null {
  const from = drawnEnd(doc, m, r, 'tail');
  let to = drawnEnd(doc, m, r, 'head');
  if (sameEnd(from, to)) to = { kind: 'point', p: r.head };
  if (from.kind === 'point' && to.kind === 'point') return freeArc(doc, m, r);
  return pushArrow(doc, m, from, to, { s: isSBez(r.bez), self: r.id, lineWidth: r.lineWidth || doc.style.lineWidth, fishhook: halfHead(r), ...(addPair ? { addPair } : {}) });
}

/**
 * What an end of a drawn arrow is on: what it is stuck to (for a tail stuck to an atom, the lone pair
 * or sign of that atom it stands beside, where it does), else what lies under it.
 */
export function drawnEnd(doc: Doc, m: Measure, r: Pick<Arrow, 'tail' | 'head'> & Partial<Pick<Arrow, 'pin'>>, which: 'tail' | 'head'): PushEnd {
  const pin = r.pin?.[which], p = r[which];
  if (pin && pin.ref.slice(0, pin.on === 'atom' ? 1 : 2).every((id) => doc.atoms.has(id))) {
    const [a1, a2] = pin.ref;
    if (pin.on !== 'atom') { const b = doc.bondBetween(a1, a2); return b ? { kind: 'bond', id: b.id } : { kind: 'gap', a1, a2 }; }
    const at = which === 'tail' ? tailEnd(doc, pushEndAt(doc, m, p, which), p) : null;
    return at?.kind === 'pair' && pairOwner(doc, doc.shapes.get(at.id)!) === a1 ? at : { kind: 'atom', id: a1 };
  }
  return (which === 'tail' ? tailEnd : headEnd)(doc, pushEndAt(doc, m, p, which), p);
}

/** Whether an arrow is a fishhook, with one barb. */
/** Is an arrow a fishhook, which moves one electron? (A tool's style leaves a full head unsaid.) */
export const halfHead = (r: Partial<Pick<Arrow, 'headStyle'>>) => r.headStyle === 'halfLeft' || r.headStyle === 'halfRight';

/** How badly an arrow as drawn now runs into the structure, labels and other arrows (0 when clear). */
export function arrowClash(doc: Doc, m: Measure, r: Arrow): number {
  // what its ends are on: the atoms they are stuck to, else what lies under them
  const own = new Set<number>();
  for (const end of ['tail', 'head'] as const) {
    const pin = r.pin?.[end];
    if (pin) for (const id of pin.on === 'atom' ? pin.ref.slice(0, 1) : pin.ref.slice(0, 2)) own.add(id);
    else for (const id of endAtoms(doc, pushEndAt(doc, m, r[end], end))) own.add(id);
  }
  const pts = arrowPath(r, 28);
  const meets = halfHead(r) && (r.pin?.head ? r.pin.head.on === 'gap' : pushEndAt(doc, m, r.head, 'head').kind === 'gap');
  return pathClash(doc, m, pts.slice(1, -1), r.tail, r.head, own, { self: r.id, bond: r.pin?.tail?.on === 'bond', meets, drawn: true });
}

/** An arrow between two free points: the same ends, on the side and curl that keep it clear (an S if that's the only way). */
function freeArc(doc: Doc, m: Measure, r: Pick<Arrow, 'tail' | 'head' | 'sweep'> & Partial<Pick<Arrow, 'bez' | 'id'>>): PushArrow | null {
  if (dist(r.tail, r.head) < 1e-6) return null;
  let best: PushArrow | null = null, bestScore = Infinity, bestClash = Infinity;
  const usual = r.bez?.length ? Math.sign(r.bez[0].y) || 1 : -Math.sign(r.sweep) || 1;
  if (!r.bez?.length) {
    for (const sd of [usual, -usual]) {
      for (const deg of [45, 60, 75, 90, 105, 120, 135]) {
        // (a sweep the other way round bends to side sd)
        const sweep = -sd * deg * DEG;
        const clash = arcClash(doc, m, r.tail, r.head, sweep, undefined, r.id);
        const score = clash + 0.35 * Math.abs(deg - 90) / 90 + (sd !== usual ? 0.25 : 0);
        if (score < bestScore) { bestScore = score; bestClash = clash; best = { tail: r.tail, head: r.head, sweep }; }
      }
    }
  }
  if (r.bez?.length || bestClash > 0.3) {
    let bestS: PushArrow | null = null, sScore = Infinity, sClash = Infinity;
    for (const sd of [usual, -usual]) {
      for (const bez of sCandidates(r.tail, r.head, sd, null)) {
        const clash = pathClash(doc, m, sampleBez(bezPoints({ tail: r.tail, head: r.head, bez })!), r.tail, r.head, undefined, { self: r.id });
        const score = clash + (sd !== usual ? 0.25 : 0) + 0.1 * Math.abs(Math.abs(bez[0].y) - 0.8);
        if (score < sScore) { sScore = score; sClash = clash; bestS = { tail: r.tail, head: r.head, sweep: 0, bez }; }
      }
    }
    if (bestS && (r.bez?.length || !best || sClash < bestClash - 0.25)) return bestS;
  }
  return best;
}

/**
 * The pins that hold an electron-pushing arrow's ends to what it was drawn from and to (a lone
 * pair's or charge's atom, a bond, the gap of a new bond); none for an end on empty paper.
 */
export function pushPins(doc: Doc, push: Pick<PushArrow, 'tail' | 'head' | 'start' | 'end'>): Arrow['pin'] | undefined {
  const pinOf = (e: PushEnd | undefined, p: Vec): Pin | undefined => {
    if (!e || e.kind === 'point') return undefined;
    if (e.kind === 'atom') return makePin(doc, 'atom', [e.id], p) ?? undefined;
    if (e.kind === 'pair') { const o = pairOwner(doc, doc.shapes.get(e.id)!); return o !== null ? makePin(doc, 'atom', [o], p) ?? undefined : undefined; }
    const pr = endPair(doc, e);
    return pr ? makePin(doc, e.kind === 'gap' ? 'gap' : 'bond', pr, p) ?? undefined : undefined;
  };
  const tail = pinOf(push.start, push.tail), head = pinOf(push.end, push.head);
  return tail || head ? { ...(tail ? { tail } : {}), ...(head ? { head } : {}) } : undefined;
}

/** Pin a lone pair, radical dot or circled charge to the atom it sits on (when it sits on one). */
export function symbolPin(doc: Doc, s: Shape): Pin | undefined {
  if (!isAtomSymbol(s)) return undefined;
  const o = pairOwner(doc, s);
  return o !== null ? makePin(doc, 'atom', [o], shapeCentre(s), shapeAxis(s)) ?? undefined : undefined;
}

/**
 * Where a lone pair, radical dot or charge goes on an atom: in the widest open space between its
 * bonds, the H and charge of its label, and anything already sitting round it (`taken`), just
 * clear of its label. Gives the direction from the atom and the symbol's centre, `size` across.
 */
export function symbolSpot(doc: Doc, m: Measure, id: number, taken: Vec[], size: number): { dir: Vec; at: Vec } {
  const a = doc.atoms.get(id)!;
  const avoid = [...bondDirs(doc, id), ...labelParts(doc, m, id), ...taken.map((p) => norm(sub(p, a)))];
  // with nothing round it, the first goes above (where people look for a charge or lone pair)
  let best = { x: 0, y: -1 }, bestOpen = -Infinity;
  const ways = Array.from({ length: 24 }, (_, k) => fromAngle(-90 * DEG + k * 15 * DEG)), beside = behindLabel(doc, m, id);
  // (nor on another atom's letters, whose charge or lone pair it would seem to be)
  const others = doc.atomsNear(a, 2 * doc.style.bondLength).filter((o) => o.id !== id && atomDrawn(doc, o.id)).flatMap((o): Rect[] => m.atomBoxes(o));
  // (nor on a charge or pair already drawn)
  for (const s of doc.shapes.values()) if (isAtomSymbol(s) && symbolShown(doc, s) && dist(shapeCentre(s), a) < 2 * doc.style.bondLength) others.push({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 });
  const onAnother = (d: Vec) => { const c = symbolAt(doc, m, id, d, size), r = size / 2; return others.some((b) => b.x1 < c.x + r && b.x2 > c.x - r && b.y1 < c.y + r && b.y2 > c.y - r); };
  const own = ways.filter((d) => !beside(d)), clear = others.length ? own.filter((d) => !onAnother(d)) : own;
  const free = clear.length ? clear : own;
  for (const d of free.length ? free : ways) {
    // anything 100° clear is open enough (so a lone pair on an end atom sits off to the side,
    // not straight on from its bond); ties go to the direction nearest straight up, then right
    const open = Math.min(100 * DEG, avoid.length ? Math.min(...avoid.map((b) => angleBetween(d, b))) : Math.PI);
    // (of directions equally open, the one nearest straight up wins, then the one to the right:
    // NH₄⁺'s charge goes above, not round past the H₄ to below)
    const up = angleBetween(d, { x: 0, y: -1 }), bestUp = angleBetween(best, { x: 0, y: -1 });
    if (open > bestOpen + 1e-6 || (open > bestOpen - 1e-6 && (up < bestUp - 1e-6 || (up < bestUp + 1e-6 && d.x > best.x + 1e-6)))) { bestOpen = open; best = d; }
  }
  return { dir: best, at: symbolAt(doc, m, id, best, size) };
}

/**
 * Which ways the parts of an atom's label off the atom itself lie (an H, a charge): they take room
 * as a bond does, so a lone pair on OH goes on the O, not past the H.
 */
export function labelParts(doc: Doc, m: Measure, id: number): Vec[] {
  const a = doc.atoms.get(id)!;
  return m.atomBoxes(a).map((b) => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }))
    .filter((c) => dist(c, a) > 0.3 * doc.style.bondLength).map((c) => norm(sub(c, a)));
}

/**
 * Whether an atom's charge is that of the atom its label is drawn at: not of a group whose first letter stands for
 * another atom than the charged one (CO2 and SO3 with a minus, which is on an O; CH2NMe3 with a plus, on the N).
 */
export function chargeOnAtom(a: Atom): boolean {
  if (!a.label) return true;
  const z = SYMBOLS.indexOf(/^[A-Z][a-z]?/.exec(a.label)?.[0] ?? '');
  const first = z > 0 ? z : SYMBOLS.indexOf(a.label[0]);
  if (first <= 0) return false;
  // (alone, or with only hydrogens, it is the charged atom)
  if (/^[A-Z][a-z]?(H\d*)?$/.test(a.label)) return true;
  return a.charge > 0 ? [7, 8, 15, 16, 33, 34, 35, 53].includes(first) : [5, 13, 31, 49].includes(first) || isMetalAtom({ ...a, z: first, label: null });
}

/** Label boxes less the charge, which is laid out last (unless it is another atom's of the label). */
export const withoutCharge = (m: Measure): Measure => ({ ...m, captionBox: (c) => m.captionBox(c), atomBoxes: (a) => lessCharge(a, m.atomBoxes(a)), ...(m.atomInk ? { atomInk: (a: Atom) => lessCharge(a, m.atomInk!(a)) } : {}) });
const lessCharge = <T>(a: Atom, parts: T[]): T[] => (Math.abs(a.charge) === 1 && !a.hideCharge && parts.length > 1 && chargeOnAtom(a) ? parts.slice(0, -1) : parts);

/** Whether something else of an atom's label (its charge, an H, the rest of the group) is in the way out from the atom in a direction, so a symbol there would sit beyond it. */
export function behindLabel(doc: Doc, m: Measure, id: number): (d: Vec) => boolean {
  const a = doc.atoms.get(id)!, boxes = m.atomBoxes(a);
  const own = boxes.filter((b) => b.x1 <= a.x && b.x2 >= a.x && b.y1 <= a.y && b.y2 >= a.y);
  if (!own.length || own.length === boxes.length) return () => false;
  const L = doc.style.bondLength, rest = boxes.filter((b) => !own.includes(b));
  const off = (b: Rect, p: Vec) => Math.hypot(Math.max(b.x1 - p.x, 0, p.x - b.x2), Math.max(b.y1 - p.y, 0, p.y - b.y2));
  return (d) => {
    const reach = labelReach(a, own, d);
    if (labelReach(a, boxes, d) > reach + 0.05 * L) return true;
    // (or it would sit over the hydrogens: nearer them than the atom)
    const p = add(a, mul(d, reach + 0.15 * L));
    return Math.min(...rest.map((b) => off(b, p))) < Math.min(...own.map((b) => off(b, p)));
  };
}

/**
 * The way out from an atom for a symbol aimed along `dir`: that way, or the nearest to it with
 * nothing between the atom and the symbol (a lone pair stays by its atom, not beyond its hydrogens).
 */
export function symbolDir(doc: Doc, m: Measure, id: number, dir: Vec): Vec {
  const blocked = behindLabel(doc, withoutCharge(m), id);
  if (!blocked(dir)) return dir;
  const at = angleOf(dir);
  for (let k = 1; k <= 36; k++) for (const sg of [1, -1]) { const d = fromAngle(at + sg * k * 5 * DEG); if (!blocked(d)) return d; }
  return dir;
}

/** How much farther out than usual a charge's sign may go to keep clear of things, in bond lengths. */
export const SIGN_OUT = [0, 0.1, 0.2] as const;

/** Where a charge's sign goes on an atom in direction `dir`: as symbolAt, tucked in at the corners, where a letter leaves room. */
export function signAt(doc: Doc, m: Measure, id: number, dir: Vec, size: number, out = 0): Vec {
  const a = doc.atoms.get(id)!, L = doc.style.bondLength;
  if (!m.atomBoxes(a).length) return add(a, mul(dir, (0.24 + out) * L + size / 2));
  return add(byLabel(doc, m, id, dir, size), mul(dir, (out - 0.2 * Math.abs(dir.x * dir.y)) * L));
}

/** How far a charge's sign reaches from its middle as drawn, its circle too (0 for any other symbol). */
export function signReach(doc: Doc, s: Shape): number {
  const d = Math.min(Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1)), lw = doc.style.lineWidth;
  return s.symbol === 'CirclePlus' || s.symbol === 'CircleMinus' ? (4 * d) / 9 + 0.8 * lw : s.symbol === 'Plus' || s.symbol === 'Minus' ? ((4 * d) / 9 + lw) / 2 : 0;
}

/** The atom whose charge this sign, circled or not, is, where the sign is still where it was put for that atom (not moved by hand), else null. */
export function placedSign(doc: Doc, m: Measure, s: Shape): number | null {
  const circled = s.symbol === 'CirclePlus' || s.symbol === 'CircleMinus';
  if (s.kind !== 'symbol' || (!circled && s.symbol !== 'Plus' && s.symbol !== 'Minus')) return null;
  const id = s.pin?.on === 'atom' ? s.pin.ref[0] : circled ? pairOwner(doc, s) : null, a = id === null ? undefined : doc.atoms.get(id);
  if (id === null || !a?.hideCharge || a.charge !== (s.symbol === 'Plus' || s.symbol === 'CirclePlus' ? 1 : -1)) return null;
  const c = shapeCentre(s), size = Math.abs(s.x2 - s.x1);
  const step = Math.round(angleOf(sub(c, a)) / (15 * DEG)) * 15 * DEG;
  const put = [...SIGN_OUT.map((out) => signAt(doc, m, id, fromAngle(step), size, out)), ...(circled ? [symbolAt(doc, m, id, fromAngle(step), size)] : [])];
  return put.some((p) => dist(c, p) < 0.02 * doc.style.bondLength) ? id : null;
}

/** The centre of a symbol `size` across on an atom, in direction `dir` from it, just clear of its label. */
export function symbolAt(doc: Doc, m: Measure, id: number, dir: Vec, size: number): Vec {
  // (a lone pair or a single electron: the same space from the letters all round)
  if (size > PAIR_SIZE) return byLabel(doc, m, id, dir, size);
  const bare = withoutCharge(m), a = doc.atoms.get(id)!, c = aimPoint(doc, bare, id), L = doc.style.bondLength, letters = lettersOf(doc, bare, a);
  return add(c, mul(dir, letters.length ? inkReach(c, dir, letters, PAIR_OUT * L) : 0.135 * L + size / 2));
}

/** Where a symbol goes on an atom, clear of the box of its label. */
function byLabel(doc: Doc, m: Measure, id: number, dir: Vec, size: number): Vec {
  const a = doc.atoms.get(id)!;
  const L = doc.style.bondLength;
  // (close in even where the label has its charge: the charge makes room, chargesByAtoms)
  const boxes = withoutCharge(m).atomBoxes(a);
  const reach = boxes.length ? labelReach(a, boxes, dir) + 0.06 * L : 0.18 * L;
  return add(a, mul(dir, reach + size / 2));
}
