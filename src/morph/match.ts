// SPDX-License-Identifier: MIT
// Part of the reaction animation ported from cdxmorph by Ryan Shenvi (MIT; see scene.ts).
//
// Which atom of one structure becomes which atom of the next. Purely geometric and topological:
// atoms pair by where they sit (after fitting one drawing onto the other), by their label, and
// by whether their neighbours pair too; or by growing a correspondence along the bonds.

import type { Vec } from '../geom';
import { linearSumAssignment, procrustes, apply } from './assign';
import type { MNode, MScene } from './scene';
import { isotopeClash } from './kind';

export type NodeMap = Map<string, string>;

/** Label in a form that ignores which way round it is drawn ("" for a plain carbon). */
const lab = (n: MNode): string => n.label?.canon ?? '';
/** The element a label's bonds meet ("" for a plain carbon). */
const attachOf = (n: MNode): string => (n.label ? n.label.attach : '');
/** The element and mass an atom is, or a group label's bonds meet ("8^18"), for holding isotopes apart. */
export const massOf = (n: MNode): string => n.at ?? n.el;
/** The element alone, without its mass and deuterium ("6" of 13CD3, "6^13+2,2,2"). */
const elementOf = (n: MNode): string => { const s = massOf(n), at = s.search(/[\^+]/); return at < 0 ? s : s.slice(0, at); };
/** Two atoms of one element with different masses (¹⁸O and O, D and H, an ¹⁸OMe label and a plain O). */
const otherIsotope = (x: MNode, y: MNode): boolean => { const p = elementOf(x), q = elementOf(y); return p === q && isotopeClash(massOf(x), massOf(y)); };
/** Two atoms of different elements, both of them known (not an R or a label that names no atom). */
export const otherElement = (x: MNode, y: MNode): boolean => { const p = elementOf(x), q = elementOf(y); return p !== q && /^\d+$/.test(p) && /^\d+$/.test(q); };
/** A labeled isotope and an atom of another element: never paired (or a chain would turn end for end, C for O, to dodge an ¹⁸O). */
const isotopeAway = (x: MNode, y: MNode): boolean => { const p = elementOf(x), q = elementOf(y); return p !== q && isotopeClash(massOf(x), massOf(y)); };
/**
 * What pairing an atom with one of another isotope costs in the assignment: more than with an
 * atom of another element (16), so an ¹⁸O is not traded for a carbon, but less than two such
 * swaps, so a molecule isn't turned end for end to dodge it. The pair itself is dropped after.
 */
const ISOTOPE_COST = 20;

/** Whether two structures have too many atoms to be paired by position: the time grows as the cube of their number, about 5 seconds for 500 atoms each. They are paired along their bonds. */
export const tooManyToPlace = (A: MScene, B: MScene): boolean => A.nodes.size * B.nodes.size > 500 * 500;
/** Whether they have too many to be paired automatically at all: along the bonds takes about 5 seconds for 1,000 atoms each. */
export const tooManyToPair = (A: MScene, B: MScene): boolean => A.nodes.size * B.nodes.size > 1000 * 1000;

/**
 * Hungarian assignment on aligned position + label + degree, refined by neighbour consistency
 * (pairs whose neighbours also pair get cheaper). `forced` pins pairs the person chose.
 */
