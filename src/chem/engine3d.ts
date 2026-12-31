// The built-in 3-D engine: a small neural network that gives a shape's energy and the pull on each
// atom, close to a DFT calculation's (wB97M-D3BJ/def2-TZVPPD, the level of the public SPICE data it
// was trained on) in milliseconds. The desktop app runs it (src-tauri/src/engine3d.rs); the
// optimization of a shape is here. Energies are kcal/mol from a reference of its own, so only the
// differences between one molecule's shapes mean anything. Gas phase, one molecule at a time.

import type { Conformer, Model3d } from './model3d-build';
import { ENGINE_NAME } from './energy-method';
import { formsMoved } from './conformer-rank';
import { neighbours } from './newman';
import { chargeAndMultiplicity } from './qm-input';

/** Energies (kcal/mol) and gradients (kcal/mol/Å) of one molecule's shapes (the desktop app's engine3d_run). */
export type EngineRunner = (job: { z: number[]; charge: number; shapes: number[][] }) => Promise<{ energies: number[]; gradients: number[][] }>;

const OTHER = 'xTB or MMFF94s+ may still work.';
/** How many of the lowest conformers are optimized, to begin with. */
export const ENGINE_COUNT = 10;
/** The most atoms it takes, hydrogens included (MOST_ATOMS in src-tauri/src/engine3d.rs). */
const MOST_ATOMS = 150;

/** Covalent radii (Å; Cordero et al., Dalton Trans. 2008, 2832) of the elements it is used for. */
const RADII: Readonly<Record<number, number>> = { 1: 0.31, 5: 0.84, 6: 0.76, 7: 0.71, 8: 0.66, 9: 0.57, 14: 1.11, 15: 1.07, 16: 1.05, 17: 1.02, 35: 1.2, 53: 1.39 };

/** Whether bonds join all of the model's atoms, a lone H⁺ or H₂ beside it included. */
function onePiece(m: Model3d): boolean {
  const nb = neighbours(m), seen = new Set([0]), left = [0];
  while (left.length) for (const { atom } of nb[left.pop()!] ?? []) if (!seen.has(atom)) { seen.add(atom); left.push(atom); }
  return seen.size === m.atoms.length;
}

/** A shape the engine couldn't settle, or pulled a bond of: left out, where a failure of the engine itself ends the refinement. */
class BadShape extends Error {}

/** Why the engine can't give this molecule's energies, or null when it can. */
export function engineProblem(m: Model3d): string | null {
  if (m.atoms.some((a) => !(a.z in RADII))) return `The 3-D engine takes H, B, C, N, O, F, Si, P, S, Cl, Br and I only. ${OTHER}`;
  const { charge, multiplicity } = chargeAndMultiplicity(m);
  // (two radical centers can pair up to a singlet by count, but are no closed shell: 2 is a doublet, 3 a triplet)
  if (multiplicity !== 1 || m.atoms.some((a) => a.radical === 2 || a.radical === 3)) return `The 3-D engine wasn’t trained on radicals or triplets. ${OTHER}`;
  if (Math.abs(charge) > 1) return `The 3-D engine takes a total charge of −1, 0 or +1. ${OTHER}`;
  // (it sees 5 Å around each atom, so what two separate ions do to each other is badly wrong)
  if (!onePiece(m)) return `The 3-D engine takes one molecule or ion at a time, not a salt or a mixture. ${OTHER}`;
  if (m.atoms.length < 2 || m.atoms.length > MOST_ATOMS) return `The 3-D engine takes 2 to ${MOST_ATOMS} atoms, hydrogens included. This structure has ${m.atoms.length}. ${OTHER}`;
  return null;
}

/** What to be careful about in this molecule's engine energies, or ''. */
export function engineCaution(m: Model3d): string {
  const out: string[] = [];
  if (m.atoms.some((a) => a.z === 15)) out.push('The engine is less accurate for phosphorus compounds.');
  if (chargeAndMultiplicity(m).charge || m.atoms.some((a) => a.charge > 0) && m.atoms.some((a) => a.charge < 0)) out.push('Charged groups are treated as in a vacuum. In solution the order can differ.');
  return out.join(' ');
}

