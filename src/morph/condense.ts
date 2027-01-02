// Acyl transfer: an acid, acid chloride, anhydride or ester and the alcohol, phenol, thiol or amine
// that takes the place of its leaving group. Fitting one drawing onto the other can't tell an acid's
// two carbons and OH from an alcohol's, so which C–O bond breaks would go by how the molecules happen
// to be drawn. Here it goes by the bonds: the product cut at the new bond has to be the two reactants,
// atom for atom, and the atoms then pair the same way however they are drawn or numbered.

import { orderOf, sameOrder, type MScene } from './scene';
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
/** The most atoms gone through, each time counted, looking for how a step was made: a polymer with a leaving group on every unit has more. */
const WALKED = 500_000;

class Graph {
  readonly frags = new Map<string, Set<string>>();
  constructor(readonly sc: MScene) {
    for (const [k, n] of sc.nodes) { const f = this.frags.get(n.frag); if (f) f.add(k); else this.frags.set(n.frag, new Set([k])); }
  }
  el(k: string): string { return this.sc.nodes.get(k)!.el; }
  /** The element without its isotope. */
  z(k: string): string { return this.el(k).split('^')[0]; }
  order(p: string, q: string): number { return orderOf(this.sc, p, q); }
  nbr(k: string): string[] { return this.sc.nbr.get(k)!; }
  /** The atoms reached from `k` without crossing the bond k–`not`. */
  side(k: string, not: string): Set<string> {
    const seen = new Set([k]), queue = [k];
    for (const p of queue) for (const q of this.nbr(p)) if (!seen.has(q) && !(p === k && q === not)) { seen.add(q); queue.push(q); }
    return seen;
  }
  /** All the bond orders of a molecule, or of a group without the bond that joins it, added up: the same however its double bonds are drawn (a circle in a ring too), and more for an unsaturated one. */
  orders(ks: Keys): number { let sum = 0; for (const k of ks) for (const q of this.nbr(k)) if (k < q && ks.has(q)) sum += this.order(k, q); return Math.round(sum); }
  /** Is it a carbon, sulfur or phosphorus with a double bond to O or S (C=O, S=O)? */
  acyl(k: string): boolean { return ['6', '15', '16'].includes(this.z(k)) && this.nbr(k).some((q) => ['8', '16'].includes(this.z(q)) && this.order(k, q) === 2); }
  /** Is it a tertiary carbon: three carbons and one other atom, all by single bonds? */
  tertiary(k: string): boolean { const n = this.nbr(k); return this.z(k) === '6' && n.length === 4 && n.filter((q) => this.z(q) === '6').length === 3 && n.every((q) => this.order(k, q) === 1); }
}

/** What a pairing costs, the weightiest first: a later number counts only between two alike in every one before it. */
type Cost = number[];
const cheaper = (a: Cost, b: Cost): boolean => { const i = a.findIndex((x, k) => Math.abs(x - b[k]) > 1e-6); return i >= 0 && a[i] < b[i]; };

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
  // (one entry for each atom placed so far, not a call inside a call: a chain of thousands of atoms would overflow the stack)
  const entry = (p: string) => { const mine = na(p), done = mine.filter((q) => m.has(q)), at = pinned.get(p); return { p, mine, done, from: at !== undefined ? [at] : done.length ? nb(m.get(done[0])!) : [...bs], next: 0 }; };
  if (!order.length) return [new Map()];
  const placed = [entry(order[0])];
  // bounded: each round tries one more partner, or goes back to the atom before
  while (placed.length && out.length < WAYS) {
    const top = placed[placed.length - 1], { p, mine, done } = top, had = m.get(p);
    if (had !== undefined) { m.delete(p); used.delete(had); }
    const q = top.from[top.next++];
    if (q === undefined) { placed.pop(); continue; }
    if (!bs.has(q) || used.has(q) || A.el(p) !== B.el(q)) continue;
    // (nothing left to spend: each atom before this one would find the same)
    if (!spend()) break;
    const theirs = nb(q);
    if (theirs.length !== mine.length || !done.every((x) => theirs.includes(m.get(x)!)) || theirs.filter((x) => used.has(x)).length !== done.length) continue;
    m.set(p, q); used.add(q);
    if (placed.length === order.length) out.push(new Map(m)); else placed.push(entry(order[placed.length]));
  }
  return out;
}

