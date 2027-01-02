// The built-in 3-D engine as a refiner of the force field's shapes (shape-source.ts, refinedBy): a
// small neural network that gives a shape's energy and the pull on each atom, close to a DFT
// calculation's (ωB97M-D3BJ/def2-TZVPPD, the level of the public SPICE data it was trained on), in
// a background worker. Each of the lowest conformers is moved downhill on it and the conformers
// are ranked again by its energies. Energies are kcal/mol from a reference of its own, so only
// differences between one molecule's shapes mean anything. Gas phase, one molecule at a time.

import type { Conformer, Model3d } from '../model3d-build';
import type { ShapeRefiner } from '../shape-source';
import { formsMoved } from '../conformer-rank';
import { neighbours } from '../newman';
import { chargeAndMultiplicity } from '../qm-input';
import type { EngineRunner } from './engine-client';

/** The name results give for the engine's energies. */
export const ENGINE_NAME = '3-D engine';

const KEPT = 'The shapes shown are from MMFF94s+.';
/** How many of the lowest conformers are optimized. */
export const ENGINE_COUNT = 10;
/** The most atoms it takes, hydrogens included: past this an optimization takes over a minute. */
const MOST_ATOMS = 150;

/** Covalent radii (Å; Cordero et al., Dalton Trans. 2008, 2832) of the elements it is used for. */
const RADII: Readonly<Record<number, number>> = { 1: 0.31, 5: 0.84, 6: 0.76, 7: 0.71, 8: 0.66, 9: 0.57, 14: 1.11, 15: 1.07, 16: 1.05, 17: 1.02, 35: 1.2, 53: 1.39 };

/** Whether bonds join all of the model's atoms. */
function onePiece(m: Model3d): boolean {
  const nb = neighbours(m), seen = new Set([0]), left = [0];
  while (left.length) for (const { atom } of nb[left.pop()!] ?? []) if (!seen.has(atom)) { seen.add(atom); left.push(atom); }
  return seen.size === m.atoms.length;
}

/** The atoms drawn as radicals (a molfile's doublet or triplet), and whether the electron count is odd. */
function radicals(m: Model3d): { drawn: number; triplet: boolean; odd: boolean } {
  const { multiplicity } = chargeAndMultiplicity(m);
  return { drawn: m.atoms.filter((a) => a.radical === 2 || a.radical === 3).length, triplet: m.atoms.some((a) => a.radical === 3) || multiplicity > 2, odd: multiplicity === 2 };
}

/** The kind of radical drawn whose shape the engine gets wrong: a nitroxide (an unpaired electron on an N–O), a σ radical (on a C or N with a double or triple bond), or null for any other. */
export function radicalKind(m: Model3d): 'nitroxide' | 'sigma' | null {
  const nb = neighbours(m);
  for (let i = 0; i < m.atoms.length; i++) {
    const a = m.atoms[i];
    if (a.radical !== 2) continue;
    const next = nb[i] ?? [];
    if ((a.z === 8 && next.some((b) => m.atoms[b.atom].z === 7)) || (a.z === 7 && next.some((b) => m.atoms[b.atom].z === 8 && b.order === 1))) return 'nitroxide';
    if ((a.z === 6 || a.z === 7) && next.some((b) => b.order >= 2)) return 'sigma';
  }
  return null;
}

/** Why the engine can't refine this molecule's shapes, in a few words, or null when it can. */
export function engineProblem(m: Model3d): string | null {
  const other = m.atoms.find((a) => !(a.z in RADII));
  if (other) return 'it takes H, B, C, N, O, F, Si, P, S, Cl, Br and I only';
  const { charge } = chargeAndMultiplicity(m);
  if (Math.abs(charge) > 1) return 'it takes a total charge of −1, 0 or +1 only';
  const r = radicals(m);
  // (one unpaired electron is fine; two radical centers or a triplet are beyond what it was trained on)
  if (r.triplet || r.drawn > 1) return 'it doesn’t handle diradicals or triplets';
  const kind = radicalKind(m);
  // (checked against UKS DFT: TEMPO's N–O bond came out 0.18 Å too long, the acetyl and vinyl radicals 0.2–0.3 Å off overall)
  if (kind === 'nitroxide') return 'its shapes for nitroxide radicals (TEMPO and the like) were wrong in tests';
  if (kind === 'sigma') return 'its shapes for σ radicals (vinyl, aryl, acyl: an unpaired electron on a multiply bonded atom) were wrong in tests';
  // (it sees 5 Å round each atom, so what two separate ions or molecules do to each other is badly wrong)
  if (!onePiece(m)) return 'it takes one molecule or ion at a time, not a salt or a mixture';
  if (m.atoms.length < 2 || m.atoms.length > MOST_ATOMS) return `it takes 2 to ${MOST_ATOMS} atoms, hydrogens included, and this structure has ${m.atoms.length}`;
  return null;
}

