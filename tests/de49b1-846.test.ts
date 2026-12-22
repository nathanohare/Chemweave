// @vitest-environment jsdom
// Excel, ODS and XLS files and Office charts: low-severity fixes (batch 846). Every file and
// workbook is built here, record by record or part by part; no file made by another program.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, cacheValues, type XlsxPictures, type ModelSheet } from '../src/io/xlsx';
import { readBlock } from '../src/io/xlsx-print';
import { restoreSheet, STILL } from '../src/io/xlsx-relocate';
import { keepFileValues, fileValues } from '../src/io/xlsx-cached';
import { readValidations } from '../src/io/xlsx-notes';
import { readCondFormats } from '../src/io/xlsx-format';
import { readChartXml } from '../src/io/xlsx-chart';
import { sameChartData, type Chart } from '../src/sheet/chart';
import { newValidation } from '../src/sheet/validation';
import { newCondFormat } from '../src/sheet/conditional';
import { keyOf, colOf, MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import type { KeptSheetOle } from '../src/io/xlsx-ole';

// ---------------------------------------------------------------- helpers

const plain: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const copyOf = (b: Uint8Array) => { const o = new Uint8Array(b.length); o.set(b); return o; };
const saved = async (wb: Workbook): Promise<Files> => { const f: Files = {}; for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, plain)))) f[k] = copyOf(v); return f; };
const text = (f: Files, name: string) => strFromU8(f[name]);
const reopen = (f: Files) => readXlsx(zipSync(f));
const dom = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml').documentElement;
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

// BIFF8 records ([MS-XLS] 2.4), as tests/review-fix-g2-xls.test.ts builds them
const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
const bytes = (t: string) => [...t].map((c) => c.charCodeAt(0));
const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const EOF = rec(0x000a, []);
const NUMBER = (r: number, c: number, v: number) => rec(0x0203, [...u16(r), ...u16(c), ...u16(0), ...f64(v)]);
const LABEL = (r: number, c: number, t: number[]) => rec(0x0204, [...u16(r), ...u16(c), ...u16(0), ...u16(t.length), 0, ...t]);
const BOUNDSHEET = (at: number, name: string) => rec(0x0085, [...u32(at), 0, 0, name.length, 0, ...bytes(name)]);
// a bold font (weight 700 at offset 6, [MS-XLS] 2.4.122) and a cell format using it (2.4.353)
const FONT_BOLD = rec(0x0031, [...u16(200), ...u16(0), ...u16(0x7fff), ...u16(700), ...u16(0), 0, 0, 0, 0, 0, ...bytes('Arial')]);
const XF_BOLD = rec(0x00e0, [...u16(0), ...u16(0), ...u16(0), 0x20, 0, ...Array(12).fill(0)]);

/** A workbook of one sheet, its cell records given (the globals with a bold format, xf 0). */
function xls(cells: number[]): Uint8Array {
  const sheet = [...BOF(0x0010), ...cells, ...EOF];
  const head = (at: number) => [...BOF(0x0005), ...FONT_BOLD, ...XF_BOLD, ...BOUNDSHEET(at, 'Data'), ...EOF];
  const globals = head(head(0).length);
  return writeCfb([['Workbook', new Uint8Array([...globals, ...sheet])]]);
}

// ---------------------------------------------------------------- 1. print ranges

describe('print ranges from a damaged file', () => {
  it('orders whole rows and whole columns typed backwards, and drops rows or columns outside the sheet', () => {
    expect(readBlock('$5:$3')).toEqual({ r1: 2, r2: 4, c1: 0, c2: MAX_COLS - 1 });
    expect(readBlock('$C:$A')).toEqual({ r1: 0, r2: MAX_ROWS - 1, c1: 0, c2: 2 });
    expect(readBlock('$0:$2')).toBeNull();
    expect(readBlock(`$1:$${MAX_ROWS + 1}`)).toBeNull();
    expect(readBlock('A0:B2')).toBeNull();
    expect(readBlock('$XFE:$XFE')).toBeNull();
    // (good blocks as before)
    expect(readBlock('$A$1:$D$20')).toEqual({ r1: 0, c1: 0, r2: 19, c2: 3 });
  });
});

// ---------------------------------------------------------------- 2. XLS records cut short

