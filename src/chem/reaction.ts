// Reaction schemes: which objects round an arrow are its starting materials, products and
// conditions, worked out from where they sit the way a chemist reads a scheme. Starting
// materials sit in line before the arrow (joined by + signs), products in line after it, and
// conditions are stacked above and below it.
//
// A role is named by a reference: 'a12' is the structure holding atom 12, 'c5' caption 5 and
// 's7' shape 7 (a picture, say).

import { DATA_FRAME_KINDS, applyBase, type Arrow, type ArrowKind, type Atom, type Caption, type Doc, type Shape, type StepRoles } from '../model';
import type { Rect, Vec } from '../geom';
import { dot, norm, sub, turnedCorners } from '../geom';
import { arrowBox, boxOf, shapeBox } from '../objects';
import { atomsBox, type Measure } from '../editor/arrange';
import { figureHeld } from '../editor/frames';
import { isHidden, shownFragments } from '../live/visible';
import { labelBonds, labelLook, labelSpec, layoutLabel } from './labels';
import { arialWidth } from '../text-metrics';
import { layoutText } from '../text/layout';
import { plainText } from '../richtext';
import { SCHEME_LIMITS } from '../style';
import { isOrbitalPart } from './orbitals';
import { bracketRegions, inPolygon } from './polymer';
import { shiftPin } from './pins';

export type Role = 'reactants' | 'products' | 'above' | 'below';
export const ROLES: Role[] = ['reactants', 'products', 'above', 'below'];

/** One thing in a scheme: a whole structure, a caption, or a picture. */
export interface Item {
  ref: string;
  box: Rect;
  /** A "+" between starting materials or products. */
  plus: boolean;
  atoms: number[];
  caption?: number;
  /** A caption that is an arrow's Results line (yield, ee): it can sit further from the arrow. */
  results?: boolean;
  shape?: number;
}

/**
 * Every structure, caption and picture in the drawing, as scheme items: not one hidden in the
 * Selection Pane or by a hidden figure (live/visible.ts), which isn't drawn, so Clean Up Reaction,
 * Number Compounds and the rest neither move it nor count it. `o.keepHidden`: those too, for a file
 * written or copied (an MRV, KET, CML or CDXML file, a copy of a selection), which keeps what is hidden.
 */
export function schemeItems(doc: Doc, m: Measure, o: { keepHidden?: boolean } = {}): Item[] {
  const out: Item[] = [];
  const all = !!o.keepHidden;
  const held = all ? { captions: new Set<number>() } : figureHeld(doc).hidden;
  for (const f of all ? doc.fragments() : shownFragments(doc)) {
    const atoms = [...f];
    out.push({ ref: 'a' + Math.min(...atoms), box: atomsBox(doc, atoms, m), plus: false, atoms });
  }
  for (const c of doc.captions.values()) {
    const text = plainText(c.runs).trim();
    if (!text || c.ph || (!all && isHidden(c)) || held.captions.has(c.id)) continue;
    out.push({ ref: 'c' + c.id, box: m.captionBox(c), plus: isPlus(text), atoms: [], caption: c.id, ...(c.results ? { results: true } : {}) });
  }
  for (const s of doc.shapes.values()) {
    if ((s.kind === 'picture' || s.kind === 'table' || s.holder) && (all || !isHidden(s))) {
      out.push({ ref: 's' + s.id, box: { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) }, plus: false, atoms: [], shape: s.id });
    }
  }
  return out;
}

/**
 * Move a scheme item's shape (a picture, table or holder) by `d`, with its outline points if it has them
 * (a ring fill's corners) and, if it is stuck to atoms that move by `d` with it (`moved`, those of the
 * change), the place it was stuck at (so it is not taken as moved by hand, as shiftDrawing has it). Moved
 * on its own, with its atoms staying, it is moved by hand: it stays stuck where it now is, or comes loose.
 * Call inside an edit.
 */
export function moveItemShape(doc: Doc, id: number, d: Vec, moved: ReadonlySet<number> = NO_ATOMS): void {
  const s = doc.shapes.get(id);
  if (s) doc.updateShape(id, { x1: s.x1 + d.x, y1: s.y1 + d.y, x2: s.x2 + d.x, y2: s.y2 + d.y, ...(s.poly ? { poly: s.poly.map((p) => ({ x: p.x + d.x, y: p.y + d.y })) } : {}), ...(s.pin ? { pin: shiftPin(s.pin, d, moved) } : {}) });
}
const NO_ATOMS: ReadonlySet<number> = new Set();

/** The atoms of items that are all moved by the same distance (what moveItemShape is given as `moved`). */
export function atomsOf(items: Iterable<Item>): Set<number> {
  const out = new Set<number>();
  for (const it of items) for (const id of it.atoms) out.add(id);
  return out;
}

