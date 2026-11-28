// @vitest-environment jsdom
//
// Formatting kept for large blocks of empty cells (RangeStyle): a block of any size keeps its
// format in its empty cells, so a number typed in later shows in it, as in Excel, where every cell
// of a formatted block takes the format. Kept as one block, not a cell each; undone in one step;
// moved by inserted rows; taken off by Clear Formats and by pasting; saved to .xlsx as Excel keeps
// them (a formatted empty cell each) and read back as blocks. Also the Format Painter picked up
// from a whole column, clicked on one cell: it formats that column from the cell down.

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { paintCells, cellPaintTarget } from '../src/format-painter';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);

// A1:Z5000, 130,000 cells: more than any block given a cell each
const BIG = { r1: 0, c1: 0, r2: 4999, c2: 25 };

describe('formatting a large block', () => {
  it('keeps the format in its empty cells, without a cell each, and is undone in one step', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => s.setInput(0, 0, '1'));
    wb.edit('Number Format', () => s.patchStyle(BIG, { numFmt: '0.00' }));
    expect(s.cells.size).toBe(1);
    expect(s.styleAt(0, 0)?.numFmt).toBe('0.00');
    expect(s.styleAt(4999, 25)?.numFmt).toBe('0.00');
    expect(s.styleAt(5000, 0)?.numFmt).toBeUndefined();
    expect(s.styleAt(0, 26)?.numFmt).toBeUndefined();
    wb.edit('Type', () => s.setInput(3999, 20, '3.14159'));
    expect(s.shownText(3999, 20)).toBe('3.14');
    wb.undo();
    wb.undo();
    expect(s.styleAt(2000, 10)?.numFmt).toBeUndefined();
    expect(s.rangeStyles).toEqual([]);
    wb.redo();
    expect(s.styleAt(2000, 10)?.numFmt).toBe('0.00');
  });

  it('adds to the format kept there: a second look on part of the block keeps the first', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Bold', () => s.patchStyle(BIG, { bold: true }));
    wb.edit('Italic', () => s.patchStyle({ r1: 1000, c1: 5, r2: 9999, c2: 10 }, { italic: true }));
    expect(s.styleAt(2000, 6)).toMatchObject({ bold: true, italic: true });
    expect(s.styleAt(8000, 6)?.bold).toBeFalsy();
    expect(s.styleAt(8000, 6)?.italic).toBe(true);
    expect(s.styleAt(500, 6)?.italic).toBeFalsy();
    // over a formatted column, the column's own format stays under the block's
    wb.edit('Fill', () => s.patchStyle({ r1: 0, c1: 30, r2: MAX_ROWS - 1, c2: 30 }, { fill: '#ffff00' }));
    wb.edit('Bold', () => s.patchStyle({ r1: 0, c1: 28, r2: 9999, c2: 32 }, { bold: true }));
    expect(s.styleAt(5000, 30)).toMatchObject({ bold: true, fill: '#ffff00' });
    expect(s.styleAt(5000, 29)?.fill).toBeUndefined();
  });

  it('whole columns and rows change the format kept where they cross the block', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Bold', () => s.patchStyle(BIG, { bold: true }));
    wb.edit('Italic', () => s.patchStyle({ r1: 0, c1: 3, r2: MAX_ROWS - 1, c2: 3 }, { italic: true }));
    expect(s.styleAt(2000, 3)).toMatchObject({ bold: true, italic: true });
    expect(s.styleAt(9000, 3)?.italic).toBe(true);
    expect(s.styleAt(2000, 4)?.italic).toBeFalsy();
    wb.edit('Not bold', () => s.patchStyle({ r1: 10, c1: 0, r2: 10, c2: MAX_COLS - 1 }, { bold: false }));
    expect(s.styleAt(10, 7)?.bold).toBeFalsy();
    expect(s.styleAt(11, 7)?.bold).toBe(true);
  });

  it('a look worked out per cell (Increase Indent) gives the empty cells the first cell\'s', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, 'a'); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { indent: 2 }); s.setInput(1, 0, 'b'); });
    wb.edit('Indent', () => s.patchEmpty({ r1: 0, c1: 0, r2: 99999, c2: 0 }, { indent: 3 }));
    expect(s.styleAt(0, 0)?.indent).toBe(2);
    // (a cell with no formatting of its own takes the block's)
    expect(s.styleAt(1, 0)?.indent).toBe(3);
    expect(s.styleAt(50000, 0)?.indent).toBe(3);
  });

  it('borders round a large block: its edges, not its inside', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => s.setInput(2, 2, 'x'));
    wb.edit('Outside Borders', () => s.setBorders(BIG, 'outside'));
    const b = (r: number, c: number) => s.styleAt(r, c)?.borders ?? {};
    expect(Object.keys(b(0, 0)).sort()).toEqual(['left', 'top']);
    expect(Object.keys(b(4999, 25)).sort()).toEqual(['bottom', 'right']);
    expect(Object.keys(b(2000, 0))).toEqual(['left']);
    expect(Object.keys(b(4999, 10))).toEqual(['bottom']);
    expect(Object.keys(b(2000, 10))).toEqual([]);
    expect(Object.keys(b(2, 2))).toEqual([]);
    wb.edit('All Borders', () => s.setBorders(BIG, 'all'));
    expect(Object.keys(b(2000, 10)).sort()).toEqual(['bottom', 'left', 'right', 'top']);
    expect(Object.keys(b(2, 2)).sort()).toEqual(['bottom', 'left', 'right', 'top']);
    wb.edit('No Border', () => s.setBorders(BIG, 'none'));
    expect(b(2000, 10)).toEqual({});
  });

  it('Clear Formats and Paste take it off; inserted rows move it', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Bold', () => s.patchStyle(BIG, { bold: true }));
    wb.edit('Clear Formats', () => s.clear({ r1: 100, c1: 0, r2: 199, c2: 25 }, 'formats'));
    expect(s.styleAt(150, 5)?.bold).toBeFalsy();
    expect(s.styleAt(99, 5)?.bold).toBe(true);
    expect(s.styleAt(200, 5)?.bold).toBe(true);
    wb.edit('Paste', () => s.paste({ row: 300, col: 3 }, { rows: 1, cols: 1, cells: [[{ input: 'p', style: { italic: true } }]], origin: null }));
    expect(s.styleAt(300, 3)).toEqual({ italic: true });
    expect(s.styleAt(300, 4)?.bold).toBe(true);
    wb.edit('Insert Rows', () => s.insertRows(0, 2));
    expect(s.styleAt(5001, 5)?.bold).toBe(true);
    expect(s.styleAt(5002, 5)?.bold).toBeFalsy();
    expect(s.styleAt(152, 5)?.bold).toBeFalsy();
    wb.edit('Delete Rows', () => s.deleteRows(0, 5002));
    expect(s.rangeStyles).toEqual([]);
  });
});

