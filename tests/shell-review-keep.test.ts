// @vitest-environment jsdom
//
// Keeping work safe (src/keep): the windows of a document worked on as a copy, recovery copies
// with copies switched off, AutoSave's switch through a crash and on chemistry files, a file
// changed on disk that can't be read or opened, lock files a sync replaced, Office's owner files
// and a browser's storage that fails or is closed. Files, tabs and stores are built in the test.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, { data: Uint8Array | null; modified: number }>();
const text = (s: string) => new TextEncoder().encode(s);
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, string>) => {
    const f = disk.get(args?.path);
    if (cmd === 'who_am_i') return { user: 'jdoe', host: 'LAB-PC' };
    if (cmd === 'read_binary_file') { if (!f?.data) throw new Error('not found'); return f.data.slice().buffer; }
    if (cmd === 'write_lock_file') { disk.set(args.path, { data: text(args.contents), modified: 1 }); return; }
    if (cmd === 'remove_lock_file') { disk.delete(args.path); return; }
    if (cmd === 'path_exists' || cmd === 'path_found') return !!f;
    if (cmd === 'file_held') return false;
    if (cmd === 'file_stamp') return f ? { modified: f.modified, size: f.data?.length ?? 9 } : null;
    throw new Error('unexpected ' + cmd);
  },
}));
let picks: (left: import('../src/keep/recovery').Session[]) => unknown = () => null;
vi.mock('../src/ui/keep-ui', async (orig) => ({ ...(await orig<typeof import('../src/ui/keep-ui')>()), choose: vi.fn(async () => 1), recoverDialog: vi.fn(async (left: never[]) => picks(left)) }));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Keeper } from '../src/keep/keeper';
import { Recovery, parseSession, type Copyable } from '../src/keep/recovery';
import { reopenAfterRestart } from '../src/keep/restart';
import { memoryStore, putText } from '../src/keep/store';
import * as storeModule from '../src/keep/store';
import { DEFAULT_KEEP, type KeepPrefs } from '../src/keep/prefs';
import { parseOfficeOwner, lockPath, lockText } from '../src/keep/shared';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';

type Inside = { tick(): Promise<void>; checkDisk(t: Tab): Promise<void>; checkLocks(t: Tab): Promise<void>; workOnCopy(t: Tab): void; openDiskCopy(t: Tab): Promise<void>; offer(l: unknown[], s: boolean): Promise<void>; lastInput: number };
const inside = (k: Keeper) => k as unknown as Inside;
const tabAt = (id: number, path: string, more: Partial<Tab> = {}): Tab => ({ id, name: path.split('/').pop()!, mode: 'drawing', ref: { kind: 'path', path }, stamp: { modified: 1, size: 3 }, dirty: false, changes: 0, ...more }) as unknown as Tab;
/** A keeper over a workspace made of these tabs, with what it said. */
function keeperOf(tabs: Tab[], prefs: Partial<KeepPrefs> = {}, ws: Partial<Record<keyof Workspace, unknown>> = {}, store = memoryStore()) {
  const said: string[] = [];
  const p = { ...DEFAULT_KEEP, versionsKeep: 0, autoSave: false, recoveryMinutes: 0, ...prefs };
  const w = { tabs, fileTabs: tabs, token: (t: Tab) => t.changes, copyOf: async (t: Tab) => ({ name: 'x.cdxml', data: text(`${t.name} ${t.changes}`) }), canAutoSave: () => false, openAs: async () => null, saveAs: async () => true, letGoOfFile: () => {}, ...ws } as unknown as Workspace;
  const keeper = new Keeper({ ws: w, prefs: () => p, setPrefs: () => {}, flash: (m: string) => { said.push(m); }, refresh: () => {} }, store);
  return { keeper, k: inside(keeper), said, store, prefs: p, ws: w };
}
const notices = () => [...document.querySelectorAll('.keep-notice')].map((n) => n.textContent ?? '');
const copies = (s: ReturnType<typeof memoryStore>) => [...s.files.keys()].filter((f) => /\/tab-\d/.test(f));
beforeEach(() => { disk.clear(); document.body.replaceChildren(); });

describe('Work on a Copy with the document open in two windows', () => {
  it('makes every window one of the copy, so the original opens afresh', () => {
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
    };
    const ws = new Workspace(new Doc(), hooks);
    ws.newDocument();
    const main = ws.active;
    main.ref = { kind: 'path', path: '/w/notes.docx' };
    main.name = 'notes.docx';
    const second = ws.newWindow()!, third = ws.newWindow()!;
    expect(second.ref).toEqual(main.ref);
    const { k } = keeperOf([], {}, { tabs: ws.tabs, fileTabs: ws.fileTabs, syncWindows: (t: Tab) => (ws as unknown as { syncWindows(t: Tab): void }).syncWindows(t) });
    k.workOnCopy(main);
    for (const w of [main, second, third]) expect({ name: w.name, ref: w.ref, dirty: w.dirty }).toEqual({ name: 'notes (copy).docx', ref: { kind: 'none' }, dirty: true });
    expect(ws.tabs.some((t) => t.ref.kind === 'path')).toBe(false);
  });
});

