// The history of an SI project that several people change: every save of every person, kept in
// the project itself (chemweave-history.json, and the pictures it needs in chemweave-history/),
// so that a project file has its versions and its waiting conflicts with it wherever it goes.
//
//   {"version": 1, "id": "<which history this is>",
//    "start": [[<piece>, kind, value], …],         the whole project before the first entry
//    "entries": [{id, n, who, by, at, saw, changes, …}, …],   (Entry in engine.ts)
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

import { pushAll } from '../../io/min-max';
import { differences, FIRST, newState, State, TooLargeError, type Change, type Conflict, type Decision, type Deletion, type Entry, type Put } from './engine';
import { fileKeyOf, HISTORY_DIR, HISTORY_FILE, hashOf, isPiece, itemsOf, jsonValue, type Blobs, type BlobValue, type Files, type Item, type Items, type Kind } from './items';
import { lostIn, unreadable } from './check';
import { missingAfter } from './inputs';
import { ownInSpecial } from '../folder';
import { IDS_KEY } from '../ids';
import { dumpPyJson } from '../pyjson';
import { changesOf, decisionOn, drops, holdersOf, restoring, type DecisionDraft, type Draft } from './record';
import { hashText, isObj, isPlain, isValue, regOf, type Reg } from './registers';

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

/** An ID for a copy that goes its own way from here on (Save As): the same start, but never put together with the first. */
export const copyId = (id: string): string => `${id.split('.')[0]}.${crypto.randomUUID()}`;

/** Whether each piece can be in a history: a file's name that means another folder on another computer, for one, can't. */
function mustFit(items: Items): void {
  for (const [k, it] of items) if (!readable(it.kind, it.value) || !isPiece(k, it.kind, [it.value])) throw new HistoryError('name', `This can’t be in a shared project: ${k.slice(k.indexOf(':') + 1).replace(/[@#].*$/, '')}`);
}
/** A new history, starting with the project as it is (the same for everyone who starts with the same project). */
export const newHistory = (items: Items): History => (mustFit(items), { id: contentHash(items), state: newState(items), ranks: new Map() });

/** The project after its first `count` entries. */
export const stateAt = (s: State, count: number): State => stateOf(s.start, s.entries.slice(0, count));
/** The project after these entries, in their order; each one's earlier ones are among them. */
export function stateOf(start: State['start'], entries: readonly Entry[]): State {
  const t = newState(start);
  for (const e of entries) t.add(e);
  return t;
}

const seqOf = (id: string): number => Number(id.slice(id.lastIndexOf('.') + 1));
/** How many entries of each person a state has. */
export function seenIn(s: State): Record<string, number> {
  const out: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const e of s.entries) out[e.who] = Math.max(out[e.who] ?? 0, seqOf(e.id));
  return out;
}

const mustRead = (e: Entry): void => { if (!readEntry(e)) throw new HistoryError('name', 'This change can’t be written into the project’s history.'); };
/** Add an entry of `me` with these changes or decisions, and apply it. */
export function addEntry(s: State, me: Author, what: Partial<Draft> & { decisions?: DecisionDraft[]; restored?: string; undid?: string; note?: Entry['note'] }): Entry {
  const saw = seenIn(s), changes = new Map((what.changes ?? []).map((c) => [c.key, c])), deletions = [...(what.deletions ?? [])], decisions: Decision[] = [];
  for (const { changes: c, deletions: d, ...own } of what.decisions ?? []) { for (const x of c) changes.set(x.key, x); pushAll(deletions, d); decisions.push(own); }
  const e: Entry = { id: `${me.who}.${(saw[me.who] ?? 0) + 1}`, n: 1 + s.entries.reduce((m, x) => Math.max(m, x.n), 0), who: me.who, by: me.by, at: me.at, saw: Object.fromEntries(Object.entries(saw).filter(([w]) => w !== me.who)), changes: [...changes.values()] };
  if (deletions.length) e.deletions = deletions;
  if (decisions.length) e.decisions = decisions;
  if (what.undid) e.undid = what.undid;
  if (what.note) e.note = what.note;
  // (what waited when the whole project was put back is decided by that)
  const open = what.restored === undefined ? [] : s.conflicts.filter((c) => c.state === 'open');
  if (what.restored !== undefined) e.restored = what.restored;
  // (one that could not be read again must never get into a project)
  mustRead(e);
  s.add(e);
  if (open.length) {
    const still = new Set(s.conflicts.filter((c) => c.state === 'open').map((c) => c.id));
    const over = open.filter((c) => !still.has(c.id)).map(({ state: _, decisions: _d, ...was }): Decision => ({ conflict: was.id, choice: 'reject', was }));
    if (over.length) { mustRead({ ...e, decisions: over }); s.amend(e, { decisions: over }); }
  }
  return e;
}

