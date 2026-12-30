// @vitest-environment jsdom
//
// Coordinators #2389: spreadsheet files (.xlsx, .xls, .ods) that are damaged or made by other programs. Every file is built here:
// element names as in ECMA-376 Part 1 (18.3.1 worksheet, 18.3.1.40 f), [MS-XLS] (NAME 2.4.150, PtgName) and OpenDocument 1.3 Part 3.
// The numbers are made up, not chemistry.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { writeCfb } from '../src/io/cfb';
import { soundChart } from '../src/io/clip-check';
import { readOds } from '../src/io/ods';
import { readXls } from '../src/io/xls';
import { readXlsx, writeXlsx, type ModelSheet } from '../src/io/xlsx';
import { readChartXml } from '../src/io/xlsx-chart';
import { shownNotes } from '../src/io/xlsx-notes';
import { restoreSheet, STILL } from '../src/io/xlsx-relocate';
import type { Chart } from '../src/sheet/chart';
import { newChartBox } from '../src/sheet/chart-box';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../src/sheet/layout';
import { ERR } from '../src/sheet/values';
import { makeStructure, Sheet, Workbook } from '../src/sheet/workbook';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const zip = (f: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(v)])));
const rels = (x: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
/** A workbook of one sheet with this in it; `more` are other parts, `links` the sheet's relationships. */
const excel = (sheet: string, more: Record<string, string> = {}, links = '', book = '') => zip({
  '_rels/.rels': rels(`<Relationship Id="a" Type="${R}/officeDocument" Target="xl/workbook.xml"/>`),
  'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="Data" sheetId="1" r:id="r1"/></sheets>${book}</workbook>`,
  'xl/_rels/workbook.xml.rels': rels(`<Relationship Id="r1" Type="${R}/worksheet" Target="worksheets/s1.xml"/>`),
  'xl/worksheets/s1.xml': `<worksheet xmlns="${M}" xmlns:r="${R}">${sheet}</worksheet>`,
  ...(links ? { 'xl/worksheets/_rels/s1.xml.rels': rels(links) } : {}), ...more,
});
/** A saved file with the text of its parts changed. */
const changed = (bytes: Uint8Array, change: (path: string, xml: string) => string) => zipSync(Object.fromEntries(Object.entries(unzipSync(bytes)).map(([p, b]) => [p, /\.(?:xml|rels)$/.test(p) ? strToU8(change(p, strFromU8(b))) : b])));
const inputs = (s: Sheet, ...at: [number, number][]) => at.map(([r, c]) => s.cell(r, c)?.input);
/** No pictures of structures, which are not what is tried here. */
const PICTURES = { box: () => ({ w: 60, h: 40 }), png: async () => null, async cdx() { return null; } };
/** How long something takes, in ms. */
const took = async (f: () => unknown) => { const t = performance.now(); await f(); return performance.now() - t; };

describe('an Excel file', () => {
  it('has the cells past column XFD left out, not put in the next row', async () => {
    const { book, warnings } = await readXlsx(excel('<sheetData><row r="1"><c r="XFD1"><v>1</v></c><c><v>2</v></c><c><v>3</v></c></row></sheetData>'));
    expect([book.sheet.value(0, 16383), book.sheet.value(1, 0), book.sheet.value(1, 1)]).toEqual([1, null, null]);
    expect(warnings.join(' ')).toContain('cells past column XFD');
  });

  it('gives each cell of a shared formula its own references, with a table, another workbook or A1:INDEX(…) in it too', async () => {
    const f = [`Table1[[#This Row],[A1 mL]]*B1`, `[1]Data!A1+$B$1+C1`, `SUM(A1:INDEX(A:A,ROW()))+LOG10(C1)`, `"A1"&'[1]B1 x'!A1&T1[B1]`];
    const cells = (r: number, one: boolean) => f.map((t, i) => `<c r="${'EFGH'[i]}${r}"><f t="shared" ${one ? `ref="${'EFGH'[i]}1:${'EFGH'[i]}2" ` : ''}si="${i}">${one ? t.replace(/"/g, '&quot;').replace(/&(?!quot;)/g, '&amp;') : ''}</f><v>1</v></c>`).join('');
    const { book } = await readXlsx(excel(`<sheetData><row r="1">${cells(1, true)}</row><row r="2">${cells(2, false)}</row></sheetData>`));
    expect(inputs(book.sheet, [1, 4], [1, 5], [1, 6], [1, 7])).toEqual([`=Table1[[#This Row],[A1 mL]]*B2`, `=[1]Data!A2+$B$1+C2`, `=SUM(A2:INDEX(A:A,ROW()))+LOG10(C2)`, `="A1"&'[1]B1 x'!A2&T1[B1]`]);
  });

  it('keeps the widths of its columns when one of them has no number', async () => {
    const { book } = await readXlsx(excel('<cols><col min="x" max="3" width="30"/><col min="2" max="2" width="30" customWidth="1"/></cols><sheetData/>'));
    expect([...book.sheet.colWidths.keys()]).toEqual([1]);
  });

  it('opens with thousands of array formulas over whole columns', async () => {
    const cells = Array.from({ length: 300 }, (_, i) => `<c><f t="array" ref="A1:A1048576">${i}</f><v>1</v></c>`).join('');
    // (counted, not timed: listing each formula by every 16 rows it covers is 65,536 steps for each, 19.7 million here)
    let book: Workbook | undefined, listed = 0;
    const push = Array.prototype.push;
    Array.prototype.push = function (this: unknown[], ...items: unknown[]) { listed++; return push.apply(this, items); };
    try { ({ book } = await readXlsx(excel(`<sheetData><row r="1">${cells}</row></sheetData>`))); } finally { Array.prototype.push = push; }
    expect(listed).toBeLessThan(15_000_000);
    expect(book!.sheets).toHaveLength(1);
  }, 60_000);

  it('saves a sheet name Excel refuses without losing the chemistry', async () => {
    const book = new Workbook(['Data']), s = book.sheet;
    // (a stand-in for the engine: every structure is ethanol)
    book.chem = { structure: () => ({ smiles: 'CCO', props: {} }), smiles: () => null, version: 0 } as never;
    book.build(() => { s.setCell(0, 0, { structure: makeStructure({ atoms: [{ id: 1, x: 0, y: 0, z: 6 }], bonds: [], captions: [], arrows: [], shapes: [] } as never) }); s.setInput(1, 0, '=A1'); });
    const was = s.value(1, 0);
    s.name = 'a/b';
    const { book: back } = await readXlsx(await writeXlsx(book, PICTURES as never));
    expect(was).toBe('CCO');
    expect([back.sheet.name, strFromU8(unzipSync(await writeXlsx(book, PICTURES as never))['xl/worksheets/sheet1.xml']).includes('CCO')]).toEqual(['a_b', true]);
    // (as the app's engine is: it has the answers of the structures it was asked about, and says busy of any other)
    const known = s.cell(0, 0)!.structure!.id;
    book.chem = { structure: (x: { id: number }) => (x.id === known ? { smiles: 'CCO', props: {} } : ERR.busy()), smiles: () => null, version: 0 } as never;
    const xml = strFromU8(unzipSync(await writeXlsx(book, PICTURES as never))['xl/worksheets/sheet1.xml']);
    expect([xml.includes('CCO'), /#(?:VALUE|BUSY)!/.test(xml)]).toEqual([true, false]);
  });

  it('leaves out a rule of its own part whose cells or looks are no cells or looks there are', async () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.build(() => { s.setInput(0, 0, '5'); s.setCondFormats([{ id: 1, ranges: [{ r1: 0, c1: 0, r2: 3, c2: 0 }], rule: { kind: 'cells', op: 'gt', value: 1, look: { bold: true } } }] as never); });
    const q = '&quot;';
    // (as if Chemweave had kept the rule in its own part alone, with `from` changed to `to` in it)
    const open = async (from: string, to: string) => (await readXlsx(changed(await writeXlsx(wb, {} as never), (p, xml) => (p.startsWith('customXml/') ? xml.replace(`${q}condFormats${q}:[`, `${q}cfLeftOut${q}:[1],${q}condFormats${q}:[`).replace(from, to)
      : xml.replace(/<conditionalFormatting.*<\/conditionalFormatting>/s, ''))))).book;
    expect((await open('', '')).sheet.condFormats).toHaveLength(1);
    expect((await open(`${q}r1${q}:0`, `${q}r1${q}:-900000`)).sheet.condFormats).toEqual([]);
    expect((await open(`${q}bold${q}:true`, `${q}bold${q}:true,${q}fileLook${q}:{${q}numFmt${q}:${q}&lt;/dxf&gt;&lt;dxf&gt;${q}}`)).sheet.condFormats).toEqual([]);
    const rule = `{${q}kind${q}:${q}cells${q},${q}op${q}:${q}gt${q},${q}value${q}:1,`;
    for (const bad of [`{${q}kind${q}:${q}top${q},${q}n${q}:${q}1/&gt;${q},`, `{${q}kind${q}:${q}average${q},${q}stdDev${q}:${q}1/&gt;${q},`, `{${q}kind${q}:${q}cells${q},${q}op${q}:${q}constructor${q},${q}value${q}:1,`, `{${q}kind${q}:${q}scale${q},${q}stops${q}:[null,null],`,
      `{${q}kind${q}:${q}bar${q},${q}color${q}:7,`, `{${q}kind${q}:${q}icons${q},${q}set${q}:${q}constructor${q},`, `{${q}kind${q}:${q}made up${q},`]) expect((await open(rule, bad)).sheet.condFormats, bad).toEqual([]);
    // (a damaged one is left out alone)
    wb.build(() => s.setCondFormats([...s.condFormats, { id: 2, ranges: [{ r1: 5, c1: 0, r2: 6, c2: 0 }], rule: { kind: 'duplicates', look: { bold: true } } }] as never));
    const both = await readXlsx(changed(await writeXlsx(wb, {} as never), (p, xml) => (p.startsWith('customXml/') ? xml.replace(`${q}condFormats${q}:[`, `${q}cfLeftOut${q}:[1,2],${q}condFormats${q}:[`).replace(`${q}r1${q}:0`, `${q}r1${q}:-1`)
      : xml.replace(/<conditionalFormatting.*<\/conditionalFormatting>/s, ''))));
    expect(both.book.sheet.condFormats.map((x) => x.rule.kind)).toEqual(['duplicates']);
    expect(both.warnings.join(' ')).toContain('1 conditional formatting or Data Validation rule');
  });

  it('keeps no cell for every column of a row whose Formula Style is off', () => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.build(() => { for (let c = 0; c < 2000; c++) s.colStyles.set(c, { bold: true }); });
    restoreSheet(s, { name: 'S', id: 1, cells: [], defs: [], chemCols: [], chemOffRows: [3, 5, 7] } as unknown as ModelSheet, new Map(), STILL, new Map(), (a, b) => a === b, '');
    expect(s.cells.size).toBe(0);
    expect([s.styleAt(3, 1999), s.styleAt(4, 1999), s.styleAt(5, 0)]).toEqual([{ bold: true, chem: false }, { bold: true }, { bold: true, chem: false }]);
  });

  it('opens with a chart whose trendline or look is of a kind there is not', async () => {
    const c = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
    const { chart } = readChartXml(new DOMParser().parseFromString(`<c:chartSpace ${c}><c:chart><c:plotArea><c:scatterChart><c:ser><c:idx val="0"/><c:trendline><c:trendlineType val="constructor"/><c:intercept val="1"/></c:trendline><c:yVal><c:numRef><c:f>Data!$A$1:$A$3</c:f></c:numRef></c:yVal></c:ser></c:scatterChart></c:plotArea></c:chart></c:chartSpace>`, 'application/xml'), 1, { row: 0, col: 0, dx: 0, dy: 0 }, 300, 200) as never as { chart: Chart };
    expect(chart.series[0].fit).toBeUndefined();
    const box = newChartBox('scatter'), with1 = (more: object) => soundChart({ ...box, chart: { ...box.chart, series: [{ ...box.chart.series[0], ...more }] } });
    expect([{}, { marker: 'cross', dash: 'dot', scheme: '<a:schemeClr val="accent1"><a:lumMod val="75000"/></a:schemeClr>' }].map(with1)).toEqual([true, true]);
    expect([{ marker: 'constructor' }, { dash: 'x"/>' }, { scheme: '</a:solidFill><x/>' }].map(with1)).toEqual([false, false, false]);
  });

  it('opens with many charts that end at the last row, each as tall as its rows', async () => {
    const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing', C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
    const at = (row: number, to: number) => `<xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${to}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${row + 2}" name="Chart ${row}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><a:graphic><a:graphicData uri="${C}"><c:chart r:id="c"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
    const bytes = excel('<cols><col min="2" max="2" width="20" customWidth="1"/></cols><sheetData><row r="5" ht="60" customHeight="1"/><row r="6" hidden="1"/></sheetData><drawing r:id="d"/>', {
      'xl/drawings/d.xml': `<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}" xmlns:c="${C}">${at(0, 10)}${Array.from({ length: 800 }, (_, i) => at(i + 1, 1048575)).join('')}</xdr:wsDr>`,
      'xl/drawings/_rels/d.xml.rels': rels(`<Relationship Id="c" Type="${R}/chart" Target="../charts/c.xml"/>`),
      'xl/charts/c.xml': `<c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:lineChart><c:ser><c:idx val="0"/><c:val><c:numRef><c:f>Data!$A$1:$A$3</c:f></c:numRef></c:val></c:ser></c:lineChart></c:plotArea></c:chart></c:chartSpace>`,
    }, `<Relationship Id="d" Type="${R}/drawing" Target="../drawings/d.xml"/>`);
    let sheet!: Sheet;
    expect(await took(async () => { sheet = (await readXlsx(bytes)).book.sheet; })).toBeLessThan(4000);
    expect(sheet.charts).toHaveLength(801);
    // (its size: ten rows, one 60 pt tall (80 px) and one hidden, and two columns)
    const rows = (n: number) => n * DEFAULT_ROW_H + 80;
    expect([sheet.charts[0], sheet.charts[1]].map((c) => [Math.round(c.w - DEFAULT_COL_W), Math.round(c.h)])).toEqual([[sheet.colWidths.get(1), rows(8)], [sheet.colWidths.get(1), rows(1048572)]]);
  }, 60_000);

  it('opens with an embedded object whose place is never finished', async () => {
    const part = '<from/><col>1</col><row>1</row>';
    const bytes = excel(`<sheetData/><oleObjects><oleObject progId="Word.Document.12" shapeId="1025" r:id="o"><objectPr><anchor>${part.repeat(260)}</anchor></objectPr></oleObject></oleObjects>`, { 'xl/embeddings/o.docx': 'made up' }, `<Relationship Id="o" Type="${R}/package" Target="../embeddings/o.docx"/>`);
    let sheet!: Sheet;
    expect(await took(async () => { sheet = (await readXlsx(bytes)).book.sheet; })).toBeLessThan(3000);
    // (nor when its last cell is there and the ones before it are not finished)
    const open = excel(`<sheetData/><oleObjects><oleObject progId="Word.Document.12" shapeId="1025" r:id="o"><objectPr><anchor>${'<from/>'.repeat(2000)}${'x'.repeat(400_000)}<col>1</col><row>1</row><to/><col>2</col><row>2</row></anchor></objectPr></oleObject></oleObjects>`, { 'xl/embeddings/o.docx': 'made up' }, `<Relationship Id="o" Type="${R}/package" Target="../embeddings/o.docx"/>`);
    expect(await took(() => readXlsx(open))).toBeLessThan(3000);
    expect(sheet.ole!.map((x) => [x.progId, x.at])).toEqual([['Word.Document.12', undefined]]);
    // (nor when the shape of its old drawing has thousands of tags that aren't finished)
    const shape = `<v:shape id="_x0000_s1025">${'<from '.repeat(60_000)}<x:ClientData><x:Anchor>1, 0, 1, 0, 3, 0, 4, 0</x:Anchor></x:ClientData></v:shape>`;
    const old = excel(`<sheetData/><oleObjects><oleObject progId="Word.Document.12" shapeId="1025" r:id="o"/></oleObjects><legacyDrawing r:id="v"/>`, { 'xl/embeddings/o.docx': 'made up', 'xl/drawings/v.vml': `<xml>${shape}</xml>` },
      `<Relationship Id="o" Type="${R}/package" Target="../embeddings/o.docx"/><Relationship Id="v" Type="${R}/vmlDrawing" Target="../drawings/v.vml"/>`);
    expect(await took(async () => { sheet = (await readXlsx(old)).book.sheet; })).toBeLessThan(3000);
    expect(sheet.ole!.map((x) => x.at)).toEqual([[1, 1, 3, 4]]);
  }, 60_000);

  it('opens with sparklines and custom views on cells past the sheet, and is saved again', async () => {
    const X = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main', far = 'Z'.repeat(230);
    const { book } = await readXlsx(excel(`<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><customSheetViews><customSheetView guid="{00000000-0000-0000-0000-000000000001}"><selection activeCell="${far}1"/></customSheetView></customSheetViews>` +
      `<extLst><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" xmlns:x14="${X}"><x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:sparklineGroup><x14:sparklines><x14:sparkline><xm:f>Data!A1:A1</xm:f><xm:sqref>${far}1</xm:sqref></x14:sparkline><x14:sparkline><xm:f>Data!A1:A1</xm:f><xm:sqref>C1</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst>`,
    {}, '', '<customWorkbookViews><customWorkbookView name="Mine" guid="{00000000-0000-0000-0000-000000000001}" activeSheetId="1"/></customWorkbookViews>'));
    expect(book.sheet.sparklines.flatMap((g) => g.items.map((x) => [x.row, x.col]))).toEqual([[0, 2]]);
    expect(book.customViews.flatMap((v) => v.sheets.map((x) => x.active))).toEqual([[0, 0]]);
    expect((await readXlsx(await writeXlsx(book, {} as never))).book.sheet.sparklines).toHaveLength(1);
  });

  it('reads the notes of a VML drawing whose shapes are never closed', async () => {
    const note = '<v:shape id="a" style="visibility:visible"><x:ClientData><x:Row>1</x:Row><x:Column>2</x:Column></x:ClientData></v:shape>';
    let got = new Set<number>();
    expect(await took(() => { got = shownNotes(`<xml><v:shapetype id="t"/><v:shape id="b"/>${note}${'<v:shape>'.repeat(40_000)}</xml>`); })).toBeLessThan(1000);
    expect([...got]).toEqual([16384 + 2]);
  }, 60_000);
});

