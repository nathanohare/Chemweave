// @vitest-environment jsdom
//
// Batch 1307, work that could be lost: Restore Version keeping what the tab has beyond its file, a file
// opened without a stamp, the library's saves when another program keeps writing the same file, Zotero
// sync after a refused save, Library Location's kept choice, and a damaged restart list set aside.

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no desktop'); } }));
vi.mock('../src/ui/keep-ui', async (orig) => ({ ...(await orig<typeof import('../src/ui/keep-ui')>()), choose: vi.fn(async () => 1) }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: vi.fn(async () => ({ library: '12345', key: 'k' })) }));
const disk = vi.hoisted(() => ({ stamp: null as { modified: number; size: number } | null, bytes: null as Uint8Array | null }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  stampOf: async () => disk.stamp,
  readRef: async () => disk.bytes,
  writeFile: async () => {},
}));

import { Keeper } from '../src/keep/keeper';
import { memoryStore, type KeepStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { forgetRestart, keepForRestart, reopenAfterRestart } from '../src/keep/restart';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';
import { Doc } from '../src/model';
import { emptyLibrary, libraryText, parseLibrary, type LibReference, type LibraryData } from '../src/library/library';
import { Library, moveLibrary, readPlaceChoice, type LibraryPlace } from '../src/library/library-store';
import { blankRef } from '../src/document/references';
import type { ZoteroLink } from '../src/library/online';
import { libraryHolder, type LibraryRefsHost } from '../src/ui/library-refs';
import type { HolderPanelContext } from '../src/ui/references-dialog';

const bytes = (s: string) => new TextEncoder().encode(s);
afterEach(() => { disk.stamp = null; disk.bytes = null; });

describe('Restore Version ▸ what the tab has now, kept first', () => {
  /** Restore the older of two .csv versions of a tab with no unsaved changes; the kinds of version kept after. */
  async function restore(over: Partial<Tab>, partOnly: boolean) {
    const tab = { id: 1, name: 'Data.csv', mode: 'sheet', ref: { kind: 'path', path: '/w/Data.csv' }, stamp: { modified: 5000, size: 5 }, dirty: false, savedAt: 0, ...over } as unknown as Tab;
    const ws = { tabs: [tab], fileTabs: [tab], copyOf: async () => ({ name: 'Data.xlsx', data: bytes('the whole workbook') }), token: () => 0, openAs: async () => tab, canAutoSave: () => false, partOnly: () => partOnly } as unknown as Workspace;
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 30, versionsDays: 0, autoSave: false, recoveryMinutes: 0 };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    let t = 1_700_000_000_000;
    (keeper.versions as unknown as { now: () => number }).now = () => (t += 60_000);
    for (const s of ['a,b', 'a,b,c']) await keeper.versions.add('/w/Data.csv', bytes(s), 'saved', { keep: 30, days: 0, ext: 'csv' });
    const [, old] = await keeper.versions.list('/w/Data.csv');
    expect(await (keeper as unknown as { restoreVersion(t: Tab, k: string, v: unknown): Promise<boolean> }).restoreVersion(tab, '/w/Data.csv', old)).toBe(true);
    return (await keeper.versions.list('/w/Data.csv')).map((v) => v.how);
  }

  it('keeps a workbook saved here as .csv whole, though the .csv itself is a version already', async () => {
    disk.stamp = { modified: 5000, size: 5 };
    disk.bytes = bytes('a,b,c');
    expect(await restore({ savedAt: 123 }, true)).toEqual(['restored', 'saved', 'saved']);
    // one saved in its full kind, or only opened from the .csv, has nothing more than the file
    expect(await restore({ savedAt: 123 }, false)).toEqual(['saved', 'saved']);
    expect(await restore({ savedAt: 0 }, true)).toEqual(['saved', 'saved']);
  });

  it('keeps the tab when its file on disk is no longer the one it opened or saved', async () => {
    disk.stamp = { modified: 900_000, size: 3 };
    disk.bytes = bytes('a,b');     // (put back to an older version by another program)
    expect(await restore({}, false)).toEqual(['restored', 'saved', 'saved']);
  });

  it('keeps the tab when no time and size could be read, as it was opened or now', async () => {
    disk.stamp = null;
    disk.bytes = bytes('a,b,c');
    expect(await restore({ stamp: null } as Partial<Tab>, false)).toEqual(['restored', 'saved', 'saved']);
  });
});

/** A real workspace with one new drawing. */
function workspace(): Workspace {
  const h: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, confirmDiscard: async () => true, message: () => {},
    slideFromDrawing: () => {}, slideLabel: (_d, i) => `Slide ${i + 1}`, damagedDeck: () => {},
    pptx: { measure: () => ({ width: 1, ascent: 1, descent: 0, height: 1 }) as never, renderPng: async () => new Uint8Array(), cdxml: () => '' },
  } as unknown as WorkspaceHooks;
  return new Workspace(new Doc(), h);
}
const CDXML = '<?xml version="1.0"?><CDXML BondLength="14.4"><page id="1"><fragment id="2"><n id="3" p="10 10"/><n id="4" p="24 10"/><b id="5" B="3" E="4"/></fragment></page></CDXML>';