/**
 * Put the whole project back to its version `count` (after that many entries), and close what
 * waits: what everyone has then stays, and the other side of each is in the history. Gives the
 * files that were not kept, which stay as they are now.
 */
export function restore(h: Pick<History, 'state'>, me: Author, count: number, blobs: Blobs): string[] {
  if (!Number.isInteger(count) || count < 0 || count > h.state.entries.length) throw new RangeError(`No version ${count}`);
  const s = h.state, { missing, ...back } = restoring(s, me.who, stateAt(s, count), blobs);
  addEntry(s, me, { ...back, restored: count ? s.entries[count - 1].id : '' });
  // (what is only to be checked is closed by saying that it is right, all at once; one of the others closed can bring up the next)
  const tried = new Set<string>();
  // bounded: three turns for each that waits now, and 100
  for (let left = 100 + 3 * s.conflicts.filter((c) => c.state === 'open').length; ; left--) {
    const open = s.conflicts.filter((c) => c.state === 'open' && !tried.has(c.id)), checks = open.filter((c) => c.kind === 'check'), next = checks.length ? checks : open.slice(0, 1);
    if (!next.length || !left) return missing;
    for (const c of next) tried.add(c.id);
    addEntry(s, me, { decisions: next.map((c) => decisionOn(s, c, c.kind === 'check' ? 'accept' : 'reject')) });
  }
}

/** Whether two are the same table, but for what its rows and columns are called. */
function isSameTable(a: Item | undefined, b: Item | undefined): boolean {
  if (a?.kind !== 'rows' || b?.kind !== 'rows') return false;
  const [x, y] = [a, b].map((it) => { const o = jsonValue(it.value).holder; delete o[IDS_KEY]; return dumpPyJson(o); });
  return x === y;
}
/** An entry that makes the project, as `me` has it, exactly `now`. */
function commit(s: State, me: Author, draft: Draft, now: Items): Entry | null {
  const t = draft.changes.length ? addEntry(s, me, draft) : null, view = s.view(me.who).items, odd = differences(view, now).filter((k) => !isSameTable(view.get(k), now.get(k)));
  if (!odd.length) return t;
  const e = t ?? addEntry(s, me, {});
  const exact = odd.map((k): NonNullable<Entry['exact']>[number] => { const it = now.get(k), was = view.get(k); return [k, was ? hashText(was.value) : null, (it ?? was)!.kind, it?.value ?? null]; });
  mustRead({ ...e, exact }); s.amend(e, { exact });
  return e;
}
/** Record what `me` changed: `now` is the project as they have it, compared with it as they saw it (null: nothing changed). */
export const record = (s: State, me: Author, now: Items): Entry | null => (mustFit(now), commit(s, me, changesOf(s, me.who, now), now));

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
  // (never before one it was made after, whatever a damaged file says)
  const order: Entry[] = [], got: Record<string, number> = Object.create(null) as Record<string, number>;
  for (let rest = all; rest.length;) {
    const next: Entry[] = [];
    for (const e of rest) if (seqOf(e.id) === (got[e.who] ?? 0) + 1 && Object.entries(e.saw).every(([w, n]) => (got[w] ?? 0) >= n)) { got[e.who] = seqOf(e.id); order.push(e); } else next.push(e);
    if (next.length === rest.length) throw new HistoryError('damaged', 'The project’s history cannot be read.');
    rest = next;
  }
  const further = h.state.entries.every((e, i) => order[i] === e);
  const s = further ? h.state : newState(h.state.start);
  for (const e of further ? order.slice(s.entries.length) : order) s.add(e);
  h.state = s;
  return { added, waiting: left };
}
/** An entry as text, whatever the order its fields were read in. */
const contentOf = (e: Entry): string => JSON.stringify({ ...e, by: '', at: '' }, (_, v: unknown) => (isObj(v) ? Object.fromEntries(Object.entries(v).sort(byKey)) : v));

