// @vitest-environment jsdom
//
// Files and recovery (coordinators #2242): Save Workspace beside a file that arrives as it saves, and an
// AutoSave and a recovery copy that never end.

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
    arriving.push(`/data/${name}.cdxml`, `/data/${name} 2.cdxml`);
    expect(await ws.saveWorkspace('/data/W.ciworkspace', { copyIn: true, saveChanges: true })).toBe(true);
    const ref = ws.active.ref as { path: string };
    expect([disk.get(`/data/${name}.cdxml`), disk.get(ref.path)?.slice(0, 5)]).toEqual(['theirs', '<?xml']);
    expect(disk.get('/data/W.ciworkspace')).toContain(ref.path.slice('/data/'.length));
    // (its later saves write over it as ever)
    host.edit('Draw', () => { host.addAtom(30, 10); });
    ws.noteChange();
    expect(await ws.save(ws.active)).toBe(true);
    expect(ws.active.ref).toEqual(ref);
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
  it('are made of the other tabs when one tab\'s never ends', async () => {
    vi.useFakeTimers();
    const store = memoryStore(), recovery = new Recovery(store, 's');
    let begun = 0;
    const tabs = [copyable(1, () => { begun++; return never(); }), copyable(2, async () => ({ name: '2.cdxml', data: new Uint8Array([7]) }))];
    const said: string[] = [];
    void recovery.copy(tabs).catch((e: Error) => said.push(e.message));
    await vi.advanceTimersByTimeAsync(150_000);
    expect([...store.files.keys()].filter((k) => /tab-\d/.test(k)).map((k) => k.slice(-11))).toEqual(['tab-2.cdxml']);
    expect(said).toEqual(['making its recovery copy took too long']);
    // (nor is it begun again beside itself)
    void recovery.copy(tabs).catch((e: Error) => said.push(e.message));
    await vi.advanceTimersByTimeAsync(1000);
    expect([begun, said.length]).toEqual([1, 2]);
  });
});