/** The atoms of the items a plan's shifts move by `d` (as far as a shape moved by `d` in the same plan: see moveItemShape). */
export function atomsShiftedBy(find: (ref: string) => Item | undefined, shifts: ReadonlyMap<string, Vec>, d: Vec): Set<number> {
  const out = new Set<number>();
  for (const [ref, e] of shifts) if (Math.hypot(e.x - d.x, e.y - d.y) < 1e-9) for (const id of find(ref)?.atoms ?? []) out.add(id);
  return out;
}

/**
 * Brackets (repeat, polymer or unlabeled) and non-frame shapes drawn solely round a single
 * structure item, keyed by that item's `ref`, so Clean Up Reaction and Arrange Scheme carry them
 * with the structure instead of leaving them behind.
 */
export function structureShapes(doc: Doc, items: readonly Item[]): Map<string, number[]> {
  const structs = items.filter((it) => it.atoms.length > 0);
  if (!structs.length) return new Map();
  const ownerOf = new Map<number, string>();
  for (const st of structs) for (const a of st.atoms) ownerOf.set(a, st.ref);
  const dataShapes = new Set<number>();
  for (const f of doc.shapes.values()) {
    if (f.frame && !f.smart && DATA_FRAME_KINDS.some((k) => f[k] !== undefined)) {
      for (const id of f.frame.shapes) dataShapes.add(id);
    }
  }
  const excluded = (s: Shape): boolean =>
    isHidden(s) || dataShapes.has(s.id) || !!s.frame || !!s.holder || !!s.madeLabels
    || DATA_FRAME_KINDS.some((k) => s[k] !== undefined)
    || s.kind === 'picture' || s.kind === 'table' || s.kind === 'ring' || s.kind === 'symbol' || s.kind === 'line'
    || !!s.pin || isOrbitalPart(s);
  const otherPoints: Vec[] = [];
  for (const r of doc.arrows.values()) {
    if (isHidden(r) || r.pin?.tail || r.pin?.head) continue;
    otherPoints.push(r.tail, r.head, { x: (r.tail.x + r.head.x) / 2, y: (r.tail.y + r.head.y) / 2 });
  }
  for (const it of items) {
    if (it.shape !== undefined || it.plus) {
      otherPoints.push({ x: (it.box.x1 + it.box.x2) / 2, y: (it.box.y1 + it.box.y2) / 2 });
    }
  }
  const inRect = (p: Vec, b: Rect, pad = 0): boolean =>
    p.x >= b.x1 - pad && p.x <= b.x2 + pad && p.y >= b.y1 - pad && p.y <= b.y2 + pad;
  const out = new Map<string, number[]>();
  const claimed = new Set<number>();
  const add = (ref: string, id: number) => {
    if (claimed.has(id)) return;
    claimed.add(id);
    const list = out.get(ref);
    if (list) list.push(id); else out.set(ref, [id]);
  };
  for (const br of bracketRegions(doc)) {
    if (br.shapes.some(excluded)) continue;
    const owners = new Set<string>();
    for (const a of br.inner) { const ref = ownerOf.get(a); if (ref) owners.add(ref); }
    if (owners.size !== 1 || otherPoints.some((p) => inPolygon(p, br.poly))) continue;
    const [ref] = owners;
    for (const s of br.shapes) add(ref, s.id);
  }
  for (const s of doc.shapes.values()) {
    if (s.kind === 'bracket' || excluded(s) || claimed.has(s.id)) continue;
    const sb = shapeBox(s);
    if (sb.x2 - sb.x1 < 1 || sb.y2 - sb.y1 < 1 || otherPoints.some((p) => inRect(p, sb))) continue;
    const owners = new Set<string>();
    for (const at of doc.atoms.values()) {
      const ref = ownerOf.get(at.id);
      if (ref && inRect(at, sb, 1)) owners.add(ref);
    }
    if (owners.size === 1) add([...owners][0], s.id);
  }
  return out;
}

/** Move a scheme item by `d`, carrying any brackets or shapes drawn round a structure item once. */
export function moveSchemeItem(
  doc: Doc, it: Item, d: Vec,
  ownedShapes?: ReadonlyMap<string, readonly number[]>, movedShapes?: Set<number>,
): void {
  if (it.atoms.length) {
    doc.moveAtoms(it.atoms, d.x, d.y);
    for (const id of ownedShapes?.get(it.ref) ?? []) {
      if (movedShapes?.has(id)) continue;
      movedShapes?.add(id);
      moveItemShape(doc, id, d);
    }
  } else if (it.caption !== undefined) {
    const c = doc.captions.get(it.caption);
    if (c) doc.updateCaption(c.id, { x: c.x + d.x, y: c.y + d.y });
  } else if (it.shape !== undefined && !movedShapes?.has(it.shape)) {
    movedShapes?.add(it.shape);
    moveItemShape(doc, it.shape, d);
  }
}