describe('recovery copies switched off', () => {
  const quiet = async (k: Inside) => { k.lastInput = 0; await k.tick(); };

  it('a tab reopened from a copy keeps it while unsaved, and loses it once saved or closed', async () => {
    const a = tabAt(1, '/w/a.cdxml', { dirty: true }), b = tabAt(2, '/w/b.cdxml', { dirty: true });
    const tabs = [a, b];
    const { keeper, k, store } = keeperOf(tabs, { changedOnDisk: 'ignore', lockFiles: false });
    keeper.adopt(a, 'x.cdxml', text('a'));
    keeper.adopt(b, 'x.cdxml', text('b'));
    await vi.waitFor(() => expect(copies(store)).toHaveLength(2));
    await quiet(k);
    // (all there is of their changes)
    expect(copies(store)).toHaveLength(2);
    a.dirty = false;
    await quiet(k);
    expect(copies(store)).toEqual([expect.stringMatching(/tab-2\.cdxml$/)]);
    tabs.length = 0;
    await quiet(k);
    expect([...store.files.keys()].filter((f) => f.startsWith('recovery/'))).toEqual([]);
  });

  it('switching them off keeps the copy of a tab reopened from one and not saved since, and no other', async () => {
    const a = tabAt(1, '/w/a.cdxml', { dirty: true }), b = tabAt(2, '/w/b.cdxml', { dirty: true });
    const { keeper, k, store, prefs } = keeperOf([a, b], { recoveryMinutes: 1, changedOnDisk: 'ignore', lockFiles: false });
    keeper.adopt(a, 'x.cdxml', text('a'));
    await quiet(k);
    await vi.waitFor(() => expect(copies(store)).toHaveLength(2));
    prefs.recoveryMinutes = 0;
    await quiet(k);
    await quiet(k);
    expect(copies(store)).toEqual([expect.stringMatching(/tab-1\.cdxml$/)]);
    a.dirty = false;
    await quiet(k);
    expect(copies(store)).toEqual([]);
  });

  it('the copy goes with the document when the first of its two windows is closed', async () => {
    const a = tabAt(1, '/w/notes.docx', { dirty: true, mode: 'document' }), b = tabAt(2, '/w/notes.docx', { dirty: true, mode: 'document' });
    const tabs = [a];
    const { keeper, k, store } = keeperOf(tabs, { changedOnDisk: 'ignore', lockFiles: false });
    keeper.adopt(a, 'x.docx', text('a'));
    await vi.waitFor(() => expect(copies(store)).toHaveLength(1));
    // (the other window takes over the file: workspace.ts handOver)
    tabs[0] = b;
    keeper.dropped(a, b);
    await quiet(k);
    expect(copies(store)).toHaveLength(1);
    const list = [...store.files].find(([f]) => f.endsWith('session.json'))![1];
    expect(parseSession(new TextDecoder().decode(list.data))!.tabs).toEqual([expect.objectContaining({ id: 2, name: 'notes.docx' })]);
    b.dirty = false;
    await quiet(k);
    expect(copies(store)).toEqual([]);
  });

  it('AutoSave held off for a document stays held off when the first of its two windows is closed', () => {
    const a = tabAt(1, '/w/notes.docx', { mode: 'document' }), b = tabAt(2, '/w/notes.docx', { mode: 'document' });
    const { keeper } = keeperOf([b]);
    keeper.autoSaveFailed(a, 'The disk is full.');
    keeper.dropped(a, b);
    expect([keeper.isPaused(a), keeper.isPaused(b)]).toEqual([false, true]);
  });

  it('the workspace says which window takes over a file when its first window closes', async () => {
    const dropped: (number | undefined)[][] = [];
    const ws = new Workspace(new Doc(), {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, dropped: (t: Tab, heir?: Tab) => { dropped.push([t.id, heir?.id]); },
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } }, measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' }, documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
    } as WorkspaceHooks);
    ws.newDocument();
    const main = ws.active, second = ws.newWindow()!;
    dropped.length = 0;
    await ws.close(main);
    expect(dropped).toEqual([[main.id, second.id]]);
  });

  it('switching them off deletes the copies and keeps the list of lock files for a start after a crash', async () => {
    const a = tabAt(1, '/w/a.cdxml', { dirty: true });
    const { keeper, k, store, prefs } = keeperOf([a], { recoveryMinutes: 1, changedOnDisk: 'ignore', lockFiles: true });
    disk.set('/w/a.cdxml', { data: text('one'), modified: 1 });
    keeper.opened(a);
    await vi.waitFor(() => expect(disk.has(lockPath('/w/a.cdxml'))).toBe(true));
    await quiet(k);
    expect(copies(store)).toHaveLength(1);
    prefs.recoveryMinutes = 0;
    await quiet(k);
    expect(copies(store)).toEqual([]);
    // (the app stops here: the next start finds which lock file to take away)
    const next = new Recovery(store);
    next.oneCopy = true;
    expect((await next.strayLocks()).flatMap((s) => s.paths)).toEqual([lockPath('/w/a.cdxml')]);
    // and with nothing left to say, nothing is kept
    await keeper.end();
    expect([...store.files.keys()].filter((f) => f.startsWith('recovery/'))).toEqual([]);
  });
});

