// @vitest-environment jsdom
//
// Batch 984, keeping work safe (src/keep/keeper.ts) in the desktop app: Save Anyway on a first save
// whose earlier file couldn't be kept is the answer for the session (AutoSave goes on after it), and
// OneDrive's second copy opens by its path, stamped before it is read.

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string) => { if (cmd === 'who_am_i') return { user: 'jdoe', host: 'LAB-PC' }; throw new Error(`no ${cmd} here`); },
}));
const ui = vi.hoisted(() => ({ answer: 1, asked: [] as string[] }));
vi.mock('../src/ui/keep-ui', async (orig) => ({
  ...(await orig<typeof import('../src/ui/keep-ui')>()),
  choose: vi.fn(async (title: string) => { ui.asked.push(title); return ui.answer; }),
}));
const disk = vi.hoisted(() => ({ bytes: null as Uint8Array | null, there: new Set<string>() }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  stampOf: async () => null,
  readRef: async () => disk.bytes,
  readPath: async (p: string) => { throw new Error(`no ${p}`); },
  pathExists: async (p: string) => disk.there.has(p),
  fileMissing: async (p: string) => !disk.there.has(p),
  pathFound: async (p: string) => disk.there.has(p),
}));

import { Keeper } from '../src/keep/keeper';
import { memoryStore, type KeepStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { closeNotice } from '../src/ui/keep-ui';
import type { Tab, Workspace } from '../src/workspace';

afterEach(() => { disk.bytes = null; disk.there.clear(); ui.answer = 1; ui.asked.length = 0; closeNotice('autosave-1'); closeNotice('onedrive-1'); document.body.replaceChildren(); });

function keeperFor(tab: Tab, ws: Partial<Workspace> = {}, store: KeepStore = memoryStore()) {
  const w = { tabs: [tab], fileTabs: [tab], token: () => 1, ...ws } as unknown as Workspace;
  const prefs = { ...DEFAULT_KEEP, versionsKeep: 30, versionsDays: 0, autoSave: true, recoveryMinutes: 0, lockFiles: false };
  return new Keeper({ ws: w, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store);
}
/** A store whose Version History copies can't be written (a full disk). */
const full = (): KeepStore => { const m = memoryStore(); return { ...m, put: async (k, d) => { if (k.startsWith('versions/')) throw new Error('the disk is full'); return m.put(k, d); } }; };

describe('AutoSave ▸ after Save Anyway on a first save whose earlier file couldn’t be kept', () => {
  it('saves from then on without asking again, AutoSave too', async () => {
    const tab = { id: 1, name: 'a.cdxml', mode: 'drawing', ref: { kind: 'path', path: '/w/a.cdxml' }, stamp: null, dirty: true } as unknown as Tab;
    const keeper = keeperFor(tab, {}, full());
    disk.bytes = new TextEncoder().encode('what was there');
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'saved')).toBe('go');
    keeper.written(tab);
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('go');
    keeper.written(tab);
    expect(ui.asked).toEqual(['Save Without a Copy?']);
  });

  it('still holds AutoSave when the question was answered Cancel', async () => {
    const tab = { id: 1, name: 'a.cdxml', mode: 'drawing', ref: { kind: 'path', path: '/w/a.cdxml' }, stamp: null, dirty: true } as unknown as Tab;
    const keeper = keeperFor(tab, {}, full());
    disk.bytes = new TextEncoder().encode('what was there');
    ui.answer = 0;
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'saved')).toBe('stop');
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('stop');
  });
});

describe('OneDrive kept a second copy ▸ Open a Copy', () => {
  it('opens it by its path, as File ▸ Open does (its stamp taken before it is read)', async () => {
    const path = '/home/jdoe/OneDrive/Scheme.cdxml';
    const tab = { id: 1, name: 'Scheme.cdxml', mode: 'drawing', ref: { kind: 'path', path }, stamp: null, dirty: false } as unknown as Tab;
    const openPath = vi.fn(async () => true);
    const openBytes = vi.fn(async () => true);
    const keeper = keeperFor(tab, { openPath, openBytes } as unknown as Partial<Workspace>);
    (keeper as unknown as { me: { user: string; host: string } }).me = { user: 'jdoe', host: 'LAB-PC' };
    const check = (keeper as unknown as { checkLocks(t: Tab): Promise<void> }).checkLocks.bind(keeper);
    await check(tab);
    disk.there.add('/home/jdoe/OneDrive/Scheme-LAB-PC.cdxml');
    await check(tab);
    const open = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open a Copy');
    expect(open).toBeTruthy();
    open!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(openPath).toHaveBeenCalledWith('/home/jdoe/OneDrive/Scheme-LAB-PC.cdxml');
    expect(openBytes).not.toHaveBeenCalled();
  });
});
