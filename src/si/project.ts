// An SI project: the folder Chem SI Assistant kept a Supporting Information in, read and
// written here the same way, so folders people already have keep opening.
//
// SI Assistant is archived. Notes in src/si and src/ui/si-* that say what SI Assistant keeps,
// reads, writes or does describe where the file format came from, not a rule to stay compatible
// with that program.
//
//   My SI/
//   ├── project.json        title, authors, settings, the section tree
//   ├── references.json     the bibliography
//   ├── .lock               who has the project open
//   ├── front/              cover text, General Information, their pictures and tables
//   ├── sections/<id>_<slug>/section.json (+ content.txt, procedures/, tables/, images/)
//   │       └── compounds/<id>_<slug>/compound.json, structure.mol, <field>.txt, spectra/, files/
//   ├── trash/              deleted items, restorable (Project ▸ Trash)
//   ├── snapshots/, build/
//
// Every file keeps what this program doesn't know about: each JSON file is kept whole in
// memory and only the values changed here are changed in it, then written back in the same
// layout the folder already uses (pyjson.ts). Nothing here is user interface, so it is tested
// directly (tests/si-project.test.ts).

import { setSuggestion } from './suggestions';
import { tick } from './asked';
import { textBlockName } from './front-layout';
import { sameBytes } from './journal';
import { cloneJson, copyFloats, dumpPyJson, markFloat, parsePyJson } from './pyjson';
import { UNDO_HOLDING, isAppFile, type SiFolder } from './folder';
import { IDS_KEY, newFilename, newId, safeFilename, slugify } from './ids';
import { parseMarkup, writeMarkup } from './markup';
import { withOwnIds, markIds } from './table-ids';
import { squareUp, tableFile } from './tables';
import { GRID_KEYS, TooManyCells, isOneOfTwo, mergeWhole, type Merged, type Told } from './table-merge';
import { CAPTION_KEY, captionFromLine, isCaptionTableId, leadMarkerKept, liftCaptions, storedCaption } from './object-captions';
import { mergeTrees, replaceContents, same, takeOutside } from './outside-change';
import { PREVIEW_FORMAT_FILE, parsePreviewFormats, previewFormatVersion, previewFormatsJson } from './preview-format';
import { DEFAULT_NMR_NUCLEI, DEFAULT_SECTION_FIELDS, emptyValue, fieldDef, isFilled, markAdductTyped, partText, type FieldDef, type FieldEntry } from './fields';
import { MAX_EDITED_CELLS, tableSize } from './tables';
import { checkIds, type IdReport } from './compound-ids';
import { NEW_PROJECT_PER_PAGE, defaultsJson, sectionDefaults, type SpectrumLayout } from './spectra';
import { newProjectStyleLooks, SI_STYLES_FILE, styleLooksJson } from './si-styles';
import { EDIT_KEY, isPlain, pictureEditOf } from './picture-edit';
import { figureKey, ownPlacement, PLACEMENT_KEY, storeOwnPlacement } from './placement';
import { compoundAnchor, emptyFlagFile, FLAGS_FILE, flagFileJson, flagRecord, newFlagId, noteAnchor, parseAnchor, parseFlagFile, sectionAnchor, setOlderApart, threadOf, type FlagFile, type FlagRecord, type FlagThread } from './flag-threads';
import { pushAll } from '../io/min-max';
import { IGNORED, storeSiTypesOff, TYPES_OFF } from './warning-types';

/** A flag or comment as the project lists it (`isFlag` false: a comment only). */
export interface FlagEntry { anchor: string; flag: FlagRecord; resolved: boolean; isFlag: boolean; thread: FlagThread }

/** The Spectra section's name (SI Assistant's spectra.DEFAULT_NAME). */
const SPECTRA_NAME = 'Spectra';
/** The vector copies a text's figure may keep beside its picture, of the same name (the drawing it was pasted as). */
const TEXT_FIGURE_VECTORS = ['cdxml', 'emf', 'pdf', 'cdx'] as const;

/** The project.json format this reads and writes. A newer one opens read-only (it may hold what this would lose). */
export const FORMAT_VERSION = 1;
/** The ID of the Spectra section that opening an older project adds (ensureSpectraSection). */
export const SPECTRA_ID = 's-5bec74a0';
export const PROJECT_FILE = 'project.json';
export const REFERENCES_FILE = 'references.json';
export const SECTIONS_DIR = 'sections';
export const TRASH_DIR = 'trash';
export const SECTION_FILE = 'section.json';
export const COMPOUNDS_DIR = 'compounds';
export const COMPOUND_FILE = 'compound.json';
export const SCHEME_FILE = 'scheme.json';
export const STRUCTURE_FILE = 'structure.mol';
/** Whether a path is a compound's structure. */
export const isStructureFile = (path: string): boolean => path.endsWith(`/${STRUCTURE_FILE}`);
/** A compound's stored files and folders (Store additional files and folders: never printed). */
export const PRIVATE_DIR = 'private';
export const NOTES_FILE = 'notes.txt';
export const TEXT_CONTENT_FILE = 'content.txt';
/** A new general procedure's compound sentence (SI Assistant's). */
export const DEFAULT_GP_SENTENCE = 'Prepared according to {GP} from {starting material} ({scale}).';
export const GP_DIR = 'procedures';
export const LOCK_FILE = '.lock';
export const MAX_SECTION_DEPTH = 3;
const SECTION_SLUG = 20;
const ITEM_SLUG = 14;

/** Section kinds: shown names ("text" sections are Custom, "file" ones Attachment). */
export const TYPE_LABELS: Record<string, string> = { text: 'Custom', file: 'Attachment', data: 'Data', xray: 'X-ray structure', spectra: 'Spectra' };

export type Json = Record<string, unknown>;

export interface SiSection {
  id: string;
  type: string;
  name: string;
  /** Its folder, from the project folder. */
  folder: string;
  /** All of section.json. */
  data: Json;
  /** Data sections: compounds and scheme pages, in order. */
  items: (SiCompound | SiScheme)[];
  /** Custom sections: their sub-sections. */
  children: SiSection[];
  parentId: string | null;
}

export interface SiCompound {
  kind: 'compound';
  id: string;
  folder: string;
  /** All of compound.json: {id, id_override, fields: [{key}], values: {…}, flags: {…}}. */
  data: Json;
  sectionId: string;
  /** Set when it is a compound of a scheme page. */
  schemeId: string | null;
}

export interface SiScheme {
  kind: 'scheme';
  id: string;
  folder: string;
  data: Json;
  sectionId: string;
  children: SiCompound[];
}

export interface SiLock { user: string; computer: string; opened_at: string; session: string }

export class SiProjectError extends Error {}

/** A save not made because another program changed the same thing in the file since it was read here (`path`: that file). */
export class ChangedOutsideError extends SiProjectError {
  constructor(readonly path: string, message: string, /** A text file: what it holds now. */ readonly text: string | null = null, /** Another file: the values changed in both, as that program has them. */ readonly told: ReadonlyMap<string, string> = new Map(), /** What that file holds now can't be read. */ readonly unreadable = false, /** The values this save was refused over (`told` has those of earlier ones as well). */ readonly clashes: readonly string[] = []) { super(message); }
}

/** The files that are kept in memory whole while the project is open, and saved from there. */
const isWatched = (rel: string): boolean => {
  if (rel === REFERENCES_FILE || rel === PROJECT_FILE) return true;
  const at = rel.split('/'), name = at[at.length - 1];
  return at[0] === SECTIONS_DIR && (name === SECTION_FILE ? at.length === 3 : (name === COMPOUND_FILE || name === SCHEME_FILE) && at.length === 5 && at[2] === COMPOUNDS_DIR);
};
/** What of them says which pages there are, in their order. */
const ORDERS: ReadonlySet<string> = new Set(['compound_order', 'children']);
/** Lists of rows without IDs, joined row by row. */
const ROWS: ReadonlySet<string> = new Set(['authors', 'affiliations']);
/** What of them is always written as it is here: what the file is, and what the save itself writes (the tree is put together by treeToSave). */
const MINE: ReadonlySet<string> = new Set(['id', 'type', 'format_version', 'saved_by_version', 'section_tree']);
const REPLY_CHANGED = 'Another program changed or deleted this reply in the project’s folder, so your change was not saved. The page now shows the replies as they are there.';
const FLAG_GONE = 'Another program changed or removed this flag in the project’s folder, so your change was not saved. The page now shows it as it is there.';
const ONE_LINE_END = /\r\n?/g;
const sameText = (a: string, b: string): boolean => a === b || a.replace(ONE_LINE_END, '\n') === b.replace(ONE_LINE_END, '\n');

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** Whether a structure shows a ChemDraw picture. */
const hasChemDraw = (s: Json): boolean => !!s.image_override && s.image_source === 'chemdraw';
/** A structure's ChemDraw picture no longer used; whether it had one. */
function offChemDraw(s: Json): boolean {
  if (!hasChemDraw(s)) return false;
  s.image_override = '';
  s.image_source = '';
  return true;
}
/** Whether a line of a Custom section's text places figure or table `id`, read as the text prints it (its id trimmed, after an !align{…}). */
const placesObject = (line: string, kind: 'figure' | 'table', id: string): boolean => parseMarkup(line)[0][kind] === id;

/** The settings a new project starts with (and that a project missing one of them gets). */
export function defaultSettings(title: string): Json {
  const s: Json = {
    title,
    // each author: {name, affiliations: ["a"], corresponding, email}; each affiliation: {marker, text}
    authors: [],
    affiliations: [],
    journal_style: 'ACS',
    hrms_tolerance_ppm: 5.0,
    auto_nmr_31P: false,
    auto_nmr_11B: false,
    compile_structures: 'pictures',
    format_text: true,
    paste_dpi: 1200,
  };
  markFloat(s, 'hrms_tolerance_ppm');
  return s;
}

/** A compound's fields, values and flags (made when missing). */
export const fieldsOf = (c: SiCompound): FieldEntry[] => {
  if (!Array.isArray(c.data.fields)) c.data.fields = [];
  return c.data.fields as FieldEntry[];
};
export const valuesOf = (c: SiCompound): Json => {
  if (!isObj(c.data.values)) c.data.values = {};
  return c.data.values as Json;
};
export const flagsOf = (c: SiCompound): Record<string, Json> => {
  if (!isObj(c.data.flags)) c.data.flags = {};
  return c.data.flags as Record<string, Json>;
};
/** Whether two files' contents are the same but for empty parts that only reading them here puts in (valuesOf, flagsOf, fieldsOf, as a page is drawn). */
function sameHeld(a: string, b: string): boolean {
  const bare = (s: string): string => JSON.stringify(JSON.parse(s, (k, v: unknown) => (((k === 'values' || k === 'flags') && isObj(v) && !Object.keys(v).length) || (k === 'fields' && Array.isArray(v) && !v.length) ? undefined : v)));
  return a === b || bare(a) === bare(b);
}
export const fieldKeys = (c: SiCompound): string[] => fieldsOf(c).map((e) => e.key);
/**
 * The fields taken off this compound's page on purpose (Chemweave's key `removed_fields` in
 * compound.json, each kept whole so a custom field comes back as it was): Apply Default Fields
 * leaves them off, and adding one back takes it off this list.
 */
export const removedFieldsOf = (c: SiCompound): FieldEntry[] => {
  const own = c.data.removed_fields;
  if (!Array.isArray(own)) return [];
  // (each field once, and never Notes or the Structure, which stay on every page)
  const seen = new Set<string>(['notes', 'structure']);
  return own.filter((e): e is FieldEntry => isObj(e) && typeof e.key === 'string' && !!e.key && !seen.has(e.key) && !!seen.add(e.key));
};
/** The compound's name ("" when it has none). */
export const compoundName = (c: SiCompound): string => {
  const n = valuesOf(c).name;
  return isObj(n) ? partText(n.text).trim() : '';
};
/** The fields taken off the page on purpose that aren't on it now (their values and flags are set aside). */
export const offPage = (c: SiCompound): Set<string> => new Set(removedFieldsOf(c).map((e) => e.key).filter((k) => !fieldKeys(c).includes(k)));
/** The keys of a compound's own flags on fields its page shows (not those set aside with a removed field). */
export const pageFlagKeys = (c: SiCompound): string[] => { const off = offPage(c); return Object.keys(flagsOf(c)).filter((k) => !off.has(k)); };
/** The name the SI prints: none while the Name field is taken off the page on purpose (the name itself is kept). */
export const printedName = (c: SiCompound): string => (!fieldKeys(c).includes('name') && removedFieldsOf(c).some((e) => e.key === 'name') ? '' : compoundName(c));
export const idOverride = (c: SiCompound): string => str(c.data.id_override).trim() || (typeof c.data.id_override === 'number' ? String(c.data.id_override) : '');
/** A section's ID table, as text. */
export const idTableOf = (s: SiSection): string[] => {
  if (!Array.isArray(s.data.id_table)) s.data.id_table = [];
  return (s.data.id_table as unknown[]).map((v) => (v === null || v === undefined ? '' : String(v)));
};
export const defaultFieldsOf = (s: SiSection): FieldEntry[] => {
  if (!Array.isArray(s.data.default_fields)) s.data.default_fields = cloneJson(DEFAULT_SECTION_FIELDS) as FieldEntry[];
  return s.data.default_fields as FieldEntry[];
};
/**
 * The fields new Data sections start with (Chemweave's project setting `default_fields`; the
 * built-in list when the project has no list of its own).
 */
export const projectDefaultFieldsOf = (settings: Json): FieldEntry[] => {
  const own = settings.default_fields;
  // (a list of its own, even an empty one, is kept: only a project without one gets the built-in list)
  if (!Array.isArray(own)) return cloneJson(DEFAULT_SECTION_FIELDS) as FieldEntry[];
  return cloneJson(own.filter((e): e is FieldEntry => isObj(e) && typeof e.key === 'string' && !!e.key)) as FieldEntry[];
};
/**
 * Custom fields taken off a list of default fields, kept so they can be ticked again (Chemweave's
 * key `spare_fields`, on a Data section or in the project's settings).
 */
export const spareFieldsOf = (holder: Json): FieldEntry[] => {
  const own = holder.spare_fields;
  return Array.isArray(own) ? (cloneJson(own.filter((e) => isObj(e) && typeof e.key === 'string' && !!e.key && isObj(e.custom))) as FieldEntry[]) : [];
};
/** Give `o`'s `key` the value it had (`was`, empty for none), at its place in `order`, so the file is written as before. */
export function putBackKey(o: Json, key: string, was: readonly Json[string][], order: readonly string[]): void {
  const gone = !Object.hasOwn(o, key);
  if (!was.length) { delete o[key]; return; }
  // (a file can hold a flag or field named __proto__)
  Object.defineProperty(o, key, { value: was[0], enumerable: true, configurable: true, writable: true });
  // (taken off and put on again, it would come last)
  if (gone) for (const k of [...order.slice(order.indexOf(key) + 1).filter((x) => Object.hasOwn(o, x)), ...Object.keys(o).filter((x) => !order.includes(x))].filter((x) => x !== '__proto__')) { const v = o[k]; delete o[k]; o[k] = v; }
}
const storeSpare = (holder: Json, spare: FieldEntry[] | undefined): void => {
  if (!spare) return;
  if (spare.length) holder.spare_fields = cloneJson(spare); else delete holder.spare_fields;
};
/** An X-ray structure printed right under the compound it shows (SiProject.anchored), so not one of the tree's sections. */
export const isAnchored = (s: SiSection): boolean => s.type === 'xray' && !!s.data.anchored && !!str(s.data.compound);
/** Every compound of a Data section in order (those of its scheme pages too): IDs follow this order. */
export const compoundsOf = (s: SiSection): SiCompound[] => s.items.flatMap((i) => (i.kind === 'scheme' ? i.children : [i]));

const join = (...parts: string[]): string => parts.filter(Boolean).join('/');
const parentOf = (rel: string): string => rel.slice(0, Math.max(0, rel.lastIndexOf('/')));
const nameOf = (rel: string): string => rel.slice(rel.lastIndexOf('/') + 1);
/** Whether a record's file names a file in its folder: not empty, not the folder itself or one above it (a hand-edited or damaged record). */
export const isFileName = (rel: string): boolean => !!rel.trim() && !rel.split(/[\\/]/).some((x) => /^[\s.]*$/.test(x));
/** A name without the spaces and dots at its end, which Windows leaves off ("section.json." is section.json there). */
export const bareName = (x: string): string => { let n = x.length; while (n && /[\s.]/.test(x[n - 1])) n--; return x.slice(0, n); };
/** Whether a record's file names one added to its section (a figure's picture, an X-ray structure's CIF): not the section's own files (section.json, content.txt) or folders (its tables, compounds and general procedures). */
export const isSectionAttachment = (rel: string): boolean => {
  // (a doubled slash is one, as the folder reads it)
  const one = rel.replace(/[\\/]+/g, '/');
  const at = one.trim().toLowerCase().split('/').map(bareName);
  return isFileName(one) && ![SECTION_FILE, TEXT_CONTENT_FILE, 'tables', COMPOUNDS_DIR, GP_DIR].includes(at[0]);
};

/** The picture files a figure's entry names: the one it shows, and those its crop and rotation are from. */
const picturesOf = (entry: unknown): string[] => {
  if (!isObj(entry)) return [];
  const r = isObj(entry[EDIT_KEY]) ? (entry[EDIT_KEY] as Json) : {};
  return [entry.file, r.original, r.copy].filter((x): x is string => typeof x === 'string' && !!x);
};
/** X-ray structures under one compound in the order they print: their anchor_order, then their names. */
const anchorOrder = (s: SiSection): number => (Number.isSafeInteger(s.data.anchor_order) ? (s.data.anchor_order as number) : 0);
/** `x` in `list` again, after the nearest of those before it in `was` that is still there; when none is, before the nearest of those after it, or first. */
const putAfter = <T>(list: T[], was: readonly T[], x: T): void => {
  const i = was.indexOf(x), there = (y: T) => list.includes(y), before = was.slice(0, i).reverse().find(there), next = before === undefined ? was.slice(i + 1).find(there) : undefined;
  list.splice(before !== undefined ? list.indexOf(before) + 1 : next !== undefined ? list.indexOf(next) : 0, 0, x);
};
/**
 * `x` in `list` among those it stood between (`siblings`: their IDs then, with its own): others can have been moved, put in or taken out
 * since. Where none of them is there, or it isn't known, at the number `at` it had (null: at the end).
 */
export function putAmong<T>(list: T[], x: T, idOf: (x: T) => string, siblings: readonly string[], at: number | null): void {
  const id = idOf(x), was = siblings.map((y) => (y === id ? x : list.find((z) => idOf(z) === y)));
  if (siblings.includes(id) && was.some((y) => y !== undefined && y !== x)) putAfter<T | undefined>(list, was, x);
  else list.splice(at === null ? list.length : Math.max(0, Math.min(at, list.length)), 0, x);
}
const byAnchorOrder = (a: SiSection, b: SiSection): number => anchorOrder(a) - anchorOrder(b) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** Files written for a change that could not be saved yet: each with what was written, as another program can write one meanwhile. */
export type Made = [path: string, bytes: Uint8Array][];

/** Take a change of a scheme page's boxes (`from` → `to`, the page as it was before) out of it again; what another program changed there, taken in by a save meanwhile, stays. */
function undoEditor(k: SiScheme, to: Json[string], from: Json[string]): void {
  takeOutside({ editor: to }, k.data, { ...k.data, editor: from });
}

export class SiProject {
  settings: Json = {};
  /** The top level of the section tree. */
  top: SiSection[] = [];

  /**
   * Note which pages of a PDF could not be drawn (`failed`, numbered from 1, minus the
   * number for a page drawn without a picture on it that could not be read;
   * 'all' when the PDF could not be read at all) when its first `drawn` pages were drawn. A
   * `partial` drawing (the Live Preview, which draws only the first page) leaves what an earlier,
   * fuller drawing found about the pages after those; a full one says it all.
   */
  noteUndrawnPages(compoundId: string, field: string, file: string, failed: readonly number[] | 'all', drawn: number, partial = false): void {
    // (compoundId: whose PDF it is, as undrawnPages keys it)
    const key = `${field}\n${file}`;
    const mine = this.undrawnPages.get(compoundId);
    const was = mine?.get(key);
    // (an empty list: the whole file can't be drawn)
    const now = failed === 'all' ? [] : [...new Set([...failed, ...(partial && was ? was.filter((n) => Math.abs(n) > drawn) : [])])].sort((a, b) => Math.abs(a) - Math.abs(b));
    const keep = failed === 'all' || now.length > 0;
    if (keep ? was !== undefined && now.join() === was.join() : was === undefined) return;
    if (keep) {
      if (mine) mine.set(key, now); else this.undrawnPages.set(compoundId, new Map([[key, now]]));
    } else {
      mine!.delete(key);
      if (!mine!.size) this.undrawnPages.delete(compoundId);
    }
    this.onUndrawnPages?.(compoundId);
  }

  /**
   * Forget what was found about drawing a compound's (or section's) PDFs: one file of a field (taken
   * off), or every file not in `keep` (field "\n" file; a full compile drew all of them again).
   */
  forgetUndrawnPages(compoundId: string, which: { field: string; file: string } | { keep: ReadonlySet<string> }): void {
    const mine = this.undrawnPages.get(compoundId);
    if (!mine) return;
    let changed = false;
    for (const key of [...mine.keys()]) {
      const drop = 'keep' in which ? !which.keep.has(key) : key === `${which.field}\n${which.file}`;
      if (drop) { mine.delete(key); changed = true; }
    }
    if (!mine.size) this.undrawnPages.delete(compoundId);
    if (changed) this.onUndrawnPages?.(compoundId);
  }
  /** X-ray structures shown under a compound (not in the tree): compound id → them. */
  anchored = new Map<string, SiSection[]>();
  references: Json[] = [];
  /** Problems found reading the project, said once when it opens. */
  warnings: string[] = [];
  /** What a change left undone that did not stop it (a file that would not go to the Trash), to say once: the SI page takes them after each change. */
  leftUndone: string[] = [];
  /** How many changes were not saved: over another program's (ChangedOutsideError), or by a page with saves of its own (Cover Page, tables, figures, attachments). */
  refusals = 0;
  /** Warnings attached when the project was opened (such as files renamed on unpack) that stay across reload(). */
  private stickyWarnings: string[] = [];

  /** Record a warning that stays across reload() (such as files renamed when a project file was unpacked). */
  addOpenWarning(warning: string): void {
    if (!this.stickyWarnings.includes(warning)) this.stickyWarnings.push(warning);
    if (!this.warnings.includes(warning)) this.warnings.push(warning);
  }
  /** Take such a warning off again: what it told of is over (another person's changes have arrived since). */
  dropOpenWarning(warning: string): void {
    this.stickyWarnings = this.stickyWarnings.filter((x) => x !== warning);
    this.warnings = this.warnings.filter((x) => x !== warning);
  }
  /** Chemweave's additions to the flags (flag-threads.ts): replies, resolved flags, flags on section headings. */
  flagFile: FlagFile = emptyFlagFile();
  /** chemweave-flags.json is there but can't be read: shown empty and never written over. */
  flagFileUnread = false;
  /** Compound text files that are there but could not be read: shown empty and never written over. */
  unreadTexts = new Set<string>();
  /**
   * Pages of PDFs that could not be drawn, found when they were last drawn (Compile or the Live
   * Preview, which print a box in their place): a compound's attached PDFs (spectra, other
   * attachments, HRMS reports, a picture of its structure) under its id, and the PDFs placed as
   * figures, table pictures or an Attachment section's file under the section's id (or 'general'
   * for General Information), with the field 'figure', 'table' or 'file'. Id → "field\nfile" → the
   * page numbers (minus the number: drawn, but without a picture on it; none: the file can't be read at all). Worked out again each time, never saved.
   */
  readonly undrawnPages = new Map<string, Map<string, number[]>>();
  /** Told when undrawnPages changes, with the compound's or section's id (the SI page checks it again). */
  onUndrawnPages: ((compoundId: string) => void) | null = null;
  savedFormat = FORMAT_VERSION;
  savedBy = '';
  readOnly = false;
  /** Several people can have it open at once (working on it with others is on): it has no lock file. */
  isShared = false;
  lock: SiLock | null = null;
  /** The texts of compounds' rich-text fields, as last read or written: file → text. */
  private texts = new Map<string, string>();
  /** Files that are there (structure.mol, texts), as last read or written. */
  private present = new Set<string>();
  /** Items whose JSON couldn't be read: kept in the saved orders until they can be (id → folder). */
  private skipped = new Map<string, string>();
  private savedTree: unknown[] = [];
  /** Keys project.json had, in its order, that are not settings. */
  private programVersion: string;
  /** Pages and sections sent to the Trash: a late save of one (a lookup that finishes afterwards) must not make its folder again. */
  private gone = new WeakSet<object>();
  /** Made read-only by stopSaving while open: its changes so far are still its own, to be saved or kept (not one opened read-only). */
  stoppedSaving = false;
  /** Pages, sections and scheme pages from before the project was read again (reloadNow): never saved. */
  private replaced = new WeakSet<object>();
  /** Goes up each time the project is read again: its sections, pages and compounds are new objects from then on (the ones from before must not be saved). */
  revision = 0;
  /** Why the project became read-only while open (the lock was taken over, or the folder moved); '' otherwise. */
  lostWhy = '';
  /** Told when the project becomes read-only while open, with what to tell the person. */
  onReadOnly: ((message: string) => void) | null = null;
  private lockChecked = 0;
  /** JSON files being read ahead while the project opens: file → its text (or why not). */
  private ahead = new Map<string, Promise<{ text: string | null } | { why: string }>>();
  /** Changes to the project's structure (adding, moving, deleting pages and sections, reading it again) run one at a time. */
  private chain: Promise<unknown> = Promise.resolve();

  private busy = false;
  private overtaken = false;
  private exclusive<T>(f: () => Promise<T>): Promise<T> {
    const g = async (): Promise<T> => {
      this.busy = true;
      // (a newer file format found on the way: read-only once what was done is put back)
      try { return await f(); } finally { this.busy = false; if (this.overtaken) this.readOnlyNow(this.newerFormatSaid()); }
    };
    const run = this.chain.then(g, g);
    this.chain = run.catch(() => {});
    return run;
  }

  /**
   * The project file (.chemsi) it is saved in, when it is one (its folder is then a working copy
   * of the file, packed back into it on Save: si/packed.ts); null for a project folder, or one
   * not saved as a file yet.
   */
  file: string | null = null;
  /** The project file's name when there is no path to show: the web version knows a file by its name only. */
  fileName: string | null = null;
  /** Who is working on it, for flags, comments and the trash when there is no lock to say (the web version: the name in Edit ▸ Settings). */
  authorName: () => string = () => '';
  /** The name edits are recorded under: the lock's user, else the author's name. */
  private get who(): string { return this.lock?.user || this.authorName(); }
  /** Who a record (a flag, a comment, a dismissal, a deletion) says made it: never blank, so a record of a project with no name set (the web version before Edit ▸ Settings has one) still names someone. */
  /** Who decides, flags or deletes here. */
  get byName(): string { return this.who || 'Unnamed'; }
  /** What the project is known by (linked documents, open tabs): its file, else its folder. */
  get key(): string { return this.file ?? this.folder.where; }

  private constructor(readonly folder: SiFolder, programVersion: string) {
    this.programVersion = programVersion;
  }

  /** Open the project in `folder`. */
  static async open(folder: SiFolder, opts: { readOnly?: boolean; programVersion?: string } = {}): Promise<SiProject> {
    const p = new SiProject(folder, opts.programVersion ?? '');
    p.readOnly = !!opts.readOnly;
    await p.read();
    // every change to the folder first asks this project whether it may still be made (see guard)
    if (!p.readOnly) {
      let disk: SiFolder = folder;
      while ((disk as { inner?: SiFolder }).inner) disk = (disk as unknown as { inner: SiFolder }).inner;
      if ('beforeChange' in disk) disk.beforeChange = () => p.guard();
    }
    return p;
  }

  /** Make a new, empty project in `folder` (which should be empty). */
  static async create(folder: SiFolder, title: string, opts: { programVersion?: string } = {}): Promise<SiProject> {
    if (!title.trim()) throw new SiProjectError('Enter a project name.');
    if (await folder.exists(PROJECT_FILE)) throw new SiProjectError(`There is an SI project in ${folder.where} already: open it instead.`);
    const settings = defaultSettings(title.trim());
    // a new project prints two spectra on a page (as SI Assistant's): carried into the Spectra section when it is added
    settings.spectra_per_page = NEW_PROJECT_PER_PAGE;
    const out: Json = { format_version: FORMAT_VERSION, saved_by_version: opts.programVersion ?? '', ...settings, section_tree: [] };
    copyFloats(settings, out);
    await folder.writeText(PROJECT_FILE, dumpPyJson(out));
    await folder.writeText(REFERENCES_FILE, dumpPyJson([]));
    // Project Settings ▸ Styles ▸ Use for New SI Projects
    const looks = newProjectStyleLooks();
    if (Object.keys(looks).length) await folder.writeText(SI_STYLES_FILE, styleLooksJson(looks));
    return SiProject.open(folder, opts);
  }