const isPlus = (t: string) => t === '+' || t === '＋';

/** The item a reference names (a structure is found by any of its atoms). */
export function itemFinder(items: Item[]): (ref: string) => Item | undefined {
  const byRef = new Map<string, Item>();
  for (const it of items) {
    byRef.set(it.ref, it);
    for (const a of it.atoms) byRef.set('a' + a, it);
  }
  return (ref) => byRef.get(ref);
}

/**
 * What kind of arrow this is: chosen by hand, or from how it is drawn. A curved arrow is a
 * mechanism arrow (unless it is a catalytic cycle's step); an arrow with heads at both ends
 * (resonance), two shafts (retrosynthetic), a dipole arrow, a connector or a line with no head is
 * plain; anything else (plain, dashed, hollow, equilibrium, no-go) is a reaction arrow.
 */
export function arrowKind(r: Arrow): ArrowKind {
  if (r.kind) return r.kind;
  return drawnKind(r);
}

/** The kind an arrow's look gives it, whatever was chosen by hand. */
export function drawnKind(r: Arrow): ArrowKind {
  if (r.from || r.to || r.elbow || r.reagentFor !== undefined) return 'plain';
  const h = r.headStyle !== 'none', t = r.tailStyle !== 'none';
  if (r.sweep || r.bez?.length) return r.step ? 'reaction' : h || t ? 'mechanism' : 'plain';
  if (!h && !t) return 'plain';
  // heads at both ends: resonance (but two half-headed shafts are an equilibrium)
  if (h && t && !r.equilibrium) return 'plain';
  if (r.shaftSpacing || r.dipole) return 'plain';
  return 'reaction';
}

/** Can this arrow be a reaction step? A reaction arrow: straight (or a catalytic cycle's step). */
export function isReactionArrow(r: Arrow): boolean {
  if ((r.sweep || r.bez?.length) && !r.step) return false;
  return arrowKind(r) === 'reaction';
}

/** A straight arrow that is not a reaction step (resonance, retrosynthetic): it only lines up with what is before and after it. */
export function isSequenceArrow(r: Arrow): boolean {
  if (r.sweep || r.bez?.length || r.from || r.to || r.elbow || r.reagentFor !== undefined) return false;
  if (r.headStyle === 'none' && r.tailStyle === 'none') return false;
  return arrowKind(r) === 'plain';
}

/**
 * How far from an arrow a structure can be and still count as its starting material or product,
 * in bond lengths: `reach` past its head or before its tail, and `lane` either side of the line
 * it points along (Settings > Schemes).
 */
export const ROLE_LIMITS = { reach: 3, lane: 1 };
export function setRoleLimits(p: { reach?: number | null; lane?: number | null }): void {
  ROLE_LIMITS.reach = p.reach && p.reach > 0 ? p.reach : 3;
  ROLE_LIMITS.lane = p.lane && p.lane > 0 ? p.lane : 1;
}

/** Where along an arrow things are: t along it from the tail, s across it (positive above). */
export interface Frame { tail: Vec; u: Vec; n: Vec; length: number }

export function arrowFrame(r: Arrow): Frame {
  // an arrow drawn with only a tail head points backwards
  const fwd = r.headStyle !== 'none' || r.tailStyle === 'none';
  const tail = fwd ? r.tail : r.head, head = fwd ? r.head : r.tail;
  const d = sub(head, tail);
  const length = Math.hypot(d.x, d.y);
  const u = norm(d);
  // "above" is the side higher on the page (as ChemDraw reads it, whichever way the arrow
  // points); for an upright arrow, the side anticlockwise from it (right of ↓, left of ↑)
  let n = { x: u.y, y: -u.x };
  if (n.y > 1e-9) n = { x: -n.x, y: -n.y };
  return { tail, u, n, length };
}

/** A box seen from an arrow: its extent along (t) and across (s) the arrow. */
export function inFrame(f: Frame, b: Rect): { t1: number; t2: number; s1: number; s2: number } {
  let t1 = Infinity, t2 = -Infinity, s1 = Infinity, s2 = -Infinity;
  for (const p of [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y1 }, { x: b.x1, y: b.y2 }, { x: b.x2, y: b.y2 }]) {
    const d = sub(p, f.tail);
    const t = dot(d, f.u), s = dot(d, f.n);
    t1 = Math.min(t1, t); t2 = Math.max(t2, t);
    s1 = Math.min(s1, s); s2 = Math.max(s2, s);
  }
  return { t1, t2, s1, s2 };
}

