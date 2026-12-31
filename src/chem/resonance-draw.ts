// Drawing resonance structures: one of them with the curved arrows that lead to the next, the
// resonance hybrid, and the whole set laid out beside the drawn structure with double-headed
// arrows between and square brackets round it, made of ordinary objects that can be edited.

import type { Arrow, Atom, Bond, Doc, Shape } from '../model';
import { Doc as Drawing } from '../model';
import type { Rect, Vec } from '../geom';
import { visibleRepeatGroups } from './polymer';
import { newBracketPair } from '../editor/groups';
import { angleOf, DEG, fromAngle, normAngle, passParam, sub } from '../geom';
import type { Measure } from '../editor/arrange';
import { boxOf as boxOfPoints, bracketsAround, padRect, unionRect, headBend } from '../objects';
import { chargesByAtoms } from './charge-signs';
import { chainSide } from './double-bond-side';
import { implicitHydrogens } from './elements';
import { asDrawn, hybridsOnPage } from './hybrid';
import { isAtomSymbol, pairBox, pushArrow, pushPins, smallHead, symbolAtom, symbolPin, type PushArrow } from './mechanism';
import { ringArrows, ringLoops } from './ring-arrows';
import { boxOf } from './push-electrons';
import { plainMeasure } from './reaction';
import { pushAll } from '../io/min-max';
import { arrowsBetween, chargeOf, drawLewis, keyOf, structureCopy, systems, type Contributor, type Flow, type Lewis, type Resonance } from './resonance';
import { carbonCharge } from '../render/carbon-charge';
import { prefsOf, spacing } from './scheme-layout';

type MeasureOf = (doc: Doc) => Measure;

/** Draw curved arrows on a structure, each clear of the ones before, with the lone pair it starts from. */
export function addFlows(doc: Doc, flows: readonly Flow[], measure: MeasureOf = plainMeasure): number[] {
  const m = measure(doc), st = doc.style, lw = st.arrowWidth ?? st.lineWidth, made: number[] = [];
  // (those round a ring first, all alike: the others then keep clear of them)
  const { loops, rest } = ringLoops(doc, flows);
  const put = (f: Flow, push: PushArrow | null): void => {
    if (!push) return;
    if (push.pair) {
      const pair = doc.addShape({ kind: 'symbol', symbol: 'LonePair', ...pairBox(push.pair.at, push.pair.dir) });
      const on = symbolPin(doc, pair);
      if (on) doc.updateShape(pair.id, { pin: on });
    }
    const pin = pushPins(doc, push);
    const arrow: Omit<Arrow, 'id'> = {
      tail: push.tail, head: push.head, headStyle: f.k === 1 ? 'halfLeft' : 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false,
      sweep: push.bez ? 0 : push.sweep, ...(push.bez ? { bez: push.bez } : {}),
      ...(push.small ? smallHead(lw, { headLength: st.arrowHeadLength, headWidth: st.arrowHeadWidth }) : { headLength: st.arrowHeadLength ?? lw * 10, headWidth: st.arrowHeadWidth ?? lw * 2.5 }),
      ...(st.arrowWidth !== undefined ? { lineWidth: st.arrowWidth } : {}), ...(pin ? { pin } : {}),
    };
    // (a fishhook's one barb is on the outside of its curve)
    if (f.k === 1 && headBend(arrow) < 0) arrow.headStyle = 'halfRight';
    made.push(doc.addArrow(arrow).id);
  };
  for (const loop of loops) for (const push of ringArrows(doc, m, loop)) put({ from: push.start!, to: push.end!, k: 2 }, push);
  for (const f of rest) put(f, pushArrow(doc, m, f.from, f.to, { addPair: true, fishhook: f.k === 1, lineWidth: lw }));
  return made;
}

/** The curved arrows from one structure to the next, or none where it would take two from the same place (CO2's two minor structures: each is one step from the major one, not from the other). */
export function flowsTo(r: Resonance, a: Lewis, b: Lewis): Flow[] | null {
  const flows = arrowsBetween(r.frame, a, b);
  const starts = new Set(flows?.map((x) => `${x.from.kind}${'id' in x.from ? x.from.id : ''}/${x.k === 1 ? `${x.to.kind}${'id' in x.to ? x.to.id : ''}` : ''}`));
  return flows && starts.size === flows.length ? flows : null;
}

