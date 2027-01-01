// Arranging a whole scheme in one go, like SmartArt: the steps of the selected scheme (or the
// selected structures, joined by new arrows in reading order) are set out in a line, in rows,
// in a snake, down the page, round a catalytic cycle, or as a branching tree. Conditions stay
// with their arrows and compound numbers with their structures, so a scheme can be switched
// from one arrangement to another and back.

import { newArrowSizes } from '../style';
import type { Arrow, Doc, StepRoles } from '../model';
import type { Rect, Vec } from '../geom';
import { add, cross, dot, mul, sub, fromAngle, dist } from '../geom';
import type { Measure } from '../editor/arrange';
import { ROLE_LISTS } from './gone-atoms';
import { atomsShiftedBy, moveItemShape, arrowFrame, inFrame, interpretArrow, isStep, rolesOf, itemFinder, schemeItems, type Item, isShownStep, rowBelow } from './reaction';
import { arrowTextRefs, isLockedItem, labelsOf, lockedParts, spacing, fittedLength, prefsOf, withSchemePrefs, type SchemePrefs } from './scheme-layout';
import { allStepBoxes, joinedByPlus, moveShapesRound, moveTextBeside, mostRoom, mostStackRoom, outerBox, reachBoxes, reachRound, shapesRound, stepBoxMover, textBeside } from './scheme-shapes';
import { focalPoint } from './focal';
import { smallHead } from './mechanism';
import { figureHeld } from '../editor/frames';
import { arrowMid, arrowPoints, sweepThrough } from '../objects';
import { isHidden } from '../live/visible';
import { arcBetweenBoxes, crowdedLinks, layoutNet, readNet, type Net, type NetLink } from './cycle-net';
import { layoutTree, readTree, type Tree } from './scheme-tree';
import { structureMover } from './move-structure';
import { maxOf, minOf } from '../io/min-max';

/**
 * `fan`: a scheme that branches, its branches fanning out in columns (a Smart Scheme's Tree layout).
 * A line or a column takes a scheme that branches too: its branches run beside the main route.
 */
export type ArrangeKind = 'line' | 'rows' | 'snake' | 'down' | 'cycle' | 'tree' | 'fan';

export interface ArrangeOptions {
  kind: ArrangeKind;
  /** Rows and snake: arrows in each row. */
  perRow?: number;
  /** Cycle: go round anticlockwise (clockwise by default). */
  anticlockwise?: boolean;
  /** Cycle: conditions come in (above) and go out (below) on small curved arrows. */
  reagentArrows?: boolean;
  /** Cycle: the node holding this item (a reference such as 'c12') comes first, at `startAngle`. */
  start?: string;
  /** Cycle: where the first node goes round the circle, in radians (−π/2, the top, by default; y points down). */
  startAngle?: number;
  /** Branching: the arrows from one structure to several fan out from one point (a forked arrow). */
  forked?: boolean;
  /**
   * Cycle of several loops, just built: the pairs of step arrows (by id) that face each other where
   * two loops turn together. Left out, loops that turn together are told from where their arrows are.
   */
  meshes?: [number, number][];
  /**
   * A scheme that branches: the side of its parent route each of these branches goes on, by the
   * arrow (its id) that joins it: 1 below a route across the page (right of a route down it), −1
   * the other side, 0 wherever there is more room. Branches not named keep the side they are on.
   */
  sides?: [number, 1 | -1 | 0][];
  /** Line and Down take a scheme that branches (a Smart Scheme's do): its main route in the line, its branches beside it. */
  branches?: boolean;
  /** A scheme that branches: the way it runs as it is laid out now (across the page or down it), when that is known. Its main route is then the one drawn straight on. */
  flow?: Vec;
}

/**
 * What is selected: ids of atoms, captions, shapes and arrows (all empty: the whole drawing).
 * `unlocked`: locked pictures and locked figures' parts stay out of it, with the steps joined to them.
 */
export interface Scope { atoms: Set<number>; captions: Set<number>; shapes: Set<number>; arrows: Set<number>; fixedRoles?: boolean; unlocked?: boolean }

/** A structure, or starting materials joined by + signs, that the scheme leads into or out of. */
/** `focus`: the own focal point of its one structure, which goes on the arrows' line in a row. */
/** `room`: how much of its box, over and under its structures alike, is the room for boxes drawn round them. */
/** `over`, `under`: how far its structures' numbers and other labels reach above and below its box. */
interface Node { items: Item[]; box: Rect; focus?: Vec; room?: number; over?: number; under?: number }
/** One step: an arrow (made new when there isn't one) from one node to the next, with its conditions. */
/**
 * `reactants` and `products`: the step's own, where it has them. A node can hold more than one
 * step's (A → B, then B + C → D: B and C are one node), so the node's items are not the step's.
 */
interface Link { from: number; to: number; arrow?: Arrow; above: Item[]; below: Item[]; plusses: Item[]; inside: Item[]; reactants?: Item[]; products?: Item[] }

export interface SchemeShape {
  nodes: Node[];
  links: Link[];
  /** The nodes in order, when the steps make a single line (or a closed loop). */
  path: number[] | null;
  /** The last step leads back to the first node. */
  closed: boolean;
  /** Captions in the selection that belong to no step (a catalyst's name, for a cycle's middle). */
  loose: Item[];
  /** The + signs that no step reads as its own: between two reagents over an arrow, perhaps (joinedByPlus). */
  plusses: Item[];
  labels: Map<Item, Item[]>;
}

export interface NewArrow {
  tail: Vec; head: Vec; sweep: number; step?: StepRoles;
  /** A small arrow bringing a reagent into a cycle's step or taking a by-product out: the step's arrow (existing, or the index of one added). */
  small?: boolean;
  /** Incoming cycle reagent arrow: meets the primary cycle arrow without an arrowhead. */
  noHead?: boolean;
  reagentOf?: { arrow?: number; added?: number };
}

export interface ArrangePlan {
  shifts: Map<string, Vec>;
  /** Existing arrows: new ends, bend and roles. */
  arrows: Map<number, NewArrow>;
  /** Arrows to add. */
  added: NewArrow[];
  /** Reagent arrows of an earlier arrangement, to take away. */
  removed: number[];
  /** The arrow that added ones look like: the scheme's first. */
  like?: number;
}

const union = (a: Rect | null, b: Rect): Rect => (a ? { x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) } : { ...b });
const centre = (r: Rect): Vec => ({ x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 });
const width = (r: Rect) => r.x2 - r.x1, height = (r: Rect) => r.y2 - r.y1;

/** Roles set by hand without what is no longer in the drawing, a side with nothing left filled from `read`; null when neither side has anything left. */
function byHand(step: StepRoles, there: (ref: string) => boolean, read: () => StepRoles): StepRoles | null {
  const out: StepRoles = { ...step };
  for (const k of ROLE_LISTS) if (step[k]) out[k] = step[k]!.filter(there);
  if (!out.reactants.length && !out.products.length) return null;
  if (isStep(out)) return out;
  const now = read(), taken = new Set(ROLE_LISTS.flatMap((k) => out[k] ?? []));
  const side = out.reactants.length ? 'products' : 'reactants';
  out[side] = now[side].filter((ref) => !taken.has(ref));
  return isStep(out) ? out : null;
}

/** Do the laid-out roles still name a starting material or product the step had (or are they read again from where things are)? */
const sameSides = (was: StepRoles, now: StepRoles, find: (ref: string) => Item | undefined): boolean => {
  // (a structure by whichever of its atoms names it)
  const same = (a: string[], b: string[]) => a.some((x) => b.some((y) => x === y || (!!find(x) && find(x) === find(y))));
  return same(now.reactants, was.reactants) || same(now.products, was.products);
};