/** Distance between two boxes given in an arrow's frame (0 when they touch). */
type Span = { t1: number; t2: number; s1: number; s2: number };
const gapBetween = (a: Span, b: Span) => Math.hypot(Math.max(0, a.t1 - b.t2, b.t1 - a.t2), Math.max(0, a.s1 - b.s2, b.s1 - a.s2));

/**
 * The roles round one arrow, from where things sit. Starting materials: the nearest thing past
 * the tail, then more beyond it, each after a + sign; products the same past the head; conditions:
 * what is stacked above and below the arrow. `bond` is the drawing's bond length, which sets how
 * close things must be to count.
 */
export function interpretArrow(r: Arrow, items: Item[], bond: number): StepRoles {
  const out: StepRoles = { reactants: [], products: [], above: [], below: [], plusses: [] };
  const f = arrowFrame(r);
  const L = f.length;
  if (L < 1) return out;
  const reach = ROLE_LIMITS.reach * bond, lane = ROLE_LIMITS.lane * bond, stack = 1.5 * bond, touch = 0.6 * bond;
  // two structures about as near as each other (and neither against the arrow): no guessing
  const tie = 0.3 * bond, against = 0.1 * bond;
  const seen = items.map((it) => ({ it, ...inFrame(f, it.box) }));
  type Seen = (typeof seen)[number];
  const used = new Set<Item>();
  const mid = (x: Seen) => (x.t1 + x.t2) / 2;

  // starting materials and products: a chain from the arrow's end, linked by + signs
  const chain = (cands: Seen[], end: Span, beyond: (x: Seen, from: Span) => boolean, into: string[]) => {
    let from: Span = end, plus: Seen | null = null;
    for (;;) {
      const near: { x: Seen; d: number }[] = [];
      for (const x of cands) {
        if (used.has(x.it) || !beyond(x, from)) continue;
        // in line with the arrow, and near enough along it
        if (x.s1 > lane || x.s2 < -lane) continue;
        if (Math.max(0, x.t1 - from.t2, from.t1 - x.t2) > reach) continue;
        const d = gapBetween(x, from);
        // after a structure a + sign leads on (or a structure right beside it: a salt's ions);
        // after a + sign, the next structure
        if (into.length && !plus && !x.it.plus && d > touch) continue;
        if ((!into.length || plus) && x.it.plus) continue;
        near.push({ x, d });
      }
      if (!near.length) break;
      near.sort((a, b) => a.d - b.d);
      const best = near[0].x, bestD = near[0].d;
      const rival = near.find((n) => n.x !== best && n.x.it.plus === best.it.plus);
      if (!best.it.plus && bestD > against && rival && rival.d - bestD < tie) break;
      used.add(best.it);
      if (best.it.plus) { plus = best; from = best; continue; }
      into.push(best.it.ref);
      if (plus) { out.plusses!.push(plus.it.ref); plus = null; }
      from = best;
    }
    if (plus) used.delete(plus.it);
  };
  const tailEnd: Span = { t1: 0, t2: 0, s1: 0, s2: 0 }, headEnd: Span = { t1: L, t2: L, s1: 0, s2: 0 };
  // (starting materials and products are structures; text beside an arrow is a condition)
  const parts = seen.filter((x) => x.it.plus || x.it.atoms.length);
  chain(parts.filter((x) => mid(x) < 0 && x.t2 < 0.5 * L), tailEnd, (x, from) => mid(x) < (from.t1 + from.t2) / 2, out.reactants);
  chain(parts.filter((x) => mid(x) > L && x.t1 > 0.5 * L), headEnd, (x, from) => mid(x) > (from.t1 + from.t2) / 2, out.products);

  // conditions: stacked above and below the arrow, centred along it
  const free = seen.filter((x) => !used.has(x.it) && !x.it.plus && mid(x) >= -0.1 * L && mid(x) <= 1.1 * L);
  const stackUp = (cands: Seen[], near: (x: Seen) => number, far: (x: Seen) => number, into: string[]) => {
    let top = 0;
    for (const x of cands.sort((a, b) => near(a) - near(b))) {
      // (a Results line may sit as far out as the least Results distance allows)
      if (near(x) - top > (x.it.results ? stack + SCHEME_LIMITS.resultsMin : stack)) break;
      into.push(x.it.ref);
      used.add(x.it);
      top = Math.max(top, far(x));
    }
  };
  const side = (x: Seen) => (x.s1 + x.s2) / 2;
  stackUp(free.filter((x) => side(x) >= 0), (x) => Math.max(0, x.s1), (x) => x.s2, out.above);
  stackUp(free.filter((x) => side(x) < 0), (x) => Math.max(0, -x.s2), (x) => -x.s1, out.below);
  return out;
}

