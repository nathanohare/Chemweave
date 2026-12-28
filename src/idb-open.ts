// One IndexedDB database of the page's, opened when it is first needed and kept open. An opening
// that fails, a connection the browser closes, or one let go so another tab can upgrade the
// database is forgotten, so the next call opens it again instead of failing until the page is reloaded.

/**
 * A function that gives the open database. `upgrade` makes its stores (the request is given for
 * work on what was there), and `what` names it in messages ("The recent files store").
 */
export function idbOpener(name: string, version: number, what: string, upgrade: (r: IDBOpenDBRequest) => void): () => Promise<IDBDatabase> {
  let db: Promise<IDBDatabase> | null = null;
  // (an opening another tab still holds up: the browser keeps it waiting, and any new one behind it without a word, so
  // calls fail at once until it is answered, and then use what it opens)
  let waiting = false;
  const inUse = () => new Error(`${what} is in use by another tab.`);
  return () => {
    if (db) return db;
    if (waiting) return Promise.reject(inUse());
    const p = new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(name, version);
      r.onupgradeneeded = () => upgrade(r);
      r.onsuccess = () => {
        const d = r.result;
        // (the late answer to one that was held up is what the next call gets)
        if (waiting) { waiting = false; db = Promise.resolve(d); }
        const open = db;
        const letGo = () => { if (db === open) db = null; };
        // (let go when another tab needs to upgrade it)
        d.onversionchange = () => { d.close(); letGo(); };
        d.onclose = letGo;
        resolve(d);
      };
      r.onerror = () => { waiting = false; reject(r.error ?? new Error(`${what} could not be opened.`)); };
      r.onblocked = () => { waiting = true; reject(inUse()); };
    });
    db = p;
    p.catch(() => { if (db === p) db = null; });
    return p;
  };
}
