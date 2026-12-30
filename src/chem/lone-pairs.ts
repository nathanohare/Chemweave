// Where an atom's lone pairs go, and how many it has: one set of rules for the lone pair tool, Show Lone Pairs,
// the pairs the arrow tools offer, and the pairs of a drawn intermediate or resonance structure.
//
// Standard orientation:
//  1. A pair never sits on a bond, the rest of its atom's label, another atom's letters, or a symbol, arrow or caption.
//  2. Pairs share the widest open space round the atom, evenly spaced: two 109° apart (120° on an sp2 atom, such as a carbonyl's oxygen), three or more 90° apart.
//  3. Pairs that would be less than 90° apart there go to the next widest space as well (one on each side of a straight ether).
//  4. A pair on its own goes straight above, below or beside its letter when that side is open, else in the middle of its space.
//     That of an sp2 atom with two bonds (pyridine, an imine) is midway between them on the outside, 120° from each,
//     and that of an sp one (a nitrile) straight on from its triple bond.
//     Any pair within a few degrees of level or upright is drawn so.
//  5. Pairs put somewhere by hand, or that an arrow starts from, stay, and the others are spaced about them.
// (One drawn for an arrow is placed by pairStarts in mechanism.ts, which may set it at 90° to the bond the arrow goes to.)
// The atom's charge is placed after its pairs (charge-signs.ts), in a corner they leave.

import { isMetalAtom, isOxideBond, outsideValence } from '../model';
import type { Arrow, Atom, Doc, Shape } from '../model';
import { plainText } from '../richtext';
import { angleOf, DEG, dist, fromAngle, normAngle, perp, type Rect, type Vec } from '../geom';
import { arrowDrawn, atomDrawn, figureHeld } from '../editor/frames';
import { circledShift, electronsOf, OCTET, sharedOrders, type Electrons } from './atom-electrons';
import { groupNumber, hasImplicitH, implicitHydrogens, valenceOfBonds } from './elements';
import { heldAtoms } from './hydrogens';
import { makePin, RADICAL_IONS, shapeAxis, symbolOwner } from './pins';
import { labelBridge } from './diatomic-bridge';
import { atomLabelGraph } from './labels';
import { pushAll } from '../io/min-max';
import type { Measure } from '../editor/arrange';
import { ARROW_GAP_MAX, arrowPath, behindLabel, hybridPair, bondDirs, nearSide, isLonePair, labelParts, pairOwner, PAIR_HALF, PAIR_SIZE, pairsOn, pairWay, placedSign, symbolAt, symbolShown, unpairedOn, widePair, withoutCharge } from './mechanism';
import { arrowStart } from './label-sides';

const FULL = 2 * Math.PI;
/** How near a pair may come to a bond, to another part of its atom's label, and to another pair. */
const OFF_BOND = 60 * DEG, OFF_LABEL = 75 * DEG, APART = 90 * DEG;

/** Straight up, right, down and left of a letter. */
const SIDES = [-90, 0, 90, 180].map((d) => d * DEG);

const between = (a: number, b: number) => { const d = normAngle(a - b); return Math.min(d, FULL - d); };
const centre = (s: Shape): Vec => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });

/** An open space round an atom: from one thing in the way to the next, and how far from each a pair keeps. `pair` for an end that is a pair already there. */
interface Space { from: number; width: number; a: { off: number; pair: boolean }; b: { off: number; pair: boolean } }

/** Where `k` pairs go in a space (angles from its start), and how well they fit: the least room any has, 90° or more being all it needs. */
function fill(s: Space, k: number, ideal: number): { at: number[]; fit: number } {
  const { width: w, a, b } = s;
  let at: number[], step = ideal;
  const room = (gap: number, e: { off: number; pair: boolean }) => (e.pair ? gap : (gap * APART) / e.off);
  if (a.pair && b.pair) { step = w / (k + 1); at = Array.from({ length: k }, (_, i) => step * (i + 1)); }
  else if (a.pair || b.pair) {
    step = Math.min(ideal, Math.max(0, w - (a.pair ? b.off : a.off)) / k);
    at = Array.from({ length: k }, (_, i) => (a.pair ? step * (i + 1) : w - step * (k - i)));
  } else {
    const lo = a.off, hi = w - b.off;
    if (hi < lo) { const mid = (w * a.off) / (a.off + b.off); at = Array.from({ length: k }, () => mid); step = 0; }
    else {
      step = k > 1 ? Math.min(ideal, (hi - lo) / (k - 1)) : 0;
      // (in the middle of what is open, or as near it as leaves each end its room)
      const first = Math.max(lo, Math.min(hi - step * (k - 1), (w - step * (k - 1)) / 2));
      at = Array.from({ length: k }, (_, i) => first + i * step);
    }
  }
  return { at, fit: Math.min(APART, ...(k > 1 ? [step] : []), room(at[0], a), room(w - at[k - 1], b)) };
}