/** Is this a step with something on both sides of the arrow? */
export const isStep = (s: StepRoles | null | undefined): boolean => !!s && s.reactants.length > 0 && s.products.length > 0;

/** Drop duplicate refs within each role when two stored atom refs were later joined into one structure. */
function dedupRoles(st: StepRoles, find: (ref: string) => Item | undefined): StepRoles {
  const uniq = (refs: string[]) => {
    const seen = new Set<Item | string>();
    const out: string[] = [];
    for (const ref of refs) {
      const k = find(ref) ?? ref;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(ref);
    }
    return out.length === refs.length ? refs : out;
  };
  const reactants = uniq(st.reactants), products = uniq(st.products);
  const above = uniq(st.above), below = uniq(st.below);
  const plusses = st.plusses ? uniq(st.plusses) : undefined;
  if (reactants === st.reactants && products === st.products && above === st.above && below === st.below && plusses === st.plusses) return st;
  return { ...st, reactants, products, above, below, ...(plusses ? { plusses } : {}) };
}

/**
 * The roles an arrow has: those stored with it (from a file, Clean Up Reaction or set by hand), or
 * worked out. Roles chosen by hand are kept as they are. Otherwise each straight arrow is its own
 * step, read from where things sit now: a stored starting material or product that has been moved
 * out of line with the arrow no longer counts, and when none is left (or none was stored) what is
 * in line now is worked out instead; stored text or structures above and below count only while
 * they are still stacked over or under the arrow's shaft, never another step's things (a file's
 * step can name a whole group, the scheme round it included: ChemDraw keeps steps that edits
 * have left behind). Text written over or under an arrow after its roles were stored (a step
 * opened from a file, then a reagent typed in) is counted too.
 */
