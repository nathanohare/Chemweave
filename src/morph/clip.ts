// SPDX-License-Identifier: MIT
// Part of the reaction animation ported from cdxmorph by Ryan Shenvi (MIT; see scene.ts).
//
// A whole animation: which structures it runs through (read off the scheme's arrows), each
// step's pairing, and the timeline of frames, held at the ends and paused between steps.

import type { Doc, MorphStep } from '../model';
import { startsIn } from './turn-pairing';
export { setTurnMorph } from './turn-pairing';
import type { Rect, Vec } from '../geom';
import type { Renderer } from '../render/renderer';
import { isHidden } from '../live/visible';
import { arrowKind, itemFinder, reactionSteps, schemeItems, plainMeasure, arrowFrame, inFrame, type Item } from '../chem/reaction';
import type { Measure } from '../editor/arrange';
import { sceneOf, type MScene } from './scene';
import { resolve, standsBeside, summary, withMoves, type Mapping, type StepConfig, type StepSummary } from './mapping';
import { frame, type FrameData, type FrameOptions } from './frame';
import { planSwaps, paintFrame, framesBox, type Swaps } from './paint';
import { turnPlan, kekuleShift, kekuleTime, reflectionAxis } from './turn';
import { matchBonds } from './match';
import { MIN_POSE_ATOMS, count3d, setupTurn, guideAt, ringOpenness, type TurnNote } from './rotate';
import { sourceAttr, atomNumbers } from './numbers';

/** The structures an animation runs through, and the arrow (if any) behind each step between them. */
export interface Plan {
  /** Atom ids of each structure in turn: the starting materials, then each step's products. */
  groups: number[][];
  /** The arrow behind step i (groups[i] → groups[i + 1]), or null when read from left to right. */
  arrows: (number | null)[];
  /**
   * Step i is a reaction ('morph'), the same molecule redrawn, an equivalency sign ('turn'), or the
   * move to another reaction drawn on its own ('next': no atom becomes another, the last structure
   * fades out and the next reaction's starting material fades in).
   */
  kinds: StepKind[];
  /** The 3-D pose drawn above each structure, which says how it turns (atom ids), or null. */
  poses: (number[] | null)[];
  /**
   * Atom ids of the structures drawn above or below the plan's arrows (a catalyst, a reagent):
   * no step of their own, but part of the scheme as drawn (the Whole Scheme style shows them).
   */
  still?: number[];
  /** The captions above or below the plan's arrows: their conditions. */
  texts?: number[];
  /**
   * Turn steps whose two structures an equivalency sign actually joins (`signs[i]` for step i):
   * a structure split off on its own only because a sign is elsewhere on its side (A + B = B′)
   * is not a redrawing. Left out when no step is joined so.
   */
  signs?: boolean[];
  /**
   * Atom ids that come in with step i as a new reagent for the reaction after it (A → B, then B + C → D:
   * C, in the step that makes B): on screen from then on, but not made by that step.
   */
  brought?: { [step: number]: number[] };
  /**
   * Atom ids on screen when step i starts that its arrow doesn't start from (A → B + C, then B → D: C, in the
   * second step): they fade out, and none of them becomes an atom of what the step makes.
   */
  aside?: { [step: number]: number[] };
}

export type StepKind = 'morph' | 'turn' | 'next';

/** Longest line that still counts as one bar of an equivalency sign, and how close its bars sit. */
const SIGN_BAR = 25, SIGN_GAP = 8;

/**
 * Centres of equivalency signs: two or more short parallel bars stacked close together (lines, or
 * arrows with no heads, as ChemDraw writes them). There is no object for the sign itself.
 */
export function equivSigns(doc: Doc): Vec[] {
  const mids: (Vec & { turn: number })[] = [];
  const bar = (x1: number, y1: number, x2: number, y2: number) => {
    const L = Math.hypot(x2 - x1, y2 - y1);
    if (L > 1e-6 && L <= SIGN_BAR) mids.push({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, turn: Math.atan2(y2 - y1, x2 - x1) });
  };
  for (const r of doc.arrows.values()) if (!isHidden(r) && r.headStyle === 'none' && r.tailStyle === 'none' && !r.sweep) bar(r.tail.x, r.tail.y, r.head.x, r.head.y);
  for (const sh of doc.shapes.values()) if (sh.kind === 'line' && !isHidden(sh)) bar(sh.x1, sh.y1, sh.x2, sh.y2);
  // (parallel to within 10 degrees, whichever way each was drawn: a plus sign drawn as two crossing lines is none)
  const parallel = (a: { turn: number }, b: { turn: number }) => Math.abs(Math.sin(a.turn - b.turn)) <= Math.sin(Math.PI / 18);
  const out: Vec[] = [];
  const used = new Set<number>();
  mids.forEach((a, i) => {
    if (used.has(i)) return;
    const grp = [a], here = [i];
    mids.forEach((b, j) => {
      if (j === i || used.has(j)) return;
      if (Math.abs(a.x - b.x) < SIGN_GAP && Math.abs(a.y - b.y) < 2 * SIGN_GAP && parallel(a, b)) { grp.push(b); here.push(j); }
    });
    if (grp.length >= 2) { here.forEach((j) => used.add(j)); out.push({ x: grp.reduce((s, p) => s + p.x, 0) / grp.length, y: grp.reduce((s, p) => s + p.y, 0) / grp.length }); }
  });
  return out;
}

/** Structures carrying 3-D coordinates, each matched to the drawing below it in the same column. */
function posesOf(doc: Doc, frags: Item[], overlap = 0.45): { guides: Map<string, number[]>; poses: Set<string> } {
  const is3d = (it: Item) => it.atoms.filter((a) => doc.atoms.get(a)?.xyz).length >= MIN_POSE_ATOMS;
  const guides = new Map<string, number[]>();
  const poses = new Set<string>();
  for (const p of frags) {
    if (!is3d(p)) continue;
    let best: Item | null = null;
    for (const d of frags) {
      if (d === p || is3d(d) || d.box.y1 <= p.box.y2 || guides.has(d.ref)) continue;
      const share = Math.min(p.box.x2, d.box.x2) - Math.max(p.box.x1, d.box.x1);
      const frac = share / Math.max(1e-6, Math.min(p.box.x2 - p.box.x1, d.box.x2 - d.box.x1));
      if (frac >= overlap && (!best || d.box.y1 < best.box.y1)) best = d;
    }
    if (best) { guides.set(best.ref, p.atoms); poses.add(p.ref); }
  }
  return { guides, poses };
}

