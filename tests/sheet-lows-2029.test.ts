// @vitest-environment jsdom
//
// Low-severity Spreadsheet bugs left by two earlier batches (batch 2029). Every file is built here: written by Chemweave
// and changed as Excel changes it, or laid out as the standards describe (ECMA-376 Part 1; OpenDocument 1.3 Part 3;
// [MS-XLS]). The numbers are made up.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { isError } from '../src/sheet/values';
import { formulaRefs, normalizeFormula, shiftFormula } from '../src/sheet/formula';
import { makeStructure, Workbook, type Sheet } from '../src/sheet/workbook';
import { readDate } from '../src/sheet/validation';
import { dateSerial } from '../src/sheet/dates';
import { pasteSpecial } from '../src/sheet/data-tools';
import { movingAverage } from '../src/sheet/analysis-tools';
import type { KpiTile } from '../src/sheet/dashboard';
import { newTable } from '../src/sheet/table-styles';
import { cellFinder } from '../src/io/xlsx-print';
import { readOds } from '../src/io/ods';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { DashboardView, type DashHost } from '../src/ui/dashboard-view';
import { printSheet } from '../src/ui/sheet-print';
import { rowCount, rowsShow } from '../src/ui/sheet-data-ui';

const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const drawing = () => makeStructure({ atoms: [{ id: 1, x: 0, y: 0, element: 'O' }], bonds: [], arrows: [], shapes: [], captions: [] } as never);
const sheetOf = (rows: string[][], names = ['Sheet1']): { wb: Workbook; s: Sheet } => {
  const wb = new Workbook(names), s = wb.sheets[0];
  wb.edit('Type', () => rows.forEach((row, r) => row.forEach((x, c) => { if (x) s.setInput(r, c, x); })));
  return { wb, s };
};
const said = (v: unknown) => (isError(v as never) ? (v as { code: string }).code : v);

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Spreadsheet formulas', () => {
  /** What a formula in D1 gives, beside A1:A3 holding 1, an error and 3. */
  const of = (f: string, name?: { name: string; formula: string }) => {
    const { wb, s } = sheetOf([['1'], ['=1/0'], ['3']]);
    if (name) wb.edit('Name', () => wb.setNames([name] as never));
    wb.edit('Formula', () => s.setInput(0, 3, f));
    return said(s.value(0, 3));
  };
  it('ROWS, COLUMNS and COUNTBLANK over a sheet that is not there give #REF!, however it is named', () => {
    for (const fn of ['ROWS', 'COLUMNS', 'COUNTBLANK']) {
      for (const a of ['Gone!A1:A5', 'INDIRECT("Gone!A1:A5")', 'INDIRECT("Gone!A1")', 'OFFSET(Gone!A1,1,0)', 'IF(TRUE,Gone!A1:A5)', 'CHOOSE(1,Gone!A1)']) {
        expect(of(`=${fn}(${a})`), `${fn}(${a})`).toBe('#REF!');
      }
      expect(of(`=${fn}(Bad)`, { name: 'Bad', formula: '=Gone!$A$1:$A$5' }), fn).toBe('#REF!');
    }
  });
  it('ROWS and COLUMNS give the error of what is no reference', () => {
    expect(of('=ROWS(1/0)')).toBe('#DIV/0!');
    expect(of('=ROWS(NoSuchName)')).toBe('#NAME?');
    expect(of('=COLUMNS(SQRT(-1))')).toBe('#NUM!');
    expect(of('=ROWS(#REF!)')).toBe('#REF!');
  });
  it('a cell that holds an error is still one row, one column and no empty cell', () => {
    for (const a of ['A2', 'INDIRECT("A2")', 'OFFSET(A1,1,0)', 'IF(TRUE,A2)', 'INDEX(A1:A3,2)']) {
      expect([of(`=ROWS(${a})`), of(`=COLUMNS(${a})`), of(`=COUNTBLANK(${a})`)], a).toEqual([1, 1, 0]);
    }
    expect(of('=ROWS(One)', { name: 'One', formula: '=Sheet1!$A$2' })).toBe(1);
    expect(of('=LET(x,A2,ROWS(x))')).toBe(1);
    for (const formula of ['=OFFSET(Sheet1!$A$1,1,0)', '=INDEX(Sheet1!$A$1:$A$3,2)', '=IF(TRUE,Sheet1!$A$2)']) expect(of('=ROWS(Dyn)', { name: 'Dyn', formula }), formula).toBe(1);
    for (const f of ['=LET(x,OFFSET(A1,1,0),ROWS(x))', '=LET(f,LAMBDA(x,ROWS(x)),f(A2))', '=ROWS(@A2)']) expect(of(f), f).toBe(1);
    expect(of('=ROWS(A1:A3)')).toBe(3);
  });
  it('a cell that names a missing sheet is a cell for the formulas that read it', () => {
    const { wb, s } = sheetOf([['=Gone!B2']]);
    const forms = ['IF(TRUE,A1)', 'INDEX(A1:A2,1)', 'CHOOSE(1,A1)', 'LET(x,A1,x)', 'INDIRECT("A1")'];
    wb.edit('Formulas', () => forms.forEach((a, r) => { s.setInput(r, 3, `=ROWS(${a})`); s.setInput(r, 4, `=COUNTBLANK(${a})`); }));
    forms.forEach((a, r) => expect([s.value(r, 3), s.value(r, 4)], a).toEqual([1, 0]));
    expect(said(s.value(0, 0))).toBe('#REF!');
  });
  it('reads whole rows', () => {
    const { wb, s } = sheetOf([['1', '2'], ['3', '', '4'], [], ['=SUM(1:1)', '=SUM($1:2)', '=ROW(Sheet1!2:2)', '=ROWS(1:2)', '=COLUMNS(2:2)']]);
    expect([0, 1, 2, 3, 4].map((c) => s.value(3, c))).toEqual([3, 10, 2, 2, MAX_COLS]);
    // copied down, the rows move but for those with a $; copied across, they stay
    expect(shiftFormula('=SUM($1:2)', 1, 5)).toBe('=SUM($1:3)');
    expect(shiftFormula('=SUM(1:1)', -1, 0)).toBe('=SUM(#REF!)');
    expect(normalizeFormula('=sum(Sheet1!3:$4)')).toBe('=SUM(Sheet1!3:$4)');
    wb.edit('Insert', () => s.insertRows(0));
    expect(s.cell(4, 0)?.input).toBe('=SUM(2:2)');
    wb.edit('Insert', () => s.insertCols(0));
    expect([s.cell(4, 1)?.input, s.value(4, 1)]).toEqual(['=SUM(2:2)', 3]);
    wb.edit('Delete', () => s.deleteCols(0, 2));
    expect([s.cell(4, 0)?.input, s.value(4, 0)]).toEqual(['=SUM($2:3)', 6]);
  });
  it('whole rows are read only within the sheet', () => {
    expect(formulaRefs('=SUM(0:3)')).toEqual([]);
    expect(formulaRefs(`=SUM(1:${MAX_ROWS + 1})`)).toEqual([]);
    expect(formulaRefs(`=SUM(1:${MAX_ROWS})`)).toHaveLength(1);
  });
  it('whole rows keep their form in an .xlsx file', async () => {
    const { wb } = sheetOf([['1', '2'], [], ['=SUM(1:1)']]);
    const f = unzipSync(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null }));
    expect(strFromU8(f['xl/worksheets/sheet1.xml'])).toContain('SUM(1:1)</f>');
    const s = (await readXlsx(zipSync(f))).book.sheet;
    expect([s.cell(2, 0)?.input, s.value(2, 0)]).toEqual(['=SUM(1:1)', 3]);
  });
  it('February 29 with no year is a date limit in a leap year', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2028, 4, 1) });
    for (const t of ['Feb 29', '29 Feb', '29-Feb', 'Feb-29', 'Feb29', 'February 29']) expect(readDate(t), t).toBe(dateSerial(2028, 2, 29));
    expect(readDate('Feb 30')).toBeNull();
    vi.setSystemTime(new Date(2027, 4, 1));
    expect(readDate('Feb 29')).toBeNull();
    expect(readDate('Feb 28')).toBe(dateSerial(2027, 2, 28));
    // (a month and year, and a whole date, as before)
    expect(readDate('Feb 2028')).toBe(dateSerial(2028, 2, 1));
    expect(readDate('Feb 29, 2028')).toBe(dateSerial(2028, 2, 29));
  });
  it('clearing a picture placed in a Data Table brings the result back', () => {
    const { wb, s } = sheetOf([['', '1'], [], ['', '=B1*10'], ['1'], ['2'], ['3']]);
    wb.edit('Data Table', () => s.setDataTables([{ id: 1, ref: R(3, 1, 5, 1), colInput: '=$B$1' }]));
    expect(s.value(4, 1)).toBe(20);
    wb.edit('Picture', () => s.setCell(4, 1, { rich: { vm: 1 } } as never));
    // (the value tried changes while the picture is in the result's place)
    wb.edit('Type', () => s.setInput(4, 0, '7'));
    wb.edit('Clear', () => s.clear(R(4, 1), 'all'));
    expect(s.value(4, 1)).toBe(70);
  });
});

