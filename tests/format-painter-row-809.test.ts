// The Format Painter with whole columns picked up and a whole row clicked (below the first row): every column of
// the sheet takes the picked column's formatting from that row down. It is done as one batch over all 16,384
// columns (one undo step, a few blocks kept), not column by column, which grew as the square of the columns.
import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { paintCells } from '../src/format-painter';

describe('Format Painter from a whole column onto a whole row', () => {
  it('paints every column from the row down quickly, in one undo step', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const colA = { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 };
    wb.edit('Type', () => { s.setInput(0, 0, 'head'); s.setInput(1, 0, '2'); s.setInput(0, 5, 'top'); });
    wb.edit('Format', () => { s.patchStyle(colA, { numFmt: '0.0' }); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true }); });
    // (a column with its own formatting: the rows above the clicked one keep it)
    wb.edit('Italic', () => s.patchStyle({ r1: 0, c1: 7, r2: MAX_ROWS - 1, c2: 7 }, { italic: true }));
    const block = s.copy(colA);
    const t0 = performance.now();
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 4, c1: 0, r2: 4, c2: MAX_COLS - 1 }));
    const ms = performance.now() - t0;
    // (column by column it took minutes and grew as the square of the columns (seconds and a list of 16,383 kept blocks); batched it takes some tens of milliseconds.
    // The bound is generous for a slow machine and still catches the square)
    expect(ms).toBeLessThan(1500);
    expect(s.rangeStyles.length).toBeLessThan(100);
    for (const c of [3, 7, 5000, MAX_COLS - 1]) {
      expect(s.styleAt(4, c)?.numFmt, String(c)).toBe('0.0');
      expect(s.styleAt(MAX_ROWS - 1, c)?.numFmt, String(c)).toBe('0.0');
      expect(s.styleAt(4, c)?.bold, String(c)).toBeFalsy();
      expect(s.styleAt(3, c)?.numFmt, String(c)).toBeUndefined();
    }
    expect(s.styleAt(0, 5)?.numFmt).toBeUndefined();
    expect(s.styleAt(2, 7)?.italic).toBe(true);
    expect(s.styleAt(4, 7)?.italic).toBeFalsy();
    wb.undo();
    expect(s.styleAt(4, 3)?.numFmt).toBeUndefined();
    expect(s.styleAt(4, 7)?.italic).toBe(true);
    expect(s.styleAt(500, MAX_COLS - 1)?.numFmt).toBeUndefined();
  });

  it('onto the first row (whole columns), quickly, without copying the column\'s look into every cell in use', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const colA = { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 };
    wb.edit('Type', () => { for (let i = 0; i < 40; i++) { s.setInput(i, 0, String(i)); s.setInput(i, 9, 'x'); } });
    wb.edit('Format', () => { s.patchStyle(colA, { numFmt: '0.0' }); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true }); });
    wb.edit('Italic', () => s.patchStyle({ r1: 3, c1: 0, r2: 3, c2: MAX_COLS - 1 }, { italic: true }));
    const block = s.copy(colA);
    const before = s.cells.size;
    const t0 = performance.now();
    // (2,000 columns: column by column this took seconds already, and the whole row minutes)
    const W = 2000;
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 0, c1: 0, r2: 0, c2: W - 1 }));
    expect(performance.now() - t0).toBeLessThan(1500);
    // (the header row's bold cell and the row with its own italic go into each column; the other rows show the columns' formatting)
    expect(s.cells.size - before).toBeLessThan(3 * W);
    for (const c of [5, 9, W - 1]) {
      expect(s.styleAt(0, c)?.bold, String(c)).toBe(true);
      expect(s.styleAt(50, c)?.numFmt, String(c)).toBe('0.0');
      expect(s.styleAt(50, c)?.bold, String(c)).toBeFalsy();
      expect(s.styleAt(3, c)?.numFmt, String(c)).toBe('0.0');
      expect(s.styleAt(MAX_ROWS - 1, c)?.numFmt, String(c)).toBe('0.0');
    }
    wb.undo();
    expect(s.styleAt(50, 9)?.numFmt).toBeUndefined();
    expect(s.styleAt(0, 9)?.bold).toBeFalsy();
  });
});