/** The bonds among A's atoms `as` that have another order in B. */
function otherOrders(A: Graph, B: Graph, m: NodeMap, as: Keys): number {
  let n = 0;
  for (const p of as) for (const q of A.nbr(p)) if (p < q && as.has(q) && !sameOrder(A.sc, p, q, B.sc, m.get(p)!, m.get(q)!)) n++;
  return n;
}

/**
 * The double bonds among A's atoms `as` that are drawn cis and are trans in B, or the other way round. A vinyl halide's carbon with
 * no other group is told by the group that took the halogen's place (a cross-coupling keeps the shape of the alkene; Clayden,
 * Greeves and Warren, Organic Chemistry, 2nd ed., ch. 40).
 */
function turnedOver(A: Graph, B: Graph, m: NodeMap, as: Keys): number {
  const at = (g: Graph, k: string) => g.sc.nodes.get(k)!.p;
  /** Which side of the bond p=q the atom `x` is drawn on: 1, -1, or 0 for one in line with it. */
  const side = (g: Graph, p: string, q: string, x: string) => {
    const a = at(g, p), b = at(g, q), c = at(g, x), len = Math.hypot(b.x - a.x, b.y - a.y);
    const off = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    return Math.abs(off) < 0.05 * len * len ? 0 : Math.sign(off);
  };
  /** A group on p, on the double bond p=q, that stays there, and its partner on P. */
  const group = (p: string, q: string, P: string, Q: string): [string, string] | null => {
    const mine = A.nbr(p).filter((k) => k !== q), x = mine.find((k) => as.has(k) && B.order(P, m.get(k)!) > 0);
    if (x !== undefined) return [x, m.get(x)!];
    const theirs = B.nbr(P).filter((k) => k !== Q);
    return mine.length === 1 && theirs.length === 1 ? [mine[0], theirs[0]] : null;
  };
  let n = 0;
  for (const p of as) for (const q of A.nbr(p)) {
    if (p > q || !as.has(q) || A.order(p, q) !== 2 || B.order(m.get(p)!, m.get(q)!) !== 2) continue;
    const P = m.get(p)!, Q = m.get(q)!, x = group(p, q, P, Q), y = group(q, p, Q, P);
    if (x && y && side(A, p, q, x[0]) * side(A, p, q, y[0]) * side(B, P, Q, x[1]) * side(B, P, Q, y[1]) < 0) n++;
  }
  return n;
}

/** The double bonds that a pairing keeps and that are drawn cis on one side and trans on the other. */
export const turnedBonds = (A: MScene, B: MScene, m: NodeMap): number => turnedOver(new Graph(A), new Graph(B), m, new Set(m.keys()));

/** The atoms of `as` whose double bonds are elsewhere in B: none for a benzene ring drawn either way. */
function shifted(A: Graph, B: Graph, m: NodeMap, as: Keys): number {
  let n = 0;
  for (const k of as) {
    let more = 0;
    for (const q of A.nbr(k)) if (as.has(q)) more += A.order(k, q) - B.order(m.get(k)!, m.get(q)!);
    if (Math.abs(more) > 1e-6) n++;
  }
  return n;
}

/**
 * How far A's atoms `as` are from being the same isomer as their partners: the atoms whose double bonds are elsewhere, and the
 * double bonds that are cis for trans. None for a benzene ring drawn either way, unlike otherOrders.
 */
function otherIsomer(A: Graph, B: Graph, m: NodeMap, as: Keys): number {
  return turnedOver(A, B, m, as) + shifted(A, B, m, as);
}

/**
 * The molecules of A that B has too, the same by their atoms, bonds and bond orders added up (a benzene ring may be
 * drawn either way), worked out once for a step and within a budget of their own: many of them would use up the step's.
 */
