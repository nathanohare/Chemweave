// File > Find Structure in Files: search a folder of drawings, documents, presentations and
// workbooks for a structure (the same one, or any containing it), and the index that makes a
// second search of the same folder quick. The index keeps, for each file read, its size and
// when it changed and each structure's SMILES and place; a file that hasn't changed since is not
// read again. It is kept on this computer only (in the app's data folder), never in a shared one.

import { pageTurn } from '../page-turn';
import { PASSWORD_NOTE } from '../io/ooxml';
import type { PolymerForm, PolymerSmiles } from '../chem/polymer-smiles';
import type { Found, Spot } from './structures';
import { ENGINE_BROKE, ENGINE_SKIPPED } from '../chem/client';
import { differentIsomers, leftOutStereo } from '../chem/left-out-stereo';
import { addQueryCounts, type QueryCounts } from '../io/chem-formats';

export interface IndexedStructure {
  spot: Spot;
  /** Its atoms in the file's drawing (to select it when the file is opened there). */
  atoms: number[];
  label?: string;
  /** Null when the chemistry engine couldn't read it (a valence it doesn't allow). */
  smiles: string | null;
  /** Which isomer it is drawn as, where its SMILES doesn't say (leftOutStereo): cis or trans on platinum. */
  isomer?: string;
  /** A polymer's repeat unit, *CC* (polymer-smiles.ts): searched in place of its SMILES, which has one unit with its ends. */
  unit?: string;
  /** That unit and its end groups, apart: what a search for a structure inside it reads. */
  parts?: string;
}

export interface IndexedFile {
  size: number;
  modified: number;
  structures: IndexedStructure[];
  /** When it was read (to let the oldest go). */
  read: number;
  /** Why it couldn't be read. */
  error?: string;
  /** How many of its structures the chemistry engine stops on, at how many readings it did (of the one it did at fewest), and at how many for each it ever did, by its place (not kept by earlier versions). */
  broke?: { structures: number; times: number; each?: Record<number, number> };
  /** Atom lists, query atoms and query bonds narrowed while reading this file. */
  query?: QueryCounts;
}

/**
 * The index's version: 2 since a charged structure's grouped counterions are one structure with it,
 * 3 since each file keeps the atom lists, query atoms and query bonds narrowed in it, 4 since a
 * ChemDraw file keeps its element lists too, 5 since a hidden structure is no hit, 6 since numbered
 * repeat groups are drawn out (CH3-[CH2]4-CH3 is hexane) and one too large to draw out is no hit (an
 * index of an earlier version is read again, so its files say so too), 7 since an Office file with a
 * password is told by the password and no longer indexed as empty (one an earlier build indexed as
 * having no structures is read again), 8 since a structure the chemistry engine gave no answer for
 * is asked again (an earlier build kept it as one that can't be read) and a slide's compound numbers
 * are found at the slide's own scale, 9 since a polymer is kept as one, with its repeat unit (an
 * earlier build kept CH3-[CH2CH2]n-CH3 as butane), 10 since a figure flipped in a document is read as it is shown,
 * 11 since a presentation's slides are named by their own numbers when it starts at another one,
 * 12 since a structure keeps which isomer it is drawn as where its SMILES doesn't say.
 */
export const INDEX_VERSION = 12;

/**
 * The files a search couldn't read, for its status line: each name, with "has a password" for a
 * password-protected file. Those come first, as they can be read once their password is taken off.
 */
export function failedList(failed: { path: string; why: string }[], name: (path: string) => string, most = 3): string {
  const locked = failed.filter((f) => f.why === PASSWORD_NOTE), others = failed.filter((f) => f.why !== PASSWORD_NOTE);
  return [...locked, ...others].slice(0, most).map((f) => (f.why === PASSWORD_NOTE ? `${name(f.path)} (has a password)` : name(f.path))).join(', ') + (failed.length > most ? '…' : '');
}

export interface FileIndex {
  version: typeof INDEX_VERSION;
  files: Record<string, IndexedFile>;
}

export const emptyIndex = (): FileIndex => ({ version: INDEX_VERSION, files: {} });

/** Files the index remembers at most (the least recently used are let go): as many as one search reads (src/ui/find-in-files.ts). */
export const INDEX_MAX_FILES = 20000;
/** SMILES checked for containing the query in one call to the chemistry engine. */
const CONTAINS_BATCH = 500;
/** Atoms remembered for each structure (enough to select it; a polymer drawn huge is cut). */
const MAX_ATOMS = 400;

