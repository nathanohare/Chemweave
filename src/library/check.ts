// Chemistry > Compound Library > Check Library: entries that older versions saved as another compound.
// They wrote a structure's SMILES without its racemic or relative stereo (so a racemate added now is a
// second entry), and read a numbered repeat group once (CH3–[CH2]4–CH3 saved as propane). An entry is
// listed only where what was drawn shows it, and nothing is changed until it is repaired.

import { Doc } from '../model';
import { addMolfile } from '../io/chem-formats';
import { structureDoc } from '../sheet/structure-doc';
import { ACS_1996 } from '../style';
import { formulaCharacters } from '../chem/formula';
import { sortMentions, type LibCompound, type LibraryData } from './library';
import { firstVersions, foundIn, type Found } from './structures';
import type { StructureIn } from '../ui/compound-library';

/** An entry saved as another compound, and what it is as drawn. */
export interface LibraryProblem {
  id: string;
  /** What was lost: racemic or relative stereo, or a numbered repeat group's count. */
  kind: 'stereo' | 'repeat';
  /** The structure as this version saves it. */
  now: StructureIn;
  /** The file its repeat group is drawn in. */
  file?: string;
}

export interface LibraryCheck {
  problems: LibraryProblem[];
  /** Files the entries appear in that couldn't be read. */
  unread: string[];
  /** Entries that may be any of several structures with a repeat group in a file. */
  unsure: { id: string; file: string }[];
}

export interface CheckDeps {
  /** The chemistry engine's SMILES for molfiles, null for one it can't read. */
  smiles(molblocks: string[]): Promise<(string | null)[]>;
  /** A structure of a drawing as Add to Compound Library takes it. */
  structure(doc: Doc, part: { atoms: number[]; label?: string }): Promise<StructureIn | null>;
  /** The structures in a file the library names; throws when it can't be read. */
  file(path: string): Promise<Found[]>;
  progress?(done: number, total: number): void;
}

/** How many entries go to the chemistry engine at once. */
const BATCH = 100;

/** An entry's drawing (or its molfile's, for one kept without). */
function drawingOf(c: LibCompound): Doc | null {
  if (c.drawing?.atoms.length) return structureDoc(c.drawing, ACS_1996);
  const d = new Doc();
  try { d.bulk(() => { addMolfile(d, c.molfile, 0, 0, { fromFile: true }); }); } catch { return null; }
  return d.atoms.size ? d : null;
}

/** Looks through the library's compounds for those older versions saved as another compound. Changes nothing. */
export async function checkCompounds(compounds: readonly LibCompound[], deps: CheckDeps): Promise<LibraryCheck> {
  const problems: LibraryProblem[] = [], unread: string[] = [], unsure: LibraryCheck['unsure'] = [];
  const paths = new Map<string, LibCompound[]>();
  for (const c of compounds) if (c.smiles) for (const f of c.files) paths.set(f.path, [...paths.get(f.path) ?? [], c]);
  const total = compounds.length + paths.size;
  // stereo: the entry's own drawing says it
  for (let i = 0; i < compounds.length; i += BATCH) {
    const some = compounds.slice(i, i + BATCH).flatMap((c) => { const doc = c.smiles ? drawingOf(c) : null; return doc ? [{ c, doc }] : []; });
    const whole = some.map(({ doc }) => foundIn(doc, { kind: 'drawing' }));
    // (an entry is one structure with its counterions: a drawing that reads as more says nothing sure)
    const one = some.flatMap(({ c, doc }, k) => (whole[k].length === 1 ? [{ c, doc, found: whole[k][0] }] : []));
    const now = await deps.smiles(one.map((x) => x.found.molblock));
    const differ = one.filter((x, k) => now[k] && now[k] !== x.c.smiles);
    // (one whose SMILES is still what the engine reads from its molfile was saved so by an SD file's import: this version would save it the same)
    const [then, kept] = [await deps.smiles(differ.map((x) => firstVersions(x.doc, x.found.atoms).at(-1)!)), await deps.smiles(differ.map((x) => x.c.molfile))];
    for (const [k, x] of differ.entries()) {
      if (then[k] !== x.c.smiles || (!x.c.drawing && kept[k] === x.c.smiles)) continue;
      const s = await deps.structure(x.doc, { atoms: x.found.atoms });
      if (s?.smiles && s.smiles !== x.c.smiles) problems.push({ id: x.c.id, kind: 'stereo', now: s });
    }
    deps.progress?.(Math.min(i + BATCH, compounds.length), total);
  }
  // repeat groups: older versions kept no brackets, so only a file the entry appears in shows them
  const listed = new Set(problems.map((p) => p.id));
  const real = new Set<string>();
  const found = new Map<string, { path: string; of: Found }[]>();
  let done = compounds.length;
  for (const [path, entries] of paths) {
    let got: Found[];
    try { got = await deps.file(path); } catch { unread.push(path); deps.progress?.(++done, total); continue; }
    const whole = await deps.smiles(got.map((f) => f.molblock));
    const counted = got.filter((f) => f.counted);
    const once = await Promise.all(counted.map((f) => deps.smiles(firstVersions(f.counted!, f.atoms))));
    for (const c of entries) {
      // (the compound itself is in a file it appears in: it is what it says)
      if (whole.includes(c.smiles)) { real.add(c.id); continue; }
      const mine = counted.filter((_f, k) => once[k].includes(c.smiles));
      if (!mine.length) continue;
      const label = c.files.find((f) => f.path === path)?.label || c.label;
      const named = label ? mine.filter((f) => f.label === label) : [];
      found.set(c.id, [...found.get(c.id) ?? [], ...(named.length ? named : mine).map((of) => ({ path, of }))]);
    }
    deps.progress?.(++done, total);
  }
  for (const [id, all] of found) {
    if (real.has(id) || listed.has(id)) continue;
    const reads = await deps.smiles(all.map((x) => x.of.molblock));
    if (new Set(reads).size > 1 || !reads[0]) { unsure.push({ id, file: all[0].path }); continue; }
    const { path, of } = all[0];
    const s = await deps.structure(of.counted!, { atoms: of.atoms });
    if (s?.smiles) problems.push({ id, kind: 'repeat', now: s, file: path });
  }
  return { problems, unread, unsure };
}

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