describe('Property columns', () => {
  const column = (rows: string[][]) => {
    const { wb, s } = sheetOf(rows);
    wb.edit('Column', () => s.setColDef(1, { formula: '=A1*2', firstRow: 0 } as never));
    return { wb, s };
  };
  it("Fill gives a cell back to the column when another column filled with it makes the sheet that long", () => {
    const { wb, s } = column([['1', '', '7'], ['2', '', '8']]);
    wb.edit('Typed', () => { s.setInput(2, 1, '99'); });
    wb.edit('Fill', () => s.fill(R(1, 1, 1, 2), R(1, 1, 2, 2), true));
    expect([s.cell(2, 1)?.input, s.value(2, 1), s.value(2, 2)]).toEqual([undefined, 0, 9]);
    wb.undo();
    expect(s.value(2, 1)).toBe(99);
  });
  it('Fill counts a structure below as data', () => {
    const { wb, s } = column([['1'], ['2'], ['3']]);
    wb.edit('Typed', () => { s.setInput(2, 1, '99'); s.setInput(3, 1, '98'); s.setCell(5, 1, { structure: drawing() }); });
    wb.edit('Fill', () => s.fill(R(1, 1), R(1, 1, 3, 1)));
    expect([s.cell(2, 1)?.input, s.cell(3, 1)?.input]).toEqual([undefined, undefined]);
    expect([s.value(2, 1), s.value(3, 1)]).toEqual([6, 0]);
  });
  it("Paste of the column's own formula over a typed cell gives the cell back to the column", () => {
    const { wb, s } = column([['1'], ['2'], ['3']]);
    wb.edit('Typed', () => { s.setInput(2, 1, '99'); s.setInput(6, 1, '5'); });
    const block = s.copy(R(0, 1));
    wb.edit('Paste', () => s.paste({ row: 2, col: 1 }, block));
    expect(s.cell(2, 1)?.input).toBeUndefined();
    wb.edit('Formula', () => s.setColDef(1, { formula: '=A1*3', firstRow: 0 } as never));
    expect(s.value(2, 1)).toBe(9);
    // (below everything else the column does not reach: the pasted cell keeps the formula)
    wb.edit('Paste', () => s.paste({ row: 6, col: 1 }, s.copy(R(0, 1))));
    expect(s.cell(6, 1)?.input).toBe('=A7*3');
  });
  it('Paste Special gives the cell back too, but not with an operation or as a value', () => {
    for (const [o, own] of [[{ what: 'all' }, undefined], [{ what: 'formulas' }, undefined], [{ what: 'values' }, '2'], [{ what: 'all', op: 'add' }, '=99+(A3*2)']] as const) {
      const { wb, s } = column([['1'], ['2'], ['3']]);
      wb.edit('Typed', () => { s.setInput(2, 1, '99'); });
      wb.edit('Paste', () => pasteSpecial(s, { row: 2, col: 1 }, s.copy(R(0, 1)), { op: 'none', skipBlanks: false, transpose: false, ...o } as never));
      expect(s.cell(2, 1)?.input, JSON.stringify(o)).toBe(own);
    }
  });
  it('the same formula typed by hand, or moved, stays the cell\'s own', () => {
    const { wb, s } = column([['1'], ['2'], ['3'], ['4']]);
    wb.edit('Typed', () => { s.setInput(1, 1, '=A2*2'); s.setInput(2, 1, '99'); });
    wb.edit('Paste', () => s.paste({ row: 2, col: 1 }, s.copy(R(1, 1))));
    expect(s.cell(2, 1)?.input).toBe('=A3*2');
  });
  it('Paste into many typed cells at once gives them all back, in one step', async () => {
    let held: { own?: string; text?: string } = {};
    const { mode, wb } = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { held = { own, text }; }, readCells: async () => held });
    const s = wb.sheet;
    wb.edit('Fill', () => { for (let r = 0; r < 6; r++) { s.setInput(r, 0, String(r + 1)); if (r) s.setInput(r, 1, '99'); } s.setColDef(1, { formula: '=A1*2', firstRow: 0 } as never); });
    mode.view.select(R(0, 1), { r: 0, c: 1 });
    await mode.copy();
    mode.view.select(R(1, 1, 5, 1), { r: 1, c: 1 });
    await mode.paste(null);
    settleFrames();
    expect([1, 2, 3, 4, 5].map((r) => [s.cell(r, 1)?.input, s.value(r, 1)])).toEqual([4, 6, 8, 10, 12].map((v) => [undefined, v]));
    wb.undo();
    expect(s.value(3, 1)).toBe(99);
  });
});

