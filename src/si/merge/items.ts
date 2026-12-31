// An SI project taken apart into the pieces that two people's changes are merged by, and put
// together again: one piece is a field of a compound, an NMR report, a paragraph file, a
// structure, a row order… (which pieces merge and which conflict: engine.ts).
//
// A piece's key names what it belongs to by its internal ID, not by its folder, so a compound
// renamed, moved to another section or sent to the Trash is still the same compound:
//
//   "c-1a2b3c4d@at"                               where its folder is ("<its section>:<path there>")
//   "c-1a2b3c4d:compound.json#/values/yield"      one field
//   "c-1a2b3c4d:compound.json#/values/nmr@order"  the order of a list whose entries have IDs
//   "c-1a2b3c4d:compound.json#/values/nmr/r-…"    one of its entries
//   "c-1a2b3c4d:compound.json#@obj"               that the object is there (it may be empty)
//   "c-1a2b3c4d:structure.*"                      the files of one structure or picture, together
//   ":front/cover_text.txt"                       a file of the project itself
//
// Values are text, so two pieces are the same when their values are, and the history can keep
// them as they are. Bytes (pictures, structures, spectra) are kept apart, by their SHA-256.
//
// Files whose pieces did not change are never written again, so whatever is in them that this
// file does not know stays exactly as it was.

import { copyFloats, dumpPyJson, parsePyJson } from '../pyjson';
import { sha } from '../../sha';
import { isAppFile } from '../folder';
import { IDS_KEY } from '../ids';
import { PRIVATE_DIR, TRASH_DIR } from '../project';

export type Files = Map<string, Uint8Array>;
export type Kind =
  | 'at' // where a folder is
  | 'json' // a value merged whole
  | 'quiet' // a value that is never worth asking about (a version number)
  | 'obj' // an object is there
  | 'order' // the order of things with IDs
  | 'lines' // a list merged entry by entry (an ID table)
  | 'rows' // a table's rows, merged cell by cell
  | 'tree' // the sections and sub-sections
  | 'thread' // a flag's replies
  | 'text' // text merged paragraph by paragraph
  | 'blob'; // bytes
export interface Item { kind: Kind; value: string }
export type Items = Map<string, Item>;
/** Bytes by their SHA-256 (hex). */
export type Blobs = Map<string, Uint8Array>;
/** A blob item's value: its files' names, hashes and sizes. */
export type BlobValue = [name: string, hash: string, size: number][];

/** The history's own file and folder (history.ts): not part of what is merged. */
export const HISTORY_FILE = 'chemweave-history.json';
export const HISTORY_DIR = 'chemweave-history';

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const nameOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1);

