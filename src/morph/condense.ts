// Acyl transfer: an acid, acid chloride, anhydride or ester and the alcohol, phenol, thiol or amine
// that takes the place of its leaving group. Fitting one drawing onto the other can't tell an acid's
// two carbons and OH from an alcohol's, so which C–O bond breaks would go by how the molecules happen
// to be drawn. Here it goes by the bonds: the product cut at the new bond has to be the two reactants,
// atom for atom, and the atoms then pair the same way however they are drawn or numbered.

import type { MScene } from './scene';
import { linearSumAssignment } from './assign';
import { motion, type NodeMap } from './match';

/** Partial pairings tried on one step, at most (the pairing by position is then kept). */
const BUDGET = 50_000;
/** And on finding the molecules drawn on both sides. */
const SAME_BUDGET = 200_000;
/** Ways of pairing a symmetric molecule that are compared, at most. */
const WAYS = 200;

type Keys = ReadonlySet<string>;
const cut = (p: string, q: string) => (p < q ? `${p}|${q}` : `${q}|${p}`);

/** One drawing as a graph of elements, with a bond left out where asked. */
class Graph {
  readonly frags = new Map<string, Set<string>>();
  constructor(readonly sc: MScene) {
    for (const [k, n] of sc.nodes) { const f = this.frags.get(n.frag); if (f) f.add(k); else this.frags.set(n.frag, new Set([k])); }
  }
  el(k: string): string { return this.sc.nodes.get(k)!.el; }
  /** The element without its isotope. */
  z(k: string): string { return this.el(k).split('^')[0]; }
  order(p: string, q: string): number { const b = this.sc.bondBetween(p, q); return (b && this.sc.bonds.get(b)?.order) || 0; }
  nbr(k: string): string[] { return this.sc.nbr.get(k)!; }
  /** The atoms reached from `k` without crossing the bond k–`not`. */
  side(k: string, not: string): Set<string> {
    const seen = new Set([k]), queue = [k];
    for (const p of queue) for (const q of this.nbr(p)) if (!seen.has(q) && !(p === k && q === not)) { seen.add(q); queue.push(q); }
    return seen;
  }
  /** All the bond orders of a molecule added up: the same however its double bonds are drawn, and more for an unsaturated one. */
  orders(ks: Keys): number { let sum = 0; for (const k of ks) for (const q of this.nbr(k)) if (k < q) sum += this.order(k, q); return Math.round(sum); }
  /** Is it a carbon, sulfur or phosphorus with a double bond to O or S (C=O, S=O)? */
  acyl(k: string): boolean { return ['6', '15', '16'].includes(this.z(k)) && this.nbr(k).some((q) => ['8', '16'].includes(this.z(q)) && this.order(k, q) === 2); }
  /** Is it a tertiary carbon: three carbons and one other atom, all by single bonds? */
  tertiary(k: string): boolean { const n = this.nbr(k); return this.z(k) === '6' && n.length === 4 && n.filter((q) => this.z(q) === '6').length === 3 && n.every((q) => this.order(k, q) === 1); }
}

/** What it costs to take apart a molecule that is drawn unchanged after the step: more than any motion or bond order. */
const STANDS_BY = 1e9;

const kinds = (g: Graph, ks: Iterable<string>) => [...ks].map((k) => g.el(k)).sort().join(' ');

/**
 * The pairings of A's atoms `as` with B's `bs` that keep every bond among them and no others (the
 * bonds `notB` of B aside), `from` pinned. Bond orders don't count here: a benzene ring's double bonds
 * may be drawn either way.
 */
