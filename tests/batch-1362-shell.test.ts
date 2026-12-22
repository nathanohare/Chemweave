// @vitest-environment jsdom
//
// Batch 1362, tabs and the library: a workspace's files and an SI project open behind the tab
// showing, two Zotero libraries whose items have one key, a damaged Library Location setting, and
// store errors without the store's own file names.
//
// Files are kept in a pretend disk; everything is built here. Functions new in this branch are
// read inside the tests, so the file loads on the code before the fixes.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, Uint8Array>();
/** What the desktop app's store says when it is asked for a copy ('': the copy isn't there). */
let refusal = '';
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    if (cmd === 'read_binary_file') {
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(a.path);
    // (as the desktop app answers: the reason as text, src-tauri/src/keep.rs, read_error)
    if (cmd === 'keep_get') return Promise.reject(refusal ? `Could not read ${a.key}: ${refusal}` : `not kept: ${a.key}`);
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';
import { writeCdxml } from '../src/io/cdxml-write';
import { workspaceText } from '../src/io/workspace-file';
import { SiProject } from '../src/si/project';
import { MemoryFolder } from '../src/si/folder';
import { desktopStore, getChecked, memoryStore, putText } from '../src/keep/store';
import { emptyLibrary } from '../src/library/library';
import { applyZotero } from '../src/library/online';
import { Library, placeOnceChosen, readPlaceChoice, writePlaceChoice } from '../src/library/library-store';
import * as store from '../src/library/library-store';

beforeEach(() => { disk.clear(); refusal = ''; });

function workspace(more: Partial<WorkspaceHooks> = {}) {
  const host = new Doc();
  const entered: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: (t) => { entered.push(t.name); }, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t, s) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
    ...more,
  };
  return { host, ws: new Workspace(host, hooks), entered };
}

/** A drawing of a chain of `n` carbons, as a file. */
function drawing(path: string, n: number): void {
  const d = new Doc();
  d.edit('Draw', () => { for (let i = 0; i < n; i++) d.addAtom(100 + 14 * i, 100); });
  disk.set(path, new TextEncoder().encode(writeCdxml(d, (t, s) => t.length * s * 0.5)));
}