/** Is this a place in a file as the index keeps them? */
function soundSpot(s: Spot | null | undefined): boolean {
  const whole = (...n: unknown[]) => n.every((x) => Number.isSafeInteger(x) && Number(x) >= 0);
  switch (s?.kind) {
    case 'drawing': return true;
    case 'slide': return whole(s.slide) && (s.first === undefined || whole(s.first));
    case 'figure': return whole(s.object, s.n);
    case 'cell': return whole(s.sheet, s.row, s.col) && typeof s.sheetName === 'string';
    default: return false;
  }
}

/** Is this a structure as the index keeps them, not one of a damaged index? */
const soundStructure = (s: IndexedStructure | null | undefined): boolean => !!s && soundSpot(s.spot) && Array.isArray(s.atoms) && s.atoms.length <= MAX_ATOMS && s.atoms.every((x) => Number.isSafeInteger(x) && x >= 0) && (s.smiles === null || typeof s.smiles === 'string')
  && [s.label, s.isomer, s.unit, s.parts].every((t) => t === undefined || typeof t === 'string');

export function parseIndex(text: string | null): FileIndex {
  if (!text) return emptyIndex();
  try {
    const raw = JSON.parse(text) as FileIndex;
    if (!raw || typeof raw !== 'object' || !raw.files || typeof raw.files !== 'object' || raw.version !== INDEX_VERSION) return emptyIndex();
    // (with no prototype, so that a file or a damaged entry named __proto__ or constructor is only a name)
    const files = Object.create(null) as Record<string, IndexedFile>;
    for (const [p, f] of Object.entries(raw.files)) {
      if (f && typeof f.size === 'number' && typeof f.modified === 'number' && Array.isArray(f.structures) && f.structures.every(soundStructure) && (f.read === undefined || typeof f.read === 'number') && (f.error === undefined || typeof f.error === 'string')) files[p] = f;
    }
    return { version: INDEX_VERSION, files };
  } catch {
    return emptyIndex();
  }
}

/** The index as text, without the files read longest ago beyond INDEX_MAX_FILES. */
export function indexText(ix: FileIndex): string {
  const entries = Object.entries(ix.files);
  const keep = entries.length > INDEX_MAX_FILES ? entries.sort((a, b) => b[1].read - a[1].read).slice(0, INDEX_MAX_FILES) : entries;
  return JSON.stringify({ version: INDEX_VERSION, files: Object.fromEntries(keep) });
}

/**
 * A file's entry, if it hasn't changed since it was read (same size, the same time to within 2 s:
 * network drives round). A file that couldn't be read is read again each time: what stopped it
 * (the chemistry engine still loading, a cloud file not downloaded yet) may have passed.
 */
export function freshEntry(ix: FileIndex, f: { path: string; size: number; modified: number }): IndexedFile | null {
  const e = ix.files[f.path];
  return e && !e.error && e.size === f.size && Math.abs(e.modified - f.modified) < 2000 ? e : null;
}

/** Its isomer by the molfile that keeps its dative bonds (isomerMolfile). */
const isomerOf = (s: Found): { isomer?: string } => { const isomer = leftOutStereo(s.kept ?? s.molblock); return isomer ? { isomer } : {}; };

/** What the index keeps for the structures found in a file, given their SMILES. */
export function indexEntry(f: { size: number; modified: number }, found: Found[], smiles: EngineSmiles[], now = Date.now(), polymers: readonly (PolymerSmiles | null | undefined)[] = []): IndexedFile {
  return {
    size: f.size, modified: f.modified, read: now,
    structures: found.map((s, i) => ({ spot: s.spot, atoms: s.atoms.slice(0, MAX_ATOMS), ...(s.label ? { label: s.label } : {}), ...(s.polymer ? { smiles: polymers[i]?.smiles ?? null, ...(polymers[i] ? { unit: polymers[i]!.unit, parts: polymers[i]!.parts } : {}) } : { smiles: smiles[i] || null, ...(smiles[i] ? isomerOf(s) : {}) }) })),
  };
}

/** The engine's SMILES for a structure: null for one it read and refused, undefined for one it gave no answer for (worth asking again), false for one it stopped on, 0 for one not asked again since it stopped on it before. */
export type EngineSmiles = string | null | undefined | false | 0;

