// @vitest-environment jsdom
//
// Spreadsheet bugs left open by earlier reviews (coordinators #517, #522, #562, #571): All Charts
// and Insert Chart with a blank sheet selected; the Chart Pane's copy and paste of a cell with a
// comma, its moment-later update ending the next cell's typing, and a chart with a fitted line
// taking new rows; a tool window whose sheet is renamed; Format Painter at the sheet's last row;
// SD records that can't be drawn (OK unchanged, saved as .xlsx) and a renamed structure header
// under a title row; and Excel files: a cleared substructure filter, numbers on the drop-down
// list sheet, LET variables and sheet names named like chemistry names, and tables of one id.
// Files are built here; the molfile is a textbook molecule (ethanol).

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { newChartBox, sizedBox, type ChartBox } from '../src/sheet/chart-box';
import { openChartPane, closeChartPane, type ChartBinding } from '../src/ui/chart-editor';
import { ChartGallery } from '../src/ui/chart-gallery';
import { SheetCharts } from '../src/ui/sheet-chart-ui';
import { ToolWindow } from '../src/ui/tool-window';
import { cellPaintTarget } from '../src/format-painter';
import { readSdf, sdfText, parseSdf } from '../src/io/sheet-files';
import { parsePasted } from '../src/sheet/csv';
import { writeXlsx, readXlsx, chemistryTest, type XlsxPictures } from '../src/io/xlsx';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import { newValidation } from '../src/sheet/validation';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { rig, stubBrowser } from './review-batch12-harness';

beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const saved = async (wb: Workbook): Promise<Files> => unzipSync(await writeXlsx(wb, pictures));
const reopen = (f: Files) => readXlsx(zipSync(f));
const edit = (f: Files, name: string, fn: (t: string) => string) => { const was = strFromU8(f[name]); const now = fn(was); expect(now).not.toBe(was); f[name] = strToU8(now); };