  /** Whether project.json was saved by a newer format than this reads (it is then opened read-only). */
  get newerFormat(): boolean { return this.savedFormat > FORMAT_VERSION; }

  get title(): string { return str(this.settings.title) || nameOf(this.folder.where.replace(/\\/g, '/')) || 'SI Project'; }

  private async readJson(rel: string): Promise<{ ok: true; data: unknown } | { ok: false; why: string }> {
    let text: string | null;
    const early = this.ahead.get(rel);
    if (early) {
      this.ahead.delete(rel);
      const got = await early;
      if ('why' in got) return { ok: false, why: got.why };
      text = got.text;
    } else {
      try {
        text = await this.folder.readText(rel);
      } catch (e) {
        return { ok: false, why: `could not be read (${e instanceof Error ? e.message : String(e)})` };
      }
    }
    if (text === null) {
      // (no reference list yet: one that another program makes meanwhile is joined with, not saved over)
      if (rel === REFERENCES_FILE) this.absent.add(rel);
      return { ok: true, data: undefined };
    }
    try {
      const data = parsePyJson(text);
      if (isWatched(rel)) this.known.set(rel, JSON.stringify(data));
      return { ok: true, data };
    } catch {
      return { ok: false, why: 'could not be read (corrupted or manually edited)' };
    }
  }

  /**
   * Read the whole project again from its files. Everything is read first and only then replaces
   * what is in memory, so a failure part-way changes nothing (and nothing sees a half-read project).
   */
  reload(): Promise<void> { return this.exclusive(() => this.reloadNow()); }

  /** `put` writes others' changes into the project's files (a shared project, share/live.ts); when it did (true), the project is read again before anything else changes it. */
  takeIn(put: () => Promise<boolean>): Promise<boolean> {
    return this.exclusive(async () => {
      if (!(await put())) return false;
      await this.reloadNow();
      return true;
    });
  }

  private async reloadNow(): Promise<void> {
    this.revision++;
    const fresh = new SiProject(this.folder, this.programVersion);
    fresh.readOnly = this.readOnly;
    await fresh.read();
    // (what was in memory is replaced: a change still holding one of its old pages, sections or scheme pages
    // is refused, never saved over what was read, checkThere)
    for (const x of [...this.sections, ...[...this.anchored.values()].flat()]) {
      this.replaced.add(x);
      for (const i of x.items) { this.replaced.add(i); if (i.kind === 'scheme') for (const c of i.children) this.replaced.add(c); }
    }
    this.settings = fresh.settings;
    this.top = fresh.top;
    this.anchored = fresh.anchored;
    this.references = fresh.references;
    this.refsUnread = fresh.refsUnread;
    this.flagFile = fresh.flagFile;
    this.flagsChanged();
    this.flagFileUnread = fresh.flagFileUnread;
    this.unreadTexts = fresh.unreadTexts;
    this.warnings = [...fresh.warnings, ...this.stickyWarnings.filter((w) => !fresh.warnings.includes(w))];
    this.savedFormat = fresh.savedFormat;
    this.savedBy = fresh.savedBy;
    // (never writable again here: the lock may have been found lost while the folder was read)
    this.readOnly = this.readOnly || fresh.readOnly;
    this.texts = fresh.texts;
    this.known = fresh.known;
    this.absent = fresh.absent;
    this.refused = new Map();
    this.wrote = new Map();
    this.unlisted = new WeakMap();
    this.told = new Map();
    this.agreed = new Map();
    this.keptWrites = new Map();
    this.outside = false;
    this.shownTree = null;
    this.treeRead = fresh.treeRead;
    this.present = fresh.present;
    this.skipped = fresh.skipped;
    this.savedTree = fresh.savedTree;
    // (and again once the new compounds are in: a change started while the folder was being read saw the
    // first count with the old compounds still there, and is refused too, never saved over the new ones)
    this.revision++;
  }

  /**
   * What is in memory may no longer match the files, and couldn't be read again (`why` says so): nothing
   * more is saved, as when the lock is lost, so a later save can't write it.
   */
  stopSaving(why: string): void {
    if (this.readOnly) return;
    this.stoppedSaving = true;
    this.readOnlyNow(why);
  }
  /** Read-only from here on, and the person is told why. */
  private readOnlyNow(why: string): void {
    if (this.readOnly) return;
    this.readOnly = true;
    this.lostWhy = why;
    this.onReadOnly?.(why);
  }

  private async read(): Promise<void> {
    const got = await this.readJson(PROJECT_FILE);
    if (!got.ok) throw new SiProjectError(`${PROJECT_FILE} ${got.why}.`);
    if (got.data === undefined) throw new SiProjectError(`This folder is not an SI project (no ${PROJECT_FILE} found): ${this.folder.where}`);
    if (!isObj(got.data)) throw new SiProjectError(`${PROJECT_FILE} could not be read: it does not hold the project's settings.`);
    const raw = { ...got.data };
    let tree = raw.section_tree;
    const order = raw.section_order;
    delete raw.section_tree;
    delete raw.section_order;
    if (!Array.isArray(tree)) tree = Array.isArray(order) ? order.filter((x): x is string => typeof x === 'string').map((id) => ({ id })) : [];
    const fv = Number(raw.format_version);
    this.savedFormat = Number.isFinite(fv) && fv >= 1 ? Math.floor(fv) : 1;
    this.savedBy = str(raw.saved_by_version);
    delete raw.format_version;
    delete raw.saved_by_version;
    const defaults = defaultSettings(nameOf(this.folder.where.replace(/\\/g, '/')));
    const settings: Json = { ...defaults, ...raw };
    // (a value the file has keeps its own form: 5 stays 5, 5.0 stays 5.0)
    if (!('hrms_tolerance_ppm' in raw)) copyFloats(defaults, settings);
    copyFloats(got.data, settings);
    if (typeof settings.journal_style !== 'string') settings.journal_style = 'ACS';
    this.warnings = [];
    this.skipped = new Map();
    this.texts = new Map();
    this.unreadTexts = new Set();
    this.present = new Set();
    const files = await this.folder.list(SECTIONS_DIR, ['json', 'txt', 'mol'], (why) => {
      if (why.includes('unreadable')) this.warnings.push(`Something in the ${SECTIONS_DIR} folder could not be read just now, so compounds or texts may be missing here. They are still in the folder: reload the project (Project ▸ Reload Project) before changing it.`);
      if (why.includes('device')) this.warnings.push(`Files or folders in the ${SECTIONS_DIR} folder with a name Windows keeps for a device (such as NUL or AUX) are not shown. They are still in the folder.`);
      if (why.includes('link')) this.warnings.push(`Links in the ${SECTIONS_DIR} folder to files or folders elsewhere are not followed, so the compounds or texts they point to are not shown. The links are still in the folder.`);
      if (why.some((w) => w !== 'unreadable' && w !== 'device' && w !== 'link')) this.warnings.push(`The ${SECTIONS_DIR} folder holds more than Chemweave lists, so some compounds or texts are not shown. They are still in the folder.`);
    });
    for (const f of files) this.present.add(f);
    // the sections', compounds' and scheme pages' files are all asked for at once, then read in order
    this.ahead = new Map();
    for (const f of files) {
      if (!/\/(section|compound|scheme)\.json$/.test(f)) continue;
      this.ahead.set(f, this.folder.readText(f).then((text) => ({ text }), (e: unknown) => ({ why: `could not be read (${e instanceof Error ? e.message : String(e)})` })));
    }
    let top: SiSection[];
    try {
      top = await this.loadSections(tree as unknown[], files);
    } finally {
      this.ahead = new Map();
    }
    const refs = await this.readJson(REFERENCES_FILE);
    if (!refs.ok) this.warnings.push(`${REFERENCES_FILE} ${refs.why}; the reference list is shown empty and is not saved over.`);
    // (a file that holds something other than a list of references, one reference on its own, null
    // or a list with an entry that isn't one, is kept as it is too: adding a reference would
    // otherwise write a list over it, or one without those entries)
    const notList = refs.ok && refs.data !== undefined && !(Array.isArray(refs.data) && refs.data.every(isObj));
    // (a list with a bad entry in it still gives its good ones, which are listed and cited)
    const partly = notList && Array.isArray(refs.data) && refs.data.some(isObj);
    if (notList) this.warnings.push(partly ? `${REFERENCES_FILE} has an entry that isn’t a reference; the others are listed, and the file is not saved over.` : `${REFERENCES_FILE} is not a list of references; the reference list is shown empty and is not saved over.`);
    this.references = refs.ok && Array.isArray(refs.data) ? refs.data.filter(isObj) : [];
    this.refsUnread = !refs.ok ? 'could not be read when the project opened' : partly ? 'has an entry that isn’t a reference' : notList ? 'is not a list of references' : '';
    const flagText = await this.folder.readText(FLAGS_FILE).catch(() => undefined);
    const flagFile = flagText === undefined ? null : parseFlagFile(flagText);
    this.flagFile = flagFile ?? emptyFlagFile();
    this.flagFileUnread = !flagFile;
    if (!flagFile) this.warnings.push(`${FLAGS_FILE} could not be read; flag replies and resolved flags are shown empty and are not saved over.`);
    // the compounds' texts are small: read now, so whether each is filled in is known
    // (only those directly in a compound's folder: a .txt attached in its spectra/, hrms/ or private/ is a file of its own)
    const inCompound = (f: string): boolean => {
      const at = f.lastIndexOf(`/${COMPOUNDS_DIR}/`);
      return at >= 0 && f.slice(at + COMPOUNDS_DIR.length + 2).split('/').length === 2;
    };
    // (any case: an unreadable procedure.TXT is guarded as procedure.txt is, on a disk that doesn't tell them apart)
    const textFiles = files.filter((f) => f.toLowerCase().endsWith('.txt') && inCompound(f));
    const readTexts = await Promise.all(textFiles.map(async (f): Promise<{ ok: true; f: string; text: string } | { ok: false; f: string; why: string }> => {
      try { return { ok: true, f, text: (await this.folder.readText(f)) ?? '' }; }
      catch (e) { return { ok: false, f, why: e instanceof Error ? e.message : String(e) }; }
    }));
    for (const r of readTexts) {
      if (r.ok) this.texts.set(r.f, r.text);
      else { this.unreadTexts.add(r.f.toLowerCase()); this.warnings.push(`${r.f} could not be read (${r.why}), so it is shown empty and will not be overwritten.`); }
    }
    this.settings = settings;
    this.top = top;
    this.savedTree = cloneJson(tree as unknown[]);
    this.treeRead = this.treeJson(top);
    if (this.newerFormat) {
      this.readOnly = true;
      this.warnings.unshift(this.newerFormatSaid());
    }
  }
  /** Why references.json is not saved over ('' when it is read): as said when the project opened. */
  private refsUnread = '';
  /** Why no reference can be added, changed or taken off, in a sentence; '' when one can. */
  get referencesHeld(): string { return this.refsUnread && `${REFERENCES_FILE} ${this.refsUnread}, so it is not saved over. Repair it, then reopen the project.`; }

  private async loadSections(tree: unknown[], files: string[]): Promise<SiSection[]> {
    const found = new Map<string, SiSection>();
    const sectionFiles = files.filter((f) => f.split('/').length === 3 && f.endsWith('/' + SECTION_FILE));
    for (const f of sectionFiles) {
      const folder = parentOf(f);
      const got = await this.readJson(f);
      const fid = nameOf(folder).split('_')[0];
      if (!got.ok || !isObj(got.data)) {
        this.skipped.set(fid, folder);
        this.warnings.push(`${nameOf(folder)}/${SECTION_FILE} ${got.ok ? 'does not hold what was expected' : got.why}. It is not shown, but keeps its place: repair it, then reopen the project.`);
        continue;
      }
      const data = got.data;
      for (const k of ['id', 'name', 'type']) if (data[k] !== undefined && data[k] !== null && typeof data[k] !== 'string') data[k] = String(data[k]);
      cleanSection(data, nameOf(folder), this.warnings);
      let sid = str(data.id);
      if (!sid) sid = data.id = fid;
      if (found.has(sid)) { this.warnings.push(`Two section folders share the ID ${sid}; ${nameOf(folder)} is not shown.`); continue; }
      const s: SiSection = { id: sid, type: str(data.type) || 'text', name: typeof data.name === 'string' ? data.name : nameOf(folder), folder, data, items: [], children: [], parentId: null };
      if (s.type === 'data') s.items = await this.loadItems(s, files);
      found.set(sid, s);
    }
    // X-ray structures under a compound sit there; one whose compound is gone goes in the tree
    const compounds = new Set([...found.values()].filter((s) => s.type === 'data').flatMap((s) => compoundsOf(s).map((c) => c.id)));
    this.anchored = new Map();
    for (const s of [...found.values()].sort(byAnchorOrder)) {
      if (s.type !== 'xray' || !s.data.anchored) continue;
      const cid = str(s.data.compound);
      if (cid && compounds.has(cid)) {
        this.anchored.set(cid, [...(this.anchored.get(cid) ?? []), s]);
        found.delete(s.id);
      // (one that shows no compound now goes under the one chosen for it next, as in followCompound)
      } else if (cid) s.data.anchored = false;
    }
    const top = this.placeTree(tree, found, 1, null);
    // folders not in the saved tree (added by a sync) go at the end
    for (const s of found.values()) { s.parentId = null; top.push(s); }
    return top;
  }

  /** One level of the section tree; sub-sections that can't be where they were saved go after their parent. */
  private placeTree(nodes: unknown[], found: Map<string, SiSection>, depth: number, parent: SiSection | null): SiSection[] {
    const out: SiSection[] = [];
    for (let node of Array.isArray(nodes) ? nodes : []) {
      if (typeof node === 'string') node = { id: node };
      if (!isObj(node)) continue;
      const kids = Array.isArray(node.children) ? node.children : [];
      const id = str(node.id);
      const s = id ? found.get(id) : undefined;
      if (!s) { pushAll(out, this.placeTree(kids, found, depth, parent)); continue; }
      found.delete(id);
      s.parentId = parent?.id ?? null;
      out.push(s);
      if (s.type === 'text' && depth < MAX_SECTION_DEPTH) s.children = this.placeTree(kids, found, depth + 1, s);
      else { s.children = []; pushAll(out, this.placeTree(kids, found, depth, parent)); }
    }
    return out;
  }

  private async loadItems(s: SiSection, files: string[]): Promise<(SiCompound | SiScheme)[]> {
    const base = join(s.folder, COMPOUNDS_DIR) + '/';
    const read = async (json: string): Promise<Map<string, [string, Json]>> => {
      const out = new Map<string, [string, Json]>();
      for (const f of files.filter((x) => x.startsWith(base) && x.slice(base.length).split('/').length === 2 && x.endsWith('/' + json))) {
        const folder = parentOf(f);
        const fid = nameOf(folder).split('_')[0];
        const got = await this.readJson(f);
        if (!got.ok || !isObj(got.data)) {
          this.skipped.set(fid, folder);
          this.warnings.push(`${s.name} ▸ ${nameOf(folder)}/${json} ${got.ok ? 'does not hold what was expected' : got.why}. It is not shown, and the compound IDs after it may be shifted, until it can be read: repair it, then reopen the project.`);
          continue;
        }
        let id = str(got.data.id);
        if (!id) id = fid;
        if (out.has(id)) { this.skipped.set(id, folder); this.warnings.push(`Two folders share the ID ${id} in ${s.name}: ${nameOf(folder)} is not shown. Delete the copy you don't need, then reopen the project.`); continue; }
        got.data.id = id;
        out.set(id, [folder, got.data]);
      }
      return out;
    };
    const compounds = new Map<string, SiCompound>();
    for (const [id, [folder, data]] of await read(COMPOUND_FILE)) {
      cleanCompound(data, `${s.name} ▸ ${nameOf(folder)}`, this.warnings);
      compounds.set(id, { kind: 'compound', id, folder, data, sectionId: s.id, schemeId: null });
    }
    // (one listed whose file isn't there, in a folder that is still syncing, keeps its place in the list that is saved)
    const read1 = new Set(compounds.keys()), all = new Map<string, SiCompound | SiScheme>();
    const absent = (id: unknown): void => { if (typeof id === 'string' && !read1.has(id) && !this.skipped.has(id)) this.skipped.set(id, ''); };
    for (const [id, [folder, data]] of await read(SCHEME_FILE)) {
      const kids: SiCompound[] = [];
      for (const cid of Array.isArray(data.children) ? data.children : []) {
        const c = typeof cid === 'string' ? compounds.get(cid) : undefined;
        absent(cid);
        if (!c) continue;
        compounds.delete(cid as string);
        c.schemeId = id;
        kids.push(c);
      }
      all.set(id, { kind: 'scheme', id, folder, data, sectionId: s.id, children: kids });
    }
    for (const [id, c] of compounds) all.set(id, c);
    const ordered: (SiCompound | SiScheme)[] = [];
    for (const id of (Array.isArray(s.data.compound_order) ? s.data.compound_order : []) as string[]) {
      const it = all.get(id);
      if (it) { ordered.push(it); all.delete(id); read1.add(id); } else absent(id);
    }
    pushAll(ordered, all.values());
    return ordered;
  }

  // ---------------------------------------------------------------- finding things

  /** Every section in document order (sub-sections after their section). */
  get sections(): SiSection[] {
    const out: SiSection[] = [];
    const walk = (list: SiSection[]): void => { for (const s of list) { out.push(s); walk(s.children); } };
    walk(this.top);
    return out;
  }
  section(id: string): SiSection {
    const s = this.findSection(id);
    if (!s) throw new SiProjectError(`No section ${id}.`);
    return s;
  }
  /** A section by its ID, or an X-ray structure printed under its compound; undefined when it is gone. */
  findSection(id: string): SiSection | undefined {
    return this.sections.find((x) => x.id === id) ?? [...this.anchored.values()].flat().find((x) => x.id === id);
  }
  get dataSections(): SiSection[] { return this.sections.filter((s) => s.type === 'data'); }
  get compounds(): SiCompound[] { return this.dataSections.flatMap(compoundsOf); }
  compound(id: string): SiCompound {
    const c = this.compounds.find((x) => x.id === id);
    if (!c) throw new SiProjectError(`No compound ${id}.`);
    return c;
  }
  /** A compound by its id, or null when there is none. */
  compoundById(id: string): SiCompound | null { return this.compounds.find((x) => x.id === id) ?? null; }
  parent(s: SiSection): SiSection | null { return s.parentId ? this.section(s.parentId) : null; }
  depth(s: SiSection): number { let d = 1; for (let p = this.parent(s); p; p = this.parent(p)) d++; return d; }

  /** Every compound's ID, with the ID warnings (missing and duplicate IDs). */
  idReport(): IdReport {
    return checkIds(this.dataSections.map((s) => {
      const cs = compoundsOf(s);
      return { sectionId: s.id, sectionName: s.name, table: idTableOf(s), compoundIds: cs.map((c) => c.id), overrides: cs.map(idOverride), compoundNames: cs.map(compoundName) };
    }));
  }

  // ---------------------------------------------------------------- saving

  private checkWritable(): void {
    if (this.readOnly) throw new SiProjectError(this.lostWhy || 'This SI project is open read-only.');
  }

  /** A page or section in the Trash is not saved again (its folder would be made again, with only that file in it). */
  private checkThere(x: object, name: string): void {
    if (this.gone.has(x)) throw new SiProjectError(`“${name}” is in the project’s Trash, so the change to it was not saved. Restore it from the Trash (Project ▸ Trash) to change it.`);
    if (this.replaced.has(x)) throw new SiProjectError(`The project was read again from its files (Undo, or a change from outside) after this change to “${name}” was started, so it was not saved. Make the change again.`);
  }

  /**
   * Asked before every change to the project's files. While this program has the lock, the lock
   * is read again (at most every second or so): if someone took the project over, or the folder
   * was renamed or moved, nothing more is written (it would overwrite their changes, or make the
   * old folder again with only the changed files in it) and the project becomes read-only.
   */
  private async guard(): Promise<void> {
    this.checkWritable();
    if (!this.lock || this.sure || Date.now() - this.lockChecked < 1500) return;
    if (!(await this.checkLock())) throw new SiProjectError(`${this.lostWhy} The last change was not saved.`);
  }

  /**
   * `f` with the lock checked once, now, and not again until it is done: Undo puts several files
   * back, and a check that failed half-way would leave them half put back.
   */
  async whileSure<T>(f: () => Promise<T>): Promise<T> {
    this.checkWritable();
    if (this.lock && !(await this.checkLock())) throw new SiProjectError(this.lostWhy || 'This SI project is open read-only.');
    this.sure++;
    try { return await f(); } finally { this.sure--; }
  }
  private sure = 0;

  /**
   * Whether the project is still this program's to change: false once the lock is someone else's
   * or gone (the project is read-only from then on, and `onReadOnly` is told why). A lock that
   * can't be read just now (being synced) is "don't know": nothing changes.
   */
  async checkLock(): Promise<boolean> {
    if (this.readOnly) return false;
    const mine = this.lock;
    if (!mine) return true;
    const got = await this.readJson(LOCK_FILE);
    if (this.lock !== mine || this.readOnly) return !this.readOnly;
    if (!got.ok) return true;
    if (isObj(got.data) && str(got.data.session) === mine.session) { this.lockChecked = Date.now(); return true; }
    let why: string;
    if (isObj(got.data)) {
      why = `${str(got.data.user) || 'Someone'} has taken this project over for editing${str(got.data.computer) ? ` on ${str(got.data.computer)}` : ''}, so it is read-only here now. Close it and open it again to see their changes.`;
    } else if (!(await this.folder.exists(PROJECT_FILE).catch(() => true))) {
      why = `The project folder is no longer at ${this.folder.where}: it may have been renamed or moved, so nothing more is saved there. Close the project and open it again from its new place.`;
    } else {
      why = 'This project’s lock is gone: it may have been opened and closed in another program since. So that nothing changed there is overwritten, it is read-only here now. Close it and open it again to go on editing.';
    }
    this.readOnly = true;
    this.lostWhy = why;
    this.lock = null;
    this.onReadOnly?.(why);
    return false;
  }

  /**
   * Put a file Chemweave made in this same step out of the project (into build/chemweave-undo,
   * emptied when the project closes): project files are never deleted outright.
   */
  async setAside(path: string): Promise<void> {
    if (!(await this.folder.exists(path))) return;
    await this.folder.move(path, `${UNDO_HOLDING}/${Date.now().toString(36)}-${newId('h').slice(2)}/${path}`);
  }

  /** `took`: called when `data` got something of the file's (a change made by another program), before it is saved; also when it is not saved, because both changed one thing (`data` is then what the file has). */
  private async writeJson(rel: string, data: Json | Json[] | SiLock, took?: (was: unknown, now: unknown) => void): Promise<void> {
    if (!isWatched(rel)) { await this.folder.writeText(rel, dumpPyJson(data)); return; }
    const came = await this.takeOutsideChange(rel, data as Json | Json[], took);
    const written = JSON.stringify(data);
    await this.folder.writeText(rel, dumpPyJson(data));
    this.known.set(rel, written);
    this.told.delete(rel);
    // (what is asked for before the page shows it was asked for without having seen it: outsideShown)
    if (came) { this.cameIn.set(rel, [...(this.cameIn.get(rel) ?? []), { ...came, at: Infinity }].slice(-20)); this.outside = true; }
  }

  /** Watched files → the changes of another program that came in with a save of something else, and when the page showed them (tick; Infinity: not yet): a save asked for before that would go over one unseen. */
  private cameIn = new Map<string, { was: string; now: string; at: number }[]>();
  /** When the save being started was asked for, or what it saves was typed (tick), if that is known (Infinity: whoever typed it was told of what came in). */
  private asked: number | null = null;
  /**
   * Start a save that was asked for then. Only for what `save` does before it first waits for something (another save can start while it waits):
   * a method that waits before it writes reads `asked` first, and starts the write with it again.
   */
  askedAt<T>(at: number | null, save: () => T): T {
    const was = this.asked;
    this.asked = at;
    try { return save(); } finally { this.asked = was; }
  }
  /**
   * `data` was asked to be saved before another program's change to the same thing in the file came in: the file is then known as it was without
   * that change, so the save is refused, and the next ones until the person is told, as when the change is found by this save.
   */
  private knownUnseen(rel: string, data: Json | Json[], known: string, at: number | null): string {
    const came = this.cameIn.get(rel);
    if (at === null || !came) return known;
    const over = (from: unknown, to: string, back: string): boolean => takeOutside(JSON.parse(to), from, JSON.parse(back), { orders: ORDERS, mine: MINE, rows: ROWS }).clashes.length > 0;
    const unseen = came.filter((c) => c.at > at && over(cloneJson(data), c.now, c.was));
    if (!unseen.length) return known;
    const was: unknown = JSON.parse(known);
    // (the newest first; what was saved here since stays)
    for (const c of [...unseen].reverse()) over(was, c.now, c.was);
    this.cameIn.set(rel, came.filter((c) => !unseen.includes(c)));
    this.known.set(rel, JSON.stringify(was));
    return JSON.stringify(was);
  }

  /** Files watched for changes by another program (isWatched) → what they held when last read or saved here. */
  private known = new Map<string, string>();
  /** Files that were not there when the project was read (the reference list): nothing is said when they are not there at the first save either. */
  private absent = new Set<string>();
  /** A file whose save was refused → what the other program's version put in memory, and what the file was known as then (takeTheirs). */
  private refused = new Map<string, { data: Json | Json[]; now: string; known: string }>();
  /** Text files saved here since the project was read → what they were last saved with (checkText). */
  private wrote = new Map<string, string>();
  /** Such a file whose save was refused → the values the person was told of, as the other program has them. */
  private told = new Map<string, Map<string, string>>();
  /** Whether something another program changed was put in memory since this was last asked (the page may show it otherwise). */
  private outside = false;
  tookOutside(): boolean { const was = this.outside; this.outside = false; return was; }
  /** The page is drawn with what is in memory now: what is typed from here on was typed with that program's changes in view. */
  outsideShown(): void { for (const l of this.cameIn.values()) for (const c of l) if (c.at === Infinity) c.at = tick(); }

  /**
   * A file about to be saved that another program changed since it was read here: what only that
   * program changed is put into `data` too. Where both changed one thing, nothing is saved: the
   * person is told, and what is in memory is then the file's, so nothing of the refused change goes
   * in with a later save. The change made again replaces theirs (Undo then has it). What the file
   * was read as (`known`) stays from before: a caller that puts the old value back in memory after
   * the refusal doesn't undo theirs with it.
   */
  private async takeOutsideChange(rel: string, data: Json | Json[], took?: (was: unknown, now: unknown) => void): Promise<{ was: string; now: string } | undefined> {
    const at = this.asked;
    let known = this.known.get(rel) ?? (this.absent.has(rel) ? '[]' : undefined);
    if (known === undefined) return;
    const text = await this.folder.readText(rel);
    if (text === null && !this.known.has(rel)) return;
    // (gone: saved whole, as it is here, and said)
    if (text === null) { this.writtenAgain(rel); return; }
    known = this.knownUnseen(rel, data, known, at);
    const told = this.told.get(rel) ?? new Map<string, string>();
    let now: unknown;
    try { now = parsePyJson(text); } catch { /* (undefined) */ }
    const was: unknown = JSON.parse(known);
    if (Array.isArray(was) ? !Array.isArray(now) || !now.every(isObj) : !isObj(now)) {
      if (told.get('') === text) return;
      // (what it was read as goes back in memory: nothing of the refused change goes in with a later save)
      replaceContents(data, was);
      this.outside = true;
      took?.(was, was);
      this.told.set(rel, told.set('', text));
      this.refusals++;
      throw new ChangedOutsideError(rel, `${rel} was changed by another program and can’t be read now (it may be partly synced), so your change was not saved. Try again in a moment. Making the change once more replaces the file.`, null, new Map(told), true);
    }
    if (JSON.stringify(now) === known) return;
    if (rel === PROJECT_FILE) this.checkFormat((now as Json).format_version);
    for (const x of [was, now]) this.clean(rel, x);
    const came = { was: JSON.stringify(was), now: JSON.stringify(now) };
    const got = takeOutside(was, data, now, { orders: ORDERS, mine: MINE, rows: ROWS, told: (name, theirs) => told.get(name) === (JSON.stringify(theirs) ?? '') });
    if (got.took || got.clashes.length) this.outside = true;
    if (!got.clashes.length) { if (!got.took) return; took?.(was, now); return came; }
    replaceContents(data, now);
    took?.(was, now);
    this.refused.set(rel, { data, now: JSON.stringify(now), known });
    for (const c of got.clashes) told.set(c.name, JSON.stringify(c.theirs) ?? '');
    this.told.set(rel, told);
    this.refusals++;
    throw new ChangedOutsideError(rel, `Another program changed the same thing in the project’s folder since it was read here (${rel}: ${got.clashes[0].name || 'its contents'}), so your change was not saved over it. Make the change again to replace the other version (Undo brings that one back).`, null, new Map(told), false, got.clashes.map((c) => c.name));
  }

