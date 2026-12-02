// @vitest-environment jsdom
//
// Spreadsheet batch 9 ([B]): error constants, spilled cells edited in Excel, scatter charts of a
// dashboard with their own x values, OpenDocument sheet renames, durations, percentages and long
// column runs, the code page of old .xls files, 1904 dates kept from formulas, a ChemDraw object
// over an edited cell, rich text on text that looks like a number, and people of threaded comments.
// Every file is built here (nothing made by another program); the chemistry is textbook.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { readXls, decoderForCodePage } from '../src/io/xls';
import { readOds } from '../src/io/ods';
import { writeCfb } from '../src/io/cfb';
import { chemdrawObject } from '../src/io/ole-object';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import { isError } from '../src/sheet/values';
import { parseRange } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { newDashboard, resolveSource, chartOfColumns, type ChartTile } from '../src/sheet/dashboard';
import { dashboardStandIn } from '../src/io/xlsx-dashboard';
import type { Contents } from '../src/model';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
/** Text as bytes fflate takes as a file (strToU8's own array can come from another realm under jsdom). */
const u8 = (s: string) => Uint8Array.from(strToU8(s));
const SHEET1 = 'xl/worksheets/sheet1.xml';
/** An .xlsx with its first sheet's XML changed, as another program saving it would. */
const patchSheet = (bytes: Uint8Array, fn: (xml: string) => string): Uint8Array => {
  const files = unzipSync(bytes);
  files[SHEET1] = u8(fn(strFromU8(files[SHEET1])));
  return zipSync(files);
};

