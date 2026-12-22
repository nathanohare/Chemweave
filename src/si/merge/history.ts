// The history of an SI project that several people change: every save of every person, kept in
// the project itself (chemweave-history.json, and the pictures it needs in chemweave-history/),
// so that a project file has its versions and its waiting conflicts with it wherever it goes.
//
//   {"version": 1, "start": "<which history this is>",
//    "origin": {<piece>: [kind, value] or null},   what each piece ever changed was at the start
//    "entries": [{id, n, who, by, at, saw, changes, decisions?, restored?}, …]}
//
// The project as it is now is always what its entries make of the start (engine.ts), so two
// copies of a project that went apart are put together by putting their entries in one order:
// the ones both have first, as they are, then the others by when they were made after what.
//
// A file that was replaced is kept for going back to when it is at most KEEP_MOST bytes. One
// that waits in an open conflict is kept whatever its size.


import { apply, changesBetween, newState, viewOf, type Change, type Decision, type Entry, type State } from './engine';
import { HISTORY_DIR, HISTORY_FILE, hashOf, itemsOf, type Blobs, type BlobValue, type Files, type Item, type Items, type Kind } from './items';

export const HISTORY_VERSION = 1;
/** The largest replaced file the history keeps (1 MB). */
export const KEEP_MOST = 1024 * 1024;
const FILES_DIR = `${HISTORY_DIR}/files/`;

/** Who makes an entry: this working copy's own ID, the person's name, and the time. */
export interface Author { who: string; by: string; at: string }

const byKey = <T>(a: [string, T], b: [string, T]): number => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
const contentHash = (items: Items): string => hashOf(new TextEncoder().encode(JSON.stringify([...items].sort(byKey).map(([k, it]) => [k, it.value]))));

/** An SI project with its history: `start` says which history it is, so two are never mixed. */
export interface History { start: string; state: State }

/** A new history, starting with the project as it is (the same for everyone who starts with the same project). */
export const newHistory = (items: Items): History => ({ start: contentHash(items), state: newState(items) });

/** The pieces as they were at the start. */
function startOf(s: State): Items {
  const items: Items = new Map(s.items);
  for (const [k, it] of s.origin) if (it) items.set(k, it); else items.delete(k);
  return items;
}

/** The project after its first `count` entries. */
export function stateAt(s: State, count: number): State {
  const t = newState(startOf(s));
  for (const e of s.entries.slice(0, count)) apply(t, e);
  return t;
}

const seqOf = (id: string): number => Number(id.slice(id.lastIndexOf('.') + 1));
/** How many entries of each person a state has. */
export function seenIn(s: State): Record<string, number> {
  const out: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const e of s.entries) out[e.who] = Math.max(out[e.who] ?? 0, seqOf(e.id));
  return out;
}

/** Add an entry of `me` with these changes or decisions, and apply it. */
export function addEntry(s: State, me: Author, what: { changes?: Change[]; decisions?: Decision[]; restored?: number }): Entry {
  const saw = seenIn(s);
  const e: Entry = { id: `${me.who}.${(saw[me.who] ?? 0) + 1}`, n: 1 + s.entries.reduce((m, x) => Math.max(m, x.n), 0), who: me.who, by: me.by, at: me.at, saw: Object.fromEntries(Object.entries(saw).filter(([w]) => w !== me.who)), changes: what.changes ?? [] };
  if (what.decisions?.length) e.decisions = what.decisions;
  if (what.restored !== undefined) e.restored = what.restored;
  apply(s, e);
  return e;
}

/** Record what `me` changed: `now` is the project as they have it, compared with it as they saw it (null: nothing changed). */
export function record(s: State, me: Author, now: Items): Entry | null {
  const changes = changesBetween(viewOf(s, me.who), now);
  return changes.length ? addEntry(s, me, { changes }) : null;
}

const later = (a: Entry, b: Entry): number => a.n - b.n || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Add entries other people made. One made after an entry that is not here yet (its file has not
 * arrived) is given back in `waiting`, to try again later.
 */
export function addEntries(s: State, entries: readonly Entry[]): { added: Entry[]; waiting: Entry[] } {
  const have = new Set(s.entries.map((e) => e.id)), seen = seenIn(s);
  const added: Entry[] = [];
  let left = [...new Map(entries.filter((e) => !have.has(e.id)).map((e) => [e.id, e])).values()].sort(later);
  for (let more = true; more;) {
    more = false;
    const next: Entry[] = [];
    for (const e of left) {
      const ready = seqOf(e.id) === (seen[e.who] ?? 0) + 1 && Object.entries(e.saw).every(([w, n]) => (seen[w] ?? 0) >= n);
      if (!ready) { next.push(e); continue; }
      apply(s, e);
      seen[e.who] = seqOf(e.id);
      added.push(e);
      more = true;
    }
    left = next;
  }
  return { added, waiting: left };
}