/** One structure as a drawing, with the curved arrows that turn it into `next` where one is given. */
export function contributorDrawing(r: Resonance, c: Lewis, next?: Lewis | null, measure: MeasureOf = plainMeasure): Doc {
  const d = drawLewis(r, c);
  const flows = next ? flowsTo(r, c, next) : null;
  d.bulk(() => {
    if (flows) addFlows(d, flows, measure);
    chargesByAtoms(d, measure(d), r.frame.sites.filter((x) => d.atoms.get(x.id)?.charge).map((x) => x.id));
  });
  return d;
}

/** Square brackets round an ion's hybrid, or some atoms of it, with the charge its atoms share at the top right. */
function ionBrackets(d: Doc, measure: MeasureOf, charge: number, only: ReadonlySet<number> | null): void {
  const L = d.style.bondLength, m = measure(d);
  const own = only ? [...only].flatMap((id) => { const a = d.atoms.get(id)!; return [{ x1: a.x, y1: a.y, x2: a.x, y2: a.y }, ...m.atomBoxes(a)]; }).reduce((a, b) => unionRect(a, b)) : extent(d, m);
  const box = padRect(own, (only ? 0.25 : 0.35) * L), n = Math.abs(charge), sign = charge > 0 ? '+' : '−';
  for (const b of bracketsAround(box, 'square')) d.addShape(b);
  const c = d.addCaption({ x: box.x2, y: box.y1, runs: [{ text: n > 1 ? `${n}${sign}` : sign }], justify: 'left' }), b = measure(d).captionBox(c);
  d.updateCaption(c.id, { x: c.x + box.x2 + 0.15 * L - b.x1, y: c.y + box.y1 - (b.y1 + b.y2) / 2 });
}

/** How large a hybrid's δ signs are beside the drawing's text. */
const DELTA_SIZE = 0.8;

/**
 * Write δ• beside an atom: close to it, clear of its bonds, the labels and the signs already there,
 * and plainly nearer to it than to any other atom, whose sign it could be read as.
 */
