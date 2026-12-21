// @vitest-environment jsdom
//
// Spreadsheet commands through the spreadsheet screen: the side panel, several blocks selected
// with Ctrl+click, filling, sorting, inserting, pasting, filtering, copying and printing. Every
// file is built here; the chemistry is textbook.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Contents } from '../src/model';
import { rig, stubBrowser } from './review-batch12-harness';
import { chartFromRange } from '../src/sheet/chart';
import { newObjectId, type SheetObject } from '../src/sheet/sheet-objects';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { filterText, filterValue } from '../src/sheet/filter-value';
import { readXlsx, writeXlsx } from '../src/io/xlsx';

const asked = vi.hoisted(() => ({ next: [] as (Record<string, string> | null)[], name: null as unknown, names: 0, link: null as unknown }));
vi.mock('../src/ui/ask', async (orig) => ({ ...await orig<typeof import('../src/ui/ask')>(), ask: async () => asked.next.shift() ?? null }));
vi.mock('../src/ui/structure-from-name', async (orig) => ({ ...await orig<object>(), askStructureFromName: async () => { asked.names++; return asked.name; } }));
vi.mock('../src/ui/links-ui', async (orig) => ({ ...await orig<object>(), askLink: async () => asked.link }));

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); asked.next = []; asked.name = null; asked.names = 0; asked.link = null; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
const drawing = (tag = 'C'): Contents => ({
  atoms: [], bonds: [], arrows: [], shapes: [],
  captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text: tag }] }],
}) as unknown as Contents;
/** A drawing with an atom in it, for a part to search for. */
const part = (): Contents => ({ ...drawing(), atoms: [{ id: 1, x: 0, y: 0, element: 'O' }] }) as unknown as Contents;
const tick = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r)); };
const column = (s: Sheet, c: number, n: number) => Array.from({ length: n }, (_, r) => s.cell(r, c)?.input ?? '');
/** Inputs down a column, from row 1. */
const put = (s: Sheet, c: number, values: (string | number)[]) => values.forEach((v, r) => { if (v !== '') s.setInput(r, c, String(v)); });

describe('the side panel', () => {
  const object: SheetObject = { id: newObjectId(), kind: 'shape', shape: 'rect', at: { row: 5, col: 5, dx: 0, dy: 0 }, w: 80, h: 60 } as unknown as SheetObject;

  it('shows a shape again when it is picked after a chart', () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('t', () => { put(s, 0, [1, 2, 3]); put(s, 1, [2, 4, 6]); s.setCharts([chartFromRange(s, R(0, 0, 2, 1), 'scatter')]); s.setObjects([object]); });
    mode.view.pickObject(object.id); mode.renderPanel();
    expect(priv.panelTitle.textContent).toBe('Shape');
    mode.view.pickChart(s.charts[0].id); mode.renderPanel();
    expect(priv.panelTitle.textContent).toBe('Chart');
    mode.view.pickObject(object.id); mode.renderPanel();
    expect(priv.panelTitle.textContent).toBe('Shape');
  });

  it('shows a shape again after a dashboard was showing', () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('t', () => s.setObjects([object]));
    mode.view.pickObject(object.id); mode.renderPanel();
    mode.view.addDashboard(); mode.renderPanel();
    expect(priv.panelTitle.textContent).toBe('Dashboard');
    mode.view.goSheet(wb.sheets.indexOf(s));
    mode.view.pickObject(object.id); mode.renderPanel();
    expect(priv.panelTitle.textContent).toBe('Shape');
  });
});

