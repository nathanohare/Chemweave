// @vitest-environment jsdom
//
// Low-severity bugs of the Spreadsheet's windows and of its files (batch 1856). Every file is built here: written by
// Chemweave and changed as Excel changes it, or laid out as the standards describe (ECMA-376 Part 1; OpenDocument 1.3
// Part 3; [MS-XLS]). The numbers are made up; those of the chi-square functions are from Microsoft's own help pages.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { CellError, isError } from '../src/sheet/values';
import { makeStructure, Workbook, type Sheet } from '../src/sheet/workbook';
import { newChartId, type Chart } from '../src/sheet/chart';
import { newCondFormat } from '../src/sheet/conditional';
import { readOds } from '../src/io/ods';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { readXlsx, structurePictures, writeXlsx } from '../src/io/xlsx';
import { pruneRichValues, type RichValues } from '../src/io/xlsx-rich';
import { WORKBOOK_THEMES } from '../src/sheet/themes';
import { SheetAnalysis } from '../src/ui/sheet-analysis-ui';
import { SheetSparklines } from '../src/ui/sheet-sparkline-ui';
import { SheetData } from '../src/ui/sheet-data-ui';
import { aShape } from '../src/ui/sheet-objects-ui';

const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const drawing = (tag: string) => makeStructure({ atoms: [{ id: 1, x: 0, y: 0, element: tag }], bonds: [], arrows: [], shapes: [], captions: [] } as never);

