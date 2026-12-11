// @vitest-environment jsdom
//
// Batch 935, the app shell's low-severity fixes (the tabs): closing the tab that owns a document
// while it is being saved, a file reloaded behind the tab showing, and the message after opening a
// drawing. Every file here is built in the test; the disk is a map.

import { afterEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, { data: Uint8Array; modified: number }>();
let clock = 1;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    const a = args as Record<string, string>;
    const put = (path: string, data: Uint8Array) => disk.set(path, { data, modified: ++clock });
    if (cmd === 'write_text_file') { put(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'write_binary_file') { put(decodeURIComponent(opts!.headers.path), args as Uint8Array); return; }
    if (cmd === 'file_stamp') { const f = disk.get(a.path); return f ? { modified: f.modified, size: f.data.length } : null; }
    if (cmd === 'path_exists') return disk.has(a.path);
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

const measure = (t: string, s: number) => t.length * s * 0.5;

function workspace(over: Partial<WorkspaceHooks> = {}) {
  const flashes: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m: string) => { flashes.push(m); },
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1, 2, 3]) },
    ...over,
  };
  return { ws: new Workspace(new Doc(), hooks), flashes };
}

/** A CDXML drawing with one atom, no bond, no text and no arrow. */
function oneAtom(): Uint8Array {
  const d = new Doc();
  d.edit('draw', () => d.addAtom(10, 10));
  return new TextEncoder().encode(writeCdxml(d, { name: 'one.cdxml', textMeasure: measure }));
}

afterEach(() => { disk.clear(); });

describe('Close ▸ the tab owning a document closed while it is being saved', () => {
  it('leaves the other window saved, with the stamp of the save', { timeout: 5000 }, async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { ws } = workspace({ documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => { await gate; return new Uint8Array([1, 2, 3]); } } });
    const main = ws.newDocument();
    Object.assign(main, { ref: { kind: 'path', path: '/docs/report.docx' }, name: 'report.docx' });
    const other = ws.newWindow()!;
    main.document!.ed.type('Hello');
    ws.noteChange(main);
    expect(other.dirty).toBe(true);
    const saving = ws.save(main);
    await new Promise((r) => setTimeout(r, 0));
    const closing = ws.close(main);
    release();
    expect(await saving).toBe(true);
    expect(await closing).toBe(true);
    expect(ws.tabs).toContain(other);
    expect(other.windowOf).toBeNull();
    expect(other.dirty).toBe(false);
    const f = disk.get('/docs/report.docx')!;
    expect(other.stamp).toEqual({ modified: f.modified, size: f.data.length });
  });
});

describe('Close ▸ a save that never ends, and closing twice', () => {
  it('closes the tab owning a document once the wait for its save runs out', { timeout: 5000 }, async () => {
    const { ws } = workspace({ documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: () => new Promise<Uint8Array>(() => {}) } });
    (ws as unknown as { closeWait: number }).closeWait = 20;
    const main = ws.newDocument();
    Object.assign(main, { ref: { kind: 'path', path: '/docs/report.docx' }, name: 'report.docx' });
    const other = ws.newWindow()!;
    main.document!.ed.type('Hello');
    ws.noteChange(main);
    void ws.save(main);
    await new Promise((r) => setTimeout(r, 0));
    expect(await ws.close(main)).toBe(true);
    expect(ws.tabs).not.toContain(main);
    expect(ws.tabs).toContain(other);
    expect(other.windowOf).toBeNull();
  });

  it('closing a tab again while it is closing asks once and closes it once', async () => {
    const closing = vi.fn(), dropped = vi.fn();
    const { ws } = workspace({ closing, dropped });
    const main = ws.newDocument();
    const other = ws.newWindow()!;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing.set(main, gate);
    const a = ws.close(main), b = ws.close(main);
    release();
    expect(await a).toBe(true);
    expect(await b).toBe(true);
    expect(closing).toHaveBeenCalledTimes(1);
    expect(dropped.mock.calls.filter(([t]) => t === main)).toHaveLength(1);
    expect(ws.tabs).toContain(other);
  });
});

