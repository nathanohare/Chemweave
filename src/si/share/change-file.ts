// A person's change file: what they did to a shared SI project, for the others to read before it
// is in the project file itself. Each working copy writes only its own, in "<project> Changes"
// beside the project file, so a folder that is synchronized (OneDrive) never has two versions of
// one, and two windows never write over each other's.
//
//   <SHA-256 of the rest>\n{"version": 1, "history": id, "by", "computer", "start", "done", "entries": […]}
//
// The first line tells one that has only partly arrived. `start`: the file with the project as it
// was before anyone's changes, for when the project file was saved without its history. `done`:
// since when each entry is in the project file, as far as this computer knows. The bytes of pictures, spectra
// and structures are files of their own beside it, named by their SHA-256.

import { HISTORY_FILE, hashOf, itemsOf, type Blobs, type BlobValue, type Files, type Items } from '../merge/items';
import { hasSeen, newState, type Entry } from '../merge/engine';
import { addEntries, openHistory, recordOutside, readEntry, type History } from '../merge/history';
import { changesOf } from '../merge/record';
import { isObj, regOf } from '../merge/registers';

export const CHANGE_FILE_VERSION = 1;
export const CHANGE_FILE_EXT = '.chemchanges';

export interface ChangeFile { history: string; by: string; computer: string; start: string; done: Map<string, string>; entries: Entry[] }

const isText = (v: unknown): v is string => typeof v === 'string';
export const isHash = (v: string): boolean => /^[0-9a-f]{64}$/.test(v);

export function writeChangeFile(f: ChangeFile): Uint8Array {
  const body = new TextEncoder().encode(JSON.stringify({ version: CHANGE_FILE_VERSION, history: f.history, by: f.by, computer: f.computer, start: f.start, done: Object.fromEntries(f.done), entries: f.entries }) + '\n');
  const head = new TextEncoder().encode(hashOf(body) + '\n'), out = new Uint8Array(head.length + body.length);
  out.set(head); out.set(body, head.length);
  return out;
}

/** The most cells of a file's tables that only their rows and columns name: put together, 2,000 empty rows of 2,000 columns took 2.6 GB. */
const MOST_UNSAID_CELLS = 500_000;

/** Whether the entries make tables far larger than what they say of the cells. (Chemweave leaves a blank cell out, so some of its own are unsaid: a table of 5,000 rows and 100 columns may be empty.) */
function hasHugeTables(entries: readonly Entry[]): boolean {
  const tables = new Map<string, { row: Set<string>; col: Set<string>; cells: Set<string> }>();
  for (const e of entries) for (const c of e.changes) {
    const r = c.after === null ? null : regOf(c.key);
    if (r?.type !== 'row' && r?.type !== 'col' && r?.type !== 'cell') continue;
    let t = tables.get(r.item);
    if (!t) tables.set(r.item, t = { row: new Set(), col: new Set(), cells: new Set() });
    if (r.type === 'cell') t.cells.add(c.key); else t[r.type].add(r.part!);
  }
  return [...tables.values()].reduce((n, t) => n + Math.max(0, t.row.size * t.col.size - t.cells.size), 0) > MOST_UNSAID_CELLS;
}

/** `partly`: not all of it has arrived; `damaged`: it has, and it can't be read; `newer`: made by a newer Chemweave. */
export function readChangeFile(bytes: Uint8Array): ChangeFile | 'partly' | 'damaged' | 'newer' {
  const body = bytes.subarray(65);
  if (bytes[64] !== 10 || new TextDecoder().decode(bytes.subarray(0, 64)) !== hashOf(body)) return 'partly';
  let v: unknown;
  try { v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)); } catch { return 'damaged'; }
  if (!isObj(v)) return 'damaged';
  if (typeof v.version === 'number' && v.version > CHANGE_FILE_VERSION) return 'newer';
  if (v.version !== CHANGE_FILE_VERSION || !isText(v.history) || !Array.isArray(v.entries)) return 'damaged';
  const entries = v.entries.map(readEntry);
  if (entries.some((e) => !e) || hasHugeTables(entries as Entry[])) return 'damaged';
  return { history: v.history, by: isText(v.by) ? v.by : '', computer: isText(v.computer) ? v.computer : '', start: isText(v.start) && isHash(v.start) ? v.start : '', done: new Map(isObj(v.done) ? Object.entries(v.done).filter((x): x is [string, string] => isText(x[1])) : []), entries: entries as Entry[] };
}

