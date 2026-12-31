// @vitest-environment jsdom
//
// Stability review of 2026-12-29, second batch: a drive or share that stops answering while a file is
// saved, a tab or the window closes, the tabs are reopened after an update, or recovery copies are
// written; recovery copies while a structure is drawn in a drawing's place; and drawings handed over
// by Word again after the window was reloaded.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const disk = new Map<string, { data: string | Uint8Array; modified: number }>();
let clock = 1000;
/** What each file command does first (one that never ends, say). */
let first: (cmd: string, path: string) => Promise<void> | void = () => {};
const never = () => new Promise<void>(() => {});
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown, opts?: { headers?: Record<string, string> }) => {
    const a = args as Record<string, string>;
    const path = opts?.headers?.path ? decodeURIComponent(opts.headers.path) : String(a?.path);
    await first(cmd, path);
    const f = disk.get(path);
    if (cmd === 'write_text_file') { disk.set(path, { data: a.contents, modified: ++clock }); return; }
    if (cmd === 'write_binary_file') { disk.set(path, { data: args as Uint8Array, modified: ++clock }); return; }
    if (cmd === 'path_found' || cmd === 'path_exists') return !!f;
    if (cmd === 'file_stamp') return f ? { modified: f.modified, size: f.data.length } : null;
    if (cmd === 'read_binary_file') { if (!f) throw new Error('not found'); return (typeof f.data === 'string' ? new TextEncoder().encode(f.data) : f.data).slice().buffer; }
    throw new Error(`unexpected ${cmd}`);
  },
}));
const said: string[] = [];
/** The answer to the next questions. */
let answer = "Don't Save";
vi.mock('@tauri-apps/plugin-dialog', () => ({ message: async (m: string) => { said.push(m); return answer; }, ask: async () => false }));

import { pageCrashed, type UnexpectedClose } from '../src/diagnostics';
import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { Recovery, type Copyable } from '../src/keep/recovery';
import { reopenAfterRestart, type RestartHooks } from '../src/keep/restart';
import { memoryStore } from '../src/keep/store';
import { Doc } from '../src/model';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';

const measure = (t: string, s: number) => t.length * s * 0.5;
const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);
beforeEach(() => { disk.clear(); said.length = 0; first = () => {}; answer = "Don't Save"; });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

function workspace(extra: Partial<WorkspaceHooks> = {}) {
  const host = new Doc(), flashes: string[] = [];
  const ws = new Workspace(host, {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m: string) => { flashes.push(m); }, measure,
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array(1) },
    ...extra,
  } as unknown as WorkspaceHooks);
  return { ws, host, flashes };
}
function drawing(atoms: number): string {
  const d = new Doc();
  d.bulk(() => { for (let i = 0; i < atoms; i++) d.addAtom(i * 14, 0, 6); });
  return writeCdxml(d, { name: 'x.cdxml', textMeasure: measure });
}
/** A drawing open from /share/a.cdxml, with an unsaved change. */
async function onShare(extra: Partial<WorkspaceHooks> = {}) {
  const w = workspace(extra);
  disk.set('/share/a.cdxml', { data: drawing(1), modified: 5 });
  await w.ws.openBytes(bytes(drawing(1)), 'a.cdxml', { kind: 'path', path: '/share/a.cdxml' }, 'a.cdxml', { modified: 5, size: drawing(1).length });
  w.host.edit('draw', () => { w.host.addAtom(40, 0); });
  w.ws.noteChange();
  return { ...w, tab: w.ws.active };
}
/** What `p` gave once `ms` have passed, or 'waiting'. */
async function after<T>(p: Promise<T>, ms: number): Promise<T | 'waiting'> {
  let got: T | 'waiting' = 'waiting';
  void p.then((v) => { got = v; }, (e) => { got = String(e) as never; });
  await vi.advanceTimersByTimeAsync(ms);
  return got;
}
const stalled = (cmd: string) => cmd.startsWith('write_');