describe('Reload ▸ a file reloaded from disk behind the tab showing', () => {
  it('stays behind it, and an untouched new canvas showing stays open', async () => {
    const { ws } = workspace();
    expect(await ws.openBytes(oneAtom(), 'one.cdxml', { kind: 'path', path: '/files/one.cdxml' })).toBe(true);
    const old = ws.active;
    const blank = ws.newDrawing();
    expect(ws.active).toBe(blank);
    const t = await ws.openAs(oneAtom(), 'one.cdxml', { name: 'one.cdxml', ref: { kind: 'path', path: '/files/one.cdxml' }, dirty: false, stamp: null, replace: old, behind: true } as never);
    expect(t).not.toBeNull();
    expect(ws.tabs).not.toContain(old);
    expect(ws.tabs).toContain(t);
    expect(ws.tabs).toContain(blank);
    expect(ws.active).toBe(blank);
  });

  it('opens the new copy without leaving the tab showing, so its typing and views are kept', async () => {
    const leave = vi.fn(), enter = vi.fn();
    const { ws } = workspace({ leave, enter });
    await ws.openBytes(oneAtom(), 'one.cdxml', { kind: 'path', path: '/files/one.cdxml' });
    const old = ws.active;
    const shown = ws.newDocument();
    leave.mockClear(); enter.mockClear();
    const t = await ws.openAs(oneAtom(), 'one.cdxml', { name: 'one.cdxml', ref: { kind: 'path', path: '/files/one.cdxml' }, dirty: false, stamp: null, replace: old, behind: true } as never);
    expect(t).not.toBeNull();
    expect(ws.active).toBe(shown);
    expect(leave).not.toHaveBeenCalled();
    expect(enter).not.toHaveBeenCalled();
    expect(ws.tabs.indexOf(t!)).toBe(0);
    // (shown later, it shows the copy read from disk)
    ws.activate(t!);
    expect(ws.docOf(t!).atoms.size).toBe(1);
  });

  it('the tab showing reloaded still shows the new copy', async () => {
    const { ws } = workspace();
    await ws.openBytes(oneAtom(), 'one.cdxml', { kind: 'path', path: '/files/one.cdxml' });
    const old = ws.active;
    const t = await ws.openAs(oneAtom(), 'one.cdxml', { name: 'one.cdxml', ref: { kind: 'path', path: '/files/one.cdxml' }, dirty: false, stamp: null, replace: old, behind: true } as never);
    expect(ws.active).toBe(t);
  });
});

describe('Open ▸ the message after opening a drawing', () => {
  it('says "1 atom" and "0 bonds", each count with its own singular or plural', async () => {
    const { ws, flashes } = workspace();
    await ws.openBytes(oneAtom(), 'one.cdxml', { kind: 'path', path: '/files/one.cdxml' });
    const said = flashes.find((m) => m.startsWith('Opened one.cdxml'))!;
    expect(said).toContain('1 atom,');
    expect(said).toContain('0 bonds');
    expect(said).toContain('0 captions');
    expect(said).not.toContain('1 atoms');
  });

  it('says each count singular or plural in the other open message and in Drawing size too', async () => {
    const wsm = await import('../src/workspace') as unknown as { counted(n: number, noun: string, grouped?: boolean): string; drawingCounts(s: object): string };
    expect(wsm.drawingCounts({ atoms: 1, bonds: 1, captions: 1, arrows: 2 })).toBe('1 atom, 1 bond, 1 caption, 2 arrows');
    expect(wsm.counted(1, 'caption', true)).toBe('1 caption');
    expect(wsm.counted(1234, 'atom', true)).toBe(`${(1234).toLocaleString()} atoms`);
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8');
    expect(main).toContain('flash(`Opened ${name}: ${drawingCounts(stats)}');
    expect(main).toContain("<tr><th>Drawing size</th><td>${[counted(doc.atoms.size, 'atom', true), counted(doc.bonds.size, 'bond', true), counted(doc.captions.size, 'caption', true)].join(', ')}</td></tr>");
    expect(main).not.toMatch(/\$\{stats\.atoms\} atoms|toLocaleString\(\)\} atoms/);
  });
});