describe('AutoSave', () => {
  it('stays off after a crash for the file it was switched off for, and waits for a save by hand for every other', async () => {
    const store = memoryStore();
    const old = [tabAt(1, '/w/off.cdxml', { dirty: true, autoSave: false }), tabAt(2, '/w/held.cdxml', { dirty: true }), tabAt(3, '/w/as-option.cdxml', { dirty: true })];
    const before = keeperOf(old, { autoSave: true }, { canAutoSave: () => true }, store);
    before.keeper.pause(old[1]);
    await before.keeper.copyNow();
    // the next start
    const opened: Tab[] = [];
    const after = keeperOf(opened, { autoSave: true }, { canAutoSave: () => true, openAs: async (_b: Uint8Array, _f: string, as: Partial<Tab>) => { const t = { ...tabAt(10 + opened.length, '/w/x'), autoSave: null, ...as } as Tab; opened.push(t); return t; } }, store);
    after.keeper.recovery.oneCopy = true;
    picks = (left) => ({ action: 'reopen', picked: left.flatMap((s) => s.tabs.map((tab) => ({ session: s, tab }))) });
    await after.k.offer(await after.keeper.recovery.leftOver(30), true);
    const by = (n: string) => opened.find((t) => t.name === n)!;
    expect(opened).toHaveLength(3);
    expect(after.keeper.autoSaveWanted(by('off.cdxml'))).toBe(false);
    expect(after.keeper.isPaused(by('held.cdxml'))).toBe(true);
    expect([after.keeper.autoSaveWanted(by('as-option.cdxml')), after.keeper.isPaused(by('as-option.cdxml'))]).toEqual([true, true]);
    expect(after.said.at(-1)).toContain('AutoSave waits until you save them yourself');
    // (and the copies the reopened tabs have now say so too, should it stop again)
    const lists = [...store.files].filter(([f]) => f.endsWith('session.json')).map(([, v]) => parseSession(new TextDecoder().decode(v.data))!);
    expect(lists.flatMap((s) => s.tabs).find((t) => t.name === 'off.cdxml')).toMatchObject({ autoSave: false });
    // (switched off and on again it still waits, and says so)
    await after.keeper.toggleAutoSave(by('as-option.cdxml'));
    await after.keeper.toggleAutoSave(by('as-option.cdxml'));
    expect([after.keeper.autoSaveWanted(by('as-option.cdxml')), after.keeper.isPaused(by('as-option.cdxml'))]).toEqual([true, true]);
    expect(after.said.at(-1)).toContain('it starts once you save the file (Ctrl+S)');
    after.keeper.saved(by('as-option.cdxml'), text('x'), 'saved', by('as-option.cdxml').ref);
    expect(after.keeper.isPaused(by('as-option.cdxml'))).toBe(false);
  });

  it('switched off after the last copy was made is in the list at the next beat', async () => {
    const store = memoryStore();
    const r = new Recovery(store, 's1');
    const c: Copyable = { id: 1, name: 'a.cdxml', mode: 'drawing', path: '/w/a.cdxml', stamp: null, dirty: true, token: 1, copy: async () => ({ name: 'a.cdxml', data: text('a') }) };
    await r.copy([c]);
    await (r.beat as (now?: unknown[]) => Promise<void>)([{ id: 1, name: 'a.cdxml', path: '/w/a.cdxml', autoSave: false }, { id: 9, name: 'z.cdxml', path: null, autoSave: true }]);
    const s = parseSession(new TextDecoder().decode((await store.get('recovery/s1/session.json'))!))!;
    expect(s.tabs).toEqual([expect.objectContaining({ id: 1, autoSave: false })]);
  });

  /** The next start after this one stopped, over the same store: the tabs it reopens, and what AutoSave then writes. */
  const nextStart = async (store: ReturnType<typeof memoryStore>) => {
    const opened: Tab[] = [], wrote: string[] = [];
    const after = keeperOf(opened, { autoSave: true, autoSaveSeconds: 0, lockFiles: false }, { canAutoSave: (t: Tab) => t.ref.kind === 'path', save: async (t: Tab) => { wrote.push(t.name); return true; },
      openAs: async (_b: Uint8Array, _f: string, as: Partial<Tab>) => { const t = { ...tabAt(10 + opened.length, '/w/x'), autoSave: null, ...as } as Tab; opened.push(t); return t; } }, store);
    after.keeper.recovery.oneCopy = true;
    picks = (left) => ({ action: 'reopen', picked: left.flatMap((s) => s.tabs.map((tab) => ({ session: s, tab }))) });
    await after.k.offer(await after.keeper.recovery.leftOver(30), true);
    for (let i = 0; i < 3; i++) { after.k.lastInput = 0; await after.k.tick(); }
    return { opened, wrote };
  };

  it.each([true, null])('never writes over the first file after a crash soon after Save As (its own switch: %s)', async (autoSave) => {
    disk.set('/w/a.cdxml', { data: text('one'), modified: 1 });
    // the app stops before the list says anything of the new file, or just after
    for (const told of [false, true]) {
      const store = memoryStore();
      const t = tabAt(1, '/w/a.cdxml', { dirty: true, changes: 1, autoSave });
      const { keeper } = keeperOf([t], { autoSave: true, recoveryMinutes: 60, changedOnDisk: 'ignore', lockFiles: false }, { canAutoSave: () => true }, store);
      await keeper.copyNow();
      const was = t.ref;
      Object.assign(t, { name: 'b.cdxml', ref: { kind: 'path', path: '/w/b.cdxml' }, dirty: false });
      if (told) { keeper.saved(t, text('two'), 'saved', was); await vi.waitFor(() => expect(listed(store)[0].path).toBeNull()); }
      const { opened, wrote } = await nextStart(store);
      expect(wrote).toEqual([]);
      // (the copy is offered all the same: nothing unsaved is lost; once told, it is no longer the first file's)
      expect(opened.map((x) => [x.name, x.ref.kind, x.dirty])).toEqual([told ? ['b.cdxml', 'none', true] : ['a.cdxml', 'path', true]]);
    }
  });

  it('waits too for a tab an update reopens from a copy kept since an earlier start, whose file may have been left by a Save As then', async () => {
    const paused: string[] = [];
    disk.set('/w/a.cdxml', { data: text('one'), modified: 1 });
    for (const unsecured of [true, undefined]) {
      const store = memoryStore(), name = unsecured ? 'kept.cdxml' : 'now.cdxml';
      await store.put('restart/t1-0.cdxml', text('drawing'));
      await putText(store, 'restart/tabs.json', JSON.stringify({ kind: 'restart', made: 1, active: 0, tabs: [{ name, mode: 'drawing', path: '/w/a.cdxml', stamp: { modified: 1, size: 3 }, copy: 't1-0.cdxml', unsecured }] }));
      const tabs: Tab[] = [];
      const ws = { tabs, get active() { return tabs[0]; }, pane: null, quietly: async (f: () => Promise<void>) => f(), hold: () => () => {}, activate: () => {}, reshow: () => {}, spareShowing: () => null, dropUntouched: () => false,
        openAs: async (_b: unknown, _f: string, as: Partial<Tab>) => { const t = { ...tabAt(1, '/w/a.cdxml'), ...as } as Tab; tabs.push(t); return t; } } as unknown as Workspace;
      await reopenAfterRestart(ws, store, { liveView: () => null, pause: (t) => { paused.push(t.name); } });
      expect(tabs).toHaveLength(1);
    }
    expect(paused).toEqual(['kept.cdxml']);
  });

  it('a copy made while Save As was writing, or before Work on a Copy, does not name the first file either', async () => {
    const store = memoryStore();
    const t = tabAt(1, '/w/a.cdxml', { dirty: true, changes: 1 });
    let go!: () => void;
    const slow = new Promise<void>((r) => { go = r; });
    const { keeper, k } = keeperOf([t], { recoveryMinutes: 60, lockFiles: false }, { copyOf: async () => { await slow; return { name: 'x.cdxml', data: text('one') }; } }, store);
    const copying = keeper.copyNow();
    await new Promise((r) => setTimeout(r, 5));
    const was = t.ref;
    // (typed on meanwhile: the tab still has unsaved changes)
    Object.assign(t, { name: 'b.cdxml', ref: { kind: 'path', path: '/w/b.cdxml' }, changes: 2 });
    keeper.saved(t, text('two'), 'saved', was);
    go();
    await copying;
    await vi.waitFor(() => expect(listed(store)).toEqual([expect.objectContaining({ name: 'b.cdxml', path: null })]));
    // the next copy is of the tab as it is, and has its place
    await keeper.copyNow();
    expect(listed(store)).toEqual([expect.objectContaining({ name: 'b.cdxml', path: '/w/b.cdxml' })]);
    k.workOnCopy(t);
    await vi.waitFor(() => expect(listed(store)).toEqual([expect.objectContaining({ name: 'b (copy).cdxml', path: null, stamp: null })]));
  });

  it('is the document\'s: switched, shown and written alike in each of its windows, whichever closes first', async () => {
    let keeper: Keeper | undefined;
    const hooks = { leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, dropped: (t: Tab, heir?: Tab) => keeper?.dropped(t, heir),
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } }, measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' }, documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) } } as unknown as WorkspaceHooks;
    for (const closed of ['main', 'window'] as const) {
      const ws = new Workspace(new Doc(), hooks);
      ws.newDocument();
      const main = ws.active;
      Object.assign(main, { ref: { kind: 'path', path: '/w/notes.docx' }, name: 'notes.docx', stamp: { modified: 1, size: 3 } });
      const second = ws.newWindow()!, third = ws.newWindow()!;
      const wrote: string[] = [];
      vi.spyOn(ws, 'save').mockImplementation(async (t) => { wrote.push(t!.name); return true; });
      const prefs = { ...DEFAULT_KEEP, autoSave: true, autoSaveSeconds: 0, recoveryMinutes: 0, versionsKeep: 0, changedOnDisk: 'ignore', lockFiles: false } as KeepPrefs;
      const now = keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
      const k = inside(now), windows = () => ws.tabs.filter((t) => t.document);
      const ticks = async () => { wrote.length = 0; for (let i = 0; i < 3; i++) { for (const t of windows()) t.dirty = true; k.lastInput = 0; await k.tick(); } return wrote.length > 0; };
      expect(await ticks()).toBe(true);
      await now.toggleAutoSave(second);
      expect(windows().map((t) => now.autoSaveWanted(t))).toEqual([false, false, false]);
      expect(await ticks()).toBe(false);
      ws.activate(third);
      await ws.close(closed === 'main' ? main : second);
      expect(windows().map((t) => now.autoSaveWanted(t))).toEqual([false, false]);
      expect(await ticks()).toBe(false);
      await now.toggleAutoSave(third);
      expect(windows().map((t) => now.autoSaveWanted(t))).toEqual([true, true]);
      expect(await ticks()).toBe(true);
      now.pause(third);
      expect(windows().map((t) => now.isPaused(t))).toEqual([true, true]);
      expect(await ticks()).toBe(false);
    }
  });

  it('goes on once a missing file is back, also when the window that found it missing was closed meanwhile', async () => {
    const a = tabAt(1, '/w/notes.docx', { mode: 'document' }), b = tabAt(2, '/w/notes.docx', { mode: 'document' }), tabs = [a];
    const { keeper, k } = keeperOf(tabs, { lockFiles: false });
    await k.checkDisk(a);
    expect(keeper.isPaused(a)).toBe(true);
    tabs[0] = b;
    keeper.dropped(a, b);
    expect(keeper.isPaused(b)).toBe(true);
    disk.set('/w/notes.docx', { data: text('one'), modified: 1 });
    await k.checkDisk(b);
    expect(keeper.isPaused(b)).toBe(false);
    // (held off for another reason, it stays so)
    keeper.autoSaveFailed(b, 'The disk is full.');
    await k.checkDisk(b);
    expect(keeper.isPaused(b)).toBe(true);
  });

  const listed = (s: ReturnType<typeof memoryStore>) => [...s.files].filter(([f]) => f.endsWith('session.json')).flatMap(([, v]) => parseSession(new TextDecoder().decode(v.data))!.tabs);

  it('switched on for the file saved as something else is not put on the copy that still names the first file', async () => {
    const t = tabAt(1, '/w/a.cdxml', { dirty: true, autoSave: false });
    const { keeper, k, store } = keeperOf([t], { recoveryMinutes: 60, changedOnDisk: 'ignore', lockFiles: false }, { canAutoSave: () => true });
    await keeper.copyNow();
    // Save As, then AutoSave on, before the next copies are made
    Object.assign(t, { name: 'b.cdxml', ref: { kind: 'path', path: '/w/b.cdxml' }, dirty: false });
    await keeper.toggleAutoSave(t);
    await (k as unknown as { beat(): Promise<void> }).beat();
    expect(listed(store)).toEqual([expect.objectContaining({ name: 'a.cdxml', path: '/w/a.cdxml', autoSave: false })]);
    // (nor when only the folder differs)
    t.name = 'a.cdxml';
    await (k as unknown as { beat(): Promise<void> }).beat();
    expect(listed(store)[0]).toMatchObject({ path: '/w/a.cdxml', autoSave: false });
  });

  it('switched on or off is in the list of recovery copies at once', async () => {
    const t = tabAt(1, '/w/a.cdxml', { dirty: true });
    const { keeper, store } = keeperOf([t], { autoSave: true }, { canAutoSave: () => true });
    await keeper.copyNow();
    await keeper.toggleAutoSave(t);
    await vi.waitFor(() => expect(listed(store)).toEqual([expect.objectContaining({ autoSave: false })]));
  });

  it('switched with no recovery copies there writes no list', async () => {
    const t = tabAt(1, '/w/a.cdxml');
    const { keeper, store } = keeperOf([t], { autoSave: true }, { canAutoSave: () => true });
    await keeper.toggleAutoSave(t);
    await new Promise((r) => setTimeout(r, 20));
    expect([...store.files.keys()]).toEqual([]);
  });

  it('paused for a file is in the list at the next look, not half a minute later', async () => {
    const t = tabAt(1, '/w/a.cdxml', { dirty: true });
    const { keeper, k, store } = keeperOf([t], { recoveryMinutes: 60, changedOnDisk: 'ignore', lockFiles: false });
    await k.tick();
    expect(listed(store)).toHaveLength(1);
    expect('paused' in listed(store)[0]).toBe(false);
    keeper.autoSaveFailed(t, 'The disk is full.');
    await k.tick();
    expect(listed(store)[0]).toMatchObject({ paused: true });
  });

  it('says a drawing saved as .sdf keeps part of the drawing, not one sheet’s values', async () => {
    for (const ext of ['sdf', 'sd']) {
      const t = tabAt(1, `/w/a.${ext}`), sheet = tabAt(2, `/w/b.${ext}`, { mode: 'sheet' });
      const { keeper, said } = keeperOf([t, sheet]);
      await keeper.toggleAutoSave(t);
      expect(said.at(-1)).toContain('Save as .cdxml');
      expect(said.at(-1)).not.toContain('sheet');
      await keeper.toggleAutoSave(sheet);
      expect(said.at(-1)).toContain('Save as .xlsx');
    }
  });

  it('reads a damaged switch in the list as none', () => {
    const s = parseSession(JSON.stringify({ session: 's', beat: 1, tabs: [{ file: 'tab-1.cdxml', name: 'a', autoSave: 'no', paused: 1, v3000: 'yes' }] }))!;
    for (const k of ['autoSave', 'paused', 'v3000']) expect(k in s.tabs[0], k).toBe(false);
  });

  it('File ▸ AutoSave says why it stays off for each chemistry file, on a file and after saving as one', async () => {
    for (const ext of ['mol', 'rxn', 'mrv', 'ket', 'cml', 'json']) {
      const t = tabAt(1, `/w/a.${ext}`);
      const { keeper, said } = keeperOf([t]);
      await keeper.toggleAutoSave(t);
      expect(said).toHaveLength(1);
      expect(said[0].startsWith(`AutoSave is off for .${ext} files`)).toBe(true);
      expect(said[0]).toContain('Save as .cdxml');
      expect(t.autoSave).toBeUndefined();
    }
    // an unsaved drawing, saved as a molfile when it asks where
    const t = tabAt(1, '/w/Drawing', { ref: { kind: 'none' } } as Partial<Tab>);
    const { keeper, said } = keeperOf([t], {}, { saveAs: async () => { t.name = 'a.mol'; t.ref = { kind: 'path', path: '/w/a.mol' }; return true; } });
    await keeper.toggleAutoSave(t);
    expect(said.at(-1)).toMatch(/^AutoSave is off for \.mol files/);
  });
});