export class OtherHistoryError extends Error {}

/** `mine` brought up to the shared project: its entries as it has them, then mine that it doesn't have yet. */
export function onto(shared: History, mine: History): { history: History; waiting: Entry[] } {
  if (shared.start !== mine.start) throw new OtherHistoryError('These two projects do not share a history.');
  const state = stateAt(shared.state, shared.state.entries.length);
  const { waiting } = addEntries(state, mine.state.entries);
  return { history: { start: shared.start, state }, waiting };
}

/** Two copies of a project put together: the same result whichever of them is `a`. */
export function combine(a: History, b: History): History {
  if (a.start !== b.start) throw new OtherHistoryError('These two projects do not share a history.');
  let same = 0;
  while (same < a.state.entries.length && a.state.entries[same]?.id === b.state.entries[same]?.id) same++;
  // (one is only further along)
  const [short, long] = a.state.entries.length <= b.state.entries.length ? [a.state, b.state] : [b.state, a.state];
  const rest = new Map([...a.state.entries.slice(same), ...b.state.entries.slice(same)].map((e) => [e.id, e]));
  const all = same === short.entries.length ? long.entries : [...a.state.entries.slice(0, same), ...[...rest.values()].sort(later)];
  const items = startOf(a.state);
  for (const [k, it] of b.state.origin) if (it) items.set(k, it); else items.delete(k);
  const s = newState(items);
  for (const e of all) apply(s, e);
  return { start: a.start, state: s };
}

const hashesIn = (kind: Kind, value: string | null): BlobValue => (kind === 'blob' && value !== null ? (JSON.parse(value) as BlobValue) : []);

/** The files the history needs that the project itself doesn't hold: replaced ones up to KEEP_MOST, and all that wait in a conflict. */
export function keptFiles(s: State): Set<string> {
  const now = new Set<string>(), out = new Set<string>();
  for (const it of s.items.values()) for (const [, h] of hashesIn(it.kind, it.value)) now.add(h);
  const small = (kind: Kind, v: string | null): void => { for (const [, h, size] of hashesIn(kind, v)) if (size <= KEEP_MOST) out.add(h); };
  for (const it of s.origin.values()) if (it) small(it.kind, it.value);
  for (const e of s.entries) for (const c of e.changes) { small(c.kind, c.before); small(c.kind, c.after); }
  for (const c of s.conflicts) {
    if (c.state !== 'open') continue;
    const e = s.entries.find((x) => x.id === c.entry);
    const kind = c.changes ? null : e?.changes.find((x) => x.key === c.key)?.kind;
    if (kind) for (const [, h] of hashesIn(kind, c.other)) out.add(h);
    for (const x of c.changes ?? []) for (const [, h] of hashesIn(x.kind, x.after)) out.add(h);
  }
  for (const h of now) out.delete(h);
  return out;
}

/** The changes that put the project back to its version `count` (after that many entries). `missing`: files that were not kept, which stay as they are now. */
export function restoring(s: State, count: number, blobs: Blobs): { changes: Change[]; missing: string[] } {
  const missing: string[] = [];
  const changes = changesBetween(s.items, stateAt(s, count).items).filter((c) => {
    const gone = hashesIn(c.kind, c.after).filter(([, h]) => !blobs.has(h));
    missing.push(...gone.map(([name]) => name));
    return !gone.length;
  });
  return { changes, missing };
}

/** The history's files, to put in the project beside its own. */
export function historyFiles(h: History, blobs: Blobs): Files {
  const out: Files = new Map();
  const s = h.state;
  const origin = [...s.origin].sort(byKey).map(([k, it]) => [k, it ? [it.kind, it.value] : null]);
  // (origin as pairs in the file: a piece's name can be anything a file's name can)
  out.set(HISTORY_FILE, new TextEncoder().encode(JSON.stringify({ version: HISTORY_VERSION, start: h.start, origin, entries: s.entries }) + '\n'));
  for (const hash of [...keptFiles(s)].sort()) { const b = blobs.get(hash); if (b) out.set(FILES_DIR + hash, b); }
  return out;
}

/** A project's files without its history (Save a Copy Without History; and before writing a new one). */
export const withoutHistory = (files: Files): Files => new Map([...files].filter(([p]) => p !== HISTORY_FILE && !p.startsWith(HISTORY_DIR + '/')));

const KINDS = new Set<Kind>(['at', 'json', 'quiet', 'obj', 'order', 'lines', 'rows', 'tree', 'thread', 'text', 'blob']);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isKind = (v: unknown): v is Kind => KINDS.has(v as Kind);