  /** Another program that saved the project in a newer file format meanwhile: nothing is saved over it, and the project is read-only from here on, as when such a one is opened. */
  private checkFormat(format: unknown): void {
    if (typeof format !== 'number' || !(Math.floor(format) > FORMAT_VERSION)) return;
    this.savedFormat = Math.floor(format);
    const why = this.newerFormatSaid();
    if (!this.overtaken) this.warnings.unshift(why);
    this.overtaken = true;
    if (!this.busy) this.readOnlyNow(why);
    throw new SiProjectError(`Your change was not saved: another program saved this project in a newer file format meanwhile. ${why}`);
  }
  /** Before files are moved for a change that `project.json` is saved with: refused at once when that is in a newer file format by now, as they can't be put back in a project that is read-only then. */
  async checkSavedFormat(): Promise<void> {
    // (only looked at: what another program changed there since is still found by the next save)
    let got: unknown;
    try { got = parsePyJson((await this.folder.readText(PROJECT_FILE)) ?? ''); } catch { return; }
    if (isObj(got)) this.checkFormat(got.format_version);
  }
  private newerFormatSaid(): string {
    // (2: one that several people changed, src/si/share/session.ts, SHARED_FORMAT)
    return this.savedFormat === 2 ? 'Several people work on this project at the same time. It can’t be saved that way here, so it is open read-only: saving could lose their changes.' : `This project was saved by a newer version (file format ${this.savedFormat}), so it is open read-only here: saving could lose what that version added.`;
  }

  /** A file of the project that another program deleted or moved is written again by a save: the person is told, as that program's change is undone by it. */
  writtenAgain(path: string): void {
    this.leftUndone.push(`${path} was no longer in the project’s folder (another program deleted or moved it), so it was written again as it is here.`);
  }

  /** What a watched file holds made usable, as when the project is read. */
  private clean(rel: string, data: unknown): void {
    if (!isObj(data)) return;
    // (a setting the file doesn't have is the default, on both sides)
    if (rel === PROJECT_FILE) { for (const [k, v] of Object.entries(defaultSettings(nameOf(this.folder.where.replace(/\\/g, '/'))))) if (!Object.hasOwn(data, k)) data[k] = v; return; }
    if (rel.endsWith('/' + COMPOUND_FILE)) cleanCompound(data, rel, []);
    else if (rel.endsWith('/' + SECTION_FILE)) cleanSection(data, rel, []);
  }

  /** Pages shown here that another program took out of their list: a save doesn't put them back in it. */
  private unlisted = new WeakMap<object, Set<string>>();
  /** A page the person puts in a list stands in it again, also when another program had taken it off. */
  private listed(items: object, id: string): void { this.listAgain(items, id); }
  /** The same; gives what takes it off again, for a change that could not be saved. */
  listAgain(items: object, id: string): () => void {
    const off = this.unlisted.get(items), was = off?.delete(id);
    return () => { if (was) off!.add(id); };
  }
  /** An order of pages as another program has it: theirs that aren't shown here keep their places, and the ones here follow it. `was`: the list before that program changed it; one of it that is there no longer was taken off. */
  private takeOrder(items: { id: string }[], order: unknown, was?: unknown): void {
    const off = this.unlisted.get(items) ?? new Set<string>();
    if (Array.isArray(order)) {
      for (const id of Array.isArray(was) ? was : []) if (items.some((x) => x.id === id)) off.add(id as string);
      for (const id of order) off.delete(id as string);
    }
    this.unlisted.set(items, off);
    const at = new Map((Array.isArray(order) ? order : []).map((id, i) => [id as string, i]));
    for (const id of at.keys()) if (typeof id === 'string' && !items.some((x) => x.id === id) && !this.skipped.has(id)) this.skipped.set(id, '');
    // (those taken off the list stand last until the project is read again, as they do then)
    if (items.every((x) => at.has(x.id) || off.has(x.id))) items.sort((a, b) => (at.get(a.id) ?? at.size) - (at.get(b.id) ?? at.size));
  }

  /** Text files whose other version the person chose to replace → that version. */
  private agreed = new Map<string, string>();
  /** Texts that a change kept from before put in their files (writingKept), until another save of them. */
  private keptWrites = new Map<string, string>();
  private isKept = false;
  /** Write a change that could not be written before: what it puts in a file isn't another program's to the page, which was drawn without it, so what was typed there since goes over it. */
  async writingKept(f: () => Promise<unknown>): Promise<void> {
    this.isKept = true;
    try { await f(); } finally { this.isKept = false; }
  }
  /** A save whose refusal nobody is told of (the change it belongs to is done, or is put back already): the next save of that file is then refused again, and said, instead of going over the other program's change. False when it wasn't saved. */
  async savedQuietly(rel: string, save: () => Promise<void>): Promise<boolean> {
    // (nor is it the change made once more by someone already told of the other program's: what they were told is for their own next one)
    const told = this.told.get(rel);
    this.told.delete(rel);
    try { await save(); return true; } catch (e) {
      // (no change of the person's: nothing of theirs is missing from a save)
      if (e instanceof ChangedOutsideError) { this.refusals--; this.asking(e); }
      if (told) this.told.set(rel, told); else this.told.delete(rel);
      return false;
    }
  }
  /** A change to a file was taken off it again (`had`: what it held before): where another program's save is in it too, Undo leaves the file as it is. */
  async tookOff(rel: string, had: Uint8Array | null): Promise<void> {
    const now = await this.folder.readBytes(rel).catch(() => null);
    if (now && had && !sameBytes(now, had)) this.folder.leaveOut?.(rel);
  }
  private sectionSavedQuietly(s: SiSection): Promise<boolean> { return this.savedQuietly(join(s.folder, SECTION_FILE), () => this.saveSection(s)); }
  /** The person is being asked whose version stays: until they say theirs does (keepMine), a save that comes by itself (a box left) is refused again. */
  asking(e: ChangedOutsideError): void {
    const told = this.told.get(e.path);
    // (what they were told of before that stays told)
    for (const name of e.clashes) told?.delete(name);
    if (!e.clashes.length || !told?.size) this.told.delete(e.path);
  }
  /** The person chose the other program's version: what the file is known as is then theirs, so the next change here, back to the old value too, is one of its own. */
  takeTheirs(e: ChangedOutsideError): void {
    const got = this.refused.get(e.path);
    this.refused.delete(e.path);
    // (not when it was saved since, or what is in memory is not theirs)
    if (got && this.known.get(e.path) === got.known && sameHeld(JSON.stringify(got.data), got.now)) this.known.set(e.path, got.now);
  }
  /** The person chose their own version over the one another program saved: the next save of it goes in. */
  keepMine(e: ChangedOutsideError): void { if (e.text !== null) this.agreed.set(e.path, e.text); else this.told.set(e.path, new Map(e.told)); }

  /** Refuse to save over a text file that holds none of `was` (the texts its page knows it by: as read, and as saved from there since), unless that was agreed to. */
  private async checkText(path: string, text: string, was: readonly string[]): Promise<void> {
    const now = await this.folder.readText(path);
    if (now === null) { if (was.some((x) => x)) this.writtenAgain(path); return; }
    // (an older text that is back in the file, after one saved from this page since: another program put it back)
    const wrote = this.wrote.get(path), putBack = wrote !== undefined && !sameText(now, wrote) && was.includes(wrote);
    if (sameText(now, text) || (!putBack && was.some((x) => sameText(now, x))) || this.agreed.get(path) === now || this.keptWrites.get(path) === now) return;
    // (a compound's texts are kept in memory)
    if (path.startsWith(`${SECTIONS_DIR}/`) && path.includes(`/${COMPOUNDS_DIR}/`)) { this.texts.set(path, now); this.present.add(path); }
    this.refusals++;
    throw new ChangedOutsideError(path, `Another program changed this text in the project’s folder since it was read here (${path}), so yours was not saved over it.`, now);
  }

  /** Save a text file; with `was`, only over a text its page knows (checkText). */
  private async writeOver(path: string, text: string, was?: readonly string[]): Promise<void> {
    this.checkReadable(path);
    if (was) await this.checkText(path, text, was);
    await this.folder.writeText(path, text);
    this.wrote.set(path, text);
    if (this.isKept) this.keptWrites.set(path, text); else this.keptWrites.delete(path);
    this.agreed.delete(path);
  }

  /** The section tree as saved: sections that couldn't be read keep their places. */
  private treeJson(list: SiSection[]): Json[] {
    return list.map((s) => ({ id: s.id, ...(s.children.length ? { children: this.treeJson(s.children) } : {}) }));
  }

  private mergeTree(now: Json[], old: unknown[]): Json[] {
    if (!this.skipped.size) return now;
    const present = new Set<string>();
    const collect = (ns: Json[]): void => { for (const n of ns) { present.add(n.id as string); collect((n.children as Json[]) ?? []); } };
    collect(now);
    const find = (ns: Json[], id: string): Json | null => {
      for (const n of ns) { if (n.id === id) return n; const hit = find((n.children as Json[]) ?? [], id); if (hit) return hit; }
      return null;
    };
    const walk = (olds: unknown, parentId: string | null): void => {
      const before: string[] = [];
      for (let node of Array.isArray(olds) ? olds : []) {
        if (typeof node === 'string') node = { id: node };
        if (!isObj(node) || typeof node.id !== 'string') continue;
        const id = node.id;
        if (!present.has(id) && this.skipped.has(id)) {
          const parent = parentId ? find(now, parentId) : null;
          const sibs = parent ? ((parent.children as Json[] | undefined) ?? (parent.children = [])) as Json[] : now;
          const ids = sibs.map((n) => n.id);
          const after = [...before].reverse().find((b) => ids.includes(b));
          sibs.splice(after !== undefined ? ids.indexOf(after) + 1 : 0, 0, { id });
          present.add(id);
        }
        before.push(id);
        walk(node.children, id);
      }
    };
    walk(old, null);
    return now;
  }

  /** An order to save (compounds, or a scheme's), with the ids of items that couldn't be read put back after the one they followed. */
  private mergeIds(items: readonly { id: string }[], old: unknown, off = this.unlisted.get(items)): string[] {
    const out = items.map((x) => x.id).filter((id) => !off?.has(id));
    const list = Array.isArray(old) ? old : [];
    list.forEach((id, n) => {
      if (typeof id !== 'string' || out.includes(id) || !this.skipped.has(id)) return;
      const before = [...list.slice(0, n)].reverse().find((b) => typeof b === 'string' && out.includes(b)) as string | undefined;
      out.splice(before !== undefined ? out.indexOf(before) + 1 : 0, 0, id);
    });
    return out;
  }

  /** A front-matter text (front/cover_text.txt, front/general_information.txt); '' when there is none. */
  async readFrontText(which: 'cover' | 'general'): Promise<string> {
    return this.readGuarded(`front/${which === 'cover' ? 'cover_text' : 'general_information'}.txt`);
  }
  async writeFrontText(which: 'cover' | 'general', text: string, was?: readonly string[]): Promise<void> {
    this.checkWritable();
    await this.writeOver(`front/${which === 'cover' ? 'cover_text' : 'general_information'}.txt`, text, was);
  }

  /**
   * A text file read when its page is shown (a section's, a general procedure's, the front
   * matter's); '' when there is none. One that can't be read is noted, as the compounds' texts
   * read on opening are, so it is never written over until it is read again.
   */
  private async readGuarded(path: string): Promise<string> {
    try {
      const text = (await this.folder.readText(path)) ?? '';
      this.unreadTexts.delete(path.toLowerCase());
      return text;
    } catch (e) {
      this.unreadTexts.add(path.toLowerCase());
      throw e;
    }
  }

  /** Refuses to write over a text file that could not be read (kept in lower case: a disk that ignores case may list Procedure.txt for procedure.txt). */
  private checkReadable(path: string): void {
    if (this.unreadTexts.has(path.toLowerCase())) throw new SiProjectError(`${path} in the project folder cannot be read (it may be locked or partially synced), so it was not overwritten. Close whatever has it open or repair it, then reload the project (Project ▸ Reload Project) and try again.`);
  }

  /** project.json's sections as last shown here, when another program has them otherwise by now. */
  private shownTree: Json[] | null = null;

  /** The section tree to save: the one here, with what another program changed in it since. */
  private async treeToSave(): Promise<Json[]> {
    const here = this.treeJson(this.top), known = this.known.get(PROJECT_FILE);
    if (known !== undefined) {
      let now: unknown;
      try { const text = await this.folder.readText(PROJECT_FILE); now = text === null ? null : parsePyJson(text); } catch { /* (said when it is saved: takeOutsideChange) */ }
      const tree = isObj(now) && Array.isArray(now.section_tree) ? now.section_tree : null;
      if (tree && !same(tree, (JSON.parse(known) as Json).section_tree)) {
        this.shownTree ??= this.treeRead;
        this.savedTree = cloneJson(tree);
      }
    }
    return this.shownTree ? (mergeTrees(this.shownTree, here, this.savedTree) as unknown as Json[]) : this.mergeTree(here, this.savedTree);
  }
  /** The section tree as it was here when project.json was last read or saved. */
  private treeRead: Json[] = [];

  /** `taking`: called before what another program changed is put into the settings here; what it gives back is then called with the settings as they are written, with that program's change, and as its file has them. */
  private async writeSettings(tree: Json[], going?: () => void, taking?: () => (theirs: Json, file: Json) => void): Promise<void> {
    // (copies: the settings here can be changed while the file is read and written, and that is kept for the next save)
    const sent = cloneJson(this.settings);
    const out: Json = { format_version: FORMAT_VERSION, saved_by_version: this.programVersion || this.savedBy, ...cloneJson(sent), section_tree: tree };
    copyFloats(sent, out);
    going?.();
    await this.writeJson(PROJECT_FILE, out, (_, file) => {
      // (the same object: a page may hold it)
      const now: Json = { ...defaultSettings(nameOf(this.folder.where.replace(/\\/g, '/'))), ...out };
      copyFloats(out, now);
      for (const k of ['format_version', 'saved_by_version', 'section_tree', 'section_order']) delete now[k];
      const taken = taking?.();
      if (same(sent, this.settings)) replaceContents(this.settings, now);
      else {
        for (const c of takeOutside(sent, this.settings, now, { rows: ROWS }).clashes) this.leftUndone.push(`Another program changed the same thing in ${PROJECT_FILE} (${c.name}) while you were changing it, so yours was kept.`);
      }
      taken?.(now, file as Json);
    });
    this.savedTree = cloneJson(tree);
    if (this.shownTree) this.arrange(tree);
    this.treeRead = this.treeJson(this.top);
    if (this.shownTree) this.shownTree = this.treeRead;
  }

  /** Put the sections here where the saved tree has them (another program moved some): the next move starts from there. One that isn't in it stays where it is. */
  private arrange(tree: readonly Json[]): void {
    const before = JSON.stringify(this.treeJson(this.top)), all = new Map(this.sections.map((s) => [s.id, s])), placed = new Set<string>();
    const lists = new Map<SiSection | null, SiSection[]>([[null, this.top], ...[...all.values()].map((s): [SiSection, SiSection[]] => [s, s.children])]);
    const next = new Map<SiSection | null, SiSection[]>([...lists.keys()].map((k) => [k, []]));
    const walk = (nodes: unknown, under: SiSection | null): void => {
      for (const n of Array.isArray(nodes) ? nodes : []) {
        const s = isObj(n) ? all.get(str(n.id)) : undefined;
        if (s) { placed.add(s.id); next.get(under)!.push(s); s.parentId = under?.id ?? null; }
        // (one that isn't shown here: what is in it goes in its place)
        if (isObj(n)) walk(n.children, s ?? under);
      }
    };
    walk(tree, null);
    for (const [k, l] of lists) for (const s of l) if (!placed.has(s.id)) next.get(k)!.push(s);
    for (const [k, l] of lists) { l.length = 0; pushAll(l, next.get(k)!); }
    if (JSON.stringify(this.treeJson(this.top)) !== before) this.outside = true;
  }

  /** `going`: called as the settings are taken to be written; a change made after that isn't in this save. */
  async saveSettings(going?: () => void, taking?: () => (theirs: Json, file: Json) => void): Promise<void> {
    this.checkWritable();
    const at = this.asked, tree = await this.treeToSave();
    await this.askedAt(at, () => this.writeSettings(tree, going, taking));
  }

  /**
   * Put a section's saved tree (a node of project.json's section_tree, as the Trash keeps it) at
   * `index` among the sections of `parentId` (the top level when that is gone or can't hold it),
   * save, and read the project again. Gives a note when it went to the top level instead.
   */
  restoreTreeNode(node: Json, parentId: string | null, index: number | null, siblings: readonly string[] = []): Promise<string> { return this.exclusive(() => this.restoreTreeNodeNow(node, parentId, index, siblings)); }

  private async restoreTreeNodeNow(node: Json, parentId: string | null, index: number | null, siblings: readonly string[]): Promise<string> {
    this.checkWritable();
    const tree = await this.treeToSave();
    const find = (ns: Json[], id: string): Json | null => {
      for (const n of ns) { if (n.id === id) return n; const hit = find((n.children as Json[]) ?? [], id); if (hit) return hit; }
      return null;
    };
    let note = '';
    let list = tree;
    if (parentId) {
      const parent = find(tree, parentId);
      const ok = parent && this.sections.some((x) => x.id === parentId && x.type === 'text');
      if (ok) list = ((parent.children as Json[] | undefined) ?? (parent.children = [])) as Json[];
      else note = ' Its parent section no longer exists, so it was put at the top level.';
    }
    // (it, or some of its sub-sections, may be there already, when only a part stayed in the Trash: each goes back under the one it was in)
    const kids = (n: Json): Json[] => (Array.isArray(n.children) ? (n.children as Json[]) : []);
    const takeOut = (ns: Json[], id: string): Json | null => {
      for (const [i, n] of ns.entries()) { if (n.id === id) return ns.splice(i, 1)[0]; const hit = takeOut(kids(n), id); if (hit) return hit; }
      return null;
    };
    const withKids = (n: Json): Json => ({ ...n, children: kids(n).map((k) => { const got = takeOut(tree, str(k.id)); return got ? joined(got, k) : withKids(k); }) });
    const joined = (now: Json, was: Json): Json => {
      for (const k of kids(was)) { const here = find(tree, str(k.id)) ?? find(kids(now), str(k.id)); if (here) { joined(here, k); continue; } const whole = withKids(k), list = [...kids(now)]; putAfter(list, kids(was).map((x) => (x === k ? whole : list.find((y) => y.id === x.id) ?? x)), whole); now.children = list; }
      return now;
    };
    const there = find(tree, str(node.id));
    if (there) joined(there, node); else {
      const whole = kids(node).length ? withKids(node) : node;
      putAmong(list, whole, (x) => str(x.id), note ? [] : siblings, note ? null : index);
    }
    await this.writeSettings(tree);
    await this.reloadNow();
    return note;
  }

  async saveSection(s: SiSection, data: Json = s.data): Promise<void> {
    this.checkWritable();
    this.checkThere(s, s.name);
    Object.assign(data, { id: s.id, type: s.type, name: s.name });
    if (s.type === 'data') data.compound_order = this.mergeIds(s.items, data.compound_order);
    const under = !!data.anchored;
    const write = this.writeJson(join(s.folder, SECTION_FILE), data, (was, now) => {
      // (saved from a copy: what is in memory gets the same, but for what is still to be saved there)
      if (data !== s.data) takeOutside(was, s.data, now, { orders: ORDERS, mine: MINE, told: () => true });
      if (typeof data.name === 'string') s.name = data.name;
      if (s.type === 'data') this.takeOrder(s.items, data.compound_order, isObj(was) ? was.compound_order : null);
    });
    try { await write; } catch (e) {
      // (refused for another program's change: it is then where that program has it, so its page and its place agree)
      if (e instanceof ChangedOutsideError && s.type === 'xray') await this.followSaved(s, data, under);
      throw e;
    }
    // (another program may have given it a place of its own: that came in with this save)
    if (s.type === 'xray' && (data.anchored || under)) await this.followSaved(s, data, under);
  }

  /** An X-ray structure's page goes where its file has it (`under`: it was under a compound). Another program that took it out from under one may have put it in a section too: it goes there. */
  private async followSaved(s: SiSection, data: Json, under: boolean): Promise<void> {
    this.followCompound(s, data.anchored ? str(data.compound) : '');
    if (data.anchored || !under || !this.top.includes(s)) return;
    let now: unknown;
    try { const text = await this.folder.readText(PROJECT_FILE); now = text === null ? null : parsePyJson(text); } catch { return; /* (at the top, until it can be read) */ }
    const find = (l: unknown, parent: string): { parent: string; before: string[] } | null => {
      // (a section can be its ID alone, as in placeTree)
      const nodes = (Array.isArray(l) ? l : []).map((n) => (typeof n === 'string' ? { id: n } : n)).filter(isObj), at = nodes.findIndex((n) => n.id === s.id);
      if (at >= 0) return { parent, before: nodes.slice(0, at).map((n) => str(n.id)) };
      for (const n of nodes) { const hit = find(n.children, str(n.id)); if (hit) return hit; }
      return null;
    };
    const there = isObj(now) ? find(now.section_tree, '') : null, at = this.top.indexOf(s);
    const parent = there?.parent ? this.sections.find((x) => x.id === there.parent && x.type === 'text') : null;
    if (!there || at < 0) return;
    // (in a section that is not shown here yet: at the end until then, which is no move of it, so the next save leaves it in there)
    if (parent === undefined) {
      for (const tree of new Set([this.treeRead, ...(this.shownTree ? [this.shownTree] : [])])) if (!find(tree, '')) tree.push({ id: s.id });
      return;
    }
    this.top.splice(at, 1);
    // (sections can't be nested deeper: then after the one it was put in, as in placeTree)
    const deep = !!parent && this.depth(parent) >= MAX_SECTION_DEPTH, under2 = deep ? this.parent(parent) : parent, list = under2 ? under2.children : this.top;
    const before = deep ? [parent!.id] : there.before;
    list.splice(Math.max(-1, ...list.flatMap((x, i) => (before.includes(x.id) ? [i] : []))) + 1, 0, s);
    s.parentId = under2?.id ?? null;
  }

  /**
   * An X-ray structure under a compound goes under the one it was just saved with (`to`: a change made since is not saved
   * yet, and may never be). With none, it is in the tree until one is chosen again, or it is moved to a place of its own.
   */
  private followCompound(s: SiSection, to: string): void {
    const from = [...this.anchored].find(([, l]) => l.includes(s));
    const there = this.compounds.some((c) => c.id === to);
    if (from ? from[0] === to : !there) return;
    const list = from ? from[1] : s.parentId ? this.section(s.parentId).children : this.top;
    const at = list.indexOf(s);
    if (at < 0) return;
    list.splice(at, 1);
    if (from && !list.length) this.anchored.delete(from[0]);
    s.parentId = null;
    if (there) this.anchored.set(to, [...(this.anchored.get(to) ?? []), s].sort(byAnchorOrder));
    else { if (to) s.data.anchored = false; this.top.push(s); }
  }

  private async saveSectionFigures(s: SiSection, figures: Json | null): Promise<void> {
    const data: Json = { ...s.data, figures };
    if (!figures) delete data.figures;
    copyFloats(s.data, data);
    await this.saveSection(s, data);
    if (figures) s.data.figures = data.figures; else delete s.data.figures;
  }

  /**
   * New figures or tables of a section's text (`ids`) and the text that shows them, put in by `add`, which adds the files it
   * makes to `made`. When it fails, those put in already go again with their files: no text would show them.
   */
  async addObjects(s: SiSection, ids: readonly string[], add: (made: Made) => Promise<void>): Promise<void> {
    const made: Made = [], had = isObj(s.data.figures) ? new Set(Object.keys(s.data.figures)) : null;
    try { await add(made); } catch (e) {
      const now = isObj(s.data.figures) ? s.data.figures : {}, next = cloneJson(now);
      for (const id of ids) if (!had?.has(id)) delete next[id];
      // (their entries can't be taken out either: the files they name stay)
      const out = Object.keys(next).length === Object.keys(now).length
        || await this.exclusive(() => this.savedQuietly(join(s.folder, SECTION_FILE), () => this.saveSectionFigures(s, had || Object.keys(next).length ? next : null)));
      if (out) {
        await this.removeMade(made);
        // (a copied figure's own place on the page is in the project's settings: it goes too)
        const placed = ids.filter((id) => !had?.has(id) && Object.keys(ownPlacement(this.settings, figureKey(id))).length);
        if (placed.length) {
          for (const id of placed) storeOwnPlacement(this.settings, figureKey(id), null);
          await this.savedQuietly(PROJECT_FILE, () => this.saveSettings());
        }
      }
      throw e;
    }
  }

  async saveCompound(c: SiCompound): Promise<void> {
    this.flagsChanged();
    this.checkWritable();
    this.checkThere(c, compoundName(c) || 'This compound');
    c.data.id = c.id;
    await this.writeJson(join(c.folder, COMPOUND_FILE), c.data);
  }

  /**
   * Make a change in memory and save it. When it can't be saved, each `places` (an object and those
   * of its keys that change) is put back as it was, or the change would go in with the next save of
   * something else (what another program changed in it meanwhile is taken in again with that save).
   * Not when it was refused over another program's change: what is in memory is then that program's.
   */
  private async savedOr<T>(places: readonly (readonly [object, readonly string[]])[], change: () => T, save: () => Promise<void>): Promise<T> {
    const had = places.flatMap(([o, keys]) => { const order = Object.keys(o); return keys.map((key) => ({ o: o as Json, key, was: Object.hasOwn(o, key) ? [cloneJson((o as Json)[key])] : [], order })); });
    const out = change();
    try { await save(); } catch (e) {
      if (!(e instanceof ChangedOutsideError)) for (const h of had) putBackKey(h.o, h.key, h.was, h.order);
      throw e;
    }
    return out;
  }

  /** The same for a compound's own fields: those on its page, those taken off, and the empty values of new ones. */
  private savedFieldsOr<T>(c: SiCompound, keys: readonly string[], change: () => T): Promise<T> {
    return this.savedOr([[c.data, ['fields', 'removed_fields']], [valuesOf(c), keys]], change, () => this.saveCompound(c));
  }

  /** Change these of a compound's values and save it, first putting the field `field` on its page when it isn't there; one that can't be saved is as it was. */
  async changeCompound<T>(c: SiCompound, keys: readonly string[], change: () => T, field?: FieldEntry): Promise<T> {
    this.checkWritable();
    return this.savedFieldsOr(c, keys, () => { if (field) this.addFieldEntry(c, field); return change(); });
  }
  /** Change these keys of a section and save it; one that can't be saved is as it was. */
  async changeSection<T>(s: SiSection, keys: readonly string[], change: () => T): Promise<T> {
    this.checkWritable();
    return this.savedOr([[s.data, keys]], change, () => this.saveSection(s));
  }
  /** Change these keys of the project's settings and save them; those that can't be saved are as they were. */
  async changeSettings<T>(keys: readonly string[], change: () => T): Promise<T> {
    this.checkWritable();
    return this.savedOr([[this.settings, keys]], change, () => this.saveSettings());
  }

  /** The order of a section's pages as a save writes it: one that can't be read keeps its place, and one that another program took off the list stays off it. */
  orderOf(s: SiSection): string[] { return this.mergeIds(s.items, s.data.compound_order); }

  /** Save the order of a section's pages, or a scheme page's compounds, with a page in it that isn't in memory yet (one just put back from the Trash: the project is read again after it). `order`: of the items that could be read; the others keep their places. */
  async saveOrder(of: SiSection | SiScheme, order: string[]): Promise<void> {
    this.checkWritable();
    this.checkThere(of, 'items' in of ? of.name : str(of.data.name));
    const key = 'items' in of ? 'compound_order' : 'children';
    await this.savedOr([[of.data, [key]]], () => { of.data[key] = this.mergeIds(order.map((id) => ({ id })), of.data[key], this.unlisted.get('items' in of ? of.items : of.children)); }, () => this.writeJson(join(of.folder, 'items' in of ? SECTION_FILE : SCHEME_FILE), of.data));
  }

