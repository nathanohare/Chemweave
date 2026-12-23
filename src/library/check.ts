// Chemistry > Compound Library > Check Library: entries that older versions saved as another compound.
// They wrote a structure's SMILES without its racemic or relative stereo (so a racemate added now is a
// second entry), and read a numbered repeat group once (CH3–[CH2]4–CH3 saved as propane). They kept no
// chiral flag and no brackets in the entry either, so both are found in the files the entry appears in.
// Nothing is changed until it is repaired.

import { Doc } from '../model';
import { addMolfile } from '../io/chem-formats';
import { structureDoc } from '../sheet/structure-doc';
import { ACS_1996 } from '../style';
import { formulaCharacters } from '../chem/formula';
import { isChiralFlag } from '../chem/chiral-flag';
import { sortMentions, type LibCompound, type LibraryData } from './library';
import { firstVersions, foundIn, type Found } from './structures';
import type { StructureIn } from '../ui/compound-library';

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
}

export interface CheckDeps {
  /** The chemistry engine's SMILES for molfiles, null for one it can't read. */
  smiles(molblocks: string[]): Promise<(string | null)[]>;
  /** A structure of a drawing as Add to Compound Library takes it. */
  structure(doc: Doc, part: { atoms: number[]; label?: string }): Promise<StructureIn | null>;
  /** The structures in a file the library names; throws when it can't be read. */
  file(path: string): Promise<Found[]>;
  /** How far it is; false stops the check. */
  progress?(done: number, total: number): boolean | void;
}

/** How many entries go to the chemistry engine at once. */
const BATCH = 100;

/** An entry's drawing (or its molfile's, for one kept without), without a chiral flag: older versions kept none, so one there was made reading an SD file. Null when it can't be read. */
function drawingOf(c: LibCompound): Doc | null {
  try {
    if (c.drawing?.atoms.length) return structureDoc({ ...c.drawing, shapes: c.drawing.shapes.filter((s) => !isChiralFlag(s)) }, ACS_1996);
    const d = new Doc();
    d.bulk(() => { addMolfile(d, c.molfile, 0, 0, { fromFile: true }); });
    const flags = [...d.shapes.values()].filter(isChiralFlag).map((s) => s.id);
    if (flags.length) d.bulk(() => { for (const id of flags) d.shapes.delete(id); });
    return d.atoms.size ? d : null;
  } catch { return null; }
}

type Place = { x: number; y: number; z: number };
/** Atoms' places about their center, sized alike whatever scale they were drawn at. */
function placed(doc: Doc, ids: Iterable<number>): Place[] {
  const at = [...ids].map((id) => doc.atoms.get(id)!), n = at.length || 1;
  const cx = at.reduce((t, a) => t + a.x, 0) / n, cy = at.reduce((t, a) => t + a.y, 0) / n;
  const r = Math.sqrt(at.reduce((t, a) => t + (a.x - cx) ** 2 + (a.y - cy) ** 2, 0) / n) || 1;
  return at.map((a) => ({ x: (a.x - cx) / r, y: (a.y - cy) / r, z: a.z }));
}
/** Whether two structures are the same drawing: the same atoms in the same places. */
function sameDrawing(a: readonly Place[], b: readonly Place[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...b];
  for (const p of a) {
    const k = left.findIndex((q) => q.z === p.z && Math.hypot(p.x - q.x, p.y - q.y) < 0.02);
    if (k < 0) return false;
    left.splice(k, 1);
  }
  return true;
}

/** A structure in a file that an entry may be: older versions read it as the entry's compound. */
interface Candidate { path: string; of: Found; now: string; same: boolean }