function deltaBy(d: Doc, m: Measure, id: number, text: string): void {
  const a = d.atoms.get(id)!, L = d.style.bondLength, size = Math.round(DELTA_SIZE * d.style.captionSize * 10) / 10;
  const c = d.addCaption({ x: a.x, y: a.y, runs: [{ text: 'δ', size }, { text, sup: true, size }], justify: 'left' });
  // (a text box has room above and below its letters)
  const inked = (b: Rect): Rect => { const h = b.y2 - b.y1; return { ...b, y1: b.y1 + 0.12 * h, y2: b.y2 - 0.2 * h }; };
  const b = inked(m.captionBox(c)), w = (b.x2 - b.x1) / 2, h = (b.y2 - b.y1) / 2, cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2;
  const near = d.atomsNear(a, 3 * L), boxes = near.flatMap((o) => m.atomBoxes(o));
  const deltas = [...d.captions.values()].filter((o) => o.id !== c.id).map((o) => inked(m.captionBox(o)));
  pushAll(boxes, deltas);
  const apart = (p: Rect, q: Rect) => Math.hypot(Math.max(0, p.x1 - q.x2, q.x1 - p.x2), Math.max(0, p.y1 - q.y2, q.y1 - p.y2));
  /** How far a box is from an atom as drawn: its own letter, or the corner of a carbon without one. */
  const from = (o: Atom, box: Rect) => { const own = m.atomBoxes(o).filter((x) => x.x1 <= o.x && x.x2 >= o.x && x.y1 <= o.y && x.y2 >= o.y); return Math.min(...(own.length ? own : [{ x1: o.x, y1: o.y, x2: o.x, y2: o.y }]).map((x) => apart(x, box))); };
  // (a double bond's second line is beside it)
  const lines = [...new Set(near.flatMap((o) => d.adj.get(o.id) ?? []))].map((x) => { const o = asDrawn(d.bonds.get(x)!); return { p: d.atoms.get(o.a1)!, q: d.atoms.get(o.a2)!, room: o.order > 1 ? 0.28 * L : 0.1 * L }; });
  const bonds = d.neighbors(id).map((n) => angleOf(sub(n, a)));
  let best = { x: a.x, y: a.y - L }, least = Infinity;
  for (let k = 0; k < 24; k++) for (let r = 0.3; r < 1.5; r += 0.06) { // bounded: 24 ways, 20 steps out
    const u = fromAngle(k * 15 * DEG), at = { x: a.x + u.x * r * L, y: a.y + u.y * r * L };
    const box = { x1: at.x - w, y1: at.y - h, x2: at.x + w, y2: at.y + h };
    const open = Math.min(Math.PI, ...bonds.map((t) => { const g = normAngle(t - k * 15 * DEG); return Math.min(g, 2 * Math.PI - g); }));
    const gap = from(a, box) / L;
    let bad = 1.5 * gap + 0.5 * Math.max(0, 1 - open / (110 * DEG)) + (u.y > 0.1 ? 0.15 : 0) + 0.1 * r;
    // (not on its atom: a carbon's corner needs some room too)
    if (gap < 0.12) bad += 2;
    for (const o of near) if (o.id !== id) { const nearer = from(o, box) / Math.max(gap * L, 0.12 * L); bad += 0.8 * Math.max(0, 2.2 - nearer) + (nearer < 1.05 ? 1.5 : 0); }
    for (const o of boxes) if (Math.min(o.x2, box.x2) - Math.max(o.x1, box.x1) > -0.06 * L && Math.min(o.y2, box.y2) - Math.max(o.y1, box.y1) > -0.06 * L) bad += 3;
    // (one just under another atom's would read as two on one atom: a phenol's go one outside the ring, one inside)
    for (const o of deltas) bad += 3 * Math.max(0, 1 - apart(o, box) / (0.55 * L));
    for (const l of lines) if (passParam(l.p, l.q, { x1: box.x1 - l.room, y1: box.y1 - l.room, x2: box.x2 + l.room, y2: box.y2 + l.room }) > 0) bad += 2;
    if (bad < least - 1e-9) { least = bad; best = at; }
  }
  d.updateCaption(c.id, { x: c.x + best.x - cx, y: c.y + best.y - cy });
}

/**
 * Which side of its solid line each partial double bond of a hybrid has its dashed line on. Left to
 * themselves the two bonds of a carboxylate are drawn centred, each pair of lines across the other's. With
 * the solid lines on the bonds, two dashed lines in the angle between their bonds run into each other, those
 * of a chain keep to one side, and three round an atom go one in each angle. A ring's are inside it.
 */