function isomorphisms(A: Graph, B: Graph, as: Keys, bs: Keys, from: [string, string][], notB: string[], spend: () => boolean): NodeMap[] {
  if (as.size !== bs.size) return [];
  const na = (k: string) => A.nbr(k).filter((q) => as.has(q));
  const nb = (k: string) => B.nbr(k).filter((q) => bs.has(q) && !notB.includes(cut(k, q)));
  // outward along the bonds from the pinned atoms, then any part not reached
  const pinned = new Map(from), order: string[] = [], seen = new Set<string>();
  for (const s of [...pinned.keys(), ...as]) {
    if (seen.has(s)) continue;
    seen.add(s);
    const queue = [s];
    for (const p of queue) { order.push(p); for (const q of na(p)) if (!seen.has(q)) { seen.add(q); queue.push(q); } }
  }
  const out: NodeMap[] = [], m: NodeMap = new Map(), used = new Set<string>();
  const walk = (i: number): void => {
    if (out.length >= WAYS) return;
    if (i === order.length) { out.push(new Map(m)); return; }
    const p = order[i], mine = na(p), done = mine.filter((q) => m.has(q));
    const at = pinned.get(p), near = done.length ? nb(m.get(done[0])!) : [...bs];
    for (const q of at !== undefined ? [at] : near) {
      if (!bs.has(q) || used.has(q) || A.el(p) !== B.el(q)) continue;
      if (!spend()) return;
      const theirs = nb(q);
      if (theirs.length !== mine.length || !done.every((x) => theirs.includes(m.get(x)!)) || theirs.filter((x) => used.has(x)).length !== done.length) continue;
      m.set(p, q); used.add(q);
      walk(i + 1);
      m.delete(p); used.delete(q);
    }
  };
  walk(0);
  return out;
}

/** The bonds among A's atoms `as` that have another order in B. */
function otherOrders(A: Graph, B: Graph, m: NodeMap, as: Keys): number {
  let n = 0;
  for (const p of as) for (const q of A.nbr(p)) if (p < q && as.has(q) && A.order(p, q) !== B.order(m.get(p)!, m.get(q)!)) n++;
  return n;
}

/**
 * The molecules of A that B has too, the same by their atoms, bonds and bond orders added up (a benzene ring may be
 * drawn either way), worked out once for a step and within a budget of their own: many of them would use up the step's.
 */
class Same {
  private spent = 0;
  private readonly known = new Map<Keys, Map<Keys, NodeMap[]>>();
  constructor(private readonly A: Graph, private readonly B: Graph) {}
  /** The ways of pairing molecule `f` of A with molecule `g` of B, none when they aren't the same. */
  ways(f: Keys, g: Keys): NodeMap[] {
    const { A, B } = this;
    let of = this.known.get(f);
    if (!of) this.known.set(f, of = new Map());
    let ways = of.get(g);
    if (!ways) of.set(g, ways = f.size === g.size && A.orders(f) === B.orders(g) && kinds(A, f) === kinds(B, g) ? isomorphisms(A, B, f, g, [], [], () => ++this.spent <= SAME_BUDGET) : []);
    return ways;
  }
  /** How many atoms of `f` have double bonds other than their partners' in `g`, the way that agrees best: none for a benzene ring drawn either way. */
  moved(f: Keys, g: Keys): number {
    const { A, B } = this, bonds = (gr: Graph, k: string) => gr.nbr(k).reduce((n, q) => n + gr.order(k, q), 0);
    let least = Infinity;
    for (const way of this.ways(f, g)) {
      let n = 0;
      for (const k of f) if (bonds(A, k) !== bonds(B, way.get(k)!)) n++;
      if (n < least) least = n;
      if (!least) break;
    }
    return Math.min(least, f.size);
  }
  /** How many molecules of A are the same as `g` of B, less how many of B are. */
  private more(g: Keys): number {
    const mine = [...this.A.frags.values()].filter((f) => this.ways(f, g).length);
    return mine.length - (mine.length ? [...this.B.frags.values()].filter((x) => this.ways(mine[0], x).length).length : 0);
  }
  /** Is this molecule of B there from the start, no more often after the step than before it? */
  thereBefore(g: Keys): boolean { return [...this.A.frags.values()].some((f) => this.ways(f, g).length) && this.more(g) >= 0; }
  /** Does this molecule of A stand by: is it drawn after the step at least as many times as before? Such a one takes part only when no other can (an excess of a reagent, drawn on both sides). */
  standsBy(f: Keys): boolean { const g = [...this.B.frags.values()].find((x) => this.ways(f, x).length); return !!g && this.more(g) <= 0; }
}