beforeEach(() => {
  stubBrowser();
  for (const k of ['show', 'showModal'] as const) HTMLDialogElement.prototype[k] ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Spreadsheet windows', () => {
  it('Copy as SMILES copies the cells asked for, whatever is selected when the chemistry answers', async () => {
    const { mode, wb, priv } = rig(['One', 'Two']);
    wb.edit('Draw', () => { wb.sheets[0].setStructure(0, 0, drawing('C').contents); wb.sheets[1].setStructure(0, 0, drawing('N').contents); });
    let ready = false;
    vi.spyOn(priv.chem, 'structure').mockImplementation((st: unknown) => (ready ? { smiles: (st as { contents: { atoms: { element: string }[] } }).contents.atoms[0].element } : new CellError('#BUSY!', '')));
    vi.spyOn(priv.chem, 'settled').mockImplementation(async () => { ready = true; mode.view.goSheet(1); });
    mode.view.select(R(0, 0), { r: 0, c: 0 });
    expect(await mode.copySmiles()).toBe('C');
  });
  it('Copy as SMILES copies the structure asked for when a row is inserted above it meanwhile', async () => {
    const { mode, wb, priv } = rig();
    wb.edit('Draw', () => { wb.sheet.setStructure(0, 0, drawing('C').contents); wb.sheet.setStructure(1, 0, drawing('N').contents); });
    let ready = false;
    vi.spyOn(priv.chem, 'structure').mockImplementation((st: unknown) => (ready ? { smiles: (st as { contents: { atoms: { element: string }[] } }).contents.atoms[0].element } : new CellError('#BUSY!', '')));
    vi.spyOn(priv.chem, 'settled').mockImplementation(async () => { ready = true; wb.edit('Insert', () => wb.sheet.insertRows(0, 1)); });
    mode.view.select(R(1, 0), { r: 1, c: 0 });
    expect(await mode.copySmiles()).toBe('N');
  });
  it('a right-click on a row or column header leaves the window where it is', () => {
    const { mode, wb } = rig();
    const v = mode.view as unknown as { scroller: HTMLElement; hit(x: number, y: number): unknown; onContext(e: MouseEvent): void; firstVisibleRow(): number; firstVisibleCol(): number; reveal?: unknown };
    wb.edit('Fill', () => wb.sheet.setInput(400, 60, '1'));
    mode.view.selectCell(400, 60);
    settleFrames();
    const top = v.scroller.scrollTop, left = v.scroller.scrollLeft;
    expect(top).toBeGreaterThan(0);
    expect(left).toBeGreaterThan(0);
    const click = (at: object) => { vi.spyOn(v, 'hit').mockReturnValue(at); v.onContext(new MouseEvent('contextmenu', { clientX: 5, clientY: 5 })); settleFrames(); };
    click({ where: 'col', r: 0, c: 61 });
    expect(mode.view.sel.range).toEqual(R(0, 61, MAX_ROWS - 1, 61));
    expect([v.scroller.scrollTop, v.scroller.scrollLeft]).toEqual([top, left]);
    click({ where: 'row', r: 399, c: 0 });
    expect(mode.view.sel.range).toEqual(R(399, 0, 399, MAX_COLS - 1));
    expect([v.scroller.scrollTop, v.scroller.scrollLeft]).toEqual([top, left]);
  });
  it('an arrow key stays where it is when every row or column that way is hidden', () => {
    const { mode, wb } = rig();
    wb.edit('Hide', () => { for (let c = 3; c < MAX_COLS; c++) wb.sheet.setColHidden(c, true); });
    mode.view.selectCell(0, 2);
    mode.view.move(0, 1);
    expect(mode.view.sel.active).toEqual({ r: 0, c: 2 });
    mode.view.move(0, -1);
    expect(mode.view.sel.active).toEqual({ r: 0, c: 1 });
  });
  it('a page on stops at the last row shown when the rest are hidden, and goes past a hidden block', () => {
    const { mode, wb } = rig();
    wb.edit('Hide', () => { for (let r = 20; r < 2000; r++) wb.sheet.setRowHidden(r, true); });
    mode.view.selectCell(5, 0);
    mode.view.move(100, 0);
    expect(mode.view.sel.active).toEqual({ r: 2000, c: 0 });
    mode.view.move(-100, 0);
    expect(mode.view.sel.active).toEqual({ r: 19, c: 0 });
    vi.spyOn(wb.sheet.hiddenRows, 'has').mockImplementation((r) => r >= 20);
    mode.view.move(-14, 0);
    mode.view.move(100, 0);
    expect(mode.view.sel.active).toEqual({ r: 19, c: 0 });
    mode.view.move(100, 0);
    expect(mode.view.sel.active).toEqual({ r: 19, c: 0 });
  });

  /** A window's host for a workbook of one column of numbers. */
  function setup(range = R(0, 0, 3, 0)) {
    const wb = new Workbook(['Sheet1']);
    wb.edit('Fill', () => [3, 1, 4, 1].forEach((x, r) => wb.sheet.setInput(r, 0, String(x))));
    const view = { wb, get sheet() { return wb.sheet; }, sel: { active: { r: 0, c: 0 }, range }, commitEdit() {}, refresh() {}, place: () => undefined, focus() {}, areas: () => [range], goSheet() {}, select() {}, selectCell() {} };
    return { wb, host: { view: view as never, edit: (l: string, fn: (s: Sheet) => void) => wb.edit(l, () => fn(wb.sheet)), editSheet: (s: Sheet, l: string, fn: (s: Sheet) => void) => { wb.edit(l, () => fn(s)); return true; }, flash() {}, table: () => null } };
  }
  const lastWindow = () => [...document.querySelectorAll('dialog')].pop() as HTMLDialogElement;
  it('Descriptive Statistics refuses an empty Kth Largest or Smallest', async () => {
    const { wb, host } = setup();
    (new SheetAnalysis(host as never) as unknown as { openTool(t: string): void }).openTool('Descriptive Statistics');
    const d = lastWindow();
    const small = [...d.querySelectorAll('label')].find((l) => l.textContent!.includes('Kth Smallest'))!.querySelector('input')!;
    small.checked = true;
    const ks = [...d.querySelectorAll<HTMLInputElement>('input')].filter((i) => i.type !== 'checkbox' && i.type !== 'radio').pop()!;
    for (const [value, sheets] of [['', 1], ['0', 1], ['1.5', 1], ['2', 2]] as const) {
      ks.value = value;
      d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await new Promise((r) => setTimeout(r));
      expect(wb.sheets.length, value).toBe(sheets);
      if (sheets === 1) expect(d.textContent).toContain('Kth Smallest: enter a number');
    }
  });
  it('Create Sparklines proposes no place past the last column', () => {
    const { wb, host } = setup(R(0, MAX_COLS - 2, 1, MAX_COLS - 1));
    wb.edit('Fill', () => { for (const c of [MAX_COLS - 2, MAX_COLS - 1]) { wb.sheet.setInput(0, c, '1'); wb.sheet.setInput(1, c, '2'); } });
    new SheetSparklines(host as never).insert('line');
    expect([...lastWindow().querySelectorAll<HTMLInputElement>('input.ref-box')].map((x) => x.value)).toEqual(['$XFC$1:$XFD$2', '']);
  });
  it('Replace says which cell it changed, along with the next one found', () => {
    const { host } = setup();
    const ui = new SheetData(host as never) as unknown as { lastFind: Record<string, unknown>; replaceOne(s: HTMLElement): boolean };
    Object.assign(ui.lastFind, { text: '3', replace: '1' });
    const status = document.createElement('p');
    expect(ui.replaceOne(status)).toBe(true);
    expect(status.textContent).toBe('Replaced in A1. Nothing found for "3".');
  });
  it('says An oval and An up arrow', () => {
    expect((['ellipse', 'upArrow', 'rect', 'star5'] as const).map(aShape)).toEqual(['An oval', 'An up arrow', 'A rectangle', 'A star']);
  });
});