  async saveScheme(k: SiScheme): Promise<void> {
    this.checkWritable();
    this.checkThere(k, str(k.data.name) || 'This scheme page');
    const had = k.data.children;
    Object.assign(k.data, { id: k.id, children: this.mergeIds(k.children, k.data.children) });
    try { await this.writeJson(join(k.folder, SCHEME_FILE), k.data, (was) => this.takeOrder(k.children, k.data.children, isObj(was) ? was.children : null)); } catch (e) {
      // (the order in the file still, for the next save to compare with)
      if (!(e instanceof ChangedOutsideError)) { if (had === undefined) delete k.data.children; else k.data.children = had; }
      throw e;
    }
  }

  /** Every scheme page of the project. */
  get schemes(): SiScheme[] { return this.dataSections.flatMap((s) => s.items.filter((i): i is SiScheme => i.kind === 'scheme')); }
  scheme(id: string): SiScheme {
    const k = this.schemes.find((x) => x.id === id);
    if (!k) throw new SiProjectError(`No scheme page ${id}.`);
    return k;
  }

  /** A new scheme page in a Data section (one empty starting material and one step, as SI Assistant starts one), at `index` (the end when not given). */
  addScheme(sectionId: string, index?: number, name = ''): Promise<SiScheme> { return this.exclusive(() => this.addSchemeNow(sectionId, index, name)); }

  private async addSchemeNow(sectionId: string, index?: number, name = ''): Promise<SiScheme> {
    this.checkWritable();
    const s = this.dataSection(sectionId);
    const id = newId('k');
    const n = s.items.filter((i) => i.kind === 'scheme').length + 1;
    const title = name.trim() || `Scheme ${n}`;
    const folder = join(s.folder, COMPOUNDS_DIR, `${id}_${slugify(title, ITEM_SLUG)}`);
    const data: Json = { id, name: title, children: [], mode: 'editor', editor: { starting: [{ id: newId('b') }], steps: [{ id: newId('st'), top: '', bottom: '', products: [{ id: newId('b') }] }], inline: {} } };
    const k: SiScheme = { kind: 'scheme', id, folder, data, sectionId: s.id, children: [] };
    await this.saveScheme(k);
    await this.addedTo(s.items, index, k, () => this.saveSection(s));
    return k;
  }

  /** Put a new page in its list at `index` (the end when not given) and save the list. When the list can't be saved, the page is taken out of it and its file is removed. */
  private async addedTo<T extends SiCompound | SiScheme>(list: T[], index: number | undefined, item: T, save: () => Promise<void>): Promise<void> {
    list.splice(index === undefined ? list.length : Math.max(0, Math.min(index, list.length)), 0, item);
    try { await save(); } catch (e) {
      if (list.includes(item)) list.splice(list.indexOf(item), 1);
      await this.folder.remove(join(item.folder, item.kind === 'scheme' ? SCHEME_FILE : COMPOUND_FILE)).catch(() => {});
      throw e;
    }
  }

  /** A new compound page of a scheme page (a box marked as a compound), at `index` among its compounds, with the structure `mol`. `show` links it to its box in the same save, and gives what takes the link back. */
  addSchemeCompound(k: SiScheme, index: number, name = '', mol = '', show?: (c: SiCompound) => () => void): Promise<SiCompound> { return this.exclusive(() => this.addSchemeCompoundNow(k, index, name, mol, show)); }

  private async addSchemeCompoundNow(k: SiScheme, index: number, name = '', mol = '', show?: (c: SiCompound) => () => void): Promise<SiCompound> {
    this.checkWritable();
    const s = this.dataSection(k.sectionId);
    const id = newId('c');
    const folder = join(s.folder, COMPOUNDS_DIR, `${id}_${slugify(name || 'compound', ITEM_SLUG)}`);
    const c: SiCompound = { kind: 'compound', id, folder, data: { id, id_override: '', fields: [], values: {}, flags: {} }, sectionId: s.id, schemeId: k.id };
    for (const e of defaultFieldsOf(s)) this.addFieldEntry(c, e);
    if (name) valuesOf(c).name = { text: name };
    await this.saveCompound(c);
    let back: (() => void) | undefined;
    try {
      if (mol) await this.setStructure(c, mol);
      k.children.splice(Math.max(0, Math.min(index, k.children.length)), 0, c);
      back = show?.(c);
      await this.saveScheme(k);
    } catch (e) {
      // (not in the saved scheme: not in this one either, and no file of it is left)
      if (!(e instanceof ChangedOutsideError)) back?.();
      if (k.children.includes(c)) k.children.splice(k.children.indexOf(c), 1);
      for (const x of [COMPOUND_FILE, STRUCTURE_FILE]) await this.folder.remove(join(folder, x)).catch(() => {});
      this.present.delete(join(folder, STRUCTURE_FILE));
      throw e;
    }
    return c;
  }

  /** Files sent to the Trash as one entry, as SI Assistant's Trash shows and restores them. */
  /** Move files into one new Trash entry; the entry's path (null when none of them was there). */
  async trashFiles(paths: string[], kind: string, name: string, extra: Json): Promise<string | null> {
    this.checkWritable();
    return this.moveToTrash(paths, kind, name, extra);
  }

  /**
   * Put a file just sent to the Trash (`entry`, from trashFiles) back at `path`, and drop the entry
   * when that leaves it empty: for a change that could not finish after the file went. Whether it went back.
   */
  async untrash(entry: string, path: string, beside: readonly string[] = [], isPage = false): Promise<boolean> {
    const move = (x: string): Promise<boolean> => this.folder.move(join(entry, nameOf(x)), x).then(() => true, () => false);
    const back = await move(path);
    // (a page's sub-sections and compounds stay with it: Restore brings them all)
    if (!back && isPage && (await this.folder.exists(join(entry, nameOf(path))))) return false;
    // (what went with it, a pasted picture's original, also when the file itself was missing; the entry stays while it still holds one)
    let whole = back || beside.length > 0;
    for (const x of beside) if (await this.folder.exists(join(entry, nameOf(x))) && !(await move(x))) whole = false;
    if (whole && !(await this.folder.exists(join(entry, nameOf(path))))) await this.dropEntry(entry);
    return back;
  }

  /** The same for a change whose save failed with `e`, which then names what could not go back and is still in the Trash (the file itself by `name`). */
  async untrashOrSay(entry: string, path: string, beside: readonly string[], e: unknown, name = nameOf(path)): Promise<void> {
    await this.untrash(entry, path, beside).catch(() => false);
    const left: string[] = [];
    for (const x of new Set([path, ...beside])) if (await this.folder.exists(join(entry, nameOf(x))).catch(() => false)) left.push(x === path ? name : nameOf(x));
    this.stillInTrash(left, e);
  }

  async saveReferences(): Promise<void> {
    this.checkWritable();
    if (this.referencesHeld) throw new SiProjectError(this.referencesHeld);
    await this.writeJson(REFERENCES_FILE, this.references);
  }

  // ---------------------------------------------------------------- sections

  /** A new section at `index` among the top-level ones, or in the Custom section `parentId`. */
  addSection(type: 'text' | 'data' | 'file' | 'xray', name: string, index?: number, parentId: string | null = null): Promise<SiSection> { return this.exclusive(() => this.addSectionNow(type, name, index, parentId)); }

  private async addSectionNow(type: 'text' | 'data' | 'file' | 'xray', name: string, index?: number, parentId: string | null = null): Promise<SiSection> {
    this.checkWritable();
    const parent = parentId ? this.section(parentId) : null;
    if (parent && (parent.type !== 'text' || this.depth(parent) >= MAX_SECTION_DEPTH)) throw new SiProjectError(`A sub-section can only go in a Custom section, at most ${MAX_SECTION_DEPTH} levels deep.`);
    const id = newId('s');
    const folder = join(SECTIONS_DIR, `${id}_${slugify(name, SECTION_SLUG)}`);
    const data: Json = { id, type, name };
    if (type === 'file') Object.assign(data, { file: null, heading: '', caption: '' });
    if (type === 'data') Object.assign(data, { id_table: [], default_fields: projectDefaultFieldsOf(this.settings), compound_order: [] });
    // (as SI Assistant makes one, SPEC §13v: the CIF in "file", the view, the compound it shows, the captions and the crystal data table)
    if (type === 'xray') Object.assign(data, { file: null, block: '', view: {}, compound: '', anchored: false, caption: '', table: true, table_caption: '', table_values: {}, table_hidden: [] });
    const s: SiSection = { id, type, name, folder, data, items: [], children: [], parentId };
    await this.saveSection(s);
    if (type === 'text') { await this.folder.writeText(join(folder, TEXT_CONTENT_FILE), ''); }
    const list = parent ? parent.children : this.top;
    list.splice(index === undefined ? list.length : Math.max(0, Math.min(index, list.length)), 0, s);
    try { await this.saveSettings(); } catch (e) {
      // (not in the saved tree: not here either, and no file of it is left)
      if (list.includes(s)) list.splice(list.indexOf(s), 1);
      for (const x of [SECTION_FILE, TEXT_CONTENT_FILE]) await this.folder.remove(join(folder, x)).catch(() => {});
      throw e;
    }
    return s;
  }

  /**
   * The Spectra section (SI Assistant's ensure_spectra_section): every project has one, where the
   * compounds' spectra print and their pages are set out. A project without one (made here, or
   * before SI Assistant had it) gets it at the end of its tree when it is opened for editing, its
   * settings started from the older ones in project.json ("spectra_per_page", "structure_corner",
   * then taken out) and `extra` (Chemweave's own starting values). Null when the project is
   * read-only or a section that couldn't be read may be it.
   */
  ensureSpectraSection(extra: Partial<SpectrumLayout> = {}): Promise<SiSection | null> {
    return this.exclusive(async () => {
      const have = this.sections.find((s) => s.type === 'spectra');
      if (have || this.readOnly) return have ?? null;
      if ([...this.skipped.values()].some((f) => f.split('/').length === 2 && f.startsWith(SECTIONS_DIR + '/'))) return null;
      // (the same ID wherever it is added: two people who each open an older project add one section, not two)
      const id = SPECTRA_ID;
      const folder = join(SECTIONS_DIR, `${id}_${slugify(SPECTRA_NAME, SECTION_SLUG)}`);
      const data: Json = { id, type: 'spectra', name: SPECTRA_NAME, defaults: defaultsJson({ ...sectionDefaults(null, this.settings), ...extra }) };
      const s: SiSection = { id, type: 'spectra', name: SPECTRA_NAME, folder, data, items: [], children: [], parentId: null };
      await this.saveSection(s);
      this.top.push(s);
      try {
        await this.changeSettings(['spectra_per_page', 'structure_corner'], () => { delete this.settings.spectra_per_page; delete this.settings.structure_corner; });
      } catch (e) {
        // (its file stays: another person's copy may have the same one)
        if (this.top.includes(s)) this.top.splice(this.top.indexOf(s), 1);
        throw e;
      }
      return s;
    });
  }

  /** Rename a section (its folder keeps its first name: renaming folders upsets sync programs). */
  async renameSection(id: string, name: string): Promise<void> {
    this.checkWritable();
    const s = this.section(id);
    if (!name.trim()) throw new SiProjectError('Enter a section name.');
    await this.savedOr([[s, ['name']], [s.data, ['name']]], () => { s.data.name = s.name = name.trim(); }, () => this.saveSection(s));
  }

  /** Move a section to `index` among the sections of `parentId` (null: the top level). */
  moveSection(id: string, index: number, parentId: string | null): Promise<void> { return this.exclusive(() => this.moveSectionNow(id, index, parentId)); }

  private async moveSectionNow(id: string, index: number, parentId: string | null): Promise<void> {
    this.checkWritable();
    const s = this.section(id);
    const parent = parentId ? this.section(parentId) : null;
    if (parent) {
      if (parent.type !== 'text') throw new SiProjectError('Sections can only go inside a Custom section.');
      for (let p: SiSection | null = parent; p; p = this.parent(p)) if (p === s) throw new SiProjectError('A section cannot go inside itself.');
      const height = (x: SiSection): number => 1 + Math.max(0, ...x.children.map(height));
      if (this.depth(parent) + height(s) > MAX_SECTION_DEPTH) throw new SiProjectError(`Sections go at most ${MAX_SECTION_DEPTH} levels deep.`);
    }
    // (an X-ray structure printed under its compound becomes a section of its own in the tree)
    const under = [...this.anchored.keys()].find((id) => this.anchored.get(id)!.includes(s)) ?? '';
    const from = under ? (this.anchored.get(under) ?? []) : s.parentId ? this.section(s.parentId).children : this.top;
    const at = from.indexOf(s);
    if (at < 0) throw new SiProjectError(`“${s.name}” can’t be moved from where it is.`);
    // (also one that shows no compound now: a place chosen for it is its own)
    const wasIn = s.parentId, wasAnchored = s.type === 'xray' && !!s.data.anchored;
    if (wasAnchored) {
      s.data.anchored = false;
      try { await this.saveSection(s); } catch (e) { if (!(e instanceof ChangedOutsideError)) s.data.anchored = true; throw e; }
    }
    from.splice(at, 1);
    const to = parent ? parent.children : this.top;
    if (to === from && index > at) index--;
    to.splice(Math.max(0, Math.min(index, to.length)), 0, s);
    s.parentId = parent?.id ?? null;
    if (under && !from.length) this.anchored.delete(under);
    try { await this.saveSettings(); } catch (e) {
      // (the saved tree has it where it was)
      if (to.includes(s)) to.splice(to.indexOf(s), 1);
      from.splice(at, 0, s);
      s.parentId = wasIn;
      if (under) this.anchored.set(under, from);
      if (wasAnchored) {
        s.data.anchored = true;
        if (!(await this.sectionSavedQuietly(s)) && e instanceof Error) e.message += ` “${s.name}” could not be saved again under its compound: it is saved with the next change to it, so make one before you close the project.`;
      }
      throw e;
    }
  }

  /**
   * Print an X-ray structure under the compound it shows (the last of those there), or as a section
   * of its own again: right after the compound's section (its section at the top level).
   */
  setXrayUnderCompound(id: string, under: boolean): Promise<void> { return this.exclusive(() => this.setXrayUnderNow(id, under)); }

  private async setXrayUnderNow(id: string, under: boolean): Promise<void> {
    this.checkWritable();
    const s = this.section(id);
    if (s.type !== 'xray') throw new SiProjectError('Only an X-ray structure can be printed under its compound.');
    const cid = str(s.data.compound);
    const c = this.compounds.find((x) => x.id === cid);
    const list = [...this.anchored.values()].find((l) => l.includes(s));
    if (!under) {
      if (!list) {
        // (one kept for the next compound chosen, while it shows none: it stays where it is)
        if (s.data.anchored) await this.changeSection(s, ['anchored'], () => { s.data.anchored = false; });
        return;
      }
      let top: SiSection | null = c ? this.section(c.sectionId) : null;
      while (top?.parentId) top = this.parent(top);
      const at = top ? this.top.indexOf(top) : -1;
      await this.moveSectionNow(id, at < 0 ? this.top.length : at + 1, null);
      return;
    }
    if (list) return;
    if (!c) throw new SiProjectError('Choose the compound the structure shows first (Shows, on its page).');
    const last = Math.max(0, ...(this.anchored.get(cid) ?? []).map(anchorOrder));
    // (saving it puts it there: followCompound)
    await this.savedOr([[s.data, ['anchored', 'anchor_order']]], () => { Object.assign(s.data, { anchored: true, anchor_order: last + 1 }); }, () => this.saveSection(s));
    // (it is saved under its compound: a tree that still lists it is put right when the project is opened, or by the next save)
    await this.savedQuietly(PROJECT_FILE, () => this.saveSettings());
  }

  /** Move an X-ray structure printed under its compound up (-1) or down (+1) among those there; false at the end of the list. */
  moveXrayUnder(id: string, step: number): Promise<boolean> {
    return this.exclusive(async () => {
      this.checkWritable();
      const s = this.section(id);
      const list = [...this.anchored.values()].find((l) => l.includes(s));
      if (!list) return false;
      const i = list.indexOf(s), j = i + step;
      if (j < 0 || j >= list.length) return false;
      const next = [...list];
      next.splice(j, 0, ...next.splice(i, 1));
      // (numbered from 1 in the new order; only those whose number changes are saved)
      for (const [k, x] of next.entries()) {
        if (x.data.anchor_order === k + 1) continue;
        try { await this.savedOr([[x.data, ['anchor_order']]], () => { x.data.anchor_order = k + 1; }, () => this.saveSection(x)); } catch (e) {
          list.sort(byAnchorOrder);
          throw e;
        }
      }
      list.sort(byAnchorOrder);
      return true;
    });
  }

  /**
   * Move a section, with its sub-sections, to the project's Trash as one item, in the form SI
   * Assistant's Trash shows and restores (the Spectra section stays: it can't be deleted).
   */
  deleteSection(id: string): Promise<void> { return this.exclusive(() => this.deleteSectionNow(id)); }

  /** Why a section can't be deleted (it is the Spectra section or holds it), or null. */
  sectionHeld(s: SiSection): string | null {
    if (!this.subtree(s).some((x) => x.type === 'spectra')) return null;
    return s.type === 'spectra' ? 'The Spectra section can’t be deleted: it holds the compounds’ spectra pages. Leave it out of the compiled SI in Compile instead.' : `“${s.name}” holds the Spectra section, which can’t be deleted. Move the Spectra section out of it first.`;
  }

  private async deleteSectionNow(id: string): Promise<void> {
    this.checkWritable();
    const s = this.section(id);
    const all = this.subtree(s);
    const held = this.sectionHeld(s);
    if (held) throw new SiProjectError(held);
    const anchoredTo = s.type === 'xray' && s.data.anchored ? str(s.data.compound) : '';
    const list = anchoredTo ? (this.anchored.get(anchoredTo) ?? []) : s.parentId ? this.section(s.parentId).children : this.top;
    const index = list.indexOf(s);
    // (its own node of the whole tree, with any unreadable sub-sections in their places: merged
    // alone, an unreadable section elsewhere would be put in front of it)
    const find = (ns: Json[]): Json | null => { for (const n of ns) { if (n.id === s.id) return n; const got = find((n.children as Json[]) ?? []); if (got) return got; } return null; };
    const tree = find(this.mergeTree(this.treeJson(this.top), this.savedTree)) ?? this.treeJson([s])[0] ?? { id: s.id };
    const entry = await this.moveToTrash(all.map((x) => x.folder), 'section', s.name, {
      section_id: s.id, type: s.type, original_index: index, siblings: list.map((x) => x.id), parent_id: s.parentId ?? '', tree, subsections: all.length - 1,
      ...(anchoredTo ? { anchored_to: anchoredTo } : {}),
    });
    if (index >= 0) list.splice(index, 1);
    const pages = all.flatMap((x) => [x, ...x.items, ...x.items.flatMap((i) => (i.kind === 'scheme' ? i.children : []))]);
    for (const x of pages) this.gone.add(x);
    if (anchoredTo && !list.length) this.anchored.delete(anchoredTo);
    try { await this.saveSettings(); } catch (e) {
      // (the saved tree still has it: it comes back out of the Trash)
      if (!entry || await this.untrash(entry, s.folder, all.slice(1).map((x) => x.folder), true)) {
        if (index >= 0) list.splice(index, 0, s);
        if (anchoredTo) this.anchored.set(anchoredTo, list);
        await this.backFromTrash(pages, e, s);
      } else {
        this.stillInTrash([s.name], e);
        // (as below: they aren't in the Trash with it)
        await this.freeAnchored(all.filter((x) => x.type === 'data').flatMap((x) => compoundsOf(x).map((c) => c.id)), null).catch(() => {});
      }
      throw e;
    }
    // X-ray structures under the compounds of a deleted Data section stay in the project, in the tree
    await this.freeAnchored(all.filter((x) => x.type === 'data').flatMap((x) => compoundsOf(x).map((c) => c.id)), null);
  }

  /**
   * X-ray structures under compounds that are going away: put in the tree (after `after`'s
   * top-level section, else at the end), not under a compound any more, as SI Assistant does.
   */
  private async freeAnchored(compoundIds: string[], after: SiSection | null): Promise<void> {
    const freed: SiSection[] = [];
    for (const cid of compoundIds) { pushAll(freed, this.anchored.get(cid) ?? []); this.anchored.delete(cid); }
    if (!freed.length) return;
    let top = after;
    while (top && top.parentId) top = this.parent(top);
    let index = top && this.top.includes(top) ? this.top.indexOf(top) + 1 : this.top.length;
    for (const x of freed) {
      x.data.anchored = false;
      x.parentId = null;
      this.top.splice(index++, 0, x);
      // (one that can't be saved now comes back into the tree at the next opening anyway)
      await this.sectionSavedQuietly(x);
    }
    // (nor is what was deleted reported as not deleted over it)
    await this.savedQuietly(PROJECT_FILE, () => this.saveSettings());
  }

  /** Pages that came back out of the Trash can be saved again; one whose folder is still there (a file in it is open) can't, or it would be made anew without its files. The error `e` then says that it is still in the Trash. */
  private async backFromTrash(pages: readonly (SiSection | SiScheme | SiCompound)[], e: unknown, after: SiSection): Promise<void> {
    const left: string[] = [], stuck: string[] = [];
    for (const x of pages) {
      if (await this.folder.exists(x.folder)) { this.gone.delete(x); continue; }
      if ('kind' in x && x.kind === 'compound') stuck.push(x.id);
      // (one with a folder of its own beside the main one's: a compound inside a section's stayed with it)
      if (!pages.some((y) => y !== x && x.folder.startsWith(`${y.folder}/`))) left.push('type' in x ? x.name : x.kind === 'compound' ? compoundName(x) || 'unnamed compound' : str(x.data.name) || 'Scheme');
    }
    // (an X-ray structure under a compound that stayed there is in the tree, as after a deletion)
    await this.freeAnchored(stuck, after).catch(() => {});
    this.stillInTrash(left, e);
  }

  /** The error of a deletion that could not finish says what could not be put back either. */
  private stillInTrash(left: readonly string[], e: unknown): void {
    if (left.length && e instanceof Error) e.message += ` ${left.map((x) => `“${x}”`).join(', ')} could not be put back and ${left.length === 1 ? 'is' : 'are'} still in the Trash: restore ${left.length === 1 ? 'it' : 'them'} from there.`;
  }

  /** A page is in its list again after a save without it was refused: the other program's order, which has it, is not one of a page that isn't shown. */
  private isHere(x: { id: string }): void { if (this.skipped.get(x.id) === '') this.skipped.delete(x.id); }

  /** A section's pages as they were (`was`, and the order it was read or saved with), after a save of others failed; another program's order, taken in meanwhile, is followed. */
  private pagesBack(s: SiSection, was: readonly (SiCompound | SiScheme)[], order: Json[string], e: unknown): void {
    s.items.splice(0, s.items.length);
    pushAll(s.items, was);
    for (const x of was) this.isHere(x);
    if (e instanceof ChangedOutsideError) this.takeOrder(s.items, s.data.compound_order); else s.data.compound_order = order;
  }

  /** A section and the sections under it, the section first. */
  subtree(s: SiSection): SiSection[] { return [s, ...s.children.flatMap((c) => this.subtree(c))]; }

  /** Move a scheme page, with its compound pages, to the Trash as one item SI Assistant restores. */
  deleteScheme(id: string): Promise<void> { return this.exclusive(() => this.deleteSchemeNow(id)); }

  private async deleteSchemeNow(id: string): Promise<void> {
    this.checkWritable();
    const k = this.scheme(id);
    const s = this.section(k.sectionId);
    const index = s.items.indexOf(k), had = [...s.items], order = s.data.compound_order;
    const folders = k.children.map((c) => c.folder);
    const entry = await this.moveToTrash([k.folder, ...folders], 'scheme', str(k.data.name) || 'Scheme', {
      scheme_id: k.id, section_id: s.id, section_name: s.name, original_index: index, siblings: this.orderOf(s), children: folders.map(nameOf),
    });
    if (index >= 0) s.items.splice(index, 1);
    this.gone.add(k);
    for (const c of k.children) this.gone.add(c);
    try { await this.saveSection(s); } catch (e) {
      // (the saved section still has it: it comes back out of the Trash)
      if (!entry || await this.untrash(entry, k.folder, folders, true)) {
        this.pagesBack(s, had, order, e);
        await this.backFromTrash([k, ...k.children], e, s);
      } else {
        this.stillInTrash([str(k.data.name) || 'Scheme'], e);
        // (the X-ray structures under its compounds aren't in the Trash with them)
        await this.freeAnchored(k.children.map((c) => c.id), s).catch(() => {});
      }
      throw e;
    }
    await this.freeAnchored(k.children.map((c) => c.id), s);
  }

  /** The text of a Custom section. */
  readSectionText(s: SiSection): Promise<string> { return this.readGuarded(join(s.folder, TEXT_CONTENT_FILE)); }
  /** `was`: the texts the page it was typed in knows it by; a text another program saved meanwhile is then not replaced unasked. Without it, `text` was made from the file as it is now. */
  async writeSectionText(s: SiSection, text: string, was?: readonly string[]): Promise<void> {
    this.checkWritable();
    // (before a file is written or moved: a section in the Trash, or from before the project was read again, is left)
    this.checkThere(s, s.name);
    await this.writeOver(join(s.folder, TEXT_CONTENT_FILE), text, was);
  }
  /** The same check by itself, before the other files of a change that ends with that save are written. */
  checkSectionText(s: SiSection, text: string, was: readonly string[]): Promise<void> { return this.checkText(join(s.folder, TEXT_CONTENT_FILE), text, was); }

  /**
   * An older Custom section's captions (on its figure and table lines in the text) moved to the
   * figures and tables themselves (object-captions.ts); true when something moved. Nothing is
   * written in a project open read-only, nor for a figure or table that can't be found or read.
   * Done with the first change to the section's text (in that change's step of Undo), and after an
   * import: a section only looked at is never written (its page shows the captions as moved).
   */
  liftSectionCaptions(s: SiSection, keepInline?: ReadonlySet<string>): Promise<boolean> {
    return this.exclusive(() => this.liftSectionCaptionsNow(s, keepInline));
  }

  private async liftSectionCaptionsNow(s: SiSection, keepInline?: ReadonlySet<string>): Promise<boolean> {
    if (this.readOnly || s.type !== 'text') return false;
    this.checkThere(s, s.name);
    const text = await this.readSectionText(s);
    if (!text.includes('!')) return false;
    const figs = isObj(s.data.figures) ? s.data.figures : {};
    const tables = new Map<string, Json | null>();
    for (const q of parseMarkup(text)) if (q.table && isCaptionTableId(q.table) && !tables.has(q.table)) tables.set(q.table, await this.readTable(s, q.table));
    const got = liftCaptions(text, (kind, id) => kind === 'figure' ? (Object.hasOwn(figs, id) ? figs[id] : null) : tables.get(id), keepInline);
    if (!got.changed) return false;

    const raw = got.captions.length ? await this.folder.readText(PREVIEW_FORMAT_FILE) : null;
    const formats = raw ? parsePreviewFormats(raw) : null;
    let formatText: string | null = null;
    if (raw && formats?.length) {
      // (best effort: formatting that can't be moved stays as it was, and never stops the text's save)
      try {
        const { rekeyCaptionFormats } = await import('./compile-doc');
        const rekeyed = await rekeyCaptionFormats(this, s, got.captions, formats);
        if (rekeyed !== formats) formatText = previewFormatsJson(rekeyed, previewFormatVersion(raw));
      } catch (e) {
        console.warn('Live Preview formatting of moved captions not re-keyed', e);
      }
    }

    // Save captions before removing the text, with the old sources available for a retry on failure.
    const restore: (() => Promise<void>)[] = [];
    try {
      const figures = got.captions.filter((c) => c.kind === 'figure');
      if (figures.length) {
        const next = cloneJson(figs), file = join(s.folder, SECTION_FILE), had = await this.folder.readBytes(file);
        for (const c of figures) (next[c.id] as Json)[CAPTION_KEY] = c.caption;
        await this.saveSectionFigures(s, next);
        // (each caption taken off again, not the figures as they were: a save takes in what another program changed in them)
        const captionsOff = (): Promise<boolean> => {
          const back = cloneJson(isObj(s.data.figures) ? s.data.figures : {});
          for (const c of figures) if (isObj(back[c.id]) && (back[c.id] as Json)[CAPTION_KEY] === c.caption) putBackKey(back[c.id] as Json, CAPTION_KEY, isObj(figs[c.id]) && Object.hasOwn(figs[c.id] as Json, CAPTION_KEY) ? [(figs[c.id] as Json)[CAPTION_KEY]] : [], Object.keys(isObj(figs[c.id]) ? figs[c.id] as Json : {}));
          return this.savedQuietly(file, () => this.saveSectionFigures(s, back));
        };
        // (refused over another program's caption of one of them: that one stays, and the others go once more)
        restore.push(async () => { for (let n = 0; n <= figures.length && !(await captionsOff()); n++); await this.tookOff(file, had); });
      }
      for (const c of got.captions) {
        if (c.kind !== 'table') continue;
        const t = tables.get(c.id)!;
        const next = { ...t, [CAPTION_KEY]: c.caption };
        copyFloats(t, next);
        const path = await tableFile(this.folder, s.folder, c.id), had = await this.folder.readBytes(path);
        await this.writeJson(path, next);
        // (its caption only: what another program changed in it since stays)
        restore.push(async () => {
          const now = await this.readTable(s, c.id);
          if (now?.[CAPTION_KEY] !== c.caption) return;
          putBackKey(now, CAPTION_KEY, Object.hasOwn(t, CAPTION_KEY) ? [t[CAPTION_KEY]] : [], Object.keys(t));
          await this.writeJson(path, now);
          await this.tookOff(path, had);
        });
      }
      if (formatText !== null && raw !== null) {
        await this.folder.writeText(PREVIEW_FORMAT_FILE, formatText);
        restore.push(() => this.folder.writeText(PREVIEW_FORMAT_FILE, raw));
      }
      await this.writeSectionText(s, got.text);
    } catch (e) {
      for (const undo of restore.reverse()) await undo().catch(() => {});
      throw e;
    }
    return true;
  }