describe('a file changed on disk', () => {
  it('Open Their Version says so when the file can’t be read', async () => {
    const t = tabAt(1, '/w/a.cdxml');
    const { k, said } = keeperOf([t]);
    await k.openDiskCopy(t);
    expect(said).toEqual([expect.stringMatching(/^Couldn’t read a\.cdxml/)]);
  });

  it('that can’t be opened is tried once for each change, and then offered as any change is', async () => {
    const t = tabAt(1, '/w/a.cdxml');
    let tries = 0;
    const { k } = keeperOf([t], { changedOnDisk: 'reload' }, { openAs: async () => { tries++; return null; } });
    disk.set('/w/a.cdxml', { data: text('damaged'), modified: 50_000 });
    for (let i = 0; i < 4; i++) await k.checkDisk(t);
    expect(tries).toBe(1);
    expect(notices()).toEqual([expect.stringContaining('a.cdxml changed on disk')]);
    // changed again: tried again
    disk.set('/w/a.cdxml', { data: text('damaged again'), modified: 90_000 });
    for (let i = 0; i < 3; i++) await k.checkDisk(t);
    expect(tries).toBe(2);
  });

  it('that can’t be read for a moment is said once and reloaded as soon as it can be', async () => {
    const t = tabAt(1, '/w/a.cdxml');
    let opened = 0;
    const { k, said } = keeperOf([t], { changedOnDisk: 'reload' }, { openAs: async () => { opened++; return t; } });
    disk.set('/w/a.cdxml', { data: null, modified: 50_000 });
    for (let i = 0; i < 3; i++) await k.checkDisk(t);
    expect(said.filter((m) => m.startsWith('Couldn’t read'))).toHaveLength(1);
    expect(notices()).toEqual([]);
    disk.set('/w/a.cdxml', { data: text('nine byte'), modified: 50_000 });
    await k.checkDisk(t);
    expect(opened).toBe(1);
    expect(said.at(-1)).toContain('has been reloaded');
  });
});

