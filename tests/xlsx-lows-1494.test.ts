// @vitest-environment jsdom
//
// Low-severity bugs of Excel, old Excel (.xls) and OpenDocument spreadsheet files (batch 1494). Every file is built in the
// test: written by Chemweave and changed the way Excel changes it, or laid out as the standards describe (ECMA-376 Part 1;
// OpenDocument 1.3 Parts 3 and 4; [MS-XLS] 2.4.127 FORMULA, 2.4.260 SHRFMLA). No chemistry value is compared.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { readOds } from '../src/io/ods';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { group, outlineGroups, setCollapsed } from '../src/sheet/outline';
import { Workbook, makeStructure, type Condition } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { newCondFormat, workOutLooks } from '../src/sheet/conditional';
import { newDashboard } from '../src/sheet/dashboard';
import * as dashboardIo from '../src/io/xlsx-dashboard';
import { formatValue } from '../src/sheet/numfmt';
import { keyOf } from '../src/sheet/refs';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { SheetChem } from '../src/sheet/sheet-chem';
import { structureMolfile } from '../src/sheet/structure-doc';
import { molProps, substructureMatches } from '../src/chem/props';
import { newTable } from '../src/sheet/table-styles';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const DOT = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='), (ch) => ch.charCodeAt(0));
const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => DOT };
type Files = Record<string, Uint8Array>;
const copyOf = (b: Uint8Array) => { const o = new Uint8Array(b.length); o.set(b); return o; };
const saved = async (wb: Workbook): Promise<Files> => { const f: Files = {}; for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, pictures)))) f[k] = copyOf(v); return f; };
const text = (f: Files, name: string) => strFromU8(f[name]);
const edit = (f: Files, name: string, fn: (t: string) => string) => { const was = text(f, name), now = fn(was); expect(now).not.toBe(was); f[name] = strToU8(now); };
const reopen = (f: Files) => readXlsx(zipSync(f));
const S1 = 'xl/worksheets/sheet1.xml', WB = 'xl/workbook.xml';
/** As a program that has never heard of Chemweave writes it: without our own part. */
const foreign = (f: Files) => edit(f, 'customXml/item1.xml', () => '<other/>');
const filled = (rows: (string | number)[][], name = 'Sheet1') => {
  const wb = new Workbook([name]), s = wb.sheets[0];
  rows.forEach((r, i) => r.forEach((v, c) => { if (v !== '') s.setCell(i, c, { input: String(v) }); }));
  return { wb, s };
};

// ---------------------------------------------------------------- OpenDocument