describe('several blocks selected with Ctrl+click', () => {
  const two = [R(0, 0, 1, 1), R(0, 3, 1, 4)];

  it('Borders go on every block, in one step', () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    mode.view.selectAreas(two);
    priv.bordersMenu(0, 0);
    [...document.querySelectorAll<HTMLElement>('.popup-menu button')].find((b) => b.textContent === 'All Borders')!.click();
    for (const [r, c] of [[0, 0], [1, 1], [0, 3], [1, 4]]) expect(s.styleAt(r, c)?.borders?.top?.style, `${r},${c}`).toBe('thin');
    expect(s.styleAt(0, 2)?.borders).toBeUndefined();
    wb.undo();
    expect(s.cells.size).toBe(0);
  });

  it('Outside Borders go round each block', () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    mode.view.selectAreas(two);
    priv.bordersMenu(0, 0);
    [...document.querySelectorAll<HTMLElement>('.popup-menu button')].find((b) => b.textContent === 'Outside Borders')!.click();
    expect(s.styleAt(0, 1)?.borders).toEqual({ top: { style: 'thin' }, right: { style: 'thin' } });
    expect(s.styleAt(0, 3)?.borders).toEqual({ top: { style: 'thin' }, left: { style: 'thin' } });
  });

  it('Link and Remove Link change every block', async () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    asked.link = { link: 'https://example.com/' };
    mode.view.selectAreas(two);
    await priv.editLink();
    expect([s.cell(1, 1)?.link, s.cell(1, 4)?.link, s.cell(0, 2)?.link]).toEqual(['https://example.com/', 'https://example.com/', undefined]);
    mode.view.selectAreas(two);
    priv.removeLinks();
    expect([...s.cells.values()].filter((c) => c.link)).toHaveLength(0);
    wb.undo();
    expect([...s.cells.values()].filter((c) => c.link)).toHaveLength(8);
  });

  it('Reset to Calculated resets every block', () => {
    const { mode, wb, priv, flashes } = rig();
    const s = wb.sheet;
    wb.edit('t', () => {
      put(s, 0, [1, 2, 3, 4]);
      s.setColDef(1, { formula: '=A1*2', firstRow: 0 });
      s.setInput(0, 1, '99'); s.setInput(3, 1, '98');
    });
    mode.view.selectAreas([R(3, 1, 3, 1), R(0, 1, 0, 1)]);
    priv.resetCalculated();
    expect([s.value(0, 1), s.value(3, 1)]).toEqual([2, 8]);
    expect(flashes.at(-1)).toMatch(/Reset 2 cells/);
  });

  it('Copy as SMILES copies every block, each structure once', async () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('t', () => { s.setStructure(0, 0, drawing('C')); s.setStructure(1, 0, drawing('CC')); s.setStructure(1, 3, drawing('CCC')); });
    vi.spyOn(priv.chem, 'structure').mockImplementation((st: unknown) => ({ smiles: (st as { contents: { captions: { runs: { text: string }[] }[] } }).contents.captions[0].runs[0].text }));
    mode.view.selectAreas([R(1, 3, 1, 3), R(0, 0, 1, 0), R(0, 0, 0, 1)]);
    // (no source needed: the text each made-up drawing below was given, not a chemistry answer)
    expect(await mode.copySmiles()).toBe('C\nCC\nCCC');
  });

  it('Hide Rows hides every block of rows, and Row Height sizes them', async () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('t', () => put(s, 0, [1, 2, 3, 4, 5, 6]));
    const rows = [R(4, 0, 4, MAX_COLS - 1), R(1, 0, 1, MAX_COLS - 1)];
    mode.view.selectAreas(rows);
    asked.next.push({ px: '50' });
    await priv.askSize('row');
    expect([s.rowHeights.get(1), s.rowHeights.get(2), s.rowHeights.get(4)]).toEqual([50, undefined, 50]);
    mode.view.selectAreas(rows);
    priv.hide('row', true);
    expect([...s.hiddenRows.keys()].sort()).toEqual([1, 4]);
    wb.undo();
    expect(s.hiddenRows.size).toBe(0);
  });
});

describe('Convert Column to Values', () => {
  it('keeps the number format and the formula look of the column, in the file too', async () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    // rows 1 to 3 under a header; row 2 typed over, row 3 with formatting of its own
    wb.edit('t', () => {
      put(s, 0, ['x', 46.0684, 2, 3]);
      s.setInput(0, 1, 'MW');
      s.setColDef(1, { formula: '=A2/1', firstRow: 1, style: { numFmt: '0.00', chem: true } });
      s.setInput(2, 1, '7');
      s.patchStyle(R(3, 1, 3, 1), { bold: true });
      s.setStructure(1, 3, drawing());
    });
    expect(s.shownText(1, 1)).toBe('46.07');
    mode.view.selectCell(1, 1);
    await priv.freezeColumn(1);
    expect(s.colDefs.size).toBe(0);
    expect(s.cell(1, 1)?.input).toBe('46.0684');
    expect([1, 2, 3].map((r) => s.shownText(r, 1))).toEqual(['46.07', '7.00', '3.00']);
    expect(s.styleAt(3, 1)).toMatchObject({ bold: true, numFmt: '0.00', chem: true });
    expect(s.styleAt(0, 1)?.numFmt).toBeUndefined();
    const { book } = await readXlsx(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null }));
    expect(book.sheets[0].shownText(1, 1)).toBe('46.07');
    wb.undo();
    expect(s.cell(1, 1)).toBeUndefined();
    expect(s.shownText(1, 1)).toBe('46.07');
  });
});

