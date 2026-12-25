// In a mechanism a formal charge sits by the atom that has it: the + of OH3+ or R–OH2+ beside the O,
// not after the hydrogens, where it reads as theirs. A charge that is already next to its atom (O−, N+,
// Br−) stays in the label. A moved one is a sign of its own, stuck to the atom, as a charge dragged off
// its label is, so it can be moved again and is kept in ChemDraw files.

import type { Doc, Shape } from '../model';
import type { Rect, Vec } from '../geom';
import type { Measure } from '../editor/arrange';
import { arrowDrawn, atomDrawn } from '../editor/frames';
import { angleOf, dist, fromAngle, inPolygon, normAngle, passParam, sub } from '../geom';
import { doubleBondGap } from '../style';
import { ringsThroughBond } from './rings-through-bond';
import { arrowPath, arrowRules, behindLabel, chargeOnAtom, isAtomSymbol, isElectrons, isLonePair, pairOwner, pairsOn, placedSign, signAt, SIGN_OUT, signReach, symbolAtom, withoutCharge } from './mechanism';
import { makePin } from './pins';
import { isHidden } from '../live/visible';
import { carbonCharge } from '../render/carbon-charge';
import { plainMeasure } from './reaction';

const DEG = Math.PI / 180;
const middle = (b: Rect): Vec => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });
const apart = (a: Rect, b: Rect) => Math.hypot(Math.max(a.x1 - b.x2, b.x1 - a.x2, 0), Math.max(a.y1 - b.y2, b.y1 - a.y2, 0));

/** The size of a sign taken out of a label whose charge fills this box. */
export const signSize = (box: Rect): number => Math.max(3, Math.min(box.x2 - box.x1, box.y2 - box.y1) * 0.8);

/** Is this a sign, dot or shape of a structure that isn't drawn, a hidden figure's: stuck to an atom or bond of it, or with only its atoms near? */
const undrawn = (doc: Doc, s: Shape): boolean =>
  (s.pin ? s.pin.ref.slice(0, s.pin.on === 'atom' ? 1 : 2).some((id) => doc.atoms.has(id) && !atomDrawn(doc, id)) : s.kind === 'symbol' && symbolAtom(doc, s).unseen);

/** Every shown symbol, sign or shape with its middle within `r` of a point. */
const shown = (doc: Doc, p: Vec, r: number): Shape[] => {
  const out: Shape[] = [];
  for (const s of doc.shapes.values()) if (Math.abs((s.x1 + s.x2) / 2 - p.x) < r && Math.abs((s.y1 + s.y2) / 2 - p.y) < r && !s.hidden && !s.ole?.hidden
    && !undrawn(doc, s)) out.push(s);
  return out;
};

/** Does an arrow start at this atom's minus sign (as Settings may allow)? Then the sign stays where the arrow starts. */
const startsAtMinus = (doc: Doc, id: number) => arrowRules.fromMinus && (doc.atoms.get(id)?.charge ?? 0) < 0 && !pairsOn(doc, id).some(isLonePair)
  && [...doc.arrows.values()].some((r) => (r.sweep || r.bez) && arrowDrawn(doc, r) && r.pin?.tail?.on === 'atom' && r.pin.tail.ref[0] === id);

/** Every shown curved arrow's line, as points no more than a tenth of a bond apart (a shallow curve has few of its own). */
const lines = (doc: Doc): Vec[] => [...doc.arrows.values()].filter((r) => (r.sweep || r.bez) && arrowDrawn(doc, r)).flatMap((r) => {
  const pts = arrowPath(r), most = 0.1 * doc.style.bondLength;
  return pts.flatMap((p, i) => {
    const q = pts[i + 1] ?? p, n = Math.min(200, Math.max(1, Math.ceil(dist(p, q) / most)));
    return Array.from({ length: n }, (_, k) => ({ x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n }));
  });
});

/**
 * The box of an atom's charge when it should go elsewhere, else null: the rest of the label comes
 * between the two, a bond of the atom runs into it, or a lone pair or an arrow is drawn on it.
 */