const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"';
function ods(tables: string, autoStyles = ''): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${autoStyles}</office:automatic-styles><office:body><office:spreadsheet>${tables}</office:spreadsheet></office:body></office:document-content>`;
  return zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'), 'content.xml': strToU8(content) });
}
const table = (rows: string, attrs = 'table:name="Sheet1"') => `<table:table ${attrs}><table:table-column/>${rows}</table:table>`;
const word = (t: string, more = '') => `<table:table-cell office:value-type="string">${more}<text:p>${t}</text:p></table:table-cell>`;
const formula = (f: string, v = 0) => `<table:table-row><table:table-cell table:formula="${f}" office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell></table:table-row>`;

describe('OpenDocument spreadsheets (.ods)', () => {
  it('hides the rows a filter hid, and says so', () => {
    const got = readOds(ods(table(`<table:table-row>${word('Name')}</table:table-row><table:table-row table:visibility="filter">${word('a')}</table:table-row><table:table-row>${word('b')}</table:table-row>`)));
    expect([0, 1, 2].map((r) => got.book.sheets[0].hiddenRows.has(r))).toEqual([false, true, false]);
    expect(got.warnings.join(' ')).toMatch(/filter/i);
  });
  describe('with its filter in the file', () => {
    const row = (t: string, v: number, hidden = false) => `<table:table-row${hidden ? ' table:visibility="filter"' : ''}>${word(t)}<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell></table:table-row>`;
    const total = '<table:table-row><table:table-cell/></table:table-row><table:table-row><table:table-cell table:formula="of:=SUBTOTAL(9;[.B2:.B4])" office:value-type="float" office:value="10"><text:p>10</text:p></table:table-cell></table:table-row>';
    const open = (test: string, rows = row('a', 10) + row('b', 20, true) + row('c', 30, true)) =>
      readOds(ods(`${table(`<table:table-row>${word('Name')}${word('Yield')}</table:table-row>${rows}${total}`)}<table:database-ranges><table:database-range table:name="__Anonymous_Sheet_DB__0" table:target-range-address="Sheet1.A1:Sheet1.B4"><table:filter>${test}</table:filter></table:database-range></table:database-ranges>`));
    const sum = (got: ReturnType<typeof open>) => { got.book.recalc(); return got.book.sheets[0].value(5, 0); };
    it('leaves its rows out of SUBTOTAL, and shows them again when it is cleared', () => {
      const got = open('<table:filter-condition table:field-number="1" table:value="15" table:operator="&lt;" table:data-type="number"/>'), s = got.book.sheets[0];
      expect(s.filter).toEqual({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: { 1: { kind: 'compare', op: '<', value: 15 } } });
      expect([...s.hiddenRows.keys()]).toEqual([2, 3]);
      expect(sum(got)).toBe(10);
      expect(got.warnings.join(' ')).not.toMatch(/filter/i);
      got.book.edit('Clear', () => s.setCondition(1, null));
      expect(s.hiddenRows.size).toBe(0);
    });
    it('keeps its rows out when a group over them is closed and opened', () => {
      const got = open('<table:filter-condition table:field-number="1" table:value="15" table:operator="&lt;" table:data-type="number"/>'), s = got.book.sheets[0];
      got.book.edit('Group', () => group(s, 'row', 1, 3));
      for (const shut of [true, false]) got.book.edit('Fold', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], shut));
      expect([...s.hiddenRows.keys()]).toEqual([2, 3]);
    });
    it('keeps a filter on text as the values that show', () => {
      const got = open('<table:filter-condition table:field-number="0" table:value="a" table:operator="="><table:filter-set-item table:value="a"/></table:filter-condition>');
      expect(got.book.sheets[0].filter?.conditions).toEqual({ 0: { kind: 'values', allowed: ['a'] } });
      expect(sum(got)).toBe(10);
    });
    it('is left out, and said, where it doesn\'t hide the rows the file has hidden', () => {
      const got = open('<table:filter-condition table:field-number="1" table:value="25" table:operator="&lt;" table:data-type="number"/>');
      expect(got.book.sheets[0].filter).toBeNull();
      expect([...got.book.sheets[0].hiddenRows.keys()]).toEqual([2, 3]);
      expect(got.warnings.join(' ')).toMatch(/2 rows hidden by a filter stay hidden/);
      // (as the program that saved the file has it, 10)
      expect(sum(got)).toBe(10);
    });
  });
  it('reads the old statistics functions stored with LEGACY.', () => {
    const s = readOds(ods(table(formula('of:=LEGACY.TDIST(2.1;10;2)') + formula('of:=LEGACY.NORMSDIST(1)') + formula('of:=LEGACY.CHIDIST(3;2)')))).book.sheets[0];
    expect([0, 1, 2].map((r) => s.cell(r, 0)?.input)).toEqual(['=TDIST(2.1,10,2)', '=NORMSDIST(1)', '=CHIDIST(3,2)']);
    expect([0, 1].map((r) => typeof s.value(r, 0))).toEqual(['number', 'number']);
  });
  it('reads a cell\'s comment as a note', () => {
    const s = readOds(ods(table(`<table:table-row>${word('x', '<office:annotation><dc:creator>Researcher</dc:creator><text:p>Check this</text:p></office:annotation>')}</table:table-row>`))).book.sheets[0];
    expect(s.cell(0, 0)?.input).toBe('x');
    expect(JSON.stringify(s.noteAt(0, 0))).toContain('Check this');
  });
  it('gives a paragraph inside another in a comment once', () => {
    const s = readOds(ods(table(`<table:table-row>${word('x', '<office:annotation><text:p>outer<text:span><text:p>inner</text:p></text:span></text:p></office:annotation>')}</table:table-row>`))).book.sheets[0];
    expect(s.noteAt(0, 0)?.text).toBe('outerinner');
  });
  it('knows a sheet hidden through its style', () => {
    const style = '<style:style style:name="ta2" style:family="table"><style:table-properties table:display="false"/></style:style>';
    const row = `<table:table-row>${word('x')}</table:table-row>`;
    const both = readOds(ods(table(row) + table(row, 'table:name="Secret" table:style-name="ta2"'), style));
    const shown = readOds(ods(table(row) + table(row, 'table:name="Secret"'), style));
    expect(both.warnings.length).toBe(shown.warnings.length + 1);
    expect(both.warnings.join(' ')).toMatch(/hidden/i);
  });
});

// ---------------------------------------------------------------- old Excel

const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const EOF = rec(0x000a, []);
const NUMBER = (r: number, c: number, v: number) => rec(0x0203, [...u16(r), ...u16(c), ...u16(0), ...f64(v)]);
const FORMULA = (r: number, c: number, v: number, rgce: number[]) => rec(0x0006, [...u16(r), ...u16(c), ...u16(0), ...f64(v), ...u16(8), ...u32(0), ...u16(rgce.length), ...rgce]);
const EXP = (r: number, c: number) => [0x01, ...u16(r), ...u16(c)];

describe('old Excel workbooks (.xls)', () => {
  it('reads a shared formula whose block begins at a cell typed over', () => {
    // B1:B3 shared one formula, =A1*2 downwards; B1 was typed over, so the formula goes with B2, and the block is still B1:B3
    const name = [...'Data'].map((c) => c.charCodeAt(0));
    const times2 = [0x4c, ...u16(0), ...u16(0xc0ff), 0x1e, ...u16(2), 0x05];
    const shared = rec(0x04bc, [...u16(0), ...u16(2), 1, 1, 0, 2, ...u16(times2.length), ...times2]);
    const sheet = [...BOF(0x10), ...NUMBER(0, 0, 1), ...NUMBER(0, 1, 9), ...NUMBER(1, 0, 2), ...FORMULA(1, 1, 4, EXP(1, 1)), ...shared, ...NUMBER(2, 0, 3), ...FORMULA(2, 1, 6, EXP(1, 1)), ...EOF];
    const globals = (at: number) => [...BOF(5), ...rec(0x85, [...u32(at), 0, 0, name.length, 0, ...name]), ...EOF];
    const { book } = readXls(writeCfb([['Workbook', new Uint8Array([...globals(globals(0).length), ...sheet])]]));
    expect([0, 1, 2].map((r) => book.sheets[0].cell(r, 1)?.input)).toEqual(['9', '=A2*2', '=A3*2']);
  });
});

// ---------------------------------------------------------------- dashboards in Excel's copy

describe('a dashboard in Excel\'s copy', () => {
  it('keeps the tile beside a table of many columns', async () => {
    const wb = new Workbook(['Data', 'More']);
    ['Batch', 'Yield'].forEach((h, c) => { wb.sheets[1].setCell(0, c, { input: h }); wb.sheets[1].setCell(1, c, { input: String(c) }); });
    for (let c = 0; c < 14; c++) { wb.sheets[0].setCell(0, c, { input: `H${c}` }); wb.sheets[0].setCell(1, c, { input: String(c) }); }
    const d = newDashboard();
    d.tiles = [
      { id: 1, kind: 'table', source: { range: 'Data!A1:N2' }, title: 'Wide', x: 0, y: 0, w: 6, h: 4 },
      { id: 2, kind: 'table', source: { range: 'More!A1:B2' }, title: 'Second tile', x: 6, y: 0, w: 6, h: 4 },
    ] as unknown as typeof d.tiles;
    const sheet = wb.addSheet('Board');
    wb.edit('Dashboard', () => sheet.setDashboard(d));
    const f = await saved(wb);
    foreign(f);
    const cells = [...(await reopen(f)).book.sheets[2].cells.values()].map((c) => c.input);
    expect(cells).toContain('Second tile');
    expect(cells).toContain('Batch');
    expect(cells).toContain('Yield');
    expect(cells.filter((t) => /^H\d+$/.test(t ?? '')).length).toBeGreaterThan(3);
  });
  it('keeps every column of a table with nothing beside it', async () => {
    const wb = new Workbook(['Data']);
    for (let c = 0; c < 14; c++) { wb.sheets[0].setCell(0, c, { input: `H${c}` }); wb.sheets[0].setCell(1, c, { input: String(c) }); }
    const d = newDashboard();
    d.tiles = [{ id: 1, kind: 'table', source: { range: 'Data!A1:N2' }, title: 'Wide', x: 0, y: 0, w: 4, h: 4 }] as unknown as typeof d.tiles;
    const sheet = wb.addSheet('Board');
    wb.edit('Dashboard', () => sheet.setDashboard(d));
    const f = await saved(wb);
    foreign(f);
    const cells = [...(await reopen(f)).book.sheets[1].cells.values()].map((c) => c.input);
    expect(cells.filter((t) => /^H\d+$/.test(t ?? '')).length).toBe(14);
  });
  it('puts a headline number\'s unit in every section of its format', () => {
    const { withUnit } = dashboardIo;
    const code = withUnit('0.0;-0.0', 'g');
    expect([1.5, -1.5].map((v) => formatValue(v, code).text)).toEqual(['1.5g', '-1.5g']);
    expect(withUnit('0;;', 'g')).toBe('0"g";;');
    expect(withUnit('0 \\@;-0', 'g')).toBe('0 \\@"g";-0"g"');
    // (a ; in quotes ends no section, and the section for text has no unit)
    expect(withUnit('0"a;b";-0;0;@', '%')).toBe('0"a;b""%";-0"%";0"%";@');
  });
});

// ---------------------------------------------------------------- conditional formatting

describe('conditional formatting from Excel', () => {
  const withRule = async (rule: string, dxf: string) => {
    const f = await saved((() => { const { wb, s } = filled([[1], [2], [3], [4], [10]]); s.setCondFormats([newCondFormat([{ r1: 0, c1: 0, r2: 4, c2: 0 }], { kind: 'average', look: { bold: true } })]); return wb; })());
    edit(f, S1, (t) => t.replace(/<cfRule [^>]*type="aboveAverage"[^>]*?(\/>|>.*?<\/cfRule>)/, `<cfRule type="aboveAverage" dxfId="0" priority="1"${rule}/>`));
    edit(f, 'xl/styles.xml', (t) => t.replace(/<dxfs.*<\/dxfs>/, `<dxfs count="1"><dxf>${dxf}</dxf></dxfs>`));
    foreign(f);
    return f;
  };
  it('keeps a number format, borders and strikethrough of a highlight', async () => {
    const got = await reopen(await withRule('', '<font><b/><strike/></font><numFmt numFmtId="170" formatCode="0.000"/><border><left style="thin"><color rgb="FFFF0000"/></left></border>'));
    const back = await saved(got.book);
    const dxfs = /<dxfs.*<\/dxfs>/.exec(text(back, 'xl/styles.xml'))![0];
    expect(dxfs).toContain('formatCode="0.000"');
    expect(dxfs).toMatch(/<left style="thin">/);
    expect(dxfs).toMatch(/<strike\/>/);
    expect(got.warnings.join(' ')).toMatch(/not shown here: some formatting of conditional formatting rules/);
    const quiet = await reopen(await withRule('', '<font><b/><strike val="0"/><condense val="0"/><extend val="0"/></font>'));
    expect(quiet.warnings.join(' ')).not.toMatch(/some formatting of conditional/);
  });
  it('reads and keeps the standard deviations and "equal to" of an average rule', async () => {
    // 1, 2, 3, 4, 10: the average is 4 and the standard deviation (of all of them) the root of 50/5, 3.16
    const lit = (wb: Workbook) => { const v = [1, 2, 3, 4, 10], looks = workOutLooks(wb.sheets[0].condFormats, { value: (r) => v[r] ?? null, formulaAt: () => null }, 4, 0); return v.filter((_, r) => looks.get(keyOf(r, 0))?.bold); };
    const dev = (await reopen(await withRule(' stdDev="1"', '<font><b/><i/></font>'))).book, equal = (await reopen(await withRule(' equalAverage="1"', '<font><b/><i/></font>'))).book;
    expect(dev.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'average', stdDev: 1 });
    expect(equal.sheets[0].condFormats[0].rule).toMatchObject({ kind: 'average', equal: true });
    expect(text(await saved(dev), S1)).toMatch(/type="aboveAverage"[^>]* stdDev="1"/);
    expect(text(await saved(equal), S1)).toMatch(/type="aboveAverage"[^>]* equalAverage="1"/);
    expect(lit(dev)).toEqual([10]);
    expect(lit(equal)).toEqual([4, 10]);
  });
});

// ---------------------------------------------------------------- page setup, sparklines, what is kept for Excel

describe('page setup from Excel', () => {
  const page = async () => {
    const f = await saved(filled([['x']]).wb);
    // (B5 (JIS) is Excel's paper 13, one not in the list here)
    edit(f, S1, (t) => t.replace(/<pageSetup[^>]*\/>|<headerFooter.*?<\/headerFooter>/g, '').replace(/(<pageMargins[^>]*\/>)|(<\/sheetData>)(?!.*<pageMargins)/, (m) => `${m}<pageSetup paperSize="13" orientation="portrait"/><headerFooter differentOddEven="1"><oddFooter>&amp;COdd</oddFooter><evenFooter>&amp;CEven</evenFooter></headerFooter>`));
    foreign(f);
    return f;
  };
  it('keeps a paper size not in the list, and says so', async () => {
    const got = await reopen(await page());
    expect(text(await saved(got.book), S1)).toMatch(/<pageSetup[^>]* paperSize="13"/);
    expect(got.warnings.join(' ')).toMatch(/not shown here: .*paper sizes/);
  });
  it('keeps the header and footer of even pages', async () => {
    const got = await reopen(await page());
    expect(text(await saved(got.book), S1)).toMatch(/<headerFooter differentOddEven="1"><oddFooter>&amp;COdd<\/oddFooter><evenFooter>&amp;CEven<\/evenFooter>/);
    expect(got.warnings.join(' ')).toMatch(/even pages/);
  });
});

describe('a sparkline group\'s date axis', () => {
  const X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main', XM = 'http://schemas.microsoft.com/office/excel/2006/main';
  const spark = async () => {
    const f = await saved(filled([[45000, 45001, 45009], [1, 2, 3]]).wb);
    edit(f, S1, (t) => t.replace('</worksheet>', `<extLst><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" xmlns:x14="${X14}"><x14:sparklineGroups xmlns:xm="${XM}"><x14:sparklineGroup dateAxis="1"><xm:f>Sheet1!A1:C1</xm:f><x14:sparklines><x14:sparkline><xm:f>Sheet1!A2:C2</xm:f><xm:sqref>D2</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst></worksheet>`));
    foreign(f);
    return (await reopen(f)).book;
  };
  it('is kept with its dates', async () => {
    const out = text(await saved(await spark()), S1);
    expect(out).toMatch(/<x14:sparklineGroup [^>]*dateAxis="1"/);
    expect(out).toMatch(/<xm:f>[^<]*A1:C1<\/xm:f><x14:sparklines>/);
  });
  it('moves its dates with the cells', async () => {
    const wb = await spark();
    wb.edit('Insert Rows', () => wb.sheets[0].insertRows(0, 2));
    expect(text(await saved(wb), S1)).toMatch(/<xm:f>[^<]*A3:C3<\/xm:f><x14:sparklines>/);
  });
});