// ---- old .xls records, built here one by one ([MS-XLS])
const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const BOF = (version: number, type: number) => rec(0x0809, [...u16(version), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const EOF = rec(0x000a, []);

describe('error constants (batch 9, fix 1)', () => {
  it('typing #N/A, or reading an error cell, gives the error; text that only looks like one stays text through a save', async () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => {
      s.setInput(0, 0, '#N/A'); s.setInput(0, 1, '=ISNA(A1)');
      s.setInput(1, 0, "'#N/A"); s.setInput(1, 1, '=ISNA(A2)');
    });
    wb.recalc();
    expect(isError(s.value(0, 0))).toBe(true);
    expect(s.value(0, 1)).toBe(true);
    expect(s.value(1, 0)).toBe('#N/A');
    expect(s.value(1, 1)).toBe(false);

    const bytes = await writeXlsx(wb, pictures);
    const xml = strFromU8(unzipSync(bytes)[SHEET1]);
    expect(xml).toMatch(/<c r="A1"[^>]* t="e"><v>#N\/A<\/v>/);
    expect(xml).toMatch(/<c r="A2"[^>]* t="s">/);
    const back = (await readXlsx(bytes)).book;
    back.recalc();
    expect(isError(back.sheet.value(0, 0))).toBe(true);
    expect(back.sheet.value(0, 1)).toBe(true);
    expect(back.sheet.value(1, 0)).toBe('#N/A');
    expect(back.sheet.value(1, 1)).toBe(false);
    // and saved again the same way
    const again = strFromU8(unzipSync(await writeXlsx(back, pictures))[SHEET1]);
    expect(again).toMatch(/<c r="A1"[^>]* t="e"><v>#N\/A<\/v>/);
    expect(again).toMatch(/<c r="A2"[^>]* t="s">/);
  });

  it('an error cell of an old .xls is an error too', () => {
    const BOUNDSHEET = (at: number) => rec(0x0085, [...u32(at), 0, 0, 4, 0, ...[...'Data'].map((c) => c.charCodeAt(0))]);
    // BOOLERR: row, column, format, the error code 0x2A (#N/A), and 1 for "an error"
    const sheet = [...BOF(0x0600, 0x0010), ...rec(0x0205, [...u16(0), ...u16(0), ...u16(0), 0x2a, 1]), ...EOF];
    const head = (at: number) => [...BOF(0x0600, 0x0005), ...BOUNDSHEET(at), ...EOF];
    const book = readXls(writeCfb([['Workbook', new Uint8Array([...head(head(0).length), ...sheet])]])).book;
    book.sheet.setInput(0, 1, '=ISNA(A1)');
    book.recalc();
    expect(book.sheet.value(0, 1)).toBe(true);
  });
});

describe('spilled cells of a chemistry formula edited in Excel (batch 9, fix 2)', () => {
  it('keeps a value typed in a spill cell, and still clears the cells left as saved', async () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    // a chemistry formula (SIGMA is textbook Hammett data) that spills three numbers: Excel can't work it out, so it is saved as values
    wb.build(() => s.setInput(0, 0, '=IF(TRUE,SEQUENCE(3),SIGMA("NO2"))'));
    wb.recalc();
    expect([0, 1, 2].map((r) => s.value(r, 0))).toEqual([1, 2, 3]);
    const bytes = await writeXlsx(wb, pictures);
    // Excel's user types 99 over the second value
    const edited = patchSheet(bytes, (xml) => xml.replace(/(<c r="A2"[^>]*>)<v>2<\/v>/, '$1<v>99</v>'));
    expect(strFromU8(unzipSync(edited)[SHEET1])).toContain('<v>99</v>');
    const back = (await readXlsx(edited)).book.sheet;
    expect(back.cell(0, 0)?.input).toBe('=IF(TRUE,SEQUENCE(3),SIGMA("NO2"))');
    expect(back.cell(1, 0)?.input).toBe('99');
    expect(back.cell(2, 0)?.input).toBeUndefined();
    // untouched, every spill cell is cleared for the formula to fill again
    const plain = (await readXlsx(bytes)).book.sheet;
    expect(plain.cell(0, 0)?.input).toContain('SEQUENCE(3)');
    expect(plain.cell(1, 0)?.input).toBeUndefined();
    expect(plain.cell(2, 0)?.input).toBeUndefined();
  });
});

describe('scatter series with their own x values in a dashboard saved for Excel (batch 9, fix 3)', () => {
  it('gives each series its own x column when the x values differ', () => {
    const wb = new Workbook(['Screen']);
    const s = wb.sheet;
    wb.edit('fill', () => {
      s.setInput(0, 0, 'Temp'); s.setInput(0, 1, 'Yield'); s.setInput(0, 2, 'Time'); s.setInput(0, 3, 'Purity');
      for (let i = 1; i <= 4; i++) { s.setInput(i, 0, String(20 + i * 10)); s.setInput(i, 1, String(40 + i)); s.setInput(i, 2, String(i)); s.setInput(i, 3, String(90 + i)); }
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 4, c2: 3 }, []), name: 'Screen1' }]);
    });
    const res = resolveSource(wb, { table: 'Screen1' })!;
    const chart = chartOfColumns(res, 'scatter', 'Temp', ['Yield'], 301);
    // a second series over another x column (Time), its own y (Purity)
    chart.series = [chart.series[0], { ...chart.series[0], x: '=Screen!$C$2:$C$5', y: '=Screen!$D$2:$D$5', name: '=Screen!$D$1' }];
    const tile: ChartTile = { id: 300, kind: 'chart', x: 0, y: 0, w: 6, h: 4, chart };
    const dsh = wb.edit('d', () => { const x = wb.addSheet('Dash'); x.setDashboard({ ...newDashboard(), tiles: [tile] }); return x; });
    const { sheet } = dashboardStandIn(wb, dsh);
    const col = (ref: string) => { const R = parseRange(ref.replace(/^=Dash!/, ''))!; return Array.from({ length: R.r2 - R.r1 + 1 }, (_, i) => sheet.value(R.r1 + i, R.c1)); };
    const [a, b] = sheet.charts[0].series;
    expect(col(a.x!)).toEqual([30, 40, 50, 60]);
    expect(col(b.x!)).toEqual([1, 2, 3, 4]);
    expect(col(b.y)).toEqual([91, 92, 93, 94]);
    expect(b.x).not.toBe(a.x);
  });
});

