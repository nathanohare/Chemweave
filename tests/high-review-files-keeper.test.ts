// @vitest-environment jsdom
//
// Outside review, high-severity file bugs (group "files"): a file changed or missing on disk while
// it is open. Open Their Version must not let AutoSave write over their version; a file missing
// for a moment must still be checked when it comes back; an automatic reload must not throw away
// edits made, or reopen a tab closed, while the file was being read.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no desktop'); } }));
// the file on disk, as the tests set it; reading it can be held up to change the tab meanwhile
const disk = vi.hoisted(() => ({
  stamp: { modified: 1, size: 10 } as { modified: number; size: number } | null,
  onRead: null as null | (() => void),
}));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  stampOf: async () => disk.stamp,
  readRef: async () => { disk.onRead?.(); return new TextEncoder().encode('their version'); },
}));

import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP, type KeepPrefs } from '../src/keep/prefs';
import { hasNotice } from '../src/ui/keep-ui';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';

function tabOf(over: Partial<Tab> = {}): Tab {
  return { id: 1, name: 'a.cdxml', ref: { kind: 'path', path: '/w/a.cdxml' }, stamp: { modified: 1, size: 10 }, dirty: false, mode: 'drawing', ...over } as unknown as Tab;
}

function keeperWith(tab: Tab, prefs: Partial<KeepPrefs> = {}) {
  const tabs = [tab];
  const opened: unknown[] = [];
  const ws = {
    tabs, fileTabs: tabs, token: () => 1, canAutoSave: () => true,
    openAs: async (_b: Uint8Array, _f: string, as: unknown) => { opened.push(as); return {} as Tab; },
  } as unknown as Workspace;
  const p = { ...DEFAULT_KEEP, recoveryMinutes: 0, ...prefs };
  const keeper = new Keeper({ ws, prefs: () => p, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
  return { keeper, tabs, opened };
}

const priv = (k: Keeper) => k as unknown as { checkDisk(t: Tab): Promise<void>; changedOnDisk(t: Tab, d: { modified: number; size: number }): Promise<void> };

const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.keep-notice button')].find((b) => b.textContent === label)!;

beforeEach(() => {
  document.body.innerHTML = '';
  disk.stamp = { modified: 1, size: 10 };
  disk.onRead = null;
});

describe('Open Their Version', () => {
  it('leaves AutoSave paused and the tab’s stamp as it was, so their version is not written over', async () => {
    const tab = tabOf({ dirty: true });
    const { keeper, opened } = keeperWith(tab);
    await priv(keeper).changedOnDisk(tab, { modified: 5, size: 20 });
    expect(keeper.isPaused(tab)).toBe(true);
    button('Open Their Version').click();
    await new Promise((r) => setTimeout(r, 0));
    // their version opened beside
    expect(opened).toHaveLength(1);
    expect(keeper.isPaused(tab)).toBe(true);
    expect(tab.stamp).toEqual({ modified: 1, size: 10 });
  });
});

describe('a file missing for a while', () => {
  it('pauses AutoSave, keeps the stamp, and notices the file coming back changed', async () => {
    const tab = tabOf({ dirty: true });
    const { keeper } = keeperWith(tab);
    disk.stamp = null;
    await priv(keeper).checkDisk(tab);
    expect(hasNotice('disk-1')).toBe(true);
    expect(tab.stamp).toEqual({ modified: 1, size: 10 });
    expect(keeper.isPaused(tab)).toBe(true);
    // it comes back changed (a sync bringing in someone else's version): asked about, still paused
    disk.stamp = { modified: 9, size: 30 };
    await priv(keeper).checkDisk(tab);
    expect(document.querySelector('.keep-notice strong')!.textContent).toBe('a.cdxml changed on disk');
    expect(keeper.isPaused(tab)).toBe(true);
  });

  it('goes back to AutoSave when the file comes back as it was', async () => {
    const tab = tabOf({ dirty: true });
    const { keeper } = keeperWith(tab);
    disk.stamp = null;
    await priv(keeper).checkDisk(tab);
    disk.stamp = { modified: 1, size: 10 };
    await priv(keeper).checkDisk(tab);
    expect(keeper.isPaused(tab)).toBe(false);
    expect(hasNotice('disk-1')).toBe(false);
  });
});

describe('a file missing for a while (review)', () => {
  it('stops an AutoSave let go before the disk check has noticed, instead of making the file again', async () => {
    const tab = tabOf({ dirty: true });
    const { keeper } = keeperWith(tab);
    disk.stamp = null;
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('stop');
    expect(keeper.isPaused(tab)).toBe(true);
    expect(hasNotice('disk-1')).toBe(true);
    // saving by hand still recreates it
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'saved')).toBe('go');
  });

  it('coming back as it was lifts only its own pause, not one AutoSave failing had set', async () => {
    const tab = tabOf({ dirty: true });
    const { keeper } = keeperWith(tab);
    keeper.autoSaveFailed(tab, 'The disk is full.');
    disk.stamp = null;
    await priv(keeper).checkDisk(tab);
    disk.stamp = { modified: 1, size: 10 };
    await priv(keeper).checkDisk(tab);
    expect(keeper.isPaused(tab)).toBe(true);
  });

  it('an AutoSave already writing when the file went missing leaves AutoSave paused', async () => {
    const tab = tabOf({ dirty: true });
    const { keeper } = keeperWith(tab);
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('go');
    keeper.written(tab);
    disk.stamp = null;
    await priv(keeper).checkDisk(tab);
    keeper.saved(tab, new Uint8Array(1), 'autosaved', tab.ref);
    expect(keeper.isPaused(tab)).toBe(true);
    expect(hasNotice('disk-1')).toBe(true);
  });
});

