// @vitest-environment jsdom
// Medium findings from coordination batch #810: keeping work (Reload and Discard Mine).
import { describe, it, expect, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no desktop'); } }));
const disk = vi.hoisted(() => ({ onRead: null as null | (() => void) }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  stampOf: async () => ({ modified: 5, size: 20 }),
  readRef: async () => { disk.onRead?.(); return new TextEncoder().encode('their version'); },
}));

import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import type { Workspace, Tab } from '../src/workspace';

describe('Reload and Discard Mine', () => {
  function setUp() {
    const tab = { id: 1, name: 'a.cdxml', ref: { kind: 'path', path: '/w/a.cdxml' }, stamp: { modified: 1, size: 10 }, dirty: true, mode: 'drawing' } as unknown as Tab;
    const state = { token: 7 };
    const opened: unknown[] = [];
    const flashes: string[] = [];
    const ws = {
      tabs: [tab], fileTabs: [tab], token: () => state.token, canAutoSave: () => true,
      openAs: async (_b: Uint8Array, _f: string, as: { still?: () => boolean }) => { if (as.still && !as.still()) return null; opened.push(as); return {} as Tab; },
    } as unknown as Workspace;
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, recoveryMinutes: 0 }), setPrefs: () => {}, flash: (m: string) => { flashes.push(m); }, refresh: () => {} }, memoryStore());
    return { tab, state, opened, flashes, keeper };
  }

  it('keeps the tab when it is edited again while the file is read: only the changes made before the click were agreed to be thrown away', async () => {
    const { tab, state, opened, flashes, keeper } = setUp();
    disk.onRead = () => { state.token++; };
    expect(await keeper.reload(tab)).toBe(false);
    expect(opened).toEqual([]);
    expect(flashes.join(' ')).toMatch(/not reloaded/);
  });

  it('still reloads when nothing changed meanwhile', async () => {
    const { tab, opened, keeper } = setUp();
    disk.onRead = null;
    expect(await keeper.reload(tab)).toBe(true);
    expect(opened).toHaveLength(1);
  });
});
