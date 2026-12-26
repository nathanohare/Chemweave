// SPDX-License-Identifier: MIT
// Part of the reaction animation ported from cdxmorph by Ryan Shenvi (MIT; see scene.ts).
//
// A step's settings (the pairs the person chose, 1,2-shifts, lines that slide) turned into the
// full pairing the animation runs on, with every request checked against the two structures.

import { acetal, acylTransfer, eachToItsOwn } from './condense';
import { isotopeClash } from './kind';
import { matchBranch, matchNodes, matchConnectivity, matchFragments, matchEquivalent, matchBonds, keepWhole, motion, type NodeMap } from './match';
import { turnPairs, mirroredRings } from './turn';
import type { MScene } from './scene';

/** One step's settings, in atom keys of the drawing (start atom, then product atom). */
export interface StepConfig {
  /** Pairs chosen by hand: start atom → product atom. */
  pairs?: [string, string][];
  /** Use `pairs` exactly as given; otherwise the matcher fills in the rest. */
  exact?: boolean;
  /** 1,2-shifts: bond u–v keeps its u end and walks its v end along v–dest onto dest (start atoms). */
  shifts?: [string, string, string][];
  /** A double bond's inner line moves to another bond: [[u, v], [x, y]] in start atoms. */
  slides?: [[string, string], [string, string]][];
}

export interface Shift { tgt: string; mover: string; dest: string }
/** A line that travels: from bond `src` onto atoms tu–tv (bond tgtA in the start, if any; tgtB in the product). */
export interface Slide { src: string; tu: string; tv: string; tgtA: string | null; tgtB: string }

export interface Mapping {
  nmap: NodeMap;
  bmap: Map<string, string>;
  shifts: Map<string, Shift>;
  slides: Slide[];
}

export class MappingError extends Error {}

/**
 * The pairing that carries the most bonds; of those that carry as many, the one that moves the
 * atoms least (a symmetric structure paired either way round). The one that pairs more atoms wins
 * when its atoms are about as close to their places as the other's (a lone ion carries no bond,
 * and a pairing that leaves it out would move less for having less to move), not when it gets
 * there by putting atoms far from where they were drawn.
 */
export function bestPairing(A: MScene, B: MScene, cands: NodeMap[]): NodeMap {
  let pick: NodeMap = new Map();
  let best = -1, bestMove = Infinity, bestRms = 0;
  // how far off an atom may be, on average, for a pairing of more atoms to count as no worse: half a bond
  const lens = [...A.bonds.values()].map((b) => { const p = A.nodes.get(b.b)?.p, q = A.nodes.get(b.e)?.p; return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0; }).filter((l) => l > 0);
  const comparable = 0.5 * (lens.length ? lens.reduce((s, l) => s + l, 0) / lens.length : 30);
  for (const c of cands) {
    if (!c.size) continue;
    const n = matchBonds(A, B, c).size;
    if (n < best) continue;
    const move = motion(A, B, c);
    const rms = Math.sqrt(move / c.size);
    const take = n > best || (c.size === pick.size ? move < bestMove - 1e-6 : c.size > pick.size ? rms <= bestRms + comparable : bestRms > rms + comparable);
    if (take) { best = n; pick = c; bestMove = move; bestRms = rms; }
  }
  return pick;
}

/** The atoms reached from `from` without going through `centre`. */
function branchOf(sc: MScene, centre: string, from: string): Set<string> {
  const out = new Set([from]), todo = [from];
  // bounded: each atom is added once
  for (let k = todo.pop(); k !== undefined; k = todo.pop()) for (const n of sc.nbr.get(k)!) if (n !== centre && !out.has(n)) { out.add(n); todo.push(n); }
  return out;
}

/**
 * The pairing with the groups of one atom not crossed over: where acetic acid becomes acetyl chloride the CH3 would go to
 * the Cl and the OH to the CH3 (two other elements cost the fit less than an oxygen on a chlorine), or, turned or flipped,
 * the OH to the C=O. Around each paired atom the groups go to groups of their own element, as many as can; where a group
 * is replaced, the double-bonded one to a double-bonded one. What then has no group of its own element goes nowhere.
 */