describe('a file changed on disk that can’t be read for good', () => {
  it('is offered as any change is after a few tries, and is not read again until it changes', async () => {
    const t = tabAt(1, '/w/a.cdxml');
    const { k, said } = keeperOf([t], { changedOnDisk: 'reload' });
    disk.set('/w/a.cdxml', { data: null, modified: 50_000 });
    for (let i = 0; i < 12; i++) await k.checkDisk(t);
    expect(notices()).toEqual([expect.stringContaining('a.cdxml changed on disk')]);
    expect(said.filter((m) => m.startsWith('Couldn’t read'))).toHaveLength(1);
    // (changed again: tried again, and reloaded by itself once it can be read)
    disk.set('/w/a.cdxml', { data: null, modified: 90_000 });
    await k.checkDisk(t);
    expect(said.filter((m) => m.startsWith('Couldn’t read'))).toHaveLength(2);
  });
});

describe('lock files', () => {
  const at = '/w/a.cdxml', lock = lockPath(at);
  const theirs = 'Researcher,jdoe,OFFICE-3,21.10.2026 16:40,file:///tmp/office;';
  it('are written again once a colleague’s that took this one’s place is gone', async () => {
    const t = tabAt(1, at);
    const { k, keeper } = keeperOf([t], { lockFiles: true });
    await k.checkLocks(t);
    const ours = new TextDecoder().decode(disk.get(lock)!.data!);
    expect(ours).toContain(keeper.recovery.session);
    // (the sync tool brings the colleague's in place of this one, and later takes it away)
    disk.set(lock, { data: text(theirs), modified: 2 });
    await k.checkLocks(t);
    disk.delete(lock);
    await k.checkLocks(t);
    expect(new TextDecoder().decode(disk.get(lock)!.data!)).toContain(keeper.recovery.session);
  });

  it('are written again when they are just gone at the next check', async () => {
    const t = tabAt(1, at);
    const { k, keeper } = keeperOf([t], { lockFiles: true });
    await k.checkLocks(t);
    disk.delete(lock);
    await k.checkLocks(t);
    expect(new TextDecoder().decode(disk.get(lock)!.data!)).toContain(keeper.recovery.session);
  });

  it('are still this app’s while Word has the file open beside it, and go when the file closes', async () => {
    const doc = '/w/notes.docx', mine = lockPath(doc);
    const t = tabAt(1, doc), tabs = [t];
    const { k, keeper } = keeperOf(tabs, { lockFiles: true });
    await k.checkLocks(t);
    disk.set('/w/~$notes.docx', { data: text('\u0004jdoe'), modified: 2 });
    await k.checkLocks(t);
    tabs.length = 0;
    keeper.dropped(t);
    await vi.waitFor(() => expect(disk.has(mine)).toBe(false));
  });

  it('of a colleague stay when the file closes here', async () => {
    const t = tabAt(1, at), tabs = [t];
    const { k, keeper } = keeperOf(tabs, { lockFiles: true });
    await k.checkLocks(t);
    disk.set(lock, { data: text(lockText({ user: 'jdoe', host: 'OFFICE-3' }, 'other-1')), modified: 2 });
    await k.checkLocks(t);
    tabs.length = 0;
    keeper.dropped(t);
    await new Promise((r) => setTimeout(r, 20));
    expect(disk.has(lock)).toBe(true);
  });
});

