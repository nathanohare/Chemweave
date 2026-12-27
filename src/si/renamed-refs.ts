// When an SI project file is unpacked, a file or folder whose name Windows can't use (a device's,
// such as aux.cdxml, or one with a colon) is given another name (src-tauri/src/si_file.rs `unpack`,
// src/si/unpack-memory.ts). The project's own files (project.json, section.json, compound.json and
// the rest) may name that file or folder by its old name: an attachment, a picture, a figure's
// file, a picture placed in a section's text. Those names are changed here to the new ones, so the project still finds its files.

import { trimEndChars } from '../text/space-runs';
import type { SiFolder } from './folder';
import { fieldDef } from './fields';
import { imagePlaces } from './markup';
import { EDIT_KEY } from './picture-edit';
import { CUSTOM_TEXT_FILE } from './custom-text';
import { FLAGS_FILE } from './flag-threads';
import { PREVIEW_FORMAT_FILE } from './preview-format';
import { PRIVATE_DIR, PROJECT_FILE, REFERENCES_FILE, SECTION_FILE, SECTIONS_DIR, TEXT_CONTENT_FILE, TRASH_DIR } from './project';
import { SI_STYLES_FILE } from './si-styles';
import { parsePyJson } from './pyjson';
import { splitRename } from './ids';

/** One move: a path inside the project as the project file had it, and where it is now. */
export type RenamedMove = readonly [from: string, to: string];

/**
 * The moves inside the project from the notes of what was renamed ("sections/aux.cdxml →
 * sections/_aux.cdxml"), whose paths start where the project file was unpacked: `root` is the
 * project's own folder there, by its new name ("" when the project.json was at the top; "Example"
 * when it was in the one folder there). Notes for files outside it are left out. A folder given
 * another name is a move of its own ("NUL → _NUL"), as each of the files in it is. A folder whose
 * old name went to two new ones (Windows: "NUL/" and "nul/") is left out: what was meant by it
 * can't be told.
 */
export function renamedMoves(notes: readonly string[], root: string): RenamedMove[] {
  const depth = root ? root.split('/').length : 0;
  const to = new Map<string, string | null>();
  const add = (from: string, now: string): void => {
    if (from === now || !from) return;
    const had = to.get(from);
    to.set(from, had === undefined || had === now ? now : null);
  };
  for (const note of notes) {
    const paths = splitRename(note);
    if (!paths) continue;
    const from = paths[0].split('/');
    const now = paths[1].split('/');
    // (renaming changes names only, never how deep a file is)
    if (from.length !== now.length || from.length <= depth) continue;
    // ("Example" and "example" are one folder: unpackToMemory)
    if (depth && now.slice(0, depth).join('/').toLowerCase() !== root.toLowerCase()) continue;
    for (let i = depth + 1; i <= from.length; i++) add(from.slice(depth, i).join('/'), now.slice(depth, i).join('/'));
  }
  return [...to].filter((e): e is [string, string] => e[1] !== null);
}

/**
 * The desktop app's project folder as the renamed notes name it (`working`, `root`: the working
 * folder and the project's folder, as si_file.rs si_unpack gives them). The notes' paths start in
 * the folder the file was unpacked into, the one folder in the working folder, so this is "" when
 * the project is that folder, or the folder in it that holds the project.json.
 */
export function workingRenamedRoot(working: string, root: string): string {
  const top = trimEndChars(working.replace(/\\/g, '/'), '/');
  const at = trimEndChars(root.replace(/\\/g, '/'), '/');
  if (!at.startsWith(top + '/')) return '';
  return at.slice(top.length + 1).split('/').slice(1).join('/');
}

/** Where a string in one of the project's files names a file from: its folder, from the file's own ("" its own, ".." the one above), or `at`, a folder of the project (where it is now). */
interface Place { dir: string; at?: string }
/**
 * What a string in a JSON file is: a Place for one the project reads as a file's name, 'text' for
 * one that never is (a caption, a note, a value typed), 'any' for one of a key not known here (a
 * person's or another program's), read as a path only when it is written as one.
 */
