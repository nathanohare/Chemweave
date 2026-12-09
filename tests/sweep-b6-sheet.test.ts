// @vitest-environment jsdom
//
// Bug sweep, batch 6: spreadsheet queries, Copy and Paste, the solver, typing, deleted sheets,
// sorting a table, validation, charts, table names, Enter in a selection, printing and
// conditional formatting. Each test failed before its fix. No chemistry values: the numbers are
// made up or worked out by hand in the comments.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { Workbook } from '../src/sheet/workbook';
import { writeResult } from '../src/sheet/query-sheet';
import type { Query, QTable } from '../src/sheet/query';
import { lp } from '../src/sheet/solver';
import { newTable } from '../src/sheet/table-styles';
import { newValidation } from '../src/sheet/validation';
import { chartFromRange } from '../src/sheet/chart';
import { newCondFormat } from '../src/sheet/conditional';
import { makeSparklines } from '../src/sheet/sparklines';
import { asInput } from '../src/ui/sheet-validation-ui';
import { keyOf } from '../src/sheet/refs';
import { runQuery } from '../src/ui/sheet-query-ui';

const files = vi.hoisted(() => ({ next: [] as Uint8Array[], opened: 0 }));
const asked = vi.hoisted(() => ({ answer: null as Record<string, string> | null | true }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => asked.answer }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  openBytesDialog: async () => { files.opened++; return { bytes: files.next.shift()!, name: 'data.csv', ref: { kind: 'name', name: 'data.csv' } }; },
}));

// (the page is built afresh for each, which takes a few seconds on a busy computer)
vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); asked.answer = true; files.next = []; files.opened = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// the commands that menus and keys reach, which the classes keep to themselves
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (m: unknown): any => m;
const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
/** A clipboard the mode's host writes to and reads from. */
function clipboard() {
  const clip: { own?: string; text?: string; html?: string } = {};
  return {
    clip,
    host: {
      writeCells: async (own: string, text: string, html: string) => { clip.own = own; clip.text = text; clip.html = html; },
      readCells: async () => ({ own: clip.own, text: clip.text }),
    },
  };
}

describe('A new column of a query with the name of a column added by hand (1)', () => {
  const q: Query = { id: 1, name: 'Screen', source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' }, steps: [], table: null };
  it('keeps the hand-made column, and numbers its header, instead of writing the new results over it', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const first: QTable = { cols: ['Run', 'Yield'], types: ['text', 'whole'], rows: [['a', 1], ['b', 2]] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, first, null, q));
    // a column added by hand beside the results, headed Notes
    wb.edit('Type', () => { s.setInput(0, 2, 'Notes'); s.setInput(1, 2, 'mine 1'); s.setInput(2, 2, 'mine 2'); });
    s.setTables(s.tables.map((t) => ({ ...t, range: R(0, 0, 2, 2) })));
    const own = s.tables[0];
    // the source now has a Notes column of its own
    const next: QTable = { cols: ['Run', 'Yield', 'Notes'], types: ['text', 'whole', 'text'], rows: [['a', 1, 'new 1'], ['b', 2, 'new 2']] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, next, own, { ...q, loaded: got.cols }));
    // the hand-made column stays, after Yield; the new column follows it
    expect([0, 1, 2].map((r) => s.value(r, 2))).toEqual(['Notes2', 'mine 1', 'mine 2']);
    expect([0, 1, 2].map((r) => s.value(r, 3))).toEqual(['Notes', 'new 1', 'new 2']);
  });
});

