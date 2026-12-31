// @vitest-environment jsdom
//
// A drive that stops answering while a file is saved, part 2: what AutoSave and a second Save As do while a slow
// Save As is still going on, and what is asked of the drive before and after an SI project is saved to it.

import { webSaving } from './si-web-saves-helpers';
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

import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import type { FileRef } from '../src/io/files';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { ANSWER_MS, inTime, memoryStore } from '../src/keep/store';
import { Doc } from '../src/model';
import { webSavedOverCheck } from '../src/ui/shell-guards';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';

const measure = (t: string, s: number) => t.length * s * 0.5;
const bytes = (s: string) => new TextEncoder().encode(s);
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
const saveTo = (ws: Workspace, tab: Tab, path: string) => (ws as unknown as { writeTo(t: Tab, ref: FileRef, name: string): Promise<boolean> }).writeTo(tab, { kind: 'path', path }, path.split('/').pop()!);
/** Holds every write to each of `paths` until it is let go on. */
function hold(...paths: string[]): Record<string, () => void> {
  const go: Record<string, () => void> = {};
  first = (cmd, path) => (cmd.startsWith('write_') && paths.includes(path) && !go[path] ? new Promise<void>((r) => { go[path] = r; }) : undefined);
  return go;
}
const change = ({ ws, host }: { ws: Workspace; host: Doc }, x: number) => { host.edit('draw', () => { host.addAtom(x, 0); }); ws.noteChange(); };

