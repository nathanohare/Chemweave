// Where recovery copies and earlier versions are kept. The desktop app keeps them as files in
// its own data folder ("Kept"); a browser keeps them in the page's IndexedDB storage. Keys are
// short paths of plain names: "recovery/<session>/<file>" and "versions/<file id>/<file>".

import { rawBytes } from '../io/raw-bytes';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { idbOpener } from '../idb-open';
import { pathKey } from '../io/same-path';

export interface KeptEntry {
  name: string;
  size: number;
  /** Milliseconds since 1970. */
  modified: number;
  folder: boolean;
}

export interface KeepStore {
  put(key: string, data: Uint8Array): Promise<void>;
  /** Null when there is nothing under the key (the desktop app's: also when it couldn't be read). */
  get(key: string): Promise<Uint8Array | null>;
  /**
   * Null only when there is nothing under the key; throws when it is there but couldn't be read
   * (left out: `get`, which then says the same). Read through `getChecked`.
   */
  getChecked?(key: string): Promise<Uint8Array | null>;
  /** What a folder holds, one level down (nothing when it isn't there). */
  list(folder: string): Promise<KeptEntry[]>;
  /** Delete a copy, or a folder with everything in it. */
  remove(key: string): Promise<void>;
  /** Where the copies are, to say so in AutoSave and Recovery Options. */
  where(): Promise<string>;
}

/** A name that is safe as one part of a key. */
export function keyPart(s: string): string {
  return s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^\.+/, '').slice(0, 100) || 'x';
}

export async function getText(store: KeepStore, key: string): Promise<string | null> {
  const b = await store.get(key);
  return b ? new TextDecoder().decode(b) : null;
}

/** What is under `key`: null only when nothing is, and a throw when it is there but couldn't be read. */
export function getChecked(store: KeepStore, key: string): Promise<Uint8Array | null> {
  return store.getChecked ? store.getChecked(key) : store.get(key);
}

/** The desktop app's word for a kept copy that isn't there (keep.rs, keep_get). */
const NOT_KEPT = 'not kept: ';

/**
 * Why a kept copy couldn't be read, without its key: keep.rs says "Could not read library/place.json:
 * Access is denied.", and the message it goes into names the setting or list in the app's own words.
 */
export function whyUnread(said: string, key: string): string {
  const pre = `Could not read ${key}: `;
  return said.startsWith(pre) ? said.slice(pre.length) : said;
}

export function putText(store: KeepStore, key: string, text: string): Promise<void> {
  return store.put(key, new TextEncoder().encode(text));
}

/** A store whose changes to one key are made in the order they were asked for. */
export interface OrderedStore extends KeepStore {
  /** Everything asked for so far (and what that led to straight away) is done, or has failed. */
  settled(): Promise<void>;
}

/** Whether two keys (each as pathKey gives it) are the same place, or one is a folder the other is in. */
const overlaps = (a: string, b: string): boolean => a === b || a.startsWith(b + '/') || b.startsWith(a + '/');

/**
 * `store`, with each call waiting for the earlier ones it could cross: a write or a delete waits for
 * everything asked before it for the same key (or a folder it is in), and a read for the writes.
 * The desktop app does its file work on several threads, where two calls made one after the other
 * could otherwise finish the other way round: an older copy over a newer one, or a copy written
 * again after it was deleted. A call with nothing before it is passed on at once.
 */
export function inOrder(store: KeepStore): OrderedStore {
  interface Under { key: string; changes: boolean; done: Promise<unknown> }
  const under = new Set<Under>();
  // (the keys are files' names in the desktop app: two spellings may be one file, as same-path.ts says)
  const before = (key: string, changes: boolean) => { const k = pathKey(key); return [...under].filter((u) => (changes || u.changes) && overlaps(u.key, k)).map((u) => u.done); };
  const run = <T>(key: string, changes: boolean, f: () => Promise<T>): Promise<T> => {
    const wait = before(key, changes);
    const answer = wait.length ? Promise.all(wait).then(f) : f();
    const u: Under = { key: pathKey(key), changes, done: answer.then(() => {}, () => {}) };
    under.add(u);
    void u.done.then(() => under.delete(u));
    return answer;
  };
  return {
    put(key, data) {
      // (a copy that has to wait is of the bytes as they are now)
      const bytes = before(key, true).length ? data.slice() : data;
      return run(key, true, () => store.put(key, bytes));
    },
    get: (key) => run(key, false, () => store.get(key)),
    getChecked: (key) => run(key, false, () => getChecked(store, key)),
    list: (folder) => run(folder, false, () => store.list(folder)),
    remove: (key) => run(key, true, () => store.remove(key)),
    where: () => store.where(),
    async settled() {
      while (under.size) {
        await Promise.all([...under].map((u) => u.done));
        // (whoever was waiting for those may ask for the next step now: a version's list after its copy)
        await new Promise((r) => setTimeout(r, 0));
      }
    },
  };
}