describe('Copying with hidden rows or several selected areas (2, 14)', () => {
  it('2: leaves the rows a filter hides out of the cells pasted back, and moves formulas by each cell\'s own distance', async () => {
    const { clip, host } = clipboard();
    const { mode, wb } = rig(['Sheet1'], host);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      for (let r = 0; r < 4; r++) { s.setInput(r, 0, String(r + 1)); s.setInput(r, 1, `=A${r + 1}*10`); }
      s.setRowHidden(1, true);
    });
    mode.view.select(R(0, 0, 3, 1), { r: 0, c: 0 });
    await mode.copy();
    expect(clip.text).toBe('1\t10\r\n3\t30\r\n4\t40\r\n');
    mode.view.select(R(0, 3, 0, 3), { r: 0, c: 3 });
    await mode.paste(null);
    // three rows come back (the hidden record 2 does not), at D1:E3
    expect([0, 1, 2, 3].map((r) => s.cell(r, 3)?.input)).toEqual(['1', '3', '4', undefined]);
    // the formula that was in B3 (=A3*10), now in E2: its A3 is moved the distance E2 is from B3, one row up and three columns across: D2
    expect([0, 1, 2].map((r) => s.cell(r, 4)?.input)).toEqual(['=D1*10', '=D2*10', '=D3*10']);
  });

  it('14: copies selected areas that share their rows, side by side', async () => {
    const { clip, host } = clipboard();
    const { mode, wb } = rig(['Sheet1'], host);
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, 'a1'); s.setInput(1, 0, 'a2'); s.setInput(0, 1, 'b1'); s.setInput(0, 2, 'c1'); s.setInput(1, 2, 'c2'); });
    mode.view.selectAreas([R(0, 0, 1, 0), R(0, 2, 1, 2)]);
    await mode.copy();
    expect(clip.text).toBe('a1\tc1\r\na2\tc2\r\n');
    mode.view.select(R(0, 5, 0, 5), { r: 0, c: 5 });
    await mode.paste(null);
    expect([0, 1].map((r) => [5, 6].map((c) => s.cell(r, c)?.input))).toEqual([['a1', 'c1'], ['a2', 'c2']]);
  });

  it('14: keeps an area of empty cells beyond the last column in use', async () => {
    const { clip, host } = clipboard();
    const { mode, wb } = rig(['Sheet1'], host);
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, 'a1'); s.setInput(1, 0, 'a2'); });
    mode.view.selectAreas([R(0, 0, 1, 0), R(0, 4, 1, 4)]);
    await mode.copy();
    expect(clip.text).toBe('a1\t\r\na2\t\r\n');
    mode.view.select(R(0, 6, 0, 6), { r: 0, c: 6 });
    await mode.paste(null);
    expect(JSON.parse(clip.own!).block.cols).toBe(2);
  });

  it('Paste Special: formulas move by each cell\'s own distance when hidden rows were left out', async () => {
    const { host } = clipboard();
    const { mode, wb } = rig(['Sheet1'], host);
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let r = 0; r < 4; r++) { s.setInput(r, 0, String(r + 1)); s.setInput(r, 1, `=A${r + 1}*10`); } s.setRowHidden(1, true); });
    mode.view.select(R(0, 0, 3, 1), { r: 0, c: 0 });
    await mode.copy();
    mode.view.select(R(0, 3, 0, 3), { r: 0, c: 3 });
    await mode.pasteWith({ what: 'formulas' });
    expect([0, 1, 2].map((r) => s.cell(r, 4)?.input)).toEqual(['=D1*10', '=D2*10', '=D3*10']);
  });

  it('Paste Special: Transpose of formulas, column widths and validation follow the cells that were copied', async () => {
    const { host } = clipboard();
    const { mode, wb } = rig(['Sheet1'], host);
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let r = 0; r < 4; r++) { s.setInput(r, 0, String(r + 1)); s.setInput(r, 1, `=A${r + 1}*10`); } s.setRowHidden(1, true); });
    mode.view.select(R(0, 0, 3, 1), { r: 0, c: 0 });
    await mode.copy();
    mode.view.select(R(10, 3, 10, 3), { r: 10, c: 3 });
    await mode.pasteWith({ what: 'formulas', transpose: true });
    // B3 (=A3*10), now at E12 beside A3's copy at E11: its A3 is the cell above it
    expect(s.cell(11, 4)?.input).toBe('=E11*10');
    // columns: A 100, B hidden 50, C 70; a rule on C only
    wb.edit('u', () => { s.setColWidth(0, 100); s.setColWidth(1, 50); s.setColWidth(2, 70); s.setColHidden(1, true); s.setInput(20, 2, 'x'); s.setValidations([newValidation([R(20, 2, 20, 2)], { kind: 'list', value1: 'x,y' })]); });
    mode.view.select(R(20, 0, 20, 2), { r: 20, c: 0 });
    await mode.copy();
    mode.view.select(R(30, 4, 30, 4), { r: 30, c: 4 });
    await mode.pasteWith({ what: 'widths' });
    expect([4, 5].map((c) => s.colWidths.get(c))).toEqual([100, 70]);
    await mode.pasteWith({ what: 'validation' });
    expect(s.validations.some((v) => v.ranges.some((x) => x.r1 === 30 && x.c1 === 5 && x.c2 === 5))).toBe(true);
    expect(s.validations.some((v) => v.ranges.some((x) => x.c1 === 6))).toBe(false);
  });

  it('14: says so, and copies nothing, when the areas do not line up', async () => {
    const { clip, host } = clipboard();
    const { mode, wb, flashes } = rig(['Sheet1'], host);
    wb.edit('t', () => { wb.sheets[0].setInput(0, 0, 'a'); wb.sheets[0].setInput(3, 2, 'b'); });
    mode.view.selectAreas([R(0, 0, 0, 0), R(3, 2, 3, 2)]);
    await mode.copy();
    expect(clip.text).toBeUndefined();
    expect(flashes.some((f) => /multiple ranges/.test(f))).toBe(true);
  });
});

describe('The Simplex engine with small costs (3)', () => {
  it('keeps going while a cost is negative, however small the costs are', () => {
    // minimise -1e-10 x with x <= 5 and x >= 0: the cost of x is -1e-10 (smaller in size than a fixed 1e-9),
    // and the least value is at x = 5 (-5e-10)
    const got = lp([-1e-10], [[1]], [5], ['<='], [0], [Infinity]);
    expect(got.status).toBe('optimal');
    expect(got.x[0]).toBeCloseTo(5, 9);
    expect(got.value).toBeCloseTo(-5e-10, 18);
  });
});

