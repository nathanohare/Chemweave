// @vitest-environment jsdom
//
// Batch 837, keeping work safe (src/keep/keeper.ts): Restore Version keeps the tab as it is now in
// its own full kind, a reload pairs the bytes read with a stamp taken before them, and a first save
// whose earlier file couldn't be kept in Version History doesn't write over it unasked.

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no desktop'); } }));
const ui = vi.hoisted(() => ({ answer: 1, asked: [] as string[] }));
vi.mock('../src/ui/keep-ui', async (orig) => ({
  ...(await orig<typeof import('../src/ui/keep-ui')>()),
  choose: vi.fn(async (title: string) => { ui.asked.push(title); return ui.answer; }),
}));
// the file on disk: its stamp and bytes as each test sets them (`onRead`: what happens just after it is read)
// (`exists`: whether it is there, when that is all that can be told; by default, when it has a stamp or bytes)
const disk = vi.hoisted(() => ({ stamp: null as { modified: number; size: number } | null, bytes: null as Uint8Array | null, onRead: null as null | (() => void), exists: null as boolean | null }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  stampOf: async () => disk.stamp,
  readRef: async () => { const b = disk.bytes; const f = disk.onRead; disk.onRead = null; f?.(); return b; },
  pathExists: async () => disk.exists ?? (disk.stamp !== null || disk.bytes !== null),
  fileMissing: async () => !(disk.exists ?? (disk.stamp !== null || disk.bytes !== null)),
}));

import { Keeper } from '../src/keep/keeper';
import { memoryStore, type KeepStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { hasNotice, closeNotice } from '../src/ui/keep-ui';
import type { Tab, Workspace } from '../src/workspace';

const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array | null) => (b ? new TextDecoder().decode(b) : null);
afterEach(() => { disk.stamp = null; disk.bytes = null; disk.onRead = null; disk.exists = null; ui.answer = 1; ui.asked.length = 0; closeNotice('autosave-1'); document.body.replaceChildren(); });