describe('Open Workspace', () => {
  const FILE = '/data/W.ciworkspace';
  const open = (ws: Workspace, files: string[], active: number) => ws.openWorkspace(workspaceText({ tabs: files.map((file) => ({ file })), active }), FILE);

  it('shows only the tab the workspace was showing: the others open behind it, in order', async () => {
    ['a', 'b', 'c', 'd'].forEach((n, i) => drawing(`/data/${n}.cdxml`, i + 1));
    const { ws, entered, host } = workspace();
    entered.length = 0;
    await open(ws, ['a.cdxml', 'b.cdxml', 'c.cdxml', 'd.cdxml'], 2);
    expect(entered).toEqual(['c.cdxml']);
    // (the new, untouched tab showing as they opened gave its place to them)
    expect(ws.tabs.map((t) => t.name)).toEqual(['a.cdxml', 'b.cdxml', 'c.cdxml', 'd.cdxml']);
    expect(ws.active.name).toBe('c.cdxml');
    expect(host.atoms.size).toBe(3);
    ws.activate(ws.tabs[1]);
    expect(host.atoms.size).toBe(2);
  });

  it('a file open already stays where it is, and a tab with work in it stays', async () => {
    ['a', 'b'].forEach((n, i) => drawing(`/data/${n}.cdxml`, i + 1));
    const { ws, host } = workspace();
    host.edit('Draw', () => { host.addAtom(10, 10); });
    ws.noteChange();
    const mine = ws.active;
    await ws.openPath('/data/b.cdxml');
    const b = ws.active;
    await open(ws, ['a.cdxml', 'b.cdxml'], 0);
    expect(ws.tabs).toContain(mine);
    expect(ws.tabs.filter((t) => t.name === 'b.cdxml')).toEqual([b]);
    expect(ws.tabs).toHaveLength(3);
    expect(ws.active.name).toBe('a.cdxml');
  });

  it('an untouched new drawing stays when every file listed is open already', async () => {
    drawing('/data/a.cdxml', 1);
    const { ws } = workspace();
    await ws.openPath('/data/a.cdxml');
    ws.newDrawing();
    const blank = ws.active;
    await open(ws, ['a.cdxml'], 0);
    expect(ws.tabs).toContain(blank);
    expect(ws.active.name).toBe('a.cdxml');
  });

  it('a file opened by hand meanwhile is not moved among the workspace\'s', async () => {
    ['a', 'b', 'mine'].forEach((n, i) => drawing(`/data/${n}.cdxml`, i + 1));
    disk.set('/data/P.chemsi', new Uint8Array([1]));
    // (opened while an SI project of the workspace is being unpacked)
    const w: { ws?: Workspace } = {};
    const { ws, host } = workspace({ si: { open: async () => { await w.ws!.openPath('/data/mine.cdxml'); }, dirty: () => false } as never });
    w.ws = ws;
    host.edit('Draw', () => { host.addAtom(10, 10); });
    ws.noteChange();
    const first = ws.active;
    await open(ws, ['a.cdxml', 'P.chemsi', 'b.cdxml'], 0);
    // (it opened beside the tab showing, and stays there)
    expect(ws.tabs.map((t) => t.name)).toEqual([first.name, 'mine.cdxml', 'a.cdxml', 'b.cdxml']);
    expect(ws.active.name).toBe('a.cdxml');
  });

  /** A workspace of `files` opened while `during` runs, as the SI project listed among them is unpacked. */
  async function openWhile(files: string[], active: number, during: (ws: Workspace) => Promise<void>) {
    ['a', 'b'].forEach((n, i) => drawing(`/data/${n}.cdxml`, i + 1));
    disk.set('/data/P.chemsi', new Uint8Array([1]));
    const w: { ws?: Workspace } = {};
    const { ws, host } = workspace({ si: { open: async () => { await during(w.ws!); }, dirty: () => false } as never });
    w.ws = ws;
    host.edit('Draw', () => { host.addAtom(10, 10); });
    ws.noteChange();
    const first = ws.active;
    await open(ws, files, active);
    return { ws, host, first };
  }
  const close = async (ws: Workspace, name: string) => { expect(await ws.close(ws.tabs.find((t) => t.name === name)!)).toBe(true); };

  it('the tab it was showing, closed while the rest open, is not shown: another one open is', async () => {
    const { ws, host } = await openWhile(['a.cdxml', 'b.cdxml', 'P.chemsi'], 0, (w) => close(w, 'a.cdxml'));
    expect(ws.tabs).toContain(ws.active);
    expect(ws.active.name).toBe('b.cdxml');
    host.edit('Draw', () => { host.addAtom(50, 50); });
    ws.noteChange();
    expect(ws.anyDirty).toBe(true);
  });

  it('all its tabs closed while it opens: the tab showing stays', async () => {
    const { ws, first } = await openWhile(['a.cdxml', 'P.chemsi'], 0, (w) => close(w, 'a.cdxml'));
    expect(ws.tabs).toEqual([first]);
    expect(ws.active).toBe(first);
  });

  it('a copy of a damaged file, closed while the rest open, is not shown', async () => {
    // (opened as a "(Recovered)" copy, which is no file of the workspace's: the last such copy shows when nothing else does)
    drawing('/data/x.cdxml', 2);
    const { ws, first } = await openWhile(['x.cdxml', 'P.chemsi'], 0, async (w) => {
      const t = w.tabs.find((x) => x.name === 'x.cdxml')!;
      t.ref = { kind: 'none' };
      await close(w, 'x.cdxml');
    });
    expect(ws.tabs).toEqual([first]);
    expect(ws.active).toBe(first);
  });

  it('a closed tab is never shown again, whatever asks for it', async () => {
    drawing('/data/a.cdxml', 1);
    const { ws } = workspace();
    await ws.openPath('/data/a.cdxml');
    const a = ws.active;
    await ws.close(a);
    const now = ws.active;
    ws.activate(a);
    ws.activate(a, true);
    expect(ws.active).toBe(now);
  });

  it('an SI project in it is asked to open behind, too', async () => {
    drawing('/data/a.cdxml', 1);
    disk.set('/data/P.chemsi', new Uint8Array([1]));
    const asked: unknown[] = [];
    const { ws } = workspace({ si: { open: async (path: string, o?: object) => { asked.push([path, o]); }, dirty: () => false } as never });
    await open(ws, ['P.chemsi', 'a.cdxml'], 1);
    expect(asked).toEqual([['/data/P.chemsi', { behind: true }]]);
    expect(ws.active.name).toBe('a.cdxml');
  });
});