describe('The Simplex engine with costs of very different sizes (3)', () => {
  const INF = Infinity;
  it('finds the minimum when one cost is 1e9 and another is -0.5', () => {
    // minimise 1e9 x1 - 0.5 x2 with x1 + x2 <= 10: x1 costs far more than it saves, so x = (0, 10) and the value is -5
    const got = lp([1e9, -0.5], [[1, 1]], [10], ['<='], [0, 0], [INF, INF]);
    expect(got.status).toBe('optimal');
    expect(got.x[0]).toBeCloseTo(0, 9);
    expect(got.x[1]).toBeCloseTo(10, 9);
    expect(got.value).toBeCloseTo(-5, 9);
  });
  it('finds the minimum when one cost is 1e6 and another is -1e-4', () => {
    // x1 <= 1 and x2 <= 5: x1 only costs, x2 saves 1e-4 each, so x = (0, 5)
    const got = lp([1e6, -1e-4], [[1, 0], [0, 1]], [1, 5], ['<=', '<='], [0, 0], [INF, INF]);
    expect(got.status).toBe('optimal');
    expect(got.x[0]).toBeCloseTo(0, 9);
    expect(got.x[1]).toBeCloseTo(5, 9);
  });
  it('finds the minimum when the row\'s numbers are tiny too', () => {
    // minimise -1e-10 x with 1e-10 x <= 5e-10: x = 5
    const got = lp([-1e-10], [[1e-10]], [5e-10], ['<='], [0], [INF]);
    expect(got.status).toBe('optimal');
    expect(got.x[0]).toBeCloseTo(5, 9);
  });
});

describe('Typing into a cell formatted as Text (4)', () => {
  it('keeps 00123 as it was typed, and a formula as its own letters', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Format', () => s.patchStyle(R(0, 0, 1, 0), { numFmt: '@' }));
    wb.edit('Type', () => { s.typeInput(0, 0, '00123'); s.typeInput(1, 0, '=1+1'); });
    expect(s.value(0, 0)).toBe('00123');
    expect(s.value(1, 0)).toBe('=1+1');
    expect(s.shownText(0, 0)).toBe('00123');
  });
  it('still reads a number typed into a General cell', () => {
    const wb = new Workbook();
    wb.edit('Type', () => wb.sheet.typeInput(0, 0, '00123'));
    expect(wb.sheet.value(0, 0)).toBe(123);
  });
});

describe('Text formatted cells beyond typing (4)', () => {
  it('keep foreign text pasted into them, and text put in by Flash Fill or a pick, as text', async () => {
    const { host } = clipboard();
    let board: { text: string; foreign?: boolean } = { text: '' };
    const { mode, wb } = rig(['Sheet1'], { writeCells: host.writeCells, readCells: async () => board });
    const s = wb.sheets[0];
    wb.edit('Format', () => s.patchStyle(R(0, 0, 1, 0), { numFmt: '@' }));
    board = { text: '00123\n=1+1' };
    mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await mode.paste(null);
    expect(s.value(0, 0)).toBe('00123');
    expect(s.value(1, 0)).toBe('=1+1');
    // what Flash Fill and a list pick put in
    wb.edit('Fill', () => { s.setTyped(0, 0, '007'); });
    expect(s.value(0, 0)).toBe('007');
    wb.edit('Fill', () => { s.setTyped(5, 5, '007'); });
    expect(s.value(5, 5)).toBe(7);
  });
  it('are checked by their text: a list rule turns =x away, and a length rule counts 00123 as five', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('Format', () => s.patchStyle(R(0, 0, 1, 0), { numFmt: '@' }));
    const list = newValidation([R(0, 0, 0, 0)], { kind: 'list', value1: 'a,b' });
    const length = newValidation([R(1, 0, 1, 0)], { kind: 'length', op: 'lessThanOrEqual', value1: '4' });
    s.validations = [list, length];
    const view = priv(mode.view);
    expect(view.typedPasses(s, list, 0, 0, '=x')).toBe(false);
    expect(view.typedPasses(s, list, 0, 0, 'a')).toBe(true);
    expect(view.typedPasses(s, length, 1, 0, '00123')).toBe(false);
    expect(view.typedPasses(s, length, 1, 0, '0012')).toBe(true);
  });
});

describe('A deleted sheet and a new one with its name (5)', () => {
  it('leaves what pointed at the deleted sheet as #REF!, and Undo brings the sheet and the formula back', () => {
    const wb = new Workbook(['Sheet1']);
    const data = wb.edit('Add', () => wb.addSheet('Data'));
    wb.edit('Type', () => { data.setInput(0, 0, '7'); wb.sheets[0].setInput(0, 0, '=Data!A1*2'); });
    expect(wb.sheets[0].value(0, 0)).toBe(14);
    wb.edit('Delete', () => wb.removeSheet(data));
    const again = wb.edit('Add', () => wb.addSheet('Data'));
    wb.edit('Type', () => again.setInput(0, 0, '9'));
    expect(String(wb.sheets[0].value(0, 0))).toContain('#REF!');
    expect(wb.sheets[0].cell(0, 0)?.input).toBe('=Data!#REF!*2');
    wb.undo(); wb.undo(); wb.undo();
    expect(wb.sheets[0].cell(0, 0)?.input).toBe('=Data!A1*2');
    expect(wb.sheets[0].value(0, 0)).toBe(14);
  });
});

