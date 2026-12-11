// @vitest-environment jsdom
//
// Cross-mode review: Power Query refresh keeps columns added to its table by hand (a column of
// structures drawn from its SMILES); Slides' Undo/Redo name the step on the slide being edited;
// a Slide Master drawing style redraws the structures already on the slides, as one step.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Deck, defaultMaster, slideDrawingStyle } from '../src/deck/deck';
import { Workbook } from '../src/sheet/workbook';
import type { Query, QTable } from '../src/sheet/query';
import { writeResult, addedColumns, wouldCover, resultRange } from '../src/sheet/query-sheet';
import { isError } from '../src/sheet/values';

const ethane = (): ReturnType<Doc['contents']> => {
  const d = new Doc();
  d.bulk(() => { const a = d.addAtom(0, 0), b = d.addAtom(20, 0); d.addBond(a.id, b.id); });
  return d.contents();
};

describe('refreshing a query table with columns added by hand', () => {
  const q: Query = { id: 1, name: 'Screen', source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' }, steps: [], table: null };
  const t: QTable = { cols: ['Name', 'SMILES', 'Yield'], types: ['any', 'any', 'any'], rows: [['ethane', 'CC', 50], ['propane', 'CCC', 60]] };

  function loaded(): { wb: Workbook; s: Workbook['sheets'][0]; got: ReturnType<typeof writeResult>; query: Query } {
    const wb = new Workbook();
    const s = wb.sheets[0];
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, t, null, q));
    const query = { ...q, table: got.table.name, loaded: got.cols };
    wb.edit('q', () => wb.setQueries([query]));
    // Structure from Name puts a column of structures right of SMILES, inside the table
    wb.edit('Structures from names', () => {
      s.insertCols(2, 1);
      s.setInput(0, 2, 'Structure');
      s.setStructure(1, 2, ethane());
    });
    return { wb, s, got, query };
  }

  it('keeps the structures beside the query column they followed', () => {
    const { wb, s, query } = loaded();
    const own = s.tables[0];
    expect(own.range.c2).toBe(3);
    expect(addedColumns(s, own, t, query).map((a) => a.col)).toEqual([2]);
    const again = wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, { ...t, rows: [['ethane', 'CC', 55], ['propane', 'CCC', 65]] }, own, query));
    expect(again.table.range).toEqual({ r1: 0, c1: 0, r2: 2, c2: 3 });
    expect(s.cell(1, 2)?.structure).toBeTruthy();
    expect(s.value(0, 2)).toBe('Structure');
    expect(s.value(1, 3)).toBe(55);
    expect(s.value(0, 3)).toBe('Yield');
  });

  it('moves them with their query column, and drops a column the query no longer loads', () => {
    const { wb, s, query } = loaded();
    const fewer: QTable = { cols: ['Yield', 'SMILES'], types: ['any', 'any'], rows: [[50, 'CC'], [60, 'CCC']] };
    const again = wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, fewer, s.tables[0], query));
    expect(again.table.range.c2).toBe(2);
    expect([0, 1, 2].map((c) => s.value(0, c))).toEqual(['Yield', 'SMILES', 'Structure']);
    expect(s.cell(1, 2)?.structure).toBeTruthy();
    expect(s.value(0, 3)).toBeNull();
  });

  it('keeps a structure column of a query from an older file (which does not know what it loaded)', () => {
    const { wb, s, query } = loaded();
    const again = wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, t, s.tables[0], { ...query, loaded: undefined }));
    expect(again.table.range.c2).toBe(3);
    expect(s.cell(1, 2)?.structure).toBeTruthy();
  });
});