describe('File ▸ Open ▸ a file whose time and size couldn’t be read first', () => {
  it('is marked so the first save asks before writing over it', async () => {
    const ws = workspace();
    expect(await ws.openBytes(bytes(CDXML), 'a.cdxml', { kind: 'path', path: '/w/a.cdxml' }, 'a.cdxml', null)).toBe(true);
    expect(ws.active.stamp).toBeNull();
    expect(ws.active.stampUnknown).toBe(true);
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 0, recoveryMinutes: 0 };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    // (the answer picked is Save As…)
    disk.stamp = { modified: 1000, size: 10 };
    expect(await keeper.beforeWrite(ws.active, ws.active.ref, 'a.cdxml', 'saved')).toBe('save-as');
    // one opened with its stamp is saved without a question, as before
    expect(await ws.openBytes(bytes(CDXML), 'b.cdxml', { kind: 'path', path: '/w/b.cdxml' }, 'b.cdxml', { modified: 1000, size: 10 })).toBe(true);
    expect(ws.active.stampUnknown).toBe(false);
    expect(await keeper.beforeWrite(ws.active, ws.active.ref, 'b.cdxml', 'saved')).toBe('go');
  });
  it('is marked when it is reloaded, too', async () => {
    const ws = workspace();
    expect(await ws.openBytes(bytes(CDXML), 'a.cdxml', { kind: 'path', path: '/w/a.cdxml' }, 'a.cdxml', { modified: 1000, size: 10 })).toBe(true);
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 0, recoveryMinutes: 0 };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    disk.bytes = bytes(CDXML);
    expect(await keeper.reload(ws.active)).toBe(true);
    expect([ws.active.stamp, ws.active.stampUnknown]).toEqual([null, true]);
    disk.stamp = { modified: 2000, size: 10 };
    expect(await keeper.beforeWrite(ws.active, ws.active.ref, 'a.cdxml', 'saved')).toBe('save-as');
    // (reloaded again with its stamp: nothing to ask)
    expect(await keeper.reload(ws.active)).toBe(true);
    expect(await keeper.beforeWrite(ws.active, ws.active.ref, 'a.cdxml', 'saved')).toBe('go');
  });
});

const ref = (id: string, modified = 1): LibReference => ({ ...blankRef('article', id), title: id, added: 1, modified });
const lib0 = (...ids: string[]): LibraryData => ({ ...emptyLibrary(), references: ids.map((i) => ref(i)) });
/** What a newer Chemweave might write: a version this one doesn't know. */
const NEWER = JSON.stringify({ version: emptyLibrary().version + 1, references: [], gadgets: ['kept'] });

function place(text: string | null = null) {
  const p = {
    text, reads: 0, writes: 0,
    onRead: null as null | ((n: number) => void),
    onWrite: null as null | (() => void),
    async read() { p.reads++; p.onRead?.(p.reads); return p.text; },
    async write(t: string) { p.writes++; p.text = t; p.onWrite?.(); },
    async readFile() { return null; }, async writeFile() {}, async removeFile() {},
    async where() { return 'memory'; }, async filePath() { return null; },
  };
  return p as typeof p & LibraryPlace;
}

describe('My Library ▸ a save while another computer keeps writing the same file', () => {
  it('leaves a file from a newer version of Chemweave alone when it is the last one read', async () => {
    const p = place(libraryText(lib0('r-1')));
    const lib = new Library(p, 0, 60_000);
    await lib.load();
    const from = p.reads;
    // each read before the write finds the file changed again; the last finds a newer Chemweave's
    p.onRead = (n) => { const i = n - from; if (i > 1 && i < 5) p.text = libraryText(lib0('r-1', `other-${i}`)); if (i === 5) p.text = NEWER; };
    lib.change((l) => ({ ...l, references: [...l.references, ref('mine')] }));
    await lib.saveNow();
    expect(p.text).toBe(NEWER);
    expect(lib.problem).toMatch(/newer version of Chemweave/);
    expect(lib.now.references.map((r) => r.id)).toContain('mine');
  });

  it('merges what the last read found, and writes', async () => {
    const p = place(libraryText(lib0('r-1')));
    const lib = new Library(p, 0, 60_000);
    await lib.load();
    const from = p.reads;
    p.onRead = (n) => { const i = n - from; if (i > 1 && i <= 5) p.text = libraryText(lib0('r-1', `other-${i}`)); };
    lib.change((l) => ({ ...l, references: [...l.references, ref('mine')] }));
    await lib.saveNow();
    expect(lib.problem).toBe('');
    const ids = parseLibrary(p.text).references.map((r) => r.id);
    expect(ids).toContain('mine');
    expect(ids).toContain('other-5');
  });
});