/** Pairs of structures an equivalency sign joins, left to right along its row. */
function signLinks(doc: Doc, drawn: Item[]): Set<string> {
  const out = new Set<string>();
  for (const c of equivSigns(doc)) {
    const row = drawn.filter((it) => it.box.y1 - 12 <= c.y && c.y <= it.box.y2 + 12);
    const left = row.filter((it) => it.box.x2 <= c.x), right = row.filter((it) => it.box.x1 >= c.x);
    if (!left.length || !right.length) continue;
    const a = left.reduce((x, y) => (y.box.x2 > x.box.x2 ? y : x)), b = right.reduce((x, y) => (y.box.x1 < x.box.x1 ? y : x));
    out.add(a.ref + '>' + b.ref);
  }
  return out;
}

/**
 * Structures an electron-pushing (curved) arrow joins: one whose tail is on one structure and head
 * on another (or in the gap between them) says they react together. Ends are read from what the
 * arrow is stuck to, or else the nearest atom within a bond length.
 */
function mechanismLinks(doc: Doc, drawn: Item[]): Map<string, Set<string>> {
  const owner = new Map<number, string>();
  for (const it of drawn) for (const a of it.atoms) owner.set(a, it.ref);
  const reach = doc.style.bondLength;
  const at = (p: Vec, pin: { ref: number[] } | undefined): string[] => {
    if (pin?.ref.length) return [...new Set(pin.ref.map((a) => owner.get(a)).filter((r): r is string => !!r))];
    let best: string | undefined, bestD = reach;
    for (const [id, ref] of owner) {
      const a = doc.atoms.get(id);
      if (!a) continue;
      const d = Math.hypot(a.x - p.x, a.y - p.y);
      if (d < bestD) { bestD = d; best = ref; }
    }
    return best ? [best] : [];
  };
  const out = new Map<string, Set<string>>();
  const join = (a: string, b: string) => {
    if (a === b) return;
    if (!out.has(a)) out.set(a, new Set());
    if (!out.has(b)) out.set(b, new Set());
    out.get(a)!.add(b); out.get(b)!.add(a);
  };
  for (const r of doc.arrows.values()) {
    // (only one that pushes electrons, with a head at either end: not a plain curved line, an equilibrium's or a reaction's curved arrow)
    if (r.step || !(r.sweep || r.bez?.length) || isHidden(r) || r.equilibrium || (r.headStyle === 'none' && r.tailStyle === 'none') || arrowKind(r) !== 'mechanism') continue;
    const from = at(r.tail, r.pin?.tail), to = at(r.head, r.pin?.head);
    const ends = [...from, ...to];
    for (const a of ends) for (const b of ends) join(a, b);
  }
  return out;
}

/**
 * What to animate. With an arrow, just that step. Otherwise the scheme is followed from its first
 * step along the structures each step shares with the next (a later step may bring in a new
 * starting material); with no reaction arrows, the structures are taken from left to right.
 * An equivalency sign between two structures makes a turn. A structure with 3-D coordinates drawn
 * above another is that one's pose, not a step of its own. `atoms` keeps only the structures with
 * a selected atom.
 */