describe('Text on the clipboard that matches a pending cut (6)', () => {
  it('is pasted as text from another program, and leaves the cut cells where they are', async () => {
    const { host } = clipboard();
    let board: { text: string; foreign?: boolean } = { text: '' };
    const { mode, wb } = rig(['Sheet1'], { writeCells: host.writeCells, readCells: async () => board });
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, '1'); s.setInput(1, 0, '2'); });
    mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await mode.copy(true);
    // another program puts the same two lines on the clipboard (the desktop app says the clipboard holds none of our own cells)
    board = { text: '1\n2', foreign: true };
    mode.view.select(R(0, 2, 0, 2), { r: 0, c: 2 });
    await mode.paste(null);
    expect([0, 1].map((r) => s.cell(r, 2)?.input)).toEqual(['1', '2']);
    expect([0, 1].map((r) => s.cell(r, 0)?.input)).toEqual(['1', '2']);
    expect(wb.undoLabel).toBe('Paste');
  });
  it('in a browser, the copy\'s mark in the clipboard\'s HTML says whether the text is the cut one', async () => {
    const asked: (boolean | undefined)[] = [];
    let board: { text: string; copyId?: string } = { text: '' };
    let html = '';
    const { mode, wb } = rig(['Sheet1'], { writeCells: async (_o: string, text: string, h: string) => { html = h; board = { text }; }, readCells: async (_e: unknown, needed?: boolean) => { asked.push(needed); return board; } });
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, '1'); s.setInput(1, 0, '2'); });
    mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await mode.copy(true);
    const id = /data-cw-copy="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeTruthy();
    // the same text, from a copy somewhere else (its HTML has another mark, or none)
    board = { text: '1\r\n2', copyId: 'somewhere-else' };
    mode.view.select(R(0, 2, 0, 2), { r: 0, c: 2 });
    await mode.paste(null);
    expect(asked.at(-1)).toBe(true);
    expect([0, 1].map((r) => s.cell(r, 0)?.input)).toEqual(['1', '2']);
    expect([0, 1].map((r) => s.cell(r, 2)?.input)).toEqual(['1', '2']);
    // and with this copy's own mark, the cut cells move
    board = { text: '1\r\n2', copyId: id };
    mode.view.select(R(0, 4, 0, 4), { r: 0, c: 4 });
    await mode.paste(null);
    expect([0, 1].map((r) => s.cell(r, 0)?.input)).toEqual([undefined, undefined]);
    expect([0, 1].map((r) => s.cell(r, 4)?.input)).toEqual(['1', '2']);
  });
  it('is pasted as the other window\'s cells when its own cells are not the ones cut here', async () => {
    const mine = clipboard();
    const { mode, wb } = rig(['Sheet1'], { writeCells: mine.host.writeCells, readCells: async () => ({ text: '1\r\n2', own: JSON.stringify({ kind: 'chem-illustrator-cells', version: 1, block: { rows: 2, cols: 1, cells: [[{ input: '8' }], [{ input: '9' }]], origin: null } }) }) });
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, '1'); s.setInput(1, 0, '2'); });
    mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await mode.copy(true);
    mode.view.select(R(0, 2, 0, 2), { r: 0, c: 2 });
    await mode.paste(null);
    expect([0, 1].map((r) => s.cell(r, 2)?.input)).toEqual(['8', '9']);
    expect([0, 1].map((r) => s.cell(r, 0)?.input)).toEqual(['1', '2']);
  });
});

describe('Sorting a table with other cells below it (8)', () => {
  it('sorts the table\'s own rows, not the cells below it', async () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'Name'); s.setInput(0, 1, 'Value');
      [['x', '30'], ['y', '10'], ['z', '20']].forEach(([a, b], i) => { s.setInput(i + 1, 0, a); s.setInput(i + 1, 1, b); });
      // another list, below the table with a row between
      [['p', '5'], ['q', '1']].forEach(([a, b], i) => { s.setInput(i + 5, 0, a); s.setInput(i + 5, 1, b); });
      const range = R(0, 0, 3, 1);
      s.setTables([{ ...newTable(range, [], 'TableStyleMedium2', true), range }]);
      s.setFilter({ range, conditions: {} });
    });
    mode.view.select(R(1, 1, 1, 1), { r: 1, c: 1 });
    await priv(mode).sort(false);
    expect([1, 2, 3].map((r) => s.cell(r, 1)?.input)).toEqual(['10', '20', '30']);
    expect([1, 2, 3].map((r) => s.cell(r, 0)?.input)).toEqual(['y', 'z', 'x']);
    expect([5, 6].map((r) => s.cell(r, 0)?.input)).toEqual(['p', 'q']);
    expect([5, 6].map((r) => s.cell(r, 1)?.input)).toEqual(['5', '1']);
  });
});

describe('A table with a Total Row (8)', () => {
  it('has the rows above the Total Row as its records, for sorting and filtering', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('t', () => {
      const range = R(0, 0, 4, 1);
      s.setTables([{ ...newTable(range, [], 'TableStyleMedium2', true), range, totals: true }]);
      s.setFilter({ range, conditions: {} });
    });
    // header in row 1, three records, the Total Row in row 5
    expect(s.filterRows()).toEqual({ r1: 1, r2: 3 });
  });
});

