// @vitest-environment jsdom
//
// A table moved on the Canvas past or onto a structure leaves the structure where it is: only a structure dragged onto
// a table goes into a cell (coordinators #2301). Structures: benzene rings drawn as six atoms, and ethane as two.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { emptyTable } from '../src/table';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { POINTS } from '../src/editor/arrange';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { tableContents } from '../src/editor/table-figs';

window.requestAnimationFrame = () => 0;
// (no canvas in the test page: text is measured as five points a character)
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };

function setup(doc = new Doc()) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  const ev = (type: string, p: { x: number; y: number }, o: PointerEventInit = {}) => {
    const s = r.toScreen(p);
    overlay.dispatchEvent(new PointerEvent(type, { clientX: s.x, clientY: s.y, bubbles: true, pointerType: 'mouse', ...o }));
  };
  return { doc, ed, r, overlay, ev };
}

type Page = ReturnType<typeof setup>;

/** A 3 × 3 table with its corner at `at`. */
function addTable({ doc, r }: Page, at: { x: number; y: number }): number {
  let id = 0;
  const t = { ...emptyTable(3, 3, 60) };
  const lay = r.tableLayout(t);
  doc.edit('Table', () => { id = doc.addShape({ kind: 'table', x1: at.x, y1: at.y, x2: at.x + lay.width, y2: at.y + lay.height, table: t }).id; });
  return id;
}

/** Ethane with its middle at `at`. */
function addEthane(doc: Doc, at: { x: number; y: number }): number[] {
  const half = doc.style.bondLength / 2, ids: number[] = [];
  doc.edit('Draw', () => {
    ids.push(doc.addAtom(at.x - half, at.y, 6).id, doc.addAtom(at.x + half, at.y, 6).id);
    doc.addBond(ids[0], ids[1], 1);
  });
  return ids;
}

const places = (doc: Doc, ids: number[]) => ids.map((id) => [doc.atoms.get(id)!.x, doc.atoms.get(id)!.y]);
const rooms = (doc: Doc, tid: number) => doc.shapes.get(tid)!.table!.rows.flat().filter((c) => c.fig).length;
const mid = (doc: Doc, ids: number[]) => { const p = places(doc, ids); return { x: (p[0][0] + p[1][0]) / 2, y: (p[0][1] + p[1][1]) / 2 }; };

/** The middle of a cell on the page. */
function cellAt({ doc, r }: Page, tid: number, row: number, col: number) {
  const s = doc.shapes.get(tid)!, lay = r.tableLayout(s.table!);
  return { x: s.x1 + (lay.xs[col] + lay.xs[col + 1]) / 2, y: s.y1 + (lay.ys[row] + lay.ys[row + 1]) / 2 };
}

/** Press at `from`, move in steps of 4 points, let go at `to` (Alt: no snapping). */
function drag({ ev }: Page, from: { x: number; y: number }, to: { x: number; y: number }, o: PointerEventInit = {}) {
  const keys = { altKey: true, ...o };
  ev('pointermove', from, keys);
  ev('pointerdown', from, { ...keys, button: 0, buttons: 1 });
  const n = Math.ceil(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) / 4);
  for (let i = 1; i <= n; i++) ev('pointermove', { x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n }, { ...keys, buttons: 1 });
  ev('pointerup', to, { ...keys, button: 0 });
}

const by = (p: { x: number; y: number }, dx: number, dy: number) => ({ x: p.x + dx, y: p.y + dy });

describe('a table dragged over a structure', () => {
  it('passes over it without picking it up', () => {
    const page = setup(), { doc, ed } = page;
    const tid = addTable(page, { x: 100, y: 300 });
    const ids = addEthane(doc, { x: 190, y: 200 }), was = places(doc, ids);
    ed.sel.shapes.add(tid);
    const from = cellAt(page, tid, 2, 2);
    drag(page, from, by(from, 0, -250));
    expect(doc.shapes.get(tid)!.y1).toBeCloseTo(50, 3);
    expect(places(doc, ids)).toEqual(was);
    expect(rooms(doc, tid)).toBe(0);
  });

  it('left lying over it, still holds nothing after other changes, a nudge, a copy or a save', () => {
    const page = setup(), { doc, ed } = page;
    const tid = addTable(page, { x: 100, y: 300 });
    const c = cellAt(page, tid, 1, 1), ids = addEthane(doc, by(c, 0, -150)), was = places(doc, ids);
    ed.sel.shapes.add(tid);
    const from = cellAt(page, tid, 2, 2);
    drag(page, from, by(from, 0, -150));
    expect(places(doc, ids)).toEqual(was);
    // an atom drawn elsewhere, and the structure given a color
    addEthane(doc, { x: 600, y: 600 });
    doc.edit('Color', () => { for (const id of ids) doc.updateAtom(id, { color: '#ff0000' }); });
    expect(rooms(doc, tid)).toBe(0);
    // the arrow keys
    ed.sel = { ...ed.sel, atoms: new Set(), bonds: new Set(), shapes: new Set([tid]) };
    doc.edit('Nudge', () => (ed as unknown as { moveSelection(x: number, y: number): void }).moveSelection(3, 0));
    expect(places(doc, ids)).toEqual(was);
    expect(rooms(doc, tid)).toBe(0);
    // saved and opened again
    const back = readCdxml(writeCdxml(doc)).doc;
    const s = [...back.shapes.values()].find((x) => x.kind === 'table')!;
    expect(back.atoms.size).toBe(4);
    expect(tableContents(back, s, (t) => page.r.tableLayout(t))).toEqual([]);
    // both moved together
    ed.sel = { ...ed.sel, atoms: new Set(ids), shapes: new Set([tid]) };
    doc.edit('Nudge', () => (ed as unknown as { moveSelection(x: number, y: number): void }).moveSelection(5, 0));
    expect(rooms(doc, tid)).toBe(0);
  });

  it('keeps the structures its own cells hold, and only those', () => {
    const page = setup(), { doc, ed } = page;
    const tid = addTable(page, { x: 100, y: 300 });
    const own = addEthane(doc, { x: 500, y: 500 });
    ed.sel.atoms = new Set(own);
    drag(page, mid(doc, own), cellAt(page, tid, 1, 1));
    expect(rooms(doc, tid)).toBe(1);
    // the held one's cell goes over another structure, off its room
    const other = addEthane(doc, by(mid(doc, own), 12, -100)), was = places(doc, other), at = mid(doc, own);
    ed.sel = { ...ed.sel, atoms: new Set(), bonds: new Set(), shapes: new Set([tid]) };
    const from = cellAt(page, tid, 2, 2);
    drag(page, from, by(from, 0, -100));
    expect(places(doc, other)).toEqual(was);
    expect(mid(doc, own).y).toBeCloseTo(at.y - 100, 3);
    addEthane(doc, { x: 700, y: 700 });
    expect(places(doc, other)).toEqual(was);
    expect([...tableContents(doc, doc.shapes.get(tid)!, (t) => page.r.tableLayout(t))].sort()).toEqual([...own].sort());
  });
});

