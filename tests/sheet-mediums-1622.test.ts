// @vitest-environment jsdom
//
// Sorting a list with a filter on, and the fitted line and standard deviation of a bubble chart. The
// numbers are made-up data, not chemistry.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VectorContext } from '../src/render/vector';
import { chartFits, drawChart } from '../src/render/chart-draw';
import { chartData, chartFromRange } from '../src/sheet/chart';
import type { Range } from '../src/sheet/refs';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { SheetData } from '../src/ui/sheet-data-ui';
import { stubBrowser } from './review-batch12-harness';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

const DATA: Range = { r1: 1, c1: 0, r2: 6, c2: 1 };
/** A list of 5, 1, 4, 2, 6, 3 with "a" to "f" beside them, and a filter that hides the rows of 1 and 2. */
function filtered(): { wb: Workbook; s: Sheet } {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('fill', () => {
    [['n', 'name'], ['5', 'a'], ['1', 'b'], ['4', 'c'], ['2', 'd'], ['6', 'e'], ['3', 'f']].forEach((x, r) => x.forEach((t, c) => s.setInput(r, c, t)));
  });
  wb.edit('Filter', () => {
    s.setFilter({ range: { r1: 0, c1: 0, r2: 6, c2: 1 }, conditions: { 0: { kind: 'compare', op: '>=', value: 3 } } } as never);
  });
  return { wb, s };
}
const col = (s: Sheet, c: number) => [1, 2, 3, 4, 5, 6].map((r) => s.value(r, c));
const hidden = (s: Sheet) => [...s.hiddenRows.keys()].sort((a, b) => a - b);

describe('Sorting a filtered list', () => {
  it('leaves the rows the filter hides where they are', () => {
    const { wb, s } = filtered();
    expect(hidden(s)).toEqual([2, 4]);
    wb.edit('Sort', () => s.sort(DATA, [{ col: 0 }]));
    expect(col(s, 0)).toEqual([3, 1, 4, 2, 5, 6]);
    expect(col(s, 1)).toEqual(['f', 'b', 'c', 'd', 'a', 'e']);
    expect(hidden(s)).toEqual([2, 4]);
    wb.undo();
    expect(col(s, 0)).toEqual([5, 1, 4, 2, 6, 3]);
  });

  it('does so in a list formatted far past its last row too', () => {
    const { wb, s } = filtered();
    s.setRowHidden(2000, true); // (by hand, past the filtered list: it holds nothing and stays among the empty rows)
    wb.edit('Sort', () => s.sort({ ...DATA, r2: 50006 }, [{ col: 0, descending: true }]));
    expect(col(s, 0)).toEqual([6, 1, 5, 2, 4, 3]);
    expect(hidden(s)).toEqual([2, 4, 2000]);
  });

  it('sorts them too when Sort is asked to', () => {
    const { wb, s } = filtered();
    const flash = vi.fn();
    const ui = new SheetData({ view: { wb, sheet: s, commitEdit() {}, sel: { active: { r: 1, c: 0 } } }, table: () => ({ data: DATA, header: 0 }), flash, edit: (l: string, fn: (x: Sheet) => void) => { wb.edit(l, () => fn(s)); } } as never);
    ui.sortDialog();
    const d = document.querySelector<HTMLDialogElement>('dialog.sd-sort')!;
    const box = [...d.querySelectorAll('label')].find((x) => x.textContent === 'Sort rows hidden by the filter too')!.querySelector('input')!;
    expect(box.checked).toBe(false);
    box.checked = true;
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(col(s, 0)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(hidden(s)).toEqual([1, 2]);
    expect(flash).toHaveBeenCalledWith('Sorted 6 rows by 1 level.');
  });
});

describe('A bubble with no size in a bubble chart', () => {
  const chart = (rows: (number | string)[][]) => {
    const wb = new Workbook();
    wb.edit('fill', () => [['x', 'y', 'size'], ...rows].forEach((r, i) => r.forEach((v, c) => wb.sheet.setInput(i, c, String(v)))));
    const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: rows.length, c2: 2 }, 'bubble');
    return { c, data: () => chartData(wb, wb.sheet, c) };
  };
  const few = [[1, 2, 1], [2, 3, 2], [3, 5, 3]];

  it('is no point of the fitted line', () => {
    const fit = (rows: (number | string)[][]) => {
      const { c, data } = chart(rows);
      c.series[0].fit = { kind: 'linear' } as never;
      return chartFits(c, data())[0];
    };
    for (const size of [0, '', -1]) expect(fit([...few, [4, 100, size]])).toEqual(fit(few));
  });

  it('is not counted in the standard deviation of the error bars', () => {
    const bars = (rows: (number | string)[][]) => {
      const { c, data } = chart(rows);
      c.series[0].errors = { kind: 'stdev', value: 1 };
      const d = data();
      drawChart(new VectorContext(), c, d, 400, 300);
      return d[0].plus![0];
    };
    expect(bars([...few, [4, 100, 0]])).toBeCloseTo(bars(few), 12);
  });
});
