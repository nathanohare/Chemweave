// @vitest-environment jsdom
//
// Structures dropped into the cells of a table in a drawing: the cell keeps room for them, they
// sit centred there, go with the table, and leave the cell when dragged out.

import { describe, expect, it } from 'vitest';
import { Doc, type Entity, type TableData } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { deleteColumn, deleteRow, emptyTable, insertColumn, insertRow, layoutTable } from '../src/table';
import { refitTableFigures } from '../src/editor/table-figs';
import { arialWidth } from '../src/text-metrics';

const layoutOf = (t: TableData) => layoutTable(t, 10, (s, size) => arialWidth(s, size));

/** An edit followed by the refit, as the editor runs it when each change finishes. */
function change(doc: Doc, f: () => void): void {
  doc.edit('change', () => {
    f();
    const before = new Map<string, Entity | null>((doc as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before);
    refitTableFigures(doc, before, plainMeasure(doc), layoutOf);
  });
}

describe('structures in table cells', () => {
  it('keeps room for a structure dropped in a cell, centres it, and lets it go when dragged out', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const t = { ...emptyTable(2, 2, 10), align: ['center', 'center'] as ('center')[] };
    const lay = layoutOf(t);
    let tid = 0, a = 0, b = 0;
    doc.edit('build', () => {
      tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      a = doc.addAtom(300, 300, 6).id; b = doc.addAtom(300 + L, 300, 6).id;
      doc.addBond(a, b, 1);
    });
    // dropped so its middle is in the second row, second column
    const cell = { x: (lay.xs[1] + lay.xs[2]) / 2, y: (lay.ys[1] + lay.ys[2]) / 2 };
    change(doc, () => doc.moveAtoms(new Set([a, b]), cell.x - (300 + L / 2), cell.y - 300));
    const s = doc.shapes.get(tid)!;
    const fig = s.table!.rows[1][1].fig;
    expect(fig).toBeDefined();
    const fl = layoutOf(s.table!);
    const room = fl.figs[0].box;
    const mid = { x: (doc.atoms.get(a)!.x + doc.atoms.get(b)!.x) / 2, y: doc.atoms.get(a)!.y };
    expect(mid.x).toBeCloseTo(s.x1 + (room.x1 + room.x2) / 2, 1);
    expect(fl.height).toBeGreaterThanOrEqual(lay.height);

    // the table moved: the structure goes with it
    change(doc, () => doc.updateShape(tid, { x1: s.x1 + 50, x2: s.x2 + 50 }));
    expect((doc.atoms.get(a)!.x + doc.atoms.get(b)!.x) / 2).toBeCloseTo(mid.x + 50, 1);

    // dragged out: the room goes
    change(doc, () => doc.moveAtoms(new Set([a, b]), 0, 500));
    expect(doc.shapes.get(tid)!.table!.rows[1][1].fig).toBeUndefined();
  });
});

describe('structures in table cells saved for ChemDraw', () => {
  it('writes a structure in a cell inside ChemDraw\'s cell, and reads it back where it was', async () => {
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const { readCdxml } = await import('../src/io/cdxml');
    const doc = new Doc();
    const L = doc.style.bondLength;
    const t = emptyTable(2, 2, 10);
    const lay = layoutOf(t);
    doc.edit('build', () => {
      const a = doc.addAtom(300, 300, 6).id, b = doc.addAtom(300 + L, 300, 6).id;
      doc.addBond(a, b, 1);
      doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t });
    });
    change(doc, () => {
      const cell = { x: (lay.xs[1] + lay.xs[2]) / 2, y: (lay.ys[1] + lay.ys[2]) / 2 };
      doc.moveAtoms(new Set([...doc.atoms.keys()]), cell.x - (300 + L / 2), cell.y - 300);
    });
    const xml = writeCdxml(doc);
    // inside the cell (ChemDraw paints cells over anything outside them), placed from its corner
    const cellXml = xml.slice(xml.indexOf('<table'), xml.indexOf('</table>'));
    expect(cellXml).toContain('<fragment');
    const back = readCdxml(xml).doc;
    expect(back.atoms.size).toBe(2);
    const was = [...doc.atoms.values()].map((a) => [a.x, a.y]), now = [...back.atoms.values()].map((a) => [a.x, a.y]);
    now.forEach(([x, y], i) => { expect(x).toBeCloseTo(was[i][0], 1); expect(y).toBeCloseTo(was[i][1], 1); });
    // saved again unchanged: still one copy, in its cell
    const again = writeCdxml(back);
    expect(again.match(/<fragment/g)?.length).toBe(1);
    expect(readCdxml(again).doc.atoms.size).toBe(2);
    // a structure outside the table keeps its place
    const out = new Doc();
    out.edit('build', () => {
      out.addAtom(900, 900, 6);
      out.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t });
    });
    const x2 = writeCdxml(out);
    expect(x2.indexOf('<fragment')).toBeLessThan(x2.indexOf('<table'));
  });
});

