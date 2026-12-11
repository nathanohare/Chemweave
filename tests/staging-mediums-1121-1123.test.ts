// @vitest-environment jsdom
//
// The high and medium findings from the outside reviews of the staging changes for a file reloaded
// in place, Paste after a refused copy, deleting atoms and the Energy Diagram's paste (each describe
// says which). Every drawing, document and file here is built in the test; the disk is a map.

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async () => { throw new Error('no disk here'); },
}));

import { docMode } from './doc-mode-harness';
import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';
import { splitPasteLine, energyNumber } from '../src/ui/energy-dialog';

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

/** A CDXML drawing with one atom. */
function oneAtom(): Uint8Array {
  const d = new Doc();
  d.edit('draw', () => d.addAtom(10, 10));
  return new TextEncoder().encode(writeCdxml(d, { name: 'one.cdxml', textMeasure: measure }));
}

const reloadOf = (ws: Workspace, old: Tab, name: string, bytes: Uint8Array) =>
  ws.openAs(bytes, name, { name, ref: { kind: 'path', path: '/files/' + name }, dirty: false, stamp: null, replace: old, behind: true });

describe('Reload ▸ another window of the document showing', () => {
  it('shows the reloaded document in the window showing, so what is typed there is saved', async () => {
    const enter = vi.fn(), leave = vi.fn();
    const { ws } = workspace({ enter, leave });
    const main = ws.newDocument();
    Object.assign(main, { ref: { kind: 'path', path: '/files/report.docx' }, name: 'report.docx' });
    const other = ws.newWindow()!;
    ws.activate(other);
    expect(ws.active).toBe(other);
    enter.mockClear();
    let leftWith: unknown = null;
    leave.mockImplementation((w: Tab) => { leftWith = w.document; });
    const before = other.document;
    const t = await reloadOf(ws, main, 'report.docx', new Uint8Array([80, 75, 3, 4]));
    expect(t).not.toBeNull();
    expect(ws.active).toBe(other);
    expect(other.windowOf).toBe(t);
    expect(other.document).toBe(t!.document);
    // (the window is shown again with the new copy: Document mode takes its new file)
    expect(enter).toHaveBeenCalledWith(other, false);
    // (left first, while it still had the old copy: Read Mode, Find and typing end there)
    expect(leftWith).toBe(before);
  });

  it('is not reloaded while a structure for a figure is drawn in the document showing', async () => {
    let drawing = true;
    const { ws } = workspace({ drawingStructure: () => drawing });
    const main = ws.newDocument();
    Object.assign(main, { ref: { kind: 'path', path: '/files/report.docx' }, name: 'report.docx' });
    const other = ws.newWindow()!;
    ws.activate(other);
    expect(ws.drawnOver(main)).toBe(true);
    expect(await reloadOf(ws, main, 'report.docx', new Uint8Array([80, 75, 3, 4]))).toBeNull();
    expect(ws.tabs).toContain(main);
    drawing = false;
    expect(ws.drawnOver(main)).toBe(false);
  });
});

describe('Reload ▸ the split screen canvas beside a document', () => {
  async function split(over: Partial<WorkspaceHooks> = {}) {
    const { ws, flashes } = workspace(over);
    await ws.openBytes(oneAtom(), 'one.cdxml', { kind: 'path', path: '/files/one.cdxml' });
    const canvas = ws.active;
    const words = ws.newDocument();
    ws.setSplit({ left: canvas, right: words });
    expect(ws.active).toBe(words);
    expect(ws.pane).toBe(canvas);
    return { ws, flashes, canvas, words };
  }

  it('draws the reloaded canvas beside the document showing', async () => {
    const paneEntered = vi.fn();
    const { ws, canvas, words } = await split({ paneEntered });
    const t = await reloadOf(ws, canvas, 'one.cdxml', oneAtom());
    expect(t).not.toBeNull();
    expect(ws.active).toBe(words);
    expect(ws.pane).toBe(t);
    expect(paneEntered).toHaveBeenCalledWith(t);
  });

  it('is not replaced while a structure for a figure is drawn in its place', async () => {
    const { ws, canvas } = await split();
    // (as drawing a figure's structure does: the canvas waits aside, the app's document holds the figure)
    ws.aside = new Doc();
    expect(ws.drawnOver(canvas)).toBe(true);
    const t = await reloadOf(ws, canvas, 'one.cdxml', oneAtom());
    expect(t).toBeNull();
    expect(ws.tabs).toContain(canvas);
    expect(ws.pane).toBe(canvas);
    ws.aside = null;
    expect(ws.drawnOver(canvas)).toBe(false);
  });
});

