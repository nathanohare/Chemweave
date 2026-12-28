// Version History in the web version files a file's versions under a key for the file. The
// desktop app has its path; a browser gives only a "handle", whose name is all it shows, so two
// files with the same name in different folders (A/results.cdxml and B/results.cdxml) would share
// one history. Each handle is kept here (the page's own storage, IndexedDB, as recent-handles.ts
// keeps the recent files) under an id of its own, and found again with the browser's isSameEntry.

import { idbOpener } from '../idb-open';
import type { FileHandle } from '../io/files';

type Handle = FileHandle & { isSameEntry?(other: FileHandle): Promise<boolean> };

/** Where the handles are kept: by id, each with the key its versions are filed under. */
export interface HandleStore {
  all(): Promise<{ key: string; handle: FileHandle }[]>;
  put(key: string, handle: FileHandle): Promise<void>;
}

/** The page's own storage, or null where the browser has none. */
function idbStore(): HandleStore | null {
  if (typeof indexedDB === 'undefined') return null;
  const open = idbOpener('chemweave-version-handles', 1, 'The version handles store', (r) => { r.result.createObjectStore('handles'); });
  const req = <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => open().then((d) => new Promise<T>((resolve, reject) => {
    const r = f(d.transaction('handles', mode).objectStore('handles'));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
  return {
    // (keys and handles read together, in one pass over the store, so a handle can't be paired with another's key)
    all: () => open().then((d) => new Promise((resolve, reject) => {
      const out: { key: string; handle: FileHandle }[] = [];
      const r = d.transaction('handles', 'readonly').objectStore('handles').openCursor();
      r.onsuccess = () => {
        const c = r.result;
        if (!c) { resolve(out); return; }
        out.push({ key: String(c.key), handle: c.value as FileHandle });
        c.continue();
      };
      r.onerror = () => reject(r.error);
    })),
    async put(key, handle) { await req('readwrite', (s) => s.put(handle, key)); },
  };
}

let shared: HandleStore | null | undefined;
/** Keys found, or being found, for handles this session (the same handle object asks once, even when asked twice at once). */
const known = new WeakMap<object, Promise<string | null>>();
/** The key each handle's versions went under while the storage refused: its own from then on, if it has none there. */
const refused = new WeakMap<object, string>();
/** One lookup at a time: two files of the same name saved together would otherwise both take the plain key. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * The key a browser file's versions are filed under. The first file of a name keeps the plain
 * `browser:<name>` key the app used before (so the versions kept until now stay with it); another
 * file of that name gets `browser:<id>:<name>`. Where the page can't keep handles, or the browser
 * can't tell two handles apart, the name alone, as before. `look`: only looked up, for Version
 * History (a file only looked at claims no key: the plain one stays for the file that saves first);
 * null then when the file has no key of its own yet.
 */
export function browserVersionKey(handle: FileHandle, name: string, store: HandleStore | null = (shared ??= idbStore()), look = false): Promise<string | null> {
  const plain = `browser:${handle.name || name}`;
  const h = handle as Handle;
  if (!store || !h.isSameEntry) return Promise.resolve(plain);
  const got = known.get(handle);
  if (got) return got;
  const own = () => `browser:${Math.random().toString(36).slice(2, 10)}:${h.name || name}`;
  const run = async (): Promise<string | null> => {
    const all = await store.all();
    const named = all.filter((e) => e.handle?.name === h.name);
    for (const e of named) {
      if (await h.isSameEntry!(e.handle).catch(() => false)) return e.key;
    }
    const taken = named.some((e) => e.key === plain);
    // (only looked up: a file with no key of its own has no versions listed, never another's kept by name)
    if (look) return refused.get(handle) ?? null;
    const key = refused.get(handle) ?? (taken ? own() : plain);
    await store.put(key, handle);
    return key;
  };
  // (one at a time in this page, and across the app's other windows where the browser has Web Locks: the
  // lookup and the put are one step, so two windows saving files of one name never both take the plain key)
  const locks = (globalThis.navigator as { locks?: { request<T>(name: string, f: () => Promise<T>): Promise<T> } } | undefined)?.locks;
  const find = queue.then(() => (locks ? locks.request('chemweave-version-keys', run) : run())).catch(() => {
    // (storage refused: whether another file of this name has the plain key can't be told, so this one gets a key of its own,
    // and keeps it: versions of two files are never mixed. Asked again at the next save, so that it is found after the page is closed too)
    known.delete(handle);
    let key = refused.get(handle);
    if (!key && !look) refused.set(handle, key = own());
    return key ?? null;
  });
  queue = find;
  // (a key only looked up is not kept: the file's first save still claims one)
  if (!look) known.set(handle, find as Promise<string>);
  return find;
}
