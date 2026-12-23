// The π systems of a drawn structure, ready for the Hückel calculation (huckel.ts): which atoms give
// a p orbital, how many electrons each brings, and which bonds join them.
//
// An atom in a double bond gives one electron (the N of pyridine too: its lone pair lies in the ring's
// plane). One beside a double bond gives two when it has a lone pair (the N of pyrrole, an anilide's O,
// a carbanion), one when it has an unpaired electron, and none when its shell has six (a cation, boron).
// The molecule is taken as flat across the whole system, as the method does.

import type { Doc } from '../model';
import { resonanceFrame, elementWord, type Frame, type NoResonance } from './resonance';
import { hOf, huckel, kOf, piType, MAX_PI_ATOMS, type HuckelResult, type ParameterSet, type PiType } from './huckel';
import { SYMBOLS } from './elements';

export interface PiAtom { id: number; z: number; electrons: number; charge: number }
export interface PiSystem {
  /** In order along the system from one of its ends. */
  atoms: PiAtom[];
  /** By the atoms' places in `atoms`. */
  bonds: { a: number; b: number; double: boolean }[];
  /** What the calculation leaves out, in words for the Side Panel. */
  notes: string[];
}

/** What is set by hand, in place of the drawing's own electrons and the published values. */
export interface PiSettings {
  set?: ParameterSet;
  electrons?: number;
  /** By atom id. */
  atoms?: ReadonlyMap<number, { e?: number; h?: number }>;
  /** By the two atoms' ids, `${lower}-${higher}`. */
  bonds?: ReadonlyMap<string, number>;
}

export interface PiSolution {
  system: PiSystem;
  result: HuckelResult;
  /** The values used, atom by atom and bond by bond, with those borrowed from a like element. */
  h: { value: number; borrowed: boolean }[];
  k: { value: number; borrowed: boolean }[];
}

export type NoPi = 'none' | 'large' | 'cumulated' | 'element' | NoResonance;

/** Why there are no π orbitals to show, in words. */
export const NO_PI: Record<NoPi, string> = {
  none: 'These atoms have no π system. Select atoms with double bonds between them.',
  large: `This π system has more than ${MAX_PI_ATOMS} atoms.`,
  cumulated: 'An atom here has two double bonds (as in an allene). It has two π systems at right angles, which Hückel theory for flat molecules doesn’t cover.',
  element: 'This π system has an element with no published Hückel values.',
  aromatic: 'The bonds of a ring here can’t be written as alternating single and double bonds.',
  metal: 'Metal complexes aren’t covered by Hückel theory for flat molecules.',
  valence: 'An atom here has too many bonds. Correct it first.',
  folded: 'A group here is written as a label. Expand it first (Expand Label).',
};

const bondKey = (a: number, b: number): string => `${Math.min(a, b)}-${Math.max(a, b)}`;

/** The electrons a site brings to the π system, or null when it takes no part. */
function electronsAt(f: Frame, doc: Doc, i: number): number | null {
  const s = f.sites[i], nb = f.drawn.nb[i];
  const pi = s.nbrs.reduce((t, n) => t + f.drawn.pi[n.b], 0);
  const shell = s.sigma + nb + 2 * pi;
  // (sulfones, phosphates and sulfoxides drawn S=O: the bond to oxygen isn't a π bond of this kind)
  if (shell > 8) return null;
  if (pi) return 1;
  if (nb >= 2) return shell <= 6 && doc.atoms.get(s.id)?.radical !== 'triplet' ? 0 : 2;
  if (nb === 1) return 1;
  return shell <= 6 ? 0 : null;
}

/**
 * The π systems any of `ids` are in. When several atoms of one are given and not all, only those
 * (`only`: a part of a longer system, picked by hand). A string says why there is none.
 */
export function piSystems(doc: Doc, ids: Iterable<number>, only = false): PiSystem[] | NoPi {
  const want = new Set([...ids].filter((id) => doc.atoms.has(id)));
  if (!want.size) return 'none';
  const got = resonanceFrame(doc, want);
  if (typeof got === 'string') return got;
  const f = got.frame, n = f.sites.length;
  const e = f.sites.map((_, i) => electronsAt(f, got.base, i));
  const has = (i: number) => f.sites[i].nbrs.some((x) => f.drawn.pi[x.b] > 0);
  // a lone pair joins in only beside an atom that has room for it (not a second N of a hydrazine)
  const gives = e.map((v, i) => v === 2 && !has(i));
  const inPi = e.map((v, i) => v !== null && (!gives[i] || f.sites[i].nbrs.some((x) => e[x.to] !== null && !gives[x.to])));
  const seen = new Set<number>(), out: PiSystem[] = [];
  let why: NoPi = 'none';
  for (let from = 0; from < n; from++) {
    if (!inPi[from] || seen.has(from)) continue;
    let comp = [from];
    seen.add(from);
    for (let k = 0; k < comp.length; k++) for (const x of f.sites[comp[k]].nbrs) if (inPi[x.to] && !seen.has(x.to)) { seen.add(x.to); comp.push(x.to); }
    const picked = comp.filter((i) => want.has(f.sites[i].id));
    if (!picked.length) continue;
    if (only && picked.length >= 2 && picked.length < comp.length) comp = picked;
    if (comp.length < 2) continue;
    if (comp.length > MAX_PI_ATOMS) { why = 'large'; continue; }
    const on = new Set(comp);
    // (two double bonds on one atom, both in the system)
    if (comp.some((i) => f.sites[i].nbrs.filter((x) => on.has(x.to) && f.drawn.pi[x.b] > 0).length > 1)) { why = 'cumulated'; continue; }
    if (comp.some((i) => !piType(f.sites[i].z, e[i]!))) { why = 'element'; continue; }
    out.push(systemOf(f, order(f, comp, on), e));
  }
  return out.length ? out : why;
}