describe('Spreadsheet windows', () => {
  it("Merge and Center says so when the corner's link gives way to another cell's", () => {
    for (const [corner, other, warns] of [['https://a.example', 'https://b.example', true], [undefined, 'https://b.example', false], ['https://a.example', undefined, false]] as const) {
      const { mode, wb, flashes, priv } = rig();
      wb.edit('Type', () => { if (corner) wb.sheet.setCell(0, 0, { link: corner }); wb.sheet.setCell(0, 1, { input: '5', ...(other ? { link: other } : {}) }); });
      mode.view.select(R(0, 0, 0, 1));
      priv.mergeCells();
      expect(flashes.some((x) => x.includes('keeps only one link')), `${corner} ${other}`).toBe(warns);
    }
  });
  it('Home and Ctrl+Home go to the first cell shown', () => {
    const { mode, wb } = rig();
    const v = mode.view as unknown as { scroller: HTMLElement };
    wb.edit('Hide', () => { wb.sheet.setColHidden(0, true); wb.sheet.setColHidden(1, true); wb.sheet.setRowHidden(0, true); });
    const home = (o: KeyboardEventInit) => { v.scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true, ...o })); settleFrames(); };
    mode.view.selectCell(5, 6);
    home({});
    expect(mode.view.sel.active).toEqual({ r: 5, c: 2 });
    mode.view.selectCell(5, 6);
    home({ ctrlKey: true });
    expect(mode.view.sel.active).toEqual({ r: 1, c: 2 });
    mode.view.selectCell(5, 6);
    home({ shiftKey: true });
    expect(mode.view.sel.range).toEqual(R(5, 2, 5, 6));
    mode.view.selectCell(5, 6);
    home({ ctrlKey: true, shiftKey: true });
    expect(mode.view.sel.range).toEqual(R(1, 2, 5, 6));
  });
  it('Replace names the sheet of the cell it changed when the next match is on another', () => {
    const { mode, wb, priv } = rig(['One', 'Two']);
    wb.edit('Type', () => { wb.sheets[0].setInput(0, 0, '3'); wb.sheets[1].setInput(2, 1, '3'); });
    mode.view.selectCell(0, 0);
    const ui = priv.data as { lastFind: Record<string, unknown>; replaceOne(s: HTMLElement): boolean };
    Object.assign(ui.lastFind, { text: '3', replace: '1', within: 'workbook' });
    const status = document.createElement('p');
    expect(ui.replaceOne(status)).toBe(true);
    expect(status.textContent).toBe('Replaced in A1 on One. 1 found. On Two: B3');
  });
  it('one row is said as one', () => {
    expect([rowCount(1), rowCount(2)]).toEqual(['1 row', '2 rows']);
    expect([rowsShow(1, 1), rowsShow(0, 1), rowsShow(1, 5)]).toEqual(['1 of 1 row shows.', '0 of 1 row shows.', '1 of 5 rows show.']);
    const wb = new Workbook(['Data', 'Dash']);
    wb.edit('Fill', () => { wb.sheets[0].setInput(0, 0, 'Score'); wb.sheets[0].setInput(1, 0, '4'); wb.sheets[0].setTables([{ ...newTable(R(0, 0, 1, 0), []), name: 'T1' }]); });
    const tile: KpiTile = { id: 1, kind: 'kpi', x: 0, y: 0, w: 3, h: 2, source: { table: 'T1' }, column: 'Score', agg: 'average' };
    const body = document.createElement('div');
    const view = new DashboardView(document.createElement('div'), { wb } as unknown as DashHost);
    (view as unknown as { kpiTile(t: KpiTile, h: HTMLElement, b: HTMLElement, m: unknown): void }).kpiTile(tile, document.createElement('div'), body, new Map());
    expect(body.querySelector('.dash-sub')?.textContent).toMatch(/^1 row of T1/);
  });
  it('Moving Average refuses an interval that is no whole number', () => {
    expect(movingAverage(['A1', 'A2', 'A3'], 2.5, false)).toMatch(/whole number/);
    expect(movingAverage(['A1', 'A2', 'A3'], 1, false)).toMatch(/whole number, 2 or more/);
    expect(movingAverage(['A1', 'A2', 'A3'], 2, false)).toBeTypeOf('object');
  });
  it('a printed page counts its title rows only where it repeats them', () => {
    const { wb, s } = sheetOf(Array.from({ length: 120 }, (_, r) => [String(r + 1)]));
    const deps = { cellHtml: () => ({ attrs: '', body: '' }), rowHeight: () => 20 } as never;
    const cells = (titles: boolean) => {
      wb.edit('Titles', () => s.setPageSetup((titles ? { titleRows: [0, 1] } : {}) as never));
      const p = printSheet(wb, s, deps, {} as never)!;
      return p.cells(0);
    };
    expect(cells(true)).toBe(cells(false));
  });
});

