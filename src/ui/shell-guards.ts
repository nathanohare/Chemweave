// Small checks the app shell makes around a wait: what was true before it, and whether it still is.

import { savedOverCheck } from '../keep/shared';
import { NOT_RELAXED } from '../chem/conformer-rank';
import type { FileStamp } from '../keep/recovery';

/**
 * Values kept by drawing and then by shape id: two drawings (a slide and its copy) can hold shapes with
 * the same ids, so what is kept for one must never be found, replaced or cleared through the other.
 */
export class PerDrawing<T> {
  private by = new WeakMap<object, Map<number, T>>();
  get(drawing: object, id: number): T | undefined { return this.by.get(drawing)?.get(id); }
  has(drawing: object, id: number): boolean { return !!this.by.get(drawing)?.has(id); }
  set(drawing: object, id: number, v: T): void {
    const m = this.by.get(drawing) ?? new Map<number, T>();
    m.set(id, v);
    this.by.set(drawing, m);
  }
  delete(drawing: object, id: number): void { this.by.get(drawing)?.delete(id); }
}

/** A selection as one string, to see after a wait whether it is the same one. */
export function selectionKey(atoms: Iterable<number>): string {
  return [...atoms].sort((a, b) => a - b).join(',');
}

/**
 * What a Replace would remove: the selected atoms and every atom of the structures they belong to, as one
 * string. A bond drawn meanwhile that joins the structure to another changes it, with the selection the same.
 */
export function replaceTargetKey(selected: Iterable<number>, structures: Iterable<Iterable<number>>): string {
  return `${selectionKey(selected)}|${[...structures].map((f) => selectionKey(f)).sort().join(';')}`;
}

/**
 * The method a Newman projection is worked out with when its dialog opens: the one it was made with
 * (editing a projection made with GFN2-xTB doesn't switch it to the default), else the default.
 */
export function newmanMethodOf(made: unknown, preferred: 'mmff' | 'xtb'): 'mmff' | 'xtb' {
  // (a method that is not text, from a damaged file, is no method)
  if (made === 'GFN2-xTB') return 'xtb';
  // (NOT_RELAXED is what the MMFF94s+ search gives a molecule it has no parameters for)
  if (typeof made === 'string' && (made.startsWith('MMFF') || made === NOT_RELAXED)) return 'mmff';
  return preferred;
}

/**
 * Whether a web SI project's file changed since it was opened or last saved here. A stamp that could
 * not be read then is not "nothing changed": with the file readable now, it is 'unknown'; and a stamp
 * that can't be read now (`missing` false: the read failed, the file is not known to be gone) is
 * 'unknown' too, as on the desktop. A file known to be gone (`missing`) is left to the save, which
 * makes it again or says why it can't.
 */
export function webSavedOverCheck(kept: FileStamp | null, now: FileStamp | null, missing?: boolean): 'changed' | 'unknown' | null {
  const seen = savedOverCheck(kept, !kept, now, missing);
  return seen === 'missing' ? null : seen;
}

/** A file handle's stamp now, and when it can't be read whether the file is gone (NotFoundError) or the read failed for another reason. */
export async function readWebStamp(handle: { getFile(): Promise<{ lastModified: number; size: number }> }): Promise<{ now: FileStamp | null; missing?: boolean }> {
  try {
    const f = await handle.getFile();
    return { now: { modified: f.lastModified, size: f.size } };
  } catch (e) {
    return { now: null, missing: (e as { name?: string } | null)?.name === 'NotFoundError' };
  }
}

/**
 * Whether the Analysis panel's results are for the drawing as it is now: its version when they were worked
 * out, and how many times a version was restored (a restore can set the version number back to one seen before).
 */
export function analysisCurrent(a: { shown: object; version: number; restores: number }, drawing: object, version: number, restores: number): boolean {
  return a.shown === drawing && a.version === version && a.restores === restores;
}

/**
 * What the Analysis panel's run is for: the drawing's version and its count of restored versions (a save
 * that gives up its own step sets the version back, and the panel's results are marked for the count), the live
 * link's version, and the structures. A run with the same key as the last is not made again, so a key
 * without the count leaves results that were marked out of date for good.
 */
export function analysisRunKey(drawing: { version: number; restores: number }, liveVersion: number, structures: string): string {
  return `${drawing.version}.${drawing.restores}:${liveVersion}:${structures}`;
}

/**
 * The structures with each grouped salt once, as the whole salt: the atoms of a salt (its ions grouped
 * together, as `saltOf` finds them from any one atom) are one structure, however many of its ions were
 * picked and in whatever order, so the set is the same whichever ion was picked first.
 */