// ------------------------------------------------------------------ optimizing a shape

const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const largest = (a: ArrayLike<number>): number => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); return m; };

/**
 * A rough guess at how stiff the shape is, as a solver: bonds stiff, angles less so and the rest
 * soft. Steps taken through it need about a third as many energies as plain ones.
 */
function stiffness(m: Model3d, x: ArrayLike<number>): (g: ArrayLike<number>) => Float64Array {
  const n = m.atoms.length, size = 3 * n;
  const A = Array.from({ length: size }, (_, i) => { const r = new Float64Array(size); r[i] = 20; return r; });
  const near: number[][] = m.atoms.map(() => []);
  for (const b of m.bonds) { near[b.a].push(b.b); near[b.b].push(b.a); }
  const pairs = new Map<number, number>();
  const key = (i: number, j: number) => Math.min(i, j) * n + Math.max(i, j);
  near.forEach((js, i) => js.forEach((j) => pairs.set(key(i, j), 600)));
  for (const js of near) for (const j of js) for (const k of js) if (j < k && !pairs.has(key(j, k))) pairs.set(key(j, k), 120);
  for (const [at, k] of pairs) {
    const i = Math.floor(at / n), j = at % n;
    const u = [0, 1, 2].map((t) => x[3 * j + t] - x[3 * i + t]), d = Math.hypot(...u) || 1;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const v = (k * u[a] * u[b]) / (d * d);
      A[3 * i + a][3 * i + b] += v; A[3 * j + a][3 * j + b] += v;
      A[3 * i + a][3 * j + b] -= v; A[3 * j + a][3 * i + b] -= v;
    }
  }
  // (Cholesky, in place)
  for (let i = 0; i < size; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j];
    for (let k = 0; k < j; k++) s -= A[i][k] * A[j][k];
    A[i][j] = i === j ? Math.sqrt(s) : s / A[j][j];
  }
  return (g) => {
    const y = new Float64Array(size);
    for (let i = 0; i < size; i++) { let s = g[i]; for (let k = 0; k < i; k++) s -= A[i][k] * y[k]; y[i] = s / A[i][i]; }
    for (let i = size - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < size; k++) s -= A[k][i] * y[k]; y[i] = s / A[i][i]; }
    return y;
  };
}

/** Pull left on any atom at which a shape counts as optimized (kcal/mol/Å), the most energies asked for, and the longest step (Å). */
const DONE = 0.5, MOST_CALLS = 200, STEP = 0.2;

/** A shape moved downhill to its minimum (L-BFGS), or null when stopped. */
export async function optimize(m: Model3d, start: number[], at: (x: number[]) => Promise<{ energy: number; gradient: number[] }>, stopped?: () => boolean): Promise<{ xyz: number[]; energy: number; calls: number } | null> {
  const solve = stiffness(m, start);
  let x = start, { energy: e, gradient: g } = await at(x), calls = 1;
  const past: [number[], number[]][] = [];
  while (largest(g) > DONE) {
    if (stopped?.()) return null;
    if (calls >= MOST_CALLS) throw new BadShape(`The 3-D engine couldn’t settle this structure’s shapes. ${OTHER}`);
    let q: ArrayLike<number> = Float64Array.from(g);
    const was: [number, number][] = [];
    for (let k = past.length - 1; k >= 0; k--) {
      const [s, y] = past[k], r = 1 / dot(s, y), c = r * dot(s, q);
      was[k] = [c, r];
      for (let i = 0; i < q.length; i++) (q as Float64Array)[i] -= c * y[i];
    }
    q = solve(q);
    past.forEach(([s, y], k) => { const [c, r] = was[k], w = c - r * dot(y, q); for (let i = 0; i < q.length; i++) (q as Float64Array)[i] += s[i] * w; });
    const scale = -Math.min(1, STEP / largest(q)), down = scale * dot(g, q);
    let t = 1, next: number[], got: { energy: number; gradient: number[] };
    // bounded: t falls by 0.4 each time, from 1 to under 0.05
    for (;;) {
      next = x.map((v, i) => v + t * scale * q[i]);
      got = await at(next);
      calls++;
      // (its energies are single precision: a rise smaller than they can show is none)
      if (got.energy <= e + 1e-4 * t * down + 5e-4 || t < 0.05) break;
      t *= 0.4;
    }
    const s = next.map((v, i) => v - x[i]), y = got.gradient.map((v, i) => v - g[i]);
    if (dot(s, y) > 1e-10) { past.push([s, y]); if (past.length > 12) past.shift(); }
    x = next; e = got.energy; g = got.gradient;
  }
  return { xyz: x, energy: e, calls };
}

