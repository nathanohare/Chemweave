// @vitest-environment jsdom
//
// Coordinators #2244 and #2389: links in old .xls files, kept PivotTables whose records were typed over, and
// damaged looks of conditional formatting. Every file is built here; the numbers are made up, not chemistry values.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { writeCfb } from '../src/io/cfb';
import { Package, REL } from '../src/io/ooxml';
import { readXls } from '../src/io/xls';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const changed = (bytes: Uint8Array, change: (xml: string, name: string) => string): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(unzipSync(bytes)).map(([name, data]) => [name, /\.(?:xml|rels)$/.test(name) ? strToU8(change(strFromU8(data), name)) : new Uint8Array(data)])));
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);

describe('an old Excel file (.xls)', () => {
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff], u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)], latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const wide = (t: string) => [...t].flatMap((c) => u16(c.charCodeAt(0))), hex = (t: string) => t.match(/../g)!.map((x) => parseInt(x, 16));
  const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...Array(12).fill(0)]), EOF = rec(0x000a, []);
  const NAME = (name: string, itab: number, rgce: number[]) => rec(0x0018, [...u16(0), 0, name.length, ...u16(rgce.length), ...u16(0), ...u16(itab), 0, 0, 0, 0, 0, ...latin(name), ...rgce]);
  const LABEL = (r: number, text: string) => rec(0x0204, [...u16(r), ...u16(0), ...u16(0), ...u16(text.length), 0, ...latin(text)]);
  /** A workbook with one sheet, and these records before it and in it. */
  const file = (names: number[], sheet: number[], page: number[] = []) => {
    const head = (at: number) => [...BOF(5), ...page, ...rec(0x0085, [...u32(at), 0, 0, 4, 0, ...latin('Data')]), ...names, ...EOF];
    return writeCfb([['Workbook', new Uint8Array([...head(head(0).length), ...BOF(0x10), ...sheet, ...EOF])]]);
  };
  // [MS-XLS] 2.4.140 HLink, and [MS-OSHARED] 2.3.7.1 Hyperlink Object with its strings (2.3.7.9), web address (2.3.7.6) and file (2.3.7.8)
  const text = (t: string) => [...u32(t.length + 1), ...wide(`${t}\0`)];
  const URL_ID = hex('e0c9ea79f9bace118c8200aa004ba90b'), FILE_ID = hex('0303000000000000c000000000000046');
  const web = (t: string) => { const b = wide(`${t}\0`); return [...URL_ID, ...u32(b.length), ...b]; };
  const inFile = (up: number, short: string, whole = '') => [...FILE_ID, ...u16(up), ...u32(short.length + 1), ...latin(`${short}\0`), 0xff, 0xff, 0xad, 0xde, ...Array(20).fill(0), ...(whole ? [...u32(2 * whole.length + 6), ...u32(2 * whole.length), 3, 0, ...wide(whole)] : u32(0))];
  const HLINK = (r1: number, r2: number, flags: number, ...data: number[][]) => rec(0x01b8, [...u16(r1), ...u16(r2), ...u16(0), ...u16(0), ...hex('d0c9ea79f9bace118c8200aa004ba90b'), ...u32(2), ...u32(flags), ...data.flat()]);
  const linksOf = (...links: number[][]) => { const { book } = readXls(file([], [...[0, 1, 2].flatMap((r) => LABEL(r, `x${r}`)), ...links.flat()])); return [0, 1, 2].map((r) => [book.sheet.cell(r, 0)?.input, book.sheet.cell(r, 0)?.link]); };

  it('keeps the links of its cells', () => {
    expect(linksOf(HLINK(0, 0, 0x17, text('Shown'), web('https://example.org/a?b=1')), HLINK(1, 2, 0x8, text('Data!A1')))).toEqual([['x0', 'https://example.org/a?b=1'], ['x1', '#Data!A1'], ['x2', '#Data!A1']]);
    // (a file two folders up, one whose name isn't in the code page, and a place in another workbook)
    expect(linksOf(HLINK(0, 0, 0x1, inFile(2, 'data\\run.pdf')), HLINK(1, 1, 0x3, inFile(0, 'C:\\_.pdf', 'C:\\\u0394G.pdf')), HLINK(2, 2, 0x9, inFile(0, 'Book2.xls'), text('Sheet1!B2'))).map((x) => x[1])).toEqual(['..\\..\\data\\run.pdf', 'C:\\\u0394G.pdf', 'Book2.xls#Sheet1!B2']);
    // (a % or # in a file's name is the name's own; one that says its folders up in its long form has them once)
    expect(linksOf(HLINK(0, 0, 0x1, inFile(0, 'yield %41.pdf')), HLINK(1, 1, 0x1, inFile(1, 'x.pdf', '..\\\u0394.pdf')), HLINK(2, 2, 0x3, web('https://example.org/1')), HLINK(2, 2, 0x3, web('https://example.org/2'))).map((x) => x[1])).toEqual(['yield %41.pdf', '..\\\u0394.pdf', 'https://example.org/2']);
    // (a damaged one is none, and does the others no harm)
    expect(linksOf(HLINK(0, 0, 0x1, URL_ID, u32(0xffffffff)), HLINK(1, 1, 0x8, u32(0x7fffffff)), HLINK(2, 2, 0x3, web('https://example.org'))).map((x) => x[1])).toEqual([undefined, undefined, 'https://example.org']);
  });

  it('reads the names of files and folders in links as they are', () => {
    // (a name that starts with two points and isn't a folder up; a network path in the string form, with a % and a # of its own)
    expect(linksOf(HLINK(0, 0, 0x1, inFile(1, '..notes.pdf')), HLINK(1, 1, 0x103, text('\\\\lab\\share\\10%20 #1.pdf')), HLINK(2, 2, 0x103, text('https://example.org/a%20b#c'))).map((x) => x[1])).toEqual(['..\\..notes.pdf', '\\\\lab\\share\\10%20 #1.pdf', 'https://example.org/a%20b#c']);
    // (a long form said to be of no bytes is none, and one ends where it says)
    const long = (n: number) => { const b = inFile(0, 'short.pdf', 'long.pdfxx'), at = b.length - 26; return [...b.slice(0, at), ...u32(n), ...b.slice(at + 4)]; };
    expect(linksOf(HLINK(0, 0, 0x1, long(0)), HLINK(1, 1, 0x1, long(16))).map((x) => x[1]).slice(0, 2)).toEqual(['short.pdf', 'long.pdf']);
    // (a damaged second link of a cell doesn't take the first away)
    expect(linksOf(HLINK(0, 0, 0x3, web('https://example.org')), HLINK(0, 0, 0x1, URL_ID, u32(0xffffffff)))[0][1]).toBe('https://example.org');
    // (a short name in the workbook's code page, 1251: the byte 0xC4 is \u0414)
    const { book } = readXls(file([], [...LABEL(0, 'x'), ...HLINK(0, 0, 0x1, inFile(0, '\u00c4.pdf'))], rec(0x0042, u16(1251))));
    expect(book.sheet.cell(0, 0)?.link).toBe('\u0414.pdf');
  });

  it('stops a link on a whole sheet past the last cell in use, and says so', () => {
    const all = rec(0x01b8, [...u16(0), ...u16(65535), ...u16(0), ...u16(255), ...HLINK(0, 0, 0x3, web('https://example.org')).slice(12)]);
    const { book, warnings } = readXls(file([], [...LABEL(0, 'x'), ...all]));
    expect(book.sheet.cells.size).toBe(100_000);
    expect(book.sheet.cell(0, 0)?.link).toBe('https://example.org');
    expect(warnings).toContain('Links on cells past the last one in use were left out.');
  });

  it('says which names it gave an underscore where only a later one of them could be read', () => {
    // (RUN1 is a cell in a sheet of today's size; the first, of no formula, is left out)
    const { book, warnings } = readXls(file([...NAME('RUN1', 0, []), ...NAME('RUN1', 1, [0x1e, 7, 0])], LABEL(0, 'x')));
    expect(book.names.map((n) => n.name)).toEqual(['_RUN1']);
    expect(warnings.join(' ')).toContain('RUN1 is now _RUN1');
  });
});

