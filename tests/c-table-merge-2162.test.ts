// @vitest-environment jsdom
//
// Coordinators #2162 and #2051: an SI Project table changed here and in its file, and the focus in the Spreadsheet's Side Panel.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mergeTables, type Merged } from '../src/si/table-merge';
import type { Json } from '../src/si/project';
import { IDS_KEY } from '../src/si/ids';
import { deleteColumn, deleteRow, insertColumn, insertRow, squareUp, tableIds } from '../src/si/tables';
import { stubBrowser, rig } from './review-batch12-harness';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Table = any;
const table = (rows: string[][], more: Json = {}): Table => {
  const t: Table = { header_rows: 1, rows: rows.map((r) => r.map((text) => ({ text }))), columns: rows[0].map(() => 'center'), ...more };
  tableIds(t);
  return t;
};
const texts = (t: Table): (string | null)[][] => t.rows.map((r: Table[]) => r.map((c) => c && c.text));
const say = (t: Table, r: number, ...l: string[]): void => l.forEach((text, c) => { t.rows[r][c].text = text; });
/** Merged, with `theirs` made by another program, which writes no IDs (`isOther`), or not. */
function both(base: Table, mine: (t: Table) => void, theirs: (t: Table) => void, isOther = false): Merged & { table: Table } {
  const a = structuredClone(base), b = structuredClone(base);
  mine(a); theirs(b);
  if (isOther) delete b[IDS_KEY];
  squareUp(a); squareUp(b);
  return mergeTables(base, a, b);
}

describe('a table’s only row or column, deleted in its file with another put in', () => {
  it('is gone here too, unless it was changed here', () => {
    const swapRow = (t: Table) => { insertRow(t, 1); say(t, 1, 'Benzene', '74'); deleteRow(t, 0); };
    const got = both(table([['Toluene', '81']], { header_rows: 0 }), (t) => { t.columns[1] = 'right'; }, swapRow);
    expect([texts(got.table), got.table[IDS_KEY].rows.length, got.table.columns, got.replaced]).toEqual([[['Benzene', '74']], 1, ['center', 'right'], []]);
    const mine = both(table([['Toluene', '81']], { header_rows: 0 }), (t) => say(t, 0, 'Toluene', '82'), swapRow);
    expect([texts(mine.table).length, mine.replaced]).toEqual([2, ['a deleted row']]);
  });
  it('is so for a column', () => {
    const got = both(table([['Yield'], ['81']]), (t) => { t.columns[0] = 'right'; }, (t) => { insertColumn(t, 1); say(t, 0, 'Yield', 'Note'); say(t, 1, '81', 'dry'); deleteColumn(t, 0); });
    expect([texts(got.table), got.table[IDS_KEY].cols.length, got.table.columns]).toEqual([[['Note'], ['dry']], 1, ['center']]);
  });
});

describe('heading rows, widths and alignment set here while another program moved the rows or columns', () => {
  const rows = [['Compound', 'Yield'], ['', '(%)'], ['Toluene', '81'], ['Benzene', '74']];
  it('makes no heading of a row put in between: both tables are there', () => {
    const got = both(table(rows), (t) => { t.header_rows = 2; }, (t) => { insertRow(t, 1); say(t, 1, 'Anisole', '92'); }, true);
    expect([got.isBoth, texts(got.table).slice(0, 4), got.table.header_rows, got.table.rows.length]).toEqual([true, rows, 2, 9]);
    // (a row put in below the headings leaves them where they are)
    const below = both(table(rows), (t) => { t.header_rows = 2; }, (t) => { insertRow(t, 2); say(t, 2, 'Anisole', '92'); }, true);
    expect([below.isBoth, below.table.header_rows, below.table.rows.length]).toEqual([false, 2, 5]);
  });
  it('gives no column another’s width, with heading rows or none', () => {
    for (const header_rows of [1, 0]) {
      const swap = (t: Table) => { for (const r of t.rows) r.reverse(); };
      const got = both(table(rows, { header_rows, widths: [3, 3] }), (t) => { t.widths = [6, 3]; }, swap, true);
      expect([got.isBoth, texts(got.table).slice(0, 4), got.table.widths], String(header_rows)).toEqual([true, rows, [6, 3]]);
      const typed = both(table(rows, { header_rows, widths: [3, 3] }), (t) => { t.widths = [6, 3]; }, (t) => say(t, 2, 'Toluene', '82'), true);
      expect([typed.isBoth, typed.table.widths, texts(typed.table)[2]], String(header_rows)).toEqual([false, [6, 3], ['Toluene', '82']]);
    }
  });
});

describe('the Spreadsheet’s Side Panel', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('doesn’t move the focus to a cell’s button after a shape was shown', () => {
    const r = rig();
    const mode = r.priv as unknown as { renderPanel(): void; panel: HTMLElement; view: { pickObject(id: string | null): void } };
    const s = r.wb.sheet;
    r.wb.edit('t', () => { s.setInput(0, 0, '=1+1'); s.setObjects([{ id: 'o1', kind: 'shape', shape: 'rect', at: { row: 5, col: 5, dx: 0, dy: 0 }, w: 80, h: 60 } as never]); });
    mode.renderPanel();
    // (the panel builds the cell again, with the focus where it was)
    const box = () => [...mode.panel.querySelectorAll<HTMLElement>('input, button')];
    box()[0].focus();
    mode.renderPanel();
    expect(mode.panel.contains(document.activeElement)).toBe(true);
    mode.view.pickObject('o1');
    mode.renderPanel();
    const first = mode.panel.querySelector<HTMLElement>('button, input, select, textarea, [tabindex]')!;
    first.focus();
    expect(document.activeElement).toBe(first);
    mode.view.pickObject(null);
    mode.renderPanel();
    expect(mode.panel.contains(document.activeElement)).toBe(false);
  });
});