export function planOf(doc: Doc, opts: { arrow?: number; atoms?: Set<number>; measure?: Measure } = {}): Plan {
  const m = opts.measure ?? plainMeasure(doc);
  const items = schemeItems(doc, m);
  const find = itemFinder(items);
  const frags = items.filter((it) => it.atoms.length && it.caption === undefined && it.shape === undefined);
  const { guides, poses } = posesOf(doc, frags);
  const drawn = frags.filter((it) => !poses.has(it.ref));
  const links = signLinks(doc, drawn);
  const linked = (a: Item, b: Item) => links.has(a.ref + '>' + b.ref) || links.has(b.ref + '>' + a.ref);
  const centre = (it: Item): Vec => ({ x: (it.box.x1 + it.box.x2) / 2, y: (it.box.y1 + it.box.y2) / 2 });
  const wanted = (it: Item) => !opts.atoms || it.atoms.some((a) => opts.atoms!.has(a));

  /**
   * One side of an arrow as the groups it is shown in: all its structures together, or, where an
   * equivalency sign joins some (A + B = B′ → P), all of them with the first drawing of each, then
   * with each redrawn one in place of its drawing before the sign (A + B, then A + B′). `made`: the
   * products, whose redrawing starts at once; a starting material's ends at the arrow.
   */
  const turned = (its: Item[], made: boolean, dir: Vec): Item[][] => {
    const along = (it: Item) => { const c = centre(it); return c.x * dir.x + c.y * dir.y; };
    const chains: Item[][] = [];
    for (const it of [...its].sort((a, b) => along(a) - along(b))) {
      const c = chains.find((k) => linked(k[k.length - 1], it));
      if (c) c.push(it); else chains.push([it]);
    }
    const n = chains.reduce((m, c) => Math.max(m, c.length), 1);
    if (n < 2) return [its];
    return Array.from({ length: n }, (_, f) => chains.map((c) => c[made ? Math.min(f, c.length - 1) : Math.max(0, f - (n - c.length))]));
  };
  const side = (refs: string[], dir: Vec, made: boolean): Item[][] => {
    const seen = new Set<string>();
    const its: Item[] = [];
    for (const ref of refs) {
      const it = find(ref);
      if (!it || !it.atoms.length || seen.has(it.ref) || poses.has(it.ref) || !wanted(it)) continue;
      seen.add(it.ref);
      its.push(it);
    }
    return its.length ? turned(its, made, dir) : [];
  };
  // (the reaction steps as the scheme reader finds them, read once)
  const read = reactionSteps(doc, items);
  const steps = read
    .map(({ arrow, roles }) => {
      const L = Math.hypot(arrow.head.x - arrow.tail.x, arrow.head.y - arrow.tail.y) || 1;
      const dir = { x: (arrow.head.x - arrow.tail.x) / L, y: (arrow.head.y - arrow.tail.y) / L };
      return { arrow: arrow.id, r: side(roles.reactants, dir, false), p: side(roles.products, dir, true) };
    })
    .filter((s) => s.r.length && s.p.length);

  // A starting material the scheme reader leaves out because no + sign joins it to the others
  // (an enol drawn beside the ketone it attacks, curved arrows between them): any structure that
  // no arrow claims, before the arrow's tail, and joined to a starting material by a curved arrow
  // or drawn in line with them, belongs with them. Kept in reading order along the arrow.
  const claimed = new Set(read.flatMap(({ roles }) => [...roles.reactants, ...roles.products, ...roles.above, ...roles.below]));
  const mech = mechanismLinks(doc, drawn);
  // (what an earlier arrow made, with a curved arrow to this one's starting material, reacts here too: A → B + C, then B + C → D)
  // (only what the same arrow made with it, and not where the person chose what this arrow uses)
  const madeWith = new Map<string, string[][]>();
  for (const { roles } of read) for (const ref of roles.products) { const l = madeWith.get(ref); if (l) l.push(roles.products); else madeWith.set(ref, [roles.products]); }
  const reach = 4.5 * doc.style.bondLength;
  for (const s of steps) {
    if (s.r.length !== 1) continue;
    const r = doc.arrows.get(s.arrow);
    if (!r) continue;
    const f = arrowFrame(r);
    const g = s.r[0], sibling = (ref: string) => !r.step?.manual && !!madeWith.get(ref)?.some((l) => g.some((x) => l.includes(x.ref)));
    for (let more = true; more;) {
      more = false;
      for (const it of drawn) {
        if ((claimed.has(it.ref) && !sibling(it.ref)) || s.p.flat().includes(it) || g.includes(it) || !wanted(it)) continue;
        const sp = inFrame(f, it.box);
        if ((sp.t1 + sp.t2) / 2 >= 0) continue;
        const byArrow = g.some((x) => mech.get(x.ref)?.has(it.ref));
        const inLine = sp.s1 <= 0 && sp.s2 >= 0 && g.some((x) => {
          const q = inFrame(f, x.box);
          return Math.max(0, q.t1 - sp.t2, sp.t1 - q.t2) <= reach;
        });
        if (!byArrow && (!inLine || claimed.has(it.ref))) continue;
        g.push(it);
        claimed.add(it.ref);
        more = true;
      }
    }
    if (g.length > 1) g.sort((a, b) => { const p = centre(a), q = centre(b); return (p.x - q.x) * f.u.x + (p.y - q.y) * f.u.y; });
    // (one taken in this way across an equivalency sign is a redrawing, as `side` has them)
    s.r = turned(g, false, f.u);
  }
  // A product redrawn (P = P′) that the scheme reader leaves out, as it leaves out anything past the
  // first product with no + sign: a structure joined to a product by an equivalency sign that no arrow
  // claims, or that only starts the next step (A → P = P′ → Q).
  const starts = new Set(read.flatMap(({ roles }) => roles.reactants));
  for (const { roles } of read) for (const ref of [...roles.products, ...roles.above, ...roles.below]) starts.delete(ref);
  for (const s of steps) {
    const r = doc.arrows.get(s.arrow);
    if (!r) continue;
    const g = [...new Set(s.p.flat())], n = g.length, f = arrowFrame(r), u = f.u;
    // (past the arrow's head, where products are: one drawn before it is no product of this arrow)
    const past = (it: Item) => { const p = inFrame(f, it.box); return (p.t1 + p.t2) / 2 > f.length; };
    for (let i = 0; i < g.length; i++) {
      for (const it of drawn) {
        if ((claimed.has(it.ref) && !starts.has(it.ref)) || s.r.flat().includes(it) || g.includes(it) || !wanted(it) || !linked(g[i], it) || !past(it)) continue;
        g.push(it);
        claimed.add(it.ref);
      }
    }
    if (g.length > n) s.p = turned(g, true, u);
  }

  const groups: Item[][] = [];
  const arrows: (number | null)[] = [];
  const kinds: StepKind[] = [];
  const brought: { [step: number]: number[] } = {}, aside: { [step: number]: number[] } = {};
  // (steps put before the first one since `brought` and `aside` were written)
  let earlier = 0;
  const add = (g: Item[], kind: StepKind, arrow: number | null) => {
    if (groups.length) { arrows.push(arrow); kinds.push(kind); }
    groups.push(g);
  };
  const atomsOf = (g: Item[]) => g.flatMap((it) => it.atoms);
  const shares = (x: number[], y: number[]) => { const ys = new Set(y); return x.some((a) => ys.has(a)); };
  const within = (x: number[], y: number[]) => { const ys = new Set(y); return x.length > 0 && x.every((a) => ys.has(a)); };
  const same = (x: Item[], y: Item[]) => { const a = atomsOf(x), b = atomsOf(y); return a.length === b.length && a.every((v) => b.includes(v)); };
  /** Each structure's set of redrawings: those that equivalency signs join, over others between them too (B = B′ = B″). Worked out once. */
  let sets: Map<string, string> | undefined;
  const redrawingsOf = (a: Item): string => {
    if (!sets) {
      const next = new Map<string, string[]>();
      for (const l of links) { const [x, y] = l.split('>'); for (const [p, q] of [[x, y], [y, x]]) { const at = next.get(p); if (at) at.push(q); else next.set(p, [q]); } }
      sets = new Map();
      for (const first of next.keys()) {
        if (sets.has(first)) continue;
        sets.set(first, first);
        // bounded: each structure is put in a set once
        for (const todo = [first]; todo.length;) for (const x of next.get(todo.pop()!) ?? []) if (!sets.has(x)) { sets.set(x, first); todo.push(x); }
      }
    }
    return sets.get(a.ref) ?? a.ref;
  };
  /** Whether an equivalency sign joins each structure of one group to one of the other. (What stands beside a redrawn structure, the same on both sides of the step, is no part of the turn.) */
  const redrawn = (g: Item[], h: Item[]) => {
    const from = g.filter((it) => !h.includes(it)), to = h.filter((it) => !g.includes(it));
    return from.length > 0 && from.length === to.length && from.every((a) => to.some((b) => redrawingsOf(a) === redrawingsOf(b)));
  };
  const done = () => {
    const out: Plan = { groups: groups.map(atomsOf), arrows, kinds, poses: groups.map((g) => (g.length === 1 ? guides.get(g[0].ref) ?? null : null)) };
    const signs = kinds.map((k, i) => {
      if (k !== 'turn') return false;
      return redrawn(groups[i], groups[i + 1]);
    });
    if (signs.some(Boolean)) out.signs = signs;
    // the structures above and below the arrows taken, that no step takes (with `atoms`, only those picked)
    const used = new Set(arrows), taken = new Set(groups.flat().map((it) => it.ref));
    const still = new Set<number>(), texts = new Set<number>();
    for (const { arrow, roles } of read) {
      if (!used.has(arrow.id)) continue;
      for (const ref of [...roles.above, ...roles.below]) {
        const it = find(ref);
        if (it?.caption !== undefined) texts.add(it.caption);
        if (it && it.atoms.length && !taken.has(it.ref) && !poses.has(it.ref) && wanted(it)) for (const a of it.atoms) still.add(a);
      }
    }
    if (still.size) out.still = [...still];
    const moved = (of: { [step: number]: number[] }) => Object.fromEntries(Object.entries(of).map(([k, ids]) => [Number(k) + earlier, ids]));
    if (Object.keys(brought).length) out.brought = moved(brought);
    if (Object.keys(aside).length) out.aside = moved(aside);
    if (texts.size) out.texts = [...texts];
    return out;
  };

  if (opts.arrow !== undefined) {
    const s = steps.find((x) => x.arrow === opts.arrow);
    if (!s) return { groups: [], arrows: [], kinds: [], poses: [] };
    s.r.forEach((g) => add(g, 'turn', null));
    s.p.forEach((g, i) => add(g, i ? 'turn' : 'morph', i ? null : s.arrow));
    return done();
  }
  if (steps.length) {
    const produced = steps.flatMap((s) => s.p.flatMap(atomsOf));
    let cur: number | null = steps.findIndex((s) => !s.r.some((g) => shares(atomsOf(g), produced)));
    if (cur < 0) cur = 0;
    const seen = new Set<number>();
    // the previous step's arrow while its product waits to be replaced by the next step's starting
    // materials (which may add a new one); null once the products are in
    let pending: number | null = null;
    // the first step of a reaction of its own, after another chain ended
    let fresh = false;
    // the last step's products were all shown, with a by-product the next step doesn't take
    let spare = false;
    // the last step's products
    let products: number[] = [];
    while (cur !== null && !seen.has(cur)) {
      seen.add(cur);
      const s = steps[cur];
      if (!groups.length) s.r.forEach((g) => add(g, 'turn', null));
      else {
        const last = groups[groups.length - 1];
        const at = s.r.findIndex((g) => same(g, last));
        // (the last step's products already on screen hold this starting material, with a by-product beside it:
        // not added again, so this step morphs on from them and the by-product goes as it does)
        const shown = at < 0 && !fresh && pending === null && within(atomsOf(s.r[0]), atomsOf(last));
        // (one that also holds a new reagent, A -> B + C then B + E -> F: C doesn't become E, so B + C fade to
        // B + E, as for a reaction of its own, and the step's arrow then turns them into F)
        // (what the step before didn't make came as a new reagent)
        if (at < 0 && !shown && !fresh && !spare && pending !== null) {
          const made = new Set(products), extra = atomsOf(s.r[0]).filter((a) => !made.has(a));
          if (made.size && extra.length) brought[kinds.length] = extra;
        }
        // (A → B = B′ then B → D: B′ goes back to B, the same structure redrawn, it does not make way for it)
        if (at < 0 && !shown) add(s.r[0], pending === null && redrawn(last, s.r[0]) ? 'turn' : fresh || spare ? 'next' : 'morph', pending);
        if (shown) {
          const from = new Set(atomsOf(s.r[0])), beside = atomsOf(last).filter((a) => !from.has(a));
          if (beside.length) aside[kinds.length] = beside;
        }
        s.r.slice(at < 0 ? 1 : at + 1).forEach((g) => add(g, 'turn', null));
      }
      pending = null;
      fresh = false;
      spare = false;
      let nxt: number | null = null;
      const prod = s.p.flatMap(atomsOf);
      products = prod;
      for (let k = 0; k < steps.length; k++) if (!seen.has(k) && steps[k].r.some((g) => shares(atomsOf(g), prod))) { nxt = k; break; }
      // (the products wait for the next step's starting materials only when those hold all of them: the
      // product with a new reagent; a by-product the next step doesn't take, A -> B + C then B -> D, is shown)
      spare = nxt !== null && !within(atomsOf(s.p[s.p.length - 1]), steps[nxt].r.flatMap(atomsOf));
      if (nxt === null || s.p.length > 1 || spare) s.p.forEach((g, i) => add(g, i ? 'turn' : 'morph', i ? null : s.arrow));
      else pending = s.arrow;
      if (nxt === null) {
        // a reaction of its own after the chain ends (sharing no structure with it): its chain
        // follows, from its first step, rather than being left out; it is reached by a 'next'
        // step, not by a made-up reaction from this chain's product (review F646)
        const left = steps.map((_, k) => k).filter((k) => !seen.has(k));
        const made = left.flatMap((k) => steps[k].p.flatMap(atomsOf));
        nxt = left.find((k) => !steps[k].r.some((g) => shares(atomsOf(g), made))) ?? left[0] ?? null;
        fresh = nxt !== null;
      }
      cur = nxt;
    }
    // structures an equivalency sign joins to either end of the scheme
    const used = new Set(groups.flat().map((it) => it.ref));
    for (let more = true; more;) {
      more = false;
      const first = groups[0], last = groups[groups.length - 1];
      for (const it of drawn) {
        if (used.has(it.ref) || !wanted(it)) continue;
        if (first.length === 1 && links.has(it.ref + '>' + first[0].ref)) {
          groups.unshift([it]); arrows.unshift(null); kinds.unshift('turn'); earlier++; used.add(it.ref); more = true; break;
        }
        if (last.length === 1 && links.has(last[0].ref + '>' + it.ref)) {
          add([it], 'turn', null); used.add(it.ref); more = true; break;
        }
      }
    }
    return done();
  }
  // no scheme: every structure, left to right
  const row = drawn.filter(wanted).sort((x, y) => centre(x).x - centre(y).x);
  row.forEach((it, i) => add([it], i && linked(row[i - 1], it) ? 'turn' : 'morph', null));
  return done();
}

