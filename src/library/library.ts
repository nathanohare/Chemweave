// Your own library, kept between sessions and shared by every file: references (like Zotero or
// EndNote: collections, tags, PDFs) and compounds (each one's number, structure, names, notes and
// the files it appears in). Both live in one small JSON file, so two computers that keep it in
// the same folder (OneDrive, a lab drive) can both change it: each save merges what is on disk
// with what changed here, item by item, the newer change winning (see mergeLibraries).

import { withoutBom } from '../text/bom';
import { cleanRef, findDuplicate, newRefId, type Reference } from '../document/references';
import type { Contents } from '../model';
import { formulaCharacters } from '../chem/formula';
import { differentIsomers, leftOutStereo } from '../chem/left-out-stereo';

/** A reference in the library: a file's reference plus what only the library keeps. */
export interface LibReference extends Reference {
  /** When it was added and last changed (milliseconds since 1970). */
  added: number;
  modified: number;
  tags?: string[];
  /** The ids of the collections it is in. */
  collections?: string[];
  /** Its PDF, as a name in the library's Attachments. */
  pdf?: string;
  /** Its PubMed id. */
  pmid?: string;
  abstract?: string;
  /** The Zotero item it came from (Sync with Zotero). */
  /** `tags`: Zotero's own tags as last brought in (the others were added here). */
  zotero?: { key: string; version: number; library: string; tags?: string[] };
}

/** Where a compound was seen: a file (by its path, or its name when there is no path) and the number it had there. */
export interface FileMention {
  path: string;
  /** Its compound number there ("12a"), when it had one. */
  label?: string;
  /** When the file was last saved or opened with it in (milliseconds). */
  seen: number;
}

export interface LibCompound {
  /** Never changes: "c-1a2b3c". */
  id: string;
  /** Its compound number ("12a", "S3"). */
  label: string;
  /** Its name (common or systematic). */
  name: string;
  /** Other names: trade names, abbreviations, a CAS number written as a name. */
  synonyms: string[];
  /** RDKit's SMILES (the same structure always gives the same text: how it is matched). A polymer's is a CXSMILES that says which atoms repeat (polymer-smiles.ts). */
  smiles: string;
  /** A polymer's repeat unit, *CC* (its number of units isn't given, so it has no formula or weight): it is searched by this, never by the one unit drawn with its ends. */
  unit?: string;
  /** What a search for a structure inside it reads: that unit and the end groups, apart, as how many units join them isn't known. */
  parts?: string;
  /** The structure as a molfile (for SD files and the chemistry engine). */
  molfile: string;
  /** The structure as it was drawn (abbreviations, layout), to insert it as drawn. */
  drawing?: Contents;
  formula: string;
  /** Molecular weight. */
  mw: number;
  cas: string;
  notes: string;
  tags: string[];
  collections: string[];
  /** The files it appears in, most recent first. */
  files: FileMention[];
  /** NMR spectra kept with it (Save to Library in the NMR section), newest first. */
  spectra?: LibSpectrum[];
  added: number;
  modified: number;
}

/** An NMR spectrum kept with a compound: a peak report as an SI writes it, predicted or measured (pasted). */
export interface LibSpectrum {
  id: string;
  kind: 'predicted' | 'measured';
  /** "1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), …; 13C NMR …" */
  text: string;
  solvent: string;
  saved: number;
  /** How a prediction was made (Fast, Balanced, Accurate). */
  quality?: string;
}

function cleanSpectrum(raw: unknown): LibSpectrum | null {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = str(m.text).trim();
  if (!text) return null;
  const out: LibSpectrum = { id: str(m.id) || stableId('s', m), kind: m.kind === 'measured' ? 'measured' : 'predicted', text, solvent: str(m.solvent).trim(), saved: num(m.saved) };
  if (str(m.quality)) out.quality = str(m.quality);
  return out;
}

export type CollectionKind = 'references' | 'compounds';

/** A named group in the library (Zotero's collections); a collection can sit inside another. */
export interface LibCollection {
  id: string;
  name: string;
  kind: CollectionKind;
  parent?: string;
  modified: number;
  /** A collection brought in from Zotero: the Zotero library it came from (users/123, groups/45). */
  zotero?: string;
}

/** What a library file's lists hold that can't be read as their items, by list. */
export type UnreadItems = Partial<Record<'references' | 'compounds' | 'collections', unknown[]>>;

export interface LibraryData {
  version: 1;
  references: LibReference[];
  compounds: LibCompound[];
  collections: LibCollection[];
  /** What was deleted, and when (so a copy on another computer doesn't bring it back). */
  deleted: Record<string, number>;
  /** Items of the file's lists that can't be read (a compound with no structure, say): written back in their lists as they were. */
  unread?: UnreadItems;
  /** The file's other top-level parts, which this version doesn't know: written back as they were. */
  extra?: Record<string, unknown>;
}

/** The top-level parts of a library file this version reads. */
const KNOWN_PARTS = new Set(['version', 'references', 'compounds', 'collections', 'deleted', 'extra']);

export const emptyLibrary = (): LibraryData => ({ version: 1, references: [], compounds: [], collections: [], deleted: {} });

/** The most files a compound remembers. */
export const MAX_MENTIONS = 50;

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const num = (v: unknown, or = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : or);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).map((s) => s.trim()).filter(Boolean) : []);
const uniq = (xs: string[]): string[] => [...new Set(xs)];