export function matchNodes(A: MScene, B: MScene, forced: NodeMap = new Map(), maxCost = 22, iters = 6, consistency = 3): NodeMap {
  const ka = [...A.nodes.keys()], kb = [...B.nodes.keys()];
  if (!ka.length || !kb.length) return new Map();
  if (tooManyToPlace(A, B)) {
    const own: NodeMap = new Map([...forced].filter(([a, b]) => A.nodes.has(a) && B.nodes.has(b)));
    return tooManyToPair(A, B) ? own : matchConnectivity(A, B, own);
  }
  const ia = new Map(ka.map((k, i) => [k, i])), ib = new Map(kb.map((k, j) => [k, j]));
  const na = A.nbr, nb = B.nbr;
  const PB = kb.map((k) => B.nodes.get(k)!.p);
  const pen: number[][] = ka.map((a) => kb.map((b) => {
    const A_ = A.nodes.get(a)!, B_ = B.nodes.get(b)!;
    const la = lab(A_), lb = lab(B_);
    let c = 0;
    if (isotopeAway(A_, B_)) c += 1e3;
    else if (otherIsotope(A_, B_)) c += ISOTOPE_COST;
    else if (la !== lb) {
      const ea = attachOf(A_), eb = attachOf(B_);
      if (ea && ea === eb) c += 6 + 1.5 * Math.abs(la.length - lb.length);
      else c += la && lb ? 1e3 : 16;
    }
    return c + 2.5 * Math.abs(na.get(a)!.length - nb.get(b)!.length);
  }));

  const fit = (P: Vec[]): [NodeMap, number] => {
    let R: [number, number, number, number] = [1, 0, 0, 1];
    const pm = mean(P), bm = mean(PB);
    let t = { x: bm.x - pm.x, y: bm.y - pm.y };
    let m: NodeMap = new Map();
    let bonus: number[][] | null = null;
    let was: NodeMap | null = null;
    for (let it = 0; it < iters; it++) {
      const C = ka.map((_, i) => {
        const q = apply({ R, t }, P[i]);
        return kb.map((_, j) => Math.hypot(q.x - PB[j].x, q.y - PB[j].y) + pen[i][j] - (bonus ? bonus[i][j] : 0));
      });
      for (const [a, b] of forced) {
        const i = ia.get(a), j = ib.get(b);
        if (i === undefined || j === undefined) continue;
        for (let jj = 0; jj < kb.length; jj++) C[i][jj] += 1e6;
        for (let ii = 0; ii < ka.length; ii++) C[ii][j] += 1e6;
        C[i][j] = -1e6;
      }
      const [ri, ci] = linearSumAssignment(C);
      m = new Map();
      ri.forEach((i, k) => {
        const j = ci[k];
        // (an atom never becomes one of another isotope unless the person paired them)
        if (forced.has(ka[i]) || (C[i][j] <= maxCost && !otherIsotope(A.nodes.get(ka[i])!, B.nodes.get(kb[j])!))) m.set(ka[i], kb[j]);
      });
      if (m.size < 3) break;
      const X = [...m.keys()].map((a) => P[ia.get(a)!]);
      const Y = [...m.values()].map((b) => PB[ib.get(b)!]);
      ({ R, t } = procrustes(X, Y));
      // the same pairing as the round before gives the same fit and the same costs, so every
      // further round would only repeat it: stop (each round is a full assignment; review F644)
      if (was && sameMap(was, m)) break;
      was = m;
      bonus = ka.map(() => kb.map(() => 0));
      for (const [a, b] of m) for (const x of na.get(a)!) for (const y of nb.get(b)!) bonus[ia.get(x)!][ib.get(y)!] += consistency;
    }
    let resid = 0;
    for (const [a, b] of m) { const q = apply({ R, t }, P[ia.get(a)!]); const r = PB[ib.get(b)!]; resid += Math.hypot(q.x - r.x, q.y - r.y); }
    return [m, resid];
  };

  // Try the drawing both ways round: the refit is a proper rotation, so it can never fit two
  // drawings that are mirror images, which is how a structure redrawn after a turn in three
  // dimensions arrives. More pairs wins; ties go to the smaller residual.
  let best: [number, number, NodeMap] | null = null;
  for (const flip of [1, -1]) {
    const [m, resid] = fit(ka.map((k) => { const p = A.nodes.get(k)!.p; return { x: p.x * flip, y: p.y }; }));
    // (a symmetric structure fits as well both ways round: then it stays the way it is drawn, rather than flipping over)
    if (!best || m.size > best[0] || (m.size === best[0] && -resid > best[1] + 1e-3 * (1 + Math.abs(best[1])))) best = [m.size, -resid, m];
  }
  return best![2];
}

/** Do two pairings pair the same atoms the same way? */
const sameMap = (a: NodeMap, b: NodeMap): boolean => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