/** Values that are read as JSON when they are merged must be JSON (a hand-edited or damaged history). */
function readable(kind: Kind, v: string | null): boolean {
  if (v === null || kind === 'text' || kind === 'at') return true;
  try {
    const x: unknown = JSON.parse(v);
    if (kind === 'order') return Array.isArray(x) && x.every(isText);
    if (kind === 'blob') return Array.isArray(x) && x.every((f) => Array.isArray(f) && isText(f[0]) && isText(f[1]) && isCount(f[2]));
    return isObj(x);
  } catch { return kind !== 'order' && kind !== 'blob' && /\b(NaN|Infinity)\b/.test(v); }
}

/** An entry as read from a file; null when it is not one. */
export function readEntry(v: unknown): Entry | null {
  if (!isObj(v) || !isText(v.id) || !isText(v.who) || !v.who || !isCount(v.n) || !isObj(v.saw) || !Array.isArray(v.changes)) return null;
  if (v.id !== `${v.who}.${seqOf(v.id)}` || !(seqOf(v.id) >= 1) || !Object.values(v.saw).every(isCount)) return null;
  const changes: Change[] = [];
  for (const c of v.changes) {
    if (!isObj(c) || !isText(c.key) || !isKind(c.kind) || !(c.before === null || isText(c.before)) || !(c.after === null || isText(c.after))) return null;
    if (!readable(c.kind, c.before) || !readable(c.kind, c.after)) return null;
    changes.push({ key: c.key, kind: c.kind, before: c.before, after: c.after });
  }
  const e: Entry = { ...v, id: v.id, n: v.n, who: v.who, by: isText(v.by) ? v.by : '', at: isText(v.at) ? v.at : '', saw: v.saw as Record<string, number>, changes };
  delete e.decisions;
  if (Array.isArray(v.decisions)) e.decisions = v.decisions.filter((d): d is Decision => isObj(d) && isText(d.conflict) && (d.choice === 'accept' || d.choice === 'reject') && (d.note === undefined || isText(d.note)) && (d.key === undefined || isText(d.key)) && (d.picked === undefined || d.picked === null || isText(d.picked)));
  if (!isCount(v.restored)) delete e.restored;
  return e;
}

/** `newer`: made by a newer Chemweave; `damaged`: it can't be read. Either way it must not be written over. */
export class HistoryError extends Error { constructor(readonly why: 'newer' | 'damaged', message: string) { super(message); } }

export interface OpenedHistory {
  history: History;
  blobs: Blobs;
  /** Whether the project had a history (false: a new one was started). */
  had: boolean;
  /** Pieces that were changed without the history knowing (by hand, or by another program): recorded as an entry with no name. */
  outside: Entry | null;
}

/** A project's history, from its files (a new one when it has none). */
export function openHistory(files: Files): OpenedHistory {
  const { items, blobs } = itemsOf(files);
  const raw = files.get(HISTORY_FILE);
  for (const [p, b] of files) if (p.startsWith(FILES_DIR)) { const h = hashOf(b); if (p === FILES_DIR + h) blobs.set(h, b); }
  if (!raw) return { history: newHistory(items), blobs, had: false, outside: null };
  let v: unknown;
  try { v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { v = null; }
  const damaged = (): never => { throw new HistoryError('damaged', 'The project’s history cannot be read.'); };
  if (!isObj(v)) return damaged();
  if (isCount(v.version) && v.version > HISTORY_VERSION) throw new HistoryError('newer', 'The project’s history was made by a newer version of Chemweave.');
  if (v.version !== HISTORY_VERSION || !isText(v.start) || !Array.isArray(v.origin) || !Array.isArray(v.entries)) return damaged();
  const start: Items = new Map(items);
  for (const o of v.origin as unknown[]) {
    if (!Array.isArray(o) || !isText(o[0])) return damaged();
    const it = o[1] as unknown;
    if (it === null) start.delete(o[0]);
    else if (Array.isArray(it) && isKind(it[0]) && isText(it[1]) && readable(it[0], it[1])) start.set(o[0], { kind: it[0], value: it[1] } satisfies Item);
    else return damaged();
  }
  const entries = (v.entries as unknown[]).map(readEntry);
  if (entries.some((e) => !e) || new Set(entries.map((e) => e!.id)).size !== entries.length) return damaged();
  const state = newState(start);
  for (const e of entries) apply(state, e!);
  const changes = changesBetween(state.items, items);
  // (the same entry on every computer that opens this file, so it is not one change made twice)
  const outside = changes.length ? addEntry(state, { who: `outside-${hashOf(new TextEncoder().encode(JSON.stringify([state.entries.length, changes]))).slice(0, 16)}`, by: '', at: '' }, { changes }) : null;
  return { history: { start: v.start, state }, blobs, had: true, outside };
}

