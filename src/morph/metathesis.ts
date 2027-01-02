// Metatheses for Map Atoms and Animate Reaction. Counting bonds cannot tell them: moving an OH or an ester group, or breaking one C–C single
// bond, changes fewer bonds than the two C=C bonds the catalyst breaks and the two it makes. So the C=C and C≡C bonds of the starting materials
// are exchanged as a metathesis exchanges them, and where that gives the very products drawn, that structure is laid on them.
// Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., the chapter on organometallic chemistry (Chauvin's mechanism), and the one on
// sigmatropic reactions; for enynes, Diver and Giessert, Chem. Rev. 2004, 104, 1317.

import type { Doc } from '../model';
import { chemMap } from './bond-pairs';
import { turnedBonds } from './condense';
import { massOf, matchBonds, type NodeMap } from './match';
import { MScene, orderOf } from './scene';

/** How many metatheses one step may have, and how much is looked at for each kind of step: atoms, each as often as its name is worked out. */
const MOST_AT_ONCE = 4, MOST_WORK = 400_000;
/** What is left of it. */
interface Work { left: number }

/** A structure as its atoms, each with the order of its bond to each neighbor. */
type Net = Map<string, Map<string, number>>;
const netOf = (sc: MScene): Net => new Map([...sc.nodes.keys()].map((k) => [k, new Map((sc.nbr.get(k) ?? []).map((v) => [v, orderOf(sc, k, v)]))]));
const sum = (net: Net, k: string): number => Math.round([...net.get(k)!.values()].reduce((n, o) => n + o, 0));
/** The structure with some bonds given another order; 0 is none. */
function changed(net: Net, bonds: [string, string, number][]): Net {
  const next = new Map(net);
  for (const [u, v, order] of bonds) for (const [a, b] of [[u, v], [v, u]]) {
    const at = new Map(next.get(a)!);
    if (order) at.set(b, order); else at.delete(b);
    next.set(a, at);
  }
  return next;
}

/** One molecule of a structure: its name and its atoms. */
interface Part { name: string; atoms: string[] }
/**
 * The molecules of a structure, each with a name that two have in common only if they are the same: their atoms told apart by their neighbors' until
 * nothing more is told apart. Where the double bonds are follows from the hydrogens, so either way of drawing a benzene ring has one name.
 */
function partsOf(net: Net, atom: (k: string) => string, names: Map<string, number>, work: Work): Part[] {
  const id = (s: string): number => { let n = names.get(s); if (n === undefined) names.set(s, n = names.size); return n; };
  const out: Part[] = [], seen = new Set<string>();
  for (const k of net.keys()) {
    if (seen.has(k)) continue;
    const part = [k];
    seen.add(k);
    for (const u of part) for (const v of net.get(u)!.keys()) if (!seen.has(v)) { seen.add(v); part.push(v); }
    let now = new Map(part.map((u) => [u, id(`${atom(u)} ${sum(net, u)}`)])), kinds = 0;
    for (let round = 0; round < part.length && new Set(now.values()).size > kinds; round++) {
      kinds = new Set(now.values()).size;
      const was = now;
      work.left -= part.length;
      now = new Map(part.map((u) => [u, id(`${was.get(u)}(${[...net.get(u)!.keys()].map((v) => was.get(v)!).sort((a, b) => a - b).join()})`)]));
    }
    out.push({ name: [...now.values()].sort((a, b) => a - b).join(), atoms: part });
  }
  return out;
}
const namesOf = (parts: readonly Part[]): string[] => parts.map((x) => x.name).sort();
/** Whether every one of some names is among others, as often. */
function isAmong(few: string[], many: string[]): boolean {
  const left = new Map<string, number>();
  for (const x of many) left.set(x, (left.get(x) ?? 0) + 1);
  return few.every((x) => { const n = left.get(x) ?? 0; left.set(x, n - 1); return n > 0; });
}

/** The rings of five or six atoms a bond is in, each from u round to v. */
function smallRings(net: Net, u: string, v: string): string[][] {
  const out: string[][] = [];
  const go = (path: string[]): void => {
    for (const w of net.get(path[path.length - 1])!.keys()) {
      if (w === u) { if (path.length > 4) out.push(path); } else if (path.length < 6 && !path.includes(w)) go([...path, w]);
    }
  };
  go([u, v]);
  return out;
}
/**
 * Whether a C=C is one of an aromatic ring's, which no catalyst exchanges: each atom of a ring of five or six has a double bond in such a ring (a benzene, pyridine
 * or fused ring, drawn either way), but for the one N, O, S or Se that a ring of five has (pyrrole, furan, thiophene, indole). Cyclopentadiene and quinones have others.
 */
