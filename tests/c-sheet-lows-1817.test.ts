// Lows of the Spreadsheet, the Lab Calculator and Search (coordinators #1817 and #1863).
//
// Outside facts used: 0 °C is 273.15 K and 32 °F (BIPM, The International System of Units, 9th edition, 2019, section 2.3.1 and
// NIST Special Publication 811, appendix B.8). Excel's grid is 1,048,576 rows by 16,384 columns.

import { describe, expect, it, vi } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { valueNames, type PivotValueField } from '../src/sheet/pivot';
import { readFlashPoint, readTemperature } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { tempCell } from '../src/kb/compounds';
import { COMMAND_NAMES } from '../src/editor/keymap';

vi.setConfig({ testTimeout: 60000 });

describe('borders and fill on whole columns and rows', () => {
  const sheet = () => {
    const s = new Workbook(['Sheet1']).sheets[0];
    s.setInput(400000, 1, 'last');
    s.setInput(2, 900, 'far');
    return s;
  };
  const columns = (c1: number, c2: number) => ({ r1: 0, c1, r2: MAX_ROWS - 1, c2 });
  const line = { style: 'thin' };

  it('leave the empty cells as they are and show in all of them', () => {
    const s = sheet();
    s.patchStyle(columns(0, 2), { fill: '#ffff00' });
    s.setBorders(columns(0, 2), 'all');
    s.patchStyle({ r1: 0, c1: 0, r2: 5000, c2: MAX_COLS - 1 }, { italic: true, fill: '#00ff00' });
    s.setBorders({ r1: 6000, c1: 0, r2: 9000, c2: MAX_COLS - 1 }, 'all');
    // (before: a cell for every one of the 400,001 rows of three columns)
    expect(s.cells.size).toBeLessThan(50);
    expect(s.styleAt(300000, 0)).toEqual({ fill: '#ffff00', borders: { top: line, right: line, bottom: line, left: line } });
    expect(s.styleAt(400000, 1)).toEqual(s.styleAt(300000, 0));
    expect(s.styleAt(900000, 2)).toEqual(s.styleAt(300000, 0));
    expect(s.styleAt(3000, 1)).toEqual({ ...s.styleAt(300000, 0), fill: '#00ff00', italic: true });
    expect(s.styleAt(2, 900)).toEqual({ fill: '#00ff00', italic: true });
    expect(s.styleAt(3000, 5)).toEqual({ fill: '#00ff00', italic: true });
    expect(s.styleAt(300000, 3)).toBeUndefined();
    expect(s.styleAt(7000, 700)).toEqual({ borders: { top: line, right: line, bottom: line, left: line } });
  });

  it('take a fill or border of the Normal style off empty cells too, and keep the rest of it', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheets[0];
    wb.normalStyle = { fill: '#cccccc', italic: true, borders: { top: { style: 'thin' } } };
    s.setInput(5, 1, 'x');
    s.patchStyle(columns(0, 1), { fill: undefined });
    s.patchStyle({ r1: 20, c1: 0, r2: 21, c2: MAX_COLS - 1 }, { fill: undefined });
    for (const [r, c] of [[2, 0], [5, 1], [900, 1], [20, 7]]) expect(s.styleAt(r, c), `${r},${c}`).toEqual({ italic: true, borders: { top: line } });
    s.setBorders(columns(0, 1), 'none');
    for (const [r, c] of [[2, 0], [5, 1], [900, 1]]) expect(s.styleAt(r, c), `${r},${c}`).toEqual({ italic: true });
    expect(s.styleAt(2, 2)).toEqual(wb.normalStyle);
  });

  it('draw an outside border down the sides and along the top, and No Border takes it off', () => {
    const s = sheet();
    s.setBorders(columns(0, 2), 'outside');
    expect(s.styleAt(0, 0)?.borders).toEqual({ top: line, left: line });
    expect(s.styleAt(0, 1)?.borders).toEqual({ top: line });
    expect(s.styleAt(0, 2)?.borders).toEqual({ top: line, right: line });
    expect(s.styleAt(300000, 0)?.borders).toEqual({ left: line });
    expect(s.styleAt(300000, 1)?.borders).toBeUndefined();
    expect(s.styleAt(300000, 2)?.borders).toEqual({ right: line });
    s.setBorders(columns(0, 2), 'none');
    for (const [r, c] of [[0, 0], [0, 1], [0, 2], [300000, 0], [300000, 2], [400000, 1]]) expect(s.styleAt(r, c)?.borders, `${r},${c}`).toBeUndefined();
    // over the whole sheet, a formatted row has the left edge too
    s.patchStyle({ r1: 5, c1: 0, r2: 5, c2: MAX_COLS - 1 }, { bold: true });
    s.setBorders(columns(0, MAX_COLS - 1), 'outside');
    for (const r of [4, 5, 6]) expect(s.styleAt(r, 0)?.borders?.left, `${r}`).toEqual(line);
    expect(s.lastCol).toBe(900);
    // and so have the rows of a block of them on an empty sheet, and a few cells on their own
    const e = new Workbook(['Sheet1']).sheets[0];
    e.setBorders({ r1: 0, c1: 0, r2: 4, c2: MAX_COLS - 1 }, 'outside');
    for (const r of [0, 2, 4]) expect(e.styleAt(r, 0)?.borders?.left, `${r}`).toEqual(line);
    e.setBorders({ r1: 7, c1: 2, r2: 7, c2: 3 }, 'top');
    expect(e.styleAt(7, 3)).toEqual({ borders: { top: line } });
  });
});

describe('thousands of PivotTable values from one field', () => {
  it('are numbered without counting from 2 for each', () => {
    // the number of times a name is looked for grows with the values, not with their square
    const looked = vi.spyOn(Set.prototype, 'has');
    const names = valueNames(Array.from({ length: 2000 }, () => ({ field: 'Yield', fn: 'sum' }) as PivotValueField), ['Yield']);
    const times = looked.mock.calls.length;
    looked.mockRestore();
    expect(times).toBeLessThan(10000);
    expect([names[0], names[1], names[1999]]).toEqual(['Sum of Yield', 'Sum of Yield2', 'Sum of Yield2000']);
    expect(valueNames([{ field: 'Yield', fn: 'sum' }, { field: 'Yield', fn: 'sum' }, { field: 'yield', fn: 'sum' }] as PivotValueField[], ['Sum of Yield2'])).toEqual(['Sum of Yield', 'Sum of Yield3', 'Sum of yield4']);
  });
});

describe('command names in Search', () => {
  it('have their note in title case', () => {
    expect(COMMAND_NAMES['breaks-continuous']).toBe('Section Break (Continuous)');
    expect(COMMAND_NAMES['breaks-nextPage']).toBe('Section Break (Next Page)');
    expect(COMMAND_NAMES['cell-bold']).toBe('Bold (Cells)');
    expect(COMMAND_NAMES['zotero-menu']).toBe('Zotero (Menu)');
    // (a key named in the note, "Tab on a chair", is a hint, not part of the name)
    const small = Object.values(COMMAND_NAMES).filter((n) => /\((?!or )[a-z]/.test(n));
    expect(small).toEqual([]);
  });
});
