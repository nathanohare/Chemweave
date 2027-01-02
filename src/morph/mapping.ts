// SPDX-License-Identifier: MIT
// Part of the reaction animation ported from cdxmorph by Ryan Shenvi (MIT; see scene.ts).
//
// A step's settings (the pairs the person chose, 1,2-shifts, lines that slide) turned into the
// full pairing the animation runs on, with every request checked against the two structures.

import { acetal, acylTransfer, eachToItsOwn, isomersApart } from './condense';
import { rootedKey } from './kind';
import { linearSumAssignment } from './assign';
import { massOf, otherElement, sameAtom, matchBranch, matchNodes, matchConnectivity, matchFragments, matchEquivalent, matchBonds, matchFrom, keepWhole, changedAt, motion, tooManyToPair, tooManyToPlace, type NodeMap } from './match';
import { turnPairs, mirroredRings } from './turn';
import { orderOf, type MNode, type MScene } from './scene';
import { atTheAcyl, byMechanism, exchange, offTheAcyl, oxoHops, usesAll, keepsAcyl, pairByBonds } from './bond-pairs';
import type { Doc } from '../model';
import type { Vec } from '../geom';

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
  /** The structures have too many atoms to be paired automatically: only pairs chosen by hand, and those outward from them, are in it. */
  large?: true;
}

export class MappingError extends Error {}

/**
 * The pairing that carries the most bonds; of those that carry as many, the one that changes the fewest atoms of the two
 * structures: those that lose or gain a neighbor (changedAt) and those with no partner. The new group goes where the old one
 * was, however the ring is turned. Where that comes out even, the one that
 * changes fewer of the atoms it pairs (an atom that comes in, not two ring carbons that trade places), then the one that moves them least (a symmetric structure paired
 * either way round). Of two that pair different numbers of atoms, one whose atoms are on average half a bond or more farther from their
 * places loses, whatever it changes. No end atom becomes one of another element (ofOneElement). An atom or ion with no bonds says nothing about
 * which way round a molecule goes, wherever it is drawn, so those are left out (but for pairs chosen by hand) and paired after (withLone).
 */
export function bestPairing(A: MScene, B: MScene, found: NodeMap[], forced: NodeMap = new Map()): NodeMap {
  let pick: NodeMap = new Map();
  let best = -1, bestAll = Infinity, bestAt = Infinity, bestMove = Infinity, bestRms = 0;
  // how far off an atom may be, on average, for a pairing of more atoms to count as no worse: half a bond
  const lens = [...A.bonds.values()].map((b) => { const p = A.nodes.get(b.b)?.p, q = A.nodes.get(b.e)?.p; return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0; }).filter((l) => l > 0);
  const comparable = 0.5 * (lens.length ? lens.reduce((s, l) => s + l, 0) / lens.length : 30);
  for (const one of found) {
    const c = new Map([...ofOneElement(A, B, one, forced)].filter(([a, b]) => forced.has(a) || (A.nbr.get(a)!.length && B.nbr.get(b)!.length)));
    if (!c.size) continue;
    const n = matchBonds(A, B, c).size;
    if (n < best) continue;
    const move = motion(A, B, c), rms = Math.sqrt(move / c.size), at = changedAt(A, B, c), all = at + A.nodes.size + B.nodes.size - 2 * c.size;
    const farther = c.size === pick.size ? 0 : rms > bestRms + comparable ? 1 : bestRms > rms + comparable ? -1 : 0;
    const take = n > best || (farther || all - bestAll || at - bestAt || move - bestMove + 1e-6) < 0;
    if (take) { best = n; pick = c; bestAll = all; bestAt = at; bestMove = move; bestRms = rms; }
  }
  return pick;
}

/**
 * A pairing with the atoms and ions that have no bonds: each goes with one left of its element, first with another such ion (a
 * counter-ion that stays), then with a single atom that leaves a paired one or joins it (the Br of a bromide and its Br⁻), or an atom of a
 * pair that comes apart or forms (Ag⁺ and Cl⁻ of AgCl). Those of one charge go together, and as a whole they move the least.
 */