/** A saved pairing (atom ids) as the matcher's settings (atom keys), leaving out atoms not in either structure. */
export function configOf(m: MorphStep | undefined, A: MScene, B: MScene): StepConfig {
  if (!m) return {};
  const inA = (id: number) => A.nodes.has(String(id));
  const inB = (id: number) => B.nodes.has(String(id));
  const cfg: StepConfig = {};
  const pairs = (m.pairs ?? []).filter(([a, b]) => inA(a) && inB(b)).map(([a, b]) => [String(a), String(b)] as [string, string]);
  if (pairs.length) cfg.pairs = pairs;
  if (m.exact && pairs.length) cfg.exact = true;
  const shifts = (m.shifts ?? []).filter((s) => s.every(inA)).map((s) => s.map(String) as [string, string, string]);
  if (shifts.length) cfg.shifts = shifts;
  const slides = (m.slides ?? []).filter(([s, t]) => [...s, ...t].every(inA))
    .map(([s, t]) => [s.map(String), t.map(String)] as [[string, string], [string, string]]);
  if (slides.length) cfg.slides = slides;
  return cfg;
}

/** How many left-out pairs, shifts and slides leftOut names, each in its own sentence. */
const NAMED_STRAYS = 3;
/** Notes on what was left out: the first few in words, the rest counted (a mapping file can hold hundreds). */
function firstFew(notes: string[]): string[] {
  const more = notes.length - NAMED_STRAYS;
  return more > 0 ? [...notes.slice(0, NAMED_STRAYS), `${more} more ${more === 1 ? 'is' : 'are'} left out the same way.`] : notes;
}