/**
 * The pairing of an acyl transfer, or null when the step is none. The acyl group's own bond breaks and
 * the alcohol, phenol or amine stays whole (acyl substitution; Roberts and Urey, J. Am. Chem. Soc. 1938,
 * 60, 2391). A tertiary alcohol and a carboxylic acid go the other way, the alcohol's C–O bond breaking
 * by way of the cation (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 15). A step in
 * which phosphorus takes up an oxygen (Mitsunobu) is left to the other rules. `rest` pairs whatever is
 * neither of the two reactants nor their products.
 */
export function acylTransfer(As: MScene, Bs: MScene, rest: NodeMap): NodeMap | null {
  const A = new Graph(As), B = new Graph(Bs);
  const oxides = (g: Graph) => [...g.sc.nodes.keys()].filter((k) => g.z(k) === '15' && g.nbr(k).some((q) => g.z(q) === '8')).length;
  if (oxides(B) > oxides(A)) return null;
  let spent = 0;
  const spend = () => ++spent <= BUDGET;
  // the groups that can leave: from an acyl carbon, or the OH of a tertiary alcohol
  const leaving: { centre: string; group: Set<string>; stays: Set<string>; frag: Set<string>; tertiary: boolean }[] = [];
  for (const frag of A.frags.values()) for (const centre of frag) {
    const acyl = A.acyl(centre), tertiary = !acyl && A.tertiary(centre);
    if (!acyl && !tertiary) continue;
    for (const l of A.nbr(centre)) {
      if (A.order(centre, l) !== 1 || !['7', '8', '16', '9', '17', '35', '53'].includes(A.z(l))) continue;
      const group = A.side(l, centre);
      if (group.has(centre) || (tertiary && (group.size > 1 || A.z(l) !== '8'))) continue;
      // (a tertiary ester loses its alkyl group as a cation: not an acyl transfer)
      if (acyl && A.nbr(l).some((q) => q !== centre && A.tertiary(q))) continue;
      leaving.push({ centre, group, stays: new Set([...frag].filter((k) => !group.has(k))), frag, tertiary });
    }
  }
  if (!leaving.length) return null;
  const isAcid = (frag: Keys) => [...frag].some((c) => A.z(c) === '6' && A.acyl(c) && A.nbr(c).some((o) => A.z(o) === '8' && A.order(c, o) === 1 && A.nbr(o).length === 1));
  const same = new Same(A, B);
  let best: [cost: number, m: NodeMap, group: Keys, product: Keys] | null = null;
  for (const product of B.frags.values()) {
    const made = kinds(B, product);
    // (there from the start: not what this step makes)
    if (same.thereBefore(product)) continue;
    for (const c of product) for (const x of B.nbr(c)) {
      const tertiary = B.tertiary(c);
      if ((!B.acyl(c) && !tertiary) || B.order(c, x) !== 1 || !['7', '8', '16'].includes(B.z(x))) continue;
      const open = B.side(c, x).has(x);
      for (const g of leaving) {
        if (g.tertiary !== tertiary) continue;
        // the other reactant: a molecule of its own, or the same one where a ring closes
        for (const other of open ? [new Set<string>()] : [...A.frags.values()].filter((f) => f !== g.frag)) {
          if (g.stays.size + other.size !== product.size) continue;
          // (a tertiary alcohol with an acid: the acid stays whole, whichever of the two is asked about)
          if (g.tertiary ? !isAcid(other) : g.group.size === 1 && isAcid(g.frag) && [...other].some((o) => A.z(o) === '8' && A.nbr(o).length === 1 && A.nbr(o).some((q) => A.tertiary(q)))) continue;
          const as = new Set([...g.stays, ...other]);
          if (kinds(A, as) !== made) continue;
          for (const m of isomorphisms(A, B, as, product, [[g.centre, c]], [cut(c, x)], spend)) {
            // (a C=O stays a C=O: the drawing's own bond orders decide between ways that keep the atoms alike)
            const cost = [g.frag, other].filter((f) => f.size && same.standsBy(f)).length * STANDS_BY + otherOrders(A, B, m, as) * 1e6 + motion(As, Bs, m);
            if (!best || cost < best[0] - 1e-6) best = [cost, m, g.group, product];
          }
          if (spent > BUDGET) return null;
        }
      }
    }
  }
  return best && withLeaving(A, B, same, best[1], best[2], best[3], rest);
}

