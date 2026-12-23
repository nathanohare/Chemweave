// One IndexedDB database of the page's, opened when it is first needed and kept open. An opening
// that fails, a connection the browser closes, or one let go so another tab can upgrade the
// database is forgotten, so the next call opens it again instead of failing until the page is reloaded.

/**
 * A function that gives the open database. `upgrade` makes its stores (the request is given for
 * work on what was there), and `what` names it in messages ("The recent files store").
 */
export function idbOpener(name: string, version: number, what: string, upgrade: (r: IDBOpenDBRequest) => void): () => Promise<IDBDatabase> {
  let db: Promise<IDBDatabase> | null = null;
  return () => {
    if (db) return db;
    const p = new Promise<IDBDatabase>((resolve, reject) => {
      let failed = false;
      const r = indexedDB.open(name, version);
      r.onupgradeneeded = () => upgrade(r);
      r.onsuccess = () => {
        const d = r.result;
        // (a late answer to an opening that was given up on is let go, and so is the database when another tab needs to upgrade it)
        if (failed) { d.close(); return; }
        d.onversionchange = () => { d.close(); if (db === p) db = null; };
        d.onclose = () => { if (db === p) db = null; };
        resolve(d);
      };
      r.onerror = () => { failed = true; reject(r.error ?? new Error(`${what} could not be opened.`)); };
      r.onblocked = () => { failed = true; reject(new Error(`${what} is in use by another tab.`)); };
    });
    db = p;
    p.catch(() => { if (db === p) db = null; });
    return p;
  };
}