describe('XLS number records cut short', () => {
  it('skips a NUMBER too short for its value and a MULRK that names more columns than it holds, or a column past XFD', () => {
    const shortNumber = rec(0x0203, [...u16(0), ...u16(0), ...u16(0), 1, 2, 3, 4]);
    // one RK entry (xf, value 5 as an integer RK) but a last column of 40
    const mulrk = rec(0x00bd, [...u16(2), ...u16(0), ...u16(0), ...u32((5 << 2) | 2), ...u16(40)]);
    const { book } = readXls(xls([...shortNumber, ...NUMBER(1, 0, 42), ...mulrk, ...NUMBER(3, 20000, 7)]));
    const s = book.sheet;
    expect(s.cell(0, 0)?.input).toBeUndefined();
    expect(s.cell(1, 0)?.input).toBe('42');
    expect(s.cell(2, 0)?.input).toBe('5');
    expect(s.cell(2, 1)).toBeUndefined();
    expect([...s.cells.keys()].every((k) => colOf(k) < MAX_COLS)).toBe(true);
  });
});

// ---------------------------------------------------------------- 3. formatted empty XLS cells

describe('XLS formatted empty cells', () => {
  it('keep their formatting from BLANK and MULBLANK records', () => {
    const blank = rec(0x0201, [...u16(0), ...u16(0), ...u16(0)]);
    const mulblank = rec(0x00be, [...u16(1), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u16(2)]);
    const { book } = readXls(xls([...blank, ...mulblank]));
    const s = book.sheet;
    expect(s.cell(0, 0)?.style?.bold).toBe(true);
    for (const c of [0, 1, 2]) expect(s.cell(1, c)?.style?.bold).toBe(true);
    expect(s.cell(1, 0)?.input).toBeUndefined();
  });
});

// ---------------------------------------------------------------- 4. BIFF8 8-bit text

describe('XLS 8-bit text in a BIFF8 workbook', () => {
  it('is read as the low bytes of Unicode characters (Latin-1), not as windows-1252', () => {
    // [MS-XLS] 2.5.296: a compressed string's bytes are UTF-16 code units with the high byte 0; 0x93 is U+0093, 0xE9 is é
    const { book } = readXls(xls(LABEL(0, 0, [0x41, 0x93, 0xe9])));
    expect(book.sheet.cell(0, 0)?.input).toBe('A\u0093\u00e9');
  });
});

// ---------------------------------------------------------------- 5-7. kept values of formulas this program can't work out

describe('kept file values', () => {
  it("follow the sheet's own name, not a workbook name spelled the same", () => {
    const wb = new Workbook(['A', 'B', 'C']);
    const [a, b, c] = wb.sheets;
    wb.build(() => {
      wb.names.push({ name: 'Src', formula: '=C!$A$1' }, { name: 'Src', formula: '=B!$A$1', sheet: a });
      b.setInput(0, 0, '1'); c.setInput(0, 0, '1');
      a.setInput(0, 0, '=LENB(5)*Src');
    });
    const k = keyOf(0, 0);
    keepFileValues(wb, new Map([[a, new Map([[k, { v: 2 }]])]]));
    expect(fileValues(wb)(a, k)).toBe(2);
    wb.build(() => b.setInput(0, 0, '9'));
    expect(fileValues(wb)(a, k)).toBeUndefined();
  });

  it("follow every sheet of a 3-D reference ('B:C'!A1)", () => {
    const wb = new Workbook(['A', 'B', 'C']);
    const [a, b, c] = wb.sheets;
    wb.build(() => { b.setInput(0, 0, '1'); c.setInput(0, 0, '1'); a.setInput(0, 0, "=LENB(SUM('B:C'!A1))"); });
    const k = keyOf(0, 0);
    keepFileValues(wb, new Map([[a, new Map([[k, { v: 2 }]])]]));
    expect(fileValues(wb)(a, k)).toBe(2);
    wb.build(() => c.setInput(0, 0, '5'));
    expect(fileValues(wb)(a, k)).toBeUndefined();
  });

  it('follow a 3-D reference typed backwards or unquoted, as Excel writes it', () => {
    for (const ref of ["'C:B'!A1", 'B:C!A1']) {
      const wb = new Workbook(['A', 'B', 'C']);
      const [a, b, c] = wb.sheets;
      wb.build(() => { b.setInput(0, 0, '1'); c.setInput(0, 0, '1'); a.setInput(0, 0, `=LENB(SUM(${ref}))`); });
      const k = keyOf(0, 0);
      keepFileValues(wb, new Map([[a, new Map([[k, { v: 2 }]])]]));
      expect(fileValues(wb)(a, k)).toBe(2);
      wb.build(() => (ref.startsWith("'C") ? b : c).setInput(0, 0, '5'));
      expect(fileValues(wb)(a, k)).toBeUndefined();
    }
  });

  it('follow the whole block of a spill reference (A1#)', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => { s.setInput(0, 0, '=SEQUENCE(3)'); s.setInput(0, 1, '=LENB(A1#)'); });
    const k = keyOf(0, 1);
    keepFileValues(wb, new Map([[s, new Map([[k, { v: 3 }]])]]));
    expect(fileValues(wb)(s, k)).toBe(3);
    // (A1 still 1; the rest of its block changes)
    wb.build(() => s.setInput(0, 0, '=SEQUENCE(3,1,1,5)'));
    expect(s.values.get(keyOf(1, 0))).toBe(6);
    expect(fileValues(wb)(s, k)).toBeUndefined();
  });
});