function keeperFor(tab: Tab, ws: Partial<Workspace> = {}, store: KeepStore = memoryStore()) {
  const w = { tabs: [tab], fileTabs: [tab], token: () => 1, ...ws } as unknown as Workspace;
  const prefs = { ...DEFAULT_KEEP, versionsKeep: 30, versionsDays: 0, autoSave: true, recoveryMinutes: 0 };
  return new Keeper({ ws: w, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store);
}

describe('Restore Version ▸ the tab as it is now, kept first', () => {
  it('is kept in the tab’s own full kind, not the file’s values-only one', async () => {
    const tab = { id: 1, name: 'Data.csv', mode: 'sheet', ref: { kind: 'path', path: '/w/Data.csv' }, stamp: null } as unknown as Tab;
    const keeper = keeperFor(tab, {
      // (a .csv file keeps only one sheet's values; the workbook as .xlsx keeps everything)
      encode: async () => ({ data: 'values only' }),
      copyOf: async () => ({ name: 'Data.xlsx', data: bytes('the whole workbook') }), token: () => 0,
      openAs: async () => tab,
      canAutoSave: () => false,
    } as unknown as Partial<Workspace>);
    let t = 1_700_000_000_000;
    (keeper.versions as unknown as { now: () => number }).now = () => (t += 60_000);
    await keeper.versions.add('/w/Data.csv', bytes('a,b'), 'saved', { keep: 30, days: 0, ext: 'csv' });
    const [old] = await keeper.versions.list('/w/Data.csv');
    const restore = (keeper as unknown as { restoreVersion(t: Tab, k: string, v: unknown): Promise<boolean> }).restoreVersion.bind(keeper);
    expect(await restore(tab, '/w/Data.csv', old)).toBe(true);
    const kept = (await keeper.versions.list('/w/Data.csv')).find((v) => v.how === 'restored')!;
    expect(kept.file.endsWith('.xlsx')).toBe(true);
    expect(text(await keeper.versions.read('/w/Data.csv', kept))).toBe('the whole workbook');
  });
});

describe('Restore Version ▸ a tab with no changes since it was saved', () => {
  it('keeps no second copy of what is kept already, so the oldest version isn’t pushed out', async () => {
    const tab = { id: 1, name: 'Data.csv', mode: 'sheet', ref: { kind: 'path', path: '/w/Data.csv' }, stamp: { modified: 5000, size: 5 }, dirty: false } as unknown as Tab;
    const keeper = keeperFor(tab, {
      copyOf: async () => ({ name: 'Data.xlsx', data: bytes('the whole workbook') }), token: () => 0,
      openAs: async () => tab,
      canAutoSave: () => false,
    } as unknown as Partial<Workspace>);
    let t = 1_700_000_000_000;
    (keeper.versions as unknown as { now: () => number }).now = () => (t += 60_000);
    await keeper.versions.add('/w/Data.csv', bytes('a,b'), 'saved', { keep: 30, days: 0, ext: 'csv' });
    await keeper.versions.add('/w/Data.csv', bytes('a,b,c'), 'saved', { keep: 30, days: 0, ext: 'csv' });
    const [, old] = await keeper.versions.list('/w/Data.csv');
    // the file on disk is the newest version saved
    disk.bytes = bytes('a,b,c');
    disk.stamp = { modified: 5000, size: 5 };
    const restore = (keeper as unknown as { restoreVersion(t: Tab, k: string, v: unknown): Promise<boolean> }).restoreVersion.bind(keeper);
    expect(await restore(tab, '/w/Data.csv', old)).toBe(true);
    expect((await keeper.versions.list('/w/Data.csv')).map((v) => v.how)).toEqual(['saved', 'saved']);
    // with changes not saved, what it has now is kept first as before
    (tab as unknown as { dirty: boolean }).dirty = true;
    expect(await restore(tab, '/w/Data.csv', old)).toBe(true);
    expect((await keeper.versions.list('/w/Data.csv')).map((v) => v.how)).toEqual(['restored', 'saved', 'saved']);
  });
});

describe('Reload ▸ the file changed just after it was read', () => {
  it('keeps the stamp from before the read, so the next save asks', async () => {
    const tab = { id: 1, name: 'a.cdxml', mode: 'drawing', ref: { kind: 'path', path: '/w/a.cdxml' }, stamp: { modified: 1, size: 3 }, dirty: false } as unknown as Tab;
    let stampGiven: unknown = 'none';
    const keeper = keeperFor(tab, { openAs: async (_b: Uint8Array, _f: string, as: { stamp: unknown }) => { stampGiven = as.stamp; return tab; } } as unknown as Partial<Workspace>);
    disk.stamp = { modified: 5, size: 3 };
    disk.bytes = bytes('old');
    // another program writes the file between the read and anything after it
    disk.onRead = () => { disk.stamp = { modified: 9, size: 7 }; };
    expect(await keeper.reload(tab)).toBe(true);
    expect(stampGiven).toEqual({ modified: 5, size: 3 });
  });
});

describe('AutoSave ▸ the file as it was couldn’t be kept before the first save', () => {
  const tabOf = () => ({ id: 1, name: 'a.cdxml', mode: 'drawing', ref: { kind: 'path', path: '/w/a.cdxml' }, stamp: null, dirty: true } as unknown as Tab);
  /** A store whose Version History copies can't be written (a full disk). */
  const full = (): KeepStore => { const m = memoryStore(); return { ...m, put: async (k, d) => { if (k.startsWith('versions/')) throw new Error('the disk is full'); return m.put(k, d); } }; };

  it('doesn’t write over it, holds AutoSave and says so', async () => {
    const tab = tabOf();
    const keeper = keeperFor(tab, {}, full());
    disk.bytes = bytes('what was there');
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('stop');
    expect(keeper.isPaused(tab)).toBe(true);
    expect(hasNotice('autosave-1')).toBe(true);
  });

  it('doesn’t write over a file that is there but couldn’t be read', async () => {
    const tab = tabOf();
    const keeper = keeperFor(tab);
    disk.stamp = { modified: 1, size: 120 };
    disk.bytes = null;
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('stop');
  });

  it('doesn’t write over a file that is there when neither it nor its size can be read', async () => {
    const tab = tabOf();
    disk.exists = true;
    expect(await keeperFor(tab).beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('stop');
    ui.answer = 0;
    expect(await keeperFor(tab).beforeWrite(tab, tab.ref, tab.name, 'saved')).toBe('stop');
    expect(ui.asked).toEqual(['Save Without a Copy?']);
  });

  it('asks first when saved by hand, and saves when told to', async () => {
    const tab = tabOf();
    const keeper = keeperFor(tab, {}, full());
    disk.bytes = bytes('what was there');
    ui.answer = 0;
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'saved')).toBe('stop');
    ui.answer = 1;
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'saved')).toBe('go');
    expect(ui.asked).toEqual(['Save Without a Copy?', 'Save Without a Copy?']);
  });

  it('saves as before when the copy is kept, or there was no file', async () => {
    const tab = tabOf();
    const keeper = keeperFor(tab);
    disk.bytes = bytes('what was there');
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('go');
    expect((await keeper.versions.list('/w/a.cdxml')).map((v) => v.how)).toEqual(['before']);
    const fresh = { ...tabOf(), id: 2, ref: { kind: 'path', path: '/w/new.cdxml' } } as unknown as Tab;
    disk.bytes = null;
    expect(await keeperFor(fresh).beforeWrite(fresh, fresh.ref, 'new.cdxml', 'autosaved')).toBe('go');
    expect(ui.asked).toEqual([]);
  });
});