// ---------------------------------------------------------------- files

const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)];
const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
/** An Excel 97 workbook of one sheet, "Data", with these records. */
function xls(sheet: number[]): Uint8Array {
  const bof = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
  const globals = (at: number) => [...bof(5), ...rec(0x0085, [...u32(at), 0, 0, 4, 0, ...[...'Data'].map((c) => c.charCodeAt(0))]), ...rec(0x000a, [])];
  return writeCfb([['Workbook', Uint8Array.from([...globals(globals(0).length), ...bof(0x10), ...sheet, ...rec(0x000a, [])])]]);
}
const ROW = (r: number, height: number, flags: number) => rec(0x0208, [...u16(r), ...u16(0), ...u16(1), ...u16(height), ...u16(0), ...u16(0), ...u16(flags), ...u16(0)]);

describe('Spreadsheet files', () => {
  it('.xls: rows hidden by hand under filter arrows that hide nothing are not called hidden by the filter', () => {
    const arrows = rec(0x009d, u16(1)), on = rec(0x009b, []);
    const says = (...x: number[][]) => readXls(xls(x.flat())).warnings.join(' ');
    expect(says(arrows, ROW(1, 300, 0x20))).toContain('The filter on "Data" was left out.');
    expect(says(arrows, ROW(1, 300, 0x20))).not.toContain('hidden by a filter');
    expect(says(on, arrows, ROW(1, 300, 0x20))).toContain('Rows hidden by a filter on "Data" stay hidden');
  });
  it('.xls: rows with no record of their own are hidden where the sheet says so, and stay so when saved', async () => {
    // DEFAULTROWHEIGHT ([MS-XLS] 2.4.87): the flags (2: rows hidden unless they say otherwise), then the height
    const s = readXls(xls([...rec(0x0225, [...u16(2), ...u16(300)]), ...ROW(0, 300, 0), ...ROW(3, 300, 0)])).book;
    expect([0, 1, 2, 3].map((r) => s.sheet.hiddenRows.has(r))).toEqual([false, true, true, false]);
    // (a row whose cells have no record of the row itself shows)
    const NUMBER = rec(0x0203, [...u16(2), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, 0, 0xf0, 0x3f]);
    expect([...readXls(xls([...rec(0x0225, [...u16(2), ...u16(300)]), ...ROW(0, 300, 0), ...NUMBER, ...ROW(3, 300, 0)])).book.sheet.hiddenRows.keys()]).toEqual([1]);
    expect(s.sheet.fileRowHeight).toEqual({ pt: 15, zero: true });
    const f = unzipSync(await writeXlsx(s, { box: () => ({ w: 60, h: 40 }), picture: async () => null }));
    expect(strFromU8(f['xl/worksheets/sheet1.xml'])).toContain('zeroHeight="1"');
    expect(readXls(xls([...rec(0x0225, [...u16(0), ...u16(300)]), ...ROW(3, 300, 0)])).book.sheet.hiddenRows.size).toBe(0);
  });
  it('.ods: a row of no height is hidden unless its height is fitted', () => {
    const NS = ['office', 'table', 'text', 'style'].map((k) => `xmlns:${k}="urn:oasis:names:tc:opendocument:xmlns:${k}:1.0"`).join(' ');
    const style = (n: string, more: string) => `<style:style style:name="${n}" style:family="table-row"><style:table-row-properties style:row-height="0cm"${more}/></style:style>`;
    const row = (n: string) => `<table:table-row table:style-name="${n}"><table:table-cell office:value-type="string"><text:p>x</text:p></table:table-cell></table:table-row>`;
    const file = zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
      'content.xml': strToU8(`<office:document-content ${NS}><office:automatic-styles>${style('a', '')}${style('b', ' style:use-optimal-row-height="true"')}${style('c', ' style:use-optimal-row-height="false"')}</office:automatic-styles><office:body><office:spreadsheet><table:table table:name="Sheet1">${row('a')}${row('b')}${row('c')}</table:table></office:spreadsheet></office:body></office:document-content>`),
    });
    const s = readOds(file).book.sheet;
    expect([0, 1, 2].map((r) => s.hiddenRows.has(r))).toEqual([true, false, true]);
  });
  it('.xlsx: the cells after a shared formula whose first cell has a damaged name keep their formulas', async () => {
    const { wb } = sheetOf([['1', '=A1*2'], ['2', '=A2*2'], ['3', '=A3*2']]);
    const f = Object.fromEntries(Object.entries(unzipSync(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null }))).map(([k, v]) => [k, new Uint8Array(v)]));
    const open = async (block: string) => {
      const g = { ...f, 'customXml/item1.xml': strToU8('<other/>') };
      const was = strFromU8(f['xl/worksheets/sheet1.xml']);
      let n = 0;
      g['xl/worksheets/sheet1.xml'] = strToU8(was.replace(/<f>[^<]*<\/f>/g, () => (n++ ? '<f t="shared" si="0"/>' : `<f t="shared" si="0" ref="${block}">A1*2</f>`)).replace('r="B1"', 'r="XFE1"'));
      const s = (await readXlsx(zipSync(g))).book.sheet;
      return [0, 1, 2].map((r) => s.cell(r, 1)?.input);
    };
    expect(await open('B1:B3')).toEqual([undefined, '=A2*2', '=A3*2']);
    // (a block of several columns doesn't say which the first cell was in)
    expect(await open('B1:C3')).toEqual([undefined, '4', '6']);
  });
  it('a place past the end of the sheet is held at the end of its last cell', () => {
    const at = cellFinder(() => 64, () => 20).cell(1e12, 1e12);
    expect(at).toEqual({ row: MAX_ROWS - 1, col: MAX_COLS - 1, dx: 64, dy: 20 });
    expect(cellFinder(() => 64, () => 20).cell(70, 45)).toEqual({ row: 2, col: 1, dx: 6, dy: 5 });
  });
});