describe('Allow Edit Ranges, the last sort and ignored errors', () => {
  const kept = async () => {
    const f = await saved(filled([['a', 'b'], [2, 1], [3, 4], [5, 6]]).wb);
    edit(f, S1, (t) => t.replace('</sheetData>', '</sheetData><protectedRanges><protectedRange sqref="B2:B4" name="Input"/></protectedRanges><sortState ref="A2:B4"><sortCondition ref="A2:A4"/></sortState>')
      .replace(/(<pageMargins[^>]*\/>)?(<drawing|<\/worksheet>)/, (m) => m.replace(/<drawing|<\/worksheet>/, (e) => `<ignoredErrors><ignoredError sqref="B3" numberStoredAsText="1"/></ignoredErrors>${e}`)));
    foreign(f);
    return (await reopen(f)).book;
  };
  const of = async (wb: Workbook) => [...text(await saved(wb), S1).matchAll(/<(protectedRange|sortState|sortCondition|ignoredError) [^>]*?(?:sqref|ref)="([^"]*)"/g)].map((m) => `${m[1]} ${m[2]}`).sort();
  it('move with rows and columns put in here, in one undoable step', async () => {
    const wb = await kept(), before = await of(wb);
    expect(before).toEqual(['ignoredError B3', 'protectedRange B2:B4', 'sortCondition A2:A4', 'sortState A2:B4']);
    wb.edit('Insert Rows', () => wb.sheets[0].insertRows(0, 1));
    wb.edit('Insert Columns', () => wb.sheets[0].insertCols(1, 1));
    expect(await of(wb)).toEqual(['ignoredError C4', 'protectedRange C3:C5', 'sortCondition A3:A5', 'sortState A3:C5']);
    wb.undo(); wb.undo();
    expect(await of(wb)).toEqual(before);
  });
  it('go when their cells are deleted', async () => {
    const wb = await kept();
    wb.edit('Delete Columns', () => wb.sheets[0].deleteCols(1, 1));
    expect(await of(wb)).not.toContain('protectedRange B2:B4');
    expect((await of(wb)).filter((x) => /protectedRange|ignoredError/.test(x))).toEqual([]);
  });
});

