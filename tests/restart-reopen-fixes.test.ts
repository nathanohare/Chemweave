// @vitest-environment jsdom
//
// Reopening the tabs after an update restart, and what goes on around it: what is kept for each
// tab (V3000, Ketcher, zoom, the slide in Slide Master view, clean tabs without a file), what a
// failed install or a list tried too often does with the copies, the order of things at start,
// paths compared as the computer compares them, and AutoSave writing only to a file that is as it
// was kept. Files are built in the tests (molfile and Ketcher text by the app's own writers, as
// test input only; nothing here checks a chemistry value).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const disk = new Map<string, { data: Uint8Array; modified: number }>();
let clock = 1_000_000;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    const a = args as Record<string, string>;
    const put = (path: string, data: Uint8Array) => disk.set(path, { data, modified: ++clock });
    if (cmd === 'write_text_file') { put(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'write_binary_file') { put(decodeURIComponent(opts!.headers.path), args as Uint8Array); return; }
    if (cmd === 'read_binary_file') {
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.data.slice().buffer;
    }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(a.path);
    if (cmd === 'file_stamp') { const f = disk.get(a.path); return f ? { modified: f.modified, size: f.data.length } : null; }
    throw new Error('unexpected ' + cmd);
  },
}));
const errors = vi.hoisted(() => [] as string[]);
vi.mock('../src/io/files', async (orig) => ({ ...(await orig<typeof import('../src/io/files')>()), showError: async (m: string) => { errors.push(m); } }));
vi.mock('../src/ui/ask', () => ({ ask: vi.fn(async () => true) }));
const offered = vi.hoisted(() => [] as string[][]);
vi.mock('../src/ui/keep-ui', async (orig) => ({
  ...(await orig<typeof import('../src/ui/keep-ui')>()),
  recoverDialog: async (sessions: { session: string }[]) => { offered.push(sessions.map((s) => s.session)); return null; },
}));

import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';
import { writeCdxml } from '../src/io/cdxml-write';
import { writeMolFile, writeKetFile } from '../src/io/chem-formats';
import { KET } from '../src/io/files';
import { Workbook } from '../src/sheet/workbook';
import type { DocText } from '../src/document/document';
import { memoryStore } from '../src/keep/store';
import { Recovery } from '../src/keep/recovery';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { keepForRestart, reopenAfterRestart, parseRestart, forgetRestart, MAX_TRIES, type RestartHooks } from '../src/keep/restart';
import { gate, startAfterReopen } from '../src/keep/startup';
import { samePath, pathKey, pathsIgnoreCase } from '../src/io/same-path';
import { UpdateUI } from '../src/ui/update-ui';
import type { Release } from '../src/updates';

const measure = (t: string, s: number) => t.length * s * 0.5;
const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array | null) => new TextDecoder().decode(b!);

function workspace(over: Partial<WorkspaceHooks> = {}) {
  const host = new Doc();
  const entered: { tab: Tab; paneView: unknown }[] = [];
  let ws!: Workspace;
  const hooks: WorkspaceHooks = {
    // as the app does: the view on screen goes to the canvas beside, or the tab, as it is left
    leave: (tab) => { const t = ws.pane ?? tab; t.view = { scale: 1, ox: 0, oy: 0 }; t.fitted = true; },
    enter: (tab) => entered.push({ tab, paneView: ws.pane?.view ? { ...ws.pane.view } : null }),
    changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => ({ book: new Workbook(), warnings: [] }), write: async () => new Uint8Array([1]) },
    documents: {
      read: async (b) => ({ doc: JSON.parse(new TextDecoder().decode(b)) as DocText, warnings: [] }),
      write: async (d) => bytes(JSON.stringify(d)),
    },
    ...over,
  };
  ws = new Workspace(host, hooks);
  return { host, ws, entered };
}

function drawing(atoms: number): Uint8Array {
  const d = new Doc();
  d.bulk(() => { for (let i = 0; i < atoms; i++) d.addAtom(i * 14, 0, 6); });
  return bytes(writeCdxml(d, { name: 'x.cdxml', textMeasure: measure }));
}

