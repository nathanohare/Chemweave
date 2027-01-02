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

/** What the shapes shown are, when the engine didn't refine them. */
const shownFrom = (m: Model3d): string => `The shapes shown are from ${m.method ?? 'MMFF94s+'}.`;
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
  // (the model's own bonds: Kekulé orders with an aromatic flag, where neighbours() gives an aromatic bond as 1.5)
  const next: { atom: number; order: number; aromatic: boolean }[][] = m.atoms.map(() => []);
  for (const b of m.bonds) { next[b.a].push({ atom: b.b, order: b.order, aromatic: b.aromatic }); next[b.b].push({ atom: b.a, order: b.order, aromatic: b.aromatic }); }
  for (let i = 0; i < m.atoms.length; i++) {
    const a = m.atoms[i];
    if (a.radical !== 2) continue;
    if ((a.z === 8 && next[i].some((b) => m.atoms[b.atom].z === 7)) || (a.z === 7 && next[i].some((b) => m.atoms[b.atom].z === 8 && b.order === 1))) return 'nitroxide';
    // (vinyl, acyl, iminyl, and an aryl radical on its ring: an unpaired electron in a σ orbital of a multiply bonded atom)
    if ((a.z === 6 || a.z === 7) && next[i].some((b) => b.order >= 2 || b.aromatic)) return 'sigma';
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
  // (a molfile's singlet: a carbene or nitrene with its two electrons paired, which it wasn't trained on either)
  if (m.atoms.some((a) => a.radical === 1)) return 'it doesn’t handle carbenes or nitrenes';
  const kind = radicalKind(m);
  // (checked against UKS DFT: TEMPO's N–O bond came out 0.18 Å too long, the acetyl and vinyl radicals 0.2–0.3 Å off overall)
  if (kind === 'nitroxide') return 'its shapes for nitroxide radicals (TEMPO and the like) were wrong in tests';
  if (kind === 'sigma') return 'its shapes for σ radicals (vinyl, aryl, acyl: an unpaired electron on a multiply bonded atom) were wrong in tests';
  // (it sees 5 Å round each atom, so what two separate ions or molecules do to each other is badly wrong)
  if (!onePiece(m)) return 'it takes one molecule or ion at a time, not a salt or a mixture';
  if (m.atoms.length < 2 || m.atoms.length > MOST_ATOMS) return `it takes 2 to ${MOST_ATOMS} atoms, hydrogens included, and this structure has ${m.atoms.length}`;
  return null;
}

/** Charges of both signs on atoms that aren't bonded to each other (an amino acid's NH₃⁺ and CO₂⁻), not a nitro group's or an N-oxide's N⁺–O⁻. */
function zwitterion(m: Model3d): boolean {
  const paired = new Set<number>();
  for (const b of m.bonds) if (m.atoms[b.a].charge * m.atoms[b.b].charge < 0) paired.add(b.a).add(b.b);
  const apart = m.atoms.filter((a, i) => a.charge && !paired.has(i));
  return apart.some((a) => a.charge > 0) && apart.some((a) => a.charge < 0);
}

/** What to be careful about in the engine's shapes and energies for this molecule, or ''. */
export function engineCaution(m: Model3d): string {
  const out: string[] = [];
  const r = radicals(m);
  if (r.odd || r.drawn) out.push('The 3-D engine wasn’t trained on radicals: its shapes for them are approximate (within about 0.12 Å of DFT for the carbon and oxygen radicals checked), and its energies can be off.');
  if (m.atoms.some((a) => a.z === 15)) out.push('The engine is less accurate for phosphorus compounds.');
  if (chargeAndMultiplicity(m).charge || zwitterion(m)) out.push('Charged groups are treated as in a vacuum; in solution the order can differ.');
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
      if (got.energy <= e + 1e-4 * t * down + 5e-4) break;
      if (t < 0.05) break;
      t *= 0.4;
    }
    // (no step downhill found along this direction: the history is dropped and the next try is a plain small step down, not an uphill one)
    if (got.energy > e + 5e-4 && past.length) { past.length = 0; continue; }
    const s = next.map((v, i) => v - x[i]), y = got.gradient.map((v, i) => v - g[i]);
    if (dot(s, y) > 1e-10) { past.push([s, y]); if (past.length > 10) past.shift(); }
    x = next; e = got.energy; g = got.gradient;
  }
  return { xyz: x, energy: e, calls };
}