type Meaning = Place | 'text' | 'any';
type JsonPath = readonly (string | number)[];
type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/** Keys whose values are text wherever they are, never a file's name. */
const TEXT_KEYS = new Set(['caption', 'title', 'name', 'note', 'notes', 'label', 'text', 'struct_caption', 'comment', 'message', 'reason', 'sentence', 'description', 'footnotes', 'top', 'bottom', 'id']);
/** Keys not known here ('any') whose value may be a file's name alone, with no folder. */
const FILE_KEYS = new Set(['file', 'original', 'copy', 'image', 'picture', 'path', 'structure']);

/** The nearest key over a string (a list's own key for one in the list). */
function keyOf(at: JsonPath): string {
  for (let i = at.length - 1; i >= 0; i--) { const k = at[i]; if (typeof k === 'string') return k; }
  return '';
}

/** In a compound.json: its attachments are named alone and read from the folder of their field (project.ts attachmentPath, spectra.ts attachmentDir), HRMS reports from hrms/, private files from private/. */
function compoundMeaning(data: Json): (at: JsonPath, s: string) => Meaning {
  const dirs = new Map<string, string>([['spectra', 'spectra'], ['files', 'files'], ['private_files', PRIVATE_DIR]]);
  for (const list of [data.removed_fields, data.fields]) {
    for (const e of Array.isArray(list) ? list : []) {
      const d = isObj(e) ? fieldDef(e) : null;
      if (d?.kind === 'attachments' && d.subdir) dirs.set(d.key, d.subdir);
    }
  }
  const dirFor = (key: string): string => dirs.get(key) ?? 'files';
  return (at, s) => {
    const inValues = at[0] === 'values';
    const [key, ...rest] = inValues ? at.slice(1) : at;
    if (typeof key !== 'string') return 'text';
    // (which fields there are, not what is in them)
    if (!inValues && (key === 'fields' || key === 'removed_fields')) return 'text';
    if (key === 'spectra_order') {
      // (the order set by hand: [field, file name] for each)
      const row = Array.isArray(data.spectra_order) ? (data.spectra_order as unknown[])[Number(rest[0])] : null;
      return rest.length === 2 && rest[1] === 1 && Array.isArray(row) ? { dir: dirFor(String(row[0])) } : 'text';
    }
    if (key === 'structure') return rest.length === 1 && rest[0] === 'image_override' ? { dir: '' } : 'text';
    if (key === 'hrms') return (rest.length === 3 && rest[0] === 'reports' && rest[2] === 'file') || (rest.length === 2 && rest[0] === 'found_from' && rest[1] === 'file') ? { dir: 'hrms' } : 'text';
    if (typeof rest[0] === 'number') {
      if (rest.length === 2 && (rest[1] === 'file' || rest[1] === 'original')) return { dir: dirFor(key) };
      if (rest.length === 1 && dirs.has(key)) return s.includes('/') ? 'any' : { dir: dirFor(key) };
    }
    return inValues || dirs.has(key) || key === 'flags' || key === 'dismissed' ? 'text' : 'any';
  };
}

/** In a section.json or front.json: a section's own file and its figures' pictures, from its folder. */
function ownerMeaning(at: JsonPath): Meaning {
  if (at.length === 1 && at[0] === 'file') return { dir: '' };
  if (at[0] !== 'figures') return 'any';
  const [, , key, more] = at;
  if (at.length === 3) return key === 'file' ? { dir: '' } : 'text';
  return at.length === 4 && key === EDIT_KEY && (more === 'original' || more === 'copy') ? { dir: '' } : 'text';
}

/** In a Trash entry's entry.json: the files in the entry, named alone. */
function trashMeaning(at: JsonPath): Meaning {
  const [key, more] = at;
  if (at.length === 1 && (key === 'item' || key === 'edited_original')) return { dir: '' };
  if (at.length === 2 && (key === 'companions' || key === 'children' || key === 'edited_files' || key === 'files')) return { dir: '' };
  if (at.length === 2 && key === 'item_values' && (more === 'file' || more === 'original')) return { dir: '' };
  return key === 'item_values' || key === 'gp' ? 'text' : 'any';
}