function chain(atoms: number): Doc {
  const d = new Doc();
  d.bulk(() => { let prev = 0; for (let i = 0; i < atoms; i++) { const a = d.addAtom(i * 14, (i % 2) * 8, 6); if (i) d.addBond(prev, a); prev = a; } });
  return d;
}

const hooks = (over: Partial<RestartHooks> = {}): RestartHooks => ({ liveView: () => null, ...over });
const listOf = async (store: ReturnType<typeof memoryStore>) => parseRestart(text(await store.get('restart/tabs.json')))!;
async function edit(a: ReturnType<typeof workspace>) {
  a.host.edit('draw', () => { a.host.addAtom(200, 0); });
  a.ws.noteChange();
}

const realAgent = navigator.userAgent;
const agent = (ua: string) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
beforeEach(() => { disk.clear(); errors.length = 0; offered.length = 0; });
afterEach(() => { agent(realAgent); });

describe('what is kept for each tab', () => {
  it('a V3000 molfile comes back saving as V3000', async () => {
    const store = memoryStore();
    const a = workspace();
    const mol = writeMolFile(chain(3), 'x', { v3000: true }).text;
    disk.set('/w/x.mol', { data: bytes(mol), modified: 50 });
    await a.ws.openBytes(bytes(mol), 'x.mol', { kind: 'path', path: '/w/x.mol' });
    expect(a.ws.active.v3000).toBe(true);
    await edit(a);
    await keepForRestart(a.ws, store, hooks());
    const b = workspace();
    await reopenAfterRestart(b.ws, store, hooks());
    const t = b.ws.tabs.find((x) => x.name === 'x.mol')!;
    expect(t.v3000).toBe(true);
    expect(String((await b.ws.encode(t, 't.mol')).data)).toMatch(/V3000/);
  });

  it('a Ketcher file named .json saves back as Ketcher, after a restart too', async () => {
    const store = memoryStore();
    const a = workspace();
    const ket = writeKetFile(chain(2)).text;
    disk.set('/w/k.json', { data: bytes(ket), modified: 50 });
    await a.ws.openBytes(bytes(ket), 'k.json', { kind: 'path', path: '/w/k.json' });
    expect((await a.ws.encode(a.ws.active, 'k.json')).type).toBe(KET);
    await edit(a);
    await keepForRestart(a.ws, store, hooks());
    const b = workspace();
    await reopenAfterRestart(b.ws, store, hooks());
    const t = b.ws.tabs.find((x) => x.name === 'k.json')!;
    expect((await b.ws.encode(t, 'k.json')).type).toBe(KET);
  });

  it('a tab without a file and without changes (a dropped file) comes back, still without changes', async () => {
    const store = memoryStore();
    const a = workspace();
    await a.ws.openBytes(drawing(2), 'dropped.cdxml');
    expect(a.ws.active.dirty).toBe(false);
    // a new tab nothing was done in still doesn't
    a.ws.newDrawing();
    await keepForRestart(a.ws, store, hooks());
    const b = workspace();
    const r = await reopenAfterRestart(b.ws, store, hooks({ secure: async () => { throw new Error('no copies today'); } }));
    expect(r?.opened).toBe(1);
    const t = b.ws.tabs.find((x) => x.name === 'dropped.cdxml')!;
    expect(t.dirty).toBe(false);
    expect(t.ref.kind).toBe('none');
    expect(b.ws.docOf(t).atoms.size).toBe(2);
    // (and its copy isn't held as unsaved work)
    expect(await store.get('restart/tabs.json')).toBeNull();
  });

  it('in Slide Master view, the slide the deck is on (not the layout page)', async () => {
    const store = memoryStore();
    const a = workspace();
    const t = a.ws.newSlides();
    t.deck!.addSlide('title-content');
    t.deck!.addSlide('two-content');
    expect(t.deck!.index).toBe(2);
    t.deck!.openMasterView();
    expect(t.deck!.index).not.toBe(2);
    await keepForRestart(a.ws, store, hooks());
    expect((await listOf(store)).tabs.find((e) => e.mode === 'slides')?.slide).toBe(2);
  });

  it('the zoom of a document and a workbook', async () => {
    const store = memoryStore();
    const a = workspace();
    const d = a.ws.newDocument();
    d.dirty = true; d.savedEdits = -1;
    d.sheetState = { zoom: 1.5, top: 0, left: 0 };
    const s = a.ws.newSheet();
    s.dirty = true; s.savedEdits = -1;
    // (the workbook showing: its zoom as it is on screen)
    await keepForRestart(a.ws, store, hooks({ zoomOf: (t) => (t === s ? 0.75 : null) }));
    const list = await listOf(store);
    expect(list.tabs.map((e) => e.zoom)).toEqual([1.5, 0.75]);
    const b = workspace();
    await reopenAfterRestart(b.ws, store, hooks());
    const [bd, bs] = [b.ws.tabs.find((x) => x.mode === 'document')!, b.ws.tabs.find((x) => x.mode === 'sheet')!];
    expect((bd.sheetState as { zoom: number }).zoom).toBe(1.5);
    expect((bs.sheetState as { zoom: number }).zoom).toBe(0.75);
  });

  it('a workbook with macros is copied as .xlsm, which keeps them', async () => {
    const a = workspace();
    const book = new Workbook();
    book.macros = { project: new Uint8Array([1, 2]), signatures: [] } as unknown as Workbook['macros'];
    const t = a.ws.newSheet(book);
    t.name = 'Macros.xlsm';
    expect((await a.ws.copyOf(t)).name).toBe('Macros.xlsm');
    book.macros = null;
    expect((await a.ws.copyOf(t)).name).toBe('Macros.xlsx');
  });
});