// ---------------------------------------------------------------- 8-9. the hidden Lists sheet

describe('the hidden sheet that holds long drop-down lists', () => {
  const longItems = Array.from({ length: 60 }, (_, i) => `Reagent number ${i + 1}`).join(', ');

  it('is a sheet of the workbook once it was shown in Excel', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: longItems })]));
    const f = await saved(wb);
    expect(text(f, 'xl/workbook.xml')).toMatch(/name="Lists"[^>]*state="hidden"/);
    f['xl/workbook.xml'] = strToU8(text(f, 'xl/workbook.xml').replace(/(name="Lists"[^>]*) state="hidden"/, '$1'));
    const { book } = await reopen(f);
    expect(book.sheets.map((s) => s.name)).toEqual(['Sheet1', 'Lists']);
  });

  it("does not move the active sheet when Excel moved it before the workbook's own", async () => {
    const wb = new Workbook(['A', 'B', 'C']);
    wb.edit('v', () => wb.sheets[0].setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: longItems })]));
    const f = await saved(wb);
    let x = text(f, 'xl/workbook.xml');
    const lists = /<sheet [^>]*name="Lists"[^>]*\/>/.exec(x)![0];
    // (the Lists sheet first in the tab order, and sheet B, now the file's third tab, active)
    x = x.replace(lists, '').replace('<sheets>', `<sheets>${lists}`).replace(/activeTab="\d+"/, 'activeTab="2"');
    f['xl/workbook.xml'] = strToU8(x);
    const { book } = await reopen(f);
    expect(book.sheets.map((s) => s.name)).toEqual(['A', 'B', 'C']);
    expect(book.active).toBe(1);
  });
});

// ---------------------------------------------------------------- 10. mass-spectrum sticks

