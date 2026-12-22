// @vitest-environment jsdom
//
// A PivotTable tells the number 1 from the text "1" (and TRUE from "TRUE", an error from its text, an
// empty cell from "(blank)"), as Excel's cache does: its shared items are typed (ECMA-376 Part 1,
// 18.10.1.90), so a report filter on one of them (18.10.1.65) counts that one's records alone.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { pivotParts, readPivot } from '../src/io/xlsx-pivot';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { detailRecords, fieldItems, hiddenList, hidesItem, itemKey, layoutPivot, newPivotId, type PivotReport, type PivotTable } from '../src/sheet/pivot';
import { pivotChart } from '../src/sheet/pivot-sheet';
import type { Chart } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import { ERR } from '../src/sheet/values';
import { SheetPivots } from '../src/ui/sheet-pivot-ui';

const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const src = { fields: ['Code', 'Amount'], records: [[1, 5], ['1', 7], [2, 9]] };
const pivot = (over: Partial<PivotTable> = {}): PivotTable => ({
  id: newPivotId(), name: 'P', source: '=Sheet1!$A$1:$B$4', at: { row: 6, col: 0 }, rows: ['Code'], cols: [], values: [{ field: 'Amount', fn: 'sum' }],
  filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true, ...over,
});
/** The same records on a sheet. */
function book(): Workbook {
  const wb = new Workbook();
  const s = wb.sheet;
  wb.edit('Data', () => {
    [['Code', 'Amount'], ['1', '5'], ["'1", '7'], ['2', '9']].forEach((r, i) => r.forEach((v, c) => s.setInput(i, c, v)));
  });
  return wb;
}
const report = (pt: PivotTable): PivotReport => {
  const rep = layoutPivot(pt, src);
  if (typeof rep === 'string') throw new Error(rep);
  return rep;
};
const total = (pt: PivotTable) => { const rep = report(pt); return rep.cells[rep.body.row][rep.body.col]; };

/** A PivotTable as Excel keeps one, its items listed in another order than the cache's. */
function fromExcel(page: string, hide: number[] = []): PivotTable {
  const cache = xml('<pivotCacheDefinition><cacheSource type="worksheet"><worksheetSource ref="A1:B4" sheet="Sheet1"/></cacheSource>'
    + '<cacheFields><cacheField name="Code"><sharedItems><s v="1"/><n v="2"/><n v="1"/></sharedItems></cacheField>'
    + '<cacheField name="Amount"><sharedItems/></cacheField></cacheFields></pivotCacheDefinition>');
  const items = [2, 1, 0].map((x, k) => `<item x="${x}"${hide.includes(k) ? ' h="1"' : ''}/>`).join('');
  const table = xml(`<pivotTableDefinition name="P"><location ref="A9:A10"/><pivotFields><pivotField axis="axisPage"${hide.length ? ' multipleItemSelectionAllowed="1"' : ''}><items>${items}<item t="default"/></items></pivotField>`
    + `<pivotField dataField="1"/></pivotFields><pageFields><pageField fld="0"${page}/></pageFields><dataFields><dataField fld="1"/></dataFields></pivotTableDefinition>`);
  return readPivot(table, cache, 'Sheet1')!;
}

describe('a PivotTable keeps the number 1 and the text "1" apart', () => {
  it('in a report filter from Excel, on one item or with some hidden, in the total and in Show Details', () => {
    const one = fromExcel(' item="0"');
    expect(total(one)).toBe(5);
    expect(detailRecords(one, src, report(one), 0, 0)).toEqual([src.fields, [1, 5]]);
    expect(report(one).cells[0]).toEqual(['Code', '1', ...report(one).cells[0].slice(2)]);
    expect(total(fromExcel(' item="2"'))).toBe(7);
    expect(total(fromExcel(' item="1"'))).toBe(9);
    expect(total(fromExcel(''))).toBe(21);
    expect(total(fromExcel('', [0]))).toBe(16);
    expect(total(fromExcel('', [1, 2]))).toBe(5);
  });

  it('in its rows and columns, each layout, with its totals', () => {
    for (const layout of ['compact', 'outline', 'tabular'] as const) {
      const rep = report(pivot({ layout, cols: ['Code'] }));
      const { row, col } = rep.body;
      expect(rep.cells.slice(row).map((r) => r.slice(col))).toEqual([[5, null, null, 5], [null, 9, null, 9], [null, null, 7, 7], [5, 9, 7, 21]]);
      // (labeled as Excel labels them: both "1")
      expect(rep.cells.slice(row, row + 3).map((r) => r[0])).toEqual(['1', '2', '1']);
      expect(detailRecords(pivot({ layout, cols: ['Code'] }), src, rep, 2, 2)).toEqual([src.fields, ['1', 7]]);
    }
  });

  it('and so TRUE, an error and an empty cell from the text that looks the same', () => {
    const values = [true, 'TRUE', ERR.na(), '#N/A', null, '', '(blank)'];
    const all = { fields: ['Code'], records: values.map((v) => [v]) };
    // (null and an empty text are both blank)
    expect(fieldItems(all, 'Code')).toHaveLength(6);
  });

  it('while a label hidden in a file saved before still hides every item showing it', () => {
    expect(total(pivot({ rows: [], filters: ['Code'], hidden: { Code: ['1'] } }))).toBe(9);
    expect(total(pivot({ rows: [], filters: ['Code'], hidden: { Code: ['2'] } }))).toBe(12);
  });

  it('gives two PivotChart series of one name their own looks', () => {
    const chart = { series: [{ name: '1', x: 'a', y: 'b', color: '#111111' }, { name: '2', x: 'a', y: 'c', color: '#222222' }, { name: '1', x: 'a', y: 'd', color: '#333333' }] } as unknown as Chart;
    const next = pivotChart(chart, [{ name: '1', x: 'A', y: 'B' }, { name: '1', x: 'A', y: 'C' }]);
    expect(next.series.map((s) => (s as { color?: string }).color)).toEqual(['#111111', '#333333']);
  });
});