describe('a PivotTable kept from an Excel file', () => {
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  /** Two columns, and a PivotTable with a calculated field, Double, as Excel writes it. */
  const excelFile = (b2 = '<c r="B2" t="str"><v>5</v></c>'): Uint8Array => {
    const pkg = new Package(), row = (r: number, cells: string[]) => `<row r="${r}">${cells.map((v, c) => `<c r="${'ABCDE'[c]}${r}" t="str"><v>${v}</v></c>`).join('')}</row>`;
    pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
    pkg.relate('xl/workbook.xml', `${RNS}/worksheet`, 'worksheets/sheet1.xml');
    pkg.relate('xl/workbook.xml', `${RNS}/pivotCacheDefinition`, 'pivotCache/pivotCacheDefinition1.xml');
    pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${RNS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets><pivotCaches><pivotCache cacheId="7" r:id="rId2"/></pivotCaches></workbook>`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
    pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}"><sheetData>${row(1, ['Run', 'Yield'])}${row(2, ['a', '']).replace('<c r="B2" t="str"><v></v></c>', b2)}${row(3, ['b', '7'])}${row(6, ['Row Labels', 'Sum of Double'])}${row(7, ['a', '10'])}${row(8, ['b', '14'])}${row(9, ['Grand Total', '24'])}</sheetData></worksheet>`);
    pkg.relate('xl/worksheets/sheet1.xml', `${RNS}/pivotTable`, '../pivotTables/pivotTable1.xml');
    pkg.relate('xl/pivotTables/pivotTable1.xml', `${RNS}/pivotCacheDefinition`, '../pivotCache/pivotCacheDefinition1.xml');
    pkg.add('xl/pivotCache/pivotCacheDefinition1.xml', `<pivotCacheDefinition xmlns="${MAIN}"><cacheSource type="worksheet"><worksheetSource ref="A1:B3" sheet="Data"/></cacheSource><cacheFields count="3"><cacheField name="Run"><sharedItems count="2"><s v="a"/><s v="b"/></sharedItems></cacheField><cacheField name="Yield"><sharedItems/></cacheField><cacheField name="Double" formula="Yield*2" databaseField="0"/></cacheFields></pivotCacheDefinition>`);
    pkg.add('xl/pivotTables/pivotTable1.xml', `<pivotTableDefinition xmlns="${MAIN}" name="P" cacheId="7" dataCaption="Values"><location ref="A6:B9" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/><pivotFields count="3"><pivotField axis="axisRow"><items count="3"><item x="0"/><item x="1"/><item t="default"/></items></pivotField><pivotField/><pivotField dataField="1"/></pivotFields><rowFields count="1"><field x="0"/></rowFields><dataFields count="1"><dataField name="Sum of Double" fld="2"/></dataFields></pivotTableDefinition>`);
    return pkg.build();
  };
  const refreshes = async (change: (wb: Workbook) => void, file = excelFile()) => {
    const { book } = await readXlsx(file);
    expect(book.sheet.pivots[0]?.file).toBeTruthy();
    change(book);
    const xml = part(await writeXlsx(book, pictures), 'xl/pivotCache/pivotCacheDefinition1.xml');
    expect(xml).toContain('formula="Yield*2"');
    return /refreshOnLoad="1"/.test(xml);
  };
  it('is worked out again by Excel once its records were typed over', async () => {
    expect(await refreshes((wb) => wb.edit('Type', () => wb.sheet.setInput(1, 1, '6')))).toBe(true);
    expect(await refreshes(() => undefined)).toBe(false);
    // (typed and put back, and typed beside them)
    expect(await refreshes((wb) => { wb.edit('Type', () => wb.sheet.setInput(1, 1, '6')); wb.undo(); wb.edit('Type', () => wb.sheet.setInput(1, 3, '6')); })).toBe(false);
    // (a formula there whose value a cell elsewhere changes, and one only moved with its records)
    const formula = excelFile('<c r="B2"><f>D1*2</f><v>10</v></c>');
    expect(await refreshes((wb) => wb.edit('Type', () => wb.sheet.setInput(0, 3, '9')), formula)).toBe(true);
    expect(await refreshes((wb) => wb.edit('Insert', () => wb.sheet.insertRows(0, 1)), formula)).toBe(false);
    // (the same characters as a number and as text, and nothing and an empty text)
    const text = excelFile('<c r="B2" t="str"><f>IF(D1=1,5,"5")</f><v>5</v></c>'), empty = excelFile('<c r="B2" t="str"><f>IF(D1=1,"",A99)</f><v></v></c>');
    expect(await refreshes((wb) => wb.edit('Type', () => wb.sheet.setInput(0, 3, '1')), text)).toBe(true);
    expect(await refreshes((wb) => wb.edit('Type', () => wb.sheet.setInput(0, 3, '1')), empty)).toBe(true);
    // (an array entered over both cells, whose second value only changes)
    const array = excelFile('<c r="B2"><f t="array" ref="B2:B3">D1:D2*2</f><v>10</v></c>');
    expect(await refreshes((wb) => wb.edit('Type', () => wb.sheet.setInput(1, 3, '9')), array)).toBe(true);
    expect(await refreshes(() => undefined, array)).toBe(false);
    // (a formula Chemweave has no function for, which keeps Excel's value until a cell it reads changes or it is another one)
    const unknown = excelFile('<c r="B2"><f>CUBESETCOUNT(D1)</f><v>10</v></c>'), after = excelFile('<c r="B2"><f>D2*2</f><v>10</v></c><c r="D2"><f>CUBESETCOUNT(D1)</f><v>5</v></c>');
    for (const file of [unknown, after]) {
      expect(await refreshes(() => undefined, file)).toBe(false);
      expect(await refreshes((wb) => wb.edit('Type', () => wb.sheet.setInput(0, 3, '9')), file)).toBe(true);
    }
    expect(await refreshes((wb) => wb.edit('Type', () => wb.sheet.setInput(1, 1, '=CUBESETCOUNT(D3)')), unknown)).toBe(true);
  });
});