/** What a pair may not sit on near an atom, its own bonds and label apart: other atoms' letters, symbols, short captions and curved arrows. */
function thingsNear(doc: Doc, m: Measure, id: number, skip: ReadonlySet<number>): (at: Vec) => boolean {
  const a = doc.atoms.get(id)!, L = doc.style.bondLength, boxes: Rect[] = [], points: Vec[] = [];
  const near = (b: Rect) => b.x1 < a.x + 1.5 * L && b.x2 > a.x - 1.5 * L && b.y1 < a.y + 1.5 * L && b.y2 > a.y - 1.5 * L;
  for (const o of doc.atomsNear(a, 2 * L)) if (o.id !== id && atomDrawn(doc, o.id)) pushAll(boxes, m.atomBoxes(o).filter(near));
  for (const s of doc.shapes.values()) {
    // (the atom's own sign makes room for its pairs: charge-signs.ts)
    if (s.kind !== 'symbol' || skip.has(s.id) || s.symbol === 'Lobe') continue;
    // (where it is first: the rest is asked only of the few by the atom)
    const b = { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) };
    // (one moved by hand stays, and the pairs go round it)
    if (near(b) && symbolShown(doc, s) && placedSign(doc, m, s) !== id) boxes.push(b);
  }
  // (nor a hidden figure's text)
  const away = figureHeld(doc).hidden.captions;
  for (const c of doc.captions.values()) if (!c.hidden && !c.ole?.hidden && !away.has(c.id) && dist(c, a) < 6 * L && plainText(c.runs).length <= 40) { const b = m.captionBox(c); if (near(b)) boxes.push(b); }
  for (const r of doc.arrows.values()) if ((r.sweep || r.bez?.length) && arrowDrawn(doc, r) && dist(r.tail, a) < 6 * L) for (const p of arrowPath(r, 24)) if (dist(p, a) < 1.2 * L) points.push(p);
  // (far enough from a curved arrow's line for both dots to show clear of it)
  const r = PAIR_SIZE / 2, clear = PAIR_HALF + 0.13 * L;
  return (at) => boxes.some((b) => b.x1 < at.x + r && b.x2 > at.x - r && b.y1 < at.y + r && b.y2 > at.y - r) || points.some((p) => dist(p, at) < clear);
}

/**
 * Which ways `n` lone pairs go round an atom in standard orientation (see the top of this file), about any already
 * there that stay (`fixed`, the ways they point). In order round the atom. `skip`: symbols not in the way (pairs being moved).
 */
