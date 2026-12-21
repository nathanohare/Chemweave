// @vitest-environment jsdom
//
// Spreadsheet engine and screens, low-severity fixes (batch 887): tool windows after a tab switch, results kept
// off dashboards and tables, Function Arguments for LAMBDA, structures from typing, queries' row counts, menu
// names, dashboard tile sizes, PivotTable value names, Advanced Filter headings, Data Table input cells,
// Stoichiometry Table names, Escape on pop-ups, Header and Footer, dates of years 0 to 99, and Find with m².
// Workbooks are built here; placeholder names and textbook compounds only.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const asked = vi.hoisted(() => ({ next: null as (Record<string, string> | null)[] | null, seen: [] as { title: string; fields: { name: string; value: string }[] }[] }));
vi.mock('../src/ui/ask', async (orig) => {
  const m = await orig<typeof import('../src/ui/ask')>();
  return {
    ...m,
    ask: async (...a: Parameters<typeof m.ask>) => {
      if (!asked.next) return m.ask(...a);
      asked.seen.push({ title: a[0], fields: a[1] });
      return asked.next.shift() ?? null;
    },
  };
});

import type { Contents } from '../src/model';
import type { Tab } from '../src/workspace';
import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { newDashboard, type Dashboard, type GalleryTile, type TextTile } from '../src/sheet/dashboard';
import { findCells, findMatcher, unmatchedCriterion } from '../src/sheet/data-tools';
import { placeProblem, writePivot } from '../src/sheet/pivot-sheet';
import { newPivotId, valueNames, type PivotTable } from '../src/sheet/pivot';
import { loadProblem } from '../src/sheet/query-sheet';
import { readDate } from '../src/sheet/validation';
import { functionHelp } from '../src/sheet/fn-help';
import { argSlots, slotsText } from '../src/ui/sheet-formulas-ui';
import { ToolWindow } from '../src/ui/tool-window';
import { closeOutside } from '../src/ui/popup-menu';
import { stoichiometryBook } from '../src/chem/stoichiometry';
import { dateValue } from '../src/document/sort';
import { rig, stubBrowser, settleFrames, type Rig } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });

const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });
const byText = (root: ParentNode, t: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === t) as HTMLButtonElement;
const submit = async (d: HTMLElement) => { d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await wait(); };
const drawing = (tag: string): Contents => ({
  atoms: [], bonds: [], arrows: [], shapes: [], captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text: tag }] }],
}) as unknown as Contents;
const fill = (wb: Workbook, rows: string[][], sheet = 0, r0 = 0, c0 = 0) => wb.edit('fill', () => rows.forEach((row, r) => row.forEach((v, c) => wb.sheets[sheet].setInput(r0 + r, c0 + c, v))));
/** Another tab comes to the front: a drawing or document (null), or another workbook. */
const showTab = (g: Rig, wb: Workbook | null) => { g.mode.show(wb ? ({ book: wb } as unknown as Tab) : null); settleFrames(); };