const alike = new WeakMap<Entry, Entry>();
/** Whether two by one name say the same (known at once when they were compared before). */
export function isSameEntry(a: Entry, b: Entry): boolean {
  if (a === b || alike.get(a) === b) return true;
  if (contentOf(a) !== contentOf(b)) return false;
  alike.set(a, b);
  return true;
}

/** Two copies of a project put together: the same result whichever of them is `a`, and in whatever order several are. */
export function combine(a: History, b: History): History {
  if (a.id !== b.id) throw new OtherHistoryError('These two projects do not share a history.');
  const h: History = { id: a.id, state: newState(a.state.start), ranks: new Map(a.ranks) };
  addEntries(h, [...a.state.entries, ...b.state.entries], b.ranks);
  return h;
}

/** A merge that would lose something (`lost`: what). Nothing may be written then: both copies stay as they were. */
export class LostError extends Error { constructor(readonly lost: string[]) { super(`Putting these two copies together would lose something: ${lost.slice(0, 5).join(', ')}`); } }
/**
 * Two copies put together, looked over before anyone uses it: every entry of both is in it, all
 * they entered is there or waits, for everyone and for `who` (whose working copy this is, if it
 * is one), and it can be written as files and read again. Throws LostError when not.
 */
export function mergeChecked(a: History, b: History, blobs: Blobs, who: string | null = null): History {
  const h = combine(a, b), have = new Map(h.state.entries.map((e) => [e.id, e])), lost: string[] = [];
  for (const e of [...a.state.entries, ...b.state.entries]) { const x = have.get(e.id); if (!x || (x !== e && contentOf(x) !== contentOf(e))) lost.push(e.id); }
  pushAll(pushAll(lost, lostIn(h.state, who)), unreadable(h.state.items, blobs));
  if (who !== null) pushAll(lost, unreadable(h.state.view(who).items, blobs));
  // (each copy as it went in, against what everyone has, and against what this person has)
  const { conflicts } = h.state;
  for (const x of waitingFiles(h.state)) if (!blobs.has(x)) lost.push(x);
  for (const [x, w] of [[a, null], [b, null], ...(who === null ? [] : [[a, who] as const])] as const) pushAll(lost, missingAfter(h.state, x.state.view(w).items, new Set(x.state.entries.map((e) => e.id)), h.state.view(w), conflicts));
  if (lost.length) throw new LostError([...new Set(lost)]);
  return h;
}

/**
 * Record what a program that knows no history has changed (`items`: the project as it saved it),
 * compared with what `s` makes. What it was made from is only a guess, so it never replaces
 * anything that was saved in Chemweave: where an entry changed the same thing its version waits
 * beside it, and what an entry changed is not taken out. `kept`: something was, there.
 */