function notCrossed(A: MScene, B: MScene, m: NodeMap, forced: NodeMap): NodeMap {
  const kind = (sc: MScene, k: string) => { const n = sc.nodes.get(k)!; return n.at ?? n.el; };
  const el = (sc: MScene, k: string) => kind(sc, k).split(/[\^+]/)[0];
  const order = (sc: MScene, u: string, v: string) => sc.bonds.get(sc.bondBetween(u, v) ?? '')?.order ?? 1;
  const byHand = new Set(forced.values());
  const carries = (map: NodeMap) => matchBonds(A, B, new Map([...map].filter(([a, b]) => el(A, a) === el(B, b)))).size;
  for (const [c, d] of [...m]) {
    if (m.get(c) !== d || el(A, c) !== el(B, d)) continue;
    // (a group in a ring with another one, or with an atom paired by hand in it, stays as it is)
    const groups = (sc: MScene, at: string, held: (k: string) => boolean) => {
      const around = sc.nbr.get(at)!, branch = new Map(around.map((k) => [k, branchOf(sc, at, k)]));
      return new Map([...branch].filter(([k, set]) => !around.some((n) => n !== k && set.has(n)) && ![...set].some(held)));
    };
    if (A.nbr.get(c)!.length > 6 || B.nbr.get(d)!.length > 6) continue;
    const all = groups(A, c, (k) => forced.has(k)), into = groups(B, d, (k) => byHand.has(k));
    // (of those, the ones paired with an atom of one another or with none)
    const inv = new Map([...m].map(([a, b]) => [b, a]));
    const inA = new Set([...all.values()].flatMap((set) => [...set])), inB = new Set([...into.values()].flatMap((set) => [...set]));
    const xs = [...all.keys()].filter((x) => !m.has(x) || inB.has(m.get(x)!)), ys = [...into.keys()].filter((y) => !inv.has(y) || inA.has(inv.get(y)!));
    if (!xs.length || !ys.length) continue;
    const names = (sc: MScene, at: string) => sc.nbr.get(at)!.map((k) => el(sc, k)).sort().join();
    const replaced = names(A, c) !== names(B, d);
    const worth = (x: string, y: string) => {
      if (el(A, x) !== el(B, y) || isotopeClash(kind(A, x), kind(B, y))) return 0;
      const was = order(A, c, x);
      return 100 + (replaced && was > 1 && was === order(B, d, y) ? 30 : 0) + (kind(A, x) === kind(B, y) ? 10 : 0) + (m.get(x) === y ? 1 : 0);
    };
    let best = xs.reduce((sum, x) => sum + (into.has(m.get(x) ?? '') ? worth(x, m.get(x)!) : 0), 0) + 1, pick: [string, string][] | null = null;
    // bounded: at most six groups on each side
    const tryAll = (i: number, used: Set<string>, got: [string, string][], sum: number) => {
      if (i === xs.length) { if (sum > best) { best = sum; pick = [...got]; } return; }
      for (const y of ys) {
        const w = used.has(y) ? 0 : worth(xs[i], y);
        if (!w) continue;
        used.add(y); got.push([xs[i], y]);
        tryAll(i + 1, used, got, sum + w);
        used.delete(y); got.pop();
      }
      tryAll(i + 1, used, got, sum);
    };
    tryAll(0, new Set(), [], 0);
    if (!pick) continue;
    const chosen = new Map<string, string>(pick), moved = xs.filter((x) => m.get(x) !== chosen.get(x));
    const freed = new Set(moved.flatMap((x) => [...all.get(x)!]));
    const taken = new Set(ys.filter((y) => { const x = inv.get(y); return x === undefined || !all.has(x) ? [...chosen.values()].includes(y) : moved.includes(x); }).flatMap((y) => [...into.get(y)!]));
    const next: NodeMap = new Map([...m].filter(([a, b]) => !freed.has(a) && !taken.has(b)));
    for (const x of moved) { const y = chosen.get(x); if (y !== undefined) for (const [a, b] of matchBranch(A, B, [c, d], [x, y])) next.set(a, b); }
    // (never for a pairing that carries fewer bonds between atoms that stay what they are)
    if (carries(next) >= carries(m)) m = next;
  }
  return m;
}