describe('OpenDocument spreadsheets (batch 9, fixes 4 and 8 to 10)', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
    'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
    'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
  const ods = (tables: string, styles = ''): Uint8Array => zipSync({
    'content.xml': u8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${styles}</office:automatic-styles>` +
      `<office:body><office:spreadsheet>${tables}</office:spreadsheet></office:body></office:document-content>`),
  });
  const num = (v: number) => `<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`;

  it('a sheet renamed on opening keeps the formulas that read it, quoted or not', () => {
    // (a name with a slash is one this program renames)
    const bytes = ods(
      `<table:table table:name="Q1/Q2 data"><table:table-row>${num(5)}</table:table-row></table:table>` +
      '<table:table table:name="Summary"><table:table-row>' +
      `<table:table-cell table:formula="of:=[$'Q1/Q2 data'.A1]*2" office:value-type="float" office:value="10"><text:p>10</text:p></table:table-cell>` +
      '</table:table-row></table:table>');
    const { book } = readOds(bytes);
    expect(book.sheets[0].name).not.toBe('Q1/Q2 data');
    book.recalc();
    expect(book.sheets[1].cell(0, 0)?.input).toContain(`${book.sheets[0].name}'!A1`);
    expect(book.sheets[1].value(0, 0)).toBe(10);
  });

  it('a duration of a day or more shows its hours past 24', () => {
    const { book } = readOds(ods(
      '<table:table table:name="T"><table:table-row>' +
      '<table:table-cell office:value-type="time" office:time-value="PT25H30M00S"><text:p>25:30:00</text:p></table:table-cell>' +
      '<table:table-cell office:value-type="time" office:time-value="PT13H30M00S"><text:p>13:30:00</text:p></table:table-cell>' +
      '</table:table-row></table:table>'));
    const s = book.sheets[0];
    expect(s.shownText(0, 0)).toBe('25:30:00');
    expect(s.shownText(0, 1)).toBe('13:30:00');
  });

  it('a percentage cell with no value attribute reads its text, and stays empty when it has none', () => {
    const { book } = readOds(ods(
      '<table:table table:name="P"><table:table-row>' +
      '<table:table-cell office:value-type="percentage"><text:p>45%</text:p></table:table-cell>' +
      '<table:table-cell office:value-type="percentage"/>' +
      '<table:table-cell office:value-type="percentage" office:value="0.25"><text:p>25%</text:p></table:table-cell>' +
      '</table:table-row></table:table>'));
    const s = book.sheets[0];
    expect(s.value(0, 0)).toBe(0.45);
    expect(s.shownText(0, 0)).toBe('45%');
    expect(s.cell(0, 1)?.input).toBeUndefined();
    expect(s.value(0, 2)).toBe(0.25);
  });

  it('a column run of more than 1,024 keeps its width and look up to the last column in use', () => {
    const styles = '<style:style style:name="co1" style:family="table-column"><style:table-column-properties style:column-width="2in"/></style:style>' +
      '<style:style style:name="ce1" style:family="table-cell"><style:text-properties fo:font-weight="bold"/></style:style>';
    const { book } = readOds(ods(
      '<table:table table:name="W"><table:table-column table:style-name="co1" table:number-columns-repeated="2000" table:default-cell-style-name="ce1"/>' +
      `<table:table-row><table:table-cell table:number-columns-repeated="1500"/>${num(7)}</table:table-row></table:table>`, styles));
    const s = book.sheets[0];
    expect(s.colWidths.get(10)).toBe(192);
    expect(s.colWidths.get(1500)).toBe(192);
    expect(s.cell(0, 1500)?.style?.bold).toBe(true);
    // (not on the thousands of empty columns past it)
    expect(s.colWidths.size).toBeLessThan(1600);
  });
});

