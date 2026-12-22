// Where recovery copies and earlier versions are kept. The desktop app keeps them as files in
// its own data folder ("Kept"); a browser keeps them in the page's IndexedDB storage. Keys are
// short paths of plain names: "recovery/<session>/<file>" and "versions/<file id>/<file>".
import { invoke, isTauri } from '@tauri-apps/api/core';
/** A name that is safe as one part of a key. */
export function keyPart(s) {
    return s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^\.+/, '').slice(0, 100) || 'x';
}
export async function getText(store, key) {
    const b = await store.get(key);
    return b ? new TextDecoder().decode(b) : null;
}
/** What is under `key`: null only when nothing is, and a throw when it is there but couldn't be read. */
export function getChecked(store, key) {
    return store.getChecked ? store.getChecked(key) : store.get(key);
}
/** The desktop app's word for a kept copy that isn't there (keep.rs, keep_get). */
const NOT_KEPT = 'not kept: ';
export function putText(store, key, text) {
    return store.put(key, new TextEncoder().encode(text));
}
/** The desktop app: files in the app's data folder. */
export const desktopStore = {
    put: (key, data) => invoke('keep_put', data, { headers: { key } }),
    async get(key) {
        try {
            return new Uint8Array(await invoke('keep_get', { key }));
        }
        catch {
            return null;
        }
    },
    async getChecked(key) {
        try {
            return new Uint8Array(await invoke('keep_get', { key }));
        }
        catch (e) {
            if (String(e).startsWith(NOT_KEPT))
                return null;
            throw e instanceof Error ? e : new Error(String(e));
        }
    },
    list: (folder) => invoke('keep_list', { key: folder }),
    remove: (key) => invoke('keep_remove', { key }),
    where: () => invoke('keep_folder'),
};
/** Copies kept in memory (tests, and browsers that block storage). */
export function memoryStore(clock = Date.now) {
    const files = new Map();
    return {
        files,
        async put(key, data) { files.set(key, { data: data.slice(), modified: clock() }); },
        async get(key) { return files.get(key)?.data.slice() ?? null; },
        async list(folder) { return listKeys(folder, [...files].map(([k, v]) => ({ key: k, size: v.data.length, modified: v.modified }))); },
        async remove(key) { for (const k of [...files.keys()])
            if (k === key || k.startsWith(key + '/'))
                files.delete(k); },
        async where() { return 'memory (not kept after closing)'; },
    };
}
/** One level of a flat list of keys, as folders and files. */
function listKeys(folder, all) {
    const pre = folder.replace(/\/$/, '') + '/';
    const out = new Map();
    for (const f of all) {
        if (!f.key.startsWith(pre))
            continue;
        const rest = f.key.slice(pre.length);
        const slash = rest.indexOf('/');
        const name = slash < 0 ? rest : rest.slice(0, slash);
        const had = out.get(name);
        if (slash < 0)
            out.set(name, { name, size: f.size, modified: f.modified, folder: false });
        else
            out.set(name, { name, size: (had?.size ?? 0) + f.size, modified: Math.max(had?.modified ?? 0, f.modified), folder: true });
    }
    return [...out.values()];
}
/**
 * A browser: the page's IndexedDB storage. Each copy's bytes are in "kept"; its size and time are
 * also in "sizes", so listing a folder and deleting never read the copies themselves (a file's
 * 30 versions of a large deck would otherwise be read at every save).
 */
export function browserStore() {
    let db = null;
    const open = () => db ??= new Promise((resolve, reject) => {
        // ask the browser to keep this storage when space runs short (it may still say no, or ask the person)
        void navigator.storage?.persist?.().catch(() => false);
        const r = indexedDB.open('chem-illustrator-kept', 2);
        r.onupgradeneeded = () => {
            const d = r.result;
            const had = d.objectStoreNames.contains('kept');
            if (!had)
                d.createObjectStore('kept');
            if (!d.objectStoreNames.contains('sizes')) {
                const sizes = d.createObjectStore('sizes');
                // (once, from version 1: the sizes of what is kept already)
                if (had) {
                    const c = r.transaction.objectStore('kept').openCursor();
                    c.onsuccess = () => {
                        const at = c.result;
                        if (!at)
                            return;
                        const row = at.value;
                        sizes.put({ size: row.data.length, modified: row.modified }, at.key);
                        at.continue();
                    };
                }
            }
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
    });
    /** Work on both stores at once, done when the browser has written it all. */
    const both = async (mode, f) => {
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
    const under = (folder) => {
        const pre = folder.replace(/\/$/, '') + '/';
        return IDBKeyRange.bound(pre, pre.slice(0, -1) + '0', false, true);
    };
    const sizesUnder = async (folder) => {
        const s = (await open()).transaction('sizes', 'readonly').objectStore('sizes');
        const out = [];
        return new Promise((resolve, reject) => {
            const r = s.openCursor(under(folder));
            r.onsuccess = () => {
                const c = r.result;
                if (!c) {
                    resolve(out);
                    return;
                }
                const z = c.value;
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
                kept.put({ data: data.slice(), modified }, key);
                sizes.put({ size: data.length, modified }, key);
            });
        },
        async get(key) {
            const s = (await open()).transaction('kept', 'readonly').objectStore('kept');
            const r = await new Promise((resolve, reject) => {
                const q = s.get(key);
                q.onsuccess = () => resolve(q.result);
                q.onerror = () => reject(q.error);
            });
            return r ? r.data : null;
        },
        async list(folder) { return listKeys(folder, await sizesUnder(folder)); },
        async remove(key) {
            // the copy itself and everything under it, deleted by key without reading any of them
            await both('readwrite', (kept, sizes) => {
                for (const st of [kept, sizes]) {
                    st.delete(key);
                    st.delete(under(key));
                }
            });
        },
        async where() { return 'this browser’s storage for the page'; },
    };
}
/** The store for where the app is running. */
export function keepStore() {
    if (isTauri())
        return desktopStore;
    return typeof indexedDB !== 'undefined' ? browserStore() : memoryStore();
}