/** What the project's other files say about the ones to change (ownersOf). */
interface Owners {
  /** Where the pictures of a table in the Trash are: the folder of the section it is from, by the trash/ folder it is in. */
  tables: ReadonlyMap<string, string>;
  /** The sections with a text of their own (content.txt), by folder. */
  texts: ReadonlySet<string>;
}

/** In a table: its cells' pictures, read from the folder of the text it is in. */
const tableMeaning = (place: Place) => (at: JsonPath): Meaning => (at[0] !== 'rows' ? 'any' : at[at.length - 1] === 'image' ? place : 'text');

/** What the strings of the JSON file `path` (holding `data`) are. */
function meaningIn(path: string, data: unknown, owners: Owners): (at: JsonPath, s: string) => Meaning {
  const parts = path.split('/');
  const name = parts[parts.length - 1];
  // (a table's cell pictures are read from the folder of the text it is in, the one above tables/; first, for a table with the ID "section")
  if (parts[parts.length - 2] === 'tables' && (name !== 'compound.json' || (isObj(data) && Array.isArray(data.rows)))) return tableMeaning({ dir: '..' });
  if (name === 'compound.json' && isObj(data)) return compoundMeaning(data);
  if (name === 'section.json' || path === 'front/front.json') return ownerMeaning;
  if (parts[0] === 'trash' && parts.length === 3) {
    if (name === 'entry.json') return trashMeaning;
    const at = owners.tables.get(dirOf(path));
    if (at !== undefined) return tableMeaning({ dir: '', at });
  }
  return () => 'any';
}

/** The project's own JSON files at its top. */
const TOP_FILES = new Set([PROJECT_FILE, REFERENCES_FILE, CUSTOM_TEXT_FILE, FLAGS_FILE, PREVIEW_FORMAT_FILE, SI_STYLES_FILE]);

/**
 * Whether a JSON or text file is one of the project's own, whose names are changed: those Chemweave
 * keeps itself at the top and in front/, sections/, manuscript/ and trash/. Any other (a JSON file
 * attached to a compound, or put in the project's folder or a folder of the person's own there) is
 * the person's data and is never changed.
 */
function ownFile(path: string, owners: Owners): boolean {
  let parts = path.split('/');
  const name = parts[parts.length - 1];
  const json = /\.json$/i.test(name);
  if (parts[0] === 'manuscript') return parts.length === 2 && (name === 'check.json' || name === 'dismissed.json');
  if (parts[0] === 'front') return json ? path === 'front/front.json' || (parts.length === 3 && parts[1] === 'tables') : path === 'front/general_information.txt' || path === 'front/cover_text.txt';
  const compound = (p: string[]): boolean => p.length === 2 && (p[1] === 'compound.json' || p[1] === 'scheme.json');
  if (parts[0] === 'trash') {
    if (parts.length === 3) return json && (name === 'entry.json' || owners.tables.has(dirOf(path)));
    // (a section, compound or scheme page in the Trash: its folder, whole, in the entry's)
    parts = parts.slice(2);
    if (compound(parts)) return true;
  } else if (parts[0] === 'sections') parts = parts.slice(1);
  else return parts.length === 1 && TOP_FILES.has(name);
  const [, ...rest] = parts;
  if (rest.length === 1) return rest[0] === SECTION_FILE || (rest[0] === TEXT_CONTENT_FILE && owners.texts.has(dirOf(path)));
  return rest.length === 2 ? json && rest[0] === 'tables' : rest[0] === 'compounds' && compound(rest.slice(1));
}

/** The folder a path is in ("" at the top). */
const dirOf = (p: string): string => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
const joined = (dir: string, rel: string): string => (dir ? `${dir}/${rel}` : rel);

/** Whether a string is written as a plain path inside the project ("images/a.png": no "./", "//", "..", "\\", drive or leading "/"), the only form of an unknown key's that is changed. */
function plainPath(s: string): boolean {
  if (!s || s.startsWith('/') || /^[a-z]:/i.test(s) || /[\\\n]/.test(s)) return false;
  return s.split('/').every((x) => x !== '' && x !== '.' && x !== '..');
}