describe('saving a large formatted block to .xlsx', () => {
  it('writes each empty cell formatted, as Excel keeps them, and reads them back as blocks', async () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, '1'); s.setInput(2, 1, '2'); });
    // 3 columns of 20,000 rows: 60,000 cells
    wb.edit('Number Format', () => s.patchStyle({ r1: 0, c1: 0, r2: 19999, c2: 2 }, { numFmt: '0.000' }));
    wb.edit('Bold', () => s.patchStyle({ r1: 10000, c1: 1, r2: 19999, c2: 2 }, { bold: true }));
    wb.recalc();
    const bytes = await writeXlsx(wb, pictures);
    const xml = part(bytes, 'xl/worksheets/sheet1.xml');
    expect(xml).toMatch(/<dimension ref="A1:C20000"\/>/);
    expect(xml).toMatch(/<c r="C20000" s="\d+"\/>/);
    expect(xml).toMatch(/<c r="A2" s="\d+"\/><c r="B2" s="\d+"\/>/);
    expect(xml).not.toMatch(/r="D\d+"/);
    const { book } = await readXlsx(bytes);
    const t = book.sheet;
    for (const [r, c] of [[0, 0], [2, 1], [5, 2], [9999, 1], [10000, 1], [19999, 2], [15000, 0], [20000, 0], [5, 3]]) {
      expect(t.styleAt(r, c)?.numFmt, `${r},${c}`).toBe(s.styleAt(r, c)?.numFmt);
      expect(!!t.styleAt(r, c)?.bold, `${r},${c}`).toBe(!!s.styleAt(r, c)?.bold);
    }
    expect(t.shownText(0, 0)).toBe('1.000');
    // kept as blocks, not 60,000 cells
    expect(t.cells.size).toBeLessThan(100);
    expect(t.rangeStyles.length).toBeGreaterThan(0);
    // and saved again the same way
    const again = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(again.match(/<c /g)?.length).toBe(xml.match(/<c /g)?.length);
  });

  it('a few formatted empty cells read as cells, as before', async () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Bold', () => s.patchStyle({ r1: 0, c1: 0, r2: 9, c2: 9 }, { bold: true }));
    const { book } = await readXlsx(await writeXlsx(wb, pictures));
    expect(book.sheet.rangeStyles).toEqual([]);
    expect(book.sheet.cell(9, 9)?.style?.bold).toBe(true);
  });
});

describe('Format Painter from a whole column', () => {
  it('clicked on one cell, formats that column from the cell down', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const colA = { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 };
    wb.edit('Type', () => { s.setInput(0, 0, 'head'); s.setInput(1, 0, '2'); s.setInput(0, 3, 'top'); s.setInput(7, 3, 'below'); });
    wb.edit('Format', () => { s.patchStyle(colA, { numFmt: '0.0' }); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true }); });
    const block = s.copy(colA);
    expect(cellPaintTarget(block, { r1: 4, c1: 3, r2: 4, c2: 3 })).toEqual({ r1: 4, c1: 3, r2: MAX_ROWS - 1, c2: 3 });
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 4, c1: 3, r2: 4, c2: 3 }));
    // the picked column's first cell goes to the clicked one, and so on down
    expect(s.styleAt(4, 3)?.bold).toBe(true);
    expect(s.styleAt(5, 3)?.bold).toBeFalsy();
    expect(s.styleAt(5, 3)?.numFmt).toBe('0.0');
    expect(s.styleAt(7, 3)?.numFmt).toBe('0.0');
    expect(s.styleAt(MAX_ROWS - 1, 3)?.numFmt).toBe('0.0');
    // the rows above, and the column itself, stay as they were
    expect(s.styleAt(0, 3)?.numFmt).toBeUndefined();
    expect(s.styleAt(3, 3)?.numFmt).toBeUndefined();
    expect(s.colStyles.has(3)).toBe(false);
    wb.undo();
    expect(s.styleAt(500, 3)?.numFmt).toBeUndefined();
    // clicked in the first row: the whole column, as before
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 0, c1: 3, r2: 0, c2: 3 }));
    expect(s.colStyles.get(3)?.numFmt).toBe('0.0');
  });
});