export function oneBySalt(frags: readonly Set<number>[], saltOf: (atom: number) => ReadonlySet<number>): Set<number>[] {
  const seen = new Set<number>();
  const out: Set<number>[] = [];
  for (const f of frags) {
    const first = f.values().next();
    if (first.done) continue;
    if (seen.has(first.value)) continue;
    const salt = saltOf(first.value);
    for (const id of salt) seen.add(id);
    for (const id of f) seen.add(id);
    out.push(new Set(salt));
  }
  return out;
}

/** Whether the file problems shown are already those of this key (nothing checked yet: null, never the same, even for an empty list). */
export function fileChecksUnchanged(shown: string | null, key: string, buttonThere: boolean): boolean {
  return shown !== null && shown === key && buttonThere;
}

/** The windows that opened: adding one lets go of those taken out of the page since (their elements are not kept alive). */
export class OpenedWindows extends Set<HTMLElement> {
  override add(w: HTMLElement): this {
    for (const x of this) if (!x.isConnected) this.delete(x);
    return super.add(w);
  }
}

/** What a linked Newman projection was made from: its structure's key, method and source. */
export interface NewmanBasis { key: string; method: string | undefined; source: string }

/** A projection's basis, taken before a wait (values, not the projection: it may be changed in place). */
export function newmanBasis(d: { link?: { key: string }; method?: string; source: string }): NewmanBasis {
  return { key: d.link?.key ?? '', method: d.method, source: d.source };
}

/**
 * What to keep of a linked Newman projection when its recalculation comes back: its kind, turn, mark and
 * look as they are now (changed meanwhile, they stay changed), or null when it is no longer the projection
 * the recalculation began with (made again, or its method or source changed in its dialog meanwhile).
 */
export function newmanAfterWait<L>(before: NewmanBasis, now: { link?: { key: string }; method?: string; source: string; kind: 'newman' | 'sawhorse'; turn: number; mark?: unknown; look: L } | undefined): { kind: 'newman' | 'sawhorse'; turn: number; marked: boolean; look: L } | null {
  if (!now?.link) return null;
  const b = newmanBasis(now);
  if (b.key !== before.key || b.method !== before.method || b.source !== before.source) return null;
  return { kind: now.kind, turn: now.turn, marked: !!now.mark, look: now.look };
}

/**
 * Waits for `load` (a failure of it is not this command's to report: it goes on without), then says
 * whether the command may go on: `left` tells that what it was started on (the drawing, the slide, the
 * text being typed) is no longer there.
 */
export async function continueAfter(load: Promise<unknown>, left: () => boolean): Promise<boolean> {
  await load.catch(() => {});
  return !left();
}

/**
 * Takes what a command needs from the app as it is now (the tab it was started in), then waits, and gives
 * what was taken: not what the app shows when the wait is over, after a tab was switched.
 */
export async function takenBefore<T>(take: () => T, wait: () => Promise<unknown>): Promise<T> {
  const taken = take();
  await wait();
  return taken;
}

/**
 * What a walk over a workbook's cells found, kept until the workbook changes (an edit, an undo or a
 * redo): the Problems box looks every few seconds, and an idle sheet of many cells is not walked
 * again each time.
 */
export class PerBookWalk<T> {
  private by = new WeakMap<object, { mark: unknown[]; found: T }>();
  get(book: { edits: number; historyMark: [object | undefined, number] }, walk: () => T): T {
    const mark = [book.edits, ...book.historyMark];
    const had = this.by.get(book);
    if (had && had.mark.length === mark.length && had.mark.every((m, i) => m === mark[i])) return had.found;
    const found = walk();
    this.by.set(book, { mark, found });
    return found;
  }
}

interface WebFile { getFile(): Promise<{ lastModified: number; size: number; arrayBuffer(): Promise<ArrayBuffer> }> }
/** The stamp of a file in the browser that holds just `data`, whenever its drive says so; null when it holds something else by then. */
export async function stillWritten(handle: WebFile, data: Uint8Array): Promise<FileStamp | null> {
  const sum = async (x: BufferSource): Promise<string> => String(new Uint8Array(await crypto.subtle.digest('SHA-256', x)));
  // (its size and sum are kept, not a project's bytes for as long as the drive is silent)
  const { length } = data, wrote = await sum(data as Uint8Array<ArrayBuffer>);
  return sameFileAs(handle, length, wrote, sum);
}
async function sameFileAs(handle: WebFile, length: number, wrote: string, sum: (x: BufferSource) => Promise<string>): Promise<FileStamp | null> {
  const f = await handle.getFile();
  return f.size === length && await sum(await f.arrayBuffer()) === wrote ? { modified: f.lastModified, size: f.size } : null;
}
