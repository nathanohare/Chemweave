// The Format Painter with whole columns picked up and a whole row clicked (below the first row): every column of
// the sheet takes the picked column's formatting from that row down. It is done as one batch over all 16,384
// columns (one undo step, a few blocks kept), not column by column, which grew as the square of the columns.
import { describe, it, expect, vi } from 'vitest';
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

describe('Format Painter with cells formatted on their own, or columns that alternate', () => {
  const border = { borders: { bottom: { style: 'thin' as const, color: '#000000' } } };

  it('lays a picked column\'s 300 cells with their own borders across a whole row as blocks, quickly, undone quickly', () => {
    for (const row of [0, 4]) {
      const wb = new Workbook();
      const s = wb.sheet;
      wb.edit('Borders', () => { for (let i = 0; i < 300; i++) s.patchStyle({ r1: i, c1: 0, r2: i, c2: 0 }, border); });
      const block = s.copy({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 });
      // (a cell made for each bordered cell in every column, as the code before the fix did, takes
      // minutes here: stop it after 100,000 cells, so the test fails at once there)
      let made = 0;
      const setCell = s.setCell.bind(s);
      const spy = vi.spyOn(s, 'setCell').mockImplementation((...a: Parameters<typeof s.setCell>) => {
        if (++made > 100_000) throw new Error('made a cell for every bordered cell in every column');
        return setCell(...a);
      });
      const t0 = performance.now();
      // (row 0: whole columns, every column; row 4: the whole row 5 clicked)
      wb.edit('Format Painter', () => paintCells(s, block, { r1: row, c1: 0, r2: row ? row : MAX_ROWS - 1, c2: MAX_COLS - 1 }));
      // (a cell for each of them in every column took 8.5 seconds and made 4.9 million cells; as
      // blocks it takes some milliseconds. The bound is generous for a slow machine)
      expect(performance.now() - t0, String(row)).toBeLessThan(1500);
      expect(s.cells.size, String(row)).toBeLessThan(1000);
      expect(s.rangeStyles.length, String(row)).toBeLessThanOrEqual(300);
      for (const c of [1, 9000, MAX_COLS - 1]) {
        expect(s.styleAt(row + 3, c)?.borders?.bottom?.style, `${row} ${c}`).toBe('thin');
        expect(s.styleAt(400, c)?.borders, `${row} ${c}`).toBeUndefined();
      }
      // (row 5 down: the rows above keep their look)
      if (row) expect(s.styleAt(2, 9000)?.borders).toBeUndefined();
      spy.mockRestore();
      const t1 = performance.now();
      wb.undo();
      expect(performance.now() - t1).toBeLessThan(500);
      expect(s.styleAt(row + 3, 9000)?.borders).toBeUndefined();
      expect(s.styleAt(3, 0)?.borders?.bottom?.style).toBe('thin');
    }
  });

  it('keeps two alternating column looks painted from a row far down as a few blocks', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Format', () => { s.patchStyle({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 }, { italic: true }); s.patchStyle({ r1: 0, c1: 1, r2: MAX_ROWS - 1, c2: 1 }, { bold: true }); });
    const block = s.copy({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 1 });
    const row = 600000;
    const t0 = performance.now();
    wb.edit('Format Painter', () => paintCells(s, block, { r1: row, c1: 0, r2: row, c2: MAX_COLS - 1 }));
    expect(performance.now() - t0).toBeLessThan(1500);
    // (a block below the row for each of the 16,384 columns, as their looks alternate, was 16,384 blocks)
    expect(s.rangeStyles.length).toBeLessThan(10);
    expect(s.styleAt(row + 3, 5000)?.italic).toBe(true);
    expect(s.styleAt(row + 3, 5001)?.bold).toBe(true);
    expect(s.styleAt(row + 3, 5001)?.italic).toBeFalsy();
    expect(s.styleAt(row - 1, 5000)?.italic).toBeFalsy();
    expect(s.styleAt(row - 1, 1)?.bold).toBe(true);
    wb.undo();
    expect(s.styleAt(row + 3, 5000)?.italic).toBeFalsy();
  });

  // (rows formatted on their own above the clicked row cut the blocks kept for the rows above into
  // runs: each run's blocks are joined across the columns, and the side needing fewer blocks in all is
  // the one kept as blocks)
  const guarded = (s: Workbook['sheet']) => {
    const set = s.setRangeStyles.bind(s);
    return vi.spyOn(s, 'setRangeStyles').mockImplementation((list) => {
      if (list.length > 100_000) throw new Error('a block for each column in each run of rows');
      return set(list);
    });
  };
  it('keeps the rows above as one block a run when rows above have their own formatting', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Format', () => {
      s.patchStyle({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 }, { italic: true });
      s.patchStyle({ r1: 0, c1: 1, r2: MAX_ROWS - 1, c2: 1 }, { bold: true });
      for (let k = 0; k < 1000; k++) s.patchStyle({ r1: 2 * k + 1, c1: 0, r2: 2 * k + 1, c2: MAX_COLS - 1 }, { underline: true });
    });
    const block = s.copy({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 1 });
    const row = 600000;
    const spy = guarded(s);
    const t0 = performance.now();
    wb.edit('Format Painter', () => paintCells(s, block, { r1: row, c1: 0, r2: row, c2: MAX_COLS - 1 }));
    spy.mockRestore();
    // (16,382 columns times 1,001 runs of rows was 16 million blocks)
    expect(s.rangeStyles.length).toBeLessThan(5000);
    expect(s.styleAt(row + 3, 5000)?.italic).toBe(true);
    expect(s.styleAt(row + 3, 5001)?.bold).toBe(true);
    expect(s.styleAt(row - 1, 5000)?.italic).toBeFalsy();
    expect(s.styleAt(2, 5000)?.italic).toBeFalsy();
    expect(s.styleAt(3, 5000)?.underline).toBe(true);
    wb.undo();
    expect(s.styleAt(row + 3, 5000)?.italic).toBeFalsy();
  });

  it('keeps the rows below as blocks when the rows above would need far more, for alternating looks', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Format', () => {
      s.patchStyle({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 }, { bold: true });
      for (let k = 0; k < 1000; k++) s.patchStyle({ r1: 2 * k + 1, c1: 0, r2: 2 * k + 1, c2: MAX_COLS - 1 }, { underline: true });
    });
    // (a bold column and a plain one: every other column changes, so the blocks above can't be joined across)
    const block = s.copy({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 1 });
    const row = 600000;
    const spy = guarded(s);
    const t0 = performance.now();
    wb.edit('Format Painter', () => paintCells(s, block, { r1: row, c1: 0, r2: row, c2: MAX_COLS - 1 }));
    spy.mockRestore();
    // (8,191 columns times 1,001 runs above was 8 million blocks; below, one a column)
    expect(s.rangeStyles.length).toBeLessThanOrEqual(MAX_COLS + 10);
    expect(s.styleAt(row + 3, 5000)?.bold).toBe(true);
    expect(s.styleAt(row + 3, 5001)?.bold).toBeFalsy();
    expect(s.styleAt(MAX_ROWS - 1, 5002)?.bold).toBe(true);
    expect(s.styleAt(row - 1, 5000)?.bold).toBeFalsy();
    expect(s.styleAt(2, 0)?.bold).toBe(true);
    expect(s.styleAt(3, 5000)?.underline).toBe(true);
    wb.undo();
    expect(s.styleAt(row + 3, 5000)?.bold).toBeFalsy();
  });

  it('keeps few blocks for alternating looks with rows of their own formatting both above and below the clicked row', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Format', () => {
      s.patchStyle({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 }, { bold: true });
      for (let k = 0; k < 500; k++) s.patchStyle({ r1: 2 * k + 1, c1: 0, r2: 2 * k + 1, c2: MAX_COLS - 1 }, { underline: true });
      for (let k = 0; k < 500; k++) s.patchStyle({ r1: 700000 + 2 * k, c1: 0, r2: 700000 + 2 * k, c2: MAX_COLS - 1 }, { italic: true });
    });
    wb.edit('Type', () => s.setInput(700998, 6000, 'x'));
    // (a bold column and a plain one: every other column changes, so neither side's blocks join across)
    const block = s.copy({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 1 });
    const row = 600000;
    const spy = guarded(s);
    wb.edit('Format Painter', () => paintCells(s, block, { r1: row, c1: 0, r2: row, c2: MAX_COLS - 1 }));
    spy.mockRestore();
    // (8,192 columns times about 500 runs of rows on either side was about 4 million blocks)
    expect(s.rangeStyles.length).toBeLessThan(4 * MAX_COLS);
    expect(s.styleAt(row + 3, 5000)?.bold).toBe(true);
    expect(s.styleAt(row + 3, 5001)?.bold).toBeFalsy();
    expect(s.styleAt(700001, 5000)?.bold).toBe(true);
    expect(s.styleAt(700002, 5000)?.italic).toBe(true);
    // (the rows formatted on their own take the copied looks across the sheet up to a limit; past it,
    // their empty cells show the row's own formatting, and their cells in use still take the copied looks)
    expect(s.styleAt(700002, 5000)?.bold).toBe(true);
    expect(s.styleAt(700998, 5000)?.italic).toBe(true);
    expect(s.styleAt(700998, 5001)?.bold).toBeFalsy();
    expect(s.styleAt(700998, 6000)?.bold).toBe(true);
    expect(s.styleAt(MAX_ROWS - 1, 5002)?.bold).toBe(true);
    expect(s.styleAt(row - 1, 5000)?.bold).toBeFalsy();
    expect(s.styleAt(2, 5000)?.bold).toBeFalsy();
    expect(s.styleAt(2, 0)?.bold).toBe(true);
    expect(s.styleAt(3, 5000)?.underline).toBe(true);
    expect(s.styleAt(3, 5000)?.bold).toBeFalsy();
    wb.undo();
    expect(s.styleAt(row + 3, 5000)?.bold).toBeFalsy();
    expect(s.styleAt(3, 5000)?.underline).toBe(true);
    expect(s.rangeStyles.length).toBe(0);
  });

  it('paints a picked row with cells of their own looks onto every row in use with one paste, quickly', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Format', () => {
      for (let c = 0; c < 30; c++) s.patchStyle({ r1: 0, c1: c, r2: 0, c2: c }, border);
      s.patchStyle({ r1: 1, c1: 0, r2: 1, c2: MAX_COLS - 1 }, { italic: true });
      for (let r = 0; r < 20000; r++) s.setInput(r, 0, 'x');
    });
    const block = s.copy({ r1: 0, c1: 0, r2: 1, c2: MAX_COLS - 1 });
    const paste = vi.spyOn(s, 'paste');
    const t0 = performance.now();
    wb.edit('Format Painter', () => paintCells(s, block, { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }));
    // (a paste for each pair of rows in use took 16 seconds; one paste some hundreds of milliseconds)
    expect(performance.now() - t0).toBeLessThan(4000);
    expect(paste).toHaveBeenCalledTimes(1);
    expect(s.styleAt(10000, 5)?.borders?.bottom?.style).toBe('thin');
    expect(s.styleAt(10001, 5)?.italic).toBe(true);
    expect(s.styleAt(10001, 5)?.borders).toBeUndefined();
    wb.undo();
    expect(s.styleAt(10000, 5)?.borders).toBeUndefined();
  });
});