describe('filling a filtered table', () => {
  /** Rows 2 to 8 (0-based 1 to 7), those with "b" in column A hidden: rows 3 to 5 (2, 3, 4). */
  const filtered = () => {
    const x = rig();
    const s = x.wb.sheet;
    x.wb.edit('t', () => {
      put(s, 0, ['Key', 'a', 'b', 'b', 'b', 'a', 'a', 'a']);
      put(s, 2, ['Value', 10, 20, 30, 40, 50, 60, 70]);
    });
    x.wb.edit('f', () => s.setFilter({ range: R(0, 0, 7, 2), conditions: { 0: { kind: 'values', allowed: ['a'] } } }));
    expect([...s.hiddenRows.keys()]).toEqual([2, 3, 4]);
    return { ...x, s };
  };

  it('Fill Down leaves the hidden rows as they were', () => {
    const { mode, wb, priv, s } = filtered();
    mode.view.select(R(1, 2, 7, 2), { r: 1, c: 2 });
    priv.fillDown();
    expect(column(s, 2, 8)).toEqual(['Value', '10', '20', '30', '40', '10', '10', '10']);
    wb.undo();
    expect(column(s, 2, 8)).toEqual(['Value', '10', '20', '30', '40', '50', '60', '70']);
  });

  it('Fill Down in one cell copies the cell showing above it, not a hidden one', () => {
    const { mode, priv, s } = filtered();
    mode.view.select(R(5, 2, 5, 2), { r: 5, c: 2 });
    priv.fillDown();
    expect(column(s, 2, 8)).toEqual(['Value', '10', '20', '30', '40', '10', '60', '70']);
  });

  it('Fill Right leaves the hidden rows as they were', () => {
    const { mode, priv, s } = filtered();
    mode.view.select(R(1, 2, 7, 3), { r: 1, c: 2 });
    priv.fillRight();
    expect(column(s, 3, 8)).toEqual(['', '10', '', '', '', '50', '60', '70']);
  });

  it('the fill handle skips them too: a series counts on over the rows showing, and formulas read their own rows', () => {
    const { mode, wb, s } = filtered();
    wb.edit('t', () => { s.setInput(1, 3, 'S1'); s.setInput(1, 4, '=C2*2'); });
    // (double-clicking the handle fills as dragging it does)
    mode.view.select(R(1, 3, 1, 4), { r: 1, c: 3 });
    mode.view.fillToEnd();
    expect(column(s, 3, 8)).toEqual(['', 'S1', '', '', '', 'S2', 'S3', 'S4']);
    expect(column(s, 4, 8)).toEqual(['', '=C2*2', '', '', '', '=C6*2', '=C7*2', '=C8*2']);
  });

  it('fills rows hidden by hand, and fills up over the rows showing', () => {
    const { wb, s } = filtered();
    wb.edit('t', () => s.fill(R(6, 2, 7, 2), R(1, 2, 7, 2), true));
    // 60, 70 counting back: 50 in row 6 and, past the hidden rows, 40 in row 2
    expect(column(s, 2, 8)).toEqual(['Value', '40', '20', '30', '40', '50', '60', '70']);
    const o = new Workbook(['Sheet1']);
    o.edit('t', () => { o.sheet.setInput(0, 0, '1'); o.sheet.setRowHidden(1, true); o.sheet.fill(R(0, 0, 0, 0), R(0, 0, 2, 0)); });
    expect(column(o.sheet, 0, 3)).toEqual(['1', '1', '1']);
  });
});