  /** A figure's or table's caption as it keeps it (null: it is gone, or keeps none). */
  async objectCaption(s: SiSection, kind: 'figure' | 'table', id: string): Promise<string | null> {
    if (kind === 'table') return storedCaption(await this.readTable(s, id));
    const figs = isObj(s.data.figures) ? s.data.figures : {};
    return Object.hasOwn(figs, id) ? storedCaption(figs[id]) : null;
  }

  /** A figure's or table's caption changed (the Live Preview's typing) from `was`: one that another program changed since is not replaced. */
  async setObjectCaption(s: SiSection, kind: 'figure' | 'table', id: string, caption: string, was?: string): Promise<void> {
    const checkCaption = (x: Json): void => {
      const now = str(x[CAPTION_KEY]);
      if (was !== undefined && now !== was && now !== caption) throw new SiProjectError('Another program changed this caption meanwhile, so yours was not saved. Make the change again once the new caption is shown.');
    };
    if (kind === 'table') {
      return this.exclusive(async () => {
        this.checkWritable();
        const t = await this.readTable(s, id);
        if (!t) throw new SiProjectError('This table is no longer in the project.');
        checkCaption(t);
        t[CAPTION_KEY] = caption;
        await this.writeJson(await tableFile(this.folder, s.folder, id), t);
      });
    }
    await this.setFigureEntry(s, id, (entry) => {
      if (!entry) throw new SiProjectError('This figure is no longer in the project.');
      checkCaption(entry);
      entry[CAPTION_KEY] = caption;
      return entry;
    });
  }

  /** A table of a Custom section's text (tables/t-….json), null when it is missing or can't be read. */
  async readTable(s: SiSection, id: string): Promise<Json | null> {
    const got = await this.readJson(await tableFile(this.folder, s.folder, id));
    return got.ok && got.data && typeof got.data === 'object' && !Array.isArray(got.data) ? withOwnIds(got.data as Json) : null;
  }
  /** Change a table as its file has it now, with no other change of it in between (saveTableEdits). */
  changeTable(s: SiSection, id: string, change: (table: Json) => void): Promise<void> {
    return this.exclusive(async () => {
      const t = await this.readTable(s, id);
      if (!t) throw new SiProjectError(`The table’s file (${await tableFile(this.folder, s.folder, id)}) is missing or could not be read.`);
      change(t);
      await this.writeTable(s, t);
    });
  }

  /** (`table` as readTable gave it, or checked like that: what its rows are called is taken to be right.) */
  async writeTable(s: SiSection, table: Json): Promise<void> {
    this.checkWritable();
    await this.writeJson(await tableFile(this.folder, s.folder, String(table.id)), markIds(table));
  }

  /**
   * Save a mounted table editor's changes, taking the caption from disk unless it was edited. With
   * `base` (the table as the editor last read or saved it), what the editor left as it was is
   * taken from disk too, so a change made elsewhere meanwhile (a column width dragged in the Live
   * Preview) is kept, and put in `table` for the editor's next save. Rows or columns changed in
   * both are put together (table-merge.ts). Gives what was saved. `on.before` and `on.changed` are
   * called just before and after `table` gets other rows or columns, with nothing else running between;
   * `told`: what the person is to be told where both changed one thing (the editor's stays), and `file`:
   * the table as the file had it, which `table` is now an edit of, whether or not it can be written.
   * `on.replacedCaption`: the caption given took the place of another one the file had got meanwhile (none of
   * `on.captionWas`, the captions its box knows it by).
   * `on.room`: how many cells the table may have, with the other tables on its page.
   */
  saveTableEdits(s: SiSection, id: string, table: Json, caption?: string, base?: Json, on: { before?: () => void; changed?: (told: Told, file: Json) => void; captionWas?: readonly string[]; replacedCaption?: () => void; room?: number } = {}): Promise<Json> {
    return this.exclusive(async () => {
      this.checkWritable();
      const current = await this.readTable(s, id);
      if (!current) throw new SiProjectError('This table is no longer in the project.');
      const tooLarge = (): SiProjectError => new SiProjectError('This table was changed in the project’s folder and would now have more than 20,000 cells, so it can’t be saved over.');
      const checkSize = (t: Json): void => { if (tableSize(t) > MAX_EDITED_CELLS) throw tooLarge(); };
      checkSize(current);
      const next = { ...table };
      copyFloats(table, next);
      let tell = (): void => {};
      if (base) {
        const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
        // (squared up as the editor squares what it reads, so a file with short rows doesn't take back the editor's filled-in cells)
        const disk = cloneJson(current);
        squareUp(disk);
        const isNew = GRID_KEYS.some((k) => k !== IDS_KEY && !same(disk[k], base[k])) && GRID_KEYS.some((k) => k !== IDS_KEY && !same(disk[k], table[k])) || Object.keys(disk).some((k) => isOneOfTwo(base, table, disk, k));
        if (isNew) on.before?.();
        let got: Merged;
        try { got = mergeWhole(base, table, disk, on.room); } catch (e) { throw e instanceof TooManyCells ? tooLarge() : e; }
        checkSize(got.table);
        for (const to of [table, next]) {
          for (const k of Object.keys(to)) if (!Object.hasOwn(got.table, k)) delete to[k];
          Object.assign(to, got.table);
          copyFloats(got.table, to);
        }
        if (isNew) tell = () => on.changed?.(got, disk);
      }
      let replaced = false;
      if (caption !== undefined) {
        // (changed there too, to another one: this one stays, said as for the label once it is saved)
        const other = current[CAPTION_KEY];
        replaced = on.captionWas !== undefined && str(other) !== caption && !on.captionWas.includes(str(other));
        next[CAPTION_KEY] = caption;
      } else if (Object.hasOwn(current, CAPTION_KEY)) next[CAPTION_KEY] = current[CAPTION_KEY];
      else delete next[CAPTION_KEY];
      markIds(next);
      // (a copy as written: the editor's cells can change while the file is written)
      const written = cloneJson(next);
      tell();
      await this.writeJson(await tableFile(this.folder, s.folder, id), written);
      if (replaced) on.replacedCaption?.();
      return written;
    });
  }

  /** A file of a section's (a picture in images/), or null. */
  readSectionFile(s: SiSection, rel: string): Promise<Uint8Array | null> {
    return this.folder.readBytes(join(s.folder, rel));
  }

  /**
   * Put a picture in a section's images/ folder under a name no picture there has, whatever its
   * extension (as SI Assistant names them), with its originals beside it under the same name
   * (`others`: extension → bytes, e.g. a drawing's CDXML); gives its path from the section's folder. The files
   * made are added to `made`, for removeMade when what names the picture can't be saved.
   */
  async addSectionPicture(s: SiSection, name: string, bytes: Uint8Array, others: Record<string, Uint8Array> = {}, made: Made = []): Promise<string> {
    return this.addPictureIn(s.folder, name, bytes, others, made);
  }

  /** Files made for a change that could not be saved go again: nothing would name them. */
  async removeMade(made: Made): Promise<void> {
    for (const [path, bytes] of made) {
      // (one that another program has written since is that program's: it stays)
      const now = await this.folder.readBytes(path).catch(() => null);
      if (now && sameBytes(now, bytes)) await this.folder.remove(path).catch(() => {});
    }
  }
  /** Store a table made for a text whose save can fail: its file is one of `made`. */
  async writeMadeTable(s: SiSection, table: Json, made: Made): Promise<void> {
    this.checkWritable();
    const path = await tableFile(this.folder, s.folder, str(table.id)), marked = markIds(table);
    await this.writeJson(path, marked);
    // (as written, not as read back: another program can have written it by then)
    made.push([path, new TextEncoder().encode(dumpPyJson(marked))]);
  }

  private async addPictureIn(folder: string, name: string, bytes: Uint8Array, others: Record<string, Uint8Array> = {}, made: Made = []): Promise<string> {
    this.checkWritable();
    const s = { folder };
    const clean = safeFilename(name);
    const beside = Object.keys(others).map((e) => `.${e}`);
    // (every file there, whatever its extension: a .wmf or .webp of the same name is never written over)
    const taken = new Set((await this.folder.entries(join(s.folder, 'images'))).filter((e) => !e.folder).map((e) => {
      const d = e.name.lastIndexOf('.');
      return (d > 0 ? e.name.slice(0, d) : e.name).toLowerCase();
    }));
    const { stem, ext } = newFilename(clean, 1, beside);
    let pick = stem;
    for (let n = 2; taken.has(pick.toLowerCase()); n++) pick = newFilename(clean, n, beside).stem;
    const files: [string, Uint8Array][] = [[pick + ext, bytes], ...Object.entries(others).map(([e, b]): [string, Uint8Array] => [`${pick}.${e}`, b])];
    const here: Made = [];
    try {
      for (const [file, b] of files) { const path = join(s.folder, 'images', file); await this.folder.writeBytes(path, b); here.push([path, b]); }
    } catch (e) {
      // (a picture without its originals is not kept)
      await this.removeMade(here);
      throw e;
    }
    pushAll(made, here);
    return `images/${pick}${ext}`;
  }

  // ---------------------------------------------------------------- texts with figures and tables
  // A text owner is a Custom section, or 'general' (General Information: its pictures and tables
  // in front/, its figures in front/front.json), as SI Assistant keeps them.

  /** The figures an owner has stored: {figure id: {file, label, width?}}. */
  async ownerFigures(owner: SiSection | 'general'): Promise<Json> {
    const data = owner === 'general' ? await this.frontData() : owner.data;
    return isObj(data.figures) ? data.figures : {};
  }

  /** Which text a figure is in (a section's, or General Information's), with its entry; null when none has it. */
  async figureOwnerOf(id: string): Promise<{ owner: SiSection | 'general'; folder: string; entry: Json } | null> {
    for (const s of this.sections) {
      const figs = isObj(s.data.figures) ? s.data.figures : null;
      if (figs && Object.hasOwn(figs, id) && isObj(figs[id])) return { owner: s, folder: s.folder, entry: figs[id] as Json };
    }
    const front = await this.frontData();
    const figs = isObj(front.figures) ? front.figures : null;
    return figs && Object.hasOwn(figs, id) && isObj(figs[id]) ? { owner: 'general', folder: 'front', entry: figs[id] as Json } : null;
  }

  /** A figure's entry changed (its picture, or how its picture was edited), saved with its text's file. */
  async setFigureEntry(owner: SiSection | 'general', id: string, entry: Json | ((current: Json | null) => Json)): Promise<void> {
    this.checkWritable();
    const update = (figures: unknown): Json => {
      const figs = isObj(figures) ? figures : {};
      const current = Object.hasOwn(figs, id) ? figs[id] : null;
      const next = { ...figs, [id]: typeof entry === 'function' ? entry(isObj(current) ? cloneJson(current) : null) : entry };
      copyFloats(figs, next);
      return next;
    };
    if (owner === 'general') {
      const at = this.asked, data = await this.frontDataToChange();
      data.figures = update(data.figures);
      await this.askedAt(at, () => this.writeJson('front/front.json', data));
      return;
    }
    const at = this.asked;
    await this.exclusive(() => this.askedAt(at, () => this.saveSectionFigures(owner, update(owner.data.figures))));
  }

  /**
   * An older project's edited copy of a figure's picture (Crop and Rotate once saved one beside
   * the original, "<name> (edited).png") moved to the Trash once the figure shows its original again.
   * Only a file in the text's images/ that is not the original and that no other figure of the
   * text, and nothing in its text, shows or names.
   */
  async removeEditedCopy(owner: SiSection | 'general', id: string, copy: string, original: string): Promise<void> {
    this.checkWritable();
    if (owner !== 'general') this.checkThere(owner, owner.name);
    if (!copy || copy === original || !copy.startsWith('images/') || copy.includes('..')) return;
    // (General Information's figures unread: another figure may show the copy, so it stays)
    if (owner === 'general' && !(await this.frontFiguresReadable())) return;
    const figs = await this.ownerFigures(owner);
    if (Object.entries(figs).some(([k, v]) => k !== id && picturesOf(v).includes(copy))) return;
    if (owner !== 'general' && (await this.readSectionText(owner).catch(() => '')).includes(copy)) return;
    const path = join(owner === 'general' ? 'front' : owner.folder, copy);
    await this.moveToTrash([path], 'edited_picture', nameOf(copy), { owner: owner === 'general' ? 'general' : owner.id, object_id: id, original });
  }

  private async frontData(): Promise<Json> {
    const got = await this.readJson('front/front.json');
    return got.ok && isObj(got.data) ? got.data : {};
  }

  /**
   * front/front.json to change and write back: an error when it is there but could not be read (or
   * its figures are no list of figures), so its figures are never written over.
   */
  private async frontDataToChange(): Promise<Json> {
    const why = await this.frontDamage();
    if (why) throw new SiProjectError(`front/front.json (the figures of General Information) ${why}, so no figure of General Information was added or changed. Repair the file or restore it from a backup, then try again.`);
    const got = await this.readJson('front/front.json');
    return got.ok && isObj(got.data) ? got.data : {};
  }

  /** Why front/front.json can't be trusted ('' when it can, or is not there yet). */
  private async frontDamage(): Promise<string> {
    const got = await this.readJson('front/front.json');
    if (!got.ok) return got.why;
    if (got.data === undefined) return '';
    if (!isObj(got.data)) return 'could not be read: it does not hold the figures';
    if (got.data.figures !== undefined && !isObj(got.data.figures)) return 'could not be read: its list of figures is damaged';
    return '';
  }

  /** Stop with the same error as adding a General Information figure would when front/front.json can't be trusted (before a change that adds some). */
  async checkFrontFigures(): Promise<void> { await this.frontDataToChange(); }

  /** Whether General Information's figures (front/front.json) could be read: when not, nothing is forgotten or trashed for lack of them. */
  async frontFiguresReadable(): Promise<boolean> { return !(await this.frontDamage()); }

  /**
   * Store a picture as a new figure of a text (images/figure.png, under a name no picture there
   * has, with its vector original beside it when given); gives its id ("!figure{id}" in the text).
   */
  async addTextFigure(owner: SiSection | 'general', bytes: Uint8Array, ext: string, opts: { vector?: Uint8Array | null; vectorExt?: string; label?: string; width?: number | null; stem?: string } = {}): Promise<string> {
    this.checkWritable();
    const folder = owner === 'general' ? 'front' : owner.folder;
    // (read first: a damaged front.json stops it before the picture is stored)
    const front = owner === 'general' ? await this.frontDataToChange() : null;
    const others: Record<string, Uint8Array> = {};
    const vext = (opts.vectorExt ?? '').toLowerCase().replace(/^\./, '');
    if (opts.vector && (TEXT_FIGURE_VECTORS as readonly string[]).includes(vext)) others[vext] = opts.vector;
    const made: Made = [];
    const rel = await this.addPictureIn(folder, (opts.stem || 'figure') + (ext.startsWith('.') ? ext : `.${ext}`), bytes, others, made);
    const id = newId('f');
    const entry: Json = { file: rel, label: (opts.label ?? '').trim() };
    if (opts.width) { entry.width = Math.round(opts.width * 100) / 100; markFloat(entry, 'width'); }
    try {
      if (front) {
        const figs = isObj(front.figures) ? front.figures : (front.figures = {});
        figs[id] = entry;
        await this.writeJson('front/front.json', front);
      } else if (owner !== 'general') {
        // (in the project's queue, as every other change to the section's figures)
        await this.setFigureEntry(owner, id, entry);
      }
    } catch (e) {
      await this.removeMade(made);
      throw e;
    }
    return id;
  }

  /**
   * A copy of a section's picture in `to`'s images/ under a name no picture there has, with the
   * drawing or metafile it was made from beside it; gives its path there (null: the picture is gone).
   */
  private async copyPicture(from: SiSection, file: string, to: SiSection, made: Made = []): Promise<string | null> {
    const bytes = isSectionAttachment(file) ? await this.folder.readBytes(join(from.folder, file)) : null;
    if (!bytes) return null;
    const dot = nameOf(file).lastIndexOf('.');
    const ext = dot > 0 ? nameOf(file).slice(dot + 1).toLowerCase() : '';
    const stem = dot > 0 ? file.slice(0, file.length - (nameOf(file).length - dot)) : file;
    const others: Record<string, Uint8Array> = {};
    for (const x of TEXT_FIGURE_VECTORS) {
      const b = x !== ext ? await this.folder.readBytes(join(from.folder, `${stem}.${x}`)) : null;
      if (b) others[x] = b;
    }
    return this.addPictureIn(to.folder, nameOf(file), bytes, others, made);
  }

  /**
   * A copied figure pasted in a section's text as a figure of its own, `newFig` (maintainer,
   * 2026-12-21): its caption, width, crop, rotation and place as the one copied has them, its own
   * number (a label typed over the number stays with the one copied) and its own picture file.
   * `caption` is what its copied line showed, for one that keeps no caption (an older project's).
   */
  async copyTextFigure(from: SiSection, id: string, to: SiSection, newFig: string, caption = '', kept: Made = []): Promise<void> {
    this.checkWritable();
    this.checkThere(to, to.name);
    const figs = isObj(from.data.figures) ? from.data.figures : {};
    const was = Object.hasOwn(figs, id) && isObj(figs[id]) ? (figs[id] as Json) : null;
    if (!was) throw new SiProjectError('The copied figure is no longer in the project.');
    const entry = cloneJson(was);
    // (each file once: the picture shown is most often the original of its crop too)
    const copies = new Map<string, string | null>(), made: Made = [];
    try {
      for (const file of new Set(picturesOf(was))) copies.set(file, await this.copyPicture(from, file, to, made));
      const put = (o: Json, k: string): void => {
        if (typeof o[k] !== 'string' || !o[k]) return;
        const now = copies.get(o[k] as string);
        if (now) o[k] = now; else delete o[k];
      };
      put(entry, 'file');
      if (isObj(entry[EDIT_KEY])) { put(entry[EDIT_KEY] as Json, 'original'); put(entry[EDIT_KEY] as Json, 'copy'); }
      delete entry.label;
      // (its caption still in its line of the text, as an older project has it)
      if (storedCaption(was) === null) {
        const line = caption ? undefined : (await this.readSectionText(from)).split('\n').find((l) => l.includes(`{${id}}`) && parseMarkup(l)[0]?.figure === id);
        entry[CAPTION_KEY] = leadMarkerKept(line === undefined ? caption : writeMarkup([{ runs: parseMarkup(line)[0].runs }]));
      }
      await this.setFigureEntry(to, newFig, entry);
    } catch (e) {
      await this.removeMade(made);
      throw e;
    }
    pushAll(kept, made);
    const place = ownPlacement(this.settings, figureKey(id));
    if (Object.keys(place).length) await this.changeSettings([PLACEMENT_KEY], () => storeOwnPlacement(this.settings, figureKey(newFig), place));
  }

  /** Store a table of a text (in its tables/, tableFile); gives its id ("!table{id}" in the text). */
  async addTextTable(owner: SiSection | 'general', table: Json): Promise<string> {
    this.checkWritable();
    const id = str(table.id) || newId('t');
    const folder = owner === 'general' ? 'front' : owner.folder;
    await this.writeJson(await tableFile(this.folder, folder, id), { ...table, id });
    return id;
  }

  /** Several fields added to a compound at once (those it has are left), saved once. */
  async addFields(c: SiCompound, entries: FieldEntry[]): Promise<void> {
    this.checkWritable();
    await this.savedFieldsOr(c, entries.map((e) => e.key), () => { for (const e of entries) this.addFieldEntry(c, e); });
  }

  async setIdTable(sectionId: string, ids: string[]): Promise<void> {
    this.checkWritable();
    const s = this.dataSection(sectionId);
    await this.savedOr([[s.data, ['id_table']]], () => { s.data.id_table = ids.map((i) => String(i).trim()); }, () => this.saveSection(s));
  }

  /** `spare`: the custom fields not used, kept to be ticked again (left as they are when not given). */
  async setDefaultFields(sectionId: string, entries: FieldEntry[], spare?: FieldEntry[]): Promise<void> {
    this.checkWritable();
    const s = this.dataSection(sectionId);
    await this.savedOr([[s.data, ['default_fields', 'spare_fields']]], () => { s.data.default_fields = cloneJson(entries); storeSpare(s.data, spare); }, () => this.saveSection(s));
  }

  /**
   * The fields new Data sections start with; `everySection`: every Data section gets the list now
   * as well (each still keeps its own list from then on). When one can't be saved, those saved before it are put back.
   */
  setProjectDefaultFields(entries: FieldEntry[], everySection: boolean, spare?: FieldEntry[]): Promise<void> { return this.exclusive(() => this.setProjectDefaultFieldsNow(entries, everySection, spare)); }

  private async setProjectDefaultFieldsNow(entries: FieldEntry[], everySection: boolean, spare?: FieldEntry[]): Promise<void> {
    this.checkWritable();
    const done: { s: SiSection; was: Json[string] | undefined }[] = [], list = JSON.stringify(entries);
    try {
      if (everySection) for (const s of this.dataSections) {
        const was = cloneJson(s.data.default_fields);
        await this.setDefaultFields(s.id, entries);
        if (JSON.stringify(was) !== list) done.push({ s, was });
      }
      await this.savedOr([[this.settings, ['default_fields', 'spare_fields']]], () => { this.settings.default_fields = cloneJson(entries); storeSpare(this.settings, spare); }, () => this.saveSettings());
    } catch (e) {
      for (const { s, was } of done) {
        // (a list that another program changed was taken in with a save: it stays)
        if (JSON.stringify(s.data.default_fields) !== list) continue;
        if (was === undefined) delete s.data.default_fields; else s.data.default_fields = was;
        await this.sectionSavedQuietly(s);
      }
      throw e;
    }
  }

  /** The general procedures of a Data section: {id, name, title, sentence}. */
  generalProcedures(s: SiSection): Json[] {
    if (!Array.isArray(s.data.general_procedures)) return [];
    return (s.data.general_procedures as unknown[]).filter(isObj);
  }
  generalProcedure(gpId: string): { section: SiSection; gp: Json } | null {
    for (const s of this.dataSections) for (const gp of this.generalProcedures(s)) if (gp.id === gpId) return { section: s, gp };
    return null;
  }
  /** The general procedure a compound was made by (null: none, or it has no Procedure field). */
  compoundGp(c: SiCompound): Json | null {
    const v = valuesOf(c).procedure;
    const id = isObj(v) ? str(v.gp) : '';
    if (!id || !fieldKeys(c).includes('procedure')) return null;
    return this.generalProcedure(id)?.gp ?? null;
  }
  async readGpText(s: SiSection, gpId: string): Promise<string> {
    return this.readGuarded(join(s.folder, GP_DIR, `${safeFilename(gpId)}.txt`));
  }