export function rolesOf(r: Arrow, items: Item[], bond: number, doc?: Doc): StepRoles {
  const st = r.step;
  if (!st) return interpretArrow(r, items, bond);
  const find = itemFinder(items);
  if (st.manual) return dedupRoles(st, find);
  const straight = !r.sweep && !r.bez?.length;
  const hasText = items.some((it) => it.caption !== undefined);
  if (!straight && !hasText) return dedupRoles(st, find);
  const now = interpretArrow(r, items, bond);
  let out = st;
  if (straight) {
    // (an arrow is never a role; a thing that can't be found, such as an empty caption, is left as it is)
    const real = (refs: string[]) => refs.filter((ref) => ref[0] !== 'r');
    const keep = (refs0: string[], before: boolean) => {
      if (!refs0.length) return before ? now.reactants : now.products;
      const refs = real(refs0);
      const kept = refs.filter((ref) => { const it = find(ref); return !it || inCorridor(r, it, refs, find, bond, before); });
      return kept.length === refs0.length ? refs0 : kept.some((ref) => find(ref)) ? kept : before ? now.reactants : now.products;
    };
    const reactants = keep(st.reactants, true), products = keep(st.products, false);
    // above and below: those still stacked over or under the shaft, and none that is a starting material or product
    const ends = new Set([...reactants, ...products].map((ref) => find(ref) ?? ref));
    const over = (refs0: string[], side: 1 | -1) => {
      const refs = real(refs0).filter((ref) => { const it = find(ref); return !it || (!ends.has(it) && overShaft(r, it, side, bond)); });
      return refs.length === refs0.length ? refs0 : refs;
    };
    const above = over(st.above, 1), below = over(st.below, -1);
    if (reactants !== st.reactants || products !== st.products || above !== st.above || below !== st.below) {
      // + signs: those still in line, and those of a side worked out afresh
      const fresh = reactants === now.reactants || products === now.products ? now.plusses ?? [] : [];
      const plusses = (st.plusses ?? []).filter((ref) => { const it = find(ref); return !it || inLane(r, it, bond); });
      for (const ref of fresh) if (!plusses.includes(ref)) plusses.push(ref);
      out = { ...st, reactants, products, above, below, plusses };
    }
    // what is stacked over or under the shaft now (a reagent drawn there since), as worked out
    const known = new Set([...out.reactants, ...out.products, ...out.above, ...out.below, ...(out.plusses ?? []), ...(out.inside ?? [])].map((ref) => find(ref) ?? ref));
    const added = (refs: string[]) => refs.filter((ref) => !known.has(find(ref) ?? ref));
    const up = added(now.above), down = added(now.below);
    // and a starting material or product drawn in line since (a second reactant, "+ B", added to a
    // step opened from a file; coordinators #796, from #424), with the + signs between them
    // (none another step reads as its own: in A -> B + C -> D, C is the next step's starting
    // material, not this step's product; `doc` gives the other arrows, read only when there is
    // something new in line)
    const newIn = added(now.reactants), newOut = added(now.products);
    const theirs = doc && (newIn.length || newOut.length) ? otherStepsSpecies(doc, r.id, items, bond, find) : new Set<Item | string>();
    // (but a species shared by two steps, the B of A → B → C drawn in later, is this step's too:
    // one read by another step is still taken when it sits nearest the arrow of all this side's species)
    const end = (before: boolean) => (before ? r.tail : r.head);
    const nearest = (refs: string[], before: boolean) => {
      let best: string | undefined, d = Infinity;
      for (const ref of refs) {
        const it = find(ref);
        if (!it) continue;
        const e = end(before), dd = Math.hypot((it.box.x1 + it.box.x2) / 2 - e.x, (it.box.y1 + it.box.y2) / 2 - e.y);
        if (dd < d) { d = dd; best = ref; }
      }
      return best;
    };
    const mine = (refs: string[], before: boolean) => {
      const shared = nearest([...(before ? out.reactants : out.products), ...refs], before);
      return refs.filter((ref) => ref === shared || !theirs.has(find(ref) ?? ref));
    };
    const more = mine(newIn, true), after = mine(newOut, false);
    if (!up.length && !down.length && !more.length && !after.length) return dedupRoles(out, find);
    // (a + sign next to another step's species, not to one of this step's, stays out too)
    const kept = [...out.reactants, ...out.products, ...more, ...after].map(find).filter((x): x is Item => !!x);
    const dropped = [...newIn, ...newOut].filter((ref) => !more.includes(ref) && !after.includes(ref)).map(find).filter((x): x is Item => !!x);
    // (by the gap between their edges, so a wide species beside a narrow one isn't counted further off)
    const gap = (p: Item, x: Item) => Math.hypot(Math.max(0, x.box.x1 - p.box.x2, p.box.x1 - x.box.x2), Math.max(0, x.box.y1 - p.box.y2, p.box.y1 - x.box.y2));
    const near = (p: Item, xs: Item[]) => Math.min(...xs.map((x) => gap(p, x)));
    const ours = (ref: string) => { const p = find(ref); return !p || !dropped.length || near(p, kept) < near(p, dropped); };
    const plus = more.length || after.length ? added(now.plusses ?? []).filter(ours) : [];
    return dedupRoles({
      ...out,
      reactants: [...out.reactants, ...more], products: [...out.products, ...after],
      above: [...out.above, ...up], below: [...out.below, ...down],
      ...(plus.length ? { plusses: [...(out.plusses ?? []), ...plus] } : {}),
    }, find);
  }
  const known = new Set([...out.reactants, ...out.products, ...out.above, ...out.below, ...(out.plusses ?? []), ...(out.inside ?? [])]);
  const added = (refs: string[]) => refs.filter((ref) => ref[0] === 'c' && !known.has(ref));
  const above = added(now.above), below = added(now.below);
  return dedupRoles(above.length || below.length ? { ...out, above: [...out.above, ...above], below: [...out.below, ...below] } : out, find);
}

/**
 * The starting materials and products the drawing's other reaction steps read as theirs now (their
 * stored roles less what has moved out of line, or worked out from where things are), as items where found.
 */
function otherStepsSpecies(doc: Doc, id: number, items: Item[], bond: number, find: (ref: string) => Item | undefined): Set<Item | string> {
  // (each arrow's species worked out once for these items, so a drawing's steps read each other in
  // linear time, not once per arrow per arrow)
  // (kept while the drawing's arrows are the same objects: an edited arrow is a new one)
  const arrows = [...doc.arrows.values()];
  let per = speciesCache.get(items);
  if (!per || per.doc !== doc || per.arrows.length !== arrows.length || per.arrows.some((a, i) => a !== arrows[i])) {
    per = { doc, arrows, by: new Map() };
    for (const a of arrows) {
      if (!isStepArrow(doc, a)) continue;
      const st = rolesOf(a, items, bond);
      // (an arrow not yet a step, one with nothing at one end, claims nothing)
      if (!isStep(st)) continue;
      per.by.set(a.id, [...st.reactants, ...st.products].map((ref) => find(ref) ?? ref));
    }
    speciesCache.set(items, per);
  }
  const out = new Set<Item | string>();
  for (const [a, refs] of per.by) if (a !== id) for (const x of refs) out.add(x);
  return out;
}
const speciesCache = new WeakMap<Item[], { doc: Doc; arrows: Arrow[]; by: Map<number, (Item | string)[]> }>();

