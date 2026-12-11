// @vitest-environment jsdom
//
// A file whose own copy gives two data tables, or two PivotTables, the same id (two sheets, one copied from the
// other before ids were kept apart) reads with each id once: the second keeps what the copy says of it with a new
// id, as tables already do. Placeholder data, not chemistry.
import { describe, it, expect } from 'vitest';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { newDataTableId } from '../src/sheet/what-if';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { writePivot } from '../src/sheet/pivot-sheet';
import { chartFromRange } from '../src/sheet/chart';
import { newDashboard } from '../src/sheet/dashboard';
import { newCondFormat } from '../src/sheet/conditional';
import { newValidation } from '../src/sheet/validation';
import type { Query } from '../src/sheet/query';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };

function book(): Workbook {
  const wb = new Workbook(['Runs', 'One', 'Two']);
  const [s, a, b] = wb.sheets;
  const dt = newDataTableId(), pid = newPivotId();
  wb.edit('data', () => {
    [['Group', 'Value'], ['x', 1], ['y', 2], ['x', 3]].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, String(v))));
    for (const m of [a, b]) {
      m.setInput(0, 1, '1');
      m.setInput(2, 2, '=B1*2+1');
      for (const [r, v] of [[3, 1], [4, 2], [5, 3]]) m.setInput(r, 1, String(v));
      m.setDataTables([{ id: dt, ref: { r1: 3, c1: 2, r2: 5, c2: 2 }, colInput: '=$B$1' }]);
    }
  });
  wb.edit('pivot', () => {
    for (const m of [a, b]) {
      const pt: PivotTable = {
        id: pid, name: 'PivotTable1', source: '=Runs!$A$1:$B$4', at: { row: 0, col: 6 },
        rows: ['Group'], cols: [], values: [{ field: 'Value', fn: 'sum' }], filters: [], hidden: {},
        layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
      };
      writePivot(m, pt);
    }
  });
  return wb;
}

describe('ids repeated in a saved file', () => {
  it('data tables and PivotTables each get an id of their own when read', async () => {
    const wb = book();
    expect(wb.sheets[1].dataTables[0].id).toBe(wb.sheets[2].dataTables[0].id);
    expect(wb.sheets[1].pivots[0].id).toBe(wb.sheets[2].pivots[0].id);
    const { book: back } = await readXlsx(await writeXlsx(wb, pictures));
    const dts = back.sheets.flatMap((x) => x.dataTables.map((t) => t.id));
    const pts = back.sheets.flatMap((x) => x.pivots.map((p) => p.id));
    expect(dts).toHaveLength(2);
    expect(pts).toHaveLength(2);
    expect(new Set(dts).size).toBe(2);
    expect(new Set(pts).size).toBe(2);
    // (the second keeps what our copy says of it: its name and layout)
    expect(back.sheets[2].pivots[0]).toMatchObject({ name: 'PivotTable1', rows: ['Group'] });
    // (the first keeps the saved id)
    expect(back.sheets[1].dataTables[0].id).toBe(wb.sheets[1].dataTables[0].id);
    expect(back.sheets[1].pivots[0].id).toBe(wb.sheets[1].pivots[0].id);
  });
});

describe('a PivotChart beside a PivotTable whose id is repeated in a saved file', () => {
  it('follows the PivotTable on its own sheet once that one gets an id of its own', async () => {
    const wb = book();
    const pid = wb.sheets[1].pivots[0].id;
    // (a PivotChart of each sheet's report, both pointing at the one id, as a copied sheet has them)
    wb.edit('charts', () => [wb.sheets[1], wb.sheets[2]].forEach((m, i) => {
      const R = m.pivots[0].last!;
      m.setCharts([{ ...chartFromRange(m, R, 'column'), id: 40 + i, pivot: pid }]);
    }));
    const { book: back } = await readXlsx(await writeXlsx(wb, pictures));
    const [one, two] = [back.sheets[1], back.sheets[2]];
    expect(one.pivots[0].id).not.toBe(two.pivots[0].id);
    expect(one.charts[0].pivot).toBe(one.pivots[0].id);
    expect(two.charts[0].pivot).toBe(two.pivots[0].id);
  });
});

