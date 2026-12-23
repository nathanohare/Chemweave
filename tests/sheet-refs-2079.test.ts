// @vitest-environment jsdom
//
// References in the Spreadsheet, and Excel files: lows left by the batches before (2079, 2062, 2063). Every file is built
// here ([MS-XLS] 2.5.198.27 PtgArea; ECMA-376 Part 1, 18.2.5 definedName). The numbers are made up.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { rig, stubBrowser } from './review-batch12-harness';
import { keyOf, MAX_COLS, MAX_ROWS, typedRange } from '../src/sheet/refs';
import { isError } from '../src/sheet/values';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { goToSpecial } from '../src/sheet/data-tools';
import { newTable } from '../src/sheet/table-styles';
import { newDashboard, type Dashboard } from '../src/sheet/dashboard';
import { formulaText } from '../src/io/xls';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { fileValues, keepFileValues } from '../src/io/xlsx-cached';
import { parseRanges } from '../src/ui/sheet-format-ui';

const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const said = (v: unknown) => (isError(v as never) ? (v as { code: string }).code : v);
/** Three rows: 1 and 10, 1 and 20, 1 and 40. */
const book = (): { wb: Workbook; s: Sheet } => {
  const wb = new Workbook(['Sheet1']), s = wb.sheet;
  wb.edit('Type', () => [['1', '10'], ['1', '20'], ['1', '40']].forEach((row, r) => row.forEach((x, c) => s.setInput(r, c, x))));
  return { wb, s };
};
const of = (f: string, b = book()) => { b.wb.edit('Formula', () => b.s.setInput(0, 4, f)); return said(b.s.value(0, 4)); };

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('SUMIF and its sum range', () => {
  it('starts at the one cell INDEX, IF, CHOOSE or @ gives', () => {
    for (const a of ['INDEX(B1,1,1)', 'INDEX(B1,1)', 'IF(TRUE,B1)', 'IF(FALSE,A1,B1)', 'CHOOSE(2,A1,B1)', 'IF(TRUE,OFFSET(B1,0,0))', '@B1', '@INDEX(B1,1,1)', '@OFFSET(B1,0,0)', 'INDEX(B1,,1)', 'INDEX(IF(TRUE,B1),1,1)', 'IFERROR(B1,C1)', 'IFNA(INDEX(B1,1),C1)', 'IFERROR(1/0,B1)']) {
      expect(of(`=SUMIF(A1:A3,1,${a})`), a).toBe(70);
      expect(of(`=AVERAGEIF(A1:A3,1,${a})`), a).toBeCloseTo(70 / 3);
    }
  });
  it('starts at the first cell of a row or column INDEX takes out of cells', () => {
    for (const a of ['INDEX(B1:C1,1,0)', 'INDEX(A1:C1,0,2)', 'INDEX(A1:B3,1,0)', 'INDEX(INDEX(A1:B3,0,2),1)']) expect(of(`=SUMIF(A1:A3,1,${a})`), a).toBe(a.includes('A1:B3,1') ? 3 : 70);
    // (a line of an array is no cells)
    expect(of('=SUMIF(A1:A3,1,INDEX({5,6;7,8},1,0))')).toBe(5);
  });
  it("gives INDEX's own error for a place outside its block", () => {
    expect(of('=SUMIF(A1:A3,1,INDEX(B1:B1,99,1))')).toBe('#REF!');
    expect(of('=SUMIF(A1:A3,1,INDEX(B1,99,1))')).toBe('#REF!');
    for (const x of ['INDEX(B1,1,1,2)', 'INDEX(B1:B3,1,1,2)', 'INDEX(B1,"x")']) expect(of(`=SUMIF(A1:A3,1,${x})`), x).toBe('#VALUE!');
    expect(of('=COUNTIF(INDEX(B1,99,1),10)')).toBe('#REF!');
    expect(of('=AVERAGEIF(A1:A3,1,INDEX(B1,1,2))')).toBe('#REF!');
  });
  it('a sum inside a sum inside a sum is calculated once', () => {
    for (const wrap of [(x: string) => `IF(${x}>0,B1)`, (x: string) => `INDEX(B1:B3,IF(${x}>0,1))`, (x: string) => `OFFSET(B1,IF(${x}>0,0),0)`, (x: string) => `IFERROR(IF(${x}>0,B1),B1)`]) {
      let f = 'SUMIF(A1:A3,1,B1)';
      for (let i = 0; i < 30; i++) f = `SUMIF(A1:A3,1,${wrap(f)})`;
      const t0 = performance.now();
      expect(of(`=${f}`)).toBe(70);
      // (calculated twice at each level, it would take years)
      expect(performance.now() - t0).toBeLessThan(5000);
    }
  });
  it('a data table that reads one waits for the data tables it comes to add', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    const type = (r: number, c: number, x: string) => wb.edit('Type', () => s.setInput(r, c, x));
    // B2:B3 is the later table (D2 times the 1 and 1 beside it); F7:F8, made first, reads the sum
    for (const [r, c, x] of [[0, 0, '1'], [1, 0, '1'], [2, 0, '1'], [4, 0, '1'], [0, 2, '1'], [1, 3, '10'], [0, 1, '=C1*D2'], [0, 4, '=SUMIF(IF(A5=1,A1:A1,A1:A3),1,B1)'], [5, 5, '=E1'], [6, 4, '1'], [7, 4, '2']] as const) type(r, c, x);
    // (other formulas, so that a change is followed through the cells it reaches, not the whole workbook)
    wb.edit('Type', () => { for (let r = 0; r < 12; r++) s.setInput(r, 8, `=${r}+1`); });
    wb.edit('Tables', () => s.setDataTables([{ id: 1, ref: R(6, 5, 7, 5), colInput: 'D2' }, { id: 2, ref: R(1, 1, 2, 1), colInput: 'C1' }]));
    expect([s.value(6, 5), s.value(7, 5)]).toEqual([1, 2]);
    type(4, 0, '2');
    type(1, 3, '20');
    expect([s.value(0, 4), s.value(6, 5), s.value(7, 5)]).toEqual([60, 41, 42]);
  });
  it('Precedents selects every cell it adds', () => {
    const b = book();
    of('=SUMIF(A1:A3,1,B1)', b);
    const cells = (goToSpecial(b.s, R(0, 4), { r: 0, c: 4 }, { kind: 'precedents' } as never) ?? []).reduce((n, x) => n + (x.r2 - x.r1 + 1) * (x.c2 - x.c1 + 1), 0);
    expect(cells).toBe(6);
  });
  it("a value kept from an Excel file goes once a cell it adds changes", () => {
    const b = book();
    of('=NOSUCHFUNCTION(SUMIF(A1:A3,1,B1))', b);
    keepFileValues(b.wb, new Map([[b.s, new Map([[keyOf(0, 4), { v: 70 }]])]]));
    const now = () => fileValues(b.wb)(b.s, keyOf(0, 4));
    expect(now()).toBe(70);
    b.wb.edit('Type', () => b.s.setInput(2, 1, '50'));
    expect(now()).toBeUndefined();
  });
  it('such a value goes for a sum range that is picked too, and stays when another cell changes', () => {
    for (const f of ['SUMIF(A1:A3,1,B1)', 'SUMIF(A1:A3,1,INDEX(B1,1,1))', 'SUMIF(A1:A3,1,IF(TRUE,B1,0))', 'AVERAGEIF(A1:A3,1,@B1)', 'SUMIF((A1,A2),1)+B3']) {
      const b = book();
      of(`=NOSUCHFUNCTION(${f})`, b);
      b.wb.edit('Type', () => b.s.setInput(8, 8, '1'));
      keepFileValues(b.wb, new Map([[b.s, new Map([[keyOf(0, 4), { v: 70 }]])]]));
      const now = () => fileValues(b.wb)(b.s, keyOf(0, 4));
      b.wb.edit('Type', () => b.s.setInput(8, 8, '2'));
      expect(now(), f).toBe(70);
      b.wb.edit('Type', () => b.s.setInput(2, 1, '50'));
      expect(now(), f).toBeUndefined();
    }
  });
});