/** The desktop app: files in the app's data folder. */
export const desktopStore: OrderedStore = inOrder({
  put: (key, data) => invoke('keep_put', rawBytes(data), { headers: { key } }),
  async get(key) {
    try { return new Uint8Array(await invoke<ArrayBuffer>('keep_get', { key })); } catch { return null; }
  },
  async getChecked(key) {
    try { return new Uint8Array(await invoke<ArrayBuffer>('keep_get', { key })); } catch (e) {
      if (String(e).startsWith(NOT_KEPT)) return null;
      throw new Error(whyUnread(e instanceof Error ? e.message : String(e), key));
    }
  },
  list: (folder) => invoke<KeptEntry[]>('keep_list', { key: folder }),
  remove: (key) => invoke('keep_remove', { key }),
  where: () => invoke<string>('keep_folder'),
});

/** Wait for `p` to end, done or failed, but never longer than `ms`. */
export async function within(p: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((r) => { timer = setTimeout(r, ms); });
  await Promise.race([p.then(() => {}, () => {}), late]);
  clearTimeout(timer);
}

/** The longest a file, a drive or the kept store may take to answer before the person is told, or the step is passed over. */
export const ANSWER_MS = 30_000;

/** `p`, or a failure saying `why` when it has not ended within `ms` (a drive that stopped answering never does). What it was goes on beside it. */
export async function inTime<T>(p: Promise<T>, ms: number, why: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(why)), ms); });
  try { return await Promise.race([p, late]); } finally { clearTimeout(timer); }
}

/** The longest closing the window waits for its last steps and kept copies still being written. */
export const KEPT_CLOSE_MS = 10_000;

/**
 * Before the window closes (or the app restarts): what is left to do (`steps`, in order: the lock
 * files and recovery copies taken away, say), then the kept copies still being written are finished,
 * all of it never taking longer than `ms`: a write to a drive that has stopped answering never ends,
 * and the window must still close. For the same reason a step that takes more than its share of the
 * time doesn't keep the next from starting; it is still waited for at the end. A step that fails is
 * passed over. (Each copy is written whole or not at all, so one cut off leaves what was kept before it.)
 */
export async function keptWritten(steps: (() => unknown)[] = [], ms = KEPT_CLOSE_MS, store: OrderedStore = desktopStore): Promise<void> {
  const all = async () => {
    const begun: Promise<unknown>[] = [];
    for (const step of steps) {
      const p = (async () => { await step(); })().catch(() => {});
      begun.push(p);
      await within(p, ms / (steps.length + 1));
    }
    await Promise.all(begun);
    await store.settled();
  };
  await within(all(), ms);
}

/** Copies kept in memory (tests, and browsers that block storage). */
export function memoryStore(clock: () => number = Date.now): KeepStore & { files: Map<string, { data: Uint8Array; modified: number }> } {
  const files = new Map<string, { data: Uint8Array; modified: number }>();
  return {
    files,
    async put(key, data) { files.set(key, { data: data.slice(), modified: clock() }); },
    async get(key) { return files.get(key)?.data.slice() ?? null; },
    async list(folder) { return listKeys(folder, [...files].map(([k, v]) => ({ key: k, size: v.data.length, modified: v.modified }))); },
    async remove(key) { for (const k of [...files.keys()]) if (k === key || k.startsWith(key + '/')) files.delete(k); },
    async where() { return 'memory (not kept after closing)'; },
  };
}

/** One level of a flat list of keys, as folders and files. */
function listKeys(folder: string, all: { key: string; size: number; modified: number }[]): KeptEntry[] {
  const pre = folder.replace(/\/$/, '') + '/';
  const out = new Map<string, KeptEntry>();
  for (const f of all) {
    if (!f.key.startsWith(pre)) continue;
    const rest = f.key.slice(pre.length);
    const slash = rest.indexOf('/');
    const name = slash < 0 ? rest : rest.slice(0, slash);
    const had = out.get(name);
    if (slash < 0) out.set(name, { name, size: f.size, modified: f.modified, folder: false });
    else out.set(name, { name, size: (had?.size ?? 0) + f.size, modified: Math.max(had?.modified ?? 0, f.modified), folder: true });
  }
  return [...out.values()];
}