describe('Office owner files', () => {
  /** An owner file as Office lays it out: Word's is 162 bytes, Excel's and PowerPoint's 165. */
  const owner = (name: string, size: 162 | 165, ansi = [...name].map((c) => c.charCodeAt(0) & 255), pad = 0x20): Uint8Array => {
    const b = new Uint8Array(size), wide = size === 162 ? 54 : 55;
    b.fill(pad, 0, wide);
    b[0] = ansi.length;
    b.set(ansi, 1);
    b[wide] = name.length;
    for (let i = 0; i < name.length; i++) { b[wide + 2 + 2 * i] = name.charCodeAt(i) & 255; b[wide + 3 + 2 * i] = name.charCodeAt(i) >> 8; }
    return b;
  };
  it('give the name as it was written, from Word and from Excel or PowerPoint', () => {
    for (const size of [162, 165] as const) for (const pad of [0, 0x20]) {
      for (const name of ['jdoe', 'Example Researcher', 'J', 'x'.repeat(52)]) expect(parseOfficeOwner(owner(name, size, undefined, pad))?.user, `${name} ${size}`).toBe(name);
      // (a name the code page can't write, and one of two bytes a character there)
      expect(parseOfficeOwner(owner('研究者', size, [0x3f, 0x3f, 0x3f], pad))?.user).toBe('研究者');
      expect(parseOfficeOwner(owner('研究者', size, [0x8c, 0xa4, 0x8b, 0x86, 0x8e, 0xd2], pad))?.user).toBe('研究者');
    }
  });
  it('fall back to the first name when the second is damaged or missing', () => {
    const b = owner('jdoe', 162);
    b[54] = 200;
    expect(parseOfficeOwner(b)?.user).toBe('jdoe');
    expect(parseOfficeOwner(owner('jdoe', 162).slice(0, 40))?.user).toBe('jdoe');
    expect(parseOfficeOwner(new Uint8Array(162))?.user).toBe('someone');
    expect(parseOfficeOwner(new Uint8Array(0))).toBeNull();
  });
});

