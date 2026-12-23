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
function both(base: Table, mine: (t: Table) => void, theirs: (t: Table) => void): Merged & { table: Table } {
  const a = structuredClone(base), b = structuredClone(base);
  mine(a); theirs(b);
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