describe('an old Excel file (.xls)', () => {
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff], u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)], latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
  const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...Array(12).fill(0)]), EOF = rec(0x000a, []);
  const SHEET = (at: number, name: string) => rec(0x0085, [...u32(at), 0, 0, name.length, 0, ...latin(name)]);
  const NAME = (name: string, itab: number, rgce: number[]) => rec(0x0018, [...u16(0), 0, name.length, ...u16(rgce.length), ...u16(0), ...u16(itab), 0, 0, 0, 0, 0, ...latin(name), ...rgce]);
  const FORMULA = (r: number, cached: number, rgce: number[]) => rec(0x0006, [...u16(r), ...u16(0), ...u16(0), ...f64(cached), ...u16(0), ...u32(0), ...u16(rgce.length), ...rgce]);
  const INT = (n: number) => [0x1e, ...u16(n)], USE = (n: number) => [0x23, ...u16(n), 0, 0];
  const file = (names: number[], sheets: number[][]) => {
    const head = (at: number[]) => [...BOF(5), ...at.flatMap((a, i) => SHEET(a, `S${i + 1}`)), ...names, ...EOF];
    let at = head(sheets.map(() => 0)).length;
    const from = sheets.map((s) => { const a = at; at += s.length; return a; });
    return writeCfb([['Workbook', new Uint8Array([...head(from), ...sheets.flat()])]]);
  };

  it('keeps a name that is a cell in today\'s larger sheets, with an underscore before it', () => {
    const { book, warnings } = readXls(file([...NAME('RUN1', 0, INT(7)), ...NAME('_run1', 0, INT(9)), ...NAME('Dose', 0, USE(1))], [[...BOF(0x10), ...FORMULA(0, 14, [...USE(1), ...INT(2), 0x05]), ...EOF]]));
    expect(book.sheet.cell(0, 0)?.input).toBe('=__RUN1*2');
    expect(book.sheet.value(0, 0)).toBe(14);
    expect(book.names.map((n) => [n.name, n.formula])).toEqual([['__RUN1', '=7'], ['_run1', '=9'], ['Dose', '=__RUN1']]);
    expect(warnings.join(' ')).toContain('RUN1 is now __RUN1');
    // (a name of each sheet: the same new one for both, as they had one)
    const two = readXls(file([...NAME('RUN1', 1, INT(7)), ...NAME('RUN1', 2, INT(9))], [[...BOF(0x10), ...FORMULA(0, 7, USE(1)), ...EOF], [...BOF(0x10), ...FORMULA(0, 9, USE(2)), ...EOF]])).book;
    expect(two.sheets.map((s) => [s.cell(0, 0)?.input, s.value(0, 0)])).toEqual([['=_RUN1', 7], ['=_RUN1', 9]]);
  });

  it('says which sheet a name of another sheet belongs to', () => {
    const { book } = readXls(file([...NAME('Rate', 0, INT(1)), ...NAME('Rate', 2, INT(5))], [[...BOF(0x10), ...FORMULA(0, 5, USE(2)), ...FORMULA(1, 1, USE(1)), ...EOF], [...BOF(0x10), ...FORMULA(0, 5, USE(2)), ...EOF]]));
    expect(book.sheets.map((s) => [s.cell(0, 0)?.input, s.value(0, 0)])).toEqual([["='S2'!Rate", 5], ['=Rate', 5]].map(([f, v], i) => [i ? f : book.sheets[0].cell(0, 0)?.input, v]));
    expect(String(book.sheets[0].cell(0, 0)?.input).replace(/'/g, '')).toBe('=S2!Rate');
    expect(book.sheets[0].cell(1, 0)?.input).toBe('=Rate');
  });
});