/** Read the selected scheme: its nodes and steps, and whether they run in one line. */
export function readScheme(doc: Doc, m: Measure, scope: Scope): SchemeShape {
  const bond = doc.style.bondLength;
  const items = schemeItems(doc, m);
  const find = itemFinder(items);
  const all = !scope.atoms.size && !scope.captions.size && !scope.shapes.size && !scope.arrows.size;
  const inScope = (it: Item) => all || it.atoms.some((a) => scope.atoms.has(a)) || (it.caption !== undefined && scope.captions.has(it.caption)) || (it.shape !== undefined && scope.shapes.has(it.shape));

  // the steps of the selected arrows
  let steps: { arrow: Arrow; roles: StepRoles }[] = [];
  // (everything a stored step names: text named by none is new; a Smart Scheme's arrows keep the
  // text it gave them, its step names and conditions placed by the scheme itself)
  const species = new Set<string>();
  const smartArrows = new Set<number>();
  for (const sh of doc.shapes.values()) if (sh.smart && sh.frame) for (const id of sh.frame.arrows) smartArrows.add(id);
  for (const r of doc.arrows.values()) if (r.step) for (const ref of [...r.step.reactants, ...r.step.products, ...r.step.above, ...r.step.below, ...(r.step.plusses ?? []), ...(r.step.inside ?? [])]) species.add(ref);
  // (nor is one hidden in the Selection Pane or with its figure: it stays as it is, as Clean Up Reaction leaves it)
  const unseen = figureHeld(doc).hidden.arrows;
  for (const r of doc.arrows.values()) {
    if (isHidden(r) || unseen.has(r.id)) continue;
    // (an arrow of a chart drawn in a frame, an energy or MO diagram's axis, is not a step)
    if (!(all || scope.arrows.has(r.id)) || !isShownStep(doc, r)) continue;
    // roles kept with the arrow (by hand, by an earlier arrangement or tidy, or from the file) stay,
    // as long as what they name is still there, so a scheme can be rearranged again and again
    // (roles that lost what they named, as a step saved in a picture of its own, are worked out again from where things are)
    // (roles set by hand lose only what is gone: a side with nothing left is read again, the other stays as set)
    const whole = isStep(r.step) && [...r.step!.reactants, ...r.step!.products].every((ref) => find(ref));
    // (one whose only starting material or product was deleted too: at a curved arrow's end, as Clean Up Cycle reads it)
    const curved = !!(r.sweep || r.bez?.length);
    const kept = whole ? r.step! : r.step?.manual ? byHand(r.step, (ref) => !!find(ref), () => (curved ? rolesOf({ ...r, step: { ...r.step!, manual: undefined } }, items, bond, doc) : interpretArrow(r, items, bond))) : null;
    // (with text written over or under a straight arrow since, which goes with its step: coordinators
    // #796, from #424; a cycle's curved arrows keep their stored text, as Clean Up Cycle places it)
    // (a curved arrow whose only starting material or product was deleted, read as Clean Up Cycle reads it)
    const open = !!r.step && !isStep(r.step) && !!(r.sweep || r.bez?.length);
    const reread = !scope.fixedRoles && !r.sweep && !r.bez?.length && !smartArrows.has(r.id);
    const roles = kept ? (reread && !kept.manual ? withLater(kept, rolesOf(r, items, bond, doc), species) : kept) : open ? rolesOf(r, items, bond, doc) : interpretArrow(r, items, bond);
    if (isStep(roles)) {
      steps.push({ arrow: r, roles });
      // (text one step took is not another's too, so it isn't moved twice)
      for (const ref of [...roles.above, ...roles.below]) species.add(ref);
    }
  }

  // (a locked picture or figure stays where it is, as Clean Up Reaction leaves it, and so do the steps that lead
  // to it: a structure moved without it would pull their arrows off; everything those steps name is left out)
  const held = scope.unlocked ? lockedParts(doc) : null;
  const isHeld = (it: Item) => !!held && isLockedItem(doc, held, it);
  const out = new Set(items.filter(isHeld));
  if (held && (out.size || held.arrows.size)) {
    const partsOf = (r: StepRoles) => uniq(ROLE_LISTS.flatMap((k) => r[k] ?? []).map(find));
    let left = steps.map((s) => ({ s, parts: partsOf(s.roles) }));
    // bounded: each round but the last takes at least one step out
    for (let before = -1; before !== left.length;) {
      before = left.length;
      left = left.filter(({ s, parts }) => {
        if (!held.arrows.has(s.arrow.id) && !parts.some((it) => out.has(it))) return true;
        for (const it of parts) out.add(it);
        return false;
      });
    }
    steps = left.map(({ s }) => s);
  }

  // nodes: the starting materials of a step (with their + signs) are one node, its products another;
  // a product that is the next step's starting material makes the two the same node
  const parent = new Map<Item, Item>();
  const top = (x: Item): Item => { const p = parent.get(x) ?? x; if (p === x) return x; const t = top(p); parent.set(x, t); return t; };
  const join = (xs: Item[]) => { for (const x of xs) if (!parent.has(x)) parent.set(x, x); for (let i = 1; i < xs.length; i++) parent.set(top(xs[i]), top(xs[0])); };
  const side = steps.map(({ arrow, roles }) => {
    const f = arrowFrame(arrow);
    const r = uniq(roles.reactants.map(find)), p = uniq(roles.products.map(find));
    const plus = uniq((roles.plusses ?? []).map(find));
    const mid = (it: Item) => { const q = inFrame(f, it.box); return (q.t1 + q.t2) / 2; };
    const rp = plus.filter((x) => mid(x) < f.length / 2), pp = plus.filter((x) => mid(x) >= f.length / 2);
    join([...r, ...rp]);
    join([...p, ...pp]);
    return { r, p, rp, pp, above: uniq(roles.above.map(find)), below: uniq(roles.below.map(find)), inside: uniq((roles.inside ?? []).map(find)) };
  });
  const used = new Set<Item>();
  for (const s of side) for (const it of [...s.r, ...s.p, ...s.rp, ...s.pp, ...s.above, ...s.below, ...s.inside]) used.add(it);
  const labels = labelsOf(items, used, doc, bond);
  // (a short caption outside the scheme that another arrow holds or reads as its text stays with
  // that arrow: it isn't taken as a number of a structure here, nor moved with it)
  if (!all && [...labels.values()].some((ls) => ls.some((l) => !inScope(l)))) {
    const away = arrowTextRefs(items, doc, bond);
    for (const [s, ls] of labels) {
      const kept = ls.filter((l) => inScope(l) || !away.has(l.ref));
      if (kept.length) labels.set(s, kept); else labels.delete(s);
    }
  }
  if (out.size) for (const [s, ls] of labels) labels.set(s, ls.filter((l) => !isHeld(l)));
  const labelled = new Set([...labels.values()].flat());

  const nodeOf = new Map<Item, number>();
  const nodes: Node[] = [];
  const nodeFor = (it: Item): number => {
    const t = top(it);
    let n = nodeOf.get(t);
    if (n === undefined) { n = nodes.length; nodes.push({ items: [], box: { ...it.box } }); nodeOf.set(t, n); }
    return n;
  };
  for (const it of parent.keys()) { const n = nodeFor(it); nodes[n].items.push(it); nodes[n].box = union(nodes[n].box, it.box); }
  const links: Link[] = side.map((s, i) => ({
    from: s.r.length ? nodeOf.get(top(s.r[0]))! : -1,
    to: s.p.length ? nodeOf.get(top(s.p[0]))! : -1,
    arrow: steps[i].arrow, above: s.above, below: s.below, plusses: [...s.rp, ...s.pp], inside: s.inside, reactants: s.r, products: s.p,
  })).filter((l) => l.from >= 0 && l.to >= 0 && l.from !== l.to);

  // structures in the selection that are in no step yet join the end, in reading order
  const loose: Item[] = [];
  const extra: Item[] = [];
  for (const it of items) {
    if (!inScope(it) || used.has(it) || labelled.has(it) || out.has(it)) continue;
    if (it.atoms.length || it.shape !== undefined) extra.push(it);
    else if (!it.plus) loose.push(it);
  }
  const reading = readingOrder(extra, bond);
  for (const it of reading) { const n = nodes.length; nodes.push({ items: [it], box: { ...it.box } }); nodeOf.set(it, n); parent.set(it, it); }

  // (with the room for a box or brackets drawn round a structure, which go with it: as much on both sides, so the structures and not the boxes line up)
  const round = shapesRound(doc, items), reach = reachRound(doc, m, items, round, textBeside(doc, items, round)), most = mostRoom(bond, spacing(bond).gap);
  // (and for a box round the reagents of a step)
  reachBoxes(doc, items, allStepBoxes(doc, items, round), reach);
  if (reach.size) for (const n of nodes) {
    const o = n.items.map((it) => outerBox(it.box, reach.get(it.ref))).reduce(union), b = n.box;
    const x = Math.min(most, Math.max(b.x1 - o.x1, o.x2 - b.x2, 0)), y = Math.min(most, Math.max(b.y1 - o.y1, o.y2 - b.y2, 0));
    n.room = y;
    n.box = { x1: b.x1 - x, y1: b.y1 - y, x2: b.x2 + x, y2: b.y2 + y };
  }
  // (and round one over or under an arrow, as much on both sides too, but no more than lets it still be read as this arrow's)
  if (reach.size) {
    const sp = spacing(bond);
    for (const l of links) for (const [its, gap] of [[l.above, sp.conditions], [l.below, sp.conditionsBelow]] as const) for (const it of its) {
      const past = reach.get(it.ref);
      if (!past || nodeOf.has(it)) continue;
      // (two in one stack share the space between them)
      const b = it.box, most = its.length > 1 ? Math.min(mostStackRoom(bond, gap), mostStackRoom(bond, sp.stack) / 2) : mostStackRoom(bond, gap), y = Math.min(most, Math.max(past.t, past.b)), x = Math.min(most, Math.max(past.l, past.r));
      it.box = { x1: b.x1 - x, y1: b.y1 - y, x2: b.x2 + x, y2: b.y2 + y };
    }
  }

  const { path, closed } = chainOf(nodes.length, links, reading.map((it) => nodeOf.get(it)!), nodes, doc.style.bondLength);
  return { nodes, links, path, closed, loose, plusses: items.filter((it) => it.plus && !used.has(it) && !out.has(it)), labels };
}

const uniq = (xs: (Item | undefined)[]): Item[] => [...new Set(xs.filter((x): x is Item => !!x))];

/** Left to right along rows, rows top to bottom. */
export function readingOrder(its: Item[], bond: number): Item[] {
  const rows: Item[][] = [];
  for (const it of [...its].sort((a, b) => centre(a.box).y - centre(b.box).y)) {
    const row = rows.find((r) => Math.abs(centre(r[0].box).y - centre(it.box).y) < 3 * bond);
    if (row) row.push(it); else rows.push([it]);
  }
  return rows.flatMap((r) => r.sort((a, b) => centre(a.box).x - centre(b.box).x));
}

/**
 * Is this step the return arrow `closeLoop` draws round the outside of a loop: a straight one wholly under its species, or
 * left of them, from the middle of one to the middle of the other? (One between two species, drawn low, is a step like any other.)
 */
function goesRound(l: Link, boxes: Rect[], from: Rect, to: Rect, bond: number): boolean {
  const r = l.arrow;
  if (!r || r.sweep || r.bez?.length) return false;
  // (one with its head at the end drawn first runs the other way)
  const [tail, head] = r.headStyle === 'none' && r.tailStyle !== 'none' ? [r.head, r.tail] : [r.tail, r.head];
  const by = (k: 'x' | 'y') => Math.abs(tail[k] - centre(from)[k]) < bond && Math.abs(head[k] - centre(to)[k]) < bond;
  return (Math.min(r.tail.y, r.head.y) > maxOf(boxes.map((b) => b.y2)) && by('x')) || (Math.max(r.tail.x, r.head.x) < minOf(boxes.map((b) => b.x1)) && by('y'));
}

