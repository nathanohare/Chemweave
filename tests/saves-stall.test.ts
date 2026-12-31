// @vitest-environment jsdom
//
// Saving with a drive that stops answering at any one thing asked of it: each call a save makes is held in turn, and
// something else is done meanwhile. What must hold each time is listed in `check`.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, { data: string | Uint8Array; modified: number }>();
let clock = 1000;
/** The calls to the drive so far; the one at `stall` waits until `go`. */
let calls: string[] = [], stall = -1, go: ((how: 'ends' | 'fails') => void) | null = null, most = 0;
const writes = new Map<string, number>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown, opts?: { headers?: Record<string, string> }) => {
    const a = args as Record<string, string>, path = opts?.headers?.path ? decodeURIComponent(opts.headers.path) : String(a?.path);
    const writing = cmd.startsWith('write_');
    if (writing) { writes.set(path, (writes.get(path) ?? 0) + 1); most = Math.max(most, writes.get(path)!); }
    try {
      calls.push(`${cmd} ${path}`);
      if (calls.length - 1 === stall) await new Promise<void>((ok, no) => { go = (how) => { go = null; if (how === 'ends') ok(); else no(new Error('gone')); }; });
      const f = disk.get(path);
      if (cmd === 'write_text_file') { disk.set(path, { data: a.contents, modified: ++clock }); return; }
      if (cmd === 'write_binary_file') { disk.set(path, { data: args as Uint8Array, modified: ++clock }); return; }
      if (cmd === 'path_found' || cmd === 'path_exists') return !!f;
      if (cmd === 'file_stamp') return f ? { modified: f.modified, size: f.data.length } : null;
      if (cmd === 'read_binary_file') { if (!f) throw new Error('not found'); return (typeof f.data === 'string' ? new TextEncoder().encode(f.data) : f.data).slice().buffer; }
      if (cmd === 'file_real_path') return path;
      throw new Error(`unexpected ${cmd}`);
    } finally { if (writing) writes.set(path, writes.get(path)! - 1); }
  },
}));
const said: string[] = [];
vi.mock('@tauri-apps/plugin-dialog', () => ({ message: async (m: string) => { said.push(m); return "Don't Save"; }, ask: async () => false }));

import { writeCdxml } from '../src/io/cdxml-write';
import type { FileRef } from '../src/io/files';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { memoryStore } from '../src/keep/store';
import { Doc } from '../src/model';
import { workspaceText } from '../src/io/workspace-file';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';

const measure = (t: string, s: number) => t.length * s * 0.5;
const drawing = (n: number): string => { const d = new Doc(); d.bulk(() => { for (let i = 0; i < n; i++) d.addAtom(i * 14, 0, 6); }); return writeCdxml(d, { name: 'x.cdxml', textMeasure: measure }); };
beforeEach(() => {
  vi.useFakeTimers();
  // (the real one ends outside the pretend time: its file would then be looked at in the next run, whose calls are counted)
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (_, x) => new Uint8Array(x as Uint8Array<ArrayBuffer>).buffer);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); document.body.innerHTML = ''; });