describe('refreshing a query table with a property column added to it (#848)', () => {
  // Excel keeps a calculated column added to a query's table on refresh and fills it down to the
  // new rows (Microsoft Support, "Use calculated columns in an Excel table"); a property column is ours.
  const q: Query = { id: 1, name: 'Screen', source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' }, steps: [], table: null };
  const t: QTable = { cols: ['Name', 'SMILES', 'Yield'], types: ['any', 'any', 'any'], rows: [['ethane', 'CC', 50], ['propane', 'CCC', 60]] };
  const more: QTable = { ...t, rows: [...t.rows, ['butane', 'CCCC', 70]] };

  function loaded(): { wb: Workbook; s: Workbook['sheets'][0]; query: Query } {
    const wb = new Workbook();
    const s = wb.sheets[0];
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, t, null, q));
    const query = { ...q, table: got.table.name, loaded: got.cols };
    wb.edit('q', () => wb.setQueries([query]));
    // a property column right of SMILES, inside the table: the length of each SMILES
    wb.edit('Insert Property Column', () => {
      s.insertCols(2, 1);
      s.setInput(0, 2, 'Length');
      s.setColDef(2, { formula: '=LEN(B2)', firstRow: 1 });
    });
    return { wb, s, query };
  }

  it('keeps the property column and fills its formula into the new rows, keeping a value typed over it', () => {
    const { wb, s, query } = loaded();
    wb.edit('Type', () => s.setInput(1, 2, '7'));
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, more, s.tables[0], query));
    expect(s.colDefs.get(2)?.formula).toBe('=LEN(B2)');
    // 'CCC' and 'CCCC' are 3 and 4 characters long
    expect([1, 2, 3].map((r) => s.value(r, 2))).toEqual([7, 3, 4]);
    expect(s.cell(2, 2)?.input).toBeUndefined();
    expect(s.isOverride(1, 2)).toBe(true);
    wb.undo();
    expect(s.colDefs.get(2)?.formula).toBe('=LEN(B2)');
    expect(s.value(3, 1)).toBeNull();
  });

  it('moves the property column with the query column it followed', () => {
    const { wb, s, query } = loaded();
    const turned: QTable = { cols: ['Yield', 'SMILES'], types: ['any', 'any'], rows: [[50, 'CC'], [60, 'CCC'], [70, 'CCCC']] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, turned, s.tables[0], query));
    expect([0, 1, 2].map((c) => s.value(0, c))).toEqual(['Yield', 'SMILES', 'Length']);
    expect(s.colDefs.has(1)).toBe(false);
    expect(s.colDefs.get(2)).toBeTruthy();
    expect(s.value(3, 2)).toBeTypeOf('number');
  });

  it('keeps it for a query from an older file (which does not know what it loaded)', () => {
    const { wb, s, query } = loaded();
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, more, s.tables[0], { ...query, loaded: undefined }));
    expect(s.value(0, 2)).toBe('Length');
    expect(s.colDefs.get(2)).toBeTruthy();
    expect(s.value(3, 2)).toBe(4);
  });
});

describe('refreshing a query table whose columns move under a property column', () => {
  // A calculated column keeps reading the same field when the query's columns change (Microsoft
  // Support, "Use calculated columns in an Excel table"); a reference to deleted cells shows #REF!
  // (Microsoft Support, "How to correct a #REF! error"). LEN counts characters: 'CC' is 2, 'CCC' 3.
  const q: Query = { id: 1, name: 'Screen', source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' }, steps: [], table: null };
  const t: QTable = { cols: ['Name', 'SMILES', 'Yield'], types: ['any', 'any', 'any'], rows: [['ethane', 'CC', 50], ['propane', 'CCC', 60]] };

  function loaded(): { wb: Workbook; s: Workbook['sheets'][0]; query: Query } {
    const wb = new Workbook();
    const s = wb.sheets[0];
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, t, null, q));
    const query = { ...q, table: got.table.name, loaded: got.cols };
    wb.edit('q', () => wb.setQueries([query]));
    wb.edit('Insert Property Column', () => {
      s.insertCols(2, 1);
      s.setInput(0, 2, 'Length');
      s.setColDef(2, { formula: '=LEN(B2)', firstRow: 1 });
    });
    return { wb, s, query };
  }

  it('keeps reading SMILES when a column before it is dropped', () => {
    const { wb, s, query } = loaded();
    const fewer: QTable = { cols: ['SMILES', 'Yield'], types: ['any', 'any'], rows: [['CC', 50], ['CCC', 60]] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, fewer, s.tables[0], query));
    expect([0, 1, 2].map((c) => s.value(0, c))).toEqual(['SMILES', 'Length', 'Yield']);
    expect(s.colDefs.get(1)?.formula).toBe('=LEN(A2)');
    expect([1, 2].map((r) => s.value(r, 1))).toEqual([2, 3]);
  });

  it('moves a formula typed over the column with it, and shows #REF! when its column is gone', () => {
    const { wb, s, query } = loaded();
    wb.edit('Type', () => s.setInput(1, 2, '=LEN(B2)*10'));
    const fewer: QTable = { cols: ['SMILES', 'Yield'], types: ['any', 'any'], rows: [['CC', 50], ['CCC', 60]] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, fewer, s.tables[0], query));
    expect(s.cell(1, 1)?.input).toBe('=LEN(A2)*10');
    expect(s.value(1, 1)).toBe(20);
    const noSmiles: QTable = { cols: ['Name', 'Yield'], types: ['any', 'any'], rows: [['ethane', 50], ['propane', 60]] };
    const again = loaded();
    again.wb.edit('Refresh', () => writeResult(again.s, { row: 0, col: 0 }, noSmiles, again.s.tables[0], again.query));
    expect(again.s.value(0, 1)).toBe('Length');
    expect(again.s.colDefs.get(1)?.formula).toContain('#REF!');
    expect(isError(again.s.value(2, 1))).toBe(true);
  });

  it('leaves a reference to a cell below the table alone, though it sits in a query column', () => {
    const { wb, s, query } = loaded();
    // a constant in column B, row 20, under the table (rows 1 to 3)
    wb.edit('Type', () => { s.setInput(19, 1, 'CCCC'); s.setColDef(2, { formula: '=LEN($B$20)+LEN(B2)', firstRow: 1 }); });
    const fewer: QTable = { cols: ['SMILES', 'Yield'], types: ['any', 'any'], rows: [['CC', 50], ['CCC', 60]] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, fewer, s.tables[0], query));
    expect(s.colDefs.get(1)?.formula).toBe('=LEN($B$20)+LEN(A2)');
    expect(s.value(19, 1)).toBe('CCCC');
    // LEN('CCCC') + LEN('CC') = 4 + 2
    expect(s.value(1, 1)).toBe(6);
  });

  it('keeps a range that reaches past the table\'s last column', () => {
    const { wb, s, query } = loaded();
    // the table is columns A to D; F2 holds a number next to it
    wb.edit('Type', () => { s.setInput(1, 5, '5'); s.setInput(1, 2, '=SUM(D2:F2)'); });
    const same: QTable = { cols: ['Name', 'SMILES', 'Yield'], types: ['any', 'any', 'any'], rows: [['ethane', 'CC', 50], ['propane', 'CCC', 60]] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, same, s.tables[0], query));
    expect(s.cell(1, 2)?.input).toBe('=SUM(D2:F2)');
    // Yield 50 in D2 plus 5 in F2
    expect(s.value(1, 2)).toBe(55);
  });
});

