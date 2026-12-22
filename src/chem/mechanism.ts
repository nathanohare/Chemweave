// Electron-pushing arrows for mechanisms. Drawn with the curved-arrow tools from an atom (its
// lone pair) or a bond (its electrons) to an atom or a bond, the arrow snaps the way chemists
// draw them: it starts just outside the lone pair or on the middle of the bond, bends away from
// the structure, and stops short of the atom it points at. The result is an ordinary curved
// arrow, so its ends and bend can still be changed by hand. Where one curve can't get round the
// structure (or an S-shaped arrow is asked for) it is drawn as an S: one Bézier curve that bends
// one way and then the other. The ends are pinned to what they start and end on (pins.ts), so
// the arrow goes with the structure when it is moved.

import type { Arrow, Bond, Doc, Pin, Shape } from '../model';
import { bondWidths, doubleBondGap } from '../style';
import type { Rect, Vec } from '../geom';
import { add, angleOf, arcCenter, DEG, dist, distToSegment, dot, fromAngle, mul, norm, normAngle, perp, sub } from '../geom';
import type { Measure } from '../editor/arrange';
import { bezPathAt, bezPoints, chordLocal, chordPoint, isElbow } from '../objects';
import { makePin, shapeAxis } from './pins';
import { atomDrawn, atomPickable } from '../editor/frames';
import { throughPoints } from '../arrow-path';

/**
 * Where an electron-pushing arrow starts or ends: an atom, a bond, a drawn lone pair, radical
 * dot or negative charge (a symbol shape), the gap between two atoms where a new bond will form,
 * or a free point.
 */
export type PushEnd =
  | { kind: 'atom'; id: number } | { kind: 'bond'; id: number } | { kind: 'pair'; id: number }
  | { kind: 'gap'; a1: number; a2: number } | { kind: 'point'; p: Vec };

/** Heads on a tight loop are smaller (in line widths), so they fit the curl. */
export const SMALL_HEAD = { length: 7, width: 2 };

export interface PushArrow {
  tail: Vec; head: Vec; sweep: number;
  /** An S-shaped arrow's control points (as Arrow.bez); sweep is 0 then. */
  bez?: Vec[];
  /** A tight loop, drawn with a smaller head. */
  small?: boolean;
  /** What it was drawn from and to, as worked out (to pin its ends there). */
  start?: PushEnd;
  end?: PushEnd;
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
  /** The arrow being redrawn, which keeps clear of every other arrow but not of itself. */
  self?: number;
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
  // the last point along d that is still inside any part of the label (O, H, charge...)
  let reach = 0;
  for (let t = 0; t < 60; t += 0.5) {
    const p = add(c, mul(d, t));
    if (boxes.some((b) => p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2)) reach = t + 0.5;
  }
  return reach;
}

