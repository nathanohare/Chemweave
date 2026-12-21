// Ranking conformers without the 3-D library: the conformer search's settings, Boltzmann
// populations and the fitted RMSD that tells two conformers apart. Kept apart from
// model3d-build.ts (which loads OpenChemLib) so the window and xTB code can use them cheaply.

import type { Conformer } from './model3d-build';
import { cross3, dot3, type V3 } from './newman';

/** Conformer Search settings. */
export interface SearchOptions {
  /** How many starting conformers to relax (more finds more, slower). */
  starts: number;
  /** Conformers more than this far above the lowest (kcal/mol) are dropped. */
  window: number;
  /** Two conformers closer than this (heavy-atom RMSD after fitting, Å) with nearly the same energy are one. */
  rmsd: number;
  /** Called now and then with how many have been relaxed. */
  progress?: (done: number, total: number) => void;
}

export const DEFAULT_SEARCH: SearchOptions = { starts: 200, window: 10, rmsd: 0.5 };

/** kcal/mol per kelvin (the gas constant), for Boltzmann populations. */
const R_KCAL = 0.0019872043;

/**
 * The conformers whose energies can be used. The force field sometimes gives NaN or Infinity
 * (OpenChemLib's MMFF94s+ does for some nitriles, alkynes, azides, allenes and isocyanides); such a
 * conformer is dropped when any other has a real energy, or else every energy is treated as missing.
 */
export function finiteEnergies(cs: Conformer[]): Conformer[] {
  const ok = (c: Conformer) => c.energy !== null && Number.isFinite(c.energy);
  if (cs.every(ok)) return cs;
  if (cs.some(ok)) return cs.filter(ok);
  return cs.map((c) => (c.energy === null ? c : { ...c, energy: null }));
}

/** Each conformer's Boltzmann population at `T` kelvin, from its energy (none when energies are missing). */
export function withPopulations(cs: Conformer[], T = 298.15): Conformer[] {
  cs = finiteEnergies(cs);
  if (!cs.length || cs.some((c) => c.energy === null)) return cs;
  const e0 = Math.min(...cs.map((c) => c.energy!));
  // a conformer found more than once in equivalent forms (degeneracy) counts that many times
  const w = cs.map((c) => (c.degeneracy ?? 1) * Math.exp(-(c.energy! - e0) / (R_KCAL * T)));
  const sum = w.reduce((a, b) => a + b, 0);
  return cs.map((c, i) => ({ ...c, population: w[i] / sum }));
}

/**
 * RMSD between two conformers over the atoms `idx`, after moving and turning one onto the other
 * (Kabsch's fit, by the quaternion method: the largest eigenvector of Horn's 4×4 matrix, found by
 * power iteration on a shifted matrix).
 */
export function fittedRmsd(p: number[], q: number[], idx: number[]): number {
  const n = idx.length;
  if (!n) return 0;
  const cp = [0, 0, 0], cq = [0, 0, 0];
  for (const i of idx) for (let k = 0; k < 3; k++) { cp[k] += p[3 * i + k] / n; cq[k] += q[3 * i + k] / n; }
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  let gp = 0, gq = 0;
  for (const i of idx) {
    const a = [p[3 * i] - cp[0], p[3 * i + 1] - cp[1], p[3 * i + 2] - cp[2]], b = [q[3 * i] - cq[0], q[3 * i + 1] - cq[1], q[3 * i + 2] - cq[2]];
    for (let r = 0; r < 3; r++) { gp += a[r] * a[r]; gq += b[r] * b[r]; for (let c = 0; c < 3; c++) S[r][c] += a[r] * b[c]; }
  }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  // the largest eigenvalue: shift so every eigenvalue is positive, then power iteration
  const shift = gp + gq;
  let v = [1, 0.1, 0.01, 0.001];
  for (let it = 0; it < 2000; it++) {
    const w = [0, 1, 2, 3].map((r) => N[r].reduce((s, x, c) => s + x * v[c], 0) + shift * v[r]);
    const len = Math.hypot(...w);
    if (!len) break;
    const next = w.map((x) => x / len);
    const done = next.every((x, k) => Math.abs(x - v[k]) < 1e-12);
    v = next;
    if (done) break;
  }
  // the eigenvalue, as the Rayleigh quotient (accurate even when the vector has not quite settled)
  const lambda = [0, 1, 2, 3].reduce((t, r) => t + v[r] * N[r].reduce((s, x, c) => s + x * v[c], 0), 0);
  const msd = Math.max(0, (gp + gq - 2 * lambda) / n);
  return Math.sqrt(msd);
}