function withLone(A: MScene, B: MScene, m: NodeMap): NodeMap {
  const out = new Map(m), back = new Map([...m].map(([a, b]) => [b, a]));
  const bonds = (sc: MScene, k: string) => sc.nbr.get(k)!.length;
  // (its neighbors as they were paired by their bonds, before any lone atom)
  const single = (sc: MScene, k: string, paired: ReadonlySet<string>) => sc.nbr.get(k)!.every((n) => paired.has(n) || (bonds(sc, n) === 1 && bonds(sc, k) === 1));
  const inA = new Set(m.keys()), inB = new Set(m.values());
  const center = (ps: Vec[]) => ({ x: ps.reduce((t, p) => t + p.x, 0) / (ps.length || 1), y: ps.reduce((t, p) => t + p.y, 0) / (ps.length || 1) });
  const pass = (as: string[], bs: string[], ok: (a: string, b: string) => boolean) => {
    if (!as.length || !bs.length) return;
    const place = (sc: MScene, k: string) => sc.nodes.get(k)!.p;
    // from the middle of what is paired, or of the ions themselves where nothing is
    const p0 = center((m.size ? [...inA] : as).map((k) => place(A, k))), q0 = center((m.size ? [...inB] : bs).map((k) => place(B, k)));
    const charge = (sc: MScene, k: string) => sc.nodes.get(k)!.charge?.value ?? 0;
    const cost = as.map((a) => bs.map((b) => {
      if (!sameAtom(A.nodes.get(a)!, B.nodes.get(b)!) || !ok(a, b)) return NEVER;
      const p = place(A, a), q = place(B, b);
      return (q.x - q0.x - p.x + p0.x) ** 2 + (q.y - q0.y - p.y + p0.y) ** 2 + (charge(A, a) === charge(B, b) ? 0 : NEVER / 1e4);
    }));
    const [rows, cols] = linearSumAssignment(cost);
    rows.forEach((i, k) => { const j = cols[k]; if (cost[i][j] < NEVER) { out.set(as[i], bs[j]); back.set(bs[j], as[i]); } });
  };
  const left = () => [[...A.nodes.keys()].filter((a) => !out.has(a)), [...B.nodes.keys()].filter((b) => !back.has(b))];
  const [a1, b1] = left();
  pass(a1.filter((a) => !bonds(A, a)), b1.filter((b) => !bonds(B, b)), () => true);
  const [a2, b2] = left();
  pass(a2.filter((a) => single(A, a, inA)), b2.filter((b) => single(B, b, inB)), (a, b) => !bonds(A, a) !== !bonds(B, b));
  return out;
}

/** What a pair that can't be costs in withLone: more than any distance on a page adds up to. */
const NEVER = 1e13;

/**
 * A pairing without the end atoms that would become an end atom of another element (the OH of acetic acid is not a CH3 of
 * acetone, and the Br of a bromide is not the carbon of its nitrile), unless that pair was chosen by hand.
 */
function ofOneElement(A: MScene, B: MScene, m: NodeMap, forced: NodeMap): NodeMap {
  const ends = (a: string, b: string) => { const p = A.nbr.get(a)!.length, q = B.nbr.get(b)!.length; return Math.min(p, q) <= 1; };
  return new Map([...m].filter(([a, b]) => forced.has(a) || !ends(a, b) || !otherElement(A.nodes.get(a)!, B.nodes.get(b)!)));
}

/** The atoms reached from `from` without going through `centre`. */
function branchOf(sc: MScene, centre: string, from: string): Set<string> {
  const out = new Set([from]), todo = [from];
  // bounded: each atom is added once
  for (let k = todo.pop(); k !== undefined; k = todo.pop()) for (const n of sc.nbr.get(k)!) if (n !== centre && !out.has(n)) { out.add(n); todo.push(n); }
  return out;
}

/** Whether what lost its place may become what is there: one element, and no carbon group for a bare carbon (Et for CH3) or for another one (Bn for Boc), while an OMe may become an OEt. */
const alikeGroup = (x: MNode, y: MNode): boolean => {
  const carbon = massOf(x).split(/[\^+]/)[0] === '6';
  return !carbon && massOf(x) === massOf(y) || sameAtom(x, y) && (!carbon || x.el.startsWith('group:') === y.el.startsWith('group:'));
};