export function recordOutside(s: State, items: Items): { entry: Entry | null; kept: boolean } {
  mustFit(items);
  const draft = changesOf(s, '', items), view = s.view(null);
  const who = `outside-${hashText(JSON.stringify([s.entries.map((e) => e.id), draft, contentHash(items)])).slice(0, 16)}`, me: Author = { who, by: '', at: '' };
  // (what they changed, and the rows, files and folders that is in)
  const changed = new Set(s.entries.flatMap((e) => e.changes.map((c) => c.key))), touched = new Set([...changed].flatMap((k) => [k, ...holdersOf(view, k)]));
  const isOurs = (d: Deletion): boolean => [...d.of, ...d.with].some((k) => touched.has(k));
  const stays = draft.deletions.filter(isOurs), back = new Set(stays.flatMap((x) => [...x.of, ...x.with]));
  // (and what a row that stays is known by: a name above it, or the column that says it. Not what those rows are known by themselves:
  // `names` has all of a row's own, and one after the other they would go up through the whole table)
  const known = draft.deletions.filter((d) => !stays.includes(d) && d.names?.some((k) => back.has(k)));
  for (const d of known) { stays.push(d); for (const k of [...d.of, ...d.with]) back.add(k); }
  const isOver = (c: Change): boolean => c.over.some((id) => id !== '');
  /** Whether it would take out what they changed (a folder moved to the Trash, a file or list that is broken or of another kind now), or can't wait beside it. */
  const isLeft = (c: Change): boolean => (c.after === null && back.has(c.key)) || (touched.has(c.key) && drops(regOf(c.key)!, view.shown(c.key)?.value ?? null, c.after)) || (isOver(c) && FIRST.has(regOf(c.key)!.type));
  if (!stays.length && !draft.changes.some((c) => isOver(c) || isLeft(c))) return { entry: commit(s, me, draft, items), kept: false };
  let changes = draft.changes.filter((c) => !isLeft(c)).map((c) => (isOver(c) ? { ...c, over: [] } : c)), deletions = draft.deletions.filter((x) => !stays.includes(x));
  /** The deletions, each with those of its rows that go as well. */
  const whatGoes = (): Deletion[] => { const out = new Set(changes.flatMap((c) => (c.after === null ? [c.key] : []))); return deletions.map(({ names, ...d }) => { const l = names?.filter((k) => out.has(k)) ?? []; return l.length ? { ...d, names: l } : d; }); };
  // (and tried, whatever the program did: where something they changed would be another now, nothing of that file or folder is taken, or else nothing at all)
  const others = (): string[] => {
    const t = stateAt(s, s.entries.length); addEntry(t, me, { changes, deletions: whatGoes() });
    const now = t.view(null);
    return [...changed].filter((k) => {
      if (k.endsWith('@pos')) return false;
      // (as the project then says it too: a value can be there still in a file that is no list of values any more)
      const was = view.items.get(k), is = now.items.get(k);
      return (now.shown(k)?.value ?? null) !== (view.shown(k)?.value ?? null) || was?.kind !== is?.kind || (!!was && was.kind !== 'rows' && was.kind !== 'text' && was.value !== is!.value);
    });
  };
  for (const placeIn of [(k: string): string => fileKeyOf(k) || ownerIn(k), ownerIn, (): string => '']) {
    const off = new Set(changes.length ? others().map(placeIn) : []);
    if (!off.size) break;
    changes = changes.filter((c) => !off.has(placeIn(c.key)));
    deletions = deletions.filter((x) => !x.of.some((k) => off.has(placeIn(k))));
  }
  return { entry: changes.length ? addEntry(s, me, { changes, deletions: whatGoes() }) : null, kept: true };
}
const ownerIn = (key: string): string => regOf(key)!.owner;

/** Give the entries that have none their place in the shared project: done by whoever writes the shared project file, just before. */
export function rankAll(h: History): History {
  let top = 0;
  for (const n of h.ranks.values()) top = Math.max(top, n);
  for (const e of h.state.entries) if (!h.ranks.has(e.id)) h.ranks.set(e.id, ++top);
  return h;
}

const hashesIn = (value: string | null | undefined): BlobValue => (value?.startsWith('[') ? (JSON.parse(value) as BlobValue) : []);
const isFile = (key: string): boolean => key.endsWith('@file');
const blobsIn = (items: Items): Set<string> => new Set([...items.values()].flatMap((it) => (it.kind === 'blob' ? hashesIn(it.value).map(([, h]) => h) : [])));

/** The files that wait in a conflict. */
function waitingFiles(s: State): Set<string> {
  const out = new Set<string>(), all = s.view(null);
  for (const key of s.regs()) if (isFile(key) && s.versions(key).length > 1) { const heads = all.heads(key); if (heads.length > 1) for (const v of heads) for (const [, h] of hashesIn(v.value)) out.add(h); }
  for (const c of s.conflicts) if (c.state === 'open') for (const [key, entry] of [...c.accept, ...c.reject]) if (isFile(key) && entry !== null) for (const [, h] of hashesIn(s.version(key, entry)?.value)) out.add(h);
  return out;
}
/**
 * The files the history needs that the project written with it doesn't hold: replaced ones up to
 * KEEP_MOST, and whatever their size all that wait in a conflict. `who`: that project is this
 * one's working copy, which may lack what everyone else has.
 */
export function keptFiles(s: State, who: string | null = null): Set<string> {
  const all = s.view(null), out = blobsIn(all.items);
  const small = (v: string | null): void => { for (const [, h, size] of hashesIn(v)) if (size <= KEEP_MOST) out.add(h); };
  for (const it of s.start.values()) if (it.kind === 'blob') small(it.value);
  for (const e of s.entries) { for (const c of e.changes) if (isFile(c.key)) small(c.after); for (const [, , kind, to] of e.exact ?? []) if (kind === 'blob') small(to); }
  for (const h of waitingFiles(s)) out.add(h);
  for (const h of blobsIn(s.view(who).items)) out.delete(h);
  return out;
}

