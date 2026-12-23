// @vitest-environment jsdom
//
// Spreadsheet fixes (coordinators batch 1677): number formats pasted onto a formatted column, pasted
// text with line breaks, a table whose header row is deleted, yes/no values in a filter, and what
// the grid shows of long text, spilled text and several selected blocks.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';
import { Workbook, type CellBlock } from '../src/sheet/workbook';
import { pasteSpecial } from '../src/sheet/data-tools';
import { parsePasted } from '../src/sheet/csv';
import { newTable } from '../src/sheet/table-styles';
import { wouldTrimAdded, writeResult } from '../src/sheet/query-sheet';
import type { Query } from '../src/sheet/query';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { textRun } from '../src/sheet/text-run';

/** The boxes the grid filled and clipped to. */
let filled: number[][] = [], clips: number[][] = [];

beforeEach(() => {
  stubBrowser();
  filled = []; clips = [];
  // every character is 6 pixels wide
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => {
      if (k === 'measureText') return (text: string) => ({ width: 6 * String(text).length, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (k === 'canvas') return document.createElement('canvas');
      if (k === 'fillRect') return (...box: number[]) => { filled.push(box); };
      if (k === 'rect') return (...box: number[]) => { clips.push(box); };
      return k in t ? t[k as string] : () => undefined;
    },
    set: (t, k, v) => { t[k as string] = v; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const block = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const book = (rows: string[][]) => {
  const wb = new Workbook(['Sheet1']), s = wb.sheet;
  wb.edit('Typing', () => rows.forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r, c, t); })));
  return { wb, s };
};
const LINES = 'Dissolve in water\nStir for 1 h';

describe('pasting', () => {
  it('a number format pasted onto a formatted column keeps the column\'s fill', () => {
    for (const what of ['values-numfmt', 'formulas-numfmt'] as const) {
      const { wb, s } = book([['0.5', '', '3']]);
      wb.edit('Format', () => {
        s.patchStyle(block(0, 0), { numFmt: '0.0%' });
        s.patchStyle(block(0, 2, 1_048_575, 2), { fill: '#ffff00', bold: true });
      });
      const copied = s.copy(block(0, 0, 1, 0));
      wb.edit('Paste', () => { pasteSpecial(s, { row: 4, col: 2 }, copied, { what }); });
      expect(s.styleAt(4, 2)).toMatchObject({ fill: '#ffff00', bold: true, numFmt: '0.0%' });
      expect(s.shownText(4, 2)).toBe('50.0%');
      // a cell copied without a number format takes the format off, and no more
      wb.edit('Format', () => s.patchStyle(block(5, 2), { numFmt: '0.00' }));
      wb.edit('Paste', () => { pasteSpecial(s, { row: 5, col: 2 }, copied, { what, transpose: false }); });
      expect(s.styleAt(5, 2)).toMatchObject({ fill: '#ffff00', bold: true, numFmt: '0.0%' });
      expect(s.styleAt(6, 2)?.fill).toBe('#ffff00');
      wb.undo();
      expect(s.styleAt(5, 2)?.numFmt).toBe('0.00');
    }
  });

  it('pasted text with line breaks turns Wrap Text on', () => {
    const { wb, s } = book([['Step']]);
    wb.edit('Format', () => s.patchStyle(block(0, 1, 1_048_575, 1), { fill: '#ffff00' }));
    const rows = parsePasted(`"${LINES}"\tone line`);
    const text: CellBlock = { rows: rows.length, cols: rows[0].length, cells: rows.map((row) => row.map((input) => ({ input }))), foreign: true };
    wb.edit('Paste', () => { s.paste({ row: 1, col: 1 }, text); });
    expect(s.shownText(1, 1)).toBe(LINES);
    expect(s.styleAt(1, 1)).toEqual({ fill: '#ffff00', wrap: true });
    expect(s.styleAt(1, 2)?.wrap).toBeUndefined();
    wb.edit('Paste', () => { pasteSpecial(s, { row: 3, col: 1 }, text, { what: 'values' }); });
    expect(s.styleAt(3, 1)?.wrap).toBe(true);
    wb.edit('Paste', () => { pasteSpecial(s, { row: 5, col: 1 }, text, { what: 'values-numfmt' }); });
    expect(s.styleAt(5, 1)).toEqual({ fill: '#ffff00', wrap: true });
    wb.undo();
    wb.undo();
    expect(s.styleAt(3, 1)?.wrap).toBeUndefined();
  });
});

describe('deleting a table\'s header row', () => {
  const TABLE = [['Compound', 'MW'], ['water', '18'], ['ethanol', '46']];

  it('turns Header Row off and keeps the names of its columns', () => {
    const { wb, s } = book([['Title'], ...TABLE]);
    wb.edit('Table', () => { s.setTables([newTable(block(1, 0, 3, 1), [])]); s.setFilter({ range: block(1, 0, 3, 1), conditions: { 1: { kind: 'compare', op: '>', value: 20 } } }); });
    expect(s.hiddenRows.has(2)).toBe(true);
    wb.edit('Delete Rows', () => s.deleteRows(1, 1));
    expect(s.tables[0]).toMatchObject({ header: false, range: block(1, 0, 2, 1), columns: [{ name: 'Compound' }, { name: 'MW' }] });
    // (its filter buttons were on that row: the filter goes, and the rows it hid show)
    expect(s.filter).toBeNull();
    expect(s.hiddenRows.size).toBe(0);
    wb.undo();
    expect(s.tables[0].header).toBe(true);
    expect(s.filter).not.toBeNull();
  });

  it('the names stay with their columns, and are saved', async () => {
    const { wb, s } = book([['Compound', 'MW', 'mp'], ['water', '18', '0'], ['ethanol', '46', '-114']]);
    wb.edit('Table', () => s.setTables([{ ...newTable(block(0, 0, 2, 2), []), columns: [{ name: 'mp', calc: '<calculatedColumnFormula>1+1</calculatedColumnFormula>' }] }]));
    wb.edit('Delete Rows', () => s.deleteRows(0, 1));
    wb.edit('Delete Columns', () => s.deleteCols(0, 1));
    expect(s.tables[0].columns).toEqual([{ name: 'MW' }, { name: 'mp', calc: '<calculatedColumnFormula>1+1</calculatedColumnFormula>' }]);
    wb.edit('Insert Columns', () => s.insertCols(1, 1));
    expect(s.tables[0].columns!.map((x) => x.name)).toEqual(['MW', 'Column2', 'mp']);
    const back = (await readXlsx(await writeXlsx(wb, { structure: async () => null } as never))).book.sheet;
    expect(back.tables[0]).toMatchObject({ header: false, range: block(0, 0, 1, 2) });
    expect(back.tables[0].columns!.map((x) => x.name)).toEqual(['MW', 'Column2', 'mp']);
    expect(back.value(0, 0)).toBe(18);
  });

  it('Header Row ticked again puts the names back over the records', () => {
    const r = rig(), s = r.wb.sheet, view = r.priv.view;
    const box = document.querySelector<HTMLInputElement>('[data-table-opt="header"]')!;
    const tick = () => { view.select(block(1, 0)); box.checked = true; box.dispatchEvent(new Event('change')); };
    const make = (top: string) => {
      r.wb.edit('Typing', () => { s.setInput(0, 0, top); TABLE.forEach((row, i) => row.forEach((t, c) => s.setInput(i + 1, c, t))); s.setTables([newTable(block(1, 0, 3, 1), [])]); });
      r.wb.edit('Delete Rows', () => s.deleteRows(1, 1));
    };
    // the row above is in use: a row is made
    make('Title');
    tick();
    expect(s.tables[0]).toMatchObject({ header: true, range: block(1, 0, 3, 1) });
    expect([0, 1, 2, 3].map((n) => s.shownText(n, 0))).toEqual(['Title', 'Compound', 'water', 'ethanol']);
    expect(s.filter?.range).toEqual(block(1, 0, 3, 1));
    r.wb.undo();
    expect(s.tables[0]).toMatchObject({ header: false, range: block(1, 0, 2, 1) });
    // but not through cells beside the table
    r.wb.edit('Typing', () => s.setInput(2, 5, 'beside'));
    tick();
    expect(box.checked).toBe(false);
    expect(r.flashes.at(-1)).toContain('no room');
    // the row above is free: the names go there, and nothing moves
    r.wb.edit('Clear', () => s.setInput(0, 0, ''));
    tick();
    expect(s.tables[0]).toMatchObject({ header: true, range: block(0, 0, 2, 1) });
    expect([0, 1, 2].map((n) => s.shownText(n, 0))).toEqual(['Compound', 'water', 'ethanol']);
    expect(s.shownText(2, 5)).toBe('beside');
  });

  it('refreshing its query brings the header row back', () => {
    const { wb, s } = book([]);
    const q = { id: 1, name: 'Data', source: { kind: 'text', file: 'data.csv' }, steps: [] } as unknown as Query;
    const result = { cols: ['Compound', 'MW'], types: ['text', 'number'], rows: [['water', 18], ['ethanol', 46]] } as Parameters<typeof writeResult>[2];
    const { table } = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, result, null, q))!;
    q.loaded = result.cols;
    wb.edit('Delete Rows', () => s.deleteRows(0, 1));
    const own = s.tables.find((t) => t.id === table.id)!;
    expect(own.header).toBe(false);
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, result, own, q));
    expect(s.tables[0]).toMatchObject({ header: true, range: block(0, 0, 2, 1) });
    expect(s.filter?.range).toEqual(block(0, 0, 2, 1));
    expect(s.shownText(0, 1)).toBe('MW');
    expect(s.shownText(1, 1)).toBe('18');
  });

  it('refreshing its query keeps the columns added by hand beside their records', () => {
    const { wb, s } = book([]);
    const q = { id: 1, name: 'Data', source: { kind: 'text', file: 'data.csv' }, steps: [] } as unknown as Query;
    const result = { cols: ['Compound', 'MW'], types: ['text', 'number'], rows: [['water', 18], ['ethanol', 46]] } as Parameters<typeof writeResult>[2];
    const { table } = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, result, null, q))!;
    q.loaded = result.cols;
    wb.edit('Type', () => {
      ['Note', 'dry', 'wet'].forEach((v, r) => s.setInput(r, 2, v));
      ['Double', '=B2*2', '=B3*2'].forEach((v, r) => s.setInput(r, 3, v));
      s.setNote(1, 2, { text: 'first' });
      s.setTables(s.tables.map((t) => ({ ...t, range: block(0, 0, 2, 3), columns: undefined })));
    });
    wb.edit('Delete Rows', () => s.deleteRows(0, 1));
    const own = s.tables.find((t) => t.id === table.id)!;
    expect(own.header).toBe(false);
    expect(wouldTrimAdded(s, own, result, q)).toBe(false);
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, result, own, q));
    expect([0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => s.shownText(r, c)))).toEqual([['Compound', 'MW', 'Note', 'Double'], ['water', '18', 'dry', '36'], ['ethanol', '46', 'wet', '92']]);
    expect([0, 1, 2].map((r) => s.noteAt(r, 2)?.text ?? null)).toEqual([null, 'first', null]);
    // (and a second refresh moves nothing)
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, result, s.tables[0], q));
    expect([1, 2].map((r) => [s.shownText(r, 2), s.shownText(r, 3)])).toEqual([['dry', '36'], ['wet', '92']]);
  });

  it('refreshing its query sums the Total Row over every record', () => {
    const { wb, s } = book([]);
    const q = { id: 1, name: 'Data', source: { kind: 'text', file: 'data.csv' }, steps: [] } as unknown as Query;
    const result = { cols: ['Compound', 'MW'], types: ['text', 'number'], rows: [['water', 18], ['ethanol', 46]] } as Parameters<typeof writeResult>[2];
    wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, result, null, q));
    q.loaded = result.cols;
    wb.edit('Total', () => { s.setInput(3, 0, 'Total'); s.setInput(3, 1, '=SUM(B2:B3)'); s.setTables(s.tables.map((t) => ({ ...t, totals: true, range: block(0, 0, 3, 1) }))); });
    wb.edit('Delete Rows', () => s.deleteRows(0, 1));
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, result, s.tables[0], q));
    expect(s.tables[0]).toMatchObject({ header: true, range: block(0, 0, 3, 1) });
    expect([0, 1, 2, 3].map((r) => s.shownText(r, 1))).toEqual(['MW', '18', '46', '64']);
  });

  it('leaves the header row on when only records are deleted', () => {
    const { wb, s } = book(TABLE);
    wb.edit('Table', () => s.setTables([newTable(block(0, 0, 2, 1), [])]));
    wb.edit('Delete Rows', () => s.deleteRows(1, 1));
    expect(s.tables[0]).toMatchObject({ header: true, range: block(0, 0, 1, 1) });
  });
});

