// @vitest-environment jsdom
//
// A filter over cells that are no table (Data ▸ Filter) reaches the records typed right under it and stops at the first blank
// row, as Excel's AutoFilter does; a block wider than a table, starting above it, is not sorted with the table's header in it; and a
// chart's picture gets a file name that every system takes (Windows keeps CON for a device and no name has a line break).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { keyOf } from '../src/sheet/refs';

const saved = vi.hoisted(() => ({ names: [] as string[] }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: async () => ({ format: 'svg', dpi: '300' }) }));
vi.mock('../src/io/save-copy', async (orig) => ({ ...(await orig<object>()), saveCopy: async (name: string) => { saved.names.push(name); } }));
vi.setConfig({ testTimeout: 60000 });

beforeEach(() => stubBrowser());

function open() {
  const { wb, priv } = rig(), s = wb.sheet;
  const fill = (rows: string[][], r0 = 0): void => wb.edit('Typing', () => rows.forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r0 + r, c, t); }))) as unknown as void;
  const column = (c: number, n: number): unknown[] => Array.from({ length: n }, (_, r) => s.values.get(keyOf(r, c)) ?? null);
  return { wb, priv, s, fill, column };
}
const LIST = [['Run', 'Yield'], ['a', '90'], ['b', '20'], ['c', '70']];

describe('a filter on cells that are no table', () => {
  it('leaves notes under a blank row where they are', async () => {
    const { wb, priv, s, fill, column } = open();
    fill(LIST);
    wb.edit('Filter', () => s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: {} }));
    fill([['d', '60']], 4);
    fill([['Aged samples', '10']], 6);
    expect(s.filterRows()).toEqual({ r1: 1, r2: 4 });
    priv.view.selectCell(1, 1);
    await priv.sort(false);
    expect(column(1, 7)).toEqual(['Yield', 20, 60, 70, 90, null, 10]);
    expect(column(0, 7)).toEqual(['Run', 'b', 'd', 'c', 'a', null, 'Aged samples']);
  });
  it('keeps the records it has reached when one of them is cleared', () => {
    const { wb, s, fill } = open();
    fill(LIST);
    wb.edit('Filter', () => s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: {} }));
    fill([['d', '60'], ['e', '65'], ['f', '75']], 4);
    const over = (value: number): void => { wb.edit('Condition', () => s.setCondition(1, { kind: 'compare', op: '>', value } as never)); };
    over(50);
    wb.edit('Clear', () => { s.setInput(4, 0, ''); s.setInput(4, 1, ''); });
    over(72);
    expect([...s.hiddenRows.keys()].sort()).toEqual([2, 3, 4, 5]);
    wb.edit('Clear', () => s.setCondition(1, null));
    expect([...s.hiddenRows.keys()]).toEqual([]);
  });
  it('works a SUBTOTAL out again when the blank row that ends it is typed in or cleared', () => {
    const { wb, s, fill } = open();
    fill(LIST);
    fill([['note', ''], ['d', '40']], 4);
    fill([['', '', '', '=SUBTOTAL(9,B2:B6)']]);
    wb.edit('Filter', () => s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: {} }));
    wb.edit('Condition', () => s.setCondition(1, { kind: 'compare', op: '>', value: 30 } as never));
    wb.edit('Hide', () => s.setRowHidden(5, true));
    for (const text of ['', 'note']) {
      wb.edit('Typing', () => s.setInput(4, 0, text));
      const shown = s.values.get(keyOf(0, 3));
      wb.recalc();
      expect(shown, text).toBe(s.values.get(keyOf(0, 3)));
    }
  });
  it('stops at a blank row where a column of formulas shows nothing', () => {
    const { wb, priv, s, fill } = open();
    fill(LIST);
    wb.edit('Column', () => s.setColDef(2, { formula: '=IF(B2="","",B2*2)', firstRow: 1 }));
    wb.edit('Filter', () => s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 2 }, conditions: {} }));
    fill([['note', '1']], 6);
    expect(s.filterRows()).toEqual({ r1: 1, r2: 3 });
    // (turned on by its button, the formulas' empty cells reaching the note: for a cell of the list and for one of the note)
    for (const [row, range] of [[2, { r1: 0, c1: 0, r2: 3, c2: 2 }], [6, { r1: 6, c1: 0, r2: 6, c2: 2 }]] as const) {
      wb.edit('Filter Off', () => s.setFilter(null));
      priv.view.selectCell(row, 0);
      priv.toggleFilter();
      expect(s.filter?.range).toEqual(range);
    }
  });
});