describe('a Save As to a slow drive', () => {
  it('AutoSave leaves the file the drawing came from as it was, and goes on in the new one', async () => {
    const w = await onShare(), { ws, tab } = w, old = disk.get('/share/a.cdxml')!.data;
    vi.useFakeTimers();
    const go = hold('/share/new.cdxml'), late = saveTo(ws, tab, '/share/new.cdxml');
    expect(await after(late, 31_000)).toBe(false);
    change(w, 60);
    expect(await after(ws.save(tab, 'autosaved'), 1000)).toBe(false);
    expect(disk.get('/share/a.cdxml')!.data).toBe(old);
    go['/share/new.cdxml']();
    await vi.advanceTimersByTimeAsync(100);
    // (what was drawn since isn't in it yet)
    expect(tab).toMatchObject({ name: 'new.cdxml', ref: { path: '/share/new.cdxml' }, dirty: true });
    expect(await after(ws.save(tab, 'autosaved'), 1000)).toBe(true);
    expect([tab.dirty, disk.get('/share/a.cdxml')!.data === old]).toEqual([false, true]);
  });
  it('AutoSave asked for while the Save As was not slow yet leaves the old file too', async () => {
    const w = await onShare(), { ws, tab } = w, old = disk.get('/share/a.cdxml')!.data;
    vi.useFakeTimers();
    hold('/share/new.cdxml');
    void saveTo(ws, tab, '/share/new.cdxml');
    await vi.advanceTimersByTimeAsync(1000);
    change(w, 60);
    expect(await after(ws.save(tab, 'autosaved'), 60_000)).toBe(false);
    expect(disk.get('/share/a.cdxml')!.data).toBe(old);
  });
  it('Save (Ctrl+S) meanwhile still writes the file the tab shows, which it then keeps', async () => {
    const w = await onShare(), { ws, tab } = w, old = disk.get('/share/a.cdxml')!.data;
    vi.useFakeTimers();
    const go = hold('/share/new.cdxml');
    void saveTo(ws, tab, '/share/new.cdxml');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(await after(ws.save(tab), 1000)).toBe(true);
    expect(disk.get('/share/a.cdxml')!.data).not.toBe(old);
    go['/share/new.cdxml']();
    await vi.advanceTimersByTimeAsync(100);
    expect(tab).toMatchObject({ name: 'a.cdxml', ref: { path: '/share/a.cdxml' }, dirty: false });
  });
  for (const [when, wait] of [['slow too', 31_000], ['quick', 1000]] as const) it(`a second Save As that is ${when} takes effect when the first ends before it`, async () => {
    const saved: string[][] = [], at = (r: FileRef) => (r.kind === 'path' ? r.path : r.kind);
    const { ws, tab } = await onShare({ saved: (t, _d, _h, was) => { saved.push([at(was), at(t.ref)]); } });
    vi.useFakeTimers();
    const go = hold('/share/one.cdxml', '/share/two.cdxml');
    void saveTo(ws, tab, '/share/one.cdxml');
    await vi.advanceTimersByTimeAsync(31_000);
    void saveTo(ws, tab, '/share/two.cdxml');
    await vi.advanceTimersByTimeAsync(wait);
    go['/share/one.cdxml']();
    await vi.advanceTimersByTimeAsync(100);
    expect(tab.name).toBe('one.cdxml');
    go['/share/two.cdxml']();
    await vi.advanceTimersByTimeAsync(100);
    expect(tab).toMatchObject({ name: 'two.cdxml', ref: { path: '/share/two.cdxml' }, dirty: false });
    // (each lets go of the file the tab had until then)
    expect(saved).toEqual([['/share/a.cdxml', '/share/one.cdxml'], ['/share/one.cdxml', '/share/two.cdxml']]);
  });
  it('a Save asked for after it, and still writing as it ends, leaves the tab with the file that was saved last', async () => {
    const { ws, tab, flashes } = await onShare();
    vi.useFakeTimers();
    const go = hold('/share/new.cdxml', '/share/a.cdxml');
    void saveTo(ws, tab, '/share/new.cdxml');
    await vi.advanceTimersByTimeAsync(31_000);
    const save = ws.save(tab);
    await vi.advanceTimersByTimeAsync(1000);
    go['/share/new.cdxml']();
    await vi.advanceTimersByTimeAsync(100);
    go['/share/a.cdxml']();
    expect(await after(save, 100)).toBe(true);
    expect(tab).toMatchObject({ name: 'a.cdxml', ref: { path: '/share/a.cdxml' }, dirty: false });
    expect(flashes.join()).not.toContain('when the copy was made');
  });
  for (const how of ['another Save As', 'Save (Ctrl+S)']) it(`that never ends doesn’t keep AutoSave off after ${how}`, async () => {
    const w = await onShare(), { ws, tab } = w;
    vi.useFakeTimers();
    hold('/dead/new.cdxml');
    void saveTo(ws, tab, '/dead/new.cdxml');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(await after(how.startsWith('Save') ? ws.save(tab) : saveTo(ws, tab, '/here/c.cdxml'), 1000)).toBe(true);
    const file = () => disk.get((tab.ref as { path: string }).path)!.data, old = file();
    change(w, 60);
    expect(await after(ws.save(tab, 'autosaved'), 1000)).toBe(true);
    expect(file()).not.toBe(old);
  });
  it('is still known to be going on after AutoSave stood back', async () => {
    const w = await onShare(), { ws, tab } = w;
    vi.useFakeTimers();
    const go = hold('/share/new.cdxml');
    void saveTo(ws, tab, '/share/new.cdxml');
    await vi.advanceTimersByTimeAsync(31_000);
    change(w, 60);
    await after(ws.save(tab, 'autosaved'), 1000);
    expect(ws.saving(tab)).toBe(true);
    go['/share/new.cdxml']();
    await vi.advanceTimersByTimeAsync(100);
    expect(ws.saving(tab)).toBe(false);
  });
  for (const again of ['Save As', 'Save']) it(`${again} in the window that took the file over is the later one`, async () => {
    const { ws, tab } = await onShare();
    vi.useFakeTimers();
    const go = hold('/share/one.cdxml', '/share/two.cdxml');
    void saveTo(ws, tab, '/share/one.cdxml');
    await vi.advanceTimersByTimeAsync(31_000);
    // (the tab closes: its other window has the file now)
    const next = { ...tab, id: 99, windowOf: tab } as Tab, inside = ws as unknown as { handOver(t: Tab): Tab; heirs: WeakMap<Tab, Tab> };
    ws.tabs.push(next);
    inside.heirs.set(tab, inside.handOver(tab));
    ws.tabs.splice(ws.tabs.indexOf(tab), 1);
    void (again === 'Save' ? ws.save(next) : saveTo(ws, next, '/share/two.cdxml'));
    await vi.advanceTimersByTimeAsync(31_000);
    go['/share/one.cdxml']();
    await vi.advanceTimersByTimeAsync(100);
    go['/share/two.cdxml']?.();
    await vi.advanceTimersByTimeAsync(100);
    expect(next.name).toBe(again === 'Save' ? 'a.cdxml' : 'two.cdxml');
    expect(ws.saving(next)).toBe(false);
  });
});

