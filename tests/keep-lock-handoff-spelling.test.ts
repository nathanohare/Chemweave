// @vitest-environment jsdom
//
// Two tabs hold one file under two spellings of its path (C:/w/a.cdxml and C:\w\a.cdxml, which
// Windows takes for the same file). When the first closes, the lock file goes to the second; when
// the second closes, the lock file must go too, not stay behind because the spelling differs.

import { describe, it, expect, vi } from 'vitest';

const disk = new Map<string, Uint8Array>();
const removed: string[] = [];
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, string>) => {
    if (cmd === 'read_binary_file') {
      const b = disk.get(args.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'write_lock_file') { disk.set(args.path, new TextEncoder().encode(args.contents)); return; }
    if (cmd === 'remove_lock_file') { removed.push(args.path); disk.delete(args.path); return; }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(args.path);
    if (cmd === 'file_held') return false;
    if (cmd === 'file_stamp') return null;
    throw new Error('unexpected ' + cmd);
  },
}));

import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import type { Tab, Workspace } from '../src/workspace';

describe('the lock file handed to the other tab of the same file', () => {
  it('is taken away when that tab closes, whatever the spelling of its path', async () => {
    disk.clear();
    removed.length = 0;
    document.body.replaceChildren();
    const one = { id: 1, name: 'a.cdxml', ref: { kind: 'path', path: 'C:/w/a.cdxml' } } as unknown as Tab;
    const two = { id: 2, name: 'a.cdxml', ref: { kind: 'path', path: 'C:\\w\\a.cdxml' } } as unknown as Tab;
    const fileTabs = [one, two];
    const ws = { tabs: fileTabs, fileTabs } as unknown as Workspace;
    const prefs = { ...DEFAULT_KEEP, warnOpenElsewhere: true, lockFiles: true };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    keeper.opened(one);
    await vi.waitFor(() => expect(disk.size).toBe(1));
    keeper.opened(two);
    await vi.waitFor(() => expect(disk.size).toBe(2));
    // the first closes: the file is still open in the second, so its lock stays
    fileTabs.splice(0, 1);
    keeper.dropped(one);
    await new Promise((r) => setTimeout(r, 20));
    expect(removed).toEqual([]);
    // the second closes: nobody has the file, so the lock goes
    fileTabs.splice(0, 1);
    keeper.dropped(two);
    await vi.waitFor(() => expect(removed.length).toBeGreaterThan(0));
  });
});