describe('sorting a block wider than a table', () => {
  it('that starts above the table’s header row is refused', async () => {
    const { wb, priv, s, fill, column } = open();
    fill([['x', 'y', 'z'], ['Run', 'Yield', '3'], ['b', '20', '2'], ['a', '90', '1']]);
    wb.edit('Table', () => s.setTables([{ id: 't1', name: 'Runs', range: { r1: 1, c1: 0, r2: 3, c2: 1 }, header: true } as never]));
    priv.view.select({ r1: 0, c1: 0, r2: 3, c2: 2 }, { r: 0, c: 0 });
    const before = column(0, 4);
    const flash = vi.spyOn(priv.host, 'flash');
    await priv.sort(false);
    expect(column(0, 4)).toEqual(before);
    expect(String(flash.mock.calls.at(-1)?.[0])).toMatch(/starts above a table/);
  });
  it('leaves the header row of a table under a title where it is when a filter covers both', async () => {
    const { wb, priv, s, fill, column } = open();
    fill([['Runs of May'], ['Run', 'Yield', '3'], ['b', '90', '2'], ['a', '20', '1']]);
    wb.edit('Table', () => s.setTables([{ id: 't1', name: 'Runs', range: { r1: 1, c1: 0, r2: 3, c2: 1 }, header: true } as never]));
    wb.edit('Filter', () => s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: {} }));
    priv.view.selectCell(2, 1);
    await priv.sort(false);
    expect([column(0, 4), column(1, 4)]).toEqual([['Runs of May', 'Run', 'a', 'b'], [null, 'Yield', 20, 90]]);
    // (a filtered column beside the table would stay behind: refused, also from a cell of the table)
    wb.edit('Filter', () => s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 2 }, conditions: {} }));
    const flash = vi.spyOn(priv.host, 'flash');
    for (const pick of [() => priv.view.selectCell(2, 1), () => priv.view.selectCell(2, 2), () => priv.view.select({ r1: 0, c1: 0, r2: 3, c2: 2 }, { r: 0, c: 0 })]) {
      pick();
      await priv.sort(true);
      expect(column(0, 4)).toEqual(['Runs of May', 'Run', 'a', 'b']);
      expect(String(flash.mock.calls.at(-1)?.[0])).toMatch(/starts above a table/);
    }
  });
});

describe('Save Chart as Picture', () => {
  it('offers a file name without line breaks or a device’s name', async () => {
    const { wb, mode } = rig(), sheet = wb.sheets[0];
    const chart = { id: 7, kind: 'column', x: {}, y: {}, series: [{ y: '=Sheet1!$A$1:$A$2' }], w: 200, h: 100, at: { r: 0, c: 0, dx: 0, dy: 0 } };
    for (const title of ['Yield\nafter 2 h', 'CON', 'Yield (%)']) {
      wb.edit('chart', () => { sheet.setInput(0, 0, '1'); sheet.setInput(1, 0, '2'); sheet.setCharts([{ ...chart, title } as never]); });
      mode.view.pickChart(7);
      await (mode as any).charts.savePicture();
    }
    expect(saved.names).toEqual(['Yield after 2 h.svg', 'CON_.svg', 'Yield (%).svg']);
  });
});