describe('Spreadsheet chi-square functions', () => {
  const of = (f: string, cells: string[][] = []) => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('Fill', () => { cells.forEach((row, r) => row.forEach((t, c) => { if (t) wb.sheet.setInput(r, c, t); })); wb.sheet.setInput(0, 25, f); });
    const v = wb.sheet.value(0, 25);
    return isError(v) ? v.code : v;
  };
  it('give what Excel gives', () => {
    // support.microsoft.com: CHISQ.DIST.RT, CHISQ.INV, CHISQ.INV.RT and CHISQ.TEST, each page's example
    for (const f of ['CHISQ.DIST.RT', 'CHIDIST']) expect(of(`=${f}(18.307,10)`)).toBeCloseTo(0.0500006, 7);
    expect(of('=CHISQ.INV(0.93,1)')).toBeCloseTo(3.283020286, 8);
    expect(of('=CHISQ.INV(0.6,2)')).toBeCloseTo(1.832581464, 8);
    for (const f of ['CHISQ.INV.RT', 'CHIINV']) expect(of(`=${f}(0.050001,10)`)).toBeCloseTo(18.306973, 5);
    const table = [['58', '35'], ['11', '25'], ['10', '23'], [], ['45.35', '47.65'], ['17.56', '18.44'], ['16.09', '16.91']];
    for (const f of ['CHISQ.TEST', 'CHITEST']) expect(of(`=${f}(A1:B3,A5:B7)`, table)).toBeCloseTo(0.0003082, 7);
    // with 2 degrees of freedom the distribution is 1 − e^(−x/2), and its height e^(−x/2)/2 (NIST/SEMATECH e-Handbook, 1.3.6.6.6)
    expect(of('=CHISQ.DIST(3,2,TRUE)')).toBeCloseTo(1 - Math.exp(-1.5), 14);
    expect(of('=CHISQ.DIST(3,2,FALSE)')).toBeCloseTo(Math.exp(-1.5) / 2, 14);
    expect(of('=CHISQ.DIST.RT(1000,2)/EXP(-500)')).toBeCloseTo(1, 10);
  });
  it('refuse what Excel refuses, and take very many degrees of freedom', () => {
    for (const f of ['CHISQ.DIST(-1,2,TRUE)', 'CHISQ.DIST(1,0.5,TRUE)', 'CHISQ.DIST(1,1E11,TRUE)', 'CHISQ.INV(-0.1,2)', 'CHISQ.INV(1.1,2)', 'CHISQ.INV.RT(1.1,2)']) expect(of(`=${f}`), f).toBe('#NUM!');
    expect(of('=CHISQ.TEST(A1:A2,B1:B3)', [['1', '1']])).toBe('#N/A');
    expect(of('=CHISQ.TEST(A1,B1)', [['1', '1']])).toBe('#N/A');
    // (the mean is the degrees of freedom, and half of a distribution this wide is below it, all but)
    expect(of('=CHISQ.DIST(1E9,1E9,TRUE)')).toBeCloseTo(0.5, 4);
    expect(of('=CHISQ.INV.RT(0.05,1000001)/CHISQ.INV.RT(0.05,1000000)')).toBeCloseTo(1, 5);
  });
});

