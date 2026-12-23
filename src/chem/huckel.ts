// The Hückel calculation of a π system: atoms and bonds in, orbitals out. No drawing here.
//
// Each atom gives one p orbital. Its energy is α + hβ and two bonded ones interact by kβ, with
// h = 0 and k = 1 for carbon; only bonded atoms interact and overlap is left out (E. Hückel,
// Z. Phys. 1931, 70, 204; the equations as written in F. A. Van-Catledge, J. Org. Chem. 1980, 45,
// 4801). Energies come out as x in E = α + xβ. β is negative, so the larger x, the lower the orbital.
//
// Orbitals of equal energy can be mixed any way, so a program must choose. Here the choice comes from
// the atoms and bonds alone, never from where they are drawn: the first orbital of a set is the one
// that is largest on one atom, the next the largest of what is left. For benzene, cyclobutadiene, the
// cyclopentadienyl anion and trimethylenemethane that is the pair the textbooks show.

import { eighSym } from './nmr/spin';

/** The kinds of atom with values: the element and how many π electrons it gives. */
export type PiType = 'C' | 'B' | 'N1' | 'N2' | 'O1' | 'O2' | 'F' | 'Si' | 'P1' | 'P2' | 'S1' | 'S2' | 'Cl' | 'Br';
export type ParameterSet = 'vancatledge' | 'streitwieser';

export const PARAMETER_SETS: { value: ParameterSet; label: string; source: string }[] = [
  { value: 'vancatledge', label: 'Van-Catledge (1980)', source: 'F. A. Van-Catledge, J. Org. Chem. 1980, 45, 4801–4802, Tables I and II' },
  { value: 'streitwieser', label: 'Streitwieser (1961)', source: 'A. Streitwieser, Molecular Orbital Theory for Organic Chemists, Wiley, 1961, p. 135' },
];

/** The order of the rows and columns of Van-Catledge's tables. */
const ORDER = ['C', 'B', 'N1', 'N2', 'O1', 'O2', 'F', 'Si', 'P1', 'P2', 'S1', 'S2', 'Cl'] as const;
/** Table I: h of each kind of atom. */
const VC_H = [0, -0.45, 0.51, 1.37, 0.97, 2.09, 2.71, 0, 0.19, 0.75, 0.46, 1.11, 1.48];
/** Table II: k of each pair, the lower triangle row by row. */
const VC_K = [
  [1.00],
  [0.73, 0.87],
  [1.02, 0.66, 1.09],
  [0.89, 0.53, 0.99, 0.98],
  [1.06, 0.60, 1.14, 1.13, 1.26],
  [0.66, 0.35, 0.80, 0.89, 1.02, 0.95],
  [0.52, 0.26, 0.65, 0.77, 0.92, 0.94, 1.04],
  [0.75, 0.57, 0.72, 0.43, 0.65, 0.24, 0.17, 0.64],
  [0.77, 0.53, 0.78, 0.55, 0.75, 0.31, 0.21, 0.62, 0.63],
  [0.76, 0.54, 0.81, 0.64, 0.82, 0.39, 0.22, 0.52, 0.58, 0.63],
  [0.81, 0.51, 0.83, 0.68, 0.84, 0.43, 0.28, 0.61, 0.65, 0.65, 0.68],
  [0.69, 0.44, 0.78, 0.73, 0.85, 0.54, 0.32, 0.40, 0.48, 0.60, 0.58, 0.63],
  [0.62, 0.41, 0.77, 0.80, 0.88, 0.70, 0.51, 0.34, 0.35, 0.55, 0.52, 0.59, 0.68],
];

/**
 * Streitwieser's set: h, and k of the bond to carbon. It has nothing for bonds between two atoms that
 * aren't carbon, nor for silicon and phosphorus. As tabulated in H.-U. Wagner's manual of the SHMO program
 * (https://molvis.cup.uni-muenchen.de/site/assets/files/1048/shmo-manual.pdf, page 16).
 */