/**
 * The chemistry engine's SMILES for molfiles (EngineSmiles). Rejects when it answered none of them.
 * `analyze`: ChemClient's.
 */
export async function engineSmiles(molblocks: string[], analyze: (mols: { molblock: string; map: number[] }[]) => Promise<{ results: { smiles: string; error?: string; engineFailed?: true }[] }>): Promise<EngineSmiles[]> {
  if (!molblocks.length) return [];
  const { results } = await analyze(molblocks.map((molblock) => ({ molblock, map: [] })));
  return molblocks.map((_, i) => {
    const r = results[i];
    if (r?.engineFailed && r.error === ENGINE_BROKE) return false;
    if (r?.engineFailed && r.error === ENGINE_SKIPPED) return 0;
    return !r || r.engineFailed ? undefined : r.error ? null : r.smiles || null;
  });
}

/** How many of a file's structures, in words: "its only structure", "both of its structures", "3 of its 12 structures". */
const ofIts = (n: number, all: number): string => (all === 1 ? 'its only structure' : n < all ? `${n} of its ${all} structures` : n === 2 ? 'both of its structures' : `all ${n} of its structures`);

/** A structure found by a search. */
export interface Hit {
  path: string;
  structure: IndexedStructure;
  /** The same structure as the one searched for (not only containing it). */
  exact: boolean;
}

export type SearchMode = 'exact' | 'contains';

export interface SearchDeps {
  /** A file's bytes. */
  read(path: string): Promise<Uint8Array>;
  /** The structures in a file (see foundInFile). */
  found(bytes: Uint8Array, path: string, query?: QueryCounts): Promise<Found[]>;
  /** RDKit's SMILES for each molfile (engineSmiles). */
  smiles(molblocks: string[]): Promise<EngineSmiles[]>;
  /** A polymer's SMILES and repeat unit (polymerSmiles); null when the engine couldn't write it. Without it, polymers aren't found. */
  polymer?(form: PolymerForm): Promise<PolymerSmiles | null>;
  /** Which of these SMILES contain the query (see substructureMatches). */
  contains(query: string, smiles: string[]): Promise<(boolean | null)[]>;
  /** After each file: how many done, of how many, and the file. */
  progress?(done: number, total: number, path: string): void;
  /** When the program (and with it the chemistry engine) was started, in ms: what the engine stopped on before that counts apart. */
  since?: number;
  /** Stop when this says so (Stop pressed, the window closed). */
  stopped?(): boolean;
  /** Each hit as it is found. */
  hit?(h: Hit): void;
}

export interface SearchResult {
  hits: Hit[];
  /** Files read this time (the rest came from the index). */
  read: number;
  /** Files that couldn't be read, with why. */
  failed: { path: string; why: string }[];
  stopped: boolean;
  /** Atom lists, query atoms and query bonds narrowed across the searched files. */
  query?: QueryCounts;
}

/**
 * Search the files for a structure (`query`: its SMILES, as RDKit writes it). Files that
 * haven't changed since they were last read come from the index; the others are read and
 * put in it. `unit`: the repeat unit of a polymer searched for: "contains" then finds the polymers
 * with the same unit, whatever their ends. `isomer`: its leftOutStereo, for a structure whose SMILES leaves
 * its isomer out: another isomer is then not the same structure, only one that contains it.
 */