// ---------------------------------------------------------------- cells, columns and rows

describe('cells, columns and rows from Excel', () => {
  it('shows a word in the body font in a cell of another font in the body font', async () => {
    const { wb, s } = filled([['x']]);
    s.setCell(0, 0, { input: 'one two', style: { font: 'Arial' }, runs: [{ text: 'one ' }, { text: 'two', bold: true }] });
    const f = await saved(wb);
    edit(f, 'xl/sharedStrings.xml', (t) => t.replace(/<rPr>(?:(?!<\/rPr>).)*<\/rPr>(<t[^>]*>two)/, '<rPr><b/><sz val="11"/><rFont val="Calibri"/><family val="2"/><scheme val="minor"/></rPr>$1'));
    foreign(f);
    const back = (await reopen(f)).book.sheets[0].cell(0, 0)!;
    expect(back.style?.font).toBe('Arial');
    expect(back.runs?.find((r) => r.text === 'two')?.font).toBeTruthy();
    expect(back.runs?.find((r) => r.text === 'two')?.font).not.toBe('Arial');
    expect(back.runs?.find((r) => r.text === 'one ')?.font).toBeUndefined();
  });
  it('shows columns and rows of size 0 at the usual size once they are shown again', async () => {
    const f = await saved(filled([['a', 'b'], ['c', 'd']]).wb);
    edit(f, S1, (t) => t.replace(/<cols>.*?<\/cols>/, '').replace('<sheetData>', '<cols><col min="2" max="2" width="0" hidden="1" customWidth="1"/></cols><sheetData>').replace(/<row r="2"[^>]*>/, '<row r="2" ht="0" hidden="1" customHeight="1">'));
    foreign(f);
    const s = (await reopen(f)).book.sheets[0];
    expect([s.hiddenCols.has(1), s.hiddenRows.has(1)]).toEqual([true, true]);
    expect([s.colWidths.get(1), s.rowHeights.get(1), s.fittedRows.get(1)]).toEqual([undefined, undefined, undefined]);
  });
  it('gives the sheet\'s own standard width to every column a picture reaches', async () => {
    const { wb, s } = filled([['a', 'b']]);
    s.setObjects([{ id: 1, kind: 'picture', src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', at: { row: 1, col: 3, dx: 0, dy: 0 }, w: 100, h: 50 }] as never);
    const f = await saved(wb);
    edit(f, 'xl/drawings/drawing1.xml', (t) => t.replace(/<xdr:(oneCell|twoCell|absolute)Anchor[^>]*>.*?(?=<xdr:pic>)/, '<xdr:twoCellAnchor><xdr:from><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>7</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>9</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>').replace(/<\/xdr:(oneCell|twoCell|absolute)Anchor>/, '</xdr:twoCellAnchor>'));
    edit(f, S1, (t) => t.replace(/<cols>.*?<\/cols>/, '').replace(/<sheetFormatPr[^>]*\/>/, '<sheetFormatPr defaultColWidth="20" defaultRowHeight="15"/>'));
    foreign(f);
    const got = (await reopen(f)).book.sheets[0];
    // width 20 is 140 pixels (18.3.1.13: a digit is 7 pixels, the padding in it), so D to G are 560
    expect(got.colWidths.get(5)).toBe(140);
    expect(got.objects[0].w).toBe(560);
  });
});

// ---------------------------------------------------------------- 1904 dates

describe('a workbook counting from 1904', () => {
  // 1 January 2020 is day 43831 counting from 1900 and 42369 counting from 1904 (1462 less, 18.17.4.1)
  const book = () => {
    const { wb, s } = filled([['Day', 'Amount'], [43830, 43830], [43831, 43831], [43832, 43832]]);
    wb.date1904 = true;
    for (let r = 1; r < 4; r++) s.patchStyle({ r1: r, c1: 0, r2: r, c2: 0 }, { numFmt: 'm/d/yyyy' });
    return { wb, s };
  };
  const after: Condition = { kind: 'compare', op: '>=', value: 43831 };
  it('writes and reads a filter\'s dates by the workbook\'s count', async () => {
    const { wb, s } = book();
    s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: { 0: after, 1: after } });
    const f = await saved(wb), xml = text(f, S1);
    // (the plain numbers of the second column are not dates)
    expect([...xml.matchAll(/<customFilter [^>]*val="(\d+)"/g)].map((m) => m[1])).toEqual(['42369', '43831']);
    expect((await reopen(f)).book.sheets[0].filter?.conditions).toEqual({ 0: after, 1: after });
    foreign(f);
    expect((await reopen(f)).book.sheets[0].filter?.conditions).toEqual({ 0: after, 1: after });
  });
  it('writes and reads a filter\'s dates in a table with a total row', async () => {
    const { wb, s } = book();
    // (the last row is the total, a plain number, which is not one of the dates filtered)
    s.setCell(4, 0, { input: '3' });
    s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 4, c2: 1 }, []), totals: true }]);
    s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: { 0: after } });
    const got = (await reopen(await saved(wb))).book.sheets[0];
    expect(got.filter?.conditions).toEqual({ 0: after });
    expect([...got.hiddenRows.keys()]).toEqual([1]);
  });
  it('writes and reads a highlight rule\'s dates by the workbook\'s count', async () => {
    const { wb, s } = book();
    s.setCondFormats([newCondFormat([{ r1: 1, c1: 0, r2: 3, c2: 0 }], { kind: 'cells', op: 'ge', value: 43831, look: { bold: true } })]);
    const f = await saved(wb);
    expect(text(f, S1)).toContain('<formula>42369</formula>');
    foreign(f);
    expect((await reopen(f)).book.sheets[0].condFormats[0].rule).toMatchObject({ value: 43831 });
  });
  it('leaves a rule on dates and other numbers alone', async () => {
    const { wb, s } = book();
    s.setCondFormats([newCondFormat([{ r1: 1, c1: 0, r2: 3, c2: 1 }], { kind: 'cells', op: 'ge', value: 43831, look: { bold: true } })]);
    expect(text(await saved(wb), S1)).toContain('<formula>43831</formula>');
  });
  it('leaves a filter alone in a file saved here before', async () => {
    const { wb, s } = book();
    s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: { 0: after } });
    const f = await saved(wb);
    // (as those files are: no note of the count, and the limit as it is here)
    edit(f, 'customXml/item1.xml', (t) => t.replace(/,?(&quot;|")limits1904\1:true/, ''));
    edit(f, S1, (t) => t.replace('val="42369"', 'val="43831"'));
    expect((await reopen(f)).book.sheets[0].filter?.conditions).toEqual({ 0: after });
  });
});