/** A new id starting with `prefix` that none of `taken` has. */
export function newId(prefix: string, taken: Iterable<string> = []): string {
  // (a Set given is used as it is, not copied: one id at a time for thousands of compounds)
  const used = taken instanceof Set ? (taken as Set<string>) : new Set(taken);
  for (;;) {
    const id = `${prefix}-${Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0')}${Math.floor(Math.random() * 0x100).toString(16).padStart(2, '0')}`;
    if (!used.has(id)) return id;
  }
}

/**
 * An id for an item the file gives none: made from what the item holds, so reading the same file
 * again gives the same id (a random one each time made every save's merge keep two copies).
 */
export function stableId(prefix: string, raw: unknown): string {
  const text = JSON.stringify(raw) ?? '';
  // FNV-1a, 32 bits, twice (the second seeded differently): 16 hex digits
  let a = 0x811c9dc5, b = 0x1b873593;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193) >>> 0;
  }
  return `${prefix}-${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

/**
 * Quote tags that contain separators so they survive an edit, including a collection-only edit (a
 * tag that begins with a curly quote too, which would otherwise be read as quoted). Inside the
 * quotes a " is written twice, as in a CSV file; a backslash is just a backslash.
 */
export function formatTags(tags: readonly string[]): string {
  // (a line break in a tag, which only an edited file can give, is written as a space: the one-line
  // Tags box and an SD file's data item can't hold one)
  return tags.map((raw) => raw.replace(/\r\n?|\n/g, ' ')).map((t) => /[,;"]/.test(t) || t.trim() !== t || t.startsWith('“') ? `"${t.replace(/"/g, '""')}"` : t).join(', ');
}

/**
 * Commas, semicolons and newlines (Windows' too) separate tags outside quoted text. Curly quotes
 * (“1,2-addition”, as text pasted from a word processor has them) quote a tag as straight ones do.
 */
export function parseTags(text: string): string[] {
  const fields = text.replace(/\r\n?/g, '\n').match(/[ \t]*(?:"(?:[^"]|"")*"|“[^“”]*”)[ \t]*(?=[,;\n]|$)|[^,;\n]+/g) ?? [];
  return uniq(fields.map((field) => {
    const t = field.trim();
    if (t.startsWith('“') && t.endsWith('”') && t.length > 1) return t.slice(1, -1);
    // (an unfinished quoted tag is kept as typed)
    if (/^"(?:[^"]|"")*"$/.test(t)) return t.slice(1, -1).replace(/""/g, '"');
    return t;
  }).filter(Boolean));
}

/** A library reference from anything (a damaged file, a reference from a document). */
export function cleanLibRef(raw: unknown, now = Date.now()): LibReference {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const given = r.id !== undefined && r.id !== null && r.id !== '' && typeof r.id !== 'object';
  const out: LibReference = { ...cleanRef({ ...(r as Partial<Reference>), ...(given ? {} : { id: stableId('r', r) }) }), added: num(r.added, now), modified: num(r.modified, now) };
  const tags = uniq(strings(r.tags));
  if (tags.length) out.tags = tags;
  const cols = uniq(strings(r.collections));
  if (cols.length) out.collections = cols;
  if (str(r.pdf)) out.pdf = str(r.pdf);
  if (str(r.pmid)) out.pmid = str(r.pmid).trim();
  if (str(r.abstract)) out.abstract = str(r.abstract);
  const z = r.zotero as Record<string, unknown> | undefined;
  if (z && typeof z === 'object' && str(z.key)) out.zotero = { key: str(z.key), version: num(z.version), library: str(z.library), ...(Array.isArray(z.tags) ? { tags: uniq(strings(z.tags)) } : {}) };
  return out;
}

function cleanMention(raw: unknown): FileMention | null {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const path = str(m.path).trim();
  if (!path) return null;
  const out: FileMention = { path, seen: num(m.seen) };
  if (str(m.label).trim()) out.label = str(m.label).trim();
  return out;
}

/** A compound from anything; null when it has no structure. */
export function cleanCompound(raw: unknown, now = Date.now()): LibCompound | null {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const smiles = str(c.smiles).trim(), molfile = str(c.molfile);
  if (!smiles && !molfile.includes('M  END')) return null;
  const drawing = c.drawing as Contents | undefined;
  const files = (Array.isArray(c.files) ? c.files : []).map(cleanMention).filter((m): m is FileMention => !!m);
  return {
    id: str(c.id) || stableId('c', c),
    label: str(c.label).trim(), name: str(c.name).trim(), synonyms: uniq(strings(c.synonyms)),
    smiles, molfile,
    ...(str(c.unit).trim() ? { unit: str(c.unit).trim(), parts: str(c.parts).trim() || str(c.unit).trim() } : {}),
    ...(drawing && typeof drawing === 'object' && Array.isArray(drawing.atoms) && Array.isArray(drawing.bonds) ? { drawing } : {}),
    formula: str(c.formula).trim(), mw: num(c.mw), cas: str(c.cas).trim(), notes: str(c.notes),
    tags: uniq(strings(c.tags)), collections: uniq(strings(c.collections)),
    files: sortMentions(files),
    ...(Array.isArray(c.spectra) && c.spectra.length ? { spectra: c.spectra.map(cleanSpectrum).filter((x): x is LibSpectrum => !!x) } : {}),
    added: num(c.added, now), modified: num(c.modified, now),
  };
}