describe('Paste in a document ▸ after a copy the browser would not take', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('pastes the drawing copied, not the document text still on the clipboard', async () => {
    const drawing = { atoms: [{ id: 1, x: 0, y: 0, element: 6 }], bonds: [], captions: [], arrows: [], shapes: [] };
    const { dm, f } = await docMode({}, {
      copyRefused: () => true,
      readPaste: async () => ({ drawing }),
    });
    // (the document's own earlier copy: its text is what the clipboard still holds)
    (dm as unknown as { clip: unknown }).clip = { text: 'Hello', runs: [{ text: 'Hello' }], paras: undefined, objects: {}, references: undefined, from: 'x' };
    const data = { getData: (k: string) => (k === 'text/plain' ? 'Hello' : '') };
    const e = new Event('paste', { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(e, 'clipboardData', { value: data });
    await dm.paste(e);
    const kinds = Object.values(f.t.objects).map((o) => o.kind);
    expect(kinds).toContain('drawing');
    expect(f.t.runs.map((r) => r.text).join('')).not.toContain('Hello');
  });
});

describe('Delete ▸ two atoms of one structure in one change', () => {
  const LOOK = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;

  it('names the largest piece left, beyond the other atom deleted', () => {
    const doc = new Doc();
    const a: number[] = [];
    let arrow = 0;
    doc.edit('build', () => {
      // A-B-C-D-E-F-G
      for (let i = 0; i < 7; i++) a.push(doc.addAtom(i * 14.4, 0, 6).id);
      for (let i = 0; i + 1 < 7; i++) doc.addBond(a[i], a[i + 1], 1);
      arrow = doc.addArrow({ ...LOOK, tail: { x: 120, y: 0 }, head: { x: 180, y: 0 }, step: { reactants: ['a' + a[1]], products: [], above: [], below: [], manual: true } }).id;
    });
    // B and D go: A, C and E-F-G are left; the largest is E-F-G, named by its lowest id, E
    doc.edit('Delete', () => { doc.removeAtom(a[1]); doc.removeAtom(a[3]); });
    expect(doc.arrows.get(arrow)!.step!.reactants).toEqual(['a' + a[4]]);
  });
});

describe('Energy Diagram ▸ pasting a decimal-comma value with a unit', () => {
  it('keeps "0,1 Eh" as one value, not the cells 0 and 1 Eh', () => {
    expect(splitPasteLine('0,1 Eh')).toEqual(['0,1 Eh']);
    expect(energyNumber('0,1 Eh')).toBeCloseTo(0.1, 10);
    expect(splitPasteLine('−1,5 kcal/mol*')).toEqual(['−1,5 kcal/mol*']);
    // (a name and a value still split at the comma)
    expect(splitPasteLine('A1,5 kcal/mol')).toEqual(['A1', '5 kcal/mol']);
  });
});

describe('Paste in a sheet or document ▸ the drawing the browser would not take comes first', () => {
  const nav = navigator as unknown as { clipboard?: unknown };
  const realClip = nav.clipboard;
  const g = globalThis as unknown as { ClipboardItem?: unknown; Path2D?: unknown };
  const realItem = g.ClipboardItem;
  afterEach(async () => {
    (await import('../src/io/clipboard')).forgetCopy();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
    g.ClipboardItem = realItem;
  });

  it('gives the refused drawing to the document and sheet readers, before the clipboard text', async () => {
    const clip = await import('../src/io/clipboard');
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => { throw new Error('NotAllowedError'); } } });
    g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    const d = new Doc();
    d.edit('Draw', () => { const a = d.addAtom(100, 100).id, b = d.addAtom(112.5, 92.8).id; d.addBond(a, b); });
    expect(await clip.copyDrawing(d, null)).toMatch(/would not take the picture/);
    expect(clip.copyWasRefused()).toBe(true);
    expect(clip.refusedCopyDrawing()?.atoms.size).toBe(2);
    clip.forgetCopy();
    expect(clip.copyWasRefused()).toBe(false);
    expect(clip.refusedCopyDrawing()).toBeNull();
    // (the document's and sheet's readers ask for it before they read the clipboard's text)
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8');
    for (const fn of ['async function readDocPaste(', 'async function readCells(']) {
      const body = main.slice(main.indexOf(fn), main.indexOf('\n}\n', main.indexOf(fn)));
      expect(body.indexOf('refusedCopyDrawing()')).toBeGreaterThan(0);
      expect(body.indexOf('refusedCopyDrawing()')).toBeLessThan(body.indexOf('nativeClipboard'));
    }
  });
});