function dashedSides(d: Doc, ids: readonly number[], /** Which side each double bond as drawn has its second line on. */ was: ReadonlyMap<number, number>): void {
  const partial = (b: Bond) => b.hybrid === 1.5 || b.hybrid === 3;
  const list = ids.map((id) => d.bonds.get(id)!).filter((b) => partial(b) && !b.circle && !d.ringThroughBond(b.id));
  const all = new Set(ids.filter((id) => partial(d.bonds.get(id)!)));
  const side = new Map<number, 1 | -1>(list.map((b) => [b.id, 1]));
  // (between two ways as good, the one with the second line where the double bond had it)
  const had = (b: Bond, sd: number): number => { const w = was.get(b.id); return w && w !== sd ? 0.02 : 0; };
  const at = (id: number) => d.atoms.get(id)!;
  /** Which way round atom `v` from its bond the dashed line is: +1 clockwise on the page. */
  const turn = (b: Bond, v: number, sd: number) => (b.a1 === v ? sd : -sd);
  const cost = (b: Bond, sd: number): number => {
    let bad = 0;
    for (const v of [b.a1, b.a2]) {
      const c = at(v), way = (x: Bond) => angleOf(sub(at(x.a1 === v ? x.a2 : x.a1), c));
      const round = (d.adj.get(v) ?? []).filter((x) => x !== b.id).map((x) => d.bonds.get(x)!);
      const mine = turn(b, v, sd);
      // the next bond round on this side, and how far round it is
      const next = round.map((x) => ({ x, off: normAngle(mine * (way(x) - way(b))) })).sort((p, q) => p.off - q.off)[0];
      if (!next) continue;
      const dashed = round.filter((x) => all.has(x.id));
      const other = side.get(next.x.id), facing = all.has(next.x.id) && other !== undefined && turn(next.x, v, other) === -mine;
      if (dashed.length === 1) {
        // two in a row: in the angle between them, or both round the outside, never one on each side
        const o = side.get(dashed[0].id);
        if (o !== undefined && turn(dashed[0], v, o) === mine) bad += 1;
        else if (dashed[0] === next.x) bad += next.off < Math.PI + 1e-6 ? 0 : 0.4;
        else bad += 0.45;
      } else if (dashed.length > 1 && facing) bad += 0.6;
      // (the narrower angles have the least room)
      if (next.off < 80 * DEG) bad += 0.3;
    }
    return bad;
  };
  const total = () => list.reduce((t, b) => t + cost(b, side.get(b.id)!) + had(b, side.get(b.id)!), 0);
  if (list.length <= 9) {
    // few enough to try them every way
    let best = 0, least = Infinity;
    const put = (k: number) => list.forEach((b, i) => side.set(b.id, (k >> i) & 1 ? -1 : 1));
    for (let k = 0; k < 1 << list.length; k++) { put(k); const c = total(); if (c < least - 1e-9) { least = c; best = k; } }
    put(best);
  } else for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (const b of list) {
      const was = side.get(b.id)!, now = total();
      side.set(b.id, -was as 1 | -1);
      if (total() < now - 1e-9) changed = true; else side.set(b.id, was);
    }
    if (!changed) break;
  }
  for (const b of list) d.updateBond(b.id, { dpos: side.get(b.id)! > 0 ? 'right' : 'left' });
}

/**
 * The structures with those shown once for two or three alike ends (carbon dioxide's oxygens, a nitro
 * group's) written for each of them, so the hybrid's ends come out alike too.
 */
function everyTwin(r: Resonance, of: readonly Lewis[]): readonly Lewis[] {
  const { frame: f, base } = r, groups: { site: number; link: number }[][] = [];
  f.sites.forEach((x, i) => {
    const ends = new Map<string, { site: number; link: number }[]>();
    for (const n of x.nbrs) {
      const e = f.sites[n.to];
      if (e.nbrs.length !== 1 || base.neighbors(e.id).length !== 1) continue;
      const k = e.kind, link = f.links.findIndex((l) => (l.i === i && l.j === n.to) || (l.j === i && l.i === n.to));
      ends.set(k, [...ends.get(k) ?? [], { site: n.to, link }]);
    }
    for (const g of ends.values()) if (g.length === 2 || g.length === 3) groups.push(g);
  });
  if (!groups.length) return of;
  return Array.from({ length: 6 }, (_, k) => of.map((s) => {
    const t = { ...s, nb: [...s.nb], pi: [...s.pi] };
    for (const g of groups) g.forEach((e, n) => { const from = g[(n + k) % g.length]; t.nb[e.site] = s.nb[from.site]; t.pi[e.link] = s.pi[from.link]; });
    return t;
  })).flat();
}

/**
 * The resonance hybrid of some of the structures: a bond that is double in some and single in
 * others drawn with a dashed second line, and δ• on each atom with the unpaired electron in some of them. A charge that moves
 * from atom to atom is written once for the conjugated part it moves over, at the top right of square brackets (IUPAC
 * 2008 recommendations, GR-5.4: a delocalized charge is drawn apart from the atoms). A part that is neutral as a whole,
 * a nitro group's, has no charge to write. No δ+ or δ−:
 * formal charges alone don't tell where a partial charge is (a guanidinium's nitrogens share its +, and are δ−).
 */