const DOTS = new Map(Object.entries({ '': '~4', '.': '~5', '..': '~6' }));
/** A name as one part of a key: no "/", "@" or "#", and never empty, "." or "..". */
export const enc = (s: string): string => DOTS.get(s) ?? s.replace(/~/g, '~0').replace(/\//g, '~1').replace(/@/g, '~2').replace(/#/g, '~3');
export const dec = (s: string): string => (s === '~4' ? '' : s === '~5' ? '.' : s === '~6' ? '..' : s.replace(/~3/g, '#').replace(/~2/g, '@').replace(/~1/g, '/').replace(/~0/g, '~'));
export const encPath = (p: string): string => p.split('/').map(enc).join('/');
export const decPath = (p: string): string => p.split('/').map(dec).join('/');

/** Hashes already worked out (bytes are replaced, never changed in place, so a file is hashed once while it is held). */
const hashes = new WeakMap<Uint8Array, string>();
export function hashOf(b: Uint8Array): string {
  let h = hashes.get(b);
  if (h === undefined) hashes.set(b, (h = [...sha('SHA-256', b)].map((x) => x.toString(16).padStart(2, '0')).join('')));
  return h;
}

/** A blob item of some files, their bytes put in `blobs`. */
export function setBlob(files: readonly (readonly [name: string, bytes: Uint8Array])[], blobs: Blobs): Item {
  const value: BlobValue = files.map(([name, bytes]) => {
    const h = hashOf(bytes);
    if (!blobs.has(h)) blobs.set(h, bytes);
    return [name, h, bytes.length] as [string, string, number];
  }).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { kind: 'blob', value: JSON.stringify(value) };
}

/** The ID a key belongs to ('' for the project's own files). */
export const ownerOf = (key: string): string => (key.endsWith('@at') && !key.includes(':') ? key.slice(0, -3) : key.slice(0, key.indexOf(':')));
export const atKey = (id: string): string => `${id}@at`;
/** A key of one value in a JSON file: jsonKey('c-…', 'compound.json', 'values', 'yield'). */
export const jsonKey = (id: string, file: string, ...path: string[]): string => `${id}:${encPath(file)}#${path.map((p) => '/' + enc(p)).join('')}`;
/** The file part of a key ('' for a folder's place), as `<owner>:<file>`. */
export const fileKeyOf = (key: string): string => {
  const hash = key.indexOf('#');
  return hash >= 0 ? key.slice(0, hash) : key.includes(':') ? key : '';
};
/** The names down a JSON file to a key's value. */
export const pathOf = (key: string): string[] => {
  const hash = key.indexOf('#');
  return hash < 0 ? [] : key.slice(hash + 1).replace(/@(order|obj)$/, '').split('/').slice(1).map(dec);
};
const ENTITY = /^([sck]-[0-9A-Za-z]+)(?:_|$)/;

/** Files that are not part of the project's content: hidden ones, the program's own temporary ones, what was built from it, and the history itself (whatever its capitals: on Windows and macOS those are one file), and what Windows would read as a drive. */
const skipped = (p: string): boolean => {
  if (p.split('/').some((x) => x.startsWith('.') || isAppFile(x)) || /^[a-z]:/i.test(p)) return true;
  const low = p.toLowerCase();
  return low.startsWith('build/') || low === HISTORY_FILE || low.startsWith(HISTORY_DIR + '/');
};
/** Where a compound's, section's or scheme's folder stands in the project: another folder can have a name like theirs, and what is left of one in the Trash is shown there. */
const ENTITY_PLACE = /^sections\/[^/]+(?:\/compounds\/[^/]+)?$/;
const inTrash = (p: string): boolean => p.startsWith(TRASH_DIR + '/');

/** The folders that belong to an ID: one each (a second folder with the same ID stays plain files), the one outside the Trash first (none in a private folder, where people keep files of their own). */
function ownedFolders(paths: readonly string[]): Map<string, string> {
  const found = new Map<string, string>();
  for (const p of paths) {
    const parts = p.split('/');
    for (let i = 0; i < parts.length - 1 && parts[i] !== PRIVATE_DIR; i++) {
      const id = ENTITY.exec(parts[i])?.[1];
      if (!id) continue;
      const folder = parts.slice(0, i + 1).join('/'), was = found.get(id);
      if (was === undefined || (inTrash(was) && !inTrash(folder)) || (inTrash(was) === inTrash(folder) && folder < was)) found.set(id, folder);
    }
  }
  return new Map([...found].map(([id, folder]) => [folder, id]));
}

/** Every folder that has one of these files somewhere in it. */
export function foldersWith(paths: Iterable<string>): Set<string> {
  const all = new Set<string>();
  // bounded: a folder and those above it once each
  for (const p of paths) for (let i = p.lastIndexOf('/'); i > 0 && !all.has(p.slice(0, i)); i = p.lastIndexOf('/', i - 1)) all.add(p.slice(0, i));
  return all;
}
/**
 * Where files that are not the project's content (hidden ones) belong in a project that has the files `now`:
 * `to` follows a folder with an ID that was renamed, moved or put in the Trash; `isGone` when a folder that
 * had content as the file came (`had`, of foldersWith) has none any more, so was deleted. `isOrphan`: the
 * folder of a compound, section or scheme that is nowhere in the project (one always has a file of its own).
 */
export function besideContent(now: readonly string[], had: ReadonlySet<string>): (p: string) => { to: string; isGone: boolean; isOrphan: boolean } {
  const there = foldersWith(now), owned = new Map([...ownedFolders(now)].map(([folder, id]) => [id, folder]));
  return (p) => {
    const parts = p.split('/'), end = parts.findIndex((x) => x.startsWith('.')), dirs = parts.slice(0, end < 0 ? -1 : end), own = dirs.indexOf(PRIVATE_DIR);
    let to = p, isGone = false, isOrphan = false;
    for (let i = 0, at = ''; i < dirs.length; i++) {
      at = i ? `${at}/${dirs[i]}` : dirs[i];
      const was = parts.slice(0, i + 1).join('/'), id = own >= 0 && i >= own ? undefined : ENTITY.exec(dirs[i])?.[1], folder = id && !there.has(at) ? owned.get(id) : undefined;
      // (a folder with an ID inside one that is empty now is where it was moved: a section's compounds folder goes with its last compound)
      if (folder) { at = folder; to = `${at}/${parts.slice(i + 1).join('/')}`; isGone = isOrphan = false; }
      // (a folder with a name like theirs in another place is one of the person's own, whoever saved it, and says nothing of its files)
      else if (id && !there.has(at) && ENTITY_PLACE.test(at)) isGone = isOrphan = true;
      if (had.has(was) && !there.has(at)) isGone = true;
    }
    return { to, isGone, isOrphan };
  };
}

/** Whether a path is one a project's piece can have: inside the project, and nothing that is left out of it. */
export const isContent = (p: string): boolean => !!p && !p.split(/[\\/]/).some((x) => !x || x === '.' || x === '..') && !skipped(p.replace(/\\/g, '/'));
/** Whether a piece read from a history is one that itemsOf could have made (an entry is another person's, and names files that are written). */
export function isPiece(key: string, kind: Kind, values: readonly (string | null)[]): boolean {
  const id = ownerOf(key);
  if (id && !/^[sck]-[0-9A-Za-z]+$/.test(id)) return false;
  if (kind === 'at' || key === atKey(id)) return !!id && kind === 'at' && key === atKey(id) && values.every((v) => {
    if (v === null) return true;
    const i = v.indexOf(':'), up = v.slice(0, i), rel = v.slice(i + 1);
    return i >= 0 && up !== id && (!up || /^[sck]-[0-9A-Za-z]+$/.test(up)) && isContent(rel) && ENTITY.exec(nameOf(rel))?.[1] === id;
  });
  // (a JSON file's pieces, and only those, are after a "#")
  if (key.includes('#') === (kind === 'text' || kind === 'blob')) return false;
  const file = fileKeyOf(key).slice(id.length + 1);
  if (!key.includes(':') || !isContent(decPath(file))) return false;
  return kind !== 'blob' || values.every((v) => v === null || (JSON.parse(v) as BlobValue).every(([name]) => !name.includes('/') && isContent(name) && isNamed(name, nameOf(decPath(file)))));
}

/** Whether a file goes by this key: its own name, or for the files of one structure or picture ("structure.*") that without its ending. */
const isNamed = (name: string, by: string): boolean => name === by || (by.endsWith('.*') && name.slice(0, name.lastIndexOf('.') + 1) === by.slice(0, -1));

/** The nearest owned folder a path is in: its ID and the rest of the path. */
function placeOf(path: string, folders: Map<string, string>): { id: string; rel: string } {
  for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) {
    const id = folders.get(path.slice(0, i));
    if (id) return { id, rel: path.slice(i + 1) };
  }
  return { id: '', rel: path };
}

