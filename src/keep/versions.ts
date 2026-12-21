// File > Versions and Recovery > Version History: each time a file is saved, a copy of what was saved is kept in the
// app's own folder, so an earlier state can be opened or brought back. The file as it was before
// the first save here is kept too, so AutoSave can never lose what was there. How many versions
// are kept, and for how long, is set in File > Versions and Recovery > AutoSave and Recovery Options.

import type { KeepStore } from './store';
import { getChecked, getText, putText, keyPart } from './store';

export type VersionKind = 'saved' | 'autosaved' | 'before' | 'restored';

export interface Version {
  /** The copy's file in the file's versions folder. */
  file: string;
  /** When it was saved. */
  at: number;
  how: VersionKind;
  size: number;
  /** To skip a version that is the same as the one before. */
  hash: string;
}

interface Index {
  /** The file's full path (or its name, in a browser). */
  path: string;
  versions: Version[];
}

const FOLDER = 'versions';
const INDEX = 'index.json';

/** What each kind of version is called in the window. */
export const VERSION_LABEL: Record<VersionKind, string> = {
  saved: 'Saved',
  autosaved: 'AutoSaved',
  before: 'As it was before saving here',
  restored: 'Before an earlier version was restored',
};

/** FNV-1a, 64 bits as hex: a short, stable name for a file's folder, and a check for repeats. */
export function fnv64(bytes: Uint8Array): string {
  let h = 0xcbf29ce484222325n;
  const p = 0x100000001b3n, m = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i++) h = ((h ^ BigInt(bytes[i])) * p) & m;
  return h.toString(16).padStart(16, '0');
}

/** A quicker check for large files: 32-bit FNV-1a with the length. */
export function contentHash(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0') + '-' + bytes.length.toString(36);
}

/** The same file whatever the capitals of a Windows path. */
export function fileKey(path: string): string {
  const win = /^[a-zA-Z]:[\\/]|^\\\\/.test(path);
  const norm = win ? path.replace(/\//g, '\\').toLowerCase() : path;
  return fnv64(new TextEncoder().encode(norm));
}

const TOO_LATE = 'Version History took too long to answer';

/**
 * Each file's list being read and written again (by its folder): one change at a time, so a save's
 * version and a removal or tidy that overlap it (each reads the list, then writes it whole) can't
 * write over each other's change. Shared by every Versions in this window (two Keepers of the same
 * files wait for each other too); another window of the app has its own, and isn't waited for.
 */
const chains = new Map<string, Promise<unknown>>();

/**
 * Run `f` after the changes to the same list started before it. The caller of one that takes more than `ms`
 * is told so; the next change waits for the stalled one to finish (`settleMs` at most), so a write that
 * lands late can't land after a later change's and put its old list back.
 */
function serial<T>(id: string, f: (live: () => boolean) => Promise<T>, ms: number, settleMs: number): Promise<T> {
  let settled: Promise<unknown> = Promise.resolve();
  // (one that never ends, a store call that hangs, fails after `ms`, so it doesn't hold the caller)
  const run = (): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // (one that has given up must not write its list when its store call finally answers: a later change has gone ahead since)
    let live = true;
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => { live = false; reject(new Error(TOO_LATE)); }, ms); });
    const work = f(() => live);
    settled = work.then(() => {}, () => {});
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  };
  const p = (chains.get(id) ?? Promise.resolve()).then(run, run);
  const tail = p.then(() => {}, () => {}).then(() => {
    // (the stalled call itself is waited for, for a longer time than the caller is: one that never answers is let go in the end)
    let cap: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([settled, new Promise((res) => { cap = setTimeout(res, settleMs); })]).finally(() => clearTimeout(cap));
  });
  chains.set(id, tail);
  void tail.then(() => { if (chains.get(id) === tail) chains.delete(id); });
  return p;
}

export class Versions {
  /** How long one change to a list may take before the next one goes ahead (milliseconds). */
  static waitMs = 30_000;
  /** How many times `waitMs` the next change waits for one that went past it to finish, before it goes ahead anyway. */
  static settleTimes = 4;
  /** Files already saved once in this session (their "before" version is kept). */
  private seen = new Set<string>();
  constructor(private store: KeepStore, private now: () => number = Date.now) {}

  private folder(path: string): string {
    return `${FOLDER}/${fileKey(path)}`;
  }

  /** Run `f` after the changes to the same file's list started before it (`id`: the file's folder name). */
  private serial<T>(id: string, f: (live: () => boolean) => Promise<T>): Promise<T> {
    return serial(`${FOLDER}/${id}`, f, Versions.waitMs, Versions.waitMs * Versions.settleTimes);
  }

