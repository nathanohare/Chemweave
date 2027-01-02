// The 3-D Model window's third tier: the lowest conformers re-optimised with GFN2-xTB (the Grimme
// group's semiempirical method; xtb is free software under the LGPL 3.0). The desktop app runs an
// xtb program the person has installed (src-tauri/src/xtb.rs); nothing is sent anywhere.
// Energies come back in hartree and are kept in kcal/mol, like MMFF's, and the conformers are
// ranked again, as the order often changes.

import type { Conformer, Model3d } from './model3d-build';
import { elementNumber } from './elements';
import { formsMoved, withPopulations } from './conformer-rank';
import { chargeAndMultiplicity, lowestMultiplicity, xyzFile } from './qm-input';

/**
 * kcal/mol per hartree: CODATA 2018's 2625.4996394799 kJ/mol over the thermochemical calorie (4.184 J),
 * as the energy diagram's hartree factors (HARTREE in chem/qm-output.ts, where the values are cited).
 */
export const KCAL_PER_HARTREE = 627.509474;

/** ALPB solvents xtb knows, as it spells them. */
export const XTB_SOLVENTS = ['acetone', 'acetonitrile', 'aniline', 'benzaldehyde', 'benzene', 'ch2cl2', 'chcl3', 'cs2', 'dioxane', 'dmf', 'dmso', 'ether', 'ethylacetate', 'furane', 'hexandecane', 'hexane', 'methanol', 'nitromethane', 'octanol', 'woctanol', 'phenol', 'toluene', 'thf', 'water'];

export interface XtbOptions {
  /** The xtb program ("xtb" to find it on PATH). */
  exe: string;
  /** ALPB solvent, or "" for the gas phase. */
  solvent: string;
  /** Optimise each conformer (otherwise single-point energies on the MMFF geometries). */
  opt: boolean;
  /** How many of the lowest conformers to refine. */
  count: number;
  /** Spin multiplicity (2S+1) to run at; left out, the lowest for the electron count (1 or 2). */
  multiplicity?: number;
}

export const DEFAULT_XTB: XtbOptions = { exe: 'xtb', solvent: '', opt: true, count: 5 };

/**
 * The multiplicity typed in xTB Refine's box, or why it can't be run: a whole number, 1 or more, odd
 * for an even number of electrons and even for an odd number, with no more unpaired electrons than
 * the molecule has. Left empty, the model's own (chargeAndMultiplicity).
 */
export function xtbMultiplicity(m: Model3d, typed: string): { multiplicity: number } | { error: string } {
  const { charge, multiplicity: now } = chargeAndMultiplicity(m);
  const lowest = lowestMultiplicity(m);
  const t = typed.trim();
  if (!t) return { multiplicity: now };
  const v = Number(t);
  if (!Number.isInteger(v) || v < 1) return { error: 'The multiplicity is a whole number, 1 or more: 1 for a closed shell, 2 for a radical, 3 for a triplet.' };
  const electrons = m.atoms.reduce((s, a) => s + a.z, 0) - charge;
  if ((v - lowest) % 2) return { error: `This molecule has ${electrons % 2 ? 'an odd' : 'an even'} number of electrons, so its multiplicity is ${electrons % 2 ? 'even (2, 4 …)' : 'odd (1, 3, 5 …)'}.` };
  if (v - 1 > electrons) return { error: `This molecule has only ${electrons} electron${electrons === 1 ? '' : 's'}, too few for a multiplicity of ${v}.` };
  return { multiplicity: v };
}

/** What runs xtb on one conformer (the desktop app's xtb_run). */
export type XtbRunner = (job: { exe: string; xyz: string; charge: number; uhf: number; solvent: string | null; opt: boolean }) => Promise<{ xyz: string; energy: number }>;

/** Whether an XYZ line's first word, a symbol in any case or an atomic number, is this element. */
const sameElement = (word: string, z: number): boolean => (/^\d+$/.test(word) ? Number(word) === z : elementNumber(word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()) === z);

/** Positions (OpenChemLib's frame: y and z turned) from an XYZ file xtb wrote, or null if its atoms don't match. */
export function readXyz(text: string, m: Model3d): number[] | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const n = parseInt(lines[0], 10);
  if (n !== m.atoms.length) return null;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const w = (lines[2 + i] ?? '').trim().split(/\s+/);
    if (w.length < 4 || !sameElement(w[0], m.atoms[i].z)) return null;
    const [x, y, z] = [parseFloat(w[1]), parseFloat(w[2]), parseFloat(w[3])];
    if (![x, y, z].every(Number.isFinite)) return null;
    out.push(x, -y, -z);
  }
  return out;
}

/**
 * The model with its lowest `opts.count` conformers refined by xtb (one after another, `progress`
 * told after each), ranked again by their xTB energies; the rest are left out, as their MMFF
 * energies can't be compared with xTB's. Throws xtb's own message when a run fails; when stopped,
 * gives the conformers refined so far (the model itself if none were).
 */