/** The atoms of a scene that stand beside what its step uses (MScene.aside): those of structures with no atom of `used` in them. */
export function standsBeside(A: MScene, used: Iterable<string>): Set<string> {
  const out = new Set(A.aside);
  const todo = [...used].filter((k) => out.delete(k));
  // bounded: each atom is taken out of the set once
  // (a ring that a metal holds as one is joined to it by the lines drawn to it)
  const held = new Map<string, string[]>();
  const join = (a: string, b: string) => { const l = held.get(a); if (l) l.push(b); else held.set(a, [b]); };
  if (out.size) for (const b of A.bonds.values()) for (const k of b.spokes?.to ?? []) for (const end of [b.b, b.e]) if (end !== k) { join(end, k); join(k, end); }
  for (let k = todo.pop(); k !== undefined; k = todo.pop()) for (const n of [...(A.nbr.get(k) ?? []), ...(held.get(k) ?? [])]) if (out.delete(n)) todo.push(n);
  return out;
}

/** The start atoms that a step's pairing uses: those paired, and those of a bond that shifts or whose line slides away. */
export function usedAtoms(A: MScene, m: Mapping): Set<string> {
  const out = new Set(m.nmap.keys());
  for (const key of [...m.shifts.keys(), ...m.slides.map((s) => s.src)]) { const b = A.bonds.get(key); if (b) out.add(b.b).add(b.e); }
  return out;
}

/**
 * The full pairing for one step. `equiv` says the two drawings are one molecule redrawn (an
 * equivalency sign), so they pair by connectivity first.
 */