describe('the code page of an Excel 5 workbook (batch 9, fix 5)', () => {
  const bytesOf = (codes: number[]) => codes;
  it('decodes sheet names and text by the CODEPAGE record, windows-1252 when it is unknown', () => {
    // "Лист" and "Привет" in windows-1251 (Cyrillic), as an Excel 5 file keeps them
    const name = bytesOf([0xcb, 0xe8, 0xf1, 0xf2]);
    const text = bytesOf([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
    const book5 = (codePage: number) => {
      const BOUNDSHEET = (at: number) => rec(0x0085, [...u32(at), 0, 0, name.length, ...name]);
      const LABEL = rec(0x0204, [...u16(0), ...u16(0), ...u16(0), ...u16(text.length), ...text]);
      const sheet = [...BOF(0x0500, 0x0010), ...LABEL, ...EOF];
      const head = (at: number) => [...BOF(0x0500, 0x0005), ...rec(0x0042, u16(codePage)), ...BOUNDSHEET(at), ...EOF];
      return readXls(writeCfb([['Book', new Uint8Array([...head(head(0).length), ...sheet])]])).book;
    };
    const cyrillic = book5(1251);
    expect(cyrillic.sheets[0].name).toBe('Лист');
    expect(cyrillic.sheets[0].cell(0, 0)?.input).toBe('Привет');
    // a code page this program doesn't know reads as windows-1252, as before
    expect(book5(99999).sheets[0].cell(0, 0)?.input).toBe('Ïðèâåò');
    // Shift JIS (932): the two bytes 0x82 0xA0 are the hiragana A (JIS X 0208)
    expect(decoderForCodePage(932).decode(new Uint8Array([0x82, 0xa0]))).toBe('あ');
    expect(decoderForCodePage(1253).decode(new Uint8Array([0xe1]))).toBe('α');
  });
});

describe('formula dates kept in a workbook counting from 1904 (batch 9, fix 6)', () => {
  it('a formula this program cannot work out keeps the file\'s date through a save', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.date1904 = true;
    wb.build(() => {
      wb.sheet.setInput(0, 0, '2020-01-01');
      wb.sheet.setInput(1, 0, '=NOSUCHFUNCTION(1)');
      wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 1, c2: 0 }, { numFmt: 'yyyy-mm-dd' });
    });
    wb.recalc();
    const bytes = await writeXlsx(wb, pictures);
    // Excel (counting from 1904) worked the formula out as day 40000
    const fromExcel = patchSheet(bytes, (xml) => xml.replace(/(<c r="A2"[^>]*?) t="e"([^>]*>)(<f>[^<]*<\/f>)<v>[^<]*<\/v>/, '$1$2$3<v>40000</v>'));
    expect(strFromU8(unzipSync(fromExcel)[SHEET1])).toContain('<v>40000</v>');
    const back = (await readXlsx(fromExcel)).book;
    expect(back.date1904).toBe(true);
    const again = strFromU8(unzipSync(await writeXlsx(back, pictures))[SHEET1]);
    expect(/<c r="A2"[^>]*>(?:<f>[^<]*<\/f>)?<v>(-?\d+)<\/v>/.exec(again)?.[1]).toBe('40000');
  });
});