/** Looks through the library's compounds for those older versions saved as another compound. Changes nothing. Null when stopped. */
export async function checkCompounds(compounds: readonly LibCompound[], deps: CheckDeps): Promise<LibraryCheck | null> {
  const problems: LibraryProblem[] = [], unread: string[] = [], unsure: LibraryCheck['unsure'] = [], damaged: string[] = [];
  const paths = new Map<string, LibCompound[]>();
  for (const c of compounds) if (c.smiles) for (const f of c.files) { const has = paths.get(f.path); if (has) has.push(c); else paths.set(f.path, [c]); }
  const total = compounds.length + paths.size;
  // racemic and relative marks on the atoms: the entry's own drawing has them
  for (let i = 0; i < compounds.length; i += BATCH) {
    // (an entry is one structure with its counterions: a drawing that reads as more says nothing sure)
    const one = compounds.slice(i, i + BATCH).flatMap((c) => {
      if (!c.smiles) return [];
      try {
        const doc = drawingOf(c), whole = doc && foundIn(doc, { kind: 'drawing' });
        if (!doc) damaged.push(c.id);
        return doc && whole?.length === 1 ? [{ c, doc, found: whole[0] }] : [];
      } catch { damaged.push(c.id); return []; }
    });
    const now = await deps.smiles(one.map((x) => x.found.molblock));
    const differ = one.filter((x, k) => now[k] && now[k] !== x.c.smiles);
    const then = await deps.smiles(differ.map((x) => firstVersions(x.doc, x.found.atoms).at(-1)!));
    for (const [k, x] of differ.entries()) {
      if (then[k] !== x.c.smiles) continue;
      const s = await deps.structure(x.doc, { atoms: x.found.atoms });
      if (s?.smiles && s.smiles !== x.c.smiles) problems.push({ id: x.c.id, kind: 'stereo', now: s });
    }
    if (deps.progress?.(Math.min(i + BATCH, compounds.length), total) === false) return null;
  }
  // chiral flags and repeat groups: only a file the entry appears in shows them
  const listed = new Set(problems.map((p) => p.id));
  // (an entry whose own compound is in a file of it; one with a file that couldn't be read)
  const itself = new Set<string>(), partly = new Set<string>();
  const found = new Map<string, Candidate[]>();
  let done = compounds.length;
  for (const [path, entries] of paths) {
    let got: Found[] | null = null;
    try { got = await deps.file(path); } catch { unread.push(path); for (const c of entries) partly.add(c.id); }
    if (got) {
      const whole = await deps.smiles(got.map((f) => f.molblock));
      const all = new Set(whole);
      const older = got.flatMap((of, k) => (of.older && whole[k] ? [{ of, now: whole[k] as string }] : []));
      const forms = older.map((o) => firstVersions(o.of.older!, o.of.atoms));
      const read = await deps.smiles(forms.flat());
      const then = forms.map((_f, k) => read.slice(2 * k, 2 * k + 2));
      const places = older.map((o) => placed(o.of.older!, o.of.atoms));
      for (const c of entries) {
        if (listed.has(c.id)) continue;
        if (all.has(c.smiles)) itself.add(c.id);
        const mine = older.flatMap((o, k) => (o.now !== c.smiles && then[k].includes(c.smiles) ? [{ o, k }] : []));
        if (!mine.length) continue;
        const own = drawingOf(c), at = own && placed(own, own.atoms.keys());
        const label = c.files.find((f) => f.path === path)?.label || c.label;
        const named = label ? mine.filter(({ o }) => o.of.label === label) : [];
        const has = found.get(c.id) ?? [];
        has.push(...mine.map(({ o, k }) => ({ path, ...o, same: !!at && sameDrawing(at, places[k]) })).filter((x) => x.same || !named.length || named.some((n) => n.o.of === x.of)));
        found.set(c.id, has);
      }
    }
    if (deps.progress?.(++done, total) === false) return null;
  }
  const byId = new Map(compounds.map((c) => [c.id, c]));
  for (const [id, all] of found) {
    // (the structure it was added from, drawn as it is there, before any other)
    const same = all.filter((x) => x.same), these = same.length ? same : all;
    if (!same.length && itself.has(id)) continue;
    if (new Set(these.map((x) => x.now)).size > 1) { unsure.push({ id, file: these[0].path }); continue; }
    const { path, of } = these[0], c = byId.get(id)!;
    const s = await deps.structure(of.older!, { atoms: of.atoms });
    if (!s?.smiles || s.smiles === c.smiles) continue;
    const kind = of.counted ? 'repeat' as const : 'stereo' as const;
    const doubt = !same.length ? 'it is drawn otherwise in the file, so it may be another compound seen there'
      : itself.has(id) ? 'the compound it is saved as is in one of its files too'
      : partly.has(id) ? 'not all of its files could be read'
      : kind === 'repeat' && (c.name || c.cas) ? 'it has a name or CAS number, which may be the compound\'s it is saved as' : undefined;
    problems.push({ id, kind, now: s, file: path, ...(doubt ? { doubt } : {}) });
  }
  return { problems, unread, unsure, damaged };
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

/** Entries a repair made into one (or changed, for one alone), to take it back: as they were, and what they are now. */
export interface Repaired { was: LibCompound[]; now: LibCompound }

/**
 * The library with the entries `chosen` of those listed saved as they were drawn. Those that are then the same
 * compound as another entry are combined with it, but not with one listed and not chosen, which may itself be
 * another compound. An entry changed since the check is left alone.
 */
export function repairCompounds(lib: LibraryData, listed: readonly LibraryProblem[], chosen: ReadonlySet<string>, checked: ReadonlyMap<string, LibCompound>, now = Date.now()): { lib: LibraryData; done: Repaired[]; count: number } {
  const was = new Map(lib.compounds.map((c) => [c.id, c])), compounds = new Map(was);
  const fixed = new Set<string>();
  // (later than what it replaces, by whichever computer's clock, so the repair isn't undone when copies are merged)
  const after = (cs: readonly LibCompound[]) => cs.reduce((t, c) => Math.max(t, c.modified + 1), now);
  for (const p of listed) {
    const c = compounds.get(p.id), seen = checked.get(p.id);
    if (!chosen.has(p.id) || !c || !seen || c.smiles !== seen.smiles || c.molfile !== seen.molfile) continue;
    const { drawing: _old, ...rest } = c;
    compounds.set(c.id, { ...rest, smiles: p.now.smiles, molfile: p.now.molfile, formula: p.now.formula, mw: p.now.mw, ...(p.now.drawing ? { drawing: p.now.drawing } : {}), modified: after([c]) });
    fixed.add(c.id);
  }
  const doubtful = new Set(listed.map((p) => p.id).filter((id) => !fixed.has(id)));
  const bySmiles = new Map<string, LibCompound[]>();
  for (const c of compounds.values()) if (c.smiles && !doubtful.has(c.id)) { const has = bySmiles.get(c.smiles); if (has) has.push(c); else bySmiles.set(c.smiles, [c]); }
  const deleted = { ...lib.deleted }, done: Repaired[] = [];
  for (const id of fixed) {
    const c = compounds.get(id);
    if (!c) continue;
    const all = [c, ...bySmiles.get(c.smiles)!.filter((x) => x.id !== id)];
    // (the entry that was right is the one kept, with what the repaired one says first)
    const keep = all.find((x) => !fixed.has(x.id)) ?? c, t = after(all.map((x) => was.get(x.id)!));
    const one = { ...all.slice(1).reduce((a, b) => combineCompounds(a, b, t), c), id: keep.id, modified: t };
    for (const x of all) if (x.id !== keep.id) { compounds.delete(x.id); deleted[x.id] = t; }
    compounds.set(keep.id, one);
    done.push({ was: all.map((x) => was.get(x.id)!), now: one });
  }
  return done.length ? { lib: { ...lib, compounds: [...compounds.values()], deleted }, done, count: fixed.size } : { lib, done, count: 0 };
}

/** The library with a repair taken back, but for entries changed or deleted since (`left`: how many repairs stay). */
export function undoRepair(lib: LibraryData, done: readonly Repaired[], now = Date.now()): { lib: LibraryData; left: number } {
  const compounds = new Map(lib.compounds.map((c) => [c.id, c]));
  const deleted = { ...lib.deleted };
  let left = 0;
  for (const r of done) {
    const c = compounds.get(r.now.id);
    if (c?.modified !== r.now.modified || c.smiles !== r.now.smiles || r.was.some((w) => w.id !== c.id && compounds.has(w.id))) { left++; continue; }
    // (files it was seen in since are kept)
    const since = c.files.filter((f) => !r.was.some((w) => w.files.some((g) => g.path === f.path)));
    for (const w of r.was) {
      compounds.set(w.id, { ...w, ...(w.id === c.id ? { files: sortMentions([...w.files, ...since]) } : {}), modified: Math.max(now, c.modified + 1, (deleted[w.id] ?? 0) + 1) });
      delete deleted[w.id];
    }
  }
  return left === done.length ? { lib, left } : { lib: { ...lib, compounds: [...compounds.values()], deleted }, left };
}

/** A problem in a line: what the entry is saved as and what it is ("C₃H₈ to C₆H₁₄"). */
export function problemText(c: LibCompound, p: LibraryProblem): string {
  return p.kind === 'repeat' ? `repeat count lost, saved as ${formulaCharacters(c.formula) || c.smiles}, drawn as ${formulaCharacters(p.now.formula) || p.now.smiles}` : 'racemic or relative stereo lost';
}