describe('a PivotTable with the number 1 and the text "1" saved as .xlsx', () => {
  const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
  const parts = (pt: PivotTable) => { const wb = book(); return pivotParts(wb, wb.sheet, pt, 1)!; };
  const back = (pt: PivotTable) => { const p = parts(pt); return readPivot(xml(p.table), xml(p.cache('rId1')), 'Sheet1')!; };

  it('reads back with the same records counted, whichever items are hidden', () => {
    const only = (item: number) => fromExcel(` item="${item}"`);
    for (const [pt, sum] of [[only(0), 5], [only(1), 9], [only(2), 7], [fromExcel('', [0]), 16], [fromExcel('', [2]), 14], [fromExcel('', [1]), 12]] as const) {
      expect(total(pt)).toBe(sum);
      expect(total(back(pt))).toBe(sum);
    }
    // (a filter showing one item names it; one showing both 1s names neither, or Excel would show the first alone)
    expect(parts(only(0)).table).toContain('<pageField fld="0" item="0" hier="-1"/>');
    expect(parts(fromExcel('', [1])).table).toContain('<pageField fld="0" hier="-1"/>');
    expect(parts(only(0)).cache('rId1')).toContain('<n v="1"/><n v="2"/><s v="1"/>');
  });

  it('opens again as it was saved, its number formats and id too', async () => {
    const wb = book();
    const pt = { ...fromExcel(' item="0"'), id: 77, values: [{ field: 'Amount', fn: 'sum' as const, numFmt: '0.00' }], at: { row: 6, col: 4 }, last: undefined };
    wb.edit('Pivot', () => wb.sheet.setPivots([pt]));
    const p = (await readXlsx(await writeXlsx(wb, pictures))).book.sheets[0].pivots[0];
    expect([p.id, p.values[0].numFmt]).toEqual([77, '0.00']);
    expect(total(p)).toBe(5);
  });

  it('and one saved by an earlier version keeps the filter it had', async () => {
    const wb = book();
    wb.edit('Pivot', () => wb.sheet.setPivots([pivot({ id: 77, rows: [], filters: ['Code'], hidden: { Code: ['2'] }, at: { row: 6, col: 4 }, values: [{ field: 'Amount', fn: 'sum', numFmt: '0.00' }] })]));
    const files = unzipSync(await writeXlsx(wb, pictures));
    // (an earlier version named the first of the two items its filter showed)
    const name = 'xl/pivotTables/pivotTable1.xml';
    const was = strFromU8(files[name]);
    files[name] = strToU8(was.replace('<pageField fld="0" hier', '<pageField fld="0" item="0" hier'));
    expect(strFromU8(files[name])).not.toBe(was);
    const p = (await readXlsx(zipSync(files))).book.sheets[0].pivots[0];
    expect([p.id, p.values[0].numFmt]).toEqual([77, '0.00']);
    expect(p.hidden.Code).toEqual(['2']);
    expect(total(p)).toBe(12);
  });
});

describe('Filter Items on a PivotTable field', () => {
  const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  beforeEach(() => { vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0)); });
  afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

  it('lists the number 1 and the text "1" by kind, and hides the one cleared, undone in one step', async () => {
    const wb = book();
    const s = wb.sheet;
    wb.edit('Pivot', () => s.setPivots([pivot({ last: { r1: 6, c1: 0, r2: 10, c2: 1 } })]));
    const view = {
      wb, sheet: s, sel: { range: { r1: 6, c1: 0, r2: 6, c2: 0 }, active: { r: 6, c: 0 } }, editing: null,
      commitEdit() {}, goSheet() {}, select() {}, selectCell() {}, refresh() {}, focus() {}, place: () => undefined,
    };
    const ui = new SheetPivots({ view: view as never, flash: vi.fn() } as never) as unknown as { fieldsOf: { sheet: typeof s; id: number }; filterItems(field: string, from: typeof src): Promise<void> };
    ui.fieldsOf = { sheet: s, id: s.pivots[0].id };
    const done = ui.filterItems('Code', src);
    const d = [...document.querySelectorAll('dialog')].pop()!;
    const boxes = [...d.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((b) => b.closest('label')?.textContent?.trim())).toEqual(['1 (Number)', '2', '1 (Text)']);
    boxes[2].click();
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    await new Promise((r) => setTimeout(r, 10));
    expect(total(s.pivots[0])).toBe(5);
    expect(s.value(s.pivots[0].last!.r2, 1)).toBe(14);
    wb.undo();
    expect(s.pivots[0].hidden).toEqual({});
  });
});

describe('a label that starts as an item key does', () => {
  it('hides only itself', () => {
    const odd = { fields: ['Code', 'Amount'], records: [['\u0000s:A', 5], ['A', 7], [2, 9]] as [string | number, number][] };
    const keys = odd.records.map((r) => itemKey(r[0]));
    const hidden = hiddenList(keys, (k) => k === keys[0]);
    expect(keys.map((k) => hidesItem(new Set(hidden), k))).toEqual([true, false, false]);
  });
});
