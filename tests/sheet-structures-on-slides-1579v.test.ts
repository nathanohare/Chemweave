// @vitest-environment jsdom
// Cells with structures copied from a spreadsheet, as a table on a slide or a drawing (#1579). The copy itself and
// the paste into a document are in sheet-live-1579v.test.ts.

import { describe, expect, it } from 'vitest';
import { Doc, type Entity, type TableData } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { layoutTable } from '../src/table';
import { refitTableFigures, tableContents } from '../src/editor/table-figs';
import { arialWidth } from '../src/text-metrics';
import { COPY_MARK, pastedTable, rememberCopiedCells } from '../src/io/table-clip';
import { tableWithStructures } from '../src/ui/pasted-cell-drawings';

/** Ethanol drawn with a compound number under it. */
function ethanol(): Doc {
  const d = new Doc();
  d.edit('Draw', () => {
    const L = d.style.bondLength;
    const a = d.addAtom(0, 0, 6), b = d.addAtom(L, 0, 6), o = d.addAtom(1.5 * L, 0.8 * L, 8);
    d.addBond(a.id, b.id, 1); d.addBond(b.id, o.id, 1);
    d.addCaption({ x: L, y: 2.5 * L, runs: [{ text: '1a', bold: true }], justify: 'left' });
  });
  return d;
}

const width = (t: string, size: number) => arialWidth(t, size);

/** Ethanol and its name over water and its mass, as cells copied here and read back. */
function cells() {
  const from = ethanol();
  const html = `<table ${COPY_MARK}="a1"><tr><td>CCO</td><td>Ethanol</td></tr><tr><td>Water</td><td>18</td></tr></table>`;
  rememberCopiedCells({ id: 'a1', text: 'CCO\tEthanol\r\nWater\t18\r\n', html, drawings: new Map([['0,0', { contents: from.contents(), style: from.style, text: 'CCO' }]]) });
  return pastedTable(html, null)!;
}

describe('1579 ▸ cells with a structure pasted on a slide', () => {
  it('draws the structure in its cell, its number under it, in one step', () => {
    const doc = new Doc();
    const layoutOf = (t: TableData) => layoutTable(t, doc.style.captionSize, width);
    const { table, place } = tableWithStructures(cells(), doc.style, { text: width, measure: plainMeasure, layoutOf });
    expect(table.rows[0][0].runs.map((r) => r.text).join('')).toBe('1a');
    let id = 0;
    doc.edit('Paste Table', () => {
      const lay = layoutOf(table);
      id = doc.addShape({ kind: 'table', x1: 50, y1: 80, x2: 50 + lay.width, y2: 80 + lay.height, table }).id;
      place(doc, { x: 50, y: 80 });
      const before = new Map<string, Entity | null>((doc as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before);
      refitTableFigures(doc, before, plainMeasure(doc), layoutOf);
    });
    const s = doc.shapes.get(id)!;
    expect(doc.atoms.size).toBe(3);
    expect(doc.captions.size).toBe(0);
    // (the structure is known as the cell's, and the room it was given is the room the table wants for it)
    expect(tableContents(doc, s, layoutOf)).toHaveLength(3);
    expect(s.table!.rows[0][0].fig).toEqual(table.rows[0][0].fig);
    doc.undo();
    expect(doc.atoms.size + doc.shapes.size).toBe(0);
  });

  it('draws the structures smaller in a table too tall for the slide', () => {
    const { style } = new Doc();
    const layoutOf = (t: TableData) => layoutTable(t, style.captionSize, width);
    const o = { text: width, measure: plainMeasure, layoutOf };
    const full = layoutOf(tableWithStructures(cells(), style, o).table).height;
    const small = tableWithStructures(cells(), style, { ...o, area: { x1: 0, y1: 0, x2: 400, y2: full - 4 } });
    expect(layoutOf(small.table).height).toBeLessThanOrEqual(full - 4);
  });

  it('leaves a table with no structures as it was', () => {
    const { style } = new Doc();
    const rows = pastedTable('<table><tr><td>a</td><td>b</td></tr></table>', null)!;
    expect(tableWithStructures(rows, style, { text: width, measure: plainMeasure, layoutOf: (t) => layoutTable(t, style.captionSize, width) }).table.rows[0].map((c) => c.runs[0].text)).toEqual(['a', 'b']);
  });
});