describe('An SI project reopened after an update', () => {
  it('opens behind the tab showing, which stays', async () => {
    const { ws, entered } = workspace({ si: { dirty: () => false } as never });
    const showing = ws.active;
    entered.length = 0;
    const project = await SiProject.create(new MemoryFolder('Example'), 'Example SI');
    const openSi = ws.openSi.bind(ws) as (p: SiProject, o: { behind: boolean }) => Tab;
    const t = openSi(project, { behind: true });
    expect(ws.active).toBe(showing);
    expect(entered).toEqual([]);
    expect(ws.tabs).toEqual([showing, t]);
    // the same project again, behind, stays behind
    expect(openSi(project, { behind: true })).toBe(t);
    expect(ws.active).toBe(showing);
  });
});

describe('Sync with Zotero: items of two libraries with one key', () => {
  const item = (title: string, version = 1) => ({ key: 'ABCD2345', version, data: { itemType: 'journalArticle', title } });
  const mine = { library: 'users/1', key: 'k', version: 0 }, group = { library: 'groups/2', key: 'k', version: 0 };
  it('are two references, each updated by its own library', () => {
    const one = applyZotero(emptyLibrary(), { collections: [], items: [item('Mine')] }, mine).lib;
    const two = applyZotero(one, { collections: [], items: [item('The group\'s')] }, group);
    expect(two.added).toBe(1);
    expect(two.lib.references.map((r) => r.title)).toEqual(['Mine', 'The group\'s']);
    const again = applyZotero(two.lib, { collections: [], items: [item('Mine, revised', 2)] }, mine);
    expect(again.updated).toBe(1);
    expect(again.lib.references.map((r) => r.title)).toEqual(['Mine, revised', 'The group\'s']);
  });
  it('one brought in before its library was recorded is updated in place, and recorded', () => {
    const one = applyZotero(emptyLibrary(), { collections: [], items: [item('Mine')] }, mine).lib;
    const old = { ...one, references: one.references.map((r) => ({ ...r, zotero: { ...r.zotero!, library: '' } })) };
    const got = applyZotero(old, { collections: [], items: [item('Mine, revised', 2)] }, mine).lib;
    expect(got.references.map((r) => [r.title, r.zotero!.library])).toEqual([['Mine, revised', 'users/1']]);
  });
});

describe('Library Location: a damaged setting', () => {
  type Place = typeof store;
  const KEY = 'library/place.json';
  it('damaged after the library was opened from a folder, names that folder again, so it can be moved from there', async () => {
    const mem = memoryStore();
    await putText(mem, KEY, '{"folder":"S:/La');
    const from = store.folderPlace('S:/Example') as { folder?: string };
    expect(from.folder).toBe('S:/Example');
    const forget = (store as Place).forgetDamagedPlace as (s: typeof mem, folder?: string | null) => Promise<unknown>;
    expect(await forget(mem, from.folder)).toEqual({ folder: 'S:/Example' });
    expect(await readPlaceChoice(mem)).toEqual({ folder: 'S:/Example' });
  });
  it('can be forgotten, and the library is read and saved again', async () => {
    const mem = memoryStore();
    await putText(mem, KEY, '{"folder":"S:/La');
    const lib = new Library(placeOnceChosen(mem), 0, 1e9);
    await lib.load();
    expect(lib.problem).toMatch(/could not be read/);
    expect(await (store as Place).forgetDamagedPlace(mem)).toEqual({ folder: null });
    await lib.reload();
    expect(lib.problem).toBe('');
    expect(await readPlaceChoice(mem)).toEqual({ folder: null });
  });
  it('one that is whole again, or that only can\'t be opened now, is kept', async () => {
    const mem = memoryStore();
    await writePlaceChoice(mem, { folder: 'S:/Lab' });
    expect(await store.forgetDamagedPlace(mem)).toEqual({ folder: 'S:/Lab' });
    const locked = { ...mem, getChecked: async () => { throw new Error('Access is denied.'); } };
    await expect(store.forgetDamagedPlace(locked)).rejects.toThrow('Access is denied.');
    expect(await readPlaceChoice(mem)).toEqual({ folder: 'S:/Lab' });
  });
});

describe('A kept setting that can\'t be read (the desktop app)', () => {
  it('the error says why, without the store\'s own name for it', async () => {
    refusal = 'Access is denied. (os error 5)';
    await expect(getChecked(desktopStore, 'library/place.json')).rejects.toThrow(/^Access is denied\. \(os error 5\)$/);
    const lib = new Library(placeOnceChosen(desktopStore), 0, 1e9);
    await lib.load();
    expect(lib.problem).toContain('its Library Location setting could not be read (Access is denied. (os error 5))');
    expect(lib.problem).not.toContain('place.json');
  });
  it('one that isn\'t there is still none', async () => {
    expect(await getChecked(desktopStore, 'library/place.json')).toBeNull();
  });
});