/**
 * What a group is, read from the atom that joins it to `centre`: the same for two groups drawn alike in every atom, bond and
 * double bond, each atom going by the orders of its bonds added up. Which nitrogen (or phosphorus) of an imidazole has the
 * double bond and which the H is only a choice when its ring is drawn delocalized, so those atoms count in the group's sum alone.
 */
function branchKey(sc: MScene, centre: string, from: string, branch: Set<string>): string {
  const at = [from, ...[...branch].filter((k) => k !== from)], place = new Map(at.map((k, i) => [k, i]));
  const edges: [number, number, number][] = [];
  const order = (u: string, v: string) => { const b = sc.bonds.get(sc.bondBetween(u, v) ?? ''); return b?.kekule ?? (b?.delocal ? 1.5 : b?.order ?? 1); };
  const sum = at.map(() => 0);
  for (const [k, i] of place) for (const n of sc.nbr.get(k)!) {
    const o = place.get(n);
    if (o === undefined) continue;
    const by = order(k, n);
    sum[i] += by;
    if (o > i) edges.push([i, o, by]);
  }
  const nodes = at.map((k, i) => { const el = sc.nodes.get(k)!.el; return /^(?:7|15)(?!\d)/.test(el) ? el : `${el}~${sum[i]}`; });
  return `${order(centre, from)} ${sum.reduce((x, y) => x + y, 0)} ${rootedKey(nodes, edges, at.map(() => true), false)}`;
}

/** Whether two atoms of a pairing (their centers `c` and `d` laid over one another) are drawn in one place: within half a bond. */
function inPlace(A: MScene, B: MScene, [c, d]: [string, string], [a, b]: [string, string]): boolean {
  const p = A.nodes.get(a)!.p, q = B.nodes.get(b)!.p, u = A.nodes.get(c)!.p, v = B.nodes.get(d)!.p;
  return Math.hypot(q.x - v.x - p.x + u.x, q.y - v.y - p.y + u.y) < 0.5 * A.style.bondLength;
}

/**
 * The pairing with the groups of one atom not crossed over: where acetic acid becomes acetyl chloride the CH3 would go to
 * the Cl and the OH to the CH3 (two other elements cost the fit less than an oxygen on a chlorine), or, turned or flipped,
 * the OH to the C=O. Around each paired atom, a group that the product has unchanged (the same atoms and bonds) goes to
 * that one. The one group that lost its place to it goes to the one left of its element, or nowhere. Any other pairing
 * stays as it was found, and so does one that would keep fewer atoms, bonds or double bonds, or one where every atom and
 * bond stays already (the forms of acetate: only its electrons move).
 */
