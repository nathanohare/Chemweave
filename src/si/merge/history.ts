// The history of an SI project that several people change: every save of every person, kept in
// the project itself (chemweave-history.json, and the pictures it needs in chemweave-history/),
// so that a project file has its versions and its waiting conflicts with it wherever it goes.
//
//   {"version": 1, "id": "<which history this is>",
//    "start": [[<piece>, kind, value], …],         the whole project before the first entry
//    "entries": [{id, n, who, by, at, saw, changes, decisions?, restored?}, …],
//    "ranks": [1, 2, …]}                           each entry's place in the shared project
//
// The project as it is now is always what its entries make of the start (engine.ts), so two
// copies of a project that went apart are put together by putting their entries in one order.
// That order is worked out from the entries alone, never from how they got here: first the ones
// the shared project has, by the place (rank) they got when they were first written into it, then
// the others by when they were made after what. Two copies written at the same moment can give an
// entry two ranks; the lower one counts. So every computer with the same entries has the same
// project, and what reached the shared project first stays first.
//
// A file that was replaced is kept for going back to when it is at most KEEP_MOST bytes. One
// that waits in an open conflict is kept whatever its size.


import { SNAPSHOTS_DIR } from '../snapshot';
import { apply, changesBetween, decisionOn, newState, viewOf, type Change, type Conflict, type Decision, type Entry, type State } from './engine';
import { HISTORY_DIR, HISTORY_FILE, hashOf, isPiece, itemsOf, jsonValue, type Blobs, type BlobValue, type Files, type Item, type Items, type Kind } from './items';

export const HISTORY_VERSION = 1;
/** The largest replaced file the history keeps (1 MB). */
export const KEEP_MOST = 1024 * 1024;
const FILES_DIR = `${HISTORY_DIR}/files/`;

/** Who makes an entry: this working copy's own ID, the person's name, and the time. */
export interface Author { who: string; by: string; at: string }

const byKey = <T>(a: [string, T], b: [string, T]): number => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
const contentHash = (items: Items): string => hashOf(new TextEncoder().encode(JSON.stringify([...items].sort(byKey).map(([k, it]) => [k, it.value]))));

/** An SI project with its history: `id` says which history it is, so two are never mixed. `ranks`: the places the shared project gave its entries. */
export interface History { id: string; state: State; ranks: Map<string, number> }

/** A new history, starting with the project as it is (the same for everyone who starts with the same project). */
export const newHistory = (items: Items): History => ({ id: contentHash(items), state: newState(items), ranks: new Map() });