describe('a browser’s storage for the copies', () => {
  /** An IndexedDB whose openings do what each says: work, fail, or work and be closed later. */
  const fake = (fail: boolean[]) => {
    const rows = new Map<string, unknown>(), dbs: { onclose?: () => void; onversionchange?: () => void; open: boolean }[] = [];
    let opens = 0;
    const later = <T extends object>(r: T, f: () => void): T => { queueMicrotask(f); return r; };
    const db = () => {
      const d = {
        open: true, close() { d.open = false; }, objectStoreNames: { contains: () => true }, onclose: undefined as undefined | (() => void), onversionchange: undefined as undefined | (() => void),
        transaction() {
          if (!d.open) throw new DOMException('The database connection is closing.', 'InvalidStateError');
          const t = { oncomplete: null as null | (() => void), objectStore: (n: string) => ({
            put: (v: unknown, k: string) => { rows.set(`${n} ${k}`, v); queueMicrotask(() => t.oncomplete?.()); return {}; },
            get: (k: string) => { const r = { result: rows.get(`${n} ${k}`), onsuccess: null as null | (() => void) }; return later(r, () => r.onsuccess?.()); },
          }) };
          return t;
        },
      };
      dbs.push(d);
      return d;
    };
    vi.stubGlobal('indexedDB', { open: () => {
      const bad = fail[opens++];
      const r = { result: null as unknown, error: null as unknown, onsuccess: null as null | (() => void), onerror: null as null | (() => void) };
      return later(r, () => { if (bad) { r.error = new Error('no room'); r.onerror?.(); } else { r.result = db(); r.onsuccess?.(); } });
    } });
    return { dbs, opens: () => opens };
  };
  const store = () => storeModule.browserStore();

  it('is opened again after an opening that failed', async () => {
    const { opens } = fake([true, false]);
    const s = store();
    await expect(s.put('recovery/a', text('1'))).rejects.toThrow('no room');
    await s.put('recovery/a', text('2'));
    expect(new TextDecoder().decode((await s.get('recovery/a'))!)).toBe('2');
    expect(opens()).toBe(2);
    vi.unstubAllGlobals();
  });

  it('is opened again after the browser closed it, or let go for another tab’s upgrade', async () => {
    const { dbs, opens } = fake([]);
    const s = store();
    await s.put('recovery/a', text('1'));
    dbs[0].open = false;
    dbs[0].onclose?.();
    await s.put('recovery/a', text('2'));
    dbs[1].onversionchange?.();
    expect(dbs[1].open).toBe(false);
    await s.put('recovery/a', text('3'));
    await s.get('recovery/a');
    expect(opens()).toBe(3);
    vi.unstubAllGlobals();
  });
});