/**
 * The nodes in order when every node has at most one step in and one out (a closed loop when the
 * last leads back to the first). Nodes in no step are added at the end, joined by new steps
 * (not to a closed loop, which has no end: they are left out of it).
 */
function chainOf(n: number, links: Link[], extra: number[], nodes: Node[], bond: number): { path: number[] | null; closed: boolean } {
  const out = new Map<number, Link>(), into = new Map<number, Link>();
  for (const l of links) {
    if (out.has(l.from) || into.has(l.to)) return { path: null, closed: false };
    out.set(l.from, l);
    into.set(l.to, l);
  }
  const inSteps = [...new Set(links.flatMap((l) => [l.from, l.to]))];
  let start = inSteps.find((i) => !into.has(i));
  let closed = false;
  if (start === undefined && inSteps.length) {
    // a loop: start where the return arrow of a line, rows or a column leads, or at the top of a circle
    // (by their middles: a tall species beside the first can reach higher than it does)
    closed = true;
    start = links.find((l) => goesRound(l, inSteps.map((i) => nodes[i].box), nodes[l.from].box, nodes[l.to].box, bond))?.to
      ?? inSteps.reduce((a, b) => (centre(nodes[b].box).y < centre(nodes[a].box).y ? b : a));
  }
  const path: number[] = [];
  const seen = new Set<number>();
  for (let i = start; i !== undefined && !seen.has(i); i = out.get(i)?.to) { seen.add(i); path.push(i); }
  if (inSteps.some((i) => !seen.has(i))) return { path: null, closed: false };
  // (a closed loop has no end to join them to: they stay where they are)
  for (const i of closed ? [] : extra) {
    if (seen.has(i)) continue;
    if (path.length) links.push({ from: path[path.length - 1], to: i, above: [], below: [], plusses: [], inside: [] });
    path.push(i);
    seen.add(i);
  }
  void n;
  return { path, closed };
}

/**
 * Lay the scheme out. Null when it can't be laid out this way (steps that branch, for all but a
 * tree). With the drawing style's own scheme distances where it has them, as Clean Up Reaction
 * uses (`prefs`: other settings in their place, such as a Smart Scheme's own format).
 */
export function planArrange(doc: Doc, m: Measure, scope: Scope, opts: ArrangeOptions, prefs: SchemePrefs | null = doc.style.scheme ? prefsOf(doc) : null): ArrangePlan | null {
  return prefs ? withSchemePrefs(prefs, () => arrangeIn(doc, m, scope, opts)) : arrangeIn(doc, m, scope, opts);
}

function arrangeIn(doc: Doc, m: Measure, scope: Scope, opts: ArrangeOptions): ArrangePlan | null {
  const sh = readScheme(doc, m, scope);
  if (sh.nodes.length < 2 && !(opts.kind === 'cycle' && sh.nodes.length >= 1)) return null;
  // a cycle of several loops (or with branches off it) is laid out as its loops
  const found = opts.kind === 'cycle' && !sh.path ? schemeNet(sh, opts.meshes) : null;
  // a scheme that branches (and never comes back on itself) is laid out as its main route and branches
  const branching = !found && (opts.kind === 'fan' || (opts.branches && (opts.kind === 'line' || opts.kind === 'down') && !sh.path)) ? schemeTree(sh, opts.flow) : null;
  if (opts.kind !== 'tree' && !sh.path && !found && !branching) return null;
  if (opts.kind === 'fan' && !branching) return null;
  const bond = doc.style.bondLength;
  for (const n of sh.nodes) {
    const its = n.items.filter((it) => it.atoms.length);
    const f = its.length === 1 ? focalPoint(doc, its[0].atoms) : null;
    if (f) n.focus = f;
    const tags = n.items.flatMap((it) => sh.labels.get(it) ?? []);
    n.over = Math.max(0, ...tags.map((l) => n.box.y1 - l.box.y1));
    n.under = Math.max(0, ...tags.map((l) => l.box.y2 - n.box.y2));
  }
  // (arrows it adds look like the scheme's first one, in the order of its steps, not the order they were drawn in: applyArrange)
  const place = new Map(sh.path?.map((n, k) => [n, k]));
  const like = sh.links.reduce<Link | undefined>((a, l) => (l.arrow && (!a || (place.get(l.from) ?? 0) < (place.get(a.from) ?? 0)) ? l : a), undefined)?.arrow;
  const L = new Layout(sh, bond, like?.headLength ?? newArrowSizes(doc.style).headLength);
  if (found) { L.net(found.net, found.links, !!opts.anticlockwise, !!opts.reagentArrows, opts.startAngle); L.backToCorner(); }
  else if (branching) {
    // each branch keeps the side of its route it is on now (one just made goes where it is told, or where there is room)
    const vertical = opts.kind === 'down';
    for (const run of branching.runs) {
      if (run.at === undefined || run.via === undefined) continue;
      const told = opts.sides?.find(([id]) => id === sh.links[run.via!].arrow?.id);
      if (told) { if (told[1]) run.side = told[1]; continue; }
      const a = run.dir === 'in' ? run.nodes[run.nodes.length - 1] : run.nodes[0];
      const off = sub(centre(sh.nodes[a].box), centre(sh.nodes[run.at].box));
      const c = vertical ? off.x : off.y;
      if (Math.abs(c) > 0.5 * bond) run.side = c > 0 ? 1 : -1;
    }
    L.branches(branching, vertical, opts.kind === 'fan');
  }
  else switch (opts.kind) {
    case 'line': L.rows(Infinity, false); break;
    case 'rows': L.rows(Math.max(1, opts.perRow ?? 3), false); break;
    case 'snake': L.rows(Math.max(1, opts.perRow ?? 3), true); break;
    case 'down': L.down(); break;
    case 'cycle': L.cycle(!!opts.anticlockwise, !!opts.reagentArrows, opts.start, opts.startAngle); break;
    case 'tree': L.tree(!!opts.forked); break;
  }
  // reagent arrows from an earlier arrangement of these steps go (a new cycle draws its own)
  const mine = new Set(sh.links.map((l) => l.arrow?.id).filter((x) => x !== undefined));
  for (const r of doc.arrows.values()) if (r.reagentFor !== undefined && mine.has(r.reagentFor)) L.plan.removed.push(r.id);
  if (like) L.plan.like = like.id;
  return L.plan;
}

/**
 * A scheme whose steps make more than one loop, or a loop with branches: its loops and how they
 * are joined (null when the steps make one line or loop, or nothing of the kind). `meshes` as in
 * the options.
 */
export function schemeNet(sh: SchemeShape, meshes?: [number, number][]): { net: Net; links: NetLink[] } | null {
  if (sh.path || sh.links.some((l) => !l.arrow)) return null;
  const links = sh.links.map((l) => ({ from: l.from, to: l.to }));
  const at = (id: number) => sh.links.findIndex((l) => l.arrow!.id === id);
  const pairs = meshes?.map(([a, b]) => [at(a), at(b)] as [number, number]).filter(([a, b]) => a >= 0 && b >= 0);
  const net = readNet(sh.nodes.length, links, { centres: sh.nodes.map((n) => centre(n.box)), mids: sh.links.map((l) => arrowMid(l.arrow!)) }, pairs);
  return net ? { net, links } : null;
}

/**
 * A scheme that branches without coming back on itself: its main route and the branches off it
 * (null when a step leads back to an earlier species, which is a cycle).
 */
export function schemeTree(sh: SchemeShape, flow?: Vec): Tree | null {
  if (sh.closed) return null;
  return readTree(sh.nodes.length, sh.links.map((l) => ({ from: l.from, to: l.to })), sh.nodes.map((n) => centre(n.box)), flow);
}

class Layout {
  plan: ArrangePlan = { shifts: new Map(), arrows: new Map(), added: [], removed: [] };
  private g: number;
  private origin: Vec;
  /** Where each node's box is once placed. */
  private at = new Map<number, Rect>();
  /** ... with the numbers over and under its structures. */
  private whole = new Map<number, Rect>();

  /** `newHead`: how long the heads of arrows it adds are. */
  constructor(private sh: SchemeShape, private bond: number, private newHead: number) {
    this.g = spacing(bond).gap;
    let b: Rect | null = null;
    // (from what is laid out: a structure left out of a closed loop doesn't move where it starts, or it would be laid over)
    for (const i of sh.path?.length ? sh.path : sh.nodes.map((_, k) => k)) b = union(b, sh.nodes[i].box);
    for (const l of sh.links) if (l.arrow) b = union(b, { x1: Math.min(l.arrow.tail.x, l.arrow.head.x), y1: Math.min(l.arrow.tail.y, l.arrow.head.y), x2: Math.max(l.arrow.tail.x, l.arrow.head.x), y2: Math.max(l.arrow.tail.y, l.arrow.head.y) });
    this.origin = { x: b!.x1, y: b!.y1 };
  }

  /**
   * Move a cycle that has been laid out so that the corner of its species and arrows is where the scheme's was: the
   * circle's own box has room round it, and would else move the cycle down the page each time.
   */
  backToCorner(): void {
    const { arrows, added } = this.plan;
    const ends = [...arrows.values(), ...added.filter((r) => !r.small)].flatMap((r) => [r.tail, r.head]), boxes = [...this.at.values()];
    this.moveAll({ x: this.origin.x - minOf([...boxes.map((b) => b.x1), ...ends.map((p) => p.x)]), y: this.origin.y - minOf([...boxes.map((b) => b.y1), ...ends.map((p) => p.y)]) });
  }

