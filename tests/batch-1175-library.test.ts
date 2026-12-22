// @vitest-environment jsdom
//
// App shell lows (batch 1175), what can lose someone's work: My Library's move with a PDF attached or
// the library edited meanwhile, Zotero sync across two libraries, typing left in a new blank drawing,
// and the recovery copies offered after a crash.

import { describe, expect, it, vi } from 'vitest';

type Fields = { name: string; value: string }[];
let answer: (f: Fields) => Record<string, string> | null = () => null;
vi.mock('../src/ui/ask', () => ({ ask: async (_t: string, f: Fields) => answer(f) }));

import { applyRefList, emptyLibrary, libraryText, parseLibrary, type LibReference } from '../src/library/library';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { applyZotero, UNKNOWN_LIBRARY, type ZoteroLink } from '../src/library/online';
import { blankRef } from '../src/document/references';
import { libraryHolder, type LibraryRefsHost } from '../src/ui/library-refs';
import type { HolderPanelContext } from '../src/ui/references-dialog';
import { Recovery, toOffer } from '../src/keep/recovery';
import { memoryStore, type KeepStore } from '../src/keep/store';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { gate } from './mid-await';

const ref = (id: string, over: Partial<LibReference> = {}): LibReference => ({ ...blankRef('article', id), title: id, added: 1, modified: 1, ...over });
const bytes = (...b: number[]) => new Uint8Array(b);

/** (loaded when needed, so the other tests here also run on the code before it) */
const closingAt = '../src/library/closing';
const closing = async () => (await import(/* @vite-ignore */ closingAt) as typeof import('../src/library/closing')).libraryMayClose;

/** A place in memory; `onWrite` runs before the library is written there. */
function place(refs: LibReference[] = [], onWrite: () => Promise<void> | void = () => {}) {
  const files = new Map<string, Uint8Array>();
  const p = {
    files,
    text: refs.length ? libraryText({ ...emptyLibrary(), references: refs }) : null as string | null,
    async read() { return p.text; },
    async write(t: string) { await onWrite(); p.text = t; },
    async readFile(n: string) { return files.get(n) ?? null; },
    async writeFile(n: string, b: Uint8Array) { files.set(n, b); },
    async removeFile() {}, async where() { return 'memory'; }, async filePath() { return null; },
  };
  return p as typeof p & LibraryPlace;
}
const refsIn = (p: { text: string | null }) => parseLibrary(p.text).references;