/** A V2000 molfile of ethanol (C-C-O), BIOVIA CTfile formats. */
const ETHANOL = ['', '  test', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    2.5980    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0', '  2  3  1  0', 'M  END'].join('\n');
/** A record whose counts line isn't one: it can't be read. */
const BROKEN = 'broken\n  test\n\n  ?  ?\nM  END';

describe('All Charts and Insert Chart with a blank sheet selected (coordinators #517)', () => {
  const blank = () => {
    const wb = new Workbook(['Sheet1']);
    const view = { sheet: wb.sheet, wb, sel: { range: { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, active: { r: 0, c: 0 } }, clearOfCharts: (c: unknown) => c, pickChart: () => {}, focus: () => {} };
    return { wb, view };
  };

  it('the gallery uses example numbers rather than a chart of every row and column', () => {
    const { view } = blank();
    const g = new ChartGallery(() => view as never, () => {});
    expect((g as unknown as { source(): unknown }).source()).toBeNull();
  });

  it('Insert Chart asks for numbers and makes no chart', () => {
    const { view } = blank();
    const edits: string[] = [], flashes: string[] = [];
    const charts = new SheetCharts({ view: view as never, edit: (label) => { edits.push(label); }, flash: (m) => { flashes.push(m); } });
    charts.insert('column');
    expect(edits).toEqual([]);
    expect(flashes.join(' ')).toMatch(/Select the numbers to chart first/);
  });
});

describe('the Chart Pane (coordinators #517)', () => {
  let frames: FrameRequestCallback[] = [];
  const run = () => { for (let n = 0; frames.length && n < 20; n++) { const f = frames; frames = []; for (const cb of f) cb(0); } };
  beforeEach(() => {
    vi.useFakeTimers();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<main id="work"></main>';
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterEach(() => { closeChartPane(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  function page(start: ChartBox) {
    let now: ChartBox | null = start;
    const commits: ChartBox[] = [];
    const b: ChartBinding = {
      current: () => now,
      commit: (x) => { commits.push(x); now = sizedBox(x, now!.chart.w, now!.chart.h); },
      remove: () => { now = null; },
      undo: () => {},
      redo: () => {},
    };
    return { b, commits, get now() { return now; } };
  }
  const grid = () => document.querySelector<HTMLElement>('#chart-pane .sh-scroll')!;
  const key = (k: string, o: KeyboardEventInit = {}) => grid().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...o }));
  const paste = (text: string) => {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: (t: string) => (t === 'text/plain' ? text : '') } });
    grid().dispatchEvent(e);
  };

  it('a cell with a comma copied and pasted back stays one cell, its neighbor untouched', () => {
    const start = newChartBox('column');
    start.cells[1][0] = 'Run 1, repeat';
    const p = page(start);
    openChartPane(p.b, () => {});
    run();
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => { copied.push(t); return Promise.resolve(); } } });
    // A2 (the first row's category) copied, then pasted on A3
    key('ArrowDown');
    key('c', { ctrlKey: true });
    key('ArrowDown');
    paste(copied[0]);
    vi.advanceTimersByTime(1000);
    const cells = p.now!.cells;
    expect(copied[0]).toBe('Run 1, repeat\n');
    expect(cells[2][0]).toBe('Run 1, repeat');
    expect(cells[2][1]).toBe(start.cells[2][1]);
  });

  it('the moment-later update does not end the typing of the next cell', () => {
    const p = page(newChartBox('column'));
    openChartPane(p.b, () => {});
    run();
    // a change (the kind), then typing starts in a cell within the moment
    document.querySelector<HTMLButtonElement>('#chart-pane .cpane-kinds [data-kind="line"]')!.click();
    key('ArrowDown');
    key('7');
    vi.advanceTimersByTime(1000);
    // still typing: nothing of the cell put on the page yet
    expect(p.commits.every((x) => x.cells[1]?.[0] !== '7')).toBe(true);
    expect(document.querySelector<HTMLElement>('#chart-pane .sh-input')!.hidden).toBe(false);
    // Enter ends it, and the page's chart follows a moment later
    document.querySelector<HTMLElement>('#chart-pane .sh-input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    vi.advanceTimersByTime(1000);
    expect(p.now!.cells[1][0]).toBe('7');
  });

  it('a chart with a fitted line still takes a row added below its data', () => {
    const start = newChartBox('scatter');
    start.chart.series = start.chart.series.map((s) => ({ ...s, fit: { kind: 'linear' } }));
    const p = page(start);
    openChartPane(p.b, () => {});
    run();
    const rows = start.cells.length;
    for (let i = 0; i < rows; i++) key('ArrowDown');
    paste('99\t42');
    vi.advanceTimersByTime(1000);
    const y = p.now!.chart.series[0].y;
    expect(y).toContain(`$${rows + 1}`);
    expect(p.now!.chart.series[0].fit?.kind).toBe('linear');
  });
});

describe('a tool window whose sheet is renamed (coordinators #522)', () => {
  it('still reads its own sheet\'s cells, not the sheet showing', () => {
    const wb = new Workbook(['Data', 'Other']);
    const w = new ToolWindow('Descriptive Statistics');
    w.home = wb.sheets[0];
    wb.sheets[0].rename('Results');
    expect(w.home).toBe('Results');
    expect(wb.sheetNamed(w.home ?? '')).toBe(wb.sheets[0]);
    w.close();
  });
});

describe('Format Painter at the sheet\'s last row (coordinators #571)', () => {
  it('a block of several rows clicked on the last row ends at the sheet\'s end', () => {
    expect(cellPaintTarget({ rows: 3, cols: 2 }, { r1: MAX_ROWS - 1, c1: MAX_COLS - 1, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 })).toEqual({ r1: MAX_ROWS - 1, c1: MAX_COLS - 1, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 });
  });
});