  /** The left edge of the structures, arrows and arrow text, as they are (`now`) or as they have been laid out. */
  private leftEdge(now: boolean): number {
    const { arrows, added, shifts } = this.plan, texts = this.sh.links.flatMap((l) => [...l.above, ...l.inside, ...l.below]);
    const ends = now ? this.sh.links.flatMap((l) => (l.arrow ? [l.arrow] : [])) : [...arrows.values(), ...added];
    const boxes = now ? (this.sh.path?.length ? this.sh.path : this.sh.nodes.map((_, k) => k)).map((i) => this.sh.nodes[i].box) : [...this.at.values()];
    return minOf([...boxes.map((b) => b.x1), ...ends.flatMap((r) => [r.tail.x, r.head.x]), ...texts.map((it) => it.box.x1 + (now ? 0 : shifts.get(it.ref)?.x ?? 0))]);
  }

  /**
   * Move what has been laid out so that its left edge is where the scheme's was: text beside an arrow down the page, or a
   * snake's row that runs back past the first one, would else move the scheme left each time it is laid out.
   */
  private backToLeft(): void {
    this.moveAll({ x: this.leftEdge(true) - this.leftEdge(false), y: 0 });
  }

  /** Move everything that has been laid out. */
  private moveAll(by: Vec): void {
    const { shifts, arrows, added } = this.plan;
    if (!Number.isFinite(by.x + by.y) || Math.hypot(by.x, by.y) < 1e-6) return;
    for (const [ref, d] of shifts) shifts.set(ref, add(d, by));
    for (const r of [...arrows.values(), ...added]) { r.tail = add(r.tail, by); r.head = add(r.head, by); }
    for (const map of [this.at, this.whole]) for (const [i, b] of map) map.set(i, { x1: b.x1 + by.x, y1: b.y1 + by.y, x2: b.x2 + by.x, y2: b.y2 + by.y });
  }

  // ---------------------------------------------------------------- moving things

  /** Text already put on a step: one that two steps share stays on the first, not moved by both. */
  private onStep = new Set<Item>();
  private putText(it: Item, d: Vec): void {
    if (this.onStep.has(it)) return;
    this.onStep.add(it);
    this.shift(it, d);
  }

  private shift(it: Item, d: Vec): void {
    const old = this.plan.shifts.get(it.ref) ?? { x: 0, y: 0 };
    this.plan.shifts.set(it.ref, add(old, d));
    for (const l of this.sh.labels.get(it) ?? []) this.shift(l, d);
  }

  /** Put a node's box centre at `c` (`onRow`: its focal point's height, when it has its own, at c.y). */
  private placeNode(i: number, c: Vec, onRow = false): void {
    const n = this.sh.nodes[i];
    const d = sub(c, onRow && n.focus ? { x: centre(n.box).x, y: n.focus.y } : centre(n.box));
    for (const it of n.items) this.shift(it, d);
    const b = { x1: n.box.x1 + d.x, y1: n.box.y1 + d.y, x2: n.box.x2 + d.x, y2: n.box.y2 + d.y };
    this.at.set(i, b);
    this.whole.set(i, { ...b, y1: b.y1 - (n.over ?? 0), y2: b.y2 + (n.under ?? 0) });
  }

  /** How wide a link's conditions are along an arrow along `u` (the widest of them). */
  private textWidth(l: Link, u: Vec): number {
    let widest = 0;
    for (const { box } of this.lines([...l.above, ...l.inside, ...l.below])) widest = Math.max(widest, Math.abs(u.x) * width(box) + Math.abs(u.y) * height(box));
    return widest;
  }

  /** What goes by an arrow, in the lines it is stacked in: reagents with a + between them stay on one. */
  private lines(its: Item[]): { its: Item[]; box: Rect }[] {
    return joinedByPlus(its, this.sh.plusses, this.bond).map((line) => ({ its: line, box: line.map((it) => it.box).reduce(union) }));
  }

  /** Length of a straight arrow along `u` that fits its conditions. */
  private arrowLength(l: Link, u: Vec): number {
    // (a cycle's step names too: in a line they go under the arrow, as `straight` puts them)
    return fittedLength(this.textWidth(l, u), l.arrow?.headLength ?? this.newHead, this.bond);
  }

  /** The least length of a link's arrow, straight or along a circle, that its head fits on. */
  private headRoom(l: Link): number {
    return (l.arrow?.headLength ?? this.newHead) + spacing(this.bond).headGap;
  }

  /** How far a link's conditions reach out on each side of a straight arrow along `u`. */
  private reach(l: Link, u: Vec): { above: number; below: number } {
    const across = ({ box }: { box: Rect }) => Math.abs(u.y) * width(box) + Math.abs(u.x) * height(box);
    const sp = spacing(this.bond);
    const stack = (its: Item[], gap: number) => { const ls = this.lines(its); return ls.length ? gap + ls.reduce((s, x) => s + across(x), 0) + (ls.length - 1) * sp.stack : 0; };
    return { above: stack(l.above, sp.conditions), below: stack([...l.inside, ...l.below], sp.conditionsBelow) };
  }

  /** A straight arrow from tail to head, with its conditions stacked on it as Clean Up Reaction does. */
  private straight(l: Link, tail: Vec, head: Vec): void {
    const r: NewArrow = { tail, head, sweep: 0, step: this.stepOf(l) };
    if (l.arrow) this.plan.arrows.set(l.arrow.id, r); else this.plan.added.push(r);
    // (tail and head as the arrow points: one drawn backwards, its head at its tail end, is turned
    // round only when it is applied, so its frame here is that of an arrow pointing forwards)
    const f = arrowFrame({ ...(l.arrow ?? DEFAULT_ARROW), headStyle: 'full', tailStyle: 'none', tail, head, sweep: 0 } as Arrow);
    const pt = (t: number, s: number) => add(f.tail, add(mul(f.u, t), mul(f.n, s)));
    const stackUp = (its: Item[], sign: 1 | -1) => {
      let cursor = sign > 0 ? spacing(this.bond).conditions : spacing(this.bond).conditionsBelow;
      for (const line of this.lines(its)) {
        const q = inFrame(f, line.box);
        const d = sign > 0 ? cursor - q.s1 : -cursor - q.s2;
        const target = pt(f.length / 2 - (q.t1 + q.t2) / 2, d);
        for (const it of line.its) this.putText(it, sub(target, f.tail));
        cursor += q.s2 - q.s1 + spacing(this.bond).stack;
      }
    };
    const near = (sign: 1 | -1) => (it: Item) => { const q = inFrame(f, it.box); return sign > 0 ? q.s1 : -q.s2; };
    stackUp([...l.above].sort((a, b) => near(1)(a) - near(1)(b)), 1);
    // a cycle's step names go under the arrow when the scheme is laid out in a line
    stackUp([...l.inside, ...l.below].sort((a, b) => near(-1)(a) - near(-1)(b)), -1);
  }

  private stepOf(l: Link): StepRoles {
    const n = (i: number) => this.sh.nodes[i].items.filter((it) => !it.plus).map((it) => it.ref);
    // (a step's own starting materials and products where it has them: a later step's co-reactant
    // in the same node is not this step's product)
    const own = (its: Item[] | undefined, i: number) => (its?.length ? its.map((it) => it.ref) : n(i));
    return {
      reactants: own(l.reactants, l.from), products: own(l.products, l.to),
      above: l.above.map((it) => it.ref), below: l.below.map((it) => it.ref),
      ...(l.plusses.length ? { plusses: l.plusses.map((it) => it.ref) } : {}),
      ...(l.inside.length ? { inside: l.inside.map((it) => it.ref) } : {}),
      ...(l.arrow?.step?.reagentArrows !== undefined ? { reagentArrows: l.arrow.step.reagentArrows } : {}),
    };
  }

  private linkBetween(a: number, b: number): Link {
    return this.sh.links.find((l) => l.from === a && l.to === b)!;
  }

  // ---------------------------------------------------------------- rows (a line, rows, a snake)