export async function searchFiles(files: { path: string; size: number; modified: number }[], query: string, mode: SearchMode, ix: FileIndex, deps: SearchDeps, unit?: string, isomer?: string): Promise<SearchResult> {
  const same = (s: IndexedStructure): boolean => s.smiles === query && !differentIsomers(isomer, s.isomer);
  const out: SearchResult = { hits: [], read: 0, failed: [], stopped: false };
  let done = 0;
  // structures waiting for the 'contains' check: many files' at once, in one call to the engine
  let waiting: { path: string; s: IndexedStructure }[] = [];
  const check = async () => {
    if (!waiting.length) return;
    const list = waiting;
    waiting = [];
    // (a polymer is searched by its repeat unit and its end groups, each on its own: one unit with its ends would be found for butane)
    const inside = unit ? list.map((w) => w.s.unit === unit) : await deps.contains(query, list.map((w) => w.s.parts ?? w.s.smiles!));
    list.forEach((w, i) => {
      const exact = same(w.s);
      // (null: the engine gave no answer for it, so it may hold the query: the file is listed as not searched in full)
      if (!exact && inside[i] == null && !out.failed.some((x) => x.path === w.path)) out.failed.push({ path: w.path, why: 'The chemistry engine gave no answer for one or more of its structures.' });
      if (!(exact || inside[i])) return;
      const h: Hit = { path: w.path, structure: w.s, exact };
      out.hits.push(h);
      deps.hit?.(h);
    });
  };
  let rested = performance.now();
  for (const f of files) {
    // (files that were read before take no time each, but there may be thousands: the window goes on, and Stop is heard)
    if (performance.now() - rested > 50) { await pageTurn(); rested = performance.now(); }
    if (deps.stopped?.()) { out.stopped = true; break; }
    let entry = freshEntry(ix, f);
    // (used now: kept in the index ahead of files not searched lately)
    if (entry) entry.read = Date.now();
    // (a file to read takes a while: what is found so far is shown first)
    else await check();
    if (!entry) {
      try {
        const q: QueryCounts = {};
        const found = await deps.found(await deps.read(f.path), f.path, q);
        const smiles = found.length ? await deps.smiles(found.map((s) => s.molblock)) : [];
        const polymers = await Promise.all(found.map((s, i) => (s.polymer && smiles[i] ? deps.polymer?.(s.polymer).catch(() => undefined) ?? null : null)));
        // (the engine gave no answer for one: as for any other structure, so the file is read again)
        polymers.forEach((p, i) => { if (p === undefined) smiles[i] = undefined; });
        entry = indexEntry(f, found, smiles, Date.now(), polymers);
        if (Object.keys(q).length) entry.query = q;
        // (the engine stopped on some of them: the others are searched, and the file is listed as not
        // read in full and read again next time)
        const missed = found.filter((_, i) => smiles[i] === undefined).length;
        // (one it stopped on may be read another time, but one it stops on twice in a row does so each
        // time: asked at every search, it would restart the engine at every search)
        // (one kept back was counted already when this file was read since the program started: one stop counts once)
        const broken = smiles.flatMap((s, i) => (s === false || s === 0 ? [i] : [])), structures = broken.length;
        const was = ix.files[f.path], known = was && was.size === f.size && was.modified === f.modified ? was.broke : undefined;
        // (the same structure twice in the file: it stopped on the first, and the other was kept back for that)
        const stoppedOn = new Set(found.flatMap((x, i) => (smiles[i] === false ? [x.molblock] : [])));
        const again = (i: number) => stoppedOn.has(found[i].molblock) || !known || was.read < (deps.since ?? 0);
        // (each counted for itself: another one it stops on may still be read)
        const each = Object.fromEntries(broken.map((i) => [i, (known ? (known.each ? known.each[i] ?? 0 : known.times) : 0) + (again(i) ? 1 : 0) || 1]));
        if (structures) entry.broke = { structures, times: Math.min(...Object.values(each)), each: { ...known?.each, ...each } };
        else if (missed && known) entry.broke = known;
        if (missed || entry.broke?.times === 1) entry.error = `The chemistry engine gave no answer for ${ofIts(missed + structures, found.length)}.`;
      } catch (e) {
        entry = { size: f.size, modified: f.modified, read: Date.now(), structures: [], error: e instanceof Error ? e.message : String(e) };
      }
      ix.files[f.path] = entry;
      out.read++;
    }
    if (entry.error) out.failed.push({ path: f.path, why: entry.error });
    else if (entry.broke) out.failed.push({ path: f.path, why: `The chemistry engine stops on ${ofIts(entry.broke.structures, entry.structures.length)}.` });
    if (entry.query) addQueryCounts(out.query ??= {}, entry.query);
    const withSmiles = entry.structures.filter((s) => s.smiles);
    if (mode === 'contains') {
      for (const s of withSmiles) waiting.push({ path: f.path, s });
      if (waiting.length >= CONTAINS_BATCH) await check();
    } else {
      for (const s of withSmiles) {
        if (!same(s)) continue;
        const h: Hit = { path: f.path, structure: s, exact: true };
        out.hits.push(h);
        deps.hit?.(h);
      }
    }
    done++;
    deps.progress?.(done, files.length, f.path);
  }
  await check();
  return out;
}