export function resolve(cfg: StepConfig, A: MScene, B: MScene, equiv = false): Mapping {
  const name = (sc: MScene, k: string) => sc.nameOf(k);
  const forced: NodeMap = new Map();
  const claimed = new Map<string, string>();
  for (const [a, b] of cfg.pairs ?? []) {
    if (!A.nodes.has(a)) throw new MappingError(`The starting structure has no atom ${name(A, a)}.`);
    if (!B.nodes.has(b)) throw new MappingError(`The product has no atom ${name(B, b)}.`);
    if (claimed.has(b)) throw new MappingError(`Product atom ${name(B, b)} is paired with both ${name(A, claimed.get(b)!)} and ${name(A, a)}; each atom can have one partner.`);
    claimed.set(b, a);
    forced.set(a, b);
  }

  // (a structure beside a redrawn one, A + B = B′, is in both groups: each of its atoms is itself)
  if (equiv) for (const k of A.nodes.keys()) if (B.nodes.has(k) && !forced.has(k) && !claimed.has(k)) { claimed.set(k, k); forced.set(k, k); }

  // (a by-product standing beside what the step uses becomes nothing in it, unless a pair, shift or slide names an atom of it)
  const named = [...forced.keys(), ...(cfg.shifts ?? []).flat(), ...(cfg.slides ?? []).flat(2)];
  const beside = standsBeside(A, named);
  const P = beside.size ? A.without(beside) : A;

  let nmap: NodeMap;
  if (cfg.exact && cfg.pairs) nmap = forced;
  else if (equiv) {
    // the pairs chosen by hand pin the search, so the rest of a symmetric molecule's pairing
    // follows them; where no pairing of the bonds honours them, they are imposed on the best one,
    // each product atom keeping one partner (review F140)
    let iso = forced.size ? matchEquivalent(P, B, undefined, forced) : new Map<string, string>();
    if (!iso.size) {
      iso = matchEquivalent(P, B);
      if (forced.size) {
        const taken = new Set(forced.values());
        const keep: NodeMap = new Map([...iso].filter(([k, v]) => !forced.has(k) && !taken.has(v)));
        for (const [k, v] of forced) keep.set(k, v);
        iso = keep;
      }
    }
    nmap = iso.size ? iso : keepWhole(P, B, matchNodes(P, B, forced), forced);
  } else {
    // Four ways to pair, kept as candidates: position over the whole structure, position per
    // drawn fragment, connectivity grown along the bonds, and connectivity per fragment.
    // Whichever carries the most bonds wins.
    let cands = [
      matchNodes(P, B, forced),
      matchConnectivity(P, B, forced),
      matchFragments(P, B, forced),
      matchFragments(P, B, forced, matchConnectivity),
    ];
    if (forced.size) {
      // a pair the person asked for is not a hint: keep candidates that honour every one, or
      // impose them on the others
      const keep = cands.filter((c) => c.size && [...forced].every(([k, v]) => c.get(k) === v));
      if (keep.length) cands = keep;
      else {
        cands = cands.filter((c) => c.size).map((c) => {
          const taken = new Set(forced.values());
          const m: NodeMap = new Map([...c].filter(([k, v]) => !forced.has(k) && !taken.has(v)));
          for (const [k, v] of forced) m.set(k, v);
          return m;
        });
      }
    }
    nmap = keepWhole(P, B, bestPairing(P, B, cands), forced);
    // (an ester or amide made from an acid and an alcohol or amine, or an acetal, pairs by its bonds, however it is drawn)
    const known = forced.size ? null : acylTransfer(P, B, nmap) ?? acetal(P, B, nmap);
    nmap = notCrossed(P, B, known ?? eachToItsOwn(P, B, nmap, forced), forced);
  }
  if (!(cfg.exact && cfg.pairs)) {
    // an atom that swapped sides while its group turned about a bond is only found once the turn is known
    const taken = new Set(nmap.values());
    for (const [k, v] of turnPairs(P, B, nmap)) {
      if (!nmap.has(k) && !taken.has(v)) { nmap.set(k, v); taken.add(v); }
    }
  }
  const bmap = matchBonds(A, B, nmap);

  const shifts = new Map<string, Shift>();
  for (const [u, v, dest] of cfg.shifts ?? []) {
    for (const k of [u, v, dest]) if (!A.nodes.has(k)) throw new MappingError(`Shift ${name(A, u)}–${name(A, v)} → ${name(A, dest)}: the starting structure has no atom ${name(A, k)}.`);
    const ab = A.bondBetween(u, v);
    const label = `Shift ${name(A, u)}–${name(A, v)} → ${name(A, dest)}`;
    if (ab === undefined) throw new MappingError(`${label}: ${name(A, u)}–${name(A, v)} is not a bond.`);
    if (bmap.has(ab)) throw new MappingError(`${label}: the pairing keeps that bond in the product, so it has nowhere to shift to. Drop the shift, or pair its atoms differently so the bond breaks.`);
    const movers = [u, v].filter((x) => A.nbr.get(x)!.includes(dest));
    if (movers.length !== 1) throw new MappingError(`${label}: exactly one end of the bond must be bonded to ${name(A, dest)}.`);
    const mover = movers[0];
    const anchor = mover === u ? v : u;
    for (const [k, role] of [[anchor, 'staying'], [mover, 'moving'], [dest, 'destination']] as const) {
      if (!nmap.has(k)) throw new MappingError(`${label}: the ${role} atom ${name(A, k)} has no partner.`);
    }
    const tgt = B.bondBetween(nmap.get(anchor)!, nmap.get(dest)!);
    if (tgt === undefined) throw new MappingError(`${label}: the product has no bond ${name(B, nmap.get(anchor)!)}–${name(B, nmap.get(dest)!)} for it to become.`);
    shifts.set(ab, { tgt, mover, dest });
  }

  const slides: Slide[] = [];
  for (const [[s1, s2], [t1, t2]] of cfg.slides ?? []) {
    const label = `Slide ${name(A, s1)}–${name(A, s2)} → ${name(A, t1)}–${name(A, t2)}`;
    for (const k of [s1, s2, t1, t2]) if (!A.nodes.has(k)) throw new MappingError(`${label}: the starting structure has no atom ${name(A, k)}.`);
    const src = A.bondBetween(s1, s2);
    if (src === undefined) throw new MappingError(`${label}: that is not a bond.`);
    if (A.bonds.get(src)!.order !== 2) throw new MappingError(`${label}: only a double bond has a second line to move.`);
    for (const k of [t1, t2]) if (!nmap.has(k)) throw new MappingError(`${label}: atom ${name(A, k)} has no partner.`);
    const tgtB = B.bondBetween(nmap.get(t1)!, nmap.get(t2)!);
    if (tgtB === undefined) throw new MappingError(`${label}: the product has no bond there to move onto.`);
    const tgtA = A.bondBetween(t1, t2) ?? null;
    if (tgtA !== null && A.bonds.get(tgtA)!.order === 2 && B.bonds.get(tgtB)!.order === 2) throw new MappingError(`${label}: that bond is already double in both structures.`);
    slides.push({ src, tu: t1, tv: t2, tgtA, tgtB });
  }
  return { nmap, bmap, shifts, slides };
}