describe('Sort by structures while their weights are worked out', () => {
  const start = () => {
    const x = rig();
    const s = x.wb.sheet;
    x.wb.edit('t', () => {
      put(s, 1, ['Name', 'C', 'A', 'B']);
      s.setInput(0, 0, 'Structure');
      for (const r of [1, 2, 3]) s.setStructure(r, 0, drawing('C'.repeat(4 - r)));
    });
    // (methane, ethane and propane by their number of carbons)
    vi.spyOn(x.priv.chem, 'structure').mockImplementation((st: unknown) => ({ smiles: 'C', formula: '', mw: (st as { contents: { captions: { runs: { text: string }[] }[] } }).contents.captions[0].runs[0].text.length }));
    let go = () => {};
    vi.spyOn(x.priv.chem, 'settled').mockImplementation(() => new Promise<void>((r) => { go = r; }));
    vi.spyOn(x.priv.chem, 'failure').mockReturnValue(null);
    x.mode.view.selectCell(1, 0);
    return { ...x, s, go: () => go() };
  };

  it('does not sort the rows found before when a row was inserted meanwhile', async () => {
    const { wb, priv, s, go, flashes } = start();
    const done = priv.sort(false);
    wb.edit('Insert Sheet Rows', () => s.insertRows(0, 1));
    go();
    await done;
    expect(column(s, 1, 5)).toEqual(['', 'Name', 'C', 'A', 'B']);
    expect(flashes.at(-1)).toMatch(/not sorted/);
  });

  it('sorts when nothing changed', async () => {
    const { priv, s, go } = start();
    const done = priv.sort(false);
    go();
    await done;
    expect(column(s, 1, 4)).toEqual(['Name', 'B', 'A', 'C']);
  });
});

describe('Insert Property Columns beside SMILES without a header', () => {
  const formulas = (values: string[], first = 0) => {
    const { wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('t', () => values.forEach((v, i) => s.setInput(first + i, 0, v)));
    priv.insertPropertyColumns(s, 0, [{ name: 'MW' }], R(first, 0, first + values.length - 1, 0));
    return { s, def: s.colDefs.get(1) };
  };

  it('starts at the first compound and writes no heading over it', () => {
    const { s, def } = formulas(['CCO', 'CC(=O)O', 'c1ccccc1']);
    expect(def).toMatchObject({ firstRow: 0, formula: '=MW(A1)' });
    expect(s.cell(0, 1)?.input).toBeUndefined();
    expect(formulas(['CC(=O)O', 'CCO']).def?.firstRow).toBe(0);
  });

  it('still takes a heading for a heading', () => {
    for (const head of ['SMILES', 'Structure', 'Compound']) {
      const { s, def } = formulas([head, 'CCO', 'CC(=O)O']);
      expect(def, head).toMatchObject({ firstRow: 1, formula: '=MW(A2)' });
      expect(s.cell(0, 1)?.input, head).toBeTruthy();
    }
  });
});

describe('Insert Sheet Rows and Insert Sheet Columns', () => {
  it('insert as many as are selected', () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, 'top'); s.setInput(1, 0, 'below'); s.setInput(0, 5, 'right'); });
    mode.view.select(R(1, 0, 3000, MAX_COLS - 1), { r: 1, c: 0 });
    priv.insertCells();
    expect(s.cell(3001, 0)?.input).toBe('below');
    wb.undo();
    expect(s.cell(1, 0)?.input).toBe('below');
    mode.view.select(R(0, 1, MAX_ROWS - 1, 300), { r: 0, c: 1 });
    priv.insertCells();
    expect(s.cell(0, 305)?.input).toBe('right');
  });

  it('refuse, rather than lose cells, when so many do not fit', () => {
    const { mode, wb, priv, flashes } = rig();
    const s = wb.sheet;
    wb.edit('t', () => s.setInput(0, 0, 'top'));
    mode.view.select(R(0, 0, MAX_ROWS - 1, MAX_COLS - 1), { r: 0, c: 0 });
    priv.insertCells('row');
    expect(s.cell(0, 0)?.input).toBe('top');
    expect(flashes.at(-1)).toMatch(/cannot shift nonblank cells/);
  });
});

describe('cut cells pasted on a larger selection', () => {
  const clipRig = () => {
    const clip: { own?: string; text?: string } = {};
    return rig(['Sheet1'], { writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; }, readCells: async () => ({ own: clip.own, text: clip.text }) });
  };

  it('move once, and only the moved block is selected', async () => {
    const { mode, wb } = clipRig();
    const s = wb.sheet;
    wb.edit('t', () => put(s, 0, [1, 2]));
    mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await mode.copy(true);
    mode.view.select(R(0, 1, 5, 1), { r: 0, c: 1 });
    await mode.paste(null);
    expect(column(s, 1, 6)).toEqual(['1', '2', '', '', '', '']);
    expect(mode.view.sel.range).toEqual(R(0, 1, 1, 1));
  });

  it('from another workbook are not repeated', async () => {
    const { mode, wb } = clipRig();
    const s = wb.sheet;
    wb.edit('t', () => put(s, 0, [1, 2]));
    mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await mode.copy(true);
    const from = new Workbook(['Other']);
    from.edit('t', () => put(from.sheet, 0, [1, 2]));
    (mode as unknown as { clip: { sheet: unknown } }).clip.sheet = from.sheet;
    mode.view.select(R(0, 1, 5, 1), { r: 0, c: 1 });
    await mode.paste(null);
    expect(column(s, 1, 6)).toEqual(['1', '2', '', '', '', '']);
    expect(column(from.sheet, 0, 2)).toEqual(['', '']);
  });

  it('while copied cells still fill it', async () => {
    const { mode, wb } = clipRig();
    const s = wb.sheet;
    wb.edit('t', () => put(s, 0, [1, 2]));
    mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await mode.copy();
    mode.view.select(R(0, 1, 5, 1), { r: 0, c: 1 });
    await mode.paste(null);
    expect(column(s, 1, 6)).toEqual(['1', '2', '1', '2', '1', '2']);
  });
});