/**
 * A browser: the page's IndexedDB storage. Each copy's bytes are in "kept"; its size and time are
 * also in "sizes", so listing a folder and deleting never read the copies themselves (a file's
 * 30 versions of a large deck would otherwise be read at every save).
 */
export function browserStore(): KeepStore {
  let asked = false;
  const opened = idbOpener('chem-illustrator-kept', 2, 'The store for recovery copies and versions', (r) => {
    const d = r.result;
    const had = d.objectStoreNames.contains('kept');
    if (!had) d.createObjectStore('kept');
    if (!d.objectStoreNames.contains('sizes')) {
      const sizes = d.createObjectStore('sizes');
      // (once, from version 1: the sizes of what is kept already)
      if (had) {
        const c = r.transaction!.objectStore('kept').openCursor();
        c.onsuccess = () => {
          const at = c.result;
          if (!at) return;
          const row = at.value as Row;
          sizes.put({ size: row.data.length, modified: row.modified } satisfies Size, at.key);
          at.continue();
        };
      }
    }
  });
  const open = () => {
    // ask the browser to keep this storage when space runs short (it may still say no, or ask the person)
    if (!asked) { asked = true; void navigator.storage?.persist?.().catch(() => false); }
    return opened();
  };
  type Row = { data: Uint8Array; modified: number };
  type Size = { size: number; modified: number };
  /** Work on both stores at once, done when the browser has written it all. */
  const both = async (mode: IDBTransactionMode, f: (kept: IDBObjectStore, sizes: IDBObjectStore) => void): Promise<void> => {
    const t = (await open()).transaction(['kept', 'sizes'], mode);
    return new Promise((resolve, reject) => {
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
      f(t.objectStore('kept'), t.objectStore('sizes'));
    });
  };
  // Everything under a folder: the keys from "folder/" up to (not including) "folder0", as '0'
  // comes straight after '/'.
  const under = (folder: string) => {
    const pre = folder.replace(/\/$/, '') + '/';
    return IDBKeyRange.bound(pre, pre.slice(0, -1) + '0', false, true);
  };
  const sizesUnder = async (folder: string) => {
    const s = (await open()).transaction('sizes', 'readonly').objectStore('sizes');
    const out: { key: string; size: number; modified: number }[] = [];
    return new Promise<typeof out>((resolve, reject) => {
      const r = s.openCursor(under(folder));
      r.onsuccess = () => {
        const c = r.result;
        if (!c) { resolve(out); return; }
        const z = c.value as Size;
        out.push({ key: String(c.key), size: z.size, modified: z.modified });
        c.continue();
      };
      r.onerror = () => reject(r.error);
    });
  };
  return {
    async put(key, data) {
      const modified = Date.now();
      await both('readwrite', (kept, sizes) => {
        kept.put({ data: data.slice(), modified } satisfies Row, key);
        sizes.put({ size: data.length, modified } satisfies Size, key);
      });
    },
    async get(key) {
      const s = (await open()).transaction('kept', 'readonly').objectStore('kept');
      const r = await new Promise<Row | undefined>((resolve, reject) => {
        const q = s.get(key);
        q.onsuccess = () => resolve(q.result as Row | undefined);
        q.onerror = () => reject(q.error);
      });
      return r ? r.data : null;
    },
    async list(folder) { return listKeys(folder, await sizesUnder(folder)); },
    async remove(key) {
      // the copy itself and everything under it, deleted by key without reading any of them
      await both('readwrite', (kept, sizes) => {
        for (const st of [kept, sizes]) { st.delete(key); st.delete(under(key)); }
      });
    },
    async where() { return 'this browser’s storage for the page'; },
  };
}

/** The page's one browser store, and the storage it opens: every part of the app asks through it, so one held up by another tab isn't waited for by a second request behind it. */
let shared: { of: IDBFactory; store: KeepStore } | null = null;

/** The store for where the app is running. */
export function keepStore(): KeepStore {
  if (isTauri()) return desktopStore;
  if (typeof indexedDB === 'undefined') return memoryStore();
  if (shared?.of !== indexedDB) shared = { of: indexedDB, store: browserStore() };
  return shared.store;
}
