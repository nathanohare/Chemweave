// The registers of an SI project: the smallest things two people can change apart, each of which
// has one value at a time for one person. A piece (items.ts) is made of one or more of them:
//
//   "c-1@in"      the folder it is in, and the list it is in: "s-1:compounds|k-2" ("-": in none)
//   "c-1@name"    its folder's own name
//   "c-1@pos"     its place in that list: "<list>|<node>" (order.ts)
//   "s-1@node"    what the section tree says of a section besides its ID
//   "<file>@file" that the file is there: "text", "json", or its bytes' names and hashes
//   "<file>@p/x"  one paragraph
//   "<json>"      a value ("{…}", wrapped as in items.ts), or what kind of holder is there: "@obj",
//                 "@list" (entries with IDs), "@order", "@tree", "@lines", "@rows", "@thread"
//   "<json>@l/x"  an entry of a list without IDs; "@r/x", "@c/x", "@x/row/column" a table's rows,
//                 columns and cells; "@y/x" a reply of a thread
//   "…@pos"       the place of an entry, paragraph, row, column or reply
//
// Paragraphs, rows, columns and entries without an ID get one when they are first saved, and
// keep it: which one is which is never worked out again from what they say.

import { atKey, dec, enc, fileKeyOf, hashOf, isContent, isListId, isPiece, jsonValue, ownerOf, pathOf, type Items, type Kind } from './items';
import { compoundAnchor, parseAnchor } from '../flag-threads';
import { IDS_KEY } from '../ids';
import { isFloat, markFloat, dumpPyJson, parsePyJson } from '../pyjson';

export const TREE = ':project.json#/section_tree';
export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const hashText = (t: string): string => hashOf(new TextEncoder().encode(t)).slice(0, 20);

/** What a register is of. `item`: the piece it belongs to; `part`: which paragraph, row…; `col`: a cell's column. */
export interface Reg {
  type: 'in' | 'name' | 'pos' | 'node' | 'file' | 'para' | 'value' | 'line' | 'row' | 'col' | 'cell' | 'reply' | 'resolved' | 'rest' | 'cols';
  owner: string;
  /** The file it is in ('' for a folder's own). */
  file: string;
  item: string;
  part?: string;
  col?: string;
  /** pos: what it is the place of. */
  of?: string;
}
const PARTS = { p: 'para', l: 'line', r: 'row', c: 'col', x: 'cell', y: 'reply' } as const;
const parsed = new Map<string, Reg | null>();
/** A register's name read (null: not one). */
export function regOf(key: string): Reg | null {
  let r = parsed.get(key);
  if (r === undefined) { if (parsed.size > 200_000) parsed.clear(); parsed.set(key, (r = read(key))); }
  return r;
}
const ID = /^[sck]-[0-9A-Za-z]+$/, PART = /^[0-9A-Za-z]+$/;
function read(key: string): Reg | null {
  if (key.endsWith('@pos')) {
    const of = key.slice(0, -4), r = read(of);
    if (ID.test(of)) return { type: 'pos', owner: of, file: '', item: atKey(of), of };
    if (!r || r.type === 'cell' || !(r.part ?? (r.type === 'value' && of.includes('/', of.indexOf('#')) && isListId(pathOf(of).at(-1)!)))) return null;
    return { ...r, type: 'pos', of };
  }
  const at = key.indexOf('@'), base = at < 0 ? key : key.slice(0, at), tail = at < 0 ? '' : key.slice(at + 1);
  if (!base.includes(':')) {
    if (!ID.test(base) || !(tail === 'in' || tail === 'name' || (tail === 'node' && base.startsWith('s-')))) return null;
    return { type: tail, owner: base, file: '', item: atKey(base) };
  }
  const hash = base.indexOf('#'), file = fileKeyOf(base), owner = ownerOf(key);
  if (!isPiece(file, 'text', [])) return null;
  if (hash < 0) {
    if (tail === 'file') return { type: 'file', owner, file, item: file };
    const part = /^p\/([0-9A-Za-z]+)$/.exec(tail)?.[1];
    return part ? { type: 'para', owner, file, item: file, part } : null;
  }
  const path = base.slice(hash + 1);
  if (path && !path.startsWith('/')) return null;
  if (path && path.slice(1).split('/').some((x) => !x || x === '.' || x === '..')) return null;
  const r = { owner, file, item: base };
  if (at < 0) return { type: 'value', ...r };
  if (tail === 'resolved' || tail === 'rest' || tail === 'cols') return { type: tail, ...r };
  const [t, part, col, more] = tail.split('/');
  const type = Object.prototype.hasOwnProperty.call(PARTS, t) ? PARTS[t as keyof typeof PARTS] : undefined;
  if (type === 'line' && isByRow(base) && !/^(0|[1-9]\d{0,4})$/.test(part ?? '')) return null;
  if (!type || type === 'para' || !part || !PART.test(part) || more !== undefined || (type === 'cell' ? !col || !PART.test(col) : col !== undefined)) return null;
  return { type, ...r, part, ...(col ? { col } : {}) };
}