describe('SD records that can\'t be drawn (coordinators #571)', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('OK in the drawing window with nothing changed keeps the record', () => {
    const { book } = readSdf(`${BROKEN}\n> <ID>\nA-1\n\n$$$$\n`, 'compounds');
    const r = rig();
    // (the drawing window gives back what it was given)
    (r.priv.host as { editStructure: unknown }).editStructure = (c: unknown, _t: string, done: (c: unknown) => void) => done(c);
    r.wb.sheets[0] = book.sheets[0] as never;
    const s = book.sheet;
    r.mode.show({ book } as never);
    r.priv.drawStructure(1, 0);
    expect(parseSdf(sdfText(s, book.drawingStyle))[0].molblock).toBe(BROKEN);
  });

  it('saved as .xlsx and opened again, the record is still kept', async () => {
    const { book } = readSdf(`${BROKEN}\n> <ID>\nA-1\n\n$$$$\n${ETHANOL}\n> <ID>\nA-2\n\n$$$$\n`, 'compounds');
    const back = (await reopen(await saved(book))).book;
    const recs = parseSdf(sdfText(back.sheet, back.drawingStyle));
    expect(recs[0].molblock).toBe(BROKEN);
    expect(recs[0].data).toEqual([['ID', 'A-1']]);
  });

  it('a renamed structure header under a frozen title row names the data items, not the title', () => {
    const wb = readSdf(`${ETHANOL}\n> <Yield>\n85\n\n$$$$\n`, 'compounds').book;
    const s = wb.sheet;
    wb.build(() => {
      s.insertRows(0, 1);
      s.setInput(0, 1, 'Screening results');
      // (the structure column renamed, the data column's header cleared)
      s.setInput(1, 0, 'Drawn');
      s.setInput(1, 1, '');
      s.setFrozen(1, 0);
    });
    const back = parseSdf(sdfText(s, wb.drawingStyle));
    expect(back[0].data).toEqual([['Column 2', '85']]);
  });
});