function isAromatic(net: Net, z: (k: string) => number | undefined, u: string, v: string): boolean {
  const isIn = (k: string): boolean => [...net.get(k)!].some(([w, order]) => order === 2 && smallRings(net, k, w).length > 0);
  return smallRings(net, u, v).some((ring) => { const rest = ring.filter((k) => !isIn(k)); return ring.length === 6 ? !rest.length : rest.length === 1 && [7, 8, 16, 34].includes(z(rest[0])!); });
}

/** What one metathesis can do to the C=C and C≡C bonds: each two of an order exchange their ends, either way round; an enyne's C≡C becomes the single bond between two new C=C. */
function metatheses(net: Net, z: (k: string) => number | undefined, isCarbon: (k: string) => boolean, whole: (u: string, v: string) => boolean): [string, string, number][][] {
  const bonds: [string, string, number][] = [], out: [string, string, number][][] = [];
  for (const [u, at] of net) for (const [v, order] of at) if (u < v && (order === 2 || order === 3) && isCarbon(u) && isCarbon(v) && whole(u, v) && !isAromatic(net, z, u, v)) bonds.push([u, v, order]);
  bonds.forEach(([a1, a2, a], i) => {
    for (const [b1, b2, b] of bonds.slice(i + 1)) for (const [x, y] of [[b1, b2], [b2, b1]]) {
      if (a1 === x || a2 === y || a1 === y || a2 === x || net.get(a1)!.has(x) || net.get(a2)!.has(y)) continue;
      const made = Math.min(a, b);
      out.push([[a1, a2, a === b ? 0 : a - 2], [b1, b2, a === b ? 0 : b - 2], [a1, x, made], [a2, y, made]]);
    }
  });
  return out;
}
/** What a Cope rearrangement does to a 1,5-diene: C1=C2–C3–C4–C5=C6 loses C3–C4 and gains C1–C6, and its C=C bonds move in. */
function copes(net: Net, isCarbon: (k: string) => boolean): [string, string, number][][] {
  const ends = (k: string, not: string): [string, string][] => [...net.get(k)!].filter(([v, o]) => o === 1 && v !== not).flatMap(([v]) => [...net.get(v)!].filter(([w, o]) => o === 2 && isCarbon(w) && isCarbon(v)).map(([w]): [string, string] => [v, w]));
  const out: [string, string, number][][] = [];
  for (const [c3, at] of net) for (const [c4, order] of at) if (c3 < c4 && order === 1 && isCarbon(c3) && isCarbon(c4)) for (const [c2, c1] of ends(c3, c4)) for (const [c5, c6] of ends(c4, c3)) {
    if (c1 !== c6 && c2 !== c5 && !net.get(c1)!.has(c6)) out.push([[c3, c4, 0], [c1, c6, 1], [c1, c2, 1], [c2, c3, 2], [c4, c5, 2], [c5, c6, 1]]);
  }
  return out;
}

/** What an acyl transfer does: the C=O (or P=O, S=O) of an ester or amide goes from its O, N or S to another one that has a hydrogen. */
function transfers(net: Net, z: (k: string) => number | undefined): [string, string, number][][] {
  const has = (k: string) => [7, 8, 16].includes(z(k)!), free = [...net.keys()].filter((k) => has(k) && net.get(k)!.size > 0 && [...net.get(k)!.values()].every((o) => o === 1) && sum(net, k) < (z(k) === 7 ? 3 : 2));
  const out: [string, string, number][][] = [];
  for (const [c, at] of net) if (!has(c) || z(c) === 16) if ([...at].some(([v, o]) => o === 2 && has(v))) for (const [x, o] of at) if (o === 1 && has(x)) for (const y of free) if (y !== x && !at.has(y)) out.push([[c, x, 0], [c, y, 1]]);
  return out;
}

/**
 * The pairing by which a structure after the exchange is the products, atom for atom and bond for bond. Only as many of its molecules (`got`) as the products
 * (`goal`) are paired, those with the most atoms of the pairing found (`own`) first: a larger one that isn't drawn would take the product's atoms.
 */
function laidOn(doc: Doc, A: MScene, net: Net, got: readonly Part[], B: MScene, goal: readonly string[], own: NodeMap, forced: NodeMap): NodeMap | null {
  const need = new Map<string, number>(), kept = new Set<string>();
  for (const x of goal) need.set(x, (need.get(x) ?? 0) + 1);
  const paired = (x: Part): number => x.atoms.filter((k) => own.has(k)).length;
  for (const x of [...got].sort((a, b) => paired(b) - paired(a))) { const n = need.get(x.name) ?? 0; if (n) { need.set(x.name, n - 1); for (const k of x.atoms) kept.add(k); } }
  const like = [...A.bonds.values()][0], next = new MScene(A.style);
  next.nodes = new Map([...A.nodes].filter(([k]) => kept.has(k)));
  next.bonds = new Map([...A.bonds].filter(([, b]) => kept.has(b.b) && net.get(b.b)!.has(b.e)).map(([k, b]) => [k, orderOf(A, b.b, b.e) === net.get(b.b)!.get(b.e) ? b : { ...b, order: net.get(b.b)!.get(b.e)! }]));
  for (const [b, at] of net) for (const [e, order] of at) if (b < e && kept.has(b) && !A.bondBetween(b, e)) next.bonds.set(`${b}>${e}`, { ...like, key: `${b}>${e}`, b, e, order, kekule: undefined, delocal: undefined });
  const m = chemMap(doc, next, B, new Map([...own].filter(([k]) => kept.has(k))), forced), to = netOf(B);
  return m.size === B.nodes.size && matchBonds(next, B, m).size === B.bonds.size && [...m].every(([a, b]) => sum(net, a) === sum(to, b)) ? m : null;
}

