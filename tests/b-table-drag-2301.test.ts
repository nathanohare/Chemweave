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
import { diagramContents, newDiagram, putDiagram } from '../src/design/diagrams';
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

/** Select just these. */
function pick({ ed }: Page, atoms: number[], shapes: number[]) {
  ed.sel = { atoms: new Set(atoms), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(shapes) };
}
/** The arrow keys' move. */
const nudge = ({ doc, ed }: Page, dx: number, dy: number) => doc.edit('Nudge', () => (ed as unknown as { moveSelection(x: number, y: number): void }).moveSelection(dx, dy));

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

describe('a table left lying over a structure, one of its cells holding another', () => {
  /** A table whose cell (1, 1) holds ethane, dragged so that cell lies over a second ethane, `off` from the first. */
  function over(off: { x: number; y: number }) {
    const page = setup(), { doc, ed } = page;
    const tid = addTable(page, { x: 100, y: 300 });
    const own = addEthane(doc, { x: 500, y: 500 });
    ed.sel.atoms = new Set(own);
    drag(page, mid(doc, own), cellAt(page, tid, 1, 1));
    const other = addEthane(doc, by(mid(doc, own), off.x, off.y - 100));
    pick(page, [], [tid]);
    const from = cellAt(page, tid, 2, 2);
    drag(page, from, by(from, 0, -100));
    return { ...page, page, tid, own, other, was: places(doc, other) };
  }

  // (beside its room, and right on the structure it holds)
  for (const off of [{ x: 12, y: 0 }, { x: 0.5, y: 0.5 }]) {
    it(`takes only its own along when dragged and nudged again (${off.x}, ${off.y})`, () => {
      const { doc, page, tid, own, other, was } = over(off);
      pick(page, [], [tid]);
      nudge(page, 3, 0);
      const from = cellAt(page, tid, 2, 2), at = mid(doc, own);
      drag(page, from, by(from, 0, 5));
      expect(places(doc, other)).toEqual(was);
      expect(mid(doc, own).y).toBeCloseTo(at.y + 5, 3);
      // and off it again
      drag(page, by(from, 0, 5), by(from, 0, 45));
      expect(places(doc, other)).toEqual(was);
      expect(mid(doc, own).y).toBeCloseTo(at.y + 45, 3);
    });

    it(`doesn't take the other when its own is deleted, dragged out or changed (${off.x}, ${off.y})`, () => {
      const a = over(off);
      a.doc.edit('Delete', () => { for (const id of a.own) a.doc.removeAtom(id); });
      expect(places(a.doc, a.other)).toEqual(a.was);
      expect(rooms(a.doc, a.tid)).toBe(0);
      const b = over(off);
      pick(b.page, b.own, []);
      nudge(b.page, 0, 2000);
      expect(places(b.doc, b.other)).toEqual(b.was);
      expect(rooms(b.doc, b.tid)).toBe(0);
      const c = over(off);
      c.doc.edit('Draw', () => { const p = c.doc.atoms.get(c.own[1])!; c.doc.addBond(c.own[1], c.doc.addAtom(p.x + 7, p.y - 12, 6).id, 1); });
      expect(places(c.doc, c.other)).toEqual(c.was);
      expect(rooms(c.doc, c.tid)).toBe(1);
    });
  }

  it('keeps that after a save, and undoes the drag in one step', () => {
    const { doc, page, tid, own } = over({ x: 0.5, y: 0.5 });
    const back = readCdxml(writeCdxml(doc)).doc, s = [...back.shapes.values()].find((x) => x.kind === 'table')!;
    expect(back.atoms.size).toBe(4);
    expect(tableContents(back, s, (t) => page.r.tableLayout(t))).toHaveLength(2);
    const y = doc.shapes.get(tid)!.y1;
    doc.undo();
    expect(doc.shapes.get(tid)!.y1).toBeCloseTo(y + 100, 3);
    expect([...doc.atoms.values()].some((a) => a.loose)).toBe(false);
    expect(tableContents(doc, doc.shapes.get(tid)!, (t) => page.r.tableLayout(t)).sort()).toEqual([...own].sort());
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

describe('a loose structure under an empty cell', () => {
  function under() {
    const page = setup(), { doc } = page;
    const tid = addTable(page, { x: 100, y: 300 });
    const ids = addEthane(doc, by(cellAt(page, tid, 1, 1), 2, -147));
    pick(page, [], [tid]);
    const from = cellAt(page, tid, 2, 2);
    drag(page, from, by(from, 0, -150));
    return { page, doc, ed: page.ed, tid, ids };
  }

  it('stays loose when a bond is added to it or it is flipped', () => {
    const { page, doc, ed, tid, ids } = under(), was = places(doc, ids);
    doc.edit('Draw', () => { const p = doc.atoms.get(ids[1])!; doc.addBond(ids[1], doc.addAtom(p.x + 7, p.y - 12, 8).id, 1); });
    expect(places(doc, ids)).toEqual(was);
    pick(page, [...doc.atoms.keys()], []);
    ed.flip('h');
    expect(rooms(doc, tid)).toBe(0);
  });

  it('is copied loose with the table, and neither table takes the copy in', () => {
    const { page, doc, tid, ids } = under();
    pick(page, ids, [tid]);
    const from = cellAt(page, tid, 2, 2);
    drag(page, from, by(from, 20, 8), { ctrlKey: true });
    const tables = [...doc.shapes.values()].filter((s) => s.kind === 'table');
    expect(tables).toHaveLength(2);
    expect(doc.atoms.size).toBe(4);
    expect(tables.map((t) => rooms(doc, t.id))).toEqual([0, 0]);
  });

  it('is loose no more once the table is moved away', () => {
    const { page, doc, tid, ids } = under();
    expect(doc.atoms.get(ids[0])!.loose).toBe('table');
    pick(page, [], [tid]);
    nudge(page, 0, 300);
    expect(doc.atoms.get(ids[0])!.loose).toBeUndefined();
  });

  it('is left alone by a table that grows over it', () => {
    const page = setup(), { doc } = page;
    const tid = addTable(page, { x: 100, y: 300 }), s = doc.shapes.get(tid)!;
    const ids = addEthane(doc, { x: cellAt(page, tid, 1, 1).x, y: s.y2 + 4 }), was = places(doc, ids);
    const held = addEthane(doc, { x: 600, y: 600 });
    doc.edit('Draw', () => { const p = doc.atoms.get(held[1])!; doc.addBond(held[1], doc.addAtom(p.x + 7, p.y - 30, 6).id, 1); });
    pick(page, [...doc.atoms.keys()].filter((id) => !ids.includes(id)), []);
    const a = doc.atoms.get(held[0])!;
    drag(page, a, by(cellAt(page, tid, 1, 1), -7, 0));
    expect(rooms(doc, tid)).toBe(1);
    addEthane(doc, { x: 700, y: 700 });
    expect(places(doc, ids)).toEqual(was);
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

  it('and one left lying over it takes it in neither at the next change nor when nudged', () => {
    const page = setup(), { doc } = page;
    const frame = doc.edit('Diagram', () => putDiagram(doc, POINTS, newDiagram('honeycomb', 'A\nB\nC'), { x: 100, y: 400 }));
    const item = [...doc.shapes.values()].find((s) => s.name === 'Item 2')!;
    const c = { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 };
    const ids = addEthane(doc, by(c, 3, -200)), was = places(doc, ids);
    pick(page, [], [frame]);
    drag(page, by(c, 15, 0), by(c, 15, -200));
    addEthane(doc, { x: 900, y: 900 });
    nudge(page, 0, 3);
    expect(places(doc, ids)).toEqual(was);
    // dragged itself, it goes in
    pick(page, ids, []);
    nudge(page, 1, 0);
    expect(doc.shapes.get(frame)!.diagram!.figs).toBeDefined();
  });
});

describe('tables and diagrams lying over each other\'s structures', () => {
  const itemAt = (doc: Doc) => { const s = [...doc.shapes.values()].find((x) => x.name === 'Item 2')!; return { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }; };
  function withDiagram() {
    const page = setup(), { doc } = page;
    const frame = doc.edit('Diagram', () => putDiagram(doc, POINTS, newDiagram('honeycomb', 'A\nB\nC'), { x: 100, y: 600 }));
    return { page, doc, frame };
  }

  it('a diagram keeps its structure when its layout changes', () => {
    const { page, doc, frame } = withDiagram();
    const ids = addEthane(doc, itemAt(doc));
    for (const layout of ['list', 'hierarchy'] as const) {
      const f = doc.shapes.get(frame)!;
      page.ed.putDiagramAt({ ...f.diagram!, layout }, { x: f.x1, y: f.y1 }, frame);
      expect(diagramContents(doc, doc.shapes.get(frame)!).sort()).toEqual([...ids].sort());
    }
  });

  it('a table moved over a structure in a diagram leaves it there', () => {
    const { page, doc, frame } = withDiagram();
    const ids = addEthane(doc, itemAt(doc)), tid = addTable(page, { x: 100, y: 100 }), c = cellAt(page, tid, 1, 1), to = mid(doc, ids);
    pick(page, [], [tid]);
    nudge(page, to.x - c.x, to.y - c.y);
    const was = places(doc, ids);
    addEthane(doc, { x: 1500, y: 1500 });
    pick(page, [], [tid]);
    nudge(page, 0, -300);
    expect(places(doc, ids)).toEqual(was);
    expect(rooms(doc, tid)).toBe(0);
    expect(diagramContents(doc, doc.shapes.get(frame)!)).toHaveLength(2);
  });

  it('a diagram moved over a structure in a cell leaves it there', () => {
    const { page, doc, frame } = withDiagram();
    const tid = addTable(page, { x: 100, y: 100 }), ids = addEthane(doc, cellAt(page, tid, 1, 1)), was = places(doc, ids);
    const c = itemAt(doc), to = mid(doc, ids);
    pick(page, [], [frame]);
    nudge(page, to.x - c.x, to.y - c.y);
    addEthane(doc, { x: 1500, y: 1500 });
    pick(page, [], [frame]);
    nudge(page, 0, 500);
    expect(places(doc, ids)).toEqual(was);
    expect(rooms(doc, tid)).toBe(1);
  });

  it('one item of a diagram moved over a structure leaves it where it is', () => {
    const { page, doc, frame } = withDiagram();
    const ids = addEthane(doc, by(itemAt(doc), 3, -300)), was = places(doc, ids);
    pick(page, [], [[...doc.shapes.values()].find((x) => x.name === 'Item 2')!.id]);
    nudge(page, 0, -300);
    addEthane(doc, { x: 1500, y: 1500 });
    pick(page, [], [frame]);
    nudge(page, 4, 0);
    expect(places(doc, ids)).toEqual(was);
  });
});

describe('a table moved over one from a file', () => {
  it('leaves the structure in the cell of the other, though no room is noted for it', () => {
    const made = setup(), a = addTable(made, { x: 100, y: 100 }), b = addTable(made, { x: 100, y: 400 });
    addEthane(made.doc, cellAt(made, b, 1, 1));
    const xml = writeCdxml(made.doc).replace(/<objecttag [^>]*Chem Illustrator table[^>]*\/>|<objecttag [^>]*Chem Illustrator table[^>]*>[\s\S]*?<\/objecttag>/g, '');
    expect(a).not.toBe(b);
    const page = setup(readCdxml(xml).doc), { doc } = page, ids = [...doc.atoms.keys()];
    const [t1, t2] = [...doc.shapes.values()].filter((s) => s.kind === 'table').sort((p, q) => p.y1 - q.y1).map((s) => s.id);
    const c = cellAt(page, t1, 1, 1), to = mid(doc, ids);
    pick(page, [], [t1]);
    nudge(page, to.x - c.x, to.y - c.y);
    const at = mid(doc, ids);
    pick(page, [], [t1]);
    nudge(page, 0, 200);
    expect(mid(doc, ids).y).toBeCloseTo(at.y, 1);
    expect([rooms(doc, t1), rooms(doc, t2)]).toEqual([0, 1]);
  });
});

describe('the mark of a loose structure', () => {
  it('goes with the last table over it', () => {
    const page = setup(), { doc } = page;
    const ids = addEthane(doc, { x: 640, y: 324 });
    const tid = addTable(page, { x: 100, y: 300 });
    expect(doc.atoms.get(ids[0])!.loose).toBe('table');
    doc.edit('Delete', () => doc.removeShape(tid));
    expect(doc.atoms.get(ids[0])!.loose).toBeUndefined();
  });
});

describe('two tables lying over one structure', () => {
  for (const holder of [0, 1, null]) {
    it(`a save keeps it where it is (${holder === null ? 'neither holds it' : `table ${holder + 1} holds it`})`, () => {
      const page = setup(), { doc } = page;
      const at = { x: 670, y: 175 }, early = holder === null ? addEthane(doc, at) : [];
      const ts = [addTable(page, { x: 130, y: 150 }), addTable(page, { x: 700, y: 700 })];
      const ids = holder === null ? early : addEthane(doc, cellAt(page, ts[holder], 1, 1));
      // the other one (or the second) is moved over it, a little off its cell's middle
      const mover = ts[holder === 1 ? 0 : 1], c = cellAt(page, mover, 1, 1), to = mid(doc, ids);
      pick(page, [], [mover]);
      nudge(page, to.x - c.x + 5, to.y - c.y + 3);
      const was = places(doc, ids);
      for (const id of ts) { const s = doc.shapes.get(id)!, m = mid(doc, ids); expect(m.x > s.x1 && m.x < s.x2 && m.y > s.y1 && m.y < s.y2).toBe(true); }
      let back = doc;
      for (let i = 0; i < 2; i++) back = readCdxml(writeCdxml(back)).doc;
      const now = [...back.atoms.values()].map((a) => [a.x, a.y]);
      expect(now).toHaveLength(2);
      now.forEach((p, i) => p.forEach((v, j) => expect(Math.abs(v - was[i][j])).toBeLessThan(0.1)));
      const lay = (t: Parameters<Page['r']['tableLayout']>[0]) => page.r.tableLayout(t);
      expect([...back.shapes.values()].filter((s) => s.kind === 'table').map((s) => tableContents(back, s, lay).length)).toEqual(ts.map((_, i) => (i === holder ? 2 : 0)));
    });
  }
});

describe('a loose structure joined to another', () => {
  /** Ethane under a table's middle cell, not held by it. */
  function under(page: Page) {
    const { doc } = page, tid = addTable(page, { x: 100, y: 300 });
    const ids = addEthane(doc, by(cellAt(page, tid, 1, 1), 2, -147));
    pick(page, [], [tid]);
    nudge(page, 0, -150);
    expect(doc.atoms.get(ids[0])!.loose).toBe('table');
    return { tid, ids };
  }

  it('keeps the marks of both when the other is loose too', () => {
    const page = setup(), { doc } = page;
    // just below where the table will be, under an item of a diagram
    const other = addEthane(doc, { x: 500, y: 205 });
    const frame = doc.edit('Diagram', () => putDiagram(doc, POINTS, newDiagram('honeycomb', 'A\nB\nC'), { x: 900, y: 900 }));
    const item = [...doc.shapes.values()].find((s) => s.name === 'Item 2')!, m = mid(doc, other);
    pick(page, [], [frame]);
    nudge(page, m.x - (item.x1 + item.x2) / 2, m.y - (item.y1 + item.y2) / 2);
    expect(doc.atoms.get(other[0])!.loose).toBe('diagram');
    const { tid, ids } = under(page); const all = [...other, ...ids];
    doc.edit('Bond', () => doc.addBond(ids[1], other[0], 1));
    expect(all.map((id) => doc.atoms.get(id)!.loose)).toEqual(all.map(() => 'both'));
    expect(rooms(doc, tid)).toBe(0);
  });

  it('is held when the other is held', () => {
    const page = setup(), { doc } = page, { tid, ids } = under(page);
    const other = addEthane(doc, cellAt(page, tid, 0, 0));
    doc.edit('Bond', () => doc.addBond(ids[1], other[0], 1));
    expect(doc.atoms.get(ids[0])!.loose).toBeUndefined();
    expect(rooms(doc, tid)).toBe(1);
  });

  it('stays loose when the other lies in the table\'s title, where no cell holds it', () => {
    const page = setup(), { doc } = page, { tid, ids } = under(page);
    const s = doc.shapes.get(tid)!, titled = { ...s.table!, title: [{ text: 'Example' }] }, lay = page.r.tableLayout(titled);
    doc.edit('Title', () => doc.updateShape(tid, { table: titled, x2: s.x1 + lay.width, y2: s.y1 + lay.height }));
    const now = doc.shapes.get(tid)!, other = addEthane(doc, { x: mid(doc, ids).x, y: now.y1 + lay.ys[0] / 2 });
    expect(lay.ys[0]).toBeGreaterThan(2);
    doc.edit('Bond', () => doc.addBond(ids[1], other[0], 1));
    expect(doc.atoms.get(ids[0])!.loose).toBe('table');
    expect(rooms(doc, tid)).toBe(0);
  });
});

describe('a structure a table lies over, moved by something else than a drag of its own', () => {
  function under(page: Page, atoms: number[]) {
    const { doc } = page, tid = addTable(page, { x: 100, y: 300 });
    const c = cellAt(page, tid, 1, 1), at = middleOf(doc, atoms);
    doc.edit('Move', () => { for (const id of atoms) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x + c.x + 2 - at.x, y: a.y + c.y - 147 - at.y }); } });
    pick(page, [], [tid]);
    nudge(page, 0, -150);
    expect(doc.atoms.get(atoms[0])!.loose).toBe('table');
    return tid;
  }
  const middleOf = (doc: Doc, ids: number[]) => { const p = places(doc, ids); return { x: p.reduce((t, q) => t + q[0], 0) / p.length, y: p.reduce((t, q) => t + q[1], 0) / p.length }; };

  it('is still not the table\'s after a frame round it is moved, and is once it is dragged itself', () => {
    const page = setup(), { doc, ed } = page, ids = addEthane(doc, { x: 500, y: 500 }), tid = under(page, ids);
    pick(page, ids, []);
    expect(ed.addFrame()).toBe(true);
    const frame = [...doc.shapes.values()].find((s) => s.frame)!.id;
    const was = places(doc, ids);
    pick(page, [], [frame]);
    nudge(page, 3, 0);
    expect(places(doc, ids)[0][0]).toBeCloseTo(was[0][0] + 3, 6);
    expect(doc.atoms.get(ids[0])!.loose).toBe('table');
    expect(rooms(doc, tid)).toBe(0);
    pick(page, ids, []);
    nudge(page, 3, 0);
    expect(doc.atoms.get(ids[0])!.loose).toBeUndefined();
    expect(rooms(doc, tid)).toBe(1);
  });

  it('is still not the table\'s after a frame round a part of it is moved', () => {
    const page = setup(), { doc, ed } = page, ids = addEthane(doc, { x: 500, y: 500 }), tid = under(page, ids);
    pick(page, [ids[0]], []);
    expect(ed.addFrame()).toBe(true);
    const frame = [...doc.shapes.values()].find((s) => s.frame)!;
    expect(frame.frame!.atoms).toEqual([ids[0]]);
    const was = places(doc, ids);
    pick(page, [], [frame.id]);
    nudge(page, 3, 0);
    expect(places(doc, ids).map((p, i) => p[0] - was[i][0])).toEqual([expect.closeTo(3, 6), expect.closeTo(3, 6)]);
    expect(doc.atoms.get(ids[0])!.loose).toBe('table');
    expect(rooms(doc, tid)).toBe(0);
  });

  it('goes into the table when it is dragged with the frame round it selected too', () => {
    const page = setup(), { doc, ed } = page, ids = addEthane(doc, { x: 500, y: 500 }), tid = under(page, ids);
    pick(page, ids, []);
    ed.addFrame();
    pick(page, ids, [[...doc.shapes.values()].find((s) => s.frame)!.id]);
    nudge(page, 3, 0);
    expect(doc.atoms.get(ids[0])!.loose).toBeUndefined();
    expect(rooms(doc, tid)).toBe(1);
  });

  it('is still not the table\'s after a flip that moves its two atoms alike', () => {
    const page = setup(), { doc, ed } = page, ids = addEthane(doc, { x: 500, y: 500 });
    doc.edit('Upright', () => { const [a, b] = ids.map((id) => doc.atoms.get(id)!); doc.updateAtom(b.id, { x: a.x, y: a.y + 14 }); });
    const tid = under(page, ids), other = addEthane(doc, { x: 420, y: 215 }), was = places(doc, ids);
    pick(page, [...ids, ...other], []);
    ed.flip('h');
    expect(places(doc, ids)).not.toEqual(was);
    expect(doc.atoms.get(ids[0])!.loose).toBe('table');
    expect(rooms(doc, tid)).toBe(0);
  });

  it('of one atom is still not the table\'s after it is scaled or flipped with others', async () => {
    const page = setup(), { doc, ed } = page;
    let water = 0;
    doc.edit('Draw', () => { water = doc.addAtom(500, 500, 8).id; });
    const tid = under(page, [water]), other = addEthane(doc, { x: 420, y: 215 });
    for (const change of [() => ed.scaleSelection(1.05), () => ed.flip('h'), () => ed.rotateBy(0.5), () => ed.turnSelectionBy(0, 20, 0, true)]) {
      const was = places(doc, [water]);
      pick(page, [water, ...other], []);
      await change();
      expect(places(doc, [water])).not.toEqual(was);
      expect(doc.atoms.get(water)!.loose).toBe('table');
      expect(rooms(doc, tid)).toBe(0);
    }
    pick(page, [water], []);
    nudge(page, 3, 0);
    expect(rooms(doc, tid)).toBe(1);
  });
});