export function pairDirs(doc: Doc, m: Measure, id: number, n: number, fixed: readonly Vec[] = [], skip: ReadonlySet<number> = new Set()): Vec[] {
  if (n <= 0) return [];
  const bare = withoutCharge(m), a = doc.atoms.get(id)!, all = n + fixed.length;
  const flat = (doc.adj.get(id) ?? []).some((b) => doc.bonds.get(b)!.order > 1);
  const ideal = all <= 2 ? (flat ? 120 : 109) * DEG : all <= 4 ? APART : FULL / all;
  const walls = [
    ...bondDirs(doc, id).map((d) => ({ at: normAngle(angleOf(d)), off: OFF_BOND, pair: false })),
    ...labelParts(doc, bare, id).map((d) => ({ at: normAngle(angleOf(d)), off: OFF_LABEL, pair: false })),
    // (a radical's dot takes room as a pair does)
    ...pairsOn(doc, id).filter((s) => s.symbol === 'Electron' && !skip.has(s.id)).map((s) => ({ at: normAngle(angleOf(pairWay(doc, m, id, s))), off: APART, pair: true })),
    ...fixed.map((d) => ({ at: normAngle(angleOf(d)), off: ideal, pair: true })),
  ].sort((x, y) => x.at - y.at);
  const lettered = m.atomBoxes(a).length > 0, blocked = behindLabel(doc, bare, id), hit = thingsNear(doc, m, id, skip);
  let ways: { at: number; alone: boolean }[] = [];
  const labeled = labelParts(doc, bare, id).length > 0;
  if (!walls.length) {
    // nothing round it: the first straight up, four on the letter's sides
    const step = n === 1 ? 0 : n >= 3 ? FULL / Math.max(4, n) : ideal, first = n === 2 ? -Math.PI / 2 - step / 2 : n === 3 ? -Math.PI : -Math.PI / 2;
    ways = Array.from({ length: n }, (_, i) => ({ at: first + i * step, alone: n === 1 }));
  } else {
    const spaces: Space[] = walls.map((w, i) => {
      const next = walls[(i + 1) % walls.length];
      return { from: w.at, width: walls.length === 1 ? FULL : normAngle(next.at - w.at), a: w, b: next };
    }).filter((s) => s.width > 1e-6);
    // (all of them on one line out from the atom: bonds drawn over each other)
    if (!spaces.length) spaces.push({ from: walls[0].at, width: FULL, a: walls[0], b: walls[0] });
    // how open each is, a wall that is a pair counting for less room than a bond
    const mid = (s: Space) => s.from + s.width / 2;
    // (of spaces as wide, one with a side of the letter in its middle, then the one nearest the top)
    const square = (s: Space) => (lettered && SIDES.some((d) => between(d, mid(s)) < 10 * DEG) ? 0 : 1);
    const order = spaces.map((s, i) => ({ s, i })).sort((x, y) => (Math.abs(y.s.width - x.s.width) > 3 * DEG ? y.s.width - x.s.width : square(x.s) - square(y.s) || Math.sin(mid(x.s)) - Math.sin(mid(y.s)) || x.i - y.i)).map((x) => x.s);
    const top = order.slice(0, 5);
    const step = (s: Space) => { const [x, y] = fill(s, 2, ideal).at; return y - x; };
    let best: number[] = [], bestFit = -1;
    // every way to share the pairs out among the widest spaces: all in the widest first, so a tie keeps them together
    const share = (i: number, left: number, got: number[]) => {
      if (i === top.length - 1 || !left) {
        const counts = [...got, left], fit = Math.min(...counts.map((k, j) => (k ? fill(top[j], k, ideal).fit : APART)));
        if (fit > bestFit + 1e-3) { bestFit = fit; best = counts; }
        return;
      }
      for (let k = left; k >= 0; k--) share(i + 1, left - k, [...got, k]);
    };
    if (n <= 8) share(0, n, []);
    else best = top.map((_, i) => Math.floor(n / top.length) + (i < n % top.length ? 1 : 0));
    ways = best.flatMap((k, i) => (k ? fill(top[i], k, ideal).at.map((x) => ({ at: top[i].from + x, alone: !top[i].a.pair && !top[i].b.pair && (k === 1 || (k === 2 && labeled && step(top[i]) < ideal - 8 * DEG)) })) : []));
  }
  const bent = all === 1 ? hybridPair(doc, id) : null;
  if (bent) ways = [{ at: angleOf(bent), alone: false }];
  const at: number[] = [];
  // (within a degree: a drawn angle is seldom exact)
  const clearOf = (t: number, others: number[], ease: number) => walls.every((w) => between(t, w.at) > (w.pair ? 70 * DEG : OFF_BOND) * ease - DEG) && others.every((o) => between(t, o) > 70 * DEG * ease - DEG);
  const free = (t: number) => { const d = fromAngle(t); return !blocked(d) && !hit(symbolAt(doc, m, id, d, PAIR_SIZE)); };
  ways.forEach((w, i) => {
    const others = [...at, ...ways.slice(i + 1).map((x) => x.at)];
    let t = w.at;
    if (w.alone && lettered) {
      // (the only one goes to whichever side is open, one of several stays in its own space)
      const sides = SIDES.filter((s) => (all === 1 || between(s, w.at) < 46 * DEG) && clearOf(s, others, 1) && free(s)).sort((x, y) => between(x, w.at) - between(y, w.at));
      if (sides.length) t = sides[0];
    }
    if (lettered) { const s = nearSide(t); if (clearOf(s, others, 1) && free(s)) t = s; }
    if (!free(t)) {
      // the nearest way that is clear, giving up some of the room it would have only when it must
      search: for (const ease of [1, 0.8, 0.6]) for (let k = 1; k <= 36; k++) for (const sg of [1, -1]) {
        const s = w.at + sg * k * 5 * DEG;
        if (clearOf(s, others, ease) && free(s)) { t = s; break search; }
      }
    }
    at.push(t);
  });
  return at.map((t) => fromAngle(t));
}