describe('Reload on a changed-on-disk notice (review)', () => {
  it('asks again, with the words for discarding, when the tab was changed after the notice came', async () => {
    const tab = tabOf();
    const { keeper, opened } = keeperWith(tab);
    await priv(keeper).changedOnDisk(tab, { modified: 5, size: 20 });
    tab.dirty = true;
    button('Reload').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(opened).toEqual([]);
    expect(button('Reload and Discard Mine')).toBeTruthy();
    // and then it does as asked
    button('Reload and Discard Mine').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(opened).toHaveLength(1);
  });

  it('gives up when the tab is edited while the file is read', async () => {
    const tab = tabOf();
    const { keeper, opened } = keeperWith(tab);
    disk.onRead = () => { tab.dirty = true; };
    expect(await keeper.reload(tab)).toBe(false);
    expect(opened).toEqual([]);
  });

  it('stays up after Open Their Version, to choose once the two are compared', async () => {
    const tab = tabOf({ dirty: true });
    const { keeper } = keeperWith(tab);
    await priv(keeper).changedOnDisk(tab, { modified: 5, size: 20 });
    button('Open Their Version').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(hasNotice('disk-1')).toBe(true);
  });
});

describe('an automatic reload', () => {
  it('gives up when the tab is edited while the file is read', async () => {
    const tab = tabOf();
    const { keeper, opened } = keeperWith(tab, { changedOnDisk: 'reload' });
    disk.stamp = { modified: 5, size: 20 };
    disk.onRead = () => { tab.dirty = true; };
    await priv(keeper).checkDisk(tab);
    expect(opened).toEqual([]);
  });

  it('doesn’t reopen a tab closed while the file is read', async () => {
    const tab = tabOf();
    const { keeper, tabs, opened } = keeperWith(tab, { changedOnDisk: 'reload' });
    disk.stamp = { modified: 5, size: 20 };
    disk.onRead = () => { tabs.splice(0, 1); };
    await priv(keeper).checkDisk(tab);
    expect(opened).toEqual([]);
  });

  it('a copy meant to replace a tab closed meanwhile opens no tab', async () => {
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
      documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
    };
    const ws = new Workspace(new Doc(), hooks);
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const d = new Doc();
    d.bulk(() => { d.addAtom(0, 0, 6); });
    const bytes = new TextEncoder().encode(writeCdxml(d, { name: 'b.cdxml', textMeasure: hooks.measure }));
    await ws.openBytes(bytes, 'b.cdxml', { kind: 'none' });
    const old = ws.active;
    ws.newDrawing();
    await ws.close(old);
    const count = ws.tabs.length;
    const t = await ws.openAs(bytes, 'b.cdxml', { name: 'b.cdxml', ref: { kind: 'path', path: '/w/b.cdxml' }, dirty: false, stamp: null, replace: old });
    expect(t).toBeNull();
    expect(ws.tabs.length).toBe(count);
    // and one the caller says must no longer be replaced (edited meanwhile) is not replaced
    await ws.openBytes(bytes, 'b.cdxml', { kind: 'none' });
    const live = ws.active;
    const n = ws.tabs.length;
    const u = await ws.openAs(bytes, 'b.cdxml', { name: 'b.cdxml', ref: { kind: 'path', path: '/w/b.cdxml' }, dirty: false, stamp: null, replace: live, still: () => false });
    expect(u).toBeNull();
    expect(ws.tabs.includes(live)).toBe(true);
    expect(ws.tabs.length).toBe(n);
  });
});