/**
 * The pairing of an acetal, ketal, dithioacetal or cyclic one made from an aldehyde or ketone, or null when the step is
 * none. The C=O oxygen leaves as water and the alcohol, diol or thiol keeps all its bonds, as the C=O carbon is what
 * they add to (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 11). `rest` as for acylTransfer.
 */
export function acetal(As: MScene, Bs: MScene, rest: NodeMap): NodeMap | null {
  const A = new Graph(As), B = new Graph(Bs);
  let spent = 0;
  const spend = () => ++spent <= BUDGET;
  // each of its two O or S comes from an alcohol or thiol, so is on another carbon too (not a hydrate's or hemiacetal's OH)
  const fromAlcohol = (c: string, x: string) => B.nbr(x).some((q) => q !== c && B.z(q) === '6');
  const single = (g: Graph, k: string) => g.nbr(k).filter((q) => ['8', '16'].includes(g.z(q)) && g.order(k, q) === 1);
  // the C=O of an aldehyde or ketone: no other heteroatom on its carbon
  const carbonyls = [...A.frags.values()].flatMap((frag) => [...frag].flatMap((c) => {
    const o = A.nbr(c).filter((q) => A.z(q) !== '6' && A.z(q) !== '1');
    return A.z(c) === '6' && o.length === 1 && A.z(o[0]) === '8' && A.order(c, o[0]) === 2 && A.nbr(o[0]).length === 1 ? [{ c, o: o[0], frag }] : [];
  }));
  if (!carbonyls.length) return null;
  const same = new Same(A, B);
  let best: [cost: number, m: NodeMap, group: Keys, product: Keys] | null = null;
  for (const product of B.frags.values()) {
    const made = kinds(B, product);
    // (there from the start: dioxane beside the acetal made, which has its formula, is not, nor is a dioxole, which has its atoms)
    if (same.thereBefore(product)) continue;
    for (const c of product) {
      const on = B.z(c) === '6' ? single(B, c) : [];
      if (on.length !== 2 || !on.every((x) => fromAlcohol(c, x))) continue;
      for (const { c: centre, o, frag } of carbonyls) {
        const stays = [...frag].filter((k) => k !== o), others = [...A.frags.values()].filter((f) => f !== frag && [...f].some((k) => ['8', '16'].includes(A.z(k))));
        // one diol, or two molecules of an alcohol (drawn as two)
        const taken = [...others.map((f) => [f]), ...others.flatMap((f, i) => others.slice(i + 1).map((g) => [f, g]))];
        for (const fs of taken) {
          if (stays.length + fs.reduce((n, f) => n + f.size, 0) !== product.size) continue;
          const as = new Set([...stays, ...fs.flatMap((f) => [...f])]);
          if (kinds(A, as) !== made) continue;
          for (const m of isomorphisms(A, B, as, product, [[centre, c]], on.map((x) => cut(c, x)), spend)) {
            const cost = [frag, ...fs].filter((f) => same.standsBy(f)).length * STANDS_BY + otherOrders(A, B, m, as) * 1e6 + motion(As, Bs, m);
            if (!best || cost < best[0] - 1e-6) best = [cost, m, new Set([o]), product];
          }
          if (spent > BUDGET) return null;
        }
      }
    }
  }
  return best && withLeaving(A, B, same, best[1], best[2], best[3], rest);
}