/** Whether a curved arrow starts at this drawn pair. */
export function arrowFromPair(doc: Doc, pair: Shape, arrows: Iterable<Arrow> = doc.arrows.values()): boolean {
  const c = centre(pair), L = doc.style.bondLength;
  // (one from a bond starts there, however near the pair is)
  for (const r of arrows) if (r.pin?.tail?.on !== 'bond' && (r.sweep || r.bez?.length) && dist(r.tail, c) < 0.3 * L + ARROW_GAP_MAX && arrowDrawn(doc, r)) {
    if (dist(r.tail, c) < 0.35 * L) return true;
    // (drawn with a wider gap, as Settings allows)
    const on = r.pin?.tail?.on === 'atom' && r.pin.tail.ref[0] === pairOwner(doc, pair) ? widePair(doc, r.tail) : null;
    if (on?.end.kind === 'pair' && on.end.id === pair.id) return true;
  }
  return false;
}

/** The lone pairs drawn on an atom, and which of them stay where they are when more are drawn or some are taken away. */
function drawnPairs(doc: Doc, m: Measure, id: number): { move: Shape[]; stay: Shape[] } {
  const own = pairsOn(doc, id).filter(isLonePair);
  const way = (s: Shape) => pairWay(doc, m, id, s), skip = new Set(own.map((s) => s.id));
  const held = own.filter((s) => arrowFromPair(doc, s)), loose = own.filter((s) => !held.includes(s));
  // the loose ones are the program's to move only where they are as it would put them
  const dirs = pairDirs(doc, m, id, loose.length, held.map(way), skip);
  // (as far out too: one pulled away from its atom was moved by hand)
  const placed = loose.length > 0 && matched(loose, dirs, way).every((x) => between(angleOf(x.dir), angleOf(way(x.pair))) < 4 * DEG && dist(centre(x.pair), pairAt(doc, m, id, x.dir).at) < 0.12 * doc.style.bondLength);
  return placed ? { move: loose, stay: held } : { move: [], stay: own };
}

/** The lone pairs of an atom that are where the program put them, for morePairs once the atom has changed. */
export const loosePairs = (doc: Doc, m: Measure, id: number): Set<number> => new Set(drawnPairs(doc, m, id).move.map((s) => s.id));

/** Is this lone pair where the program put it, with no arrow starting from it, so that it moves out of a new arrow's way? */
export function pairMoves(doc: Doc, m: Measure, s: Shape): boolean {
  const id = isLonePair(s) ? pairOwner(doc, s) : null;
  return id !== null && drawnPairs(doc, m, id).move.includes(s);
}

/**
 * Moves the lone pairs of these atoms that a new arrow runs over, or close by, to where they are clear of it: only
 * `loose` ones (pairMoves, asked before the arrow was drawn). Inside an edit.
 */
export function pairsClearOf(doc: Doc, m: Measure, r: Arrow, loose: ReadonlySet<number>): void {
  const line = arrowPath(r, 28), close = PAIR_HALF + 0.13 * doc.style.bondLength;
  const hit = [...loose].map((id) => doc.shapes.get(id)!).filter((s) => s && !arrowFromPair(doc, s) && line.some((p) => dist(p, centre(s)) < close));
  for (const id of new Set(hit.map((s) => pairOwner(doc, s)))) if (id !== null) rearrangePairs(doc, m, id, loose);
}

/** Puts an atom's `loose` lone pairs (pairMoves, asked before its bonds or label changed) in standard orientation again, the others staying. Inside an edit. */
export function rearrangePairs(doc: Doc, m: Measure, id: number, loose: ReadonlySet<number>): void {
  const own = pairsOn(doc, id).filter(isLonePair), way = (s: Shape) => pairWay(doc, m, id, s);
  const move = own.filter((s) => loose.has(s.id) && !arrowFromPair(doc, s)), stay = own.filter((s) => !move.includes(s));
  const dirs = pairDirs(doc, m, id, move.length, stay.map(way), new Set(own.map((s) => s.id)));
  for (const { pair, dir } of matched(move, dirs, way)) movePair(doc, m, id, pair, dir);
}