describe('Sync with Zotero ▸ the save refused', () => {
  it('brings the same changes again when a newer Chemweave’s library took the place of the one just saved', async () => {
    const p = place();
    const lib = new Library(p, 60_000, 60_000);
    await lib.load();
    p.onWrite = () => { p.text = NEWER; };
    let written: ZoteroLink | null = null;
    const host = {
      files: () => [], pickPdf: async () => null, openFile: async () => {}, styleChanged: () => {}, location: async () => {}, flash: () => {},
      zotero: { read: async () => null, write: async (l: ZoteroLink | null) => { written = l; } },
      get: async (url: string) => (url.includes('/collections') ? '[]' : JSON.stringify([{ key: 'Z1', version: 4, data: { itemType: 'journalArticle', title: 'From Zotero' } }])),
    } as unknown as LibraryRefsHost;
    const panel = libraryHolder(lib, host).panel!({ picked: () => [], select: () => {}, refresh: () => {}, flash: () => {} } as HolderPanelContext);
    [...panel.el.querySelectorAll('button')].find((b) => b.textContent === 'Sync with Zotero…')!.click();
    await vi.waitFor(() => expect(written).not.toBeNull());
    expect(lib.problem).toMatch(/newer version of Chemweave/);
    expect(written!.version).toBe(0);
    expect(p.text).toBe(NEWER);
  });
});

describe('Library Location ▸ the choice kept for the next start', () => {
  it('is not kept when the new place refuses the library', async () => {
    const store = memoryStore();
    const lib = new Library(place(libraryText(lib0('r-1'))), 0, 60_000);
    await lib.load();
    await expect(moveLibrary(lib, store, place(NEWER), { folder: '/share' })).rejects.toThrow(/not moved/);
    expect(await readPlaceChoice(store)).toEqual({ folder: null });
  });
  it('that can’t be kept is said, rather than taken as done', async () => {
    const store: KeepStore = { ...memoryStore(), put: async () => { throw new Error('the disk is full'); } };
    const lib = new Library(place(libraryText(lib0('r-1'))), 0, 60_000);
    await lib.load();
    await expect(moveLibrary(lib, store, place(), { folder: '/share' })).rejects.toThrow(/Library Location setting could not be saved \(the disk is full\)/);
  });
});

describe('an update that fails after setting a damaged restart list aside', () => {
  it('still says where it went at the next start, though the note couldn’t be written at first', async () => {
    const store = memoryStore();
    const hooks = { liveView: () => null };
    await store.put('restart/tabs.json', bytes('{'));
    await store.put('restart/told-0.cdxml', bytes('unsaved'));
    const failing: KeepStore = { ...store, put: async (k, b) => { if (k === 'restart/tabs.json') throw new Error('disk full'); return store.put(k, b); } };
    await expect(keepForRestart(workspace(), failing, hooks, 3000)).rejects.toThrow('disk full');
    expect(await store.get('restart/tabs.json')).toBeNull();
    await forgetRestart(store, 3000);
    const [aside] = (await store.list('restart/given-up')).map((f) => `restart/given-up/${f.name}`);
    expect(await reopenAfterRestart(workspace(), store, hooks)).toMatchObject({ opened: 0, damaged: aside, noTabs: true });
    // an update that set nothing aside leaves no list
    const plain = memoryStore();
    await forgetRestart(plain, 4000);
    expect(await plain.get('restart/tabs.json')).toBeNull();
  });

  it('writes nothing over a list that is there but couldn’t be read', async () => {
    const store = memoryStore();
    await store.put('restart/tabs.json', bytes('{'));
    await store.put('restart/told-0.cdxml', bytes('unsaved'));
    await keepForRestart(workspace(), store, { liveView: () => null }, 3000).catch(() => {});
    // (a copy set aside is there, and the list on disk is now one with tabs, held by another program)
    const list = bytes(JSON.stringify({ kind: 'restart', made: 2000, tabs: [{ name: 'A', copy: 'told-0.cdxml' }], active: 0 }));
    await store.put('restart/tabs.json', list);
    const locked: KeepStore = { ...store, get: async (k) => (k === 'restart/tabs.json' ? null : store.get(k)), getChecked: async (k) => { if (k === 'restart/tabs.json') throw new Error('locked'); return store.get(k); } };
    const before = [...store.files.keys()].sort();
    await forgetRestart(locked, 3000);
    expect(await store.get('restart/tabs.json')).toEqual(list);
    expect([...store.files.keys()].sort()).toEqual(before);
  });
});
