// @vitest-environment jsdom
//
// Spreadsheet batch 10 ([B]): Advanced Filter copying over its own list, Paste Special of whole
// columns, text pasted from another program into a column with a unit format, and charts that
// take a series from each of two sheets. Every file is built here (nothing made by another
// program); the chemistry is textbook.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook, type CellBlock } from '../src/sheet/workbook';
import { rig, stubBrowser } from './review-batch12-harness';
import { applyAdvancedFilter, pasteSpecial } from '../src/sheet/data-tools';
import { chartFromRange, chartData } from '../src/sheet/chart';
import { MAX_ROWS, MAX_COLS } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { queryOfTable, queryTable } from '../src/sheet/query-sheet';
import type { Query } from '../src/sheet/query';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };

describe('Advanced Filter copying onto its own list (coordinators #267)', () => {
  it('reads the list before clearing the place copied to, so a place over the list copies its rows, not blanks', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => {
      s.setInput(0, 0, 'Solvent'); s.setInput(0, 1, 'Yield');
      s.setInput(1, 0, 'THF'); s.setInput(1, 1, '80');
      s.setInput(2, 0, 'DCM'); s.setInput(2, 1, '60');
      s.setInput(3, 0, 'THF'); s.setInput(3, 1, '72');
      s.setInput(0, 5, 'Solvent'); s.setInput(1, 5, 'THF');
    });
    wb.edit('Advanced Filter', () => {
      applyAdvancedFilter(s, { list: { r1: 0, c1: 0, r2: 3, c2: 1 }, criteria: { r1: 0, c1: 5, r2: 1, c2: 5 }, copyTo: { row: 1, col: 0 } });
    });
    const col = (c: number) => [0, 1, 2, 3, 4].map((r) => s.effectiveInput(r, c) ?? '');
    expect(col(0)).toEqual(['Solvent', 'Solvent', 'THF', 'THF', '']);
    expect(col(1)).toEqual(['Yield', 'Yield', '80', '72', '']);
  });
});

describe('Paste Special of a whole column (coordinators #267)', () => {
  it('Add of a copied whole column visits only the rows in use, and leaves the empty rows empty', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { s.setInput(0, 0, '1'); s.setInput(1, 0, '2'); s.setInput(0, 2, '10'); });
    const block: CellBlock = s.copy({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 });
    const start = Date.now();
    wb.build(() => pasteSpecial(s, { row: 0, col: 2 }, block, { what: 'all', op: 'add' }));
    expect(Date.now() - start).toBeLessThan(5000);
    expect(s.effectiveInput(0, 2)).toBe('11');
    expect(s.effectiveInput(1, 2)).toBe('2');
    expect(s.effectiveInput(2, 2)).toBeUndefined();
    expect(s.effectiveInput(5000, 2)).toBeUndefined();
  }, 20000);
});

describe('text pasted into a column with a unit format (#591)', () => {
  it('"500 uL" pasted as plain text into a column shown in mL is converted, as typing it is', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => {
      s.setColStyle(0, { numFmt: '0.0" mL"' });
      s.setInput(3, 0, '500 uL');
    });
    const typed = s.effectiveInput(3, 0);
    expect(typed).toBe('0.5');
    const block: CellBlock = { rows: 1, cols: 1, cells: [[{ input: '500 uL' }]], origin: null, foreign: true };
    wb.edit('Paste', () => { s.paste({ row: 5, col: 0 }, block); });
    expect(s.effectiveInput(5, 0)).toBe(typed);
    expect(s.value(5, 0)).toBe(0.5);
  });
});