/** Two entries for one compound as one: the first's, with everything the second has beside it. */
export function combineCompounds(a: LibCompound, b: LibCompound, now: number): LibCompound {
  // (a second number, name or CAS number is kept with the other names)
  const other = (x: string, y: string) => (x && y && x.toLowerCase() !== y.toLowerCase() ? [y] : []);
  const name = a.name || b.name, label = a.label || b.label, cas = a.cas || b.cas;
  const spectra = [...a.spectra ?? [], ...(b.spectra ?? []).filter((s) => !a.spectra?.some((t) => t.id === s.id || t.text === s.text))];
  return {
    ...a, label, name, cas,
    synonyms: uniq([...a.synonyms, ...other(a.name, b.name), ...other(a.label, b.label), ...other(a.cas, b.cas), ...b.synonyms]),
    notes: a.notes.trim() && b.notes.trim() && a.notes.trim() !== b.notes.trim() ? `${a.notes}\n\n${b.notes}` : a.notes.trim() ? a.notes : b.notes,
    tags: uniq([...a.tags, ...b.tags]), collections: uniq([...a.collections, ...b.collections]),
    files: sortMentions([...a.files, ...b.files]),
    ...(spectra.length ? { spectra } : {}),
    added: Math.min(a.added, b.added), modified: now,
  };
}

/** What a repair changed, to take it back: the entries as they were, and as the repair left them (null: combined with another). */
export interface Repaired { was: LibCompound; now: LibCompound | null }

/**
 * The library with these entries saved as they were drawn. One that is then the same compound as another
 * entry is combined with it. An entry changed since the check is left alone.
 */
export function repairCompounds(lib: LibraryData, problems: readonly LibraryProblem[], checked: ReadonlyMap<string, LibCompound>, now = Date.now()): { lib: LibraryData; done: Repaired[]; ids: string[] } {
  const compounds = new Map(lib.compounds.map((c) => [c.id, c]));
  const first = new Map<string, LibCompound>(), deleted = { ...lib.deleted }, ids: string[] = [];
  const note = (c: LibCompound) => { if (!first.has(c.id)) first.set(c.id, c); };
  for (const p of problems) {
    const c = compounds.get(p.id), seen = checked.get(p.id);
    if (!c || !seen || c.smiles !== seen.smiles || c.molfile !== seen.molfile) continue;
    note(c);
    let next: LibCompound = { ...c, smiles: p.now.smiles, molfile: p.now.molfile, formula: p.now.formula, mw: p.now.mw, ...(p.now.drawing ? { drawing: p.now.drawing } : {}), modified: now };
    const twin = [...compounds.values()].find((x) => x.id !== c.id && x.smiles === next.smiles);
    if (twin) {
      note(twin);
      next = combineCompounds(next, twin, now);
      compounds.delete(twin.id);
      deleted[twin.id] = now;
    }
    compounds.set(c.id, next);
    ids.push(c.id);
  }
  if (!ids.length) return { lib, done: [], ids };
  return { lib: { ...lib, compounds: [...compounds.values()], deleted }, done: [...first.values()].map((was) => ({ was, now: compounds.get(was.id) ?? null })), ids: ids.filter((id) => compounds.has(id)) };
}

/** The library with a repair taken back; an entry changed or deleted since stays as it is. */
export function undoRepair(lib: LibraryData, done: readonly Repaired[], now = Date.now()): LibraryData {
  const compounds = new Map(lib.compounds.map((c) => [c.id, c]));
  const deleted = { ...lib.deleted };
  // (all or nothing for the entries combined into one: with that one changed since, the other half stays in it)
  const untouched = done.every((r) => { const c = compounds.get(r.was.id); return r.now ? c?.modified === r.now.modified && c.smiles === r.now.smiles : !c; });
  if (!untouched) return lib;
  for (const { was } of done) {
    compounds.set(was.id, { ...was, files: sortMentions([...was.files, ...(compounds.get(was.id)?.files ?? []).filter((f) => was.files.some((g) => g.path === f.path))]), modified: Math.max(now, (deleted[was.id] ?? 0) + 1) });
    delete deleted[was.id];
  }
  return { ...lib, compounds: [...compounds.values()], deleted };
}

/** A problem in a line: what the entry is saved as and what it is ("C₃H₈ to C₆H₁₄"). */
export function problemText(c: LibCompound, p: LibraryProblem): string {
  return p.kind === 'repeat' ? `repeat count lost, saved as ${formulaCharacters(c.formula) || c.smiles}, drawn as ${formulaCharacters(p.now.formula) || p.now.smiles}` : 'racemic or relative stereo lost';
}