describe('Excel files (coordinators #562)', () => {
  it('a substructure filter cleared in Excel stays cleared', async () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => {
      s.setInput(0, 0, 'Structure');
      s.setCell(1, 0, { structure: makeStructure(readSdf(`${ETHANOL}\n$$$$\n`, 'x').book.sheet.cell(1, 0)!.structure!.contents) });
      s.setInput(2, 0, 'none');
    });
    wb.edit('filter', () => {
      s.setFilter({ range: { r1: 0, c1: 0, r2: 2, c2: 0 }, conditions: { 0: { kind: 'substructure', query: s.cell(1, 0)!.structure!.contents } } });
      s.setRowHidden(2, true);
    });
    const f = await saved(wb);
    // Excel's Clear Filter: its rows shown again, and the column's filter taken off (batch #809: the
    // substructure column is given to Excel as a filter that keeps every row, which Clear takes off)
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace(/ hidden="1"/g, '').replace(/<filterColumn [^]*?<\/filterColumn>/, ''));
    const back = (await reopen(f)).book.sheet;
    expect(Object.keys(back.filter?.conditions ?? {})).toEqual([]);
    expect(back.hiddenRows.has(2)).toBe(false);
  });

  // (batch #809: a filter that hid nothing gave no sign of being cleared, and rows shown again by hand
  // in Excel, the filter left on, were taken for a cleared filter)
  const substructureBook = (hide: boolean) => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => {
      s.setInput(0, 0, 'Structure');
      s.setCell(1, 0, { structure: makeStructure(readSdf(`${ETHANOL}\n$$$$\n`, 'x').book.sheet.cell(1, 0)!.structure!.contents) });
      s.setInput(2, 0, 'none');
    });
    wb.edit('filter', () => {
      s.setFilter({ range: { r1: 0, c1: 0, r2: 2, c2: 0 }, conditions: { 0: { kind: 'substructure', query: s.cell(1, 0)!.structure!.contents } } });
      if (hide) s.setRowHidden(2, true);
    });
    return wb;
  };
  it('a substructure filter that hid no rows, cleared in Excel, stays cleared', async () => {
    const f = await saved(substructureBook(false));
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace(/<filterColumn [^]*?<\/filterColumn>/, ''));
    const back = (await reopen(f)).book.sheet;
    expect(Object.keys(back.filter?.conditions ?? {})).toEqual([]);
  });
  it('a substructure filter that hid no rows, left alone in Excel, comes back', async () => {
    const back = (await reopen(await saved(substructureBook(false)))).book.sheet;
    expect(back.filter?.conditions[0]?.kind).toBe('substructure');
  });
  it('rows shown again by hand in Excel, the filter left on, keep the substructure filter', async () => {
    const f = await saved(substructureBook(true));
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace(/ hidden="1"/g, ''));
    const back = (await reopen(f)).book.sheet;
    expect(back.filter?.conditions[0]?.kind).toBe('substructure');
    expect(back.hiddenRows.has(2)).toBe(false);
  });

  // (a file saved by the release before the mark: no filter column for the substructure, and no
  // note in our copy that it was given one)
  const beforeMark = (t: string) => t.replace(/<filterColumn [^]*?<\/filterColumn>/, '');
  const unnoted = (t: string) => t.replace(',&quot;filterMarked&quot;:true', '');
  // (this release's copy notes the mark, which the next lines take out)
  it('a substructure filter in a file saved before its mark, left alone in Excel, comes back', async () => {
    for (const hide of [true, false]) {
      const f = await saved(substructureBook(hide));
      edit(f, 'xl/worksheets/sheet1.xml', beforeMark);
      f['customXml/item1.xml'] = strToU8(unnoted(strFromU8(f['customXml/item1.xml'])));
      expect(strFromU8(f['customXml/item1.xml'])).not.toContain('filterMarked');
      const back = (await reopen(f)).book.sheet;
      expect(back.filter?.conditions[0]?.kind, String(hide)).toBe('substructure');
      if (hide) expect(back.hiddenRows.has(2)).toBe(true);
    }
  });
  it('a substructure filter in a file saved before its mark, cleared in Excel, stays cleared', async () => {
    const f = await saved(substructureBook(true));
    edit(f, 'xl/worksheets/sheet1.xml', (t) => beforeMark(t).replace(/ hidden="1"/g, ''));
    f['customXml/item1.xml'] = strToU8(unnoted(strFromU8(f['customXml/item1.xml'])));
    const back = (await reopen(f)).book.sheet;
    expect(Object.keys(back.filter?.conditions ?? {})).toEqual([]);
  });

  it('notes in our copy that a substructure filter went to Excel with its mark, and reads the note back', async () => {
    const f = await saved(substructureBook(false));
    expect(strFromU8(f['customXml/item1.xml'])).toContain('&quot;filterMarked&quot;:true');
    // (a filter on values alone gets no note)
    const plain = new Workbook(['Sheet1']);
    plain.build(() => ['Name', 'a', 'b'].forEach((v, r) => plain.sheet.setInput(r, 0, v)));
    plain.edit('filter', () => plain.sheet.setFilter({ range: { r1: 0, c1: 0, r2: 2, c2: 0 }, conditions: { 0: { kind: 'values', allowed: ['a'] } } }));
    expect(strFromU8((await saved(plain))['customXml/item1.xml'])).not.toContain('filterMarked');
    // read back: with the note, a substructure column Excel no longer has was cleared there; the
    // same file without the note (saved before the mark) keeps it
    edit(f, 'xl/worksheets/sheet1.xml', beforeMark);
    expect(Object.keys((await reopen(f)).book.sheet.filter?.conditions ?? {})).toEqual([]);
    f['customXml/item1.xml'] = strToU8(unnoted(strFromU8(f['customXml/item1.xml'])));
    expect((await reopen(f)).book.sheet.filter?.conditions[0]?.kind).toBe('substructure');
  });

  it('a number or date typed on the drop-down list sheet in Excel shows as the cell does', async () => {
    const wb = new Workbook(['Sheet1']);
    const items = Array.from({ length: 60 }, (_, i) => `Reagent number ${i + 1}`).join(', ');
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: items })]));
    const f = await saved(wb);
    const sheets = strFromU8(f['xl/workbook.xml']);
    const n = [...sheets.matchAll(/<sheet [^>]*name="([^"]+)"/g)].findIndex((m) => m[1] === 'Lists') + 1;
    expect(n).toBeGreaterThan(0);
    // Excel: A1 changed to the number 2.5 (General), A2 to the date 2026-01-15 (serial 46037, format 14 = m/d/yyyy)
    edit(f, 'xl/styles.xml', (t) => t.replace(/<cellXfs count="(\d+)">/, (_m, c) => `<cellXfs count="${Number(c) + 1}">`).replace('</cellXfs>', '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/></cellXfs>'));
    const xfCount = Number(/<cellXfs count="(\d+)"/.exec(strFromU8(f['xl/styles.xml']))![1]);
    edit(f, `xl/worksheets/sheet${n}.xml`, (t) => t.replace(/<c r="A1"[^>]*>.*?<\/c>/, '<c r="A1"><v>2.5</v></c>').replace(/<c r="A2"[^>]*>.*?<\/c>/, `<c r="A2" s="${xfCount - 1}"><v>46037</v></c>`));
    const back = (await reopen(f)).book.sheet;
    const list = back.validations[0].value1!.split(',').map((x) => x.trim());
    expect(list.slice(0, 2)).toEqual(['2.5', '1/15/2026']);
  });

  it('a LET variable named like a chemistry name, and a sheet\'s own name of that spelling, are not chemistry', () => {
    const wb = new Workbook(['Sheet1', 'Sheet2']);
    wb.names = [
      { name: 'Mass', formula: '=MW("CCO")', sheet: wb.sheets[1] },
      { name: 'Mass', formula: '=Sheet1!$A$1' },
    ];
    const chem = chemistryTest(wb);
    expect(chem('=LET(Mass, 2, Mass*3)', wb.sheets[0])).toBe(false);
    expect(chem('=Mass*2', wb.sheets[0])).toBe(false);
    expect(chem('=Mass*2', wb.sheets[1])).toBe(true);
  });

  it('a file saved with two tables of one id opens with two ids', async () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { for (let r = 0; r < 3; r++) { s.setInput(r, 0, r ? String(r) : 'a'); s.setInput(r, 3, r ? String(r) : 'b'); } });
    wb.edit('t', () => s.setTables([
      { id: 7, name: 'Table1', range: { r1: 0, c1: 0, r2: 2, c2: 0 }, style: 'medium2', header: true, totals: false, banded: true } as never,
      { id: 7, name: 'Table2', range: { r1: 0, c1: 3, r2: 2, c2: 3 }, style: 'medium2', header: true, totals: false, banded: true } as never,
    ]));
    const back = (await reopen(await saved(wb))).book.sheet;
    expect(back.tables).toHaveLength(2);
    expect(new Set(back.tables.map((t) => t.id)).size).toBe(2);
  });
});