/**
 * The pairing of a step that is one metathesis or a few (an enyne's too), or null where exchanging C=C or C≡C bonds doesn't give the products drawn.
 * A product may be left out, the ethylene most often. A Cope rearrangement or an acyl transfer that gives them comes first. Pairs in `forced` are kept.
 */
export function byMetathesis(doc: Doc, A: MScene, B: MScene, own: NodeMap, forced: NodeMap): NodeMap | null {
  const from = netOf(A), to = netOf(B), z = (k: string) => doc.atoms.get(Number(k))?.z, isCarbon = (k: string) => z(k) === 6, names = new Map<string, number>();
  // (each kind of step has its own: a peptide has too many acyl groups to go through them all, and may still have a metathesis)
  let work: Work = { left: MOST_WORK };
  const whole = (u: string, v: string): boolean => { const key = A.bondBetween(u, v); return !key || !A.bonds.get(key)!.delocal; };
  // (an atom paired by hand is itself only)
  const tag = new Map([...forced].flatMap(([a, b], i) => [[`A${a}`, `#${i}`], [`B${b}`, `#${i}`]]));
  const named = (sc: MScene, side: string) => (k: string): string => `${sc.nodes.get(k)!.el} ${massOf(sc.nodes.get(k)!)}${tag.get(side + k) ?? ''}`;
  const a = named(A, 'A'), b = named(B, 'B');
  const isOne = (net: Net): boolean => net.size > 0 && partsOf(net, () => '', new Map(), work).length === 1;
  const isomers = from.size === to.size && isOne(from) && isOne(to);
  // (each carbon keeps its hydrogens, so most other steps need no look)
  const kinds = (net: Net, atom: (k: string) => string) => [...net.keys()].map((k) => `${atom(k)} ${sum(net, k)}`);
  if (!isomers && !isAmong(kinds(to, b), kinds(from, a))) return null;
  const goal = namesOf(partsOf(to, b, names, work)), start = namesOf(partsOf(from, a, names, work));
  if (isAmong(goal, start)) return null;
  // (an acyl group that goes from one allylic alcohol to another gives the same products as their metathesis)
  for (const move of transfers(from, z)) {
    if (work.left <= 0) break;
    const net = changed(from, move), got = partsOf(net, a, names, work);
    if (!isAmong(goal, namesOf(got))) continue;
    // (the pairing found stays where each carbon in it keeps its hydrogens: it knows cis from trans)
    return [...own].every(([x, y]) => !isCarbon(x) || sum(from, x) === sum(to, y)) ? null : laidOn(doc, A, net, got, B, goal, own, forced);
  }
  work = { left: MOST_WORK };
  if (isomers) for (const move of copes(from, isCarbon)) {
    if (work.left <= 0) break;
    const net = changed(from, move), got = partsOf(net, a, names, work);
    if (isAmong(goal, namesOf(got))) return laidOn(doc, A, net, got, B, goal, own, forced);
  }
  const seen = new Set([start.join(';')]);
  work = { left: MOST_WORK };
  let level = [from];
  for (let round = 0; round < MOST_AT_ONCE && level.length; round++) {
    const next: Net[] = [];
    let best: NodeMap | null = null, fewest = Infinity;
    for (const at of level) for (const move of metatheses(at, z, isCarbon, whole)) {
      if (work.left <= 0) return best;
      const net = changed(at, move), got = partsOf(net, a, names, work), key = namesOf(got).join(';');
      // (two ring systems can have one name: each that has the products' is laid on them; and of an E and a Z alkene, the one whose C=C bonds stay as drawn reacts)
      if (isAmong(goal, namesOf(got))) {
        work.left -= 20 * from.size;
        const m = laidOn(doc, A, net, got, B, goal, own, forced), turned = m ? turnedBonds(A, B, m) : Infinity;
        if (!turned) return m;
        if (turned < fewest) { fewest = turned; best = m; }
      }
      if (seen.has(key)) continue;
      seen.add(key);
      next.push(net);
    }
    if (best) return best;
    level = next;
  }
  return null;
}