/**
 * Is a thing stacked over (side 1) or under (-1) an arrow's shaft: centred within its length (a
 * little past either end), on that side or across the line, and its near edge no further out
 * than a tall stack of conditions reaches (four bond lengths, or the least Results distance)?
 */
function overShaft(r: Arrow, it: Item, side: 1 | -1, bond: number): boolean {
  const f = arrowFrame(r);
  if (f.length < 1) return true;
  const q = inFrame(f, it.box);
  const mid = (q.t1 + q.t2) / 2;
  if (mid < -0.1 * f.length || mid > 1.1 * f.length) return false;
  const near = side > 0 ? q.s1 : -q.s2, far = side > 0 ? q.s2 : -q.s1;
  if (far < 0) return false;
  return near <= Math.max(4 * bond, it.results ? SCHEME_LIMITS.resultsMin + bond : 0);
}

/** Does a thing lie across the line an arrow points along (within the lane either side of it)? */
function inLane(r: Arrow, it: Item, bond: number): boolean {
  const f = arrowFrame(r);
  if (f.length < 1) return true;
  const x = inFrame(f, it.box), lane = ROLE_LIMITS.lane * bond;
  return x.s1 <= lane && x.s2 >= -lane;
}

/**
 * Is a stored starting material (before) or product still in line with its arrow: on the right
 * side of it, across the line it points along, and no further off than the rest of its row
 * (the other starting materials or products, each with its + sign) leaves room for.
 */
function inCorridor(r: Arrow, it: Item, refs: string[], find: (ref: string) => Item | undefined, bond: number, before: boolean): boolean {
  const f = arrowFrame(r);
  if (f.length < 1) return true;
  const x = inFrame(f, it.box);
  const reach = ROLE_LIMITS.reach * bond;
  if (!inLane(r, it, bond)) return false;
  const mid = (x.t1 + x.t2) / 2;
  if (before ? mid >= 0 : mid <= f.length) return false;
  let room = reach;
  for (const ref of refs) {
    const o = find(ref);
    if (!o || o === it) continue;
    const y = inFrame(f, o.box);
    room += y.t2 - y.t1 + reach;
  }
  const gap = before ? -x.t2 : x.t1 - f.length;
  return gap <= room;
}

/**
 * Is an arrow part of a chart or diagram drawn in a frame (an energy diagram's or torsional energy
 * chart's axes, an MO diagram's energy axis and spin arrows, a TLC plate's, a Newman projection's,
 * a SmartArt diagram's)? Such an arrow is never a reaction step or a resonance arrow.
 */
export function chartArrow(doc: Doc, arrowId: number): boolean {
  // (found once for each state of the drawing, Doc.chartArrowIds: a scheme asks for every arrow,
  // and a scan of every shape for each would grow as their product; coordinators #797, from #606)
  return doc.chartArrowIds().has(arrowId);
}

/** A reaction arrow (isReactionArrow) that is not part of a chart drawn in a frame (chartArrow): one that can be a reaction step. */
export function isStepArrow(doc: Doc, r: Arrow): boolean {
  return isStepArrowAmong(r, doc.chartArrowIds());
}

/** isStepArrow with the chart arrows given: an arrow as it was, with the charts' arrows as they were (a file's, as read). */
export function isStepArrowAmong(r: Arrow, chartArrowIds: ReadonlySet<number>): boolean {
  return isReactionArrow(r) && !chartArrowIds.has(r.id);
}

/**
 * Every reaction arrow in the drawing, with its roles (a row's first arrow continuing from the row above).
 * `o.keepHidden`: hidden arrows too, for a file written or copied (schemeItems).
 */
export function reactionSteps(doc: Doc, items: Item[], o: { keepHidden?: boolean } = {}): { arrow: Arrow; roles: StepRoles }[] {
  const all: { arrow: Arrow; roles: StepRoles }[] = [];
  const held = o.keepHidden ? new Set<number>() : figureHeld(doc).hidden.arrows;
  // (not an arrow hidden in the Selection Pane, which isn't drawn, unless for a file)
  for (const r of doc.arrows.values()) if (isStepArrow(doc, r) && (o.keepHidden || !isHidden(r)) && !held.has(r.id)) all.push({ arrow: r, roles: rolesOf(r, items, doc.style.bondLength, doc) });
  linkRows(all, items, doc.style.bondLength);
  return all.filter(({ arrow, roles }) => isStep(roles) || arrow.step);
}

/**
 * A scheme wrapped onto more rows: an arrow that starts a row (products, but nothing before it)
 * goes on from the last product of the row above, as a chemist reads it, but only when that
 * product ends the row directly above (the next row up, not far off, its arrows above the top of
 * this row) and lies to the right of where the arrow starts. Never a step set by hand. Changes
 * the roles given (copies, never an arrow's stored ones).
 */