const ST: Partial<Record<PiType, [h: number, k: number]>> = {
  C: [0, 1], B: [-1, 0.7], N1: [0.5, 1], N2: [1.5, 0.8], O1: [1, 1], O2: [2, 0.8], S1: [0.5, 0.9], S2: [1, 0.5], F: [3, 0.7], Cl: [2, 0.4], Br: [1.5, 0.3],
};

/** A value and, where the set has none of its own for this atom or bond, that it is borrowed. */
export interface Parameter { value: number; borrowed: boolean }

/** Which kind of π atom an element is with this many π electrons, and whether it takes the values of a like element; null where there is nothing near it. */
export function piType(z: number, electrons: number): { type: PiType; borrowed: boolean } | null {
  const two = electrons >= 2, own = (type: PiType) => ({ type, borrowed: false }), like = (type: PiType) => ({ type, borrowed: true });
  switch (z) {
    case 5: return own('B');
    case 6: return own('C');
    case 7: return own(two ? 'N2' : 'N1');
    case 8: return own(two ? 'O2' : 'O1');
    case 9: return own('F');
    case 14: return own('Si');
    case 15: return own(two ? 'P2' : 'P1');
    case 16: return own(two ? 'S2' : 'S1');
    case 17: return own('Cl');
    case 33: return like(two ? 'P2' : 'P1');
    case 34: return like(two ? 'S2' : 'S1');
    case 35: return own('Br');
    case 53: return like('Br');
    default: return null;
  }
}

/** An atom's h. Bromine has a value only in Streitwieser's set; silicon and phosphorus only in Van-Catledge's. */
export function hOf(t: PiType, set: ParameterSet = 'vancatledge'): Parameter {
  const vc = ORDER.indexOf(t as (typeof ORDER)[number]);
  if (set === 'streitwieser' && ST[t]) return { value: ST[t]![0], borrowed: false };
  return vc < 0 ? { value: ST[t]![0], borrowed: true } : { value: VC_H[vc], borrowed: set === 'streitwieser' };
}

/** A bond's k, between two kinds of atom. */
export function kOf(s: PiType, t: PiType, set: ParameterSet = 'vancatledge'): Parameter {
  const other = s === 'C' ? t : t === 'C' ? s : null;
  if (set === 'streitwieser' && other && ST[other]) return { value: ST[other]![1], borrowed: false };
  const i = ORDER.indexOf(s as (typeof ORDER)[number]), j = ORDER.indexOf(t as (typeof ORDER)[number]);
  // (bromine: its bond to carbon stands for its bond to anything)
  if (i < 0 || j < 0) return { value: ST.Br![1], borrowed: true };
  return { value: VC_K[Math.max(i, j)][Math.min(i, j)], borrowed: set === 'streitwieser' };
}

export interface HuckelAtom {
  h: number;
  /** π electrons it gives: 1 (the N of pyridine), 2 (the N of pyrrole, a carbanion) or 0 (a carbocation, boron). */
  electrons: number;
  /** Its charge as drawn. */
  charge?: number;
}
export interface HuckelBond { a: number; b: number; k: number; /** Drawn as a double bond: the drawing's own π bonds are what the delocalization energy is measured from. */ double?: boolean }

export interface HuckelOrbital {
  /** The x of its energy, α + xβ. */
  x: number;
  occupancy: 0 | 1 | 2;
  /** Coefficients, by atom; exactly 0 at a node. The first atom that isn't at a node is positive. */
  c: number[];
  /** The orbitals of the same energy, itself among them (one: not degenerate). */
  set: number[];
  /** Nodes across the bonds: how often the sign changes along a chain, or half as often round a ring. Null for a branched or fused system, where that is no single number. */
  nodes: number | null;
  /** Bonds it holds together (both ends of one sign) and pushes apart. */
  bonding: number;
  antibonding: number;
}