describe('a structure in a table cell in a file', () => {
  it('is read where it is when the file placed it from the page, not from the cell, and saved once', async () => {
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const { readCdxml } = await import('../src/io/cdxml');
    const doc = new Doc();
    const L = doc.style.bondLength;
    const t = emptyTable(2, 2, 10);
    const lay = layoutOf(t);
    const X = 200, Y = 150;
    doc.edit('build', () => {
      const a = doc.addAtom(600, 600, 6).id, b = doc.addAtom(600 + L, 600, 6).id;
      doc.addBond(a, b, 1);
      doc.addShape({ kind: 'table', x1: X, y1: Y, x2: X + lay.width, y2: Y + lay.height, table: t });
    });
    change(doc, () => {
      const cell = { x: X + (lay.xs[1] + lay.xs[2]) / 2, y: Y + (lay.ys[1] + lay.ys[2]) / 2 };
      doc.moveAtoms(new Set([...doc.atoms.keys()]), cell.x - (600 + L / 2), cell.y - 600);
    });
    const was = [...doc.atoms.values()].map((a) => [a.x, a.y]);
    const xml = writeCdxml(doc);
    // the cell's structure written from the page's corner instead of the cell's
    const start = xml.indexOf('<table'), end = xml.indexOf('</table>');
    const pages = [...xml.slice(start, end).matchAll(/<page [^>]*BoundingBox="([^"]+)"[^>]*>([\s\S]*?)<\/page>/g)];
    const cell = pages.find((m) => m[2].includes('<fragment'))!;
    const [cx, cy] = cell[1].split(' ').map(Number);
    const moved = cell[0].replace(/(<n [^>]*?\bp=")([^"]+)"/g, (_m, pre: string, v: string) => { const [x, y] = v.split(' ').map(Number); return `${pre}${(x + cx).toFixed(2)} ${(y + cy).toFixed(2)}"`; });
    const abs = xml.slice(0, start) + xml.slice(start, end).replace(cell[0], moved) + xml.slice(end);
    const back = readCdxml(abs).doc;
    expect(back.atoms.size).toBe(2);
    [...back.atoms.values()].forEach((a, i) => { expect(a.x).toBeCloseTo(was[i][0], 1); expect(a.y).toBeCloseTo(was[i][1], 1); });
    const again = writeCdxml(back);
    expect(again.match(/<fragment/g)?.length).toBe(1);
    expect(readCdxml(again).doc.atoms.size).toBe(2);
  });
});

describe('a structure in a table cell after rows were put in and taken out', () => {
  // Ethane (two carbons, one single bond) in the first cell; a row put in above it, then the third row (empty) taken out:
  // the table is as tall as it was. A later change that keeps the same table (Bring to Front, an atom added elsewhere)
  // must not read those two old commands as if they were made again, which took the structure out with a cell.
  function build(): { doc: Doc; tid: number; ids: number[] } {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const t = emptyTable(3, 2, 10);
    const lay = layoutOf(t);
    let tid = 0;
    doc.edit('build', () => { tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id; });
    const cell = { x: (lay.xs[0] + lay.xs[1]) / 2, y: (lay.ys[0] + lay.ys[1]) / 2 };
    const ids: number[] = [];
    change(doc, () => {
      const a = doc.addAtom(cell.x - L / 2, cell.y, 6).id, b = doc.addAtom(cell.x + L / 2, cell.y, 6).id;
      doc.addBond(a, b, 1);
      ids.push(a, b);
    });
    expect(doc.shapes.get(tid)!.table!.rows[0][0].fig).toBeDefined();
    change(doc, () => doc.updateShape(tid, { table: insertRow(doc.shapes.get(tid)!.table!, 0) }));
    change(doc, () => doc.updateShape(tid, { table: deleteRow(doc.shapes.get(tid)!.table!, 2) }));
    const tab = doc.shapes.get(tid)!.table!;
    expect(tab.rows.length).toBe(3);
    expect(tab.rows[1][0].fig).toBeDefined();
    expect(ids.every((id) => doc.atoms.has(id))).toBe(true);
    return { doc, tid, ids };
  }

  it('keeps the structure when the table is only brought to the front', () => {
    const { doc, tid, ids } = build();
    change(doc, () => doc.updateShape(tid, { z: 5 }));
    expect(ids.every((id) => doc.atoms.has(id))).toBe(true);
    expect(doc.shapes.get(tid)!.table!.rows[1][0].fig).toBeDefined();
  });

  it('keeps the structure when an atom is drawn elsewhere on the page', () => {
    const { doc, ids } = build();
    change(doc, () => { doc.addAtom(900, 900, 8); });
    expect(ids.every((id) => doc.atoms.has(id))).toBe(true);
  });

  it('keeps the structure when the table and the structure are grouped', () => {
    const { doc, tid, ids } = build();
    change(doc, () => { doc.updateShape(tid, { grp: 7 }); for (const id of ids) doc.updateAtom(id, { grp: 7 }); });
    expect(ids.every((id) => doc.atoms.has(id))).toBe(true);
    expect(doc.shapes.get(tid)!.table!.rows[1][0].fig).toBeDefined();
  });

  it('keeps the structure after a column was put in and another taken out', () => {
    // the same with columns: ethane in the first cell of a table three columns wide, a column put in before it and the
    // third (empty) taken out, then the table brought to the front
    const doc = new Doc();
    const L = doc.style.bondLength;
    const t = emptyTable(2, 3, 10);
    const lay = layoutOf(t);
    let tid = 0;
    doc.edit('build', () => { tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id; });
    const cell = { x: (lay.xs[0] + lay.xs[1]) / 2, y: (lay.ys[0] + lay.ys[1]) / 2 };
    const ids: number[] = [];
    change(doc, () => {
      const a = doc.addAtom(cell.x - L / 2, cell.y, 6).id, b = doc.addAtom(cell.x + L / 2, cell.y, 6).id;
      doc.addBond(a, b, 1);
      ids.push(a, b);
    });
    expect(doc.shapes.get(tid)!.table!.rows[0][0].fig).toBeDefined();
    change(doc, () => doc.updateShape(tid, { table: insertColumn(doc.shapes.get(tid)!.table!, 0) }));
    change(doc, () => doc.updateShape(tid, { table: deleteColumn(doc.shapes.get(tid)!.table!, 2) }));
    expect(doc.shapes.get(tid)!.table!.cols.length).toBe(3);
    expect(doc.shapes.get(tid)!.table!.rows[0][1].fig).toBeDefined();
    change(doc, () => doc.updateShape(tid, { z: 5 }));
    expect(ids.every((id) => doc.atoms.has(id))).toBe(true);
    expect(doc.shapes.get(tid)!.table!.rows[0][1].fig).toBeDefined();
  });
});