// ---------------------------------------------------------------- from the Claude reviews of the fixes above

describe('the fixes above, as the reviews of them tried them', () => {
  it('a sheet with only formatting far out, everything selected, charts nothing; one cell typed charts only that', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    s.setRangeStyle({ r1: 0, c1: 0, r2: 99, c2: 9 }, { fill: '#ffff00' });
    const view = { sheet: s, wb, sel: { range: { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, active: { r: 0, c: 0 } }, clearOfCharts: (c: unknown) => c, pickChart: () => {}, focus: () => {} };
    const g = new ChartGallery(() => view as never, () => {}) as unknown as { source(): { range: unknown } | null };
    expect(g.source()).toBeNull();
    wb.build(() => { s.setInput(0, 0, 'x'); s.setInput(1, 0, '1'); s.setInput(0, 1, 'y'); s.setInput(1, 1, '2'); });
    expect(g.source()?.range).toEqual({ r1: 0, c1: 0, r2: 1, c2: 1 });
  });

  it('SD file: a note in the structure column under the header row leaves the data items their names', () => {
    for (const frozen of [0, 1]) {
      const wb = readSdf(`${ETHANOL}\n> <Yield>\n85\n\n$$$$\n`, 'compounds').book;
      const s = wb.sheet;
      wb.build(() => {
        s.insertRows(1, 1);
        s.setInput(0, 0, 'Compound');
        s.setInput(1, 0, 'pending');
        if (frozen) s.setFrozen(1, 0);
      });
      expect(parseSdf(sdfText(s, wb.drawingStyle))[0].data).toEqual([['Yield', '85']]);
    }
  });

  it('a defined name used outside a LET or LAMBDA that has a variable of its spelling is still chemistry', () => {
    const wb = new Workbook(['Sheet1']);
    wb.names = [{ name: 'Mass', formula: '=MW("CCO")' }];
    const chem = chemistryTest(wb);
    for (const f of ['=LET(Mass,2,Mass*3)+Mass', '=Mass+LET(Mass,2,Mass*3)', '=LET(a,Mass,Mass,3,a)', '=LAMBDA(Mass,Mass*2)(3)+Mass', '=LET(Mass,2,Mass*3)+LET(y,Mass,y)', '=LET(Mass,Mass,Mass*2)', '=_xlfn.LAMBDA(_xlpm.Mass,_xlpm.Mass*2)(Mass)']) expect(chem(f, wb.sheet), f).toBe(true);
    expect(chem('=LET(Mass,2,Mass*3)', wb.sheet)).toBe(false);
    expect(chem('=LAMBDA(Mass,Mass*2)(3)', wb.sheet)).toBe(false);
  });

  it('a chemistry name of another sheet\'s, in a formula this program can\'t read, is still chemistry', () => {
    const wb = new Workbook(['Sheet1', 'Sheet2']);
    wb.names = [{ name: 'Mass', formula: '=MW("CCO")', sheet: wb.sheets[1] }];
    expect(chemistryTest(wb)('=Sheet2!Mass*2', wb.sheets[0])).toBe(true);
  });

  it('a long number typed on the drop-down list sheet keeps every digit; one shown with a comma stays one item', async () => {
    const wb = new Workbook(['Sheet1']);
    const items = Array.from({ length: 60 }, (_, i) => `Reagent number ${i + 1}`).join(', ');
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: items })]));
    const f = await saved(wb);
    const n = [...strFromU8(f['xl/workbook.xml']).matchAll(/<sheet [^>]*name="([^"]+)"/g)].findIndex((m) => m[1] === 'Lists') + 1;
    // Excel: A1 the number 123456789012 (General), A2 1234567 in format 3 (#,##0)
    edit(f, 'xl/styles.xml', (t) => t.replace(/<cellXfs count="(\d+)">/, (_m, c) => `<cellXfs count="${Number(c) + 1}">`).replace('</cellXfs>', '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/></cellXfs>'));
    const xfCount = Number(/<cellXfs count="(\d+)"/.exec(strFromU8(f['xl/styles.xml']))![1]);
    edit(f, `xl/worksheets/sheet${n}.xml`, (t) => t.replace(/<c r="A1"[^>]*>.*?<\/c>/, '<c r="A1"><v>123456789012</v></c>').replace(/<c r="A2"[^>]*>.*?<\/c>/, `<c r="A2" s="${xfCount - 1}"><v>1234567</v></c>`));
    const list = (await reopen(f)).book.sheet.validations[0].value1!.split(',').map((x) => x.trim());
    expect(list.slice(0, 3)).toEqual(['123456789012', '1234567', 'Reagent number 3']);
  });

  // (batch #809: text from elsewhere is split at tabs only too, as Excel's Paste does; it was split at commas before)
  it('a cell with a comma copied in the Chart Pane pastes on a sheet as one cell, and so does the same text from elsewhere', () => {
    expect(parsePasted('Run 1, repeat\r\n')).toEqual([['Run 1, repeat']]);
    expect(parsePasted('a, b\n')).toEqual([['a, b']]);
  });

  it('a tool window whose sheet was deleted reads no sheet, not one given its name later', () => {
    const wb = new Workbook(['Data', 'Other']);
    const w = new ToolWindow('Descriptive Statistics');
    w.home = wb.sheets[0];
    wb.removeSheet(wb.sheets[0]);
    wb.sheets[0].rename('Data');
    expect(w.home).toBeNull();
    w.close();
  });
});