export interface HuckelResult {
  /** Lowest energy first. */
  orbitals: HuckelOrbital[];
  electrons: number;
  /** Total π energy: electrons·α + energy·β. */
  energy: number;
  /** How much of `energy` is there only because the electrons are spread over the whole system; null with a number of electrons other than the drawing's. */
  delocalization: number | null;
  /** π electrons on each atom, and the charge that leaves it with. */
  population: number[];
  charge: number[];
  /** π bond order of each bond. */
  order: number[];
  /** The highest filled orbitals, the lowest empty ones and those with one electron. */
  homo: number[];
  lumo: number[];
  somo: number[];
}

/** The largest system worked on: its time grows as the cube of the number of atoms. */
export const MAX_PI_ATOMS = 250;
/** Energies this near are one energy. */
const SAME = 1e-7;
const tidy = (v: number): number => (Math.abs(v) < 1e-9 ? 0 : v);

/**
 * The orbitals of a π system. `electrons`: how many in all, in place of what the atoms give. Null for no atoms, too many, or values that aren't numbers.
 */
export function huckel(atoms: readonly HuckelAtom[], bonds: readonly HuckelBond[], electrons?: number): HuckelResult | null {
  const n = atoms.length;
  if (!n || n > MAX_PI_ATOMS) return null;
  if (!atoms.every((a) => Number.isFinite(a.h) && Number.isFinite(a.electrons))) return null;
  if (!bonds.every((b) => Number.isFinite(b.k) && b.a !== b.b && atoms[b.a] && atoms[b.b])) return null;
  const M = new Float64Array(n * n);
  atoms.forEach((a, i) => { M[i * n + i] = a.h; });
  for (const b of bonds) { M[b.a * n + b.b] = b.k; M[b.b * n + b.a] = b.k; }
  const { values, vectors } = eighSym(M, n);
  const x: number[] = [], raw: number[][] = [];
  for (let k = n - 1; k >= 0; k--) { x.push(values[k]); raw.push(Array.from({ length: n }, (_, i) => vectors[k * n + i])); }

  const given = atoms.reduce((t, a) => t + a.electrons, 0);
  const total = Math.max(0, Math.min(2 * n, Math.round(electrons !== undefined && Number.isFinite(electrons) ? electrons : given)));
  const shape = shapeOf(n, bonds);
  const orbitals: HuckelOrbital[] = [], share: number[] = [];
  let left = total;
  for (let from = 0; from < n;) {
    let to = from + 1;
    while (to < n && x[from] - x[to] < SAME) to++;
    const size = to - from, set = Array.from({ length: size }, (_, i) => from + i);
    const mean = tidy(set.reduce((t, i) => t + x[i], 0) / size);
    const held = Math.min(left, 2 * size);
    left -= held;
    for (const [i, c] of settled(raw.slice(from, to)).entries()) {
      // (Hund's rule: one electron in each before a second in any)
      const occupancy = (held >= size + i + 1 ? 2 : held >= i + 1 ? 1 : 0) as 0 | 1 | 2;
      let bonding = 0, antibonding = 0;
      for (const b of bonds) { const p = c[b.a] * c[b.b] * Math.sign(b.k); if (p > 0) bonding++; else if (p < 0) antibonding++; }
      orbitals.push({ x: mean, occupancy, c, set, nodes: nodesOf(c, shape), bonding, antibonding });
      // (spread evenly over orbitals of one energy, so no number depends on which pair was picked)
      share.push(held / size);
    }
    from = to;
  }
  const population = atoms.map((_, i) => tidy(orbitals.reduce((t, o, k) => t + share[k] * o.c[i] ** 2, 0)));
  const energy = tidy(orbitals.reduce((t, o, k) => t + share[k] * o.x, 0));
  const pick = (occ: number, last: boolean): number[] => {
    const ks = orbitals.flatMap((o, k) => (o.occupancy === occ ? [k] : []));
    const at = last ? ks[ks.length - 1] : ks[0];
    return at === undefined ? [] : ks.filter((k) => orbitals[at].set.includes(k));
  };
  return {
    orbitals, electrons: total, energy, population,
    delocalization: total === given ? tidy(energy - drawnEnergy(atoms, bonds)) : null,
    charge: atoms.map((a, i) => tidy(a.electrons + (a.charge ?? 0) - population[i])),
    order: bonds.map((b) => tidy(orbitals.reduce((t, o, k) => t + share[k] * o.c[b.a] * o.c[b.b], 0))),
    homo: pick(2, true), lumo: pick(0, false), somo: orbitals.flatMap((o, k) => (o.occupancy === 1 ? [k] : [])),
  };
}