  /**
   * Rows of `per` arrows each. A new row starts with its arrow at the left (ACS style); in a
   * snake the scheme turns down at the end of a row and the next row runs back the other way.
   */
  rows(per: number, snake: boolean): void {
    const path = this.sh.path!, nodes = this.sh.nodes, g = this.g, bond = this.bond;
    const right = { x: 1, y: 0 }, down = { x: 0, y: 1 };
    const link = (k: number) => this.linkBetween(path[k], path[k + 1]);
    /** How far a node reaches above the row's line (to its focal point, or half its height) and below it, its labels included. */
    const upOf = (i: number) => (nodes[i].focus ? nodes[i].focus!.y - nodes[i].box.y1 : height(nodes[i].box) / 2) + (nodes[i].over ?? 0);
    const downOf = (i: number) => height(nodes[i].box) + (nodes[i].over ?? 0) - upOf(i) + (nodes[i].under ?? 0);
    const rowsOf: number[][] = [[]];
    for (let k = 0; k < path.length - 1; k++) {
      if (rowsOf[rowsOf.length - 1].length >= per) rowsOf.push([]);
      rowsOf[rowsOf.length - 1].push(k);
    }
    // how far a row reaches above and below its middle line
    const extent = (ks: number[], withFirst: boolean, /** Without the room for boxes. */ bare = false) => {
      let up = 0, dn = 0;
      const ns = ks.map((k) => path[k + 1]);
      if (withFirst && ks.length) ns.push(path[ks[0]]);
      for (const i of ns) { const room = bare ? nodes[i].room ?? 0 : 0; up = Math.max(up, upOf(i) - room); dn = Math.max(dn, downOf(i) - room); }
      for (const k of ks) { const r = this.reach(link(k), right); up = Math.max(up, r.above); dn = Math.max(dn, r.below); }
      return { up, dn };
    };
    /** Lay out one row's arrows and the nodes after them, from x going `dir`. */
    const lay = (ks: number[], x: number, axis: number, dir: 1 | -1) => {
      for (const k of ks) {
        const l = link(k);
        const len = this.arrowLength(l, right);
        this.straight(l, { x, y: axis }, { x: x + dir * len, y: axis });
        x += dir * (len + g);
        const b = path[k + 1], w = width(nodes[b].box);
        this.placeNode(b, { x: x + dir * w / 2, y: axis }, true);
        x += dir * (w + g);
      }
    };
    // the first row starts with the first node
    let { dn } = extent(rowsOf[0], true);
    // (the scheme's top is its highest box, as `origin` is: a number over it, or text over an arrow, that reaches
    // higher would else move the scheme down each time)
    let axis = this.origin.y + maxOf([path[0], ...rowsOf[0].map((k) => path[k + 1])].map((i) => upOf(i) - (nodes[i].over ?? 0)));
    const w0 = width(nodes[path[0]].box);
    this.placeNode(path[0], { x: this.origin.x + w0 / 2, y: axis }, true);
    lay(rowsOf[0], this.origin.x + w0 + g, axis, 1);
    let dir: 1 | -1 = 1;
    for (let r = 1; r < rowsOf.length; r++) {
      const ks = rowsOf[r];
      if (!snake) {
        // the next row starts at the left with its arrow
        const e = extent(ks, false);
        // (no further down than where its step is still read as going on from the end of the row above: linkRows)
        const last = nodes[path[ks[0]]], low = minOf(last.items.filter((it) => it.atoms.length).map((it) => height(it.box)));
        const bare = extent(rowsOf[r - 1], r === 1, true).dn + 1.6 * bond + extent(ks, false, true).up;
        axis += Math.max(bare, Math.min(dn + 1.6 * bond + e.up, rowBelow(Number.isFinite(low) ? low : 0, bond) - 0.1 * bond));
        dn = e.dn;
        lay(ks, this.origin.x, axis, 1);
        continue;
      }
      // a snake: a down arrow from the end of the row above to the first node of this row, under it
      const kDown = ks[0];
      const from = this.whole.get(path[kDown])!, to = path[kDown + 1];
      // (a row of one step is only the node the down arrow leads to)
      const e = ks.length > 1 ? extent(ks.slice(1), true) : { up: upOf(to), dn: downOf(to) };
      // (below the row above: its structures and the conditions under its arrows)
      let low = axis + dn;
      for (const bx of this.whole.values()) low = Math.max(low, bx.y2);
      const dl = link(kDown);
      const len = Math.max(this.arrowLength(dl, down) * 0.8, 2.2 * bond, this.headRoom(dl));
      const tail = { x: (from.x1 + from.x2) / 2, y: from.y2 + g };
      let head = { x: tail.x, y: tail.y + len };
      const want = Math.max(low + 1.6 * bond + e.up, head.y + g + upOf(to));
      head = { x: tail.x, y: want - g - upOf(to) };
      this.straight(dl, tail, head);
      axis = want;
      dn = e.dn;
      this.placeNode(to, { x: tail.x, y: axis }, true);
      dir = dir > 0 ? -1 : 1;
      const tb = this.at.get(to)!;
      lay(ks.slice(1), dir > 0 ? tb.x2 + g : tb.x1 - g, axis, dir);
    }
    this.closeLoop();
    if (snake || this.sh.closed) this.backToLeft();
  }

  /**
   * In anything but a cycle, the step from the last node back to the first is a return arrow
   * round the outside: under the rows, or (down the page) up the left side.
   */
  private closeLoop(side: 'below' | 'left' = 'below'): void {
    const path = this.sh.path!;
    if (!this.sh.closed || path.length < 2) return;
    const a = this.at.get(path[path.length - 1])!, b = this.at.get(path[0])!;
    const l = this.linkBetween(path[path.length - 1], path[0]);
    if (!l) return;
    let all: Rect | null = null;
    for (const r of this.whole.values()) all = union(all, r);
    const off = 1.2 * this.bond;
    // (one whose last species is right under its first has no room for the arrow under them: it goes up the left side)
    const across = Math.abs(centre(a).x - centre(b).x), up = Math.abs(centre(a).y - centre(b).y);
    if (side === 'below' && (across >= Math.max(2.2 * this.bond, this.headRoom(l)) || across > up)) {
      const y = all!.y2 + off + this.reach(l, { x: 1, y: 0 }).above;
      this.straight(l, { x: centre(a).x, y }, { x: centre(b).x, y });
    } else {
      const x = all!.x1 - off - this.reach(l, { x: 0, y: -1 }).above;
      this.straight(l, { x, y: centre(a).y }, { x, y: centre(b).y });
    }
  }

  // ---------------------------------------------------------------- down the page

  down(): void {
    const path = this.sh.path!, nodes = this.sh.nodes, g = this.g;
    const dn = { x: 0, y: 1 };
    const link = (k: number) => this.linkBetween(path[k], path[k + 1]);
    // the column's middle: room on the left for the widest structure and the conditions below the arrows
    let left = 0;
    for (const i of path) left = Math.max(left, width(nodes[i].box) / 2);
    for (let k = 0; k < path.length - 1; k++) left = Math.max(left, this.reach(link(k), dn).below);
    const x = this.origin.x + left;
    let y = this.origin.y;
    for (let k = 0; k < path.length; k++) {
      // (the number under it too, and one over it: the arrows start and end clear of them)
      const n = nodes[path[k]], h = height(n.box);
      y += k ? n.over ?? 0 : 0;
      this.placeNode(path[k], { x, y: y + h / 2 });
      y += h + (n.under ?? 0) + g;
      if (k === path.length - 1) break;
      const l = link(k);
      const len = this.arrowLength(l, dn);
      this.straight(l, { x, y }, { x, y: y + len });
      y += len + g;
    }
    this.closeLoop('left');
    this.backToLeft();
  }

  // ---------------------------------------------------------------- catalytic cycle

  cycle(anticlockwise: boolean, reagentArrows: boolean, start?: string, startAngle = -Math.PI / 2): void {
    this.settle(1, (least) => [this.oneCycle(anticlockwise, reagentArrows, start, startAngle, least[0])], () => [0]);
    this.backToCorner();
  }

  /** One loop round its circle, at least `least` in radius; its radius. */
  private oneCycle(anticlockwise: boolean, reagentArrows: boolean, start: string | undefined, startAngle: number, least: number): number {
    const nodes = this.sh.nodes, g = this.g, bond = this.bond;
    let path = this.sh.path!;
    const N = path.length;
    // a cycle closes on itself: add the step back to the start when it isn't there yet
    // (once, though the cycle is laid out again a little wider for as long as its names clash)
    if (!this.sh.closed && N > 1) { this.sh.links.push({ from: path[N - 1], to: path[0], above: [], below: [], plusses: [], inside: [] }); this.sh.closed = true; }
    // round a loop, any node can come first
    const first = start === undefined ? -1 : path.findIndex((i) => nodes[i].items.some((it) => it.ref === start));
    if (first > 0) path = this.sh.path = [...path.slice(first), ...path.slice(0, first)];
    const link = (k: number) => this.linkBetween(path[k], path[(k + 1) % N]);
    const size = (i: number) => Math.hypot(width(nodes[i].box), height(nodes[i].box));
    // a circle big enough for the structures with room for arrows between them
    let R = Math.max(3 * bond, path.reduce((s, i) => s + size(i) + 3 * bond, 0) / (2 * Math.PI), least);
    const sign = anticlockwise ? -1 : 1;
    const angle = (k: number) => startAngle + sign * (2 * Math.PI * k) / N;
    let reach = 0;
    for (const i of path) reach = Math.max(reach, size(i) / 2);
    const cen = { x: this.origin.x + R + reach, y: this.origin.y + R + reach };
    const boxAt = (i: number, c: Vec): Rect => { const b = nodes[i].box, w = width(b) / 2, h = height(b) / 2; return { x1: c.x - w - g, y1: c.y - h - g, x2: c.x + w + g, y2: c.y + h + g }; };
    // how far a caption reaches along the radius at angle a (half its box, seen that way)
    const radial = (it: Item, a: number) => { const d = fromAngle(a, 1); return Math.abs(d.x) * width(it.box) / 2 + Math.abs(d.y) * height(it.box) / 2; };
    const middle = this.sh.loose.length === 1 ? Math.hypot(width(this.sh.loose[0].box), height(this.sh.loose[0].box)) / 2 : 0;
    // the arc from one structure to the next starts and ends where the circle leaves their boxes
    const ends = (k: number) => {
      const a0 = angle(k), a1 = angle(k + 1);
      const ba = boxAt(path[k], add(cen, fromAngle(a0, R))), bb = boxAt(path[(k + 1) % N], add(cen, fromAngle(a1, R)));
      return arcBetweenBoxes(cen, R, a0, a1 - a0, ba, bb);
    };
    // grow the circle until every arc has room
    for (let tries = 0; tries < 20; tries++) {
      let ok = true;
      for (let k = 0; k < N && N > 1; k++) {
        const { s, e } = ends(k);
        // each arc needs room for its arrowhead, and for its conditions alongside it
        const l = link(k);
        if (!l) continue;
        const need = Math.max(2.8 * bond, this.headRoom(l), ...[...l.above, ...l.below, ...l.inside].map((it) => 0.9 * Math.max(width(it.box), height(it.box))));
        if (sign * (e - s) * R < need) { ok = false; break; }
        // and the step names inside need room clear of the middle (and of the catalyst's name there)
        const stepRA = l.arrow?.step?.reagentArrows ?? reagentArrows;
        const inward = [...l.inside, ...(stepRA ? [] : l.below)].reduce((d, it) => d + 2 * radial(it, (s + e) / 2) + spacing(bond).stack, spacing(bond).conditions * 2);
        if (inward > spacing(bond).conditions * 2 && R - inward < middle + g) { ok = false; break; }
      }
      if (ok) break;
      R *= 1.15;
      cen.x = this.origin.x + R + reach;
      cen.y = this.origin.y + R + reach;
    }
    path.forEach((i, k) => this.placeNode(i, add(cen, fromAngle(angle(k), R))));
    if (N < 2) return R;
    for (let k = 0; k < N; k++) { const l = link(k); if (!l) continue; const { s, e } = ends(k); this.arcStep(l, cen, R, s, e, reagentArrows); }
    // a caption on its own (the catalyst's name) goes in the middle
    if (this.sh.loose.length === 1) { const it = this.sh.loose[0]; this.shift(it, sub(cen, centre(it.box))); }
    return R;
  }