describe('the value typed into a filter', () => {
  /** The rows (from 0) showing after "Rows with values <op> <typed>" on a column. */
  const shown = async (values: string[], op: string, typed: string) => {
    const { wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('t', () => { put(s, 0, ['Head', ...values]); s.setFilter({ range: R(0, 0, values.length, 0), conditions: {} }); });
    const open = () => { priv.filterMenu(0, { x: 0, y: 0 }); return [...document.querySelectorAll('.filter-menu .fm-test')].at(-1)!; };
    const box = open();
    box.querySelector('select')!.value = op;
    box.querySelector('input')!.value = typed;
    box.querySelector('button')!.click();
    await tick();
    const again = open().querySelector('input')!.value;
    return { rows: values.map((_, i) => i + 1).filter((r) => !s.hiddenRows.has(r)), again };
  };

  it('is a number with thousands commas, a percentage or a date, as typed in a cell', async () => {
    expect((await shown(['500', '999', '1000', '2500'], '<', '1,000')).rows).toEqual([1, 2]);
    const pct = await shown(['20%', '50%', '80%'], '>', '50%');
    expect(pct.rows).toEqual([3]);
    expect(pct.again).toBe('50%');
    const date = await shown(['2026-01-05', '2026-03-01', '2026-06-30'], '>=', '2026-03-01');
    expect(date.rows).toEqual([2, 3]);
    expect(date.again).toBe('2026-03-01');
  });

  it('stays text in a column of text, and otherwise', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('t', () => { s.patchStyle(R(0, 0, 3, 0), { numFmt: '@' }); put(s, 0, ['Code', '1-2', '1-3']); put(s, 1, ['MW', 100, 'n/a']); });
    const rows = { r1: 1, r2: 2 };
    expect(filterValue(s, rows, 0, '1-2')).toBe('1-2');
    expect(filterValue(s, rows, 0, '5')).toBe(5);
    expect(filterValue(s, rows, 1, '1,000')).toBe(1000);
    expect(filterValue(s, rows, 1, 'n/a')).toBe('n/a');
    expect(filterText(s, rows, 1, 1000)).toBe('1000');
    expect(filterText(s, rows, 1, 'n/a')).toBe('n/a');
  });
});

describe('a merged block with a hidden row or column', () => {
  /** A2:A4 merged over a table A1:C6, one row hidden. */
  const merged = (hidden: number) => {
    const x = rig();
    const s = x.wb.sheet;
    x.wb.edit('t', () => {
      for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) s.setInput(r, c, `${'ABC'[c]}${r + 1}`);
      s.merge(R(1, 0, 3, 0));
      s.setRowHidden(hidden, true);
    });
    return { ...x, s };
  };
  /** The cells of an HTML table as laid out: each place's text, a spanned cell's in every place it covers. */
  const laidOut = (html: string): string[][] => {
    const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table')!;
    const grid: string[][] = [...table.rows].map(() => []);
    [...table.rows].forEach((tr, r) => {
      let c = 0;
      for (const td of tr.cells) {
        while (grid[r][c] !== undefined) c++;
        for (let i = 0; i < td.rowSpan; i++) for (let j = 0; j < td.colSpan; j++) (grid[r + i] ??= [])[c + j] = td.textContent!;
        c += td.colSpan;
      }
    });
    return grid;
  };

  it('copies to other programs with every cell in its own column', () => {
    const inside = merged(2);
    expect(laidOut(inside.priv.htmlTable(inside.s, R(0, 0, 5, 2)))).toEqual([['A1', 'B1', 'C1'], ['A2', 'B2', 'C2'], ['A2', 'B4', 'C4'], ['A5', 'B5', 'C5'], ['A6', 'B6', 'C6']]);
    const first = merged(1);
    expect(laidOut(first.priv.htmlTable(first.s, R(0, 0, 5, 2)))).toEqual([['A1', 'B1', 'C1'], ['A2', 'B3', 'C3'], ['A2', 'B4', 'C4'], ['A5', 'B5', 'C5'], ['A6', 'B6', 'C6']]);
    first.wb.edit('t', () => { first.s.setInput(0, 4, 'E1'); first.s.merge(R(0, 4, 0, 6)); first.s.setColHidden(4, true); });
    expect(first.priv.htmlTable(first.s, R(0, 4, 0, 6))).toMatch(/^<table[^>]*><tr><td colspan="2"[^>]*>E1<\/td><\/tr><\/table>$/);
  });

  it('prints its text when its first row is hidden', () => {
    const { mode } = merged(1);
    const html = JSON.stringify(mode.printedSheet({ selection: false, ignoreArea: false, file: 'x' }));
    expect(html).toContain('>B3<');
    expect(html.split('>A2<')).toHaveLength(2);
  });
});