beforeEach(() => {
  stubBrowser();
  asked.next = null;
  asked.seen = [];
  HTMLDialogElement.prototype.show = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
afterEach(() => { ToolWindow.open?.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('tool windows after another tab is shown', () => {
  it('Solver keeps its window and says why, instead of failing', () => {
    const g = rig();
    fill(g.wb, [['1', '=A1*2']]);
    g.priv.analysis.solverWindow();
    const w = ToolWindow.open!;
    showTab(g, null);
    const boxes = [...w.d.querySelectorAll<HTMLInputElement>('input.ref-box')];
    boxes[0].value = '$B$1';
    boxes[2].value = '$A$1';
    const steps = g.wb.undoLabel;
    const errors: unknown[] = [];
    const caught = (e: ErrorEvent) => { errors.push(e.error); e.preventDefault(); };
    addEventListener('error', caught);
    byText(w.d, 'Close (Keep Model)').click();
    byText(w.d, 'Add').click();
    removeEventListener('error', caught);
    expect(errors).toEqual([]);
    expect(ToolWindow.open).toBe(w);
    expect(w.d.querySelector('.tool-error')!.textContent).toContain('opened for another workbook');
    expect(g.wb.undoLabel).toBe(steps);
  });

  it('Custom Views neither shows nor deletes a view of a workbook that is not in front', () => {
    const g = rig();
    g.wb.edit('view', () => g.wb.setCustomViews([{ name: 'Print', guid: '{1}', activeSheet: 'Sheet1', printSettings: false, hiddenAndFilters: false, sheets: [] } as never]));
    vi.stubGlobal('confirm', () => true);
    g.priv.views.customViews();
    const other = new Workbook(['Other']);
    showTab(g, other);
    byText(ToolWindow.open!.d, 'Delete').click();
    byText(ToolWindow.open!.d, 'Show').click();
    expect(g.wb.customViews).toHaveLength(1);
    expect(other.canUndo()).toBe(false);
    expect(ToolWindow.open!.d.querySelector('.tool-error')!.textContent).toContain('opened for another workbook');
    showTab(g, g.wb);
    byText(ToolWindow.open!.d, 'Delete').click();
    expect(g.wb.customViews).toHaveLength(0);
  });

  it('a Find All result goes nowhere while another tab shows', () => {
    const g = rig();
    fill(g.wb, [['THF'], ['DMF']]);
    g.priv.data.findReplace(false);
    const d = document.querySelector<HTMLDialogElement>('dialog.sd-find, dialog[data-mode]')!;
    d.querySelector<HTMLInputElement>('input')!.value = 'DMF';
    byText(d, 'Find All').click();
    const row = d.querySelector<HTMLTableRowElement>('.sd-find-table tr[tabindex]')!;
    showTab(g, null);
    const errors: unknown[] = [];
    const caught = (e: ErrorEvent) => { errors.push(e.error); e.preventDefault(); };
    addEventListener('error', caught);
    row.click();
    removeEventListener('error', caught);
    expect(errors).toEqual([]);
    expect(d.querySelector('.sd-find-status')!.textContent).toContain('opened for another workbook');
  });

  it('Outline Settings change the sheet the window was opened on', async () => {
    const g = rig(['One', 'Two']);
    g.priv.outline.settings();
    const w = ToolWindow.open!;
    w.d.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked = false;
    g.mode.view.goSheet(1);
    await submit(w.d);
    expect(g.wb.sheets[0].outline?.summaryAbove).toBe(true);
    expect(g.wb.sheets[1].outline?.summaryAbove).toBeUndefined();
    g.wb.undo();
    expect(g.wb.sheets[0].outline?.summaryAbove).toBeUndefined();
  });
});

const pivot = (over: Partial<PivotTable> = {}): PivotTable => ({
  id: newPivotId(), name: 'PivotTable1', source: '=Data!$A$1:$B$4', at: { row: 0, col: 4 }, rows: ['Solvent'], cols: [], values: [{ field: 'Yield', fn: 'sum' }],
  filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true, ...over,
});
const RUNS = [['Solvent', 'Yield'], ['THF', '80'], ['DMF', '70'], ['THF', '60']];

describe('results are kept off dashboards, tables and merged cells', () => {
  const book = () => {
    const wb = new Workbook(['Data', 'Board']);
    fill(wb, RUNS);
    wb.edit('more', () => {
      wb.sheets[1].setDashboard(newDashboard());
      wb.sheets[0].setTables([{ ...newTable(R(10, 4, 12, 5), []), name: 'Kept' }]);
      wb.sheets[0].merge(R(20, 4, 21, 5));
    });
    return wb;
  };

  it('a PivotTable is refused there, and its own last report is no obstacle', () => {
    const wb = book(), [s, board] = wb.sheets, pt = pivot();
    expect(placeProblem(board, pt, R(0, 0, 3, 1))).toContain('dashboard');
    expect(placeProblem(s, pt, R(9, 4, 11, 5))).toContain('a table (Kept)');
    expect(placeProblem(s, pt, R(19, 4, 22, 5))).toContain('merged cells');
    expect(placeProblem(s, pt, R(0, 4, 3, 5))).toBeNull();
    let kept: PivotTable | string = '';
    wb.edit('pivot', () => { kept = writePivot(s, pt); });
    wb.edit('merge', () => s.merge(R(0, 4, 0, 5)));
    expect(placeProblem(s, kept as unknown as PivotTable, R(0, 4, 3, 5))).toBeNull();
    // a query's results as before
    expect(loadProblem(board, R(0, 0, 3, 1), null)).toBe('Results can\'t go on a dashboard sheet.');
    expect(loadProblem(s, R(9, 4, 11, 5), null)).toContain('overlap table Kept. Move the table');
  });

  it('Data Analysis output is refused there', async () => {
    const g = rig(['Data', 'Board']);
    fill(g.wb, [['1'], ['2'], ['3']]);
    g.wb.edit('more', () => {
      g.wb.sheets[1].setDashboard(newDashboard());
      g.wb.sheets[0].setTables([{ ...newTable(R(10, 4, 12, 5), []), name: 'Kept' }]);
    });
    const write = (sheet: number, row: number, col: number) => g.priv.analysis.write({ cells: [['Mean', 2]], styles: [] }, { sheet: g.wb.sheets[sheet], at: { row, col } }, 'Descriptive Statistics');
    const before = g.wb.undoLabel;
    expect(await write(1, 0, 0)).toContain('dashboard sheet');
    expect(await write(0, 11, 4)).toContain('a table (Kept)');
    expect(g.wb.undoLabel).toBe(before);
    expect(await write(0, 0, 4)).toBeNull();
    expect(g.wb.sheets[0].value(0, 5)).toBe(2);
  });
});

describe('Function Arguments', () => {
  it('writes a LAMBDA with no parameters when their boxes are left empty', () => {
    const h = functionHelp().get('LAMBDA')!;
    const slots = argSlots(h.args, []);
    slots[slots.length - 1].value = '2*3';
    expect(slotsText('LAMBDA', slots)).toBe('LAMBDA(2*3)');
    const wb = new Workbook(['Sheet1']);
    fill(wb, [[`=${slotsText('LAMBDA', slots)}()`]]);
    expect(wb.sheet.value(0, 0)).toBe(6);
    // with parameters, as before
    expect(slotsText('LAMBDA', argSlots(h.args, ['x', 'x*2']))).toBe('LAMBDA(x, x*2)');
  });
});

describe('a structure typed as a name', () => {
  const typing = () => {
    let answer: (v: unknown) => void = () => {};
    const g = rig(['One', 'Two'], { toStructure: (() => new Promise((r) => { answer = r; })) as never });
    fill(g.wb, [['Structure'], ['benzene']]);
    const done = g.priv.typedStructure(1, 0, 'benzene') as Promise<void>;
    return { g, finish: async () => { answer({ contents: drawing('benzene'), notes: [] }); await done; } };
  };

  it('goes on the sheet it was typed in, and Undo goes back there', async () => {
    const { g, finish } = typing();
    g.mode.view.goSheet(1);
    await finish();
    expect(g.wb.sheets[0].cell(1, 0)?.structure).toBeTruthy();
    const p = g.wb.undo()!;
    expect(p.sheet).toBe(g.wb.sheets[0]);
    expect(p.sel).toEqual(R(1, 0, 1, 0));
  });

  it('is dropped, with no step to undo, when that sheet was deleted meanwhile', async () => {
    const { g, finish } = typing();
    g.mode.view.goSheet(1);
    g.wb.edit('Delete Sheet', () => g.wb.setSheets([g.wb.sheets[1]]));
    await finish();
    expect(g.wb.undoLabel).toBe('Delete Sheet');
  });
});

describe('Queries & Connections', () => {
  it('counts a table\'s rows without its total row, says 1 row, and names its button Go To', () => {
    const g = rig();
    fill(g.wb, [['Solvent'], ['THF'], ['Total']]);
    g.wb.edit('query', () => {
      const t = { ...newTable(R(0, 0, 2, 0), []), name: 'Q1', totals: true as const };
      g.wb.sheet.setTables([t as never]);
      g.wb.setQueries([{ id: 1, name: 'Q1', source: { kind: 'text', file: 'solvents.csv', delimiter: 'auto' }, steps: [], table: 'Q1' } as never]);
    });
    g.priv.queries.queriesPane();
    const d = ToolWindow.open!.d;
    expect(d.textContent).toContain('(1 row)');
    expect(byText(d, 'Go To')).toBeTruthy();
  });
});

describe('the filter menu', () => {
  const open = () => {
    const g = rig();
    fill(g.wb, RUNS);
    g.wb.edit('filter', () => { g.wb.sheet.setFilter(R(0, 0, 3, 1)); g.wb.sheet.setCondition(1, { kind: 'compare', op: '>', value: 65 }); });
    g.priv.filterMenu(1, { x: 10, y: 10 });
    return g;
  };

  it('names its commands in Title Case', () => {
    open();
    expect(byText(document.querySelector('.filter-menu')!, 'Clear Filter from Column B')).toBeTruthy();
  });
});

describe('dashboard tile sizes', () => {
  it('are kept where a card or text can be seen', async () => {
    const { DashboardUi } = await import('../src/ui/dashboard-ui');
    const wb = new Workbook(['Data', 'Dash']);
    fill(wb, [['Structure'], ['a']]);
    const base = { x: 0, y: 0, w: 3, h: 3 };
    const tiles = [
      { ...base, id: 1, kind: 'gallery', source: { ref: '=Data!$A$1:$A$2' }, structure: 'Structure', size: 120 } as unknown as GalleryTile,
      { ...base, id: 2, kind: 'text', text: 'Notes', size: 16 } as TextTile,
    ];
    let dash: Dashboard = { ...newDashboard(), tiles };
    wb.sheets[1].dashboard = dash;
    let picked: unknown = tiles[0];
    const view = { sheet: wb.sheets[1], wb, place: () => undefined, focus: () => undefined, dash: {
      get pickedTile() { return picked; },
      update: (id: number, patch: object) => { dash = { ...dash, tiles: dash.tiles.map((t) => (t.id === id ? { ...t, ...patch } : t)) as never }; },
    } };
    const ui = new DashboardUi({ view, charts: { panel: () => [], menuItems: () => [], target: null }, flash: () => undefined } as never);
    const type = (label: string, last: boolean, v: string) => {
      const rows = ui.panel().filter((el) => el.firstElementChild?.textContent === label);
      const box = rows[last ? rows.length - 1 : 0].querySelector<HTMLInputElement>('input[type=number]')!;
      box.value = v;
      box.dispatchEvent(new Event('change'));
    };
    const card = (v: string) => { type('Card width', false, v); return (dash.tiles[0] as GalleryTile).size; };
    const text = (v: string) => { type('Size', true, v); return (dash.tiles[1] as TextTile).size; };
    expect([card('0'), card('-20'), card('200'), card('1000000'), card('')]).toEqual([40, 40, 200, 800, undefined]);
    picked = tiles[1];
    expect([text('0'), text('-5'), text('24'), text('')]).toEqual([4, 4, 24, undefined]);
  });
});

describe('PivotTable value names', () => {
  const two = async () => {
    const g = rig(['Data']);
    fill(g.wb, RUNS);
    let kept: PivotTable | string = '';
    g.wb.edit('pivot', () => { kept = writePivot(g.wb.sheet, pivot({ values: [{ field: 'Yield', fn: 'sum' }, { field: 'Yield', fn: 'sum' }] })); });
    g.priv.pivots.fieldsWindow(g.wb.sheet, (kept as unknown as PivotTable).id);
    const names = () => valueNames(g.wb.sheet.pivots[0].values, ['Solvent', 'Yield']);
    return { g, names };
  };

  it('are the ones the report shows, in the Fields window and in Value Field Settings', async () => {
    const { g } = await two();
    const chips = [...ToolWindow.open!.d.querySelectorAll('.pivot-area')].at(-1)!.querySelectorAll('.pivot-chip');
    expect([...chips].map((c) => c.textContent)).toEqual(['Sum of Yield ▾', 'Sum of Yield2 ▾']);
    asked.next = [null];
    await g.priv.pivots.valueSettings(1);
    expect(asked.seen[0].fields[0].value).toBe('Sum of Yield2');
  });

  it('OK with the name left alone is taken, and a name another field shows is refused', async () => {
    const { g, names } = await two();
    asked.next = [{ name: 'Sum of Yield2', fn: 'sum', show: 'normal', fmt: '0.0' }];
    await g.priv.pivots.valueSettings(1);
    await wait();
    expect(g.wb.sheet.pivots[0].values[1]).toEqual({ field: 'Yield', fn: 'sum', numFmt: '0.0' });
    expect(names()).toEqual(['Sum of Yield', 'Sum of Yield2']);
    asked.next = [{ name: 'sum of yield2', fn: 'sum', show: 'normal', fmt: '' }];
    await g.priv.pivots.valueSettings(0);
    await wait();
    expect(g.flashes.at(-1)).toContain('already used');
    expect(names()).toEqual(['Sum of Yield', 'Sum of Yield2']);
    // a name of the person's own stays through a change of something else
    asked.next = [{ name: 'Total', fn: 'sum', show: 'normal', fmt: '' }, { name: 'Total', fn: 'average', show: 'normal', fmt: '' }];
    await g.priv.pivots.valueSettings(0);
    await wait();
    await g.priv.pivots.valueSettings(0);
    await wait();
    expect(names()[0]).toBe('Total');
  });
});

describe('Advanced Filter', () => {
  it('refuses a criteria heading that is no column of the list', async () => {
    const g = rig();
    fill(g.wb, RUNS);
    fill(g.wb, [['Yeild'], ['>65']], 0, 0, 3);
    const s = g.wb.sheet;
    g.priv.data.advancedFilter();
    const d = document.querySelector<HTMLDialogElement>('dialog.sd-adv, dialog[class*=sd-adv]')!;
    const [list, crit] = [...d.querySelectorAll<HTMLInputElement>('input:not([type=radio]):not([type=checkbox])')];
    list.value = '$A$1:$B$4';
    crit.value = '$D$1:$D$2';
    const before = g.wb.undoLabel;
    await submit(d);
    expect(d.textContent).toContain('“Yeild” in D1 does not match a column of the list');
    expect(g.wb.undoLabel).toBe(before);
    fill(g.wb, [['Yield']], 0, 0, 3);
    await submit(d);
    expect([1, 2, 3].map((r) => s.hiddenRows.has(r))).toEqual([false, false, true]);
  });

  it('still takes a formula under a heading of its own, and an unused heading', () => {
    const wb = new Workbook(['Sheet1']);
    fill(wb, RUNS);
    fill(wb, [['Above', 'Unused', ''], ['=B2>65', '', '']], 0, 0, 3);
    const list = R(0, 0, 3, 1);
    expect(unmatchedCriterion(wb.sheet, { list, criteria: R(0, 3, 1, 5) })).toBeNull();
    fill(wb, [['THF']], 0, 1, 5);
    expect(unmatchedCriterion(wb.sheet, { list, criteria: R(0, 3, 1, 5) })).toEqual({ row: 0, col: 5, heading: '' });
  });
});

describe('What-If Data Table', () => {
  it('refuses an input cell inside its own results', async () => {
    const g = rig();
    fill(g.wb, [['', '=D1*2'], ['1', '7'], ['2', '']]);
    g.mode.view.select(R(0, 0, 2, 1));
    g.priv.analysis.dataTableWindow();
    const w = ToolWindow.open!;
    const col = w.d.querySelectorAll<HTMLInputElement>('input.ref-box')[1];
    col.value = '$B$2';
    await submit(w.d);
    expect(w.d.querySelector('.tool-error')!.textContent).toContain('B2 is one of the table\'s result cells');
    expect(g.wb.sheet.value(1, 1)).toBe(7);
    expect(g.wb.sheet.dataTables).toHaveLength(0);
    col.value = '$D$1';
    await submit(w.d);
    expect(g.wb.sheet.dataTables).toHaveLength(1);
    expect(g.wb.sheet.value(2, 1)).toBe(4);
  });
});

describe('Stoichiometry Table', () => {
  it('keeps a compound numbered 2 or 1/2 as its name, not a number or a date', () => {
    const s = stoichiometryBook([
      { name: '2', role: 'Starting material' }, { name: '1/2', role: 'Reagent' }, { name: '=A', role: 'Product' }, { name: '80', role: 'Conditions' },
    ] as never).sheets[0];
    expect([1, 2, 3].map((r) => s.value(r, 0))).toEqual(['2', '1/2', '=A']);
    const at = [...s.values].find(([, v]) => v === 'Conditions');
    expect(at).toBeTruthy();
    expect([...s.values.values()]).toContain('80');
  });
});

describe('Escape on a pop-up', () => {
  const esc = () => {
    const under = vi.fn();
    document.body.addEventListener('keydown', under);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    document.body.removeEventListener('keydown', under);
    return under.mock.calls.length;
  };

  it.each([
    ['the filter list', (g: Rig) => { g.wb.edit('filter', () => g.wb.sheet.setFilter(R(0, 0, 3, 1))); g.priv.filterMenu(1, { x: 10, y: 10 }); }],
    ['the color menu', (g: Rig) => g.priv.colourMenu(10, 10, 'fill')],
    ['the shapes gallery', (g: Rig) => g.priv.objects.shapesMenu(10, 10)],
    ['the cell styles gallery', (g: Rig) => g.priv.look.cellStylesMenu(10, 10)],
  ])('closes %s only: the cells don\'t get it', async (_name, open) => {
    const g = rig();
    fill(g.wb, RUNS);
    const cells = document.createElement('input');
    document.body.append(cells);
    cells.focus();
    open(g);
    expect(document.querySelector('.popup-menu')).toBeTruthy();
    await wait(10);
    expect(esc()).toBe(0);
    expect(document.querySelector('.popup-menu')).toBeNull();
    expect(document.activeElement).toBe(cells);
    expect(esc()).toBe(1);
  });

  it('after a choice took the pop-up away, the next Escape goes to the cells', async () => {
    const m = document.createElement('div');
    document.body.append(m);
    closeOutside(m);
    await wait(10);
    m.remove();
    expect(esc()).toBe(1);
  });
});

describe('Header and Footer', () => {
  it('shows left, center and right side by side under one name, and saves them', async () => {
    const g = rig();
    const done = g.priv.page.headerFooter() as Promise<void>;
    const d = document.querySelector<HTMLDialogElement>('dialog.ask')!;
    const groups = [...d.querySelectorAll('.ask-group')];
    expect(groups.map((x) => x.querySelector('.ask-name')!.textContent)).toEqual(['Header', 'Footer', 'First page header', 'First page footer']);
    expect([...groups[0].querySelectorAll('.ask-row .ask-name')].map((x) => x.textContent)).toEqual(['Left', 'Center', 'Right']);
    const center = groups[0].querySelectorAll('input')[1];
    expect(center.getAttribute('aria-label')).toBe('Header: Center');
    center.value = '&[Tab]';
    d.querySelector<HTMLButtonElement>('button.primary')!.click();
    await done;
    expect(g.wb.sheet.pageSetup?.header).toEqual({ center: '&A' });
  });
});

describe('dates of years 0 to 99', () => {
  it('are those years, not 1900 to 1999, when a list is sorted', () => {
    const y50 = Date.parse('0050-01-31T00:00:00Z');
    expect(dateValue('0050-01-31')).toBe(y50);
    expect(dateValue('0050/01/31')).toBe(y50);
    expect(dateValue('1/31/0050')).toBe(y50);
    expect(dateValue('31 Jan 0050')).toBe(y50);
    expect(dateValue('January 31, 0050')).toBe(y50);
    // two digits are this century's, as before
    expect(dateValue('1/31/26')).toBe(Date.UTC(2026, 0, 31));
  });

  it('are no date for Data Validation, whose dates start in 1900', () => {
    expect(readDate('0050-01-31')).toBeNull();
    expect(readDate('1/31/0050')).toBeNull();
    // Microsoft Support, DATE function: January 1, 1900 is serial number 1, and January 1, 2008 is 39448
    expect(readDate('1900-01-01')).toBe(1);
    expect(readDate('1/1/2008')).toBe(39448);
    expect(readDate('2/31/2026')).toBeNull();
  });
});

describe('Find', () => {
  const s = () => {
    const wb = new Workbook(['Sheet1']);
    fill(wb, [['5 m²'], ['5 m2'], ['H₂O'], ['O₂⁻']]);
    return wb.sheet;
  };
  const rows = (text: string, more = {}) => findCells(s(), { text, scripts: true, ...more }).map((h) => h.r);

  it('finds m² by m2 and m2 by m², but not a subscript by a superscript', () => {
    expect(rows('m2')).toEqual([0, 1]);
    expect(rows('m²')).toEqual([0, 1]);
    expect(rows('H2O', { whole: true })).toEqual([2]);
    expect(rows('O²⁻')).toEqual([]);
    expect(rows('O₂⁻')).toEqual([3]);
  });

  it('the Find tab does so; Replace changes only what was typed', () => {
    const g = rig();
    fill(g.wb, [['5 m²'], ['5 m2']]);
    g.priv.data.findReplace(false);
    const d = document.querySelector<HTMLDialogElement>('dialog[data-mode]')!;
    d.querySelector<HTMLInputElement>('input')!.value = 'm2';
    byText(d, 'Find All').click();
    expect(d.querySelector('.sd-find-status')!.textContent).toBe('2 cells found.');
    d.querySelectorAll<HTMLButtonElement>('[role=tab]')[1].click();
    d.querySelectorAll<HTMLInputElement>('input')[1].value = 'cm2';
    byText(d, 'Replace All').click();
    expect([0, 1].map((r) => g.wb.sheet.value(r, 0))).toEqual(['5 m²', '5 cm2']);
    expect(findMatcher({ text: '2', scripts: true }).replace('m² 2', '3')).toBe('m² 3');
  });
});