// ---------------------------------------------------------------- .xls

const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)];
const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
/** A workbook of one sheet, Excel 97's (version 0x0600) or Excel 5's (0x0500). */
function xls(sheet: number[], version = 0x0600): Uint8Array {
  const bof = (type: number) => rec(0x0809, [...u16(version), ...u16(type), ...u16(0), ...u16(0), ...(version === 0x0600 ? [...u32(0), ...u32(0)] : [])]);
  const globals = (at: number) => [...bof(5), ...rec(0x0085, [...u32(at), 0, 0, 4, ...(version === 0x0600 ? [0] : []), ...latin('Data')]), ...rec(0x000a, [])];
  return writeCfb([[version === 0x0600 ? 'Workbook' : 'Book', Uint8Array.from([...globals(globals(0).length), ...bof(0x10), ...sheet, ...rec(0x000a, [])])]]);
}
/** ROW: its height in twentieths of a point, and its flags (0x20 hidden, 0x40 height set by hand). */
const ROW = (r: number, height: number, flags: number) => rec(0x0208, [...u16(r), ...u16(0), ...u16(1), ...u16(height), ...u16(0), ...u16(0), ...u16(flags), ...u16(0)]);

describe('Spreadsheet .xls files', () => {
  it('an Excel 5 workbook keeps its hidden rows and row heights, and a hidden row the height it had', () => {
    // (600 twentieths of a point are 30 pt, 40 px at 96 to the inch)
    for (const version of [0x0600, 0x0500]) {
      const s = readXls(xls([...ROW(0, 600, 0x40), ...ROW(1, 600, 0x60), ...ROW(2, 300, 0x20), ...ROW(3, 0, 0x40), ...ROW(4, 300, 0)], version)).book.sheet;
      expect([0, 1, 2, 3, 4].map((r) => s.hiddenRows.has(r)), String(version)).toEqual([false, true, true, true, false]);
      expect([0, 1, 2, 3, 4].map((r) => s.rowHeights.get(r)), String(version)).toEqual([40, 40, undefined, undefined, undefined]);
    }
  });
  it('says that comments and a filter were left out', () => {
    const note = (r: number) => rec(0x001c, [...u16(r), ...u16(0), ...u16(0), ...u16(1), ...u16(0), 0]);
    const got = readXls(xls([...note(0), ...note(1), ...rec(0x009b, []), ...ROW(1, 300, 0x20)])).warnings.join(' ');
    expect(got).toContain('2 comments were left out.');
    expect(got).toContain('Rows hidden by a filter on "Data" stay hidden');
    expect(readXls(xls(ROW(1, 300, 0x20))).warnings.join(' ')).not.toMatch(/comment|filter/);
    // filter arrows that hide nothing, and a comment on the last row
    const last = readXls(xls([...note(0xffff), ...rec(0x009d, u16(1))])).warnings.join(' ');
    expect(last).toContain('1 comment was left out.');
    expect(last).toContain('The filter on "Data" was left out.');
    // (in Excel 5 a long comment goes on in records of row 65535)
    expect(readXls(xls([...note(0), ...note(0xffff)], 0x0500)).warnings.join(' ')).toContain('1 comment was left out.');
  });
});

// ---------------------------------------------------------------- .ods

const NS = ['office', 'table', 'text', 'style'].map((k) => `xmlns:${k}="urn:oasis:names:tc:opendocument:xmlns:${k}:1.0"`).join(' ');
const ods = (table: string, styles = '') => zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
  'content.xml': strToU8(`<office:document-content ${NS}><office:automatic-styles>${styles}</office:automatic-styles><office:body><office:spreadsheet><table:table table:name="Sheet1">${table}</table:table></office:spreadsheet></office:body></office:document-content>`),
});
const word = (t: string, more = '') => `<table:table-cell office:value-type="string"${more}><text:p>${t}</text:p></table:table-cell>`;