describe('an OpenDocument spreadsheet', () => {
  const O = 'urn:oasis:names:tc:opendocument:xmlns:';
  const open = (table: string, styles = '') => readOds(zip({
    mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
    'content.xml': `<office:document-content xmlns:office="${O}office:1.0" xmlns:table="${O}table:1.0" xmlns:text="${O}text:1.0" xmlns:style="${O}style:1.0"><office:automatic-styles>${styles}</office:automatic-styles><office:body><office:spreadsheet><table:table table:name="S">${table}</table:table></office:spreadsheet></office:body></office:document-content>`,
  }));
  const num = (v: number, more = '') => `<table:table-cell office:value-type="float" office:value="${v}" ${more}/>`;

  it('keeps no more tall rows than there is room for when their only value is past the last column', () => {
    const style = '<style:style style:name="tall" style:family="table-row"><style:table-row-properties style:row-height="2cm" style:use-optimal-row-height="false"/></style:style>';
    const rows = `<table:table-row table:style-name="tall" table:number-rows-repeated="1000000"><table:table-cell table:number-columns-repeated="16384"/>${num(9)}</table:table-row><table:table-row>${num(5)}</table:table-row>`;
    const { book } = open(`${rows}</table:table><table:table table:name="T">${rows}</table:table><table:table table:name="U">${rows}`, style);
    expect(book.sheets.map((s) => s.value(1_000_000, 0))).toEqual([5, 5, 5]);
    expect(book.sheets.reduce((n, s) => n + s.rowHeights.size, 0)).toBeLessThan(2_001_000);
  }, 60_000);

  it('opens with empty text across columns whose looks say nothing', async () => {
    const columns = Array.from({ length: 16384 }, (_, i) => `<table:table-column table:default-cell-style-name="${i % 2 ? 'a' : 'b'}"/>`).join('');
    const empty = '<table:table-row><table:table-cell table:number-columns-repeated="16384" office:value-type="string"><text:p/></table:table-cell></table:table-row>';
    const plain = (n: string) => `<style:style style:name="${n}" style:family="table-cell"/>`;
    let book: Workbook | undefined;
    expect(await took(() => { ({ book } = open(columns + empty.repeat(3000) + `<table:table-row>${num(5)}</table:table-row>`, plain('a') + plain('b'))); })).toBeLessThan(3000);
    expect(book!.sheet.value(3000, 0)).toBe(5);
  }, 60_000);

  it('opens with rows, or a cell\u2019s text, inside thousands of groups', () => {
    const deep = (name: string, inside: string) => `<${name}>`.repeat(4900) + inside + `</${name}>`.repeat(4900);
    expect(open(deep('table:table-row-group', `<table:table-row>${num(5)}</table:table-row>`)).book.sheet.value(0, 0)).toBe(5);
    expect(open(deep('table:table-column-group', '<table:table-column/>') + `<table:table-row>${num(5)}</table:table-row>`).book.sheet.value(0, 0)).toBe(5);
    const { book } = open(`<table:table-row><table:table-cell office:value-type="string"><text:p>a${deep('text:span', 'b<text:tab/>c')}d</text:p></table:table-cell></table:table-row>`);
    expect(book.sheet.value(0, 0)).toBe('ab\tcd');
  }, 60_000);

  it('reads no more cells for many filters than for one', () => {
    const tests = [0, 1, 2, 3].map((k) => `<table:filter-condition table:field-number="${k}" table:value="z" table:operator="="/>`).join('');
    const filters = Array.from({ length: 30 }, (_, i) => `<table:database-range table:name="f${i}" table:target-range-address="S.A1:S.D60001"><table:filter><table:filter-and>${tests}</table:filter-and></table:filter></table:database-range>`).join('');
    const rows = `<table:table-row>${num(1).repeat(4)}</table:table-row><table:table-row table:number-rows-repeated="59999">${num(1).repeat(4)}</table:table-row><table:table-row table:visibility="filter">${num(1).repeat(4)}</table:table-row>`;
    const was = Sheet.prototype.shownText;
    let looked = 0;
    Sheet.prototype.shownText = () => { looked++; return ''; };
    try { open(`${rows}</table:table><table:database-ranges>${filters}</table:database-ranges><table:table table:name="T">`); } finally { Sheet.prototype.shownText = was; }
    expect(looked).toBeGreaterThan(200_000);
    expect(looked).toBeLessThanOrEqual(8_000_000); // (each cell read twice: for the values shown, then to see that the same rows hide)
  }, 60_000);

  it('has no filter from a range that starts past its last row', () => {
    const filter = '<table:database-range table:name="f" table:target-range-address="S.A10:S.A20"><table:filter><table:filter-condition table:field-number="0" table:value="z" table:operator="="/></table:filter></table:database-range>';
    const { book } = open(`<table:table-row>${num(1)}</table:table-row><table:table-row table:visibility="filter">${num(1)}</table:table-row></table:table><table:database-ranges>${filter}</table:database-ranges><table:table table:name="T">`);
    expect(book.sheets[0].filter).toBeNull();
  });
});