describe('ROWS, COLUMNS and COUNTBLANK', () => {
  it("give a reference's own error inside other functions too", () => {
    const none = ['INDIRECT("Gone!A1")', 'INDIRECT("Gone!R1C1",FALSE)', 'INDIRECT("no cell")', 'INDIRECT("")', 'OFFSET(A1,-1,0)', 'OFFSET(A1,0,0,0,1)', 'INDEX(A1:A3,9)', '#REF!'];
    for (const fn of ['ROWS', 'COLUMNS', 'COUNTBLANK'])
      for (const x of none)
        for (const a of [x, `IF(TRUE,${x})`, `CHOOSE(1,${x})`, `LET(y,${x},y)`, `LET(y,1,${x})`, `IFNA(${x},1)`]) expect(of(`=${fn}(${a})`), `${fn}(${a})`).toBe('#REF!');
  });
  it("give it for a name whose formula makes one", () => {
    const b = book();
    b.wb.edit('Names', () => b.wb.setNames([{ name: 'Away', formula: 'INDIRECT("Gone!A1")' }, { name: 'Held', formula: 'INDIRECT("Sheet1!D1")' }]));
    b.wb.edit('Type', () => b.s.setInput(0, 3, '=INDIRECT("Gone!A1")'));
    for (const fn of ['ROWS', 'COLUMNS', 'COUNTBLANK']) expect([of(`=${fn}(Away)`, b), of(`=${fn}(LET(y,Away,y))`, b), of(`=${fn}(Held)`, b)], fn).toEqual(['#REF!', '#REF!', fn === 'COUNTBLANK' ? 0 : 1]);
  });
  it('still count a cell that holds such an error', () => {
    const b = book();
    b.wb.edit('Type', () => b.s.setInput(0, 3, '=INDIRECT("Gone!A1")'));
    for (const a of ['D1', 'IF(TRUE,D1)', 'LET(y,D1,y)', 'INDIRECT("D1")']) expect([of(`=ROWS(${a})`, b), of(`=COUNTBLANK(${a})`, b)], a).toEqual([1, 0]);
    // (and one an array puts there)
    b.wb.edit('Type', () => b.s.setInput(0, 7, '=IF({1;1},INDIRECT("no"),1)'));
    for (const a of ['H2', 'LET(y,H2,y)', 'IF(TRUE,H1)']) expect([said(b.s.value(1, 7)), of(`=ROWS(${a})`, b)], a).toEqual(['#REF!', 1]);
  });
});

