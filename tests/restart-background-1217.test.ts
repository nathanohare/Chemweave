// @vitest-environment jsdom
//
// The first start after an update opens the tabs that were open behind the tab showing: none is
// made the tab showing in turn (drawn, recalculated and analyzed) as it opens; only the tab that
// was showing is shown, once, at the end (batch 1217).

import { describe, it, expect, vi, beforeEach } from 'vitest';

// a pretend disk for the desktop app's file commands, with change times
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
vi.mock('../src/ui/ask', () => ({ ask: vi.fn(async () => true) }));

import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';
import { writeCdxml } from '../src/io/cdxml-write';
import { newDocument, type DocText } from '../src/document/document';
import { memoryStore } from '../src/keep/store';
import { keepForRestart, reopenAfterRestart, type RestartHooks } from '../src/keep/restart';

const measure = (t: string, s: number) => t.length * s * 0.5;
const bytes = (s: string) => new TextEncoder().encode(s);

function workspace(over: Partial<WorkspaceHooks> = {}) {
  const host = new Doc();
  const entered: { tab: Tab; opened: boolean }[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: (tab, opened) => entered.push({ tab, opened }), changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    // a document as its text, as JSON (Word's format isn't what these tests are about)
    documents: {
      read: async (b) => ({ doc: JSON.parse(new TextDecoder().decode(b)) as DocText, warnings: [] }),
      write: async (d) => bytes(JSON.stringify(d)),
    },
    ...over,
  };
  return { host, ws: new Workspace(host, hooks), entered };
}

function drawing(atoms: number): Uint8Array {
  const d = new Doc();
  d.bulk(() => { for (let i = 0; i < atoms; i++) d.addAtom(i * 14, 0, 6); });
  return bytes(writeCdxml(d, { name: 'x.cdxml', textMeasure: measure }));
}

const view = (scale: number) => ({ view: { scale, ox: 10 * scale, oy: 5 }, fitted: false });
const hooks = (live = view(2)): RestartHooks => ({ liveView: () => live });

beforeEach(() => { disk.clear(); });

describe('reopening the tabs after an update', () => {
  it('opens each tab behind the one showing, and shows only the tab that was showing', async () => {
    const store = memoryStore();
    const a = workspace();
    for (const [n, k] of [['one', 1], ['two', 2], ['three', 3]] as const) {
      disk.set(`/w/${n}.cdxml`, { data: drawing(k), modified: 50 });
      await a.ws.openBytes(drawing(k), `${n}.cdxml`, { kind: 'path', path: `/w/${n}.cdxml` });
    }
    // an unsaved new drawing too, reopened from its copy
    a.ws.newDrawing();
    a.host.edit('draw', () => { a.host.addAtom(0, 0); });
    a.ws.noteChange();
    a.ws.activate(a.ws.tabs[1]);
    expect(await keepForRestart(a.ws, store, hooks())).toEqual([]);

    // the app starts again with its one new drawing
    const b = workspace();
    const r = await reopenAfterRestart(b.ws, store, hooks());
    expect(r?.opened).toBe(4);
    const tabs = b.ws.tabs;
    expect(tabs.map((t) => t.name.replace(/ \d+\./, ' n.'))).toEqual(['one.cdxml', 'two.cdxml', 'three.cdxml', 'Canvas n.cdxml']);
    expect(b.ws.active).toBe(tabs[1]);
    // the tabs reopened came to the front once in all: the one showing, at the end
    expect(b.entered.filter((e) => tabs.includes(e.tab)).map((e) => tabs.indexOf(e.tab))).toEqual([1]);
    // each tab has its own drawing
    expect(tabs.map((t) => b.ws.docOf(t).atoms.size)).toEqual([1, 2, 3, 1]);
  });

  it('opens a document and its other window behind too, and the untouched new tab goes', async () => {
    const store = memoryStore();
    const a = workspace();
    disk.set('/w/one.cdxml', { data: drawing(1), modified: 50 });
    await a.ws.openBytes(drawing(1), 'one.cdxml', { kind: 'path', path: '/w/one.cdxml' });
    const text = bytes(JSON.stringify(newDocument()));
    disk.set('/w/notes.docx', { data: text, modified: 50 });
    await a.ws.openBytes(text, 'notes.docx', { kind: 'path', path: '/w/notes.docx' });
    const doc = a.ws.active;
    expect(doc.mode).toBe('document');
    a.ws.newWindow();
    a.ws.activate(a.ws.tabs.find((t) => t.name === 'one.cdxml')!);
    expect(await keepForRestart(a.ws, store, hooks())).toEqual([]);

    const b = workspace();
    const spare = b.ws.active;
    const r = await reopenAfterRestart(b.ws, store, hooks());
    expect(r?.opened).toBe(3);
    const tabs = b.ws.tabs;
    // (the new, untouched tab the app started with is gone)
    expect(tabs.includes(spare)).toBe(false);
    expect(tabs.map((t) => t.mode)).toEqual(['drawing', 'document', 'document']);
    expect(tabs[2].windowOf).toBe(tabs[1]);
    expect(b.ws.active).toBe(tabs[0]);
    // only the tab that was showing came to the front, once
    expect(b.entered.filter((e) => tabs.includes(e.tab)).map((e) => tabs.indexOf(e.tab))).toEqual([0]);
  });

  it('leaves a file already open where it is when it is opened behind the tab showing', async () => {
    const w = workspace();
    for (const n of ['one', 'two']) {
      disk.set(`/w/${n}.cdxml`, { data: drawing(1), modified: 50 });
      await w.ws.openBytes(drawing(1), `${n}.cdxml`, { kind: 'path', path: `/w/${n}.cdxml` });
    }
    const showing = w.ws.active;
    expect(showing.name).toBe('two.cdxml');
    const before = w.entered.length;
    expect(await w.ws.openBytes(drawing(1), 'one.cdxml', { kind: 'path', path: '/w/one.cdxml' }, 'one.cdxml', null, { behind: true })).toBe(true);
    expect(w.ws.active).toBe(showing);
    expect(w.entered.length).toBe(before);
    // (opened in front, as File ▸ Open does, it comes to the front)
    await w.ws.openBytes(drawing(1), 'one.cdxml', { kind: 'path', path: '/w/one.cdxml' });
    expect(w.ws.active.name).toBe('one.cdxml');
  });

  it('keeps the new tab it started with when it was saved while the tabs reopened', async () => {
    for (const saved of [false, true]) {
      const w = workspace();
      const spare = w.ws.spareShowing()!;
      expect(spare).toBeTruthy();
      const changes = spare.changes;
      disk.set('/w/one.cdxml', { data: drawing(1), modified: 50 });
      await w.ws.openBytes(drawing(1), 'one.cdxml', { kind: 'path', path: '/w/one.cdxml' }, 'one.cdxml', null, { behind: true });
      w.ws.activate(w.ws.tabs.find((t) => t.name === 'one.cdxml')!);
      // (Save, as writeOnce leaves it: a file and its name, the change count as it was)
      if (saved) { spare.ref = { kind: 'path', path: '/w/kept.cdxml' }; spare.name = 'kept.cdxml'; }
      expect(w.ws.dropUntouched(spare, changes), `saved: ${saved}`).toBe(!saved);
      expect(w.ws.tabs.includes(spare)).toBe(saved);
    }
  });
});