function cleanCollection(raw: unknown, now = Date.now()): LibCollection | null {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = str(c.name).trim();
  if (!str(c.id) || !name) return null;
  const out: LibCollection = { id: str(c.id), name, kind: c.kind === 'compounds' ? 'compounds' : 'references', modified: num(c.modified, now) };
  if (str(c.parent)) out.parent = str(c.parent);
  if (str(c.zotero)) out.zotero = str(c.zotero);
  return out;
}

/** The library from its file's text (an empty library when there is none or it can't be read: check libraryTextProblem first, or a damaged file is taken for an empty library). */
export function parseLibrary(text: string | null | undefined): LibraryData {
  if (!text) return emptyLibrary();
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(withoutBom(text)) as Record<string, unknown>;
  } catch {
    return emptyLibrary();
  }
  if (!raw || typeof raw !== 'object') return emptyLibrary();
  const deleted: Record<string, number> = {};
  if (raw.deleted && typeof raw.deleted === 'object') for (const [k, v] of Object.entries(raw.deleted as Record<string, unknown>)) if (typeof v === 'number') deleted[k] = v;
  // (two items of one id: one that holds the same, but for its times and the files it was seen in, is
  // the same item twice; one that differs is an item too, and gets an id of its own made from what it
  // holds, the same each time the file is read)
  // (kept once made: a large item is compared with each of thousands that share its id)
  const texts = new Map<object, string>();
  const holds = (x: object): string => {
    let text = texts.get(x);
    if (text === undefined) texts.set(x, text = JSON.stringify({ ...x, added: 0, modified: 0, files: 0 }));
    return text;
  };
  // (and two of one Zotero item are that item twice, the newer kept: a sync puts right what differs)
  const zoteroOf = (x: object): string => { const z = (x as { zotero?: unknown }).zotero as LibReference['zotero'] | undefined; return z && typeof z === 'object' ? `${z.library}\n${z.key}` : ''; };
  const byId = <T extends { id: string; modified: number }>(xs: (T | null)[]): T[] => {
    // (the newest of each Zotero item under each id, the first of those equally new)
    const newest = new Map<string, T>();
    const zoteroKey = (x: T): string => { const z = zoteroOf(x); return z && JSON.stringify([x.id, z]); };
    const ids = new Set<string>();
    for (const x of xs) {
      if (!x) continue;
      ids.add(x.id);
      const z = zoteroKey(x), had = z ? newest.get(z) : undefined;
      if (z && (!had || x.modified > had.modified)) newest.set(z, x);
    }
    const out: T[] = [];
    const counted = (x: T | null): x is T => { const z = x && zoteroKey(x); return !!x && !(z && newest.get(z) !== x); };
    // (of items that share an id, the one that keeps it: the first added, and of those the first by what they
    // hold, not by their order, which another computer's copy of the library can have the other way round: both
    // copies give each the same id, and merged they are two items, not three)
    const first = new Map<string, T>(), shared = new Set<string>();
    // (when what is held twice or more under one id was last changed: the one of them kept is as new as the newest)
    const last = new Map<string, number>();
    const heldKey = (x: T): string => `${x.id}\n${holds(x)}`;
    // (and it was seen in the files of all of them)
    const seenIn = new Map<string, FileMention[]>();
    const filesOf = (x: T): FileMention[] => (x as { files?: FileMention[] }).files ?? [];
    const asNew = (x: T): T => {
      const k = heldKey(x), t = last.get(k) ?? x.modified, files = seenIn.get(k) ?? [];
      return t > x.modified || files.length > filesOf(x).length ? { ...x, modified: t, ...(files.length ? { files: sortMentions(files) } : {}) } : x;
    };
    // (one that doesn't say when it was added is no older than one that does)
    const addedAt = (x: T): number => (x as { added?: number }).added || Infinity;
    for (const x of xs) {
      if (!counted(x)) continue;
      const had = first.get(x.id);
      if (!had) { first.set(x.id, x); continue; }
      shared.add(x.id);
      if (addedAt(x) < addedAt(had) || (addedAt(x) === addedAt(had) && holds(x) < holds(had))) first.set(x.id, x);
    }
    for (const x of xs) {
      if (!counted(x) || !shared.has(x.id)) continue;
      const k = heldKey(x), had = seenIn.get(k);
      last.set(k, Math.max(last.get(k) ?? -Infinity, x.modified));
      if (had) for (const f of filesOf(x)) had.push(f); else seenIn.set(k, [...filesOf(x)]);
    }
    // (what those met so far under a shared id hold: each is written out once, however many share it)
    const met = new Map<string, Set<string>>();
    for (const x0 of xs) {
      if (!counted(x0)) continue;
      if (!shared.has(x0.id)) { out.push(x0); continue; }
      const keeper = first.get(x0.id)!;
      const held = met.get(x0.id) ?? new Set([holds(keeper)]);
      met.set(x0.id, held);
      if (x0 === keeper) { out.push(asNew(x0)); continue; }
      const own = holds(x0);
      if (held.has(own)) continue;
      held.add(own);
      // (once for each that is kept, not for each that holds the same: the files of all of them are put in order there)
      const x = asNew(x0);
      // (one deleted since under the id it had stays deleted)
      if (Object.hasOwn(deleted, x.id) && deleted[x.id] >= x.modified) continue;
      const id = stableId(x.id.slice(0, 1) || 'x', own);
      if (ids.has(id)) continue;
      ids.add(id);
      out.push({ ...x, id });
    }
    return out;
  };
  const unread: UnreadItems = {};
  /** A list's items; what can't be read as one is set apart (unread), never dropped: the next save would take it out of the file. */
  const items = <T extends { id: string; modified: number }>(name: keyof UnreadItems, read: (x: unknown) => T | null): T[] => {
    const list: unknown[] = Array.isArray(raw[name]) ? raw[name] : [];
    const got = list.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? read(x) : null));
    const left = list.filter((_, i) => !got[i]);
    if (left.length) unread[name] = left;
    return byId(got);
  };
  // (parts added by a later version of the same file version are kept, and saved back as they were)
  const extra = Object.fromEntries(Object.entries(raw).filter(([k]) => !KNOWN_PARTS.has(k)));
  // (one with no time of its own is as old as can be, not as new as this reading of the file: a save reads the file
  // again, and what is there would win over the change being saved)
  return {
    version: 1,
    references: items('references', (r) => cleanLibRef(r, 0)),
    compounds: items('compounds', (c) => cleanCompound(c, 0)),
    collections: items('collections', (c) => cleanCollection(c, 0)),
    deleted,
    ...(Object.keys(unread).length ? { unread } : {}),
    ...(Object.keys(extra).length ? { extra } : {}),
  };
}