describe('Spreadsheet .ods files', () => {
  it('a merged block past the last row is left out', () => {
    const rows = `<table:table-row table:number-rows-repeated="${MAX_ROWS}"><table:table-cell/></table:table-row><table:table-row>${word('x', ' table:number-rows-spanned="2" table:number-columns-spanned="2"')}</table:table-row>`;
    const s = readOds(ods(`<table:table-column/>${rows}`)).book.sheet;
    expect(s.merges).toEqual([]);
  });
  it('rows and columns of no size, and columns a filter hides, are hidden', () => {
    const styles = '<style:style style:name="co0" style:family="table-column"><style:table-column-properties style:column-width="0cm"/></style:style><style:style style:name="ro0" style:family="table-row"><style:table-row-properties style:row-height="0cm" style:use-optimal-row-height="false"/></style:style>';
    const s = readOds(ods(`<table:table-column/><table:table-column table:style-name="co0"/><table:table-column table:visibility="filter"/><table:table-row>${word('a')}</table:table-row><table:table-row table:style-name="ro0">${word('b')}</table:table-row>`, styles)).book.sheet;
    expect([0, 1, 2].map((c) => s.hiddenCols.has(c))).toEqual([false, true, true]);
    expect([0, 1].map((r) => s.hiddenRows.has(r))).toEqual([false, true]);
    expect([s.colWidths.has(1), s.rowHeights.has(1)]).toEqual([false, false]);
  });
});

// ---------------------------------------------------------------- .xlsx

type Files = Record<string, Uint8Array>;
const saved = async (wb: Workbook): Promise<Files> => Object.fromEntries(Object.entries(unzipSync(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null }))).map(([k, v]) => [k, new Uint8Array(v)]));
const edit = (f: Files, name: string, fn: (t: string) => string) => { const was = strFromU8(f[name]), now = fn(was); expect(now).not.toBe(was); f[name] = strToU8(now); };
const reopen = (f: Files) => readXlsx(zipSync(f));
const S1 = 'xl/worksheets/sheet1.xml';