/**
 * What configOf leaves out of a saved pairing because it names an atom of the drawing in the wrong
 * structure (a shift or slide naming an atom of the product, as a mapping file can), in words;
 * undefined when nothing is. Atoms not in the drawing at all (deleted since) are not counted.
 */
export function leftOut(m: MorphStep | undefined, A: MScene, B: MScene, inDrawing: (id: number) => boolean): string | undefined {
  if (!m) return undefined;
  const n = (sc: MScene, id: number) => sc.nameOf(String(id));
  const stray = (ids: number[], sc: MScene) => ids.find((id) => !sc.nodes.has(String(id)) && inDrawing(id));
  const notes: string[] = [];
  for (const [a, b] of m.pairs ?? []) {
    if (!inDrawing(a) || !inDrawing(b)) continue;
    const x = stray([a], A);
    if (x !== undefined) { notes.push(`Pair ${n(A, a)}–${n(B, b)}: atom ${n(A, x)} is not in the starting structure, so the pair is left out.`); continue; }
    const y = stray([b], B);
    if (y !== undefined) notes.push(`Pair ${n(A, a)}–${n(B, b)}: atom ${n(B, y)} is not in the product, so the pair is left out.`);
  }
  for (const s of m.shifts ?? []) {
    const x = stray(s, A);
    if (x !== undefined) notes.push(`Shift ${n(A, s[0])}–${n(A, s[1])} → ${n(A, s[2])}: atom ${n(A, x)} is not in the starting structure, so the shift is left out.`);
  }
  for (const [s, t] of m.slides ?? []) {
    const x = stray([...s, ...t], A);
    if (x !== undefined) notes.push(`Slide ${n(A, s[0])}–${n(A, s[1])} → ${n(A, t[0])}–${n(A, t[1])}: atom ${n(A, x)} is not in the starting structure, so the slide is left out.`);
  }
  return notes.length ? firstFew(notes).join(' ') : undefined;
}

export interface Timing {
  /** Seconds of movement over the whole clip (shared between the steps). */
  duration: number;
  fps: number;
  /** Seconds held still on the first and last structures. */
  hold: number;
  /** Seconds held on each structure in between. */
  pause: number;
  ease: 'smoothstep' | 'linear';
  /** Play forwards then backwards (a seamless loop). */
  bounce: boolean;
}

/** cdxmorph's defaults. */
export const DEFAULT_TIMING: Timing = { duration: 3.2, fps: 24, hold: 0.4, pause: 0, ease: 'smoothstep', bounce: false };

/** A GIF stores delays in hundredths of a second: the delay a rate really gets, in ms. */
export const gifDelayMs = (fps: number): number => Math.max(10, Math.round(100 / Math.max(1e-6, fps)) * 10);
/** The rate that delay plays at (25 for 24). */
export const gifRate = (fps: number): number => 1000 / gifDelayMs(fps);

const EASE = {
  smoothstep: (u: number) => u * u * (3 - 2 * u),
  linear: (u: number) => u,
};

/** Every frame's (step, t): holds, each step's eased movement, pauses, and the way back for a bounce. */
export function timeline(steps: number, tm: Timing, rate: number): [number, number][] {
  if (!steps) return [];
  const nHold = Math.round(tm.hold * rate);
  const nMid = Math.round(tm.pause * rate);
  const nCore = Math.max(2 * steps, Math.round(tm.duration * rate));
  const base = Math.floor(nCore / steps), rem = nCore % steps;
  const f = EASE[tm.ease];
  const out: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const per = Math.max(2, base + (i < rem ? 1 : 0));
    const head = i === 0 ? nHold : nMid;
    for (let k = 0; k < head; k++) out.push([i, 0]);
    for (let k = 0; k < per; k++) out.push([i, f(k / (per - 1))]);
    if (i === steps - 1) for (let k = 0; k < nHold; k++) out.push([i, 1]);
  }
  if (tm.bounce) out.push(...out.slice(1, -1).reverse());
  return out;
}

