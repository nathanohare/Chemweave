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

import { HISTORY_FILE, hashOf, type Blobs, type BlobValue, type Files } from '../merge/items';
import type { Entry } from '../merge/engine';
import { openHistory, readEntry, type History } from '../merge/history';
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

/** `partly`: not all of it has arrived, or it was damaged; `newer`: made by a newer Chemweave. */
export function readChangeFile(bytes: Uint8Array): ChangeFile | 'partly' | 'newer' {
  const body = bytes.subarray(65);
  if (bytes[64] !== 10 || new TextDecoder().decode(bytes.subarray(0, 64)) !== hashOf(body)) return 'partly';
  let v: unknown;
  try { v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)); } catch { return 'partly'; }
  if (!isObj(v)) return 'partly';
  if (typeof v.version === 'number' && v.version > CHANGE_FILE_VERSION) return 'newer';
  if (v.version !== CHANGE_FILE_VERSION || !isText(v.history) || !Array.isArray(v.entries)) return 'partly';
  const entries = v.entries.map(readEntry);
  if (entries.some((e) => !e)) return 'partly';
  return { history: v.history, by: isText(v.by) ? v.by : '', computer: isText(v.computer) ? v.computer : '', start: isText(v.start) && isHash(v.start) ? v.start : '', done: new Map(isObj(v.done) ? Object.entries(v.done).filter((x): x is [string, string] => isText(x[1])) : []), entries: entries as Entry[] };
}

/** How a history starts, as a file. */
export const startFile = (h: History): Uint8Array => new TextEncoder().encode(JSON.stringify(startOf(h)) + '\n');
export function readStart(b: Uint8Array): unknown[] | null { try { const v: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b)); return Array.isArray(v) ? v : null; } catch { return null; } }
/** How a history starts, as it is written. */
export const startOf = (h: History): unknown[] => [...h.state.start].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k, it]) => [k, it.kind, it.value]);

/**
 * A project's files read as having come from a project that started as `start` says: what they
 * have that it hasn't is one change by someone unknown. For a project file with no history of
 * its own (it had none yet, or a program that knows of none saved it).
 */
export const openFrom = (files: Files, id: string, start: unknown[], entries: readonly Entry[] = [], ranks: ReadonlyMap<string, number> = new Map()): ReturnType<typeof openHistory> =>
  openHistory(new Map(files).set(HISTORY_FILE, new TextEncoder().encode(JSON.stringify({ version: 1, id, start, entries, ranks: entries.map((e) => ranks.get(e.id) ?? null) }))));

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
