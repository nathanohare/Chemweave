// Chemistry > Compound Library > Check Library: what the check (check.ts) lists, and its repairs. Apart from the
// check, which reads every kind of file, so the library's window doesn't load all of that with it.

import { formulaCharacters } from '../chem/formula';
import type { StructureIn } from '../ui/compound-library';
import type { LibCompound, LibraryData } from './library';

/** An entry that may be saved as another compound, and what it is as drawn. */
export interface LibraryProblem {
  id: string;
  /** What was lost: racemic or relative stereo, or a numbered repeat group's count. */
  kind: 'stereo' | 'repeat';
  /** The structure as this version saves it. */
  now: StructureIn;
  /** The file it is drawn in, when the entry's own drawing doesn't show it. */
  file?: string;
  /** Why it may be right as it is (nothing: it is the structure in the file, or its own drawing says so). */
  doubt?: string;
}

export interface LibraryCheck {
  problems: LibraryProblem[];
  /** Files the entries appear in that couldn't be read. */
  unread: string[];
  /** Entries that may be any of several structures in a file. */
  unsure: { id: string; file: string }[];
  /** Entries whose own structure can't be read. */
  damaged: string[];
  /** Entries the chemistry engine gave no answer for (it stopped, or ran out of time), so they aren't checked, or not whole; left out when there are none. */
  unanswered?: string[];
}

/** An entry a repair changed, to take it back: as it was, and as the repair left it. */
export interface Repaired { was: LibCompound; now: LibCompound }

/**
 * The library with the entries `chosen` of those listed saved as they were drawn. Nothing is deleted: one that is
 * then the same compound as another entry stays beside it, as a copy of the library on another computer may hold
 * changes to either. An entry changed since the check is left alone.
 */
export function repairCompounds(lib: LibraryData, listed: readonly LibraryProblem[], chosen: ReadonlySet<string>, checked: ReadonlyMap<string, LibCompound>, now = Date.now()): { lib: LibraryData; done: Repaired[] } {
  const by = new Map(listed.filter((p) => chosen.has(p.id)).map((p) => [p.id, p])), done: Repaired[] = [];
  const compounds = lib.compounds.map((c) => {
    const p = by.get(c.id), seen = checked.get(c.id);
    if (!p || !seen || c.modified !== seen.modified || c.smiles !== seen.smiles || c.molfile !== seen.molfile) return c;
    const { drawing: _old, unit: _unit, parts: _parts, ...rest } = c;
    // (later than what it replaces, by whichever computer's clock, so the repair stays when copies are merged)
    const next: LibCompound = { ...rest, smiles: p.now.smiles, molfile: p.now.molfile, formula: p.now.formula, mw: p.now.mw, ...(p.now.unit ? { unit: p.now.unit, parts: p.now.parts } : {}), ...(p.now.drawing ? { drawing: p.now.drawing } : {}), modified: Math.max(now, c.modified + 1) };
    done.push({ was: c, now: next });
    return next;
  });
  return { lib: done.length ? { ...lib, compounds } : lib, done };
}

/**
 * The repairs made so far with `done` after them, one for each entry: one repaired twice goes back to what it was
 * first, or, where it was changed by hand between the two, to what that made of it.
 */
export function withRepairs(before: readonly Repaired[], done: readonly Repaired[]): Repaired[] {
  const all = new Map(before.map((x) => [x.was.id, x]));
  for (const x of done) {
    const had = all.get(x.was.id);
    all.set(x.was.id, { was: had && had.now.modified === x.was.modified && had.now.smiles === x.was.smiles ? had.was : x.was, now: x.now });
  }
  return [...all.values()];
}

/** The library with repairs taken back, but for entries changed or deleted since (`left`: how many stay as they are). */
export function undoRepair(lib: LibraryData, done: readonly Repaired[], now = Date.now()): { lib: LibraryData; left: number } {
  const by = new Map(done.map((r) => [r.was.id, r]));
  let back = 0;
  const compounds = lib.compounds.map((c) => {
    const r = by.get(c.id);
    if (!r || c.modified !== r.now.modified || c.smiles !== r.now.smiles) return c;
    back++;
    // (the files it was seen in since are kept)
    return { ...r.was, files: c.files, modified: Math.max(now, c.modified + 1) };
  });
  return { lib: back ? { ...lib, compounds } : lib, left: done.length - back };
}

/** A problem in a line: what the entry is saved as and what it is ("C₃H₈ to C₆H₁₄"). */
export function problemText(c: LibCompound, p: LibraryProblem): string {
  return p.kind === 'repeat' ? `repeat count lost, saved as ${formulaCharacters(c.formula) || c.smiles}, drawn as ${formulaCharacters(p.now.formula) || p.now.smiles}` : 'racemic or relative stereo lost';
}