export function hybridDrawing(r: Resonance, of: readonly Lewis[], measure: MeasureOf = plainMeasure): Doc {
  const { base, frame: f } = r;
  if (of.length < 2) return structureCopy(base, new Set(base.atoms.keys()));
  // (its atoms and bonds are the best structure's: chem/hybrid.ts)
  const best = of.find((s) => (s as Partial<Contributor>).grade !== 'minor') ?? of[0], d = drawLewis(r, best);
  // (a structure of the list left out of these, one of a guanidinium's three, isn't put back)
  const given = new Set(of.map(keyOf)), out = new Set(r.list.map(keyOf).filter((k) => !given.has(k)));
  of = everyTwin(r, of).filter((s) => !out.has(keyOf(s)));
  const weight = of.map((s) => ((s as Partial<Contributor>).grade === 'minor' ? 1 : 3)), whole = weight.reduce((t, w) => t + w, 0);
  const was = new Map([...base.bonds.values()].filter((b) => b.order === 2).map((b) => [b.id, b.dpos === 'right' ? 1 : b.dpos === 'left' ? -1 : b.dpos === 'auto' ? chainSide(base, base.atoms.get(b.a1)!, base.atoms.get(b.a2)!) : 0]));
  d.bulk(() => {
    f.links.forEach((l, k) => {
      const all = of.map((s) => s.pi[k]), lo = Math.min(...all), hi = Math.max(...all);
      const b = d.bonds.get(l.id)!;
      const mean = all.reduce((t, n, i) => t + n * weight[i], 0) / whole;
      // (between single and double, and between double and triple, with a dashed line; 2 on average is double)
      const order = mean < 1 - 1e-9 ? 1.5 : mean > 1 + 1e-9 ? 3 : 2;
      if (hi !== lo) d.updateBond(l.id, { hybrid: order, dpos: 'auto', circle: undefined, plain: undefined, line2: undefined, ...(b.display !== 'bold' && !(b.display === 'wavy' && b.order === 2) ? { display: 'solid' } : {}) });
    });
    dashedSides(d, f.links.map((l) => l.id), was);
    const odds: number[] = [];
    // the conjugated parts whose charges move, each with its whole charge
    const moving = systems(f).filter((sys) => [...sys].some((i) => of.some((s) => chargeOf(f, s, i) !== chargeOf(f, of[0], i))));
    f.sites.forEach((x, i) => {
      const spread = moving.some((sys) => sys.has(i));
      const q = of.map((s) => chargeOf(f, s, i)), odd = of.map((s) => s.nb[i] % 2);
      const a = d.atoms.get(x.id)!;
      const stays = odd.every((c) => c === odd[0]);
      if (!stays) odds.push(x.id);
      const lone = of.map((s) => s.nb[i]);
      // (a charge every structure has stays on its atom, unless it is part of what is spread, a nitro group's N⁺)
      if (stays && lone.every((n) => n === lone[0]) && !(spread && q.some(Boolean))) return;
      // (the lone pairs, dots and signs of an atom that differs from one structure to the next say one of them)
      for (const s of [...d.shapes.values()]) if (s.symbol === 'Plus' || s.symbol === 'Minus' ? s.pin?.on === 'atom' && s.pin.ref[0] === x.id : isAtomSymbol(s) && symbolAtom(d, s).id === x.id) d.removeShape(s.id);
      const charged = spread && !!a.charge;
      d.updateAtom(x.id, { hideCharge: charged || undefined, hybrid: !stays && a.radical ? true : !charged ? undefined : a.radical ? 'charge' : true });
      // (a bare carbon whose lines leave room for hydrogens it hasn't is written C: an isocyanide's)
      const lines = (d.adj.get(x.id) ?? []).reduce((t, id) => t + asDrawn(d.bonds.get(id)!).order, 0);
      if (a.z === 6 && !a.label && x.hydrogens !== null && implicitHydrogens(6, lines, 0) !== x.hydrogens) d.updateAtom(x.id, { showCarbon: true });
    });
    chargesByAtoms(d, measure(d), f.sites.filter((x) => { const a = d.atoms.get(x.id); return a?.charge && !a.hybrid; }).map((x) => x.id));
    // (an atom with bonds all round has the least choice of where: once the others have theirs)
    odds.sort((p, q) => +(d.neighbors(p).length > 2) - +(d.neighbors(q).length > 2));
    for (const id of odds) deltaBy(d, measure(d), id, '•');
    // (a charge in a numbered repeat is there that many times; one repeated n times has no number to write, and is written inside its brackets)
    const groups = visibleRepeatGroups(d).map((g) => ({ count: g.count, inner: new Set(g.inner) }));
    const times = (id: number): number => groups.reduce((t, g) => (g.inner.has(id) ? t * (g.count ?? NaN) : t), 1);
    const total = (sys: ReadonlySet<number>, each: (id: number) => number) => [...sys].reduce((t, i) => { const q = chargeOf(f, f.drawn, i); return q ? t + q * each(f.sites[i].id) : t; }, 0);
    // (round the whole ion, or round each part where others have charges of their own)
    const net = moving.map((sys) => total(sys, () => 1)), all = moving.map((sys) => total(sys, times));
    const alone = net.filter(Boolean).length < 2 && !all.some(Number.isNaN) && ![...d.atoms.values()].some((a) => a.charge && !a.hybrid);
    moving.forEach((sys, k) => { if (net[k]) ionBrackets(d, measure, alone ? all[k] : net[k], alone ? null : new Set([...sys].map((i) => f.sites[i].id))); });
  });
  return d;
}