class Same {
  private spent = 0;
  private readonly known = new Map<Keys, Map<Keys, NodeMap[]>>();
  private readonly standing = new Map<Keys, [number, number]>();
  private readonly before = new Map<Keys, boolean>();
  private readonly told = new Map<Keys, string>();
  constructor(private readonly A: Graph, private readonly B: Graph) {}
  /** A molecule's bond orders and atoms, worked out once: two that differ in these aren't the same. */
  private say(g: Graph, ks: Keys): string {
    let is = this.told.get(ks);
    if (is === undefined) this.told.set(ks, is = `${g.orders(ks)} ${kinds(g, ks)}`);
    return is;
  }
  /** The ways of pairing molecule `f` of A with molecule `g` of B, none when they aren't the same. */
  ways(f: Keys, g: Keys): NodeMap[] {
    const { A, B } = this;
    // (only a pair that may be the same is kept: a thousand ions on each side are a million pairs, and one of a single atom has one way)
    if (f.size !== g.size || this.say(A, f) !== this.say(B, g)) return [];
    if (f.size === 1) return [new Map([[[...f][0], [...g][0]]])];
    let of = this.known.get(f);
    if (!of) this.known.set(f, of = new Map());
    let ways = of.get(g);
    if (!ways) of.set(g, ways = isomorphisms(A, B, f, g, [], [], () => ++this.spent <= SAME_BUDGET));
    return ways;
  }
  /** How many atoms of `f` have double bonds other than their partners' in `g`, and how many double bonds are cis for trans, the way that agrees best: none for a benzene ring drawn either way. */
  moved(f: Keys, g: Keys): number {
    let least = Infinity;
    for (const way of this.ways(f, g)) {
      least = Math.min(least, otherIsomer(this.A, this.B, way, f));
      if (!least) break;
    }
    return Math.min(least, f.size);
  }
  /** Is molecule `f` of A the same as `g` of B, and where `isomer` is set the same isomer (cis or trans, 1- or 2-butene) too? */
  private alike(f: Keys, g: Keys, isomer: boolean): boolean { return this.ways(f, g).length > 0 && (!isomer || !this.moved(f, g)); }
  /** How many molecules of A are the same as `g` of B, less how many of B are. */
  private more(g: Keys, isomer = false): number {
    const mine = [...this.A.frags.values()].filter((f) => this.alike(f, g, isomer));
    return mine.length - (mine.length ? [...this.B.frags.values()].filter((x) => this.alike(mine[0], x, isomer)).length : 0);
  }
  /** Is this molecule of B there from the start, no more often after the step than before it? */
  thereBefore(g: Keys): boolean { return [...this.A.frags.values()].some((f) => this.ways(f, g).length) && this.more(g) >= 0; }
  /** The same, as the isomer it is: a cis alcohol there from the start is not the trans one that leaves. */
  isomerBefore(g: Keys): boolean {
    let is = this.before.get(g);
    if (is === undefined) this.before.set(g, is = [...this.A.frags.values()].some((f) => this.alike(f, g, true)) && this.more(g, true) >= 0);
    return is;
  }
  /**
   * Does this molecule of A stand by (1, or 0): is it drawn after the step at least as many times as before? First with its isomers
   * counted as one, then as the isomer it is. One that does takes part only when no other can (an excess of a reagent, drawn on both sides).
   */
  standsBy(f: Keys): [number, number] {
    let is = this.standing.get(f);
    if (!is) {
      const [any, own] = [false, true].map((isomer) => { const g = [...this.B.frags.values()].find((x) => this.alike(f, x, isomer)); return g && this.more(g, isomer) <= 0 ? 1 : 0; });
      this.standing.set(f, is = [any, own]);
    }
    return is;
  }
}

/**
 * What it costs to make a product of the atoms `as` of the molecules `from`, paired as `m`: molecules used up that stand by, then
 * another isomer made than was there (`left`: or one that leaves), then an isomer used up that stands by, then bonds drawn with
 * another order (a benzene ring either way), then motion.
 */
function costOf(A: Graph, B: Graph, same: Same, from: Keys[], m: NodeMap, as: Keys, left = 0): Cost {
  const by = from.filter((f) => f.size).map((f) => same.standsBy(f)), sum = (i: 0 | 1) => by.reduce((n, x) => n + x[i], 0);
  return [sum(0), otherIsomer(A, B, m, as) + left, sum(1), otherOrders(A, B, m, as), motion(A.sc, B.sc, m)];
}

