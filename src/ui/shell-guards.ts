// Small checks the app shell makes around a wait: what was true before it, and whether it still is.

import { savedOverCheck } from '../keep/shared';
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
 * The method a Newman projection is worked out with when its dialog opens: the one it was made with
 * (editing a projection made with GFN2-xTB doesn't switch it to the default), else the default.
 */
export function newmanMethodOf(made: string | undefined, preferred: 'mmff' | 'xtb'): 'mmff' | 'xtb' {
  if (made === 'GFN2-xTB') return 'xtb';
  if (made && made.startsWith('MMFF')) return 'mmff';
  return preferred;
}

/**
 * Whether a web SI project's file changed since it was opened or last saved here. A stamp that could
 * not be read then is not "nothing changed": with the file readable now, it is 'unknown', as on the desktop.
 */
export function webSavedOverCheck(kept: FileStamp | null, now: FileStamp | null): 'changed' | 'unknown' | 'missing' | null {
  return savedOverCheck(kept, !kept, now);
}

/** Whether the Analysis panel's numbers are for the drawing as it is now (its version when they were worked out). */
export function analysisCurrent(a: { shown: object; version: number }, drawing: object, version: number): boolean {
  return a.shown === drawing && a.version === version;
}

/**
 * The structures with each grouped salt once: the atoms of a salt (its ions grouped together, as `saltOf`
 * finds them from any one atom) are one structure, however many of its ions were picked.
 */
export function oneBySalt(frags: readonly Set<number>[], saltOf: (atom: number) => ReadonlySet<number>): Set<number>[] {
  const seen = new Set<number>();
  const out: Set<number>[] = [];
  for (const f of frags) {
    const first = f.values().next();
    if (first.done) continue;
    if (seen.has(first.value)) continue;
    for (const id of saltOf(first.value)) seen.add(id);
    for (const id of f) seen.add(id);
    out.push(f);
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