describe('a chart with a series from each of two sheets with the same range (#498)', () => {
  const build = () => {
    const wb = new Workbook(['Alpha', 'Beta']);
    wb.build(() => {
      const [a, b] = wb.sheets;
      a.setInput(0, 0, 'x'); a.setInput(0, 1, 'y');
      b.setInput(0, 0, 'x'); b.setInput(0, 1, 'y');
      for (let i = 1; i <= 3; i++) {
        a.setInput(i, 0, String(i)); a.setInput(i, 1, String(i * 10));
        b.setInput(i, 0, String(i)); b.setInput(i, 1, String(i * 100));
      }
    });
    const chart = chartFromRange(wb.sheets[0], { r1: 0, c1: 0, r2: 3, c2: 1 }, 'scatter');
    chart.series = [
      { ...chart.series[0], name: 'Alpha', x: '=Alpha!$A$2:$A$4', y: '=Alpha!$B$2:$B$4' },
      { ...chart.series[0], name: 'Beta', x: '=Beta!$A$2:$A$4', y: '=Beta!$B$2:$B$4' },
    ];
    wb.edit('chart', () => wb.sheets[0].setCharts([chart]));
    return wb;
  };

  it('shows each series from its own sheet', () => {
    const wb = build();
    const d = chartData(wb, wb.sheets[0], wb.sheets[0].charts[0]);
    expect(d.map((x) => x.ys)).toEqual([[10, 20, 30], [100, 200, 300]]);
  });

  it('keeps each series pointing at its own sheet through a save and reopen', async () => {
    const wb = build();
    const bytes = await writeXlsx(wb, pictures);
    // (the values saved beside each series' reference are its own sheet's)
    const xml = strFromU8(unzipSync(bytes)['xl/charts/chart1.xml']);
    const caches = [...xml.matchAll(/<c:f>([^<]*)<\/c:f><c:numCache>(.*?)<\/c:numCache>/g)].map((m) => [m[1].replace(/\$/g, ''), [...m[2].matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((v) => v[1])]);
    expect(caches.filter(([f]) => String(f).endsWith('!B2:B4'))).toEqual([['Alpha!B2:B4', ['10', '20', '30']], ['Beta!B2:B4', ['100', '200', '300']]]);
    const { book } = await readXlsx(bytes);
    const chart = book.sheets[0].charts[0];
    const d = chartData(book, book.sheets[0], chart);
    expect(d.map((x) => x.ys)).toEqual([[10, 20, 30], [100, 200, 300]]);
    expect(chart.series.map((x) => x.y.replace(/\$/g, ''))).toEqual(['=Alpha!B2:B4', '=Beta!B2:B4']);
  });
});

describe('Insert Column and Insert Row that would push cells off the sheet (#270)', () => {
  const edge = () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { s.setInput(0, MAX_COLS - 1, 'edge'); s.setInput(1, 0, 'A2'); s.setInput(1, 1, 'B2'); s.setInput(1, 5, 'F2'); });
    return { wb, s };
  };
  const first = (s: Workbook['sheet'], r: number) => [0, 1, 2, 3, 4, 5, 6, 7].map((c) => s.effectiveInput(r, c) ?? '');

  it('says a cell with typing or a note on the last column or row would be lost, and a cell with only a look would not', () => {
    const { wb, s } = edge();
    expect(s.insertLosesData('col', 3, 2)).toBe(true);
    expect(s.insertLosesData('col', 3, 1)).toBe(true);
    // (the cell must be beyond the columns pushed off: the edge column moves only past the last)
    expect(s.insertLosesData('col', MAX_COLS - 1, 1)).toBe(true);
    wb.build(() => { s.setInput(0, MAX_COLS - 1, ''); });
    expect(s.insertLosesData('col', 3, 2)).toBe(false);
    wb.build(() => s.setNote(0, MAX_COLS - 2, { text: 'edge' } as never));
    expect(s.insertLosesData('col', 3, 2)).toBe(true);
    expect(s.insertLosesData('col', 3, 1)).toBe(false);
    const rows = new Workbook(['Sheet1']).sheet;
    rows.setInput(MAX_ROWS - 1, 2, 'last');
    expect(rows.insertLosesData('row', 0, 1)).toBe(true);
    expect(rows.insertLosesData('row', 0, 0)).toBe(false);
    rows.setInput(MAX_ROWS - 1, 2, '');
    rows.patchStyle({ r1: MAX_ROWS - 1, c1: 2, r2: MAX_ROWS - 1, c2: 2 }, { bold: true });
    expect(rows.insertLosesData('row', 0, 1)).toBe(false);
  });

  it('Insert Sheet Columns on a sheet with a cell on the last column is refused, with the reason, and nothing changes', () => {
    const { mode, wb, flashes, priv } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, MAX_COLS - 1, 'edge'); s.setInput(1, 1, 'B2'); });
    const undoLabel = wb.undoLabel;
    mode.view.select({ r1: 0, c1: 1, r2: MAX_ROWS - 1, c2: 1 }, { r: 0, c: 1 });
    priv.insertCells();
    expect(flashes.join(' ')).toContain('cannot shift nonblank cells off of the worksheet');
    expect(s.effectiveInput(0, MAX_COLS - 1)).toBe('edge');
    expect(s.effectiveInput(1, 1)).toBe('B2');
    expect(s.effectiveInput(1, 2)).toBeUndefined();
    expect(wb.undoLabel).toBe(undoLabel);
  });

  it('Insert Sheet Rows on a sheet with a cell on the last row is refused; clearing it lets the insert through', () => {
    const { mode, wb, flashes, priv } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(MAX_ROWS - 1, 0, 'last'); s.setInput(2, 0, 'C1'); });
    const undoLabel = wb.undoLabel;
    mode.view.select({ r1: 0, c1: 0, r2: 0, c2: MAX_COLS - 1 }, { r: 0, c: 0 });
    priv.insertCells();
    expect(flashes.length).toBe(1);
    expect(s.effectiveInput(2, 0)).toBe('C1');
    expect(wb.undoLabel).toBe(undoLabel);
    wb.edit('t', () => s.setInput(MAX_ROWS - 1, 0, ''));
    priv.insertCells();
    expect(flashes.length).toBe(1);
    expect(s.effectiveInput(3, 0)).toBe('C1');
  });

  it('a cell with only a look pushed off the edge is dropped, not wrapped into the next row', () => {
    const { wb, s } = edge();
    wb.build(() => { s.setInput(0, MAX_COLS - 1, ''); s.patchStyle({ r1: 0, c1: MAX_COLS - 1, r2: 0, c2: MAX_COLS - 1 }, { bold: true }); });
    expect(s.insertLosesData('col', 3, 2)).toBe(false);
    wb.edit('Insert Sheet Columns', () => s.insertCols(3, 2));
    expect(first(s, 1)).toEqual(['A2', 'B2', '', '', '', '', '', 'F2']);
    expect(s.styleAt(1, 1)?.bold).toBeFalsy();
    expect(s.styleAt(1, 0)?.bold).toBeFalsy();
  });
});

