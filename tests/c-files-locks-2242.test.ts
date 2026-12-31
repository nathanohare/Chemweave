// @vitest-environment jsdom
//
// Files and recovery (coordinators #2242): Save Workspace beside a file that arrives as it saves, and an
// AutoSave and a recovery copy that never end.

import { holdSave } from './saves-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, string>();
/** Files another program puts there after the app has looked and before it writes, one for each write. */
const arriving: string[] = [];
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    const path = String(args?.path);
    if (cmd === 'write_text_file') {
      const other = arriving.shift();
      if (other) disk.set(other, 'theirs');
      // (as write_text_file in src-tauri/src/lib.rs, asked to make a new file only)
      if (args.createNew && disk.has(path)) throw `A file of that name is there already: ${path}`;
      disk.set(path, String(args.contents));
      return;
    }
    if (cmd === 'path_found' || cmd === 'path_exists') return disk.has(path);
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { Recovery, type Copyable } from '../src/keep/recovery';
import { memoryStore } from '../src/keep/store';

const never = () => new Promise<never>(() => {});
beforeEach(() => { disk.clear(); arriving.length = 0; });
afterEach(() => vi.useRealTimers());

describe('Save Workspace', () => {
  it('saves a new tab under another name when a file of its name arrives as it is saved', async () => {
    const host = new Doc();
    const ws = new Workspace(host, { leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, measure: (t: string, s: number) => t.length * s * 0.5 } as unknown as WorkspaceHooks);
    host.edit('Draw', () => { host.addAtom(10, 10); });
    ws.noteChange();
    const name = ws.active.name.replace(/\.cdxml$/, '');
    arriving.push(`/data/${name}.cdxml`, `/data/${name} (2).cdxml`);
    expect(await ws.saveWorkspace('/data/W.ciworkspace', { copyIn: true, saveChanges: true })).toBe(true);
    const ref = ws.active.ref as { path: string };
    expect(ref.path).toBe(`/data/${name} (3).cdxml`);
    expect([disk.get(`/data/${name}.cdxml`), disk.get(`/data/${name} (2).cdxml`), disk.get(ref.path)?.slice(0, 5)]).toEqual(['theirs', 'theirs', '<?xml']);
    expect(disk.get('/data/W.ciworkspace')).toContain(ref.path.slice('/data/'.length));
    // (its later saves write over it as ever)
    host.edit('Draw', () => { host.addAtom(30, 10); });
    ws.noteChange();
    expect(await ws.save(ws.active)).toBe(true);
    expect(ws.active.ref).toEqual(ref);
  });
});

describe('a document\'s other window, when its first is closed during a save that hasn\'t ended', () => {
  it('saves only after that one, so the older contents don\'t land last', async () => {
    const ws = new Workspace(new Doc(), { leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, measure: (t: string, s: number) => t.length * s * 0.5 } as unknown as WorkspaceHooks) as unknown as { tabs: Tab[]; handOver(t: Tab): Tab | null; saving(t: Tab): boolean };
    const main = { id: 1, windowOf: null } as unknown as Tab, other = { id: 2, windowOf: main } as unknown as Tab;
    ws.tabs.push(main, other);
    let end = () => {};
    holdSave(ws, main, new Promise<void>((r) => { end = r; }));
    expect(ws.handOver(main)).toBe(other);
    expect(ws.saving(other)).toBe(true);
    end();
    await new Promise((r) => { setTimeout(r); });
    expect(ws.saving(other)).toBe(false);
  });
});

describe('AutoSave', () => {
  it('goes on with the other tabs when saving one never ends, and doesn\'t begin that one again until it does', async () => {
    vi.useFakeTimers();
    const tab = (id: number) => ({ id, name: `${id}.cdxml`, mode: 'drawing', ref: { kind: 'path', path: `/${id}.cdxml` }, dirty: true }) as unknown as Tab;
    const tabs = [tab(1), tab(2)], saved: number[] = [];
    let end = () => {};
    const ws = {
      tabs, fileTabs: tabs, active: tabs[0], token: () => 1, canAutoSave: () => true,
      save: (t: Tab) => { saved.push(t.id); return t.id === 1 ? new Promise<boolean>((r) => { end = () => r(true); }) : Promise.resolve(true); },
    } as unknown as Workspace;
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, autoSave: true, autoSaveSeconds: 5, recoveryMinutes: 0, lockFiles: false }), setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore()) as unknown as { tick(): Promise<void>; checking: boolean };
    // (only AutoSave here: no looking at the files)
    keeper.checking = true;
    const run = async (seconds: number) => { for (let k = 0; k < seconds; k++) { void keeper.tick(); await vi.advanceTimersByTimeAsync(1000); } };
    await run(60);
    expect(saved).toEqual([1]);
    await run(90);
    expect(saved.filter((id) => id === 1)).toEqual([1]);
    expect(saved).toContain(2);
    end();
    await run(20);
    expect(saved.filter((id) => id === 1).length).toBeGreaterThan(1);
  });
});

describe('Recovery copies', () => {
  const copyable = (id: number, copy: Copyable['copy']): Copyable => ({ id, name: `${id}.cdxml`, mode: 'drawing', path: null, stamp: null, dirty: true, token: 1, copy, v3000: false, ketJson: false, wordInside: false, paused: false }) as unknown as Copyable;
  const kept = (store: ReturnType<typeof memoryStore>) => [...store.files.keys()].filter((k) => /tab-\d/.test(k)).map((k) => k.slice(-11));
  const data = (n: number) => ({ name: `${n}.cdxml`, data: new Uint8Array([n]) });
  it('are made of the other tabs when one tab\'s never ends, and of that one once it does', async () => {
    vi.useFakeTimers();
    const store = memoryStore(), recovery = new Recovery(store, 's');
    let begun = 0, end = () => {};
    const tabs = [copyable(1, () => { begun++; return new Promise((r) => { end = () => r(data(1)); }); }), copyable(2, async () => data(2))];
    const said: string[] = [];
    const round = async (ms: number) => { void recovery.copy(tabs).catch((e: Error) => said.push(e.message)); await vi.advanceTimersByTimeAsync(ms); };
    await round(40_000);
    expect(kept(store)).toEqual(['tab-2.cdxml']);
    // (nor is it begun again beside itself, and the next round waits for it no more)
    await round(1000);
    expect([begun, said]).toEqual([1, ['making its recovery copy took too long', 'its last recovery copy is still being made']]);
    end();
    await round(1000);
    expect([begun, said.length, kept(store).sort()]).toEqual([1, 2, ['tab-1.cdxml', 'tab-2.cdxml']]);
  });
  it('are not made of a tab saved while another tab\'s was waited for', async () => {
    vi.useFakeTimers();
    const store = memoryStore(), recovery = new Recovery(store, 's');
    const second = copyable(2, () => new Promise((r) => { setTimeout(() => r(data(2)), 5000); }));
    void recovery.copy([copyable(1, never), second]).catch(() => {});
    await vi.advanceTimersByTimeAsync(32_000);
    (second as { dirty: boolean }).dirty = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(kept(store)).toEqual([]);
  });
});