/** A JSON value without a name of its own, as text (a number keeps being written as it was). */
/** An empty cell of a table, and one that is covered by another. */
export const BLANK = '[\n  {\n    "text": ""\n  }\n]\n', NONE = '[\n  null\n]\n';
export function oneText(list: readonly unknown[], i: number): string {
  const one = [list[i]];
  if (isFloat(list, i)) markFloat(one, 0);
  return dumpPyJson(one);
}
/** A list from its entries' texts. */
export function listFrom(texts: readonly string[]): unknown[] {
  const out: unknown[] = [];
  for (const t of texts) { const x = parsePyJson(t) as unknown[]; if (isFloat(x, 0)) markFloat(out, out.length); out.push(x[0]); }
  return out;
}

export const HOLDERS = ['@obj', '@list', '@order', '@tree', '@lines', '@rows', '@thread'];
/** Holders whose parts go with them (the others' are taken out one by one). */
export const WHOLE = new Set(['@lines', '@rows', '@thread']);
/** A list whose entries go by their row, as the ID table's do: each is the ID of the compound in that place. */
export const isByRow = (item: string): boolean => item.endsWith(':section.json#/id_table');
/** Where the flag that a thread is about is kept (chemweave-flags.json holds the thread). */
export function flagOf(thread: string): string {
  const a = pathOf(thread)[1], at = parseAnchor(a);
  return at?.kind === 'compound' ? `${at.id}:compound.json#/flags/${enc(at.field)}` : `:chemweave-flags.json#/notes/${enc(a)}`;
}