/** How a history starts, as a file. */
export const startFile = (h: History): Uint8Array => new TextEncoder().encode(JSON.stringify(startOf(h)) + '\n');
export function readStart(b: Uint8Array): unknown[] | null { try { const v: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b)); return Array.isArray(v) ? v : null; } catch { return null; } }
/** How a history starts, as it is written. */
export const startOf = (h: History): unknown[] => [...h.state.start].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k, it]) => [k, it.kind, it.value]);

/** How many comparisons of a whole project with some of the entries madeFrom makes at most: of the likeliest moments, and then around the best of them. */
const MOMENTS = 24, STEPS = 200;

/**
 * Which of `h`'s entries a project without a history was made from. It is the project as it was at
 * some moment, saved again by a program that knows of no history, maybe with changes: the moment
 * that leaves the fewest changes to explain. As good as with all of them, it is taken to be made
 * from all; of older moments that are as good the earliest is, so that a value it may not have had
 * waits beside the one it brings. What was saved here since then stays. (Someone may have put old
 * values back by hand there, which looks the same.) It is only a guess, to tell what that program
 * changed: a wrong one replaces nothing that was saved here (recordOutside).
 * `had`: the entries known to have been in the project; one that is not is only taken to be in it
 * when that explains more.
 */
export function madeFrom(h: History, items: Items, had: ReadonlySet<string> | null = null): Entry[] {
  /** What the project has that these entries don't make: how many changes, and for each the entries whose versions it replaces. */
  interface Fit { entries: Entry[]; size: number; over: ReadonlyMap<string, string[]>; after: Map<string, string | null> }
  const known = new Map<string, Fit>();
  let steps = 0;
  const fit = (entries: readonly Entry[]): Fit => {
    const id = entries.map((e) => e.id).join(' '), was = known.get(id);
    if (was) return was;
    steps++;
    const t: History = { id: h.id, state: newState(h.state.start), ranks: new Map() };
    addEntries(t, entries, h.ranks);
    const { changes, deletions } = changesOf(t.state, '', items);
    const got: Fit = {
      entries: t.state.entries, size: changes.length + deletions.length, after: new Map(changes.map((c) => [c.key, c.after])),
      over: new Map([...changes.map((c): [string, string[]] => [c.key, c.over]), ...deletions.map((d): [string, string[]] => [`deleted ${d.ids.join(' ')}`, [...d.of, ...d.with]])]),
    };
    known.set(id, got);
    return got;
  };
  const all = h.state.entries, inIt = new Set<Entry>();
  // (with all that those known to be in it were made after)
  if (had) all.forEach((e, i) => { if (had.has(e.id)) for (const x of all.slice(0, i + 1)) if (x === e || hasSeen(e, x)) inIt.add(x); });
  const whole = fit(had ? all.filter((e) => inIt.has(e)) : all);
  let now = whole;
  if (!now.size) return now.entries;
  for (const l of moments(h, now.after).slice(0, MOMENTS)) { const f = fit(l); if (f.size < now.size || (f.size === now.size && now !== whole && f.entries.length < now.entries.length)) now = f; }

  // (people who saved apart: it may lack one's changes and have another's that count as later)
  /** Without an entry, and what was made after it: that can't be there without it. */
  const without = (f: Fit, e: Entry): Fit => fit(f.entries.filter((x) => x !== e && !(hasSeen(x, e) && x.n > e.n)));
  steps = 0;
  // bounded: each round leaves out at least one of the entries
  for (;;) {
    let less: Fit | null = null;
    for (const key of now.over.keys()) {
      // (back through the versions of this one thing, and of what differs only since that was begun)
      const last = (f: Fit): Entry | undefined => { const ids = new Set([...f.over].flatMap(([k, l]) => (k === key || !now.over.has(k) ? l : []))); return ids.size ? [...f.entries].reverse().find((x) => ids.has(x.id)) : undefined; };
      for (let f = now, e = last(f); e && steps < STEPS; e = last(f)) { f = without(f, e); if (f.size < now.size) { less = f; break; } }
      if (less) break;
    }
    if (!less) return now.entries;
    now = less;
  }
}

/**
 * The entries the project had at each moment (as they came into it, and as each person had it when
 * they saved), the likeliest first for a project that has `after` where it differs from what they
 * make together: by how many of the things they changed have another value than they had then.
 */
