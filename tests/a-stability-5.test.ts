// @vitest-environment jsdom
//
// Outside review of the stability fixes, second part: a save stopped by Don't Save that left its file counted as being
// written; an SI project that read as saved, or closed, while a change of it was not; an SD file of a wide and long
// sheet; and the last save of an embedded object as its tab closes. No chemistry values.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const disk = new Map<string, { data: string; modified: number }>();
let clock = 1000;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, a: Record<string, string>) => {
    const f = disk.get(a?.path);
    if (cmd === 'write_text_file') { disk.set(a.path, { data: a.contents, modified: ++clock }); return; }
    if (cmd === 'path_found' || cmd === 'path_exists') return !!f;
    if (cmd === 'file_stamp') return f ? { modified: f.modified, size: f.data.length } : null;
    if (cmd === 'read_binary_file' && f) return new TextEncoder().encode(f.data).slice().buffer;
    throw new Error(`unexpected ${cmd}`);
  },
}));
/** What each Save Changes question is answered, in order. */
const answers: string[] = [], said: string[] = [];
vi.mock('@tauri-apps/plugin-dialog', () => ({ message: async (m: string) => { said.push(m); return answers.shift() ?? 'Cancel'; }, ask: async () => false }));

import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { sdfPlan } from '../src/io/sdf-plan';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { ANSWER_MS, inTime, memoryStore, within } from '../src/keep/store';
import { Doc } from '../src/model';
import { isStuck, onDrive, stillSaving, unlessStuck } from '../src/si/closing';
import { frontSrc } from '../src/si/source-map';
import { MemoryFolder } from '../src/si/folder';
import { CUSTOM_TEXT_FILE } from '../src/si/custom-text';
import { ChangeCounter } from '../src/si/packed';
import type { SiProject } from '../src/si/project';
import type { SiMode } from '../src/ui/si-mode';
import { LOOK_LIMIT_MS, watchObjectFile, WATCH_EVERY_MS } from '../src/ui/watch-object-file';
import { questionOpen } from '../src/ui/window-drop';
import { Workbook } from '../src/sheet/workbook';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { makeMode, modalWindows, openProject, show, tabOf } from './review-batch06-helpers';
import './doc-mode-harness';

const measure = (t: string, s: number) => t.length * s * 0.5;
beforeAll(modalWindows);
beforeEach(() => { disk.clear(); answers.length = said.length = 0; });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

function workspace(extra: Partial<WorkspaceHooks> = {}) {
  const host = new Doc(), ws = new Workspace(host, {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, measure,
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array(1) },
    ...extra,
  } as unknown as WorkspaceHooks);
  return { ws, host };
}