describe('a damaged look of a rule in Chemweave\'s own part', () => {
  it('is left out with its rule, and a sound one is kept', async () => {
    const wb = new Workbook(), s = wb.sheet, q = '&quot;';
    wb.build(() => { s.setInput(0, 0, '5'); s.setCondFormats([{ id: 1, ranges: [{ r1: 0, c1: 0, r2: 3, c2: 0 }], rule: { kind: 'cells', op: 'gt', value: 1, look: { bold: true } } }] as never); });
    const saved = await writeXlsx(wb, pictures);
    const rules = async (key: string, xml: string) => {
      const { book, warnings } = await readXlsx(changed(saved, (p, name) => (name.startsWith('customXml/') ? p.replace(`${q}condFormats${q}:[`, `${q}cfLeftOut${q}:[1],${q}condFormats${q}:[`).replace(`${q}bold${q}:true`, `${q}bold${q}:true,${q}fileLook${q}:{${q}${key}${q}:${q}${xml.replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '\\&quot;')}${q}}`)
        : p.replace(/<conditionalFormatting.*<\/conditionalFormatting>/s, ''))));
      return [book.sheet.condFormats.length, warnings.some((w) => w.includes('left out where Excel has none'))];
    };
    expect(await rules('font', '<strike val="1"/>')).toEqual([1, false]);
    expect(await rules('border', '<border/>')).toEqual([1, false]);
    expect(await rules('border', '<border><left style="thin"><color rgb="FF000000"/></left> <right/></border>')).toEqual([1, false]);
    for (const [key, xml] of [['border', '<fill/>'], ['font', ''], ['font', '<rFont val="Arial"/>'], ['border', '<border><SCRIPT/></border>'], ['border', '<border><left><color><color/></color></left></border>'], ['border', '<border><left><x:a xmlns:x="urn:x"/></left></border>'],
      ['border', '<border><!-- a --></border>'], ['border', '<border><?a b?></border>'], ['border', '<border xmlns:x="urn:x" x:a="1"/>'], ['font', `${'<b>'.repeat(3000)}${'</b>'.repeat(3000)}`], ['font', '<x:script xmlns:x="http://www.w3.org/1999/xhtml">1</x:script>'], ['font', '<dxf/>'], ['other', '<other/>'], ['font', '<b/>text'], ['border', '<border/><border/>']]) expect(await rules(key, xml), xml).toEqual([0, true]);
  });
});