/** Moves a drawn lone pair to point `dir` from its atom, stuck there. */
function movePair(doc: Doc, m: Measure, id: number, pair: Shape, dir: Vec): void {
  const { at, box } = pairAt(doc, m, id, dir);
  doc.updateShape(pair.id, box);
  const pin = makePin(doc, 'atom', [id], at, shapeAxis(doc.shapes.get(pair.id)!));
  if (pin) doc.updateShape(pair.id, { pin });
}

/** Each pair with the way nearest its own, each way used once. */
function matched(pairs: readonly Shape[], dirs: readonly Vec[], way: (s: Shape) => Vec): { pair: Shape; dir: Vec }[] {
  const left = [...dirs];
  return pairs.map((pair) => {
    let k = 0;
    left.forEach((d, i) => { if (between(angleOf(d), angleOf(way(pair))) < between(angleOf(left[k]), angleOf(way(pair)))) k = i; });
    return { pair, dir: left.splice(k, 1)[0] };
  });
}

/**
 * Where `more` lone pairs go on an atom, and where those the program placed move to so all are in standard orientation:
 * one put by hand, or that an arrow starts from, stays. `loose`: those to move (loosePairs), asked before a change to the
 * atom's bonds or label that gives its pairs other places.
 */
export function morePairs(doc: Doc, m: Measure, id: number, more: number, loose?: ReadonlySet<number>): { move: { pair: Shape; dir: Vec }[]; dirs: Vec[] } {
  const own = loose ? pairsOn(doc, id).filter(isLonePair) : [];
  const { move, stay } = loose ? { move: own.filter((s) => loose.has(s.id)), stay: own.filter((s) => !loose.has(s.id)) } : drawnPairs(doc, m, id);
  const way = (s: Shape) => pairWay(doc, m, id, s);
  const dirs = pairDirs(doc, m, id, move.length + more, stay.map(way), new Set([...move, ...stay].map((s) => s.id)));
  const moved = matched(move, dirs, way);
  return { move: moved, dirs: dirs.filter((d) => !moved.some((x) => x.dir === d)) };
}

/** The electrons of the atom a group's label is read from (the O of OMe, the N of NMe2), as electronsOf gives an atom's. */
function headElectrons(doc: Doc, id: number): Electrons | null {
  const a = doc.atoms.get(id)!;
  if (!a.label || a.multi || a.attach) return null;
  // (a hydrogen or ionic bond takes none of its electrons; one to a metal is counted as any other)
  // (OCH2 or CONH between two atoms: the bond that meets its other end is not this atom's)
  const link = a.group ? null : labelBridge(doc, a);
  // (a dative bond is that atom's only where it starts there, not at the O of CHOH: arrowStart)
  const arrows = (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!).filter((b) => b.display === 'dative'), later = arrows.filter((b) => b.a1 === id && arrowStart(doc, b) > 0).length;
  const { orders, given: out, taken } = link ? { orders: (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!).filter((b) => b.id !== link.second && (!outsideValence(b) || (b.display === 'ionic' && b.id === link.gives))).map((b) => b.order), given: 2 * arrows.filter((b) => b.a1 === id).length, taken: 2 * arrows.filter((b) => b.a2 === id).length }
    : sharedOrders(doc, id, true) ?? { orders: (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!).filter((b) => b.display !== 'hydrogen' && b.display !== 'ionic').map((b) => b.order), given: 2 * later, taken: 0 }, given = out - 2 * later;
  const g = link?.graph ?? atomLabelGraph(a, Math.round(orders.reduce<number>((sum, o) => sum + o, 0))), head = g?.atoms[0];
  // (the atom drawn at the label's own place, not the N of a label written from its far end, O2N)
  // (nor one with the mass number of an atom inside it, the ¹⁸O of SCH2CH2OH, whose element the drawn atom then has)
  const inside = !!g && !!a.isotope && !a.group && g.atoms.some((x, i) => i > 0 && x.z === a.z);
  if (!g || !head || head.dummy || head.aromatic || (!link && head.z !== a.z && !inside)) return null;
  const group = groupNumber(head.z);
  if (group === null || group < 13) return null;
  let bonds = valenceOfBonds(orders, head.z);
  for (const b of g.bonds) if (b.a === 0 || b.b === 0) bonds += b.order;
  const v = head.z === 2 ? 2 : group - 10, signs = g.atoms.map((x) => Math.sign(x.charge) * Math.sign(a.charge)), charge = (head.charge ?? 0) || (signs.includes(1) && !signs.includes(-1) ? 0 : a.charge);
  // (the charge beside a label whose graph has it already on other atoms, the two O⁻ of OPO3 2−, is not this atom's)
  // (a label that leaves its hydrogens unsaid still has them: the three of Me)
  // (nor has the O of an N-oxide drawn N→O any)
  const oxide = (doc.adj.get(id) ?? []).some((b) => { const x = doc.bonds.get(b)!; return x.a2 === id && isOxideBond(doc, x); });
  const h = oxide ? 0 : head.hCount ?? (hasImplicitH(head.z) ? implicitHydrogens(head.z, bonds, charge) : 0);
  // (the N of an NH in a ring drawn with a circle)
  bonds += circledShift(head.z, orders, v - charge - bonds - h - (a.radical === 'doublet' ? 1 : 0));
  return { v, h, bonds, nb: v - charge - bonds - h - given, dative: given + taken };
}