/**
 * What changed the structure in this shape, against the one it started from, or null for none: a
 * bond pulled apart (a proton part way to a neighbor included), a new bond made between atoms that
 * weren't bonded, a stereocenter inverted or a double bond turned the other way.
 */
export function brokenBy(m: Model3d, start: number[], x: number[]): string | null {
  const d = (p: number[], a: number, b: number) => Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);
  const r = (i: number) => RADII[m.atoms[i].z] ?? 1.5;
  // (to a hydrogen, 1.25 times: an N–H or O–H past about 1.28 Å is a proton on its way to another atom)
  if (!m.bonds.every((b) => d(x, b.a, b.b) < ((m.atoms[b.a].z === 1 || m.atoms[b.b].z === 1) ? 1.25 : 1.35) * (r(b.a) + r(b.b)))) return 'pulled a bond of this structure apart';
  const nb = m.atoms.map(() => new Set<number>());
  for (const b of m.bonds) { nb[b.a].add(b.b); nb[b.b].add(b.a); }
  for (let i = 0; i < m.atoms.length; i++) for (let j = i + 1; j < m.atoms.length; j++) {
    // (atoms two bonds apart can sit close; any others this close are bonded now, as no drawn bond joins them)
    if (nb[i].has(j) || [...nb[i]].some((k) => nb[k].has(j))) { if (d(x, i, j) < 0.7) return 'ran two atoms into each other'; continue; }
    if (d(x, i, j) < 1.1 * (r(i) + r(j))) return 'made a bond the structure doesn’t have';
  }
  // (the sign of the volume of an atom's first three neighbors: it changes when a four-coordinate center inverts)
  const vol = (p: number[], c: number, [a, b, e]: number[]) => {
    const u = [0, 1, 2].map((k) => p[3 * a + k] - p[3 * c + k]), v = [0, 1, 2].map((k) => p[3 * b + k] - p[3 * c + k]), w = [0, 1, 2].map((k) => p[3 * e + k] - p[3 * c + k]);
    return u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]);
  };
  for (let c = 0; c < m.atoms.length; c++) {
    if (nb[c].size !== 4) continue;
    const three = [...nb[c]].slice(0, 3);
    if (vol(start, c, three) * vol(x, c, three) < 0) return 'turned a stereocenter into its mirror image';
  }
  // (a double bond's torsion, from a neighbor on each side: the E or Z it was drawn with stays)
  const tors = (p: number[], a: number, b: number, c: number, e: number) => {
    const v = (i: number, j: number) => [0, 1, 2].map((k) => p[3 * j + k] - p[3 * i + k]);
    // duplicate-ok: axial.ts keeps its cross product private, for its own tuples
    const cross = (u: number[], w: number[]) => [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const n1 = cross(v(a, b), v(b, c)), n2 = cross(v(b, c), v(c, e));
    return n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2];
  };
  for (const b of m.bonds) {
    if (b.order !== 2 || b.aromatic) continue;
    const a = [...nb[b.a]].find((k) => k !== b.b), e = [...nb[b.b]].find((k) => k !== b.a);
    if (a === undefined || e === undefined) continue;
    if (tors(start, a, b.a, b.b, e) * tors(x, a, b.a, b.b, e) < 0) return 'changed a double bond from E to Z or back';
  }
  return null;
}

/** How many shapes are optimized at once (the client spreads them over its workers). */
const AT_ONCE = 4;

/**
 * The model with its lowest `count` conformers optimized by the engine, ranked again by its
 * energies; the rest are left out, as their MMFF energies can't be compared with the engine's.
 * A shape it can't settle is left out too; when that is all of them, the model is given back as
 * it was, with a note. When stopped, rejects with 'stopped'.
 */