describe('Library Location: a PDF attached while the library is being moved', () => {
  const setUp = async (fails: boolean) => {
    const here = place([ref('r-1')]);
    const reached = gate(), go = gate();
    const there = place([], async () => { reached.open(); await go.promise; if (fails) throw new Error('Access is denied'); });
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    const moved = lib.moveTo(there).then(() => 'moved', () => 'not moved');
    await reached.promise;
    // (Attach PDF… in the References window, with the reference selected)
    const said: string[] = [];
    const host = { files: () => [], flash: () => {}, pickPdf: async () => ({ name: 'paper.pdf', bytes: bytes(1, 2, 3) }) } as unknown as LibraryRefsHost;
    const panel = libraryHolder(lib, host).panel!({ picked: () => lib.now.references.filter((r) => r.id === 'r-1'), select: () => {}, refresh: () => {}, flash: (m: string) => { said.push(m); } } as unknown as HolderPanelContext);
    [...panel.el.querySelectorAll('button')].find((b) => b.textContent === 'Attach PDF…')!.click();
    await new Promise((r) => setTimeout(r, 5));
    go.open();
    expect(await moved).toBe(fails ? 'not moved' : 'moved');
    await vi.waitFor(() => expect(said.some((m) => m.startsWith('Kept paper.pdf'))).toBe(true));
    await lib.flush();
    return { here, there };
  };
  it('says that it is not saved yet while the library can’t be saved', async () => {
    const here = place([ref('r-1')], () => { throw new Error('disk full'); });
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    lib.change((l) => ({ ...l, references: [...l.references, ref('r-2')] }));
    await lib.saveNow();
    const said: string[] = [];
    const host = { files: () => [], flash: () => {}, pickPdf: async () => ({ name: 'paper.pdf', bytes: bytes(1) }) } as unknown as LibraryRefsHost;
    const panel = libraryHolder(lib, host).panel!({ picked: () => lib.now.references.filter((r) => r.id === 'r-1'), select: () => {}, refresh: () => {}, flash: (m: string) => { said.push(m); } } as unknown as HolderPanelContext);
    [...panel.el.querySelectorAll('button')].find((b) => b.textContent === 'Attach PDF…')!.click();
    await vi.waitFor(() => expect(said).toEqual(['Kept paper.pdf with the reference. Open PDF opens it. This is not saved yet. Your library could not be saved: disk full.']));
  });
  it('is kept in the old place when the move fails', async () => {
    const { here, there } = await setUp(true);
    expect([...here.files.get('r-1.pdf')!]).toEqual([1, 2, 3]);
    expect(refsIn(here)[0].pdf).toBe('r-1.pdf');
    expect(there.files.size).toBe(0);
  });
  it('is kept in the new place when the move works', async () => {
    const { there } = await setUp(false);
    expect([...there.files.get('r-1.pdf')!]).toEqual([1, 2, 3]);
    expect(refsIn(there)[0].pdf).toBe('r-1.pdf');
  });
  it('goes along when the move starts while it is still being written', async () => {
    const here = place([ref('r-1')]), there = place();
    const go = gate();
    const write = here.writeFile;
    here.writeFile = async (n, b) => { await go.promise; await write(n, b); };
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    const attached = lib.attachPdf('r-1', bytes(7));
    const moved = lib.moveTo(there);
    go.open();
    await Promise.all([attached, moved]);
    await lib.flush();
    expect([...there.files.get('r-1.pdf')!]).toEqual([7]);
    expect(refsIn(there)[0].pdf).toBe('r-1.pdf');
  });
  it('a PDF that can’t be written says why, and a later move still runs', async () => {
    const here = place([ref('r-1')]), there = place();
    here.writeFile = async () => { throw new Error('disk full'); };
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    await expect(lib.attachPdf('r-1', bytes(1))).rejects.toThrow('disk full');
    await lib.moveTo(there);
    expect(lib.place).toBe(there);
    expect(refsIn(there)[0].pdf).toBeUndefined();
  });
  /** A library whose PDFs are written only when `go` opens. */
  const slow = async (waitMs?: number, refs = [ref('r-1')]) => {
    const here = place(refs), go = gate();
    const write = here.writeFile;
    here.writeFile = async (n, b) => { await go.promise; await write(n, b); };
    here.removeFile = async (...a: unknown[]) => { here.files.delete(a[0] as string); };
    const lib = new Library(here, 0, 60_000, waitMs);
    await lib.load();
    return { here, go, lib };
  };
  it('leaves no file behind when the reference is deleted while it is written', async () => {
    const { here, go, lib } = await slow();
    const attached = lib.attachPdf('r-1', bytes(1));
    lib.change((l) => applyRefList(l, []));
    go.open();
    expect(await attached).toBe(false);
    expect(here.files.size).toBe(0);
  });
  it('keeps the file a deleted reference had before, which Undo brings back with it', async () => {
    const { here, go, lib } = await slow(undefined, [ref('r-1', { pdf: 'r-1.pdf' })]);
    here.files.set('r-1.pdf', bytes(9));
    const attached = lib.attachPdf('r-1', bytes(1));
    lib.change((l) => applyRefList(l, []));
    go.open();
    expect(await attached).toBe(false);
    expect(here.files.has('r-1.pdf')).toBe(true);
  });
  it('a PDF that never finishes being written stops a move with the reason, and the library stays', async () => {
    const { here, lib } = await slow(20);
    void lib.attachPdf('r-1', bytes(1));
    await expect(lib.moveTo(place())).rejects.toThrow(/a PDF is still being written to it/);
    expect(lib.place).toBe(here);
  });
  it('a move that never finishes stops a PDF and another move with the reason, and neither runs beside it', async () => {
    const here = place([ref('r-1')]), go = gate();
    const there = place([], () => go.promise), other = place();
    const lib = new Library(here, 0, 60_000, 20);
    await lib.load();
    const first = lib.moveTo(there);
    await expect(lib.moveTo(other)).rejects.toThrow(/still being moved from before/);
    await expect(lib.attachPdf('r-1', bytes(1))).rejects.toThrow(/still being moved, so the PDF was not attached/);
    expect(lib.moving).toBe(true);
    expect(here.files.size + there.files.size).toBe(0);
    go.open();
    await first;
    expect(lib.place).toBe(there);
    expect(await lib.attachPdf('r-1', bytes(1))).toBe(true);
    expect(other.text).toBeNull();
  });
  it('closing waits for the move, its place being noted and the PDF waiting for it', async () => {
    const here = place([ref('r-1')]), go = gate(), noted = gate();
    const there = place([], () => go.promise);
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    const order: string[] = [];
    const moved = lib.moveTo(there, async () => { await noted.promise; order.push('noted'); });
    const attached = lib.attachPdf('r-1', bytes(5));
    const ask = vi.fn(async () => 0);
    const libraryMayClose = await closing();
    const closed = libraryMayClose(lib, ask, () => {}, 5000).then((r) => { order.push('closed'); return r; });
    go.open();
    await new Promise((r) => setTimeout(r, 5));
    expect(order).toEqual([]);
    noted.open();
    expect(await closed).toBe(true);
    expect(order).toEqual(['noted', 'closed']);
    expect(ask).not.toHaveBeenCalled();
    expect([...there.files.get('r-1.pdf')!]).toEqual([5]);
    expect(refsIn(there)[0].pdf).toBe('r-1.pdf');
    await Promise.all([moved, attached]);
  });
  it('closing asks when a PDF isn’t kept in time, and stays open unless told otherwise', async () => {
    const { lib } = await slow();
    void lib.attachPdf('r-1', bytes(1));
    const libraryMayClose = await closing();
    for (const [answer, may] of [[0, false], [-1, false], [1, true]] as const) {
      expect(await libraryMayClose(lib, async () => answer, () => {}, 10)).toBe(may);
    }
  });
  it('an update that can’t wait any longer names what isn’t over: a move, a PDF or only a save', async () => {
    const { finishForUpdate } = await import(/* @vite-ignore */ closingAt) as typeof import('../src/library/closing');
    const never = new Promise<void>(() => {});
    const saving = new Library(place([], () => never), 0, 60_000);
    await saving.load();
    saving.change((l) => ({ ...l, references: [ref('r-1')] }));
    await expect(finishForUpdate(saving, 10)).rejects.toThrow('your library is still being saved');
    const attaching = (await slow()).lib;
    void attaching.attachPdf('r-1', bytes(1));
    await expect(finishForUpdate(attaching, 10)).rejects.toThrow('a PDF is still being attached in your library');
    const moving = new Library(place([ref('r-1')]), 0, 60_000);
    await moving.load();
    void moving.moveTo(place([], () => never));
    await expect(finishForUpdate(moving, 10)).rejects.toThrow('your library is still being moved');
    await finishForUpdate(new Library(place(), 0, 60_000), 10);
  });
  it('a place that can’t be noted is said, after the move', async () => {
    const there = place(), lib = new Library(place([ref('r-1')]), 0, 60_000);
    await lib.load();
    await expect(lib.moveTo(there, async () => { throw new Error('disk full'); })).rejects.toThrow(/was moved, but the Library Location setting could not be saved.*disk full/);
    expect(lib.place).toBe(there);
    await vi.waitFor(() => expect(lib.busy).toBe(false));
  });
  it('writes nothing for a reference deleted while it waited', async () => {
    const here = place([ref('r-1')]);
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    lib.change((l) => applyRefList(l, []));
    expect(await lib.attachPdf('r-1', bytes(1))).toBe(false);
    expect(here.files.size).toBe(0);
  });
});

