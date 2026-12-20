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
  }, 30_000); // (up to 3.4 s on a slow Checks machine, near the 5 s default; only the time limit changed)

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
    wb.edit('Format', () => {
      s.patchStyle(colA, { numFmt: '0.0' });
      s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true });
      s.patchStyle({ r1: 5, c1: 0, r2: 5, c2: 0 }, { italic: true });
    });
    const block = s.copy(colA);
    expect(cellPaintTarget(block, { r1: 4, c1: 3, r2: 4, c2: 3 })).toEqual({ r1: 4, c1: 3, r2: MAX_ROWS - 1, c2: 3 });
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 4, c1: 3, r2: 4, c2: 3 }));
    // each row from the clicked one down takes the picked column's same row: the bold header
    // (row 1) stays out of the data, and row 6's italic lands on row 6
    expect(s.styleAt(4, 3)?.bold).toBeFalsy();
    expect(s.styleAt(4, 3)?.numFmt).toBe('0.0');
    expect(s.styleAt(5, 3)?.italic).toBe(true);
    expect(s.styleAt(4, 3)?.italic).toBeFalsy();
    expect(s.styleAt(6, 3)?.italic).toBeFalsy();
    expect(s.styleAt(5, 3)?.bold).toBeFalsy();
    expect(s.styleAt(5, 3)?.numFmt).toBe('0.0');
    expect(s.styleAt(0, 3)?.bold).toBeFalsy();
    expect(s.styleAt(7, 3)?.numFmt).toBe('0.0');
    expect(s.styleAt(MAX_ROWS - 1, 3)?.numFmt).toBe('0.0');
    // the rows above stay as they were (the column takes the format, the few rows above hold theirs)
    expect(s.styleAt(0, 3)?.numFmt).toBeUndefined();
    expect(s.styleAt(3, 3)?.numFmt).toBeUndefined();
    wb.undo();
    expect(s.styleAt(500, 3)?.numFmt).toBeUndefined();
    // clicked in the first row: the whole column, as before
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 0, c1: 3, r2: 0, c2: 3 }));
    expect(s.colStyles.get(3)?.numFmt).toBe('0.0');
  });
});

describe('Format Painter from a whole column, clicked far down', () => {
  it('formats the same rows from the clicked one down, in one undo step, and the file stays small', async () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const colA = { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 };
    wb.edit('Type', () => { s.setInput(0, 0, 'head'); s.setInput(MAX_ROWS - 3, 0, '1'); });
    wb.edit('Format', () => { s.patchStyle(colA, { numFmt: '0.0' }); s.patchStyle({ r1: MAX_ROWS - 3, c1: 0, r2: MAX_ROWS - 3, c2: 0 }, { bold: true }); });
    const block = s.copy(colA);
    const at = MAX_ROWS - 5;
    wb.edit('Format Painter', () => paintCells(s, block, { r1: at, c1: 3, r2: at, c2: 3 }));
    expect(s.styleAt(at - 1, 3)?.numFmt).toBeUndefined();
    expect(s.styleAt(at, 3)?.numFmt).toBe('0.0');
    expect(s.styleAt(MAX_ROWS - 3, 3)?.bold).toBe(true);
    expect(s.styleAt(MAX_ROWS - 4, 3)?.bold).toBeFalsy();
    expect(s.styleAt(MAX_ROWS - 1, 3)?.numFmt).toBe('0.0');
    expect(s.styleAt(0, 3)?.bold).toBeFalsy();
    const bytes = await writeXlsx(wb, pictures);
    expect(part(bytes, 'xl/worksheets/sheet1.xml').length).toBeLessThan(20000);
    const { book } = await readXlsx(bytes);
    for (const r of [0, at - 1, at, MAX_ROWS - 4, MAX_ROWS - 3, MAX_ROWS - 1]) {
      expect(book.sheet.styleAt(r, 3)?.numFmt, String(r)).toBe(s.styleAt(r, 3)?.numFmt);
      expect(!!book.sheet.styleAt(r, 3)?.bold, String(r)).toBe(!!s.styleAt(r, 3)?.bold);
    }
    wb.undo();
    expect(s.styleAt(MAX_ROWS - 3, 3)?.bold).toBeFalsy();
    expect(s.styleAt(at, 3)?.numFmt).toBeUndefined();
  });
});

