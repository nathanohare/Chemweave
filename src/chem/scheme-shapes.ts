// The brackets and boxes drawn round one structure of a scheme (a polymer's or a complex ion's
// brackets, a box or an oval round a compound). They are no item of the scheme of their own, so
// Clean Up Reaction, Arrange Scheme and an arrow fitted to its text carry them with the structure.

import { DATA_FRAME_KINDS, isDataFrame, type Doc, type Shape } from '../model';
import type { Vec } from '../geom';
import { distToSegment, inPolygon, rectContains, sub, turnAbout, turnedCorners } from '../geom';
import { isHidden } from '../live/visible';
import { arrowMid, boxOf, shapeMid, shapeTurn, turnsIn } from '../objects';
import { inkLine, isHighlighterInk } from '../design/ink';
import { bracketRegions } from './polymer';
import { itemFinder, moveItemShape, reactionSteps, ROLE_LIMITS, ROLES, STACK_BONDS, schemeItems, type Item } from './reaction';
import type { Measure } from '../editor/arrange';
import { arrowTextRefs, labelsOf } from './scheme-layout';
import { captionSpecies } from './species';
import { figureHeld } from '../editor/frames';
import { plainText } from '../richtext';

/** A closed shape drawn round things: a box, an oval or a design shape, not a picture, a table, a line, a ring's fill, an orbital or a frame. */
const outlines = (s: Shape): boolean => (s.kind === 'rect' || s.kind === 'oval' || s.kind === 'geo') && !s.frame && !s.holder && !s.pin && !s.orb && !isDataFrame(s);

/** A long stroke by some hundreds of its points, its ends among them: enough to tell what it goes round, however many structures it is asked for. */
const thinned = (pts: readonly Vec[]): readonly Vec[] => {
  const n = Math.ceil(pts.length / 500);
  return n > 1 ? pts.filter((_, i) => i % n === 0 || i === pts.length - 1) : pts;
};

/** Does a stroke go round `p`: seven tenths of the way at least, so a circle left open or drawn past its start or twice does, and an underline, a check mark or an L does not? */
const goesRound = (pts: readonly Vec[], p: Vec): boolean => {
  let turned = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = sub(pts[i - 1], p), b = sub(pts[i], p);
    turned += Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
  }
  return Math.abs(turned) >= 1.4 * Math.PI;
};

/** Is `p` under a highlighter's line? */
const marked = (pts: readonly Vec[], half: number, p: Vec): boolean => pts.some((q, i) => distToSegment(p, pts[Math.max(0, i - 1)], q) <= half);

/** How far past a structure, in bond lengths and in parts of its longer side, a shape drawn round it reaches at most: a larger one is a panel behind the scheme. */
const REACH_BONDS = 3, REACH_PART = 0.25;
/** How far past an arrow, in bond lengths, the padding of a box round a structure over or under it can reach. */
const GRAZE_BONDS = 0.75;

/**
 * The shapes drawn round each structure of `items`, by the structure's ref: those with atoms of that
 * structure inside and of no other, not much larger than it, and with no + sign, picture, arrow or
 * text read as a chemical inside (a box round a whole step and a panel behind it stay). A labeled
 * repeat group's brackets are not listed: they go with its atoms, which they count (move-structure.ts). A locked shape
 * stays where it is, and so does a hidden one or one grouped with things that stay.
 */