/** Text that comes back the same bytes (null: not UTF-8). */
function utf8(b: Uint8Array): string | null {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; }
}

/** Objects taken apart further than their file's top level. */
const DEEP: Record<string, readonly string[]> = {
  'project.json': ['warnings_off', 'dismissed_warnings'],
  'compound.json': ['values', 'flags', 'dismissed'],
  'section.json': ['figures'],
  'front.json': ['figures'],
  'chemweave-flags.json': ['threads', 'notes'],
};
/** Whether an entry of a list can go by this ID (one that is no name is only text). */
export const isListId = (x: string): boolean => /^[^/\\\u0000-\u001f]+$/.test(x) && x !== '.' && x !== '..';
const LIST_IDS = ['id', 'file', 'key'] as const;
const listId = (v: readonly unknown[]): (typeof LIST_IDS)[number] | null => {
  if (!v.length || !v.every(isObj)) return null;
  return LIST_IDS.find((k) => {
    const ids = v.map((x) => (x as Json)[k]);
    return ids.every((x) => typeof x === 'string' && isListId(x)) && new Set(ids).size === ids.length;
  }) ?? null;
};
const isOrder = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string') && new Set(v).size === v.length;

function kindOf(file: string, path: readonly string[], v: unknown): Kind {
  const name = nameOf(file), at = path.join('/');
  if (path.length === 1 && (at === 'format_version' || at === 'saved_by_version' || at === 'version')) return 'quiet';
  if (name === 'section.json' && at === 'compound_order' && isOrder(v)) return 'order';
  if (name === 'scheme.json' && at === 'children' && isOrder(v)) return 'order';
  if (name === 'section.json' && at === 'id_table' && Array.isArray(v)) return 'lines';
  if (name === 'project.json' && at === 'section_tree' && Array.isArray(v)) return 'tree';
  if (/^t-[^/]*\.json$/.test(name) && at === 'rows' && Array.isArray(v) && v.every(Array.isArray)) return 'rows';
  if (/^t-[^/]*\.json$/.test(name) && at === 'footnotes' && Array.isArray(v)) return 'lines';
  if (name === 'chemweave-flags.json' && path.length === 2 && path[0] === 'threads') return 'thread';
  return 'json';
}