  /**
   * A file's list. With `toChange`, a list that is there but couldn't be read throws, so it is never
   * written again as empty (which would drop every version); otherwise it reads as empty.
   */
  private async index(path: string, toChange = false): Promise<Index> {
    const key = `${this.folder(path)}/${INDEX}`;
    let text: string | null;
    if (toChange) {
      const b = await getChecked(this.store, key);
      text = b ? new TextDecoder().decode(b) : null;
    } else text = await getText(this.store, key).catch(() => null);
    let r: unknown = null, damaged = false;
    try { r = JSON.parse(text ?? 'null'); } catch { damaged = text !== null; }
    const idx = this.indexFrom(path, r);
    // (a list that isn't one, or names versions without a file or time, is damaged too)
    if (r !== null && !damaged) {
      const vs = typeof r === 'object' ? (r as Index).versions : undefined;
      damaged = !Array.isArray(vs) || vs.length !== idx.versions.length;
    }
    // a damaged list about to be changed is kept beside it under a name of its own first, never written
    // over: the copies it named stay in the folder (tidying keeps a folder with copies its list doesn't name)
    if (damaged && toChange && text !== null) await this.store.put(`${this.folder(path)}/index-damaged-${this.now()}.json`, new TextEncoder().encode(text));
    return idx;
  }

  /** A file's list from what its index.json held. */
  private indexFrom(path: string, r: unknown): Index {
    const versions = r && typeof r === 'object' && Array.isArray((r as Index).versions) ? (r as Index).versions.filter((v) => v && typeof v.file === 'string' && typeof v.at === 'number') : [];
    return { path, versions: versions.map((v) => ({ ...v, file: keyPart(v.file) })) };
  }

  /** The versions kept of a file, newest first. */
  async list(path: string): Promise<Version[]> {
    // newest first; versions kept in the same moment, latest kept first
    return (await this.index(path)).versions.map((v, i) => ({ v, i })).sort((a, b) => b.v.at - a.v.at || b.i - a.i).map((x) => x.v);
  }

  async read(path: string, v: Version): Promise<Uint8Array | null> {
    return this.store.get(`${this.folder(path)}/${keyPart(v.file)}`);
  }

  /** Whether the file's first save in this session is still to come (its old contents should be kept first). */
  firstSave(path: string): boolean {
    return !this.seen.has(fileKey(path));
  }

  /**
   * Keep a version of a file. `keep` versions at most (0 keeps none), none older than `days` (0: no limit).
   * `every` minutes: an AutoSave adds a version only when the newest is at least that old.
   * Returns false when nothing was added (switched off, too soon, or the same as the newest).
   */
  async add(path: string, data: Uint8Array, how: VersionKind, opts: { keep: number; days: number; every?: number; ext: string }): Promise<boolean> {
    if (how === 'saved' || how === 'autosaved') this.seen.add(fileKey(path));
    if (opts.keep <= 0) return false;
    return this.serial(fileKey(path), (live) => this.addNow(path, data, how, opts, live));
  }