const mean = (P: Vec[]): Vec => {
  let x = 0, y = 0;
  for (const p of P) { x += p.x; y += p.y; }
  return { x: x / (P.length || 1), y: y / (P.length || 1) };
};

/** Neighbours of `k` in the order they are drawn around it. */
function ringOrder(sc: MScene, k: string): string[] {
  const p = sc.nodes.get(k)!.p;
  return sc.nbr.get(k)!
    .map((q) => { const r = sc.nodes.get(q)!.p; return [Math.atan2(r.y - p.y, r.x - p.x), q] as const; })
    .sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1))
    .map((x) => x[1]);
}

/**
 * Grow a correspondence outward from one paired atom. Moving or turning a drawing keeps the
 * order bonds leave an atom in, and reflecting it reverses that order, so the cyclic order of
 * neighbours is the part of a drawing worth trusting when the two sit anywhere on the page.
 */
function growEmbedding(A: MScene, B: MScene, a0: string, b0: string, flip: boolean, compat: (x: string, y: string) => boolean): NodeMap {
  const m: NodeMap = new Map([[a0, b0]]);
  const inv = new Map([[b0, a0]]);
  const dq: [string, string][] = [[a0, b0]];
  while (dq.length) {
    const [a, b] = dq.shift()!;
    const oa = ringOrder(A, a);
    let ob = ringOrder(B, b);
    if (flip) ob = [...ob].reverse();
    if (!oa.length || !ob.length) continue;
    let best = -1, bestOff = 0;
    for (let off = 0; off < ob.length; off++) {
      let s = 0;
      oa.forEach((x, i) => {
        const y = ob[(i + off) % ob.length];
        if (m.has(x)) s += m.get(x) === y ? 3 : -3;
        else if (inv.has(y)) s -= 1;
        else if (compat(x, y)) s += 1;
      });
      if (s > best) { best = s; bestOff = off; }
    }
    oa.forEach((x, i) => {
      const y = ob[(i + bestOff) % ob.length];
      if (m.has(x) || inv.has(y) || !compat(x, y)) return;
      m.set(x, y);
      inv.set(y, x);
      dq.push([x, y]);
    });
  }
  return m;
}

/** Two atoms or labels that are one another's: one element in one mass, and not two different groups (Boc and Bn). */
export const sameAtom = (x: MNode, y: MNode): boolean => x.el === y.el || (elementOf(x) === elementOf(y) && !isotopeClash(massOf(x), massOf(y)) && !(x.el.startsWith('group:') && y.el.startsWith('group:')));

/** Two groups paired outward from the atoms that join them (`at`, themselves paired) by their bonds, the way round that pairs more atoms, or moves them less. */
export function matchBranch(A: MScene, B: MScene, at: [string, string], join: [string, string]): NodeMap {
  const compat = (x: string, y: string) => x !== at[0] && y !== at[1] && sameAtom(A.nodes.get(x)!, B.nodes.get(y)!);
  const [one, other] = [false, true].map((flip) => growEmbedding(A, B, join[0], join[1], flip, compat));
  return other.size > one.size || (other.size === one.size && motion(A, B, other) < motion(A, B, one) - 1e-6) ? other : one;
}

/** Seed pairs matchConnectivity grows a pairing from, at most (each both ways round). */
export const SEEDS = 1000;
/** The same for a tangle, where an atom has more bonds than any real one: each pairing grown there takes as long as dozens of a molecule's. */
const TANGLE_SEEDS = 60;
const MOST_BONDS = 16;

/** Whether two atoms of the drawings can be the same one by their labels and bonds: one label or group, one isotope, and at most one bond more or fewer. */
const alikeIn = (A: MScene, B: MScene) => (x: string, y: string): boolean => {
  const X = A.nodes.get(x)!, Y = B.nodes.get(y)!;
  const ea = attachOf(X), eb = attachOf(Y);
  const same = (lab(X) === lab(Y) || (!!ea && ea === eb)) && !otherIsotope(X, Y) && !isotopeAway(X, Y);
  return same && Math.abs(A.nbr.get(x)!.length - B.nbr.get(y)!.length) <= 1;
};