  /**
   * Lay loops out with `draw` (given the least radius of each; it answers with their radii), and while
   * a name is on another name, a species or an arrow, again with the loops it is in (`loopsOf`: a
   * node's or a link's, by its index) a little bigger. When that never clears, the layout with the least of it.
   */
  private settle(loops: number, draw: (least: number[]) => (number | undefined)[], loopsOf: (what: 'node' | 'link', i: number) => number[]): void {
    let least: number[] = new Array<number>(loops).fill(0), best = { clashes: Infinity, least };
    const again = () => { this.plan = { shifts: new Map(), arrows: new Map(), added: [], removed: this.plan.removed }; this.at.clear(); this.onStep.clear(); return draw(least); };
    for (let tries = 0; tries < 16; tries++) {
      const R = again(), met = this.clashes(loopsOf);
      if (!met.length) return;
      if (met.length < best.clashes) best = { clashes: met.length, least };
      const grow = new Set(met.flat());
      least = least.map((x, i) => (grow.has(i) ? 1.08 * Math.max(x, R[i] ?? 0) : x));
    }
    least = best.least;
    again();
  }

  /** The loops of each pair of things laid out that are on each other: a name and another name, a species or an arrow. */
  private clashes(loopsOf: (what: 'node' | 'link', i: number) => number[]): number[][] {
    const { nodes, links, loose } = this.sh, pad = 0.2 * this.bond, out: number[][] = [];
    const placed = (it: Item): Rect => { const d = this.plan.shifts.get(it.ref) ?? { x: 0, y: 0 }; return { x1: it.box.x1 + d.x, y1: it.box.y1 + d.y, x2: it.box.x2 + d.x, y2: it.box.y2 + d.y }; };
    const names: { b: Rect; loops: number[] }[] = [];
    links.forEach((l, i) => { for (const it of [...l.inside, ...l.above, ...l.below]) names.push({ b: placed(it), loops: loopsOf('link', i) }); });
    const middles = loose.filter((it) => this.plan.shifts.has(it.ref)).map((it) => ({ b: placed(it), loops: [] as number[] }));
    const species = nodes.flatMap((_, i) => { const b = this.at.get(i); return b ? [{ b, loops: loopsOf('node', i) }] : []; });
    const all = [...names, ...middles, ...species], written = names.length + middles.length;
    // (a catalyst's name in the middle a word's space away, or it reads on into the step's name beside it)
    const middle = new Set(middles.map((x) => x.b));
    all.slice(0, written).forEach((p, i) => {
      for (const q of all.slice(i + 1)) {
        const by = middle.has(p.b) || middle.has(q.b) ? 0.8 * this.bond : pad;
        if (p.b.x1 < q.b.x2 + by && q.b.x1 < p.b.x2 + by && p.b.y1 < q.b.y2 && q.b.y1 < p.b.y2) out.push([...p.loops, ...q.loops]);
      }
    });
    const step = new Map(links.map((l, i) => [l.arrow?.id, i]));
    const arrows = [...[...this.plan.arrows].map(([id, r]) => ({ r, loops: loopsOf('link', step.get(id) ?? -1) })), ...this.plan.added.map((r) => ({ r, loops: loopsOf('link', step.get(r.reagentOf?.arrow) ?? -1) }))];
    for (const { r, loops } of arrows) {
      const line = arrowPoints(r, 48);
      for (const n of all.slice(0, written)) if (line.some((p) => p.x > n.b.x1 && p.x < n.b.x2 && p.y > n.b.y1 && p.y < n.b.y2)) out.push([...n.loops, ...loops]);
    }
    return out;
  }

  // ---------------------------------------------------------------- several loops

  /**
   * A cycle of several loops, and branches off them: each loop round its own circle, joined to the
   * one before as the net says. The first loop's middle stays where it is.
   */
  net(net: Net, links: NetLink[], anticlockwise: boolean, reagentArrows: boolean, startAngle?: number): void {
    const nodes = this.sh.nodes, L = this.sh.links, bond = this.bond, sp = spacing(bond);
    const big = (it: Item) => Math.max(width(it.box), height(it.box)), mean = (it: Item) => (width(it.box) + height(it.box)) / 2;
    const need = L.map((l) => Math.max(2.8 * bond, this.headRoom(l), ...[...l.above, ...l.below, ...l.inside].map((it) => 0.9 * big(it))));
    // (a step with another loop on its far side has everything written inside it)
    const crowd = crowdedLinks(net.loops, net.joins);
    const block = (l: Link, k: number): { w: number; h: number } | null => {
      if (!crowd.has(k) || !(l.above.length + l.below.length)) return null;
      const its = [...l.inside, ...l.above, ...l.below];
      return { w: Math.max(...its.map((it) => width(it.box))), h: its.reduce((h, it) => h + height(it.box), 0) + sp.stack * (its.length - 1) };
    };
    const inward = L.map((l, k) => {
      const b = block(l, k);
      if (b) return sp.conditions * 2 + 0.8 * Math.hypot(b.w, b.h);
      const stepRA = l.arrow?.step?.reagentArrows ?? reagentArrows;
      const d = [...l.inside, ...(stepRA && !crowd.has(k) ? [] : l.below)].reduce((x, it) => x + mean(it) + sp.stack, 0);
      return d > 0 ? d + sp.conditions * 2 : 0;
    });
    const inwide = L.map((l, k) => block(l, k)?.w ?? 0);
    const straight = L.map((l) => this.arrowLength(l, { x: 1, y: 0 }));
    // where the loops are now: the first one stays there, and text on its own goes in the middle of the loop it is nearest
    const mid = (ids: number[]): Vec => mul(ids.reduce((s, i) => add(s, centre(nodes[i].box)), { x: 0, y: 0 }), 1 / ids.length);
    const was = net.loops.map((lp) => mid(lp.nodes));
    const middles = new Map<number, Item>();
    for (const it of this.sh.loose) {
      let best = 0;
      was.forEach((c, i) => { if (dist(c, centre(it.box)) < dist(was[best], centre(it.box))) best = i; });
      if (!middles.has(best)) middles.set(best, it);
    }
    const middle = net.loops.map((_, i) => { const it = middles.get(i); return it ? Math.hypot(width(it.box), height(it.box)) / 2 : 0; });
    let start = startAngle;
    if (start === undefined) {
      // the first loop keeps the turn it has (to the nearest 15°), so laying out again doesn't spin it
      const p = sub(centre(nodes[net.loops[0].nodes[0]].box), was[0]);
      start = Math.hypot(p.x, p.y) > bond ? Math.round(Math.atan2(p.y, p.x) / (Math.PI / 12)) * (Math.PI / 12) : -Math.PI / 2;
    }
    const o = was[0];
    this.settle(net.loops.length, (least) => {
      const place = layoutNet(net, links, { boxes: nodes.map((n) => ({ w: width(n.box), h: height(n.box) })), need, inward, inwide, middle, straight, least }, { bond, gap: this.g, anticlockwise, startAngle: start });
      nodes.forEach((_, i) => this.placeNode(i, add(o, place.at[i])));
      L.forEach((l, k) => {
        const st = place.steps[k];
        if (!st) return;
        if (st.kind === 'line') { this.straight(l, add(o, st.tail), add(o, st.head)); return; }
        const ring = place.rings[st.loop];
        this.arcStep(l, add(o, ring.c), ring.R, st.s, st.e, reagentArrows, { tail: add(o, st.tail), head: add(o, st.head) }, st.crowded);
      });
      for (const [i, it] of middles) if (place.rings[i]) this.shift(it, sub(add(o, place.rings[i].c), centre(it.box)));
      return place.rings.map((r) => r?.R);
    }, (what, i) => net.loops.flatMap((lp, k) => ((what === 'node' ? lp.nodes : lp.links).includes(i) ? [k] : [])));
  }

