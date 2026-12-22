// Copy as SMILES, apart from the window: what to copy, or what to say, when the chemistry engine
// answers, refuses (a structure too deep for it rejects the call with its reason) or is asked
// again for the loose form.

import type { Doc } from '../model';

/**
 * Structures gathered so that ones with atoms in the same and/or stereo group (&1 on two
 * separate structures) are together: each set is written as one SMILES, whose &1 covers both.
 * Written one by one, each would have an &1 of its own, two mixtures rather than one.
 */
export function withSharedStereo(doc: Doc, structures: readonly Set<number>[]): Set<number>[][] {
  const sets: Set<number>[][] = [];
  const at = new Map<string, number>();
  for (const s of structures) {
    const keys = new Set<string>();
    for (const id of s) { const e = doc.atoms.get(id)?.enhStereo; if (e && e.type !== 'abs') keys.add(`${e.type}${e.group ?? 1}`); }
    const met = [...new Set([...keys].map((k) => at.get(k)).filter((i): i is number => i !== undefined))].sort((a, b) => a - b);
    const to = met[0] ?? sets.push([]) - 1;
    for (const i of met.slice(1)) { sets[to].push(...sets[i]); sets[i] = []; for (const [k, v] of at) if (v === i) at.set(k, to); }
    sets[to].push(s);
    for (const k of keys) at.set(k, to);
  }
  return sets.filter((x) => x.length);
}

/**
 * The SMILES of each structure, those sharing a stereo group as one SMILES, and how many structures
 * they hold. `exportOf` gives a structure's molfile (null for one that can't be written) and is
 * asked before anything is waited for, while `doc` still holds the drawing; `toSmiles` reads it.
 * Where a set can't be written whole, its structures are written one by one, so one bad structure
 * doesn't leave out the others; `note` then says which of the SMILES share a group ('' otherwise),
 * to go along with them: read alone, each would be a mixture of its own.
 */
export async function structuresSmiles(doc: Doc, structures: readonly Set<number>[], exportOf: (atoms: Set<number>) => string | null, toSmiles: (molblock: string) => Promise<string | null>): Promise<{ smiles: string[]; count: number; note: string }> {
  const sets = withSharedStereo(doc, structures).map((set) => ({
    whole: set.length > 1 ? exportOf(new Set(set.flatMap((s) => [...s]))) : null,
    each: set.map(exportOf),
  }));
  const read = async (molblock: string | null): Promise<string | null> => (molblock ? toSmiles(molblock).catch(() => null) : null);
  const got = await Promise.all(sets.map(async ({ whole, each }) => {
    const all = await read(whole);
    if (all) return { smiles: [all], count: each.length, split: false };
    const alone = (await Promise.all(each.map(read))).filter((s): s is string => !!s);
    return { smiles: alone, count: alone.length, split: each.length > 1 && alone.length > 1 };
  }));
  const note = got.filter((g) => g.split).map((g) => `Note: ${g.smiles.join(' and ')} share an and/or stereo group in the drawing. They could not be written as one SMILES, so read their &1 or o1 as the same group, not as separate mixtures.`).join('\n');
  return { smiles: got.flatMap((g) => g.smiles), count: got.reduce((n, g) => n + g.count, 0), note };
}

export interface CopySmilesSteps {
  /** The engine's SMILES for a molfile (`loose` keeps what can't be read strictly); null when it can't be read. */
  toSmiles(molblock: string, loose?: boolean): Promise<string | null>;
  /** The warning on one of the structure's atoms, with that atom shown, or null when there is none. */
  problem(): string[] | null;
  /** Asks whether to copy the SMILES as drawn anyway. */
  confirmLoose(problem: string): Promise<boolean>;
  /** Whether another drawing is showing now (checked after every wait). */
  left(): boolean;
  /** What to say when the structure can't be read and no atom is to blame. */
  whyNot: string;
}

/** What Copy as SMILES does next: the text to copy, a message to show, or nothing (stopped or declined). */
export type CopySmilesResult = { smiles: string } | { say: string; ms: number } | null;

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The SMILES to copy for a molfile, or the message to show. */
export async function smilesToCopy(molblock: string, steps: CopySmilesSteps): Promise<CopySmilesResult> {
  let smiles: string | null;
  try {
    smiles = await steps.toSmiles(molblock);
  } catch (e) {
    // (a structure the engine refuses: its own reason is shown, not a generic "an error occurred")
    return steps.left() ? null : { say: `Not copied: ${reason(e)}`, ms: 10000 };
  }
  if (steps.left()) return null;
  if (smiles) return { smiles };
  // most often an atom with too many bonds: say which, and offer the SMILES as drawn
  const bad = steps.problem();
  if (!bad) return { say: steps.whyNot, ms: 3500 };
  let loose: string | null;
  try {
    loose = await steps.toSmiles(molblock, true);
  } catch (e) {
    return steps.left() ? null : { say: `Not copied: ${reason(e)}`, ms: 10000 };
  }
  if (steps.left()) return null;
  if (!loose) return { say: `Not copied: ${bad.join(' ')}`, ms: 8000 };
  const go = await steps.confirmLoose(bad.join(' '));
  if (!go || steps.left()) return null;
  return { smiles: loose };
}