export interface Step {
  A: MScene;
  B: MScene;
  map: Mapping;
  opt: FrameOptions;
  swaps: Swaps;
  arrow: number | null;
  kind: StepKind;
  /** A turn measured in 3-D: by how much, and how it was paired. */
  turn?: TurnNote;
  /** For a turn measured in 3-D, what it was measured from, so a new pairing can measure it again. */
  solid?: SolidFrom;
  error?: string;
  /** `error` says what leftOut left out of the saved pairing, and some of the saved pairs, shifts or slides were used: the step is not paired wholly automatically. */
  kept?: boolean;
  /** `kept`, and the saved pairing is "your pairs only" (exact): the atoms it does not name stay unpaired, not paired automatically. */
  keptExact?: boolean;
  /** `error` says why the rotation could not be measured in 3-D (a solid turn was tried), so the atoms are carried across the page instead. */
  flat?: boolean;
  /** The structures have too many atoms to be paired automatically: the pairs chosen by hand, and those outward from them along the bonds, are used. */
  large?: boolean;
}

/** The second drawing of a turn step as drawn (before it is laid over the first), and the 3-D poses above the two, if any. */
export interface SolidFrom { Bdrawn: MScene; SA: MScene | null; SB: MScene | null }

/**
 * A turn measured in 3-D with the pairs given (or, with none, paired from the poses): the second
 * structure laid over the first, the pairing, and the guide that places the atoms along the way.
 * Throws when the turn can't be measured. Shifts and slides have no part in it, so one that doesn't fit
 * doesn't stop it: `left` says which.
 */
export function solidTurn(A: MScene, from: SolidFrom, cfg: StepConfig): { B: MScene; map: Mapping; opt: FrameOptions; turn: TurnNote; left: string[] } {
  const { Bdrawn, SA, SB } = from;
  const given = cfg.pairs?.length || [...A.nodes.keys()].some((k) => Bdrawn.nodes.has(k)) ? resolve({ ...cfg, shifts: undefined, slides: undefined }, A, Bdrawn, true).nmap : undefined;
  // (a by-product beside the structure that turns is no part of the turn: it fades where it stands)
  const beside = standsBeside(A, (cfg.pairs ?? []).map(([a]) => a));
  const { setup, B } = setupTurn(beside.size ? A.without(beside) : A, Bdrawn, SA && SB ? SA : null, SA && SB ? SB : null, given);
  const map: Mapping = { nmap: setup.pairs, bmap: matchBonds(A, B, setup.pairs), shifts: new Map(), slides: [] };
  const G = setup.guide;
  const opt: FrameOptions = { place: (t) => guideAt(G, t), openness: ringOpenness(A, B, setup.pairs) };
  const moves = movesOf(cfg), left = [...tooManyMoves(cfg, moves.length), ...moves.map((m) => messageOf(() => withMoves(m, A, B, setup.pairs))).filter((why) => why !== undefined)];
  return { B, map, opt, turn: setup.note, left: firstFew(left) };
}

/** Each structure laid over the one before it, by the centre of the atoms they pair. */
function align(prev: MScene, next: MScene, map: Mapping): MScene {
  let dx: number, dy: number;
  const pairs = [...map.nmap].filter(([a, b]) => prev.nodes.has(a) && next.nodes.has(b));
  if (pairs.length) {
    dx = dy = 0;
    for (const [a, b] of pairs) {
      const p = prev.nodes.get(a)!.p, q = next.nodes.get(b)!.p;
      dx += p.x - q.x; dy += p.y - q.y;
    }
    dx /= pairs.length; dy /= pairs.length;
  } else {
    const p = prev.extent(), n = next.extent();
    dx = (p.x1 + p.x2 - n.x1 - n.x2) / 2;
    dy = (p.y1 + p.y2 - n.y1 - n.y2) / 2;
  }
  return next.translated(dx, dy);
}

/**
 * Whether step i's pairing is kept in the drawing: on its arrow, or, for a step across an
 * equivalency sign (which is only lines), on the structure after it.
 */
export function keepsMorph(plan: Plan, i: number): boolean {
  return plan.arrows[i] !== null || (plan.kinds[i] === 'turn' && !!plan.groups[i + 1]?.length);
}

/** The atoms turn step i's pairing is kept on: its second group's, without a structure that only stands beside the redrawn one (the same in both groups). */
export function turnedAtoms(plan: Plan, i: number): number[] {
  const before = new Set(plan.groups[i]);
  const own = (plan.groups[i + 1] ?? []).filter((id) => !before.has(id));
  return own.length ? own : plan.groups[i + 1] ?? [];
}

/** Step i's pairing as kept in the drawing (on its arrow, or on a turn step's second structure). */
export function savedMorph(doc: Doc, plan: Plan, i: number): MorphStep | undefined {
  const arrow = plan.arrows[i];
  if (arrow !== null) return doc.arrows.get(arrow)?.morph;
  if (plan.kinds[i] !== 'turn') return undefined;
  // (another step's can be kept on the same structure, as in B₀ = B = B′ with a turn back to B: that one starts from atoms this step hasn't)
  const from = new Set(plan.groups[i]);
  for (const id of turnedAtoms(plan, i)) { const m = doc.atoms.get(id)?.turnMorph; if (m && startsIn(m, from)) return m; }
  // (a turn back over a sign, B = B′ then B′ → B, goes the way it came unless it has a pairing of its own)
  const same = (g: number[], h: number[]) => g.length === h.length && g.every((a) => h.includes(a));
  for (let j = i - 1; j >= 0; j--) {
    if (plan.kinds[j] !== 'turn' || !same(plan.groups[j], plan.groups[i + 1]) || !same(plan.groups[j + 1], plan.groups[i])) continue;
    const out = savedMorph(doc, plan, j);
    return out?.pairs?.length ? { pairs: out.pairs.map(([a, b]) => [b, a]), ...(out.exact ? { exact: true } : {}) } : undefined;
  }
  return undefined;
}

/**
 * A step whose atoms move across the page (not turned in 3-D): the product laid over the start by this pairing, and
 * how its frames turn, change Kekulé structure and flip. As buildSteps makes such a step, and Edit Pairing for a turn
 * that could not be measured in 3-D with the pairs typed.
 */
