// @vitest-environment jsdom
//
// Medium-severity spreadsheet bugs from the outside review of an earlier fix batch (coordinators
// #559): the Format Painter on whole rows, sparse sheets and the sheet's last row; SD files with
// records that can't be drawn and a frozen title row; and the Chart Pane's Copy. Files are built
// here; the molfile is a textbook molecule (ethanol).

import { describe, it, expect, vi } from 'vitest';
import { paintCells } from '../src/format-painter';
import { readSdf, sdfText, parseSdf } from '../src/io/sheet-files';
import { paneCopyRange } from '../src/ui/chart-editor';
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';

/** A V2000 molfile from atoms (symbol, x, y) and bonds (from, to, order), numbered from 1 (CTfile formats). */
function molfile(title: string, atoms: [string, number, number][], bonds: [number, number, number][]): string {
  const n = (v: number, w: number) => String(v).padStart(w);
  const f = (v: number) => v.toFixed(4).padStart(10);
  return [
    title, '  test', '',
    `${n(atoms.length, 3)}${n(bonds.length, 3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([el, x, y]) => `${f(x)}${f(y)}${f(0)} ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o]) => `${n(a, 3)}${n(b, 3)}${n(o, 3)}  0`),
    'M  END',
  ].join('\n');
}
const ETHANOL = molfile('', [['C', 0, 0], ['C', 1.299, 0.75], ['O', 2.598, 0]], [[1, 2, 1], [2, 3, 1]]);

describe('the Format Painter (coordinators #559)', () => {
  const book = () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { for (let r = 0; r < 3; r++) s.setInput(r, 0, String(r + 1)); s.setInput(0, 1, 'x'); });
    s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true });
    return s;
  };

  it('paints many whole rows of two looks over the columns in use, not all 16,384 of each row', () => {
    const s = book();
    s.patchStyle({ r1: 5, c1: 0, r2: 5, c2: MAX_COLS - 1 }, { italic: true });
    const block = s.copy({ r1: 5, c1: 0, r2: 6, c2: MAX_COLS - 1 });
    const set = s.setCell.bind(s);
    let n = 0;
    // (stops at 100,000 cells, so the code before the fix fails here instead of running out of memory)
    vi.spyOn(s, 'setCell').mockImplementation((...a: Parameters<typeof set>) => { if (++n > 100_000) throw new Error('a cell painted for each column of each row'); return set(...a); });
    paintCells(s, block, { r1: 100, c1: 0, r2: 1099, c2: MAX_COLS - 1 });
    expect(s.styleAt(100, 1)?.italic).toBe(true);
    expect(s.styleAt(101, 1)?.italic).toBeFalsy();
  });

  it('paints only the selection when a part of it is painted again: a copied A1:B1 painted on column C leaves D1 alone', () => {
    // (only row 1 in use: the cells in use of column C are C1 alone)
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { s.setInput(0, 0, 'a'); s.setInput(0, 1, 'b'); });
    s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true });
    s.patchStyle({ r1: 0, c1: 1, r2: 0, c2: 1 }, { italic: true });
    const block = s.copy({ r1: 0, c1: 0, r2: 0, c2: 1 });
    paintCells(s, block, { r1: 0, c1: 2, r2: MAX_ROWS - 1, c2: 2 });
    expect(s.styleAt(0, 2)?.bold).toBe(true);
    expect(s.styleAt(0, 3)?.bold).toBeFalsy();
    expect(s.styleAt(0, 3)?.italic).toBeFalsy();
  });

  it('on a sheet with one cell far away, paints the cells in use without a cell for each in between', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    // (a far cell makes the cells in use 9,000,000: more than are painted one by one)
    wb.build(() => { s.setInput(0, 0, 'a'); s.setInput(1, 0, 'b'); s.setInput(2999, 2999, 'far'); });
    s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true });
    const block = s.copy({ r1: 0, c1: 0, r2: 1, c2: 0 });
    const set = s.setCell.bind(s);
    let n = 0;
    vi.spyOn(s, 'setCell').mockImplementation((...a: Parameters<typeof set>) => { if (++n > 100_000) throw new Error('a cell painted for each empty cell'); return set(...a); });
    paintCells(s, block, { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 });
    expect(s.styleAt(0, 0)?.bold).toBe(true);
    expect(s.styleAt(1, 0)?.bold).toBeFalsy();
  });

  it('paints all of a small selection on the sheet\'s last row', () => {
    const s = book();
    s.patchStyle({ r1: 0, c1: 1, r2: 0, c2: 1 }, { italic: true });
    // A1 bold, B1 italic: two looks, painted on A1048576:D1048576
    const block = s.copy({ r1: 0, c1: 0, r2: 0, c2: 1 });
    paintCells(s, block, { r1: MAX_ROWS - 1, c1: 0, r2: MAX_ROWS - 1, c2: 3 });
    expect([0, 1, 2, 3].map((c) => [!!s.styleAt(MAX_ROWS - 1, c)?.bold, !!s.styleAt(MAX_ROWS - 1, c)?.italic])).toEqual([[true, false], [false, true], [true, false], [false, true]]);
  });
});

describe('SD files (coordinators #559)', () => {
  it('a record that can\'t be drawn is saved back as it was, not as an empty structure', () => {
    // (a counts line that isn't one: the molfile can't be read)
    const broken = 'broken\n  test\n\n  ?  ?\nM  END';
    const { book, warnings } = readSdf(`${broken}\n> <ID>\nA-1\n\n$$$$\n`, 'compounds');
    expect(warnings.join(' ')).toMatch(/could not be read/);
    const back = parseSdf(sdfText(book.sheet, book.drawingStyle));
    expect(back[0].molblock).toBe(broken);
    expect(back[0].data).toEqual([['ID', 'A-1']]);
  });

  it('a frozen title row above the real header row does not name the data items', () => {
    const wb = readSdf(`${ETHANOL}\n> <Yield>\n85\n\n$$$$\n`, 'compounds').book;
    const s = wb.sheet;
    wb.build(() => {
      s.insertRows(0, 1);
      s.setInput(0, 1, 'Screening results');
      // (the structure column's header no longer reads Structure)
      s.setInput(1, 0, 'Drawn');
      s.setFrozen(1, 0);
    });
    const back = parseSdf(sdfText(s, wb.drawingStyle));
    expect(back[0].data).toEqual([['Yield', '85']]);
  });
});

describe('the Chart Pane\'s Copy and Cut (coordinators #559)', () => {
  it('takes the selection with its blank cells, and cuts down only whole columns, rows and huge selections', () => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setInput(0, 0, 'a'));
    expect(paneCopyRange(wb.sheet, { r1: 0, c1: 0, r2: 1, c2: 2 })).toEqual({ r1: 0, c1: 0, r2: 1, c2: 2 });
    expect(paneCopyRange(wb.sheet, { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 })).toEqual({ r1: 0, c1: 0, r2: 0, c2: 0 });
  });
});
