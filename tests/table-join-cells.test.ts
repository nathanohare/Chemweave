// @vitest-environment jsdom
//
// Joining a table's cells: the covered cells' text and structures go into the joined cell, whichever
// command joins them. (Plumbing test: textbook names only, no chemistry answers.)

import { describe, expect, it } from 'vitest';
import { Doc, type Entity, type TableData } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { plainText } from '../src/richtext';
import { emptyTable, layoutTable, mergeDown, mergeRight, rowSpanOf, setRowSpan, setSpan, spanOf } from '../src/table';
import { refitTableFigures } from '../src/editor/table-figs';
import { arialWidth } from '../src/text-metrics';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

const grid = (rows: string[][]): TableData => ({ cols: rows[0].map(() => 60), rows: rows.map((r) => r.map((text) => ({ runs: text ? [{ text }] : [] }))), head: 1, lines: 'grid' });
const texts = (t: TableData) => t.rows.map((r) => r.map((c) => plainText(c.runs)));

describe('joining table cells', () => {
  it('Cell spans moves the covered cells’ text into the joined cell, and a save keeps it', () => {
    const t = setSpan(grid([['THF', 'DMF', 'water'], ['a', 'b', 'c']]), 0, 0, 2);
    expect(spanOf(t, 0, 0)).toBe(2);
    expect(texts(t)).toEqual([['THF DMF', '', 'water'], ['a', 'b', 'c']]);
    const down = setRowSpan(grid([['THF', 'x'], ['', 'y'], ['DMF', 'z']]), 0, 0, 3);
    expect(rowSpanOf(down, 0, 0)).toBe(3);
    expect(texts(down)).toEqual([['THF\nDMF', 'x'], ['', 'y'], ['', 'z']]);
    // over a block, row by row; the cell's own text is not needed
    const block = setRowSpan(setSpan(grid([['', 'b'], ['c', 'd']]), 0, 0, 2), 0, 0, 2);
    expect(texts(block)).toEqual([['b\nc d', ''], ['', '']]);
    // split again: the text stays in the first cell
    expect(texts(setSpan(t, 0, 0, 1))[0]).toEqual(['THF DMF', '', 'water']);
    // paragraph settings stay with their paragraphs
    const p = grid([['one', 'x'], ['two', 'y']]);
    p.rows[1][0].paras = [{ indent: 9 }] as never;
    expect(setRowSpan(p, 0, 0, 2).rows[0][0].paras).toEqual([{}, { indent: 9 }]);
    // saved and opened again
    const d = new Doc();
    d.edit('make', () => d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 180, y2: 40, table: t }));
    const back = [...readCdxml(writeCdxml(d)).doc.shapes.values()].find((s) => s.table)!.table!;
    expect(plainText(back.rows[0][0].runs)).toBe('THF DMF');
  });

  const layoutOf = (t: TableData) => layoutTable(t, 10, (s, size) => arialWidth(s, size));
  it.each([
    ['Merge Right', [0, 1], (t: TableData) => mergeRight(t, 0, 0)],
    ['Merge Down', [1, 0], (t: TableData) => mergeDown(t, 0, 0)],
    ['Cell spans', [0, 1], (t: TableData) => setSpan(t, 0, 0, 2)],
  ] as [string, [number, number], (t: TableData) => TableData][])('%s gives a structure in the covered cell room in the joined one', (_name, [r, c], join) => {
    const d = new Doc();
    const change = (f: () => void) => d.edit('change', () => {
      f();
      refitTableFigures(d, new Map<string, Entity | null>((d as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before), plainMeasure(d), layoutOf);
    });
    const t = emptyTable(2, 2, 10), lay = layoutOf(t);
    const at = (rr: number, cc: number) => ({ x: (lay.xs[cc] + lay.xs[cc + 1]) / 2, y: (lay.ys[rr] + lay.ys[rr + 1]) / 2 });
    let id = 0;
    // one structure in the covered cell and one in the cell it joins (a cross each, about 58 pt tall)
    const cross = (p: { x: number; y: number }) => { const m = d.addAtom(p.x, p.y).id; for (const [x, y] of [[0, -29], [0, 29], [14, 0], [-14, 0]]) d.addBond(m, d.addAtom(p.x + x, p.y + y).id); return m; };
    let covered = 0, first = 0;
    change(() => {
      id = d.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      covered = cross(at(r, c));
      first = cross(at(0, 0));
    });
    change(() => { const s = d.shapes.get(id)!; const j = join(s.table!), l = layoutOf(j); d.updateShape(id, { table: j, x2: l.width, y2: l.height }); });
    const s = d.shapes.get(id)!, joined = layoutOf(s.table!), room = joined.figs;
    expect(room).toHaveLength(1);
    expect(room[0]).toMatchObject({ r: 0, c: 0 });
    for (const m of [covered, first]) for (const a of d.fragmentOf(m)) {
      const p = d.atoms.get(a)!;
      expect(p.x).toBeGreaterThanOrEqual(room[0].box.x1 - 0.01);
      expect(p.x).toBeLessThanOrEqual(room[0].box.x2 + 0.01);
      expect(p.y).toBeGreaterThanOrEqual(room[0].box.y1 - 0.01);
      expect(p.y).toBeLessThanOrEqual(room[0].box.y2 + 0.01);
    }
    expect(s.table!.rows[r][c].fig).toBeUndefined();
    expect(s.y2).toBeCloseTo(joined.height, 6);
  });
});