/** The pairing that pairs chosen by hand give, grown from each along the bonds: for structures too large to look for one (tooManyToPair). */
export function matchFrom(A: MScene, B: MScene, forced: NodeMap): NodeMap {
  const compat = alikeIn(A, B), taken = new Set(forced.values()), out: NodeMap = new Map(forced);
  for (const [a0, b0] of forced) {
    if (!A.nodes.has(a0) || !B.nodes.has(b0)) continue;
    // (what an earlier pair reached is its own; of the two ways round, the one that carries more bonds, or moves the atoms less)
    const free = (x: string, y: string) => compat(x, y) && !out.has(x) && !taken.has(y);
    const [one, other] = [false, true].map((flip) => growEmbedding(A, B, a0, b0, flip, free)), n = matchBonds(A, B, other).size - matchBonds(A, B, one).size;
    for (const [x, y] of n > 0 || (n === 0 && motion(A, B, other) < motion(A, B, one) - 1e-6) ? other : one) { out.set(x, y); taken.add(y); }
  }
  return out;
}

/**
 * Pair two drawings by their connectivity, not their positions: seeded at every compatible
 * pair of atoms and grown along the bonds both ways round; the pairing carrying the most bonds
 * wins. It finds a shared skeleton wherever it sits on the page.
 */
export function matchConnectivity(A: MScene, B: MScene, forced: NodeMap = new Map()): NodeMap {
  const nA = A.nbr, nB = B.nbr;
  const compat = alikeIn(A, B);
  const byA = new Map<string, string[]>();
  let count = 0;
  for (const a of A.nodes.keys()) {
    const bs = [...B.nodes.keys()].filter((b) => compat(a, b));
    if (bs.length) { byA.set(a, bs); count += bs.length; }
  }
  // every compatible pair seeds a pairing on a small step; on a big one (two 100-atom drawings
  // have some 10⁴ such pairs) only the atoms of A with the fewest partners (its rarest labels,
  // then its most bonded atoms), each with every partner it has, up to SEEDS pairs: a shared
  // skeleton holding any of them is still found from it (review F141)
  let seeds: [string, string][] = [];
  const most = [nA, nB].some((nbr) => [...nbr.values()].some((n) => n.length > MOST_BONDS)) ? TANGLE_SEEDS : SEEDS;
  if (count <= most) for (const [a, bs] of byA) for (const b of bs) seeds.push([a, b]);
  else {
    const order = [...byA.keys()].sort((x, y) => byA.get(x)!.length - byA.get(y)!.length || nA.get(y)!.length - nA.get(x)!.length);
    for (const a of order) {
      const bs = byA.get(a)!;
      if (seeds.length && seeds.length + bs.length > most) break;
      seeds = seeds.concat((most < SEEDS ? bs.slice(0, most) : bs).map((b): [string, string] => [a, b]));
    }
  }
  let best: NodeMap = new Map(), bestN = -1, bestAt = Infinity, bestMove = Infinity;
  for (const [a0, b0] of [...forced, ...seeds]) {
    if (!compat(a0, b0)) continue;
    for (const flip of [false, true]) {
      let m = growEmbedding(A, B, a0, b0, flip, compat);
      if (forced.size && [...forced].some(([k, v]) => (m.get(k) ?? v) !== v)) {
        const taken = new Set(forced.values());
        const keep: NodeMap = new Map();
        for (const [k, v] of m) if ((forced.get(k) ?? v) === v && !forced.has(k) && !taken.has(v)) keep.set(k, v);
        for (const [k, v] of forced) keep.set(k, v);
        m = keep;
      }
      // as many bonds carried as can be; of pairings that carry as many, the one that changes the fewest atoms (changedAt),
      // and of a symmetric structure's equal ways round the one that moves them least
      const n = matchBonds(A, B, m).size;
      if (n < bestN) continue;
      const at = changedAt(A, B, m);
      if (n === bestN && at > bestAt) continue;
      const move = motion(A, B, m);
      if (n > bestN || at < bestAt || move < bestMove - 1e-6) { best = m; bestN = n; bestAt = at; bestMove = move; }
    }
  }
  return best;
}