  /**
   * One step of a loop: its arrow along the circle round `cen` from angle s to angle e, the step's
   * name inside the circle and what comes in and goes out outside it (on small curved arrows, or
   * written by the middle of the arc). `own`: the arrow's ends when they aren't on the circle (a
   * species two loops share sits between them). `crowded`: another loop is on the far side, so
   * everything is written inside.
   */
  private arcStep(l: Link, cen: Vec, R: number, s: number, e: number, reagentArrows: boolean, own?: { tail: Vec; head: Vec }, crowded = false): void {
    const bond = this.bond;
    const radial = (it: { box: Rect }, a: number) => { const d = fromAngle(a, 1); return Math.abs(d.x) * width(it.box) / 2 + Math.abs(d.y) * height(it.box) / 2; };
    const tail = own?.tail ?? add(cen, fromAngle(s, R)), head = own?.head ?? add(cen, fromAngle(e, R));
    const mid = add(cen, fromAngle((s + e) / 2, R));
    const sweep = sweepThrough(tail, head, mid);
    const r: NewArrow = { tail, head, sweep, step: this.stepOf(l) };
    if (l.arrow) this.plan.arrows.set(l.arrow.id, r); else this.plan.added.push(r);
    // conditions sit outside the circle by the middle of their arc (those below the arrow inside it,
    // or with reagent arrows: coming in before the middle and going out after it)
    // (returns how far out from the circle, or in, the last one reaches)
    const out = (its: Item[], a: number, inward: boolean, from = spacing(bond).conditions * 2) => {
      const rad = fromAngle(a, 1);
      let dist0 = inward ? -from : from;
      for (const it of this.lines(its)) {
        const ext = radial(it, a);
        let c = add(cen, mul(rad, R + dist0 + (inward ? -ext : ext)));
        // (a wide name beside a slanting stretch of the circle: further in, until its corners are clear of the arc too)
        const far = () => Math.hypot(Math.abs(c.x - cen.x) + width(it.box) / 2, Math.abs(c.y - cen.y) + height(it.box) / 2);
        if (inward) for (let t = 0; t < 40 && far() > R - from && dot(sub(c, cen), rad) > 0; t++) { c = sub(c, mul(rad, 0.1 * bond)); dist0 -= 0.1 * bond; }
        for (const x of it.its) this.putText(x, sub(c, centre(it.box)));
        dist0 += (inward ? -1 : 1) * (2 * ext + spacing(bond).stack);
      }
      return Math.abs(dist0);
    };
    const amid = (s + e) / 2;
    if (crowded && l.above.length + l.below.length > 0) {
      // no room outside: what comes in and goes out is written inside under the step's name, the
      // lines one below the other as one block just in from the arc
      const its = this.lines([...l.inside, ...l.above, ...l.below]), gapY = spacing(bond).stack;
      const bw = Math.max(...its.map((it) => width(it.box))), bh = its.reduce((h, it) => h + height(it.box), 0) + gapY * (its.length - 1);
      const rad = fromAngle(amid, 1);
      let c = add(cen, mul(rad, R - spacing(bond).conditions * 2 - (Math.abs(rad.x) * bw + Math.abs(rad.y) * bh) / 2));
      // (further in while it would touch the species at either end of the step)
      const ends = [this.at.get(l.from), this.at.get(l.to)].filter((r): r is Rect => !!r), pad = this.g / 2;
      const hits = (p: Vec) => ends.some((r) => p.x - bw / 2 < r.x2 + pad && p.x + bw / 2 > r.x1 - pad && p.y - bh / 2 < r.y2 + pad && p.y + bh / 2 > r.y1 - pad);
      for (let tries = 0; tries < 16 && hits(c); tries++) c = sub(c, mul(rad, 0.25 * bond));
      let y = c.y - bh / 2;
      for (const it of its) {
        for (const x of it.its) this.putText(x, sub({ x: c.x, y: y + height(it.box) / 2 }, centre(it.box)));
        y += height(it.box) + gapY;
      }
      return;
    }
    // the step's name inside the circle, nearest the arc
    const inner = l.inside.length ? out(l.inside, amid, true) : spacing(bond).conditions * 2;
    const stepRA = l.arrow?.step?.reagentArrows ?? reagentArrows;
    if (stepRA && !crowded) {
      const dirA = Math.sign(e - s) || 1, span = Math.abs(e - s);
      const d = 1.45 * bond;
      const maxDelta = Math.acos(Math.min(1, (R + 0.35 * d) / (R + d)));
      const delta = Math.min(span * 0.34, maxDelta, Math.max(0.28, (1.8 * bond) / R));
      const both = l.above.length > 0 && l.below.length > 0;
      const pt = (a: number, r: number) => add(cen, fromAngle(a, r));
      const owner = l.arrow ? { arrow: l.arrow.id } : { added: this.plan.added.length - 1 };
      if (l.above.length) {
        const touchIn = s + (e - s) * (both ? 0.45 : 0.5), far = touchIn - dirA * delta;
        const tail = pt(far, R + d), head = pt(touchIn, R);
        const tHatIn = fromAngle(touchIn + dirA * (Math.PI / 2), 1);
        const chord = sub(head, tail);
        const sweep = 2 * Math.atan2(cross(chord, tHatIn), dot(chord, tHatIn));
        this.plan.added.push({ tail, head, sweep, small: true, noHead: true, reagentOf: owner });
        out(l.above, far, false, d + 0.35 * bond);
      }
      if (l.below.length) {
        const touchOut = s + (e - s) * (both ? 0.55 : 0.5), far = touchOut + dirA * delta;
        const tail = pt(touchOut, R), head = pt(far, R + d);
        const tHatOut = fromAngle(touchOut + dirA * (Math.PI / 2), 1);
        const chord = sub(head, tail);
        const sweep = 2 * Math.atan2(cross(tHatOut, chord), dot(tHatOut, chord));
        this.plan.added.push({ tail, head, sweep, small: true, reagentOf: owner });
        out(l.below, far, false, d + 0.35 * bond);
      }
    } else {
      out(l.above, amid, false);
      out(l.below, amid, true, inner);
    }
  }

  // ---------------------------------------------------------------- a main route and its branches

  /**
   * A scheme that branches: the main route straight across the page (or down it), each branch
   * beside it. The first species of the main route stays where it is.
   */
  branches(tree: Tree, vertical: boolean, fan: boolean): void {
    const { nodes, links } = this.sh, bond = this.bond;
    const right = { x: 1, y: 0 }, dn = { x: 0, y: 1 };
    const place = layoutTree(tree, links.map((l) => ({ from: l.from, to: l.to })), {
      w: nodes.map((n) => width(n.box)), h: nodes.map((n) => height(n.box)), over: nodes.map((n) => n.over ?? 0), under: nodes.map((n) => n.under ?? 0),
      lenAcross: links.map((l) => this.arrowLength(l, right)), lenDown: links.map((l) => this.arrowLength(l, dn)),
      reachAcross: links.map((l) => { const r = this.reach(l, right); return [r.above, r.below]; }),
      reachDown: links.map((l) => { const r = this.reach(l, dn); return [r.above, r.below]; }),
      textAcross: links.map((l) => this.textWidth(l, right)), textDown: links.map((l) => this.textWidth(l, dn)),
      gap: this.g, rowGap: (fan ? 1.8 : 1.2) * bond,
    }, { vertical, fan });
    const first = tree.runs[0].nodes[0];
    const by = sub(centre(nodes[first].box), place.centres[first]);
    nodes.forEach((_, i) => this.placeNode(i, add(place.centres[i], by)));
    links.forEach((l, i) => { const a = place.arrows[i]; if (a && dist(a.tail, a.head) > 1e-6) this.straight(l, add(a.tail, by), add(a.head, by)); });
  }

  // ---------------------------------------------------------------- branching tree

  tree(forked = false): void {
    const { nodes, links } = this.sh;
    const g = this.g, bond = this.bond;
    // columns: how many steps lead to each node (the longest way)
    const depth = new Map<number, number>();
    const inLinks = (i: number) => links.filter((l) => l.to === i);
    // steps that lead back to an earlier node (a loop) don't count
    const back = new Set<Link>();
    const state = new Map<number, number>();
    const dfs = (i: number) => {
      state.set(i, 1);
      for (const l of links.filter((x) => x.from === i)) {
        if (state.get(l.to) === 1) back.add(l);
        else if (!state.get(l.to)) dfs(l.to);
      }
      state.set(i, 2);
    };
    for (const i of nodes.keys()) if (!state.get(i) && !inLinks(i).length) dfs(i);
    for (const i of nodes.keys()) if (!state.get(i)) dfs(i);
    const depthOf = (i: number): number => {
      if (depth.has(i)) return depth.get(i)!;
      depth.set(i, 0);
      const d = Math.max(0, ...inLinks(i).filter((l) => !back.has(l)).map((l) => depthOf(l.from) + 1));
      depth.set(i, d);
      return d;
    };
    nodes.forEach((_, i) => depthOf(i));
    const cols: number[][] = [];
    // within a column, in the order their first step out of the column before
    const order = [...nodes.keys()].sort((a, b) => depth.get(a)! - depth.get(b)! || nodes[a].box.y1 - nodes[b].box.y1);
    for (const i of order) (cols[depth.get(i)!] ??= []).push(i);
    for (let c = 1; c < cols.length; c++) {
      const prev = cols[c - 1];
      const rank = (i: number) => { const ps = inLinks(i).map((l) => prev.indexOf(l.from)).filter((x) => x >= 0); return ps.length ? ps.reduce((s, x) => s + x, 0) / ps.length : 1e9; };
      cols[c].sort((a, b) => rank(a) - rank(b));
    }
    const right = { x: 1, y: 0 };
    const colHeight = (col: number[]) => col.reduce((s, i) => s + height(nodes[i].box), 0) + (col.length - 1) * 2.4 * bond;
    const tallest = Math.max(...cols.map(colHeight));
    let x = this.origin.x;
    cols.forEach((col, c) => {
      const w = Math.max(...col.map((i) => width(nodes[i].box)));
      if (c > 0) {
        const into = links.filter((l) => col.includes(l.to));
        const len = Math.max(...into.map((l) => this.arrowLength(l, right)), spacing(bond).minArrow);
        x += len + 2 * g;
      }
      let y = this.origin.y + (tallest - colHeight(col)) / 2;
      for (const i of col) {
        const h = height(nodes[i].box);
        this.placeNode(i, { x: x + w / 2, y: y + h / 2 });
        y += h + 2.4 * bond;
      }
      x += w;
    });
    // straight arrows from box to box; a step back to an earlier node goes round underneath
    let all: Rect | null = null;
    for (const r of this.whole.values()) all = union(all, r);
    let below = all!.y2 + 1.2 * bond;
    const reached = new Map<number, Set<number>>(), out = new Map<number, number[]>();
    for (const l of links) if (!back.has(l)) { const o = out.get(l.from); if (o) o.push(l.to); else out.set(l.from, [l.to]); }
    const leads = (from: number, to: number): boolean => {
      let on = reached.get(from);
      if (!on) {
        reached.set(from, (on = new Set([from])));
        for (const i of on) for (const n of out.get(i) ?? []) on.add(n);
      }
      return on.has(to);
    };
    const under = (l: Link, a: Rect, b: Rect) => {
      const y = below + this.reach(l, right).above;
      this.straight(l, { x: centre(a).x, y }, { x: centre(b).x, y });
      below = y + this.reach(l, right).below + 1.2 * bond;
    };
    for (const l of links) {
      const a = this.at.get(l.from)!, b = this.at.get(l.to)!;
      if (back.has(l)) { under(l, a, b); continue; }
      const ca = centre(a), cb = centre(b);
      // a fork: every step out of a structure that leads to several starts at one point beside it
      const fan = forked && links.filter((x) => x.from === l.from && !back.has(x)).length > 1;
      const t0 = fan ? { x: a.x2 + g, y: ca.y } : leave(ca, cb, a, g), t1 = leave(cb, fan ? t0 : ca, b, g);
      if (dist(t0, t1) < bond) continue;
      // (a step past a structure on another way between its two, A to C beside A to B to C, goes round underneath too;
      // one that only brushes the next product of a fork goes straight on to its own)
      if ([...this.whole].some(([i, r]) => i !== l.from && i !== l.to && crossesBox(t0, t1, r, g / 2) && leads(l.from, i) && leads(i, l.to))) { under(l, a, b); continue; }
      this.straight(l, t0, t1);
    }
  }
}

