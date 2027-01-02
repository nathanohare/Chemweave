// Chemistry > Compound Library > Check Library: entries that older versions saved as another compound.
// They wrote a structure's SMILES without its racemic or relative stereo (so a racemate added now is a
// second entry), and read a numbered repeat group once (CH3–[CH2]4–CH3 saved as propane). They kept no
// chiral flag and no brackets in the entry either, so both are found in the files the entry appears in.
// Nothing is changed until it is repaired.

import { Doc } from '../model';
import { addMolfile } from '../io/chem-formats';
import { structureDoc } from '../sheet/structure-doc';
import { ACS_1996 } from '../style';
import { isChiralFlag } from '../chem/chiral-flag';
import type { LibCompound } from './library';
import type { LibraryCheck, LibraryProblem } from './repair';
import { firstVersions, foundIn, type Found } from './structures';
import type { EngineSmiles } from './file-index';
import type { StructureIn } from '../ui/compound-library';

export interface CheckDeps {
  /** The chemistry engine's SMILES for molfiles: null for one it can't read; undefined, false or 0 for one it gave no answer for. */
  smiles(molblocks: string[]): Promise<EngineSmiles[]>;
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

/** A name that says which enantiomer: (S)-, (2E,4S)-, (3′aR,7aS)-, [1S,2R]-, (+)-, L-, d-, S-, levo…, dex…. Said of too many rather than too few: the entry is only left unchecked. */
const ONE_FORM = /[([](?:[^()[\]]{0,200},)?\s?[\dα-ω]{0,4}[a-z'’′″ʹʺ]{0,4}(?:R{1,2}|S{1,2})[,)\]]|\([+−–‐-]\)|(?:^|[\s,(-])(?:[DLdlRSʟᴅ][-‐]|[Dd]ex|[Ll]evo)/;

/** What a SMILES marks of its stereochemistry: its stereocenters, its AND and OR groups (a CXSMILES's &1: and o1:), and the atoms in each kind of group. */
const stereoMarks = (smiles: string | undefined): number[] => {
  const groups = (kind: '&' | 'o') => [...(smiles ?? '').matchAll(/[|,]([&o])\d+:(\d+(?:,\d+)*)/g)].filter((m) => m[1] === kind);
  const atoms = (l: RegExpMatchArray[]) => l.reduce((n, m) => n + m[2].split(',').length, 0);
  const and = groups('&'), or = groups('o');
  return [smiles?.match(/@+/g)?.length ?? 0, and.length, or.length, atoms(and), atoms(or)];
};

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

const PARTLY_READ = 'not all of its files could be read in full';
const NO_FILE_ANSWER = 'the chemistry engine gave no answer for its file';

/** Looks through the library's compounds for those older versions saved as another compound. Changes nothing. Null when stopped. */
export async function checkCompounds(compounds: readonly LibCompound[], deps: CheckDeps): Promise<LibraryCheck | null> {
  const problems: LibraryProblem[] = [], unread: string[] = [], unsure: LibraryCheck['unsure'] = [], damaged: string[] = [];
  // (`silentFor`: those whose own drawing, or whose file for one offered by its marks, got none: they stay listed where a repair is offered)
  const unanswered = new Set<string>(), silentFor = new Set<string>(), silentFile = new Set<string>();
  // (`refused`: those whose own drawing the engine can't read)
  const refused = new Set<string>();
  /** No answer from the engine, unlike null: it read it and refused it. */
  const silent = (s: EngineSmiles): boolean => s === undefined || s === false || s === 0;
  const paths = new Map<string, LibCompound[]>();
  for (const c of compounds) if (c.smiles) for (const f of c.files) { const has = paths.get(f.path); if (has) has.push(c); else paths.set(f.path, [c]); }
  const total = compounds.length + paths.size;
  // racemic and relative marks on the atoms: the entry's own drawing has them
  // bounded: one step for each BATCH entries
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
    one.forEach((x, k) => { if (silent(now[k])) { unanswered.add(x.c.id); silentFor.add(x.c.id); } });
    one.forEach((x, k) => { if (!now[k] && !silent(now[k])) refused.add(x.c.id); });
    const differ = one.filter((x, k) => now[k] && now[k] !== x.c.smiles);
    const then = await deps.smiles(differ.map((x) => firstVersions(x.doc, x.found.atoms).at(-1)!));
    for (const [k, x] of differ.entries()) {
      if (silent(then[k])) { unanswered.add(x.c.id); silentFor.add(x.c.id); }
      if (then[k] !== x.c.smiles) continue;
      if (deps.progress?.(i, total) === false) return null;
      const s = await deps.structure(x.doc, { atoms: x.found.atoms });
      if (!s) { unanswered.add(x.c.id); silentFor.add(x.c.id); }
      if (s?.smiles && s.smiles !== x.c.smiles) problems.push({ id: x.c.id, kind: 'stereo', now: s });
    }
    if (deps.progress?.(Math.min(i + BATCH, compounds.length), total) === false) return null;
  }
  // chiral flags and repeat groups: only a file the entry appears in shows them
  const marked = new Set(problems.map((p) => p.id));
  // (an entry whose own compound is in a file of it; one with a file that couldn't be read)
  const itself = new Set<string>(), partly = new Set<string>();
  const found = new Map<string, Candidate[]>();
  let done = compounds.length;
  for (const [path, entries] of paths) {
    let got: Found[] | null = null;
    try { got = await deps.file(path); } catch { unread.push(path); for (const c of entries) partly.add(c.id); }
    if (got) {
      // (a part at a time: Cancel is seen between them)
      const smiles = async (mbs: string[]): Promise<EngineSmiles[] | null> => {
        const out: EngineSmiles[] = [];
        // bounded: one step for each BATCH structures
        for (let i = 0; i < mbs.length; i += BATCH) {
          if (i && deps.progress?.(done, total) === false) return null;
          for (const s of await deps.smiles(mbs.slice(i, i + BATCH))) out.push(s);
        }
        return out;
      };
      const whole = await smiles(got.map((f) => f.molblock));
      if (!whole) return null;
      const all = new Set(whole);
      const older = got.flatMap((of, k) => (of.older && whole[k] ? [{ of, now: whole[k] as string }] : []));
      const forms = older.map((o) => firstVersions(o.of.older!, o.of.atoms));
      const read = await smiles(forms.flat());
      if (!read) return null;
      const then = forms.map((_f, k) => read.slice(2 * k, 2 * k + 2));
      // (a structure of the file the engine says nothing of may be the entry's own, but only one of the entries it could be:
      //  a structure written with a compound number is only the entries written with that number, one written without it is any of them)
      const quiet = new Set(got.filter((_f, k) => silent(whole[k])).concat(older.filter((_o, k) => then[k].some(silent)).map((o) => o.of)));
      if (quiet.size) {
        const numbers = [...quiet].map((f) => f.label?.trim() ?? ''), anyEntry = numbers.some((n) => !n);
        // (the numbers of this file's records that were read: a number the file doesn't use, or one saved from another file, says nothing about which record is which)
        const read = new Set(got.filter((f) => !quiet.has(f)).map((f) => f.label?.trim() ?? '').filter(Boolean));
        for (const c of entries) {
          const number = (c.files.find((f) => f.path === path)?.label || c.label || '').trim();
          if (!anyEntry && number && read.has(number) && !numbers.includes(number)) continue;
          unanswered.add(c.id); partly.add(c.id); silentFile.add(c.id);
        }
      }
      const places = older.map((o) => placed(o.of.older!, o.of.atoms));
      // (by what older versions saved each as: an entry looks only at those that may be it)
      const savedAs = new Map<string, { o: (typeof older)[number]; k: number }[]>();
      older.forEach((o, k) => { for (const s of new Set(then[k])) if (s) { const had = savedAs.get(s); if (had) had.push({ o, k }); else savedAs.set(s, [{ o, k }]); } });
      for (const [n, c] of entries.entries()) {
        // (the window gets its turn, to show how far it is and to take Cancel)
        if (n && n % BATCH === 0) { await new Promise<void>((r) => { setTimeout(r, 0); }); if (deps.progress?.(done, total) === false) return null; }
        if (all.has(c.smiles)) itself.add(c.id);
        const mine = (savedAs.get(c.smiles) ?? []).filter(({ o }) => o.now !== c.smiles);
        if (!mine.length) continue;
        const own = drawingOf(c), at = own && placed(own, own.atoms.keys());
        const label = c.files.find((f) => f.path === path)?.label || c.label;
        const named = label ? mine.filter(({ o }) => o.of.label === label) : [];
        const has = mine.map(({ o, k }) => ({ path, ...o, same: !!at && sameDrawing(at, places[k]) })).filter((x) => x.same || !named.length || named.some((n) => n.o.of === x.of));
        found.set(c.id, (found.get(c.id) ?? []).concat(has));
      }
    }
    if (deps.progress?.(++done, total) === false) return null;
  }
  const byId = new Map(compounds.map((c) => [c.id, c]));
  for (const [id, all] of found) {
    if (deps.progress?.(total, total) === false) return null;
    // (the structure it was added from, drawn as it is there, before any other)
    const same = all.filter((x) => x.same), these = same.length ? same : all;
    if (!same.length && itself.has(id)) continue;
    // (one listed by the marks on its atoms: only a repeat group in the file says more of it)
    if (marked.has(id) && !these.some((x) => x.of.counted)) continue;
    if (new Set(these.map((x) => x.now)).size > 1) {
      unsure.push({ id, file: these[0].path });
      // (its stereo repair would keep the repeat count that is in doubt)
      const its = problems.find((p) => p.id === id);
      if (its) its.doubt ??= 'the file shows more than one structure it may be, with a numbered repeat group';
      continue;
    }
    const { path, of } = these[0], c = byId.get(id)!;
    const s = await deps.structure(of.older!, { atoms: of.atoms });
    if (!s) {
      // (one offered already by the marks on its atoms: what the file says of it isn't known, so it isn't chosen from the start, and is listed as unanswered too)
      const offered = marked.has(id) && problems.find((p) => p.id === id);
      if (offered) { offered.doubt ??= NO_FILE_ANSWER; silentFor.add(id); }
      unanswered.add(id);
    }
    if (!s?.smiles || s.smiles === c.smiles) continue;
    const kind = of.counted ? 'repeat' as const : 'stereo' as const;
    // (what is marked here on its stereocenters, by hand or since it was added, and not in the file: the repair would take it off)
    // (`marks`: the entry's own drawing says them, where its SMILES, of an older version, doesn't)
    const marks = problems.find((p) => p.id === id)?.now.smiles;
    const there = stereoMarks(s.smiles), lost = [c.smiles, marks].some((x) => stereoMarks(x).some((n, k) => n > there[k]));
    const doubt = !same.length ? 'it is drawn otherwise in the file, so it may be another compound seen there'
      : itself.has(id) ? 'the compound it is saved as is in one of its files too'
      : lost ? 'its stereochemistry is marked in the library and not in the file'
      : silentFor.has(id) ? 'the chemistry engine gave no answer for its drawing in the library, so its own stereochemistry may be marked otherwise'
      : refused.has(id) ? 'its drawing in the library can\'t be read, so its own stereochemistry may be marked otherwise'
      : partly.has(id) ? PARTLY_READ
      : c.cas || [c.name, ...c.synonyms].some((n) => (kind === 'repeat' ? n : ONE_FORM.test(n))) ? `its ${c.cas ? 'CAS number' : 'name'} may be the compound's it is saved as`
      : c.drawing?.shapes.some((x) => isChiralFlag(x)) ? 'it has a chiral flag of its own'
      : c.drawing?.atoms.some((a) => a.enhStereo?.type === 'abs') ? 'atoms of it are marked absolute' : undefined;
    const k = marked.has(id) ? problems.findIndex((p) => p.id === id) : -1;
    if (k >= 0) problems.splice(k, 1);
    problems.push({ id, kind, now: s, file: path, ...(doubt ? { doubt } : {}) });
  }
  // (one offered by the marks on its atoms, whose file's structures the engine said nothing of: a repeat group there would make it another compound)
  for (const p of problems) if (silentFile.has(p.id)) { p.doubt ??= NO_FILE_ANSWER; silentFor.add(p.id); }
  // (the same for one with a file that couldn't be read at all: a repeat group shows only there)
  for (const p of problems) if (partly.has(p.id)) p.doubt ??= PARTLY_READ;
  for (const p of problems) if (!silentFor.has(p.id)) unanswered.delete(p.id);
  return { problems, unread, unsure, damaged, ...(unanswered.size ? { unanswered: [...unanswered] } : {}) };
}
