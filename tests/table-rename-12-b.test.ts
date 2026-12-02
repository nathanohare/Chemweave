// What names a table follows it when the table is renamed (Table Design > Table Name) and lets go
// of it when the table is taken away (Convert to Range, Delete), as in Excel: a PivotTable's source,
// a dashboard tile's table and its slicers, and the query that loads into the table. Structured
// references in formulas (Solvents[bp]) are not evaluated by the formula engine, so there is
// nothing to rewrite for them and no test here.

import { describe, it, expect } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { newDashboard, resolveSource, slicerMask, type KpiTile, type SlicerTile, type TableTile } from '../src/sheet/dashboard';
import type { Query } from '../src/sheet/query';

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
const rename = (wb: Workbook, name: string, label = 'Table Name') =>
  wb.edit(label, () => { const s = wb.sheets[0]; s.setTables(s.tables.map((t) => ({ ...t, name }))); });
const pivot = (source: string): PivotTable => ({
  id: newPivotId(), name: 'PivotTable1', source, at: { row: 0, col: 4 },
  rows: ['Solvent'], cols: [], values: [{ field: 'bp', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
});
const query = (table: string | null): Query => ({ id: 1, name: 'Boiling points', source: { kind: 'text', file: 'bp.csv', delimiter: 'auto' }, steps: [], table });

describe('A PivotTable made from a table keeps reading it when the table is renamed (coordinators #619)', () => {
  it('follows the new name on another sheet, in any case, and Undo takes it back in one step', () => {
    const wb = book();
    wb.edit('pivots', () => { wb.sheets[1].setPivots([pivot('solvents'), { ...pivot('=Data!$A$1:$B$4'), id: newPivotId(), name: 'PivotTable2' }]); });
    rename(wb, 'Boiling');
    expect(wb.sheets[1].pivots.map((p) => p.source)).toEqual(['Boiling', '=Data!$A$1:$B$4']);
    wb.undo();
    expect(wb.sheets[0].tables[0].name).toBe('Solvents');
    expect(wb.sheets[1].pivots[0].source).toBe('solvents');
  });
});

describe('Dashboard tiles made from a table keep reading it when the table is renamed (coordinators #619)', () => {
  it('follows the new name, and a slicer still filters the other tiles of the same table', () => {
    const wb = book();
    const kpi: KpiTile = { id: 1, kind: 'kpi', x: 0, y: 0, w: 3, h: 2, source: { table: 'SOLVENTS' }, column: 'bp', agg: 'sum' };
    const list: TableTile = { id: 2, kind: 'table', x: 0, y: 2, w: 3, h: 3, source: { table: 'Solvents' } };
    const pick: SlicerTile = { id: 3, kind: 'slicer', x: 3, y: 0, w: 3, h: 4, source: { table: 'Solvents' }, column: 'Solvent', selected: ['Ethanol'] };
    wb.edit('dash', () => wb.sheets[1].setDashboard({ ...newDashboard(), tiles: [kpi, list, pick] }));
    rename(wb, 'Boiling');
    const tiles = wb.sheets[1].dashboard!.tiles;
    expect(tiles.map((t) => (t as KpiTile).source?.table)).toEqual(['Boiling', 'Boiling', 'Boiling']);
    expect(resolveSource(wb, (tiles[1] as TableTile).source)).not.toBeNull();
    // the slicer's pick still leaves out the rows of Acetone (row 1) and Toluene (row 3)
    const mask = slicerMask(wb, wb.sheets[1].dashboard!);
    expect([...(mask.get(wb.sheets[0]) ?? [])].sort()).toEqual([1, 3]);
    wb.undo();
    expect((wb.sheets[1].dashboard!.tiles[0] as KpiTile).source?.table).toBe('SOLVENTS');
  });
});

describe('A query that loaded into a table becomes a connection only when the table is taken away (coordinators #619)', () => {
  it('Convert to Range style removal sets table to null in the same step, and Undo brings both back', () => {
    const wb = book();
    wb.edit('query', () => wb.setQueries([query('Solvents')]));
    wb.edit('Convert to range', () => { const s = wb.sheets[0]; s.setTables(s.tables.filter((t) => t.name !== 'Solvents')); });
    expect(wb.queries[0].table).toBeNull();
    wb.undo();
    expect(wb.sheets[0].tables.length).toBe(1);
    expect(wb.queries[0].table).toBe('Solvents');
    wb.redo();
    expect(wb.queries[0].table).toBeNull();
  });

  it('leaves the query alone when a table with that name is still there', () => {
    const wb = book();
    wb.edit('query', () => wb.setQueries([query('Solvents')]));
    wb.edit('swap', () => { const s = wb.sheets[0]; s.setTables(s.tables.map((t) => ({ ...t, id: t.id + 100 }))); });
    expect(wb.queries[0].table).toBe('Solvents');
  });
});