describe('Spreadsheet .xlsx files', () => {
  it('a cell with a name past the last column is left out, not put in the next column', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => { wb.sheet.setInput(0, 0, '1'); wb.sheet.setInput(0, 1, '2'); wb.sheet.setInput(0, 2, '3'); });
    const f = await saved(wb);
    edit(f, 'customXml/item1.xml', () => '<other/>');
    edit(f, S1, (t) => t.replace('r="B1"', 'r="XFE1"'));
    const got = await reopen(f);
    expect([0, 1, 2].map((c) => got.book.sheet.cell(0, c)?.input)).toEqual(['1', undefined, '3']);
    expect(got.warnings.join(' ')).toContain('cells with a damaged name');
  });
  it('a column range that begins before the first column begins at it', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => wb.sheet.setInput(0, 0, '1'));
    const f = await saved(wb);
    edit(f, S1, (t) => t.replace(/<cols>.*?<\/cols>/, '').replace('<sheetData', '<cols><col min="0" max="2" width="20" customWidth="1" hidden="1"/></cols><sheetData'));
    const s = (await reopen(f)).book.sheet;
    expect([...s.hiddenCols.keys()]).toEqual([0, 1]);
    expect([...s.colWidths.keys()].every((c) => c >= 0)).toBe(true);
    edit(f, S1, (t) => t.replace('min="0" max="2"', 'min="1.5" max="3.5"'));
    expect([...(await reopen(f)).book.sheet.hiddenCols.keys()]).toEqual([0, 1, 2]);
  });
  it('rules left out of the file go back to their places when the cells of one of them are gone', async () => {
    const wb = new Workbook(['Data']);
    const over = (value: number) => newCondFormat([R(0, 6, 4, 6)], { kind: 'cells', op: 'gt', value, look: { fill: '#00ff00' } });
    const chem = (c: number, n: number) => newCondFormat([R(0, c, 4, c)], { kind: 'formula', formula: `=MW(A1)>${n}`, look: { fill: '#ffff00' } });
    wb.build(() => {
      for (let r = 0; r < 6; r++) for (const c of [0, 1, 2, 5, 6]) wb.sheet.setInput(r, c, c ? '7' : 'CCO');
      wb.sheet.setCondFormats([over(1), chem(5, 10), over(2), chem(2, 20), over(3)]);
    });
    const f = await saved(wb);
    // Excel takes column F out: its cells, and its place in the hidden name that says where each column is
    edit(f, S1, (t) => t.replace(/<cols>.*?<\/cols>/, '').replace(/<c r="F\d+"[^>]*?(?:\/>|>.*?<\/c>)/g, '').replace(/ r="G(\d+)"/g, ' r="F$1"').replaceAll('G1:G5', 'F1:F5'));
    edit(f, 'xl/workbook.xml', (t) => t.replace(/(<definedName name="_ChemIllustrator_Grid"[^>]*>)([^<]*)/, (_m, open: string, g: string) => open + g.replace(/\$([A-Z]+):\$([A-Z]+)/g, (x, c: string) => (c === 'F' ? '#REF!' : c === 'G' ? '$F:$F' : x))));
    const rules = (await reopen(f)).book.sheet.condFormats.map((x) => (x.rule.kind === 'cells' ? x.rule.value : x.rule.kind === 'formula' ? x.rule.formula : null));
    expect(rules).toEqual([1, 2, '=MW(A1)>20', 3]);
  });
  it('a box chart of an older file keeps the levels of its labels when Excel put a column in', async () => {
    const wb = new Workbook(['Data']);
    const box = { id: newChartId(), kind: 'box', at: { row: 0, col: 5, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'none', series: [{ y: '=Data!$C$1:$C$4', x: '=Data!$B$1:$B$4', xLevels: '=Data!$A$1:$B$4' }] } as unknown as Chart;
    wb.build(() => { [['Pd', 'dry', '1'], ['', 'wet', '2'], ['Ni', 'dry', '3'], ['', 'wet', '5']].forEach((row, r) => row.forEach((t, c) => { if (t) wb.sheet.setInput(r, c, t); })); wb.sheet.setCharts([box]); });
    const f = await saved(wb);
    // (such a file gave Excel the inner labels alone, and didn't say so)
    edit(f, 'xl/charts/chartEx1.xml', (t) => t.replace(/(<cx:strDim type="cat"><cx:f>)[^<]*(<\/cx:f><cx:lvl .*?<\/cx:lvl>)<cx:lvl .*?<\/cx:lvl>/g, '$1Data!$$B$$1:$$B$$4$2'));
    edit(f, Object.keys(f).find((k) => k.startsWith('customXml/') && strFromU8(f[k]).includes('boxLevels'))!, (t) => t.replace(/,(&quot;|")boxLevels\1:\[\d+\]/, ''));
    const next = (c: string) => String.fromCharCode(c.charCodeAt(0) + 1);
    edit(f, S1, (t) => t.replace(/<cols>.*?<\/cols>/, '').replace(/ r="([A-C])(\d+)"/g, (_m, c: string, r: string) => ` r="${next(c)}${r}"`));
    edit(f, 'xl/charts/chartEx1.xml', (t) => t.replace(/\$([A-C])\$/g, (_m, c: string) => `$${next(c)}$`));
    edit(f, 'xl/workbook.xml', (t) => t.replace(/(<definedName name="_ChemIllustrator_Grid"[^>]*>)([^<]*)/, (_m, open: string, g: string) => open + g.replace(/\$([A-Z]):\$([A-Z])\b/g, (_x, c: string) => `$${next(c)}:$${next(c)}`)));
    expect((await reopen(f)).book.sheet.charts[0].series[0].xLevels?.replace(/\$/g, '')).toBe('=Data!B1:C4');
  });
  it("the Normal style's font follows a change of theme", async () => {
    const f = await saved(new Workbook(['Data']));
    edit(f, 'xl/styles.xml', (t) => t.replace(/<font>.*?<\/font>/, '<font><b/><outline/><sz val="14"/><color theme="4"/><name val="Cambria"/><family val="1"/><scheme val="major"/></font>'));
    const { book } = await reopen(f);
    const kept = strFromU8((await saved(book))['xl/styles.xml']);
    expect(kept).toContain('<color theme="4"/>');
    book.build(() => book.setTheme(WORKBOOK_THEMES[2]));
    const first = /<font>.*?<\/font>/.exec(strFromU8((await saved(book))['xl/styles.xml']))![0];
    expect(first).toContain('<outline/>');
    expect(first).not.toMatch(/theme="4"|scheme/);
  });
  it('a picture at a fixed place is over a cell of the sheet, however far or wrong the place', () => {
    const at = (x: number, y: number) => structurePictures(new DOMParser().parseFromString(`<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:absoluteAnchor><xdr:pos x="${x * 9525}" y="${y * 9525}"/><xdr:ext cx="95250" cy="95250"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Structure B2"/></xdr:nvPicPr></xdr:pic></xdr:absoluteAnchor></xdr:wsDr>`, 'application/xml'), () => 64, () => 20).get('B2');
    expect(at(130, 65)).toEqual({ r: 3, c: 2 });
    expect(at(-50, -50)).toEqual({ r: 0, c: 0 });
    expect(at(0, 30000 * 20 + 1)).toEqual({ r: 30000, c: 0 });
    expect(at(20000 * 64, 0)).toEqual({ r: 0, c: MAX_COLS - 1 });
    // (the sheet's rows are measured once for all of a drawing's pictures, not once for each)
    let asked = 0;
    const many = '<xdr:absoluteAnchor><xdr:pos x="0" y="99999999999999"/><xdr:ext cx="95250" cy="95250"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Structure B2"/></xdr:nvPicPr></xdr:pic></xdr:absoluteAnchor>'.repeat(20);
    structurePictures(new DOMParser().parseFromString(`<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing">${many}</xdr:wsDr>`, 'application/xml'), () => 64, () => { asked++; return 20; });
    expect(asked).toBeLessThan(2 * MAX_ROWS);
  });
  it('pictures in cells whose parts are named in another case are kept when another one goes', () => {
    const RD = 'http://schemas.microsoft.com/office/spreadsheetml/2017/richdata', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', TYPE = 'http://schemas.microsoft.com/office/2017/06/relationships';
    const rel = 'xl/richData/richValueRel.xml', media = (n: number) => `xl/media/image${n}.png`;
    const rich: RichValues = {
      trees: [
        { from: 'main', type: `${TYPE}/rdRichValue`, path: 'xl/richData/rdrichvalue.xml', rels: [], parts: [{ path: 'xl/richData/rdrichvalue.xml', xml: `<rvData xmlns="${RD}" count="2"><rv s="0"><v>0</v></rv><rv s="0"><v>1</v></rv></rvData>` }] },
        { from: 'main', type: `${TYPE}/rdRichValueStructure`, path: 'xl/richData/rdrichvaluestructure.xml', rels: [], parts: [{ path: 'xl/richData/rdrichvaluestructure.xml', xml: `<rvStructures xmlns="${RD}" count="1"><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/></s></rvStructures>` }] },
        {
          from: 'main', type: `${TYPE}/richValueRel`, path: rel,
          rels: [1, 2].map((n) => ({ from: rel, type: `${REL}/image`, target: media(n).replace('image', 'Image'), external: false, id: `rId${n}` })) as never,
          parts: [{ path: rel, xml: `<richValueRels xmlns="${RD}" xmlns:r="${REL}"><rel r:id="rId1"/><rel r:id="rId2"/></richValueRels>` }, { path: media(1), data: 'data:image/png;base64,AAAA' }, { path: media(2), data: 'data:image/png;base64,BBBB' }] as never,
        },
      ],
      metadata: { types: [{ name: 'XLRICHVALUE', type: '<metadataType name="XLRICHVALUE"/>', future: `<futureMetadata name="XLRICHVALUE" count="2" xmlns:xlrd="${RD}">${[0, 1].map((i) => `<bk><extLst><ext><xlrd:rvb i="${i}"/></ext></extLst></bk>`).join('')}</futureMetadata>` }], blocks: [[['XLRICHVALUE', 0]], [['XLRICHVALUE', 1]]] },
    };
    const out = pruneRichValues(rich, new Set([2]))!;
    expect(out.rich.trees[2].parts.map((p) => p.path)).toEqual([rel, media(2)]);
    expect(out.rich.trees[2].rels.map((r) => r.id)).toEqual(['rId2']);
    for (const r of rich.trees[2].rels) r.from = rel.replace('xl/', 'XL/');
    expect(pruneRichValues(rich, new Set([2]))!.rich.trees[2].rels.map((r) => r.id)).toEqual(['rId2']);
  });
});