describe('Custom validation of what was typed (9)', () => {
  it('works the rule out with the typing in the cell, then leaves the cell and the history as they were', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    const rule = newValidation([R(0, 0, 0, 0)], { kind: 'custom', value1: '=A1>5' });
    wb.edit('rule', () => s.setValidations([rule]));
    const before = wb.undoLabel;
    const view = priv(mode.view);
    expect(view.typedPasses(s, rule, 0, 0, '10')).toBe(true);
    expect(view.typedPasses(s, rule, 0, 0, '3')).toBe(false);
    expect(s.cell(0, 0)).toBeUndefined();
    expect(wb.undoLabel).toBe(before);
    expect(wb.canRedo()).toBe(false);
  });
  it('keeps the oldest step when the undo list is full, and refuses inside an edit', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('first', () => s.setInput(0, 0, 'first'));
    for (let i = 1; i < 500; i++) wb.edit(`step ${i}`, () => s.setInput(i, 1, String(i)));
    wb.trial(() => s.typeInput(0, 5, 'x'), () => s.value(0, 5));
    expect(s.cell(0, 5)).toBeUndefined();
    for (let i = 0; i < 500; i++) wb.undo();
    expect(s.cell(0, 0)).toBeUndefined();
    wb.edit('t', () => { expect(() => wb.trial(() => s.typeInput(0, 6, 'y'), () => 0)).toThrow(); });
    expect(s.cell(0, 6)).toBeUndefined();
  });
  it('keeps what can be redone', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('first', () => s.setInput(5, 5, '1'));
    wb.undo();
    const rule = newValidation([R(0, 0, 0, 0)], { kind: 'custom', value1: '=A1>5' });
    s.validations = [rule];
    priv(mode.view).typedPasses(s, rule, 0, 0, '10');
    expect(wb.canRedo()).toBe(true);
  });
});

describe('A header added by hand numbered after another (1)', () => {
  const q: Query = { id: 1, name: 'Screen', source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' }, steps: [], table: null };
  it('renames only the clashing column, to a name nobody has, and never to a formula', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const first: QTable = { cols: ['Run'], types: ['text'], rows: [['a'], ['b']] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, first, null, q));
    wb.edit('Type', () => { s.setInput(0, 1, 'Notes'); s.setInput(0, 2, 'Notes2'); s.setInput(1, 1, 'n1'); s.setInput(1, 2, 'm1'); s.setInput(0, 3, "'=Total"); s.setInput(1, 3, 't1'); });
    s.setTables(s.tables.map((t) => ({ ...t, range: R(0, 0, 2, 3) })));
    const next: QTable = { cols: ['Run', 'Notes', '=Total'], types: ['text', 'text', 'text'], rows: [['a', 'x', 'y'], ['b', 'x', 'y']] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, next, s.tables[0], { ...q, loaded: got.cols }));
    const heads = [0, 1, 2, 3, 4, 5].map((c) => s.value(0, c));
    // the hand-made columns stay after Run, renamed only where they clash (Notes to Notes3, as Notes2 is taken); the query's new ones follow
    expect(heads).toEqual(['Run', 'Notes3', 'Notes2', '=Total2', 'Notes', '=Total']);
    expect(s.cell(0, 3)?.input).toBe("'=Total2");
  });
});

describe('Picking a list item that is an identifier (10)', () => {
  it('goes by what reading the item as typing would show: 1E5, 1.50, 001,234, TRUE and 1/2/24 stay text, 12 and 2024-01-02 are read', () => {
    for (const t of ['1E5', '2E5', '12e3', '1.50', '001,234', '1/2/24', 'TRUE', '0.1234567890123456789']) expect(asInput(t)).toBe(`'${t}`);
    for (const t of ['12', '0.5', '5%', '2024-01-02', 'THF', '3/4']) expect(asInput(t)).toBe(t);
  });
  it('takes the value of the cell a list from cells comes from', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 1, "'00123"); s.setInput(1, 1, '1.5'); s.patchStyle(R(1, 1, 1, 1), { numFmt: '0.00' });
      s.setValidations([newValidation([R(0, 0, 0, 0)], { kind: 'list', value1: '=$B$1:$B$2' })]);
    });
    const pick = (label: string) => {
      priv(mode).validation.dropDown(0, 0, { x: 0, y: 0 });
      [...document.querySelectorAll<HTMLButtonElement>('.sh-drop button')].find((b) => b.textContent === label)!.click();
    };
    pick('1.50');
    expect(s.value(0, 0)).toBe(1.5);
    pick('00123');
    expect(s.value(0, 0)).toBe('00123');
  });
  it('keeps 00123 as text, and a number that reads the same either way as a number', () => {
    expect(asInput('00123')).toBe("'00123");
    expect(asInput('12345678901234567')).toBe("'12345678901234567");
    expect(asInput('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(asInput('123')).toBe('123');
    expect(asInput('0.5')).toBe('0.5');
    const wb = new Workbook();
    wb.edit('Pick', () => wb.sheet.setInput(0, 0, asInput('00123')));
    expect(wb.sheet.value(0, 0)).toBe('00123');
  });
});