export async function refineWithEngine(m: Model3d, count: number, run: EngineRunner, stopped?: () => boolean, opts: { /** Told how many of the shapes are done. */ progress?: (done: number, total: number) => void; /** Finish now with the force field's shapes (Stop pressed while the engine works). */ skipped?: () => boolean } = {}): Promise<Model3d> {
  const why = engineProblem(m);
  if (why) return { ...m, unrefined: `The 3-D engine wasn’t used: ${why}. ${shownFrom(m)}` };
  if (!m.conformers.length) return m;
  const z = m.atoms.map((a) => a.z), { charge } = chargeAndMultiplicity(m);
  const at = async (x: number[]) => {
    const r = await run({ z, charge, shapes: [x] });
    if (!Number.isFinite(r.energies[0]) || r.gradients[0]?.length !== x.length || !r.gradients[0].every(Number.isFinite)) throw new BadShape('the 3-D engine gave no energy for a shape');
    return { energy: r.energies[0], gradient: r.gradients[0] };
  };
  const n = Math.min(count, m.conformers.length);
  let done = 0;
  opts.progress?.(0, n);
  const out: Conformer[] = [];
  let next = 0, failed: unknown = null;
  const bad: BadShape[] = [];
  const worker = async (): Promise<void> => {
    while (next < n && !failed && !stopped?.() && !opts.skipped?.()) {
      const c = m.conformers[next++];
      try {
        const r = await optimize(c.xyz, at, () => !!failed || !!stopped?.() || !!opts.skipped?.());
        if (!r || failed) return;
        const broke = brokenBy(m, c.xyz, r.xyz);
        if (broke) throw new BadShape(`the 3-D engine ${broke}`);
        out.push({ ...c, ...(c.forms ? { forms: formsMoved(m, c, r.xyz) } : {}), xyz: r.xyz, energy: r.energy, population: undefined });
        opts.progress?.(++done, n);
      } catch (e) {
        if (e instanceof BadShape) bad.push(e);
        else failed = e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, n) }, worker));
  // (stopped part way: rejected as the builder rejects, so no half-refined result is kept to go back to)
  if (stopped?.()) throw new Error('stopped');
  // (Stop pressed while the engine works: the force field's shapes, said so, and not kept, so asking again refines them)
  if (opts.skipped?.()) return { ...m, unrefined: `The 3-D engine was stopped. ${shownFrom(m)}`, transient: true };
  // (the engine itself failing, such as its file not downloading, leaves the force field's shapes, and says why; not kept, so asking again tries again)
  if (failed) {
    const said = (failed instanceof Error ? failed.message : String(failed)).trim().replace(/[.!]?$/, '.');
    return { ...m, unrefined: `The 3-D engine couldn’t refine these shapes: ${said} ${shownFrom(m)} Select the structure again to try again.`, transient: true };
  }
  if (!out.length) return { ...m, unrefined: `The 3-D engine wasn’t used: ${bad[0]?.message ?? 'it gave no shapes'}. ${shownFrom(m)}` };
  const kept = (await import('../model3d-build')).distinctRefined(m, out);
  const caution = engineCaution(m);
  const left = bad.length ? `${bad.length} of the conformers couldn’t be settled by the engine and ${bad.length === 1 ? 'is' : 'are'} left out (${bad[0].message.replace(/^the 3-D engine /, '')}${bad.length > 1 ? ', for one' : ''}).` : '';
  // (the others aren't shown: their force-field energies can't be put on the engine's scale)
  const cut = m.conformers.length > n ? `The lowest ${n} of the ${m.conformers.length} conformers found (by ${m.method ?? 'MMFF94s+'}) were optimized by the engine; the others aren’t shown.` : '';
  const note = [caution, left, cut].filter(Boolean).join(' ');
  return { ...m, conformers: kept, method: ENGINE_NAME, ...(note ? { unrefined: note } : {}) };
}

/** The engine as the 3-D Model window's refiner (shape-source.ts), running through `run`. */
export function engineRefiner(run: EngineRunner): ShapeRefiner {
  let stopAt = 0, skipAt = 0, asked = 0;
  return {
    name: 'The 3-D engine',
    outside: engineProblem,
    refine: (m, progress) => { const mine = ++asked; return refineWithEngine(m, ENGINE_COUNT, run, () => stopAt >= mine, { progress, skipped: () => skipAt >= mine }); },
    stop: () => { stopAt = asked; },
    skip: () => { skipAt = asked; },
  };
}