describe('scatter error bars of 100% with no caps', () => {
  const chartXml = (dir: string) => `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea>` +
    `<c:scatterChart><c:ser><c:idx val="0"/><c:order val="0"/><c:errBars><c:errDir val="y"/><c:errBarType val="${dir}"/><c:errValType val="percentage"/><c:noEndCap val="1"/><c:val val="100"/></c:errBars>` +
    `<c:xVal><c:numRef><c:f>Sheet1!$A$1:$A$3</c:f></c:numRef></c:xVal><c:yVal><c:numRef><c:f>Sheet1!$B$1:$B$3</c:f></c:numRef></c:yVal></c:ser><c:axId val="1"/><c:axId val="2"/></c:scatterChart>` +
    `<c:valAx><c:axId val="1"/><c:crossAx val="2"/></c:valAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
  it('are sticks to zero only when they run down (minus); plus bars stay error bars', () => {
    const minus = readChartXml(new DOMParser().parseFromString(chartXml('minus'), 'application/xml'), { row: 0, col: 0, dx: 0, dy: 0 }, 400, 300, 1);
    expect(minus?.chart.series[0].sticks).toBe(true);
    const plus = readChartXml(new DOMParser().parseFromString(chartXml('plus'), 'application/xml'), { row: 0, col: 0, dx: 0, dy: 0 }, 400, 300, 2);
    expect(plus?.chart.series[0].sticks).toBeUndefined();
    expect(plus?.chart.series[0].errors).toMatchObject({ kind: 'percent', value: 100, dir: 'plus' });
  });
});

// ---------------------------------------------------------------- 11-12. kept chart caches

describe("a kept Excel chart's caches", () => {
  it('end where a long block of rows ends, not at the sheet\'s last row', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => { s.setInput(0, 0, '1'); s.setInput(149999, 0, '2'); });
    const got = cacheValues(wb, s, 'S!$A$1:$A$100005', false, () => undefined);
    expect(got?.length).toBe(100005);
  });

  it('hold dates as a workbook counting from 1904 holds them', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.date1904 = true;
    // 45000 counted from 1900 is 2023-03-15; the 1904 system counts 1462 days fewer (ECMA-376 Part 1, 18.17.4.1)
    wb.build(() => { s.setCell(0, 0, { input: '45000', style: { numFmt: 'yyyy-mm-dd' } }); s.setInput(1, 0, '7'); });
    expect(cacheValues(wb, s, 'S!$A$1:$A$2', false, () => undefined)).toEqual([45000 - 1462, 7]);
  });
});

// ---------------------------------------------------------------- 13. chemistry formulas on a sheet renamed in Excel

describe('a chemistry formula naming its own sheet, the sheet renamed in Excel', () => {
  it('names the sheet as it is now', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.build(() => { s.setInput(0, 1, '2'); s.setInput(0, 0, '=MW("H2O")*Data!B1'); });
    const f = await saved(wb);
    // Excel renames the sheet and every formula and name that names it
    f['xl/workbook.xml'] = strToU8(text(f, 'xl/workbook.xml').replace('name="Data"', 'name="Raw"').replace(/\bData!/g, 'Raw!'));
    const { book } = await reopen(f);
    expect(book.sheets[0].name).toBe('Raw');
    expect(book.sheets[0].cell(0, 0)?.input).toBe('=MW("H2O")*Raw!B1');
  });
});

// ---------------------------------------------------------------- 14. kept objects beside notes

describe("a sheet's kept embedded object and a note", () => {
  it('keeps $& and $\' in the object\'s VML as they are', async () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    const ole: KeptSheetOle = {
      progId: 'Package', xml: '<oleObject progId="Package" shapeId="@@spid@@"/>', parts: [],
      vml: { shape: '<v:shape id="_x0000_s@@spid@@" type="#_x0000_t75" alt="cost $&amp; $\'x"><x:ClientData ObjectType="Pict"/></v:shape>', shapeType: '', parts: [] },
    };
    wb.build(() => { s.setNote(0, 0, { text: 'check', author: 'Researcher' } as never); s.ole = [ole]; });
    const f = await saved(wb);
    const vml = Object.keys(f).find((k) => /vmlDrawing\d+\.vml$/.test(k))!;
    expect(text(f, vml)).toContain('alt="cost $&amp; $\'x"');
  });
});

// ---------------------------------------------------------------- 15. a leading = in rule formulas

describe('rule formulas written with a leading =', () => {
  it('are read once, not as ==', () => {
    const ws = dom(`<worksheet xmlns="${MAIN}"><dataValidations count="1"><dataValidation type="list" sqref="A1:A5"><formula1>=$B$1:$B$3</formula1></dataValidation></dataValidations></worksheet>`);
    expect(readValidations(ws)[0].value1).toBe('=$B$1:$B$3');
    const cf = dom(`<worksheet xmlns="${MAIN}"><conditionalFormatting sqref="A1:A5"><cfRule type="expression" priority="1"><formula>=A1&gt;5</formula></cfRule></conditionalFormatting></worksheet>`);
    expect(readCondFormats(cf, [], () => undefined).rules[0].rule).toMatchObject({ kind: 'formula', formula: '=A1>5' });
  });
});

// ---------------------------------------------------------------- 16. a cell rule over several ranges

describe('a "greater than a cell" rule over several ranges', () => {
  it("compares the cell at the corner the rule is worked out from (the top-left of all its ranges)", () => {
    const ws = dom(`<worksheet xmlns="${MAIN}"><conditionalFormatting sqref="B5:B10 C2:C10"><cfRule type="cellIs" operator="greaterThan" priority="1"><formula>$D$1</formula></cfRule></conditionalFormatting></worksheet>`);
    expect(readCondFormats(ws, [], () => undefined).rules[0].rule).toMatchObject({ kind: 'formula', formula: '=B2>($D$1)' });
  });
});

// ---------------------------------------------------------------- 17. row heights of structure rows

describe('a structure row of a set height the same as a fitted one', () => {
  it('keeps the height set by hand', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    const raw = new Map<number, string>();
    // no source needed: SMILES for ethanol (a stand-in value, compared as text)
    wb.build(() => { for (const r of [0, 1]) { s.setCell(r, 0, { input: 'CCO' }); raw.set(keyOf(r, 0), 'CCO'); s.setRowHeight(r, 90); } });
    const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const cells = [0, 1].map((r) => ({ r, c: 0, wrote: 'CCO', structure: empty }));
    // (row 0 was fitted to its structure, 90 px; row 1's 90 px was set by hand)
    const ms = { name: 'S', id: 1, cells, defs: [], chemCols: [], autoRows: [[0, 90]] } as unknown as ModelSheet;
    restoreSheet(s, ms, raw, STILL, new Map(), (a, b) => a === b, '');
    expect(s.rowHeights.get(0)).toBeUndefined();
    expect(s.rowHeights.get(1)).toBe(90);
  });
});

// ---------------------------------------------------------------- 18. bars and columns

// ---------------------------------------------------------------- review round

/** A BIFF8 FORMULA record ([MS-XLS] 2.4.127): its cached value's 8 bytes, then the parsed formula. */
const FORMULA = (r: number, c: number, value: number[], rgce: number[]) => rec(0x0006, [...u16(r), ...u16(c), ...u16(0), ...value, ...u16(0), ...u32(0), ...u16(rgce.length), ...rgce]);

describe('an XLS formula record past column XFD', () => {
  it('gives no saved value to the cell of the next row its number would name', () => {
    // =#N/A at A2 (ptgErr 0x1C, #N/A is 0x2A: [MS-XLS] 2.5.198.42, 2.5.97), its cached value the error
    const errAt = FORMULA(1, 0, [2, 0, 0x2a, 0, 0, 0, 0xff, 0xff], [0x1c, 0x2a]);
    // =7 (ptgInt 0x1E) at column 16384, one past XFD, cached as 99
    const past = FORMULA(0, MAX_COLS, f64(99), [0x1e, ...u16(7)]);
    const { book } = readXls(xls([...errAt, ...past]));
    expect(fileValues(book)(book.sheet, keyOf(1, 0))).not.toBe(99);
  });
});

describe('XLS text and TRUE/FALSE records cut short', () => {
  it('fill no cell', () => {
    // a LABELSST (2.4.149) and a BOOLERR (2.4.24) holding only the cell's row, column and format
    const shortSst = rec(0x00fd, [...u16(0), ...u16(0), ...u16(0)]);
    const shortBool = rec(0x0205, [...u16(1), ...u16(0), ...u16(0)]);
    const { book } = readXls(xls([...shortSst, ...shortBool]));
    expect(book.sheet.cell(0, 0)).toBeUndefined();
    expect(book.sheet.cell(1, 0)).toBeUndefined();
  });
});

describe("a kept Excel chart's text caches in a workbook counting from 1904", () => {
  it("hold a saved date as the workbook holds it, as its number caches do", () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.date1904 = true;
    wb.build(() => s.setCell(0, 0, { input: '=LENB(1)', style: { numFmt: 'yyyy-mm-dd' } }));
    // 45000 counted from 1900; the 1904 system counts 1462 days fewer (ECMA-376 Part 1, 18.17.4.1)
    const got = cacheValues(wb, s, 'S!$A$1', true, (sh, k) => (sh === s && k === keyOf(0, 0) ? 45000 : undefined));
    expect(got).toEqual([String(45000 - 1462)]);
  });
});

describe('a Sankey chart saved to Excel as bars', () => {
  it('is still taken for the same chart when its bars were turned into columns there', () => {
    const base = { id: 1, at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, series: [{ y: '=S!$B$1:$B$3', x: '=S!$A$1:$A$3' }] };
    const sankey = { ...base, kind: 'sankey' } as unknown as Chart;
    expect(sameChartData(sankey, { ...base, kind: 'bar' } as unknown as Chart)).toBe(true);
    expect(sameChartData(sankey, { ...base, kind: 'column' } as unknown as Chart)).toBe(true);
    expect(sameChartData({ ...base, kind: 'column' } as unknown as Chart, sankey)).toBe(true);
  });
});

describe('chemistry rules and validations naming a sheet renamed in Excel', () => {
  it('name the sheet as it is now', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    const look = { fill: '#ffc7ce' };
    wb.build(() => {
      s.setInput(0, 1, '2');
      s.setCondFormats([newCondFormat([{ r1: 0, c1: 0, r2: 2, c2: 0 }], { kind: 'formula', formula: '=Data!$B$1>MW("H2O")', look })]);
      s.setValidations([newValidation([{ r1: 0, c1: 0, r2: 2, c2: 0 }], { kind: 'custom', value1: '=A1<MW("H2O")*Data!$B$1' })]);
    });
    const f = await saved(wb);
    f['xl/workbook.xml'] = strToU8(text(f, 'xl/workbook.xml').replace('name="Data"', 'name="Raw"').replace(/\bData!/g, 'Raw!'));
    const { book } = await reopen(f);
    const t = book.sheets[0];
    expect(t.name).toBe('Raw');
    expect(t.condFormats[0].rule).toMatchObject({ kind: 'formula', formula: '=Raw!$B$1>MW("H2O")' });
    expect(t.validations[0].value1).toBe('=A1<MW("H2O")*Raw!$B$1');
  });
});

// ---------------------------------------------------------------- outside review round

describe('a column chart with a chemistry fit turned into a bar chart in Excel', () => {
  it('stays ours, with its fit, as a bar chart with its axes swapped', async () => {
    const { chartFromRange } = await import('../src/sheet/chart');
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => {
      [[1, 2], [2, 4], [3, 6]].forEach(([a, b], r) => { s.setCell(r, 0, { input: String(a) }); s.setCell(r, 1, { input: String(b) }); });
      const c = chartFromRange(s, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'column')!;
      // a first-order fit: Excel has no trendline for it, so only our copy holds it
      s.setCharts([{ ...c, x: { ...c.x, title: 'Run' }, y: { ...c.y, title: 'Yield' }, series: [{ ...c.series[0], fit: { kind: 'order1' } }] }]);
    });
    const f = await saved(wb);
    const part = Object.keys(f).find((k) => /^xl\/charts\/chart\d+\.xml$/.test(k))!;
    // Excel's Change Chart Type to bars: only the bar direction and the axes' sides change
    f[part] = strToU8(text(f, part).replace('<c:barDir val="col"/>', '<c:barDir val="bar"/>'));
    const { book } = await reopen(f);
    const got = book.sheets[0].charts[0];
    expect(got.kind).toBe('bar');
    expect(got.series[0].fit?.kind).toBe('order1');
    // (a bar chart's categories are its "y" axis here)
    expect(got.y.title).toBe('Run');
    expect(got.x.title).toBe('Yield');
  });
});

describe('sheets renamed in a chain in Excel (A to B, B to C), a column put in on one of them', () => {
  it('moves a chemistry formula only where the sheet it names now was changed', async () => {
    const wb = new Workbook(['A', 'B', 'Calc']);
    wb.build(() => {
      wb.sheets[0].setInput(1, 0, 'CCO');
      wb.sheets[1].setInput(1, 0, '=MW("CCO")');
      wb.sheets[2].setInput(0, 0, '=MW(A!A2)');
    });
    const f = await saved(wb);
    // Excel renames B to C, then A to B, and every formula and name with them
    const rename = (t: string) => t.replace(/name="B"/, 'name="C"').replace(/name="A"/, 'name="B"').replace(/\bB!/g, 'C!').replace(/\bA!/g, 'B!');
    let book = rename(text(f, 'xl/workbook.xml'));
    // then puts a column in at the left of C (the sheet saved as B): its cells go right one, and its grid name with them
    f['xl/worksheets/sheet2.xml'] = strToU8(text(f, 'xl/worksheets/sheet2.xml').replace(/ r="A(\d+)"/g, ' r="B$1"'));
    book = book.replace(/(<definedName name="_ChemIllustrator_Grid" localSheetId="1"[^>]*>)C!\$A:\$A/, '$1C!$B:$B');
    expect(book).toContain('C!$B:$B');
    f['xl/workbook.xml'] = strToU8(book);
    const back = (await reopen(f)).book;
    expect(back.sheets.map((s) => s.name)).toEqual(['B', 'C', 'Calc']);
    expect(back.sheets[2].cell(0, 0)?.input).toBe('=MW(B!A2)');
  });
});

describe('an XLS workbook with very many formatted empty cells', () => {
  it('keeps the formatting of the first million outside large blocks only, and says so', () => {
    // MULBLANK records ([MS-XLS] 2.4.175) of 4,000 cells each, 2 bytes a cell: 251 rows make 1,004,000. Every other row
    // starts a column further right in runs of 500, so no two rows make a block (of 1,000 cells or more)
    const row = (r: number) => Array.from({ length: 8 }, (_, i) => rec(0x00be, [...u16(r), ...u16(500 * i + i + (r % 2)), ...new Array(1000).fill(0), ...u16(500 * i + i + (r % 2) + 499)])).flat();
    const recs: number[] = [];
    for (let r = 0; r < 251; r++) for (const b of row(r)) recs.push(b);
    const { book, warnings } = readXls(xls(recs));
    expect(book.sheet.cell(0, 0)?.style?.bold).toBe(true);
    // (the last row's: past the first million)
    expect(book.sheet.cell(250, 3999)).toBeUndefined();
    expect(book.sheet.rangeStyles.length).toBe(0);
    expect(warnings.some((w) => /4,000 empty cells/.test(w))).toBe(true);
  }, 30_000);
});

describe('a sheet of the workbook renamed in Excel to the name of the hidden drop-down list sheet, and hidden', () => {
  it('is still a sheet of the workbook, the list sheet taken out', async () => {
    const longItems = Array.from({ length: 60 }, (_, i) => `Reagent number ${i + 1}`).join(', ');
    const wb = new Workbook(['Sheet1', 'Notes']);
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: longItems })]));
    const f = await saved(wb);
    let x = text(f, 'xl/workbook.xml');
    // the generated list sheet deleted in Excel, then Notes renamed to its name and hidden
    x = x.replace(/<sheet [^>]*name="Lists"[^>]*\/>/, '').replace(/name="Notes"/, 'name="Lists" state="hidden"');
    f['xl/workbook.xml'] = strToU8(x);
    const { book } = await reopen(f);
    expect(book.sheets.map((s) => s.name)).toEqual(['Sheet1', 'Lists']);
  });
});

describe('an XLS text-result formula record past column XFD', () => {
  it('gives its text (the STRING record after it) to no cell of the next row', () => {
    // =#N/A at A2, its cached value the error ([MS-XLS] 2.5.198.42, 2.5.97): kept as the file's value
    const errAt = FORMULA(1, 0, [2, 0, 0x2a, 0, 0, 0, 0xff, 0xff], [0x1c, 0x2a]);
    // a formula at column 16384, one past XFD, whose cached value is text (type 0, FFFF at the top: 2.5.133)
    const past = FORMULA(0, MAX_COLS, [0, 0, 0, 0, 0, 0, 0xff, 0xff], [0x1e, ...u16(7)]);
    // its text, in the STRING record that follows (2.4.268): "hi", 8-bit
    const str = rec(0x0207, [...u16(2), 0, ...bytes('hi')]);
    const { book } = readXls(xls([...errAt, ...past, ...str]));
    expect(fileValues(book)(book.sheet, keyOf(1, 0))).not.toBe('hi');
  });
});

describe('a chemistry rule formula held without its leading =, naming a sheet renamed in Excel', () => {
  it('names the sheet as it is now', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.build(() => {
      s.setInput(0, 1, '2');
      s.setCondFormats([newCondFormat([{ r1: 0, c1: 0, r2: 2, c2: 0 }], { kind: 'formula', formula: 'Data!$B$1>MW("H2O")', look: { fill: '#ffc7ce' } })]);
    });
    const f = await saved(wb);
    f['xl/workbook.xml'] = strToU8(text(f, 'xl/workbook.xml').replace('name="Data"', 'name="Raw"').replace(/\bData!/g, 'Raw!'));
    const { book } = await reopen(f);
    expect(book.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'formula', formula: 'Raw!$B$1>MW("H2O")' });
  });
});