  private async addNow(path: string, data: Uint8Array, how: VersionKind, opts: { keep: number; days: number; every?: number; ext: string }, live: () => boolean = () => true): Promise<boolean> {
    const idx = await this.index(path, true);
    const now = this.now();
    const newest = idx.versions.reduce<Version | null>((a, v) => (!a || v.at >= a.at ? v : a), null);
    const hash = contentHash(data);
    if (newest && newest.hash === hash) return false;
    // AutoSaves are spaced out from the last save kept (not from the file as it was before)
    const lastSave = idx.versions.reduce((a, v) => (v.how === 'saved' || v.how === 'autosaved' ? Math.max(a, v.at) : a), -Infinity);
    if (how === 'autosaved' && opts.every && now - lastSave < opts.every * 60_000) return false;
    const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\..*/, '');
    let file = `${stamp}-${how}.${keyPart(opts.ext.toLowerCase())}`;
    for (let n = 2; idx.versions.some((v) => v.file === file); n++) file = `${stamp}-${how}-${n}.${keyPart(opts.ext.toLowerCase())}`;
    // (a call that was given up on keeps nothing: the list it read is behind by now)
    if (!live()) throw new Error(TOO_LATE);
    await this.store.put(`${this.folder(path)}/${file}`, data);
    if (!live()) {
      // (the copy landed after the give-up, and nothing will list it: taken out again, or left for the tidy-up)
      await this.store.remove(`${this.folder(path)}/${file}`).catch(() => {});
      throw new Error(TOO_LATE);
    }
    idx.versions.push({ file, at: now, how, size: data.length, hash });
    const pruning = { listing: false };
    try {
      await this.prune(idx, opts, live, pruning);
    } catch (e) {
      // (the list was not begun, so nothing lists the new copy: it goes, as the one that landed late does; one whose list
      // write was begun may still land with it, so it stays: the maintainer)
      if (!pruning.listing) await this.store.remove(`${this.folder(path)}/${file}`).catch(() => {});
      throw e;
    }
    return true;
  }

  /** Mark the file as saved in this session without keeping anything (Version History off, or nothing there before). */
  saw(path: string): void {
    this.seen.add(fileKey(path));
  }

  remove(path: string, v: Version): Promise<void> {
    return this.serial(fileKey(path), async (live) => {
      const idx = await this.index(path, true);
      idx.versions = idx.versions.filter((x) => x.file !== v.file);
      if (!live()) throw new Error(TOO_LATE);
      // (the list first, then the file: one that stops between the two leaves an unlisted copy, which the tidy-up takes when it is set to a number of days, not a listed version without its file)
      await this.writeIndex(idx);
      // (the list is written, so the version is gone: a file that can't be taken out now is left for the tidy-up, not reported as a failure)
      await this.store.remove(`${this.folder(path)}/${keyPart(v.file)}`).catch(() => {});
    });
  }

  /** Delete versions past the limits for every file, not only those saved lately (when the app starts). */
  async tidy(opts: { keep: number; days: number }): Promise<void> {
    // switched off: what was kept stays until it is switched on again
    if (opts.keep <= 0) return;
    const now = this.now();
    for (const e of await this.store.list(FOLDER)) {
      if (!e.folder) continue;
      await this.serial(e.name, async (live) => {
        let r: Index | null = null;
        try { r = JSON.parse((await getText(this.store, `${FOLDER}/${e.name}/${INDEX}`)) ?? 'null'); } catch { /* left as it is */ }
        if (!r || typeof r.path !== 'string' || fileKey(r.path) !== e.name) return;
        // (the list just read, not read again: a second read that failed would look like an empty list, and the folder would go)
        const idx = this.indexFrom(r.path, r);
        if (idx.versions.length) await this.prune(idx, opts, live);
        // unlisted copies (a copy kept before a failed list write, or a damaged list set aside)
        // stay until they are `days` old (when the folder can't be listed, it stays)
        const there = await this.store.list(`${FOLDER}/${e.name}`).catch(() => null);
        if (!there) return;
        const listed = new Set(idx.versions.map((v) => v.file));
        const kept: typeof there = [];
        for (const f of there) {
          if (f.name === INDEX || listed.has(f.name)) { kept.push(f); continue; }
          if (f.modified > 0 && opts.days > 0 && now - f.modified > opts.days * 86_400_000) {
            if (!live()) throw new Error(TOO_LATE);
            const gone = await this.store.remove(`${FOLDER}/${e.name}/${f.name}`).then(() => true, () => false);
            if (!gone) kept.push(f);
          } else {
            kept.push(f);
          }
        }
        if (!idx.versions.length && kept.every((f) => f.name === INDEX)) {
          if (!live()) throw new Error(TOO_LATE);
          await this.store.remove(`${FOLDER}/${e.name}`);
        }
      });
    }
  }

  private async prune(idx: Index, opts: { keep: number; days: number }, live: () => boolean = () => true, state?: { listing: boolean }): Promise<void> {
    const now = this.now();
    // (newest first; of versions kept in the same moment, the latest kept first, as in list())
    const sorted = idx.versions.map((v, i) => ({ v, i })).sort((a, b) => b.v.at - a.v.at || b.i - a.i).map((x) => x.v);
    const keep = sorted.filter((v, i) => i < opts.keep && (!opts.days || now - v.at <= opts.days * 86_400_000));
    const drop = sorted.filter((v) => !keep.includes(v));
    // (an operation that was given up on writes nothing: its list was read before later changes)
    if (!live()) throw new Error(TOO_LATE);
    // (left in the order they were kept, which tells those of the same moment apart)
    idx.versions = idx.versions.filter((v) => keep.includes(v));
    // (the list first, then the files: one that stops between leaves unlisted copies, which the tidy-up takes when it is set to a number of days, not a listed version without its file)
    if (state) state.listing = true;
    // (a write that failed outright landed nothing; one that is still going when the call is given up on may yet)
    try { await this.writeIndex(idx); } catch (e) { if (state) state.listing = false; throw e; }
    // (the list is written, so the save is done: taking the old files out is best effort, and one that fails (a file in use) or
    // comes after a give-up leaves an unlisted copy, which the tidy-up takes once it is `days` old, and never fails the save: the maintainer)
    for (const v of drop) {
      if (!live()) return;
      await this.store.remove(`${this.folder(idx.path)}/${v.file}`).catch(() => {});
    }
  }

  private writeIndex(idx: Index): Promise<void> {
    return putText(this.store, `${this.folder(idx.path)}/${INDEX}`, JSON.stringify(idx));
  }
}