function strayCharge(doc: Doc, id: number, arrows: Vec[]): Rect | null {
  const a = doc.atoms.get(id);
  if (!a || Math.abs(a.charge) !== 1 || a.hideCharge || a.ole?.hidden || !chargeOnAtom(a) || startsAtMinus(doc, id)) return null;
  // (the charge is laid out last)
  const L = doc.style.bondLength, boxes = plainMeasure(doc).atomBoxes(a), charge = boxes[boxes.length - 1];
  if (!charge) {
    // (a carbon with no label: its sign stands by itself)
    if (a.z !== 6 || a.label) return null;
    const { at: c, size } = carbonCharge(doc, a), h = 0.36 * size, box = { x1: c.x - h, y1: c.y - h, x2: c.x + h, y2: c.y + h };
    // (or one of its bonds runs through the sign, as where a double bond's second line is on that side)
    const crossed = doc.neighbors(id).some((n) => Array.from({ length: 16 }, (_, i) => 0.05 * (i + 1)).some((k) => apart(box, { x1: a.x + (n.x - a.x) * k, y1: a.y + (n.y - a.y) * k, x2: a.x + (n.x - a.x) * k, y2: a.y + (n.y - a.y) * k }) < ((doc.bondBetween(id, n.id)?.order ?? 1) > 1 ? doubleBondGap(doc.style) + 0.02 * L : 0.04 * L)));
    return crossed || arrows.some((p) => dist(p, c) < 0.3 * L) ? box : null;
  }
  const at = (p: Vec): Rect => ({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
  const hit = shown(doc, a, 1.5 * L).some((s) => isElectrons(s) && dist(middle(s), a) < 1.5 * L && apart(charge, { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 }) < 0.04 * L)
    || arrows.some((p) => apart(charge, at(p)) < 0.08 * L);
  if (hit) return charge;
  // (below its atom: up beside it where there is room)
  if (middle(charge).y > a.y) return charge;
  const own = boxes.find((b) => b.x1 <= a.x && b.x2 >= a.x && b.y1 <= a.y && b.y2 >= a.y);
  if (boxes.length < 2 || !own || own === charge) return null;
  // (a bond on its way out under the sign, a double bond's lines out to either side)
  const room = (n: number) => ((doc.bondBetween(id, n)?.order ?? 1) > 1 ? doubleBondGap(doc.style) + 0.02 * L : 0.05 * L);
  const under = doc.neighbors(id).some((n) => Array.from({ length: 12 }, (_, i) => 0.2 + 0.05 * i).some((k) => apart(charge, at({ x: a.x + (n.x - a.x) * k, y: a.y + (n.y - a.y) * k })) < room(n.id)));
  return under || apart(own, charge) > 0.05 * L ? charge : null;
}

/** Does a sign's or charge's box touch the label of another atom, whose charge it then seems to be? */
const onAnother = (doc: Doc, m: Measure, id: number, box: Rect): boolean => {
  const L = doc.style.bondLength;
  return doc.atomsNear(middle(box), 1.5 * L).some((o) => o.id !== id && atomDrawn(doc, o.id) && m.atomBoxes(o).some((b) => apart(b, box) < 0.02 * L));
};

/** The best place round an atom for its charge's sign: a corner of its letter, clear of its bonds, lone pairs and arrows. */
function signSpot(doc: Doc, m: Measure, id: number, size: number, arrows: Vec[], self?: number, /** How far the sign reaches from its middle as drawn. */ reach = 0.1 * doc.style.bondLength,
  /** More to stay clear of. */ taken: Vec[] = []): Vec {
  const a = doc.atoms.get(id)!, L = doc.style.bondLength;
  const label = withoutCharge(m).atomBoxes(a), bonds = doc.neighbors(id).map((n) => angleOf(sub(n, a))), blocked = behindLabel(doc, withoutCharge(m), id);
  const things: Vec[] = [...taken], charges: Vec[] = [];
  const by = shown(doc, a, 2 * L).filter((s) => s.id !== self);
  for (const s of by) if (isAtomSymbol(s)) for (const c of [middle(s), { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]) if (dist(c, a) < 1.5 * L) things.push(c);
  // (and other atoms' charges, which it could be read with)
  for (const s of by) if (signReach(doc, s) > 0 && dist(middle(s), a) < 1.5 * L) charges.push(middle(s));
  for (const n of doc.neighbors(id)) if (n.charge && !n.hideCharge) { const b = m.atomBoxes(n); if (b.length > 1) charges.push(middle(b[b.length - 1])); }
  const near = arrows.filter((p) => dist(p, a) < 1.5 * L);
  // (the ways its lone pairs and bonds go round it, for a corner between two pairs)
  const pairs = by.filter((s) => isLonePair(s) && dist(middle(s), a) < 0.9 * L && pairOwner(doc, s) === id).map((s) => angleOf(sub(middle(s), a)));
  const byBond = (t: number) => pairs.length > 1 && [1, -1].some((sg) => { const next = (ways: number[]) => Math.min(...ways.map((w) => normAngle(sg * (w - t))), Infinity); return next(bonds) < next(pairs); });
  const round = doc.atomsNear(a, 2 * L).filter((o) => o.id !== id && atomDrawn(doc, o.id));
  const others = round.flatMap((o) => m.atomBoxes(o));
  const labeled = round.filter((o) => dist(o, a) < 1.8 * L && m.atomBoxes(o).length);
  const rings = (doc.adj.get(id) ?? []).flatMap((b) => ringsThroughBond(doc, b)).map((ring) => ring.map((o) => sub(doc.atoms.get(o)!, a)));
  const corner = (t: number) => !label.length && bonds.length === 2 && bonds.reduce((sum, b) => { const g = normAngle(b - t); return sum + Math.min(g, 2 * Math.PI - g); }, 0) < 160 * DEG;
  let best = { x: a.x, y: a.y }, least = Infinity;
  for (const out of SIGN_OUT) for (let deg = -180; deg < 180; deg += 15) {
    const d = fromAngle(deg * DEG), at = signAt(doc, m, id, d, size, out), h = size / 2;
    const box = { x1: at.x - h, y1: at.y - h, x2: at.x + h, y2: at.y + h };
    // up and to the right first, then up and to the left or straight up; level with the atom or below it only where nothing above is clear
    const rise = -Math.sin(deg * DEG);
    let bad = 0.15 * Math.abs(Math.cos(2 * deg * DEG)) + (rise < -0.1 ? 1.6 : rise < 0.4 ? 0.8 : 0) * (label.length ? 1 : 0.4) + (Math.cos(deg * DEG) < -0.1 ? 0.25 : 0) + 1.5 * out;
    // (between two pairs rather than between a pair and a bond, whose charge it could be taken for)
    if (byBond(deg * DEG)) bad += 0.7;
    // (outside a carbon's corner, as its lone pair is, not in the ring)
    if (corner(deg * DEG)) bad += 3;
    // (a circle by a bare carbon leaves room for an arrowhead between them)
    if (!label.length && reach > 0.13 * L && dist(at, a) - reach < 0.4 * L) bad += 0.5;
    // (out past the rest of the label is what this is to put right)
    if (blocked(d)) bad += 1;
    if (others.some((b) => apart(b, box) < 0.12 * L)) bad += 0.8;
    // (clear of a double bond's second line, which may be on either side)
    for (const n of doc.neighbors(id)) if ((doc.bondBetween(id, n.id)?.order ?? 1) > 1) { const g = doubleBondGap(doc.style) + 0.02 * L; if (passParam(a, n, { x1: box.x1 - g, y1: box.y1 - g, x2: box.x2 + g, y2: box.y2 + g }) > 0) bad += 1; }
    // (nor inside its ring, where it would seem to be the whole ring's)
    if (rings.some((r) => inPolygon(sub(at, a), r))) bad += 0.8;
    // (tucked into the corner of the atom's letter, but not onto it)
    if (label.some((b) => Math.min(b.x2 - box.x1, box.x2 - b.x1, b.y2 - box.y1, box.y2 - b.y1) > 0.09 * L)) bad += 4;
    for (const b of bonds) { const t = normAngle(b - deg * DEG), off = Math.min(t, 2 * Math.PI - t); if (off < 40 * DEG) bad += 2 * (1 - off / (40 * DEG)) + 0.3; }
    for (const [ps, room] of [[things, 0.33 * L], [near, reach + 0.33 * L], [charges, 0.5 * L]] as const) { const gap = Math.min(...ps.map((p) => dist(p, at)), Infinity); if (gap < room) bad += 3 * (1 - gap / room); }
    // (nothing between it and its atom: not beyond a lone pair or dot)
    if (things.some((p) => dist(p, a) < dist(at, a) - 0.12 * L && Math.abs(normAngle(angleOf(sub(p, a)) - deg * DEG + Math.PI) - Math.PI) < 22 * DEG)) bad += 1.5;
    // (nor as near another atom as its own, which it would read as the charge of)
    for (const o of labeled) bad += Math.max(0, 1.6 - dist(o, at) / Math.max(dist(at, a), 1e-9));
    bad += Math.max(0, dist(at, a) / L - 0.7);
    if (bad < least - 1e-9) { least = bad; best = at; }
  }
  return best;
}

/**
 * Put the charges of these atoms back in their labels, where chargesByAtoms took them out as plain signs: only a sign
 * that is as it was put (not moved, resized or recolored by hand), and none by an arrow or an atom that still has a
 * lone pair or dot drawn on it. Inside an edit.
 */
export function chargesBack(doc: Doc, m: Measure, ids: Iterable<number>): void {
  const all = new Set(ids), arrows = lines(doc), L = doc.style.bondLength;
  for (const s of [...doc.shapes.values()]) {
    const id = s.symbol === 'Plus' || s.symbol === 'Minus' ? placedSign(doc, m, s) : null;
    if (id === null || !all.has(id) || isHidden(s)) continue;
    const a = doc.atoms.get(id)!;
    if (s.color !== a.color || pairsOn(doc, id).length || arrows.some((p) => dist(p, a) < 1.5 * L)) continue;
    doc.updateAtom(id, { hideCharge: undefined });
    const boxes = plainMeasure(doc).atomBoxes(doc.atoms.get(id)!), side = 0.72 * carbonCharge(doc, a).size;
    const size = signSize(boxes[boxes.length - 1] ?? { x1: 0, y1: 0, x2: side, y2: side });
    if (Math.abs(Math.abs(s.x2 - s.x1) - size) < 0.01 * L) doc.removeShape(s.id);
    else doc.updateAtom(id, { hideCharge: true });
  }
}

/** Where a charge's sign, circled or not, goes when it is put on an atom: where chargesByAtoms would put it. */
export const chargeSpot = (doc: Doc, m: Measure, id: number, size: number, taken: Vec[] = []): Vec => signSpot(doc, m, id, size, lines(doc), undefined, size / 2, taken);

/**
 * Put the charge of each of these atoms by its atom, at a corner of the atom's letter, where the
 * label has it by something else or something is drawn on it; and a sign put there before that an
 * arrow now runs into somewhere clear (one moved by hand stays). Inside an edit. Gives the new signs.
 */
export function chargesByAtoms(doc: Doc, m: Measure, ids: Iterable<number>): number[] {
  const made: number[] = [], all = new Set(ids), arrows = lines(doc), L = doc.style.bondLength;
  const box = (at: Vec, size: number) => ({ x1: at.x - size / 2, y1: at.y - size / 2, x2: at.x + size / 2, y2: at.y + size / 2 });
  for (const s of [...doc.shapes.values()]) {
    const id = placedSign(doc, m, s);
    if (id === null || !all.has(id) || startsAtMinus(doc, id)) continue;
    const c = middle(s), size = Math.abs(s.x2 - s.x1), reach = signReach(doc, s);
    // (a circled minus an arrow was drawn from stays where the arrow starts)
    if (s.symbol === 'CircleMinus' && [...doc.arrows.values()].some((r) => (r.sweep || r.bez) && arrowDrawn(doc, r) && dist(r.tail, c) < reach + 0.25 * L)) continue;
    const pairs = shown(doc, c, reach + 0.42 * L).filter((o) => o.id !== s.id && isElectrons(o)).map(middle);
    if (![...arrows, ...pairs].some((p) => dist(p, c) < reach + 0.42 * L) && !onAnother(doc, m, id, { x1: c.x - reach, y1: c.y - reach, x2: c.x + reach, y2: c.y + reach })) continue;
    const at = signSpot(doc, m, id, size, arrows, s.id, reach), pin = makePin(doc, 'atom', [id], at) ?? undefined;
    if (dist(at, c) > 0.01 * L) doc.updateShape(s.id, { ...box(at, size), ...(pin ? { pin } : {}) });
  }
  for (const id of all) {
    const was = strayCharge(doc, id, arrows);
    if (!was) continue;
    const a = doc.atoms.get(id)!, size = signSize(was);
    // (measured before the label loses its charge: a kept layout would still have it, taken for part of the label)
    const at = signSpot(doc, m, id, size, arrows), pin = makePin(doc, 'atom', [id], at) ?? undefined;
    doc.updateAtom(id, { hideCharge: true });
    made.push(doc.addShape({ kind: 'symbol', symbol: a.charge > 0 ? 'Plus' : 'Minus', ...box(at, size), ...(a.color ? { color: a.color } : {}), ...(pin ? { pin } : {}) }).id);
  }
  return made;
}
