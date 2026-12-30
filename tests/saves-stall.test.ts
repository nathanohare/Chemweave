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
vi.mock('@tauri-apps/plugin-dialog', () => ({ message: async () => "Don't Save", ask: async () => false }));

import { writeCdxml } from '../src/io/cdxml-write';
import type { FileRef } from '../src/io/files';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { memoryStore } from '../src/keep/store';
import { Doc } from '../src/model';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';

const measure = (t: string, s: number) => t.length * s * 0.5;
const drawing = (n: number): string => { const d = new Doc(); d.bulk(() => { for (let i = 0; i < n; i++) d.addAtom(i * 14, 0, 6); }); return writeCdxml(d, { name: 'x.cdxml', textMeasure: measure }); };
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

/** A drawing open from a share, with a change not saved, its workspace and a real keeper. */
async function setUp() {
  disk.clear(); writes.clear(); calls = []; stall = -1; go = null; most = 0;
  const host = new Doc();
  let keeper!: Keeper;
  const ws = new Workspace(host, {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, measure,
    beforeWrite: (t: Tab, r: FileRef, n: string, h: 'saved' | 'autosaved') => keeper.beforeWrite(t, r, n, h), written: (t: Tab, r?: FileRef) => keeper.written(t, r),
    saved: (t: Tab, d: Uint8Array, h: 'saved' | 'autosaved', was: FileRef) => keeper.saved(t, d, h, was), autoSaveFailed: (t: Tab, m: string) => keeper.autoSaveFailed(t, m),
  } as unknown as WorkspaceHooks);
  keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, recoveryMinutes: 0 }), setPrefs: () => {}, flash: () => {}, refresh: () => {} } as never, memoryStore());
  disk.set('/share/a.cdxml', { data: drawing(1), modified: 5 });
  await ws.openBytes(new TextEncoder().encode(drawing(1)), 'a.cdxml', { kind: 'path', path: '/share/a.cdxml' }, 'a.cdxml', { modified: 5, size: drawing(1).length });
  const change = (x: number) => { host.edit('draw', () => { host.addAtom(x, 0); }); ws.noteChange(); };
  change(40);
  const to = (path: string) => (ws as unknown as { writeTo(t: Tab, r: FileRef, n: string): Promise<boolean> }).writeTo(tab, { kind: 'path', path }, path.split('/').pop()!);
  const tab = ws.active;
  calls = [];
  return { ws, tab, change, to };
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
    const was = state(w.tab);
    return () => { expect(state(w.tab)).toBe(was); };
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