/** A name as the project's folder reads it (folder.ts norm: "images\\a.png" and "images//a.png" are images/a.png); '' for one it never finds. */
function readAs(s: string): string {
  const r = s.replace(/\\/g, '/').split('/').filter((x) => x !== '');
  return r.some((x) => x === '.' || x === '..') || s.includes('\n') ? '' : r.join('/');
}

/** The moves, and the same by their old paths in small letters (null: two that differ only in case). */
interface Moves { exact: ReadonlyMap<string, string>; folded: ReadonlyMap<string, string | null> }
function movesOf(exact: ReadonlyMap<string, string>): Moves {
  const folded = new Map<string, string | null>();
  for (const [from, to] of exact) { const k = from.toLowerCase(); folded.set(k, folded.has(k) ? null : to); }
  return { exact, folded };
}

/** The move that holds a path (its own, or a folder's it is in) and where the path is now; null when none does. */
function movedPath(path: string, moves: Moves, fold = false): { from: string; now: string } | null {
  for (let p = path; p; p = dirOf(p)) {
    const now = fold ? moves.folded.get(p.toLowerCase()) : moves.exact.get(p);
    if (now === null) return null;
    if (now !== undefined) return { from: p, now: now + path.slice(p.length) };
  }
  return null;
}

/** Gives a name as it should be now, or null to leave it; made for one file of the project's, at `path`. `there`: whether a path still finds a file. */
function renamer(path: string, moves: Moves, back: ReadonlyMap<string, string>, there: (path: string) => boolean): (s: string, m: Meaning, key: string) => string | null {
  const dirNow = dirOf(path);
  // (the folder it is in, by the name it had in the project file)
  const wasAt = (dir: string): string => {
    for (let p = dir; p; p = dirOf(p)) { const was = back.get(p); if (was !== undefined) return was + dir.slice(p.length); }
    return dir;
  };
  const dirWas = wasAt(dirNow);
  /** `s` from the folder `was` (now `now`): its new name from there, null when it isn't moved (more than by that folder's own move). */
  const from = (s: string, was: string, now: string, fold: boolean): string | null => {
    const near = movedPath(joined(was, s), moves, fold);
    if (near === null || near.from.length <= was.length || (now && !near.now.startsWith(now + '/'))) return null;
    return now ? near.now.slice(now.length + 1) : near.now;
  };
  return (s, m, key) => {
    if (m === 'text') return null;
    if (m !== 'any') {
      // (a name the project reads as a file's, from one folder: any name is, "NUL" and "a:1H.pdf" too)
      const name = readAs(s);
      if (!name) return null;
      const was = m.at !== undefined ? wasAt(m.at) : m.dir === '..' ? dirOf(dirWas) : m.dir ? joined(dirWas, m.dir) : dirWas;
      const now = movedPath(was, moves)?.now ?? was;
      const next = from(name, was, now, false);
      if (next !== null) return next;
      // (Windows and macOS find a file by its name in any letter case: so do the moves, unless a file is there by that name)
      const other = from(name, was, now, true);
      return other !== null && !there(joined(now, name)) ? other : null;
    }
    if (TEXT_KEYS.has(key) || !plainPath(s)) return null;
    // (a name alone, with no folder, only under a key for a file and with an extension: an id or a word such as "aux" is no file's name)
    if (!s.includes('/') && !(FILE_KEYS.has(key) && /\.[^.]+$/.test(s))) return null;
    // (from its own folder first, then, when it names a folder too, from the top of the project,
    // unless it still finds a file in its own)
    const near = from(s, dirWas, dirNow, false);
    if (near !== null) return near;
    const top = s.includes('/') ? movedPath(s, moves) : null;
    return top !== null && !there(joined(dirNow, s)) ? top.now : null;
  };
}