/**
 * How many atoms of a pairing lose or gain a neighbor in it. Bromobenzene drawn turned beside benzonitrile fits it six ways
 * round, each with all its ring bonds; the one where a single carbon loses the Br and gains the CN is the reaction, not the
 * five where one ring carbon loses a group and another one gains it.
 */
export function changedAt(A: MScene, B: MScene, m: NodeMap): number {
  let n = 0;
  for (const [a, b] of m) {
    const from = A.nbr.get(a)!, to = B.nbr.get(b)!;
    if (from.length !== to.length || from.some((x) => { const y = m.get(x); return y === undefined || !to.includes(y); })) n++;
  }
  return n;
}

/**
 * How far a pairing moves the atoms, once the drawing is turned and shifted to fit (turned only:
 * a reflection is a flip the animation has to show). Two pairings of a symmetric structure that
 * carry the same bonds differ here: the one that swaps its mirror-image halves twists it over.
 */
export function motion(A: MScene, B: MScene, m: NodeMap): number {
  const ks = [...m.keys()].filter((k) => A.nodes.has(k) && B.nodes.has(m.get(k)!));
  if (ks.length < 2) return 0;
  const X = ks.map((k) => A.nodes.get(k)!.p), Y = ks.map((k) => B.nodes.get(m.get(k)!)!.p);
  const f = procrustes(X, Y, false);
  let e = 0;
  X.forEach((x, i) => { const q = apply(f, x); e += (q.x - Y[i].x) ** 2 + (q.y - Y[i].y) ** 2; });
  return e;
}

/**
 * Pair A onto B one drawn fragment at a time: two molecules drawn apart that the next structure
 * joins (a reagent coming in) can't both be fitted by one rigid move. Larger fragment first.
 */
export function matchFragments(A: MScene, B: MScene, forced: NodeMap = new Map(), matcher: (A: MScene, B: MScene, forced: NodeMap) => NodeMap = matchNodes): NodeMap {
  const count = new Map<string, number>();
  for (const n of A.nodes.values()) count.set(n.frag, (count.get(n.frag) ?? 0) + 1);
  const frags = [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!);
  if (frags.length < 2) return new Map();
  const out: NodeMap = new Map(forced);
  const taken = new Set(forced.values());
  for (const f of frags) {
    const sub = A.fragment(f);
    if (sub.nodes.size < 2) continue;
    const keep: NodeMap = new Map([...forced].filter(([k]) => sub.nodes.has(k)));
    // later fragments are fitted to what is left of B, so a second reactant is not drawn onto
    // the atoms the first already took (an enol and the ketone it attacks, both fitting the aldol)
    const mine = new Set(keep.values());
    const rest = [...taken].some((v) => !mine.has(v)) ? B.without(new Set([...taken].filter((v) => !mine.has(v)))) : B;
    for (const [k, v] of matcher(sub, rest, keep)) {
      if (out.has(k) || taken.has(v)) continue;
      out.set(k, v);
      taken.add(v);
    }
  }
  return out;
}

/** Changes keepWhole tries on one step, at most. */
const SWAPS = 4000;

/**
 * A pairing with the atoms left over on both sides joined up where one exchange of partners does it.
 * Fitting the biggest molecule first gives its every atom a partner, also the one that leaves: in an acid
 * and methanol going to the methyl ester and water, the acid's OH takes the ester oxygen, methanol's OH is left
 * the water (or nothing), and its methyl has no partner. So the small molecule's oxygen takes that place and what
 * had it goes to the water instead. The new pairing is kept when the small molecule then stays whole and it
 * carries more bonds, or as many with more atoms: the labeled oxygen of methanol does end up in the ester
 * (Roberts and Urey, J. Am. Chem. Soc. 1938, 60, 2391).
 * Pairs chosen by hand (`forced`) stay as they are.
 */