/** The project after its first `count` entries. */
export function stateAt(s: State, count: number): State {
  const t = newState(s.start);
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
export function addEntry(s: State, me: Author, what: { changes?: Change[]; decisions?: Decision[]; restored?: string }): Entry {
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

export class OtherHistoryError extends Error {}
/** Two different entries with one ID: a working copy that was copied, or put back from a backup, and went on as the same one. Neither may be dropped: the one that is opened again needs a new `who`. */
export class SameEntryError extends Error {}

/**
 * Add entries (and ranks) to a history. One made after an entry that is not here yet (its file
 * has not arrived) is given back in `waiting`, to try again later.
 */
export function addEntries(h: History, entries: readonly Entry[], ranks: ReadonlyMap<string, number> = new Map()): { added: Entry[]; waiting: Entry[] } {
  const have = new Map(h.state.entries.map((e) => [e.id, e])), seen = seenIn(h.state);
  const fresh = new Map<string, Entry>();
  for (const e of entries) {
    const was = have.get(e.id) ?? fresh.get(e.id);
    if (!was) fresh.set(e.id, e);
    else if (was !== e && contentOf(was) !== contentOf(e)) throw new SameEntryError('Two copies of this project saved different changes under one name.');
  }
  const added: Entry[] = [];
  let left = [...fresh.values()].sort(later);
  for (let more = true; more;) {
    more = false;
    const next: Entry[] = [];
    for (const e of left) {
      const ready = seqOf(e.id) === (seen[e.who] ?? 0) + 1 && Object.entries(e.saw).every(([w, n]) => (seen[w] ?? 0) >= n);
      if (!ready) { next.push(e); continue; }
      seen[e.who] = seqOf(e.id);
      added.push(e);
      more = true;
    }
    left = next;
  }
  const all = [...h.state.entries, ...added], known = new Set(all.map((e) => e.id));
  for (const [id, n] of ranks) if (known.has(id)) h.ranks.set(id, Math.min(n, h.ranks.get(id) ?? Infinity));
  const rank = (e: Entry): number => h.ranks.get(e.id) ?? Infinity;
  all.sort((a, b) => (rank(a) === rank(b) ? later(a, b) : rank(a) - rank(b)));
  const further = h.state.entries.every((e, i) => all[i] === e);
  const s = further ? h.state : newState(h.state.start);
  for (const e of further ? all.slice(s.entries.length) : all) apply(s, e);
  h.state = s;
  return { added, waiting: left };
}
/** An entry as text, whatever the order its fields were read in. */
const contentOf = (e: Entry): string => JSON.stringify([e.n, e.who, Object.entries(e.saw).sort(byKey), e.changes.map((c) => [c.key, c.kind, c.before, c.after]), (e.decisions ?? []).map((d) => [d.conflict, d.choice, d.note ?? '', d.key, d.entry, d.picked ?? null, d.against ?? null]), e.restored ?? null]);

/** Two copies of a project put together: the same result whichever of them is `a`, and in whatever order several are. */
export function combine(a: History, b: History): History {
  if (a.id !== b.id) throw new OtherHistoryError('These two projects do not share a history.');
  const h: History = { id: a.id, state: newState(a.state.start), ranks: new Map(a.ranks) };
  addEntries(h, [...a.state.entries, ...b.state.entries], b.ranks);
  return h;
}

/** Give the entries that have none their place in the shared project: done by whoever writes the shared project file, just before. */
export function rankAll(h: History): History {
  let top = 0;
  for (const n of h.ranks.values()) top = Math.max(top, n);
  for (const e of h.state.entries) if (!h.ranks.has(e.id)) h.ranks.set(e.id, ++top);
  return h;
}

const hashesIn = (kind: Kind, value: string | null): BlobValue => (kind === 'blob' && value !== null ? (JSON.parse(value) as BlobValue) : []);

/** The files the history needs that the project itself doesn't hold: replaced ones up to KEEP_MOST, and all that wait in a conflict. */
export function keptFiles(s: State): Set<string> {
  const now = new Set<string>(), out = new Set<string>();
  for (const it of s.items.values()) for (const [, h] of hashesIn(it.kind, it.value)) now.add(h);
  const small = (kind: Kind, v: string | null): void => { for (const [, h, size] of hashesIn(kind, v)) if (size <= KEEP_MOST) out.add(h); };
  for (const it of s.start.values()) small(it.kind, it.value);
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

/** The files (by name) that taking a conflict's version, or going back on that, needs and that were not kept: it can't be done then. */
export function missingFor(s: State, c: Conflict, choice: 'accept' | 'reject', blobs: Blobs): string[] {
  const t = stateAt(s, s.entries.length), same = t.conflicts.find((x) => x.id === c.id);
  if (!same) return [];
  addEntry(t, { who: 'try', by: '', at: '' }, { decisions: [decisionOn(t, same, choice)] });
  return changesBetween(s.items, t.items).flatMap((x) => hashesIn(x.kind, x.after)).filter(([, h]) => !blobs.has(h)).map(([name]) => name);
}

/** The changes that put the project back to its version `count` (after that many entries), for addEntry with `restored`. `missing`: files that were not kept, which stay as they are now. Zipped snapshots stay too. */
export function restoring(s: State, count: number, blobs: Blobs): { changes: Change[]; missing: string[] } {
  const missing: string[] = [];
  const changes = changesBetween(s.items, stateAt(s, count).items).filter((c) => {
    if (c.key.startsWith(`:${SNAPSHOTS_DIR}/`)) return false;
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
  const start = [...s.start].sort(byKey).map(([k, it]) => [k, it.kind, it.value]);
  out.set(HISTORY_FILE, new TextEncoder().encode(JSON.stringify({ version: HISTORY_VERSION, id: h.id, start, entries: s.entries, ranks: s.entries.map((e) => h.ranks.get(e.id) ?? null) }) + '\n'));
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
    if (kind === 'order' || kind === 'blob') {
      const x: unknown = JSON.parse(v);
      return Array.isArray(x) && x.every((f) => (kind === 'order' ? isText(f) : Array.isArray(f) && isText(f[0]) && isText(f[1]) && isCount(f[2])));
    }
    if (kind === 'obj') return v === '{}';
    const { holder, v: x } = jsonValue(v);
    if (!isObj(holder) || Object.keys(holder).length !== (kind === 'rows' && 'columns' in holder ? 2 : 1)) return false;
    if (kind === 'lines' || kind === 'tree') return Array.isArray(x);
    if (kind === 'rows') return Array.isArray(x) && x.every(Array.isArray);
    // (a file's own notes can be anything; a thread that is one has replies that are)
    if (kind === 'thread') return !isObj(x) || !Array.isArray(x.replies) || x.replies.every(isObj);
    return true;
  } catch { return false; }
}

/** An entry as read from a file; null when it is not one. */
export function readEntry(v: unknown): Entry | null {
  if (!isObj(v) || !isText(v.id) || !isText(v.who) || !v.who || !isCount(v.n) || !isObj(v.saw) || !Array.isArray(v.changes)) return null;
  if (v.id !== `${v.who}.${seqOf(v.id)}` || !Number.isSafeInteger(seqOf(v.id)) || seqOf(v.id) < 1 || !Object.values(v.saw).every(isCount)) return null;
  const changes: Change[] = [];
  for (const c of v.changes) {
    if (!isObj(c) || !isText(c.key) || !isKind(c.kind) || !(c.before === null || isText(c.before)) || !(c.after === null || isText(c.after))) return null;
    if (!readable(c.kind, c.before) || !readable(c.kind, c.after) || !isPiece(c.key, c.kind, [c.before, c.after])) return null;
    changes.push({ key: c.key, kind: c.kind, before: c.before, after: c.after });
  }
  const e: Entry = { ...v, id: v.id, n: v.n, who: v.who, by: isText(v.by) ? v.by : '', at: isText(v.at) ? v.at : '', saw: v.saw as Record<string, number>, changes };
  delete e.decisions;
  if (Array.isArray(v.decisions)) e.decisions = v.decisions.filter((d): d is Decision => isObj(d) && isText(d.conflict) && (d.choice === 'accept' || d.choice === 'reject') && (d.note === undefined || isText(d.note)) && isText(d.key) && isText(d.entry) && [d.picked, d.against].every((x) => x === undefined || x === null || isText(x)));
  if (!isText(v.restored)) delete e.restored;
  return e;
}

/** `newer`: made by a newer Chemweave; `damaged`: it can't be read. Either way it must not be written over. */
export class HistoryError extends Error { constructor(readonly why: 'newer' | 'damaged', message: string) { super(message); } }

export interface OpenedHistory {
  history: History;
  blobs: Blobs;
  /** Whether the project had a history (false: a new one was started). */
  had: boolean;
  /** Pieces that were changed without the history knowing (by hand, or by another program): recorded as an entry with no name (of the working copy's own, when it is one: work that was not saved yet). */
  outside: Entry | null;
}

/**
 * A project's history, from its files (a new one when it has none). `who`: the working copy the
 * files are of, as they are then what that one sees (viewOf), its own waiting versions included;
 * without it they are the shared project's.
 */
export function openHistory(files: Files, who = ''): OpenedHistory {
  const { items, blobs } = itemsOf(files);
  const raw = files.get(HISTORY_FILE);
  for (const [p, b] of files) if (p.startsWith(FILES_DIR)) { const h = hashOf(b); if (p === FILES_DIR + h) blobs.set(h, b); }
  if (!raw) return { history: newHistory(items), blobs, had: false, outside: null };
  let v: unknown;
  try { v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { v = null; }
  const damaged = (): never => { throw new HistoryError('damaged', 'The project’s history cannot be read.'); };
  if (!isObj(v)) return damaged();
  if (isCount(v.version) && v.version > HISTORY_VERSION) throw new HistoryError('newer', 'The project’s history was made by a newer version of Chemweave.');
  if (v.version !== HISTORY_VERSION || !isText(v.id) || !Array.isArray(v.start) || !Array.isArray(v.entries) || !Array.isArray(v.ranks)) return damaged();
  const start: Items = new Map(), ranks = new Map<string, number>();
  for (const o of v.start as unknown[]) {
    if (!Array.isArray(o) || !isText(o[0]) || !isKind(o[1]) || !isText(o[2]) || !readable(o[1], o[2]) || !isPiece(o[0], o[1], [o[2]])) return damaged();
    start.set(o[0], { kind: o[1], value: o[2] } satisfies Item);
  }
  if (contentHash(start) !== v.id) return damaged();
  const entries = (v.entries as unknown[]).map(readEntry);
  if (entries.some((e) => !e) || new Set(entries.map((e) => e!.id)).size !== entries.length) return damaged();
  entries.forEach((e, i) => { const n = (v.ranks as unknown[])[i]; if (isCount(n)) ranks.set(e!.id, n); });
  const history: History = { id: v.id, state: newState(start), ranks: new Map() };
  // (what can't be put together is damaged too, whatever it is)
  try { if (addEntries(history, entries as Entry[], ranks).waiting.length) return damaged(); } catch { return damaged(); }
  const { state } = history;
  const changes = changesBetween(who ? viewOf(state, who) : state.items, items);
  // (the same entry on every computer that opens this file, so it is not one change made twice)
  const outside = !changes.length ? null : who ? addEntry(state, { who, by: '', at: '' }, { changes }) : addEntry(state, { who: `outside-${hashOf(new TextEncoder().encode(JSON.stringify([state.entries.map((e) => e.id), changes]))).slice(0, 16)}`, by: '', at: '' }, { changes });
  return { history, blobs, had: true, outside };
}