/**
 * How many ways a conformer can be laid on itself by turning it or by a mirror (the order of its point
 * group, hydrogens included): 4 for anti butane (C2h), 2 for gauche butane (C2), 1 for a shape with no
 * symmetry. Numbering a molecule's equivalent atoms makes copies of each of its shapes, its mirror
 * image among them, and the lower a shape's symmetry the more of its copies are different: the count
 * goes as one over this number. (It is the same count as the symmetry number and the number of
 * optical isomers in statistical mechanics; worked out from the shape, it doesn't depend on which
 * copies a search happened to find.) With several molecules it is worked out for each and multiplied:
 * how a second one happens to lie beside the first says nothing about the first's symmetry. Ions with
 * no bonds are left out. An atom may lie up to `tol` Å from its image, as relaxed shapes are never exact.
 */
export function symmetryOrder(atoms: { z: number; mass?: number }[], bonds: { a: number; b: number }[] | undefined, xyz: number[], tol = 0.2): number {
  const degree = atoms.map(() => 0), molecule = atoms.map((_, i) => i);
  const root = (i: number): number => { while (molecule[i] !== i) i = molecule[i]; return i; };
  for (const b of bonds ?? []) { degree[b.a]++; degree[b.b]++; molecule[root(b.a)] = root(b.b); }
  const parts = new Map<number, number[]>();
  atoms.forEach((_, i) => { const k = bonds ? root(i) : 0; parts.set(k, [...(parts.get(k) ?? []), i]); });
  const kind = atoms.map((a, i) => `${a.z} ${a.mass ?? 0} ${degree[i]}`);
  return [...parts.values()].reduce((n, use) => n * shapeOrder(use.map((i) => kind[i]), use.map((i): V3 => [xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2]]), tol), 1);
}

/** symmetryOrder of one molecule: its atoms' kinds and places. */
function shapeOrder(kind: string[], at: V3[], tol: number): number {
  if (at.length < 3) return 1;
  const mid = [0, 1, 2].map((k) => at.reduce((s, u) => s + u[k], 0) / at.length);
  const p = at.map((u): V3 => [u[0] - mid[0], u[1] - mid[1], u[2] - mid[2]]);
  const r = p.map((u) => Math.hypot(...u));
  // two atoms fix a turn about the middle: the farthest one, and the one farthest from the line through it
  const a = r.indexOf(Math.max(...r));
  const off = p.map((u) => Math.hypot(...cross3(p[a], u)) / (r[a] || 1));
  const b = off.indexOf(Math.max(...off));
  // (every atom on one line: only one shape, so nothing to compare)
  if (!(off[b] > 0.2)) return 1;
  const frame = (u: V3, v: V3): [V3, V3, V3] => {
    const e1 = u.map((x) => x / Math.hypot(...u)) as V3;
    const w = v.map((x, k) => x - dot3(v, e1) * e1[k]);
    const e2 = w.map((x) => x / Math.hypot(...w)) as V3;
    return [e1, e2, cross3(e1, e2)];
  };
  const from = frame(p[a], p[b]);
  const local = p.map((u) => from.map((e) => dot3(u, e)));
  const apart = (i: number, j: number) => Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1], p[i][2] - p[j][2]);
  const ab = apart(a, b);
  // (each way counted once: atoms i and j that lie nearly in line from the middle give the same turn
  // again, a little off, which counted hexane's middle gauche form as twice as symmetric as it is)
  const ways = new Set<string>();
  for (let i = 0; i < p.length; i++) {
    if (kind[i] !== kind[a] || Math.abs(r[i] - r[a]) > tol) continue;
    for (let j = 0; j < p.length; j++) {
      if (j === i || kind[j] !== kind[b] || Math.abs(r[j] - r[b]) > tol || Math.abs(apart(i, j) - ab) > 2 * tol) continue;
      const to = frame(p[i], p[j]);
      for (const hand of [1, -1]) {
        const taken = new Set<number>();
        const fits = local.every((l, k) => {
          const x = [0, 1, 2].map((c) => l[0] * to[0][c] + l[1] * to[1][c] + hand * l[2] * to[2][c]);
          let image = -1, near = tol;
          p.forEach((q, m) => {
            if (kind[m] !== kind[k] || taken.has(m)) return;
            const d = Math.hypot(q[0] - x[0], q[1] - x[1], q[2] - x[2]);
            if (d <= near) { near = d; image = m; }
          });
          taken.add(image);
          return image >= 0;
        });
        if (fits) ways.add(`${hand} ${[...taken].join(' ')}`);
      }
    }
  }
  // (a shape always lies on itself)
  return Math.max(1, ways.size);
}