describe('a ChemDraw object changed in another program over a cell edited separately (batch 9, fix 7)', () => {
  const CDX_HEAD = [0x56, 0x6a, 0x43, 0x44, 0x30, 0x31, 0x30, 0x30, 0x04, 0x03, 0x02, 0x01];
  const cdxOf = (n: number) => new Uint8Array([...CDX_HEAD, n, n, n, n]);
  const EMF = new Uint8Array([1, 0, 0, 0, 9, 9, 9]);
  const mol = (label: string): Contents => ({ atoms: [{ id: 1, x: 0, y: 0, z: 6, charge: 0, isotope: 0, label } as never], bonds: [], captions: [], arrows: [], shapes: [] });
  const asObjects: XlsxPictures = { ...pictures, chemdrawObjects: true, chemdraw: () => ({ cdx: cdxOf(1), emf: EMF, w: 30, h: 20 }) };

  async function edited(text: string | null) {
    const wb = new Workbook();
    wb.build(() => wb.sheet.setCell(1, 1, { structure: makeStructure(mol('CCO')) }));
    const out = unzipSync(await writeXlsx(wb, asObjects));
    const bin = Object.keys(out).find((n) => /^xl\/embeddings\/oleObject\d+\.bin$/.test(n))!;
    out[bin] = chemdrawObject(cdxOf(2));
    // the cell's own text, changed in Excel
    if (text !== null) out[SHEET1] = u8(strFromU8(out[SHEET1]).replace(/<c r="B2"([^>]*?)\/>/, `<c r="B2"$1 t="inlineStr"><is><t>${text}</t></is></c>`));
    return (await readXlsx(zipSync(out), { readChemdraw: () => mol('CCC') })).book.sheets[0];
  }

  it('keeps the text and keeps the object over the cell, where an unedited cell takes the object\'s structure', async () => {
    const s = await edited('Checked by hand');
    expect(s.cell(1, 1)?.input).toBe('Checked by hand');
    expect(s.cell(1, 1)?.structure).toBeUndefined();
    expect(s.ole).toHaveLength(1);
    // the cell not edited: the structure ChemDraw saved is the cell's, as before
    const plain = await edited(null);
    expect(plain.cell(1, 1)?.structure?.contents.atoms[0]).toMatchObject({ label: 'CCC' });
    expect(plain.ole ?? []).toHaveLength(0);
  });
});

describe('rich text on text kept as text with an apostrophe (batch 9, fix 11)', () => {
  it('keeps the bold part of 123 typed as text through a save', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setCell(0, 0, { input: "'123", runs: [{ text: '1', bold: true }, { text: '23' }] }));
    const shared = strFromU8(unzipSync(await writeXlsx(wb, pictures))['xl/sharedStrings.xml']);
    expect(shared).toContain('<b/>');
    expect(shared.match(/<r>/g)).toHaveLength(2);
    const back = (await readXlsx(await writeXlsx(wb, pictures))).book.sheet.cell(0, 0);
    expect(back?.input).toBe("'123");
    expect(back?.runs?.map((r) => [r.text, !!r.bold])).toEqual([['1', true], ['23', false]]);
  });
});

describe('threaded comment authors with the same name (batch 9, fix 12)', () => {
  it('stay two people with their own ids through a save', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => {
      wb.sheet.setNote(0, 0, { kind: 'comment', author: 'Researcher A', date: '2026-01-05T10:00:00.000Z', text: 'First', replies: [{ author: 'Researcher B', date: '2026-01-05T11:00:00.000Z', text: 'Second' }] });
    });
    const files = unzipSync(await writeXlsx(wb, pictures));
    // another program lists both people under one display name
    files['xl/persons/person.xml'] = u8(strFromU8(files['xl/persons/person.xml']).replace(/displayName="[^"]*"/g, 'displayName="Example Person"'));
    const { book } = await readXlsx(zipSync(files));
    const ids = (xml: string) => [...xml.matchAll(/<person [^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
    const before = ids(strFromU8(files['xl/persons/person.xml']));
    expect(before).toHaveLength(2);
    const out = unzipSync(await writeXlsx(book, pictures));
    const people = strFromU8(out['xl/persons/person.xml']);
    expect(ids(people).sort()).toEqual([...before].sort());
    const threaded = Object.keys(out).find((n) => /threadedComments\/threadedComment\d+\.xml$/.test(n))!;
    const used = [...strFromU8(out[threaded]).matchAll(/personId="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(used).size).toBe(2);
  });
});