/** An atom's electrons (electronsOf), or those of the atom its group's label is read from. */
export const shellOf = (doc: Doc, id: number): Electrons | null => electronsOf(doc, id, true) ?? (doc.atoms.has(id) ? headElectrons(doc, id) : null);

/** The most lone pairs counted on an atom, its s, p and d orbitals all full: a damaged file's charge of −10,000 would be thousands to find room for. */
const MOST_PAIRS = 9;

/** How many lone pairs an atom really has as it is drawn (0 where its electrons can't be told: a metal, a label that can't be read). */
export function pairCount(doc: Doc, id: number): number {
  const e = shellOf(doc, id);
  return e ? Math.max(0, Math.min(MOST_PAIRS, Math.floor((e.nb - unpairedOn(doc, id)) / 2))) : 0;
}

/** How many of an atom's lone pairs aren't drawn. */
export const pairsMissing = (doc: Doc, id: number): number => Math.max(0, pairCount(doc, id) - pairsOn(doc, id).filter(isLonePair).length);

/** A lone pair symbol's ends for one pointing `dir` from an atom. */
export function pairAt(doc: Doc, m: Measure, id: number, dir: Vec): { at: Vec; box: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'> } {
  const at = symbolAt(doc, m, id, dir, PAIR_SIZE), n = perp(dir);
  return { at, box: { x1: at.x - n.x * PAIR_HALF, y1: at.y - n.y * PAIR_HALF, x2: at.x + n.x * PAIR_HALF, y2: at.y + n.y * PAIR_HALF } };
}

/** Draws lone pairs on an atom in standard orientation, `more` of them, or one pointing `dir`, `as` dots or bars. Inside an edit. Gives the new pairs. (`loose`: see morePairs.) */
export function drawPairs(doc: Doc, m: Measure, id: number, more: number, dir?: Vec, as?: 'LonePair' | 'LonePairBar', loose?: ReadonlySet<number>): number[] {
  const plan = dir ? { move: [], dirs: [dir] } : morePairs(doc, m, id, more, loose), own = pairsOn(doc, id).filter(isLonePair);
  const stick = (s: Shape, at: Vec) => { const pin = makePin(doc, 'atom', [id], at, shapeAxis(s)); if (pin) doc.updateShape(s.id, { pin }); };
  for (const { pair, dir: way } of plan.move) movePair(doc, m, id, pair, way);
  // (bars where the atom's own, or all of its structure's, are bars)
  const look = as ?? pairLook(doc, id, own);
  return plan.dirs.map((way) => {
    const { at, box } = pairAt(doc, m, id, way), s = doc.addShape({ kind: 'symbol', symbol: look, ...box, ...(own[0]?.color ? { color: own[0].color } : {}) });
    stick(s, at);
    return s.id;
  });
}

/** How a new lone pair on an atom is drawn: as a bar where its own pairs, or else all those of its structure or the drawing, are bars. */
export function pairLook(doc: Doc, id: number, own: readonly Shape[] = pairsOn(doc, id).filter(isLonePair)): 'LonePair' | 'LonePairBar' {
  const all = own.length ? own : [...doc.shapes.values()].filter(isLonePair);
  if (!all.some((s) => s.symbol === 'LonePairBar')) return 'LonePair';
  const near = own.length ? null : doc.fragmentOf(id);
  const here = near ? all.filter((s) => { const o = pairOwner(doc, s); return o !== null && near.has(o); }) : all;
  return (here.length ? here : all).every((s) => s.symbol === 'LonePairBar') ? 'LonePairBar' : 'LonePair';
}