/** One value as text: wrapped with its own name, as some numbers are written by their name (pyjson.ts). */
export function jsonText(holder: object, key: string, v: unknown): string {
  const one: Json = {};
  define(one, key, v);
  copyFloats(holder, one);
  return dumpPyJson(one);
}
/** Give an object a field, whatever it is called ("__proto__" too). */
export const define = (o: object, k: string, v: unknown): void => { Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); };
/** The value kept in an item's text (jsonText), and what held it. */
export function jsonValue(text: string): { holder: Json; key: string; v: unknown } {
  const holder = parsePyJson(text) as Json;
  const key = Object.keys(holder)[0] ?? '';
  return { holder, key, v: holder[key] };
}


/** A table's rows as text, with its columns: they are one thing, as every row has a cell for each. */
export function rowsText(o: Json, holder: object): string {
  const one: Json = { rows: o.rows };
  if ('columns' in o) one.columns = o.columns;
  if (IDS_KEY in o) one[IDS_KEY] = o[IDS_KEY];
  copyFloats(holder, one);
  return dumpPyJson(one);
}

function splitJson(out: Items, base: string, file: string, root: unknown): void {
  const list = (prefix: string, v: unknown[], id: string): void => {
    out.set(`${prefix}@order`, { kind: 'order', value: JSON.stringify(v.map((x) => (x as Json)[id])) });
    v.forEach((x) => { const k = (x as Json)[id] as string; out.set(`${prefix}/${enc(k)}`, { kind: 'json', value: jsonText({}, '', x) }); });
  };
  const object = (prefix: string, path: string[], o: Json): void => {
    out.set(`${prefix}@obj`, { kind: 'obj', value: '{}' });
    const grid = !path.length && 'rows' in o && kindOf(file, ['rows'], o.rows) === 'rows';
    for (const k of Object.keys(o)) {
      if (grid && (k === 'columns' || k === IDS_KEY)) continue;
      const v = o[k], key = `${prefix}/${enc(k)}`, p = [...path, k];
      const id = Array.isArray(v) ? listId(v) : null;
      if (id && kindOf(file, p, v) === 'json') list(key, v as unknown[], id);
      else if (!path.length && isObj(v) && (DEEP[nameOf(file)] ?? []).includes(k)) object(key, p, v);
      else {
        const kind = kindOf(file, p, v);
        out.set(key, { kind, value: kind === 'order' ? JSON.stringify(v) : kind === 'rows' ? rowsText(o, o) : jsonText(o, k, v) });
      }
    }
  };
  if (isObj(root)) { object(`${base}#`, [], root); return; }
  const id = Array.isArray(root) ? listId(root) : null;
  if (id) list(`${base}#`, root as unknown[], id);
  else out.set(`${base}#`, { kind: 'json', value: jsonText({}, '', root) });
}

