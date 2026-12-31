// The changes several people made to one SI project, put together.
//
// The project's history is a list of entries: one save, decision or step back of one person
// each. An entry says for each register (registers.ts) it changed what it made of it, and which
// versions it did that to: the ones its author had before them. A version nobody replaced is
// still there. So
//
// - what one person changed is taken as it is, and so is a change made after seeing the other;
// - two changes made apart are two versions, and wait for a decision: everyone sees the one that
//   came first, and the one who made the other sees theirs (viewOf);
// - typing on, a decision, going back and restoring are all new versions in place of those their
//   author had, and never touch one they had not seen.
//
// Something with parts (a compound, a file, a table's row) is deleted by one change to it as a
// whole; its parts stay as they are underneath. When someone who had not seen that changed a
// part of it, the deletion waits, with everything that went with it.
//
// All of this is worked out from the entries and their order alone, and nothing is remembered
// besides them, so every computer with the same entries has the same project.

import { pushAll } from '../../io/min-max';
import { normaliseDoi } from '../../document/references';
import { copyFloats, dumpPyJson, parsePyJson } from '../pyjson';
import { atKey, dec, define, enc, fileKeyOf, jsonText, jsonValue, ownerOf, pathOf, rowsText, type Items, type Kind } from './items';
import { Tree, type Side } from './order';
import { BLANK, commentedOn, flagOf, threadOn, HOLDERS, hashText, inTrash, isByRow, isObj, kindAt, listFrom, listKey, listsIn, LISTS, NONE, oneText, placeOf, regOf, TREE, type Reg } from './registers';
import { splitText } from './values';
import { ALL_FIELDS, emptyValue } from '../fields';
import { isOtherHeading, namesIn, saySame, saySameAll } from './tables';
import { IDS_KEY, idsIn, isByPlace, type FiledIds, type TableIds } from '../ids';
import { markOf } from '../table-ids';

/** One register changed. */
export interface Change {
  key: string;
  /** What it is now (null: not there). */
  after: string | null;
  /** The entries whose versions of it this one replaces ('': what the project started with). */
  over: string[];
  /** A place's node, when it is a new one: what it hangs on. */
  at?: [parent: string, side: Side];
  /** The version (its entry) this only takes back: nothing is put in its place, and `after` says nothing. */
  undo?: string;
  /** Counts only when no other version is there (something put back where it was). */
  weak?: true;
  /** The entry whose version this is, when it was picked in a decision. */
  origin?: string;
  /** A structure: the versions of the data it was drawn with; data: the structure's. */
  on?: string[];
}
/** Things deleted together: `of` (one change each), with what went along (`with`). `ids`: the folders that were in them. `decided`: knowing what others changed in them; `waits`: what they deleted before, and that waits for a decision (it still does); `about`: what a row was read as being about besides what it says itself now (cells as texts: a name above it, or in a column that went too), to be said when it waits; `names`: rows that went with it and are known by it (a name written once above them, or the column that says their names): it stays as long as what someone else typed in one does. */
export interface Deletion { of: string[]; with: string[]; ids: string[]; decided?: true; waits?: true; about?: string[]; names?: string[] }
export type Put = [key: string, entry: string | null, text?: string | null];
export interface Decision { conflict: string; choice: 'accept' | 'reject'; note?: string; was: Omit<Conflict, 'state' | 'decisions'> }
export interface Entry {
  /** `<who>.<their count>` */
  id: string;
  /** One more than the highest it had seen: later than everything it was made after. */
  n: number;
  /** Which copy of the program made it (random, one for each person's working copy). */
  who: string;
  /** The person's name, and when. */
  by: string;
  at: string;
  /** How many entries of everyone else it was made after. */
  saw: Record<string, number>;
  changes: Change[];
  deletions?: Deletion[];
  /** Pieces that were not as Chemweave writes them: [piece, hash of what would be there, kind, what is]. */
  exact?: [key: string, from: string | null, kind: Kind, to: string | null][];
  decisions?: Decision[];
  /** The project was put back to what it was after this entry ('' for the start). */
  restored?: string;
  /** The entry (its ID) that it takes back, or some of it. */
  undid?: string;
  /**
   * What its author says about it, or about someone else's change (`about`: the registers it is of;
   * `on`: the card under Reviewed it was written on, so that everyone sees it there and nowhere else).
   */
  note?: { text: string; about: string[]; on?: string };
}

export interface Conflict {
  /** The same on every computer. */
  id: string;
  /**
   * value: a whole piece. part: a paragraph, or a table's row, column or cell. order: where
   * things are in a list. deleted: one deleted what the other changed. check: both are kept, to be
   * looked at together: a structure and data of one compound that were changed apart, or a
   * comment that one resolved while the other answered it.
   */
  kind: 'value' | 'part' | 'order' | 'deleted' | 'check';
  /** The piece it is about (items.ts), and which part of it. */
  key: string;
  part?: string;
  /** Whose version waits, and the entry it came with. */
  who: string;
  by: string;
  entry: string;
  /** What both started from, and the version that waits (null: not there). */
  base: string | null;
  other: string | null;
  /** order: what was moved. deleted: what was. check: the compound. */
  ids?: string[];
  state: 'open' | 'accepted' | 'rejected';
  decisions: { choice: 'accept' | 'reject'; by: string; at: string; who: string; entry: string; note?: string }[];
  /** What each choice puts in which register: the version of an entry, or a text. */
  accept: Put[];
  reject: Put[];
  /** check: the versions of structure and data. */
  pairs?: [string, string][];
}

/** One version of a register. */
export interface Ver { key: string; reg: Reg; value: string | null; entry: Entry | null; ord: number; over: Ver[]; undo?: Ver; weak: boolean; origin: Ver; on?: string[]; group?: Group }
/** `since`: from when what it deleted was gone already (by the deletion it was made in place of), or its own place. `first`: the first change it had not seen. `wins`: a row that stays deleted for everyone while what was typed in it waits. */
interface Group { d: Deletion; entry: Entry; ord: number; since: number; of: Ver[]; with: Ver[]; contested: boolean; first: number; wins: boolean; touches: Ver[]; letGo: ReadonlySet<string>; kind: 'folder' | 'file' | 'row' }

const idOf = (v: Ver): string => v.entry?.id ?? '';
export const seqOf = (e: Entry): number => Number(e.id.slice(e.id.lastIndexOf('.') + 1));
/** Whether `e` was made by someone who had `was` already. */
export const hasSeen = (e: Entry, was: Entry): boolean => e.who === was.who || (e.saw[was.who] ?? 0) >= seqOf(was);
const apart = (a: Entry | null, b: Entry | null): boolean => !!a && !!b && !hasSeen(a, b) && !hasSeen(b, a);
/** Whether `b` is one of the versions `a` replaced, directly or by way of others. */
export function replaces(a: Ver, b: Ver): boolean {
  if (a.over.includes(b)) return true;
  const seen = new Set<Ver>(), left = [...a.over];
  for (let v = left.pop(); v; v = left.pop()) {
    if (v === b) return true;
    if (v.ord <= b.ord || seen.has(v)) continue;
    seen.add(v);
    pushAll(left, v.over);
  }
  return false;
}
/** The versions of one register that stood for whoever made the entry `e`: of those that they had seen and that `isIn` keeps, what is left when all that was taken back or replaced is left out. */
export function stoodFor(versions: readonly Ver[], e: Entry, isIn: (v: Ver) => boolean): Ver[] {
  const l = versions.filter((v) => (!v.entry || v.entry === e || hasSeen(e, v.entry)) && isIn(v)), back = new Set<Ver>();
  for (let i = l.length - 1; i >= 0; i--) if (l[i].undo && !back.has(l[i])) back.add(l[i].undo!);
  const left = l.filter((v) => !v.undo && !back.has(v));
  return left.filter((v) => !left.some((x) => x !== v && replaces(x, v)));
}
const add = <K, V>(m: Map<K, V[]>, k: K, v: V): void => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };

/** The data of a compound that goes with its structure. */
// duplicate-ok: the results a new structure puts in doubt, not the fields of an imported page in their printing order (FIELD_ORDER)
const TOLD = ['name', 'hrms', 'nmr', 'ea', 'yield', 'rotation', 'ee', 'dr', 'ir', 'mp', 'rf', 'xray'];
/** Those a history written before 2026-12-26 says nothing of: which structure each went with was not noted. */
const TOLD_LATER = ['rotation', 'ee', 'dr', 'ir', 'mp', 'rf', 'xray'];
const REFS = ':references.json#';
const structureOf = (id: string): string => `${id}:structure.*@file`;

interface FileParts { paras: string[]; values: string[]; kids: Map<string, string[]>; parts: Map<string, Partial<Record<Reg['type'], string[]>>> }

/** What a project's pieces are as registers, before anything changed. */
interface Start { regs: Map<string, string>; places: [space: string, ref: string][]; }
const starts = new WeakMap<Items, Start>();
function startOf(items: Items): Start {
  let s = starts.get(items);
  if (!s) starts.set(items, (s = read(items)));
  return s;
}
/** Which list a register's place is in: the text, table, or list it belongs to. */
export function spaceOf(r: Reg): string {
  if (r.part) return `${r.item}@${r.of!.slice(r.item.length + 1, r.item.length + 2)}`;
  return r.item.slice(0, r.item.lastIndexOf('/'));
}
/** The registers of some pieces, where everything without an ID is given one by its place. */
function read(items: Items): Start {
  const regs = new Map<string, string>(), places: [string, string][] = [], count = new Map<string, number>();
  const node = (space: string): string => { const n = count.get(space) ?? 0; count.set(space, n + 1); places.push([space, `s${n}`]); return `s${n}`; };
  const parts = (space: string, keys: readonly string[]): void => keys.forEach((k) => regs.set(`${k}@pos`, node(space)));
  const { list, orders, nodes } = listsIn(items);
  for (const [key, it] of items) {
    if (it.kind === 'at') {
      const { dir, name } = splitAt(it.value), id = ownerOf(key), l = list.get(id);
      regs.set(`${id}@in`, `${dir}|${l ?? '-'}`).set(`${id}@name`, name);
      const own = nodes.get(id); if (own) regs.set(`${id}@node`, own);
      continue;
    }
    const f = fileKeyOf(key);
    if (it.kind === 'blob') { regs.set(`${f}@file`, it.value); continue; }
    if (it.kind === 'text') {
      regs.set(`${f}@file`, 'text');
      if (isWhole(f)) regs.set(`${f}@p/w`, it.value);
      else { const l = splitText(it.value); l.forEach((t, i) => regs.set(`${f}@p/${i}`, t)); parts(`${f}@p`, l.map((_, i) => `${f}@p/${i}`)); }
      continue;
    }
    regs.set(`${f}@file`, 'json');
    if (key.endsWith('@obj')) regs.set(key.slice(0, -4), '@obj');
    else if (key.endsWith('@order')) {
      const p = key.slice(0, -6);
      regs.set(p, '@list');
      parts(p, (JSON.parse(it.value) as string[]).map((id) => `${p}/${enc(id)}`));
    } else for (const [k, v] of piecesIn(key, it.kind, it.value)) {
      if (k.endsWith('@pos')) regs.set(k, node(v!)); else if (v !== null) regs.set(k, v);
    }
  }
  for (const [space, ids] of orders) for (const id of ids) regs.set(`${id}@pos`, `${space}|${node(spaceName(id, space))}`);
  return { regs, places };
}
const spaceName = (id: string, list: string): string => (id.startsWith('s-') ? `tree/${list}` : list);
/** A text in the Trash is kept, not edited: one part. */
export const isWhole = (file: string): boolean => file.startsWith(':trash/');
export const splitAt = (at: string): { dir: string; name: string } => { const i = Math.max(at.lastIndexOf('/'), at.indexOf(':')); return { dir: at[i] === '/' ? at.slice(0, i) : at.slice(0, i + 1), name: at.slice(i + 1) }; };