describe('saving to a drive that stops answering', () => {
  it('says so, and the save that ends after all marks the tab saved', async () => {
    const { ws, tab, flashes } = await onShare();
    vi.useFakeTimers();
    let goOn = () => {};
    first = (cmd) => (stalled(cmd) ? new Promise<void>((r) => { goOn = r; }) : undefined);
    expect(await after(ws.save(tab), 60_000)).toBe(false);
    expect(flashes.at(-1)).toMatch(/a\.cdxml is still being saved\. If the drive it is on has stopped answering, File ▸ Save As/);
    expect(tab.dirty).toBe(true);
    goOn();
    await vi.advanceTimersByTimeAsync(10);
    expect(tab.dirty).toBe(false);
    // (and the next save goes as any does)
    first = () => {};
    expect(await after(ws.save(tab), 10)).toBe(true);
  });
  it('a second save of the file isn’t written beside the first, and says why', async () => {
    const { ws, tab, flashes } = await onShare();
    vi.useFakeTimers();
    let writes = 0;
    first = (cmd) => { if (stalled(cmd)) { writes++; return never(); } };
    void ws.save(tab);
    // (asked for while the first is still waited for, and once it is known to be slow)
    const second = ws.save(tab);
    expect(await after(second, 60_000)).toBe(false);
    const before = flashes.length;
    expect(await after(ws.save(tab), 10)).toBe(false);
    expect(flashes.length).toBe(before + 1);
    // AutoSave says nothing more
    expect(await after(ws.save(tab, 'autosaved'), 10)).toBe(false);
    expect(flashes.length).toBe(before + 1);
    expect(writes).toBe(1);
  });
  it('Save As to another drive keeps the work', async () => {
    const { ws, tab } = await onShare();
    vi.useFakeTimers();
    let goOn = () => {};
    first = (cmd, path) => (stalled(cmd) && path.startsWith('/share') ? new Promise<void>((r) => { goOn = r; }) : undefined);
    void ws.save(tab);
    await vi.advanceTimersByTimeAsync(60_000);
    const to = (ws as unknown as { writeTo(t: Tab, ref: unknown, name: string): Promise<boolean> }).writeTo(tab, { kind: 'path', path: '/here/b.cdxml' }, 'b.cdxml');
    expect(await after(to, 1000)).toBe(true);
    expect(tab).toMatchObject({ name: 'b.cdxml', dirty: false });
    // (the first ends at last: the tab stays with its new file)
    goOn();
    await vi.advanceTimersByTimeAsync(10);
    expect(tab.ref).toEqual({ kind: 'path', path: '/here/b.cdxml' });
  });
  it('Save on closing the tab keeps it open, instead of waiting for ever', async () => {
    const { ws, tab } = await onShare();
    vi.useFakeTimers();
    first = (cmd) => (stalled(cmd) ? never() : undefined);
    answer = 'Save';
    expect(await after(ws.close(tab), 100_000)).toBe(false);
    expect(ws.tabs).toContain(tab);
    // (Don’t Save closes it)
    answer = "Don't Save";
    expect(await after(ws.close(tab), 100_000)).toBe(true);
  });
  it('one that can’t be asked whether the file changed fails the save, and says why', async () => {
    const made = await onShare({ beforeWrite: (...a) => keeper.beforeWrite(...a) });
    const keeper: Keeper = new Keeper({ ws: made.ws, prefs: () => DEFAULT_KEEP, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    made.tab.stamp = { modified: 5, size: drawing(1).length };
    vi.useFakeTimers();
    first = (cmd) => (cmd === 'file_stamp' ? never() : undefined);
    expect(await after(made.ws.save(made.tab), 60_000)).toBe(false);
    expect(said.at(-1)).toMatch(/Could not save a\.cdxml: the drive it is on isn’t answering/);
    // (the drive is back: saved)
    first = () => {};
    expect(await after(made.ws.save(made.tab), 1000)).toBe(true);
  });
  it('three saves in a row are never written side by side', async () => {
    const { ws, tab, host } = await onShare();
    vi.useFakeTimers();
    let begun = 0, goOn = () => {};
    first = (cmd) => { if (stalled(cmd)) { begun++; return new Promise<void>((r) => { goOn = r; }); } };
    void ws.save(tab);
    for (let i = 0; i < 2; i++) { host.edit('draw', () => { host.addAtom(60 + 20 * i, 0); }); ws.noteChange(); void ws.save(tab); }
    await vi.advanceTimersByTimeAsync(1000);
    goOn(); // (the first ends; the second never does)
    await vi.advanceTimersByTimeAsync(120_000);
    expect(begun).toBe(2);
  });
  it('one written before its drive stopped answering is saved', async () => {
    const { ws, tab } = await onShare();
    vi.useFakeTimers();
    let wrote = false;
    first = (cmd) => { if (cmd.startsWith('write_')) wrote = true; else if (wrote && cmd === 'file_stamp') return never(); };
    expect(await after(ws.save(tab), 60_000)).toBe(true);
    expect(tab).toMatchObject({ dirty: false, stampUnknown: true });
  });
  it('a Save As that ends after another one leaves the tab with the file it was last saved as', async () => {
    const { ws, tab, host } = await onShare();
    vi.useFakeTimers();
    let goOn = () => {};
    first = (cmd, path) => (stalled(cmd) && path.startsWith('/share') ? new Promise<void>((r) => { goOn = r; }) : undefined);
    const saveAs = (path: string) => (ws as unknown as { writeTo(t: Tab, ref: unknown, name: string): Promise<boolean> }).writeTo(tab, { kind: 'path', path }, path.split('/').pop()!);
    host.edit('draw', () => { host.addAtom(60, 0); });
    ws.noteChange();
    const late = saveAs('/share/new.cdxml');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await after(saveAs('/here/b.cdxml'), 1000)).toBe(true);
    goOn();
    expect(await after(late, 1000)).toBe(false);
    expect(tab).toMatchObject({ name: 'b.cdxml', ref: { path: '/here/b.cdxml' }, dirty: false });
  });
  it('after Save As elsewhere, the new file is still looked at for changes by others', async () => {
    const made = await onShare({ beforeWrite: (...a) => keeper.beforeWrite(...a), written: (...a) => keeper.written(...a) });
    const { ws, tab, host, flashes } = made;
    const keeper: Keeper = new Keeper({ ws, prefs: () => DEFAULT_KEEP, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    vi.useFakeTimers();
    let goOn = () => {};
    first = (cmd, path) => (stalled(cmd) && path.startsWith('/share') ? new Promise<void>((r) => { goOn = r; }) : undefined);
    void ws.save(tab);
    await vi.advanceTimersByTimeAsync(60_000);
    const to = (ws as unknown as { writeTo(t: Tab, ref: unknown, name: string): Promise<boolean> }).writeTo(tab, { kind: 'path', path: '/here/b.cdxml' }, 'b.cdxml');
    expect(await after(to, 1000)).toBe(true);
    disk.set('/here/b.cdxml', { data: 'someone else’s', modified: ++clock });
    host.edit('draw', () => { host.addAtom(80, 0); });
    ws.noteChange();
    await after(ws.save(tab), 1000);
    expect(document.body.textContent).toContain('File Changed on Disk');
    expect(disk.get('/here/b.cdxml')!.data).toBe('someone else’s');
    // (nor is the new file said to be unsaved once the first write ends)
    goOn();
    await vi.advanceTimersByTimeAsync(10);
    expect(flashes.filter((f) => f.includes('is still to be saved'))).toEqual([]);
  });
  it('an SI project’s save as its tab closes keeps the tab open', async () => {
    let stuck = false;
    const save = () => new Promise<boolean>((r) => { setTimeout(() => r(true), 90_000); });
    const { ws, flashes } = workspace({ si: { dirty: () => true, stuck: () => stuck, save, saveAs: save, open: async () => {}, flush: async () => {}, discarded: () => {} } });
    const t = { ...ws.active, id: 77, mode: 'si', name: 'Example SI', dirty: true } as unknown as Tab;
    ws.tabs.push(t);
    vi.useFakeTimers();
    answer = 'Save';
    vi.spyOn(ws, 'activate').mockImplementation(() => {});
    // (the time a person takes in the Save As window doesn't count)
    const closing = ws.close(t);
    expect(await after(closing, 80_000)).toBe('waiting');
    stuck = true;
    expect(await after(closing, 2000)).toBe(false);
    expect(ws.tabs).toContain(t);
    expect(flashes.at(-1)).toMatch(/Example SI is still being saved\./);
  });
  it('everything an SI project’s save asks of a drive is timed', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    const body = (name: string) => { const at = main.indexOf(`function ${name}(`); return main.slice(at, main.indexOf('\n}\n', at)); };
    for (const name of ['siPackWay', 'siSharedWay', 'siSharedAsWay', 'saveSiWithoutHistory', 'bringSiShared']) {
      const b = body(name), at = b.indexOf('write: '), end = b.indexOf('apply: ');
      expect(at, name).toBeGreaterThan(0);
      expect(b, name).not.toContain('await siMode?.saved(p)');
      // (each call to the drive in it is the write itself, which keep/saves.ts times, or timed by its own)
      for (const call of ['live.look(', 'live.save(', 'live.sync(', 'saveSharedTo(live', '.pack(st.working', "stampOf({ kind: 'path'", 'fileMissing(', 'siStampOf(']) {
        for (let i = b.indexOf(call); i >= 0; i = b.indexOf(call, i + 1)) if (!(i > at && i < end) && !(name === 'siSharedWay' && /live\.s/.test(call))) expect(b.slice(b.lastIndexOf('\n', i), i), `${name}: ${call}`).toMatch(/drive\(|inTime\(/);
      }
    }
  });
  it('an SI project whose typing couldn’t be written isn’t closed unasked', async () => {
    const { ws } = workspace({ si: { dirty: () => false, save: async () => true, saveAs: async () => true, open: async () => {}, flush: async () => true, discarded: () => {} } });
    const t = { ...ws.active, id: 77, mode: 'si', name: 'Example SI', dirty: false } as unknown as Tab;
    ws.tabs.push(t);
    vi.spyOn(ws, 'activate').mockImplementation(() => {});
    answer = 'Cancel';
    expect(await ws.close(t)).toBe(false);
    expect(ws.tabs).toContain(t);
  });
});

// (new with this change: loaded in the tests, so that the others here can run without it)
const siClosing = async () => { const at = '../src/si/closing'; return await import(/* @vite-ignore */ at) as typeof import('../src/si/closing'); };
describe('closing with an SI project whose folder doesn’t answer', () => {
  it('asks once it has waited a while, and names only that project', async () => {
    const mod = await siClosing().catch(() => null);
    expect(mod).not.toBeNull();
    vi.useFakeTimers();
    const late = await after(mod!.stillSaving([{ name: 'A', done: never() }, { name: 'B', done: Promise.resolve() }, { name: 'C', done: Promise.reject(new Error('full')) }]), 30_000);
    expect(late).toEqual(['A']);
    const asked: string[] = [];
    const choose = (n: number) => async (_t: string, m: string) => { asked.push(m); return n; };
    expect(await mod!.siMayClose([], choose(0))).toBe(true);
    expect(asked).toEqual([]);
    expect([await mod!.siMayClose(['A'], choose(0)), await mod!.siMayClose(['A'], choose(1))]).toEqual([false, true]);
    expect(asked[0]).toMatch(/^A is still being saved, and the place it is kept in does not answer/);
  });
});

/** A function out of main.ts, run with stand-ins for what it uses. */
const main = readFileSync('src/main.ts', 'utf8');
function fromMain<T>(names: string[], last: string, deps: Record<string, unknown>): T {
  const body = names.map((n) => { const i = main.indexOf(n); if (i < 0) return ''; return main.slice(i, main.indexOf('\n}\n', i) + 2); }).join('\n');
  const js = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}\nreturn ${last};`)(...Object.values(deps)) as T;
}

describe('installing an update', () => {
  it('waits for nothing without a limit while the window takes no input', () => {
    const i = main.indexOf('  closing: async () => {\n    restartMade = null;'), body = main.slice(i, main.indexOf('  keepFailed:', i));
    expect(i).toBeGreaterThan(0);
    // each wait, but for those with a limit of their own inside (LIBRARY_CLOSE_MS, closeWait, KEPT_CLOSE_MS, the time Saves.finish is given) and loading the app's own code
    const waits = [...body.matchAll(/await (?:\(await )?([\w.]+)/g)].map((m) => m[1]);
    expect(waits.filter((w) => !['siSavedAll', 'ws.finishWrites', 'finishForUpdate', 'ws.saves.finish', 'inTime', 'keptWritten', 'within', 'import', 'Promise.all'].includes(w))).toEqual([]);
    expect(waits).toContain('inTime');
    // (what is waited for together has its limit too)
    expect([...body.matchAll(/await Promise\.all\(.*$/gm)].map((m) => m[0])).toEqual([expect.stringContaining('=> ws.saves.finish(ANSWER_MS, t))')]);
  });
});

describe('the tabs reopened after an update', () => {
  it('come back without one whose share doesn’t answer, which is said', async () => {
    const store = memoryStore();
    disk.set('/here/b.cdxml', { data: drawing(2), modified: 5 });
    disk.set('/share/c.cdxml', { data: drawing(3), modified: 5 });
    await store.put('restart/tab-3.cdxml', bytes(drawing(4)));
    const tab = (name: string, path: string, more = {}) => ({ name, mode: 'drawing', path, stamp: { modified: 5, size: 1 }, ...more });
    await store.put('restart/tabs.json', bytes(JSON.stringify({ kind: 'restart', made: 1, active: 1, tabs: [tab('a.cdxml', '/share/a.cdxml'), tab('b.cdxml', '/here/b.cdxml'), tab('c.cdxml', '/share/c.cdxml', { copy: 'tab-3.cdxml' })] })));
    first = (_cmd, path) => (path.startsWith('/share') ? never() : undefined);
    const { ws } = workspace();
    const paused: string[] = [];
    vi.useFakeTimers();
    const got = await after(reopenAfterRestart(ws, store, { liveView: () => null, pause: (t: Tab) => { paused.push(t.name); } } as unknown as RestartHooks), 5 * 60_000);
    expect(got).toMatchObject({ opened: 2, missing: [], slow: ['/share/a.cdxml'], failed: [] });
    // (unsaved changes to a file on that share are back, held off its file until saved by hand)
    expect(paused).toEqual(['c.cdxml']);
  });
});

function copyable(over: Partial<Copyable>): Copyable {
  return { id: 1, name: 'A.cdxml', mode: 'drawing', path: null, stamp: null, dirty: true, token: 1, copy: async () => ({ name: 'A.cdxml', data: bytes('a') }), ...over };
}

describe('recovery copies', () => {
  it('of the other tabs are made though one is never written', async () => {
    vi.useFakeTimers();
    const store = memoryStore(), put = store.put.bind(store);
    let asked = 0;
    store.put = (k, d) => { if (k.endsWith('tab-1.cdxml')) { asked++; return never(); } return put(k, d); };
    const rec = new Recovery(store, 's');
    const tabs = [copyable({}), copyable({ id: 2, name: 'B.cdxml', copy: async () => ({ name: 'B.cdxml', data: bytes('b') }) })];
    expect(String(await after(rec.copy(tabs), 60_000))).toMatch(/does not answer/);
    expect(text((await store.get('recovery/s/tab-2.cdxml'))!)).toBe('b');
    expect([...rec.failed.keys()]).toEqual([1]);
    // (no more copies of it pile up behind the first)
    await after(rec.copy(tabs).catch(() => 0), 60_000);
    expect(asked).toBe(1);
  });
  it('one written after all, on a slow disk, is listed', async () => {
    vi.useFakeTimers();
    const store = memoryStore(), put = store.put.bind(store);
    store.put = async (k, d) => { if (k.endsWith('tab-1.cdxml')) await new Promise((r) => setTimeout(r, 40_000)); return put(k, d); };
    const rec = new Recovery(store, 's');
    await after(rec.copy([copyable({})]).catch(() => 0), 60_000);
    expect(rec.copied(1, 1)).toBe(true);
    expect(text((await store.get('recovery/s/session.json'))!)).toContain('tab-1.cdxml');
  });

  it('one written after all isn’t listed once its tab was saved', async () => {
    vi.useFakeTimers();
    const store = memoryStore(), put = store.put.bind(store);
    store.put = async (k, d) => { if (k.endsWith('tab-1.cdxml')) await new Promise((r) => setTimeout(r, 40_000)); return put(k, d); };
    const rec = new Recovery(store, 's'), t = copyable({ stamp: { modified: 1, size: 1 } });
    const round = rec.copy([t]).catch(() => 0);
    await vi.advanceTimersByTimeAsync(35_000);
    (t as { stamp: unknown }).stamp = { modified: 2, size: 1 };
    await after(round, 30_000);
    expect(rec.copied(1, 1)).toBe(false);
  });
  it('hold the drawing set aside while a structure is drawn in its place', async () => {
    const saved = new Doc();
    const { ws, host } = workspace({ drawingLent: (t) => on && t === ws0(), setAside: (t) => (on && t === ws0() ? saved : null) } as Partial<WorkspaceHooks>);
    const ws0 = () => ws.active;
    let on = false;
    host.edit('draw', () => { for (let i = 0; i < 3; i++) host.addAtom(i * 20, 0); });
    ws.noteChange();
    // (as the app does it: the structure goes in the drawing area, and the drawing into `saved`)
    host.swap(saved);
    host.edit('draw', () => { host.addAtom(0, 0); });
    on = true;
    const store = memoryStore();
    const keeper = new Keeper({ ws, prefs: () => DEFAULT_KEEP, setPrefs: () => {}, flash: () => {}, refresh: () => {}, lent: () => on }, store);
    await keeper.copyNow();
    const all: string[] = [];
    for (const s of await store.list('recovery')) for (const f of await store.list(`recovery/${s.name}`)) if (f.name.startsWith('tab-')) all.push(text((await store.get(`recovery/${s.name}/${f.name}`))!));
    expect(all.map((c) => [...c.matchAll(/<n /g)].length)).toEqual([3]);
    expect(saved.atoms.size).toBe(3);
    // (a copy for anything else is still refused: it would leave out the structure being drawn)
    expect(await ws.copyOf(ws.active).then(() => 'copied', () => 'refused')).toBe('refused');
  });

  it('the notice that one couldn’t be made goes when they are switched off', async () => {
    const { ws, host } = workspace();
    host.edit('draw', () => { host.addAtom(0, 0); });
    ws.noteChange();
    const store = memoryStore();
    let minutes = 1;
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, recoveryMinutes: minutes, lockFiles: false }), setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store);
    vi.spyOn(ws, 'copyOf').mockRejectedValue(new Error('no room'));
    await keeper.copyNow().catch(() => {});
    expect(document.body.textContent).toContain('Couldn’t make a recovery copy');
    minutes = 0;
    const k = keeper as unknown as { lastCopy: number; tick(): Promise<void> };
    k.lastCopy = 1;
    await k.tick();
    expect(document.body.textContent).not.toContain('Couldn’t make a recovery copy');
  });
});

describe('a file replaced by another tab while a structure is being drawn on its drawing', () => {
  it('is asked about no more than can be answered', async () => {
    let asked = 0;
    const { ws, host, flashes } = workspace({ drawingLent: () => true, replaced: async () => { if (++asked > 3) throw new Error('asked for ever'); return 'save'; } });
    host.edit('draw', () => { host.addAtom(0, 0); });
    ws.noteChange();
    vi.spyOn(ws, 'saveAs').mockResolvedValue(false);
    await ws.askReplaced([ws.active]);
    expect(asked).toBe(0);
    expect(flashes.at(-1)).toMatch(/is in no file now: finish the structure being drawn first/);
    expect(ws.active.dirty).toBe(true);
  });
});

describe('after the window crashed', () => {
  it('the notice says so when the whole browser part ended', () => {
    const c = (stops: string[]) => ({ stops } as unknown as UnexpectedClose);
    expect([c(['browser ended: crashed']), c(['page ended']), c(['browser ended', 'app fault: 0xC0000005']), c([])].map(pageCrashed)).toEqual([true, true, false, false]);
  });

  it('a drawing Word hands over twice opens in one tab, unsaved if Word didn’t take its last save', async () => {
    const embeddedTabs = new Map<object, number>(), opened: { dirty: boolean }[] = [], shown: object[] = [];
    const ws = { openAs: async (_b: Uint8Array, _n: string, o: { dirty: boolean }) => { opened.push(o); await Promise.resolve(); return { ...o }; }, activate: (t: object) => { shown.push(t); }, newDrawing: () => ({}) };
    const open = fromMain<(e: object) => Promise<void>>(['async function openEmbedded(', 'function embeddedClosed(', 'async function openEmbeddedNow('], 'openEmbedded', {
      ws, embeddedTabs, embeddedTab: (id: number) => [...embeddedTabs].find(([, i]) => i === id)?.[0], embeddedOpening: new Set(), embeddedGone: new Set(), renderTabs: () => {}, invoke: async () => {}, flash: () => {},
    });
    const e = { id: 3, cdxml: drawing(1), app: 'Word', doc: 'Report.docx', unsaved: true };
    await Promise.all([open(e), open(e)]);
    await open(e);
    expect(opened).toHaveLength(1);
    expect(opened[0].dirty).toBe(true);
    expect([embeddedTabs.size, shown.length]).toEqual([1, 1]);
  });
});