export function linkRows(steps: { arrow: Arrow; roles: StepRoles }[], items: Item[], bond = 30): void {
  // (a stored role can name a structure by any of its atoms, not only the one its ref has)
  const find = itemFinder(items);
  const boxOf = (ref: string) => find(ref)?.box;
  const startsOf = new Set(steps.flatMap(({ roles }) => roles.reactants.map((ref) => find(ref) ?? ref)));
  const y = (r: Arrow) => (r.tail.y + r.head.y) / 2;
  const across = (r: Arrow) => Math.abs(r.head.x - r.tail.x) > 2 * Math.abs(r.head.y - r.tail.y);
  for (const st of steps) {
    const { arrow, roles } = st;
    // (roles set by hand are kept as set: a starting material taken out stays out)
    if (roles.manual || roles.reactants.length || !roles.products.length || !across(arrow)) continue;
    // (the row above lies wholly above this row: its arrows over the top of this arrow's products)
    const top = Math.min(...roles.products.map((ref) => boxOf(ref)?.y1 ?? Infinity), Math.min(arrow.tail.y, arrow.head.y));
    const mine = new Set(roles.products.map((ref) => find(ref) ?? ref));
    // the row above: the nearest arrows higher up, and the rightmost product there that leads nowhere
    let best: { ref: string; dy: number; x: number; h: number } | null = null;
    for (const o of steps) {
      if (o === st || !across(o.arrow) || !o.roles.products.length) continue;
      const dy = y(arrow) - y(o.arrow);
      if (dy <= 0 || y(o.arrow) >= top) continue;
      for (const ref of o.roles.products) {
        const it = find(ref), b = it?.box;
        if (!it || !b || startsOf.has(it) || mine.has(it)) continue;
        if (!best || dy < best.dy - 1 || (Math.abs(dy - best.dy) <= 1 && b.x2 > best.x)) best = { ref, dy, x: b.x2, h: b.y2 - b.y1 };
      }
    }
    if (!best) continue;
    // directly above (a row's height or so), and ending to the right of where this arrow starts
    if (best.dy > Math.max(6 * bond, 2.5 * best.h + 3 * bond)) continue;
    if (best.x <= Math.min(arrow.tail.x, arrow.head.x)) continue;
    st.roles = { ...roles, reactants: [best.ref] };
    startsOf.add(find(best.ref) ?? best.ref);
  }
}

/**
 * What a plain straight arrow (resonance, retrosynthetic) joins: the structures in line before
 * its tail and after its head, found the way a reaction arrow's starting materials and products are.
 */
export function neighborsOf(r: Arrow, items: Item[], bond: number): { before: string[]; after: string[] } {
  const roles = interpretArrow(r, items, bond);
  return { before: roles.reactants, after: roles.products };
}

/**
 * Text sizes from Arial's published widths: a measure that needs no screen (tests, files).
 * Placeholder text takes its sizes from `styles` when given (a slide being read, whose drawing has
 * no text styles yet), else from the drawing's own.
 */
export function plainMeasure(doc: Doc, styles?: Doc['textStyles']): Measure {
  return {
    atomBoxes(a: Atom): Rect[] {
      const spec = a.attach || a.multi ? null : labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(a.id), doc.degree(a.id), !a.hideCharge, !!a.showCarbon);
      if (!spec) return [];
      // (R numbers, marks, a centred or stacked label as the renderer lays it out: outside review)
      Object.assign(spec, labelLook(a));
      const k = a.s ?? 1;
      const lay = layoutLabel(spec, labelBonds(doc, a), doc.style.labelSize * k, (t, s) => arialWidth(t, s), a.just);
      const m = doc.style.marginWidth * k;
      return lay.boxes.map((b) => ({ x1: a.x + b.x1 - m, y1: a.y + b.y1 - m, x2: a.x + b.x2 + m, y2: a.y + b.y2 + m }));
    },
    captionBox(c: Caption): Rect {
      const base = c.ph ? (styles !== undefined ? styles : doc.textStyles)?.[c.ph] : undefined;
      const b = layoutText(base ? { ...c, runs: applyBase(c.runs, base) } : c, base?.size ?? doc.style.captionSize, (t, s, _f, style) => arialWidth(t, s, style.includes('bold'))).box;
      const r = { x1: c.x + b.x1, y1: c.y + b.y1, x2: c.x + b.x2, y2: c.y + b.y2 };
      return c.rot ? boxOf(turnedCorners(r, c, c.rot)) : r;
    },
  };
}

/** Box round an arrow (for laying schemes out). */
export const arrowRect = (r: Arrow): Rect => arrowBox(r);