/** Move everything in a drawing. */
export function shiftAll(d: Doc, dx: number, dy: number): void {
  const mv = (p: Vec): Vec => ({ x: p.x + dx, y: p.y + dy });
  for (const a of [...d.atoms.values()]) d.updateAtom(a.id, mv(a));
  for (const c of [...d.captions.values()]) d.updateCaption(c.id, mv(c));
  for (const s of [...d.shapes.values()]) d.updateShape(s.id, { x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy, ...(s.poly ? { poly: s.poly.map(mv) } : {}) });
  for (const r of [...d.arrows.values()]) d.updateArrow(r.id, { tail: mv(r.tail), head: mv(r.head) });
}

/** Put a copy of one drawing's objects into another, each with a new id. Gives the new id of each atom, bond, symbol, text and arrow. */
export function pour(into: Doc, from: Doc): { atoms: Map<number, number>; bonds: Set<number>; captions: Set<number>; arrows: Set<number>; shapes: Set<number> } {
  const ids = new Map<number, number>(), captions = new Set<number>(), arrows = new Set<number>();
  for (const a of from.atoms.values()) { const { id, grp: _g, grpName: _n, grpPath: _p, alt: _alt, turnMorph: _t, piece: _i, ...rest } = structuredClone(a); ids.set(id, into.addAtom(a.x, a.y, a.z, { ...rest, ...(rest.multi ? { multi: undefined } : {}) }).id); }
  for (const a of from.atoms.values()) if (a.multi) into.updateAtom(ids.get(a.id)!, { multi: a.multi.map((x) => ids.get(x)!).filter((x) => x !== undefined) });
  const bonds = new Map<number, number>();
  for (const b of from.bonds.values()) { const { id, a1, a2, ...rest } = structuredClone(b); bonds.set(id, into.addBond(ids.get(a1)!, ids.get(a2)!, b.order, b.display, rest).id); }
  const shapes = new Map<number, number>();
  // (what a pin names: atoms, or for a pin on a symbol the symbol)
  const pin = <P extends NonNullable<Shape['pin']>>(p: P): P => ({ ...p, ref: p.ref.map((x) => ids.get(x) ?? shapes.get(x) ?? x) });
  // (a copy's bracket halves pair with each other, not with those of the structure it is of)
  const firstPair = newBracketPair(into), pairs = new Map<number, number>();
  const pairOf = (k: number): number => { let n = pairs.get(k); if (n === undefined) pairs.set(k, (n = firstPair + pairs.size)); return n; };
  for (const s of from.shapes.values()) { const { id, grp: _g, grpName: _n, grpPath: _p, ...rest } = structuredClone(s); shapes.set(id, into.addShape({ ...rest, ...(rest.bracketPair !== undefined ? { bracketPair: pairOf(rest.bracketPair) } : {}), ...(rest.pin ? { pin: pin(rest.pin) } : {}) }).id); }
  for (const c of from.captions.values()) { const { id: _id, ...rest } = structuredClone(c); captions.add(into.addCaption(rest).id); }
  for (const r of from.arrows.values()) {
    const { id: _id, ...rest } = structuredClone(r);
    arrows.add(into.addArrow({ ...rest, ...(rest.pin ? { pin: { ...(rest.pin.tail ? { tail: pin(rest.pin.tail) } : {}), ...(rest.pin.head ? { head: pin(rest.pin.head) } : {}) } } : {}) }).id);
  }
  return { atoms: ids, bonds: new Set(bonds.values()), captions, arrows, shapes: new Set(shapes.values()) };
}