describe('A chart after chemistry answers arrive (11)', () => {
  it('is drawn again when the values are worked out again without an edit', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let r = 0; r < 3; r++) { s.setInput(r, 0, String(r)); s.setInput(r, 1, String(r * 2)); } });
    wb.edit('chart', () => s.setCharts([chartFromRange(s, R(0, 0, 2, 1), 'scatter')]));
    const chart = s.charts[0];
    const view = priv(mode.view);
    const first = view.chartPicture(chart);
    expect(view.chartPicture(chart)).toBe(first);
    // (what the chemistry's answers do when they come in: work every value out again)
    wb.recalc();
    expect(view.chartPicture(chart)).not.toBe(first);
  });
});

describe('Table names (12)', () => {
  it('Format as Table names the table for the whole workbook, not its sheet', async () => {
    const { mode, wb } = rig(['Sheet1', 'Sheet2']);
    const [a, b] = wb.sheets;
    wb.edit('t', () => { for (const sh of [a, b]) { sh.setInput(0, 0, 'H1'); sh.setInput(0, 1, 'H2'); sh.setInput(1, 0, '1'); sh.setInput(1, 1, '2'); } });
    asked.answer = { range: 'A1:B2', header: 'true' };
    mode.view.select(R(0, 0, 1, 1), { r: 0, c: 0 });
    await priv(mode).formatting.formatAsTable('TableStyleMedium2');
    mode.view.goSheet(1);
    mode.view.select(R(0, 0, 1, 1), { r: 0, c: 0 });
    await priv(mode).formatting.formatAsTable('TableStyleMedium2');
    expect(a.tables.map((t) => t.name)).toEqual(['Table1']);
    expect(b.tables.map((t) => t.name)).toEqual(['Table2']);
  });
  it('a table can not be renamed to a name another table has', () => {
    const { mode, wb, flashes } = rig(['Sheet1', 'Sheet2']);
    const [a, b] = wb.sheets;
    wb.edit('t', () => {
      a.setTables([{ ...newTable(R(0, 0, 1, 1), [], 'TableStyleMedium2', true), name: 'Samples' }]);
      b.setTables([{ ...newTable(R(0, 0, 1, 1), [], 'TableStyleMedium2', true), name: 'Runs' }]);
      for (const sh of [a, b]) { sh.setInput(0, 0, 'H1'); sh.setInput(0, 1, 'H2'); sh.setInput(1, 0, '1'); sh.setInput(1, 1, '2'); }
    });
    mode.view.goSheet(1);
    mode.view.select(R(0, 0, 0, 0), { r: 0, c: 0 });
    const box = document.querySelector<HTMLInputElement>('#sh-table-name')!;
    box.value = 'samples';
    box.dispatchEvent(new Event('change'));
    expect(b.tables[0].name).toBe('Runs');
    expect(flashes.some((f) => /already used/.test(f))).toBe(true);
  });
});

describe('Browser queries and files of the same name (13)', () => {
  const q: Query = { id: 1, name: 'Data', source: { kind: 'text', file: 'data.csv', delimiter: 'auto' }, steps: [], table: null };
  const bytes = (t: string) => new TextEncoder().encode(t);
  it('reads the file picked for this workbook, not one another workbook picked under the same name', async () => {
    const one = new Workbook(), two = new Workbook();
    files.next = [bytes('a,b\n1,2\n'), bytes('a,b\n3,4\n')];
    const first = await runQuery(q, one);
    const second = await runQuery(q, two);
    expect(JSON.stringify(first.rows)).toContain('1');
    expect(JSON.stringify(second.rows)).toContain('3');
    expect(JSON.stringify(second.rows)).not.toContain('1');
    // a second refresh in the first workbook reuses the file it picked, without asking again
    const asks = files.opened;
    const again = await runQuery(q, one);
    expect(JSON.stringify(again.rows)).toBe(JSON.stringify(first.rows));
    expect(files.opened).toBe(asks);
  });
  it('keeps the files of two queries of one workbook apart when they have the same name', async () => {
    const wb = new Workbook();
    const other: Query = { ...q, id: 2 };
    files.next = [bytes('a,b\n1,2\n'), bytes('a,b\n3,4\n')];
    const first = await runQuery(q, wb);
    const second = await runQuery(other, wb);
    expect(JSON.stringify(first.rows)).toContain('1');
    expect(JSON.stringify(second.rows)).toContain('3');
    expect(JSON.stringify(second.rows)).not.toContain('1');
  });
});

describe('Enter in a selection with hidden rows (15)', () => {
  it('goes to the next row shown, not into the hidden one', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let r = 0; r < 4; r++) s.setInput(r, 0, String(r)); s.setRowHidden(1, true); s.setRowHidden(2, true); });
    mode.view.select(R(0, 0, 3, 0), { r: 0, c: 0 });
    priv(mode.view).moveWithin(1, 0);
    expect(mode.view.sel.active).toEqual({ r: 3, c: 0 });
    priv(mode.view).moveWithin(-1, 0);
    expect(mode.view.sel.active).toEqual({ r: 0, c: 0 });
  });
  it('passes hidden columns too, and several areas', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setColHidden(1, true); });
    mode.view.select(R(0, 0, 0, 2), { r: 0, c: 0 });
    priv(mode.view).moveWithin(0, 1);
    expect(mode.view.sel.active).toEqual({ r: 0, c: 2 });
    mode.view.selectAreas([R(0, 0, 0, 2), R(5, 0, 5, 0)]);
    priv(mode.view).moveWithin(0, 1);
    expect(mode.view.sel.active).toEqual({ r: 0, c: 2 });
  });
});