describe('reopening', () => {
  it('a file that is there but can’t be opened isn’t called “not found”', async () => {
    const store = memoryStore();
    const a = workspace();
    disk.set('/w/a.cdxml', { data: drawing(1), modified: 50 });
    await a.ws.openBytes(drawing(1), 'a.cdxml', { kind: 'path', path: '/w/a.cdxml' });
    await keepForRestart(a.ws, store, hooks());
    disk.set('/w/a.cdxml', { data: bytes('<CDXML'), modified: 60 });
    const r = await reopenAfterRestart(workspace().ws, store, hooks());
    expect(r?.missing).toEqual([]);
    expect(errors.join()).toMatch(/Could not open a\.cdxml/);
  });

  it('puts another window of a document back in its place in the tab row', async () => {
    const store = memoryStore();
    const a = workspace();
    disk.set('/w/one.cdxml', { data: drawing(1), modified: 50 });
    disk.set('/w/two.cdxml', { data: drawing(1), modified: 50 });
    const d = a.ws.newDocument();
    d.dirty = true; d.savedEdits = -1;
    await a.ws.openBytes(drawing(1), 'one.cdxml', { kind: 'path', path: '/w/one.cdxml' });
    const one = a.ws.active;
    a.ws.activate(d);
    const w = a.ws.newWindow()!;
    await a.ws.openBytes(drawing(1), 'two.cdxml', { kind: 'path', path: '/w/two.cdxml' });
    const two = a.ws.active;
    // the window dragged after a drawing (reopening opens it beside its document)
    a.ws.tabs.splice(0, a.ws.tabs.length, d, one, w, two);
    const order = (ws: Workspace) => ws.tabs.map((t) => (t.windowOf ? 'window' : t.name));
    expect(order(a.ws)).toEqual([d.name, 'one.cdxml', 'window', 'two.cdxml']);
    await keepForRestart(a.ws, store, hooks());
    const b = workspace();
    await reopenAfterRestart(b.ws, store, hooks());
    expect(order(b.ws)).toEqual([d.name, 'one.cdxml', 'window', 'two.cdxml']);
  });

  it('a canvas beside a document comes back at its own zoom when it was the last tab opened', async () => {
    const store = memoryStore();
    disk.set('/w/d.docx', { data: bytes(JSON.stringify((await import('../src/document/document')).newDocument())), modified: 50 });
    disk.set('/w/c.cdxml', { data: drawing(2), modified: 50 });
    const kept = { scale: 3, ox: 30, oy: 5 };
    await store.put('restart/tabs.json', bytes(JSON.stringify({
      kind: 'restart', made: 1, active: 0, split: [0, 1],
      tabs: [{ name: 'd.docx', mode: 'document', path: '/w/d.docx', stamp: null }, { name: 'c.cdxml', mode: 'drawing', path: '/w/c.cdxml', stamp: null, view: kept, fitted: false }],
    })));
    const b = workspace();
    await reopenAfterRestart(b.ws, store, hooks());
    const c = b.ws.tabs.find((t) => t.name === 'c.cdxml')!;
    expect(b.ws.active.name).toBe('d.docx');
    expect(b.ws.pane).toBe(c);
    expect(c.view).toEqual(kept);
    // the last time the document showed, the canvas beside it was at the zoom kept
    expect(b.entered.at(-1)).toEqual({ tab: b.ws.active, paneView: kept });
  });

  it('an unsaved copy whose file is open already, by another spelling of its path on Windows, comes back apart from it and says so', async () => {
    agent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    const store = memoryStore();
    const a = workspace();
    disk.set('C:\\Work\\A.cdxml', { data: drawing(1), modified: 50 });
    await a.ws.openBytes(drawing(1), 'A.cdxml', { kind: 'path', path: 'C:\\Work\\A.cdxml' });
    await edit(a);
    await keepForRestart(a.ws, store, hooks());
    const b = workspace();
    await b.ws.openBytes(drawing(1), 'a.cdxml', { kind: 'path', path: 'c:/work/a.cdxml' });
    const r = await reopenAfterRestart(b.ws, store, hooks());
    expect(r?.separate).toEqual(['A.cdxml']);
    expect(b.ws.tabs.filter((t) => t.ref.kind === 'path')).toHaveLength(1);
  });

  it('opening a file again by another spelling of its path goes to its tab on Windows and macOS, not on Linux', async () => {
    agent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    const a = workspace();
    await a.ws.openBytes(drawing(1), 'A.cdxml', { kind: 'path', path: 'C:\\Work\\A.cdxml' });
    await a.ws.openBytes(drawing(1), 'a.cdxml', { kind: 'path', path: 'c:/work/a.cdxml' });
    expect(a.ws.tabs.filter((t) => t.ref.kind === 'path')).toHaveLength(1);
    agent('Mozilla/5.0 (X11; Linux x86_64)');
    const b = workspace();
    await b.ws.openBytes(drawing(1), 'A.cdxml', { kind: 'path', path: '/w/A.cdxml' });
    await b.ws.openBytes(drawing(1), 'a.cdxml', { kind: 'path', path: '/w/a.cdxml' });
    expect(b.ws.tabs.filter((t) => t.ref.kind === 'path')).toHaveLength(2);
  });

  it('AutoSave writes an unsaved copy to its file only while the file is as it was when kept', async () => {
    const store = memoryStore();
    const a = workspace();
    for (const n of ['same', 'changed', 'nostamp']) {
      disk.set(`/w/${n}.cdxml`, { data: drawing(1), modified: 50 });
      await a.ws.openBytes(drawing(1), `${n}.cdxml`, { kind: 'path', path: `/w/${n}.cdxml` });
      await edit(a);
    }
    await keepForRestart(a.ws, store, hooks());
    // changed elsewhere since; and a list naming a path with no stamp of it (made by hand, say)
    disk.set('/w/changed.cdxml', { data: drawing(3), modified: 99 });
    const list = await listOf(store);
    list.tabs.find((e) => e.name === 'nostamp.cdxml')!.stamp = null;
    await store.put('restart/tabs.json', bytes(JSON.stringify(list)));
    const paused: string[] = [];
    await reopenAfterRestart(workspace().ws, store, hooks({ pause: (t) => paused.push(t.name) }));
    expect(paused.sort()).toEqual(['changed.cdxml', 'nostamp.cdxml']);
  });

  it('an SI project with unsaved changes whose file has moved: AutoSave holds off, and it is said', async () => {
    const store = memoryStore();
    const a = workspace();
    const si = a.ws.active;
    si.mode = 'si'; si.dirty = true; si.name = 'Example.chemsi';
    const kept = { file: '/w/Example.chemsi', stamp: { modified: 50, size: 3 }, working: { working: '/k/w1', root: '/k/w1/p' }, title: 'Example' };
    await keepForRestart(a.ws, store, hooks({ siOf: () => kept }));
    const b = workspace();
    const reopened = b.ws.newDrawing();
    reopened.mode = 'si';
    reopened.ref = { kind: 'path', path: kept.file };
    const paused: Tab[] = [];
    const r = await reopenAfterRestart(b.ws, store, hooks({ openSi: async () => reopened, pause: (t) => paused.push(t) }));
    expect(r?.moved).toEqual(['Example.chemsi']);
    expect(paused).toEqual([reopened]);
  });

  it('the copy a reopened unsaved tab came from becomes its recovery copy, without making it again', async () => {
    const store = memoryStore();
    const a = workspace();
    a.ws.newDrawing();
    await edit(a);
    await keepForRestart(a.ws, store, hooks());
    const b = workspace();
    const rec = new Recovery(memoryStore());
    const copied = vi.fn();
    await reopenAfterRestart(b.ws, store, hooks({
      adopt: (t, file, data) => { void rec.adopt({ id: t.id, name: t.name, mode: t.mode, path: null, stamp: null, token: b.ws.token(t) }, file, data); },
      secure: () => rec.copy(b.ws.fileTabs.map((t) => ({ id: t.id, name: t.name, mode: t.mode, path: null, stamp: null, dirty: t.dirty, token: b.ws.token(t), copy: async () => { copied(); return b.ws.copyOf(t); } }))),
    }));
    expect(rec.count).toBe(1);
    expect(copied).not.toHaveBeenCalled();
  });
});