/** How far from an atom an arrow should stop when it leaves or reaches it along d. */
function stopAt(doc: Doc, m: Measure, id: number, d: Vec, end: 'start' | 'end' = 'end'): number {
  const a = doc.atoms.get(id)!;
  const L = doc.style.bondLength;
  const boxes = m.atomBoxes(a);
  const gap = arrowGaps[end];
  // a bare carbon's corner keeps the same extra room beyond the gap as it has by default
  if (gap !== null) return boxes.length ? labelReach(a, boxes, d) + gap : (BARE - CLEAR) * L + gap;
  return boxes.length ? labelReach(a, boxes, d) + CLEAR * L : BARE * L;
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

/** The lone pairs (and radical dots and circled minus signs) drawn on an atom and shown (not hidden in the Layers panel or in PowerPoint). */
export function pairsOn(doc: Doc, id: number): Shape[] {
  const a = doc.atoms.get(id);
  if (!a) return [];
  const L = doc.style.bondLength;
  return [...doc.shapes.values()].filter((s) => isElectrons(s) && !s.hidden && !s.ole?.hidden && dist(shapeCentre(s), a) < 0.7 * L && pairOwner(doc, s) === id);
}

/** The middle of what an arrow end is on: a lone pair's dots, an atom, a bond's or new bond's middle. */
export const endCentre = (doc: Doc, e: PushEnd): Vec => centreOf(doc, e);

const centreOf = (doc: Doc, e: PushEnd): Vec => {
  if (e.kind === 'point') return e.p;
  if (e.kind === 'pair') return shapeCentre(doc.shapes.get(e.id)!);
  if (e.kind === 'atom') return doc.atoms.get(e.id)!;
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
const drawnDouble = (b: Bond): boolean => (b.order === 2 || (b.order === 1.5 && !b.circle && !b.plain)) && (b.display ?? 'solid') === 'solid';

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

/** Is this end a bond with a π bond in it (an arrow from or to it goes from or to its middle as drawn)? */
function piEnd(doc: Doc, e: PushEnd): e is { kind: 'bond'; id: number } {
  const b = e.kind === 'bond' ? doc.bonds.get(e.id) : undefined;
  return !!b && (drawnDouble(b) || (b.order === 3 && (b.display ?? 'solid') === 'solid'));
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

/**
 * The open ways into an atom, between its bonds: the middle of each gap between neighbouring
 * bonds (all round for an atom with one bond or none), the gaps facing `from` first.
 */
function openWays(doc: Doc, id: number, from: Vec): Vec[] {
  const a = doc.atoms.get(id)!;
  const angs = bondDirs(doc, id).map(angleOf).sort((x, y) => x - y);
  const toward = norm(sub(from, a));
  let ways: Vec[];
  if (angs.length < 2) ways = [toward, ...(angs.length ? [fromAngle(angs[0] + Math.PI)] : [])];
  else ways = angs.map((x, i) => { const next = i + 1 < angs.length ? angs[i + 1] : angs[0] + 2 * Math.PI; return fromAngle((x + next) / 2); });
  return ways.sort((p, q) => dot(q, toward) - dot(p, toward)).slice(0, 2);
}

/** Directions of the bonds round an atom. */
const bondDirs = (doc: Doc, id: number): Vec[] => doc.neighbors(id).map((n) => norm(sub(n, doc.atoms.get(id)!)));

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

/** The middle of the atoms near a point (the structure an arrow should bend away from). */
function localCentre(doc: Doc, around: Vec, reach: number, skip: Set<number>): Vec | null {
  let x = 0, y = 0, n = 0;
  for (const a of doc.atoms.values()) {
    if (skip.has(a.id) || dist(a, around) > reach) continue;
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
  let c0 = centreOf(doc, from);
  const c1 = centreOf(doc, to);
  if (dist(c0, c1) < 1e-6 && from.kind !== 'atom') return null;

  // an atom with lone pairs (or a radical's dot, or a circled minus) drawn on it: the arrow
  // starts from the one facing where it goes
  if (from.kind === 'atom') {
    const a = doc.atoms.get(from.id)!;
    const want = norm(sub(c1, a));
    const pairs = pairsOn(doc, from.id).map((s) => ({ s, d: norm(sub(shapeCentre(s), a)) })).filter((x) => dot(x.d, want) > Math.cos(110 * DEG));
    pairs.sort((x, y) => dot(y.d, want) - dot(x.d, want));
    if (pairs.length) { from = { kind: 'pair', id: pairs[0].s.id }; c0 = centreOf(doc, from); }
  }

  // where the arrow starts: at a drawn lone pair, outside the lone pair, or on the middle of the bond
  let tail = c0;
  let lean: Vec | null = null;
  if (from.kind === 'atom') {
    const d = lonePairDir(doc, from.id, c1);
    tail = add(c0, mul(d, stopAt(doc, m, from.id, d, 'start')));
    lean = d;
  } else if (from.kind === 'pair') {
    const pair = doc.shapes.get(from.id)!;
    const owner = pairOwner(doc, pair);
    const pc = shapeCentre(pair);
    const d = owner !== null ? norm(sub(pc, doc.atoms.get(owner)!)) : norm(sub(c1, pc));
    // just outside the dots (or the circled charge)
    const size = Math.max(Math.abs(pair.x2 - pair.x1), Math.abs(pair.y2 - pair.y1));
    tail = add(pc, mul(d, arrowGaps.start !== null ? size / 2 + arrowGaps.start : Math.max(0.09 * L, size / 2 + 0.05 * L)));
    lean = d;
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
  const out = mul(left, bend ?? 1);

  // a bond's electrons moving onto one of its own atoms (C=O to O, C–Br to Br): a short loop
  // from beside the bond's middle round to beside the atom
  if (to.kind === 'atom' && from.kind === 'bond' && p0?.includes(to.id) && chord < 0.9 * L && !o.s) {
    const t2 = piEnd(doc, from) ? bondMiddle(doc, m, from.id) : add(tail, mul(out, 0.1 * L));
    // try heads round the atom's outer side and loops of a few sizes; keep the one whose head
    // points most nearly at the atom
    let best: PushArrow | null = null, bestScore = Infinity;
    const hl = doc.style.lineWidth * SMALL_HEAD.length;
    for (const phi of [-20, 0, 20, 40, 60, 80, 100]) {
      const d = add(mul(out, Math.cos(phi * DEG)), mul(u, Math.sin(phi * DEG)));
      for (const extra of [0, 0.12 * L, 0.24 * L]) {
        const h2 = add(c1, mul(d, stopAt(doc, m, to.id, d) + extra));
        for (const size of [150, 180, 210, 240]) {
          for (const sgn of [1, -1]) {
            const sw = sgn * size * DEG;
            if (dot(sub(arcMid(t2, h2, sw), t2), out) <= 0) continue;
            const { center, radius } = arcCenter(t2, h2, sw);
            // the head points from where its base meets the arc to its tip (as it is drawn)
            const back = Math.min(Math.abs(sw) / 2, (hl * 0.8) / radius);
            const base = add(center, fromAngle(angleOf(sub(h2, center)) - sgn * back, radius));
            const score = angleBetween(sub(h2, base), sub(c1, h2)) + 0.002 * size + 0.8 * extra / L;
            if (score < bestScore) { bestScore = score; best = { tail: t2, head: h2, sweep: sw, small: true, start: from }; }
          }
        }
      }
    }
    if (best) return best;
  }

  // try both sides (or the one asked for) and a range of curls; keep the arc that stays clear of
  // the structure, preferring the usual bend and curl. Where none does, try S shapes.
  const prefer = chord < 1.6 * L ? 120 * DEG : 90 * DEG;
  const usual = bend ?? 1;
  const sides = side !== undefined ? [side] : [usual, -usual];
  const skip = endAtoms(doc, from, to);
  /** Where a side's arrow starts and what it points at (a new bond from the side it comes from). */
  const ends = (sd: number) => {
    const ob = mul(left, sd);
    // a bond's electrons leave from beside it, on the side the arrow bends to; a π bond's from
    // its middle as drawn (between its two lines)
    const t0 = from.kind === 'bond' ? (piEnd(doc, from) ? bondMiddle(doc, m, from.id) : add(c0, mul(ob, 0.08 * L))) : tail;
    let end = c1;
    if (piEnd(doc, to)) {
      const mid = bondMiddle(doc, m, to.id);
      const [q1, q2] = p1!.map((id) => doc.atoms.get(id)!);
      let n = perp(norm(sub(q2, q1)));
      if (dot(sub(t0, mid), n) < 0) n = mul(n, -1);
      end = add(mid, mul(n, 0.05 * L));
    } else if (p1) {
      const [q1, q2] = p1.map((id) => doc.atoms.get(id)!);
      let n = perp(norm(sub(q2, q1)));
      if (dot(sub(t0, c1), n) < 0) n = mul(n, -1);
      end = add(c1, mul(n, (to.kind === 'gap' ? 0.06 : 0.12) * L));
      // a new bond to a labelled atom (PdLn…): point at the open part of the gap, clear of the label
      if (to.kind === 'gap') end = clearOfLabels(doc, m, end, q1, q2, p1);
    }
    return { t0, end };
  };
  /** The way an arrow should set off: out from its lone pair, or straight off its bond on the side it bends to. */
  const departure = (sd: number): Vec | null => {
    if (from.kind !== 'bond') return lean;
    const [q1, q2] = p0!.map((id) => doc.atoms.get(id)!);
    const n = perp(norm(sub(q2, q1)));
    return dot(n, left) * sd >= 0 ? n : mul(n, -1);
  };
  const hl = doc.style.arrowHeadLength ?? doc.style.lineWidth * 10;
  let best: PushArrow | null = null, bestScore = Infinity, bestClash = Infinity;
  if (!o.s) {
    for (const sd of sides) {
      const ob = mul(left, sd);
      const { t0, end } = ends(sd);
      // heads into an atom: where the curve meets it, or (a bare carbon) in the open space round it
      // nearest the way the arrow comes from, so the head doesn't lie along one of its bonds
      // (a label's atom is pointed at where the curve meets its label)
      const opens: (Vec | null)[] = to.kind === 'atom' && !m.atomBoxes(doc.atoms.get(to.id)!).length ? [null, ...openWays(doc, to.id, t0)] : [null];
      for (const deg of [60, 75, 90, 105, 120, 135, 150]) for (const way of opens) {
        const size = deg * DEG;
        const target = way ? add(c1, mul(way, stopAt(doc, m, (to as { id: number }).id, way))) : end;
        const sweep0 = dot(sub(arcMid(t0, target, size), t0), ob) > 0 ? size : -size;
        const arc = to.kind === 'atom' && !way ? trimHead(doc, m, t0, c1, sweep0, to.id) : { head: target, sweep: sweep0 };
        if (!arc) continue;
        const clash = arcClash(doc, m, t0, arc.head, arc.sweep, skip, o.self);
        const pts = arcPoints(t0, arc.head, arc.sweep);
        // it sets off the way it should (not at a slant), and its head comes in through open space
        // pointing at the atom
        const off = slant(pts[0], t0, departure(sd));
        const onBonds = to.kind === 'atom' ? headOnBonds(doc, to.id, c1, arc.head, pts, hl) : 0;
        const aim = way ? Math.max(0, angleBetween(sub(arc.head, pts[pts.length - 1]), sub(c1, arc.head)) - 30 * DEG) / (60 * DEG) : 0;
        const score = clash + 0.35 * Math.abs(size - prefer) / (90 * DEG) + (sd !== usual ? 0.25 : 0) + 0.6 * off + 3 * onBonds + aim;
        if (score < bestScore) { bestScore = score; bestClash = clash; best = { tail: t0, head: arc.head, sweep: arc.sweep, start: from }; }
      }
    }
  }
  // an S: asked for, or the only way round (one curve would run into the structure)
  if ((o.s || bestClash > 0.3) && !o.arcOnly) {
    let bestS: PushArrow | null = null, sScore = Infinity, sClash = Infinity;
    for (const sd of sides) {
      const { t0, end } = ends(sd);
      for (const c of o.keep?.length ? [o.keep.map((q) => ({ ...q }))] : sCandidates(t0, end, sd, from.kind === 'atom' || from.kind === 'pair' ? lean : null)) {
        const shaped = to.kind === 'atom' ? sToAtom(doc, m, t0, c1, c, to.id) : { head: end, bez: c };
        if (!shaped) continue;
        const pts = bezPoints({ tail: t0, head: shaped.head, bez: shaped.bez })!;
        const clash = pathClash(doc, m, sampleBez(pts), t0, shaped.head, skip, o.self);
        // coming in along one of the atom's bonds hides the head in the bond
        const along = to.kind === 'atom' ? bondDirs(doc, to.id).reduce((t, b) => t + Math.max(0, dot(norm(sub(shaped.head, c1)), b) - Math.cos(55 * DEG)), 0) : 0;
        const off = slant(chordPoint(t0, shaped.head, shaped.bez[0]), t0, departure(sd));
        const score = clash + 3 * along + (sd !== usual ? 0.25 : 0) + 0.1 * Math.abs(Math.abs(shaped.bez[0].y) - 0.8) + 0.6 * off;
        if (score < sScore) { sScore = score; sClash = clash; bestS = { tail: t0, head: shaped.head, sweep: 0, bez: shaped.bez, start: from }; }
      }
    }
    // an S when asked for; otherwise only when it is clearly clearer than the best curve
    if (bestS && (o.s || !best || sClash < bestClash - 0.25)) { best = bestS; bestClash = sClash; }
  }
  // still running into something: a longer way round, through a point or two off to one side
  if (bestClash > 0.3 && !o.arcOnly && !o.keep?.length) {
    let bestD: PushArrow | null = null, dScore = Infinity, dClash = Infinity;
    for (const sd of sides) {
      const { t0, end } = ends(sd);
      for (const anchors of detourAnchors(t0, end, sd, L)) {
        const pts = throughPoints(anchors);
        const bez = pts.slice(1, -1).map((q) => chordLocal(t0, end, q));
        const shaped = to.kind === 'atom' ? sToAtom(doc, m, t0, c1, pts.slice(1, -1).map((q) => chordLocal(t0, c1, q)), to.id) : { head: end, bez };
        if (!shaped) continue;
        const path = bezPoints({ tail: t0, head: shaped.head, bez: shaped.bez })!;
        const clash = pathClash(doc, m, sampleBez(path, 10 * (anchors.length - 1)), t0, shaped.head, skip, o.self);
        // the shortest way round that is clear, on the usual side
        const length = sampleBez(path, 16).reduce((t, q, i, a) => (i ? t + dist(q, a[i - 1]) : t), 0) / Math.max(dist(t0, shaped.head), 1e-6);
        const score = clash + 0.15 * length + (sd !== usual ? 0.25 : 0);
        if (score < dScore) { dScore = score; dClash = clash; bestD = { tail: t0, head: shaped.head, sweep: 0, bez: shaped.bez, start: from }; }
      }
    }
    if (bestD && dClash < bestClash - 0.25) return bestD;
  }
  return best;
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

/** Stop an arc short of the atom at its end, staying on the same circle, clear of its label. */
function trimHead(doc: Doc, m: Measure, tail: Vec, c1: Vec, sweep: number, id: number): { head: Vec; sweep: number } | null {
  const { center, radius } = arcCenter(tail, c1, sweep);
  // the arrow arrives along the circle; step back from the atom until clear of its label
  const a1 = angleOf(sub(tail, center)) + sweep;
  let trim = 0;
  for (let i = 0; i < 60; i++) {
    const p = add(center, fromAngle(a1 - Math.sign(sweep) * trim, radius));
    const d = norm(sub(p, c1));
    if (dist(p, c1) >= stopAt(doc, m, id, d)) break;
    trim += 1.5 * DEG;
  }
  if (trim >= Math.abs(sweep) - 10 * DEG) return null;
  return { head: add(center, fromAngle(a1 - Math.sign(sweep) * trim, radius)), sweep: sweep - Math.sign(sweep) * trim };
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
  return pathClash(doc, m, arcPoints(tail, head, sweep), tail, head, own, self);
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
const arrowLines = new WeakMap<Doc, { version: number; lines: { id: number; pts: Vec[]; head: Vec; heads: boolean }[] }>();
function otherArrows(doc: Doc): { id: number; pts: Vec[]; head: Vec; heads: boolean }[] {
  const got = arrowLines.get(doc);
  if (got && got.version === doc.version) return got.lines;
  const lines = [...doc.arrows.values()].filter((r) => !isElbow(r) && !r.hidden).map((r) => ({ id: r.id, pts: arrowPath(r), head: r.head, heads: r.headStyle !== 'none' }));
  arrowLines.set(doc, { version: doc.version, lines });
  return lines;
}

/**
 * How badly a line through `pts` (from tail to head) runs into things, as arcClash counts it:
 * also other arrows (except `self`, the arrow being redrawn), whose lines it shouldn't run
 * along and whose heads its own head shouldn't sit on, and labels its head shouldn't hide under.
 */
export function pathClash(doc: Doc, m: Measure, pts: Vec[], tail: Vec, head: Vec, own: Set<number> = new Set(), self?: number): number {
  const L = doc.style.bondLength;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of [tail, head, ...pts]) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
  const near = (p: Vec) => p.x > x1 - 1.5 * L && p.x < x2 + 1.5 * L && p.y > y1 - 1.5 * L && p.y < y2 + 1.5 * L;
  const atoms = [...doc.atoms.values()].filter(near);
  const labelled = new Map(atoms.map((a) => [a.id, m.atomBoxes(a)]));
  const bonds = [...doc.bonds.values()].map((b) => [doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!, b] as const).filter(([p, q]) => near(p) || near(q));
  const symbols = [...doc.shapes.values()].filter((s) => s.kind === 'symbol').map(shapeCentre).filter(near);
  let bad = 0;
  for (const p of pts) {
    // right by its ends, an arrow is meant to touch what it starts and ends on
    const endGap = Math.min(dist(p, tail), dist(p, head));
    if (endGap < 0.16 * L) continue;
    const hurt = (gap: number, want: number) => { if (gap < want) bad += ((want - gap) / want) ** 2; };
    for (const a of atoms) {
      const boxes = labelled.get(a.id)!;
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
    for (const c of symbols) hurt(dist(p, c), 0.1 * L);
  }
  // other arrows: keep off their lines, and keep the head off their heads (where two would show as one)
  const hurt = (gap: number, want: number, k = 1) => { if (gap < want) bad += k * ((want - gap) / want) ** 2; };
  for (const o of otherArrows(doc)) {
    if (o.id === self || !o.pts.some(near)) continue;
    for (const p of pts) {
      if (Math.min(dist(p, tail), dist(p, head)) < 0.16 * L) continue;
      for (const q of o.pts) hurt(dist(p, q), 0.07 * L, 0.3);
    }
    if (o.heads) hurt(dist(head, o.head), 0.4 * L, 3);
    for (const q of o.pts) hurt(dist(head, q), 0.1 * L, 0.5);
  }
  // the head out in the open, not under another atom's label (its own atom's is seen to as it is drawn)
  for (const a of atoms) if (!own.has(a.id)) for (const b of labelled.get(a.id)!) {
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
    if (!atomDrawn(doc, a.id)) continue;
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
    if (d >= 0.3 * L || !atomDrawn(doc, b.a1)) continue;
    // (the nearest bond: one found later replaces an earlier one only when it is nearer)
    if (d < 0.3 * L && (best.kind === 'point' || d < bestD)) { bestD = d; best = { kind: 'bond', id: b.id }; }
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
function widePair(doc: Doc, p: Vec): { end: PushEnd; d: number; owner: number } | null {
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
  if (e.kind === 'pair') {
    const pair = doc.shapes.get(e.id)!;
    const owner = pairOwner(doc, pair);
    const pc = shapeCentre(pair);
    const d = owner !== null ? norm(sub(pc, doc.atoms.get(owner)!)) : norm(sub(toward, pc));
    const size = Math.max(Math.abs(pair.x2 - pair.x1), Math.abs(pair.y2 - pair.y1));
    return add(pc, mul(d, arrowGaps.start !== null ? size / 2 + arrowGaps.start : Math.max(0.09 * L, size / 2 + 0.05 * L)));
  }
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
export function cleanUpArrow(doc: Doc, m: Measure, r: Pick<Arrow, 'tail' | 'head' | 'sweep'> & Partial<Pick<Arrow, 'bez' | 'id'>>): PushArrow | null {
  const from = tailEnd(doc, pushEndAt(doc, m, r.tail, 'tail'), r.tail);
  let to = headEnd(doc, pushEndAt(doc, m, r.head, 'head'), r.head);
  if (sameEnd(from, to)) to = { kind: 'point', p: r.head };
  if (from.kind === 'point' && to.kind === 'point') return freeArc(doc, m, r);
  return pushArrow(doc, m, from, to, { s: isSBez(r.bez), self: r.id });
}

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
  return pathClash(doc, m, pts.slice(1, -1), r.tail, r.head, own, r.id);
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
        const clash = pathClash(doc, m, sampleBez(bezPoints({ tail: r.tail, head: r.head, bez })!), r.tail, r.head, undefined, r.id);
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
  // the parts of a label off the atom itself (an H, a charge) take room as a bond does, so a lone
  // pair on OH goes on the O, not past the H
  const parts = m.atomBoxes(a).map((b) => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 })).filter((c) => dist(c, a) > 0.3 * doc.style.bondLength);
  const avoid = [...bondDirs(doc, id), ...parts.map((p) => norm(sub(p, a))), ...taken.map((p) => norm(sub(p, a)))];
  // with nothing round it, the first goes above (where people look for a charge or lone pair)
  let best = { x: 0, y: -1 }, bestOpen = -Infinity;
  for (let k = 0; k < 24; k++) {
    const d = fromAngle(-90 * DEG + k * 15 * DEG);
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

/** The centre of a symbol `size` across on an atom, in direction `dir` from it, just clear of its label. */
export function symbolAt(doc: Doc, m: Measure, id: number, dir: Vec, size: number): Vec {
  const a = doc.atoms.get(id)!;
  const L = doc.style.bondLength;
  const boxes = m.atomBoxes(a);
  const reach = boxes.length ? labelReach(a, boxes, dir) + 0.06 * L : 0.18 * L;
  return add(a, mul(dir, reach + size / 2));
}