/** The library file version this app reads and writes (parseLibrary keeps only what it knows of it). */
const LIBRARY_VERSION = 1;

/**
 * Why a library file's text can't be read or saved over (merged with this computer's library and written
 * again), or null when it can: it must be JSON holding a library of a version this app knows, as
 * reading anything else would drop what it holds that the app doesn't know.
 */
export function libraryTextProblem(text: string): string | null {
  let raw: unknown;
  try { raw = JSON.parse(withoutBom(text)); } catch { return 'the file there is damaged, so it was left as it is'; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'the file there is damaged, so it was left as it is';
  const o = raw as Record<string, unknown>;
  // (a version that isn't a number, "1" or null, is a damaged file, not a newer one)
  if (o.version !== undefined && (typeof o.version !== 'number' || !Number.isFinite(o.version))) return 'the file there is damaged, so it was left as it is';
  if (typeof o.version === 'number' && o.version > LIBRARY_VERSION) {
    return 'the file there was saved by a newer version of Chemweave, so it was left as it is (update Chemweave to use it)';
  }
  const lists = ['references', 'compounds', 'collections'];
  if (lists.some((k) => o[k] !== undefined && !Array.isArray(o[k])) || (o.deleted !== undefined && (!o.deleted || typeof o.deleted !== 'object'))) {
    return 'the file there is damaged, so it was left as it is';
  }
  // (an object with none of a library's lists is some other file, not an empty library: this app always
  // writes them, empty ones too. A version number or deleted marks alone, or nothing at all, don't make it one)
  if (!lists.some((k) => o[k] !== undefined)) return 'the file there is not a library, so it was left as it is';
  return null;
}

/** Whether a library file's text can be read and saved over without losing what it holds (libraryTextProblem). */
export function isLibraryText(text: string): boolean {
  return libraryTextProblem(text) === null;
}

export function libraryText(lib: LibraryData): string {
  // (the parts this version doesn't know go back at the top level, after its own)
  // (and the items it couldn't read, at the end of their lists)
  const { extra, unread, ...own } = lib;
  const known = unread ? { ...own, references: [...own.references, ...unread.references ?? []], compounds: [...own.compounds, ...unread.compounds ?? []], collections: [...own.collections, ...unread.collections ?? []] } : own;
  const more = Object.entries(extra ?? {}).filter(([k]) => !KNOWN_PARTS.has(k));
  return JSON.stringify(more.length ? { ...known, ...Object.fromEntries(more) } : known, null, 1);
}

/** Most recently seen first, one per file, at most MAX_MENTIONS. */
export function sortMentions(ms: FileMention[]): FileMention[] {
  const best = new Map<string, FileMention>();
  for (const m of ms) {
    const had = best.get(m.path);
    if (!had || m.seen > had.seen) best.set(m.path, m);
  }
  return [...best.values()].sort((a, b) => b.seen - a.seen).slice(0, MAX_MENTIONS);
}

/**
 * The unread items of two copies of the library together, each once. One with an id is as the first copy
 * has it (the file read from disk, where there is one: it may have been changed there since), and is
 * let go once an item with its id that is no older can be read (put right, by `read`) or it was deleted.
 */
function mergeUnread(a: UnreadItems | undefined, b: UnreadItems | undefined, read: Pick<LibraryData, keyof UnreadItems>, deleted: Record<string, number>): UnreadItems | undefined {
  if (!a && !b) return undefined;
  const out: UnreadItems = {};
  for (const k of ['references', 'compounds', 'collections'] as const) {
    const stamped = (x: unknown): { id: string; modified: number } => {
      const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
      return { id: str(o.id), modified: typeof o.modified === 'number' ? o.modified : 0 };
    };
    const good = new Map(read[k].map((x) => [x.id, x.modified]));
    const first = a?.[k] ?? [];
    const ids = new Set(first.map((x) => stamped(x).id));
    const seen = new Set<string>();
    const all = [...first, ...(b?.[k] ?? []).filter((x) => { const { id } = stamped(x); return !id || !ids.has(id); })].filter((x) => {
      const { id, modified } = stamped(x), t = JSON.stringify(x);
      if (seen.has(t) || (id && ((good.get(id) ?? -Infinity) >= modified || (Object.hasOwn(deleted, id) && deleted[id] >= modified)))) return false;
      return !!seen.add(t);
    });
    if (all.length) out[k] = all;
  }
  return Object.keys(out).length ? out : undefined;
}

/** What to say of the items a library's file holds that can't be read, or ''. */
export function unreadNote(lib: Pick<LibraryData, 'unread'>): string {
  const n = Object.values(lib.unread ?? {}).reduce((sum, list) => sum + (list?.length ?? 0), 0);
  return n ? `${n} item${n === 1 ? '' : 's'} in your library’s file can’t be read, so ${n === 1 ? 'it isn’t' : 'they aren’t'} listed. ${n === 1 ? 'It stays' : 'They stay'} in the file.` : '';
}

/** The owner recorded for a collection brought in from Zotero before libraries were recorded, when its library can't be known. */
export const UNKNOWN_LIBRARY = 'unknown';

type Stamped = { id: string; modified: number };

function mergeList<T extends Stamped>(a: T[], b: T[], deleted: Record<string, number>, both?: (x: T, y: T) => T): T[] {
  const out = new Map<string, T>();
  for (const x of a) out.set(x.id, x);
  for (const y of b) {
    const x = out.get(y.id);
    if (!x) out.set(y.id, y);
    else {
      const newer = y.modified > x.modified ? y : x;
      out.set(y.id, both ? both(newer, newer === y ? x : y) : newer);
    }
  }
  return [...out.values()].filter((x) => !(deleted[x.id] !== undefined && deleted[x.id] >= x.modified));
}

/** The id of a Zotero collection whose key another library's collection has here too. */
export const zoteroLongId = (library: string, id: string): string => `z-${library}-${id.slice(2)}`;

/** The Zotero library a collection is known to come from, when it goes by its short id. */
const shortOwner = (c: LibCollection): string | undefined => (c.zotero && c.zotero !== UNKNOWN_LIBRARY && c.id.startsWith('z-') && !c.id.startsWith(`z-${c.zotero}-`) ? c.zotero : undefined);

/**
 * `lib` with its Zotero collections that `other` has another library's collection under the same id for (two computers,
 * each synced with its own library before it saw the other's) given their long id, but for the library whose name sorts
 * first: which one keeps the short id is the same on both computers. One that goes by its long id in either already does in both.
 */
function apartFrom(lib: LibraryData, other: LibraryData): LibraryData {
  const theirs = new Map(other.collections.map((c) => [c.id, shortOwner(c)]));
  const known = new Set([...lib.collections, ...other.collections].map((c) => c.id));
  const ids = new Map<string, string>();
  for (const c of lib.collections) {
    const own = shortOwner(c), z = theirs.get(c.id);
    if (own && ((z && z < own) || known.has(zoteroLongId(own, c.id)))) ids.set(c.id, zoteroLongId(own, c.id));
  }
  if (!ids.size) return lib;
  const to = (id: string) => ids.get(id) ?? id;
  const moved = <T extends { collections?: string[] }>(x: T): T => (x.collections?.some((id) => ids.has(id)) ? { ...x, collections: x.collections.map(to) } : x);
  return { ...lib, references: lib.references.map(moved), compounds: lib.compounds.map(moved),
    collections: lib.collections.map((c) => (ids.has(c.id) || (c.parent && ids.has(c.parent)) ? { ...c, id: to(c.id), ...(c.parent ? { parent: to(c.parent) } : {}) } : c)) };
}

/** When each collection was deleted: a mark on a short id that a sync made for another library's collection of that key (it has one on that library's long id too) is not this one's. */
function collectionsDeleted(all: LibCollection[], deleted: Record<string, number>): Record<string, number> {
  const out = { ...deleted };
  // (the marks of Zotero collections by the last part of their ids, so each collection looks only at those that can be its key's)
  const lastPart = (id: string) => id.slice(id.lastIndexOf('-') + 1);
  const byEnd = new Map<string, string[]>();
  for (const k of Object.keys(deleted)) if (k.startsWith('z-')) { const e = lastPart(k), had = byEnd.get(e); if (had) had.push(k); else byEnd.set(e, [k]); }
  for (const c of all) {
    const own = shortOwner(c), at = deleted[c.id];
    if (!own || at === undefined) continue;
    const long = zoteroLongId(own, c.id), tail = `-${c.id.slice(2)}`;
    const others = (byEnd.get(lastPart(c.id)) ?? []).some((k) => k !== long && k !== c.id && k.endsWith(tail) && deleted[k] === at);
    if (others) { if (deleted[long] === undefined) delete out[c.id]; else out[c.id] = deleted[long]; }
  }
  return out;
}

/**
 * Two copies of the library made one: every item either has, the newer change of each winning;
 * something deleted in one stays deleted unless it was changed again after. A compound's files
 * come from both (seeing a compound in a file is not a change to it).
 */
export function mergeLibraries(a0: LibraryData, b0: LibraryData): LibraryData {
  const a = apartFrom(a0, b0), b = apartFrom(b0, a0);
  const deleted: Record<string, number> = { ...a.deleted };
  for (const [k, v] of Object.entries(b.deleted)) deleted[k] = Math.max(deleted[k] ?? 0, v);
  const lists = {
    references: mergeList(a.references, b.references, deleted),
    compounds: mergeList(a.compounds, b.compounds, deleted, (newer, older) => ({ ...newer, files: sortMentions([...newer.files, ...older.files]) })),
    collections: mergeList(a.collections, b.collections, collectionsDeleted([...a.collections, ...b.collections], deleted)),
  };
  // (nothing stays in a Zotero collection that is gone from both: its short id may be another library's collection in a third copy)
  const there = new Set(lists.collections.map((c) => c.id)), gone = (id: string) => id.startsWith('z-') && !there.has(id) && Object.hasOwn(deleted, id);
  const out = <T extends { collections?: string[] }>(x: T): T => {
    if (!x.collections?.some(gone)) return x;
    const { collections, ...rest } = x, left = collections.filter((id) => !gone(id));
    return { ...rest, ...(left.length || Array.isArray((x as { files?: unknown }).files) ? { collections: left } : {}) } as T;
  };
  lists.references = lists.references.map(out);
  lists.compounds = lists.compounds.map(out);
  const unread = mergeUnread(a.unread, b.unread, lists, deleted);
  return {
    version: 1,
    ...lists,
    deleted,
    ...(unread ? { unread } : {}),
    // (the parts neither knows: the first's, as it is the file read from disk where there is one)
    ...(a.extra || b.extra ? { extra: { ...b.extra, ...a.extra } } : {}),
  };
}

/**
 * The library changed from `was` to `next`, each change stamped later than what it changes: another computer whose clock is ahead
 * may have stamped that with a time still to come here, and the newer stamp wins as two copies are made one.
 */
export function stampedAfter(was: LibraryData, next: LibraryData): LibraryData {
  let out = next;
  const deleted = (id: string, at: number): void => { if ((out.deleted[id] ?? -Infinity) < at) out = { ...out, deleted: { ...out.deleted, [id]: at } }; };
  const later = <T extends Stamped>(old: readonly T[], now: readonly T[]): T[] | null => {
    if (old === now) return null;
    const had = new Map(old.map((x) => [x.id, x]));
    let changed = false;
    const list = now.map((x) => {
      const o = had.get(x.id), gone = o || !Object.hasOwn(was.deleted, x.id) ? undefined : was.deleted[x.id];
      // (a stamp left as it was is no change to the item: a compound seen in one more file)
      const at = o && o !== x && x.modified < o.modified ? o.modified + 1 : gone !== undefined && gone >= x.modified ? gone + 1 : undefined;
      if (at === undefined) return x;
      changed = true;
      return { ...x, modified: at };
    });
    for (const x of now) had.delete(x.id);
    for (const [id, x] of had) if (Object.hasOwn(next.deleted, id)) deleted(id, x.modified);
    return changed ? list : null;
  };
  const references = later(was.references, next.references), compounds = later(was.compounds, next.compounds), collections = later(was.collections, next.collections);
  return references || compounds || collections ? { ...out, ...(references ? { references } : {}), ...(compounds ? { compounds } : {}), ...(collections ? { collections } : {}) } : out;
}

/** The items changed (with a new time), put in or deleted from `was` to `next`. */
export function changedIds(was: LibraryData, next: LibraryData): string[] {
  const out: string[] = [];
  const add = (old: readonly Stamped[], now: readonly Stamped[]): void => {
    if (old === now) return;
    const had = new Map(old.map((x) => [x.id, x.modified]));
    for (const x of now) { if (had.get(x.id) !== x.modified) out.push(x.id); had.delete(x.id); }
    for (const id of had.keys()) out.push(id);
  };
  add(was.references, next.references); add(was.compounds, next.compounds); add(was.collections, next.collections);
  return out;
}

/**
 * Whether a stamp is dated later than the time given: only a computer whose clock is ahead writes
 * one, so a change made here is taken to have happened first (stampedPast, and a library moved).
 */
export const datedAhead = (at: number, now: number): boolean => at > now;

/**
 * The library here with the items `changed` in it since the last save stamped later than in the copy `there`, where that copy's time
 * is still to come: the computer that wrote it has its clock ahead, so its time says nothing about which change was the last.
 * `seenAt`: the stamps that copy had when this save or move first read it. An item whose stamp is
 * not the one it had then, or that was not there at all, was written while this computer was copying
 * its PDFs or saving: it is a change made just now at that folder, and it is kept whatever its date says.
 */
export function stampedPast(mine: LibraryData, there: LibraryData, changed: ReadonlySet<string>, now = Date.now(), seenAt?: ReadonlyMap<string, number>): LibraryData {
  if (!changed.size) return mine;
  const theirs = new Map<string, number>();
  // (a stamp that is not the one this copy had when it was first read was written while this computer
  // was copying or saving: it is a change made just now, whatever its date, and is never written past)
  const justNow = (id: string, at: number): boolean => seenAt !== undefined && seenAt.get(id) !== at;
  const ahead = (id: string, at: number): void => { if (datedAhead(at, now) && !justNow(id, at) && changed.has(id) && at > (theirs.get(id) ?? 0)) theirs.set(id, at); };
  for (const list of [there.references, there.compounds, there.collections]) for (const x of list) ahead(x.id, x.modified);
  for (const [id, at] of Object.entries(there.deleted)) ahead(id, at);
  if (!theirs.size) return mine;
  const held = new Set<string>();
  const past = <T extends Stamped>(list: T[]): T[] => list.map((x) => { const at = theirs.get(x.id); held.add(x.id); return at === undefined || x.modified > at ? x : { ...x, modified: at + 1 }; });
  const out = { ...mine, references: past(mine.references), compounds: past(mine.compounds), collections: past(mine.collections), deleted: { ...mine.deleted } };
  for (const [id, at] of theirs) if (!held.has(id) && Object.hasOwn(mine.deleted, id)) out.deleted[id] = Math.max(at, out.deleted[id]);
  return out;
}

/** Deleted marks older than this are let go (every copy has seen them by then). */
const FORGET_DELETED_MS = 180 * 24 * 3600 * 1000;

/** The library with deleted marks older than half a year let go. */
export function pruneDeleted(lib: LibraryData, now = Date.now()): LibraryData {
  const deleted = Object.fromEntries(Object.entries(lib.deleted).filter(([, t]) => now - t < FORGET_DELETED_MS));
  return { ...lib, deleted };
}

// ---------------------------------------------------------------- references

/** A library reference for one from a file (a copy: the file keeps its own). */
export function toLibRef(r: Reference, taken: Iterable<string>, now = Date.now()): LibReference {
  const ids = taken instanceof Set ? (taken as Set<string>) : new Set(taken);
  const out = cleanLibRef({ ...r, added: now, modified: now }, now);
  if (ids.has(out.id)) out.id = newRefId(ids);
  // the manager link belongs to the file it came from
  delete out.live;
  return out;
}

/** The plain reference a file keeps (what is copied into a document or presentation). */
export function fileRef(r: LibReference): Reference {
  return cleanRef(r);
}

/**
 * The library's references after the References window changed them as plain references: those
 * kept keep their tags, collections and PDF; changed ones are marked as changed now; new ones
 * are added; the rest are deleted.
 */
export function applyRefList(lib: LibraryData, refs: Reference[], now = Date.now()): LibraryData {
  const old = new Map(lib.references.map((r) => [r.id, r]));
  const same = (a: Reference, b: Reference) => JSON.stringify(cleanRef(a)) === JSON.stringify(cleanRef(b));
  const taken = new Set(old.keys());
  /** Ids given to a reference of the new list: a second one with it is a new reference. */
  const used = new Set<string>();
  const next: LibReference[] = refs.map((r) => {
    const had = used.has(r.id) ? undefined : old.get(r.id);
    used.add(r.id);
    if (!had) {
      const made = toLibRef(r, taken, now);
      taken.add(made.id);
      return made;
    }
    if (same(had, r)) return had;
    // (the fields a reference need not have, its typed-over text and its manager's link, are only the changed one's: one taken away stays away)
    const { typed: _t, live: _l, ...own } = had;
    return { ...own, ...cleanRef(r), modified: now };
  });
  const kept = new Set(next.map((r) => r.id));
  const deleted = { ...lib.deleted };
  for (const r of lib.references) if (!kept.has(r.id)) deleted[r.id] = now;
  return { ...lib, references: next, deleted };
}

/**
 * The library with references deleted from it put back whole (tags, collections, PDF and all), each
 * where it was in the list. Their deleted marks are taken away and they count as changed now, so a
 * copy saved elsewhere while they were gone doesn't delete them again. One still there (by its id, or
 * the same reference by DOI or title and year) is left as it is.
 */
export function restoreRefs(lib: LibraryData, gone: { ref: LibReference; at: number }[], now = Date.now()): LibraryData {
  const have = new Set(lib.references.map((r) => r.id));
  // (one put back meanwhile under another id, the same DOI or title pasted in again, is there already)
  const back = gone.filter((g) => !have.has(g.ref.id) && !findDuplicate(lib.references, g.ref)).sort((a, b) => a.at - b.at);
  if (!back.length) return lib;
  const references = [...lib.references];
  for (const g of back) references.splice(Math.min(g.at, references.length), 0, { ...g.ref, modified: Math.max(now, g.ref.modified) });
  const deleted = { ...lib.deleted };
  for (const g of back) delete deleted[g.ref.id];
  return { ...lib, references, deleted };
}

// ---------------------------------------------------------------- compounds

/** Text to find a compound by: its number, names, formula, CAS number, tags and notes, and its SMILES (a polymer's unit, as its own starts with one unit's between its ends). */
export function compoundText(c: LibCompound): string {
  return [c.label, c.name, ...c.synonyms, c.formula, c.cas, ...c.tags, c.notes, ...(c.unit ? ['polymer', c.unit] : [c.smiles])].join(' ').toLowerCase();
}

/** A compound's name for lists: "12a · ethyl acetate". */
export function compoundTitle(c: LibCompound): string {
  return [c.label, c.name || c.synonyms[0] || formulaCharacters(c.formula) || (c.unit ? 'Polymer' : '')].filter(Boolean).join(' · ') || 'Unnamed compound';
}

/**
 * Of structures with one SMILES, the place of the one that a drawing is: one drawn as the same isomer, else the first that isn't
 * surely another (cisplatin and transplatin, the enantiomers of an allene), or -1. `isomer` gives a molfile's leftOutStereo.
 */
export function sameIsomer(molfiles: readonly string[], molfile: string, isomer: (molfile: string) => string = leftOutStereo): number {
  const mine = isomer(molfile), exact = mine ? molfiles.findIndex((x) => isomer(x) === mine) : -1;
  return exact >= 0 ? exact : molfiles.findIndex((x) => !differentIsomers(mine, isomer(x)));
}

/** leftOutStereo, worked out once for each molfile. */
export function keptIsomers(): (molfile: string) => string {
  const had = new Map<string, string>();
  return (molfile) => { let x = had.get(molfile); if (x === undefined) had.set(molfile, x = leftOutStereo(molfile)); return x; };
}

/** Every compound with this structure (the same SMILES, and not surely another isomer by its molfile): entries added twice, the one compoundBySmiles gives first. */
export function compoundsBySmiles(lib: LibraryData, smiles: string, molfile = ''): LibCompound[] {
  const first = compoundBySmiles(lib, smiles, molfile);
  if (!first) return [];
  const same = lib.compounds.filter((c) => c.smiles === smiles);
  if (same.length < 2) return [first];
  const isomer = keptIsomers();
  // (one that shows no isomer stands for none of those that do, where they are different ones: their data are not one compound's)
  if (!isomer(first.molfile) && !(molfile && isomer(molfile))) {
    const shown = same.map((c) => isomer(c.molfile)).filter((x) => x);
    if (shown.some((x) => differentIsomers(shown[0], x))) return same.filter((c) => !isomer(c.molfile));
  }
  return [first, ...same.filter((c) => c !== first && !differentIsomers(isomer(first.molfile), isomer(c.molfile)) && !(molfile && differentIsomers(isomer(molfile), isomer(c.molfile))))];
}

/** The compound with this structure (the same SMILES, and not surely another isomer by its molfile), if the library has one. */
export function compoundBySmiles(lib: LibraryData, smiles: string, molfile = ''): LibCompound | null {
  if (!smiles) return null;
  const all = lib.compounds.filter((c) => c.smiles === smiles);
  return (molfile && all.length ? all[sameIsomer(all.map((c) => c.molfile), molfile)] : all[0]) ?? null;
}

/**
 * Note that compounds were seen in a file: for each structure found there (by SMILES, and its
 * molfile where given, with the number it had), each library compound with that structure remembers the file. Gives the
 * library unchanged (the same object) when nothing new was learned.
 */
export function noteMentions(lib: LibraryData, path: string, found: { smiles: string; label?: string; molfile?: string }[], now = Date.now()): LibraryData {
  if (!path || !found.length) return lib;
  const bySmiles = new Map<string, typeof found>();
  for (const f of found) { const l = bySmiles.get(f.smiles); if (l) l.push(f); else if (f.smiles) bySmiles.set(f.smiles, [f]); }
  const isomer = keptIsomers();
  let changed = false;
  const compounds = lib.compounds.map((c) => {
    const here = bySmiles.get(c.smiles)?.filter((f) => !f.molfile || !differentIsomers(isomer(f.molfile), isomer(c.molfile)));
    if (!here?.length) return c;
    const label = here.find((f) => f.label)?.label;
    const had = c.files.find((m) => m.path === path);
    // seen again within the hour with the same number: nothing to keep
    if (had && had.label === label && now - had.seen < 3600_000) return c;
    changed = true;
    const m: FileMention = { path, seen: now, ...(label ? { label } : {}) };
    return { ...c, files: sortMentions([m, ...c.files.filter((x) => x.path !== path)]) };
  });
  return changed ? { ...lib, compounds } : lib;
}

/** A file that moved or was renamed: its mentions follow it. */
export function moveMentions(lib: LibraryData, from: string, to: string): LibraryData {
  if (from === to) return lib;
  let changed = false;
  const compounds = lib.compounds.map((c) => {
    if (!c.files.some((m) => m.path === from)) return c;
    changed = true;
    return { ...c, files: sortMentions(c.files.map((m) => (m.path === from ? { ...m, path: to } : m))) };
  });
  return changed ? { ...lib, compounds } : lib;
}

// ---------------------------------------------------------------- collections

/** A collection's name with the collections it sits in: "Projects ▸ Total synthesis". */
export function collectionPath(lib: LibraryData, id: string): string {
  const names: string[] = [];
  const seen = new Set<string>();
  for (let c = lib.collections.find((x) => x.id === id); c && !seen.has(c.id); c = c.parent ? lib.collections.find((x) => x.id === c!.parent) : undefined) {
    seen.add(c.id);
    names.unshift(c.name);
  }
  return names.join(' ▸ ');
}

/** The collections of one kind, as their paths, in order. */
export function collectionsOf(lib: LibraryData, kind: CollectionKind): { id: string; path: string }[] {
  return lib.collections.filter((c) => c.kind === kind).map((c) => ({ id: c.id, path: collectionPath(lib, c.id) })).sort((a, b) => a.path.localeCompare(b.path));
}

/** A collection and those inside it (to show an item in a collection's sub-collection under it too). */
export function collectionAndInside(lib: LibraryData, id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const c of lib.collections) if (c.parent && out.has(c.parent) && !out.has(c.id)) { out.add(c.id); grew = true; }
  }
  return out;
}

/** Every tag used by items of one kind, with how many use it, most used first. */
export function tagsOf(items: { tags?: string[] }[]): [string, number][] {
  const n = new Map<string, number>();
  for (const it of items) for (const t of it.tags ?? []) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