/** A table as its parts' texts: `cols` and cells are "-" where it has none ("columns" missing: null). */
export interface Grid { cols: string[]; rows: string[][]; head: string | null; ids: (TableIds & { from?: string }) | null }
export function gridOf(text: string): Grid | null {
  const { holder, v } = jsonValue(text);
  if (!Array.isArray(v) || !v.every(Array.isArray)) return null;
  const rows = v as unknown[][], columns = holder.columns, own = Array.isArray(columns) ? columns : [];
  const n = [own, ...rows].reduce((m, r) => Math.max(m, r.length), 0);
  const all = own.length + rows.reduce((m, r) => m + r.length, 0);
  // (filled up, it would be many times what it is: such a table is one piece, as it is)
  if (n * (rows.length + 1) - all > 100 + 4 * all) return null;
  const fill = (l: readonly unknown[]): string[] => Array.from({ length: n }, (_, i) => (i < l.length ? oneText(l, i) : '-'));
  const cells = rows.map(fill), ids = idsIn(holder, rows.length, n), filed = holder[IDS_KEY] as FiledIds;
  return { cols: fill(own), rows: cells, head: !('columns' in holder) ? null : Array.isArray(columns) ? '@list' : jsonText(holder, 'columns', columns), ids: ids && filed.of === markOf(cells, ids) ? { ...ids, ...(typeof filed.from === 'string' ? { from: filed.from } : {}) } : null };
}
/** Whether a piece that is whole is a table's rows (its columns are with them then). */
const isRows = (item: string, text: string): boolean => /\/t-[^/]*\.json#\/rows$/.test(item) && ((v) => Array.isArray(v) && v.every(Array.isArray))(jsonValue(text).v);
/** A thread as its parts' texts (null: not like one). */
export function threadOf(text: string): { replies: string[]; resolved: string | null; rest: string | null } | null {
  const v = jsonValue(text).v;
  if (!isObj(v) || !Array.isArray(v.replies) || !v.replies.every(isObj) || (v.resolved !== undefined && !isObj(v.resolved))) return null;
  const { replies, resolved, ...rest } = v;
  return { replies: (replies as unknown[]).map((_, i) => oneText(replies as unknown[], i)), resolved: resolved ? dumpPyJson(resolved) : null, rest: Object.keys(rest).length ? dumpPyJson(rest) : null };
}
/** Replies go by who wrote them and when (or what they say, when that isn't there): one that is changed is the same one. */
export function replyIds(replies: readonly string[]): string[] {
  const n = new Map<string, number>();
  const name = (t: string): string => { const x = (parsePyJson(t) as unknown[])[0]; return isObj(x) && typeof x.at === 'string' && x.at ? JSON.stringify([x.by, x.at]) : t; };
  return replies.map((t) => { const h = hashText(name(t)), k = n.get(h) ?? 0; n.set(h, k + 1); return k ? `${h}n${k}` : h; });
}
/** One JSON piece's registers; the ones that are places have their list as value. */
function* piecesIn(key: string, kind: Kind, text: string): Generator<[string, string | null]> {
  if (kind === 'order' && LISTS.test(key)) { yield [key, '@order']; return; }
  if (kind === 'tree' && key === TREE) { yield [key, '@tree']; return; }
  if (kind === 'lines') {
    yield [key, '@lines'];
    const v = jsonValue(text).v as unknown[];
    for (let i = 0; i < v.length; i++) { yield [`${key}@l/${i}`, oneText(v, i)]; if (!isByRow(key)) yield [`${key}@l/${i}@pos`, `${key}@l`]; }
    return;
  }
  const g = kind === 'rows' ? gridOf(text) : null;
  if (g) {
    yield [key, '@rows'];
    yield [`${key}@cols`, g.head];
    const col = (j: number): string => g.ids?.cols[j] ?? String(j), row = (i: number): string => g.ids?.rows[i] ?? String(i);
    for (const [i, c] of g.cols.entries()) { yield [`${key}@c/${col(i)}`, c]; yield [`${key}@c/${col(i)}@pos`, `${key}@c`]; }
    for (const [i, r] of g.rows.entries()) { yield [`${key}@r/${row(i)}`, '1']; yield [`${key}@r/${row(i)}@pos`, `${key}@r`]; for (const [j, x] of r.entries()) yield [`${key}@x/${row(i)}/${col(j)}`, x]; }
    return;
  }
  const t = kind === 'thread' ? threadOf(text) : null;
  if (t) {
    yield [key, '@thread'];
    const ids = replyIds(t.replies);
    for (const [i, r] of t.replies.entries()) { yield [`${key}@y/${ids[i]}`, r]; yield [`${key}@y/${ids[i]}@pos`, `${key}@y`]; }
    yield [`${key}@resolved`, t.resolved]; yield [`${key}@rest`, t.rest];
    return;
  }
  yield [key, isEmptyList(text) ? '@list' : kind === 'order' ? jsonText({}, pathOf(key).at(-1) ?? '', JSON.parse(text)) : text];
}
export const isEmptyList = (text: string): boolean => text.startsWith('{') && (() => { const v = jsonValue(text).v; return Array.isArray(v) && !v.length; })();
const isBlank = (cell: string | null): boolean => { if (cell === null || cell === '-') return true; const x = (parsePyJson(cell) as unknown[])[0], none = (y: unknown): boolean => y === null || y === ''; return none(x) || (isObj(x) && Object.values(x).every(none)); };
const TYPED: ReadonlySet<Reg['type']> = new Set(['cell', 'value', 'line', 'para']);
const isNone = (x: unknown): boolean => x === null || x === undefined || x === false || (typeof x === 'string' ? !x.trim() : typeof x === 'object' && Object.values(x).every(isNone));
/** What a version of something people type in says (a cell and a field parsed). */
function typedIn(v: Ver): unknown {
  if (v.value === null) return null;
  return v.reg.type === 'cell' ? (v.value === '-' ? null : (parsePyJson(v.value) as unknown[])[0]) : v.reg.type !== 'para' && /^[[{]/.test(v.value) ? parsePyJson(v.value) : v.value;
}
/** Whether `now` is `was` with some of what was typed in it taken out, and nothing else put there (a unit, a method or another part may have stayed). */
function isCleared(was: Ver, now: Ver): boolean {
  let gone = false;
  const look = (a: unknown, b: unknown): boolean => {
    if (isObj(a) && isObj(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => look(Object.hasOwn(a, k) ? a[k] : undefined, Object.hasOwn(b, k) ? b[k] : undefined));
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.every((x, i) => look(x, b[i]));
    if (isNone(b)) { gone ||= !isNone(a) && a !== true; return true; }
    return JSON.stringify(a) === JSON.stringify(b);
  };
  return look(typedIn(was), typedIn(now)) && gone;
}
/** What the comment of a resolved thread said, as text ('': it has none). */
export const flagIn = (resolved: string): string => { const x = parsePyJson(resolved); return isObj(x) && x.flag ? dumpPyJson([x.flag]) : ''; };

/** Tables put together that are far larger than what is said of them. */
export class TooLargeError extends Error {}
/** The most cells of a project's tables that only their rows and columns name: put together, 2,000 empty rows of 2,000 columns took 2.6 GB. (Chemweave leaves a blank cell out of a history, so some of its own are unsaid: a table of 5,000 rows and 100 columns may be empty.) */
export const MOST_UNSAID_CELLS = 1_000_000;
/** How many more a project may have, by how it starts: those that its own files spell out, however many they are. */
const spelledOut = new WeakMap<Items, number>();
/** The project's own files have these tables, each cell written out: whatever is in them is never too large. */
export function allowTables(s: State, items: Items): void {
  let n = 0;
  // (its cells are counted, not its letters; a text too short for many has none to count)
  for (const it of items.values()) if (it.kind === 'rows' && it.value.length > MOST_UNSAID_CELLS) {
    const { rows } = jsonValue(it.value).holder as { rows?: unknown };
    if (Array.isArray(rows)) for (const r of rows as unknown[]) if (Array.isArray(r)) n += r.length;
  }
  if (n > (spelledOut.get(s.start) ?? 0)) spelledOut.set(s.start, n);
}

export class State {
  readonly entries: Entry[] = [];
  /** Every register's versions, in the entries' order. */
  #regs = new Map<string, Ver[]>();
  #trees = new Map<string, Tree>();
  #files = new Map<string, FileParts>();
  #owned = new Map<string, string[]>();
  #inside = new Map<string, Ver[]>();
  #groups: Group[] = [];
  #views = new Map<string | null, View>();
  #settled = false;
  #aliases: Map<string, string[]> | null = null;
  #conflicts: Conflict[] | null = null;
  constructor(/** The project before the first entry (never changed). */ readonly start: Items) {
    const { regs, places } = startOf(start);
    const last = new Map<string, string>();
    for (const [space, ref] of places) { this.tree(space).add(ref, last.get(space) ?? '', 'R', -1); last.set(space, ref); }
    for (const [key, value] of regs) this.#put({ key, value, entry: null, ord: -1, over: [], weak: false });
    if (!spelledOut.has(start)) allowTables(this, start);
  }
  /** The project as everyone has it, and what waits for a decision. */
  get items(): Items { return this.view(null).items; }
  get conflicts(): Conflict[] { return (this.#conflicts ??= conflictsOf(this)); }
  regs(): IterableIterator<string> { return this.#regs.keys(); }
  versions(key: string): readonly Ver[] { return this.#regs.get(key) ?? []; }
  /** The mark (table-ids.ts) of a table as it first was, if its rows and columns were numbered by place then. */
  firstMark(item: string): string | null {
    const p = this.file(regOf(item)!.file)?.parts.get(item), firstOf = (key: string): Ver | undefined => this.versions(key)[0];
    const began = (p?.row ?? []).reduce((m, k) => Math.min(m, firstOf(k)?.ord ?? Infinity), Infinity), then = (key: string): string | null => { const v = firstOf(key); return v?.ord === began ? v.value : null; };
    const [rows, cols] = [p?.row, p?.col].map((l) => (l ?? []).filter((k) => then(k) !== null).map((k) => regOf(k)!.part!).sort((a, b) => Number(a) - Number(b)));
    return isByPlace({ rows, cols }) ? markOf(rows.map((r) => cols.map((c) => then(`${item}@x/${r}/${c}`) ?? BLANK))) : null;
  }
  /** Whether IDs whose numbers are by place in the table with the mark `from` are the ones this history has: it began with that table, or with one that has them from there too, or knows a row or column that was added to that. */
  isNumberedAs(item: string, ids: TableIds & { from?: string }): boolean {
    const p = this.file(regOf(item)!.file)?.parts.get(item), first = this.start.get(item), isAdded = (id: string): boolean => id.startsWith('n');
    const has = (l: readonly string[] | undefined, own: readonly string[]): boolean => { const added = new Set(own.filter(isAdded)); return added.size > 0 && (l ?? []).some((k) => added.has(regOf(k)!.part!)); };
    return ids.from === this.firstMark(item) || (first?.kind === 'rows' && gridOf(first.value)?.ids?.from === ids.from) || has(p?.row, ids.rows) || has(p?.col, ids.cols);
  }
  version(key: string, entry: string): Ver | undefined { return this.#regs.get(key)?.find((v) => idOf(v) === entry); }
  file(key: string): FileParts | undefined { return this.#files.get(key); }
  files(): IterableIterator<string> { return this.#files.keys(); }
  /** The registers of one folder ('': the project's own files). */
  owned(id: string): readonly string[] { return this.#owned.get(id) ?? []; }
  owners(): IterableIterator<string> { return this.#owned.keys(); }
  get groups(): readonly Group[] { this.#settle(); return this.#groups; }
  tree(space: string): Tree { let t = this.#trees.get(space); if (!t) this.#trees.set(space, (t = new Tree())); return t; }
  /** The project as one person has it (their own versions where one waits), or as everyone has (null). */
  view(who: string | null): View {
    if (who !== null && !this.entries.some((e) => e.who === who)) who = null;
    let v = this.#views.get(who);
    if (!v) this.#views.set(who, (v = new View(this, who)));
    return v;
  }

  #put(v: Omit<Ver, 'reg' | 'origin'> & { origin?: Ver }): Ver | null {
    const reg = regOf(v.key);
    if (!reg) return null;
    const ver = { ...v, reg } as Ver;
    ver.origin = v.origin ?? ver;
    const had = this.#regs.get(v.key);
    if (had) had.push(ver);
    else {
      this.#regs.set(v.key, [ver]);
      add(this.#owned, reg.owner, v.key);
      if (reg.file && reg.type !== 'pos') {
        let f = this.#files.get(reg.file);
        if (!f) this.#files.set(reg.file, (f = { paras: [], values: [], kids: new Map(), parts: new Map() }));
        if (reg.type === 'para') f.paras.push(v.key);
        else if (reg.type === 'value') { f.values.push(v.key); const i = v.key.lastIndexOf('/'); if (i > v.key.indexOf('#')) add(f.kids, v.key.slice(0, i), v.key); }
        else if (reg.type !== 'file') { let p = f.parts.get(reg.item); if (!p) f.parts.set(reg.item, (p = {})); (p[reg.type] ??= []).push(v.key); }
      }
    }
    if (reg.type === 'in' && ver.value !== null && ver.entry) add(this.#inside, placeOf(ver.value).up, ver);
    return ver;
  }
  /** Add an entry, after all the others. */
  add(e: Entry): void {
    const ord = this.entries.length;
    this.entries.push(e);
    const mine = new Map<string, Ver>();
    for (const c of e.changes) {
      const at = c.undo === undefined ? undefined : this.version(c.key, c.undo);
      const v = this.#put({ key: c.key, value: c.undo === undefined ? c.after : null, entry: e, ord, over: c.over.flatMap((id) => this.version(c.key, id) ?? []), undo: at, weak: !!c.weak, origin: c.origin === undefined ? undefined : this.version(c.key, c.origin)?.origin, on: c.on });
      if (!v) continue;
      mine.set(c.key, v);
      if (v.reg.type === 'pos' && c.at && c.after !== null) this.tree(this.space(v.reg, c.after)).add(c.after.slice(c.after.indexOf('|') + 1), c.at[0], c.at[1], ord);
    }
    for (const d of e.deletions ?? []) {
      const of = d.of.flatMap((k) => mine.get(k) ?? []);
      if (!of.length) continue;
      const t = of[0].reg.type, g: Group = { d, entry: e, ord, since: Math.min(ord, ...of[0].over.map((o) => (o.group && o.value === null ? o.group.since : ord))), of, with: d.with.flatMap((k) => mine.get(k) ?? []), contested: false, first: Infinity, wins: false, touches: [], letGo: new Set(), kind: t === 'in' ? 'folder' : t === 'row' || t === 'col' ? 'row' : 'file' };
      for (const v of of) v.group = g;
      this.#groups.push(g);
    }
    this.#views.clear(); this.#settled = false; this.#aliases = null; this.#conflicts = null;
  }
  /** Add to what an entry says besides its changes (the last one, as it is made). */
  amend(e: Entry, what: Pick<Entry, 'exact' | 'decisions'>): void { Object.assign(e, what); this.#views.clear(); this.#conflicts = null; }
  /** The list a place's node is in. */
  space(r: Reg, value: string): string { return r.file ? spaceOf(r) : spaceName(r.owner, value.slice(0, value.indexOf('|'))); }

  /** Which deletions wait: someone who had not seen them changed what they deleted. */
  #settle(): void {
    if (this.#settled) return;
    this.#settled = true;
    // (what was taken back is no change, and the other's copy in the Trash is none when two delete one thing)
    const back = new Set<Ver>(), of = new Map<string, Group[]>();
    for (let i = this.entries.length - 1; i >= 0; i--) for (const c of this.entries[i].changes) { const v = c.undo === undefined ? undefined : this.version(c.key, this.entries[i].id); if (v?.undo && !back.has(v) && !this.isVoid(v)) back.add(v.undo); }
    for (const g of this.#groups) for (const v of g.of) add(of, v.key, g);
    // (a cell in a row or column that was let go by someone who had it: whoever deleted the other line it is in needs no answer about it)
    const letGo = (v: Ver): boolean => v.reg.type === 'cell' && !!v.entry && [`${v.reg.item}@r/${v.reg.part}`, `${v.reg.item}@c/${v.reg.col}`].some((k) => (of.get(k) ?? []).some((h) => !!h.d.decided && hasSeen(h.entry, v.entry!) && h.of.every((d) => !back.has(d) && !this.versions(d.key).some((x) => x.value !== null && !x.undo && replaces(x, d)))));
    for (const g of this.#groups) {
      const none = new Set([...back, ...g.of.flatMap((v) => of.get(v.key)!).flatMap((h) => (h === g ? [] : h.with))]);
      // (someone else who made it what it is now, and what was put in it as that)
      const alike = g.kind === 'file' ? g.of.flatMap((v) => (v.value === null ? [] : this.versions(v.key).filter((x) => x !== v && x.entry && !x.undo && !back.has(x) && x.value === v.value))) : [];
      const counts = (v: Ver): boolean => !none.has(v) && (!!g.d.decided || !letGo(v)) && !alike.some((x) => hasSeen(v.entry!, x.entry!));
      let all = this.#touching(g);
      const touches = new Set(all.filter(counts));
      const stands = new Set(touches);
      // (some of that was taken back: what someone did in it while it waited, who did not know, still counts; and what the one who deleted it chose for it then)
      const had = (e: Entry, v: Ver): boolean => (e.who === v.entry!.who ? seqOf(e) > seqOf(v.entry!) : hasSeen(e, v.entry!));
      for (let n = 0; all.some((t) => !stands.has(t)) && all.length > n;) {
        n = all.length;
        const waited = (e: Entry): boolean => (e.who !== g.entry.who || !!e.decisions) && hasSeen(e, g.entry) && all.some((t) => !stands.has(t) && had(e, t) && !this.versions(t.key).some((u) => u.undo === t && had(e, u)));
        all = this.#touching(g, waited);
        for (const v of all) if (counts(v)) touches.add(v);
      }
      // (what they deleted before is still in it, if someone changed that)
      if (g.kind === 'folder') for (const h of this.#groups) if (h.ord < g.ord && h.contested && h.kind === 'folder' && hasSeen(g.entry, h.entry) && h.of.some((v) => v.over.some((o) => o.value !== null && g.d.ids.includes(placeOf(o.value).up)))) for (const v of h.touches) if (apart(v.entry, g.entry)) touches.add(v);
      // (and what waits in a row or column of it that they had deleted, about which they were not asked yet)
      if (!g.d.decided) for (const h of this.#groups) if (h.ord < g.ord && h.contested && h.kind === 'row' && h.entry.who === g.entry.who) {
        const d = h.of[0], { reg } = d;
        // (or a row that crosses a column they had deleted: what waits where the two meet)
        const crosses = g.kind === 'row' && g.of[0].reg.item === reg.item && g.of[0].reg.type !== reg.type;
        if (!(crosses || g.d.ids.includes(reg.owner) || g.of.some((v) => v.key === reg.item || v.key === `${reg.file}@file`)) || this.versions(d.key).some((v) => v.ord > d.ord && v.ord < g.ord && (v.undo === d || replaces(v, d)) && hasSeen(g.entry, v.entry!))) continue;
        for (const v of h.touches) if (counts(v) && !h.letGo.has(v.entry!.who) && (!crosses || (v.reg.type === 'cell' && (g.of[0].reg.type === 'row' ? v.reg.part : v.reg.col) === g.of[0].reg.part))) touches.add(v);
      }
      g.touches = [...touches].sort((a, b) => a.ord - b.ord);
      g.first = Math.min(Infinity, ...g.touches.map((v) => v.ord));
      // (what someone goes on to do with what they deleted, while others still have it, is part of that)
      // (and what takes the place of a deletion that stands does too, whatever someone put back meanwhile)
      g.wins = g.since < g.first && (!g.touches.some((v) => v.key === g.of[0].key && v.ord < g.ord) || g.of[0].over.some((o) => o.value === null && !!o.group?.contested && o.group.wins));
      if (g.kind === 'row') g.letGo = this.#letGo(g);
      g.contested = g.touches.length > 0 || (!!g.d.waits && g.of.some((v) => v.over.some((o) => o.group?.contested && o.group.kind === g.kind && o.entry!.who === g.entry.who)));
    }
  }
  /** Who changed something in a deleted row or column, and agreed since that it goes. */
  #letGo(g: Group): Set<string> {
    const out = new Set<string>();
    for (const who of new Set(g.touches.map((v) => v.entry!.who))) {
      const id = `${g.entry.id}+${who}|${g.of[0].key}|deleted`, e = this.entries.filter((x) => x.decisions?.some((d) => d.conflict === id)).at(-1);
      // (one that took it out for everyone says so itself)
      if (e && !e.changes.some((c) => c.key === g.of[0].key) && e.decisions!.filter((d) => d.conflict === id).at(-1)!.choice === 'reject' && g.touches.every((v) => v.entry!.who !== who || hasSeen(e, v.entry!))) out.add(who);
    }
    return out;
  }
  /** Going back on resolving a thread does nothing when the field was flagged again meanwhile, or its being empty was agreed to: its comment has no place to go back to. */
  isVoid(v: Ver): boolean {
    const { undo } = v;
    if (undo?.reg.type !== 'resolved' || undo.value === null || !flagIn(undo.value)) return false;
    const at = flagOf(undo.reg.item), was = this.version(at, idOf(undo));
    // (that it was flagged again counts no more once it was taken back)
    return !!was && this.versions(at).some((x) => !!x.entry && !x.undo && replaces(x, was) && !hasSeen(x.entry, v.entry!) && !this.versions(at).some((y) => y.undo === x && y.entry && hasSeen(v.entry!, y.entry)));
  }
  /** The versions of a register that waited for a decision when someone deleted what it is in, and that they did not have before them: nobody decided about those. */
  #waitingFor(e: Entry, key: string): Ver[] {
    const all = this.versions(key), type = all[0]?.reg.type;
    if (all.length < 3 && !(all.length === 2 && all[0].entry) || type === 'pos' || type === 'in' || (FIRST.has(type) && type !== 'resolved') || kindAt(key) === 'quiet') return [];
    const had = all.filter((v) => !v.entry || (v.entry !== e && hasSeen(e, v.entry) && (v.entry.who !== e.who || seqOf(v.entry) < seqOf(e)))), back = new Set<Ver>();
    for (const v of had.slice().reverse()) if (v.undo && !back.has(v)) back.add(v.undo);
    const heads = had.filter((v) => !v.undo && !back.has(v) && !v.weak && !had.some((x) => !x.undo && !back.has(x) && replaces(x, v)));
    if (heads.length < 2) return [];
    const says = (v: Ver): string | null => (type === 'resolved' && v.value !== null ? flagIn(v.value) : v.value), shown = lastOf(heads, e.who) ?? heads[0];
    // (what the entry itself replaced there was the one shown)
    const named = new Set(e.changes.filter((c) => c.key === key).flatMap((c) => c.over));
    return heads.filter((v) => v.entry && v.value !== null && v.entry.who !== e.who && says(v) !== says(shown) && !named.has(idOf(v)));
  }
  /** The cells of a row or column, from all of its table's: sorted once, until there are more. */
  readonly #lines = new WeakMap<readonly string[], { n: number; of: Map<string, string[]> }>();
  #cellsOf(cells: readonly string[], line: Reg): readonly string[] {
    let got = this.#lines.get(cells);
    if (got?.n !== cells.length) {
      this.#lines.set(cells, (got = { n: cells.length, of: new Map() }));
      for (const k of cells) { const c = regOf(k)!; add(got.of, `row ${c.part}`, k); add(got.of, `col ${c.col}`, k); }
    }
    return got.of.get(`${line.type} ${line.part}`) ?? [];
  }
  /** What was changed in what a deletion was of by who had not seen it (or `also` did: had it all the same). */
  #touching(g: Group, also: (e: Entry) => boolean = () => false): Ver[] {
    const out = new Set<Ver>(), ids = new Set(g.d.ids), of = new Set(g.of.map((v) => v.key));
    // (it was taken back, and that was too: then it is deleted again, for those who had not seen that either)
    let again: Entry | null = null;
    for (const d of g.of) for (const v of this.versions(d.key)) if (v.undo && v.ord > d.ord && (v.undo.undo === d || (!v.undo.undo && replaces(v.undo, d))) && (!again || v.entry!.n > again.n)) again = v.entry;
    const unseen = (e: Entry | null): boolean => apart(e, g.entry) || apart(e, again) || (!!e && also(e));
    // (taking back that something was taken out puts it there, as typing it does; and so does taking back what whoever deleted it had before them)
    const puts = (v: Ver): boolean => !!v.undo && !v.undo.undo && v.undo.entry !== g.entry && v.reg.type !== 'in' && (v.undo.value === null || (!!v.undo.entry && hasSeen(g.entry, v.undo.entry) && v.undo.over.some((o) => o.value !== v.undo!.value)));
    const look = (key: string, which: (v: Ver) => boolean = () => true): void => { for (const v of this.versions(key)) if (v.entry && unseen(v.entry) && (v.undo ? puts(v) && v.undo.over.some((o) => o.value !== null && which(o)) : which(v))) out.add(v); if (!g.d.decided) for (const v of this.#waitingFor(g.entry, key)) if (which(v)) out.add(v); };
    for (const v of g.with) if (v.reg.type !== 'pos') look(v.key, (x) => x.value !== null);
    if (g.kind === 'folder') {
      for (const id of ids) for (const key of this.owned(id)) {
        const r = regOf(key)!;
        if (r.type === 'pos') continue;
        if (r.type === 'in') look(key, (v) => { const p = v.value === null ? null : placeOf(v.value); return !!p && !inTrash(p) && (of.has(key) || ids.has(p.up)); });
        else if (r.type === 'file' || r.type === 'row' || r.type === 'col') look(key, (v) => v.value !== null);
        else look(key);
      }
      for (const id of ids) for (const v of this.#inside.get(id) ?? []) if (unseen(v.entry)) out.add(v);
      // (a comment on it, or an answer to one)
      for (const key of this.owned('')) { const on = commentedOn(key); if (on && ids.has(on) && regOf(key)!.type !== 'pos') look(key, (v) => v.value !== null); }
    } else for (const v of g.of) {
      const { reg } = v, f = this.file(reg.file)!, p = f.parts.get(reg.item) ?? {};
      if (g.kind === 'row') {
        look(v.key, (x) => x.value !== null);
        for (const r of [reg, ...(g.d.names ?? []).flatMap((k) => regOf(k) ?? [])]) for (const k of this.#cellsOf(p.cell ?? [], r)) look(k, (x) => !isBlank(x.value));
      } else {
        look(v.key, (x) => x.value !== null);
        // (a thread that goes as its comment is put back in the field, which was flagged again)
        if (reg.item.startsWith(':chemweave-flags.json#/threads/')) {
          const at = flagOf(reg.item);
          // (both put the same comment there again: nothing to decide)
          const put = (x: Ver | undefined): string | null => (x?.undo ? (x.undo.over.find((o) => o.value !== null)?.value ?? null) : (x?.value ?? null)), own = put(this.version(at, g.entry.id));
          const isSame = (x: Ver): boolean => own !== null && put(x) === own;
          if (g.entry.changes.some((c) => c.key === at && c.undo !== undefined)) { const had = new Set(out); look(at, (x) => x.value !== null); for (const x of out) if (!had.has(x) && isSame(x)) out.delete(x); }
          // (or that it was resolved was taken back, which puts its comment in the field again)
          for (const x of this.versions(at)) if (x.entry && x.undo?.value === null && x.undo.entry && unseen(x.entry) && hasSeen(g.entry, x.undo.entry) && puts(x) && !isSame(x) && x.undo.over.some((o) => o.value !== null)) out.add(x);
        }
        const inside = (k: string): boolean => reg.type === 'file' || k.startsWith(`${reg.item}/`) || k.startsWith(`${reg.item}@`);
        for (const l of [f.paras, f.values, ...[...f.parts.values()].flatMap((x) => Object.values(x))]) for (const k of l) if (k !== v.key && inside(k)) { const t = regOf(k)!.type; look(k, t === 'row' || t === 'col' ? (x) => x.value !== null : undefined); }
      }
    }
    return [...out];
  }

  /** The DOI a reference has for whoever does not know of `other`: what its own people made of it apart, before anyone had both. */
  #doiApart(v: Ver, other: Ver): string {
    const all = this.versions(v.key), taken = new Set(all.flatMap((u) => (u.undo ? [u.undo] : [])));
    let text = v.undo ? (v.undo.over.find((o) => o.value?.startsWith('{'))?.value ?? null) : v.value;
    for (const x of all) if (x.ord > v.ord && x.value?.startsWith('{') && !x.undo && !taken.has(x) && x.entry && other.entry && !hasSeen(x.entry, other.entry) && x.entry !== other.entry && !this.entries.some((e) => sawBoth(e, v, other) && !hasSeen(e, x.entry!))) text = x.value;
    const doi = text ? fieldsOf(text)?.doi : null;
    return typeof doi === 'string' ? normaliseDoi(doi).toLowerCase() : '';
  }
  /** References added apart that are one (they have one DOI): the ID each goes by → all of them, that one first. */
  get aliases(): Map<string, string[]> {
    if (this.#aliases) return this.#aliases;
    const byDoi = new Map<string, Ver[]>();
    // (each time it was added: also again, by someone who had it taken out)
    const isOut = (o: Ver, v: Ver): boolean => o.value === null || this.versions(o.key).some((u) => u.undo === o && !!v.entry && hasSeen(v.entry, u.entry!));
    // (only ones that go by an ID as Chemweave makes them: the others' are put in every text that has it, where a word would be one too)
    for (const key of this.#files.get(':references.json')?.kids.get(REFS) ?? []) if (/^r-([0-9a-f]{6,}|[0-9a-z]*\d[0-9a-z]*)$/i.test(dec(key.slice(REFS.length + 1)))) for (const v of this.versions(key)) {
      // (or by taking back that it was taken out)
      const text = v.undo ? (v.undo.value === null ? v.undo.over.find((o) => o.value?.startsWith('{'))?.value : null) : v.over.every((o) => isOut(o, v)) ? v.value : null;
      const doi = text?.startsWith('{') ? fieldsOf(text)?.doi : null;
      // (one with only "doi:" or a space has none)
      const own = typeof doi === 'string' ? normaliseDoi(doi).toLowerCase() : '';
      if (own) add(byDoi, own, v);
    }
    // (one whose DOI was put right before its people knew of the other is another paper, unless someone made them one)
    const idIn = (v: Ver): string => dec(v.key.slice(REFS.length + 1)), points = (v: Ver, to: Ver): boolean => this.versions(v.key).some((u) => u.value === `=${idIn(to)}`);
    const isStill = (x: Ver, y: Ver): boolean => points(x, y) || points(y, x) || this.#doiApart(x, y) === this.#doiApart(y, x);
    const out = new Map<string, string[]>();
    for (const l of byDoi.values()) {
      const left = l.sort((a, b) => a.ord - b.ord || (a.key < b.key ? -1 : 1));
      while (left.length) {
        const one = [left.shift()!];
        for (let i = 0; i < left.length;) if (one.some((x) => x.key === left[i].key || (apart(x.entry, left[i].entry) && isStill(x, left[i])))) { pushAll(one, left.splice(i, 1)); i = 0; } else i++;
        const keys = [...new Set(one.map((x) => x.key))];
        if (keys.length > 1 && ![...out.values()].some((l) => keys.some((k) => l.includes(k)))) out.set(keys[0], keys);
      }
    }
    return (this.#aliases = out);
  }
}
const lastOf = (l: readonly Ver[], who: string): Ver | undefined => l.reduce<Ver | undefined>((a, v) => (v.entry?.who === who && (!a || v.ord > a.ord) ? v : a), undefined);
const sawBoth = (e: Entry, a: Ver, b: Ver): boolean => [a, b].every((v) => !v.entry || v.entry === e || hasSeen(e, v.entry));
export const fieldsOf = (text: string): Record<string, unknown> | null => { const v = jsonValue(text).v; return isObj(v) ? v : null; };
const stable = (v: unknown): string => JSON.stringify(v);

/** Several versions of one reference as one: the first, with what only the others say. `clash`: whose say something else. */
function together(values: readonly string[]): { text: string; clash: number[] } {
  const first = jsonValue(values[0]), out = { ...(first.v as Record<string, unknown>) }, clash: number[] = [];
  copyFloats(first.v as object, out);
  values.slice(1).forEach((t, i) => {
    const o = fieldsOf(t);
    if (!o) return;
    let differs = false;
    for (const [k, x] of Object.entries(o)) {
      if (k === 'id') continue;
      if (!Object.prototype.hasOwnProperty.call(out, k) || out[k] === '') define(out, k, x);
      else if (x !== '' && stable(k === 'doi' ? normaliseDoi(String(x)).toLowerCase() : x) !== stable(k === 'doi' ? normaliseDoi(String(out[k])).toLowerCase() : out[k])) differs = true;
    }
    if (differs) clash.push(i + 1);
  });
  return { text: jsonText({}, '', out), clash };
}

const isWord = (c: string | undefined): boolean => c !== undefined && /[\w-]/.test(c);
/** Whether a text names an ID or a file, not as a part of a longer one. */
export function names(text: string, id: string): boolean {
  for (let i = text.indexOf(id); id && i >= 0; i = text.indexOf(id, i + 1)) if (!isWord(text[i - 1]) && !isWord(text[i + id.length])) return true;
  return false;
}
/** A text with IDs it names renamed. */
export function rename(text: string, to: ReadonlyMap<string, string>): string {
  for (const [id, by] of to) {
    if (!names(text, id)) continue;
    let out = '', from = 0;
    for (let i = text.indexOf(id); i >= 0; i = text.indexOf(id, i + 1)) if (!isWord(text[i - 1]) && !isWord(text[i + id.length])) { out += text.slice(from, i) + by; from = i + id.length; i = from - 1; }
    text = out + text.slice(from);
  }
  return text;
}
/** A value with IDs renamed in all its texts. */
function renameIn(v: unknown, to: ReadonlyMap<string, string>): unknown {
  if (typeof v === 'string') return rename(v, to);
  if (v === null || typeof v !== 'object') return v;
  const out = Array.isArray(v) ? v.map((x) => renameIn(x, to)) : Object.fromEntries(Object.entries(v).map(([k, x]) => [to.get(k) ?? k, renameIn(x, to)]));
  copyFloats(v, out);
  return out;
}

/** Registers nobody is asked about: the first of several versions is everyone's (of a resolved thread, unless what was commented differs). */
export const FIRST: ReadonlySet<Reg['type']> = new Set(['name', 'cols', 'rest', 'resolved']);

/** The project as one person has it, or as everyone does. */
export class View {
  #out = new Set<Ver>();
  #back = new Set<Ver>();
  #heads = new Map<string, Ver[]>();
  #where = new Map<string, 'live' | 'trash' | 'gone'>();
  #items: Items | null = null;
  #rename: Map<string, string> | null = null;
  /** The cells of each table that nothing is said of (MOST_UNSAID_CELLS). */
  #unsaid = new Map<string, number>();
  constructor(readonly s: State, readonly who: string | null) {
    const everyone = who === null ? null : s.view(null);
    for (const g of s.groups) {
      if (!g.contested) continue;
      if (g.kind === 'row') {
        // (the first of the two stays; the one who made the other has theirs)
        const mine = who !== null && (g.entry.who === who ? 'gone' : !g.letGo.has(who) && g.touches.some((v) => v.entry!.who === who) ? 'there' : null);
        if (mine ? mine === 'there' : !g.wins) this.#leave(g.of);
        continue;
      }
      if (everyone && g.entry.who === who && !everyone.isQuiet(g)) {
        // (what was moved into it meanwhile is where they had it, as long as it is deleted)
        if (g.of.every((d) => s.versions(d.key).some((v) => v.ord > d.ord && !v.undo && replaces(v, d) && !(v.group?.contested && v.group.kind === g.kind)))) continue;
        for (const v of g.touches) if (v.reg.type === 'in' && !g.of.some((o) => o.key === v.key) && v.over.length) {
          // (also where it was in between, if they had it at all)
          const way = new Set([v]);
          let knew = false;
          for (const x of way) for (const o of x.over) if (!o.entry || hasSeen(g.entry, o.entry)) knew = true; else way.add(o);
          this.#leave(knew ? [...way] : [v]);
        }
        continue;
      }
      this.#leave(g.of);
      this.#leave(g.with);
    }
    // what was taken back, the last first (taking back can be taken back)
    for (let i = s.entries.length - 1; i >= 0; i--) for (const c of s.entries[i].changes) {
      if (c.undo === undefined) continue;
      const v = s.version(c.key, s.entries[i].id);
      if (v && !this.#out.has(v) && v.undo && !s.isVoid(v)) { this.#out.add(v.undo); this.#back.add(v.undo); }
    }
  }
  #leave(l: readonly Ver[]): void { for (const v of l) this.#out.add(v); }
  /** Whether a version doesn't count here. */
  isHidden(v: Ver): boolean { return this.#out.has(v); }
  /** Whether someone went back on it. */
  isTakenBack(v: Ver): boolean { return this.#back.has(v); }
  /** A deletion that waits, of something that isn't there anyway: nothing to decide (but whether what someone put in a file's place is there still is). */
  isQuiet(g: Group): boolean { return !g.of.some((v) => this.has(v.reg) || (v.reg.type === 'file' && v.value !== null && (!v.reg.owner || this.where(v.reg.owner) === 'live'))); }
  /** Whether what a deletion was of is there: its folder in the project, or its file. */
  has(r: Reg): boolean {
    if (r.owner && this.where(r.owner) !== 'live') return false;
    return r.type === 'in' || (this.form(r.file) !== null && (r.type === 'file' || this.val(r.item) !== null));
  }

  /** The versions of a register that nobody replaced, as they stand (the first is everyone's). */
  heads(key: string): readonly Ver[] {
    const had = this.#heads.get(key);
    if (had) return had;
    let out: Ver[] = [];
    for (const v of this.s.versions(key)) {
      if (v.undo || this.#out.has(v)) continue;
      let at = -1;
      if (out.length) out = out.filter((h, i) => { if (!replaces(v, h)) return true; if (at < 0) at = i; return this.#isPutBack(v, h); });
      if (at < 0) out.push(v); else out.splice(at, 0, v);
    }
    const strong = out.filter((v) => !v.weak && !(v.value?.startsWith('=') && v.reg.type === 'value'));
    if (strong.length) out = strong;
    this.#heads.set(key, out);
    return out;
  }
  /** Whether `h` was in a field or a cell that someone cleared (or a part of it) and `v` was typed in then, while whoever emptied it took that back: both are put there. */
  #isPutBack(v: Ver, h: Ver): boolean {
    return TYPED.has(v.reg.type) && !!v.entry && !v.over.includes(h) && v.over.every((x) => this.#back.has(x) && x.over.includes(h) && isCleared(h, x) && this.s.versions(v.key).some((u) => u.undo === x && !this.#out.has(u) && apart(u.entry, v.entry))) && !isNone(typedIn(v));
  }
  /** The version there is of a register. */
  shown(key: string): Ver | undefined {
    const all = this.heads(key), r = all[0]?.reg;
    if (!r || all.length === 1) return this.#fits(r, all[0]) ? all[0] : undefined;
    if (r.type === 'pos') {
      const here = all.filter((v) => this.#fits(r, v));
      return (r.file ? undefined : this.#mine(here)) ?? here[0];
    }
    if (r.type === 'in' && !all.some(isLive)) return all.find((v) => v.value !== null) ?? all[0];
    if (r.type === 'value' && kindAt(key) === 'quiet') return all.reduce((a, b) => (num(b) > num(a) ? b : a));
    // (opened again, or resolved with another comment than the first one's: they have theirs)
    if (r.type === 'resolved') { const own = this.#mine(all), v = all.find((x) => x.value !== null); if (own && (own.value === null || flagIn(own.value) !== flagIn(v!.value!))) return own; }
    if (FIRST.has(r.type)) return all.find((v) => v.value !== null) ?? all[0];
    return this.#mine(all) ?? all[0];
  }
  /** The last thing this person made of it (heads keep the place of what they replaced). */
  #mine(l: readonly Ver[]): Ver | undefined {
    if (this.who === null) return undefined;
    // (what they typed stays before them, whatever they decided about others')
    return lastOf(l.filter((v) => !v.entry?.decisions), this.who) ?? lastOf(l, this.who);
  }
  /** A place counts only in the list the thing is in. */
  #fits(r: Reg | undefined, v: Ver | undefined): boolean {
    if (!v || r?.type !== 'pos' || r.file || v.value === null) return true;
    const at = this.shown(`${r.owner}@in`)?.value;
    return !!at && placeOf(at).list === v.value.slice(0, v.value.indexOf('|'));
  }
  /** A register's value (references that are one put together, and called by one ID). */
  val(key: string): string | null {
    const v = this.shown(key), t = v?.value ?? null, { aliases } = this.s;
    if (!aliases.size) return t;
    if (key.startsWith(`${REFS}/`) && !key.endsWith('@pos')) {
      for (const [lead, all] of aliases) if (all.includes(key)) return key === lead ? (this.reference(all)?.text ?? null) : null;
      return t;
    }
    if (t === null || v!.reg.type === 'pos' || v!.reg.type === 'file') return t;
    return this.renamed(t, v!.reg);
  }
  renamed(t: string, r: Reg): string {
    const to = (this.#rename ??= new Map([...this.s.aliases].flatMap(([lead, all]) => all.slice(1).map((k): [string, string] => [dec(k.slice(REFS.length + 1)), dec(lead.slice(REFS.length + 1))]))));
    if (![...to.keys()].some((id) => t.includes(id))) return t;
    if (r.type === 'para') return rename(t, to);
    if (t.startsWith('[') || t.startsWith('{')) { const v = parsePyJson(t); const out = dumpPyJson(renameIn(v, to)); return out; }
    return t;
  }
  /** The versions of a reference several added, together. `clash`: the ones that say something else. */
  reference(all: readonly string[]): { text: string; clash: Ver[]; of: Ver[] } | null {
    let of = all.map((k) => this.shown(k)).filter((v): v is Ver => !!v && !!v.value?.startsWith('{') && !!fieldsOf(v.value));
    if (!of.length) return null;
    const mine = this.who === null ? undefined : of.find((v) => v.entry?.who === this.who);
    if (mine) of = [mine, ...of.filter((v) => v !== mine)];
    const got = together(of.map((v) => v.value!)), o = { ...fieldsOf(got.text)! };
    copyFloats(fieldsOf(got.text)!, o);
    o.id = dec(all[0].slice(REFS.length + 1));
    return { text: jsonText({}, '', o), clash: got.clash.map((i) => of[i]), of };
  }

  /** Where a folder is: in the project, in the Trash, or nowhere. */
  where(id: string): 'live' | 'trash' | 'gone' {
    if (!id) return 'live';
    const had = this.#where.get(id);
    if (had) return had;
    this.#where.set(id, 'gone'); // (in itself)
    const at = this.shown(`${id}@in`)?.value;
    let out: 'live' | 'trash' | 'gone' = 'gone';
    if (at) { const p = placeOf(at); out = inTrash(p) ? 'trash' : this.where(p.up); }
    this.#where.set(id, out);
    return out;
  }
  /** Whether a folder is (in) one of some, that are deleted. */
  isIn(id: string, of: readonly Ver[]): boolean {
    for (let up = id, n = 0; up && n < 99; n++) { if (of.some((v) => v.reg.owner === up)) return true; const at = this.shown(`${up}@in`)?.value; up = at ? placeOf(at).up : ''; }
    return false;
  }
  /** What a file is: "text", "json", its bytes, or null when it isn't there. */
  form(file: string): string | null { return this.shown(`${file}@file`)?.value ?? null; }
  /** The things of one list that are there, in order. */
  sorted(keys: readonly string[], space: (r: Reg) => string = spaceOf): string[] {
    const at = new Map<string, number>(), ord = new Map<string, number>();
    for (const k of keys) {
      const v = this.shown(`${k}@pos`);
      at.set(k, v?.value ? this.s.tree(space(v.reg)).at(v.value.slice(v.value.indexOf('|') + 1)) : Infinity);
      ord.set(k, this.s.versions(k)[0]?.ord ?? 0);
    }
    return [...keys].sort((a, b) => (at.get(a) === at.get(b) ? ord.get(a)! - ord.get(b)! || (a < b ? -1 : 1) : at.get(a)! - at.get(b)!));
  }
  there(keys: readonly string[] | undefined): string[] { return this.sorted((keys ?? []).filter((k) => this.val(k) !== null)); }

  /** The folders in each list (compounds and scheme pages of a section or scheme, sections under a section), in order. */
  lists(): Map<string, string[]> {
    const by = new Map<string, string[]>();
    for (const id of this.s.owners()) {
      const at = id ? this.shown(`${id}@in`)?.value : null;
      if (!at || this.where(id) === 'gone') continue;
      const p = placeOf(at);
      let list = p.list;
      if (list === '-') continue;
      if (id.startsWith('s-')) { if (list && !this.#inTree(list, id)) list = ''; } else if (list !== p.up) {
        // (the scheme it is in is gone, or in another section now)
        const up = this.shown(`${list}@in`)?.value;
        // (in the Trash with it, it is still in it)
        const at = up ? placeOf(up) : null;
        if (!at || this.where(list) === 'gone' || at.up !== p.up || (inTrash(at) && at.dir.split('/')[1] !== p.dir.split('/')[1])) list = p.up;
      }
      if (list || id.startsWith('s-')) add(by, spaceName(id, list), id);
    }
    for (const [space, ids] of by) by.set(space, this.sorted(ids.map((id) => id), (r) => { const v = this.shown(`${r.owner}@pos`)?.value; return v ? spaceName(r.owner, v.slice(0, v.indexOf('|'))) === space ? space : '' : ''; }));
    return by;
  }
  /** Whether a section is in the section tree, and not under `id`. */
  #inTree(up: string, id: string): boolean {
    const seen = new Set([id]);
    for (let k = up; k; ) {
      if (seen.has(k) || this.where(k) !== 'live') return false;
      seen.add(k);
      const list = placeOf(this.shown(`${k}@in`)!.value!).list;
      if (list === '-') return false;
      k = list;
    }
    return true;
  }

  get items(): Items { return (this.#items ??= this.build()); }
  /** The project's pieces. `also`: folders that are taken to be there, and files, of what form (what they held is still known). */
  build(also: ReadonlyMap<string, string> = new Map()): Items {
    const { s } = this, out: Items = new Map(), used = new Set<string>(), lists = this.lists();
    const shownLists = new Set<string>();
    const isThere = (id: string): boolean => also.has(id) || this.where(id) !== 'gone';
    for (const file of s.files()) {
      const id = ownerOf(`${file}#`), form = also.get(file) ?? this.form(file);
      if (form === null || !isThere(id)) continue;
      const before = out.size;
      if (form === 'text') out.set(file, { kind: 'text', value: this.text(file) });
      else if (form === 'json') this.#json(file, out, lists, shownLists);
      else out.set(file, { kind: 'blob', value: form });
      if (out.size > before) for (let up = id; up && !used.has(up);) { used.add(up); const at = this.shown(`${up}@in`)?.value; up = at ? placeOf(at).up : ''; }
    }
    // (an entry of the Trash is there for what is in it)
    const held = new Set<string>();
    for (const id of used) { const at = this.shown(`${id}@in`)?.value, p = at ? placeOf(at) : null; if (p && inTrash(p)) held.add(p.dir.split('/')[1]); }
    for (const k of out.keys()) if (k.startsWith(':trash/') && !k.endsWith('/entry.json')) held.add(k.split('/')[1]);
    for (const k of [...out.keys()]) if (/^:trash\/[^/]+\/entry\.json$/.test(k) && !held.has(k.split('/')[1])) out.delete(k);
    for (const id of used) {
      const at = this.shown(`${id}@in`)?.value;
      if (!at || this.where(id) === 'gone') continue;
      const p = placeOf(at), dir = `${p.up}:${p.dir}`;
      out.set(atKey(id), { kind: 'at', value: `${dir}${p.dir ? '/' : ''}${this.shown(`${id}@name`)?.value ?? id}` });
    }
    this.#exact(out);
    return out;
  }
  /** Pieces that someone had written another way. */
  #exact(out: Items): void {
    const done = new Set<string>();
    for (let i = this.s.entries.length - 1; i >= 0; i--) for (const [key, from, kind, to] of this.s.entries[i].exact ?? []) {
      if (done.has(key)) continue;
      const now = out.get(key);
      if ((now ? hashText(now.value) : null) !== from) continue;
      done.add(key);
      if (to === null) out.delete(key); else out.set(key, { kind, value: to });
    }
    const { start } = this.s;
    for (const [key, from, to] of oddIn(start)) if (!done.has(key)) {
      const now = out.get(key);
      if ((now ? hashText(now.value) : null) !== from) continue;
      if (to === null) out.delete(key); else out.set(key, start.get(key)!);
    }
  }
  text(file: string): string {
    if (isWhole(file)) return this.val(`${file}@p/w`) ?? '';
    return this.there(this.s.file(file)?.paras).map((k) => this.val(k)!).join('\n');
  }
  #json(file: string, out: Items, lists: ReadonlyMap<string, string[]>, done: Set<string>): void {
    const f = this.s.file(file)!;
    const order = (item: string): boolean => {
      done.add(item);
      if (item === TREE) {
        const build = (up: string): unknown[] => (lists.get(`tree/${up}`) ?? []).filter((id) => this.where(id) === 'live').map((id) => {
          const own = this.val(`${id}@node`), node: Record<string, unknown> = { id }, kids = build(id);
          if (own) { const x = parsePyJson(own) as Record<string, unknown>; for (const [k, y] of Object.entries(x)) define(node, k, y); copyFloats(x, node); }
          if (kids.length) node.children = kids;
          return node;
        });
        const v = build('');
        if (!v.length && this.val(item) === null) return false;
        out.set(item, { kind: 'tree', value: jsonText({}, 'section_tree', v) });
        return true;
      }
      const ids = lists.get(ownerOf(item)) ?? [];
      if (!ids.length && this.val(item) === null) return false;
      out.set(item, { kind: 'order', value: JSON.stringify(ids) });
      return true;
    };
    const put = (item: string): boolean => {
      const v = this.val(item), kids = f.kids.get(item), p = f.parts.get(item);
      if (v && !HOLDERS.includes(v)) { out.set(item, { kind: isRows(item, v) ? 'rows' : kindAt(item), value: v }); return true; }
      const kind = v ?? (kids ? (kids.some((k) => this.s.versions(`${k}@pos`).length) ? '@list' : '@obj') : null);
      if (kind === '@order' || kind === '@tree') return order(item);
      if (kind === '@lines' || kind === '@rows' || kind === '@thread') { out.set(item, this.whole(item, kind, p ?? {})); return true; }
      if (kind === '@list') {
        const l = this.there(kids);
        if (l.length) { out.set(`${item}@order`, { kind: 'order', value: JSON.stringify(l.map((k) => pathOf(k).at(-1)!)) }); for (const k of l) out.set(k, { kind: 'json', value: this.val(k)! }); return true; }
        if (v) out.set(item, { kind: 'json', value: jsonText({}, pathOf(item).at(-1) ?? '', []) });
        return !!v;
      }
      if (kind !== '@obj') return false;
      if (v) out.set(`${item}@obj`, { kind: 'obj', value: '{}' });
      let any = false;
      for (const k of kids ?? []) any = put(k) || any;
      if (any && !v) out.set(`${item}@obj`, { kind: 'obj', value: '{}' });
      return any || !!v;
    };
    put(`${file}#`);
    // (a list that began with what was put in it)
    const mine = file === ':project.json' ? TREE : ownerOf(`${file}#`) && LISTS.test(listKey(ownerOf(`${file}#`))) && listKey(ownerOf(`${file}#`)).startsWith(`${file}#`) ? listKey(ownerOf(`${file}#`)) : null;
    if (mine && !done.has(mine) && (mine !== TREE ? lists.get(ownerOf(mine))?.length : lists.get('tree/')?.length) && this.val(`${file}#`) !== null) order(mine);
  }
  /** The entries of a list without IDs, as texts. */
  lines(item: string, keys: readonly string[] = []): string[] {
    if (!isByRow(item)) return this.there(keys).map((k) => this.val(k)!);
    const out: string[] = [];
    for (const k of keys) { const t = this.val(k); if (t !== null) out[Number(regOf(k)!.part)] = t; }
    return Array.from(out, (t: string | undefined) => t ?? NO_ID);
  }
  /** A list without IDs, a table or a thread, as a piece. */
  whole(item: string, kind: string, p: Partial<Record<Reg['type'], string[]>> = this.s.file(regOf(item)!.file)?.parts.get(item) ?? {}): { kind: Kind; value: string } {
    const name = pathOf(item).at(-1) ?? '';
    if (kind === '@lines') return { kind: 'lines', value: jsonText({}, name, listFrom(this.lines(item, p.line))) };
    if (kind === '@thread') {
      const o: Record<string, unknown> = { replies: listFrom(this.there(p.reply).map((k) => this.val(k)!)) };
      const resolved = this.val(`${item}@resolved`), rest = this.val(`${item}@rest`);
      if (resolved) o.resolved = parsePyJson(resolved);
      if (rest) { const x = parsePyJson(rest) as object; for (const [k, y] of Object.entries(x)) define(o, k, y); copyFloats(x, o); }
      return { kind: 'thread', value: jsonText({}, name, o) };
    }
    const g = this.grid(item, p), head = this.val(`${item}@cols`);
    const cut = (l: string[]): string[] => { let n = l.length; while (n && l[n - 1] === '-') n--; return l.slice(0, n).map((x) => (x === '-' ? BLANK : x)); };
    const o: Record<string, unknown> = { rows: g.cells.map((r) => listFrom(cut(r))) };
    if (head === '@list') o.columns = listFrom(cut(g.cols.map((k) => this.val(k)!)));
    else if (head) { const h = jsonValue(head); o.columns = h.v; copyFloats(h.holder, o); }
    const n = (o.rows as unknown[][]).reduce((m, r) => Math.max(m, r.length), Array.isArray(o.columns) ? o.columns.length : 0), called = (k: string): string => regOf(k)!.part!;
    const ids: TableIds = { rows: g.rows.map(called), cols: g.cols.slice(0, n).map(called) };
    if (!isByPlace(ids)) o[IDS_KEY] = { ...ids, of: markOf(g.cells.map((r) => r.slice(0, n)), ids) };
    return { kind: 'rows', value: rowsText(o, o) };
  }
  /** A table's rows and columns, and its cells as they fit together. */
  grid(item: string, p: Partial<Record<Reg['type'], string[]>> = this.s.file(regOf(item)!.file)?.parts.get(item) ?? {}): { rows: string[]; cols: string[]; cells: string[][] } {
    const rows = this.there(p.row), cols = this.there(p.col);
    const size = rows.length * cols.length;
    // (cells that were deleted again say nothing: looked at only where there are many)
    this.#unsaid.set(item, Math.max(0, size - (size > MOST_UNSAID_CELLS / 10 ? (p.cell ?? []).filter((k) => this.val(k) !== null) : p.cell ?? []).length));
    let unsaid = 0;
    for (const n of this.#unsaid.values()) unsaid += n;
    if (unsaid > MOST_UNSAID_CELLS + (spelledOut.get(this.s.start) ?? 0)) throw new TooLargeError('The project’s tables are too large to put together.');
    const cells = rows.map((r) => cols.map((c) => this.val(`${item}@x/${regOf(r)!.part}/${regOf(c)!.part}`) ?? BLANK));
    fit(cells);
    return { rows, cols, cells };
  }
}
/** A row of the ID table without an ID of its own. */
export const NO_ID = oneText([''], 0);
const isLive = (v: Ver): boolean => v.value !== null && !inTrash(placeOf(v.value));
const num = (v: Ver): number => { const x = v.value?.startsWith('{') ? jsonValue(v.value).v : null; return typeof x === 'number' ? x : -Infinity; };

/** Joined cells cover empty ones, and an empty one is covered: cells joined while something was typed in one, or put between them, are not joined. */
function fit(cells: string[][]): void {
  const spans: [r: number, c: number, x: Record<string, unknown>, rows: number, cols: number][] = [];
  let holes = false;
  cells.forEach((row, r) => row.forEach((t, c) => {
    if (t === NONE) holes = true;
    if (!t.includes('span')) return;
    const x = (parsePyJson(t) as unknown[])[0];
    if (isObj(x) && (Number(x.colspan ?? 1) > 1 || Number(x.rowspan ?? 1) > 1)) spans.push([r, c, x, Math.max(1, Math.floor(Number(x.rowspan ?? 1)) || 1), Math.max(1, Math.floor(Number(x.colspan ?? 1)) || 1)]);
  }));
  if (!spans.length && !holes) return;
  const covered = new Set<string>();
  for (const [r, c, x, h, w] of spans) {
    const area: string[] = [];
    let ok = r + h <= cells.length && c + w <= cells[r].length;
    for (let i = r; ok && i < r + h; i++) for (let j = c; j < c + w; j++) if (i !== r || j !== c) { if (cells[i][j] !== NONE || covered.has(`${i},${j}`)) { ok = false; break; } area.push(`${i},${j}`); }
    if (ok) { for (const a of area) covered.add(a); continue; }
    const { colspan: _c, rowspan: _r, ...own } = x;
    copyFloats(x, own);
    cells[r][c] = oneText([own], 0);
  }
  if (holes) cells.forEach((row, r) => row.forEach((t, c) => { if (t === NONE && !covered.has(`${r},${c}`)) row[c] = BLANK; }));
}

/** The pieces of a project that Chemweave would write another way, as [piece, hash of that, what it is]. */
const odd = new WeakMap<Items, [string, string | null, string | null][]>(), busy = new WeakSet<Items>();
function oddIn(start: Items): [string, string | null, string | null][] {
  const had = odd.get(start);
  if (had) return had;
  if (busy.has(start)) return [];
  busy.add(start);
  const now = new State(start).items;
  busy.delete(start);
  const out = differences(now, start).map((k): [string, string | null, string | null] => [k, now.has(k) ? hashText(now.get(k)!.value) : null, start.get(k)?.value ?? null]);
  odd.set(start, out);
  return out;
}
/** The pieces that are not the same in two projects. */
export function differences(a: Items, b: Items): string[] {
  const out: string[] = [];
  for (const [k, it] of a) if (b.get(k)?.value !== it.value) out.push(k);
  for (const k of b.keys()) if (!a.has(k)) out.push(k);
  return out.sort();
}

export const newState = (items: Items): State => new State(items);
/** The project as one person has it before them: with their own versions of what waits for a decision. */
export const viewOf = (s: State, who: string): Items => s.view(who).items;

/** A version as text, to show: a file's or holder's contents, a folder's whole path. */
export function shownText(s: State, v: Ver | undefined): string | null {
  const t = v?.value ?? null;
  if (!v || t === null) return null;
  const view = s.view(v.entry?.who ?? null), r = v.reg;
  if (r.type === 'in') { const p = placeOf(t); return `${p.up}:${p.dir}${p.dir ? '/' : ''}${view.shown(`${r.owner}@name`)?.value ?? r.owner}`; }
  if (r.type === 'file' && t === 'text') return view.text(r.file);
  if (r.type === 'file' && t === 'json') return JSON.stringify([...view.build(new Map([[r.file, 'json']]))].filter(([k]) => fileKeyOf(k) === r.file).map(([, it]) => it.value));
  if (r.type === 'value' && ['@lines', '@rows', '@thread'].includes(t)) return view.whole(r.item, t).value;
  if (r.type === 'value' && t === '@list') return JSON.stringify(view.there(s.file(r.file)?.kids.get(r.item)).map((k) => jsonValue(view.val(k)!).v));
  return s.aliases.size ? view.renamed(t, r) : t;
}
/** The file that one side of a question is, of those kept in parts, and the project as whoever put it there has it (null: something else, or in nobody's). */
export function fileOfPut(s: State, [key, entry, text]: Put): { file: string; view: View } | null {
  const v = entry === null || text !== undefined ? undefined : s.version(key, entry);
  if (v?.reg.type !== 'file' || (v.value !== 'text' && v.value !== 'json')) return null;
  const { file } = v.reg, view = [v.entry?.who, v.origin.entry?.who, null].filter((x) => x !== undefined).map((x) => s.view(x)).find((x) => x.form(file) === v.value);
  return view ? { file, view } : null;
}
/** What one side of a question says, each piece by itself: of a file kept in parts, all that is in it. */
export function saidByPut(s: State, p: Put): string[] {
  const [key, entry, text] = p, of = fileOfPut(s, p), t = text ?? (entry === null ? null : s.version(key, entry)?.value);
  if (!of) return t ? [t] : [];
  return t === 'text' ? [of.view.text(of.file)] : [...of.view.build(new Map([[of.file, 'json']]))].filter(([k]) => fileKeyOf(k) === of.file).map(([, it]) => it.value);
}
/** The last version two others both came from. */
function baseOf(a: Ver, b: Ver): Ver | undefined {
  const seen = new Set<Ver>();
  let best: Ver | undefined;
  for (const left = [...a.over]; left.length;) { const v = left.pop()!; if (seen.has(v)) continue; seen.add(v); if ((replaces(b, v) || v === b) && (!best || v.ord > best.ord)) best = v; pushAll(left, v.over); }
  return best;
}

function conflictsOf(s: State): Conflict[] {
  const all = s.view(null), out: (Conflict & { ord: number })[] = [];
  const origin = (v: Ver): Pick<Conflict, 'who' | 'by' | 'entry'> => { const e = v.origin.entry ?? v.entry; return { who: e?.who ?? '', by: e?.by ?? '', entry: e?.id ?? '' }; };
  const put = (v: Ver): Put => [v.key, idOf(v)];
  const push = (c: Omit<Conflict, 'state' | 'decisions'>, ord: number): void => { out.push({ ...c, state: 'open', decisions: [], ord }); };
  const pair = (a: Ver, b: Ver): string => [idOf(a), idOf(b)].sort().join('+');
  const moved = new Map<string, { list: string; v: Ver; ids: string[]; pairs: string[]; accept: Put[]; reject: Put[] }>();
  /** Things of one save that moved in one list, together. */
  const move = (list: string, id: string, shown: Ver, v: Ver): void => {
    const k = `${list}|${idOf(v)}`, m = moved.get(k) ?? moved.set(k, { list, v, ids: [], pairs: [], accept: [], reject: [] }).get(k)!;
    m.ids.push(id); m.pairs.push(pair(shown, v)); m.accept.push(put(v)); m.reject.push(put(shown));
  };
  for (const key of s.regs()) {
    if (s.versions(key).length < 2) continue;
    const heads = all.heads(key);
    if (heads.length < 2) continue;
    const shown = all.shown(key), r = heads[0].reg;
    if (!shown || (FIRST.has(r.type) && r.type !== 'resolved') || (r.type === 'pos' && r.file) || (r.type === 'value' && kindAt(key) === 'quiet')) continue;
    if (r.owner && all.where(r.owner) === 'gone') continue;
    const says = (v: Ver): string | null => (r.type === 'resolved' && v.value !== null ? flagIn(v.value) : v.value), done = new Set([says(shown)]);
    for (const v of heads) {
      if (done.has(says(v))) continue;
      done.add(says(v));
      // (a row or column deleted by one: that is about the whole of it, below)
      if ((r.type === 'row' || r.type === 'col' || (r.type === 'resolved' && !says(shown))) && (v.value === null || shown.value === null)) continue;
      if (r.type === 'pos') {
        const list = shown.value?.slice(0, shown.value.indexOf('|'));
        if (v.value === null || v.value.slice(0, v.value.indexOf('|')) !== list || all.where(r.owner) !== 'live') continue;
        // (put in one place by two ways)
        const space = s.space(r, v.value), ids = all.lists().get(space) ?? [], t = s.tree(space), at = (x: Ver): number => t.at(x.value!.slice(x.value!.indexOf('|') + 1));
        const between = (id: string): boolean => { const p = all.shown(`${id}@pos`); if (id === r.owner || !p?.value) return false; const i = at(p); return i > Math.min(at(v), at(shown)) && i < Math.max(at(v), at(shown)); };
        if (ids.some(between)) move(r.owner.startsWith('s-') ? TREE : listKey(list!), r.owner, shown, v);
        continue;
      }
      if (r.type === 'in') {
        if (!isLive(v) || !isLive(shown)) continue;
        const [a, b] = [placeOf(shown.value!), placeOf(v.value!)];
        if (a.up === b.up && a.dir === b.dir) { move(r.owner.startsWith('s-') ? TREE : listKey(b.list === '-' ? a.up : b.list), r.owner, shown, v); continue; }
      }
      if (r.file && r.type !== 'file' && all.form(r.file) === null) continue;
      // (what it was in was deleted by someone who had both)
      if ((r.type === 'line' || r.type === 'cell' || r.type === 'reply' || r.type === 'resolved') && all.val(r.item) === null) continue;
      if (r.type === 'cell' && (all.val(`${r.item}@r/${r.part}`) === null || all.val(`${r.item}@c/${r.col}`) === null)) continue;
      const part = r.type === 'para' || r.type === 'line' || r.type === 'cell' || r.type === 'reply';
      push({ id: `${pair(shown, v)}|${key}`, kind: part ? 'part' : 'value', key: r.item, ...(part ? { part: r.col ? `${r.part}/${r.col}` : r.part } : {}), ...origin(v), base: shownText(s, baseOf(shown, v)), other: shownText(s, v), accept: [put(v)], reject: [put(shown)] }, v.ord);
    }
  }
  for (const m of moved.values()) {
    const at = m.accept.map(([k, e]) => s.version(k, e!)!), ids = m.list === TREE ? null : [...(all.lists().get(ownerOf(m.list)) ?? [])];
    // (the list as they have it)
    const theirs = s.view(m.v.entry?.who ?? null).lists();
    push({ id: `${m.pairs[0]}|${m.list}|order`, kind: 'order', key: m.list, ...origin(m.v), base: ids && JSON.stringify(ids), other: JSON.stringify(theirs.get(spaceName(m.ids[0], m.list === TREE ? placeOf(s.view(m.v.entry?.who ?? null).shown(`${m.ids[0]}@in`)?.value ?? ':|').list : ownerOf(m.list))) ?? m.ids), ids: m.ids, accept: m.accept, reject: m.reject }, at[0].ord);
  }
  for (const g of s.groups) {
    if (!g.contested) continue;
    if (g.kind === 'row') {
      const d = g.of[0], there = keptIn(g);
      if (!there || all.isTakenBack(d) || all.val(d.reg.item) !== '@rows' || (d.reg.owner && all.where(d.reg.owner) === 'gone') || all.form(d.reg.file) === null) continue;
      // (decided, or deleted by someone who had it all)
      if (s.versions(d.key).some((v) => v.ord > d.ord && !v.undo && !all.isTakenBack(v) && replaces(v, d))) continue;
      const { wins } = g, stay: Put = [d.key, idOf(there)];
      const c = { id: `${g.entry.id}|${d.key}|deleted`, kind: 'part' as const, key: d.reg.item, part: d.reg.part };
      // (everyone who changed it has their own)
      const theirs = new Map(g.touches.map((v) => [v.entry!.who, v]));
      if (wins) for (const [who, v] of theirs) { if (g.letGo.has(who)) continue; const text = lineText(s.view(who), d.reg, g.touches.filter((t) => t.entry!.who === who), g.d.about); push({ ...c, id: `${g.entry.id}+${who}|${d.key}|deleted`, ...origin(v), base: text, other: text, accept: [stay], reject: [put(d)] }, v.ord); }
      else push({ ...c, ...origin(d), base: lineText(all, d.reg, g.touches, g.d.about), other: null, accept: [put(d)], reject: [stay] }, g.ord);
      continue;
    }
    const mine = s.view(g.entry.who);
    // (what they put back since is not deleted by them any more)
    const of = g.of.filter((v) => mine.shown(v.key) === v);
    if (all.isQuiet(g) || !of.length) continue;
    const d = g.of[0];
    // (one who knew deleted it too: that one waits)
    if (s.versions(d.key).some((v) => v.ord > d.ord && v.group?.contested && replaces(v, d) && s.view(v.entry!.who).shown(d.key) === v)) continue;
    const form = d.value !== null && d.reg.type !== 'in';
    // (a field that was typed in, or flagged, again since, by someone who had the deletion: that is no part of it)
    const others = g.with.filter((v) => v.undo || v.reg.type !== 'value' || !s.versions(v.key).some((x) => !!x.entry && !x.undo && x.value !== null && !all.isTakenBack(x) && replaces(x, v)));
    const stays = (v: Ver): Put => { const x = all.shown(v.key); return x ? put(x) : [v.key, null, null]; };
    const names = [...new Set([...g.d.ids.filter((id) => all.isIn(id, of)), ...of.flatMap((v) => namesOf(v))])].sort();
    push({ id: `${g.entry.id}|${d.key}|deleted`, kind: form ? 'value' : 'deleted', key: d.reg.item, ...(({ who, by, id }) => ({ who, by, entry: id }))(g.entry), base: form ? shownText(s, all.shown(d.key)) : commentText(s, all, d.key), other: form ? d.value : null, ...(form ? {} : { ids: names }), accept: [...of, ...others].map((v) => (v.undo ? [v.key, null, null] : put(v))), reject: [...of, ...others].map(stays) }, g.ord);
  }
  for (const all2 of s.aliases.values()) {
    const got = all.reference(all2);
    for (const v of got?.clash ?? []) {
      const rest = v.key === all2[0] ? [] : [[v.key, null, `=${dec(all2[0].slice(REFS.length + 1))}`] satisfies Put];
      const theirs = together([v, ...got!.of.filter((x) => x !== v)].map((x) => x.value!)), o = { ...fieldsOf(theirs.text)!, id: dec(all2[0].slice(REFS.length + 1)) };
      push({ id: `${pair(got!.of[0], v)}|${all2[0]}`, kind: 'value', key: all2[0], ...origin(v), base: null, other: jsonText({}, '', o), accept: [[all2[0], null, jsonText({}, '', o)], ...rest], reject: [[all2[0], null, got!.text], ...rest] }, v.ord);
    }
  }
  checksOf(s, all, push, origin);
  // a decision stays with what it was about
  const open = new Map(out.map((c) => [c.id, c])), decided = new Map<string, Conflict & { ord: number }>();
  s.entries.forEach((e, ord) => {
    for (const d of e.decisions ?? []) {
      let c = decided.get(d.conflict);
      if (!c) decided.set(d.conflict, (c = { ...d.was, state: 'open', decisions: [], ord }));
      // (chosen where the two were the other way round)
      const flip = c.kind !== 'check' && c.accept.length > 0 && stable(c.accept[0]) === stable(d.was.reject[0]) && stable(c.accept[0]) !== stable(d.was.accept[0]);
      const choice = flip ? (d.choice === 'accept' ? 'reject' : 'accept') : d.choice;
      c.state = choice === 'accept' ? 'accepted' : 'rejected';
      c.decisions.push({ choice, by: e.by, at: e.at, who: e.who, entry: e.id, ...(d.note ? { note: d.note } : {}) });
    }
  });
  for (const c of out) {
    // the decisions its versions came from
    const from = new Set<string>();
    for (const [key, entry] of [...c.accept, ...c.reject]) {
      const v = entry === null ? undefined : s.version(key, entry);
      for (const left = v ? [v] : [], seen = new Set<Ver>(); left.length;) { const x = left.pop()!; if (seen.has(x)) continue; seen.add(x); if (x.entry?.decisions) from.add(x.entry.id); pushAll(left, x.over); }
    }
    const same = decided.get(c.id);
    for (const d of same?.decisions ?? []) from.add(d.entry);
    c.decisions = s.entries.filter((e) => from.has(e.id)).flatMap((e) => (e.decisions ?? []).filter((d) => d.conflict === c.id || d.was.key === c.key).map((d) => ({ choice: d.choice, by: e.by, at: e.at, who: e.who, entry: e.id, ...(d.note ? { note: d.note } : {}) })));
  }
  return [...out, ...[...decided.values()].filter((c) => !open.has(c.id))].sort((a, b) => a.ord - b.ord || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(({ ord: _, ...c }) => c);
}
/** The version of a row or column that is there when its deletion is not: what someone decided apart, or what it was. */
function keptIn(g: Group): Ver | undefined {
  const d = g.of[0], own = g.touches.find((v) => v.key === d.key);
  if (own?.value) return own;
  const seen = new Set<Ver>();
  let best: Ver | undefined;
  for (const left = [...(own?.undo?.over ?? own?.over ?? d.over)]; left.length;) { const v = left.pop()!; if (seen.has(v)) continue; seen.add(v); if (v.value !== null) { if (!best || v.ord > best.ord) best = v; } else pushAll(left, v.over); }
  return best;
}
/** What a comment (or the thread of one) and its answers say now, with what waits there: all that goes when it is deleted. Null: not a comment. */
function commentText(s: State, view: View, key: string): string | null {
  const thread = key.startsWith(':chemweave-flags.json#/threads/') ? key : threadOn(key);
  if (!thread) return null;
  const said = (k: string, read: (t: string) => unknown): unknown[] => view.heads(k).flatMap((v) => (v.value ? [read(v.value)] : [])), first = (t: string): unknown => (parsePyJson(t) as unknown[])[0];
  const l = [...said(flagOf(thread), (t) => jsonValue(t).v), ...said(`${thread}@resolved`, (t) => { const x = flagIn(t); return x ? first(x) : null; }), ...(s.file(fileKeyOf(thread))?.parts.get(thread)?.reply ?? []).flatMap((k) => said(k, first))];
  return JSON.stringify([...new Map(l.filter((x) => x !== null).map((x) => [JSON.stringify(x), x])).values()]);
}
/** A row's or column's cells as text, with what waits in one of them. */
function lineText(view: View, r: Reg, typed: readonly Ver[] = [], about: readonly string[] = []): string {
  const g = view.grid(r.item), i = (r.type === 'row' ? g.rows : g.cols).findIndex((k) => regOf(k)!.part === r.part);
  // (`typed`: also what they typed where they deleted the other way since, which is there for others while that waits)
  const more = typed.filter((v) => v.reg.type === 'cell' && view.val(v.key) === v.value && !(r.type === 'row' ? g.cols.includes(`${r.item}@c/${v.reg.col}`) : g.rows.includes(`${r.item}@r/${v.reg.part}`))).map((v) => v.value!);
  const others = (key: string): string[] => view.heads(key).filter((v) => !isBlank(v.value) && v.value !== view.val(key)).map((v) => v.value!);
  const waits = (r.type === 'row' ? g.cols : g.rows).flatMap((k) => { const at = regOf(k)!.part!; return others(r.type === 'row' ? `${r.item}@x/${r.part}/${at}` : `${r.item}@x/${at}/${r.part}`); });
  const own = i < 0 ? [] : r.type === 'row' ? g.cells[i] : g.cells.map((x) => x[i]);
  if (i >= 0) return JSON.stringify(listFrom([...about, ...own, ...more, ...waits].filter((x) => x !== '-')));
  const p = view.s.file(r.file)?.parts.get(r.item)?.cell ?? [];
  return JSON.stringify(listFrom([...about, ...p.filter((k) => { const c = regOf(k)!; return (r.type === 'row' ? c.part : c.col) === r.part; }).flatMap((k) => { const v = view.val(k); return [...(v === null || v === '-' ? [] : [v]), ...others(k)]; })]));
}
/** What lists and texts call something that was deleted: a folder's ID, or a file's name without its ending. */
function namesOf(v: Ver): string[] {
  const { reg } = v;
  if (reg.type === 'in') return [reg.owner];
  if (reg.type !== 'file') return [];
  const was = v.over.find((x) => x.value !== null)?.value ?? null;
  return filesOfForm(reg.file, was).map((n) => n.replace(/\.[^.]*$/, ''));
}
/** The names of the files one file register is. */
export function filesOfForm(file: string, form: string | null): string[] {
  if (form?.startsWith('[')) return (JSON.parse(form) as [string][]).map((x) => x[0]);
  const n = dec(file.slice(Math.max(file.lastIndexOf('/'), file.indexOf(':')) + 1));
  return [n];
}

/** A structure and data that were entered with another structure than the one there now. */
function checksOf(s: State, all: View, push: (c: Omit<Conflict, 'state' | 'decisions'>, ord: number) => void, origin: (v: Ver) => Pick<Conflict, 'who' | 'by' | 'entry'>): void {
  // (checked, unless someone said since that it is not)
  const done = new Set<string>();
  for (const e of s.entries) for (const d of e.decisions ?? []) for (const p of d.was.pairs ?? []) if (d.choice === 'accept') done.add(p.join('|')); else done.delete(p.join('|'));
  for (const id of s.owners()) {
    if (!id.startsWith('c-') || s.versions(structureOf(id)).length < 1 || all.where(id) !== 'live') continue;
    const m = all.shown(structureOf(id));
    if (!m || m.value === null) continue;
    const pairs: [string, string][] = [], vers: Ver[] = [];
    for (const key of toldBy(s, id)) {
      const d = all.shown(key);
      if (!d?.value?.startsWith('{')) continue;
      // (a field just added, with nothing in it yet, is no data)
      if (neverSaid(key, d.origin)) continue;
      if (matches(s, m.origin, d.origin) || done.has(`${idOf(m.origin)}|${key} ${idOf(d.origin)}`)) continue;
      pairs.push([idOf(m.origin), `${key} ${idOf(d.origin)}`]); vers.push(d.origin);
    }
    if (!pairs.length) continue;
    const last = [m.origin, ...vers].reduce((a, b) => (b.ord > a.ord ? b : a));
    push({ id: `${id}|${hashText(stable(pairs))}|check`, kind: 'check', key: `${id}:structure.*`, ...origin(last), base: null, other: null, ids: [id], accept: [], reject: [], pairs }, last.ord);
  }
  // comments that were answered by someone who did not know that they were resolved
  for (const [item, parts] of s.file(':chemweave-flags.json')?.parts ?? []) {
    const closed = all.val(item) === '@thread' ? all.shown(`${item}@resolved`) : undefined;
    if (!closed?.value || !closed.entry) continue;
    const got = (parts.reply ?? []).flatMap((k) => { const v = all.shown(k); return v?.value && apart(v.entry, closed.entry) && !done.has(`${idOf(closed)}|${k} ${idOf(v)}`) ? [v] : []; });
    if (!got.length) continue;
    const pairs = got.map((v): [string, string] => [idOf(closed), `${v.key} ${idOf(v)}`]), last = [closed, ...got].reduce((a, b) => (b.ord > a.ord ? b : a));
    push({ id: `${item}|${hashText(stable(pairs))}|check`, kind: 'check', key: item, ...origin(last), base: null, other: null, accept: [], reject: [], pairs }, last.ord);
  }
  for (const f of s.files()) for (const [item, parts] of s.file(f)!.parts) if (parts.cell && all.val(item) === '@rows') for (const l of renamedIn(s, all, item, parts.cell)) {
    const got = l.filter(([m, v]) => !done.has(`${idOf(m.origin)}|${v.key} ${idOf(v.origin)}`));
    if (!got.length) continue;
    const pairs = got.map(([m, v]): [string, string] => [idOf(m.origin), `${v.key} ${idOf(v.origin)}`]), last = got.flat().map((v) => v.origin).reduce((a, b) => (b.ord > a.ord ? b : a)), key = got[0][0].key;
    push({ id: `${key}|${hashText(stable(pairs))}|check`, kind: 'check', key, ...origin(last), base: null, other: null, accept: [], reject: [], pairs }, last.ord);
  }
}
/**
 * The rows and columns of a table that someone made another one, by typing over what says which
 * it is, each with what someone else, who had not seen that, typed in it: is that of this one, or
 * of the one it was?
 */
function renamedIn(s: State, all: View, item: string, cells: readonly string[]): [name: Ver, typed: Ver][][] {
  const rows = new Map<string, Ver[]>(), cols = new Map<string, Ver[]>();
  const put = (m: Map<string, Ver[]>, k: string, v: Ver): void => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
  for (const k of cells) { const v = all.shown(k); if (v?.origin.entry && v.value !== null) { put(rows, v.reg.part!, v); put(cols, v.reg.col!, v); } }
  const isTwo = (l: readonly Ver[]): boolean => l.some((v) => v.origin.entry!.who !== l[0].origin.entry!.who);
  if (![...rows.values()].some(isTwo) && ![...cols.values()].some(isTwo)) return [];
  const g = all.grid(item), t = all.val(item.replace(/rows$/, 'header_rows')), x = t === null ? 1 : Number(jsonValue(t).v), heads = Number.isFinite(x) ? Math.max(0, Math.floor(x)) : 1;
  const name = (k: string): string => regOf(k)!.part!, rowAt = new Map(g.rows.map((k, i) => [name(k), i])), colAt = new Map(g.cols.map((k, i) => [name(k), i]));
  // (what says it now, and what said it before anyone changed it)
  const first = (r: string, c: string): string => s.versions(`${item}@x/${r}/${c}`)[0]?.value ?? BLANK;
  const names = [...new Set([...namesIn(g.cells, heads), ...namesIn(g.rows.map((r) => g.cols.map((c) => first(name(r), name(c)))), heads)])];
  /** What a cell said when `v` was typed. */
  const saidTo = (v: Ver, key: string): string | null => {
    let was: Ver | undefined = all.shown(key)?.origin;
    while (was?.entry && !hasSeen(v.origin.entry!, was.entry)) was = was.over[0];
    return was?.value ?? null;
  };
  const isTyped = (v: Ver): boolean => !saySame(v.origin.over[0]?.value ?? null, v.value), isApart = (m: Ver, v: Ver): boolean => m !== v && apart(v.origin.entry, m.origin.entry);
  const out: [Ver, Ver][][] = [];
  for (const [r, l] of rows) {
    if ((rowAt.get(r) ?? -1) < heads || !isTwo(l)) continue;
    const keys = names.map((c) => `${item}@x/${r}/${name(g.cols[c])}`), now = keys.map((k) => all.val(k)), got: [Ver, Ver][] = [];
    for (const v of l) if (colAt.has(v.reg.col!) && isTyped(v)) {
      const was = keys.map((k) => saidTo(v, k));
      // (put in another column, it says the same)
      if (saySameAll(was, now)) continue;
      for (const m of l) if (isApart(m, v)) { const i = keys.indexOf(m.key); if (i >= 0 && !saySame(was[i], now[i]) && !(keys.includes(v.key) && v.key < m.key)) got.push([m, v]); }
    }
    if (got.length) out.push(got);
  }
  for (const [c, l] of cols) {
    if (!colAt.has(c) || !isTwo(l)) continue;
    const at = (v: Ver): number => rowAt.get(v.reg.part!) ?? -1;
    // (a heading that is only added to is of the same column)
    const got = l.filter((m) => at(m) >= 0 && at(m) < heads).flatMap((m) => l.filter((v) => at(v) >= heads && isApart(m, v) && isTyped(v) && isOtherHeading(saidTo(v, m.key), m.value)).map((v): [Ver, Ver] => [m, v]));
    if (got.length) out.push(got);
  }
  return out;
}
/** Whether the text of a field of a compound, or of an entry of its list, is what an added one starts with: nothing, or its ready-made choices (an adduct, a unit). */
function saysNothing(key: string, text: string): boolean {
  const { v } = jsonValue(text), [, name, entry] = pathOf(key);
  const none = (x: unknown): boolean => x === null || (typeof x === 'string' && !x.trim());
  if (none(v) || (Array.isArray(v) && !v.length)) return true;
  if (!isObj(v)) return false;
  if (entry !== undefined) return name === 'nmr' && Object.keys(v).every((k) => none(v[k]) || k === 'id' || k === 'nucleus');
  const def = ALL_FIELDS.get(name), first = def && emptyValue(def);
  return Object.keys(v).every((k) => none(v[k]) || (isObj(first) && k in first && v[k] === first[k]));
}
/** Whether a field says nothing in this version nor in any before it (one that was a list or object of parts, "@list" or "@obj", said something: its parts are elsewhere). */
function neverSaid(key: string, last: Ver): boolean {
  const seen = new Set([last]);
  // bounded: each version is looked at once
  for (const v of seen) { if (v.value !== null && (!v.value.startsWith('{') || !saysNothing(key, v.value))) return false; for (const x of v.over) seen.add(x); }
  return true;
}
/** The registers of a compound's data that goes with its structure. */
export function toldBy(s: State, id: string): string[] {
  const values = s.file(`${id}:compound.json`)?.values ?? [];
  return values.filter((k) => { const p = pathOf(k); return p[0] === 'values' && TOLD.includes(p[1]); }).sort();
}
/** Whether data was entered with this structure there, or the structure drawn with that data there. */
function matches(s: State, m: Ver, d: Ver): boolean {
  if (m.entry === d.entry) return true;
  // (but not one entered apart from the structure, by an older version of Chemweave that doesn't note it)
  if (!d.on && TOLD_LATER.includes(pathOf(d.key)[1]) && !apart(m.entry, d.entry)) return true;
  const same = (id: string, key: string, v: Ver): boolean => { const x = s.version(key, id); return x === v || (!!x && x.value === v.value); };
  if (d.on ? d.on.some((id) => same(id, m.key, m)) : !d.entry && !m.entry) return true;
  return (m.on ?? []).some((x) => { const i = x.lastIndexOf(' '); return x.slice(0, i) === d.key && same(x.slice(i + 1), d.key, d); });
}
/** What a structure or data that is saved now goes with. */
export function goesWith(view: View, key: string): string[] | undefined {
  const r = regOf(key)!;
  if (!r.owner.startsWith('c-')) return undefined;
  if (key === structureOf(r.owner)) return toldBy(view.s, r.owner).flatMap((k) => { const v = view.shown(k); return v?.value?.startsWith('{') ? [`${k} ${idOf(v.origin)}`] : []; });
  if (r.type !== 'value' || r.file !== `${r.owner}:compound.json` || pathOf(key)[0] !== 'values' || !TOLD.includes(pathOf(key)[1])) return undefined;
  const v = view.shown(structureOf(r.owner));
  return v && v.value !== null ? [idOf(v.origin)] : [];
}
export { idOf };