describe('Printing conditional formatting, icons and sparklines (16)', () => {
  it('prints the fill a rule gives, a data bar, an icon and a sparkline', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => {
      [7, 1, 2].forEach((v, r) => s.setInput(r, 0, String(v)));
      for (let c = 2; c < 6; c++) s.setInput(0, c, String(c));
      s.setCondFormats([
        newCondFormat([R(0, 0, 0, 0)], { kind: 'cells', op: 'gt', value: 5, look: { fill: '#ff0000' } }),
        newCondFormat([R(0, 2, 0, 2)], { kind: 'bar', color: '#638ec6' }),
        newCondFormat([R(0, 3, 0, 3)], { kind: 'icons', set: 'lights' }),
      ]);
      const g = makeSparklines('line', R(0, 2, 0, 5), R(0, 6, 0, 6));
      if (typeof g === 'string') throw new Error(g);
      s.setSparklines([g]);
    });
    const html = (r: number, c: number) => priv(mode).cellHtml(s, r, c, true, { w: 80, h: 20 }) as { attrs: string; body: string };
    expect(html(0, 0).attrs).toContain('background:#ff0000');
    const picture = (c: number) => decodeURIComponent(/data:image\/svg\+xml,([^"&]*)/.exec(html(0, c).attrs)?.[1] ?? '');
    expect(picture(2)).toContain('<rect');
    expect(picture(2)).toContain('#638ec6');
    expect(picture(3)).toContain('<circle');
    expect(picture(6)).toContain('<polyline');
    // the cells copied keep the fill too
    expect(priv(mode).cellHtml(s, 0, 0, false).attrs).toContain('background:#ff0000');
  });
});

describe('Names of tables and defined names (12)', () => {
  it('Format as Table does not take the name a defined name has', async () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, 'H1'); s.setInput(0, 1, 'H2'); s.setInput(1, 0, '1'); s.setInput(1, 1, '2'); wb.setNames([{ name: 'Table1', formula: '=Sheet1!$D$1' }]); });
    asked.answer = { range: 'A1:B2', header: 'true' };
    mode.view.select(R(0, 0, 1, 1), { r: 0, c: 0 });
    await priv(mode).formatting.formatAsTable('TableStyleMedium2');
    expect(s.tables.map((t) => t.name)).toEqual(['Table2']);
  });
  it('the Name Manager does not give a name a table has', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setTables([{ ...newTable(R(0, 0, 1, 1), [], 'TableStyleMedium2', true), name: 'Samples' }]); });
    // (jsdom has no dialogs that open)
    const proto = HTMLDialogElement.prototype as unknown as { showModal(): void; close(): void };
    proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    void priv(mode.formulas).editName(null, { name: 'samples', formula: '=Sheet1!$D$1' });
    const form = document.querySelector<HTMLFormElement>('.nm-edit form')!;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(form.querySelector('.dv-problem')?.textContent).toMatch(/name of a table/);
    expect(wb.names.length).toBe(0);
  });
});

describe('A sparkline of cells on another sheet (14)', () => {
  it('shows the values that arrive there without an edit', () => {
    const { mode, wb } = rig(['Sheet1', 'Data']);
    const [a, d] = wb.sheets;
    wb.edit('t', () => { [1, 2, 3].forEach((v, c) => d.setInput(0, c, String(v))); });
    const g = makeSparklines('line', R(0, 0, 0, 2), R(0, 0, 0, 0), 'Data');
    if (typeof g === 'string') throw new Error(g);
    wb.edit('s', () => a.setSparklines([g]));
    const view = priv(mode.view);
    expect(view.sparkValues(a, g).values[0]).toEqual([1, 2, 3]);
    // (an answer worked out for the other sheet's cell: its values change, and that sheet says so)
    d.values.set(keyOf(0, 0), 99);
    d.valuesGen++;
    expect(view.sparkValues(a, g).values[0]).toEqual([99, 2, 3]);
  });
});

describe('Printed pages keep their colors (16)', () => {
  it('ask the printer for the colors and backgrounds as they are', () => {
    const { mode, wb } = rig();
    wb.edit('t', () => wb.sheets[0].setInput(0, 0, 'x'));
    const got = mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!;
    expect(got.pages[0]).toContain('print-color-adjust:exact');
    expect(got.pages[0]).toContain('-webkit-print-color-adjust:exact');
  });
});