/**
 * The pairing with everything else added: each molecule that stood beside the reaction (an excess of the alcohol, a solvent)
 * goes to the same one still there, the group that left to the molecule it became, where one is drawn, and what is left as
 * `rest` has it.
 */
function withLeaving(A: Graph, B: Graph, same: Same, m: NodeMap, group: Keys, product: Keys, rest: NodeMap): NodeMap {
  const out: NodeMap = new Map(m), taken = new Set(m.values());
  let spent = 0;
  const spend = () => ++spent <= BUDGET;
  const put = (more: NodeMap) => { for (const [k, v] of more) if (!out.has(k) && !taken.has(v)) { out.set(k, v); taken.add(v); } };
  const free = (f: Keys, g: Keys) => ![...f].some((k) => out.has(k) || group.has(k)) && ![...g].some((k) => taken.has(k));
  // molecules alike are paired so that they move least together: those in a row stay in their order (two that differ in where a
  // double bond sits, each with its own first)
  const middle = (g: Graph, ks: Iterable<string>) => { const p = [...ks].map((k) => g.sc.nodes.get(k)!.p); return { x: p.reduce((a, q) => a + q.x, 0) / p.length, y: p.reduce((a, q) => a + q.y, 0) / p.length }; };
  const a0 = middle(A, A.sc.nodes.keys()), b0 = middle(B, B.sc.nodes.keys());
  for (const f of A.frags.values()) {
    const gs = [...B.frags.values()].filter((g) => free(f, g) && same.ways(f, g).length);
    const fs = gs.length ? [...A.frags.values()].filter((x) => free(x, gs[0]) && same.ways(x, gs[0]).length) : [];
    if (!fs.length) continue;
    const q = gs.map((g) => middle(B, g));
    const [rows, cols] = linearSumAssignment(fs.map((x) => { const p = middle(A, x); return q.map((t, j) => same.moved(x, gs[j]) * 1e9 + (p.x - a0.x - t.x + b0.x) ** 2 + (p.y - a0.y - t.y + b0.y) ** 2); }));
    rows.forEach((row, i) => {
      // (of its own symmetric ways, the one that keeps its double bonds and shape)
      let near: [number, NodeMap] | null = null;
      for (const way of same.ways(fs[row], gs[cols[i]])) {
        const cost = otherOrders(A, B, way, fs[row]) * 1e6 + motion(A.sc, B.sc, way);
        if (!near || cost < near[0]) near = [cost, way];
      }
      if (near) put(near[1]);
    });
  }
  // (a phenol's ring and a cyclohexanone have the same atoms: the one with the group's own bond orders first)
  const became = [...B.frags.values()].filter((f) => f !== product && ![...f].some((k) => taken.has(k)) && kinds(B, f) === kinds(A, group));
  for (const f of became.sort((x, y) => Math.abs(B.orders(x) - A.orders(group)) - Math.abs(B.orders(y) - A.orders(group)))) {
    const ways = isomorphisms(A, B, group, f, [], [], spend);
    if (ways.length) { put(ways[0]); break; }
  }
  put(rest);
  // (and one drawn with other bond orders, which `rest` left)
  for (const f of A.frags.values()) {
    for (const g of B.frags.values()) {
      if (!free(f, g) || kinds(B, g) !== kinds(A, f)) continue;
      const ways = isomorphisms(A, B, f, g, [], [], spend);
      if (ways.length) { put(ways[0]); break; }
    }
  }
  return out;
}