export async function refineWithXtb(m: Model3d, opts: XtbOptions, run: XtbRunner, progress?: (done: number, total: number) => void, stopped?: () => boolean): Promise<Model3d> {
  const { charge, multiplicity: own } = chargeAndMultiplicity(m);
  const lowest = lowestMultiplicity(m);
  // (a multiplicity chosen, such as 3 for a triplet carbene or O2, over the model's own: the one it
  // was refined at before, else the lowest)
  // (checked as the typed one is, xtbMultiplicity: one of the wrong parity for the electron count, or
  // with more unpaired electrons than there are, is never sent to xtb as its --uhf)
  const asked = opts.multiplicity !== undefined ? xtbMultiplicity(m, String(opts.multiplicity)) : null;
  if (asked && 'error' in asked) throw new Error(asked.error);
  const multiplicity = asked ? asked.multiplicity : own;
  const n = Math.max(1, Math.min(opts.count, m.conformers.length));
  const out: Conformer[] = [];
  for (let k = 0; k < n; k++) {
    if (stopped?.()) break;
    let r: Awaited<ReturnType<XtbRunner>>;
    try {
      r = await run({ exe: opts.exe, xyz: xyzFile(m, k, `conformer ${k + 1}`), charge, uhf: multiplicity - 1, solvent: opts.solvent || null, opt: opts.opt });
    } catch (e) {
      // Stop ends the xtb running ("stopped"): when the caller asked for the stop, the conformers refined so far are kept
      // (another caller's run that is ended by something else still fails, so its half-done model isn't taken for a result)
      if (stopped?.()) break;
      throw e;
    }
    // (a number xtb printed that is not one, or none at all, is not an energy to rank by)
    if (typeof r.energy !== 'number' || !Number.isFinite(r.energy)) throw new Error('xtb finished without an energy.');
    const xyz = opts.opt ? readXyz(r.xyz, m) : m.conformers[k].xyz;
    if (!xyz) throw new Error('xtb gave back a geometry with different atoms.');
    // the conformer keeps how many equivalent forms it was found in (its degeneracy) for its share
    // (and those forms, moved as its own shape was)
    const forms = opts.opt && m.conformers[k].forms ? { forms: formsMoved(m, m.conformers[k], xyz) } : {};
    out.push({ ...m.conformers[k], ...forms, xyz, energy: r.energy * KCAL_PER_HARTREE, population: undefined });
    progress?.(k + 1, n);
  }
  if (!out.length) return m;
  out.sort((p, q) => p.energy! - q.energy!);
  // conformers that xtb optimized to the same shape (within 0.1 kcal/mol: the same shape within the
  // search's RMSD after fitting, its mirror image, or with equivalent atoms swapped, the search's own
  // test) are one conformer, listed once with its lowest energy and its degeneracy kept, so its
  // population isn't counted twice
  // (the model builder is loaded only when needed: importing it here pulls the 3-D engine into the
  // main bundle, where the build's import analysis cannot read it)
  const kept = opts.opt ? (await import('./model3d-build')).distinctRefined(m, out) : out;
  // (a multiplicity other than the lowest is named, so a triplet's energies are not taken for the singlet's)
  const spin = multiplicity !== lowest ? `, multiplicity ${multiplicity}` : '';
  // (the model keeps the multiplicity, so the QM input and a later refine on it use it too)
  // (and the 3-D engine's note, which was about the shapes xTB started from, not its own)
  const { multiplicity: _old, unrefined: _note, transient: _t, ...rest } = m;
  return { ...rest, ...(multiplicity !== lowest ? { multiplicity } : {}), conformers: opts.opt ? kept : withPopulations(kept), method: `GFN2-xTB${opts.solvent ? ` (ALPB ${opts.solvent})` : ''}${opts.opt ? '' : ' single points'}${spin}` };
}

/**
 * The xTB single-point energy (kcal/mol) of each shape of a scan, one run after another, `progress`
 * told after each. Once `stopped()` says so (the window was cancelled) no further run is started
 * and no later answer is waited for: it throws 'stopped'.
 */
export async function xtbScanEnergies(
  shapes: Model3d, labels: string[], opts: Pick<XtbOptions, 'exe' | 'solvent'>, run: XtbRunner,
  stopped: () => boolean, progress?: (done: number, total: number) => void,
): Promise<number[]> {
  // (at the model's multiplicity: the one it was refined at, else the lowest)
  const { charge, multiplicity } = chargeAndMultiplicity(shapes);
  const out: number[] = [];
  for (let k = 0; k < labels.length; k++) {
    if (stopped()) throw new Error('stopped');
    const got = await run({ exe: opts.exe, xyz: xyzFile(shapes, k, labels[k]), charge, uhf: multiplicity - 1, solvent: opts.solvent || null, opt: false });
    if (stopped()) throw new Error('stopped');
    out.push(got.energy * KCAL_PER_HARTREE);
    progress?.(k + 1, labels.length);
  }
  return out;
}