/** The atoms in order: from an end of the system (or the ring atom that isn't carbon), along its bonds. */
function order(f: Frame, comp: number[], on: ReadonlySet<number>): number[] {
  const nbrs = (i: number) => f.sites[i].nbrs.map((x) => x.to).filter((t) => on.has(t)).sort((a, b) => f.sites[a].id - f.sites[b].id);
  const rank = (i: number) => (nbrs(i).length < 2 ? 0 : f.sites[i].z !== 6 ? 1 : 2);
  const todo = [...comp].sort((a, b) => rank(a) - rank(b) || f.sites[a].id - f.sites[b].id), out: number[] = [], seen = new Set<number>();
  // (a part picked by hand can be in pieces)
  for (const start of todo) {
    const stack = [start];
    while (stack.length) {
      const i = stack.pop()!;
      if (seen.has(i)) continue;
      seen.add(i);
      out.push(i);
      for (const t of nbrs(i).reverse()) if (!seen.has(t)) stack.push(t);
    }
  }
  return out;
}

function systemOf(f: Frame, comp: number[], e: (number | null)[]): PiSystem {
  const at = new Map(comp.map((i, k) => [i, k]));
  const notes: string[] = [];
  const bonds = f.links.flatMap((l, b) => (at.has(l.i) && at.has(l.j) ? [{ a: at.get(l.i)!, b: at.get(l.j)!, double: f.drawn.pi[b] > 0 }] : []));
  if (f.links.some((l, b) => at.has(l.i) && at.has(l.j) && f.drawn.pi[b] > 1)) notes.push('A triple bond counts with one of its two π bonds; the other is at right angles to this system.');
  const atoms = comp.map((i) => {
    const s = f.sites[i], pi = s.nbrs.reduce((t, n) => t + f.drawn.pi[n.b], 0);
    return { id: s.id, z: s.z, electrons: e[i]!, charge: s.room - f.drawn.nb[i] - pi };
  });
  if (atoms.some((a) => a.charge && a.z !== 6 && a.z !== 5)) notes.push('The published values are for neutral atoms, and are used for the charged ones here too.');
  return { atoms, bonds, notes };
}

/** A system's orbitals, with what was set by hand. Null when the values can't be worked with. */
export function solvePi(system: PiSystem, own: PiSettings = {}): PiSolution | null {
  const { atoms, bonds } = system, set = own.set ?? 'vancatledge';
  const kinds: { type: PiType; borrowed: boolean }[] = [];
  const h: PiSolution['h'] = [], e: number[] = [];
  for (const a of atoms) {
    const mine = own.atoms?.get(a.id), electrons = mine?.e ?? a.electrons;
    const t = piType(a.z, electrons);
    if (!t) return null;
    kinds.push(t);
    e.push(electrons);
    const v = hOf(t.type, set);
    h.push(mine?.h !== undefined ? { value: mine.h, borrowed: false } : { value: v.value, borrowed: v.borrowed || t.borrowed });
  }
  const k = bonds.map((b) => {
    const mine = own.bonds?.get(bondKey(atoms[b.a].id, atoms[b.b].id));
    if (mine !== undefined) return { value: mine, borrowed: false };
    const v = kOf(kinds[b.a].type, kinds[b.b].type, set);
    return { value: v.value, borrowed: v.borrowed || kinds[b.a].borrowed || kinds[b.b].borrowed };
  });
  const result = huckel(
    atoms.map((a, i) => ({ h: h[i].value, electrons: e[i], charge: a.charge + a.electrons - e[i] })),
    bonds.map((b, i) => ({ a: b.a, b: b.b, k: k[i].value, double: b.double })), own.electrons);
  return result && { system, result, h, k };
}

/** "C1", "N4": an atom of a system by its element and place. */
export const piAtomName = (s: PiSystem, i: number): string => `${SYMBOLS[s.atoms[i].z] ?? '?'}${i + 1}`;

/** The elements whose values are borrowed from another set or a like element, in words; none when all are the set's own. */
export function borrowedWords(p: PiSolution): string | null {
  const els = [...new Set(p.system.atoms.filter((_, i) => p.h[i].borrowed).map((a) => elementWord(a.z)))];
  if (els.length) return `This set has no value for ${els.join(' or ')}: one from the other set, or of a like element, is used.`;
  return p.k.some((v) => v.borrowed) ? 'This set has no value for a bond here: the other set’s is used.' : null;
}
export { bondKey };