describe('a table renamed that a query loads into (#270)', () => {
  const setup = () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => {
      s.setInput(0, 0, 'Solvent'); s.setInput(0, 1, 'bp (°C)');
      s.setInput(1, 0, 'THF'); s.setInput(1, 1, '66');
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 1, c2: 1 }, []), name: 'Solvents' }]);
      const q: Query = { id: 1, name: 'Solvent list', source: { kind: 'text', file: 'solvents.csv', delimiter: ',' }, steps: [], table: 'Solvents' };
      wb.setQueries([q]);
    });
    return { wb, s };
  };

  it('the query follows the table to its new name and still finds it; another query is left alone; undo puts both back in one step', () => {
    const { wb, s } = setup();
    wb.edit('Other', () => wb.setQueries([...wb.queries, { ...wb.queries[0], id: 2, name: 'Other list', table: 'Elsewhere' }]));
    wb.edit('Rename table', () => s.setTables(s.tables.map((t) => ({ ...t, name: 'Boiling_Points' }))));
    expect(wb.queries.map((q) => q.table)).toEqual(['Boiling_Points', 'Elsewhere']);
    expect(queryTable(wb, wb.queries[0])?.table.name).toBe('Boiling_Points');
    expect(queryOfTable(wb, s.tables[0])?.name).toBe('Solvent list');
    wb.undo();
    expect(s.tables[0].name).toBe('Solvents');
    expect(wb.queries.map((q) => q.table)).toEqual(['Solvents', 'Elsewhere']);
  });
});