describe('changes inside a kept block', () => {
  it('taking a format off part of the block takes it off there (empty and typed cells)', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => s.setInput(5, 0, 'typed'));
    wb.edit('Bold', () => s.patchStyle(BIG, { bold: true }));
    wb.edit('Bold off', () => s.patchStyle({ r1: 10, c1: 1, r2: 20, c2: 1 }, { bold: false }));
    expect(s.styleAt(15, 1)?.bold).toBeFalsy();
    expect(s.styleAt(21, 1)?.bold).toBe(true);
    wb.edit('Bold off', () => s.patchStyle({ r1: 5, c1: 0, r2: 5, c2: 0 }, { bold: false }));
    expect(s.styleAt(5, 0)?.bold).toBeFalsy();
    wb.edit('Border', () => s.setBorders(BIG, 'all'));
    wb.edit('No Border', () => s.setBorders({ r1: 30, c1: 2, r2: 30, c2: 2 }, 'none'));
    expect(s.styleAt(30, 2)?.borders).toBeUndefined();
    expect(s.styleAt(31, 2)?.borders?.top).toBeTruthy();
  });

  it('a column format set over a block (a unit column\'s number format) shows in it', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Bold', () => s.patchStyle(BIG, { bold: true }));
    wb.edit('Format', () => s.patchColumn(4, { numFmt: '0.0' }));
    expect(s.styleAt(2000, 4)).toMatchObject({ bold: true, numFmt: '0.0' });
    expect(s.styleAt(9000, 4)?.numFmt).toBe('0.0');
    expect(s.styleAt(2000, 5)?.numFmt).toBeUndefined();
  });

  it('a block reaching the last row stays inside the sheet when rows go in, and deleting rows shortens it', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Bold', () => s.patchStyle({ r1: MAX_ROWS - 100000, c1: 0, r2: MAX_ROWS - 1, c2: 0 }, { bold: true }));
    wb.edit('Insert Rows', () => s.insertRows(0, 10));
    expect(s.rangeStyles[0].range).toEqual({ r1: MAX_ROWS - 99990, c1: 0, r2: MAX_ROWS - 1, c2: 0 });
    wb.edit('Delete Rows', () => s.deleteRows(0, 10));
    expect(s.rangeStyles[0].range).toEqual({ r1: MAX_ROWS - 100000, c1: 0, r2: MAX_ROWS - 11, c2: 0 });
    // (formatting the whole of it again replaces it, rather than piling up)
    wb.edit('Italic', () => s.patchStyle({ r1: MAX_ROWS - 100000, c1: 0, r2: MAX_ROWS - 1, c2: 0 }, { italic: true }));
    expect(s.rangeStyles.length).toBe(2);
  });

  it('the plain look set over nothing keeps no block', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Format', () => s.setRangeStyle({ r1: 0, c1: 0, r2: 99999, c2: 0 }, undefined));
    expect(s.rangeStyles).toEqual([]);
  });
});

describe('copying whole columns with a kept block', () => {
  it('Paste and the Format Painter carry the block past the rows in use', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const colA = { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 };
    wb.edit('Type', () => s.setInput(0, 0, 'head'));
    wb.edit('Bold', () => s.patchStyle({ r1: 0, c1: 0, r2: 99999, c2: 0 }, { bold: true }));
    const block = s.copy(colA);
    expect(block.cells.length).toBeLessThan(10);
    wb.edit('Paste Formatting', () => s.paste({ row: 0, col: 2 }, block, 'formats'));
    expect(s.styleAt(50000, 2)?.bold).toBe(true);
    expect(s.styleAt(100000, 2)?.bold).toBeFalsy();
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 0, c1: 4, r2: 0, c2: 4 }));
    expect(s.styleAt(50000, 4)?.bold).toBe(true);
    // from a row down: the block stays on its own rows, from the clicked row down
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 10, c1: 6, r2: 10, c2: 6 }));
    expect(s.styleAt(10, 6)?.bold).toBe(true);
    expect(s.styleAt(50000, 6)?.bold).toBe(true);
    expect(s.styleAt(99999, 6)?.bold).toBe(true);
    expect(s.styleAt(100000, 6)?.bold).toBeFalsy();
    expect(s.styleAt(9, 6)?.bold).toBeFalsy();
  });
});

describe('saving after the Format Painter from a whole column, clicked low in a column', () => {
  it('keeps the sheet small: the column takes the format, the few rows above keep theirs', async () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const colA = { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 };
    wb.edit('Type', () => { s.setInput(0, 0, 'head'); s.setInput(0, 3, 'top'); s.setInput(2, 3, 'x'); });
    wb.edit('Format', () => { s.patchStyle(colA, { numFmt: '0.0' }); s.patchStyle({ r1: 0, c1: 3, r2: MAX_ROWS - 1, c2: 3 }, { italic: true }); });
    const block = s.copy(colA);
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 4, c1: 3, r2: 4, c2: 3 }));
    expect(s.styleAt(1, 3)?.italic).toBe(true);
    expect(s.styleAt(2, 3)?.italic).toBe(true);
    expect(s.styleAt(1, 3)?.numFmt).toBeUndefined();
    expect(s.styleAt(5000, 3)?.numFmt).toBe('0.0');
    expect(s.styleAt(5000, 3)?.italic).toBeFalsy();
    wb.recalc();
    const bytes = await writeXlsx(wb, pictures);
    const xml = part(bytes, 'xl/worksheets/sheet1.xml');
    expect(xml.length).toBeLessThan(20000);
    const { book } = await readXlsx(bytes);
    for (const r of [0, 1, 2, 3, 4, 5, 5000, MAX_ROWS - 1]) {
      expect(book.sheet.styleAt(r, 3)?.numFmt, String(r)).toBe(s.styleAt(r, 3)?.numFmt);
      expect(!!book.sheet.styleAt(r, 3)?.italic, String(r)).toBe(!!s.styleAt(r, 3)?.italic);
    }
  });
});