describe('Whole columns and rows typed in a window', () => {
  it('are read as such', () => {
    expect(typedRange('$d:b')).toEqual(R(0, 1, MAX_ROWS - 1, 3));
    expect(typedRange(' 5:$3 ')).toEqual(R(2, 0, 4, MAX_COLS - 1));
    expect(typedRange('b2:$C$5')).toEqual(R(1, 1, 4, 2));
    for (const t of ['0:3', `1:${MAX_ROWS + 1}`, 'A:3', 'XFE:A', '3', 'B', '1:2:3', '']) expect(typedRange(t), t).toBeNull();
    expect(parseRanges('A:A, 2:3')).toEqual([R(0, 0, MAX_ROWS - 1, 0), R(1, 0, 2, MAX_COLS - 1)]);
  });
  it('the Name Box goes to them', () => {
    const { mode } = rig();
    (mode as unknown as { goTo(t: string): void }).goTo('3:5');
    expect((mode as unknown as { view: { sel: { range: unknown } } }).view.sel.range).toEqual(R(2, 0, 4, MAX_COLS - 1));
  });
});

describe('Merge and Center', () => {
  it('names the link that stays when neither cell has a value', () => {
    const { mode, wb, flashes, priv } = rig();
    wb.edit('Links', () => { wb.sheet.setCell(0, 0, { link: 'https://a.example' }); wb.sheet.setCell(0, 1, { link: 'https://b.example' }); });
    mode.view.select(R(0, 0, 0, 1));
    priv.mergeCells();
    expect(flashes.join(' ')).toContain('Merging keeps only the upper left link');
  });
});