/** The thread of the field that a comment of its own is on (null: it is that one, or on no field). */
export function mainThread(thread: string): string | null { const at = parseAnchor(pathOf(thread)[1]); return at?.kind === 'note' ? THREADS + enc(compoundAnchor(at.id, at.field)) : null; }
/** The thread a comment has once someone answers it (null: not a comment). */
export function threadOn(flag: string): string | null {
  const field = /^([^:]+):compound\.json#\/flags\/([^/@]+)$/.exec(flag), own = /^:chemweave-flags\.json#\/notes\/([^/@]+)$/.exec(flag);
  return field || own ? `${THREADS}${own ? own[1] : enc(compoundAnchor(field![1], dec(field![2])))}` : null;
}
export const THREADS = ':chemweave-flags.json#/threads/';
/** The folder that a comment, or anything in its thread, is on (null: none of those). */
export function commentedOn(key: string): string | null {
  if (!/^:chemweave-flags\.json#\/(threads|notes)\//.test(key)) return null;
  return parseAnchor(pathOf(regOf(key)?.item ?? key)[1])?.id ?? null;
}

/** Where a folder is: the folder's own parent ("" for the project), the path in it, and the list it is in. */
export interface Place { up: string; dir: string; list: string }
export function placeOf(v: string): Place {
  const bar = v.lastIndexOf('|'), i = v.indexOf(':');
  return { up: v.slice(0, i), dir: v.slice(i + 1, bar), list: v.slice(bar + 1) };
}
export const inTrash = (p: Place): boolean => !p.up && (p.dir === 'trash' || p.dir.startsWith('trash/'));
/** The list of compounds or scheme pages of a section or scheme, and the section tree under a section. */
export const listKey = (owner: string): string => (owner.startsWith('k-') ? `${owner}:scheme.json#/children` : `${owner}:section.json#/compound_order`);
export const LISTS = /#\/(compound_order|children)$/;

const isText = (v: unknown): v is string => typeof v === 'string';
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
/** Whether a piece holds one thing: a table's rows have its columns with them, and what both are called. */
export const isPlain = (holder: object, isTable: boolean): boolean => Object.keys(holder).length === (isTable ? ['rows', 'columns', IDS_KEY].filter((k) => k in holder).length : 1);
/** Whether a register can have this value (one read from a history that may be damaged, or made to harm). */
export function isValue(r: Reg, v: string | null): boolean {
  if (v === null) return true;
  try {
    switch (r.type) {
      case 'in': {
        if (!/^[^|]*\|[^|]*$/.test(v) || !v.includes(':')) return false;
        const p = placeOf(v);
        return (!p.up || (ID.test(p.up) && p.up !== r.owner)) && (p.list === '-' || (r.owner.startsWith('s-') ? !p.list || ID.test(p.list) : ID.test(p.list))) && (!p.dir || isContent(p.dir));
      }
      case 'name': return !v.includes('/') && isContent(v) && (v === r.owner || v.startsWith(`${r.owner}_`));
      case 'pos': return /^([^|]*\|)?[sn][0-9a-z]+$/.test(v) && v.includes('|') === !r.file;
      case 'node': return isObj(parsePyJson(v));
      case 'file': {
        if (v === 'text' || v === 'json') return true;
        const x: unknown = JSON.parse(v);
        return Array.isArray(x) && x.every((f) => Array.isArray(f) && isText(f[0]) && isText(f[1]) && isCount(f[2])) && isPiece(r.file, 'blob', [v]);
      }
      case 'para': return true;
      case 'row': return v === '1';
      case 'col': case 'cell': case 'line': case 'reply': {
        if (v === '-') return r.type === 'col' || r.type === 'cell'; // (none there)
        const x: unknown = parsePyJson(v); return Array.isArray(x) && x.length === 1 && (r.type !== 'reply' || isObj(x[0]));
      }
      case 'resolved': case 'rest': return isObj(parsePyJson(v));
      case 'cols': case 'value': {
        if (r.type === 'cols' && v === '@list') return true;
        if (r.type === 'value' && HOLDERS.includes(v)) return v === '@tree' ? r.item === TREE : v !== '@order' || LISTS.test(r.item);
        if (/^=./.test(v)) return r.file === ':references.json';
        const h = jsonValue(v).holder;
        return isObj(h) && isPlain(h, r.item.endsWith('#/rows'));
      }
    }
  } catch { return false; }
}

/** The kind of piece a JSON value that is kept whole is. */
export function kindAt(item: string): Kind {
  const path = pathOf(item);
  if (path.length === 1 && /^(format_version|saved_by_version|version)$/.test(path[0])) return 'quiet';
  return path.length === 2 && path[0] === 'threads' && item.startsWith(':chemweave-flags.json#') ? 'thread' : 'json';
}
/** The lists compounds, scheme pages and sections are in, as a project's pieces have them: the first that names each. */
export function listsIn(items: Items): { list: Map<string, string>; orders: Map<string, string[]>; nodes: Map<string, string> } {
  const list = new Map<string, string>(), orders = new Map<string, string[]>(), nodes = new Map<string, string>();
  const add = (space: string, id: string): boolean => {
    if (list.has(id) || !items.has(atKey(id))) return false;
    list.set(id, space);
    const o = orders.get(space); if (o) o.push(id); else orders.set(space, [id]);
    return true;
  };
  for (const [key, it] of items) if (it.kind === 'order' && LISTS.test(key) && ID.test(ownerOf(key)) && listKey(ownerOf(key)) === key) for (const id of JSON.parse(it.value) as string[]) if (/^[ck]-/.test(id)) add(ownerOf(key), id);
  const walk = (l: unknown, up: string): void => {
    for (const x of Array.isArray(l) ? l : []) {
      const node = isText(x) ? { id: x } : isObj(x) && isText(x.id) ? x : null;
      if (!node || !(node.id as string).startsWith('s-') || !add(up, node.id as string)) continue;
      const { id, children, ...own } = node as Record<string, unknown> & { id: string };
      if (Object.keys(own).length) nodes.set(id, dumpPyJson(own));
      walk(children, id);
    }
  };
  const tree = items.get(TREE);
  if (tree?.kind === 'tree') walk(jsonValue(tree.value).v, '');
  return { list, orders, nodes };
}