/** A drawing open from a share, with a change not saved, its workspace and a real keeper. */
async function setUp() {
  disk.clear(); writes.clear(); calls = []; stall = -1; go = null; most = 0; said.length = 0;
  const host = new Doc(), flashes: string[] = [];
  let keeper!: Keeper;
  const ws = new Workspace(host, {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m: string) => { flashes.push(m); }, measure,
    beforeWrite: (t: Tab, r: FileRef, n: string, h: 'saved' | 'autosaved') => keeper.beforeWrite(t, r, n, h), written: (t: Tab, r?: FileRef) => keeper.written(t, r),
    saved: (t: Tab, d: Uint8Array, h: 'saved' | 'autosaved', was: FileRef) => keeper.saved(t, d, h, was), autoSaveFailed: (t: Tab, m: string) => keeper.autoSaveFailed(t, m), autoSaves: (t: Tab) => keeper.autoSaveWanted(t),
  } as unknown as WorkspaceHooks);
  keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, autoSave: true, recoveryMinutes: 0 }), setPrefs: () => {}, flash: () => {}, refresh: () => {} } as never, memoryStore());
  disk.set('/share/a.cdxml', { data: drawing(1), modified: 5 });
  await ws.openBytes(new TextEncoder().encode(drawing(1)), 'a.cdxml', { kind: 'path', path: '/share/a.cdxml' }, 'a.cdxml', { modified: 5, size: drawing(1).length });
  const change = (x: number) => { host.edit('draw', () => { host.addAtom(x, 0); }); ws.noteChange(); };
  change(40);
  const to = (path: string) => (ws as unknown as { writeTo(t: Tab, r: FileRef, n: string): Promise<boolean> }).writeTo(tab, { kind: 'path', path }, path.split('/').pop()!);
  const tab = ws.active;
  calls = [];
  return { ws, tab, change, to, keeper, flashes };
}
type World = Awaited<ReturnType<typeof setUp>>;
const ways: Record<string, (w: World) => Promise<unknown>> = {
  Save: (w) => w.ws.save(w.tab),
  AutoSave: (w) => w.ws.save(w.tab, 'autosaved'),
  'Save As': (w) => w.to('/share/new.cdxml'),
  'Save Workspace': (w) => w.ws.saveWorkspace('/share/all.chemwork', { copyIn: false, saveChanges: true }),
  'Save Workspace with copies': (w) => w.ws.saveWorkspace('/other/all.chemwork', { copyIn: true, saveChanges: true }),
};
/** Longer than anything may take: a save asks its drive for a handful of things, each with a limit. */
const LONG = 20 * 60_000;
const state = (t: Tab) => JSON.stringify([t.ref, t.name, t.dirty, t.stamp, t.savedAt]);
const meanwhile: Record<string, (w: World) => Promise<() => void>> = {
  nothing: async (w) => () => { expect(w.ws.saving(w.tab)).toBe(false); },
  'a Save As to another drive': async (w) => {
    let got: unknown = 'waiting';
    void w.to('/home/b.cdxml').then((v) => { got = v; });
    await vi.advanceTimersByTimeAsync(LONG);
    expect(got).toBe(true);
    const was = state(w.tab);
    return () => { expect(state(w.tab)).toBe(was); expect(w.tab.ref).toEqual({ kind: 'path', path: '/home/b.cdxml' }); };
  },
  'closing the tab with Don’t Save': async (w) => {
    let got: unknown = 'waiting';
    void w.ws.close(w.tab).then((v) => { got = v; });
    await vi.advanceTimersByTimeAsync(LONG);
    expect(got).toBe(true);
    // (what it was still writing is said to be saved, or not; no lock is taken for a tab that is closed)
    calls = [];
    return () => { expect(calls.filter((c) => c.startsWith('write_') && c.includes('.~')).join('; ')).toBe(''); };
  },
  'another Save and AutoSave': async (w) => {
    w.change(60);
    let got = 0;
    for (const how of ['saved', 'autosaved'] as const) void w.ws.save(w.tab, how).then(() => { got++; });
    await vi.advanceTimersByTimeAsync(LONG);
    expect(got).toBe(2);
    return () => { expect(w.ws.saving(w.tab)).toBe(false); };
  },
};

describe('a drive that stops answering at any one thing', () => {
  for (const [way, run] of Object.entries(ways)) for (const [what, act] of Object.entries(meanwhile)) for (const end of ['ends', 'fails'] as const) {
    it(`${way}, then ${what}, then it ${end}`, async () => {
      let w = await setUp();
      void run(w);
      await vi.advanceTimersByTimeAsync(LONG);
      const all = calls.length;
      expect(all).toBeGreaterThan(1);
      for (let k = 0; k < all; k++) {
        w = await setUp();
        stall = k;
        let done = false;
        void run(w).then(() => { done = true; }, () => { done = true; });
        await vi.advanceTimersByTimeAsync(LONG);
        const at = `held at ${calls[k]}`;
        // (nothing waits for ever, and no file is written twice at once)
        expect(done, at).toBe(true);
        const check = await act(w);
        go?.(end);
        await vi.advanceTimersByTimeAsync(LONG);
        try { check(); } catch (e) { throw new Error(`${at}: ${(e as Error).message}`); }
        expect([most <= 1, w.ws.saving(w.tab)], at).toEqual([true, false]);
      }
    });
  }
});