export interface StepSummary {
  paired: number;
  startAtoms: number;
  productAtoms: number;
  carried: number;
  startBonds: number;
  productBonds: number;
  /** Bonds that break and bonds that form, as pairs of atom keys. */
  breaking: [string, string][];
  forming: [string, string][];
  /**
   * π bonds lost by bonds that stay (a double bond becoming single: only its π pair moves, its σ
   * bond is kept), as starting-structure atom keys, once per π bond; and π bonds gained by bonds that
   * were already there, as product atom keys. Ring bonds that only change Kekulé form are left out.
   */
  piLost: [string, string][];
  piGained: [string, string][];
  unpairedStart: string[];
  unpairedProduct: string[];
  mirroredRings: string[][];
}

/** What a pairing does: what carries over, what breaks and what forms. */
export function summary(A: MScene, B: MScene, m: Mapping, kekule?: Set<string>): StepSummary {
  const inv = new Set(m.nmap.values());
  // (a by-product standing beside what the step uses is neither paired nor broken up)
  const beside = standsBeside(A, usedAtoms(A, m));
  const carriedB = new Set([...m.bmap.values(), ...[...m.shifts.values()].map((s) => s.tgt)]);
  const piLost: [string, string][] = [], piGained: [string, string][] = [];
  const carried: [string, string][] = [...m.bmap, ...[...m.shifts].map(([k, s]) => [k, s.tgt] as [string, string])];
  for (const [ka, kb] of carried) {
    if (kekule?.has(ka)) continue;
    const a = A.bonds.get(ka), b = B.bonds.get(kb);
    if (!a || !b || !Number.isInteger(a.order) || !Number.isInteger(b.order)) continue;
    // (an aromatic bond, dashed or in a circle ring, is no whole count of pairs: a Kekulé ring
    // drawn again as aromatic makes and breaks no π bond)
    if (a.aromatic || b.aromatic || a.delocal || b.delocal) continue;
    for (let i = b.order; i < a.order; i++) piLost.push([a.b, a.e]);
    for (let i = a.order; i < b.order; i++) piGained.push([b.b, b.e]);
  }
  return {
    piLost, piGained,
    paired: m.nmap.size, startAtoms: A.nodes.size - beside.size, productAtoms: B.nodes.size,
    carried: m.bmap.size, startBonds: [...A.bonds.values()].filter((b) => !beside.has(b.b)).length, productBonds: B.bonds.size,
    breaking: [...A.bonds].filter(([k, b]) => !m.bmap.has(k) && !m.shifts.has(k) && !beside.has(b.b)).map(([, b]) => [b.b, b.e]),
    forming: [...B.bonds].filter(([k]) => !carriedB.has(k)).map(([, b]) => [b.b, b.e]),
    unpairedStart: [...A.nodes.keys()].filter((k) => !m.nmap.has(k) && !beside.has(k)),
    unpairedProduct: [...B.nodes.keys()].filter((k) => !inv.has(k)),
    mirroredRings: mirroredRings(A, B, m.nmap),
  };
}
