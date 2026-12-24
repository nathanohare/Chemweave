// @vitest-environment jsdom
//
// Recovery copies and AutoSave: what coordinators #2325 and #2256 found left over.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, { text: string; at: number }>();
let clock = 1, hold: Promise<void> | null = null, holdStamp: Promise<void> | null = null;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, unknown>, o?: { headers: { path: string } }) => {
    if (cmd === 'write_binary_file') { disk.set(decodeURIComponent(o!.headers.path), { text: new TextDecoder().decode(args as unknown as Uint8Array), at: ++clock }); await hold; return; }
    const path = String(args?.path);
    if (cmd === 'path_found' || cmd === 'path_exists') return disk.has(path);
    if (cmd === 'file_stamp') { const f = disk.get(path); await holdStamp; return f ? { modified: f.at, size: f.text.length } : null; }
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import * as rt from '../src/richtext';
import { newDocument, type DocText } from '../src/document/document';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { Recovery, type Copyable } from '../src/keep/recovery';
import { memoryStore, type KeepStore } from '../src/keep/store';

beforeEach(() => { disk.clear(); hold = holdStamp = null; });
afterEach(() => vi.useRealTimers());

const data = (n: number) => ({ name: 'a.cdxml', data: new Uint8Array([n]) });
const copyable = (id: number, copy: Copyable['copy'], more: Partial<Copyable> = {}): Copyable => ({ id, name: `${id}.cdxml`, mode: 'drawing', path: null, stamp: null, dirty: true, token: 1, copy, ...more });
const making = (r: Recovery) => (r as unknown as { making: Map<number, unknown> }).making.size;

describe('A recovery copy of a tab whose old copy could not be deleted', () => {
  /** A session with tab 1's saved copy still in its folder, called one being deleted, and what its store refuses (looking at it takes nothing away). */
  const stuck = async () => {
    const inner = memoryStore(), refuse = { remove: true, put: false, onPut: async () => {}, list: () => false };
    const store: KeepStore = { ...inner,
      remove: async (key) => { if (key.endsWith('/s')) return; if (refuse.remove && /tab-1/.test(key)) throw new Error('in use'); return inner.remove(key); },
      put: async (key, bytes) => { if (refuse.list() && /session/.test(key)) throw new Error('disk full'); if (/tab-1/.test(key)) await refuse.onPut(); if (refuse.put && /tab-1/.test(key)) throw new Error('disk full'); return inner.put(key, bytes); },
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
    return { recovery, refuse, offered, store };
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
  it('is not called one being deleted while it is written, so a crash then loses neither', async () => {
    const { recovery, refuse, store } = await stuck();
    refuse.remove = false;
    let listed: unknown;
    refuse.onPut = async () => { listed = JSON.parse(new TextDecoder().decode((await store.get('recovery/s/session.json'))!)).gone ?? []; };
    await recovery.copy([copyable(1, async () => data(2), { token: 2 })]);
    expect(listed).toEqual([]);
  });
  it('is still called one being deleted when the list can\'t be written after it', async () => {
    const { recovery, refuse, offered } = await stuck();
    let written = false;
    refuse.onPut = async () => { written = true; };
    refuse.list = () => written;
    await expect(recovery.copy([copyable(1, async () => data(2), { token: 2 })])).rejects.toThrow();
    refuse.list = () => false;
    await recovery.beat();
    expect(await offered()).toEqual([]);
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
      expect(making(recovery)).toBe(how === 'closed' ? 0 : 1);
      end();
      await vi.advanceTimersByTimeAsync(10);
      expect(making(recovery), how).toBe(0);
    }
  });
  it('nor once recovery copies are switched off', async () => {
    const recovery = new Recovery(memoryStore(), 's');
    vi.useFakeTimers();
    void recovery.copy([copyable(1, () => new Promise(() => {}))]).catch(() => {});
    await vi.advanceTimersByTimeAsync(40_000);
    await recovery.dropCopies();
    expect(making(recovery)).toBe(0);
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
  /** A document at /data/a.docx in `windows` windows, with AutoSave's keeper, and a save of the first that has written the file but not ended. */
  const midSave = async (windows: number, prepare: (keeper: Inner, main: Tab) => void = () => {}, to?: string, reading = false) => {
    let keeper!: Inner;
    const ws = new Workspace(new Doc(), { leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, measure: (t: string, s: number) => t.length * s * 0.5,
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async (d: DocText) => new TextEncoder().encode(rt.plainText(d.runs)) },
      saved: (...a: Parameters<Keeper['saved']>) => keeper.saved(...a), autoSaveFailed: (t: Tab, m: string) => keeper.autoSaveFailed(t, m) } as unknown as WorkspaceHooks);
    keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, autoSave: true, recoveryMinutes: 0, lockFiles: false }), setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore()) as unknown as Inner;
    const inner = ws as unknown as { handOver(t: Tab): Tab | null; drop(t: Tab, heir?: Tab): void; writeTo(t: Tab, ref: Tab['ref'], name: string, how: string): Promise<boolean> };
    const main = ws.newDocument();
    disk.set('/data/a.docx', { text: 'x', at: ++clock });
    Object.assign(main, { ref: { kind: 'path', path: '/data/a.docx' }, name: 'a.docx', stamp: { modified: clock, size: 1 } });
    for (let i = 1; i < windows; i++) ws.newWindow(main);
    main.document!.ed.type('Yield');
    ws.noteChange(main);
    prepare(keeper, main);
    let go = () => {};
    const wait = new Promise<void>((r) => { go = r; });
    if (!reading) hold = wait;
    const save = to ? inner.writeTo(main, { kind: 'path', path: to }, 'b.docx', 'saved') : ws.save(main);
    await vi.waitFor(() => expect(disk.get(to ?? '/data/a.docx')?.text).toBe('Yield'));
    if (reading) { holdStamp = wait; await vi.waitFor(() => expect(main.savedHow).toBe('saved')); }
    const close = (t: Tab) => { const heir = inner.handOver(t)!; keeper.dropped(t, heir); inner.drop(t, heir); return heir; };
    return { ws, keeper, main, close, end: async () => { go(); expect(await save).toBe(true); } };
  };
  type Inner = Pick<Keeper, 'saved' | 'autoSaveFailed' | 'dropped' | 'isPaused'> & { checkDisk(t: Tab): Promise<void>; told: Map<number, unknown>; paused: Set<number> };
  it('has the file as that save left it, and doesn\'t take the save for a change by another program', async () => {
    const { ws, keeper, main, close, end } = await midSave(3);
    const heir = close(main), third = ws.tabs.find((t) => t.windowOf === heir)!;
    await keeper.checkDisk(heir);
    expect([keeper.told.size, keeper.isPaused(heir)]).toEqual([0, false]);
    await end();
    expect(heir.stamp?.modified).toBe(disk.get('/data/a.docx')!.at);
    await keeper.checkDisk(heir);
    ws.noteChange(heir);
    expect([keeper.told.size, heir.dirty, third.dirty]).toEqual([0, false, false]);
    // (and a change by another program after that is still noticed)
    disk.set('/data/a.docx', { text: 'theirs', at: ++clock });
    heir.document!.ed.type('!');
    ws.noteChange(heir);
    await keeper.checkDisk(heir);
    expect(keeper.isPaused(heir)).toBe(true);
  });
  it('keeps what is typed while the file\'s time is read as unsaved, closed or not', async () => {
    for (const closed of [true, false]) {
      const { ws, main, close, end } = await midSave(2, undefined, undefined, true);
      const other = closed ? close(main) : ws.tabs.find((t) => t.windowOf === main)!;
      other.document!.ed.type(' later');
      ws.noteChange(other);
      await end();
      expect([other.dirty, ws.anyDirty], String(closed)).toEqual([true, true]);
      expect(main.savedEdits).not.toBe(other.document!.edits);
      holdStamp = null;
    }
  });
  it('has it when two windows are closed during the one save', async () => {
    const { keeper, main, close, end } = await midSave(3);
    const last = close(close(main));
    await end();
    await keeper.checkDisk(last);
    expect([last.stamp?.modified, last.dirty, keeper.told.size]).toEqual([disk.get('/data/a.docx')!.at, false, 0]);
  });
  it('goes on with AutoSave once that save by hand is over, when it was held off until one', async () => {
    const { keeper, main, close, end } = await midSave(2, (k, t) => { k.paused.add(t.id); });
    const heir = close(main);
    expect(keeper.isPaused(heir)).toBe(true);
    await end();
    expect(keeper.isPaused(heir)).toBe(false);
  });
  it('has the new file when that save was a Save As', async () => {
    for (const reading of [false, true]) {
      const { keeper, main, close, end } = await midSave(2, undefined, '/data/b.docx', reading);
      const heir = close(main);
      await end();
      expect([heir.ref, heir.name, heir.dirty]).toEqual([{ kind: 'path', path: '/data/b.docx' }, 'b.docx', false]);
      await keeper.checkDisk(heir);
      expect([heir.stamp?.modified, keeper.isPaused(heir)]).toEqual([disk.get('/data/b.docx')!.at, false]);
      disk.clear();
      holdStamp = null;
    }
  });
});