/** The box round all a drawing shows: labels, charges, symbols and curved arrows too. */
export function extent(d: Doc, m: Measure): Rect {
  let box = boxOf(d, d.atoms.keys(), d.arrows.keys()) ?? d.bounds()!;
  for (const a of d.atoms.values()) for (const b of m.atomBoxes(a)) box = unionRect(box, b);
  // (a carbon with no label has its charge beside it)
  for (const a of d.atoms.values()) if (a.charge && !a.hideCharge && a.z === 6 && !a.label) { const { at, size, text } = carbonCharge(d, a), h = 0.36 * size; box = unionRect(box, { x1: at.x - h * text.length, y1: at.y - h, x2: at.x + h * text.length, y2: at.y + h }); }
  for (const c of d.captions.values()) box = unionRect(box, m.captionBox(c));
  for (const s of d.shapes.values()) box = unionRect(box, padRect(boxOfPoints([{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]), 0.7));
  return box;
}

export interface LayoutOptions {
  /** Add the hybrid after the brackets. */
  hybrid?: boolean;
  /** Write Major, Minor or Equivalent under each. */
  labels?: boolean;
  /** Draw the first structure too (a set placed away from the structure it is of, or shown on its own). */
  first?: boolean;
  /** Leave out the curved arrows. */
  plain?: boolean;
}

export const GRADE_WORD: Record<Contributor['grade'], string> = { major: 'Major', equivalent: 'Equivalent', minor: 'Minor', either: 'Contributor' };

export interface Layout {
  /** What to add, where it goes beside the structure as it is drawn. */
  add: Doc;
  /** The curved arrows for the structure already on the page (none when it is drawn again in `add`). */
  onDrawn: Flow[];
  /** The box round it all, the drawn structure included. */
  box: Rect;
  /** The parts of the box beside and below the drawn structure's place, which have to be free. */
  needs: Rect[];
}

/** The most structures in a row: four, or three where that makes even rows of five or six. */
const perRow = (n: number): number => n <= 4 ? n : n <= 6 ? 3 : 4;

/**
 * The structures set out from the drawn one's place: to its right with double-headed arrows
 * between, in rows of the same columns, the whole set in square brackets.
 */
export function layOutResonance(r: Resonance, picks: readonly Contributor[], o: LayoutOptions = {}, measure: MeasureOf = plainMeasure): Layout {
  const L = r.base.style.bondLength, sp = spacing(L, prefsOf(r.base));
  const drawings = picks.map((c, k) => contributorDrawing(r, c, o.plain ? null : picks[k + 1] ?? null, measure));
  // (every structure has the same atoms in the same places: one cell fits them all, their arrows and labels too)
  const cell = drawings.map((d) => extent(d, measure(d))).reduce((a, b) => unionRect(a, b));
  const label = o.labels ? 1.1 * L : 0;
  if (o.labels) {
    // (as wide as the longest word under it)
    const t = new Drawing();
    t.style = { ...r.base.style };
    t.bulk(() => { t.addCaption({ x: 0, y: 0, runs: [{ text: GRADE_WORD.equivalent }], justify: 'left' }); });
    const b = measure(t).captionBox([...t.captions.values()][0]);
    const more = (b.x2 - b.x1 - (cell.x2 - cell.x1)) / 2;
    if (more > 0) { cell.x1 -= more; cell.x2 += more; }
  }
  const len = 1.6 * L, gap = Math.min(sp.gap, 0.6 * L);
  const w = cell.x2 - cell.x1 + 2 * gap + len, h = cell.y2 - cell.y1 + label + L;
  const cols = perRow(picks.length);
  const middle = (cell.y1 + cell.y2) / 2;
  const lw = r.base.style.arrowWidth ?? r.base.style.lineWidth;
  const out = new Drawing();
  out.style = { ...r.base.style };
  const text = (words: string, x: number, y: number) => {
    const m = measure(out), c = out.addCaption({ x, y, runs: [{ text: words }], justify: 'left' });
    const b = m.captionBox(c);
    out.updateCaption(c.id, { x: 2 * x - (b.x1 + b.x2) / 2, y: 2 * y - (b.y1 + b.y2) / 2 });
  };
  const own = { ...cell };
  let box = cell;
  out.bulk(() => {
    drawings.forEach((d, k) => {
      const dx = (k % cols) * w, dy = Math.floor(k / cols) * h;
      box = unionRect(box, { x1: cell.x1 + dx, y1: cell.y1 + dy, x2: cell.x2 + dx, y2: cell.y2 + dy + label });
      if (k || o.first) { d.bulk(() => shiftAll(d, dx, dy)); pour(out, d); }
      if (o.labels) text(GRADE_WORD[picks[k].grade], (cell.x1 + cell.x2) / 2 + dx, cell.y2 + dy + 0.75 * L);
      if (k < picks.length - 1) {
        const x = cell.x2 + dx + gap, y = middle + dy;
        out.addArrow({ tail: { x, y }, head: { x: x + len, y }, headStyle: 'full', tailStyle: 'full', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: r.base.style.arrowHeadLength ?? lw * 10, headWidth: r.base.style.arrowHeadWidth ?? lw * 2.5 });
        // (an arrow at the end of a row, to the row below)
        if (k % cols === cols - 1) box = unionRect(box, { x1: x, y1: y, x2: x + len, y2: y });
      }
    });
    const round = padRect(box, 0.5 * L);
    for (const b of bracketsAround(round, 'square')) out.addShape(b);
    box = padRect(box, 0.7 * L);
    if (o.hybrid && hybridsOnPage.allowed) {
      const d = hybridDrawing(r, picks, measure), b = extent(d, measure(d));
      const dx = box.x2 + 1.2 * L - b.x1, dy = (box.y1 + box.y2) / 2 - (b.y1 + b.y2) / 2;
      d.bulk(() => shiftAll(d, dx, dy));
      pour(out, d);
      text('Hybrid', (b.x1 + b.x2) / 2 + dx, b.y2 + dy + 0.75 * L);
      box = unionRect(box, { x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy + 1.1 * L });
    }
  });
  const onDrawn = o.first || o.plain || picks.length < 2 ? [] : flowsTo(r, picks[0], picks[1]) ?? [];
  return { add: out, onDrawn, box, needs: [{ ...box, x1: own.x2 }, { ...box, y1: own.y2 + label + 0.7 * L }, ...(o.labels ? [{ x1: own.x1, x2: own.x2, y1: own.y2 + 0.2 * L, y2: own.y2 + label + 0.7 * L }] : [])].filter((b) => b.x2 > b.x1 && b.y2 > b.y1) };
}

/** Is there anything of the drawing in this box, other than these atoms' structure (and what is stuck to it)? */
export function occupied(doc: Doc, box: Rect, own: ReadonlySet<number>): boolean {
  const hits = (r: Rect) => r.x2 > box.x1 && r.x1 < box.x2 && r.y2 > box.y1 && r.y1 < box.y2;
  const point = (p: Vec) => hits({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
  const m = plainMeasure(doc);
  for (const a of doc.atoms.values()) if (!own.has(a.id) && point(a)) return true;
  for (const c of doc.captions.values()) if (hits(m.captionBox(c))) return true;
  for (const r of doc.arrows.values()) {
    const ends = [r.pin?.tail, r.pin?.head].flatMap((p) => p?.ref ?? []);
    if (ends.length && ends.every((id) => own.has(id) || doc.shapes.has(id))) continue;
    const b = boxOf(doc, [], [r.id]);
    if (b && hits(padRect(b, 0.01))) return true;
  }
  for (const s of doc.shapes.values()) {
    if (s.hidden || s.kind === 'symbol' && (() => { const o = symbolAtom(doc, s).id; return o !== null && own.has(o); })()) continue;
    if (hits(boxOfPoints([{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]))) return true;
  }
  return false;
}