describe('a change made while the other tabs are still opening', () => {
  it('is not taken for part of the recovery copy the tab\u2019s own copy becomes', async () => {
    const store = memoryStore();
    const a = workspace();
    a.ws.newDrawing();
    await edit(a);
    a.ws.newDrawing();
    await edit(a);
    await keepForRestart(a.ws, store, hooks());
    const b = workspace();
    // the first tab is edited once the second has opened (as a keystroke while a long reopen goes on)
    const real = b.ws.openAs.bind(b.ws);
    let opened = 0;
    let first: Tab | null = null;
    let atOpen = -1;
    b.ws.openAs = async (...args) => {
      const t = await real(...args);
      if (t && ++opened === 1) { first = t; atOpen = b.ws.token(t); }
      if (t && opened === 2) { b.ws.activate(first!); await edit(b); }
      return t;
    };
    const tokens: number[] = [];
    await reopenAfterRestart(b.ws, store, hooks({ adopt: (t, _file, _data, token) => { if (t === first) tokens.push(token ?? -1); } }));
    expect(opened).toBe(2);
    expect(b.ws.token(first!)).toBeGreaterThan(atOpen);
    expect(tokens).toEqual([atOpen]);
  });
});

describe('when a restart goes wrong', () => {
  async function unsaved(store = memoryStore()) {
    const a = workspace();
    a.ws.newDrawing();
    await edit(a);
    return { store, ...a };
  }

  it('a failed install forgets only what it kept: copies an earlier restart couldn’t open stay', async () => {
    const { store, ws } = await unsaved();
    await keepForRestart(ws, store, hooks(), 1000);
    const earlier = (await listOf(store)).tabs[0].copy!;
    await keepForRestart(ws, store, hooks(), 2000);
    expect((await listOf(store)).tabs).toHaveLength(2);
    await forgetRestart(store, 2000);
    const left = await listOf(store);
    expect(left.tabs.map((t) => t.copy)).toEqual([earlier]);
    expect([...store.files.keys()].sort()).toEqual([`restart/${earlier}`, 'restart/tabs.json'].sort());
  });

  it('a failed install keeps the earlier list\u2019s tries and its note about why', async () => {
    const { store, ws } = await unsaved();
    await keepForRestart(ws, store, hooks(), 1000);
    const earlier = (await listOf(store)).tabs[0].copy!;
    await keepForRestart(ws, store, hooks(), 2000);
    // the list had been tried twice and said why its update didn't install
    await store.put('restart/tabs.json', bytes(JSON.stringify({ ...(await listOf(store)), tries: 2, note: 'the installer was stopped' })));
    await forgetRestart(store, 2000);
    const left = await listOf(store);
    expect(left.tabs.map((t) => t.copy)).toEqual([earlier]);
    expect(left.tries).toBe(2);
    expect(left.note).toBe('the installer was stopped');
  });

  it('a second attempt after a failed install goes on counting the earlier tries, through keeping and forgetting', async () => {
    const { store, ws } = await unsaved();
    await keepForRestart(ws, store, hooks(), 1000);
    const earlier = (await listOf(store)).tabs[0].copy!;
    // (that start tried to open the list twice, and the update didn't install)
    await store.put('restart/tabs.json', bytes(JSON.stringify({ ...(await listOf(store)), tries: 2, note: 'the installer was stopped' })));
    await keepForRestart(ws, store, hooks(), 2000);
    const made = await listOf(store);
    expect(made.tries).toBe(2);
    // (a new attempt's list doesn't say the new update failed before it has)
    expect(made.note).toBeUndefined();
    await forgetRestart(store, 2000);
    const left = await listOf(store);
    expect(left.tabs.map((t) => t.copy)).toEqual([earlier]);
    expect(left.tries).toBe(2);
  });

  it('a failed install that didn’t get as far as its list takes away only its own copies', async () => {
    const { store, ws } = await unsaved();
    await keepForRestart(ws, store, hooks(), 1000);
    const before = [...store.files.keys()].sort();
    await store.put(`restart/t${(2000).toString(36)}-0.cdxml`, bytes('half'));
    await forgetRestart(store, 2000);
    expect([...store.files.keys()].sort()).toEqual(before);
  });

  it('a list tried too often is said once and set aside with its copies', async () => {
    const { store, ws } = await unsaved();
    await keepForRestart(ws, store, hooks(), 3000);
    await store.put('restart/tabs.json', bytes(JSON.stringify({ ...(await listOf(store)), tries: MAX_TRIES })));
    const r = await reopenAfterRestart(workspace().ws, store, hooks());
    expect(r?.gaveUp).toBe(true);
    expect(await reopenAfterRestart(workspace().ws, store, hooks())).toBeNull();
    expect([...store.files.keys()].filter((k) => k.startsWith(`${r!.aside}/`))).toHaveLength(2);
  });

  it('after the update doesn’t install and the app can’t restart, it offers only to close (the tabs are kept), not to go on working', async () => {
    document.body.replaceChildren();
    const quit = vi.fn();
    const ui = new UpdateUI({
      unkept: () => [], skipped: () => null, skip: () => {}, channel: () => 'latest', openPage: () => {},
      closing: async () => {}, notInstalled: async () => false, quit,
    });
    const r: Release = { version: '9.9.9', notes: '', async install(_p, closing) { await closing?.(); throw new Error('installer refused'); } };
    await (ui as unknown as { install(r: Release, bar: HTMLElement, row: HTMLElement): Promise<void> }).install(r, document.createElement('div'), document.createElement('div'));
    const w = document.querySelector('dialog.update-restart')!;
    const buttons = [...w.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons).toEqual(['Close Chemweave']);
    w.querySelector('button')!.click();
    expect(quit).toHaveBeenCalledOnce();
    expect(w.isConnected).toBe(true);
  });
});