export function flatFit(A: MScene, Bdrawn: MScene, map: Mapping): { B: MScene; opt: FrameOptions } {
  const B = align(A, Bdrawn, map);
  const turn = turnPlan(A, B, map.nmap);
  const kek = kekuleShift(A, B, map.nmap, map.bmap);
  return { B, opt: { turn, kekule: kek.size ? [kek, kekuleTime(A, kek, turn)] : null, flip: reflectionAxis(A, B, map.nmap) } };
}

/** How many saved shifts and slides that don't fit the pairing made without them are tried with one of their own: that means pairing the step again for each. */
const TRIED_MOVES = 3;

/** How many shifts and slides of a saved pairing that doesn't fit are looked at one by one: far more than a step has, and a damaged file can list any number. */
const MOST_MOVES = 200;

/** The shifts and slides of a saved pairing, each as settings of its own, no more than MOST_MOVES; and settings put together. */
const movesOf = (cfg: StepConfig): StepConfig[] => [...(cfg.shifts ?? []).slice(0, MOST_MOVES).map((s): StepConfig => ({ shifts: [s] })), ...(cfg.slides ?? []).slice(0, MOST_MOVES).map((s): StepConfig => ({ slides: [s] }))].slice(0, MOST_MOVES);
/** What is said when there are more than that. */
const tooManyMoves = (cfg: StepConfig, tried: number): string[] => (tried >= MOST_MOVES && (cfg.shifts?.length ?? 0) + (cfg.slides?.length ?? 0) > tried ? [`The saved pairing has more than ${MOST_MOVES} shifts and slides: only the first ${MOST_MOVES} are used.`] : []);
const withMove = (c: StepConfig, m: StepConfig): StepConfig => ({ ...c, shifts: [...(c.shifts ?? []), ...(m.shifts ?? [])], slides: [...(c.slides ?? []), ...(m.slides ?? [])] });
const messageOf = (run: () => unknown): string | undefined => { try { run(); return undefined; } catch (e) { return (e as Error).message; } };

/**
 * A saved pairing that failed (with `failed`), without the shifts and slides that no longer fit, and why each was left out.
 * With pairs that don't fit, or when nothing is left, the automatic pairing.
 */
function whatFits(cfg: StepConfig, A: MScene, B: MScene, equiv: boolean, failed: Error, doc: Doc): { map: Mapping; kept: boolean; notes: string[] } {
  let have: StepConfig = { ...cfg, shifts: undefined, slides: undefined }, map: Mapping;
  try { map = resolve(have, A, B, equiv, doc); } catch { return { map: resolve({}, A, B, equiv, doc), kept: false, notes: [failed.message] }; }
  const moves = movesOf(cfg), notes = tooManyMoves(cfg, moves.length), plain = map.nmap, late: { move: StepConfig; why: string }[] = [];
  for (const move of moves) {
    const why = messageOf(() => withMoves(move, A, B, plain));
    if (why === undefined) have = withMove(have, move); else late.push({ move, why });
  }
  const attempt = (c: StepConfig): Mapping | undefined => { try { return resolve(c, A, B, equiv, doc); } catch { return undefined; } };
  // (a pairing made with them in mind may be another one, in which not all of them fit: then the one they were tried on)
  if (movesOf(have).length) map = attempt(have) ?? withMoves(have, A, B, plain);
  for (const [i, { move, why }] of late.entries()) {
    const got = i < TRIED_MOVES ? attempt(withMove(have, move)) : undefined;
    if (got) { have = withMove(have, move); map = got; } else notes.push(why);
  }
  return { map, kept: !!have.pairs?.length || movesOf(have).length > 0, notes: firstFew(notes.length ? notes : [failed.message]) };
}

