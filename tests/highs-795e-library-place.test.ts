// A Compound Library kept in a folder you picked, and the choice of where it is kept, are read so
// that one that is there but can't be read is never taken for "none": a shared folder that can't be
// looked at for a moment (a share gone, no permission) is not "no library yet" (so the library is
// never written over when the folder is back), and an unreadable choice of place is not "kept in
// the app's own folder" (so this computer's library never silently switches place, and nothing is
// written to the wrong one).

import { beforeEach, describe, expect, it, vi } from 'vitest';

// a pretend disk for the desktop app's file commands: path_exists is false on any error (as
// Path::exists), path_found throws when the place can't be looked at
const disk = new Map<string, string>();
let unreachable = false;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, string>) => {
    if (cmd === 'path_exists') return !unreachable && disk.has(args.path);
    if (cmd === 'path_found') { if (unreachable) throw new Error('The network path was not found.'); return disk.has(args.path); }
    if (cmd === 'read_text_file') { if (unreachable || !disk.has(args.path)) throw new Error('The network path was not found.'); return disk.get(args.path)!; }
    if (cmd === 'write_text_file') { if (unreachable) throw new Error('The network path was not found.'); disk.set(args.path, args.contents); return; }
    throw new Error('unexpected ' + cmd);
  },
}));

import { emptyLibrary, libraryText, parseLibrary, type LibReference } from '../src/library/library';
import { Library, folderPlace, readPlaceChoice, writePlaceChoice, LIBRARY_FILE } from '../src/library/library-store';
import { memoryStore, putText, type KeepStore } from '../src/keep/store';
import { blankRef } from '../src/document/references';

const ref = (id: string, title: string): LibReference => ({ ...blankRef('article', id), title, doi: `10.1/${id}`, added: 1, modified: 1 });
const FOLDER = 'S:/Lab';
const FILE = `${FOLDER}/${LIBRARY_FILE}`;

beforeEach(() => { disk.clear(); unreachable = false; });

describe('a library in a folder you picked that can\'t be looked at is never written over', () => {
  it('the folder unreachable: the read throws, a save writes nothing, and once it is back both are kept', async () => {
    const kept = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'In the shared folder')] });
    disk.set(FILE, kept);
    unreachable = true;
    await expect(folderPlace(FOLDER).read()).rejects.toThrow(/network path/);
    const lib = new Library(folderPlace(FOLDER), 0, 1e9);
    await lib.load();
    expect(lib.problem).toMatch(/could not be read/);
    lib.change((l) => ({ ...l, references: [...l.references, ref('r-2', 'Added here')] }));
    await lib.saveNow();
    expect(lib.problem).toMatch(/could not be saved/);
    unreachable = false;
    expect(disk.get(FILE)).toBe(kept);
    await lib.saveNow();
    expect(parseLibrary(disk.get(FILE)!).references.map((r) => r.id).sort()).toEqual(['r-1', 'r-2']);
  });
});

describe('Library Location: a library that could not be read is not moved as an empty one (outside review of #1243)', () => {
  it('a library that can\'t be read: the move reads it again, and refuses while it can\'t; once it can, it moves with what is in it', async () => {
    const kept = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'Where it is now')] });
    let locked = true;
    const here = { ...folderPlace('L:/Here'), read: async () => { if (locked) throw new Error('locked by another program'); return kept; }, write: async () => { if (locked) throw new Error('locked by another program'); } };
    const lib = new Library(here, 0, 1e9);
    await lib.load();
    expect(lib.problem).toMatch(/could not be read/);
    const other = `${FOLDER}2`;
    await expect(lib.moveTo(folderPlace(other))).rejects.toThrow(/not moved, because it could not be read where it is kept now \(locked by another program\)/);
    // nothing written to the new place, the library still where it was
    expect(disk.has(`${other}/${LIBRARY_FILE}`)).toBe(false);
    expect(lib.place).toBe(here);
    locked = false;
    await lib.moveTo(folderPlace(other));
    expect(parseLibrary(disk.get(`${other}/${LIBRARY_FILE}`)!).references.map((r) => r.id)).toEqual(['r-1']);
  });
});

describe('a choice of place that can\'t be read is not taken for the app\'s own folder', () => {
  /** A store whose place file can't be read while `locked` is set (getChecked throws, get answers null). */
  function store() {
    const mem = memoryStore();
    const s = { locked: false };
    const st: KeepStore = {
      ...mem,
      async get(k) { return k === 'library/place.json' && s.locked ? null : mem.get(k); },
      async getChecked(k) { if (k === 'library/place.json' && s.locked) throw new Error('The file is locked by another program.'); return mem.get(k); },
    };
    return { mem, st, s };
  }

  it('reading the choice throws, and nothing is written to the app\'s own library meanwhile', async () => {
    const { mem, st, s } = store();
    await writePlaceChoice(st, { folder: FOLDER });
    disk.set(FILE, libraryText({ ...emptyLibrary(), references: [ref('r-1', 'In the shared folder')] }));
    s.locked = true;
    await expect(readPlaceChoice(st)).rejects.toThrow(/locked/);
    // no choice kept at all is the app's own folder, as before
    expect(await readPlaceChoice(memoryStore())).toEqual({ folder: null });
    const { placeOnceChosen } = await import('../src/library/library-store');
    const lib = new Library(placeOnceChosen(st), 0, 1e9);
    await lib.load();
    expect(lib.problem).toMatch(/could not be read: its Library Location setting could not be read/);
    lib.change((l) => ({ ...l, references: [...l.references, ref('r-2', 'Added here')] }));
    await lib.saveNow();
    expect(lib.problem).toMatch(/could not be saved/);
    expect(mem.files.has('library/library.json')).toBe(false);
    // once the choice can be read, the library in the chosen folder is the one read and saved
    s.locked = false;
    await lib.saveNow();
    expect(parseLibrary(disk.get(FILE)!).references.map((r) => r.id).sort()).toEqual(['r-1', 'r-2']);
    expect(mem.files.has('library/library.json')).toBe(false);
  });

  it('a choice cut short (not JSON) is taken as one that can\'t be read, not as the app\'s own folder', async () => {
    const mem = memoryStore();
    await putText(mem, 'library/place.json', '{"folder":"S:/La');
    await expect(readPlaceChoice(mem)).rejects.toThrow(/damaged/);
    // (nor is an empty file, as a power cut can leave it: a choice is never written blank, and no choice has no file)
    for (const blank of ['', ' \r\n', '\0\0\0\0']) {
      await putText(mem, 'library/place.json', blank);
      await expect(readPlaceChoice(mem)).rejects.toThrow(/damaged/);
    }
  });
});