// A Canvas tab whose drawing area holds a structure drawn for something else (a cell, a figure,
// the Knowledge Base's Draw window, an Energy Diagram) had its recovery copy made from that
// structure, in place of its own drawing.
describe('recovery copies while a structure is drawn in the tab\'s place', () => {
  it('keep the copy made before, and make none from the structure being drawn', async () => {
    const tab = tabOf({ dirty: true });
    let lent = false;
    let holds = 'the tab\'s drawing';
    let token = 1;
    const ws = {
      tabs: [tab], fileTabs: [tab], token: () => token, canAutoSave: () => true,
      setAside: () => null, copyOf: async () => ({ name: 'a.cdxml', data: new TextEncoder().encode(holds) }),
    } as unknown as Workspace;
    const store = memoryStore();
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP }), setPrefs: () => {}, flash: () => {}, refresh: () => {}, lent: () => lent }, store);
    expect(await keeper.copyNow()).toBe(1);
    const copy = async () => {
      const file = [...store.files.keys()].find((k) => k.endsWith('tab-1.cdxml'))!;
      return new TextDecoder().decode((await store.get(file))!);
    };
    expect(await copy()).toBe('the tab\'s drawing');
    // the structure being drawn changes the app's drawing, and the tab counts it as a change
    lent = true;
    holds = 'the structure being drawn';
    token = 2;
    expect(await keeper.copyNow()).toBe(0);
    expect(await copy()).toBe('the tab\'s drawing');
    expect(keeper.workKept()).toBe(false);
    // drawn: the tab's own drawing is back, and copied again
    lent = false;
    holds = 'the tab\'s drawing, edited';
    token = 3;
    expect(await keeper.copyNow()).toBe(1);
    expect(await copy()).toBe('the tab\'s drawing, edited');
  });
});

describe('a recovery copy waiting its turn', () => {
  it('is not made from a structure being drawn by the time its turn comes', async () => {
    const tab = tabOf({ dirty: true });
    let lent = false;
    let holds = 'the tab\'s drawing';
    let token = 1;
    let gate: (() => void) | null = null;
    const ws = {
      tabs: [tab], fileTabs: [tab], token: () => token, canAutoSave: () => true,
      setAside: () => null, copyOf: async () => {
        const now = holds;
        if (!gate) await new Promise<void>((r) => { gate = r; });
        return { name: 'a.cdxml', data: new TextEncoder().encode(now) };
      },
    } as unknown as Workspace;
    const store = memoryStore();
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP }), setPrefs: () => {}, flash: () => {}, refresh: () => {}, lent: () => lent }, store);
    // the first copy is being written; a second round is asked for meanwhile, the tab changed
    const first = keeper.copyNow();
    await new Promise((r) => setTimeout(r, 0));
    token = 2;
    holds = 'the tab\'s drawing, edited';
    const second = keeper.copyNow();
    // before the second round's turn, a structure is drawn in the tab's place
    lent = true;
    holds = 'the structure being drawn';
    token = 3;
    gate!();
    expect(await first).toBe(1);
    expect(await second).toBe(0);
    const file = [...store.files.keys()].find((k) => k.endsWith('tab-1.cdxml'))!;
    expect(new TextDecoder().decode((await store.get(file))!)).toBe('the tab\'s drawing');
  });
});