/** Every string value in JSON text already known to be good, with where it is (`at` is changed as it goes on: read it at once) and its place in the text, quotes included. */
function eachString(text: string, f: (at: JsonPath, start: number, end: number) => void): void {
  const at: (string | number)[] = [];
  // (for each object or list open: whether the next string in it is a key)
  const open: { list: boolean; key: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const top = open[open.length - 1];
    if (ch === '{' || ch === '[') { open.push({ list: ch === '[', key: ch === '{' }); at.push(ch === '[' ? 0 : ''); }
    else if (ch === '}' || ch === ']') { open.pop(); at.pop(); }
    else if (ch === ',' && top) { if (top.list) at[at.length - 1] = Number(at[at.length - 1]) + 1; else top.key = true; }
    else if (ch === '"') {
      const start = i++;
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1; // bounded: goes on by one or two characters each time, to the end of the text
      if (top?.key) { at[at.length - 1] = parsePyJson(text.slice(start, i + 1)) as string; top.key = false; } else f(at, start, i + 1);
    }
  }
}

/** `text` with the places given (in order) written anew. */
function replaced(text: string, places: readonly { start: number; end: number; now: string }[]): string {
  const out: string[] = [];
  let done = 0;
  for (const p of places) { out.push(text.slice(done, p.start), p.now); done = p.end; }
  out.push(text.slice(done));
  return out.join('');
}

/**
 * The text of one of the project's files, at `path` (where it is now), with the names of moved
 * files in it changed to their new ones, every other character left as it is; null when nothing
 * changed (or a JSON file can't be read). In a JSON file, by what the project reads each value as
 * (Meaning); in a text (a Custom section's, General Information's), the older picture paragraphs
 * "!image{images/x.png}".
 */
function rewriteRefs(path: string, text: string, owners: Owners, moves: Moves, back: ReadonlyMap<string, string>, there: (path: string) => boolean): string | null {
  const rename = renamer(path, moves, back, there);
  const places: { start: number; end: number; now: string }[] = [];
  if (/\.json$/i.test(path)) {
    let data: unknown;
    try { data = parsePyJson(text); } catch { return null; }
    const meaning = meaningIn(path, data, owners);
    eachString(text, (at, start, end) => {
      const s = parsePyJson(text.slice(start, end)) as string;
      const now = rename(s, meaning(at, s), keyOf(at));
      if (now !== null && now !== s) places.push({ start, end, now: JSON.stringify(now) });
    });
  } else {
    for (const p of imagePlaces(text)) {
      const now = rename(text.slice(p.start, p.end), { dir: '' }, '');
      if (now !== null && now !== text.slice(p.start, p.end)) places.push({ ...p, now });
    }
  }
  return places.length ? replaced(text, places) : null;
}

/** What the project's section.json and entry.json files say about the files beside them (Owners). */
async function ownersOf(folder: SiFolder, paths: readonly string[]): Promise<Owners> {
  const read = async (path: string): Promise<Json> => {
    const text = await folder.readText(path).catch(() => null);
    if (text === null) return {};
    try { const v = parsePyJson(text); return isObj(v) ? v : {}; } catch { return {}; }
  };
  const texts = new Set<string>();
  const sections = new Map<string, string>();
  const from = new Map<string, string>();
  for (const path of paths) {
    const parts = path.split('/');
    const name = parts[parts.length - 1];
    const inTrash = parts[0] === TRASH_DIR;
    if (name === SECTION_FILE && parts.length === (inTrash ? 4 : 3) && (inTrash || parts[0] === SECTIONS_DIR)) {
      const data = await read(path);
      const dir = dirOf(path);
      // (with no type it is read as a Custom section, project.ts)
      if (!data.type || typeof data.type !== 'string' || data.type === 'text' || data.type === 'custom') texts.add(dir);
      const id = typeof data.id === 'string' && data.id ? data.id : parts[parts.length - 2].split('_')[0];
      // (a section in the project before one of the same ID in the Trash)
      if (!inTrash || !sections.has(id)) sections.set(id, dir);
    } else if (inTrash && parts.length === 3 && name === 'entry.json') {
      const data = await read(path);
      if (data.kind === 'table' && typeof data.owner === 'string') from.set(dirOf(path), data.owner);
    }
  }
  const tables = new Map<string, string>();
  for (const [dir, owner] of from) { const at = sections.get(owner); if (at !== undefined) tables.set(dir, at); }
  return { tables, texts };
}