describe('Filter by Structure', () => {
  const open = (give: Contents | null) => {
    let asks = 0;
    const x = rig(['Sheet1'], { editStructure: (_c: unknown, _t: unknown, done: (c: Contents | null) => void) => { asks++; done(give); } } as never);
    const s = x.wb.sheet;
    x.wb.edit('t', () => {
      put(s, 1, ['Name', 'methanol', 'methane']);
      s.setInput(0, 0, 'Structure');
      s.setStructure(1, 0, drawing('CO')); s.setStructure(2, 0, drawing('C'));
    });
    vi.spyOn(x.priv.chem, 'substructure').mockImplementation((st: unknown) => (st as { contents: { captions: { runs: { text: string }[] }[] } }).contents.captions[0].runs[0].text.includes('O'));
    return { ...x, s, asks: () => asks };
  };

  it('turns no filter on in a column without structures, or when canceled', async () => {
    const { mode, wb, priv, s, asks } = open(null);
    const mark = wb.historyMark;
    mode.view.selectCell(1, 1);
    priv.filterByStructure(1);
    expect(asks()).toBe(0);
    mode.view.selectCell(1, 0);
    priv.filterByStructure(0);
    await tick();
    expect(asks()).toBe(1);
    expect(s.filter).toBeNull();
    expect(wb.historyMark).toEqual(mark);
  });

  it('is one step: one Undo takes the filter and its condition away', async () => {
    const { mode, wb, priv, s } = open(part());
    mode.view.selectCell(1, 0);
    priv.filterByStructure(0);
    await tick();
    expect(s.filter?.range).toEqual(R(0, 0, 2, 1));
    expect([...s.hiddenRows.keys()]).toEqual([2]);
    wb.undo();
    expect(s.filter).toBeNull();
    expect(s.hiddenRows.size).toBe(0);
  });
});

describe('Structure from Name in one cell', () => {
  it('refuses a number, a formula and a calculated or spilled cell, as Draw Structure does', async () => {
    const { mode, wb, priv, s, flashes } = (() => { const x = rig(); return { ...x, s: x.wb.sheet }; })();
    asked.name = { contents: drawing('CCO'), notes: [] };
    wb.edit('t', () => {
      s.setInput(0, 0, '250'); s.setInput(1, 0, '=A1*2');
      s.setColDef(2, { formula: '=A1', firstRow: 0 });
      s.setInput(0, 4, '=SEQUENCE(3)');
    });
    for (const [r, c] of [[0, 0], [1, 0], [0, 2], [1, 4]]) {
      mode.view.selectCell(r, c);
      flashes.length = 0;
      await priv.structureFromName();
      expect(s.cell(r, c)?.structure, `${r},${c}`).toBeUndefined();
      expect(flashes.at(-1), `${r},${c}`).toMatch(/holds/);
    }
    expect(asked.names).toBe(0);
  });

  it('draws in an empty cell, and in a merged block\'s first one', async () => {
    const { mode, wb, priv } = rig();
    const s = wb.sheet;
    asked.name = { contents: drawing('CCO'), notes: [] };
    wb.edit('t', () => s.merge(R(2, 2, 3, 3)));
    mode.view.select(R(2, 2, 3, 3), { r: 3, c: 3 });
    await priv.structureFromName();
    expect(s.cell(2, 2)?.structure).toBeTruthy();
    expect(s.cell(3, 3)?.structure).toBeUndefined();
  });
});