// ---------------------------------------------------------------- what comes back from Chemweave's own part

describe('sheets and structures changed in Excel', () => {
  const structure = () => { const d = new Doc(); d.begin('Draw'); { const a = d.addAtom(0, 0), b = d.addAtom(20, 0); d.addBond(a.id, b.id, 1); } d.commit(); return makeStructure({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] }); };
  const withStructure = async () => {
    const { wb, s } = filled([['Drawing', 'Note', 'Other'], ['', 'x', 'y']]);
    const chem = new SheetChem({ ready: true, props: async (mols) => mols.map((m) => molProps(RDKit, m)), substructure: async (q, mols) => substructureMatches(RDKit, q, mols) }, (c) => structureMolfile(c, ACS_1996));
    wb.chem = chem;
    wb.edit('Draw', () => s.setCell(1, 0, { structure: structure() }));
    wb.recalc();
    await chem.settled();
    wb.recalc();
    return wb;
  };
  /** Excel copies the cell A2 to C2, its picture and its hiding format with it. */
  const copied = async () => {
    const f = await saved(await withStructure());
    const cell = /<c r="A2"[^>]*?(?:\/>|>.*?<\/c>)/.exec(text(f, S1))![0];
    edit(f, S1, (t) => t.replace(/<c r="C2"[^>]*?(?:\/>|>.*?<\/c>)/, cell.replace('r="A2"', 'r="C2"')));
    const drawing = Object.keys(f).find((k) => /^xl\/drawings\/drawing\d+\.xml$/.test(k))!;
    edit(f, drawing, (t) => { const a = /<xdr:(\w+)Anchor[^>]*>.*?<\/xdr:\1Anchor>/.exec(t)![0]; return t.replace(a, a + a.replace(/<xdr:col>0<\/xdr:col>/, '<xdr:col>2</xdr:col>').replace(/(<xdr:to><xdr:col>)\d+/, '$13')); });
    return { f, drawing };
  };
  it('gives a structure cell copied to another column its structure', async () => {
    const { f } = await copied();
    const s = (await reopen(f)).book.sheets[0];
    expect(s.cell(1, 0)?.structure?.contents.atoms.length).toBe(2);
    expect(s.cell(1, 2)?.structure?.contents.atoms.length).toBe(2);
    expect(s.cell(1, 2)?.style?.numFmt).toBeUndefined();
    expect(s.objects.length).toBe(0);
  });
  it('gives the copy the molfile its structure was read from', async () => {
    const { f } = await copied();
    const molblock = '\n  test\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n';
    edit(f, 'customXml/item1.xml', (t) => {
      const doc = new DOMParser().parseFromString(t, 'text/xml'), root = doc.documentElement;
      const holder = [root, ...Array.from(root.getElementsByTagName('*'))].find((e) => /^\s*\{/.test(e.textContent ?? '') && !e.children.length)!;
      const model = JSON.parse(holder.textContent!);
      model.sheets[0].cells.find((c: { structure?: unknown }) => c.structure).source = { molblock };
      holder.textContent = JSON.stringify(model);
      return new XMLSerializer().serializeToString(doc);
    });
    const s = (await reopen(f)).book.sheets[0];
    expect([s.cell(1, 0), s.cell(1, 2)].map((c) => c?.structure?.source?.molblock)).toEqual([molblock, molblock]);
  });
  it('keeps the picture of a copy whose cell holds something else', async () => {
    const { f } = await copied();
    edit(f, S1, (t) => t.replace(/<c r="C2"[^>]*?(?:\/>|>.*?<\/c>)/, '<c r="C2"><v>5</v></c>'));
    const s = (await reopen(f)).book.sheets[0];
    expect(s.cell(1, 2)?.input).toBe('5');
    expect(s.objects.map((o) => [o.kind, o.at.col])).toEqual([['picture', 2]]);
  });
  it('shows a SMILES typed over a copy in Excel, without the copied picture', async () => {
    for (const col of ['C', 'A']) {
      const { f, drawing } = await copied();
      const cell = /<c r="C2"[^>]*?(?:\/>|>.*?<\/c>)/.exec(text(f, S1))![0], typed = cell.replace(/<c r="C2"( s="\d+")?.*/, `<c r="${col}${col === 'C' ? 2 : 3}"$1 t="inlineStr"><is><t>CCN</t></is></c>`);
      expect(typed).toMatch(/ s="/);
      if (col === 'C') edit(f, S1, (t) => t.replace(cell, typed));
      else {
        edit(f, S1, (t) => t.replace(cell, '').replace('</sheetData>', `<row r="3">${typed}</row></sheetData>`));
        edit(f, drawing, (t) => t.replace(/<xdr:col>2<\/xdr:col>(.*?)<xdr:row>1<\/xdr:row>/, '<xdr:col>0</xdr:col>$1<xdr:row>2</xdr:row>').replace(/(<xdr:to><xdr:col>)3/, '$11').replace(/^([^]*<xdr:to>.*?<xdr:row>)\d+/, '$14'));
      }
      const s = (await reopen(f)).book.sheets[0], at = col === 'C' ? s.cell(1, 2) : s.cell(2, 0);
      expect([at?.input, at?.structure, at?.style?.numFmt], col).toEqual(['CCN', undefined, undefined]);
      expect(s.objects, col).toEqual([]);
      expect(s.cell(1, 0)?.structure, col).toBeDefined();
    }
  });
  /** Two structures with one SMILES, R1-C-O-R2 in A2 and the other way round in A3; the cells copied in Excel as said (from, to), with their pictures. */
  const labeled = async (moves: [string, string][], over = false) => {
    const wb = await withStructure(), s = wb.sheets[0];
    const one = (a: string, b: string) => { const d = new Doc(); d.begin('Draw'); { const at = [d.addAtom(0, 0), d.addAtom(20, 0), d.addAtom(40, 0), d.addAtom(60, 0)]; at.forEach((x, i) => { if (i) d.addBond(at[i - 1].id, x.id, 1); }); d.updateAtom(at[0].id, { label: a }); d.updateAtom(at[2].id, { z: 8 }); d.updateAtom(at[3].id, { label: b }); } d.commit(); return makeStructure({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] }); };
    wb.edit('Draw', () => { s.setCell(1, 0, { structure: one('R1', 'R2') }); s.setCell(2, 0, { structure: one('R2', 'R1') }); });
    wb.recalc();
    await wb.chem!.settled();
    wb.recalc();
    const f = await saved(wb), drawing = Object.keys(f).find((k) => /^xl\/drawings\/drawing\d+\.xml$/.test(k))!;
    const cellOf = (t: string, at: string) => [...t.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>.*?<\/c>)/g)].find((m) => m[1] === at)?.[0];
    // (one SMILES for both, as the file's hidden texts say)
    expect(new Set(['A2', 'A3'].map((at) => cellOf(text(f, S1), at)!.replace(at, ''))).size).toBe(1);
    for (const [from, to] of moves) {
      const c = cellOf(text(f, S1), from)!.replace(`r="${from}"`, `r="${to}"`);
      const t = text(f, S1), was = cellOf(t, to), row = t.indexOf(`<row r="${to.slice(1)}"`), end = t.indexOf('</row>', row);
      f[S1] = strToU8(was ? t.replace(was, c) : t.slice(0, end) + c + t.slice(end));
      const col = to.charCodeAt(0) - 65, down = Number(to.slice(1)) - 1;
      edit(f, drawing, (t) => {
        const all = [...t.matchAll(/<xdr:(\w+)Anchor[^>]*>.*?<\/xdr:\1Anchor>/g)].map((m) => m[0]), a = all.find((x) => x.includes(`name="Structure ${from}"`))!;
        const put = a.replace(/(<xdr:from><xdr:col>)\d+(.*?<xdr:row>)\d+/, `$1${col}$2${down}`).replace(/(<xdr:to><xdr:col>)\d+(.*?<xdr:row>)\d+/, `$1${col + 1}$2${down + 1}`);
        const old = over ? all.find((x) => x.includes(`name="Structure ${to}"`)) : undefined;
        return (old ? t.replace(old, '') : t).replace('</xdr:wsDr>', `${put}</xdr:wsDr>`);
      });
    }
    return { f, drawing, labels: async () => { const sh = (await reopen(f)).book.sheets[0]; return { sh, of: (r: number, c: number) => sh.cell(r, c)?.structure?.contents.atoms.map((a) => a.label).filter((l) => /^R/.test(l ?? '')).join(' ') }; } };
  };
  it('tells structures with one SMILES by the picture copied with each', async () => {
    const { labels } = await labeled([['A3', 'C3'], ['A2', 'C2']]);
    const { sh, of } = await labels();
    expect([of(1, 0), of(2, 0), of(1, 2), of(2, 2)]).toEqual(['R1 R2', 'R2 R1', 'R1 R2', 'R2 R1']);
    expect(sh.objects).toEqual([]);
  });
  it('shows the SMILES of a copy without a picture where the labels are the other way round in another', async () => {
    const { f, drawing, labels } = await labeled([['A3', 'C3']]);
    edit(f, drawing, (t) => t.replace(/^([^]*)<xdr:(\w+)Anchor[^>]*>.*?<\/xdr:\2Anchor>(<\/xdr:wsDr>)$/, '$1$3'));
    const { sh, of } = await labels();
    expect(of(2, 2)).toBeUndefined();
    expect(sh.cell(2, 2)?.input).toContain('*');
    expect(sh.cell(2, 2)?.style?.numFmt).toBeUndefined();
  });
  it('gives a structure copied over another with its SMILES the one copied', async () => {
    for (const gone of [true, false]) {
      const { sh, of } = await (await labeled([['A2', 'A3']], gone)).labels();
      expect([of(1, 0), of(2, 0)], String(gone)).toEqual(['R1 R2', 'R1 R2']);
      expect(sh.objects).toEqual([]);
    }
  });
  it('leaves typed text that is a cut structure\'s SMILES as text', async () => {
    const f = await saved(await withStructure());
    const cell = /<c r="A2"[^>]*?(?:\/>|>.*?<\/c>)/.exec(text(f, S1))![0];
    edit(f, S1, (t) => t.replace(cell, '').replace('</sheetData>', '<row r="3"><c r="A3" t="inlineStr"><is><t>CC</t></is></c></row></sheetData>'));
    const drawing = Object.keys(f).find((k) => /^xl\/drawings\/drawing\d+\.xml$/.test(k))!;
    edit(f, drawing, (t) => t.replace(/<xdr:(\w+)Anchor[^>]*>.*?<\/xdr:\1Anchor>/, ''));
    const s = (await reopen(f)).book.sheets[0];
    expect([s.cell(2, 0)?.input, s.cell(2, 0)?.structure]).toEqual(['CC', undefined]);
  });
  it('gives a sheet added in Excel nothing of another sheet\'s', async () => {
    const wb = new Workbook(['Data']);
    wb.sheets[0].setCell(0, 0, { input: '1' });
    const board = wb.addSheet('Board'), d = newDashboard();
    d.tiles = [{ id: 1, kind: 'text', text: 'Hello', x: 0, y: 0, w: 4, h: 2 }];
    wb.edit('Dashboard', () => board.setDashboard(d));
    const f = await saved(wb);
    // Data deleted, and Notes added after Board
    edit(f, WB, (t) => t.replace(/<sheets>.*<\/sheets>/, (x) => { const [a, b] = x.match(/<sheet [^>]*\/>/g)!; return `<sheets>${b}${a.replace('name="Data"', 'name="Notes"').replace('sheetId="1"', 'sheetId="3"')}</sheets>`; }).replace(/<definedNames>.*?<\/definedNames>/, ''));
    const got = (await reopen(f)).book.sheets;
    expect(got.filter((s) => s.dashboard).map((s) => s.name)).toEqual(['Board']);
    expect(got.find((s) => s.name === 'Notes')?.cell(0, 0)?.input).toBe('1');
  });
  it('gives nothing to a sheet put in the place of a deleted one', async () => {
    const wb = new Workbook(['Data']);
    wb.sheets[0].setCell(0, 0, { input: '1' });
    const board = wb.addSheet('Board'), d = newDashboard();
    d.tiles = [{ id: 1, kind: 'text', text: 'Hello', x: 0, y: 0, w: 4, h: 2 }];
    wb.edit('Dashboard', () => board.setDashboard(d));
    const f = await saved(wb);
    edit(f, WB, (t) => t.replace('name="Board" sheetId="2"', 'name="Notes" sheetId="3"'));
    expect((await reopen(f)).book.sheets.filter((s) => s.dashboard)).toEqual([]);
  });
  it('goes by the names of the sheets in a file from LibreOffice, which numbers them again', async () => {
    const wb = new Workbook(['Data']);
    const board = wb.addSheet('Board'), d = newDashboard();
    d.tiles = [{ id: 1, kind: 'text', text: 'Hello', x: 0, y: 0, w: 4, h: 2 }];
    wb.edit('Dashboard', () => board.setDashboard(d));
    wb.addSheet('Last').setCell(0, 0, { input: '1' });
    const f = await saved(wb);
    edit(f, WB, (t) => t.replace('name="Data" sheetId="1"', 'name="Data" sheetId="3"').replace('name="Board" sheetId="2"', 'name="Board" sheetId="1"').replace('name="Last" sheetId="3"', 'name="Last" sheetId="2"'));
    f['docProps/app.xml'] = strToU8('<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>LibreOffice/24.2</Application></Properties>');
    expect((await reopen(f)).book.sheets.filter((s) => s.dashboard).map((s) => s.name)).toEqual(['Board']);
  });
  it('takes a structure\'s picture dragged off its cell for that picture, not a second one', async () => {
    const f = await saved(await withStructure());
    const drawing = Object.keys(f).find((k) => /^xl\/drawings\/drawing\d+\.xml$/.test(k))!;
    edit(f, drawing, (t) => t.replace('<xdr:from><xdr:col>0', '<xdr:from><xdr:col>2').replace(/(<xdr:to><xdr:col>)\d+/, '$13'));
    const s = (await reopen(f)).book.sheets[0];
    expect(s.cell(1, 0)?.structure).toBeDefined();
    expect(s.objects).toEqual([]);
  });
  it('shows the SMILES of a copy where different structures were saved as it and its picture is gone', async () => {
    const { f, drawing } = await copied();
    edit(f, drawing, (t) => { const a = /<xdr:(\w+)Anchor[^>]*>.*?<\/xdr:\1Anchor>/.exec(t)!; return t.slice(0, a.index + a[0].length) + '</xdr:wsDr>'; });
    // (a second structure, of another label, saved as the same SMILES)
    edit(f, 'customXml/item1.xml', (t) => {
      const doc = new DOMParser().parseFromString(t, 'text/xml'), root = doc.documentElement;
      const holder = [root, ...Array.from(root.getElementsByTagName('*'))].find((e) => /^\s*\{/.test(e.textContent ?? '') && !e.children.length)!;
      const model = JSON.parse(holder.textContent!);
      const cells = model.sheets[0].cells, x = JSON.parse(JSON.stringify(cells.find((c: { structure?: unknown }) => c.structure)));
      x.structure.atoms[0].label = 'R2';
      model.sheets.push({ ...model.sheets[0], id: 9, name: 'Gone', cells: [x] });
      holder.textContent = JSON.stringify(model);
      return new XMLSerializer().serializeToString(doc);
    });
    const c = (await reopen(f)).book.sheets[0].cell(1, 2);
    expect(c?.structure).toBeUndefined();
    expect(c?.input).toBeTruthy();
    expect(c?.style?.numFmt).toBeUndefined();
  });
});