/** Holds the `cmd` on `path` that comes next. */
async function holdNext(w: World, cmd: string, run: () => Promise<unknown>): Promise<() => unknown> {
  let got: unknown = 'waiting';
  calls = [];
  stall = -1;
  const real = calls.push.bind(calls);
  calls.push = (...c: string[]) => { const n = real(...c); if (stall < 0 && c[0].startsWith(cmd)) stall = n - 1; return n; };
  void run().then((v) => { got = v; }, (e) => { got = e; });
  await vi.advanceTimersByTimeAsync(1000);
  expect(stall).toBeGreaterThanOrEqual(0);
  return () => got;
}

describe('what a tab is told of a save that a slow drive held', () => {
  it('is not saving any more once it was saved elsewhere, so its new file is looked after', async () => {
    const w = await setUp();
    await holdNext(w, 'write_', () => w.ws.save(w.tab));
    await vi.advanceTimersByTimeAsync(31_000);
    expect(w.ws.saving(w.tab)).toBe(true);
    const saved = w.to('/home/b.cdxml');
    await vi.advanceTimersByTimeAsync(1000);
    expect([await saved, w.ws.saving(w.tab)]).toEqual([true, false]);
  });
  it('is written, and said, when its tab was closed while it waited for its turn', async () => {
    const w = await setUp();
    await holdNext(w, 'write_', () => w.ws.save(w.tab));
    const copy = w.to('/home/copy.cdxml');
    w.tab.dirty = false;
    const closed = w.ws.close(w.tab);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await closed).toBe(true);
    go!('ends');
    await vi.advanceTimersByTimeAsync(1000);
    expect([await copy, disk.has('/home/copy.cdxml'), w.flashes.includes('Saved copy.cdxml')]).toEqual([true, true, true]);
  });
  it('is not written when its tab was closed with Don’t Save while it waited for the file it already had', async () => {
    const w = await setUp();
    await holdNext(w, 'write_', () => w.ws.save(w.tab));
    w.change(60);
    const second = w.ws.save(w.tab);
    void w.ws.close(w.tab);
    await vi.advanceTimersByTimeAsync(11_000);
    calls = [];
    go!('ends');
    await vi.advanceTimersByTimeAsync(1000);
    expect([await second, calls.filter((c) => c.startsWith('write_') && !c.includes('.~'))]).toEqual([false, []]);
  });
  it('is said to have failed when its tab was closed', async () => {
    const w = await setUp();
    await holdNext(w, 'write_', () => w.to('/home/copy.cdxml'));
    w.tab.dirty = false;
    void w.ws.close(w.tab);
    await vi.advanceTimersByTimeAsync(11_000);
    go!('fails');
    await vi.advanceTimersByTimeAsync(1000);
    expect(said).toEqual(['Could not save copy.cdxml: gone']);
  });
  for (const cmd of ['read_binary_file /home/b.cdxml', 'write_text_file /home/b.cdxml']) it(`goes on to the other file chosen when Work on a Copy is clicked meanwhile (at ${cmd})`, async () => {
    const w = await setUp();
    disk.set('/home/b.cdxml', { data: drawing(3), modified: 7 });
    const got = await holdNext(w, cmd, () => w.to('/home/b.cdxml'));
    (w.keeper as unknown as { workOnCopy(t: Tab): void }).workOnCopy(w.tab);
    go!('ends');
    await vi.advanceTimersByTimeAsync(1000);
    expect([got(), w.tab.ref, w.tab.dirty]).toEqual([true, { kind: 'path', path: '/home/b.cdxml' }, false]);
  });
  it('leaves the copy a copy when Work on a Copy is clicked while its own file is written', async () => {
    const w = await setUp(), got = await holdNext(w, 'write_', () => w.ws.save(w.tab));
    (w.keeper as unknown as { workOnCopy(t: Tab): void }).workOnCopy(w.tab);
    go!('ends');
    await vi.advanceTimersByTimeAsync(1000);
    expect([got(), w.tab.ref.kind, w.tab.dirty]).toEqual([false, 'none', true]);
    expect(w.flashes.join()).toContain('when the copy was made');
  });
  it('is not called a copy when another save gave the tab its file while its own was looked at', async () => {
    const w = await setUp();
    await holdNext(w, 'write_', () => w.ws.save(w.tab));
    await vi.advanceTimersByTimeAsync(31_000);
    const ends = go!;
    stall = calls.length;
    ends('ends');
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls[stall]).toContain('file_stamp');
    void w.to('/home/b.cdxml');
    await vi.advanceTimersByTimeAsync(40_000);
    expect([w.tab.name, w.tab.dirty, w.flashes.join().includes('copy was made')]).toEqual(['b.cdxml', false, false]);
  });
  it('AutoSave switched off while it waits for the drive writes nothing', async () => {
    const w = await setUp(), was = disk.get('/share/a.cdxml')!.data, got = await holdNext(w, 'file_stamp', () => w.ws.save(w.tab, 'autosaved'));
    w.tab.autoSave = false;
    go!('ends');
    await vi.advanceTimersByTimeAsync(1000);
    expect([got(), disk.get('/share/a.cdxml')!.data === was, w.tab.dirty]).toEqual([false, true, true]);
  });
  it('closed with Don’t Save while its save by hand still looks at the drive, leaves the file as it was', async () => {
    const w = await setUp(), was = disk.get('/share/a.cdxml')!.data, got = await holdNext(w, 'file_stamp', () => w.ws.save(w.tab));
    const closed = w.ws.close(w.tab);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await closed).toBe(true);
    go!('ends');
    await vi.advanceTimersByTimeAsync(1000);
    expect([got(), disk.get('/share/a.cdxml')!.data === was]).toEqual([false, true]);
  });
  it('saved by hand after Don’t Save was chosen for it as the window closes, is saved', async () => {
    const w = await setUp(), was = disk.get('/share/a.cdxml')!.data;
    (w.ws as unknown as { discardedTabs: Set<Tab> }).discardedTabs.add(w.tab);
    expect([await w.ws.save(w.tab), disk.get('/share/a.cdxml')!.data === was]).toEqual([true, false]);
  });
  for (const isOther of [false, true]) it(`knows its file ${isOther ? 'only when it holds what was saved' : 'once a drive that was slow after the save answers'}`, async () => {
    const w = await setUp();
    await holdNext(w, 'write_', () => w.ws.save(w.tab));
    stall = calls.length;
    go!('ends');
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls[stall]).toBe('file_stamp /share/a.cdxml');
    if (isOther) disk.set('/share/a.cdxml', { data: drawing(9), modified: ++clock });
    await vi.advanceTimersByTimeAsync(31_000);
    const { modified, data } = disk.get('/share/a.cdxml')!;
    expect([w.tab.dirty, w.tab.stampUnknown, w.tab.stamp]).toEqual([false, isOther, isOther ? null : { modified, size: data.length }]);
  });
});

