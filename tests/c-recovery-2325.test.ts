// @vitest-environment jsdom
//
// Recovery copies and AutoSave: what coordinators #2325 and #2256 found left over.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, { text: string; at: number }>();
let clock = 1, hold: Promise<void> | null = null;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    const path = String(args?.path);
    if (cmd === 'write_text_file') { await hold; disk.set(path, { text: String(args.contents), at: ++clock }); return; }
    if (cmd === 'path_found' || cmd === 'path_exists') return disk.has(path);
    if (cmd === 'file_stamp') { const f = disk.get(path); return f ? { modified: f.at, size: f.text.length } : null; }
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { Recovery, type Copyable } from '../src/keep/recovery';
import { memoryStore, type KeepStore } from '../src/keep/store';

beforeEach(() => { disk.clear(); hold = null; });
afterEach(() => vi.useRealTimers());

const data = (n: number) => ({ name: 'a.cdxml', data: new Uint8Array([n]) });
const copyable = (id: number, copy: Copyable['copy'], more: Partial<Copyable> = {}): Copyable => ({ id, name: `${id}.cdxml`, mode: 'drawing', path: null, stamp: null, dirty: true, token: 1, copy, ...more });
const making = (r: Recovery) => (r as unknown as { making: Map<number, unknown> }).making.size;

describe('A recovery copy of a tab whose old copy could not be deleted', () => {
  /** A session with tab 1's saved copy still in its folder, called one being deleted, and what its store refuses (looking at it takes nothing away). */
  const stuck = async () => {
    const inner = memoryStore(), refuse = { remove: true, put: false };
    const store: KeepStore = { ...inner,
      remove: async (key) => { if (key.endsWith('/s')) return; if (refuse.remove && /tab-1/.test(key)) throw new Error('in use'); return inner.remove(key); },
      put: async (key, bytes) => { if (refuse.put && /tab-1/.test(key)) throw new Error('disk full'); return inner.put(key, bytes); },
    };
    const recovery = new Recovery(store, 's', () => 1000);
    await recovery.copy([copyable(1, async () => data(1))]);
    await recovery.copy([]).catch(() => {});
    const offered = async () => {
      const next = new Recovery(store, 'next', () => 2000);
      next.oneCopy = true;
      const [s] = await next.leftOver(30);
      return s ? Promise.all(s.tabs.map(async (t) => (await next.read('s', t.file))![0])) : [];
    };
    return { recovery, refuse, offered };
  };
  it('does not bring the old one back when it can\'t be written', async () => {
    for (const canGo of [false, true]) {
      const { recovery, refuse, offered } = await stuck();
      expect(await offered()).toEqual([]);
      Object.assign(refuse, { remove: !canGo, put: true });
      await expect(recovery.copy([copyable(1, async () => data(2), { token: 2 })])).rejects.toThrow();
      expect(await offered(), String(canGo)).toEqual([]);
    }
  });
  it('is offered once it is written', async () => {
    for (const canGo of [false, true]) {
      const { recovery, refuse, offered } = await stuck();
      refuse.remove = !canGo;
      await recovery.copy([copyable(1, async () => data(2), { token: 2 })]);
      expect(await offered(), String(canGo)).toEqual([2]);
    }
  });
});

describe('A recovery copy that took too long', () => {
  it('is not kept in memory once its tab is closed or saved', async () => {
    for (const how of ['closed', 'saved']) {
      vi.useFakeTimers();
      const recovery = new Recovery(memoryStore(), 's');
      let end = () => {};
      void recovery.copy([copyable(1, () => new Promise((r) => { end = () => r(data(1)); }))]).catch(() => {});
      await vi.advanceTimersByTimeAsync(40_000);
      if (how === 'closed') await recovery.closed(1); else await recovery.copy([copyable(1, async () => data(1), { dirty: false })]);
      expect(making(recovery)).toBe(1);
      end();
      await vi.advanceTimersByTimeAsync(10);
      expect(making(recovery), how).toBe(0);
    }
  });
  it('and then failed is made again the next time', async () => {
    vi.useFakeTimers();
    const store = memoryStore(), recovery = new Recovery(store, 's');
    let begun = 0, fail = () => {};
    const tab = copyable(1, () => (begun++ ? Promise.resolve(data(1)) : new Promise((_, no) => { fail = () => no(new Error('lost')); })));
    void recovery.copy([tab]).catch(() => {});
    await vi.advanceTimersByTimeAsync(40_000);
    fail();
    await vi.advanceTimersByTimeAsync(10);
    expect(await recovery.copy([tab])).toBe(1);
    expect(begun).toBe(2);
  });
});

describe('A document\'s other window, when its first is closed during a save that hasn\'t ended', () => {
  it('doesn\'t hold up the other files\' AutoSave', async () => {
    vi.useFakeTimers();
    const tab = (id: number) => ({ id, name: `${id}.docx`, mode: 'document', ref: { kind: 'path', path: `/${id}.docx` }, dirty: true, windowOf: null }) as unknown as Tab;
    const tabs = [tab(1), tab(3)], heir = tab(2), saved: number[] = [];
    let end = () => {};
    const slow = new Promise<boolean>((r) => { end = () => r(true); });
    const ws = { tabs, fileTabs: tabs, active: tabs[0], token: () => 1, canAutoSave: () => true, mainOf: (t: Tab) => t,
      save: (t: Tab) => { saved.push(t.id); return t.id === 3 ? Promise.resolve(true) : slow; } } as unknown as Workspace;
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, autoSave: true, autoSaveSeconds: 5, recoveryMinutes: 0, lockFiles: false }), setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore()) as unknown as { tick(): Promise<void>; checking: boolean; dropped(t: Tab, heir?: Tab): void };
    keeper.checking = true;
    const run = async (seconds: number) => { for (let k = 0; k < seconds; k++) { void keeper.tick(); await vi.advanceTimersByTimeAsync(1000); } };
    await run(20);
    expect(saved).toEqual([1]);
    keeper.dropped(tabs[0], heir);
    tabs[0] = heir;
    await run(140);
    expect(saved).not.toContain(2);
    expect(saved.filter((id) => id === 3).length).toBeGreaterThan(1);
    end();
    await run(20);
    expect(saved).toContain(2);
  });
  it('has the file as that save left it', async () => {
    const ws = new Workspace(new Doc(), { leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, measure: (t: string, s: number) => t.length * s * 0.5 } as unknown as WorkspaceHooks);
    const inner = ws as unknown as { tabs: Tab[]; handOver(t: Tab): Tab | null; drop(t: Tab, heir?: Tab): void };
    const main = ws.active;
    main.ref = { kind: 'path', path: '/data/a.cdxml' } as Tab['ref'];
    main.name = 'a.cdxml';
    main.dirty = true;
    const other = { ...main, id: main.id + 100, windowOf: main } as Tab;
    inner.tabs.push(other);
    let go = () => {};
    hold = new Promise<void>((r) => { go = r; });
    const save = ws.save(main);
    await new Promise((r) => { setTimeout(r, 50); });
    expect(inner.handOver(main)).toBe(other);
    inner.drop(main, other);
    expect(other.stamp?.modified).toBeUndefined();
    go();
    expect(await save).toBe(true);
    expect(other.stamp).toEqual(main.stamp);
    expect(other.stamp?.modified).toBe(disk.get('/data/a.cdxml')!.at);
    expect(other.dirty).toBe(false);
  });
});