describe('Library Location: a failed move while the References window changes the library', () => {
  it('leaves nothing of the new place’s library in the old one', async () => {
    const here = place([ref('r-1')]);
    let lib!: Library;
    const there = place([ref('theirs')], () => {
      // (the References window gives the whole list back, as it sees it, with one changed)
      lib.change((l) => applyRefList(l, lib.now.references.map((r) => ({ ...r, title: `${r.title}, edited` }))));
      throw new Error('Access is denied');
    });
    lib = new Library(here, 0, 60_000);
    await lib.load();
    await expect(lib.moveTo(there)).rejects.toThrow(/not moved/);
    await lib.flush();
    expect(lib.now.references.map((r) => r.title)).toEqual(['r-1, edited']);
    expect(refsIn(here).map((r) => r.title)).toEqual(['r-1, edited']);
  });
  it('a change made while a move that works is written goes to the new place', async () => {
    const here = place([ref('r-1')]);
    let lib!: Library, once = true;
    const there = place([ref('theirs')], () => {
      if (once) { once = false; lib.change((l) => ({ ...l, references: [...l.references, ref('r-2')] })); }
    });
    lib = new Library(here, 0, 60_000);
    await lib.load();
    await lib.moveTo(there);
    await lib.flush();
    expect(refsIn(there).map((r) => r.id).sort()).toEqual(['r-1', 'r-2', 'theirs']);
    expect(refsIn(here).map((r) => r.id)).toEqual(['r-1']);
  });
});