describe('a structure dragged onto a table', () => {
  it('goes into the cell, in one undo step', () => {
    const page = setup(), { doc, ed } = page;
    const ids = addEthane(doc, { x: 190, y: 200 });
    const tid = addTable(page, { x: 100, y: 300 });
    ed.sel.atoms = new Set(ids);
    drag(page, mid(doc, ids), cellAt(page, tid, 1, 1));
    expect(rooms(doc, tid)).toBe(1);
    doc.undo();
    expect(rooms(doc, tid)).toBe(0);
    expect(mid(doc, ids).y).toBeCloseTo(200, 3);
  });
});

describe('a structure a table was left lying over', () => {
  it('goes into the cell once it is dragged itself, and stays loose when both are scaled', () => {
    const page = setup(), { doc, ed } = page;
    const tid = addTable(page, { x: 100, y: 300 });
    const ids = addEthane(doc, by(cellAt(page, tid, 1, 1), 0, -150));
    ed.sel.shapes.add(tid);
    const from = cellAt(page, tid, 2, 2);
    drag(page, from, by(from, 0, -150));
    ed.sel = { ...ed.sel, atoms: new Set(ids), shapes: new Set([tid]) };
    ed.scaleSelection(1.1);
    expect(rooms(doc, tid)).toBe(0);
    ed.sel = { ...ed.sel, atoms: new Set(ids), bonds: new Set(), shapes: new Set() };
    drag(page, mid(doc, ids), by(mid(doc, ids), 6, 0));
    expect(rooms(doc, tid)).toBe(1);
  });
});

describe('a table whose cell holds a structure in a file with no room noted for it', () => {
  it('takes the structure along when it is moved', () => {
    const page = setup(), { doc, ed } = page;
    const ids = addEthane(doc, { x: 190, y: 200 });
    const tid = addTable(page, { x: 100, y: 300 });
    ed.sel.atoms = new Set(ids);
    drag(page, mid(doc, ids), cellAt(page, tid, 1, 1));
    // as another program writes it: the table's cells, without this program's tag
    const xml = writeCdxml(doc).replace(/<objecttag [^>]*Chem Illustrator table[^>]*\/>|<objecttag [^>]*Chem Illustrator table[^>]*>[\s\S]*?<\/objecttag>/g, '');
    expect(xml).not.toContain('Chem Illustrator table');
    const read = readCdxml(xml).doc, p2 = setup(read);
    const t2 = [...read.shapes.values()].find((x) => x.kind === 'table')!.id, atoms = [...read.atoms.keys()], was = places(read, atoms);
    p2.ed.sel.shapes.add(t2);
    const from = cellAt(p2, t2, 2, 2);
    drag(p2, from, by(from, 0, 40));
    expect(mid(read, atoms).y).toBeCloseTo((was[0][1] + was[1][1]) / 2 + 40, 0);
    expect(rooms(read, t2)).toBe(1);
  });
});

describe('a diagram dragged past a structure', () => {
  it('leaves it where it is', () => {
    const page = setup(), { doc, ed } = page;
    const frame = doc.edit('Diagram', () => putDiagram(doc, POINTS, newDiagram('honeycomb', 'A\nB\nC'), { x: 100, y: 400 }));
    const item = [...doc.shapes.values()].find((s) => s.name === 'Item 2')!;
    const c = { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 };
    const ids = addEthane(doc, by(c, 0, -200)), was = places(doc, ids);
    ed.sel.shapes.add(frame);
    drag(page, by(c, 15, 0), by(c, 15, -400));
    expect(doc.shapes.get(frame)!.y1).toBeCloseTo(0, 0);
    expect(places(doc, ids)).toEqual(was);
  });
});
