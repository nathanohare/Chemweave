// Drawing resonance structures: one of them with the curved arrows that lead to the next, the
// resonance hybrid, and the whole set laid out beside the drawn structure with double-headed
// arrows between and square brackets round it, made of ordinary objects that can be edited.

import type { Arrow, Doc, Shape } from '../model';
import { Doc as Drawing } from '../model';
import type { Rect, Vec } from '../geom';
import type { Measure } from '../editor/arrange';
import { boxOf as boxOfPoints, bracketsAround, padRect, unionRect } from '../objects';
import { hasImplicitH, implicitHydrogens } from './elements';
import { hLabel } from './hydrogen-count';
import { isAtomSymbol, pairBox, pushArrow, pushPins, SMALL_HEAD, symbolAtom, symbolPin, symbolSpot } from './mechanism';
import { boxOf } from './push-electrons';
import { plainMeasure } from './reaction';
import { arrowsBetween, chargeOf, drawLewis, structureCopy, type Contributor, type Flow, type Lewis, type Resonance } from './resonance';
import { prefsOf, spacing } from './scheme-layout';

type MeasureOf = (doc: Doc) => Measure;

/** Draw curved arrows on a structure, each clear of the ones before, with the lone pair it starts from. */
export function addFlows(doc: Doc, flows: readonly Flow[], measure: MeasureOf = plainMeasure): number[] {
  const m = measure(doc), st = doc.style, lw = st.arrowWidth ?? st.lineWidth, made: number[] = [];
  for (const f of flows) {
    const push = pushArrow(doc, m, f.from, f.to, { addPair: true, fishhook: f.k === 1 });
    if (!push) continue;
    if (push.pair) {
      const pair = doc.addShape({ kind: 'symbol', symbol: 'LonePair', ...pairBox(push.pair.at, push.pair.dir) });
      const on = symbolPin(doc, pair);
      if (on) doc.updateShape(pair.id, { pin: on });
    }
    const pin = pushPins(doc, push);
    const arrow: Omit<Arrow, 'id'> = {
      tail: push.tail, head: push.head, headStyle: f.k === 1 ? 'halfLeft' : 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false,
      sweep: push.bez ? 0 : push.sweep, ...(push.bez ? { bez: push.bez } : {}),
      headLength: push.small ? lw * SMALL_HEAD.length : st.arrowHeadLength ?? lw * 10, headWidth: push.small ? lw * SMALL_HEAD.width : st.arrowHeadWidth ?? lw * 2.5,
      ...(st.arrowWidth !== undefined ? { lineWidth: st.arrowWidth } : {}), ...(pin ? { pin } : {}),
    };
    // (a fishhook's one barb is on the outside of its curve)
    if (f.k === 1 && !push.bez && push.sweep < 0) arrow.headStyle = 'halfRight';
    made.push(doc.addArrow(arrow).id);
  }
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
  if (flows) d.bulk(() => addFlows(d, flows, measure));
  return d;
}

/**
 * The resonance hybrid of some of the structures: a bond that is double in some and single in
 * others drawn with a dashed second line, and δ+ or δ− on each atom charged in some of them.
 */
export function hybridDrawing(r: Resonance, of: readonly Lewis[], measure: MeasureOf = plainMeasure): Doc {
  const { base, frame: f } = r;
  const d = structureCopy(base, new Set(base.atoms.keys()));
  if (of.length < 2) return d;
  d.bulk(() => {
    f.links.forEach((l, k) => {
      const all = of.map((s) => s.pi[k]), lo = Math.min(...all), hi = Math.max(...all);
      const b = d.bonds.get(l.id)!;
      const mean = all.reduce((t, n) => t + n, 0) / all.length;
      // (a bond between double and triple has no look of its own: it is drawn double)
      const order = hi === lo ? lo + 1 : lo === 0 && mean < 1 ? 1.5 : 2;
      if (order !== b.order) d.updateBond(l.id, { order, dpos: 'auto', circle: undefined, plain: undefined, line2: undefined, ...(b.display !== 'bold' ? { display: 'solid' } : {}) });
    });
    const signs: { id: number; text: '+' | '−' | '•' }[] = [];
    f.sites.forEach((x, i) => {
      const q = of.map((s) => chargeOf(f, s, i)), odd = of.map((s) => s.nb[i] % 2);
      const a = d.atoms.get(x.id)!;
      const same = q.every((c) => c === q[0]), stays = odd.every((c) => c === odd[0]);
      const mean = q.reduce((t, c) => t + c, 0);
      // (a charge every structure has stays a full one)
      if (!same) { if (mean) signs.push({ id: x.id, text: mean > 0 ? '+' : '−' }); }
      if (!stays) signs.push({ id: x.id, text: '•' });
      const lone = of.map((s) => s.nb[i]);
      if (same && stays && a.charge === q[0] && lone.every((n) => n === lone[0])) return;
      // (the lone pairs, dots and signs of an atom that differs from one structure to the next say one of them)
      for (const s of [...d.shapes.values()]) if (isAtomSymbol(s) && symbolAtom(d, s).id === x.id) d.removeShape(s.id);
      d.updateAtom(x.id, { charge: same ? q[0] : 0, hideCharge: undefined, radical: stays && odd[0] ? 'doublet' : undefined });
      const now = d.atoms.get(x.id)!;
      if (x.hydrogens !== null && now.z !== 6 && hasImplicitH(now.z) && implicitHydrogens(now.z, d.valenceSum(x.id), now.charge) !== x.hydrogens) d.updateAtom(x.id, { label: hLabel(now.z, x.hydrogens), fileLabel: false });
    });
    const m = measure(d), size = 0.62 * d.style.bondLength;
    for (const s of signs) {
      const { at } = symbolSpot(d, m, s.id, [], size);
      const c = d.addCaption({ x: at.x, y: at.y, runs: [{ text: 'δ' }, { text: s.text, sup: true }], justify: 'left' });
      const b = m.captionBox(c);
      d.updateCaption(c.id, { x: c.x + at.x - (b.x1 + b.x2) / 2, y: c.y + at.y - (b.y1 + b.y2) / 2 });
    }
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
  for (const s of from.shapes.values()) { const { id, grp: _g, grpName: _n, grpPath: _p, ...rest } = structuredClone(s); shapes.set(id, into.addShape({ ...rest, ...(rest.pin ? { pin: pin(rest.pin) } : {}) }).id); }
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
    if (o.hybrid) {
      const d = hybridDrawing(r, picks, measure), b = extent(d, measure(d));
      const dx = box.x2 + 1.2 * L - b.x1, dy = (box.y1 + box.y2) / 2 - (b.y1 + b.y2) / 2;
      d.bulk(() => shiftAll(d, dx, dy));
      pour(out, d);
      text('Hybrid', (b.x1 + b.x2) / 2 + dx, b.y2 + dy + 0.75 * L);
      box = unionRect(box, { x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy + 1.1 * L });
    }
  });
  const onDrawn = o.first || o.plain || picks.length < 2 ? [] : flowsTo(r, picks[0], picks[1]) ?? [];
  return { add: out, onDrawn, box, needs: [{ ...box, x1: own.x2 }, { ...box, y1: own.y2 + label + 0.7 * L }].filter((b) => b.x2 > b.x1 && b.y2 > b.y1) };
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