  /** Add a general procedure to a Data section, named after the first free letter ("General Procedure C"). */
  async addGeneralProcedure(sectionId: string): Promise<Json> {
    this.checkWritable();
    const s = this.dataSection(sectionId);
    const used = new Set(this.dataSections.flatMap((x) => this.generalProcedures(x).map((g) => str(g.name))));
    const marks = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...Array.from({ length: 998 }, (_, i) => String(i + 1))];
    const name = `General Procedure ${marks.find((m) => !used.has(`General Procedure ${m}`))}`;
    const gp: Json = { id: newId('gp'), name, title: '', sentence: DEFAULT_GP_SENTENCE };
    await this.savedOr([[s.data, ['general_procedures']]], () => {
      if (!Array.isArray(s.data.general_procedures)) s.data.general_procedures = [];
      (s.data.general_procedures as Json[]).push(gp);
    }, () => this.saveSection(s));
    return gp;
  }

  /** Change a general procedure's name, title or compound sentence. */
  async updateGeneralProcedure(gpId: string, changes: { name?: string; title?: string; sentence?: string }): Promise<void> {
    this.checkWritable();
    const found = this.generalProcedure(gpId);
    if (!found) return;
    const keys = (['name', 'title', 'sentence'] as const).filter((k) => changes[k] !== undefined);
    await this.savedOr([[found.gp, keys]], () => { for (const k of keys) found.gp[k] = changes[k]!; }, () => this.saveSection(found.section));
  }

  /** Move a general procedure up (-1) or down (+1) in its section's list (the order they print in). */
  async moveGeneralProcedure(gpId: string, step: number): Promise<void> {
    this.checkWritable();
    const found = this.generalProcedure(gpId);
    if (!found) return;
    const list = found.section.data.general_procedures as Json[];
    const i = list.indexOf(found.gp), j = Math.max(0, Math.min(list.length - 1, i + step));
    await this.savedOr([[found.section.data, ['general_procedures']]], () => { list.splice(j, 0, ...list.splice(i, 1)); }, () => this.saveSection(found.section));
  }

  async writeGpText(gpId: string, text: string, was?: readonly string[]): Promise<void> {
    this.checkWritable();
    const found = this.generalProcedure(gpId);
    if (!found) return;
    await this.writeOver(join(found.section.folder, GP_DIR, `${safeFilename(gpId)}.txt`), text, was);
  }

  /**
   * The compounds made by a general procedure (they keep the choice when it is deleted, with a
   * warning). Not a compound whose Experimental procedure field is off its page: it prints no
   * "Prepared according to…" sentence, so it doesn't use the procedure.
   */
  gpUsers(gpId: string): SiCompound[] {
    return this.compounds.filter((c) => { const v = valuesOf(c).procedure; return isObj(v) && v.gp === gpId && fieldKeys(c).includes('procedure'); });
  }

  /** Move a general procedure (its text) to the Trash, where SI Assistant can restore it. */
  async deleteGeneralProcedure(gpId: string): Promise<void> {
    this.checkWritable();
    const found = this.generalProcedure(gpId);
    if (!found) return;
    const { section: s, gp } = found;
    const path = join(s.folder, GP_DIR, `${safeFilename(gpId)}.txt`);
    if (!(await this.folder.exists(path))) await this.folder.writeText(path, '');
    const list = s.data.general_procedures as Json[];
    const entry = await this.moveToTrash([path], 'gp', str(gp.name) || 'General procedure', { section_id: s.id, section_name: s.name, gp: cloneJson(gp), index: list.indexOf(gp), siblings: list.map((x) => str(x.id)) });
    try { await this.savedOr([[s.data, ['general_procedures']]], () => { list.splice(list.indexOf(gp), 1); }, () => this.saveSection(s)); } catch (e) {
      // (still listed: its text comes back out of the Trash)
      if (entry && this.generalProcedure(gpId)) await this.untrashOrSay(entry, path, [], e, str(gp.name) || 'General procedure');
      throw e;
    }
  }

  /** How many paragraphs of a Custom section's text place a figure or table (two or more for a paragraph copied). */
  async textObjectUses(s: SiSection, kind: 'figure' | 'table', id: string): Promise<number> {
    return (await this.readSectionText(s)).split('\n').filter((l) => placesObject(l, kind, id)).length;
  }

  /** The file a section's record names for itself (isSectionAttachment), or '' where that is one of its folders ("images"). */
  private async ownFile(s: SiSection, rel: string): Promise<string> {
    if (!isSectionAttachment(rel)) return '';
    const at = join(s.folder, rel.trim().replace(/[\\/]+/g, '/')), name = nameOf(at).toLowerCase();
    return (await this.folder.entries(parentOf(at)).catch(() => [])).some((e) => e.folder && e.name.toLowerCase() === name) ? '' : rel;
  }

  /**
   * Take a figure or table out of a Custom section: its paragraph leaves the text, and its picture
   * (with the drawing or metafile it was made from) or its table's file goes to the Trash, as SI
   * Assistant's Trash shows and restores them. `nth` (from 0): which of its places in the text goes,
   * when it is placed more than once (the first unless given).
   */
  async deleteTextObject(s: SiSection, kind: 'figure' | 'table', id: string, nth = 0): Promise<void> {
    this.checkWritable();
    // (before a file is written or moved: a section in the Trash, or from before the project was read again, is left)
    this.checkThere(s, s.name);
    const text = await this.readSectionText(s);
    const lines = text.split('\n');
    // (its placements as the text is read and printed)
    const places = lines.flatMap((l, i) => (placesObject(l, kind, id) ? [i] : []));
    if (nth < 0 || (nth > 0 && nth >= places.length)) throw new SiProjectError(`This ${kind} is no longer in that place in the text.`);
    const at = places[nth] ?? -1;
    const line = at >= 0 ? lines[at] : '';
    // (a paragraph copied, so the figure or table shows in two places: only this use goes, and its
    // record and file stay for the other)
    if (places.length > 1) {
      lines.splice(at, 1);
      await this.writeSectionText(s, lines.join('\n'), [text]);
      return;
    }
    const align = /^!align\{([^}]*)\}/.exec(line)?.[1] ?? '';
    const figs = isObj(s.data.figures) ? s.data.figures : {};
    const fig = kind === 'figure' && Object.hasOwn(figs, id) && isObj(figs[id]) ? (figs[id] as Json) : {};
    // (the caption the figure or table keeps, else an older project's, on its line)
    const caption = storedCaption(kind === 'figure' ? fig : await this.readTable(s, id)) ?? captionFromLine(line);
    // (never a folder or the section's own file, which a hand-edited or damaged record can name)
    let file = kind === 'figure' ? await this.ownFile(s, str(fig.file)) : (await tableFile(this.folder, s.folder, id)).slice(s.folder.length + 1);
    // (a picture another figure of the section shows too, or the text names, stays for it: a copy goes to the Trash)
    let ownOriginal: string | null = null, trashed: string | null = null, gone: string[] = [], textSaved = false;
    const made: Made = [];
    const content = join(s.folder, TEXT_CONTENT_FILE), raw = await this.folder.readBytes(content);
    // (when the text or the figures can't be saved after the files went, all of it is as it was)
    try {
      if (kind === 'figure' && file && (Object.entries(figs).some(([k, v]) => k !== id && picturesOf(v).includes(file)) || lines.some((l) => parseMarkup(l)[0].image === file))) {
        const was = file;
        file = (await this.copyPicture(s, was, s, made)) ?? '';
        if (pictureEditOf(fig)?.original === was) ownOriginal = file;
      }
      const main = join(s.folder, file);
      if (file && (await this.folder.exists(main))) {
        const stem = main.replace(/\.[^./]+$/, '');
        // (every vector copy addTextFigure keeps beside the picture: TEXT_FIGURE_VECTORS)
        // (one another figure of the section shows as its own file, in a project made elsewhere, stays)
        const others = new Set(Object.entries(figs).filter(([k]) => k !== id).flatMap(([, v]) => picturesOf(v).map((x) => join(s.folder, x))));
        const companions = kind === 'figure' && stem !== main ? TEXT_FIGURE_VECTORS.map((x) => `${stem}.${x}`).filter((x) => x !== main && !others.has(x)) : [];
        const plain = parseMarkup(caption).map((p) => p.runs.map((r) => r.text).join('')).join(' ').trim();
        // (an older project's edited copy: its original goes too, with how it was edited, so Restore
        // brings back both, unless another figure of the section shows that original; its vector copies, as
        // the picture's own, stay when another figure shows one of them: outside review of #1295)
        const edited = kind === 'figure' ? pictureEditOf(fig) : null;
        const edit = edited && ownOriginal !== null ? { ...edited, original: ownOriginal } : edited;
        const origPaths: string[] = [];
        if (edit && file !== edit.original && (await this.ownFile(s, edit.original))) {
          const shared = Object.entries(figs).some(([k, v]) => k !== id && isObj(v) && (str(v.file) === edit.original || (isObj(v[EDIT_KEY]) && str((v[EDIT_KEY] as Json).original) === edit.original)));
          const om = join(s.folder, edit.original);
          const os = om.replace(/\.[^./]+$/, '');
          if (!shared && nameOf(om) !== nameOf(main) && (await this.folder.exists(om))) origPaths.push(om, ...(os !== om ? TEXT_FIGURE_VECTORS.map((x) => `${os}.${x}`).filter((x) => x !== om && !others.has(x)) : []));
        }
        const origHere: string[] = [];
        for (const x of origPaths) if (await this.folder.exists(x)) origHere.push(x);
        gone = [main, ...companions, ...origHere];
        trashed = await this.moveToTrash(gone, kind, `${kind === 'figure' ? 'Figure' : 'Table'}: ${plain.slice(0, 40) || nameOf(file)} (${s.name})`, {
          owner: s.id, owner_name: s.name, object_id: id, caption, label: str(fig.label),
          ...(align ? { align } : {}), ...(fig.width ? { width: fig.width } : {}),
          ...(origHere.length ? { edited_original: nameOf(origHere[0]), edited_files: origHere.map(nameOf), edited: { rotate: edit!.rotate, flip: edit!.flip, crop: edit!.crop } }
            // (cropped or turned as it shows: how, to be shown so again when restored)
            : edit && file === edit.original && !isPlain(edit) ? { edited: { rotate: edit.rotate, flip: edit.flip, crop: edit.crop } } : {}),
        });
      }
      // (every placement of it: one left behind would name a figure or table that is gone)
      if (at >= 0) { await this.writeSectionText(s, lines.filter((l) => !placesObject(l, kind, id)).join('\n'), [text]); textSaved = true; }
      if (kind === 'figure' && Object.hasOwn(figs, id)) {
        const next = cloneJson(figs);
        delete next[id];
        await this.saveSectionFigures(s, next);
      }
    } catch (e) {
      const left = lines.filter((l) => !placesObject(l, kind, id)).join('\n');
      // (as it was to the byte; one that can't be written back doesn't show it any more, and it stays in the Trash)
      // (a text that was saved without it and can't be read now isn't known to show it)
      const now = left === text ? text : await this.readSectionText(s).catch(() => (textSaved ? null : text));
      const shown = now !== null && (left === text || now !== left || (!!raw && await this.folder.writeBytes(content, raw).then(() => true, () => false)));
      const back = !trashed || (shown && await this.untrash(trashed, gone[0], gone.slice(1)));
      // (a drawing or an original beside the picture that is open in another program: Restore puts it back beside it)
      const beside: string[] = [];
      if (back && trashed) for (const x of gone.slice(1)) if (await this.folder.exists(join(trashed, nameOf(x)))) beside.push(nameOf(x));
      this.stillInTrash(beside, e);
      if (!back && e instanceof Error) e.message += shown ? ` The ${kind}’s file could not be put back and is still in the Trash.` : ` The ${kind} is in the Trash: restore it from there.`;
      await this.removeMade(made);
      throw e;
    }
  }

  /**
   * A file for a section of its own (an X-ray structure's CIF): copied into the section's folder,
   * the one it replaces going to the Trash first. An X-ray structure starts again from the best
   * view of the new file's first structure, without values typed for the old one.
   */
  async attachSectionFile(s: SiSection, name: string, bytes: Uint8Array): Promise<string> {
    this.checkWritable();
    // (before a file is written or moved: a section in the Trash, or from before the project was read again, is left)
    this.checkThere(s, s.name);
    // (never a folder or the section's own file, which a hand-edited or damaged record can name)
    const old = await this.ownFile(s, str(s.data.file));
    const passing = join(s.folder, `.incoming-${newId('t').slice(2)}`);
    await this.folder.writeBytes(passing, bytes);
    let entry: string | null = null;
    try {
      if (old) entry = await this.moveToTrash([join(s.folder, old)], 'file', nameOf(old), { section_id: s.id, section_name: s.name });
    } catch (e) {
      await this.setAside(passing).catch(() => {});
      throw e;
    }
    const clean = safeFilename(name) || 'structure.cif';
    const named = (n: number): string => { const { stem, ext } = newFilename(clean, n); return stem + ext; };
    let pick = named(1);
    try {
      for (let n = 2; await this.folder.exists(join(s.folder, pick)); n++) pick = named(n);
      await this.folder.move(passing, join(s.folder, pick));
    } catch (e) {
      // (the old file comes back from the Trash, so the section still has the file it names)
      if (entry) {
        const back = await this.folder.move(join(entry, nameOf(old)), join(s.folder, old)).then(() => true, () => false);
        if (back) await this.dropEntry(entry); else this.stillInTrash([nameOf(old)], e);
      }
      await this.setAside(passing).catch(() => {});
      throw e;
    }
    try {
      await this.changeSection(s, ['file', 'block', 'view', 'table_values'], () => {
        s.data.file = pick;
        if (s.type === 'xray') Object.assign(s.data, { block: '', view: {}, table_values: {} });
      });
    } catch (e) {
      // (the saved section names the old file, which comes back out of the Trash)
      await this.setAside(join(s.folder, pick)).catch(() => {});
      if (entry) await this.untrashOrSay(entry, join(s.folder, old), [], e);
      throw e;
    }
    return pick;
  }

  /**
   * Move files into one new Trash entry (trash/<when>-<id>/), the first the item and the rest its
   * companions, all or nothing: the entry is described first (marked pending), and anything
   * already moved is put back when one can't be.
   */
  private async moveToTrash(paths: string[], kind: string, name: string, extra: Json): Promise<string | null> {
    const present: string[] = [];
    for (const x of paths) if (await this.folder.exists(x)) present.push(x);
    if (!present.length) return null;
    const now = new Date();
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-`;
    const entry = join(TRASH_DIR, stamp + newId('t').slice(2));
    const info: Json = { kind, name, item: nameOf(present[0]), deleted_at: localIso(now), deleted_by: this.byName, ...extra };
    if (present.length > 1) info.companions = present.slice(1).map(nameOf);
    await this.writeJson(join(entry, 'entry.json'), { ...info, pending: true });
    const done: [string, string][] = [];
    try {
      for (const x of present) { const to = join(entry, nameOf(x)); await this.folder.move(x, to); done.push([x, to]); }
      await this.writeJson(join(entry, 'entry.json'), info);
    } catch (e) {
      for (const [from, to] of done.reverse()) await this.folder.move(to, from).catch(() => {});
      await this.dropEntry(entry);
      throw new SiProjectError(`“${name}” could not be moved to the Trash, so nothing was deleted. A file in it is probably open in another program or being synced: close it and try again. (${e instanceof Error ? e.message : String(e)})`);
    }
    return entry;
  }

  /** A Trash entry that was begun and holds nothing but its description (the deletion failed) goes again. */
  private async dropEntry(entry: string): Promise<void> {
    try {
      const inside = await this.folder.entries(entry, { hidden: true });
      if (inside.every((e) => e.name === 'entry.json' || isAppFile(e.name))) await this.folder.removeTrash(entry);
    } catch { /* (it shows in the Trash as a deletion that did not finish) */ }
  }

  private dataSection(id: string): SiSection {
    const s = this.section(id);
    if (s.type !== 'data') throw new SiProjectError(`“${s.name}” is not a Data section.`);
    return s;
  }

  // ---------------------------------------------------------------- compounds

  private defaultNmrReports(): Json[] {
    return DEFAULT_NMR_NUCLEI.map((nucleus) => ({ id: newId('r'), nucleus, label: '', text: '' }));
  }

  /** Add a field to a compound (no save). Adding back a field taken off brings back its value. */
  private addFieldEntry(c: SiCompound, entry: FieldEntry): void {
    // (a custom field taken off this page comes back as it was, named and of the kind it had)
    const gone = removedFieldsOf(c).find((x) => x.key === entry.key);
    const def = fieldDef(!entry.custom && gone?.custom ? { ...entry, custom: gone.custom } : entry);
    if (!def || fieldKeys(c).includes(def.key)) return;
    if (gone) {
      const left = removedFieldsOf(c).filter((x) => x.key !== def.key);
      if (left.length) c.data.removed_fields = left; else delete c.data.removed_fields;
    }
    const e: FieldEntry = { key: def.key };
    if (def.custom) e.custom = { ...def.custom };
    const fields = fieldsOf(c);
    // the reaction scheme always first; notes always last
    const pos = def.key === 'scheme' ? 0 : fields.length && fields[fields.length - 1].key === 'notes' ? fields.length - 1 : fields.length;
    fields.splice(pos, 0, e);
    const values = valuesOf(c);
    if (!(def.key in values)) {
      if (def.kind === 'nmr') values[def.key] = this.defaultNmrReports();
      else {
        const empty = emptyValue(def);
        if (empty !== null) values[def.key] = empty;
      }
    }
    if (!fieldKeys(c).includes('notes')) fields.push({ key: 'notes' });
  }

  /** A new compound page in a Data section, at `index` (the end when not given). */
  addCompound(sectionId: string, index?: number, name = ''): Promise<SiCompound> { return this.exclusive(() => this.addCompoundNow(sectionId, index, name)); }

  private async addCompoundNow(sectionId: string, index?: number, name = ''): Promise<SiCompound> {
    this.checkWritable();
    const s = this.dataSection(sectionId);
    const id = newId('c');
    const folder = join(s.folder, COMPOUNDS_DIR, `${id}_${slugify(name || 'compound', ITEM_SLUG)}`);
    const c: SiCompound = { kind: 'compound', id, folder, data: { id, id_override: '', fields: [], values: {}, flags: {} }, sectionId: s.id, schemeId: null };
    for (const e of defaultFieldsOf(s)) this.addFieldEntry(c, e);
    if (name) valuesOf(c).name = { text: name };
    await this.saveCompound(c);
    await this.addedTo(s.items, index, c, () => this.saveSection(s));
    return c;
  }

  /** The ID table's entries no compound has yet (one blank page each makes them). */
  idsWithoutPages(s: SiSection): string[] {
    const t = idTableOf(s).map((v) => v.trim());
    while (t.length && !t[t.length - 1]) t.pop();
    return t.slice(compoundsOf(s).length);
  }

  async addField(c: SiCompound, entry: FieldEntry): Promise<void> {
    this.checkWritable();
    await this.savedFieldsOr(c, [entry.key], () => this.addFieldEntry(c, entry));
  }

  /**
   * Take a field off a compound page, for this compound only (its value is kept, so adding it back
   * brings it back). It is noted as taken off on purpose: Apply Default Fields leaves it off, and
   * the page isn't counted or warned about as missing it.
   */
  async removeField(c: SiCompound, key: string): Promise<void> {
    this.checkWritable();
    const entry = fieldsOf(c).find((e) => e.key === key);
    if (!entry) return;
    const def = fieldDef(entry);
    if (def && def.removable === false) throw new SiProjectError(`The ${def.label} field can't be removed.`);
    if (def?.kind === 'structure') throw new SiProjectError('The Structure can’t be removed from a compound page.');
    await this.savedFieldsOr(c, [], () => {
      c.data.fields = fieldsOf(c).filter((e) => e.key !== key);
      if (removedFieldsOf(c).some((e) => e.key === key)) return;
      const kept: FieldEntry = { key };
      if (entry.custom) kept.custom = cloneJson(entry.custom) as FieldEntry['custom'];
      c.data.removed_fields = [...removedFieldsOf(c), kept];
    });
  }

  /** Give every compound of the section the section's fields, in its order (others kept after them). */
  async applyDefaultFields(sectionId: string, removeOthers = false): Promise<number> {
    this.checkWritable();
    const s = this.dataSection(sectionId);
    const keys = defaultFieldsOf(s).map((e) => e.key);
    let changed = 0;
    for (const c of compoundsOf(s)) {
      const before = JSON.stringify(fieldsOf(c));
      let next: FieldEntry[] = [];
      await this.savedOr([[c.data, ['fields']], [valuesOf(c), keys]], () => {
        // (a field taken off this page on purpose stays off)
        const removed = new Set(removedFieldsOf(c).map((e) => e.key));
        for (const e of defaultFieldsOf(s)) if (!fieldKeys(c).includes(e.key) && !removed.has(e.key)) this.addFieldEntry(c, e);
        const by = new Map(fieldsOf(c).map((e) => [e.key, e]));
        const extra = fieldsOf(c).filter((e) => !keys.includes(e.key) && e.key !== 'notes');
        next = keys.filter((k) => by.has(k)).map((k) => by.get(k)!);
        if (!removeOthers) pushAll(next, extra);
        if (by.has('notes') && !keys.includes('notes')) next.push(by.get('notes')!);   // (notes last, unless the defaults place it)
        c.data.fields = next;
      }, async () => { if (JSON.stringify(next) !== before) { await this.saveCompound(c); changed++; } });
    }
    return changed;
  }

  /** Set a field's stored value (a parts field's {part: text}, the NMR reports…) and save. */
  async setValue(c: SiCompound, key: string, value: unknown): Promise<void> {
    this.checkWritable();
    // (where a name came from PubChem is kept only while it is the name, as SI Assistant keeps it)
    if (key === 'name' && isObj(value) && isObj(value.from_pubchem) && value.from_pubchem.name !== value.text) delete value.from_pubchem;
    const values = valuesOf(c), had = Object.hasOwn(values, key), was = values[key];
    values[key] = value;
    try { await this.saveCompound(c); } catch (e) {
      // (what could not be saved is not the compound's: it would go in with the next save of something else;
      // one another program changed too has its values from the file already)
      if (!(e instanceof ChangedOutsideError) && valuesOf(c)[key] === value) { if (had) values[key] = was; else delete values[key]; }
      throw e;
    }
  }

  /** Change one part of a parts field ("yield" ▸ "percent") and save. */
  async setPart(c: SiCompound, key: string, part: string, text: string, before: readonly string[] = []): Promise<void> {
    this.checkWritable();
    this.checkThere(c, compoundName(c) || 'This compound');
    const values = valuesOf(c);
    let v: Json = isObj(values[key]) ? (cloneJson(values[key]) as Json) : {};
    // (a new part goes before `before`'s keys, where SI Assistant writes it, so the files stay alike)
    if (!(part in v) && before.some((b) => b in v)) {
      const out: Json = {};
      for (const [k, x] of Object.entries(v)) { if (before.includes(k) && !(part in out)) out[part] = text; out[k] = x; }
      v = out;
    }
    v[part] = text;
    // (typed or chosen on the page, so never taken for the [M+H]+ earlier versions stored: Import SI and the assistant leave it)
    if (key === 'hrms' && part === 'adduct') markAdductTyped(v);
    // (typed in the box: its suggestion is decided)
    if (text.trim()) setSuggestion(v, part, null);
    await this.setValue(c, key, v);
  }

  /** A compound's Manual ID ('' for the ID from the section's table). */
  async setIdOverride(c: SiCompound, id: string): Promise<void> {
    this.checkWritable();
    await this.savedOr([[c.data, ['id_override']]], () => { c.data.id_override = id.trim(); }, () => this.saveCompound(c));
  }

  /**
   * Flag a field for checking (a comment the person writes), or take the flag off (Delete: its
   * replies go too). `stamp`: who flagged it and when, in place of the flag's own (an AI
   * assistant's flag, src/si/live-si.ts).
   */
  async setFlag(c: SiCompound, key: string, flagged: boolean, comment = '', stamp?: { by: string; at: string }): Promise<void> {
    this.checkWritable();
    const flags = flagsOf(c), before = cloneJson(flags);
    const anchor = compoundAnchor(c.id, key);
    let unmade = async (): Promise<void> => {};
    if (flagged && !(key in flags) && this.flagFile.threads[anchor]) {
      // (a new flag on a field whose last one was resolved: that one, with its replies, is kept as a
      // resolved note on the field; replies left from a flag taken off elsewhere go)
      const was = this.flagFile.threads[anchor], note = noteAnchor(c.id, key, newFlagId());
      await this.changeFlagFile((f) => { if (was.resolved) f.threads[note] = was; delete f.threads[anchor]; });
      unmade = () => this.changeFlagFile((f) => { if (!f.threads[anchor]) { f.threads[anchor] = f.threads[note] ?? was; delete f.threads[note]; } });
    }
    await this.keepOlder(anchor);
    await this.savedOr([[flags, [key]]], () => {
      if (flagged) {
        const old = isObj(flags[key]) ? flags[key] : {};
        flags[key] = stamp ? { ...old, comment, by: stamp.by, at: stamp.at } : { ...old, comment, by: str(old.by) || this.byName, at: str(old.at) || localIso(new Date()) };
      } else delete flags[key];
    }, () => this.saveCompound(c)).catch(async (e: unknown) => {
      // (flagged by another program meanwhile: the resolved one is not that flag's)
      if (!(e instanceof ChangedOutsideError && key in flagsOf(c))) await unmade().catch(() => {});
      throw e;
    });
    if (!flagged && this.flagFile.threads[anchor]) await this.flagFileOr(c, key, before, (f) => { delete f.threads[anchor]; });
  }

  // -------------------------------------------------------------- flag threads (flag-threads.ts)

  /** Who can be @mentioned: the authors, everyone who flagged or replied, and whoever has the project open. */
  get people(): string[] {
    const out = new Set<string>();
    for (const a of Array.isArray(this.settings.authors) ? this.settings.authors : []) if (isObj(a) && str(a.name).trim()) out.add(str(a.name).trim());
    for (const f of this.allFlags()) { if (f.flag.by) out.add(f.flag.by); for (const r of f.thread.replies) if (r.by) out.add(r.by); if (f.thread.resolved?.by) out.add(f.thread.resolved.by); }
    if (this.who) out.add(this.who);
    return [...out];
  }

  /**
   * Every flag and comment, open or resolved, in the tree's order: on sections' headings, then on
   * their compounds' fields. `isFlag` false: a comment only.
   */
  allFlags(): FlagEntry[] {
    // (kept for the rest of this task: a page's every field button asks)
    if (this.flagsNow) return this.flagsNow;
    const out = this.listFlags();
    this.flagsNow = out;
    queueMicrotask(() => { this.flagsNow = null; });
    return out;
  }
  private flagsNow: FlagEntry[] | null = null;
  private byPlace: { all: FlagEntry[]; map: Map<string, FlagEntry[]> } | null = null;
  /** (a flag or compound changed: the flags are listed again) */
  private flagsChanged(): void { this.flagsNow = null; }

  /** The open flags and comments of each compound's field ("<compound id>/<field>"), and of each section's heading ("s:<section id>"). */
  openFlagsByPlace(): Map<string, FlagEntry[]> {
    const all = this.allFlags();
    if (this.byPlace?.all === all) return this.byPlace.map;
    const out = new Map<string, FlagEntry[]>();
    this.byPlace = { all, map: out };
    for (const x of all) {
      if (x.resolved) continue;
      const at = parseAnchor(x.anchor);
      if (!at) continue;
      const k = at.kind === 'section' ? `s:${at.id}` : `${at.id}/${at.field}`;
      out.set(k, [...(out.get(k) ?? []), x]);
    }
    return out;
  }

  private listFlags(): FlagEntry[] {
    this.olderApart(this.flagFile);
    const out: FlagEntry[] = [];
    const seen = new Set<string>();
    const add = (anchor: string, open: FlagRecord | null): void => {
      if (seen.has(anchor)) return;
      const thread = this.flagFile.threads[anchor] ?? { replies: [] };
      const flag = open ?? thread.resolved?.flag;
      if (!flag) return;
      seen.add(anchor);
      out.push({ anchor, flag, resolved: !open, isFlag: flag.flag !== false, thread });
    };
    // (the side file's anchors by their section's or compound's id, gathered once)
    const kept = new Map<string, string[]>();
    for (const a of new Set([...Object.keys(this.flagFile.notes), ...Object.keys(this.flagFile.threads)])) {
      const at = parseAnchor(a);
      if (!at) continue;
      const k = `${at.kind === 'section' ? 's' : 'c'}:${at.id}`;
      kept.set(k, [...(kept.get(k) ?? []), a]);
    }
    const walk = (list: SiSection[]): void => {
      for (const s of list) {
        for (const a of kept.get(`s:${s.id}`) ?? []) add(a, this.flagFile.notes[a] ?? null);
        for (const c of s.type === 'data' ? compoundsOf(s) : []) {
          // (the flags of a field taken off the page on purpose are set aside with it: not counted, nor printed as comments, until it is added back)
          const off = offPage(c);
          for (const [key, f] of Object.entries(isObj(c.data.flags) ? c.data.flags : {})) { const r = flagRecord(f); if (r && !off.has(key)) add(compoundAnchor(c.id, key), r); }
          for (const a of kept.get(`c:${c.id}`) ?? []) { const at = parseAnchor(a); if (!(at && (at.kind === 'compound' || at.kind === 'note') && off.has(at.field))) add(a, this.flagFile.notes[a] ?? null); }
          // (the X-ray structures printed right after it)
          walk(this.anchored.get(c.id) ?? []);
        }
        walk(s.children);
      }
    };
    walk(this.top);
    return out;
  }

  /** The flag or comment at `anchor` while open (null: resolved, or none). */
  openFlag(anchor: string): FlagRecord | null {
    const at = parseAnchor(anchor);
    if (!at) return null;
    if (at.kind !== 'compound') return this.flagFile.notes[anchor] ?? null;
    const c = this.compoundById(at.id);
    const r = c && isObj(c.data.flags) ? flagRecord(c.data.flags[at.field]) : null;
    if (!r) return null;
    const { flag: _flag, ...open } = r;
    return open;
  }

  /**
   * A comment left in the Live Preview, on a compound's field (`field`) or a section's heading:
   * a flag (`flag`) or a comment only. A flag on a compound's field with none yet is SI
   * Assistant's own flag; anything else is kept in Chemweave's file. Its anchor.
   */
  async addFlagNote(on: { compound: string; field: string } | { section: string }, comment: string, flag: boolean): Promise<string> {
    this.checkWritable();
    const rec: FlagRecord = { comment, by: this.byName, at: localIso(new Date()), ...(flag ? {} : { flag: false as const }) };
    if ('compound' in on) {
      const c = this.compound(on.compound);
      const flags = flagsOf(c);
      if (flag && !(on.field in flags)) { await this.setFlag(c, on.field, true, comment); return compoundAnchor(c.id, on.field); }
      const anchor = noteAnchor(c.id, on.field, newFlagId());
      await this.changeFlagFile((f) => { f.notes[anchor] = rec; });
      return anchor;
    }
    this.section(on.section);
    const anchor = sectionAnchor(on.section, newFlagId());
    await this.changeFlagFile((f) => { f.notes[anchor] = rec; });
    return anchor;
  }

  /** Reply to a flag (it may mention people with @Name). */
  async replyToFlag(anchor: string, text: string): Promise<void> {
    this.checkWritable();
    if (!text.trim()) return;
    // (an answer to a resolved comment says which one it answers: a newer one may turn out to be open on the field)
    const answered = this.openFlag(anchor) ? undefined : this.flagFile.threads[anchor]?.resolved?.flag.at;
    await this.changeFlagFile((f) => { threadOf(f, anchor).replies.push({ text: text.trim(), by: this.byName, at: localIso(new Date()), ...(answered ? { to: answered } : {}) }); });
  }

  /** Change a reply's text (`reply` its place), or the flag's own (`reply` null). */
  async editFlagNote(anchor: string, reply: number | null, text: string): Promise<void> {
    this.checkWritable();
    if (reply !== null) { await this.changeFlagFile((f) => { const l = f.threads[anchor]?.replies, i = this.replyAt(l, anchor, reply); if (!l || i < 0) return REPLY_CHANGED; l[i].text = text; return ''; }); return; }
    const at = parseAnchor(anchor);
    if (!at) return;
    if (at.kind === 'compound') {
      const c = this.compoundById(at.id);
      const open = c && isObj(c.data.flags) && isObj(c.data.flags[at.field]) ? (c.data.flags[at.field] as Json) : null;
      if (c && open) { await this.savedOr([[open, ['comment']]], () => { open.comment = text; }, () => this.saveCompound(c)); return; }
    }
    await this.changeFlagFile((f) => { const r = f.notes[anchor] ?? f.threads[anchor]?.resolved?.flag; if (!r) return FLAG_GONE; r.comment = text; return ''; });
  }

  /** Where the reply shown here in place `reply` is among a flag's replies as the file has them now (-1: gone, or changed there). */
  private replyAt(now: readonly unknown[] | undefined, anchor: string, reply: number): number {
    const shown = this.flagFile.threads[anchor]?.replies[reply];
    return shown && now ? now.findIndex((r) => same(r, shown)) : -1;
  }

  async removeFlagReply(anchor: string, reply: number): Promise<void> {
    this.checkWritable();
    await this.changeFlagFile((f) => { const l = f.threads[anchor]?.replies, i = this.replyAt(l, anchor, reply); if (l && i >= 0) { l.splice(i, 1); return ''; }
      // (deleted there too: nothing is left to do)
      const had = this.flagFile.threads[anchor]?.replies ?? [], shown = had[reply], like = (list: typeof had): number => list.filter((r) => r.by === shown?.by && r.at === shown?.at).length;
      return shown && like(l ?? []) >= like(had) ? REPLY_CHANGED : ''; });
  }

  /**
   * Resolve a flag (done) or reopen it. SI Assistant's flag leaves compound.json while resolved,
   * so SI Assistant's warnings clear too; the record stays in chemweave-flags.json.
   */
  async resolveFlag(anchor: string, done: boolean, by?: { by: string; at: string }): Promise<void> {
    this.checkWritable();
    const at = parseAnchor(anchor);
    if (!at) return;
    this.flagFileToChange();
    // (`by`: who resolved it and when, in place of whoever has the project open: an AI assistant, src/si/live-si.ts)
    const stamp = (): { by: string; at: string } => by ?? ({ by: this.byName, at: localIso(new Date()) });
    if (done) {
      const open = this.openFlag(anchor);
      if (!open) return;
      if (at.kind === 'compound') {
        const c = this.compoundById(at.id)!;
        // (the flag file first: a failed write leaves the flag open, never lost)
        const resolved = { ...stamp(), flag: open };
        await this.changeFlagFile((f) => { threadOf(f, anchor).resolved = resolved; });
        // (still on the compound: open, so not said to be resolved either)
        try { await this.takeFlagOff(c, at.field); } catch (e) {
          // (one that another program resolved meanwhile stays resolved)
          if (at.field in flagsOf(c)) await this.changeFlagFile((f) => { const t = f.threads[anchor]; if (t && same(t.resolved, resolved)) delete t.resolved; }).catch(() => {});
          throw e;
        }
      } else await this.changeFlagFile((f) => { threadOf(f, anchor).resolved = { ...stamp(), flag: open }; delete f.notes[anchor]; });
      return;
    }
    // (another one is open there now: it stays)
    await this.keepOlder(anchor);
    const was = this.flagFile.threads[anchor]?.resolved;
    if (!was) return;
    if (at.kind === 'compound') {
      const c = this.compoundById(at.id);
      if (!c) throw new SiProjectError('Its compound is gone, so the flag can’t be reopened.');
      const flags = flagsOf(c), before = cloneJson(flags);
      await this.savedOr([[flags, [at.field]]], () => { const { flag: _flag, ...open } = was.flag; flags[at.field] = open; }, () => this.saveCompound(c));
      await this.flagFileOr(c, at.field, before, (f) => { delete threadOf(f, anchor).resolved; });
    } else {
      if (at.kind === 'section') this.section(at.id); else this.compound(at.id);
      await this.changeFlagFile((f) => { f.notes[anchor] = { ...was.flag }; delete threadOf(f, anchor).resolved; });
    }
  }

  /** Change the flag file after the compound's own flag was saved; when that fails, the compound gets back the flag it had (`before`: all its flags then). */
  private async flagFileOr(c: SiCompound, key: string, before: Record<string, Json>, f: (file: FlagFile) => void): Promise<void> {
    try { await this.changeFlagFile(f); } catch (e) {
      putBackKey(flagsOf(c), key, Object.hasOwn(before, key) ? [before[key]] : [], Object.keys(before));
      await this.savedQuietly(join(c.folder, COMPOUND_FILE), () => this.saveCompound(c));
      throw e;
    }
  }

  /** Take a field's flag off the compound itself. */
  private takeFlagOff(c: SiCompound, key: string): Promise<void> {
    const flags = flagsOf(c);
    return this.savedOr([[flags, [key]]], () => { delete flags[key]; }, () => this.saveCompound(c));
  }

  /** Delete a flag or comment, open or resolved, with its replies. */
  async deleteFlag(anchor: string): Promise<void> {
    this.checkWritable();
    const at = parseAnchor(anchor);
    if (!at) return;
    if (at.kind === 'compound') {
      await this.keepOlder(anchor);
      const c = this.compoundById(at.id);
      if (c && isObj(c.data.flags) && at.field in c.data.flags) {
        const before = cloneJson(flagsOf(c));
        await this.takeFlagOff(c, at.field);
        if (this.flagFile.threads[anchor]) await this.flagFileOr(c, at.field, before, (f) => { delete f.threads[anchor]; });
      } else if (this.flagFile.threads[anchor]) await this.changeFlagFile((f) => { delete f.threads[anchor]; });
      return;
    }
    await this.changeFlagFile((f) => { delete f.threads[anchor]; delete f.notes[anchor]; });
  }

  /** The older, resolved comments of fields that have another one open: each in a thread of its own (`f` is changed). Whether there were any. */
  private olderApart(f: FlagFile): boolean {
    let byId: Map<string, SiCompound> | null = null;
    return setOlderApart(f, (id, field) => {
      byId ??= new Map(this.compounds.map((c) => [c.id, c]));
      const flags = byId.get(id)?.data.flags;
      return isObj(flags) && Object.hasOwn(flags, field) ? flagRecord(flags[field]) : null;
    });
  }
  /** (before the open comment of a field goes, or another takes its place: an older one in its thread would go with it, or take its answers) */
  private async keepOlder(anchor: string): Promise<void> {
    if (this.flagFileUnread || !this.openFlag(anchor)) return;
    const now = parseFlagFile(await this.folder.readText(FLAGS_FILE));
    if (now && this.olderApart(now)) await this.changeFlagFile(() => {});
  }

  /** Whether what is shown of chemweave-flags.json came from a file. */
  private get hasFlagFile(): boolean { const { threads, notes, other } = this.flagFile; return [threads, notes, other?.top ?? {}, other?.threads ?? {}, other?.notes ?? {}].some((x) => Object.keys(x).length > 0); }

  private flagFileToChange(): FlagFile {
    if (this.flagFileUnread) throw new SiProjectError(`${FLAGS_FILE} in the project folder cannot be read (partially synced or manually edited), so it was not overwritten. Repair or remove it, then try again.`);
    return this.flagFile;
  }

  /** Change chemweave-flags.json: on a copy, kept only once written. */
  /** `f` changes the file, and gives why it could not when another program changed what it was to change: nothing is saved then, and the page shows that program's version. */
  private async changeFlagFile(f: (file: FlagFile) => string | void): Promise<void> {
    // (from the file as it is now, so what another program put in it stays)
    this.flagFileToChange();
    // (one that another program deleted is written again as it is here, not with this change alone)
    const text = await this.folder.readText(FLAGS_FILE), now = text === null ? this.flagFile : parseFlagFile(text);
    if (!now) throw new SiProjectError(`${FLAGS_FILE} in the project folder cannot be read (partially synced or manually edited), so it was not overwritten. Repair or remove it, then try again.`);
    if (text === null && this.hasFlagFile) this.writtenAgain(FLAGS_FILE);
    const next = JSON.parse(JSON.stringify(now)) as FlagFile;
    this.olderApart(next);
    const why = f(next);
    if (why) { this.flagFile = now; this.flagsChanged(); throw new SiProjectError(why); }
    await this.folder.writeText(FLAGS_FILE, flagFileJson(next));
    this.flagFile = next;
    this.flagsChanged();
  }

  /** Hide an automatic warning for this compound (SI Assistant's SPEC §8), or (null) one of the project's own: it comes back when the data it was about changes (its fingerprint no longer matches). */
  async dismissWarning(c: SiCompound | null, warning: { key: string; fingerprint: string; message: string }, reason = ''): Promise<void> { await this.dismissWarnings([{ c, warning }], reason); }

  /** Hide several at once, each of its compound or (null) the project's own. */
  async dismissWarnings(list: readonly { c: SiCompound | null; warning: { key: string; fingerprint: string; message: string } }[], reason = ''): Promise<void> {
    await this.changeDismissed(list.map((x) => x.c), (c, all) => {
      for (const { c: of, warning } of list) {
        if (of === c) all[warning.key] = { fingerprint: warning.fingerprint, message: warning.message, reason: reason.trim(), by: this.byName, at: localIso(new Date()) };
      }
    });
  }

  /** Show a dismissed warning again. */
  async restoreWarning(c: SiCompound | null, key: string): Promise<void> { await this.restoreWarnings([{ c, key }]); }

  /** Show several again. `off`: with them, the types that are off for the project from now on (null: none). */
  async restoreWarnings(list: readonly { c: SiCompound | null; key: string }[], off?: readonly string[] | null): Promise<void> {
    const there = list.filter(({ c, key }) => { const d = c ? c.data.dismissed : this.settings[IGNORED]; return isObj(d) && Object.hasOwn(d, key); });
    await this.changeDismissed(there.map((x) => x.c), (c, all) => { for (const x of there) if (x.c === c) delete all[x.key]; }, off);
  }

  private async changeDismissed(of: readonly (SiCompound | null)[], change: (c: SiCompound | null, all: Json) => void, off?: readonly string[] | null): Promise<void> {
    this.checkWritable();
    for (const c of new Set([...of, ...(off !== undefined ? [null] : [])])) {
      const holder = c ? c.data : this.settings, name = c ? 'dismissed' : IGNORED;
      await this.savedOr([[holder, c ? [name] : [name, TYPES_OFF]]], () => {
        const all: Json = isObj(holder[name]) ? holder[name] : {};
        change(c, all);
        if (c || Object.keys(all).length) holder[name] = all; else delete holder[name];
        if (!c && off !== undefined) storeSiTypesOff(this.settings, off ?? undefined);
      }, () => (c ? this.saveCompound(c) : this.saveSettings()));
    }
  }

  /** Turn types of warnings off for the project (none: all are on). */
  async setWarningsOff(off: readonly string[] | undefined): Promise<void> {
    this.checkWritable();
    await this.savedOr([[this.settings, [TYPES_OFF]]], () => storeSiTypesOff(this.settings, off), () => this.saveSettings());
  }

  /** The file a compound's text field (procedure, notes…) is kept in. */
  textPath(c: SiCompound, key: string): string {
    if (key === 'notes') return join(c.folder, NOTES_FILE);
    // (a field keyed CLOCK$ was kept in CLOCK$.txt before that name was avoided as a Windows
    // device: a file there is still its own, unless one was since made under the new name)
    const now = join(c.folder, `${safeFilename(key)}.txt`);
    const old = join(c.folder, `${key}.txt`);
    if (/^clock\$$/i.test(key) && this.present.has(old) && !this.present.has(now)) return old;
    return now;
  }
  /** A compound's text field, as stored (markup.ts). */
  compoundText(c: SiCompound, key: string): string {
    return this.texts.get(this.textPath(c, key)) ?? '';
  }
  async writeCompoundText(c: SiCompound, key: string, text: string, was?: readonly string[]): Promise<void> {
    this.checkWritable();
    this.checkThere(c, compoundName(c) || 'This compound');
    const path = this.textPath(c, key);
    this.checkReadable(path);
    if (!text && !this.present.has(path)) return;
    await this.writeOver(path, text, was);
    this.texts.set(path, text);
    this.present.add(path);
  }

  /** The structure's molfile ('' when there is none). */
  async readStructure(c: SiCompound): Promise<string> {
    return (await this.folder.readText(join(c.folder, STRUCTURE_FILE))) ?? '';
  }
  hasStructure(c: SiCompound): boolean { return this.present.has(join(c.folder, STRUCTURE_FILE)); }

  /** Refuse to save over a structure file that isn't `was`, the structure the person had before them (another program changed it since), unless that was agreed to (keepMine). */
  checkStructure(path: string, now: string | null, molblock: string, was: string): void {
    if (now === null) { if (was) this.writtenAgain(path); return; }
    if ([molblock, was].some((x) => sameText(now.trimEnd(), x.trimEnd())) || this.agreed.get(path) === now) return;
    // (a page that had none has one now)
    this.present.add(path);
    this.refusals++;
    throw new ChangedOutsideError(path, `Another program changed this structure in the project’s folder since it was read here (${path}), so yours was not saved over it.`, now);
  }

  /** Such a structure is saved: another version of it is asked about again. */
  structureSaved(path: string): void { this.agreed.delete(path); }

  private pictureCame(c: SiCompound): never {
    const path = join(c.folder, COMPOUND_FILE);
    this.refusals++;
    throw new ChangedOutsideError(path, `Another program gave this compound a picture as its structure since it was read here (${path}), so yours was not saved over it. Make the change again to replace that picture.`);
  }
  /** Refuse a structure, before anything of it is saved, for a compound that another program gave a ChemDraw picture since it was read here: the picture is taken in. */
  private async checkPicture(c: SiCompound): Promise<void> {
    const pictured = (values: unknown): boolean => isObj(values) && isObj(values.structure) && hasChemDraw(values.structure);
    if (pictured(valuesOf(c))) return;
    let file: unknown = null;
    try { file = parsePyJson((await this.folder.readText(join(c.folder, COMPOUND_FILE))) ?? 'null'); } catch { /* (half written: the save says so) */ }
    if (!isObj(file) || !pictured(file.values)) return;
    await this.saveCompound(c);
    if (pictured(valuesOf(c))) this.pictureCame(c);
  }

  /** Store a structure drawn here (a molfile, V2000 or, for what V2000 can't hold, V3000: the one written for files, molfileToKeep). A ChemDraw picture pasted with an earlier structure no longer matches it, so it stops being used. With `was`, only over that structure (checkStructure). */
  async setStructure(c: SiCompound, molblock: string, was?: string): Promise<void> {
    this.checkWritable();
    this.checkThere(c, compoundName(c) || 'This compound');
    const values = valuesOf(c);
    const path = join(c.folder, STRUCTURE_FILE), now = molblock.endsWith('\n') ? molblock : `${molblock}\n`;
    const here = await this.folder.readText(path);
    // (agreed to for the version that is there, not for an earlier one)
    const agreed = here !== null && this.agreed.get(path) === here;
    if (!agreed) this.agreed.delete(path);
    if (was !== undefined) this.checkStructure(path, here, molblock, was);
    const asked = was !== undefined && !agreed;
    if (asked) {
      await this.checkPicture(c);
      // (saved by another program while the picture was looked for)
      const now = await this.folder.readText(path);
      if (now !== here) this.checkStructure(path, now, molblock, was);
    }
    const drawn = await this.folder.readBytes(path);
    await this.folder.writeText(path, now);
    this.present.add(path);
    // (another program's picture that came in with the save, put back when it can't be taken off: a later save must not take it off unasked)
    let theirs: Json | null = null;
    try {
      await this.savedOr([[values, ['structure']]], () => {
        // (the same object, so the numbers in it are written as they were read)
        const old = isObj(values.structure) ? (values.structure as Json) : {};
        offChemDraw(old);
        old.from_scheme = false;
        values.structure = old;
      }, async () => {
        await this.saveCompound(c);
        // (a ChemDraw picture another program saved for its own structure meanwhile came in with that save: it isn't this one's)
        const now = valuesOf(c).structure;
        if (!isObj(now) || !hasChemDraw(now)) return;
        // (nobody was asked about that program's version: its structure file is as it was, or it has none)
        if (asked) this.pictureCame(c);
        const came = cloneJson(now);
        offChemDraw(now);
        try { await this.saveCompound(c); } catch (e) { if (!(e instanceof ChangedOutsideError)) theirs = came; throw e; }
      });
    } catch (e) {
      // (said not to be saved, so the drawing is the earlier one too)
      // (byte for byte; one that another program drew meanwhile stays)
      // (a text file is read with "\n" at its line ends, whatever it was written with)
      if ((await this.folder.readText(path).catch(() => null)) === now.replace(/\r\n/g, '\n')) {
        if (drawn !== null) await this.folder.writeBytes(path, drawn).catch(() => {});
        else await this.folder.remove(path).then(() => { this.present.delete(path); }, () => {});
      }
      // (what was agreed to is over; not while the compound's own file is asked about, which makes this change again)
      if (!(e instanceof ChangedOutsideError)) this.structureSaved(path);
      if (theirs) valuesOf(c).structure = theirs;
      throw e;
    }
    this.structureSaved(path);
  }

  /**
   * Take out the structure just given to a compound that had none (setStructure), its settings as they were (`was`).
   * Without `save` its compound.json is not touched: one that refused the structure (partly synced) still has them.
   */
  async dropStructure(c: SiCompound, was: Json | undefined, save = true): Promise<void> {
    // (refused, setStructure has put the folder back already: a file there now is another program's)
    if (save) {
      await this.folder.remove(join(c.folder, STRUCTURE_FILE));
      this.present.delete(join(c.folder, STRUCTURE_FILE));
    }
    const values = valuesOf(c);
    if (was) values.structure = was; else delete values.structure;
    if (save) await this.saveCompound(c);
  }

  /** Copy a file into the compound's folder (spectra/ or files/), under a name no file there has; gives the name used. */
  async addAttachment(c: SiCompound, subdir: string, name: string, bytes: Uint8Array): Promise<string> {
    this.checkWritable();
    this.checkThere(c, compoundName(c) || 'This compound');
    const clean = safeFilename(name);
    const named = (n: number): string => { const { stem, ext } = newFilename(clean, n); return stem + ext; };
    let pick = named(1);
    for (let n = 2; await this.folder.exists(join(c.folder, subdir, pick)); n++) pick = named(n);
    await this.folder.writeBytes(join(c.folder, subdir, pick), bytes);
    return pick;
  }

  /**
   * Save the compound after a change to its list of files `key`; when that fails the list is put back as it was (`had`),
   * or it would go in with the next save of something else. (After another program's change to it, the list is that program's already.)
   * `after`: what to do with the file `file` then, told whether the list names it, and the error (it may say more).
   */
  private async saveFiles(c: SiCompound, key: string, had: unknown, file = '', after?: (listed: boolean, e: unknown) => Promise<unknown>): Promise<void> {
    try { await this.saveCompound(c); } catch (e) {
      const values = valuesOf(c);
      if (!(e instanceof ChangedOutsideError)) { if (had === undefined) delete values[key]; else values[key] = had as Json[]; }
      const now = values[key];
      await after?.(Array.isArray(now) && (now as unknown[]).some((i) => isObj(i) && i.file === file), e);
      throw e;
    }
  }

  /** The path of a compound's attached file (a spectrum, an additional file). */
  attachmentPath(c: SiCompound, def: FieldDef, file: string): string { return join(c.folder, def.subdir || 'files', file); }

  /**
   * Take a file off a compound's Spectra or Additional files: the file (and a pasted one's
   * original beside it) goes to the Trash with the values it had, as SI Assistant restores it.
   */
  async removeAttachment(c: SiCompound, def: FieldDef, file: string): Promise<void> {
    this.checkWritable();
    // (before the file is moved: a compound in the Trash, or from before the project was read again, keeps it)
    this.checkThere(c, compoundName(c) || 'This compound');
    const items = valuesOf(c)[def.key];
    if (!Array.isArray(items)) return;
    const item = (items as Json[]).find((i) => isObj(i) && i.file === file);
    if (!item) return;
    const path = this.attachmentPath(c, def, file), had = cloneJson(items);
    // (an entry of a hand-edited or damaged file that names no file, or a folder: only the entry goes, never the folder)
    if (!isFileName(file)) {
      (items as Json[]).splice((items as Json[]).indexOf(item), 1);
      await this.saveFiles(c, def.key, had);
      return;
    }
    // The original kept for this file is the one its entry names. An entry that names none (an older
    // one) has the .cdxml or .emf of its own stem, unless that file is another entry's file or original:
    // "1H.pdf" never takes "1H.emf", the original of "1H.svg", to the Trash with it.
    const original = str(item.original);
    let originals: string[];
    if (original) originals = original !== file && isFileName(original) ? [this.attachmentPath(c, def, original)].filter((x) => x !== path) : [];
    else {
      const used = new Set<string>();
      for (const v of Object.values(valuesOf(c))) {
        if (!Array.isArray(v)) continue;
        for (const other of v as unknown[]) if (isObj(other) && other !== item) { used.add(str(other.file).toLowerCase()); used.add(str(other.original).toLowerCase()); }
      }
      const stem = file.replace(/\.[^./]+$/, '');
      originals = stem !== file ? [`${stem}.cdxml`, `${stem}.emf`].filter((x) => x !== file && !used.has(x.toLowerCase())).map((x) => this.attachmentPath(c, def, x)) : [];
    }
    const entry = await this.moveToTrash([path, ...originals], 'compound_file', file, { compound_id: c.id, field_key: def.key, item: nameOf(path), item_values: cloneJson(item), compound_name: compoundName(c) });
    (items as Json[]).splice((items as Json[]).indexOf(item), 1);
    // (not saved: still listed, so its file comes back out of the Trash)
    await this.saveFiles(c, def.key, had, file, async (listed, e) => { if (listed && entry) await this.untrashOrSay(entry, path, originals, e); });
    this.forgetUndrawnPages(c.id, { field: def.key, file });
  }

  // ---- Store additional files and folders: in the compound's private/ folder, listed in private_files (never printed)

  /** Copy a file into the compound's private/ folder and list it (as SI Assistant does: file, kind, note); gives the name used. */
  async addPrivateFile(c: SiCompound, name: string, bytes: Uint8Array): Promise<string> {
    const pick = await this.addAttachment(c, PRIVATE_DIR, name, bytes);
    const values = valuesOf(c), had = cloneJson(values.private_files);
    const items = Array.isArray(values.private_files) ? (values.private_files as Json[]) : (values.private_files = []) as Json[];
    items.push({ file: pick, kind: 'file', note: '' });
    await this.saveFiles(c, 'private_files', had, pick, async (listed) => {
      // (only the one written here: another program can have put its own there since)
      if (!listed) await this.removeMade([[join(c.folder, PRIVATE_DIR, pick), bytes]]);
    });
    return pick;
  }

  /** A stored file's (or folder's) note. */
  async setPrivateNote(c: SiCompound, name: string, note: string): Promise<void> {
    this.checkWritable();
    const items = valuesOf(c).private_files;
    const item = Array.isArray(items) ? (items as Json[]).find((i) => isObj(i) && i.file === name) : undefined;
    if (!item || str(item.note) === note) return;
    const had = cloneJson(items);
    item.note = note;
    await this.saveFiles(c, 'private_files', had);
  }

  /** Move a stored file or folder to the Trash and take it off the list. */
  async removePrivateItem(c: SiCompound, name: string): Promise<void> {
    this.checkWritable();
    this.checkThere(c, compoundName(c) || 'This compound');
    const items = valuesOf(c).private_files;
    if (!Array.isArray(items)) return;
    // (a plain name only: a hand-edited "../structure.mol" never leaves private/)
    const item = (items as Json[]).find((i) => isObj(i) && i.file === name && /^[^/\\]+$/.test(name) && !/^\.\.?$/.test(name));
    if (!item) return;
    const path = join(c.folder, PRIVATE_DIR, name), had = cloneJson(items);
    const entry = !(await this.folder.exists(path)) ? null : await this.moveToTrash([path], 'compound_file', name, { compound_id: c.id, field_key: 'private_files', item: name, item_values: cloneJson(item), compound_name: compoundName(c) });
    (items as Json[]).splice((items as Json[]).indexOf(item), 1);
    await this.saveFiles(c, 'private_files', had, name, async (listed, e) => { if (listed && entry) await this.untrashOrSay(entry, path, [], e); });
  }

  /**
   * Copy files into a compound's folder and list them in the field `field` (put on the page when it isn't
   * there), saved once. When that fails, none is listed and no file is left that nothing names.
   */
  async attachListed(c: SiCompound, field: FieldEntry, subdir: string, files: readonly { name: string; bytes: Uint8Array; original?: { ext: string; bytes: Uint8Array }; item: (file: string) => Json }[]): Promise<void> {
    const made: Made = [], items: Json[] = [], key = field.key;
    const put = async (name: string, bytes: Uint8Array): Promise<string> => { const got = await this.addAttachment(c, subdir, name, bytes); made.push([join(c.folder, subdir, got), bytes]); return got; };
    try {
      for (const f of files) {
        const file = await put(f.name, f.bytes), item = f.item(file);
        if (f.original) item.original = await put(file.replace(/(?:\.[^.]+)?$/, `.${f.original.ext}`), f.original.bytes);
        items.push(item);
      }
      await this.changeCompound(c, [key], () => {
        const values = valuesOf(c), list = Array.isArray(values[key]) ? (values[key] as Json[]) : [];
        values[key] = [...list, ...items];
      }, field);
    } catch (e) {
      const now = valuesOf(c)[key], named = new Set((Array.isArray(now) ? now.filter(isObj) : []).flatMap((i) => [i.file, i.original]));
      await this.removeMade(made.filter(([path]) => !named.has(path.slice(join(c.folder, subdir).length + 1))));
      throw e;
    }
  }

  // ---- HRMS report files (§13n.3): in the compound's hrms/ folder, listed in hrms.reports

  /** The HRMS field's value, made when there is none (a hand-edited one that isn't an object too). */
  hrmsValue(c: SiCompound): Json {
    const values = valuesOf(c);
    if (!isObj(values.hrms)) values.hrms = (emptyValue(fieldDef({ key: 'hrms' })!) as Json | null) ?? {};
    return values.hrms as Json;
  }

  /** The HRMS value as it was before a change that could not be saved: it would go in with the next save of something else (one another program changed too has its values from the file already). */
  private putHrmsBack(c: SiCompound, had: Json | null, e: unknown): void {
    if (e instanceof ChangedOutsideError) return;
    if (had === null) delete valuesOf(c).hrms; else valuesOf(c).hrms = had;
  }

  /** Whether the compound's HRMS lists this report file. */
  private hrmsListed(c: SiCompound, name: string): boolean {
    const value = valuesOf(c).hrms;
    return isObj(value) && Array.isArray(value.reports) && (value.reports as unknown[]).some((i) => isObj(i) && i.file === name);
  }

  /** Copy an instrument's report file into hrms/ and list it (not saved: `then` may fill Found first, in the same save). */
  async addHrmsReport(c: SiCompound, name: string, bytes: Uint8Array, then?: () => Promise<void>): Promise<string> {
    const pick = await this.addAttachment(c, 'hrms', name, bytes), had = cloneJson(valuesOf(c).hrms ?? null) as Json | null;
    const value = this.hrmsValue(c);
    const items = Array.isArray(value.reports) ? (value.reports as Json[]) : (value.reports = []) as Json[];
    items.push({ file: pick, kind: 'file' });
    try {
      if (then) await then();
      await this.saveCompound(c);
    } catch (e) {
      // (not saved: neither listed nor filled in, and no file is left that nothing names)
      this.putHrmsBack(c, had, e);
      if (!this.hrmsListed(c, pick)) await this.removeMade([[join(c.folder, 'hrms', pick), bytes]]);
      throw e;
    }
    return pick;
  }

  /** Move a report file (or folder) to the Trash and take it off the list; `then` may fill or clear Found, in the same save. */
  async removeHrmsReport(c: SiCompound, name: string, then?: () => Promise<void>): Promise<void> {
    this.checkWritable();
    this.checkThere(c, compoundName(c) || 'This compound');
    const had = cloneJson(valuesOf(c).hrms ?? null) as Json | null, value = this.hrmsValue(c);
    const items = Array.isArray(value.reports) ? (value.reports as Json[]) : [];
    const item = items.find((i) => isObj(i) && i.file === name && /^[^/\\]+$/.test(name) && !/^\.\.?$/.test(name));
    if (!item) return;
    const path = join(c.folder, 'hrms', name);
    const entry = await this.moveToTrash([path], 'compound_file', name, { compound_id: c.id, field_key: 'hrms_reports', item: name, item_values: cloneJson(item), compound_name: compoundName(c) });
    items.splice(items.indexOf(item), 1);
    if (!items.length) delete value.reports;
    try {
      if (then) await then();
      await this.saveCompound(c);
    } catch (e) {
      // (not saved: still listed, so its file comes back out of the Trash)
      this.putHrmsBack(c, had, e);
      if (entry && this.hrmsListed(c, name)) await this.untrashOrSay(entry, path, [], e);
      throw e;
    }
    this.forgetUndrawnPages(c.id, { field: 'hrms', file: name });
  }

  /** Print this compound's HRMS reports (true), not (false), or as the Spectra section says (null). */
  async setHrmsPrint(c: SiCompound, on: boolean | null): Promise<void> {
    this.checkWritable();
    const had = cloneJson(valuesOf(c).hrms ?? null) as Json | null, value = this.hrmsValue(c);
    if (on === null) delete value.print_reports; else value.print_reports = on;
    try { await this.saveCompound(c); } catch (e) { this.putHrmsBack(c, had, e); throw e; }
  }

  /** Whether a field counts as filled in. */
  fieldFilled(c: SiCompound, def: FieldDef): boolean {
    if (def.key === 'procedure' && this.compoundGp(c)) return true; // "Prepared according to General Procedure A…"
    if (def.kind === 'richtext' || def.kind === 'notes') return isFilled(def, null, this.compoundText(c, def.key));
    if (def.kind === 'structure') return this.hasStructure(c);
    return isFilled(def, valuesOf(c)[def.key]);
  }

  /** Required fields filled, required fields in all, and the names of those missing. A required field the page doesn't have isn't counted. */
  completion(c: SiCompound): { filled: number; total: number; missing: string[] } {
    const s = this.section(c.sectionId);
    const required = new Set(defaultFieldsOf(s).filter((e) => e.required).map((e) => e.key));
    const missing: string[] = [];
    let total = 0;
    for (const e of fieldsOf(c)) {
      const def = fieldDef(e);
      if (!def || !required.has(def.key)) continue;
      total++;
      if (!this.fieldFilled(c, def)) missing.push(def.label);
    }
    return { filled: total - missing.length, total, missing };
  }

  /** Every value one part of a field has on the project's compounds (for drop-downs that learn). */
  usedPartValues(fieldKey: string, part: string): string[] {
    const out: string[] = [];
    for (const c of this.compounds) {
      if (!fieldKeys(c).includes(fieldKey)) continue;
      const v = valuesOf(c)[fieldKey];
      if (isObj(v)) out.push(partText(v[part]));
    }
    return out;
  }

  /** The list a compound sits in (its section's pages, or its scheme page's compounds), with the section and the scheme page (null: none) whose file keeps that order. */
  private containerOf(sectionId: string, schemeId: string | null): { list: (SiCompound | SiScheme)[]; section: SiSection; scheme: SiScheme | null } {
    const section = this.dataSection(sectionId);
    if (!schemeId) return { list: section.items, section, scheme: null };
    const scheme = this.scheme(schemeId);
    if (scheme.sectionId !== section.id) throw new SiProjectError('That scheme page is in a different section.');
    return { list: scheme.children, section, scheme };
  }

  private containerFile(where: { section: SiSection; scheme: SiScheme | null }): string { return where.scheme ? join(where.scheme.folder, SCHEME_FILE) : join(where.section.folder, SECTION_FILE); }
  /** The pages `had` of a section or scheme page in the order its file has them (another program may have moved some); as they are here when it can't be read or lists none. */
  private async orderInFile<T extends { id: string }>(rel: string, key: 'compound_order' | 'children', had: readonly T[]): Promise<T[]> {
    let ids: unknown;
    try { const text = await this.folder.readText(rel), data = text === null ? null : parsePyJson(text); ids = isObj(data) ? data[key] : null; } catch { /* (said when it is saved) */ }
    const at = new Map(had.map((x) => [x.id, x]));
    const listed = [...new Set(Array.isArray(ids) ? ids : [])].flatMap((id) => at.get(id as string) ?? []);
    return listed.length === had.length ? listed : [...had];
  }
  private async saveContainer(where: { section: SiSection; scheme: SiScheme | null }): Promise<void> {
    if (where.scheme) await this.saveScheme(where.scheme); else await this.saveSection(where.section);
  }

  /** [section id, scheme page id or null, index among the compounds there] of a compound. */
  position(c: SiCompound): [string, string | null, number] {
    return [c.sectionId, c.schemeId, this.containerOf(c.sectionId, c.schemeId).list.indexOf(c)];
  }

  /**
   * Move a compound to `index` of a Data section, or of a scheme page in it (`schemeId`), within
   * and between sections and scheme pages (SI Assistant's move_compound). A compound leaving a
   * scheme page leaves a copy of its structure and picture in the box that showed it; a scheme
   * page's compounds stay in the order of their boxes.
   */
  moveCompound(id: string, sectionId: string, index: number, schemeId: string | null = null): Promise<void> { return this.exclusive(() => this.moveCompoundNow(id, sectionId, index, schemeId)); }

  private async moveCompoundNow(id: string, sectionId: string, index: number, schemeId: string | null = null): Promise<void> {
    this.checkWritable();
    const c = this.compound(id);
    const src = this.containerOf(c.sectionId, c.schemeId);
    const dst = this.containerOf(sectionId, schemeId);
    const E = await import('./scheme-edit');
    const at = src.list.indexOf(c);
    if (at < 0) throw new SiProjectError('That compound is no longer where it was: nothing was moved.');
    // (the folder moves first: when it can't, the scheme page's box is left as it was)
    const was = c.folder;
    let moved = false;
    const [srcList, dstList] = [[...src.list], [...dst.list]];
    /** The compound out of the list it was in and into the other, with the section and scheme page it says it is in. */
    const place = (): void => {
      const i = src.list.indexOf(c);
      if (i >= 0) src.list.splice(i, 1);
      c.sectionId = dst.section.id;
      c.schemeId = dst.scheme?.id ?? null;
      if (!dst.list.includes(c)) dst.list.splice(Math.max(0, Math.min(index, dst.list.length)), 0, c);
      this.listed(dst.list, c.id);
      if (dst.scheme) E.syncChildren(dst.scheme);
    };
    const [sectionWas, schemeWas] = [c.sectionId, c.schemeId];
    const editorWas = src.scheme ? cloneJson(src.scheme.data.editor) : undefined;
    const copies: string[] = [];
    if (src.section !== dst.section) {
      // (another section: its folder moves into that section's compounds folder)
      const dest = await this.freeFolder(join(dst.section.folder, COMPOUNDS_DIR), nameOf(c.folder));
      await this.folder.move(c.folder, dest);
      this.renameKnown(c.folder, dest);
      c.folder = dest;
      moved = true;
    }
    // (the boxes' own files from before go to the Trash only once all is saved: `after`)
    const after: (() => Promise<void>)[] = [];
    let srcSaved = false, listed: (SiCompound | SiScheme)[] = srcList, editorNow = editorWas;
    try {
      if (src.scheme && src.scheme !== dst.scheme) copies.push(...await E.compoundLeaving(this, src.scheme, c.id, false, after));
      if (src.list === dst.list && index > at) index--;
      place();
      if (src.scheme) editorNow = cloneJson(src.scheme.data.editor);
      if (src.list !== dst.list) {
        listed = await this.orderInFile(this.containerFile(src), src.scheme ? 'children' : 'compound_order', srcList);
        await this.saveContainer(src);
        srcSaved = true;
      }
      await this.saveContainer(dst);
    } catch (e) {
      // (a save failed: the compound goes back where it was, in the folder and in both lists, and the
      // page it left, when that was saved already, is saved with it again)
      const why = e instanceof Error ? e.message : String(e);
      const who = compoundName(c) ? `“${compoundName(c)}”` : 'The compound';
      const pageOf = (x: { section: SiSection; scheme: SiScheme | null }): string => (x.scheme ? `the scheme page “${str(x.scheme.data.name) || 'Scheme'}” of “${x.section.name}”` : `“${x.section.name}”`);
      const saved = (x: { section: SiSection; scheme: SiScheme | null }): Promise<boolean> => this.savedQuietly(this.containerFile(x), () => this.saveContainer(x));
      if (moved) {
        if (await this.folder.move(c.folder, was).then(() => true, () => false)) {
          this.renameKnown(c.folder, was);
          c.folder = was;
        } else {
          // (its folder can't come back: it is shown where its files are, in the section it was moved to, and both pages are saved so if they can be)
          // (its box takes its copy while the page still has the compound; when that can't be written, the page is left as it was, on disk too)
          const copied = !src.scheme || await E.compoundLeaving(this, src.scheme, c.id, false, []).then(() => true, () => false);
          place();
          const both = [!copied || await saved(src), await saved(dst)].every(Boolean);
          throw new SiProjectError(`${who} is in ${pageOf(dst)} now, but the move could not be finished (${why}) and its files could not be moved back.${copied ? '' : ` Its structure could not be copied to ${pageOf(src)}, which was left as it was: move the compound back there to show it again.`}${both ? '' : ' Its place there is not saved yet: it is saved with the next change to that page, so make one before you close the project.'}`);
        }
      }
      c.sectionId = sectionWas;
      c.schemeId = schemeWas;
      // (the page it left, saved already, may have got another program's order with that)
      const kept = srcSaved ? src.list.filter((x) => x !== c) : srcList;
      for (const [list, had] of [[src.list, kept], [dst.list, dstList]] as const) { const to = [...had]; list.length = 0; for (const x of to) list.push(x); }
      if (srcSaved) putAfter(src.list, listed, c);
      this.isHere(c);
      // (a page whose save was refused is as the other program has it, and stays that)
      if (src.scheme && (srcSaved || !(e instanceof ChangedOutsideError))) undoEditor(src.scheme, editorNow, editorWas);
      if (srcSaved && !(await saved(src))) {
        // (the file of the page it left still names the copies made for its box: they stay there)
        throw new SiProjectError(`${who} was not moved (${why}): it is still in ${pageOf(src)}. That page could not be saved again with it, though: it is saved with the next change to that page, so make one before you close the project.`);
      }
      for (const x of copies) await this.setAside(x).catch(() => {});
      throw e;
    }
    await E.runAfter(this, after);
  }

  /** A compound page made a scheme page (Change to Reaction Scheme…): the new scheme page takes its place, with the compound as the product of its one step (its data and ID kept). */
  convertToScheme(id: string): Promise<SiScheme> { return this.exclusive(() => this.convertToSchemeNow(id)); }

  private async convertToSchemeNow(id: string): Promise<SiScheme> {
    this.checkWritable();
    const c = this.compound(id);
    if (c.schemeId) throw new SiProjectError('This compound is already part of a scheme page.');
    const [sectionId, , index] = this.position(c);
    const name = compoundName(c);
    const { startWithCompound } = await import('./scheme-edit');
    const k = await this.addSchemeNow(sectionId, index, name ? `Scheme: ${name}` : '');
    // (its step is saved with the compound: no scheme page has one without the other)
    startWithCompound(k, c);
    try { await this.moveCompoundNow(c.id, sectionId, 0, k.id); } catch (e) {
      // (the compound is a page of its own still: no empty scheme page is left beside it)
      const s = this.section(sectionId);
      if (!k.children.length && s.items.includes(k)) {
        s.items.splice(s.items.indexOf(k), 1);
        await this.folder.remove(join(k.folder, SCHEME_FILE)).catch(() => {});
        await this.sectionSavedQuietly(s);
      }
      throw e;
    }
    return k;
  }

  /** Move a scheme page, with its compound pages, to `index` among the pages of a Data section. */
  moveScheme(id: string, sectionId: string, index: number): Promise<void> { return this.exclusive(() => this.moveSchemeNow(id, sectionId, index)); }

  private async moveSchemeNow(id: string, sectionId: string, index: number): Promise<void> {
    this.checkWritable();
    const k = this.scheme(id);
    const from = this.section(k.sectionId);
    const to = this.dataSection(sectionId);
    const at = from.items.indexOf(k);
    if (at < 0) throw new SiProjectError('That scheme page is no longer where it was: nothing was moved.');
    this.listed(to.items, k.id);
    const had = [...from.items], order = from.data.compound_order, hadTo = [...to.items], orderTo = to.data.compound_order;
    if (to === from) {
      from.items.splice(at, 1);
      if (index > at) index--;
      to.items.splice(Math.max(0, Math.min(index, to.items.length)), 0, k);
      try { await this.saveSection(to); } catch (e) {
        this.pagesBack(from, had, order, e);
        throw e;
      }
      return;
    }
    // its folder and its compounds' folders move together; any that can't is put back
    const moves: [string, string][] = [];
    const base = join(to.folder, COMPOUNDS_DIR);
    try {
      for (const f of [k.folder, ...k.children.map((c) => c.folder)]) {
        const dest = await this.freeFolder(base, nameOf(f));
        await this.folder.move(f, dest);
        moves.push([f, dest]);
      }
    } catch (e) {
      for (const [a, b] of moves.reverse()) await this.folder.move(b, a).catch(() => {});
      throw new SiProjectError(`“${str(k.data.name)}” could not be moved, so nothing was changed. A file in it is probably open in another program or being synced. (${e instanceof Error ? e.message : String(e)})`);
    }
    const [[, kDest], ...rest] = moves;
    this.renameKnown(k.folder, kDest);
    k.folder = kDest;
    k.sectionId = to.id;
    k.children.forEach((c, i) => { this.renameKnown(c.folder, rest[i][1]); c.folder = rest[i][1]; c.sectionId = to.id; });
    from.items.splice(at, 1);
    to.items.splice(Math.max(0, Math.min(index, to.items.length)), 0, k);
    let left = false;
    const listed = await this.orderInFile(join(from.folder, SECTION_FILE), 'compound_order', had);
    try {
      await this.saveSection(from);
      left = true;
      await this.saveSection(to);
    } catch (e) {
      // (neither section says it moved: it goes back whole, or stays whole where its folders are)
      const back: [string, string][] = [];
      try { for (const [a, b] of [...moves].reverse()) { await this.folder.move(b, a); back.push([a, b]); } } catch {
        for (const [a, b] of back) await this.folder.move(a, b).catch(() => {});
        throw e;
      }
      for (const [x, [a, b]] of [k, ...k.children].map((x, i): [SiScheme | SiCompound, [string, string]] => [x, moves[i]])) { this.renameKnown(b, a); x.folder = a; x.sectionId = from.id; }
      this.pagesBack(to, hadTo, orderTo, left ? e : null);
      // (an order another program saved came in with the first save: it stays, with the page in it again)
      if (!left) this.pagesBack(from, had, order, e);
      else {
        putAfter(from.items, listed, k);
        if (!(await this.sectionSavedQuietly(from)) && e instanceof Error) e.message += ` “${from.name}” could not be saved again with the page in it: it is saved with the next change there, so make one before you close the project.`;
      }
      throw e;
    }
  }

  private async freeFolder(parent: string, name: string): Promise<string> {
    let dest = join(parent, name);
    for (let n = 2; await this.folder.exists(dest); n++) dest = join(parent, `${name} (${n})`);
    return dest;
  }

  private renameKnown(from: string, to: string): void {
    const re = (m: Map<string, string> | Set<string>): void => {
      for (const k of [...m.keys()]) {
        if (!k.startsWith(from + '/')) continue;
        const nk = to + k.slice(from.length);
        if (m instanceof Map) { m.set(nk, m.get(k)!); m.delete(k); } else { m.delete(k); m.add(nk); }
      }
    };
    re(this.texts);
    re(this.known);
    re(this.agreed);
    re(this.wrote);
    for (const k of [...this.told.keys()]) if (k.startsWith(from + '/')) this.told.delete(k);
    re(this.present);
    // (an unreadable text file moved with its compound stays never written over; kept in lower case)
    const lf = from.toLowerCase() + '/';
    for (const k of [...this.unreadTexts]) if (k.startsWith(lf)) { this.unreadTexts.delete(k); this.unreadTexts.add((to + k.slice(lf.length - 1)).toLowerCase()); }
  }

  /**
   * Move a compound to the project's Trash (trash/<when>-<id>/), in the form SI Assistant's
   * Trash shows and restores.
   */
  deleteCompound(id: string): Promise<void> { return this.exclusive(() => this.deleteCompoundNow(id)); }

  private async deleteCompoundNow(id: string): Promise<void> {
    this.checkWritable();
    const c = this.compound(id);
    const where = this.containerOf(c.sectionId, c.schemeId);
    const s = where.section, k = where.scheme;
    const index = where.list.indexOf(c);
    if (index < 0) throw new SiProjectError('That compound is no longer where it was: nothing was deleted.');
    const now = new Date();
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-`;
    const entry = join(TRASH_DIR, stamp + newId('t').slice(2));
    const info: Json = {
      kind: 'compound', name: compoundName(c) || 'unnamed compound', item: nameOf(c.folder), deleted_at: localIso(now), deleted_by: this.byName,
      compound_id: c.id, section_id: s.id, section_name: s.name, scheme_id: k?.id ?? '', original_index: index, siblings: this.mergeIds(where.list, k ? k.data.children : s.data.compound_order),
    };
    // A scheme page's box that showed it keeps a copy of its structure and picture.
    const editorBefore = k ? cloneJson(k.data.editor) : undefined;
    // (the box's own files from before go to the Trash only once the compound has: `after`)
    const after: (() => Promise<void>)[] = [];
    const copies = k ? await (await import('./scheme-edit')).compoundLeaving(this, k, c.id, false, after) : [];
    const editorNow = k ? cloneJson(k.data.editor) : undefined;
    // (after a save refused for another program's change the scheme is the file's, and stays that)
    // (the order another program gave the page is taken in with the save: it goes back beside those it stood between there)
    const listed = await this.orderInFile(this.containerFile(where), k ? 'children' : 'compound_order', [...where.list]);
    let isOut = false;
    const putBack = async (e: unknown): Promise<void> => {
      if (!where.list.includes(c)) { if (isOut) putAfter(where.list, listed, c); else where.list.splice(Math.min(index, where.list.length), 0, c); }
      this.isHere(c);
      if (!k) return;
      if (!(e instanceof ChangedOutsideError)) undoEditor(k, editorNow, editorBefore);
    };
    const dropCopies = async (): Promise<void> => { for (const f of copies) await this.setAside(f).catch(() => {}); };
    // the order without it is saved first: if that can't be written, nothing has changed, and nothing is written over the file
    where.list.splice(index, 1);
    try {
      await this.saveContainer(where);
      isOut = true;
    } catch (e) {
      await putBack(e);
      await dropCopies();
      throw e;
    }
    const inTrash = join(entry, nameOf(c.folder));
    try {
      await this.writeJson(join(entry, 'entry.json'), { ...info, pending: true });
      await this.folder.move(c.folder, inTrash);
      await this.writeJson(join(entry, 'entry.json'), info);
    } catch (e) {
      // (moved already, and only its description could not be finished: it comes back first)
      if (await this.folder.exists(inTrash).catch(() => false)) await this.folder.move(inTrash, c.folder).catch(() => {});
      await this.dropEntry(entry);
      await putBack(e);
      // (a page that can't be saved again names the copies: they stay)
      const isSaved = await this.savedQuietly(this.containerFile(where), () => this.saveContainer(where));
      if (isSaved) await dropCopies();
      throw new SiProjectError(`“${info.name}” could not be moved to the Trash, so nothing was deleted. A file in it is probably open in another program or being synced: close it and try again. (${e instanceof Error ? e.message : String(e)})${isSaved ? '' : ' The page it is on could not be saved again with it, though: it is saved with the next change to that page, so make one before you close the project.'}`);
    }
    this.renameKnown(c.folder, inTrash);
    this.gone.add(c);
    if (after.length) await (await import('./scheme-edit')).runAfter(this, after);
    // its X-ray structures stay in the project, in the tree after its section
    await this.freeAnchored([c.id], s).catch(() => {});
  }

  // ---------------------------------------------------------------- references

  reference(id: string): Json | undefined { return this.references.find((r) => r.id === id); }

  /** Add a reference (from My Library, or typed): it gets an id of its own; one already there with the same DOI, or for one with no DOI the same details, is used instead. */
  async addReference(ref: Json): Promise<string> {
    this.checkWritable();
    if (this.referencesHeld) throw new SiProjectError(this.referencesHeld);
    const doi = str(ref.doi).trim().toLowerCase();
    // duplicate-ok: what tells two references apart, not every field a reference has (its note and typed text are compared below)
    const details = (r: Json): string => JSON.stringify(['type', 'authors', 'title', 'journal', 'year', 'volume', 'issue', 'pages', 'doi', 'url', 'publisher'].map((k) => (Array.isArray(r[k]) ? (r[k] as unknown[]) : [r[k]]).map((x) => String(x ?? '').trim())));
    // (a note or a text of one's own that the one there doesn't have makes it another entry)
    const own = (r: Json): boolean => ['note', 'typed'].every((k) => !str(ref[k]).trim() || str(ref[k]).trim() === str(r[k]).trim());
    const said = str(ref.title).trim() || str(ref.journal).trim() ? details(ref) : null;
    const same = doi ? this.references.find((r) => str(r.doi).trim().toLowerCase() === doi) : said ? this.references.find((r) => details(r) === said && own(r)) : undefined;
    if (same) return str(same.id);
    const id = newId('r');
    this.references.push({ ...ref, id });
    // (not simply the last one: after a refused save the list is the file's)
    try { await this.saveReferences(); } catch (e) { const at = this.references.findIndex((r) => r.id === id); if (at >= 0) this.references.splice(at, 1); throw e; }
    return id;
  }

  /** The references as they were before a change that was not saved; after one refused for another program's change, the list is the file's and stays. */
  private referencesBack(before: readonly Json[], e: unknown): void {
    if (!(e instanceof ChangedOutsideError)) this.references.splice(0, this.references.length, ...before);
  }

  /** Change a reference (its id stays, so its citations still point to it). */
  async updateReference(ref: Json): Promise<void> {
    this.checkWritable();
    const before = [...this.references];
    const i = this.references.findIndex((r) => r.id === ref.id);
    if (i >= 0) this.references[i] = { ...ref }; else this.references.push({ ...ref });
    try { await this.saveReferences(); } catch (e) { this.referencesBack(before, e); throw e; }
  }

  /** Take a reference off the list; citations of it stay in the text and are flagged, as SI Assistant does. */
  async deleteReference(id: string): Promise<void> {
    this.checkWritable();
    const before = [...this.references];
    this.references.splice(0, this.references.length, ...before.filter((r) => r.id !== id));
    try { await this.saveReferences(); } catch (e) { this.referencesBack(before, e); throw e; }
  }

  /**
   * Where each reference is cited: compounds (by id: their values and printed texts, procedure, SI
   * text…; never their private notes), and texts (General Information, the cover page, sections, their
   * tables, general procedures and their compound sentences, schemes' conditions and labels), the
   * places the SI prints and the Warnings read.
   */
  async referenceUses(): Promise<Map<string, { compounds: string[]; texts: string[] }>> {
    const out = new Map<string, { compounds: string[]; texts: string[] }>();
    const at = (id: string) => { let u = out.get(id); if (!u) out.set(id, (u = { compounds: [], texts: [] })); return u; };
    const ids = (text: string): string[] => [...text.matchAll(/@cite\{([^}]*)\}/g)].flatMap((m) => m[1].split(',').map((x) => x.trim()).filter(Boolean));
    for (const c of this.compounds) {
      const v = valuesOf(c);
      // (only the fields on the page: a field taken off isn't printed, so what it cites isn't cited)
      const on = new Set(fieldKeys(c));
      const found = new Set(ids(JSON.stringify(Object.fromEntries(Object.entries(v).filter(([k]) => on.has(k))))));
      for (const e of fieldsOf(c)) {
        const def = fieldDef(e);
        if (def?.kind === 'richtext') for (const r of ids(this.compoundText(c, def.key))) found.add(r);
      }
      const refs = on.has('references') && isObj(v.references) && Array.isArray(v.references.refs) ? v.references.refs.map(String) : [];
      for (const r of refs) found.add(r);
      for (const r of found) at(r).compounds.push(c.id);
    }
    // (read when needed: the Warnings' list of texts, which imports this module's types)
    const { otherTexts } = await import('./project-warnings');
    for (const t of await otherTexts(this)) {
      const name = t.kind === 'front' && t.owner === 'cover' ? 'the cover page'
        : (t.kind === 'front' || t.kind === 'table') && t.owner === 'general' ? textBlockName(this.settings)
          : t.kind === 'section' || t.kind === 'table' ? (this.sections.find((s) => s.id === t.owner) ?? [...this.anchored.values()].flat().find((s) => s.id === t.owner))?.name ?? t.where
            : t.kind === 'gp' || t.kind === 'gp_sentence' ? str(this.generalProcedure(t.owner)?.gp.name) || 'a general procedure'
              : t.where;
      for (const r of new Set(ids(t.text))) { const u = at(r); if (!u.texts.includes(name)) u.texts.push(name); }
    }
    return out;
  }

  // ---------------------------------------------------------------- lock

  /** Who has the project open now, as its .lock says (null: nobody). */
  async currentLock(): Promise<SiLock | null> {
    const got = await this.readJson(LOCK_FILE);
    if (!got.ok) return { user: 'unknown user', computer: 'unknown computer', opened_at: '', session: '' };
    if (!isObj(got.data)) return null;
    const d = got.data;
    return { user: str(d.user) || 'unknown user', computer: str(d.computer) || 'unknown computer', opened_at: str(d.opened_at), session: str(d.session) };
  }

  /** Claim the project (another copy of the program then opens it read-only, saying who has it). */
  async acquireLock(user: string, computer: string): Promise<void> {
    const b = new Uint8Array(8);
    crypto.getRandomValues(b);
    this.lock = { user, computer: computer || 'unknown computer', opened_at: localIso(new Date()), session: [...b].map((x) => x.toString(16).padStart(2, '0')).join('') };
    await this.writeJson(LOCK_FILE, this.lock);
  }

  /** Whether the lock is still ours (someone may have taken the project over from another computer). */
  async lockStillOurs(): Promise<boolean> {
    if (!this.lock) return false;
    const now = await this.currentLock();
    return !!now && now.session === this.lock.session;
  }

  /** Let go of the project: the lock goes, if it is still ours. */
  async release(): Promise<void> {
    if (!this.lock) return;
    if (await this.lockStillOurs().catch(() => false)) await this.folder.remove(LOCK_FILE).catch(() => {});
    this.lock = null;
  }
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** "2026-11-17T09:41:05": local time to the second, as SI Assistant writes times. */
export function localIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** What each kind of field stores in compound.json's values (other kinds are left alone). */
const VALUE_TYPES: Record<string, 'dict' | 'list'> = { parts: 'dict', citations: 'dict', structure: 'dict', nmr: 'list', attachments: 'list', private: 'list' };

/** section.json with lists of the wrong kind (a hand edit) made usable in memory; what can't be read is kept in the file under another name. */
function cleanSection(data: Json, where: string, warnings: string[]): void {
  if (Array.isArray(data.id_table)) data.id_table = data.id_table.map((v) => (v === null || v === undefined ? '' : String(v).trim()));
  else if ('id_table' in data && data.id_table !== null) {
    data['id_table (could not be read)'] = data.id_table;
    delete data.id_table;
    warnings.push(`${where}/${SECTION_FILE}: “id_table” is not in the expected form, so it is ignored. It is kept in the file as “id_table (could not be read)”.`);
  }
  if ('compound_order' in data) data.compound_order = Array.isArray(data.compound_order) ? data.compound_order.filter((x) => typeof x === 'string') : [];
}

/**
 * compound.json with values of the wrong kind (a hand edit) made usable in memory. As in SI
 * Assistant, such a value is never thrown away: it is kept in the file as "<key> (could not
 * be read)", and the page shows the field empty.
 */
function cleanCompound(data: Json, where: string, warnings: string[]): void {
  const aside = (holder: Json, key: string): void => {
    const v = holder[key];
    delete holder[key];
    if (v === null || v === undefined) return;
    holder[`${key} (could not be read)`] = v;
    warnings.push(`${where}: “${key}” is not in the expected form, so it is ignored. It is kept in the file as “${key} (could not be read)”.`);
  };
  for (const k of ['values', 'flags', 'dismissed']) if (k in data && !isObj(data[k])) aside(data, k);
  if ('fields' in data) {
    const f = data.fields;
    const good = Array.isArray(f) ? f.filter((e) => isObj(e) && typeof e.key === 'string') : null;
    if (!good || good.length !== (f as unknown[]).length) { aside(data, 'fields'); if (good) data.fields = good; }
  }
  const values = data.values;
  if (!isObj(values)) return;
  for (const [key, v] of Object.entries(values)) {
    const entry = (Array.isArray(data.fields) ? (data.fields as FieldEntry[]) : []).find((e) => e.key === key);
    const def = fieldDef(entry ?? { key });
    if (!def || v === null) continue;
    const want = key === 'procedure' ? 'dict' : VALUE_TYPES[def.kind];
    if (!want) continue;
    if (want === 'dict' && (typeof v === 'string' || typeof v === 'number') && def.kind === 'parts' && def.parts?.some((p) => p.key === 'text')) values[key] = { text: String(v) };
    else if (want === 'dict' ? !isObj(v) : !Array.isArray(v)) aside(values, key);
    else if (want === 'list' && !(v as unknown[]).every(isObj)) { aside(values, key); values[key] = (v as unknown[]).filter(isObj); }
  }
}