/** Whether every bond of the model is still one in this shape. */
const whole = (m: Model3d, x: number[]): boolean => m.bonds.every((b) => {
  const d = Math.hypot(x[3 * b.a] - x[3 * b.b], x[3 * b.a + 1] - x[3 * b.b + 1], x[3 * b.a + 2] - x[3 * b.b + 2]);
  return d < 1.35 * ((RADII[m.atoms[b.a].z] ?? 1.5) + (RADII[m.atoms[b.b].z] ?? 1.5));
});

/** How many shapes are optimized at once: the app runs as many side by side as it has cores for. */
const AT_ONCE = 8;

/**
 * The model with its lowest `count` conformers optimized by the engine, ranked again by its
 * energies; the rest are left out, as their MMFF energies can't be compared with the engine's.
 * A shape it can't settle is left out too, and counted for `leftOut`; when that is all of them, it throws.
 * When stopped, gives the conformers finished so far (the model itself if none were).
 */
export async function refineWithEngine(m: Model3d, count: number, run: EngineRunner, progress?: (done: number, total: number) => void, stopped?: () => boolean, leftOut?: (count: number) => void): Promise<Model3d> {
  const why = engineProblem(m);
  if (why) throw new Error(why);
  const z = m.atoms.map((a) => a.z), { charge } = chargeAndMultiplicity(m);
  const at = async (x: number[]) => {
    const r = await run({ z, charge, shapes: [x] });
    if (!Number.isFinite(r.energies[0]) || r.gradients[0]?.length !== x.length) throw new Error('The 3-D engine gave no energy.');
    return { energy: r.energies[0], gradient: r.gradients[0] };
  };
  const n = Math.max(1, Math.min(count, m.conformers.length));
  const out: Conformer[] = [];
  let next = 0, failed = false;
  const bad: BadShape[] = [];
  const worker = async (): Promise<void> => {
    while (next < n && !failed && !stopped?.()) {
      const c = m.conformers[next++];
      try {
        const r = await optimize(m, c.xyz, at, () => failed || !!stopped?.());
        if (!r || failed) return;
        if (!whole(m, r.xyz)) throw new BadShape(`The 3-D engine pulled a bond of this structure apart, so its energies can’t be used here. ${OTHER}`);
        out.push({ ...c, ...(c.forms ? { forms: formsMoved(m, c, r.xyz) } : {}), xyz: r.xyz, energy: r.energy, population: undefined });
      } catch (e) {
        if (!(e instanceof BadShape)) { failed = true; throw e; }
        bad.push(e);
      }
      progress?.(out.length + bad.length, n);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, n) }, worker));
  if (!out.length) { if (bad.length && !stopped?.()) throw bad[0]; return m; }
  if (bad.length) leftOut?.(bad.length);
  // (loaded only when needed, as in xtb.ts: it brings the 3-D builder with it)
  const kept = (await import('./model3d-build')).distinctRefined(m, out);
  return { ...m, conformers: kept, method: ENGINE_NAME };
}

/** The engine's energy (kcal/mol) of each shape of a scan, as it is. Throws 'stopped' once `stopped()` says so. */
export async function engineScanEnergies(shapes: Model3d, run: EngineRunner, stopped: () => boolean): Promise<number[]> {
  const why = engineProblem(shapes);
  if (why) throw new Error(why);
  const r = await run({ z: shapes.atoms.map((a) => a.z), charge: chargeAndMultiplicity(shapes).charge, shapes: shapes.conformers.map((c) => c.xyz) });
  if (stopped()) throw new Error('stopped');
  if (r.energies.length !== shapes.conformers.length || !r.energies.every(Number.isFinite)) throw new Error('The 3-D engine gave no energy.');
  return r.energies;
}