function notCrossed(A: MScene, B: MScene, m: NodeMap, forced: NodeMap): NodeMap {
  const byHand = new Set(forced.values());
  // (the atoms that stay what they are, the bonds between them, and those of them that stay single or double)
  // (a =O is not the O of an OEt label, whose bond is single)
  const twice = (sc: MScene, k: string) => sc.nbr.get(k)!.some((n) => orderOf(sc, k, n) === 2);
  const staysAs = (a: string, b: string) => {
    const x = A.nodes.get(a)!, y = B.nodes.get(b)!, group = x.el.startsWith('group:');
    return sameAtom(x, y) && (group === y.el.startsWith('group:') || !(group ? twice(B, b) : twice(A, a)));
  };
  const kept = (map: NodeMap): number[] => {
    const same = new Map([...map].filter(([a, b]) => staysAs(a, b))), bonds = matchBonds(A, B, same);
    return [same.size, bonds.size, [...bonds].filter(([p, q]) => A.bonds.get(p)!.order === B.bonds.get(q)!.order).length];
  };
  let inv = new Map([...m].map(([a, b]) => [b, a])), had: number[] | null = null;
  // (the same labels too, but for their charges: the =O of an acid is not the OMe of its ester, nor the O⁻ of its anion its OH)
  const alike = ([a, b]: [string, string]) => { const x = A.nodes.get(a)!, y = B.nodes.get(b)!; return x.el === y.el && x.label?.canon === y.label?.canon; };
  if (m.size === A.nodes.size && m.size === B.nodes.size && A.bonds.size === B.bonds.size && [...m].every(alike)) {
    had = kept(m);
    if (had[0] === m.size && had[1] === A.bonds.size) return m;
  }
  // (each atom's groups are read once, and only where one of them is not paired with a group of its own kind)
  const settled = (c: string, d: string) => {
    const xs = A.nbr.get(c)!, ys = B.nbr.get(d)!, order = (sc: MScene, u: string, v: string) => sc.bonds.get(sc.bondBetween(u, v) ?? '')?.order;
    return xs.every((x) => { const y = m.get(x); return y !== undefined && ys.includes(y) && A.nodes.get(x)!.el === B.nodes.get(y)!.el && A.nbr.get(x)!.length === B.nbr.get(y)!.length && order(A, c, x) === order(B, d, y); });
  };
  // (the atoms of the groups read so far: past this many, the rest of a big structure stays as it was found)
  let read = 0;
  for (const [c, d] of [...m]) {
    if (read > 20000) break;
    if (m.get(c) !== d || !sameAtom(A.nodes.get(c)!, B.nodes.get(d)!) || A.nbr.get(c)!.length > 6 || B.nbr.get(d)!.length > 6 || settled(c, d)) continue;
    // (a group in a ring with another one, or with an atom paired by hand in it, stays as it is)
    const groups = (sc: MScene, at: string, held: (k: string) => boolean) => {
      const around = sc.nbr.get(at)!, branch = new Map(around.map((k) => [k, branchOf(sc, at, k)]));
      for (const set of branch.values()) read += set.size;
      return new Map([...branch].filter(([k, set]) => !around.some((n) => n !== k && set.has(n)) && ![...set].some(held)));
    };
    const all = groups(A, c, (k) => forced.has(k)), into = groups(B, d, (k) => byHand.has(k));
    // (of those, the ones paired with an atom of one another or with none)
    const inA = new Set([...all.values()].flatMap((set) => [...set])), inB = new Set([...into.values()].flatMap((set) => [...set]));
    const xs = [...all.keys()].filter((x) => !m.has(x) || inB.has(m.get(x)!)), ys = [...into.keys()].filter((y) => !inv.has(y) || inA.has(inv.get(y)!));
    const keyA = new Map(xs.map((x) => [x, branchKey(A, c, x, all.get(x)!)])), keyB = new Map(ys.map((y) => [y, branchKey(B, d, y, into.get(y)!)]));
    // (the =O and the O⁻ of a carboxylate, nitro or phosphate group that go to one another: drawn in its other form, only its electrons move)
    const isO = (sc: MScene, k: string, order: number, at: string) => {
      const n = sc.nodes.get(k)!, minus = (n.charge?.value ?? 0) < 0 || /[-−]$/.test(n.label?.shown ?? '');
      return massOf(n).split('^')[0] === '8' && sc.nbr.get(k)!.length === 1 && sc.bonds.get(sc.bondBetween(at, k)!)!.order === order && minus === (order === 1);
    };
    const others = (from: number, to: number) => xs.filter((x) => { const y = m.get(x); return y !== undefined && ys.includes(y) && isO(A, x, from, c) && isO(B, y, to, d); });
    const oxo = others(2, 1), oxide = others(1, 2);
    const uncrossed = (still: string[]): NodeMap => {
      const chosen = new Map<string, string>(), used = new Set<string>();
      const take = (x: string, y: string | undefined) => { if (y !== undefined && !used.has(y)) { chosen.set(x, y); used.add(y); } };
      // (one that is with its like already stays there)
      for (const x of xs) if (keyB.get(m.get(x) ?? '') === keyA.get(x)) take(x, m.get(x));
      for (const x of still) take(x, m.get(x));
      for (const x of xs) if (!chosen.has(x)) take(x, ys.find((y) => !used.has(y) && keyA.get(x) === keyB.get(y)));
      const placed = [...chosen].filter(([x, y]) => m.get(x) !== y).map(([x]) => x);
      if (!placed.length) return m;
      // (what stood where those go: the group there, or an atom of the group paired into it)
      const lost = xs.filter((x) => !chosen.has(x) && [...all.get(x)!].some((a) => { const b = m.get(a); return b !== undefined && placed.some((k) => into.get(chosen.get(k)!)!.has(b)); }));
      for (const el of new Set(lost.map((x) => massOf(A.nodes.get(x)!)))) {
        const alike = lost.filter((k) => massOf(A.nodes.get(k)!) === el);
        const there = ys.filter((y) => { const from = inv.get(y); return !used.has(y) && massOf(B.nodes.get(y)!) === el && (from === undefined || placed.includes(from) || alike.includes(from)); });
        // (as many places as groups that lost theirs, three OMe that become OEt: each keeps the one it had, or else takes what is left)
        if (there.length !== alike.length || !alike.every((x) => there.every((y) => alikeGroup(A.nodes.get(x)!, B.nodes.get(y)!)))) continue;
        const [rows, cols] = linearSumAssignment(alike.map((x) => there.map((y) => (m.get(x) === y ? 0 : 1))));
        rows.forEach((row, i) => { take(alike[row], there[cols[i]]); placed.push(alike[row]); });
      }
      const freed = new Set([...placed, ...lost].flatMap((x) => [...all.get(x)!])), taken = new Set(placed.flatMap((x) => [...into.get(chosen.get(x)!)!]));
      const next: NodeMap = new Map([...m].filter(([a, b]) => !freed.has(a) && !taken.has(b)));
      for (const x of placed) for (const [a, b] of matchBranch(A, B, [c, d], [x, chosen.get(x)!])) next.set(a, b);
      return next;
    };
    const other = uncrossed([]), still = [...oxo.slice(0, oxide.length), ...oxide.slice(0, oxo.length)];
    const same = still.length ? uncrossed(still) : other;
    // (only where those atoms then stay in place, as they don't in the other pairing: one that is turned or flipped over keeps its double
    // bonds. The rest of the molecule has no say in it, however big it is and wherever else it is drawn anew)
    const stays = (map: NodeMap) => xs.filter((x) => same.get(x) !== other.get(x)).every((x) => { const y = map.get(x); return y !== undefined && inPlace(A, B, [c, d], [x, y]); });
    const next = same !== other && stays(same) && !stays(other) ? same : other;
    if (next === m) continue;
    had ??= kept(m);
    const now = kept(next);
    if (now.every((n, i) => n >= had![i])) { m = next; had = now; inv = new Map([...m].map(([a, b]) => [b, a])); }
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
  if (out.size) for (const n of A.nodes.values()) for (const k of n.multi ?? []) if (A.nodes.has(k)) { join(n.key, k); join(k, n.key); }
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

/** A pairing with the atoms that swapped sides while their group turned about a bond, which are only found once the turn is known. */
function withTurned(A: MScene, B: MScene, m: NodeMap): NodeMap {
  const out: NodeMap = new Map(m), taken = new Set(m.values());
  for (const [k, v] of turnPairs(A, B, m)) if (!out.has(k) && !taken.has(v)) { out.set(k, v); taken.add(v); }
  return out;
}

/** A pairing with the shifts and slides set by hand checked on it; it throws where one of them has nothing to move or nowhere to go. */
export function withMoves(cfg: StepConfig, A: MScene, B: MScene, nmap: NodeMap): Mapping {
  const name = (sc: MScene, k: string) => sc.nameOf(k);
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
    const into = B.bonds.get(tgtB)!;
    if (tgtA !== null && into.order === 1 && !into.aromatic && !into.delocal) throw new MappingError(`${label}: that bond is single in the product${A.bonds.get(tgtA)!.order === 1 ? ' too' : ''}, so it has no second line for this one to become.`);
    slides.push({ src, tu: t1, tv: t2, tgtA, tgtB });
  }
  return { nmap, bmap, shifts, slides };
}

/** How many of the slides set by hand leave a bond that the pairing carries onto a double bond of the product, from which no line has left. */
function stillDouble(cfg: StepConfig, B: MScene, nmap: NodeMap): number {
  const at = (k: string) => nmap.get(k) ?? '';
  return (cfg.slides ?? []).filter(([[u, v]]) => B.bonds.get(B.bondBetween(at(u), at(v)) ?? '')?.order === 2).length;
}

/** Whether every shift and slide set by hand can be made with this pairing. */
function fits(cfg: StepConfig, A: MScene, B: MScene, nmap: NodeMap): boolean {
  try { withMoves(cfg, A, B, nmap); return true; }
  catch (e) { if (e instanceof MappingError) return false; throw e; }
}

/** Atoms on one side times the other above which Animate Reaction and Map Atoms don't work out each other's pairing for a step. */
export const HINT_LIMIT = 50 * 50;
/** The same above which Animate Reaction keeps its own pairing of a step without weighing it against Map Atoms' (a fat with three C16 chains is 57 atoms a side). */
const WEIGH_LIMIT = 120 * 120;

/**
 * Of two pairings of a step the one that breaks and makes fewer bonds, or as many with fewer carbons that gain or lose hydrogens (an
 * acid's or alcohol's hydrogen moves far more easily), or then with fewer C–C bonds among them, or with fewer bonds from an O to a carbon beside an ester's (offTheAcyl), or `own` where they change as much:
 * methanol opens an epoxide at a C–O bond, though as many atoms stay in place where a C–C bond breaks. Never one that leaves more atoms without a
 * partner, or a starting material out, or takes an acyl group apart; and a metathesis, whole C=C bonds broken and made with every carbon's hydrogens kept, is taken though a methyl group that
 * moves would change fewer bonds (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., the chapter on organometallic chemistry).
 */
function fewerChanged(doc: Doc, A: MScene, B: MScene, own: NodeMap, other: NodeMap): NodeMap {
  const bonded = (sc: MScene, k: string) => Math.round((sc.nbr.get(k) ?? []).reduce((n, v) => n + orderOf(sc, k, v), 0));
  const carbon = (sc: MScene, k: string) => /^6(?:\^|$)/.test(sc.nodes.get(k)!.el);
  if (other.size < own.size || !usesAll(A, own, other)) return own;
  const changes = (m: NodeMap) => {
    const kept = matchBonds(A, B, m), stay = new Set(kept.values());
    return [...[...A.bonds].filter(([k]) => !kept.has(k)).map(([, b]) => [A, b] as const), ...[...B.bonds].filter(([k]) => !stay.has(k)).map(([, b]) => [B, b] as const)];
  };
  // (the Wolff rearrangement, which does part an acyl group: no atom without a partner, and no more changed)
  if (other.size === A.nodes.size && oxoHops(doc, A, B, own, true) && !oxoHops(doc, A, B, other, true) && changes(other).length <= changes(own).length + other.size - own.size) return other;
  if (!keepsAcyl(doc, A, B, own, other)) return own;
  const cost = (m: NodeMap): [number, number, number, number] => {
    const changed = changes(m);
    return [changed.length, [...m].filter(([a, b]) => carbon(A, a) && bonded(A, a) !== bonded(B, b)).length, changed.filter(([sc, b]) => carbon(sc, b.b) && carbon(sc, b.e)).length, offTheAcyl(doc, A, changed.filter(([sc]) => sc === A).map(([, b]) => b))];
  };
  const whole = changes(other), on = (side: MScene) => whole.filter(([sc]) => sc === side).map(([, b]) => b);
  if (exchange(doc, on(A), on(B))
    && [...other].every(([a, b]) => bonded(A, a) === bonded(B, b))) return other;
  const was = cost(own), now = cost(other), at = was.findIndex((n, i) => n !== now[i]);
  return at >= 0 && now[at] < was[at] ? other : own;
}

/**
 * The full pairing for one step. `equiv` says the two drawings are one molecule redrawn (an
 * equivalency sign), so they pair by connectivity first. With `doc`, the drawing, a step with nothing set by hand takes Map Atoms'
 * pairing where that changes less (fewerChanged).
 */
export function resolve(cfg: StepConfig, A: MScene, B: MScene, equiv = false, doc?: Doc): Mapping {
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

  let nmap: NodeMap, redrawn = false;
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
    redrawn = iso.size > 0;
    nmap = redrawn ? iso : keepWhole(P, B, matchNodes(P, B, forced), forced);
  } else if (tooManyToPair(P, B)) nmap = matchFrom(P, B, forced);
  else {
    // Four ways to pair, kept as candidates: position over the whole structure, position per
    // drawn fragment, connectivity grown along the bonds, and connectivity per fragment.
    // Whichever carries the most bonds wins.
    // (position over structures too large for it is the pairing along the bonds, found once)
    let cands = [
      ...(tooManyToPlace(P, B) ? [] : [matchNodes(P, B, forced)]),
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
    nmap = withLone(P, B, keepWhole(P, B, bestPairing(P, B, cands, forced), forced));
    // (an ester or amide made from an acid and an alcohol or amine, or an acetal, pairs by its bonds, however it is drawn)
    const known = forced.size ? null : acylTransfer(P, B, nmap) ?? acetal(P, B, nmap);
    // (an atom named by a pair, shift or slide set by hand keeps its molecule where it is)
    // (a slide or shift set by hand on the pairing as it was found, which has no place in a later one, keeps that one)
    // (nor has a slide off a bond that would still be double)
    const unlessMoved = (was: NodeMap, next: NodeMap): NodeMap => {
      if ((!cfg.slides?.length && !cfg.shifts?.length) || next === was) return next;
      const now = withTurned(P, B, next), before = withTurned(P, B, was);
      return (!fits(cfg, A, B, now) || stillDouble(cfg, B, now) > stillDouble(cfg, B, before)) && fits(cfg, A, B, before) ? was : next;
    };
    const found = known ? unlessMoved(nmap, known) : isomersApart(P, B, unlessMoved(nmap, eachToItsOwn(P, B, nmap, forced)), new Set(named));
    nmap = unlessMoved(found, notCrossed(P, B, found, forced));
    // (pairs set by hand stay, and one of two elements asks for something else than the fewest bonds)
    const like = [...forced].every(([a, b]) => P.nodes.get(a)?.el.split('^')[0] === B.nodes.get(b)?.el.split('^')[0]);
    if (doc && !equiv && like && P.nodes.size * B.nodes.size <= WEIGH_LIMIT) {
      const other = notCrossed(P, B, pairByBonds(doc, P, B, nmap, [...forced]).nmap, forced);
      const pinned = new Set(forced.keys());
      nmap = unlessMoved(nmap, byMechanism(doc, P, B, atTheAcyl(doc, P, B, fewerChanged(doc, P, B, nmap, other), pinned), pinned));
    }
  }
  if (!(cfg.exact && cfg.pairs)) nmap = withTurned(P, B, nmap);
  const large = !(cfg.exact && cfg.pairs) && !redrawn && tooManyToPair(P, B);
  return large ? { ...withMoves(cfg, A, B, nmap), large } : withMoves(cfg, A, B, nmap);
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

/** What a pairing does: what carries over, what breaks and what forms. `came`: product atoms that come in with the step as a new reagent, whose own bonds it doesn't form. */
export function summary(A: MScene, B: MScene, m: Mapping, kekule?: Set<string>, came: ReadonlySet<string> = new Set()): StepSummary {
  const inv = new Set(m.nmap.values());
  // (a by-product standing beside what the step uses is neither paired nor broken up)
  const beside = standsBeside(A, usedAtoms(A, m));
  // (structures too large to be paired automatically: what an atom with no partner becomes isn't known, so its bonds are neither broken nor made)
  const known = (b: { b: string; e: string }, has: (k: string) => boolean) => !m.large || (has(b.b) && has(b.e));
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
    breaking: [...A.bonds].filter(([k, b]) => !m.bmap.has(k) && !m.shifts.has(k) && !beside.has(b.b) && known(b, (x) => m.nmap.has(x))).map(([, b]) => [b.b, b.e]),
    forming: [...B.bonds].filter(([k, b]) => !carriedB.has(k) && !(came.has(b.b) && came.has(b.e)) && known(b, (x) => inv.has(x))).map(([, b]) => [b.b, b.e]),
    unpairedStart: [...A.nodes.keys()].filter((k) => !m.nmap.has(k) && !beside.has(k)),
    unpairedProduct: [...B.nodes.keys()].filter((k) => !inv.has(k)),
    mirroredRings: mirroredRings(A, B, m.nmap),
  };
}