/**
 * A conformer's shape without its atom numbering or handedness: the heavy atoms' distances, grouped
 * by the pair of symmetry classes they join and sorted. Two conformers that differ only by swapping
 * equivalent atoms, or by a mirror, have the same profile.
 */
export function distanceProfile(xyz: number[], heavy: number[], classes: number[]): number[][] {
  const groups = new Map<string, number[]>();
  for (let i = 0; i < heavy.length; i++) {
    for (let j = i + 1; j < heavy.length; j++) {
      const a = heavy[i], b = heavy[j];
      const d = Math.hypot(xyz[3 * a] - xyz[3 * b], xyz[3 * a + 1] - xyz[3 * b + 1], xyz[3 * a + 2] - xyz[3 * b + 2]);
      const key = classes[i] < classes[j] ? `${classes[i]}-${classes[j]}` : `${classes[j]}-${classes[i]}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(d);
    }
  }
  return [...groups.keys()].sort().map((k) => groups.get(k)!.sort((x, y) => x - y));
}

/** Whether two profiles are the same shape: the root-mean-square difference of their distances under a fifth of `tol` Å. */
export function sameProfile(p: number[][], q: number[][], tol: number): boolean {
  if (p.length !== q.length) return false;
  let sum = 0, n = 0;
  for (let g = 0; g < p.length; g++) {
    if (p[g].length !== q[g].length) return false;
    for (let k = 0; k < p[g].length; k++) { sum += (p[g][k] - q[g][k]) ** 2; n++; }
  }
  return !n || Math.sqrt(sum / n) < tol / 5;
}

/**
 * Conformers added to a search's (rotamers about one bond it may have missed): those already
 * found (energy within 0.1 kcal/mol and heavy atoms within 0.3 Å) are left out, the rest kept
 * within `window` kcal/mol of the lowest, and the shares worked out again. One that is a found one's
 * mirror image, or that with equivalent atoms swapped, is listed too (a Newman projection shows both
 * gauche forms), and the two share the found one's count: a pair of forms is never counted twice.
 */
export function mergeConformers(atoms: { z: number; mass?: number }[], found: Conformer[], extra: { xyz: number[]; energy: number }[], window = 8, bonds?: { a: number; b: number }[]): Conformer[] {
  const heavy = atoms.map((x, i) => (x.z === 1 ? -1 : i)).filter((i) => i >= 0);
  // each found conformer keeps how many equivalent forms it was found in (its degeneracy); its share is worked out again below
  const all: Conformer[] = finiteEnergies(found.map((c) => ({ ...c, population: undefined })));
  const elements = heavy.map((i) => atoms[i].z);
  const profile = (xyz: number[]) => distanceProfile(xyz, heavy, elements);
  // each family of equivalent forms: its members listed and how many forms they stand for together
  const families = all.map((c) => ({ forms: [c], count: c.degeneracy ?? 1, profile: profile(c.xyz) }));
  const ref = all[0], unit = ref ? (ref.degeneracy ?? 1) * symmetryOrder(atoms, bonds, ref.xyz) : 1;
  for (const r of extra) {
    if (!Number.isFinite(r.energy)) continue;
    if (all.some((k) => k.energy !== null && Math.abs(k.energy - r.energy) < 0.1 && fittedRmsd(k.xyz, r.xyz, heavy) < 0.3)) continue;
    const c: Conformer = { ...r }, own = profile(r.xyz);
    all.push(c);
    const f = families.find((x) => x.forms[0].energy !== null && Math.abs(x.forms[0].energy - r.energy) < 0.1 && sameProfile(x.profile, own, DEFAULT_SEARCH.rmsd));
    if (f) f.forms.push(c); else families.push({ forms: [c], count: ref ? unit / symmetryOrder(atoms, bonds, r.xyz) : 1, profile: own });
  }
  for (const f of families) for (const c of f.forms) { const d = f.count / f.forms.length; if (d !== 1 || c.degeneracy !== undefined) c.degeneracy = d; }
  all.sort((p, q) => (p.energy ?? 0) - (q.energy ?? 0));
  const e0 = all[0]?.energy ?? 0;
  return withPopulations(all.filter((c) => (c.energy ?? 0) - e0 <= window));
}
