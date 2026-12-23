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
import { addEntries, openHistory, readEntry, type History } from '../merge/history';
import { changesOf } from '../merge/record';
import { isObj } from '../merge/registers';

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
  if (entries.some((e) => !e)) return 'damaged';
  return { history: v.history, by: isText(v.by) ? v.by : '', computer: isText(v.computer) ? v.computer : '', start: isText(v.start) && isHash(v.start) ? v.start : '', done: new Map(isObj(v.done) ? Object.entries(v.done).filter((x): x is [string, string] => isText(x[1])) : []), entries: entries as Entry[] };
}

/** How a history starts, as a file. */
export const startFile = (h: History): Uint8Array => new TextEncoder().encode(JSON.stringify(startOf(h)) + '\n');
export function readStart(b: Uint8Array): unknown[] | null { try { const v: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b)); return Array.isArray(v) ? v : null; } catch { return null; } }
/** How a history starts, as it is written. */
export const startOf = (h: History): unknown[] => [...h.state.start].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k, it]) => [k, it.kind, it.value]);

/**
 * Which of `h`'s entries a project without a history was made from. One that has the older value
 * of what an entry changed, and nothing else of that entry, was made before it: a copy opened
 * earlier and saved now, by a program that knows of no history. (Someone may have put the old
 * value back by hand there, which looks the same; what was saved here then stays.)
 */
export function madeFrom(h: History, items: Items): Entry[] {
  /** What the project has that these entries don't make: how many changes, and for each the entries whose versions it replaces. */
  interface Fit { entries: Entry[]; size: number; over: Map<string, string[]> }
  const known = new Map<string, Fit>();
  const fit = (entries: readonly Entry[]): Fit => {
    const id = entries.map((e) => e.id).join(' '), was = known.get(id);
    if (was) return was;
    const t: History = { id: h.id, state: newState(h.state.start), ranks: new Map() };
    addEntries(t, entries, h.ranks);
    const { changes, deletions } = changesOf(t.state, '', items);
    const got: Fit = { entries: t.state.entries, size: changes.length + deletions.length, over: new Map([...changes.map((c): [string, string[]] => [c.key, c.over]), ...deletions.map((d): [string, string[]] => [`deleted ${d.ids.join(' ')}`, [...d.of, ...d.with]])]) };
    known.set(id, got);
    return got;
  };
  /** Without an entry, and what was made after it: that can't be there without it. */
  const without = (f: Fit, e: Entry): Fit => fit(f.entries.filter((x) => x !== e && !(hasSeen(x, e) && x.n > e.n)));
  const last = (f: Fit, ids: readonly string[]): Entry | undefined => [...f.entries].reverse().find((x) => ids.includes(x.id));
  // bounded: each round leaves out at least one of the entries
  for (let now = fit(h.state.entries); ;) {
    let less: Fit | null = null;
    for (const key of now.over.keys()) {
      // (back through the versions of this one thing, until the project fits better: it may have been saved more than once since)
      for (let f = now, e = last(f, f.over.get(key)!); e; e = last(f, f.over.get(key) ?? [])) { f = without(f, e); if (f.size < now.size) { less = f; break; } }
      if (less) break;
    }
    if (!less) return now.entries;
    now = less;
  }
}

/**
 * A project's files read as having come from a project that started as `start` says, with those
 * of the entries they were made from: what else they have is one change by someone unknown. For a
 * project file with no history of its own (it had none yet, or a program that knows of none saved
 * it). `older`: whether it was made before some of the entries.
 */
export function openFrom(files: Files, id: string, start: unknown[], entries: readonly Entry[] = [], ranks: ReadonlyMap<string, number> = new Map()): ReturnType<typeof openHistory> & { older: boolean } {
  const open = (f: Files, l: readonly Entry[]): ReturnType<typeof openHistory> => openHistory(new Map(f).set(HISTORY_FILE, new TextEncoder().encode(JSON.stringify({ version: 1, id, start, entries: l, ranks: l.map((e) => ranks.get(e.id) ?? null) }))));
  if (!entries.length) return { ...open(files, []), older: false };
  const h: History = { id, state: newState(open(new Map(), []).history.state.start), ranks: new Map(ranks) };
  addEntries(h, entries, ranks);
  const from = madeFrom(h, itemsOf(files).items);
  return { ...open(files, from), older: from.length < h.state.entries.length };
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