export function shapesRound(doc: Doc, items: readonly Item[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  // (what a chart, a diagram or a Newman projection drew is drawn again from its own settings)
  const drawn = new Set<number>();
  for (const s of doc.shapes.values()) if (s.frame && !s.smart && DATA_FRAME_KINDS.some((k) => s[k] !== undefined)) for (const id of s.frame.shapes) drawn.add(id);
  const own = new Set(items.map((it) => it.shape));
  const regions: { shapes: Shape[]; poly: Vec[]; has?: (p: Vec) => boolean }[] = bracketRegions(doc);
  for (const s of doc.shapes.values()) if (outlines(s) && !own.has(s.id)) {
    // (a pen or highlighter stroke holds what its line goes round, and a highlighter's what it is drawn over, not all of its box)
    const ink = inkLine(s), mid = shapeMid(s), turn = shapeTurn(s);
    if (!ink) { regions.push({ shapes: [s], poly: turnedCorners(s, mid, turn) }); continue; }
    const pts = thinned(ink.pts).map((q) => turnAbout(q, mid, turn)), half = isHighlighterInk(s) ? ink.width / 2 : 0;
    regions.push({ shapes: [s], poly: turnedCorners(s, mid, turn), has: (p) => goesRound(pts, p) || (half > 0 && marked(pts, half, p)) });
  }
  if (!regions.length) return out;
  const ownerOf = new Map<number, Item>();
  for (const it of items) for (const id of it.atoms) ownerOf.set(id, it);
  const others: Vec[] = [], arrows: { mid: Vec; ends: Vec[] }[] = [];
  // (an arrow by its middle: one whose end only reaches into the box, set close to the structure, is not what the box is round)
  for (const r of doc.arrows.values()) if (!r.pin?.tail && !r.pin?.head) arrows.push({ mid: arrowMid(r, turnsIn(doc.shapes)), ends: [r.tail, r.head] });
  const middle = (it: Item): Vec => ({ x: (it.box.x1 + it.box.x2) / 2, y: (it.box.y1 + it.box.y2) / 2 });
  for (const it of items) if (it.plus || it.shape !== undefined) others.push(middle(it));
  const texts = items.filter((it) => !it.plus && it.caption !== undefined);
  const chemical = (it: Item): boolean => { const c = doc.captions.get(it.caption!); return !!c && !c.attach && !!captionSpecies(doc, c); };
  const goes = new Map<number, Item>(), pairOf = new Map<number, Shape[]>(), counted = new Set<number>();
  for (const g of regions) {
    if (g.shapes.some((s) => drawn.has(s.id))) continue;
    const labeled = g.shapes.some((s) => s.repeat);
    if (!labeled && g.shapes.some(isHidden)) continue;
    const box = boxOf(g.poly), has = g.has ?? ((p: Vec) => inPolygon(p, g.poly));
    let owner: Item | undefined, alone = true;
    for (const a of doc.atoms.values()) {
      if (!rectContains(box, a) || !has(a)) continue;
      const it = ownerOf.get(a.id);
      if (it === undefined || (owner !== undefined && owner !== it)) { alone = false; break; }
      owner = it;
    }
    if (!alone || owner === undefined) continue;
    if (!labeled) {
      const b = owner.box, reach = REACH_BONDS * doc.style.bondLength + REACH_PART * Math.max(b.x2 - b.x1, b.y2 - b.y1);
      if (box.x1 < b.x1 - reach || box.y1 < b.y1 - reach || box.x2 > b.x2 + reach || box.y2 > b.y2 + reach) continue;
      // (an arrow the structure lies over or under, which only the padding of its box reaches over: the box is still the structure's)
      const grazes = ({ mid, ends }: { mid: Vec; ends: Vec[] }): boolean => !ends.every(has) && !rectContains(b, mid)
        && [[mid.y >= b.y2, box.y2 - mid.y], [mid.y <= b.y1, mid.y - box.y1], [mid.x >= b.x2, box.x2 - mid.x], [mid.x <= b.x1, mid.x - box.x1]].some(([past, deep]) => past && Number(deep) < GRAZE_BONDS * doc.style.bondLength);
      if (arrows.some((r) => has(r.mid) && !grazes(r)) || others.some(has) || texts.some((it) => has(middle(it)) && chemical(it))) continue;
    }
    if (labeled) for (const s of g.shapes) counted.add(s.id);
    // (a pair of brackets with one that is locked stays whole)
    if (!labeled && g.shapes.some((s) => s.locked)) continue;
    for (const s of g.shapes) if (!s.locked && !goes.has(s.id)) { goes.set(s.id, owner); pairOf.set(s.id, g.shapes); }
  }
  // (a group is not pulled apart: a shape of one goes only when the structures, text, shapes and arrows in it all go together)
  const stays = new Set<number>();
  for (const s of doc.shapes.values()) if (s.grp !== undefined && !goes.has(s.id)) stays.add(s.grp);
  for (const r of doc.arrows.values()) if (r.grp !== undefined) stays.add(r.grp);
  const groupOf = new Map<number, Item>();
  const member = (grp: number | undefined, it: Item | undefined) => {
    if (grp === undefined) return;
    const had = groupOf.get(grp);
    if (!it || (had && had !== it)) stays.add(grp); else groupOf.set(grp, it);
  };
  for (const a of doc.atoms.values()) member(a.grp, ownerOf.get(a.id));
  // (text tied to a structure goes with it; other text may stay)
  for (const c of doc.captions.values()) member(c.grp, c.attach && ownerOf.get(c.attach.atoms.find((id) => doc.atoms.has(id)) ?? -1));
  for (const [id, it] of goes) member(doc.shapes.get(id)!.grp, it);
  for (const [id, it] of goes) {
    const s = doc.shapes.get(id)!;
    // (either half of a pair in such a group keeps both)
    if (counted.has(id) || [s, ...pairOf.get(id)!].some((x) => x.grp !== undefined && stays.has(x.grp))) continue;
    const list = out.get(it.ref);
    if (list) list.push(id); else out.set(it.ref, [id]);
  }
  return out;
}

const middleOf = (b: Item['box']): Vec => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });
/** The boxes, ovals and the like, with their corners, that can be round one of `its`: their rectangle holds the middle of one. */
const aroundAny = (doc: Doc, its: readonly Item[]): { s: Shape; poly: Vec[]; box: Item['box'] }[] => {
  const mids = its.map((it) => middleOf(it.box)), out: { s: Shape; poly: Vec[]; box: Item['box'] }[] = [];
  if (mids.length) for (const s of doc.shapes.values()) if (outlines(s)) {
    const poly = turnedCorners(s, shapeMid(s), shapeTurn(s)), box = boxOf(poly);
    if (mids.some((p) => rectContains(box, p))) out.push({ s, poly, box });
  }
  return out;
};
/** Whether something can be drawn round one of `its`. */
export const maybeBoxed = (doc: Doc, its: readonly Item[]): boolean => aroundAny(doc, its).length > 0;