/** The files (by name) that taking a conflict's version, or going back on that, needs and that were not kept: it can't be done then. */
export function missingFor(s: State, c: Conflict, choice: 'accept' | 'reject', blobs: Blobs): string[] {
  const t = stateAt(s, s.entries.length), same = t.conflicts.find((x) => x.id === c.id);
  if (!same) return [];
  addEntry(t, { who: 'try', by: '', at: '' }, { decisions: [decisionOn(t, same, choice)] });
  return differences(s.items, t.items).flatMap((k) => { const it = t.items.get(k); return it?.kind === 'blob' ? hashesIn(it.value) : []; }).filter(([, h]) => !blobs.has(h)).map(([name]) => name);
}

/** The history's files, to put in the project beside its own (`who`: whose working copy that is, if it is one). */
export function historyFiles(h: History, blobs: Blobs, who: string | null = null): Files {
  const out: Files = new Map();
  const s = h.state;
  const start = [...s.start].sort(byKey).map(([k, it]) => [k, it.kind, it.value]);
  out.set(HISTORY_FILE, new TextEncoder().encode(JSON.stringify({ version: HISTORY_VERSION, id: h.id, start, entries: s.entries, ranks: s.entries.map((e) => h.ranks.get(e.id) ?? null) }) + '\n'));
  for (const hash of [...keptFiles(s, who)].sort()) { const b = blobs.get(hash); if (b) out.set(FILES_DIR + hash, b); }
  return out;
}

/** A project's files without its history (before writing a new one). */
export const withoutHistory = (files: Files): Files => new Map([...files].filter(([p]) => p !== HISTORY_FILE && !p.startsWith(HISTORY_DIR + '/')));

/** Whether this is the project's history, in capitals too (`path`: also that of a file in its folder). */
export const isHistory = (path: string): boolean => [HISTORY_FILE, HISTORY_DIR].includes(path.split('/')[0].toLowerCase());
/**
 * Whether this has earlier versions of the project: its history, and the zipped snapshots of a project that was a folder.
 * (A Snapshots/ in capitals is the person's own, but for the snapshots a disk that doesn't tell case apart put in it: folder.ts.)
 */
export const isEarlier = (path: string): boolean => {
  const [top, ...rest] = path.split('/');
  return isHistory(top) || top === 'snapshots' || (top.toLowerCase() === 'snapshots' && rest.length === 1 && ownInSpecial('snapshots', rest[0], false));
};
/** What the Manuscript check read from the project's manuscripts, one deleted since too (ms-check.ts): it is made again when it is missing. */
export const READ_BEFORE = 'manuscript/check.json';
/**
 * Whether this is something Chemweave made from the manuscripts: what the check read, and the findings dismissed, which hold their
 * words, who and why; in capitals, as a damaged one set aside and as a sync service's conflict copy too ("dismissed (Example Lab's conflicted copy).json").
 */
export const isFromManuscript = (path: string): boolean => /^manuscript\/(?:check|dismissed)(?![a-z])[^/]*\.json$/i.test(path);
/** A project's files with nothing of its earlier versions (Save a Copy Without History). */
export const plainFiles = (files: Files): Files => new Map([...files].filter(([p]) => !isEarlier(p) && !isFromManuscript(p)));

const KINDS = new Set<Kind>(['at', 'json', 'quiet', 'obj', 'order', 'lines', 'rows', 'tree', 'thread', 'text', 'blob']);
const isText = (v: unknown): v is string => typeof v === 'string';
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isKind = (v: unknown): v is Kind => KINDS.has(v as Kind);