/** The pieces of a project's files, and the bytes some of them name. */
export function itemsOf(files: Files): { items: Items; blobs: Blobs } {
  const items: Items = new Map(), blobs: Blobs = new Map();
  const paths = [...files.keys()].filter((p) => !skipped(p));
  const folders = ownedFolders(paths);
  for (const [folder, id] of folders) {
    const { id: parent, rel } = placeOf(folder, folders);
    items.set(atKey(id), { kind: 'at', value: `${parent}:${rel}` });
  }
  const groups = new Map<string, [string, Uint8Array][]>();
  for (const p of paths) {
    const bytes = files.get(p)!;
    const { id, rel } = placeOf(p, folders);
    const name = nameOf(rel), ext = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '';
    const base = `${id}:${encPath(rel)}`;
    // (a file in the Trash that is not in a compound's or section's folder is only kept)
    const loose = !id && inTrash(p);
    const text = ext === 'txt' || ext === 'md' || ext === 'json' ? utf8(bytes) : null;
    if (text !== null && (ext !== 'json' || loose)) { items.set(base, { kind: 'text', value: text }); continue; }
    if (text !== null) {
      let root: unknown;
      try { root = parsePyJson(text); } catch { root = undefined; }
      if (root !== undefined) { splitJson(items, base, rel, root); continue; }
    }
    // (a structure's molfile, drawing and picture, or a figure and the drawing it was made from, are one thing)
    const dir = rel.slice(0, rel.length - name.length), dot = name.lastIndexOf('.');
    const together = dot > 0 && !loose && ((!dir && name.startsWith('structure.')) || dir === 'images/' || dir === 'editor/');
    const key = together ? `${id}:${encPath(dir + name.slice(0, dot))}.*` : base;
    groups.set(key, [...(groups.get(key) ?? []), [name, bytes]]);
  }
  for (const [key, list] of groups) items.set(key, setBlob(list, blobs));
  return { items, blobs };
}

/** The folder an ID is in, or null when nothing says. */
export function folderOf(items: Items, id: string): string | null {
  const parts: string[] = [], seen = new Set<string>();
  while (id) {
    const at = items.get(atKey(id))?.value;
    if (at === undefined || seen.has(id)) return null;
    seen.add(id);
    const i = at.indexOf(':');
    parts.unshift(at.slice(i + 1));
    id = at.slice(0, i);
  }
  return parts.join('/');
}

/** The list or object at a place in a JSON file, from its pieces. `whole`: gets the objects that are one piece's. */
function joinJson(base: string, items: readonly [string, Item][], whole: WeakSet<object>): unknown {
  // (the pieces under each place, in the order they are held)
  const byKey = new Map(items);
  const under = new Map<string, string[]>();
  for (const [key] of items) {
    const plain = key.replace(/@(order|obj)$/, '');
    // (a piece whose object or list is not there any more: the object is made for it)
    for (let k = plain; k.length > base.length + 1;) {
      const up = k.slice(0, k.lastIndexOf('/'));
      const list = under.get(up) ?? under.set(up, []).get(up)!;
      if (list.includes(k)) break;
      list.push(k);
      k = up;
    }
  }
  const at = (prefix: string): { v: unknown; holder?: Json; key?: string } => {
    const order = byKey.get(`${prefix}@order`), kids = under.get(prefix) ?? [];
    if (order) {
      const ids = JSON.parse(order.value) as string[];
      const keys = new Set(ids.map((x) => `${prefix}/${enc(x)}`));
      return { v: [...[...keys].filter((k) => byKey.has(k)), ...kids.filter((k) => !keys.has(k))].map((k) => at(k).v) };
    }
    const own = byKey.get(prefix);
    if (own && !byKey.has(`${prefix}@obj`)) {
      if (own.kind === 'order') return { v: JSON.parse(own.value) };
      const got = jsonValue(own.value);
      if (got.v && typeof got.v === 'object') whole.add(got.v);
      return got;
    }
    const o: Json = {};
    for (const k of kids) {
      const got = at(k), name = dec(k.slice(prefix.length + 1));
      if (byKey.get(k)?.kind === 'rows' && got.holder && 'columns' in got.holder) { define(o, 'columns', got.holder.columns); copyFloats(got.holder, o); }
      if (byKey.get(k)?.kind === 'rows' && got.holder && IDS_KEY in got.holder) define(o, IDS_KEY, got.holder[IDS_KEY]);
      define(o, name, got.v);
      if (got.holder && got.key === name) copyFloats(got.holder, o);
    }
    return { v: o };
  };
  return at(`${base}#`).v;
}