describe('the order of things at start', () => {
  it('the safety nets start only once the kept tabs are open again, told when they were kept', async () => {
    const steps: string[] = [];
    const g = gate<number | null>();
    const done = startAfterReopen(g.opened, async (made) => { steps.push(`start ${made}`); });
    await Promise.resolve();
    expect(steps).toEqual([]);
    g.open(1234);
    g.open(5678);
    await done;
    expect(steps).toEqual(['start 1234']);
  });

  it('copies left by the run that kept the tabs aren’t offered at that start; later ones are', async () => {
    const store = memoryStore();
    // (both stopped long enough ago to count as stopped)
    const put = (session: string, started: number) => store.put(`recovery/${session}/session.json`, bytes(JSON.stringify({ session, started, beat: Date.now() - 600_000, tabs: [{ id: 1, name: 'x.cdxml', mode: 'drawing', path: null, stamp: null, file: 'tab-1.cdxml', copied: started }] })));
    const now = Date.now() - 900_000;
    await put('closing', now - 60_000);
    await put('later', now + 1000);
    const { ws } = workspace();
    const k = new Keeper({ ws, prefs: () => DEFAULT_KEEP, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store);
    await k.start(now);
    await k.end();
    expect(offered).toEqual([['later']]);
    // (still in Recover Unsaved Work, not offered again at start)
    expect(JSON.parse(text(await store.get('recovery/closing/session.json'))).offered).toBe(true);
  });
});

describe('saving', () => {
  it('AutoSave leaves RTF and OpenDocument files alone (they keep structures only as pictures)', () => {
    const a = workspace();
    const d = a.ws.newDocument();
    for (const [name, on] of [['r.rtf', false], ['o.odt', false], ['w.docx', true]] as const) {
      d.name = name;
      d.ref = { kind: 'path', path: `/w/${name}` };
      expect(a.ws.canAutoSave(d)).toBe(on);
    }
  });

  it('reloading a file that has been damaged since opens it as a new drawing, never saving over it', async () => {
    const whole = '<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.40"><page id="500"><fragment id="1"><n id="2" p="10 10"/><n id="3" p="30 10"/><n id="4" p="50 10"/></fragment></page></CDXML>';
    const cut = whole.slice(0, whole.indexOf('<n id="4"') + 12);
    const a = workspace({ damagedFile: async () => 'open' });
    disk.set('/w/d.cdxml', { data: bytes(whole), modified: 50 });
    await a.ws.openBytes(bytes(whole), 'd.cdxml', { kind: 'path', path: '/w/d.cdxml' });
    const t = a.ws.active;
    const n = await a.ws.openAs(bytes(cut), t.name, { name: t.name, ref: t.ref, dirty: false, stamp: null, replace: t });
    expect(n?.ref.kind).toBe('none');
    expect(n?.name).toMatch(/Recovered/);
  });
});

describe('comparing paths', () => {
  it('as Windows and macOS do, and as Linux does', () => {
    expect(samePath('C:\\Work\\A.cdxml', 'c:/work/a.cdxml', true)).toBe(true);
    expect(samePath('/Users/jdoe/A.cdxml', '/users/jdoe/a.cdxml', true)).toBe(true);
    expect(samePath('/home/jdoe/A.cdxml', '/home/jdoe/a.cdxml', false)).toBe(false);
    expect(samePath('/home/jdoe/a.cdxml', '/home/jdoe/a.cdxml/', false)).toBe(true);
    expect(pathKey('C:\\Work\\A.cdxml', false)).toBe('c:/work/a.cdxml');
    expect(pathsIgnoreCase('Mozilla/5.0 (Windows NT 10.0)')).toBe(true);
    expect(pathsIgnoreCase('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe(true);
    expect(pathsIgnoreCase('Mozilla/5.0 (X11; Linux x86_64)')).toBe(false);
  });
});