describe('Save Workspace to a drive that stops answering', () => {
  it('leaves the workspace opened meanwhile the one saved to, and says where else the list can go', async () => {
    let w = await setUp();
    void ways['Save Workspace'](w);
    await vi.advanceTimersByTimeAsync(LONG);
    // (the last write is the workspace's own)
    const at = calls.length - 1 - [...calls].reverse().findIndex((c) => c.startsWith('write_') && c.includes('all.chemwork'));
    w = await setUp();
    stall = at;
    const got = w.ws.saveWorkspace('/share/all.chemwork', { copyIn: false, saveChanges: true });
    await vi.advanceTimersByTimeAsync(LONG);
    expect([await got, w.flashes.join().includes('Save Workspace As')]).toEqual([false, true]);
    const ends = go;
    await w.ws.openWorkspace(workspaceText({ tabs: [{ file: '/share/a.cdxml' }], active: 0 }), '/home/other.chemwork');
    ends?.('ends');
    await vi.advanceTimersByTimeAsync(LONG);
    expect([w.ws.workspacePath, disk.has('/share/all.chemwork')]).toEqual(['/home/other.chemwork', true]);
  });
  for (const isLate of [false, true]) it(`saves to the place chosen last when the one before it is slow${isLate ? ', and lands while that is written' : ''}`, async () => {
    const w = await setUp(), as = (path: string) => { stall = calls.length; return w.ws.saveWorkspace(path, { copyIn: false, saveChanges: false }); };
    const first = as('/share/one.chemwork');
    await vi.advanceTimersByTimeAsync(10);
    const ends = go!;
    if (isLate) await vi.advanceTimersByTimeAsync(31_000);
    const second = as('/home/two.chemwork');
    if (!isLate) stall = -1;
    await vi.advanceTimersByTimeAsync(10);
    const last = go!;
    ends('ends');
    await vi.advanceTimersByTimeAsync(10);
    last('ends');
    await vi.advanceTimersByTimeAsync(1000);
    expect([await first, await second, w.ws.workspacePath]).toEqual([!isLate, true, '/home/two.chemwork']);
  });
});
