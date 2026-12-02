// @vitest-environment jsdom
// A query that loaded into a table becomes a connection only when the table is taken away
// (Convert to Range, Delete, its rows deleted, or its sheet deleted), as in Excel: it no longer
// loads anywhere, and editing it keeps it a connection only.

import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import type { Query } from '../src/sheet/query';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };

// Three common solvents with boiling points at 1 atm in degrees C (CRC Handbook of Chemistry and
// Physics: acetone 56, ethanol 78, toluene 111)
const ROWS = [['Solvent', 'bp'], ['Acetone', '56'], ['Ethanol', '78'], ['Toluene', '111']];

function book(): Workbook {
  const wb = new Workbook(['Data', 'Report']);
  const s = wb.sheets[0];
  wb.edit('fill', () => {
    ROWS.forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v)));
    s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 1 }, []), name: 'Solvents' }]);
  });
  return wb;
}
const query = (table: string | null): Query => ({ id: 1, name: 'Boiling points', source: { kind: 'text', file: 'bp.csv', delimiter: 'auto' }, steps: [], table });

describe('A query whose table is taken away becomes a connection only, as in Excel (coordinators #633)', () => {
  it('Convert to Range makes the query a connection only in the same step, and Undo brings both back', () => {
    const wb = book();
    wb.edit('query', () => wb.setQueries([query('Solvents')]));
    wb.edit('Convert to Range', () => { const s = wb.sheets[0]; s.setTables(s.tables.filter((t) => t.name !== 'Solvents')); });
    expect(wb.queries[0].table).toBeNull();
    wb.undo();
    expect(wb.sheets[0].tables.length).toBe(1);
    expect(wb.queries[0].table).toBe('Solvents');
    wb.redo();
    expect(wb.queries[0].table).toBeNull();
  });

  it('deleting the sheet the table is on makes the query a connection only, and Undo brings it back', () => {
    const wb = book();
    wb.edit('query', () => wb.setQueries([query('Solvents')]));
    wb.edit('Delete Sheet', () => wb.removeSheet(wb.sheets[0]));
    expect(wb.queries[0].table).toBeNull();
    wb.undo();
    expect(wb.queries[0].table).toBe('Solvents');
  });

  it('leaves the query alone when a table with that name is still there', () => {
    const wb = book();
    wb.edit('query', () => wb.setQueries([query('Solvents')]));
    wb.edit('swap', () => { const s = wb.sheets[0]; s.setTables(s.tables.map((t) => ({ ...t, id: t.id + 100 }))); });
    expect(wb.queries[0].table).toBe('Solvents');
  });

  it('deleting every row of the table makes the query a connection only in one step, and one Undo brings it back', () => {
    const wb = book();
    wb.edit('query', () => wb.setQueries([query('Solvents')]));
    wb.edit('Delete Rows', () => wb.sheets[0].deleteRows(0, 4));
    expect(wb.sheets[0].tables.length).toBe(0);
    expect(wb.queries[0].table).toBeNull();
    wb.undo();
    expect(wb.sheets[0].tables.length).toBe(1);
    expect(wb.queries[0].table).toBe('Solvents');
  });

  it('reopening a saved file keeps a query on a table that is there and makes one on a missing table a connection only', async () => {
    const wb = book();
    wb.edit('query', () => wb.setQueries([query('Solvents'), { ...query('No Longer There'), id: 2, name: 'Old' }]));
    const { book: back } = await readXlsx(await writeXlsx(wb, pictures));
    expect(back.sheets[0].tables.map((t) => t.name)).toEqual(['Solvents']);
    expect(back.queries.map((q) => [q.name, q.table])).toEqual([['Boiling points', 'Solvents'], ['Old', null]]);
  });
});