/** Does the line from `p` to `q` pass through box r, or nearer to it than `pad`? */
function crossesBox(p: Vec, q: Vec, r: Rect, pad: number): boolean {
  let lo = 0, hi = 1;
  for (const [from, d, a, b] of [[p.x, q.x - p.x, r.x1 - pad, r.x2 + pad], [p.y, q.y - p.y, r.y1 - pad, r.y2 + pad]]) {
    if (Math.abs(d) < 1e-9) { if (from <= a || from >= b) return false; continue; }
    const u = (a - from) / d, v = (b - from) / d;
    lo = Math.max(lo, Math.min(u, v));
    hi = Math.min(hi, Math.max(u, v));
  }
  return lo < hi - 1e-9;
}

/** Where the line from `p` (inside box r) to `q` leaves r grown by `pad`. */
function leave(p: Vec, q: Vec, r: Rect, pad: number): Vec {
  const d = sub(q, p);
  const rr = { x1: r.x1 - pad, y1: r.y1 - pad, x2: r.x2 + pad, y2: r.y2 + pad };
  let t = 1;
  if (d.x > 0) t = Math.min(t, (rr.x2 - p.x) / d.x); else if (d.x < 0) t = Math.min(t, (rr.x1 - p.x) / d.x);
  if (d.y > 0) t = Math.min(t, (rr.y2 - p.y) / d.y); else if (d.y < 0) t = Math.min(t, (rr.y1 - p.y) / d.y);
  return add(p, mul(d, Math.max(0, t)));
}

const DEFAULT_ARROW: Omit<Arrow, 'id' | 'tail' | 'head'> = {
  headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
};

/**
 * Stored roles with what the live reading (rolesOf) adds to them: text written over or under the
 * arrow since, and starting materials and products drawn in line since, with their + signs. None
 * that any stored step names already: in a catalytic cycle drawn as text, text over a shaft can be
 * another step's species or condition.
 */
function withLater(kept: StepRoles, live: StepRoles, species: Set<string>): StepRoles {
  const known = new Set([...species, ...kept.reactants, ...kept.products, ...kept.above, ...kept.below, ...(kept.plusses ?? []), ...(kept.inside ?? [])]);
  const fresh = (refs: string[], textOnly: boolean) => refs.filter((ref) => (!textOnly || ref[0] === 'c') && !known.has(ref));
  const up = fresh(live.above, true), down = fresh(live.below, true);
  const more = fresh(live.reactants, false), after = fresh(live.products, false);
  const plus = more.length || after.length ? fresh(live.plusses ?? [], false) : [];
  if (!up.length && !down.length && !more.length && !after.length) return kept;
  return {
    ...kept,
    reactants: [...kept.reactants, ...more], products: [...kept.products, ...after],
    above: [...kept.above, ...up], below: [...kept.below, ...down],
    ...(plus.length ? { plusses: [...(kept.plusses ?? []), ...plus] } : {}),
  };
}

/**
 * An arrow's two ends as one pointing forward: an arrow drawn backwards (its head at its tail
 * end) has them swapped, as new arrows are drawn from tail to head. Arrange Scheme and a Smart
 * Scheme's new arrows both copy the first arrow's look through this.
 */
export function forwardHeads(a: Pick<Arrow, 'headStyle' | 'tailStyle'>): Pick<Arrow, 'headStyle' | 'tailStyle'> {
  const backwards = a.headStyle === 'none' && a.tailStyle !== 'none';
  return backwards ? { headStyle: a.tailStyle, tailStyle: a.headStyle } : { headStyle: a.headStyle, tailStyle: a.tailStyle };
}

/** Carry out a layout (one undoable step). New arrows take the look of the scheme's first arrow. */
export function applyArrange(doc: Doc, m: Measure, plan: ArrangePlan, label = 'Arrange Scheme'): number[] {
  const made: number[] = [];
  doc.edit(label, () => {
    const items = schemeItems(doc, m);
    const find = itemFinder(items);
    // (each structure with its repeat brackets, and with the brackets or box drawn round it)
    const move = structureMover(doc), round = shapesRound(doc, items), beside = textBeside(doc, items, round);
    const moveBoxes = stepBoxMover(doc, items, round);
    // (text beside a box goes where the box goes, not to a place of its own as a loose thing of the scheme)
    const withBox = new Set([...beside].flatMap(([ref, ids]) => (plan.shifts.has(ref) ? ids.map((id) => 'c' + id) : [])));
    for (const [ref, d] of plan.shifts) {
      if (withBox.has(ref)) continue;
      if (Math.hypot(d.x, d.y) < 1e-9) continue;
      const it = find(ref);
      if (!it) continue;
      moveShapesRound(doc, round, it, d);
      moveTextBeside(doc, beside, it, d, () => false);
      if (it.atoms.length) move(it.atoms, d, () => atomsShiftedBy(find, plan.shifts, d));
      else if (it.caption !== undefined) { const c = doc.captions.get(it.caption)!; doc.updateCaption(c.id, { x: c.x + d.x, y: c.y + d.y }); }
      else if (it.shape !== undefined) moveItemShape(doc, it.shape, d, atomsShiftedBy(find, plan.shifts, d));
    }
    moveBoxes(plan.shifts);
    const lw = doc.style.lineWidth;
    const first = plan.like !== undefined ? doc.arrows.get(plan.like) : undefined;
    // (an equilibrium's two shafts too, and pointing forward even when the first arrow was drawn
    // backwards, its head at its tail end, as new arrows are drawn from tail to head; #796, from #424)
    const look = first
      ? {
        ...forwardHeads(first), headType: first.headType, line: first.line, headLength: first.headLength, headWidth: first.headWidth,
        ...(first.lineWidth ? { lineWidth: first.lineWidth } : {}), ...(first.color ? { color: first.color } : {}),
        ...(first.equilibrium ? { equilibrium: true } : {}), ...(first.shaftSpacing ? { shaftSpacing: first.shaftSpacing } : {}),
        // (with a kind chosen by hand, as a double shaft set to Reaction, so it stays a reaction step)
        ...(first.kind && !first.sweep && !first.bez?.length ? { kind: first.kind } : {}),
      }
      : newArrowSizes(doc.style);
    for (const [id, a] of plan.arrows) {
      const r = doc.arrows.get(id)!;
      // (a line or an arc as laid out: a Bézier curve the arrow had is left behind, or it would stay curved)
      const patch: Partial<Arrow> = { tail: a.tail, head: a.head, sweep: a.sweep, bez: undefined, ellipse: undefined, step: a.step && { ...a.step, ...(r.step?.manual && sameSides(r.step, a.step, find) ? { manual: true } : {}) } };
      // an arrow that becomes curved can't stay an equilibrium or retrosynthetic arrow's two shafts
      // (nor keep half heads or a retrosynthetic arrow's open (angle) head; a kind chosen by hand stays)
      const reset = !!a.sweep && (r.equilibrium || !!r.shaftSpacing || !['full', 'none'].includes(r.headStyle) || !['full', 'none'].includes(r.tailStyle));
      if (reset) {
        Object.assign(patch, { equilibrium: false, shaftSpacing: undefined, headStyle: 'full', tailStyle: 'none', ...(r.headType === 'angle' ? { headType: 'solid' } : {}) });
      }
      // an arrow drawn backwards (its head at the tail end) keeps pointing the same way (its ends
      // swapped, so a head put at the head end above points the way the old one did)
      // (not one given a head at its head end just above: the planned ends run in reaction order)
      if (!reset && r.headStyle === 'none' && r.tailStyle !== 'none') Object.assign(patch, { tail: a.head, head: a.tail, sweep: -a.sweep });
      doc.updateArrow(id, patch);
    }
    for (const id of plan.removed) doc.removeArrow(id);
    const ids: number[] = [];
    for (const a of plan.added) {
      const small = a.small ? smallHead(look.lineWidth ?? lw, look) : {};
      const owner = a.reagentOf?.arrow ?? (a.reagentOf?.added !== undefined ? ids[a.reagentOf.added] : undefined);
      const r = doc.addArrow({
        ...DEFAULT_ARROW, ...look, ...small, ...(a.small ? { headStyle: (a.noHead ? 'none' : 'full') as Arrow['headStyle'], tailStyle: 'none' as const, line: 'solid' as const } : {}),
        // (a curved or small arrow is never an equilibrium's two shafts, nor half-headed: one full
        // head, as an arrow turned curved gets)
        ...(a.small || a.sweep ? { equilibrium: false, shaftSpacing: undefined, kind: undefined } : {}),
        ...(a.sweep && !a.small ? { headStyle: 'full' as const, tailStyle: 'none' as const, ...(first?.headType === 'angle' ? { headType: 'solid' as const } : {}) } : {}),
        tail: a.tail, head: a.head, sweep: a.sweep, ...(a.step ? { step: a.step } : {}), ...(owner !== undefined ? { reagentFor: owner } : {}),
      });
      ids.push(r.id);
      made.push(r.id);
    }
  });
  return made;
}