describe('Excel files', () => {
  it('.xls: whole rows and columns in a formula stay whole', () => {
    const u16 = (v: number) => [v & 0xff, v >> 8], world = { sheetNames: ['Data'], xti: [{ first: 0, last: 0 }], names: [] } as never;
    const text = (t: number, r1: number, r2: number, c1: number, c2: number) => { const d = Uint8Array.from([t, ...(t === 0x3b ? u16(0) : []), ...u16(r1), ...u16(r2), ...u16(c1), ...u16(c2)]); return formulaText(d, 0, d.length, 9, 9, world); };
    // (the two high bits of a column: its row is relative, and its column)
    expect(text(0x25, 4, 6, 0x8000, 0x80ff)).toBe('5:7');
    expect(text(0x25, 4, 4, 0, 0xff)).toBe('$5:$5');
    expect(text(0x3b, 0, 65535, 0x4001, 0x4002)).toBe('Data!B:C');
    expect(text(0x25, 0, 65534, 0x4001, 0x4002)).toBe('B$1:C$65535');
    expect(text(0x25, 4, 4, 0, 0xfe)).toBe('$A$5:$IU$5');
    expect(text(0x25, 0, 65535, 0, 0xff)).toBe(`$1:$${MAX_ROWS}`);
  });

  const saved = async (wb: Workbook) => unzipSync(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null }));
  const WB = 'xl/workbook.xml';
  const edit = (f: Record<string, Uint8Array>, p: string, fn: (t: string) => string) => { f[p] = strToU8(fn(strFromU8(f[p]))); };
  /** Three sheets: a dashboard, its data, and another dashboard. */
  const withDashboards = async () => {
    const wb = new Workbook(['First', 'Data', 'Last']);
    const tiles = [{ id: 105, kind: 'table', x: 0, y: 0, w: 6, h: 5, source: { table: 'Runs' }, columns: ['Solvent', 'Yield'] }];
    wb.build(() => {
      const [first, data, last] = wb.sheets;
      [['Solvent', 'Yield'], ['THF', '72']].forEach((row, r) => row.forEach((t, c) => data.setInput(r, c, t)));
      data.setTables([{ ...newTable(R(0, 0, 1, 1), []), name: 'Runs' }]);
      for (const s of [first, last]) s.setDashboard({ ...newDashboard(), tiles } as Dashboard);
    });
    const f = await saved(wb);
    f['docProps/app.xml'] = strToU8('<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Excel</Application></Properties>');
    return f;
  };
  /** The sheet at this place deleted in Excel, with its hidden name, and a new one there with the same id. */
  const replaced = (f: Record<string, Uint8Array>, i: 0 | 2) => {
    edit(f, WB, (t) => t.replace(i ? /<definedName name="_ChemIllustrator_Grid" localSheetId="2".*?<\/definedName>/ : /<definedName name="_ChemIllustrator_Grid" localSheetId="0".*?<\/definedName>/, ''));
    f[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(NEW);
    delete f[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`];
  };
  const NEW = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData></worksheet>';
  const sheets = async (f: Record<string, Uint8Array>) => (await readXlsx(zipSync(f))).book.sheets.map((x) => [x.name, !!x.dashboard]);
  it("a new sheet with a deleted dashboard's name and id stays the new sheet", async () => {
    const f = await withDashboards();
    replaced(f, 2);
    expect(await sheets(f)).toEqual([['First', true], ['Data', false], ['Last', false]]);
    // (Document Inspector takes the hidden names off every sheet: those are the sheets they were)
    const g = await withDashboards();
    edit(g, WB, (t) => t.replace(/<definedName name="_ChemIllustrator_Grid".*?<\/definedName>/g, ''));
    expect(await sheets(g)).toEqual([['First', true], ['Data', false], ['Last', true]]);
  });
  it("a hidden name that says no sheet is not the first sheet's", async () => {
    const f = await withDashboards();
    replaced(f, 0);
    edit(f, WB, (t) => t.replace('name="First"', 'name="Notes"').replace('</definedNames>', '<definedName name="_ChemIllustrator_Grid" hidden="1">Data!$A$1</definedName></definedNames>'));
    const g = { ...f };
    expect(await sheets(f)).toEqual([['Notes', false], ['Data', false], ['Last', true]]);
    edit(g, WB, (t) => t.replace('Grid" hidden="1">Data', 'Grid" localSheetId="" hidden="1">Data'));
    expect(await sheets(g)).toEqual([['Notes', false], ['Data', false], ['Last', true]]);
  });
});
