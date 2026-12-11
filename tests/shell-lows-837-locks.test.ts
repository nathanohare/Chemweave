// @vitest-environment jsdom
//
// Batch 837: closing a tab takes its lock file away only while the lock is still this app's own.
// A sync tool (OneDrive, Dropbox) can put a colleague's lock in its place meanwhile; that one says
// the file is open on their computer, and stays. The desktop shell checks again (src-tauri/src/keep.rs,
// remove_own_lock, with its own test).

import { describe, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => new Map<string, Uint8Array>());
const asked = vi.hoisted(() => [] as { path: string; session?: string }[]);
// lock files that are there but can't be read here just now (another program has them open)
const unreadable = vi.hoisted(() => new Set<string>());
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, string>) => {
    if (cmd === 'read_binary_file') {
      if (unreadable.has(args.path)) throw new Error('in use by another program');
      const b = disk.get(args.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'write_lock_file') { disk.set(args.path, new TextEncoder().encode(args.contents)); return; }
    if (cmd === 'remove_lock_file') { asked.push({ path: args.path, session: args.session }); disk.delete(args.path); return; }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(args.path);
    if (cmd === 'file_held') return false;
    if (cmd === 'file_stamp') return null;
    if (cmd === 'who_am_i') return { user: 'Researcher', host: 'LAB-PC' };
    throw new Error('unexpected ' + cmd);
  },
}));

import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import type { Tab, Workspace } from '../src/workspace';

const LOCK = 'C:/w/.~lock.a.cdxml#';

async function openOne() {
  disk.clear();
  unreadable.clear();
  asked.length = 0;
  const tab = { id: 1, name: 'a.cdxml', ref: { kind: 'path', path: 'C:/w/a.cdxml' } } as unknown as Tab;
  const fileTabs = [tab];
  const ws = { tabs: fileTabs, fileTabs } as unknown as Workspace;
  const prefs = { ...DEFAULT_KEEP, warnOpenElsewhere: true, lockFiles: true };
  const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
  keeper.opened(tab);
  await vi.waitFor(() => expect(disk.has(LOCK)).toBe(true));
  return { keeper, tab, fileTabs };
}

describe('Closing a tab ▸ its lock file', () => {
  it('stays when a colleague’s lock has been put in its place', async () => {
    const { keeper, tab, fileTabs } = await openOne();
    const theirs = 'Colleague,Colleague,Example Lab,30.11.2026 10:00,chem-illustrator:their-session;';
    disk.set(LOCK, new TextEncoder().encode(theirs));
    fileTabs.length = 0;
    keeper.dropped(tab);
    await new Promise((r) => setTimeout(r, 30));
    expect(asked).toEqual([]);
    expect(new TextDecoder().decode(disk.get(LOCK)!)).toBe(theirs);
  });

  it('goes when it is still this app’s own, and the shell is told whose it must be', async () => {
    const { keeper, tab, fileTabs } = await openOne();
    fileTabs.length = 0;
    keeper.dropped(tab);
    await vi.waitFor(() => expect(disk.has(LOCK)).toBe(false));
    expect(asked).toEqual([{ path: LOCK, session: keeper.recovery.session }]);
  });

  it('is left to the shell, with whose it must be, when it can’t be read here', async () => {
    const { keeper, tab, fileTabs } = await openOne();
    unreadable.add(LOCK);
    fileTabs.length = 0;
    keeper.dropped(tab);
    await vi.waitFor(() => expect(asked).toEqual([{ path: LOCK, session: keeper.recovery.session }]));
  });

  it('stays at closing the app when it is no longer this app’s own', async () => {
    const { keeper } = await openOne();
    disk.set(LOCK, new TextEncoder().encode('Colleague,Colleague,Example Lab,30.11.2026 10:00,file:///x;'));
    await keeper.end();
    expect(asked).toEqual([]);
    expect(disk.has(LOCK)).toBe(true);
  });
});