/** What to be careful about in the engine's shapes and energies for this molecule, or ''. */
export function engineCaution(m: Model3d): string {
  const out: string[] = [];
  const r = radicals(m);
  if (r.odd || r.drawn) out.push('The 3-D engine wasn’t trained on radicals: its shapes for them are approximate (within about 0.1 Å of DFT for the carbon and oxygen radicals checked), and its energies can be off.');
  if (m.atoms.some((a) => a.z === 15)) out.push('The engine is less accurate for phosphorus compounds.');
  if (chargeAndMultiplicity(m).charge || (m.atoms.some((a) => a.charge > 0) && m.atoms.some((a) => a.charge < 0))) out.push('Charged groups are treated as in a vacuum; in solution the order can differ.');
  return out.join(' ');
}

// ------------------------------------------------------------------ optimizing a shape

/** A shape the engine couldn't settle, or pulled a bond of: left out, where a failure of the engine itself ends the refinement. */
class BadShape extends Error {}

const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const largest = (a: ArrayLike<number>): number => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); return m; };

/** Pull left on any atom at which a shape counts as optimized (kcal/mol/Å), the most energies asked for, and the longest step (Å). */
const DONE = 0.5, MOST_CALLS = 300, STEP = 0.2;

/** A shape moved downhill to its minimum (L-BFGS), or null when stopped. */
export async function optimize(start: number[], at: (x: number[]) => Promise<{ energy: number; gradient: number[] }>, stopped?: () => boolean): Promise<{ xyz: number[]; energy: number; calls: number } | null> {
  let x = start, { energy: e, gradient: g } = await at(x), calls = 1;
  const past: [number[], number[]][] = [];
  // bounded: each time round asks for at least one energy, and MOST_CALLS ends it
  while (largest(g) > DONE) {
    if (stopped?.()) return null;
    if (calls >= MOST_CALLS) throw new BadShape('the 3-D engine couldn’t settle this structure’s shapes');
    const q = Float64Array.from(g);
    const was: [number, number][] = [];
    for (let k = past.length - 1; k >= 0; k--) {
      const [s, y] = past[k], r = 1 / dot(s, y), c = r * dot(s, q);
      was[k] = [c, r];
      for (let i = 0; i < q.length; i++) q[i] -= c * y[i];
    }
    // (the first step, with no history, as a small steepest-descent step; later ones scaled as L-BFGS does)
    const last = past[past.length - 1];
    const gamma = last ? dot(last[0], last[1]) / dot(last[1], last[1]) : 0.002;
    for (let i = 0; i < q.length; i++) q[i] *= gamma;
    past.forEach(([s, y], k) => { const [c, r] = was[k], w = c - r * dot(y, q); for (let i = 0; i < q.length; i++) q[i] += s[i] * w; });
    const scale = -Math.min(1, STEP / (largest(q) || 1)), down = scale * dot(g, q);
    let t = 1, next: number[], got: { energy: number; gradient: number[] };
    // bounded: t falls by 0.4 each time, from 1 to under 0.05
    for (;;) {
      next = x.map((v, i) => v + t * scale * q[i]);
      got = await at(next);
      calls++;
      if (got.energy <= e + 1e-4 * t * down + 5e-4 || t < 0.05) break;
      t *= 0.4;
    }
    const s = next.map((v, i) => v - x[i]), y = got.gradient.map((v, i) => v - g[i]);
    if (dot(s, y) > 1e-10) { past.push([s, y]); if (past.length > 10) past.shift(); }
    x = next; e = got.energy; g = got.gradient;
  }
  return { xyz: x, energy: e, calls };
}