/** Pieces that are read as JSON must be JSON (a hand-edited or damaged history). */
function readable(kind: Kind, v: string | null): boolean {
  if (v === null || kind === 'text' || kind === 'at') return true;
  try {
    if (kind === 'order' || kind === 'blob') {
      const x: unknown = JSON.parse(v);
      return Array.isArray(x) && x.every((f) => (kind === 'order' ? isText(f) : Array.isArray(f) && isText(f[0]) && isText(f[1]) && isCount(f[2])));
    }
    if (kind === 'obj') return v === '{}';
    const { holder, v: x } = jsonValue(v);
    if (!isObj(holder) || !isPlain(holder, kind === 'rows')) return false;
    if (kind === 'lines' || kind === 'tree') return Array.isArray(x);
    if (kind === 'rows') return Array.isArray(x) && x.every(Array.isArray);
    return true;
  } catch { return false; }
}

const isOrNull = (v: unknown): v is string | null => v === null || isText(v);
const areTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText);
const isOptional = (v: unknown, is: (v: unknown) => boolean): boolean => v === undefined || is(v);
/** What can be deleted as a whole, and with what. */
const WHOLES: Partial<Record<Reg['type'], number>> = { in: 1, file: 2, value: 2, row: 3, col: 3 };
const WHO = /^[A-Za-z0-9][\w-]{0,63}$/;

function readChange(c: unknown): Change | null {
  if (!isObj(c) || !isText(c.key) || !isOrNull(c.after) || !areTexts(c.over)) return null;
  const r = regOf(c.key);
  if (!r || !isValue(r, c.after)) return null;
  if (!isOptional(c.undo, isText) || !isOptional(c.weak, (x) => x === true) || !isOptional(c.origin, isText) || !isOptional(c.on, areTexts)) return null;
  if (!isOptional(c.at, (x) => r.type === 'pos' && c.after !== null && Array.isArray(x) && x.length === 2 && isText(x[0]) && /^([sn][0-9a-z]+)?$/.test(x[0]) && (x[1] === 'L' || x[1] === 'R'))) return null;
  return c as unknown as Change;
}
const isPut = (p: unknown): p is Put => { if (!Array.isArray(p) || !isText(p[0]) || !isOrNull(p[1])) return false; const r = regOf(p[0]); return !!r && isOptional(p[2], (x) => isOrNull(x) && isValue(r, x)); };
const CONFLICTS = new Set(['value', 'part', 'order', 'deleted', 'check']);
function isDecision(d: unknown): d is Decision {
  if (!isObj(d) || !isText(d.conflict) || (d.choice !== 'accept' && d.choice !== 'reject') || !isOptional(d.note, isText) || !isObj(d.was)) return false;
  const c = d.was;
  return c.id === d.conflict && CONFLICTS.has(c.kind as string) && [c.key, c.who, c.by, c.entry].every(isText) && isOptional(c.part, isText) && isOrNull(c.base) && isOrNull(c.other) && isOptional(c.ids, areTexts)
    && [c.accept, c.reject].every((l) => Array.isArray(l) && l.every(isPut) && (c.kind === 'check' || l.length > 0)) && isOptional(c.pairs, (l) => Array.isArray(l) && l.every((p) => areTexts(p) && p.length === 2));
}