describe('a save of Save Workspace that Don’t Save stopped', () => {
  it('leaves the file looked at for another program’s changes, once the close was cancelled', async () => {
    let mark = () => {};
    const made = workspace({ beforeWrite: async (...a) => { const got = await keeper.beforeWrite(...a); mark(); return got; }, written: (...a) => keeper.written(...a), saved: (...a) => keeper.saved(...a) });
    const { ws, host } = made;
    const keeper: Keeper = new Keeper({ ws, prefs: () => DEFAULT_KEEP, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    const old = writeCdxml(new Doc(), { name: 'a.cdxml', textMeasure: measure });
    disk.set('/x/a.cdxml', { data: old, modified: 5 });
    await ws.openBytes(new TextEncoder().encode(old), 'a.cdxml', { kind: 'path', path: '/x/a.cdxml' }, 'a.cdxml', { modified: 5, size: old.length });
    host.edit('Draw', () => { host.addAtom(10, 10); });
    ws.noteChange();
    const tab = ws.active, inside = ws as unknown as { quiet: boolean; discardedTabs: Set<unknown> };
    inside.quiet = true;
    mark = () => { inside.discardedTabs.add(tab); };
    expect(await ws.save(tab)).toBe(false);
    // (the close was cancelled)
    inside.quiet = false;
    mark = () => {};
    inside.discardedTabs.clear();
    disk.set('/x/a.cdxml', { data: 'someone else’s', modified: 9999 });
    void ws.save(tab);
    await vi.waitFor(() => expect(document.body.textContent).toContain('File Changed on Disk'));
    expect(disk.get('/x/a.cdxml')!.data).toBe('someone else’s');
  });
});

describe('an SI project with a change that isn’t in it', () => {
  /** A workspace whose one tab is a project; `si`: what is known of it. */
  function project(si: Record<string, unknown>) {
    const { ws } = workspace({ si: { discarded: () => {}, changes: () => 0, flush: async () => false, ...si } as never });
    const tab = ws.active;
    tab.mode = 'si';
    return { ws, tab };
  }
  for (const how of ['tab', 'window']) it(`keeps its ${how} open when the save asked for as it closes meets another program’s change`, async () => {
    let isDirty = true, isAsked = false;
    const { ws, tab } = project({ dirty: () => isDirty, asking: () => isAsked, save: async () => { isDirty = false; isAsked = true; return true; } });
    tab.dirty = true;
    answers.push('Save');
    expect(await (how === 'tab' ? ws.close(tab) : ws.closeAll())).toBe(false);
    expect(ws.tabs).toContain(tab);
  });
  it('has its question answered before another tab’s Save Changes is asked', async () => {
    let isDirty = true, isAsked = false;
    const { ws, tab } = project({ dirty: () => isDirty, asking: () => isAsked, save: async () => { isDirty = false; isAsked = true; return true; } });
    ws.newDrawing();
    ws.active.dirty = tab.dirty = true;
    answers.push('Save');
    expect(await ws.closeAll()).toBe(false);
    expect([said.length, ws.active === tab]).toEqual([1, true]);
  });
  it('closes with Don’t Save while it is still being asked', async () => {
    const { ws, tab } = project({ dirty: () => tab.dirty, asking: () => true });
    tab.dirty = true;
    answers.push("Don't Save");
    expect(await ws.closeAll()).toBe(true);
  });
  it('asks again when a change could not be written in that save either', async () => {
    let flushed = 0;
    const { ws, tab } = project({ dirty: () => false, save: async () => true, flush: async () => { flushed++; return true; } });
    tab.dirty = true;
    answers.push('Save', 'Cancel');
    expect(await ws.close(tab)).toBe(false);
    expect([said.length, flushed]).toEqual([2, 2]);
  });
  it('asks as Chemweave closes with it in front, too', async () => {
    const { ws } = project({ dirty: () => false, flush: async () => true });
    answers.push('Cancel');
    expect(await ws.closeAll()).toBe(false);
    expect(said).toHaveLength(1);
  });
  const main = readFileSync('src/main.ts', 'utf8');
  it('is marked unsaved while a question about something else is open', () => {
    const at = main.indexOf('function siNotAll('), code = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    document.body.innerHTML = '<dialog class="ask is-modal" open></dialog>';
    const run = (isAsked: boolean) => {
      const p = {}, st = { counter: { touch: vi.fn() }, autoPaused: false }, flash = vi.fn();
      (new Function('siMode', 'questionOpen', 'siNotAllNote', 'flash', 'showError', `${code}; return siNotAll;`)({ isAskingOf: () => isAsked }, questionOpen, () => 'Not all.', flash, flash) as (...a: unknown[]) => void)(p, st, 'Example.chemsi', 'autosaved');
      return [st.counter.touch.mock.calls.length, st.autoPaused, flash.mock.calls.length];
    };
    expect(run(false)).toEqual([1, true, 1]);
    // (its own question says it, and its answer is a change)
    expect(run(true)).toEqual([0, false, 0]);
  });
  it('stays unsaved once closing finds the change, whatever else is counted before it is asked about', async () => {
    const at = main.indexOf('async function siSavedAll('), lacks = main.indexOf('function siLacks(');
    const code = ts.transpileModule(main.slice(lacks, main.indexOf('\n}\n', lacks) + 2) + main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const p = {}, counter = new ChangeCounter(new MemoryFolder());
    counter.saved = counter.changes;
    const all = new Function('siFileStates', 'siWebStates', 'siMode', 'ws', 'siTyped', 'stillSaving', `${code}; return siSavedAll;`)(new Map([[p, { counter }]]), new Map(), { isAskingOf: () => false }, { tabs: [{ si: p, name: 'Example.chemsi' }] }, async () => false, stillSaving) as () => Promise<string[]>;
    await all();
    const once = counter.changes;
    expect(counter.dirty).toBe(true);
    // (and a Don't Save answered since still holds)
    await all();
    expect(counter.changes).toBe(once);
  });
  it('counts a Live Preview text whose file can’t be read', async () => {
    const { p, f } = await openProject(), mode = makeMode() as SiMode;
    show(mode, tabOf(p));
    const { api } = await (mode as unknown as { livePreview(): Promise<{ api: { read(src: string, owner: SiProject): Promise<string | null> } }> }).livePreview();
    vi.spyOn(f, 'readText').mockRejectedValue(new Error('EBUSY'));
    const before = mode.failures(p);
    await expect(api.read(frontSrc('general'), p)).rejects.toThrow();
    expect(mode.failures(p)).toBe(before + 1);
  });
  it('counts a Cover Page change whose file can’t be read', async () => {
    const { p, f } = await openProject(), mode = makeMode() as SiMode;
    show(mode, tabOf(p));
    const front = (mode as unknown as { front: { save(keys: string[], change: () => void): Promise<void>; s: Record<string, unknown> } | null }).front!;
    expect(front).toBeTruthy();
    vi.spyOn(f, 'readText').mockRejectedValue(new Error('EBUSY'));
    vi.spyOn(f, 'readBytes').mockRejectedValue(new Error('EBUSY'));
    const before = p.refusals;
    await front.save(['title'], () => { front.s.title = 'Another title'; });
    expect(p.refusals).toBeGreaterThan(before);
  });
  it('counts custom text that a file of a newer version stood in the way of', async () => {
    const { p, f } = await openProject(), mode = makeMode() as SiMode;
    show(mode, tabOf(p));
    f.files.set(CUSTOM_TEXT_FILE, new TextEncoder().encode(JSON.stringify({ version: 99, items: [] })));
    const { api } = await (mode as unknown as { livePreview(): Promise<{ api: { writeCustom(g: (x: unknown[]) => unknown[], owner: SiProject): Promise<void> } }> }).livePreview();
    const before = mode.failures(p);
    await expect(api.writeCustom((x) => x, p)).rejects.toMatchObject({ isKept: true });
    expect(mode.failures(p)).toBe(before + 1);
  });
});

describe('Save As of an SI project in the browser', () => {
  /** saveSiWeb as it is in main.ts; the picks of the Save window empty the file, as Chrome does. */
  function browser(picks: string[], slow: Map<string, Promise<void>>, choosing: Promise<void> = Promise.resolve()) {
    const files = new Map<string, string>([['Old.chemsi', 'old'], ['Other.chemsi', 'other']]), flashed: string[] = [];
    const handle = (name: string) => ({ kind: 'handle', handle: { name } });
    let changes = 1;
    const p = { readOnly: false, fileName: null as string | null }, tab = { si: p, name: 'Example.chemsi' };
    const st = {
      ref: handle('Old.chemsi') as { kind: string; handle: { name: string } }, stamp: null, saving: null, name: 'Example.chemsi', folder: { files: new Map() }, copied: -1, discarded: false, recoveryId: 'x',
      counter: { saved: 0, get changes() { return changes; }, get dirty() { return this.saved !== changes; } },
    } as { ref: { kind: string; handle: { name: string } }; busySince?: number; counter: { saved: number; dirty: boolean } };
    const deps: Record<string, unknown> = {
      inTime, within, PICK_WAIT_MS: 2000, ANSWER_MS, unlessStuck, isStuck, onDrive, siWebStates: new Map([[p, st]]), siWebSaveName: () => 'Example.chemsi', canSaveBack: () => true, mayWrite: async () => true, saveQuestionOpen: () => false, CHEMSI: { extension: 'chemsi' }, keepPrefs: { recoveryMinutes: 0 }, recentFiles: {},
      saveFileDialog: async () => { await choosing; const n = picks.shift(); if (!n) return null; files.set(n, ''); return { name: n, ref: handle(n) }; }, sameFile: async (a: { name: string }, b: { name: string }) => a.name === b.name, webStampSoon: async () => ({ now: { modified: 1, size: 0 }, missing: false }), stampOf: async () => ({ modified: 1, size: 1 }), webSavedOverCheck: () => null,
      ws: { takeHandle: async () => ({ replaced: [], end: () => {} }), askReplaced: async () => {}, discardChosen: () => false, noteChange: () => {} }, siTyped: async () => true, siNotAll: () => {}, webTooBig: async () => null, siWebKept: async () => ({ remove: () => {} }), canKeepHandles: () => false, renderTabs: () => {}, updateTitle: () => {},
      packWeb: async () => `v${changes}`, writeFile: async (ref: { handle: { name: string } }, _: string, data: string) => { await slow.get(ref.handle.name); files.set(ref.handle.name, data); }, flash: (m: string) => { flashed.push(m); }, webSlowNote: (n: string) => `${n} is slow`, showError: async (m: string) => { flashed.push(m); },
    };
    const at = main.indexOf('async function saveSiWeb('), code = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const save = new Function(...Object.keys(deps), `${code}; return saveSiWeb;`)(...Object.values(deps)) as (t: unknown, how: string, as: boolean) => Promise<boolean>;
    return { save, tab, st, files, flashed, edit: () => { changes++; } };
  }
  const main = readFileSync('src/main.ts', 'utf8');
  it('empties no file behind a save to a drive that doesn’t answer', async () => {
    vi.useFakeTimers();
    let answer = () => {};
    const { save, tab, st, files, flashed, edit } = browser(['Other.chemsi'], new Map([['Old.chemsi', new Promise<void>((r) => { answer = r; })]]));
    const first = save(tab, 'saved', false);
    await vi.advanceTimersByTimeAsync(5000);
    edit();
    const second = save(tab, 'saved', true);
    await vi.advanceTimersByTimeAsync(ANSWER_MS * 3);
    expect(await second).toBe(false);
    expect(files.get('Other.chemsi')).toBe('other');
    expect(flashed).toContain('Example.chemsi is still being saved. Once it is, choose Save As again.');
    // (and once it has answered, the file can be chosen)
    answer();
    await first;
    expect(await save(tab, 'saved', true)).toBe(true);
    expect([files.get('Old.chemsi'), files.get('Other.chemsi'), st.ref.handle.name, st.counter.dirty]).toEqual(['v1', 'v2', 'Other.chemsi', false]);
  });
  it('waits a moment for a save that is nearly over', async () => {
    vi.useFakeTimers();
    const { save, tab, files } = browser(['Other.chemsi'], new Map([['Old.chemsi', new Promise<void>((r) => { setTimeout(r, 1000); })]]));
    void save(tab, 'saved', false);
    await vi.advanceTimersByTimeAsync(10);
    const second = save(tab, 'saved', true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await second).toBe(true);
    expect(files.get('Other.chemsi')).toBe('v1');
  });
  it('has no other save begin while its file is chosen', async () => {
    let choose = () => {};
    const { save, tab, files, st } = browser([], new Map(), new Promise<void>((r) => { choose = r; }));
    const as = save(tab, 'saved', true);
    expect(await save(tab, 'autosaved', false)).toBe(false);
    expect(files.get('Old.chemsi')).toBe('old');
    choose();
    // (none chosen: saving goes on as before)
    expect(await as).toBe(false);
    expect(await save(tab, 'autosaved', false)).toBe(true);
    expect([files.get('Old.chemsi'), st.counter.dirty]).toEqual(['v1', false]);
  });
});

describe('an SD file of a sheet with a wide row and a long column', () => {
  const structure = () => { const d = new Doc(); d.edit('draw', () => { d.addAtom(0, 0); }); return d.contents(); };
  it('looks at the cells in use only', () => {
    const s = new Workbook(['Sheet1']).sheets[0];
    s.setInput(0, 0, 'Structure');
    for (let c = 1; c < 3000; c++) s.setInput(0, c, `H${c}`);
    for (let r = 1; r < 3000; r++) s.setInput(r, 1, 'x');
    s.setStructure(1, 0, structure());
    let looked = 0;
    // (each column of each row was looked for in the row's own)
    const has = Set.prototype.has;
    const spy = vi.spyOn(Set.prototype, 'has').mockImplementation(function (this: Set<unknown>, k) { looked++; return has.call(this, k); });
    const plan = sdfPlan(s)!;
    spy.mockRestore();
    expect(plan.records).toHaveLength(2999);
    expect(looked).toBeLessThan(200_000);
  });
  it('still writes an empty item before a filled one of the same header', () => {
    const s = new Workbook(['Sheet1']).sheets[0];
    for (const [c, h] of ['Structure', 'Yield', 'Yield', 'Note', 'Yield'].entries()) s.setInput(0, c, h);
    s.setStructure(1, 0, structure());
    s.setInput(1, 2, '85');
    expect(sdfPlan(s)!.records[0].data).toEqual([['Yield', ''], ['Yield', '85']]);
  });
});

describe('an embedded object’s file, once its tab is closed', () => {
  async function closed(stamps: (string | null)[]) {
    vi.useFakeTimers();
    let isOpen = true;
    const calls: string[] = [];
    watchObjectFile({
      stamp: async () => { const s = isOpen ? 's1' : stamps.length > 1 ? stamps.shift()! : stamps[0]; if (s === null) throw new Error('in use'); return s; },
      read: async () => new Uint8Array(1), changed: () => {}, alive: () => isOpen, missed: () => { calls.push('missed'); }, gone: () => { calls.push('gone'); },
    }, 's1');
    await vi.advanceTimersByTimeAsync(WATCH_EVERY_MS);
    isOpen = false;
    await vi.advanceTimersByTimeAsync(WATCH_EVERY_MS * 8);
    return calls;
  }
  it('is kept, and said, when a save may be in it', async () => {
    // (in use, or not there, for a moment as the save lands; and never to be looked at)
    expect(await closed([null, 's2'])).toEqual(['missed', 'gone']);
    expect(await closed(['', 's2'])).toEqual(['missed', 'gone']);
    expect(await closed([null])).toEqual(['missed', 'gone']);
    expect(await closed([null, ''])).toEqual(['missed', 'gone']);
  });
  it('is kept, and said, when its drive doesn’t answer', async () => {
    vi.useFakeTimers();
    let isOpen = true;
    const calls: string[] = [];
    watchObjectFile({
      stamp: () => (isOpen ? Promise.resolve('s1') : new Promise(() => {})), read: async () => new Uint8Array(1), changed: () => {}, alive: () => isOpen,
      missed: (_, isUnsure) => { calls.push(isUnsure ? 'unsure' : 'missed'); }, gone: () => { calls.push('gone'); },
    }, 's1');
    isOpen = false;
    await vi.advanceTimersByTimeAsync(LOOK_LIMIT_MS * 6);
    expect(calls).toEqual(['unsure', 'gone']);
  });
  it('goes when nothing is', async () => {
    expect(await closed(['s1'])).toEqual(['gone']);
    expect(await closed([null, 's1'])).toEqual(['gone']);
    expect(await closed([''])).toEqual(['gone']);
  });
});
