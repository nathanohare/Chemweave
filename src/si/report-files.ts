// Reading a compound's HRMS report files (hrms/), as SI Assistant reads them: what a file is is
// decided from its name, size and whether it is a folder before anything is read (instrument raw
// data, often gigabytes, is never read; a raw-data folder is kept, not "missing"); a data file is
// read in a background worker; and what was read is remembered until the file changes (its size
// or time), so the SI page and the compiled SI read each file once.

import { inTime } from '../keep/store';
import type { SiFolder } from './folder';
import { notOpened, readReport, readReportBytes, reportWithoutReading, type PdfText, type ReportData, type ReportFileInfo } from './ms-reports';
import type { ReportRequest, ReportResponse } from '../worker/ms-report-worker';

// ---------------------------------------------------------------- the background worker

let worker: Worker | null | undefined;
let next = 1;
/** Files to read, one at a time: the first is with the worker, the others still here (so a worker that stops takes only its own file with it). */
const waiting: { id: number; name: string; bytes: Uint8Array; resolve: (d: ReportData) => void }[] = [];
let active = false;

const stopped = (name: string): ReportData => ({
  name, kind: 'file', mz: [], intensity: [], measured: new Set(), calculated: [], readable: false, profile: false, scans: 0,
  message: `${name} could not be read (it may be damaged, or too large to read here): the reading stopped. Export a peak list or a PDF report of the spectrum and add that.`,
});