describe('filters on Excel tables', () => {
  const tables = async (first: string, second: string) => {
    const { wb, s } = filled([['A', 'B', '', 'C', 'D'], [1, 2, '', 3, 4], [5, 6, '', 7, 8]]);
    const one = newTable({ r1: 0, c1: 0, r2: 2, c2: 1 }, []);
    s.setTables([one, newTable({ r1: 0, c1: 3, r2: 2, c2: 4 }, [one])]);
    const f = await saved(wb);
    [first, second].forEach((x, i) => { if (x) edit(f, `xl/tables/table${i + 1}.xml`, (t) => t.replace(/<autoFilter ref="([^"]*)"\/>/, `<autoFilter ref="$1">${x}</autoFilter>`)); });
    foreign(f);
    return (await reopen(f)).warnings.join(' ');
  };
  const over = '<filterColumn colId="0"><customFilters><customFilter operator="greaterThan" val="2"/></customFilters></filterColumn>';
  it('says so when a condition can\'t be read', async () => {
    expect(await tables('<filterColumn colId="0"><top10 val="1"/></filterColumn>', '')).toMatch(/some filter settings/);
    expect(await tables(over, '')).not.toMatch(/some filter settings/);
  });
  it('says so when the sheet has a filter of its own, though it filters nothing', async () => {
    const { wb, s } = filled([['A', 'B', '', 'C', 'D'], [1, 2, '', 3, 4], [5, 6, '', 7, 8]]);
    s.setTables([newTable({ r1: 0, c1: 0, r2: 2, c2: 1 }, [])]);
    const f = await saved(wb);
    edit(f, 'xl/tables/table1.xml', (t) => t.replace(/<autoFilter ref="([^"]*)"\/>/, `<autoFilter ref="$1">${over}</autoFilter>`));
    edit(f, S1, (t) => t.replace('</sheetData>', '</sheetData><autoFilter ref="D1:E3"/>'));
    foreign(f);
    expect((await reopen(f)).warnings.join(' ')).toMatch(/some filter settings/);
  });
  it('says so when a second table is filtered too', async () => {
    expect(await tables(over, over)).toMatch(/some filter settings/);
  });
});