/** An entry as read from a file; null when it is not one. */
export function readEntry(v: unknown): Entry | null {
  if (!isObj(v) || !isText(v.id) || !isText(v.who) || !WHO.test(v.who) || !isCount(v.n) || !isObj(v.saw) || !Array.isArray(v.changes)) return null;
  if (v.id !== `${v.who}.${seqOf(v.id)}` || !Number.isSafeInteger(seqOf(v.id)) || seqOf(v.id) < 1 || !Object.values(v.saw).every(isCount)) return null;
  // (no more than one for each it was made after)
  if (v.n < 1 || v.n > Object.values(v.saw).reduce<number>((n, x) => n + (x as number), seqOf(v.id))) return null;
  const changes = v.changes.map(readChange), keys = new Set(changes.map((c) => c?.key));
  if (changes.some((c) => !c) || keys.size !== changes.length) return null;
  // (nothing was replaced, taken back or picked that its author had not seen)
  const saw = v.saw as Record<string, number>, own = seqOf(v.id), who = v.who;
  const isSeen = (id: string | null | undefined): boolean => { if (!id) return true; const w = id.slice(0, Math.max(0, id.lastIndexOf('.'))), n = seqOf(id); return w === who ? n < own : Object.hasOwn(saw, w) && n <= saw[w]; };
  if (changes.some((c) => ![...c!.over, c!.undo, c!.origin].every(isSeen)) || !isOptional(v.undid, (x) => isText(x) && x !== '' && isSeen(x))) return null;
  const out = new Set(changes.flatMap((c) => (c!.after === null ? [c!.key] : [])));
  const isDeletion = (d: unknown): d is Deletion => isObj(d) && areTexts(d.of) && areTexts(d.with) && areTexts(d.ids) && [d.decided, d.waits].every((o) => isOptional(o, (x) => x === true)) && d.of.length > 0 && [...d.of, ...d.with].every((k) => keys.has(k))
    && !!WHOLES[regOf(d.of[0])!.type] && d.of.every((k) => WHOLES[regOf(k)!.type] === WHOLES[regOf((d.of as string[])[0])!.type])
    && isOptional(d.about, (l) => { const r = regOf((d.of as string[])[0])!, cell = r.type === 'row' ? regOf(`${r.item}@x/0/0`) : null; return !!cell && areTexts(l) && l.every((t) => isValue(cell, t)); })
    && isOptional(d.names, (l) => { const of = regOf((d.of as string[])[0])!; return (of.type === 'row' || of.type === 'col') && areTexts(l) && new Set(l).size === l.length && l.every((k) => { const r = regOf(k); return out.has(k) && r?.type === 'row' && r.item === of.item; }); });
  const isExact = (x: unknown): boolean => Array.isArray(x) && isText(x[0]) && isOrNull(x[1]) && isKind(x[2]) && isOrNull(x[3]) && readable(x[2], x[3]) && isPiece(x[0], x[2], [x[3]]);
  if (!isOptional(v.deletions, (l) => Array.isArray(l) && l.every(isDeletion)) || !isOptional(v.exact, (l) => Array.isArray(l) && l.every(isExact)) || !isOptional(v.decisions, (l) => Array.isArray(l) && l.every(isDecision)) || !isOptional(v.restored, isText)) return null;
  if (!isOptional(v.note, (x) => isObj(x) && isText(x.text) && areTexts(x.about) && x.about.every((k) => !!regOf(k)) && isOptional(x.on, isText))) return null;
  // (each thing once)
  const deleted = (v.deletions ?? []) as Deletion[], of = deleted.flatMap((d) => d.of);
  if (new Set(of).size !== of.length || deleted.some((d) => new Set(d.with).size !== d.with.length)) return null;
  return { ...v, by: isText(v.by) ? v.by : '', at: isText(v.at) ? v.at : '' } as unknown as Entry;
}

/** `newer`: made by a newer Chemweave; `damaged`: it can't be read; `name`: something in the project can't be in one. Either way it must not be written over. */
export class HistoryError extends Error { constructor(readonly why: 'newer' | 'damaged' | 'name', message: string) { super(message); } }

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
export function openHistory(files: Files, who = '', me: { by: string; at: string } = { by: '', at: '' }): OpenedHistory {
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
  if (contentHash(start) !== v.id.split('.')[0]) return damaged();
  const entries = (v.entries as unknown[]).map(readEntry);
  if (entries.some((e) => !e) || new Set(entries.map((e) => e!.id)).size !== entries.length) return damaged();
  // (the places entries got in the shared project, those without one last)
  const places = (v.ranks as unknown[]).map((n) => (n === null ? Infinity : n));
  if (places.length !== entries.length || places.some((n, i) => (n !== Infinity && !isCount(n)) || (i > 0 && (n as number) < (places[i - 1] as number)))) return damaged();
  entries.forEach((e, i) => { const n = (v.ranks as unknown[])[i]; if (isCount(n)) ranks.set(e!.id, n); });
  const history: History = { id: v.id, state: newState(start), ranks: new Map() };
  // (what can't be put together is damaged too, whatever it is)
  try { if (addEntries(history, entries as Entry[], ranks).waiting.length) return damaged(); } catch { return damaged(); }
  mustFit(items);
  const { state } = history;
  let draft: Draft;
  try { draft = changesOf(state, who, items); } catch (e) { if (e instanceof TooLargeError) return damaged(); throw e; }
  // (the same entry on every computer that opens this file, so it is not one change made twice)
  const name = who || `outside-${hashText(JSON.stringify([state.entries.map((e) => e.id), draft, contentHash(items)])).slice(0, 16)}`;
  const outside = commit(state, { who: name, ...me }, draft, items);
  return { history, blobs, had: true, outside };
}