describe('refreshing a query table that would reach another property column', () => {
  const q: Query = { id: 1, name: 'Screen', source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' }, steps: [], table: null };
  const t: QTable = { cols: ['Name', 'SMILES'], types: ['any', 'any'], rows: [['ethane', 'CC'], ['propane', 'CCC']] };

  it('asks first, as for any cells in use the results would cover', () => {
    const wb = new Workbook();
    const s = wb.sheets[0];
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, t, null, q));
    // a property column of its own in column D, below the table, with nothing typed in its cells
    wb.edit('Insert Property Column', () => { s.setInput(5, 4, 'x'); s.setInput(6, 4, 'y'); s.setColDef(3, { formula: '=LEN(E6)', firstRow: 5 }); });
    const wider: QTable = { cols: ['Name', 'SMILES', 'Yield', 'Note'], types: ['any', 'any', 'any', 'any'], rows: [['ethane', 'CC', 50, 'a'], ['propane', 'CCC', 60, 'b'], ['butane', 'CCCC', 70, 'c'], ['pentane', 'CCCCC', 80, 'd'], ['hexane', 'CCCCCC', 90, 'e'], ['heptane', 'CCCCCCC', 95, 'f']] };
    expect(wouldCover(s, resultRange({ row: 0, col: 0 }, wider), got.table)).toBe(true);
    // the same results kept to columns A to C don't reach it
    expect(wouldCover(s, resultRange({ row: 0, col: 0 }, { ...wider, cols: wider.cols.slice(0, 3) }), got.table)).toBe(false);
  });

  it('asks first when growing down would reach a property column that starts below the table, in one of its columns', () => {
    const wb = new Workbook();
    const s = wb.sheets[0];
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, t, null, q));
    // the table is A1:B3; a property column of its own in column B from row 6, reading E6 and E7
    wb.edit('Insert Property Column', () => { s.setInput(5, 4, 'x'); s.setInput(6, 4, 'y'); s.setColDef(1, { formula: '=LEN(E6)', firstRow: 5 }); });
    const longer: QTable = { ...t, rows: [['ethane', 'CC'], ['propane', 'CCC'], ['butane', 'CCCC'], ['pentane', 'CCCCC'], ['hexane', 'CCCCCC'], ['heptane', 'CCCCCCC']] };
    expect(wouldCover(s, resultRange({ row: 0, col: 0 }, longer), got.table)).toBe(true);
    // two more records stop above it
    expect(wouldCover(s, resultRange({ row: 0, col: 0 }, { ...t, rows: longer.rows.slice(0, 4) }), got.table)).toBe(false);
  });
});

describe('slides history and master', () => {
  function deck(): { host: Doc; d: Deck } {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    return { host, d };
  }

  it('names the step on the slide being edited', () => {
    const { host, d } = deck();
    host.edit('Paste', () => host.addAtom(100, 100));
    expect(d.undoLabel).toBe('Paste');
    d.undo();
    expect(d.redoLabel).toBe('Paste');
  });

  it('redraws structures on the slides at a new bond length, undone in one step', () => {
    const { host, d } = deck();
    const len = () => {
      const [a, b] = [...host.atoms.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const first = d.master.drawing.bondLength;
    host.edit('Draw', () => { const a = host.addAtom(400, 300), b = host.addAtom(400 + first, 300); host.addBond(a.id, b.id); });
    const m = { ...defaultMaster(), drawing: slideDrawingStyle(1.5) };
    expect(m.drawing.bondLength).not.toBeCloseTo(first);
    d.setMaster(m);
    expect(len()).toBeCloseTo(m.drawing.bondLength);
    expect(host.style.bondLength).toBeCloseTo(m.drawing.bondLength);
    expect(d.undoLabel).toBe('Change Slide Master');
    d.undo();
    expect(len()).toBeCloseTo(first);
    expect(host.style.bondLength).toBeCloseTo(first);
    expect(d.undoLabel).toBe('Draw');
  });
});