/**
 * Changes an atom so it can hold one more lone pair than it has, as making its charge one more negative does: a
 * radical's electron is paired up; a cation short of an octet takes the pair; a hydrogen is lost, or else half of a
 * double or triple bond, whose other atom is left positive (acetone's O⁻ and C⁺). Inside an edit. `charge` sets an
 * atom's charge as the + and − keys do. False, with nothing changed, where there is no such way.
 */
export function makeRoomForPair(doc: Doc, id: number, charge: (id: number, to: number) => void): boolean {
  const a = doc.atoms.get(id), e = electronsOf(doc, id, true);
  // (nor one whose lone pair is in an arrow bond, or that has taken one: H3N→BH3)
  if (!a || !e || e.dative) return false;
  // (never with hydrogens nobody drew: a neutral boron, R2BH or R2B•, given a minus would be read as R2BH2−)
  const adds = (fewer: number, to: number) => hasImplicitH(a.z) && implicitHydrogens(a.z, doc.valenceSum(id) - fewer, to) > e.h;
  if (unpairedOn(doc, id) === 1) {
    // (the odd electron counts as one of the atom's bonds while it is there: a CH3S• is not left short of a hydrogen as CH3S−)
    if (adds(1, a.charge - 1)) return false;
    for (const s of pairsOn(doc, id)) if (s.symbol === 'Electron') doc.removeShape(s.id);
    // (a •+ or •− shows the unpaired electron too, moved away from its atom or not)
    for (const s of [...doc.shapes.values()]) if (s.symbol && RADICAL_IONS.includes(s.symbol) && (s.pin?.on === 'atom' ? s.pin.ref[0] : symbolOwner(doc, s)) === id) doc.removeShape(s.id);
    doc.updateAtom(id, { radical: undefined });
    charge(id, a.charge - 1);
    return true;
  }
  if (a.radical) return false;
  if (a.charge > 0 && e.nb + 2 * (e.bonds + e.h) + e.dative <= 6) {
    if (adds(0, a.charge - 2)) return false;
    charge(id, a.charge - 2);
    return true;
  }
  // (boron and its like gain a hydrogen with a minus charge: BH3 has no way to take a pair)
  if (e.h > 0 && implicitHydrogens(a.z, doc.valenceSum(id), a.charge - 1) < e.h) { charge(id, a.charge - 1); return true; }
  // (what is left takes one bond from it)
  if (adds(1, a.charge - 1)) return false;
  const bonds = [...(doc.adj.get(id) ?? [])].map((b) => doc.bonds.get(b)!), other = (b: { a1: number; a2: number }) => doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!;
  // (a hydrogen drawn as an atom, on nothing else, an agostic C–H's metal included, with nothing said about it and nothing stuck to it)
  const held = heldAtoms(doc);
  const h = bonds.find((b) => { const o = other(b); return b.order === 1 && b.display === 'solid' && o.z === 1 && !o.label && !o.charge && !o.isotope && !o.mapNo && !o.color && !held.has(o.id) && doc.degree(o.id) === 1 && !doc.centresOf.get(o.id)?.length; });
  if (h) { doc.removeAtom(other(h).id); charge(id, a.charge - 1); return true; }
  // (the π bond to the atom that can best be left without it: a carbon before a sulfur or phosphorus. Never one that can't
  // be: the O of C=O or N of C≡N would be read as OH2⁺, given hydrogens nobody drew, and an N⁺ has no more to lose)
  const spares = (o: Atom) => { const v = doc.valenceSum(o.id); return !(OCTET.has(o.z) && o.charge > 0) && (!hasImplicitH(o.z) || implicitHydrogens(o.z, v - 1, o.charge + 1) <= implicitHydrogens(o.z, v, o.charge)); };
  const pi = bonds.filter((b) => (b.order === 2 || b.order === 3) && !outsideValence(b) && !isMetalAtom(other(b)) && !other(b).label && spares(other(b))).sort((x, y) => Number(other(x).z !== 6) - Number(other(y).z !== 6))[0];
  if (!pi) return false;
  const o = other(pi).id, was = doc.atoms.get(o)!.charge;
  doc.updateBond(pi.id, { order: (pi.order - 1) as 1 | 2 });
  charge(id, a.charge - 1);
  charge(o, was + 1);
  return true;
}