/** The energy of the electrons kept where they are drawn: each double bond's pair between its two atoms, the others on their own atoms. */
function drawnEnergy(atoms: readonly HuckelAtom[], bonds: readonly HuckelBond[]): number {
  const paired = new Set<number>();
  let e = 0;
  for (const b of bonds) {
    if (!b.double || paired.has(b.a) || paired.has(b.b)) continue;
    paired.add(b.a); paired.add(b.b);
    const p = atoms[b.a].h, q = atoms[b.b].h;
    e += p + q + Math.hypot(p - q, 2 * b.k);
  }
  atoms.forEach((a, i) => { if (!paired.has(i)) e += a.electrons * a.h; });
  return e;
}

/** The orbitals of one energy, chosen from any that span them (see the top of the file), each of length one, with exact zeros. */
function settled(vs: number[][]): number[][] {
  const n = vs[0].length, out: number[][] = [];
  // what is left of the set's span, as its projection onto each atom
  const P = (i: number, j: number) => vs.reduce((t, v) => t + v[i] * v[j], 0) - out.reduce((t, v) => t + v[i] * v[j], 0);
  while (out.length < vs.length) {
    let at = 0, best = -1;
    for (let i = 0; i < n; i++) { const p = P(i, i); if (p > best + 1e-7) { best = p; at = i; } }
    const v = Array.from({ length: n }, (_, j) => P(at, j)), l = Math.hypot(...v) || 1;
    out.push(v.map((c) => c / l));
  }
  return out.map((v) => {
    const c = v.map((q) => (Math.abs(q) < 1e-7 ? 0 : q));
    const s = Math.sign(c.find((q) => q !== 0) ?? 1);
    return c.map((q) => q * s || 0);
  });
}

/** The atoms in order along a chain or round a ring; null for anything branched, fused or in pieces. */
function shapeOf(n: number, bonds: readonly HuckelBond[]): { path: number[]; ring: boolean } | null {
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (const b of bonds) { nb[b.a].push(b.b); nb[b.b].push(b.a); }
  if (nb.some((l) => l.length > 2)) return null;
  const end = nb.findIndex((l) => l.length < 2);
  const path = [end < 0 ? 0 : end];
  for (let from = -1; path.length < n;) {
    const at = path[path.length - 1], to = nb[at].find((k) => k !== from && k !== path[0]);
    if (to === undefined) return null;
    from = at;
    path.push(to);
  }
  return { path, ring: end < 0 };
}

function nodesOf(c: number[], shape: { path: number[]; ring: boolean } | null): number | null {
  if (!shape) return null;
  const s = shape.path.map((i) => Math.sign(c[i])).filter(Boolean);
  let changes = 0;
  for (let i = 1; i < s.length; i++) if (s[i] !== s[i - 1]) changes++;
  if (!shape.ring) return changes;
  return (changes + (s[0] !== s[s.length - 1] ? 1 : 0)) / 2;
}

/** An energy in words: "α + 1.62β". */
export function energyText(x: number, digits = 2): string {
  const v = Math.abs(x).toFixed(digits);
  return Number(v) === 0 ? 'α' : `α ${x < 0 ? '−' : '+'} ${v}β`;
}