describe('a Save to a slow drive', () => {
  it('is still waited for after another Save in the window that took the file over', async () => {
    const { ws, tab } = await onShare();
    vi.useFakeTimers();
    const go = hold('/share/a.cdxml');
    void ws.save(tab);
    await vi.advanceTimersByTimeAsync(31_000);
    const next = { ...tab, id: 99, windowOf: tab } as Tab, inside = ws as unknown as { handOver(t: Tab): Tab; heirs: WeakMap<Tab, Tab> };
    ws.tabs.push(next);
    inside.heirs.set(tab, inside.handOver(tab));
    ws.tabs.splice(ws.tabs.indexOf(tab), 1);
    expect(await after(ws.save(next), 1000)).toBe(false);
    expect(ws.saving(next)).toBe(true);
    go['/share/a.cdxml']();
    await vi.advanceTimersByTimeAsync(100);
    expect(ws.saving(next)).toBe(false);
  });
});

describe('a file in the browser on a drive that stops answering', () => {
  it('is not waited for without end before a save', async () => {
    const { ws } = workspace();
    const keeper = new Keeper({ ws, prefs: () => DEFAULT_KEEP, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    const ref = { kind: 'handle', handle: { name: 'a.cdxml', getFile: never } } as unknown as FileRef;
    Object.assign(ws.active, { ref, stamp: { modified: 1, size: 1 } });
    vi.useFakeTimers();
    expect(await after(keeper.beforeWrite(ws.active, ref, 'a.cdxml', 'saved'), ANSWER_MS + 1000)).toMatch(/isn’t answering/);
  });
  it('AutoSave waits for it, and goes on by itself once it can be read again', async () => {
    const { ws } = workspace();
    const keeper = new Keeper({ ws, prefs: () => DEFAULT_KEEP, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    let isAway = true;
    const ref = { kind: 'handle', handle: { name: 'a.cdxml', getFile: async () => (isAway ? never() : { lastModified: 1, size: 1 }) } } as unknown as FileRef, tab = ws.active;
    Object.assign(tab, { ref, stamp: { modified: 1, size: 1 } });
    const inside = keeper as unknown as { paused: Set<number>; checkDisk(t: Tab): Promise<void> };
    vi.useFakeTimers();
    expect(await after(keeper.beforeWrite(tab, ref, 'a.cdxml', 'autosaved'), ANSWER_MS + 1000)).toBe('stop');
    expect(inside.paused.has(tab.id)).toBe(true);
    isAway = false;
    await inside.checkDisk(tab);
    expect(inside.paused.has(tab.id)).toBe(false);
  });
  it('nor is an SI project’s', async () => {
    const handle = { getFile: never }, said: string[] = [], p = { readOnly: false }, tab = { si: p, name: 'Example.chemsi' }, flashed: string[] = [];
    const st = { ref: { kind: 'handle', handle }, stamp: { modified: 1, size: 1 }, counter: { saved: 0, changes: 3, dirty: true }, folder: { files: new Map() }, name: 'Example.chemsi' };
    const save = command<(t: unknown, how: string, as: boolean) => Promise<unknown>>('saveSiWeb', {
      siWebStates: new Map([[p, st]]), siWebSaveName: () => st.name, canSaveBack: () => true, mayWrite: async () => true, saveQuestionOpen: () => false, CHEMSI: { extension: 'chemsi' }, siTyped: async () => true, webSavedOverCheck,
      webStampSoon: soon(), askChoice: async (title: string) => { said.push(title); return 'cancel'; }, ws: { ...webSaving(tab), discardChosen: () => false }, within: async () => {}, flash: (m: string) => { flashed.push(m); }, webSlowNote: () => 'slow',
    });
    vi.useFakeTimers();
    expect(await after(save(tab, 'saved', false), ANSWER_MS + 1000)).toBe(false);
    expect(said).toEqual(['SI Project Changed Elsewhere']);
  });
});

const main = readFileSync('src/main.ts', 'utf8');
const js = (code: string) => ts.transpileModule(code.replaceAll('import(', 'load('), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const cut = (name: string): string => { const at = main.indexOf(`async function ${name}(`); return main.slice(at, main.indexOf('\n}\n', at) + 3); };
/** A command of main.ts as it is there, with what it uses made here. */
function command<T>(name: string, deps: Record<string, unknown>): T {
  const all: Record<string, unknown> = { inTime, ANSWER_MS, ...deps };
  const own = (main.match(/^const (?:noAnswerFrom|notRead) = .*$/gm) ?? []).join('\n') + '\n' + (name === 'siThere' ? '' : cut('siThere')) + cut(name);
  return new Function(...Object.keys(all), `${js(own)}; return ${name};`)(...Object.values(all)) as T;
}
/** main.ts's webStampSoon. */
const soon = () => new Function('inTime', 'readWebStamp', 'ANSWER_MS', `${js(main.match(/^const webStampSoon = .*$/m)![0])}; return webStampSoon;`)(inTime, async (h: { getFile(): Promise<void> }) => { await h.getFile(); }, ANSWER_MS) as unknown;

describe('an SI project saved to a drive that stops answering', () => {
  const base = (said: string[]) => ({
    baseName: (x: string) => x.split('/').pop(), samePath: (a: string, b: string) => a === b, showError: async (m: string) => { said.push(m); }, load: async () => ({ SI_FILE_EXT: 'chemsi', asSiFile: (x: string) => (x.endsWith('.chemsi') ? x : `${x}.chemsi`) }),
  });
  it('Save As writes nothing where it can’t be told what is there', async () => {
    const said: string[] = [], p = { file: null }, tab = { si: p, name: 'Example.chemsi' }, wrote: string[] = [];
    const saveAs = command<(t: unknown) => Promise<boolean>>('saveSiFileAs', {
      ...base(said), siFileStates: new Map([[p, { counter: {}, saving: null }]]), siWebStates: new Map(), CHEMSI: {}, siGone: () => false,
      saveFileDialog: async () => ({ ref: { kind: 'path', path: '/share/Copy.chemsi' } }), siCall: never, siTarget: async (x: string) => x, saveSiFile: async () => { wrote.push('Copy'); return false; },
    });
    vi.useFakeTimers();
    expect(await after(saveAs(tab), ANSWER_MS + 1000)).toBe(false);
    expect([wrote, said]).toEqual([[], [expect.stringMatching(/^Copy\.chemsi was not saved: the drive it is on isn’t answering\./)]]);
  });
  it('Save As tells its save when what is there can’t be read', async () => {
    const said: string[] = [], p = { file: null }, wrote: string[] = [];
    const saveAs = command<(t: unknown) => Promise<boolean>>('saveSiFileAs', {
      ...base(said), siFileStates: new Map([[p, { counter: {}, saving: null }]]), siWebStates: new Map(), CHEMSI: {}, siGone: () => false,
      saveFileDialog: async () => ({ ref: { kind: 'path', path: '/share/Copy.chemsi' } }), siCall: async () => { throw new Error('I/O error'); }, siTarget: async (x: string) => x, saveSiFile: async (...a: unknown[]) => { wrote.push(`${a[3]} ${a[4]}`); return false; },
    });
    expect(await saveAs({ si: p, name: 'Example.chemsi' })).toBe(false);
    // (its save is told so, and refuses unless that is the project’s own file: tests/saves-si.test.ts)
    expect([wrote, said]).toEqual([['/share/Copy.chemsi undefined'], []]);
  });
  for (const [what, held, invoke] of [['who has the file open', never, async () => false], ['whether a file is there', async () => null, never]] as const) it(`${what} is not waited for without end`, async () => {
    const said: string[] = [];
    const target = command<(chosen: string) => Promise<string | null>>('siTarget', { ...base(said), ws: { tabs: [] }, siFileStates: new Map(), keeper: { heldBy: held }, invoke, askChoice: async () => 'replace' });
    vi.useFakeTimers();
    expect(await after(target('/share/Copy'), ANSWER_MS + 1000)).toBeNull();
    expect(said).toEqual([expect.stringMatching(/isn’t answering/)]);
  });
  it('what is asked of the drive after a save has a limit too', () => {
    for (const name of ['siSavedAs', 'shareSiSaved']) {
      const body = cut(name);
      expect(body.match(/keeper\.unlockFor\(/g), name).toHaveLength(1);
      expect(body, name).toMatch(/inTime\(keeper\.unlockFor\(/);
    }
    expect(cut('shareSiSaved')).toMatch(/inTime\(st\.reading = shareSaved\(/);
  });
});