/** Whether every bond of the model is still one in this shape, and no two atoms have run into each other. */
function whole(m: Model3d, x: number[]): boolean {
  const d = (a: number, b: number) => Math.hypot(x[3 * a] - x[3 * b], x[3 * a + 1] - x[3 * b + 1], x[3 * a + 2] - x[3 * b + 2]);
  if (!m.bonds.every((b) => d(b.a, b.b) < 1.35 * ((RADII[m.atoms[b.a].z] ?? 1.5) + (RADII[m.atoms[b.b].z] ?? 1.5)))) return false;
  for (let i = 0; i < m.atoms.length; i++) for (let j = i + 1; j < m.atoms.length; j++) if (d(i, j) < 0.7) return false;
  return true;
}

/** How many shapes are optimized at once (the client spreads them over its workers). */
const AT_ONCE = 4;

/**
 * The model with its lowest `count` conformers optimized by the engine, ranked again by its
 * energies; the rest are left out, as their MMFF energies can't be compared with the engine's.
 * A shape it can't settle is left out too; when that is all of them, the model is given back as
 * it was, with a note. When stopped, rejects with 'stopped'.
 */
export async function refineWithEngine(m: Model3d, count: number, run: EngineRunner, stopped?: () => boolean): Promise<Model3d> {
  const why = engineProblem(m);
  if (why) return { ...m, unrefined: `The 3-D engine wasn’t used: ${why}. ${KEPT}` };
  const z = m.atoms.map((a) => a.z), { charge } = chargeAndMultiplicity(m);
  const at = async (x: number[]) => {
    const r = await run({ z, charge, shapes: [x] });
    if (!Number.isFinite(r.energies[0]) || r.gradients[0]?.length !== x.length || !r.gradients[0].every(Number.isFinite)) throw new BadShape('the 3-D engine gave no energy for a shape');
    return { energy: r.energies[0], gradient: r.gradients[0] };
  };
  const n = Math.max(1, Math.min(count, m.conformers.length));
  const out: Conformer[] = [];
  let next = 0, failed: unknown = null;
  const bad: BadShape[] = [];
  const worker = async (): Promise<void> => {
    while (next < n && !failed && !stopped?.()) {
      const c = m.conformers[next++];
      try {
        const r = await optimize(c.xyz, at, () => !!failed || !!stopped?.());
        if (!r || failed) return;
        if (!whole(m, r.xyz)) throw new BadShape('the 3-D engine pulled a bond of this structure apart');
        out.push({ ...c, ...(c.forms ? { forms: formsMoved(m, c, r.xyz) } : {}), xyz: r.xyz, energy: r.energy, population: undefined });
      } catch (e) {
        if (e instanceof BadShape) bad.push(e);
        else failed = e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, n) }, worker));
  // (stopped part way: rejected as the builder rejects, so no half-refined result is kept to go back to)
  if (stopped?.()) throw new Error('stopped');
  // (the engine itself failing, such as its file not downloading, leaves the force field's shapes, and says why)
  if (failed) return { ...m, unrefined: `The 3-D engine stopped: ${failed instanceof Error ? failed.message : String(failed)} ${KEPT}` };
  if (!out.length) return { ...m, unrefined: `The 3-D engine wasn’t used: ${bad[0]?.message ?? 'it gave no shapes'}. ${KEPT}` };
  const kept = (await import('../model3d-build')).distinctRefined(m, out);
  const caution = engineCaution(m);
  const left = bad.length ? `${bad.length} of the conformers couldn’t be settled by the engine and ${bad.length === 1 ? 'is' : 'are'} left out.` : '';
  const note = [caution, left].filter(Boolean).join(' ');
  return { ...m, conformers: kept, method: ENGINE_NAME, ...(note ? { unrefined: note } : {}) };
}

/** The engine as the 3-D Model window's refiner (shape-source.ts), running through `run`. */
export function engineRefiner(run: EngineRunner): ShapeRefiner {
  let stopAt = 0, asked = 0;
  return {
    name: 'The 3-D engine',
    outside: engineProblem,
    refine: (m) => { const mine = ++asked; return refineWithEngine(m, ENGINE_COUNT, run, () => stopAt >= mine); },
    stop: () => { stopAt = asked; },
  };
}