/**
 * Change the names of renamed files and folders in the project's own files (`moves`: from
 * renamedMoves) to their new ones. A move whose old path is still in the project (a second copy of
 * a file kept under its name, or a name Windows folds to one already there) is left out: the old
 * name still finds a file, so it can be done again (a copy recovered after a crash). Gives the
 * files changed. Hidden files, build/ and the person's own files are left as they are.
 */
export async function rewriteRenamedRefs(folder: SiFolder, moves: readonly RenamedMove[]): Promise<string[]> {
  if (!moves.length) return [];
  const live = new Map<string, string>();
  const back = new Map<string, string>();
  // (a folder first: a file in a folder that is gone is gone too, without asking the disk for each)
  const gone = new Set<string>();
  for (const [from, to] of [...moves].sort((a, b) => a[0].length - b[0].length)) {
    back.set(to, from);
    let parentGone = false;
    for (let p = dirOf(from); p && !parentGone; p = dirOf(p)) parentGone = gone.has(p);
    if (parentGone || !(await folder.exists(from).catch(() => false))) { gone.add(from); live.set(from, to); }
  }
  if (!live.size) return [];
  const all = movesOf(live);
  // (whether a file is there by a name, in any letter case)
  const names = new Map<string, Promise<Set<string>>>();
  const isThere = async (p: string): Promise<boolean> => {
    if (await folder.exists(p).catch(() => false)) return true;
    const dir = dirOf(p);
    let inDir = names.get(dir);
    if (!inDir) names.set(dir, (inDir = folder.entries(dir).then((es) => new Set(es.map((e) => e.name.toLowerCase())), () => new Set<string>())));
    return (await inDir).has(p.slice(dir ? dir.length + 1 : 0).toLowerCase());
  };
  const changed: string[] = [];
  const paths = await folder.list('', ['json', 'txt']);
  const owners = await ownersOf(folder, paths);
  for (const path of paths) {
    if (!ownFile(path, owners)) continue;
    const text = await folder.readText(path);
    if (text === null) continue;
    // (first the paths it would ask about, then whether each is still there, then the change)
    const asked = new Set<string>();
    if (rewriteRefs(path, text, owners, all, back, (p) => { asked.add(p); return false; }) === null) continue;
    const there = new Set<string>();
    for (const p of asked) if (await isThere(p)) there.add(p);
    const next = rewriteRefs(path, text, owners, all, back, (p) => there.has(p));
    if (next !== null) { await folder.writeText(path, next); changed.push(path); }
  }
  return changed;
}

/** The folders a project has at its top. */
const OWN_FOLDERS = new Set([SECTIONS_DIR, TRASH_DIR, 'front', 'manuscript', 'snapshots', 'build']);

/**
 * Where the notes of renamed files kept with a recovered copy start (renamedMoves' `root`): the
 * copy holds the project's folder by itself, whose name in the file it came from isn't kept. ""
 * when a renamed file is found there as the notes say; else the one folder every note starts in,
 * unless that is only one of the project's own (sections/…, whose renamed files are gone).
 */
export async function recoveredRenamedRoot(folder: SiFolder, notes: readonly string[]): Promise<string> {
  const now = notes.map((n) => splitRename(n)?.[1] ?? '').filter((n) => n.includes('/'));
  const root = now[0]?.split('/')[0] ?? '';
  if (!root || !now.every((n) => n.toLowerCase().startsWith(root.toLowerCase() + '/'))) return '';
  for (const n of now) if (await folder.exists(n).catch(() => false)) return '';
  if (!OWN_FOLDERS.has(root.toLowerCase())) return root;
  for (const n of now) if (await folder.exists(n.slice(root.length + 1)).catch(() => false)) return root;
  return '';
}
