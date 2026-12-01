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

  it('14: says so, and copies nothing, when the areas do not line up', async () => {
    const { clip, host } = clipboard();
    const { mode, wb, flashes } = rig(['Sheet1'], host);
    wb.edit('t', () => { wb.sheets[0].setInput(0, 0, 'a'); wb.sheets[0].setInput(3, 2, 'b'); });
    mode.view.selectAreas([R(0, 0, 0, 0), R(3, 2, 3, 2)]);
    await mode.copy();
    expect(clip.text).toBeUndefined();
    expect(flashes.some((f) => /several areas/.test(f))).toBe(true);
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

describe('Picking a list item that is an identifier (10)', () => {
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

describe('Conditional formatting on selected empty rows (17)', () => {
  it('applies to every cell selected, not only the ones in use', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let r = 0; r < 3; r++) s.setInput(r, 0, String(r)); });
    mode.view.select(R(0, 0, 9, 1), { r: 0, c: 0 });
    expect(priv(mode).formatting.target()).toEqual(R(0, 0, 9, 1));
  });
  it('still stops a whole column at the cells in use', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let r = 0; r < 3; r++) s.setInput(r, 0, String(r)); });
    mode.view.select(R(0, 0, 1048575, 0), { r: 0, c: 0 });
    expect(priv(mode).formatting.target()).toEqual(R(0, 0, 2, 0));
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