/** A box round what a step has over or under its arrow: the refs of what it holds, and the texts (its name, a + between two reagents) and lines that go with it. */
export interface StepBox { id: number; holds: string[]; texts: number[]; lines: number[] }

/**
 * The boxes drawn round what a step's arrow has over or under it (`going`, of the drawing's `items`): round a typed reagent, one
 * of several pieces, or several with a short arrow of theirs (`arrows`), with nothing else inside, and not much larger than what
 * they hold: each with the refs of what it holds, and the texts grouped with it (a name), or a + or a note in it, that are no part of the scheme (`own`, by ref),
 * which go with it, as a line drawn inside it does. Not a locked or hidden one, nor one grouped with something that stays.
 */
export function boxesRoundStep(doc: Doc, items: readonly Item[], going: readonly Item[], arrows: ReadonlySet<number>, own: ReadonlySet<string>): StepBox[] {
  const around = aroundAny(doc, going).filter(({ s }) => !s.locked && !isHidden(s));
  if (!around.length) return [];
  const refs = new Set(going.map((it) => it.ref)), atoms = new Set(going.flatMap((it) => it.atoms)), holders = new Set(items.map((it) => it.shape)), drawn = new Set<number>();
  for (const s of doc.shapes.values()) if (s.frame && !s.smart && DATA_FRAME_KINDS.some((k) => s[k] !== undefined)) for (const id of s.frame.shapes) drawn.add(id);
  const tied = (c: { attach?: { atoms: number[] } } | undefined): boolean => !!c?.attach?.atoms.some((id) => atoms.has(id));
  // (a name grouped with the box: no reagent, species or number of the scheme)
  const named = (id: number | undefined, grp: number | undefined): boolean => { const c = id === undefined ? undefined : doc.captions.get(id); return !!c && grp !== undefined && c.grp === grp && !c.attach && !own.has('c' + c.id); };
  // (a + between two reagents, which no step reads as its own)
  const joins = (it: Item, grp: number | undefined): boolean => { const c = it.plus && !own.has(it.ref) ? doc.captions.get(it.caption!) : undefined; return !!c && !c.attach && (c.grp === undefined || c.grp === grp); };
  // (a note typed in the box, no chemical and nothing any step reads)
  const note = (it: Item): boolean => { const c = it.plus || own.has(it.ref) ? undefined : doc.captions.get(it.caption!); return !!c && !c.attach && c.grp === undefined && !captionSpecies(doc, c); };
  const mids = items.map((it) => middleOf(it.box)), turns = turnsIn(doc.shapes);
  const out = new Map<number, string[]>(), within = new Map<number, number>(), plusIn = new Map<number, number[]>();
  for (const { s, poly, box } of around) {
    if (holders.has(s.id) || drawn.has(s.id)) continue;
    // (a pen's circle holds what its line goes round; an underline or a check mark is round nothing)
    const ink = inkLine(s), pts = ink && thinned(ink.pts).map((q) => turnAbout(q, shapeMid(s), shapeTurn(s)));
    const has = (p: Vec): boolean => rectContains(box, p) && (pts ? goesRound(pts, p) : inPolygon(p, poly));
    const inside = items.filter((_, i) => has(mids[i]));
    if (!inside.some((it) => refs.has(it.ref)) || inside.some((it) => !refs.has(it.ref) && !(it.caption !== undefined && (tied(doc.captions.get(it.caption)) || named(it.caption, s.grp) || joins(it, s.grp) || note(it))))) continue;
    const b = boxOf(inside.flatMap((it) => [{ x: it.box.x1, y: it.box.y1 }, { x: it.box.x2, y: it.box.y2 }])), reach = REACH_BONDS * doc.style.bondLength + REACH_PART * Math.max(b.x2 - b.x1, b.y2 - b.y1);
    if (box.x1 < b.x1 - reach || box.y1 < b.y1 - reach || box.x2 > b.x2 + reach || box.y2 > b.y2 + reach) continue;
    if ([...doc.atoms.values()].some((a) => !atoms.has(a.id) && has(a)) || [...doc.arrows.values()].some((r) => !arrows.has(r.id) && !r.pin?.tail && !r.pin?.head && has(arrowMid(r, turns)))) continue;
    out.set(s.id, inside.flatMap((it) => (refs.has(it.ref) ? [it.ref] : [])));
    plusIn.set(s.id, inside.flatMap((it) => (!refs.has(it.ref) && it.caption !== undefined && (joins(it, s.grp) || note(it)) ? [it.caption!] : [])));
    // (an underline or a mark drawn in it, not a divider that runs on past it)
    const over = doc.style.bondLength / 2, spans = (x: Shape): boolean => { const l = boxOf([{ x: x.x1, y: x.y1 }, { x: x.x2, y: x.y2 }]); return l.x1 >= box.x1 - over && l.y1 >= box.y1 - over && l.x2 <= box.x2 + over && l.y2 <= box.y2 + over; };
    for (const x of doc.shapes.values()) if (x.kind === 'line' && !within.has(x.id) && !x.frame && !x.pin && !x.locked && !isHidden(x) && spans(x) && (x.grp === undefined || x.grp === s.grp) && !drawn.has(x.id) && !holders.has(x.id) && has(shapeMid(x))) within.set(x.id, s.id);
  }
  // (a group is not pulled apart: all of it goes, or none)
  const stays = new Set<number>(), left = (grp: number | undefined, goes: boolean): void => { if (grp !== undefined && !goes) stays.add(grp); };
  if ([...out.keys()].some((id) => doc.shapes.get(id)!.grp !== undefined)) {
    for (const a of doc.atoms.values()) left(a.grp, atoms.has(a.id));
    for (const c of doc.captions.values()) left(c.grp, refs.has('c' + c.id) || tied(c) || named(c.id, c.grp));
    for (const r of doc.arrows.values()) left(r.grp, arrows.has(r.id));
    for (const s of doc.shapes.values()) left(s.grp, out.has(s.id) || within.has(s.id) || refs.has('s' + s.id));
  }
  const taken = new Set<number>();
  return [...out].flatMap(([id, holds]) => {
    const g = doc.shapes.get(id)!.grp, lines = [...within].flatMap(([x, of]) => (of === id ? [x] : [])), plus = plusIn.get(id)!;
    if (g === undefined) return [{ id, holds, texts: plus, lines }];
    if (stays.has(g)) return [];
    // (two boxes of a group: its names go with the first)
    const texts = taken.has(g) ? [] : [...doc.captions.values()].flatMap((c) => (named(c.id, g) ? [c.id] : []));
    taken.add(g);
    return [{ id, holds, texts: [...new Set([...texts, ...plus])], lines }];
  });
}

