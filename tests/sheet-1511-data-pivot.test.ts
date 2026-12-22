// @vitest-environment jsdom
//
// PivotTables: fields of dates and percentages, and Σ Values on the rows.

import { describe, expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { type PivotTable, detailRecords, fieldItems, layoutPivot, pivotChartSeries } from '../src/sheet/pivot';
import { readSource, reportOf, writeDetails, writePivot } from '../src/sheet/pivot-sheet';
import { pivotParts, readPivot } from '../src/io/xlsx-pivot';
import { SheetPivots } from '../src/ui/sheet-pivot-ui';

HTMLDialogElement.prototype.showModal ||= function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ||= function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

function book(rows: string[][]): Workbook {
  const wb = new Workbook(['Runs', 'Report']);
  wb.edit('fill', () => rows.forEach((row, r) => row.forEach((v, c) => { if (v) wb.sheets[0].setInput(r, c, v); })));
  return wb;
}
const pivot = (over: Partial<PivotTable>): PivotTable => ({
  id: 1, name: 'PivotTable1', source: '=Runs!$A$1:$D$6', at: { row: 0, col: 0 }, rows: [], cols: [], values: [], filters: [], hidden: {},
  layout: 'compact', subtotals: true, grandRows: true, grandCols: true, ...over,
});
/** A PivotTable written on the second sheet, and what its cells show, row by row. */
function shown(wb: Workbook, pt: PivotTable): string[][] {
  const s = wb.sheets[1];
  let kept: PivotTable | string = '';
  wb.edit('PivotTable', () => { kept = writePivot(s, pt); });
  if (typeof kept === 'string') throw new Error(kept);
  const R = (kept as PivotTable).last!;
  return Array.from({ length: R.r2 - R.r1 + 1 }, (_, r) => Array.from({ length: R.c2 - R.c1 + 1 }, (_v, c) => s.shownText(R.r1 + r, R.c1 + c)));
}

describe('a PivotTable on a field of dates or percentages', () => {
  const DATED = [['Date', 'Loading', 'Catalyst', 'Yield'], ['2024-01-05', '5%', 'Pd', '80'], ['2024-01-05', '10%', 'Ni', '60'], ['2024-01-06', '5%', 'Pd', '70']];
  const source = '=Runs!$A$1:$D$4';
  const sum = [{ field: 'Yield', fn: 'sum' as const }];

  it('shows its items as the source does, in rows, columns, subtotals and filters', () => {
    const wb = book(DATED);
    expect(shown(wb, pivot({ source, rows: ['Date'], values: sum }))).toEqual([['Row Labels', 'Sum of Yield'], ['2024-01-05', '140'], ['2024-01-06', '70'], ['Grand Total', '210']]);
    // still dates in the cells (5 January 2024 is day 45296), left-aligned like any heading
    const s = wb.sheets[1];
    expect(s.value(1, 0)).toBe(45296);
    expect(s.styleAt(1, 0)).toMatchObject({ numFmt: wb.sheets[0].styleAt(1, 0)!.numFmt, align: 'left' });
    expect(shown(book(DATED), pivot({ source, cols: ['Loading'], values: sum }))[1].slice(1)).toEqual(['5%', '10%', 'Grand Total']);
    const tab = shown(book(DATED), pivot({ source, rows: ['Date', 'Catalyst'], values: sum, layout: 'tabular' }));
    expect(tab.map((r) => r[0])).toEqual(['Date', '2024-01-05', '', '2024-01-05 Total', '2024-01-06', '2024-01-06 Total', 'Grand Total']);
    expect(shown(book(DATED), pivot({ source, filters: ['Date'], rows: ['Catalyst'], values: sum, hidden: { Date: ['45296'] } }))[0]).toEqual(['Date', '2024-01-06']);
  });

  it('lists them so in the filter window and names a PivotChart series by them', () => {
    const wb = book(DATED);
    const pt = pivot({ source, cols: ['Date'], rows: ['Catalyst'], values: sum });
    const src = readSource(wb, pt, wb.sheets[1]);
    if (typeof src === 'string') throw new Error(src);
    expect(fieldItems(src, 'Date').map((x) => [x.text, x.label])).toEqual([['45296', '2024-01-05'], ['45297', '2024-01-06']]);
    expect(fieldItems(src, 'Loading').map((x) => x.label)).toEqual(['5%', '10%']);
    const rep = layoutPivot(pt, src);
    if (typeof rep === 'string') throw new Error(rep);
    expect(pivotChartSeries(rep, pt.at, 'Report', pt).map((x) => x.name)).toEqual(['2024-01-05', '2024-01-06']);
  });

  it('names them so beside the check boxes of Filter Items', async () => {
    const wb = book(DATED), pt = pivot({ source, rows: ['Date'], values: sum });
    shown(wb, pt);
    const src = readSource(wb, pt, wb.sheets[1]);
    const ui = new SheetPivots({ view: { wb } as never, flash() {} });
    const priv = ui as unknown as { fieldsOf: unknown; filterItems(field: string, src: unknown): Promise<void> };
    priv.fieldsOf = { sheet: wb.sheets[1], id: pt.id };
    const done = priv.filterItems('Date', src);
    const d = document.querySelector<HTMLDialogElement>('dialog.ask')!;
    expect(d.textContent).toContain('2024-01-05');
    expect(d.textContent).not.toContain('45296');
    d.close();
    await done;
  });

  it('keeps the formats in Show Details', () => {
    const wb = book(DATED);
    const pt = pivot({ source, rows: ['Catalyst'], values: sum });
    const src = readSource(wb, pt, wb.sheets[1]), rep = reportOf(wb, wb.sheets[1], pt);
    if (typeof src === 'string' || typeof rep === 'string') throw new Error('no report');
    // Ni's one record
    const rows = detailRecords(pt, src, rep, 0, 0)!;
    wb.edit('Show Details', () => writeDetails(wb.sheets[1], rows, src.formats));
    expect([0, 1, 2, 3].map((c) => wb.sheets[1].shownText(1, c))).toEqual(['2024-01-05', '10%', 'Ni', '60']);
  });

  it('reads the dates left out in a file from Excel, which writes them as days', () => {
    const wb = book(DATED);
    const pt = pivot({ source, rows: ['Date'], values: sum, hidden: { Date: ['45296'] } });
    const parts = pivotParts(wb, wb.sheets[1], pt, 1)!;
    const xml = (t: string) => new DOMParser().parseFromString(t, 'application/xml');
    // a cache item for a date is <d v="…"/> (ECMA-376 Part 1, 18.10.1.23)
    const cache = parts.cache('rId1').replace('<n v="45296"/>', '<d v="2024-01-05T00:00:00"/>');
    expect(cache).toContain('<d ');
    expect(readPivot(xml(parts.table), xml(cache), 'Report')!.hidden.Date).toEqual(['45296']);
  });
});

describe('Σ Values on the rows of a PivotTable', () => {
  const RUNS = [['Metal', 'Solvent', 'Yield', 'ee'], ['Cu', 'THF', '40', '80'], ['Cu', 'DMF', '30', '81'], ['Pd', 'THF', '80', '90'], ['Pd', 'DMF', '70', '92'], ['Pd', 'DMF', '10', '2']];
  const both = [{ field: 'Yield', fn: 'sum' as const }, { field: 'ee', fn: 'sum' as const }];
  const pt = (over: Partial<PivotTable>) => pivot({ rows: ['Metal', 'Solvent'], values: both, valuesOnRows: true, ...over });

  it("gives each group a subtotal line for every value, after its items, in compact and outline form", () => {
    // Cu: yields 30 + 40 = 70, ee 81 + 80 = 161
    expect(shown(book(RUNS), pt({})).slice(1, 10)).toEqual([
      ['Cu', ''], ['DMF', ''], ['Sum of Yield', '30'], ['Sum of ee', '81'], ['THF', ''], ['Sum of Yield', '40'], ['Sum of ee', '80'], ['Cu Sum of Yield', '70'], ['Cu Sum of ee', '161'],
    ]);
    const outline = shown(book(RUNS), pt({ layout: 'outline' }));
    expect(outline.slice(1, 10)).toEqual([
      ['Cu', '', '', ''], ['', 'DMF', '', ''], ['', '', 'Sum of Yield', '30'], ['', '', 'Sum of ee', '81'], ['', 'THF', '', ''], ['', '', 'Sum of Yield', '40'], ['', '', 'Sum of ee', '80'],
      ['Cu Total', '', 'Sum of Yield', '70'], ['Cu Total', '', 'Sum of ee', '161'],
    ]);
    // none with subtotals off, and one value field keeps its subtotal on the group's own line
    expect(shown(book(RUNS), pt({ subtotals: false })).some((r) => /^Cu /.test(r[0]))).toBe(false);
    expect(shown(book(RUNS), pt({ values: both.slice(0, 1) }))[1]).toEqual(['Cu', '70']);
  });

  it('leaves those subtotals out of a PivotChart', () => {
    const wb = book(RUNS), p = pt({}), rep = reportOf(wb, wb.sheets[1], p);
    if (typeof rep === 'string') throw new Error(rep);
    // Cu's lines are rows 2 to 8, its subtotals 9 and 10; Pd's 11 to 17
    expect(pivotChartSeries(rep, p.at, 'Report', p)[0].y).toBe('=(Report!$B$2:$B$8,Report!$B$11:$B$17)');
  });

  it("heads the one number column Total, not with the first value's name", () => {
    const wb = book(RUNS);
    expect(shown(wb, pt({}))[0]).toEqual(['Row Labels', 'Total']);
    expect(shown(book(RUNS), pt({ layout: 'tabular' }))[0]).toEqual(['Metal', 'Solvent', 'Values', 'Total']);
    const rep = reportOf(wb, wb.sheets[1], pt({}));
    if (typeof rep === 'string') throw new Error(rep);
    expect(pivotChartSeries(rep, { row: 0, col: 0 }, 'Report', pt({})).map((x) => x.name)).toEqual(['Total']);
    // one value field keeps its name there
    expect(shown(book(RUNS), pt({ values: both.slice(0, 1) }))[0]).toEqual(['Row Labels', 'Sum of Yield']);
  });
});