describe('Sync with Zotero: two Zotero libraries', () => {
  const item = (key: string, version: number, title: string, collections: string[] = []) => ({ key, version, data: { itemType: 'journalArticle', title, collections } });
  const A: ZoteroLink = { library: 'users/1', key: 'k', version: 0 }, B: ZoteroLink = { library: 'groups/2', key: 'k', version: 0 };
  /** My Library as an early version saved it: an empty collection from A that doesn't say its library. */
  const old = { ...emptyLibrary(), collections: [{ id: 'z-AAA', name: 'Reading', kind: 'references' as const, modified: 5 }] };

  it('an empty collection of the first library outlives the save and the next sync of the second', async () => {
    const p = place();
    p.text = libraryText(old);
    const lib = new Library(p, 0, 60_000);
    await lib.load();
    lib.change((l) => applyZotero(l, { collections: [], items: [] }, B, 100, 'users/1').lib);
    await lib.saveNow();
    lib.change((l) => applyZotero(l, { collections: [], items: [] }, { ...B, version: 3 }, 200, 'groups/2').lib);
    await lib.saveNow();
    expect(parseLibrary(p.text).collections.map((c) => [c.id, c.zotero])).toEqual([['z-AAA', UNKNOWN_LIBRARY]]);
  });
  it('a collection whose references don’t say their library is never deleted, whichever library is synced', () => {
    const lib = { ...old, references: [ref('r-1', { zotero: { key: 'I1', version: 1, library: '' }, collections: ['z-AAA'] })] };
    for (const last of ['users/1', 'groups/2', null]) {
      let now = lib as ReturnType<typeof emptyLibrary>;
      // (the second library again and again, then the first)
      for (const link of [B, B, A, B]) now = applyZotero(now, { collections: [], items: [] }, link, 100, last).lib;
      expect(now.collections.map((c) => [c.id, c.zotero])).toEqual([['z-AAA', UNKNOWN_LIBRARY]]);
      expect(now.references[0].collections).toEqual(['z-AAA']);
      expect(now.deleted).toEqual({});
    }
  });
  it('nor is one whose only reference that says its library names the one being synced', () => {
    // (that reference may have been put there by hand: the others say nothing)
    const lib = {
      ...old,
      references: [
        ref('r-1', { zotero: { key: 'I1', version: 1, library: '' }, collections: ['z-AAA'] }),
        ref('r-2', { zotero: { key: 'I2', version: 1, library: 'groups/2' }, collections: ['z-AAA'] }),
      ],
    };
    for (const references of [lib.references, lib.references.slice(1)]) for (const last of ['users/1', 'groups/2', null]) {
      const got = applyZotero({ ...lib, references }, { collections: [], items: [] }, B, 100, last).lib;
      expect(got.collections.map((c) => [c.id, c.zotero])).toEqual([['z-AAA', UNKNOWN_LIBRARY]]);
      expect(got.deleted).toEqual({});
      expect(got.references.every((r) => r.collections?.includes('z-AAA'))).toBe(true);
    }
  });
  it('a collection brought in again is that library’s, and goes when that library has it no more', () => {
    const again = applyZotero(old, { collections: [{ key: 'AAA', data: { name: 'Reading' } }], items: [] }, A, 100).lib;
    expect(again.collections.map((c) => c.zotero)).toEqual(['users/1']);
    expect(applyZotero(again, { collections: [], items: [] }, B, 200, 'users/1').lib.collections).toHaveLength(1);
    expect(applyZotero(again, { collections: [], items: [] }, A, 200).lib.collections).toEqual([]);
  });
  it('a reference brought up to date stays in the other library’s collections it was put in', () => {
    const lib = {
      ...emptyLibrary(),
      collections: [{ id: 'z-AAA', name: 'First', kind: 'references' as const, modified: 5, zotero: 'users/1' }, { id: 'z-BBB', name: 'Second', kind: 'references' as const, modified: 5, zotero: 'groups/2' }],
      references: [ref('r-1', { zotero: { key: 'I1', version: 1, library: 'groups/2' }, collections: ['z-AAA', 'z-BBB', 'own'] })],
    };
    // (taken out of Second in Zotero, which still has it)
    const got = applyZotero(lib, { collections: [{ key: 'BBB', data: { name: 'Second' } }], items: [item('I1', 2, 'New')] }, B, 100).lib;
    expect(got.references[0].collections).toEqual(['z-AAA', 'own']);
  });
  it('an item with the same key as one of the other library’s is a reference of its own', () => {
    const first = applyZotero(emptyLibrary(), { collections: [], items: [item('SAMEKEY1', 1, 'From A')] }, A, 100).lib;
    const second = applyZotero(first, { collections: [], items: [item('SAMEKEY1', 1, 'From B')] }, B, 200, 'users/1');
    expect(second.added).toBe(1);
    expect(second.lib.references.map((r) => r.title).sort()).toEqual(['From A', 'From B']);
    // and each is still brought up to date by its own library
    const third = applyZotero(second.lib, { collections: [], items: [item('SAMEKEY1', 2, 'From A, corrected')] }, { ...A, version: 1 }, 300, 'groups/2');
    expect(third.updated).toBe(1);
    expect(third.lib.references.map((r) => r.title).sort()).toEqual(['From A, corrected', 'From B']);
  });
  it('a reference saved before libraries were recorded is still updated by its key', () => {
    const lib = { ...emptyLibrary(), references: [ref('r-1', { title: 'Old', zotero: { key: 'I1', version: 1, library: '' } })] };
    for (const last of ['users/1', null]) {
      const r = applyZotero(lib, { collections: [], items: [item('I1', 2, 'New')] }, A, 100, last);
      expect([r.added, r.updated, r.lib.references[0].title, r.lib.references[0].id]).toEqual([0, 1, 'New', 'r-1']);
    }
  });
  it('the second library isn’t recorded as synced last when My Library couldn’t be saved', async () => {
    const p = place([], () => { throw new Error('Access is denied'); });
    const lib = new Library(p, 0, 60_000);
    await lib.load();
    const written: (ZoteroLink | null)[] = [];
    const host = {
      files: () => [], flash: () => {}, get: async () => '[]',
      zotero: { read: async () => ({ ...A, version: 7 }), write: async (l: ZoteroLink | null) => { written.push(l); } },
    } as unknown as LibraryRefsHost;
    const refresh = vi.fn(), said: string[] = [];
    const panel = libraryHolder(lib, host).panel!({ picked: () => [], select: () => {}, refresh, flash: (m: string) => { said.push(m); } } as unknown as HolderPanelContext);
    const sync = async (library: string) => {
      refresh.mockClear();
      answer = () => ({ library, key: 'k', again: 'false', forget: 'false' });
      [...panel.el.querySelectorAll('button')].find((b) => b.textContent === 'Sync with Zotero…')!.click();
      await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 0));
    };
    lib.change((l) => ({ ...l, references: [ref('r-1')] }));
    await sync('groups/2');
    expect(written).toEqual([]);
    // (the window shows the first library again, so it says to type the second)
    expect(said.at(-1)).toContain('type groups/2 and its API key there again');
    // (the same library again: its link is kept, at the version it had)
    await sync('users/1');
    expect(written).toEqual([{ ...A, version: 7 }]);
    expect(said.at(-1)).toContain('The next sync brings them again.');
  });
});