/** An object's keys in the order the file had them, new ones after (what is in a piece is in the piece's own order). */
function inOrder(v: unknown, was: unknown, whole: WeakSet<object>): unknown {
  if (!isObj(v) || !isObj(was) || whole.has(v)) return v;
  const out: Json = {};
  const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
  for (const k of [...Object.keys(was).filter((x) => own(v, x)), ...Object.keys(v).filter((x) => !own(was, x))]) define(out, k, inOrder(v[k], own(was, k) ? was[k] : undefined, whole));
  copyFloats(v, out);
  return out;
}

/** Files Chemweave writes with one space to each level. */
const ONE_SPACE = new Set(['chemweave-preview-format.json', 'chemweave-styles.json']);

function jsonBytes(name: string, key: string, items: readonly [string, Item][], before: Uint8Array | undefined): Uint8Array {
  const text = before ? utf8(before) : null;
  let was: unknown;
  try { was = text === null ? undefined : parsePyJson(text); } catch { was = undefined; }
  const whole = new WeakSet<object>(), value = inOrder(joinJson(key, items, whole), was, whole);
  return new TextEncoder().encode(ONE_SPACE.has(name) ? JSON.stringify(value, null, 1) + '\n' : dumpPyJson(value));
}

/**
 * A project's files from its pieces. Files whose pieces are as in `before` are the same bytes,
 * and files that are not part of its content (hidden ones, build/) stay. `missing`: files whose
 * bytes are not in `blobs` (a large picture the history left out); the one that is there stays.
 */
export function filesOf(items: Items, blobs: Blobs, before: Files): { files: Files; missing: string[] } {
  const was = itemsOf(before);
  const files: Files = new Map(), missing: string[] = [];
  for (const [p, b] of before) if (skipped(p)) files.set(p, b);
  const group = (all: Items): Map<string, [string, Item][]> => {
    const out = new Map<string, [string, Item][]>();
    for (const [k, it] of all) {
      const f = fileKeyOf(k);
      if (!f) continue;
      const list = out.get(f);
      if (list) list.push([k, it]); else out.set(f, [[k, it]]);
    }
    return out;
  };
  const old = group(was.items);
  const pathIn = (all: Items, key: string): string => {
    const id = ownerOf(key), rel = decPath(key.slice(id.length + 1));
    if (!id) return rel;
    return `${folderOf(all, id) ?? `recovered/${id}`}/${rel}`;
  };
  for (const [key, list] of group(items)) {
    const path = pathIn(items, key), oldList = old.get(key), oldPath = oldList ? pathIn(was.items, key) : '';
    const prev = new Map(oldList ?? []);
    const same = prev.size === list.length && list.every(([k, it]) => prev.get(k)?.value === it.value);
    const first = list[0][1];
    if (first.kind === 'blob') {
      const dir = path.slice(0, path.lastIndexOf('/') + 1), oldDir = oldPath.slice(0, oldPath.lastIndexOf('/') + 1);
      for (const [name, h] of JSON.parse(first.value) as BlobValue) {
        const bytes = (same ? before.get(oldDir + name) : undefined) ?? blobs.get(h) ?? was.blobs.get(h);
        if (bytes) { files.set(dir + name, bytes); continue; }
        missing.push(dir + name);
        const there = oldPath ? before.get(oldDir + name) : undefined;
        if (there) files.set(dir + name, there);
      }
    } else if (same && before.has(oldPath)) files.set(path, before.get(oldPath)!);
    else if (!key.includes('#') && first.kind === 'text' && list.length === 1) files.set(path, new TextEncoder().encode(first.value));
    else files.set(path, jsonBytes(nameOf(path), key, list, before.get(oldPath)));
  }
  return { files, missing };
}