export function keepWhole(A: MScene, B: MScene, m0: NodeMap, forced: NodeMap = new Map()): NodeMap {
  let m: NodeMap = new Map(m0), n = matchBonds(A, B, m).size, tries = 0;
  const alike = (a: string, b: string) => massOf(A.nodes.get(a)!) === massOf(B.nodes.get(b)!);
  const same = (a: string, b: string) => alike(a, b) && lab(A.nodes.get(a)!) === lab(B.nodes.get(b)!);
  const onPorS = (sc: MScene, k: string) => sc.nbr.get(k)!.some((q) => ['15', '16'].includes(massOf(sc.nodes.get(q)!).split('^')[0]));
  /** The C=O oxygen and the other one (the OH) of the acid group A's oxygen `k` is in; null when it is in none. */
  const acid = (k: string): { double: string; single: string } | null => {
    for (const c of A.nbr.get(k)!) {
      if (massOf(A.nodes.get(c)!).split('^')[0] !== '6') continue;
      const os = A.nbr.get(c)!.filter((o) => massOf(A.nodes.get(o)!).split('^')[0] === '8'), isDouble = (o: string) => A.bonds.get(A.bondBetween(c, o)!)?.order === 2;
      const double = os.find(isDouble), single = os.find((o) => !isDouble(o));
      if (os.length === 2 && double && single && A.nbr.get(single)!.length === 1) return { double, single };
    }
    return null;
  };
  const members = new Map<string, string[]>();
  for (const [k, x] of A.nodes) members.set(x.frag, [...(members.get(x.frag) ?? []), k]);
  const frag = (k: string) => A.nodes.get(k)!.frag;
  const better = (): NodeMap | null => {
    const inv = new Map([...m].map(([a, b]) => [b, a]));
    const freeB = [...B.nodes.keys()].filter((b) => !inv.has(b));
    /** The pairing with atom `x` going to `y` and what had `y` going to where `x` went, to a left-over atom of its element, or nowhere; `more` too. Null: no better. */
    const exchange = (x: string, y: string, more?: [string, string]): NodeMap | null => {
      const x2 = inv.get(y);
      // (between two molecules, at an oxygen, a nitrogen or the like: within one, or at a carbon, the fit knows better)
      if (x2 === undefined || x2 === x || !alike(x, y) || forced.has(x) || forced.has(x2) || frag(x2) === frag(x) || massOf(A.nodes.get(x)!).split('^')[0] === '6') return null;
      const y2 = m.get(x) ?? freeB.filter((b) => b !== more?.[1] && alike(x2, b)).sort((p, q) => B.nbr.get(p)!.length - B.nbr.get(q)!.length)[0];
      // (none left: the water isn't drawn. The acid's OH then has no partner, as an acid gives its C–O bond up; a
      // phenol keeps its own, its methyl ether's oxygen)
      if (y2 === undefined ? !acid(x2) || !!acid(x) || forced.has(acid(x2)!.single) : !alike(x2, y2)) return null;
      // (an oxygen that ends up on phosphorus or sulfur is the alcohol's, its C–O bond broken, as in the Mitsunobu
      // reaction: the acid's oxygen has no reason to go there)
      if (y2 !== undefined && onPorS(B, y2) && !onPorS(A, x2)) return null;
      // (nor does an acid's OH take the ester's oxygen from a phenol or an alcohol, which would then go as the water)
      else if (acid(x)?.single === x && !acid(x2)) return null;
      const next: NodeMap = new Map(m);
      if (more) next.set(...more);
      next.set(x, y);
      // (the fit may have the acid's two oxygens the other way round: it is the OH that goes)
      const group = acid(x2);
      let out = x2;
      if (group && x2 === group.double && !forced.has(group.single) && same(group.single, y)) {
        out = group.single;
        const at = next.get(out);
        next.delete(x2);
        if (at !== undefined && at !== y2) next.set(x2, at);
      }
      if (y2 === undefined) next.delete(out); else next.set(out, y2);
      // the rest of the small molecule follows along its bonds
      const had = new Set(next.values()), queue = [x, ...(more ? [more[0]] : [])];
      for (const p of queue) for (const q of A.nbr.get(p)!) {
        if (next.has(q)) continue;
        const to = B.nbr.get(next.get(p)!)!.find((v) => !had.has(v) && same(q, v));
        if (to !== undefined) { next.set(q, to); had.add(to); queue.push(q); }
      }
      if (!members.get(frag(x))!.every((k) => next.has(k))) return null;
      const k = matchBonds(A, B, next).size;
      // (as good a pairing is enough for one that takes an acid's own oxygen off the ester)
      if (k < n || (k === n && next.size < m.size + (group && !acid(x) ? 0 : 1))) return null;
      n = k;
      return next;
    };
    for (const a of A.nodes.keys()) if (!m.has(a)) {
      // its neighbor's partner joined to a left-over atom like it (methanol's carbon, the ester's methyl)
      for (const b of freeB) if (same(a, b)) for (const x of A.nbr.get(a)!) for (const y of B.nbr.get(b)!) {
        if (++tries > SWAPS) return null;
        const next = exchange(x, y, [a, b]);
        if (next) return next;
      }
      // or itself, left over beside a neighbor that has its partner (ethanol's oxygen, its ethyl group in the ester)
      for (const x of A.nbr.get(a)!) for (const y of m.has(x) ? B.nbr.get(m.get(x)!)! : []) {
        if (++tries > SWAPS) return null;
        const next = exchange(a, y);
        if (next) return next;
      }
    }
    // every atom paired, but the phenol's oxygen with the water and the acid's OH with the ester's: as good a fit, the other way round
    for (const a of A.nodes.keys()) if (m.has(a) && !acid(a)) for (const x of A.nbr.get(a)!) for (const y of m.has(x) ? B.nbr.get(m.get(x)!)! : []) {
      const x2 = inv.get(y);
      if (x2 === undefined || x2 === a || y === m.get(a) || !acid(x2) || B.nbr.get(m.get(x)!)!.includes(m.get(a)!)) continue;
      if (++tries > SWAPS) return null;
      const next = exchange(a, y);
      if (next) return next;
    }
    return null;
  };
  for (let next = better(); next; next = better()) m = next; // bounded: each round carries more bonds, pairs more atoms or takes an acid's OH off an ester for good
  return m;
}