describe('a new blank drawing with typing in it', () => {
  const setUp = (typed: boolean) => {
    const doc = new Doc();
    const hooks = {
      leave: (tab: { mode: string }) => {
        // (a caption being typed is put into the drawing as the tab is left; one left empty is taken away again)
        if (tab.mode !== 'drawing') return;
        doc.edit('Text', () => { const { id } = doc.addCaption({ x: 0, y: 0, runs: [{ text: 'note' }], justify: 'left' }); if (!typed) doc.removeCaption(id); });
      },
      enter: () => {}, changed: () => {}, flash: () => {}, pptx: {}, measure: () => 0,
    } as unknown as WorkspaceHooks;
    return { doc, ws: new Workspace(doc, hooks) };
  };
  it('is kept when another kind of file is made over it', () => {
    const { ws } = setUp(true);
    const drawing = ws.active;
    ws.newDocument();
    expect(ws.tabs).toContain(drawing);
    expect(drawing.dirty).toBe(true);
    expect(drawing.stash.captions.size).toBe(1);
  });
  it('still gives way when the caption was left empty', () => {
    const { ws } = setUp(false);
    const drawing = ws.active;
    ws.newDocument();
    expect(ws.tabs).not.toContain(drawing);
  });
});

describe('Recover Unsaved Work: the copies offered after a crash', () => {
  const tab = (id: number, name: string, token: number, data = 'work') => ({ id, name, mode: 'drawing', path: null, stamp: null, dirty: true, token, copy: async () => ({ name, data: new TextEncoder().encode(data) }) });
  const crash = async () => {
    let now = 1000;
    const mem = memoryStore(() => now);
    // (the old copy can't be deleted when the tab's copy becomes a file of another kind)
    const store: KeepStore = { ...mem, remove: async (k) => { if (k.endsWith('tab-1.cdxml')) throw new Error('locked'); return mem.remove(k); } };
    const was = new Recovery(store, 'old', () => now);
    await was.copy([tab(1, 'Canvas 1.cdxml', 1)]);
    now += 60_000;
    await was.copy([tab(1, 'Canvas 1.cdx', 2)]);
    const next = new Recovery(mem, 'next', () => now);
    next.oneCopy = true;
    return { mem, next, later: (ms: number) => { now += ms; } };
  };
  it('leaves out an older copy that its tab’s listed one took the place of', async () => {
    const { mem, next } = await crash();
    expect(mem.files.has('recovery/old/tab-1.cdxml')).toBe(true);
    const [s] = await next.leftOver(7);
    expect(s.tabs.map((t) => t.name)).toEqual(['Canvas 1.cdx']);
    // (and answering Later is remembered)
    await next.markOffered(s);
    expect((await next.leftOver(7))[0].offered).toBe(true);
  });
  it('still offers a copy newer than its tab’s listed one, and gives no two the same name', async () => {
    const { mem, next, later } = await crash();
    later(1000);
    await mem.put('recovery/old/tab-1.sdf', new TextEncoder().encode('newer'));
    const [s] = await next.leftOver(7);
    expect(s.tabs.map((t) => t.name)).toEqual(['Canvas 1.cdx', 'Recovered 1.sdf']);
    await next.markOffered(s);
    later(1000);
    await mem.put('recovery/old/tab-2.cdxml', new TextEncoder().encode('another'));
    const [again] = await next.leftOver(7);
    expect(again.tabs.map((t) => t.name)).toEqual(['Canvas 1.cdx', 'Recovered 1.sdf', 'Recovered 2.cdxml']);
    // (only the copy found since is asked about at the start; the two declined ones aren't, and all stay in the list)
    expect(again.offered).toBe(false);
    expect(toOffer(again).tabs.map((t) => t.name)).toEqual(['Recovered 2.cdxml']);
    await next.markOffered(again);
    expect(new TextDecoder().decode(mem.files.get('recovery/old/session.json')!.data)).not.toContain('asked');
    const [last] = await next.leftOver(7);
    expect([last.offered, last.tabs.length, toOffer(last).tabs.length]).toEqual([true, 3, 3]);
  });
  it('reopening the copy found since leaves the declined ones not asked about again', async () => {
    const { mem, next, later } = await crash();
    await next.markOffered((await next.leftOver(7))[0]);
    later(1000);
    await mem.put('recovery/old/tab-2.cdxml', new TextEncoder().encode('another'));
    // (File > Versions and Recovery > Recover Unsaved Work lists both, and one is reopened)
    await next.forget((await next.leftOver(7))[0], ['tab-2.cdxml']);
    const [s] = await next.leftOver(7);
    expect([s.offered, s.tabs.map((t) => t.name)]).toEqual([true, ['Canvas 1.cdx']]);
  });
  it('reopening one of the declined copies leaves only the copies found since to be asked about', async () => {
    const { mem, next, later } = await crash();
    const put = async (name: string) => { later(1000); await mem.put(`recovery/old/${name}`, new TextEncoder().encode(name)); };
    await put('tab-2.cdxml');
    await next.markOffered((await next.leftOver(7))[0]);
    await put('tab-3.cdxml');
    await next.forget((await next.leftOver(7))[0], ['tab-2.cdxml']);
    const [s] = await next.leftOver(7);
    expect(s.offered).toBe(false);
    expect(s.tabs.map((t) => t.file)).toEqual(['tab-1.cdx', 'tab-3.cdxml']);
    expect(toOffer(s).tabs.map((t) => t.file)).toEqual(['tab-3.cdxml']);
    // (with the last declined one gone too, the one found since is still to be asked about)
    await next.forget(s, ['tab-1.cdx']);
    const [last] = await next.leftOver(7);
    expect([last.offered, toOffer(last).tabs.map((t) => t.file)]).toEqual([false, ['tab-3.cdxml']]);
  });
  it('reopening or discarding a copy takes the older one of its tab with it, never a newer one', async () => {
    const { mem, next, later } = await crash();
    // (another tab's copy, left in the list, so the folder stays)
    later(1000);
    await mem.put('recovery/old/tab-2.cdxml', new TextEncoder().encode('another'));
    const [s] = await next.leftOver(7);
    later(1000);
    await mem.put('recovery/old/tab-1.sdf', new TextEncoder().encode('newer'));
    await next.forget(s, ['tab-1.cdx']);
    const left = [...mem.files.keys()].filter((k) => k.includes('/tab-')).sort();
    expect(left).toEqual(['recovery/old/tab-1.sdf', 'recovery/old/tab-2.cdxml']);
  });
});