/** The pairing of a group that left with molecule `f` of B that is nearest to being the same isomer, and how far it is from that, or null where they aren't the same atoms and bonds. */
function leftAs(A: Graph, B: Graph, group: Keys, f: Keys, spend: () => boolean): { way: NodeMap; off: number } | null {
  let best: { way: NodeMap; off: number } | null = null;
  for (const way of isomorphisms(A, B, group, f, [], [], spend)) {
    const off = otherIsomer(A, B, way, group);
    if (!best || off < best.off) best = { way, off };
    if (!off) break;
  }
  return best;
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
  let walked = 0;
  const walk = (atoms: number) => (walked += atoms) <= WALKED;
  // the groups that can leave: from an acyl carbon, or the OH of a tertiary alcohol
  // (what stays behind is worked out from the fragment and the group when it is wanted, not kept
  // for every leaving group: a copy of the whole fragment each time fills the memory of a polymer)
  const leaving: { centre: string; group: Set<string>; frag: Set<string>; tertiary: boolean }[] = [];
  const staysOf = (g: { group: Set<string>; frag: Set<string> }) => new Set([...g.frag].filter((k) => !g.group.has(k)));
  for (const frag of A.frags.values()) for (const centre of frag) {
    const acyl = A.acyl(centre), tertiary = !acyl && A.tertiary(centre);
    if (!acyl && !tertiary) continue;
    for (const l of A.nbr(centre)) {
      if (A.order(centre, l) !== 1 || !['7', '8', '16', '9', '17', '35', '53'].includes(A.z(l))) continue;
      const group = A.side(l, centre);
      // (each side() walks the fragment and is kept: a big one with many such bonds is given up on)
      if (!walk(group.size)) return null;
      if (group.has(centre) || (tertiary && (group.size > 1 || A.z(l) !== '8'))) continue;
      // (a tertiary ester loses its alkyl group as a cation: not an acyl transfer)
      if (acyl && A.nbr(l).some((q) => q !== centre && A.tertiary(q))) continue;
      leaving.push({ centre, group, frag, tertiary });
    }
  }
  if (!leaving.length) return null;
  const isAcid = (frag: Keys) => [...frag].some((c) => A.z(c) === '6' && A.acyl(c) && A.nbr(c).some((o) => A.z(o) === '8' && A.order(c, o) === 1 && A.nbr(o).length === 1));
  const same = new Same(A, B);
  // how far a group that leaves is from the isomers of it that the step made, none where none is drawn (each worked out once, within a budget of its own)
  const offs = new Map<Keys, [Keys, number][]>();
  let looked = 0;
  const leftOff = (group: Keys, product: Keys): number => {
    if (group.size < 3) return 0;
    let of = offs.get(group);
    if (!of) {
      const mine = kinds(A, group), orders = A.orders(group);
      of = [...B.frags.values()].flatMap((f): [Keys, number][] => {
        const got = f.size === group.size && B.orders(f) === orders && kinds(B, f) === mine && !same.isomerBefore(f) ? leftAs(A, B, group, f, () => ++looked <= BUDGET) : null;
        return got ? [[f, got.off]] : [];
      });
      offs.set(group, of);
    }
    const others = of.filter(([f]) => f !== product);
    return others.length ? others.reduce((n, [, off]) => Math.min(n, off), Infinity) : 0;
  };
  // (by their sizes: a drawing of many molecules isn't gone through for each group that leaves)
  const bySize = new Map<number, Set<string>[]>();
  for (const f of A.frags.values()) { const of = bySize.get(f.size); if (of) of.push(f); else bySize.set(f.size, [f]); }
  let best: [cost: Cost, m: NodeMap, group: Keys, product: Keys] | null = null;
  for (const product of B.frags.values()) {
    const made = kinds(B, product);
    // (there from the start: not what this step makes)
    if (same.thereBefore(product)) continue;
    for (const c of product) for (const x of B.nbr(c)) {
      const tertiary = B.tertiary(c);
      if ((!B.acyl(c) && !tertiary) || B.order(c, x) !== 1 || !['7', '8', '16'].includes(B.z(x))) continue;
      const beyond = B.side(c, x), open = beyond.has(x);
      if (!walk(beyond.size)) return null;
      for (const g of leaving) {
        if (g.tertiary !== tertiary) continue;
        // the other reactant: a molecule of its own, or the same one where a ring closes
        for (const other of open ? [new Set<string>()] : (bySize.get(product.size - g.frag.size + g.group.size) ?? []).filter((f) => f !== g.frag)) {
          if (g.frag.size - g.group.size + other.size !== product.size) continue;
          // (a tertiary alcohol with an acid: the acid stays whole, whichever of the two is asked about)
          if (g.tertiary ? !isAcid(other) : g.group.size === 1 && isAcid(g.frag) && [...other].some((o) => A.z(o) === '8' && A.nbr(o).length === 1 && A.nbr(o).some((q) => A.tertiary(q)))) continue;
          if (!walk(product.size)) return null;
          const as = new Set([...staysOf(g), ...other]);
          if (kinds(A, as) !== made) continue;
          for (const m of isomorphisms(A, B, as, product, [[g.centre, c]], [cut(c, x)], spend)) {
            // (a C=O stays a C=O: the drawing's own bond orders decide between ways that keep the atoms alike)
            const cost = costOf(A, B, same, [g.frag, other], m, as, leftOff(g.group, product));
            if (!best || cheaper(cost, best[0])) best = [cost, m, g.group, product];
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
  let walked = 0;
  // each of its two O or S comes from an alcohol or thiol, so is on another carbon too (not a hydrate's or hemiacetal's OH)
  const fromAlcohol = (c: string, x: string) => B.nbr(x).some((q) => q !== c && B.z(q) === '6');
  const single = (g: Graph, k: string) => g.nbr(k).filter((q) => ['8', '16'].includes(g.z(q)) && g.order(k, q) === 1);
  // the C=O of an aldehyde or ketone: no other heteroatom on its carbon
  const carbonyls = [...A.frags.values()].flatMap((frag) => [...frag].flatMap((c) => {
    const o = A.nbr(c).filter((q) => A.z(q) !== '6' && A.z(q) !== '1');
    return A.z(c) === '6' && o.length === 1 && A.z(o[0]) === '8' && A.order(c, o[0]) === 2 && A.nbr(o[0]).length === 1 ? [{ c, o: o[0], frag }] : [];
  }));
  if (!carbonyls.length) return null;
  // the molecules with an O or S, by their number of atoms, each with its place among them
  const bySize = new Map<number, { f: Keys; i: number }[]>(), able: Keys[] = [];
  for (const f of A.frags.values()) if ([...f].some((k) => ['8', '16'].includes(A.z(k)))) {
    const l = bySize.get(f.size), x = { f, i: able.length };
    if (l) l.push(x); else bySize.set(f.size, [x]);
    able.push(f);
  }
  /** One diol, or two molecules of an alcohol (drawn as two), of `size` atoms together and not `not`: found by their sizes, not from every pair. */
  function* together(size: number, not: Keys): Generator<Keys[]> {
    for (const { f } of bySize.get(size) ?? []) if (f !== not) yield [f];
    for (const [i, f] of able.entries()) if (f !== not) for (const g of bySize.get(size - f.size) ?? []) if (g.i > i && g.f !== not) yield [f, g.f];
  }
  const same = new Same(A, B);
  let best: [cost: Cost, m: NodeMap, group: Keys, product: Keys] | null = null;
  for (const product of B.frags.values()) {
    const made = kinds(B, product);
    // (there from the start: dioxane beside the acetal made, which has its formula, is not, nor is a dioxole, which has its atoms)
    if (same.thereBefore(product)) continue;
    for (const c of product) {
      const on = B.z(c) === '6' ? single(B, c) : [];
      if (on.length !== 2 || !on.every((x) => fromAlcohol(c, x))) continue;
      for (const { c: centre, o, frag } of carbonyls) {
        const stays = [...frag].filter((k) => k !== o);
        for (const fs of together(product.size - stays.length, frag)) {
          if ((walked += product.size) > WALKED) return null;
          const as = new Set([...stays, ...fs.flatMap((f) => [...f])]);
          if (kinds(A, as) !== made) continue;
          for (const m of isomorphisms(A, B, as, product, [[centre, c]], on.map((x) => cut(c, x)), spend)) {
            const cost = costOf(A, B, same, [frag, ...fs], m, as);
            if (!best || cheaper(cost, best[0])) best = [cost, m, new Set([o]), product];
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
        const cost = (otherOrders(A, B, way, fs[row]) + turnedOver(A, B, way, fs[row])) * 1e6 + motion(A.sc, B.sc, way);
        if (!near || cost < near[0]) near = [cost, way];
      }
      if (near) put(near[1]);
    });
  }
  // (a phenol's ring and a cyclohexanone have the same atoms: the one with the group's own bond orders first)
  const became = [...B.frags.values()].filter((f) => f !== product && ![...f].some((k) => taken.has(k)) && kinds(B, f) === kinds(A, group));
  // (and of those the same isomer, a trans alcohol rather than the cis one beside it)
  const far = (f: Keys) => Math.abs(B.orders(f) - A.orders(group));
  let left: { way: NodeMap; off: number } | null = null, least = Infinity;
  for (const f of became.sort((x, y) => far(x) - far(y))) {
    if (left && far(f) > least) break;
    const got = leftAs(A, B, group, f, spend);
    if (got && (!left || got.off < left.off)) { left = got; least = far(f); }
    if (left && !left.off) break;
  }
  if (left) put(left.way);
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

/**
 * The pairing with molecules of the same atoms and bonds told apart: 1-butene and 2-butene (or cis and trans) that stand by, drawn
 * in another order after the step, each go to their own rather than to the one in their place. Only whole molecules paired
 * with one another change partners, and only where fewer double bonds then move; `forced`, pairs chosen by hand, stay.
 */
export function eachToItsOwn(As: MScene, Bs: MScene, m: NodeMap, forced: NodeMap): NodeMap {
  const A = new Graph(As), B = new Graph(Bs), same = new Same(A, B);
  if (A.frags.size < 2 || B.frags.size < 2) return m;
  const pinned = new Set(forced.values()), from = new Map([...m].map(([k, v]) => [v, k]));
  /** The one molecule a molecule's atoms go to (or come from), 'none' where they have no partners, null where they go to several or a pair of them was chosen by hand. */
  const partner = (ks: Keys, to: NodeMap, of: Graph, held: { has(k: string): boolean }): string | null => {
    const at = new Set<string>();
    for (const k of ks) { if (held.has(k)) return null; const v = to.get(k); if (v !== undefined) at.add(of.sc.nodes.get(v)!.frag); }
    return at.size > 1 ? null : [...at][0] ?? 'none';
  };
  const goes = new Map([...A.frags].map(([k, f]) => [k, partner(f, m, B, forced)])), comes = new Map([...B.frags].map(([k, g]) => [k, partner(g, from, A, pinned)]));
  const out: NodeMap = new Map(m), done = new Set<string>();
  for (const [k0, f0] of A.frags) {
    const g0 = B.frags.get(goes.get(k0) ?? '');
    if (done.has(k0) || !g0 || !same.ways(f0, g0).length || !same.moved(f0, g0)) continue;
    // every molecule like it on both sides that is whole after the step, or has no partner
    let gs = [...B.frags].filter(([k, g]) => comes.get(k) !== null && same.ways(f0, g).length).map(([k]) => k);
    let fs = [...A.frags].filter(([k, f]) => goes.get(k) !== null && same.ways(f, g0).length).map(([k]) => k);
    fs = fs.filter((k) => goes.get(k) === 'none' || gs.includes(goes.get(k)!));
    gs = gs.filter((k) => comes.get(k) === 'none' || fs.includes(comes.get(k)!));
    for (const k of fs) done.add(k);
    if (fs.length < 2 && gs.length < 2) continue;
    const cost = fs.map((f) => gs.map((g) => same.moved(A.frags.get(f)!, B.frags.get(g)!)));
    // (as many as can be paired; one with no partner now counts as all its atoms)
    const now = fs.reduce((n, f, i) => { const j = gs.indexOf(goes.get(f)!); return j < 0 ? n : n + cost[i][j]; }, 0) + Math.max(0, Math.min(fs.length, gs.length) - fs.filter((f) => goes.get(f) !== 'none').length) * f0.size;
    const [rows, cols] = linearSumAssignment(fs.map((f, i) => gs.map((g, j) => cost[i][j] * 1e6 + (goes.get(f) === g ? 0 : 1))));
    if (rows.reduce((n, row, i) => n + cost[row][cols[i]], 0) >= now) continue;
    const ways = rows.map((row, i) => same.ways(A.frags.get(fs[row])!, B.frags.get(gs[cols[i]])!));
    // (a great many molecules use up the search: they stay as they were)
    if (ways.some((w) => !w.length)) continue;
    for (const f of fs) for (const k of A.frags.get(f)!) out.delete(k);
    rows.forEach((row, i) => {
      const f = A.frags.get(fs[row])!, cost = (way: NodeMap) => (otherOrders(A, B, way, f) + turnedOver(A, B, way, f)) * 1e6 + motion(As, Bs, way);
      let near = ways[i][0], least = cost(near);
      for (const way of ways[i].slice(1)) { const c = cost(way); if (c < least) { near = way; least = c; } }
      for (const [k, v] of near) out.set(k, v);
    });
  }
  return out;
}

/**
 * The pairing with the cis and trans forms of one molecule told apart in any step: where both are drawn and one or both react, each
 * goes where its double bonds are kept as they are drawn, not to the place nearest to it. Whole molecules change places, so the
 * same bonds are made and broken. Only cis and trans: an enol and its ketone are two reactants, and which of them has a double bond
 * where the product does says nothing about which became what. Those with an atom in `held`, or paired with one, stay.
 */
export function isomersApart(As: MScene, Bs: MScene, m: NodeMap, held: ReadonlySet<string>): NodeMap {
  const back = (x: NodeMap): NodeMap => new Map([...x].map(([k, v]) => [v, k])), A = new Graph(As), B = new Graph(Bs);
  // (the isomers before the arrow, then those after it: the product made and the other isomer of it that was there)
  const first = tradeIsomers(A, B, m, held);
  const inv = back(first), next = tradeIsomers(B, A, inv, new Set([...held].flatMap((k) => first.get(k) ?? [])));
  return next === inv ? first : back(next);
}

/** isomersApart for the molecules of A. */
function tradeIsomers(A: Graph, B: Graph, m: NodeMap, held: ReadonlySet<string>): NodeMap {
  const same = new Same(A, A), done = new Set<Keys>(), all = [...A.frags.values()].filter((f) => f.size > 2 && ![...f].some((k) => held.has(k)));
  /** The ways of pairing two molecules that differ in cis and trans at most. */
  const ways = (f: Keys, f2: Keys) => same.ways(f, f2).filter((way) => !shifted(A, A, way, f));
  let out = m, looked = 0;
  for (const f0 of all) {
    if (done.has(f0)) continue;
    const fs = all.filter((f) => !done.has(f) && ways(f0, f).length);
    for (const f of fs) done.add(f);
    if (fs.length < 2 || fs.every((f) => !same.moved(f0, f))) continue;
    /** What it costs to pair molecule `f` as it is now, or as another of them is, atom for atom by `way`; and that pairing. */
    const as = (f: Keys, way?: NodeMap): [Cost, NodeMap] => {
      const to: NodeMap = new Map();
      for (const k of f) { const v = m.get(way ? way.get(k)! : k); if (v !== undefined) to.set(k, v); }
      const ks = new Set(to.keys());
      looked += f.size;
      return [[otherIsomer(A, B, to, ks), otherOrders(A, B, to, ks), motion(A.sc, B.sc, to)], to];
    };
    const table = fs.map((f) => fs.map((f2) => {
      if (f === f2) return as(f);
      let best: [Cost, NodeMap] | null = null;
      for (const way of looked > SAME_BUDGET ? [] : ways(f, f2)) { const got = as(f, way); if (!best || cheaper(got[0], best[0])) best = got; }
      return best;
    }));
    // (a great many molecules use up the search: they stay as they were)
    if (looked > SAME_BUDGET || table.some((row) => row.some((x) => !x))) continue;
    const [rows, cols] = linearSumAssignment(table.map((row, i) => row.map((x, j) => x![0][0] * 1e6 + (i === j ? 0 : 1))));
    if (rows.reduce((n, row, i) => n + table[row][cols[i]]![0][0] - table[row][row]![0][0], 0) > -1e-6) continue;
    if (out === m) out = new Map(m);
    for (const f of fs) for (const k of f) out.delete(k);
    rows.forEach((row, i) => { for (const [k, v] of table[row][cols[i]]![1]) out.set(k, v); });
  }
  return out;
}