describe('which formatting a cell shows', () => {
  it('its own, else its block\'s, else its row\'s, else its column\'s', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Column', () => s.setColStyle(2, { numFmt: '0.0', fill: '#00ff00' }));
    wb.edit('Row', () => s.setRowStyle(7, { numFmt: '0.00' }));
    wb.edit('Block', () => s.setRangeStyle({ r1: 5, c1: 1, r2: 9, c2: 3 }, { numFmt: '0.000' }));
    wb.edit('Cell', () => s.setCell(7, 3, { style: { numFmt: '0.0000' } }));
    expect(s.styleAt(7, 3)?.numFmt).toBe('0.0000'); // the cell's own
    expect(s.styleAt(7, 2)?.numFmt).toBe('0.000'); // in the block, on the row, in the column
    expect(s.styleAt(7, 4)?.numFmt).toBe('0.00'); // on the row, in no block
    expect(s.styleAt(3, 2)?.numFmt).toBe('0.0'); // only the column
    // a cell typed in starts with what it showed
    wb.edit('Type', () => { s.setInput(7, 2, '1'); s.setInput(7, 5, '1'); s.setInput(20, 2, '1'); });
    expect(s.shownText(7, 2)).toBe('1.000');
    expect(s.shownText(7, 5)).toBe('1.00');
    expect(s.shownText(20, 2)).toBe('1.0');
    // a format taken off a cell over a formatted row keeps the plain look
    wb.edit('Row', () => s.setRowStyle(30, { bold: true }));
    wb.edit('Bold off', () => s.patchStyle({ r1: 30, c1: 4, r2: 30, c2: 4 }, { bold: false }));
    expect(s.styleAt(30, 4)?.bold).toBeFalsy();
    expect(s.styleAt(30, 5)?.bold).toBe(true);
  });
});

describe('formatted rows: saving, column formats and copies', () => {
  it('a plain cell over a formatted row is saved plain, and opens plain', async () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Row', () => s.setRowStyle(3, { fill: '#ffff00' }));
    wb.edit('Type', () => { s.setInput(3, 1, 'plain'); s.setCell(3, 1, { input: 'plain', style: {} }); s.setCell(3, 4, { style: {} }); });
    expect(s.styleAt(3, 1)?.fill).toBeUndefined();
    const xml = part(await writeXlsx(wb, pictures), 'xl/worksheets/sheet1.xml');
    expect(xml).toMatch(/<c r="B4" s="0"/);
    const { book } = await readXlsx(await writeXlsx(wb, pictures));
    expect(book.sheet.styleAt(3, 1)?.fill).toBeUndefined();
    expect(book.sheet.styleAt(3, 4)?.fill).toBeUndefined();
    expect(book.sheet.styleAt(3, 2)?.fill).toBe('#ffff00');
  });

  it('a column format (a unit column\'s) reaches the cells where it crosses formatted rows', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Row', () => s.setRowStyle(6, { bold: true }));
    wb.edit('Format', () => s.patchColumn(2, { numFmt: '0.00' }));
    expect(s.styleAt(6, 2)).toMatchObject({ bold: true, numFmt: '0.00' });
    expect(s.styleAt(6, 3)?.numFmt).toBeUndefined();
    expect(s.styleAt(50, 2)?.numFmt).toBe('0.00');
  });

  it('copying whole rows reads only the columns in use, and carries a block past them', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, 'a'); s.setInput(1, 2, 'b'); });
    wb.edit('Fill', () => s.setRangeStyle({ r1: 0, c1: 5, r2: 1, c2: 12000 }, { fill: '#ff0000' }));
    const block = s.copy({ r1: 0, c1: 0, r2: 1, c2: MAX_COLS - 1 });
    expect(block.cells[0].length).toBe(3);
    wb.edit('Paste', () => s.paste({ row: 10, col: 0 }, block, 'formats'));
    expect(s.styleAt(10, 10000)?.fill).toBe('#ff0000');
    expect(s.styleAt(11, 5)?.fill).toBe('#ff0000');
    expect(s.styleAt(10, 4)?.fill).toBeUndefined();
  });
});