function start(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    if (typeof Worker === 'undefined') return (worker = null);
    worker = import.meta.env.DEV
      ? new Worker(new URL('../worker/ms-report-worker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('../worker/ms-report-worker.ts', import.meta.url));
    worker.onmessage = (e: MessageEvent<ReportResponse>) => {
      const w = waiting[0];
      if (!active || !w || w.id !== e.data.id) return;
      waiting.shift();
      active = false;
      w.resolve(e.data.data);
      pump();
    };
    // (out of memory, say: the file being read says so, and the files after it are read by a new worker)
    worker.onerror = () => {
      worker?.terminate();
      worker = undefined;
      if (active) { const w = waiting.shift(); active = false; w?.resolve(stopped(w.name)); }
      pump();
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** Hand the next file to the worker (read here when no worker can run any more). */
function pump(): void {
  while (!active && waiting.length) {
    const w = waiting[0];
    const wk = start();
    if (!wk) { waiting.shift(); w.resolve(readReportBytes(w.bytes, w.name)); continue; }
    active = true;
    try {
      wk.postMessage({ id: w.id, bytes: w.bytes, name: w.name } satisfies ReportRequest, [w.bytes.buffer as ArrayBuffer]);
    } catch {
      active = false;
      waiting.shift();
      w.resolve(stopped(w.name));
    }
  }
}

/** A report that isn't a PDF, read in the background worker (here when no worker can run). The bytes are handed over to the worker: don't use them after. */
export function readInBackground(bytes: Uint8Array, name: string): Promise<ReportData> {
  if (!start()) return Promise.resolve(readReportBytes(bytes, name));
  const own = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer ? bytes : bytes.slice();
  return new Promise((resolve) => {
    waiting.push({ id: next++, name, bytes: own, resolve });
    pump();
  });
}

// ---------------------------------------------------------------- room

/** The report files read and not yet gone through, in bytes: more wait, except that one by itself is read whatever its size. */
const MOST_AT_ONCE = 64 * 1024 * 1024;
/** What a file whose size isn't known counts as. */
const UNKNOWN_SIZE = 16 * 1024 * 1024;
/** How long a file keeps others waiting, in ms: one on a drive that stopped answering doesn't hold up the rest for good. */
const MOST_WAIT = 20_000;
/** How long a folder or a file may take to answer, in ms, before what waits for it goes on without it (a drive that stopped answering never does), and how many bytes in each ms a slow drive gives at the least. */
const MOST_READ = 60_000, SLOWEST = 500, MOST_FOR_SIZE = 600_000;
/** The same while the folder's drive still owes an answer that was given up on: each of a hundred reports doesn't wait a minute. */
const MOST_AFTER = 5_000;
const owed = new WeakMap<SiFolder, number>();
/** How many answers the folder's drive still owes: those given up on that have not come since. */
export const answersOwed = (folder: SiFolder): number => owed.get(folder) ?? 0;
/** It did not answer in time. */
export class NoAnswer extends Error {}

/** What the folder answers to `ask`, or NoAnswer when it takes too long. It is waited for beside that all the same: `late` gets what it was. */
async function answered<T>(folder: SiFolder, ask: () => Promise<T>, size = 0, late?: (got: T) => void): Promise<T> {
  const p = ask(), left = (): number => owed.get(folder) ?? 0;
  let isLate = false;
  // (a damaged folder can give any size: a timer takes no number past 2^31, nor NaN)
  const limit = (left() ? MOST_AFTER : MOST_READ) + Math.min(MOST_FOR_SIZE, (size >= 0 ? size : UNKNOWN_SIZE) / SLOWEST);
  try { return await inTime(p, limit, 'late').catch((e: unknown) => { if (e instanceof Error && e.message === 'late') { isLate = true; throw new NoAnswer('the drive it is on gave no answer'); } throw e; }); } finally {
    if (isLate) {
      owed.set(folder, left() + 1);
      p.then((got) => late?.(got), () => undefined).finally(() => owed.set(folder, left() - 1)).catch(() => undefined);
    }
  }
}
/** What `ask` reads from the project's folder, or NoAnswer. */
export const askInTime = <T>(folder: SiFolder, ask: () => Promise<T>): Promise<T> => answered(folder, ask, UNKNOWN_SIZE);
/** The bytes of a file of the project's folder, or NoAnswer. */
export const readInTime = (folder: SiFolder, path: string, size = UNKNOWN_SIZE): Promise<Uint8Array | null> => answered(folder, () => folder.readBytes(path), size);
let taken = 0;
const inLine: { size: number; go: () => void }[] = [];

function letIn(): void {
  while (inLine.length && (!taken || taken + inLine[0].size <= MOST_AT_ONCE)) { // bounded: each turn takes one off the line
    const w = inLine.shift()!;
    taken += w.size;
    w.go();
  }
}

/** Does `f` once there is room for a file of `size` bytes, in the order asked. */
async function withRoom<T>(size: number, f: () => Promise<T>): Promise<T> {
  if (!(size >= 0 && size < Infinity)) size = UNKNOWN_SIZE;
  await new Promise<void>((go) => { inLine.push({ size, go }); letIn(); });
  let held = true;
  const free = (): void => { if (held) { held = false; taken -= size; letIn(); } };
  const timer = setTimeout(free, MOST_WAIT);
  try { return await f(); } finally { clearTimeout(timer); free(); }
}

// ---------------------------------------------------------------- remembered

const CACHE_MAX = 64;
const cache = new Map<string, ReportData>();

/** Forget every report read (tests; a project closed). */
export function forgetReports(): void { cache.clear(); }

/**
 * What can be read from the report file `name` in the folder `dir` of the project (a compound's
 * hrms/). Never throws. Remembered while the file's size and time are unchanged (when the folder
 * gives them); a file that can't be opened just now is tried again next time.
 */
export async function readReportFile(folder: SiFolder, dir: string, name: string, pdfText?: PdfText): Promise<ReportData> {
  const list = (at: string) => answered(folder, () => folder.entries(at)).catch((e: unknown) => { if (e instanceof NoAnswer) return null; return []; });
  const listing = await list(dir);
  if (!listing) return notOpened(name, 'no answer');
  const entry = listing.find((e) => e.name === name) ?? listing.find((e) => e.name.toLowerCase() === name.toLowerCase());
  // (the file as the folder names it: found whatever its case, it is read by that name)
  const path = dir ? `${dir}/${entry?.name ?? name}` : entry?.name ?? name;
  let key: string | null = null;
  if (entry) {
    if (entry.modified) key = [folder.where, path, entry.size ?? '', entry.modified, entry.folder ? 'folder' : 'file'].join('\0');
    const hit = key !== null ? cache.get(key) : undefined;
    if (hit) { cache.delete(key!); cache.set(key!, hit); return hit; }
    const info: ReportFileInfo = { size: entry.size ?? null, folder: entry.folder };
    if (entry.folder) info.children = (await list(path) ?? []).map((e) => e.name);
    const known = reportWithoutReading(name, info);
    if (known) return remember(key, known);
  }
  return withRoom(entry?.size ?? UNKNOWN_SIZE, () => readNow(folder, path, name, key, entry, pdfText));
}

async function readNow(folder: SiFolder, path: string, name: string, key: string | null, entry: { size?: number | null } | undefined, pdfText?: PdfText): Promise<ReportData> {
  let bytes: Uint8Array | null;
  const read = async (b: Uint8Array | null): Promise<ReportData> => {
    // (a copy goes to the worker: the folder may hold these very bytes, as the in-memory one does)
    const d = await readReport(b, name, pdfText, (x, n) => readInBackground(x.slice(), n));
    return b ? remember(key, d) : d;
  };
  // (one that comes too late is remembered for the next time)
  try { bytes = await answered(folder, () => folder.readBytes(path), entry ? entry.size ?? UNKNOWN_SIZE : 0, (late) => { if (late && key !== null) read(late).catch(() => undefined); }); } catch (e) { return notOpened(name, e instanceof NoAnswer ? 'no answer' : e instanceof Error ? e.name : 'Error'); }
  return !bytes && entry ? notOpened(name) : read(bytes);
}

function remember(key: string | null, d: ReportData): ReportData {
  if (key === null) return d;
  cache.set(key, d);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return d;
}
