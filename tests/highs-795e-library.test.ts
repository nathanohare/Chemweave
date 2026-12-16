// A library kept in the app's own store that is there but can't be read (a file locked by another
// program, a disk error) is never taken for "no library yet": the save stops and says so, and the
// library there is never written over with this computer's copy, empty or partial. The desktop
// store's plain get answers null for a file it can't read; getChecked throws then, as here.

import { afterEach, describe, expect, it } from 'vitest';
import { emptyLibrary, libraryText, parseLibrary, type LibReference } from '../src/library/library';
import { Library, storePlace } from '../src/library/library-store';
import { memoryStore, type KeepStore } from '../src/keep/store';
import { blankRef } from '../src/document/references';

const KEY = 'library/library.json';
const ref = (id: string, title: string): LibReference => ({ ...blankRef('article', id), title, doi: `10.1/${id}`, added: 1, modified: 1 });

/** A store as the desktop app's: `get` reads a file it can't read as missing, `getChecked` throws. */
function lockedStore() {
  const mem = memoryStore();
  // unreadable: how many reads fail; after: when set, reads succeed this many times, then all fail
  const s = { unreadable: 0, after: -1 };
  const can = () => {
    if (s.after === 0) return false;
    if (s.after > 0) { s.after--; return true; }
    return s.unreadable > 0 ? (s.unreadable--, false) : true;
  };
  const store: KeepStore = {
    ...mem,
    async get(k) { return k === KEY && !can() ? null : mem.get(k); },
    async getChecked(k) { if (k === KEY && !can()) throw new Error('The file is locked by another program.'); return mem.get(k); },
  };
  const text = () => { const f = mem.files.get(KEY); return f ? new TextDecoder().decode(f.data) : null; };
  return { mem, store, s, text };
}

const libs: Library[] = [];
afterEach(() => { libs.length = 0; });

describe('a library that is there but can\'t be read is never written over', () => {
  it('a save with the file unreadable writes nothing and says why', async () => {
    const { mem, store, s, text } = lockedStore();
    const kept = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Kept on disk')] });
    await mem.put(KEY, new TextEncoder().encode(kept));
    s.unreadable = 100;
    const lib = new Library(storePlace(store), 0, 1e9);
    libs.push(lib);
    await lib.load();
    expect(lib.problem).toMatch(/could not be read/);
    lib.change((l) => ({ ...l, references: [...l.references, ref('r-2', 'Added here')] }));
    await lib.saveNow();
    // the file is as it was, and the person is told the save failed
    expect(text()).toBe(kept);
    expect(lib.problem).toMatch(/could not be saved: The file is locked/);
    // once it can be read again, both are kept
    s.unreadable = 0;
    await lib.saveNow();
    expect(parseLibrary(text()).references.map((r) => r.id).sort()).toEqual(['r-1', 'r-2']);
    expect(lib.problem).toBe('');
  });

  it('a read just before writing that fails is not taken for an empty library', async () => {
    const { mem, store, s, text } = lockedStore();
    await mem.put(KEY, new TextEncoder().encode(libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Kept on disk')] })));
    const lib = new Library(storePlace(store), 0, 1e9);
    libs.push(lib);
    await lib.load();
    lib.change((l) => ({ ...l, references: [...l.references, ref('r-2', 'Added here')] }));
    // another computer adds one; this save's first read sees it, and every read after that fails
    const there = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Kept on disk'), ref('r-3', 'From another computer')] });
    await mem.put(KEY, new TextEncoder().encode(there));
    s.after = 1;
    await lib.saveNow();
    // the save stops (the second read failed) and says why; nothing is written
    expect(text()).toBe(there);
    expect(lib.problem).toMatch(/could not be saved/);
    s.after = -1;
    await lib.saveNow();
    expect(parseLibrary(text()).references.map((r) => r.id).sort()).toEqual(['r-1', 'r-2', 'r-3']);
  });

  it('a library file that appears after a first read of "none" and can\'t be read is not written over', async () => {
    const { mem, store, s, text } = lockedStore();
    const lib = new Library(storePlace(store), 0, 1e9);
    libs.push(lib);
    await lib.load();
    lib.change((l) => ({ ...l, references: [...l.references, ref('r-2', 'Added here')] }));
    // the first read finds no file; one appears from another computer, and can't be read
    const real = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'From another computer')] });
    let reads = 0;
    const place = storePlace(store);
    const racing = { ...place, read: async () => { if (reads++ === 0) { const none = await place.read(); await mem.put(KEY, new TextEncoder().encode(real)); s.unreadable = 100; return none; } return place.read(); } };
    lib.place = racing;
    await lib.saveNow();
    expect(text()).toBe(real);
    expect(lib.problem).toMatch(/could not be saved/);
  });
});