/** Partial pairings matchEquivalent tries before it gives up (the caller then pairs by position). */
export const EQUIV_BUDGET = 200_000;

/**
 * Atoms of two drawings of the SAME molecule (an equivalency sign between them), paired by
 * connectivity: an isomorphism of the drawn bonds with labels and degrees as constraints. Where
 * the molecule has symmetry, the solution that moves the atoms least wins. `forced` pins pairs
 * chosen by hand (the rest of a symmetric pairing then follows them). The atoms are tried along
 * the bonds, so a wrong choice is found at once, and the search stops after `budget` partial
 * pairings (review F142); an empty map means none was found.
 */
export function matchEquivalent(A: MScene, B: MScene, limit = 400, forced: NodeMap = new Map(), budget = EQUIV_BUDGET): NodeMap {
  const nA = A.nbr, nB = B.nbr;
  const deg = (k: string) => nA.get(k)!.length;
  // each part of the drawing from a pinned atom, else its most-bonded one, then outward along the bonds
  const ka: string[] = [];
  const placed = new Set<string>();
  const starts = [...forced.keys()].filter((k) => A.nodes.has(k)).concat([...A.nodes.keys()].sort((x, y) => deg(y) - deg(x)));
  for (const s0 of starts) {
    if (placed.has(s0)) continue;
    placed.add(s0);
    const queue = [s0];
    for (let qi = 0; qi < queue.length; qi++) {
      ka.push(queue[qi]);
      for (const w of [...nA.get(queue[qi])!].sort((x, y) => deg(y) - deg(x))) {
        if (placed.has(w)) continue;
        placed.add(w);
        queue.push(w);
      }
    }
  }
  const pinned = new Set(forced.values());
  // the atoms of B an atom of A may be, in B's order: with as many bonds and the same label (looked up, not gone through for each atom)
  const alike = new Map<string, string[]>(), place = new Map<string, number>();
  const kind = (sc: MScene, k: string) => `${sc.nbr.get(k)!.length} ${lab(sc.nodes.get(k)!)}`;
  for (const v of B.nodes.keys()) {
    place.set(v, place.size);
    const key = kind(B, v), l = alike.get(key);
    if (l) l.push(v); else alike.set(key, [v]);
  }
  const fitsAt = (u: string, v: string) => !otherIsotope(B.nodes.get(v)!, A.nodes.get(u)!) && (forced.has(u) ? forced.get(u) === v : !pinned.has(v));
  for (const u of A.nodes.keys()) if (!alike.get(kind(A, u))?.some((v) => fitsAt(u, v))) return new Map();
  const m: NodeMap = new Map(), inv = new Map<string, string>();
  /** The atoms to try for `u`: beside the partner of a neighbor that has one, else any. */
  const choices = (u: string): string[] => {
    const by = nA.get(u)!.find((w) => m.has(w));
    if (by === undefined) return alike.get(kind(A, u))!;
    const key = kind(A, u);
    return nB.get(m.get(by)!)!.filter((v) => kind(B, v) === key).sort((x, y) => place.get(x)! - place.get(y)!);
  };
  const sols: NodeMap[] = [], most = Math.min(limit, Math.max(1, Math.ceil((limit * 1000) / Math.max(1, ka.length))));
  let tried = 0, passed = 0;
  // (one entry for each atom placed so far, not a call inside a call: a chain of thousands of atoms would overflow the stack)
  const at: { from: string[]; next: number }[] = ka.length ? [{ from: choices(ka[0]), next: 0 }] : [];
  // bounded: each round tries one more partner, up to the budget, or goes back to the atom before
  while (at.length && sols.length < most && tried <= budget) {
    const top = at[at.length - 1], u = ka[at.length - 1], had = m.get(u);
    if (had !== undefined) { m.delete(u); inv.delete(had); }
    const v = top.from[top.next++];
    if (v === undefined) { at.pop(); continue; }
    // (those that are taken count for less, but count: many small molecules have as many to pass over for each)
    if (inv.has(v) || !fitsAt(u, v)) { if (++passed > 20 * budget) break; continue; }
    if (++tried > budget) break;
    if (nA.get(u)!.some((w) => m.has(w) && !nB.get(v)!.includes(m.get(w)!))) continue;
    if (nB.get(v)!.some((x) => inv.has(x) && !nA.get(u)!.includes(inv.get(x)!))) continue;
    m.set(u, v); inv.set(v, u);
    if (at.length === ka.length) sols.push(new Map(m));
    else at.push({ from: choices(ka[at.length]), next: 0 });
  }
  if (!sols.length) return new Map();
  if (sols.length === 1) return sols[0];
  const cost = (s: NodeMap) => {
    const X = [...s.keys()].map((u) => A.nodes.get(u)!.p), Y = [...s.values()].map((v) => B.nodes.get(v)!.p);
    let best = Infinity;
    for (const reflect of [false, true]) {
      const f = procrustes(X, Y, reflect);
      let e = 0;
      X.forEach((x, i) => { const q = apply(f, x); e += (q.x - Y[i].x) ** 2 + (q.y - Y[i].y) ** 2; });
      best = Math.min(best, e);
    }
    return best;
  };
  return sols.reduce((a, b) => (cost(b) < cost(a) ? b : a));
}

/** A bond of A → the bond of B joining the partners of its atoms. */
export function matchBonds(A: MScene, B: MScene, nmap: NodeMap): Map<string, string> {
  const inv = new Map<string, string>();
  for (const [k, v] of nmap) inv.set(v, k);
  const key = (u: string, v: string) => (u < v ? u + '|' + v : v + '|' + u);
  const bkey = new Map<string, string>();
  for (const [bid, b] of B.bonds) {
    const u = inv.get(b.b), v = inv.get(b.e);
    if (u !== undefined && v !== undefined) bkey.set(key(u, v), bid);
  }
  const out = new Map<string, string>();
  for (const [aid, a] of A.bonds) { const t = bkey.get(key(a.b, a.e)); if (t !== undefined) out.set(aid, t); }
  return out;
}