describe('a PivotChart of a PivotTable changed in Excel', () => {
  it('follows that PivotTable, not one added in Excel that would take its old id', async () => {
    const wb = new Workbook(['Runs', 'One', 'Chart', 'Three']);
    const [s, one, chart, three] = wb.sheets;
    // (the saved id is a few past the next new one, so a new id given while reading (one for each
    // PivotTable read, then one for each kept as Excel's) could be it)
    const n = newPivotId();
    const pt = (id: number, name: string): PivotTable => ({
      id, name, source: '=Runs!$A$1:$B$4', at: { row: 0, col: 6 },
      rows: ['Group'], cols: [], values: [{ field: 'Value', fn: 'sum' }], filters: [], hidden: {},
      layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    });
    wb.edit('data', () => [['Group', 'Value'], ['x', 1], ['y', 2], ['x', 3]].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, String(v)))));
    wb.edit('pivot', () => { writePivot(one, pt(n + 4, 'Changed')); writePivot(three, pt(n + 9, 'Added')); });
    wb.edit('chart', () => chart.setCharts([{ ...chartFromRange(one, one.pivots[0].last!, 'column'), id: 70, pivot: n + 4 }]));
    const files = unzipSync(await writeXlsx(wb, pictures));
    // in Excel: the first PivotTable's grand totals for columns turned off (changed there), and the
    // other one renamed, so it reads as one made in Excel, with no id of ours
    const parts = Object.keys(files).filter((k) => /pivotTables\/pivotTable\d+\.xml$/.test(k));
    for (const k of parts) {
      const x = strFromU8(files[k]);
      if (x.includes('name="Changed"')) files[k] = strToU8(x.replace(/colGrandTotals="[^"]*"/, '').replace('name="Changed"', 'name="Changed" colGrandTotals="0"'));
      else files[k] = strToU8(x.replace('name="Added"', 'name="Added in Excel"'));
    }
    const { book: back } = await readXlsx(zipSync(files));
    const changed = back.sheets[1].pivots[0], added = back.sheets[3].pivots[0];
    expect(changed.grandRows).toBe(false);
    expect(added.name).toBe('Added in Excel');
    expect(added.id).not.toBe(changed.id);
    expect(back.sheets[2].charts[0].pivot).toBe(changed.id);
  });
});

describe('other ids repeated in a saved file (batch #809 review)', () => {
  const filled = (names: string[]) => {
    const wb = new Workbook(names);
    wb.edit('data', () => { for (const s of wb.sheets) for (let r = 0; r < 4; r++) { s.setInput(r, 0, String(r + 1)); s.setInput(r, 1, String((r + 1) * 2)); } });
    return wb;
  };

  it('charts on two sheets with one id each get an id of their own, whether or not their data changed', async () => {
    const wb = filled(['One', 'Two', 'Three']);
    wb.edit('charts', () => wb.sheets.forEach((s) => { const c = chartFromRange(s, { r1: 0, c1: 0, r2: 3, c2: 1 }, 'scatter'); c.id = 7; s.setCharts([c]); }));
    // (the third sheet's chart charts other cells in Excel's copy now: our copy is matched by name only)
    const f = unzipSync(await writeXlsx(wb, pictures));
    const third = Object.keys(f).filter((n) => /^xl\/charts\/chart\d+\.xml$/.test(n)).sort()[2];
    const was = strFromU8(f[third]);
    expect(was).toMatch(/\$B\$1:\$B\$4/);
    f[third] = strToU8(was.replace(/\$B\$1:\$B\$4/g, '$B$1:$B$3'));
    const { book: back } = await readXlsx(zipSync(f));
    const ids = back.sheets.map((s) => s.charts[0]?.id);
    expect(ids.every((x) => typeof x === 'number')).toBe(true);
    expect(new Set(ids).size).toBe(3);
    expect(ids[0]).toBe(7);
  });

  it('queries with one id get an id each', async () => {
    const wb = filled(['Data']);
    const q = (name: string): Query => ({ id: 3, name, source: { kind: 'text', file: `${name}.csv`, delimiter: 'auto' }, steps: [], table: null });
    wb.edit('q', () => wb.setQueries([q('First'), q('Second')]));
    const { book: back } = await readXlsx(await writeXlsx(wb, pictures));
    expect(back.queries.map((x) => x.name)).toEqual(['First', 'Second']);
    expect(back.queries[0].id).toBe(3);
    expect(new Set(back.queries.map((x) => x.id)).size).toBe(2);
  });

  it('dashboards\' tiles with one id get an id each', async () => {
    const wb = filled(['Data']);
    wb.edit('d', () => {
      for (const name of ['Dash 1', 'Dash 2']) wb.addSheet(name).setDashboard({ ...newDashboard(), tiles: [{ id: 5, kind: 'text', text: name, x: 0, y: 0, w: 4, h: 2 }] });
    });
    const { book: back } = await readXlsx(await writeXlsx(wb, pictures));
    const tiles = back.sheets.flatMap((s) => s.dashboard?.tiles ?? []);
    expect(tiles.map((t) => (t.kind === 'text' ? t.text : ''))).toEqual(['Dash 1', 'Dash 2']);
    expect(new Set(tiles.map((t) => t.id)).size).toBe(2);
  });

  it('conditional formats and validations with one id on two sheets get an id each', async () => {
    const wb = filled(['One', 'Two']);
    wb.edit('rules', () => wb.sheets.forEach((s) => {
      s.setCondFormats([{ ...newCondFormat([{ r1: 0, c1: 0, r2: 3, c2: 0 }], { kind: 'bar', color: '#638ec6' }), id: 9 }]);
      s.setValidations([{ ...newValidation([{ r1: 0, c1: 1, r2: 3, c2: 1 }], { kind: 'whole', op: 'greaterThan', value1: '0' }), id: 9 }]);
    }));
    const { book: back } = await readXlsx(await writeXlsx(wb, pictures));
    expect(new Set(back.sheets.map((s) => s.condFormats[0].id)).size).toBe(2);
    expect(new Set(back.sheets.map((s) => s.validations[0].id)).size).toBe(2);
  });
});