function moments(h: History, after: ReadonlyMap<string, string | null>): Entry[][] {
  const all = h.state.entries, first = newState(h.state.start).view(null), value = new Map<string, string | null>(), want = new Map<string, string | null>();
  // (a paragraph, row or column taken out is another one when it is put back: that says nothing)
  const isGone = (key: string, v: string | null): boolean => v === null && /@[rcp]\/[^/@]+$/.test(key);
  for (const e of all) for (const c of e.changes) { if (!value.has(c.key)) value.set(c.key, first.shown(c.key)?.value ?? null); want.set(c.key, c.after); }
  for (const [k, v] of after) if (want.has(k)) want.set(k, v);
  const out: { entries: Entry[]; off: number }[] = [];
  const at = new Map(value), isOff = (k: string): number => (at.get(k) === want.get(k) || isGone(k, want.get(k)!) ? 0 : 1);
  let off = 0;
  for (const k of at.keys()) off += isOff(k);
  out.push({ entries: [], off });
  all.forEach((e, i) => {
    for (const c of e.changes) { off -= isOff(c.key); at.set(c.key, c.after); off += isOff(c.key); }
    out.push({ entries: all.slice(0, i + 1), off });
  });
  if (new Set(all.map((e) => e.who)).size > 1) all.forEach((e, i) => {
    const had = all.slice(0, i + 1).filter((x) => x === e || hasSeen(e, x));
    if (had.length === i + 1) return;
    const then = new Map(value);
    for (const x of had) for (const c of x.changes) then.set(c.key, c.after);
    let n = 0;
    for (const [k, v] of then) if (v !== want.get(k) && !isGone(k, want.get(k)!)) n++;
    out.push({ entries: had, off: n });
  });
  return out.sort((a, b) => a.off - b.off || a.entries.length - b.entries.length).map((x) => x.entries);
}

/**
 * A project's files read as having come from a project that started as `start` says, with those
 * of the entries they were made from: what else they have is one change by someone unknown. For a
 * project file with no history of its own (it had none yet, or a program that knows of none saved
 * it). `had`: as madeFrom has it. `older`: whether it was made before some of the
 * entries, or says otherwise of something they changed, and that stayed.
 */
export function openFrom(files: Files, id: string, start: unknown[], entries: readonly Entry[] = [], ranks: ReadonlyMap<string, number> = new Map(), had: ReadonlySet<string> | null = null): ReturnType<typeof openHistory> & { older: boolean } {
  const open = (f: Files, l: readonly Entry[]): ReturnType<typeof openHistory> => openHistory(new Map(f).set(HISTORY_FILE, new TextEncoder().encode(JSON.stringify({ version: 1, id, start, entries: l, ranks: l.map((e) => ranks.get(e.id) ?? null) }))));
  if (!entries.length) return { ...open(files, []), older: false };
  const h: History = { id, state: newState(open(new Map(), []).history.state.start), ranks: new Map(ranks) };
  addEntries(h, entries, ranks);
  const { items, blobs } = itemsOf(files), from = madeFrom(h, items, had), isIn = new Set(from.map((e) => e.id)), older = h.state.entries.some((e) => !isIn.has(e.id) && (!had || had.has(e.id)));
  const was: History = { id, state: newState(h.state.start), ranks: new Map() };
  addEntries(was, from, ranks);
  const { entry: outside, kept } = recordOutside(was.state, items);
  // (what is in the project came there before what isn't yet; what an older copy brings came after all that was there, but when that was is only known with their places)
  let top = 0;
  for (const n of ranks.values()) top = Math.max(top, n);
  for (const e of was.state.entries) if (!was.ranks.has(e.id) && (isIn.has(e.id) || !older || ranks.size)) was.ranks.set(e.id, ++top);
  return { history: was, blobs, had: true, outside, older: older || kept };
}

const hashesOf = (v: string | null | undefined): string[] => { if (!v?.startsWith('[')) return []; try { const l = JSON.parse(v) as BlobValue; return l.flatMap((x) => (Array.isArray(x) && isText(x[1]) && isHash(x[1]) ? [x[1]] : [])); } catch { return []; } };
/** The files (by their SHA-256) that an entry puts in the project. */
export function filesIn(e: Entry): string[] {
  const out = new Set<string>();
  for (const c of e.changes) if (c.key.endsWith('@file')) for (const h of hashesOf(c.after)) out.add(h);
  for (const [, , kind, to] of e.exact ?? []) if (kind === 'blob') for (const h of hashesOf(to)) out.add(h);
  return [...out];
}
/** The entries whose files are all there, and which are not. */
export function arrived(entries: readonly Entry[], blobs: Blobs): { here: Entry[]; missing: string[] } {
  const here: Entry[] = [], missing = new Set<string>();
  for (const e of entries) { const m = filesIn(e).filter((h) => !blobs.has(h)); if (m.length) for (const h of m) missing.add(h); else here.push(e); }
  return { here, missing: [...missing] };
}