describe('filtering a column of yes/no values', () => {
  it('TRUE or FALSE typed as the value finds them', () => {
    const { wb, s } = book([['Pure'], ['TRUE'], ['FALSE'], ['TRUE'], ["'true"], ['pending']]);
    const shows = (op: '=' | '<>', value: string) => {
      wb.edit('Filter', () => { s.setFilter({ range: block(0, 0, 5, 0), conditions: { 0: { kind: 'compare', op, value } } }); });
      return [1, 2, 3, 4, 5].filter((r) => !s.hiddenRows.has(r));
    };
    expect(s.value(1, 0)).toBe(true);
    expect(shows('=', 'true')).toEqual([1, 3, 4]);
    expect(shows('=', 'FALSE')).toEqual([2]);
    expect(shows('<>', 'TRUE')).toEqual([2, 5]);
  });
});

describe('the grid', () => {
  it('long text stops at a formula that gives nothing', () => {
    const r = rig(), s = r.wb.sheet, view = r.priv.view;
    const long = 'x'.repeat(60);
    r.wb.edit('Typing', () => { s.setInput(0, 0, long); s.setInput(1, 0, long); s.setInput(1, 1, '=""'); });
    const wide = (row: number, col: number) => (row >= 0 && col === 0 ? 400 : 0);
    expect(textRun(s, 0, 0, () => 64, wide)).toBeGreaterThan(1);
    expect(textRun(s, 1, 0, () => 64, wide)).toBe(0);
    clips = [];
    view.refresh();
    settleFrames();
    const at = (row: number) => Math.max(...clips.filter((b) => b[0] === view.HW && b[1] === view.HH + view.rows.pos(row) && b[3] === view.rows.size(row) - 1).map((b) => b[2]));
    expect(at(0)).toBeGreaterThan(2 * view.cols.size(0));
    expect(at(1)).toBe(view.cols.size(0) - 1);
  });

  it('a row grows for spilled text in a wrapped column', () => {
    const r = rig(), s = r.wb.sheet, view = r.priv.view;
    r.wb.edit('Typing', () => {
      s.setInput(0, 0, 'short'); s.setInput(1, 0, 'a long line of words that takes more than one line');
      s.patchStyle(block(0, 2, 1_048_575, 2), { wrap: true });
      s.setInput(4, 2, '=A1:A2');
    });
    r.wb.recalc();
    expect(s.spillOwner.size).toBe(1);
    const h = view.autoHeights(s);
    expect(h.get(4)).toBeLessThan(30); // one line
    expect(h.get(5)).toBeGreaterThan(40);
    // (a cell with the look on its own, a formatted row, and one with neither)
    r.wb.edit('Format', () => { s.patchStyle(block(0, 2, 1_048_575, 2), { wrap: undefined }); s.patchStyle(block(5, 2), { wrap: true }); });
    expect(view.autoHeights(s).get(5)).toBe(h.get(5));
    r.wb.edit('Format', () => { s.patchStyle(block(5, 2), { wrap: undefined }); });
    expect(view.autoHeights(s).has(5)).toBe(false);
    r.wb.edit('Format', () => s.patchStyle(block(5, 0, 5, 16_383), { wrap: true }));
    expect(view.autoHeights(s).get(5)).toBe(h.get(5));
    // (and while the column's border is dragged)
    view.startAutoDrag(s, 2);
    expect(view.autoHeights(s).get(5)).toBe(h.get(5));
  });

  it('the letters and numbers of every selected block are marked', () => {
    const r = rig(), view = r.priv.view;
    view.select(block(1, 1, 2, 1));
    view.sel.more = [block(5, 4, 6, 5)];
    filled = [];
    view.render();
    settleFrames();
    const cols = [0, 1, 2, 4, 5].filter((c) => filled.some((b) => b[0] === view.HW + view.cols.pos(c) && b[1] === view.HH - 2 && b[3] === 2));
    const rows = [0, 1, 2, 3, 5, 6].filter((n) => filled.some((b) => b[0] === view.HW - 2 && b[1] === view.HH + view.rows.pos(n) && b[2] === 2));
    expect(cols).toEqual([1, 4, 5]);
    expect(rows).toEqual([1, 2, 5, 6]);
  });
});