/** Pairings for the structures of a plan, with the settings saved on each step's arrow (or those given). */
export function buildSteps(doc: Doc, plan: Plan, r: Renderer, morphs?: (MorphStep | undefined)[], probe = 25): Step[] {
  const anums = plan.poses.some((p) => p) || plan.kinds.includes('turn') ? sourceAttr(doc, 'AtomNumber') : undefined;
  // (the atom numbers the person sees, so a message about the pairing names atoms by them)
  const nums = atomNumbers(doc);
  const scenes = plan.groups.map((g) => sceneOf(doc, g, r, nums, anums));
  const poses = plan.poses.map((g) => (g ? sceneOf(doc, g, r, nums, anums) : null));
  const out: Step[] = [];
  let prev = scenes[0];
  const ts = Array.from({ length: probe }, (_, k) => k / (probe - 1));
  for (let i = 0; i + 1 < scenes.length; i++) {
    const Bdrawn = scenes[i + 1], beside = plan.aside?.[i];
    let A = prev;
    if (beside) { A = prev.translated(0, 0); A.aside = new Set(beside.map(String).filter((k) => prev.nodes.has(k))); }
    const arrow = plan.arrows[i];
    const kind = plan.kinds[i] ?? 'morph';
    const morph = morphs ? morphs[i] : savedMorph(doc, plan, i);
    const cfg = configOf(morph, A, Bdrawn);
    // (an atom deleted since is left out quietly; one of the drawing in the wrong structure is said)
    const stray = leftOut(morph, A, Bdrawn, (id) => doc.atoms.has(id));
    let error = stray;
    // (the rest of the saved pairing is kept only when some pair, shift or slide of it survived: a lone stray entry leaves nothing)
    const usable = !!(cfg.pairs?.length || cfg.shifts?.length || cfg.slides?.length);
    const keptNote = (e: string | undefined) => (e && e === stray && usable ? { kept: true, ...(cfg.exact ? { keptExact: true } : {}) } : {});
    // (a 3-D turn reads only the saved pairs, not shifts or slides: it kept the pairing only when a pair survived)
    const keptTurn = cfg.pairs?.length ? { kept: true, ...(cfg.exact ? { keptExact: true } : {}) } : {};
    let flat = false;
    // (what a turn step was tried from, kept even when the first fit fails, so Edit Pairing can measure it again with other pairs)
    let tried: SolidFrom | undefined;
    if (kind === 'turn') {
      // the same molecule redrawn: turned in 3-D when poses say how (or the drawings carry their own
      // coordinates), else carried atom for atom from one drawing to the other
      const SA = poses[i], SB = poses[i + 1];
      // (a structure beside the redrawn one, in both groups, says nothing of the turn)
      const own = (sc: MScene, other: MScene) => count3d(sc) - [...sc.nodes.values()].filter((n) => n.xyz && other.nodes.has(n.key)).length;
      const solid = (SA && SB) || (own(A, Bdrawn) >= MIN_POSE_ATOMS && own(Bdrawn, A) >= MIN_POSE_ATOMS);
      if (solid) {
        try {
          const from: SolidFrom = { Bdrawn, SA, SB };
          tried = from;
          const { B, map, opt, turn, left } = solidTurn(A, from, cfg);
          const said = [...(stray ? [stray] : []), ...left].join(' ');
          out.push({ A, B, map, opt, swaps: planSwaps(A, B, map, ts, opt), arrow, kind, turn, solid: from, ...(said ? { error: said, ...keptTurn } : {}) });
          prev = B;
          continue;
        } catch (e) {
          error = (e as Error).message;
          flat = true;
        }
      }
    }
    if (kind === 'next') {
      // another reaction: nothing becomes anything else, so the one fades out and the other in where it stood
      const map: Mapping = { nmap: new Map(), bmap: new Map(), shifts: new Map(), slides: [] };
      // (a structure in both, a product the next reaction takes, stays on screen where it is: the scenes lined up on it)
      const both = new Map([...A.nodes.keys()].filter((k) => Bdrawn.nodes.has(k)).map((k) => [k, k] as const));
      const B = align(A, Bdrawn, { ...map, nmap: both });
      if (both.size) { map.nmap = both; map.bmap = matchBonds(A, B, both); }
      out.push({ A, B, map, opt: {}, swaps: new Map(), arrow, kind });
      prev = B;
      continue;
    }
    let map: Mapping, saved: { kept?: true; keptExact?: true } | undefined;
    try {
      map = resolve(cfg, A, Bdrawn, kind === 'turn', doc);
    } catch (e) {
      // a saved pairing that no longer fits the drawing: say so, and animate what of it still does (without the shifts
      // and slides that don't fit), or else the automatic one
      flat = false;
      const got = whatFits(cfg, A, Bdrawn, kind === 'turn', e as Error, doc);
      error = [...(stray ? [stray] : []), ...got.notes].join(' ');
      map = got.map;
      if (got.kept) saved = { kept: true, ...(cfg.exact ? { keptExact: true } : {}) };
    }
    const { B, opt } = flatFit(A, Bdrawn, map);
    out.push({ A, B, map, opt, swaps: planSwaps(A, B, map, ts, opt), arrow, kind, error, ...(saved ?? keptNote(error)), ...(flat ? { flat: true } : {}), ...(tried ? { solid: tried } : {}), ...(map.large ? { large: true } : {}) });
    prev = B;
  }
  return out;
}

/** The most bytes of frames kept together for one zip file. */
export const MOST_ZIPPED = 1024 * 2 ** 20;

/** Why frames of this size can't be made, or null: a tall scheme at a large width is more than a canvas holds (16,384 across or down) or takes a minute a frame. */
export function tooBig(w: number, h: number): string | null {
  if (w <= 16_384 && h <= 16_384 && w * h <= 64e6) return null;
  return `At this width each frame would be ${w.toLocaleString('en-US')} × ${h.toLocaleString('en-US')} pixels, more than can be made here. Choose a smaller width.`;
}

/** The sentence a step's window row gives when part of its saved pairing was left out and the rest is kept. */
export const keptText = (s: Pick<Step, 'error' | 'keptExact'>): string =>
  `${s.error} The rest of the saved pairing is kept, and ${s.keptExact ? 'the other atoms stay unpaired' : 'the other atoms are paired automatically'}.`;

/** What each step does (for the pairing editor and the tests). `came`: the atoms that come in with it as a new reagent (scheme-clip.ts, newReagents). */
export const stepSummary = (s: Step, came: readonly number[] = []): StepSummary => summary(s.A, s.B, s.map, s.opt.kekule?.[0], new Set(came.map(String)));

export class Clip {
  readonly frames: [number, number][];
  readonly box: Rect;
  readonly rate: number;

  constructor(readonly steps: Step[], readonly timing: Timing, gif = false, pad = 6) {
    this.rate = gif ? gifRate(timing.fps) : timing.fps;
    this.frames = timeline(steps.length, timing, this.rate);
    // the canvas holds every frame: sample each step through its movement (an atom that goes round
    // can reach furthest between two samples, so a step that turns is sampled every few degrees)
    const probes: FrameData[] = [];
    for (const s of steps) {
      const n = s.opt.place || s.opt.turn || s.opt.flip || s.map.slides.length ? 24 : 4;
      for (let k = 0; k <= n; k++) probes.push(frame(s.A, s.B, s.map, k / n, s.opt));
    }
    this.box = probes.length ? framesBox(probes, pad) : { x1: 0, y1: 0, x2: 1, y2: 1 };
  }

  get length(): number { return this.frames.length; }
  /** Seconds the clip plays for. */
  get seconds(): number { return this.frames.length / this.rate; }

  /** The picture at (step, t), in points (the caller sets the transform and clears the page). */
  paintAt(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, step: number, t: number): void {
    const s = this.steps[step];
    if (!s) return;
    paintFrame(ctx, frame(s.A, s.B, s.map, t, s.opt), s.A.style, t, s.swaps);
  }

  /** Frame i on a canvas `scale` pixels per point, on a white (or given) page. */
  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, i: number, scale: number, paper = '#ffffff'): void {
    const [step, t] = this.frames[Math.max(0, Math.min(this.frames.length - 1, i))] ?? [0, 0];
    const w = Math.ceil((this.box.x2 - this.box.x1) * scale), h = Math.ceil((this.box.y2 - this.box.y1) * scale);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(scale, 0, 0, scale, -this.box.x1 * scale, -this.box.y1 * scale);
    this.paintAt(ctx, step, t);
    ctx.restore();
  }

  /** Pixel size at a scale. */
  size(scale: number): { w: number; h: number } {
    return { w: Math.ceil((this.box.x2 - this.box.x1) * scale), h: Math.ceil((this.box.y2 - this.box.y1) * scale) };
  }
}