/**
 * Move a step's box (boxesRoundStep) as what it holds went: those of `items`, with their boxes as they were, each by `went`, its texts and lines by the
 * same on the whole, but nothing this change (`before`) moved already. When they went apart (side by side before, one over the other now) a box
 * that isn't turned goes round them as they are now, as far from them as it was; so it does round one typed again (`size`: how large that is now), if it was round all of it. Whether anything went.
 */
export function carryStepBox(doc: Doc, { id, holds, texts, lines }: StepBox, items: readonly Item[], went: (ref: string) => Vec | undefined, together: Set<number>, before?: { has(key: string): boolean }, size?: (ref: string) => Vec | undefined): boolean {
  const its = items.filter((it) => holds.includes(it.ref)), by = its.map((it) => went(it.ref) ?? { x: 0, y: 0 });
  // (how much wider and higher each is on either side of its middle)
  const more = its.map((it) => { const to = size?.(it.ref); return to ? { x: (to.x - it.box.x2 + it.box.x1) / 2, y: (to.y - it.box.y2 + it.box.y1) / 2 } : { x: 0, y: 0 }; }), grew = more.some((v) => Math.hypot(v.x, v.y) > 0.01);
  if (!by.length || (!grew && by.every((v) => Math.hypot(v.x, v.y) < 1e-9))) return false;
  const d = { x: by.reduce((t, v) => t + v.x, 0) / by.length, y: by.reduce((t, v) => t + v.y, 0) / by.length };
  const s = doc.shapes.get(id);
  if (s && !before?.has('s' + id)) {
    // (with its texts, a number the layout moved with its structure among them)
    const all = [...its.map((it, i) => ({ box: it.box, v: by[i], more: more[i] })), ...items.flatMap((it) => (texts.includes(it.caption ?? -1) ? [{ box: it.box, v: before?.has(it.ref) ? went(it.ref) ?? d : d, more: { x: 0, y: 0 } }] : []))];
    const ends = (shift: boolean): Item['box'] => boxOf(all.flatMap(({ box: b, v: to, more: g }) => { const v = shift ? to : { x: 0, y: 0 }, w = shift ? g : { x: 0, y: 0 }; return [{ x: b.x1 + v.x - w.x, y: b.y1 + v.y - w.y }, { x: b.x2 + v.x + w.x, y: b.y2 + v.y + w.y }]; }));
    const was = ends(false), now = ends(true), b = boxOf([{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]);
    const to = { x1: now.x1 + b.x1 - was.x1, y1: now.y1 + b.y1 - was.y1, x2: now.x2 + b.x2 - was.x2, y2: now.y2 + b.y2 - was.y2 };
    // (a mark over part of a text has no size to keep)
    const round = b.x1 < was.x1 + 0.5 && b.y1 < was.y1 + 0.5 && b.x2 > was.x2 - 0.5 && b.y2 > was.y2 - 0.5;
    if (((grew && round) || by.some((v) => Math.hypot(v.x - d.x, v.y - d.y) > 0.01)) && !shapeTurn(s) && !s.pin && b.x2 > b.x1 && b.y2 > b.y1 && to.x2 - to.x1 > 1 && to.y2 - to.y1 > 1) {
      const at = (p: Vec): Vec => ({ x: to.x1 + ((p.x - b.x1) * (to.x2 - to.x1)) / (b.x2 - b.x1), y: to.y1 + ((p.y - b.y1) * (to.y2 - to.y1)) / (b.y2 - b.y1) });
      const p = at({ x: s.x1, y: s.y1 }), q = at({ x: s.x2, y: s.y2 });
      doc.updateShape(id, { x1: p.x, y1: p.y, x2: q.x, y2: q.y, ...(s.poly ? { poly: s.poly.map(at) } : {}) });
    } else moveItemShape(doc, id, d, together);
  }
  for (const x of lines) if (!before?.has('s' + x)) moveItemShape(doc, x, d, together);
  for (const t of texts) { const c = doc.captions.get(t); if (c && !before?.has('c' + t)) doc.updateCaption(t, { x: c.x + d.x, y: c.y + d.y }); }
  return true;
}

/** The boxes round the reagents of every step of the drawing that go with no structure (`round`, from shapesRound), and round the texts of `lone`, an arrow that may have no structures at its ends and so be no step. */
export function allStepBoxes(doc: Doc, items: Item[], round: ReadonlyMap<string, readonly number[]>, lone?: { arrow: number; refs: readonly string[] }): StepBox[] {
  if (!maybeBoxed(doc, items.filter((it) => !it.plus))) return [];
  const steps = reactionSteps(doc, items), find = itemFinder(items), seen = new Set([...round.values()].flat());
  const own = new Set([...steps.flatMap(({ roles }) => [...ROLES.flatMap((k) => roles[k]), ...(roles.plusses ?? [])]), ...(lone?.refs ?? [])]);
  const held = steps.map(({ arrow, roles }) => ({ arrow: arrow.id, refs: [...roles.above, ...roles.below, ...(roles.inside ?? [])] }));
  if (lone && !held.some((x) => x.arrow === lone.arrow)) held.push({ arrow: lone.arrow, refs: [...lone.refs] });
  return held.flatMap(({ arrow, refs }) => {
    const going = refs.flatMap((ref) => find(ref) ?? []);
    return boxesRoundStep(doc, items, going, new Set([arrow, ...[...doc.arrows.values()].filter((x) => x.reagentFor === arrow).map((x) => x.id)]), own);
  }).filter(({ id }) => !seen.has(id) && !!seen.add(id)); // (one that two arrows share goes once)
}

/**
 * allStepBoxes, found before a layout moves anything; the function given back moves each as what it holds went (`shifts`, by the ref
 * of any part of it), but none that holds something that stays whatever the layout says (`held`). Call both inside an edit.
 */
export function stepBoxMover(doc: Doc, items: Item[], round: ReadonlyMap<string, readonly number[]>): BoxMover {
  return boxMover(doc, items, allStepBoxes(doc, items, round));
}

/** What stepBoxMover gives back; `size`: how large something typed again is now, by its ref. */
type BoxMover = (shifts: ReadonlyMap<string, Vec>, held?: (it: Item) => boolean, size?: (ref: string) => Vec | undefined) => void;
/** stepBoxMover for `boxes`, found already. */
export function boxMover(doc: Doc, items: Item[], boxes: readonly StepBox[]): BoxMover {
  const find = itemFinder(items);
  return (shifts, held, size) => {
    if (!boxes.length) return;
    // (by the item's own ref too: a shift can name a structure by any of its atoms)
    const went = new Map(shifts);
    for (const [ref, d] of shifts) { const it = find(ref); if (it) went.set(it.ref, d); }
    // (a name or a number the layout moved itself is not moved again)
    const done = new Set<string>(), before = { has: (key: string) => { const d = went.get(key); return done.has(key) || (!!d && Math.hypot(d.x, d.y) > 1e-9); } };
    for (const b of boxes) {
      const its = b.holds.flatMap((ref) => find(ref) ?? []);
      if (held && its.some(held)) continue;
      // (a note in two boxes, one round the other, goes once)
      if (carryStepBox(doc, b, items, (ref) => went.get(ref), new Set(its.flatMap((it) => it.atoms)), before, size)) for (const t of b.texts) done.add('c' + t);
    }
  };
}

/** Add to `reach` (from reachRound) how far the box round a step's reagents (allStepBoxes) reaches past them: the room to leave for it. */
export function reachBoxes(doc: Doc, items: Item[], boxes: readonly StepBox[], reach: Map<string, { l: number; t: number; r: number; b: number }>): void {
  const find = itemFinder(items), room = (v: number): number => Math.max(0, v);
  for (const { id, holds } of boxes) {
    const its = holds.flatMap((ref) => find(ref) ?? []), s = doc.shapes.get(id)!, b = boxOf(turnedCorners(s, shapeMid(s), shapeTurn(s)));
    const u = boxOf(its.flatMap(({ box }) => [{ x: box.x1, y: box.y1 }, { x: box.x2, y: box.y2 }]));
    for (const { ref } of its) {
      const had = reach.get(ref);
      reach.set(ref, { l: Math.max(had?.l ?? 0, room(u.x1 - b.x1)), t: Math.max(had?.t ?? 0, room(u.y1 - b.y1)), r: Math.max(had?.r ?? 0, room(b.x2 - u.x2)), b: Math.max(had?.b ?? 0, room(b.y2 - u.y2)) });
    }
  }
}

/** The things a step has on one side of its arrow (`its`), those written on one line with a + between them (`plusses`, that no step reads as its own) together with it, so they are stacked as one. */
export function joinedByPlus(its: readonly Item[], plusses: readonly Item[], bond: number): Item[][] {
  let out = its.map((it) => [it]);
  if (its.length < 2) return out;
  for (const p of plusses) {
    const m = middleOf(p.box), level = its.filter((it) => m.y > it.box.y1 && m.y < it.box.y2);
    const beside = (gap: (it: Item) => number): Item | undefined => level.filter((it) => gap(it) > -bond / 4 && gap(it) < 1.5 * bond).sort((a, b) => gap(a) - gap(b))[0];
    const l = beside((it) => p.box.x1 - it.box.x2), r = beside((it) => it.box.x1 - p.box.x2);
    const a = l && out.find((g) => g.includes(l)), b = r && out.find((g) => g.includes(r));
    if (a && b && a !== b) out = out.flatMap((g) => (g === a ? [[...a, p, ...b]] : g === b ? [] : [g]));
  }
  return out;
}

/** Move the shapes drawn round structure `it` (shapesRound, worked out before anything moved) by `d` with it; its repeat brackets go by structureMover. Call inside an edit. */
export function moveShapesRound(doc: Doc, round: ReadonlyMap<string, readonly number[]>, it: Item, d: Vec): void {
  const ids = round.get(it.ref);
  if (!it.atoms.length || !ids) return;
  const mine = new Set(it.atoms);
  for (const id of ids) moveItemShape(doc, id, d, mine);
}

/**
 * How far the boxes and brackets drawn round each structure (`round`, from shapesRound), with the text beside them
 * (`beside`, from textBeside), reach past the structure's own box, by its ref: the room to leave for them, but no more than
 * lets the arrow still be read as the structure's (mostRoom, mostStackRoom).
 */
export function reachRound(doc: Doc, m: Measure, items: readonly Item[], round: ReadonlyMap<string, readonly number[]>, beside: ReadonlyMap<string, readonly number[]>): Map<string, { l: number; t: number; r: number; b: number }> {
  const out = new Map<string, { l: number; t: number; r: number; b: number }>();
  const room = (v: number): number => Math.max(0, v);
  for (const it of items) {
    const ids = round.get(it.ref);
    if (!ids?.length) continue;
    const pts = ids.flatMap((id) => { const s = doc.shapes.get(id)!; return turnedCorners(s, shapeMid(s), shapeTurn(s)); });
    for (const id of beside.get(it.ref) ?? []) { const c = m.captionBox(doc.captions.get(id)!); pts.push({ x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 }); }
    const b = boxOf(pts);
    out.set(it.ref, { l: room(it.box.x1 - b.x1), t: room(it.box.y1 - b.y1), r: room(b.x2 - it.box.x2), b: room(b.y2 - it.box.y2) });
  }
  return out;
}

/** The most room to leave past a structure for a box round it, so an arrow that is put `gap` past the room is still read as the structure's (ROLE_LIMITS.reach). */
export const mostRoom = (bond: number, gap: number): number => Math.max(0, (ROLE_LIMITS.reach - 0.1) * bond - gap);
/** ... and between an arrow and a structure over or under it, `gap` from the room, which has to stay near enough to be the arrow's (STACK_BONDS). */
export const mostStackRoom = (bond: number, gap: number): number => Math.max(0, (STACK_BONDS - 0.1) * bond - gap);

/** A box with the room `reach` round it (reachRound). */
export const outerBox = (b: Item['box'], reach?: { l: number; t: number; r: number; b: number }): Item['box'] => (reach ? { x1: b.x1 - reach.l, y1: b.y1 - reach.t, x2: b.x2 + reach.r, y2: b.y2 + reach.b } : b);

/** Text at a corner that is the bracket's own sign, a ‡ or a charge, and no number or name of the structure next to it. */
const SIGN = /^(?:[‡†*]{1,2}|\d?[+\-−–⁺⁻]|\+{2,4}|[-−–]{2,4}|[+\-−–]\d|[⁰¹²³⁴⁵⁶⁷⁸⁹]?[⁺⁻])$/;

/** How far apart two boxes are, 0 where they meet. */
const apart = (a: Item['box'], b: Item['box']): number => Math.hypot(Math.max(0, a.x1 - b.x2, b.x1 - a.x2), Math.max(0, a.y1 - b.y2, b.y1 - a.y2));

/** How far from a bracket's or box's side, in bond lengths, text still belongs to it. */
const BESIDE_BONDS = 0.75;

/**
 * The text written beside the brackets or box round each structure (`round`, from shapesRound), by the structure's
 * ref: a ‡ or a charge at a corner, or a short name at a side, over or under it, which goes where its bracket goes, and a name written inside the box. Not text a step reads as its
 * own (a reagent, a species, a + sign between two) or an arrow with a structure at one end only has over or under
 * it, a number under another structure (labelsOf), text tied to a structure, grouped text, text of a diagram, a
 * locked figure or a frame the structure isn't in, text nearer another structure, or text taller than the box.
 */
export function textBeside(doc: Doc, items: readonly Item[], round: ReadonlyMap<string, readonly number[]>): Map<string, number[]> {
  const out = new Map<string, number[]>();
  if (!round.size) return out;
  const held = new Set(figureHeld(doc).locked.captions);
  for (const s of doc.shapes.values()) if (s.frame && isDataFrame(s) && !s.smart) for (const id of s.frame.captions) held.add(id);
  const texts = items.filter((it) => { const c = it.caption === undefined ? undefined : doc.captions.get(it.caption); return !!c && !c.attach && c.grp === undefined && !it.results && !held.has(c.id); });
  if (!texts.length) return out;
  const read = new Set(reactionSteps(doc, [...items]).flatMap(({ roles }) => [...ROLES.flatMap((k) => roles[k]), ...(roles.plusses ?? [])]));
  for (const ref of arrowTextRefs([...items], doc, doc.style.bondLength)) read.add(ref);
  const labeled = new Map<string, string>(), frames: Set<number>[] = [], framed = new Map<number, number[]>();
  for (const [st, ls] of labelsOf([...items], new Set(), doc, doc.style.bondLength)) for (const l of ls) labeled.set(l.ref, st.ref);
  for (const s of doc.shapes.values()) if (s.frame && !s.smart && !isDataFrame(s)) {
    for (const id of s.frame.captions) { const l = framed.get(id); if (l) l.push(frames.length); else framed.set(id, [frames.length]); }
    frames.push(new Set(s.frame.atoms));
  }
  const atomsAt = new Map(items.map((it) => [it.ref, it.atoms]));
  const sign = (it: Item): boolean => SIGN.test(plainText(doc.captions.get(it.caption!)!.runs).trim());
  /** Whether text `it`, `gap` from the box of the structure `ref`, is another structure's number or nearer to it, or in a frame `ref` isn't in. A ‡ or a charge is the box's own. */
  const elsewhere = (it: Item, ref: string, gap: number): boolean => {
    const st = labeled.get(it.ref);
    return (!sign(it) && ((st !== undefined && st !== ref) || items.some((o) => o.atoms.length > 0 && o.ref !== ref && apart(it.box, o.box) < Math.abs(gap)))) || !!framed.get(it.caption!)?.some((k) => !atomsAt.get(ref)?.some((id) => frames[k].has(id)));
  };
  const near = BESIDE_BONDS * doc.style.bondLength;
  const boxes = [...round].map(([ref, ids]) => ({ ref, box: boxOf(ids.flatMap((id) => { const s = doc.shapes.get(id)!; return turnedCorners(s, shapeMid(s), shapeTurn(s)); })) }));
  for (const it of texts) {
    if (read.has(it.ref)) continue;
    const t = it.box;
    let best: string | undefined, least = near;
    for (const { ref, box: b } of boxes) {
      // (inside it: the box is round no other structure, and round no text read as a chemical)
      const mx = (t.x1 + t.x2) / 2, my = (t.y1 + t.y2) / 2;
      if (mx > b.x1 && mx < b.x2 && my > b.y1 && my < b.y2 && t.x1 > b.x1 - near && t.x2 < b.x2 + near && t.y1 > b.y1 - near && t.y2 < b.y2 + near && !elsewhere(it, ref, 0)) { least = 0; best = ref; continue; }
      if (t.y2 < b.y1 - near || t.y1 > b.y2 + near || t.y2 - t.y1 > b.y2 - b.y1) continue;
      // (from its side, right or left, or over or under the middle of it and not much wider, as a heading or a figure's caption is; text that starts well inside isn't beside it)
      const gap = Math.min(...[t.x1 - b.x2, b.x1 - t.x2, ...(mx > b.x1 && mx < b.x2 && !it.plus && t.x1 > b.x1 - near && t.x2 < b.x2 + near ? [t.y1 - b.y2, b.y1 - t.y2] : [])].filter((g) => g > -near / 2).map(Math.abs));
      if (gap <= least && !elsewhere(it, ref, gap)) { least = gap; best = ref; }
    }
    if (best !== undefined) { const list = out.get(best); if (list) list.push(it.caption!); else out.set(best, [it.caption!]); }
  }
  return out;
}

/** Move the text beside the brackets or box of structure `it` (textBeside) by `d` with it, but not text the change moves itself (`own`, by ref). Call inside an edit. */
export function moveTextBeside(doc: Doc, beside: ReadonlyMap<string, readonly number[]>, it: Item, d: Vec, own: (ref: string) => boolean): void {
  for (const id of beside.get(it.ref) ?? []) {
    const c = doc.captions.get(id);
    if (c && !own('c' + id)) doc.updateCaption(id, { x: c.x + d.x, y: c.y + d.y });
  }
}

/** Move the shapes drawn round the structures whose atoms all are in `atoms`, and the text in or beside them, by `d` (before the atoms move), but not `skip` and the text `captions`, which the caller moves itself. Call inside an edit. */
export function moveShapesRoundAll(doc: Doc, m: Measure, atoms: ReadonlySet<number>, d: Vec, captions: ReadonlySet<number>, skip?: ReadonlySet<number>): void {
  const items = schemeItems(doc, m), round = shapesRound(doc, items), beside = textBeside(doc, items, round);
  for (const it of items) {
    const ids = it.atoms.length && it.atoms.every((id) => atoms.has(id)) ? round.get(it.ref) : undefined;
    if (!ids?.length) continue;
    moveShapesRound(doc, new Map([[it.ref, ids.filter((id) => !skip?.has(id))]]), it, d);
    moveTextBeside(doc, beside, it, d, (ref) => captions.has(Number(ref.slice(1))));
  }
}