describe('Conditional formatting on selected empty rows (17)', () => {
  it('applies to every cell selected, not only the ones in use', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let r = 0; r < 3; r++) s.setInput(r, 0, String(r)); });
    mode.view.select(R(0, 0, 9, 1), { r: 0, c: 0 });
    expect(priv(mode).formatting.target()).toEqual(R(0, 0, 9, 1));
  });
  it('stops a whole column at the last row in use, and keeps the columns selected', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let r = 0; r < 3; r++) s.setInput(r, 0, String(r)); });
    mode.view.select(R(0, 0, 1048575, 0), { r: 0, c: 0 });
    expect(priv(mode).formatting.target()).toEqual(R(0, 0, 2, 0));
    mode.view.select(R(0, 0, 1048575, 5), { r: 0, c: 0 });
    expect(priv(mode).formatting.target()).toEqual(R(0, 0, 2, 5));
  });
  it('stops whole rows at the last column in use, and keeps the rows selected', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let c = 0; c < 3; c++) s.setInput(0, c, String(c)); });
    mode.view.select(R(0, 0, 4, 16383), { r: 0, c: 0 });
    expect(priv(mode).formatting.target()).toEqual(R(0, 0, 4, 2));
  });
});

describe('A single very large block pasted (18)', () => {
  it('is refused too, with nothing changed', async () => {
    const { host } = clipboard();
    let board: { text: string } = { text: '' };
    const { mode, wb, flashes } = rig(['Sheet1'], { writeCells: host.writeCells, readCells: async () => board });
    const s = wb.sheets[0];
    const spy = vi.spyOn(s, 'paste').mockImplementation(() => R(0, 0, 0, 0));
    // 2,100 lines of 1,000 fields: 2.1 million cells, pasted once (fields split at tabs, as Excel's Paste splits them)
    board = { text: Array.from({ length: 2100 }, () => '\t'.repeat(999) + 'x').join('\n') };
    mode.view.select(R(0, 0, 0, 0), { r: 0, c: 0 });
    await mode.paste(null);
    expect(spy).not.toHaveBeenCalled();
    expect(flashes.some((f) => /too many cells to paste/.test(f))).toBe(true);
  });
});

describe('Repeating a paste over a very large selection (18)', () => {
  it('refuses to fill more cells than a copy takes, and changes nothing', async () => {
    const { host } = clipboard();
    const { mode, wb, flashes } = rig(['Sheet1'], host);
    const s = wb.sheets[0];
    wb.edit('t', () => s.setInput(0, 0, 'x'));
    mode.view.select(R(0, 0, 0, 0), { r: 0, c: 0 });
    await mode.copy();
    const spy = vi.spyOn(s, 'paste').mockImplementation(() => R(0, 0, 0, 0));
    // 400,000 rows of 6 columns: 2.4 million cells
    mode.view.select(R(0, 2, 399999, 7), { r: 0, c: 2 });
    await mode.paste(null);
    expect(spy).not.toHaveBeenCalled();
    expect(flashes.some((f) => /too many cells to paste/.test(f))).toBe(true);
  });
});

describe('Data validation of what typing stores (outside review of #976)', () => {
  it('checks the percent or converted value the cell would hold, not the raw typing', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    // A1 shows a percentage: typing 95 stores 0.95 (Excel's automatic percent entry); B1 is in mL:
    // typing 500 µL stores 0.5 (1 mL = 1000 µL)
    wb.edit('Format', () => { s.patchStyle(R(0, 0, 0, 0), { numFmt: '0%' }); s.patchStyle(R(0, 1, 0, 1), { numFmt: '0.0" mL"' }); });
    const pct = newValidation([R(0, 0, 0, 0)], { kind: 'decimal', op: 'between', value1: '0', value2: '1' });
    const vol = newValidation([R(0, 1, 0, 1)], { kind: 'decimal', op: 'lessThanOrEqual', value1: '1' });
    wb.edit('rule', () => s.setValidations([pct, vol]));
    const view = priv(mode.view);
    expect(view.typedPasses(s, pct, 0, 0, '95')).toBe(true);
    expect(view.typedPasses(s, pct, 0, 0, '150')).toBe(false);
    expect(view.typedPasses(s, vol, 0, 1, '500 µL')).toBe(true);
    expect(view.typedPasses(s, vol, 0, 1, '5 mL')).toBe(false);
    expect(s.cell(0, 0)?.input).toBeUndefined();
  });
});

describe('Data validation of typing without a trial where none is needed (outside review of #1078)', () => {
  it('compares a plain number with a plain rule directly, and tries it in the cell only where it would be stored otherwise', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('Format', () => s.patchStyle(R(0, 1, 0, 1), { numFmt: '0%' }));
    const plain = newValidation([R(0, 0, 0, 0)], { kind: 'decimal', op: 'between', value1: '0', value2: '10' });
    const pct = newValidation([R(0, 1, 0, 1)], { kind: 'decimal', op: 'between', value1: '0', value2: '1' });
    wb.edit('rule', () => s.setValidations([plain, pct]));
    const view = priv(mode.view);
    let trials = 0;
    const real = wb.trial.bind(wb);
    (wb as unknown as { trial: typeof wb.trial }).trial = ((...a: Parameters<typeof wb.trial>) => { trials++; return real(...a); }) as typeof wb.trial;
    expect(view.typedPasses(s, plain, 0, 0, '5')).toBe(true);
    expect(view.typedPasses(s, plain, 0, 0, '50')).toBe(false);
    expect(trials).toBe(0);
    // (95 in a percent cell is 0.95: tried in the cell)
    expect(view.typedPasses(s, pct, 0, 1, '95')).toBe(true);
    expect(trials).toBe(1);
  });
});
