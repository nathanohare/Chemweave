// @vitest-environment jsdom
//
// Small faults in Word, Excel and pasted files that the reviews of merged groups found (coordinators #2489): records of a citation
// manager, equation fields of old .doc files, titles with link tags, powers of ten in a filter, e-mails sent on from Outlook,
// PivotTable sources and formats, and text effects that are no sound XML. Every file is built here.

import { describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument } from '../src/document/document';
import { cslFromRef, refFromCsl } from '../src/document/live-cites';
import { plainTitle, untagged } from '../src/document/references';
import { readDoc } from '../src/io/doc-binary';
import { writeDocx } from '../src/io/docx-write';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { overlaidText } from '../src/io/phonetic';
import { samePivot } from '../src/io/xlsx-pivot';
import * as rt from '../src/richtext';
import { filterValue } from '../src/sheet/filter-value';
import { mapNameSheets } from '../src/sheet/formula';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { writePivot } from '../src/sheet/pivot-sheet';
import { parseRange } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { Workbook } from '../src/sheet/workbook';
import { htmlToRich } from '../src/text/html';
import { makeDoc } from './doc-binary-maker';

vi.setConfig({ testTimeout: 60000 });

const R = (t: string) => parseRange(t)!;
const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const zotero = (item: object) => ({ live: { app: 'zotero', id: 1, item } });

describe('a citation manager\'s record with spaces at its ends or two together', () => {
  it('takes tags and codes typed in the title and the publisher', () => {
    const item = { id: 1, type: 'book', title: ' A  B', publisher: 'Example  Press ' };
    const made = (change: object) => cslFromRef({ ...refFromCsl(item), ...change, ...zotero(item) } as never);
    expect(made({ title: 'A <i>B</i>' })).toMatchObject({ title: 'A <i>B</i>' });
    expect(made({ publisher: 'Example &amp; Press' })).toMatchObject({ publisher: 'Example &amp; Press' });
    // (also where the manager's own has a character's code)
    const coded = { id: 1, type: 'book', title: 'A &amp; B' };
    expect(cslFromRef({ ...refFromCsl(coded), title: 'A & <i>B</i>', ...zotero(coded) } as never)).toMatchObject({ title: 'A & <i>B</i>' });
    expect(cslFromRef({ ...refFromCsl(coded), title: 'A &amp; B', ...zotero(coded) } as never)).toEqual(coded);
    // (and one not changed stays as the manager wrote it)
    expect(made({})).toEqual(item);
  });
});

describe('a thesis saved with the tags of its university', () => {
  it('is not taken for changed', () => {
    const item = { id: 1, type: 'thesis', title: 'A', authority: '<b>Example</b> University' };
    expect(cslFromRef({ ...refFromCsl(item), publisher: '<b>Example</b> University', ...zotero(item) } as never)).toEqual(item);
    expect(cslFromRef({ ...refFromCsl(item), publisher: 'Another University', ...zotero(item) } as never)).toEqual({ id: 1, type: 'thesis', title: 'A', publisher: 'Another University' });
  });
});

/** An equation field with one of its characters put in with Insert ▸ Symbol ([MS-DOC] 2.6.1: sprmCFSpec 0x0855, sprmCSymbol 0x6A09 with the font and the character). */
const field = (inst: string, mark: string, lo: number, hi = 0) => {
  const at = 2 + inst.indexOf(mark), look = [0x55, 0x08, 1, 0x09, 0x6a, 1, 0, lo, hi];
  // (sprmCRgFtc0, 0x4A4F: the rest is in the font table's third font, Symbol)
  return rt.plainText(readDoc(makeDoc([{ text: `x\x13${inst.replace(mark, '(')}\x15y\r`, runs: [[at, at + 1, look], [at + 1, 2 + inst.length, [0x4f, 0x4a, 2, 0]]] }], [], undefined, {}, [], [], [], ['Times New Roman', 'Arial', 'Symbol'])).doc.runs);
};

describe('a character of Insert ▸ Symbol after a backslash in the quotes of an equation field', () => {
  it('that shows nothing here does not keep the quotes open', () => {
    // (a sign of a font of signs, and a control character)
    expect(field(' EQ \\* "a\\#" \\o(b,c)', '#', 0x4a, 0xf0)).toBe('xβχy');
    expect(field(' EQ \\* "a\\#" \\o(b,c)', '#', 0x03)).toBe('xβχy');
  });
});

describe('a comma or bracket of Insert ▸ Symbol in an equation field', () => {
  it('is shown, and parts or ends nothing', () => {
    for (const c of [',', ';', '(', ')']) expect(field(' EQ \\o(a#,\\,)', '#', c.charCodeAt(0)), c).toBe(`xa${c},y`);
    // (one that is all there is between two characters shows between them; and a bracket that one put in this way opened, one ends)
    for (const c of [',', ';']) expect(field(' EQ \\o(a#b)', '#', c.charCodeAt(0)), c).toBe(`xa${c}βy`);
    const inst = ' EQ \\o@a,b@', look = (c: string) => [0x55, 0x08, 1, 0x09, 0x6a, 1, 0, c.charCodeAt(0), 0], at = (n: number) => [n + 2, n + 3] as const;
    const both = makeDoc([{ text: `x\x13${inst.replace(/@/g, '(')}\x15y\r`, runs: [[...at(inst.indexOf('@')), look('(')], [...at(inst.lastIndexOf('@')), look(')')]] }], [], undefined, {}, [], [], [], ['Times New Roman', 'Arial']);
    expect(rt.plainText(readDoc(both).doc.runs)).toBe('xaby');
    // (and only that one: a bracket put in so in what a typed bracket opened is text)
    const put = (n: number, c: string) => [...at(n), look(c)] as const;
    const inside = ' EQ \\o@a(b%),c@', nested = makeDoc([{ text: `x\x13${inside.replace(/[@%]/g, '(')}\x15y\r`, runs: [put(inside.indexOf('@'), '('), put(inside.indexOf('%'), ')'), put(inside.lastIndexOf('@'), ')')] as never }], [], undefined, {}, [], [], [], ['Times New Roman', 'Arial']);
    expect(rt.plainText(readDoc(nested).doc.runs)).toBe('xa(b))cy');
    // (a backslash that is text, before a comma in brackets, makes no comma of one)
    expect(overlaidText('EQ \\o(f(a\\\\,b))')).toBeNull();
  });
});

describe('a title with an unclosed <a> and </a + b> in its text', () => {
  it('keeps both', () => {
    expect(untagged('radius <a> and </a + b> in water')).toBe('radius <a> and </a + b> in water');
    expect(untagged('<a>radius</a >')).toBe('radius');
    for (const end of ['</a href="q">', '</a href = "q">', '</a href=q>']) expect(plainTitle(`<a>radius${end}`), end).toBe('radius');
    expect(untagged('<a>radius</a href="q">')).toBe('radius');
  });
});

describe('a power of ten with four digits in its exponent, in a filter', () => {
  it('is text, as in a cell', () => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.edit('Fill', () => { ['1', '2'].forEach((t, r) => s.setInput(r, 0, t)); s.patchStyle(R('A1:A2'), { numFmt: '0" widgets"' }); });
    const rows = { r1: 0, r2: 1 };
    expect(filterValue(s, rows, 0, '1e0001 widgets')).toBe('1e0001 widgets');
    expect(filterValue(s, rows, 0, '1e001 widgets')).toBe(10);
  });
});

describe('an e-mail sent on from Outlook whose generator is on two lines', () => {
  it('is pasted with its buttons', () => {
    const mail = (by: string) => rt.plainText(htmlToRich(`<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta name=Generator content="${by}"></head><body><p>a<a href="https://example.com" style="display:inline-block;mso-hide:all">b</a>c</p></body></html>`).runs).trim();
    expect(mail('Microsoft Word 15\n(filtered medium)')).toBe('abc');
    expect(mail('Microsoft Word 15 (filtered\n medium)')).toBe('abc');
    expect(mail('Microsoft Word 15\n(filtered)')).toBe('ac');
    expect(mail('Microsoft Word 15 (filtered medium)"><meta name=ProgId content="Word.Document')).toBe('abc');
  });
});

describe('a PivotTable source that is one sheet\'s name with ? or \\ in it', () => {
  const to = (new_: string | null) => (s: string) => (s.toLowerCase() === 'old data' || s === 'Old' ? new_ : undefined);
  it('follows its sheet', () => {
    expect(mapNameSheets("='Old data'!runs?", to('New'))).toBe('=New!runs?');
    expect(mapNameSheets('=Old!\\runs', to("It's new"))).toBe("='It''s new'!\\runs");
    expect(mapNameSheets('=Old!runs?', to(null))).toBe('=#REF!');
    for (const other of ['=Another!runs?', "='[Book.xlsx]Old'!runs?", '=runs?']) expect(mapNameSheets(other, to('New')), other).toBe(other);
  });
  it('when the sheet is renamed or deleted', () => {
    const wb = new Workbook(['Report', 'Old']), pt = { id: newPivotId(), name: 'P', source: '=Old!runs?', at: { row: 0, col: 0 }, rows: ['Run'], cols: [], values: [], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true } as unknown as PivotTable;
    wb.edit('Report', () => wb.sheets[0].setPivots([pt]));
    wb.edit('Rename', () => wb.sheets[1].rename('New'));
    expect(wb.sheets[0].pivots![0].source).toBe('=New!runs?');
    wb.edit('Delete', () => wb.removeSheet(wb.sheets[1]));
    expect(wb.sheets[0].pivots![0].source).toBe('=#REF!');
  });
});

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
/** Runs and yields in a table named Runs, with a PivotTable of it on the same sheet. */
function book(source: string): Workbook {
  const wb = new Workbook(['Sheet1']), s = wb.sheet;
  wb.edit('Data', () => {
    [['Run', 'Yield'], ['a', '5'], ['b', '7']].forEach((r, i) => r.forEach((v, c) => s.setInput(i, c, v)));
    s.setTables([{ ...newTable(R('A1:B3'), []), name: 'Runs', columns: [{ name: 'Run' }, { name: 'Yield' }] } as never]);
    s.setPivots([{ id: newPivotId(), name: 'P', source, at: { row: 6, col: 0 }, rows: ['Run'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true }]);
    writePivot(s, s.pivots[0]);
  });
  return wb;
}

describe('a PivotTable of a table, whose source another program gave a sheet', () => {
  it('is still the one saved here', async () => {
    const pt = (source: string) => book(source).sheet.pivots![0];
    const table = (own: { sheet: string; name: string }) => own.name.toLowerCase() === 'runs';
    expect(samePivot(pt('=Runs'), pt('=Sheet1!Runs'), '', undefined, undefined, table)).toBe(true);
    expect(samePivot(pt('=Runs'), pt('=Sheet1!Runs'), '', undefined, undefined, () => false)).toBe(false);
    // through a file: what only Chemweave's own copy says (its id) is still there
    const wb = book('=Runs'), files = unzipSync(await writeXlsx(wb, pictures));
    const part = Object.keys(files).find((n) => /pivotCacheDefinition\d+\.xml$/.test(n))!;
    const was = strFromU8(files[part]), now = was.replace('<worksheetSource name="Runs"/>', '<worksheetSource name="Runs" sheet="Sheet1"/>');
    expect(now).not.toBe(was);
    files[part] = strToU8(now);
    const back = (await readXlsx(zipSync(files))).book.sheets[0].pivots!;
    expect(back.map((p) => [p.id, p.source])).toEqual([[wb.sheet.pivots![0].id, '=Runs']]);
    // (but not where the other program gave the sheet a name of its own that is the table's here)
    const names = strFromU8(files['xl/workbook.xml']), own = '<definedName name="Runs" localSheetId="0">Sheet1!$A$1:$B$3</definedName>';
    files['xl/workbook.xml'] = strToU8(names.includes('<definedNames>') ? names.replace('<definedNames>', `<definedNames>${own}`) : names.replace('</sheets>', `</sheets><definedNames>${own}</definedNames>`));
    const theirs = (await readXlsx(zipSync(files))).book.sheets[0].pivots!;
    expect(theirs.map((p) => p.source)).toEqual(['=Sheet1!Runs']);
  });
});

describe('a PivotTable source written with a sheet before a table\'s name', () => {
  it('is saved for Excel without the sheet, and one sheet\'s own name with it', async () => {
    const wrote = async (wb: Workbook) => { const f = unzipSync(await writeXlsx(wb, pictures)); return /<worksheetSource[^>]*>/.exec(strFromU8(f[Object.keys(f).find((n) => /pivotCacheDefinition\d+\.xml$/.test(n))!]))![0]; };
    expect(await wrote(book('=Sheet1!Runs'))).toBe('<worksheetSource name="Runs"/>');
    const own = book('=Sheet1!Block');
    own.edit('Name', () => { own.setNames([{ name: 'Block', formula: '=Sheet1!$A$1:$B$3', sheet: own.sheet }]); });
    expect(await wrote(own)).toBe('<worksheetSource name="Block" sheet="Sheet1"/>');
    // (and a name of the whole workbook, which another sheet can have too, so the same records are read again)
    const two = book('=Sheet1!Runs');
    two.edit('Name', () => {
      two.addSheet('Other');
      two.sheets[1].setInput(0, 0, 'Run'); two.sheets[1].setInput(1, 0, 'z');
      two.setNames([{ name: 'Block', formula: '=Sheet1!$A$1:$B$3' }, { name: 'Block', formula: '=Other!$A$1:$A$2', sheet: two.sheets[1] }]);
      two.sheets[0].setPivots([{ ...two.sheets[0].pivots![0], source: '=Sheet1!Block' }]);
    });
    const again = (await readXlsx(await writeXlsx(two, pictures))).book.sheets[0].pivots![0];
    expect([again.id, again.source]).toEqual([two.sheets[0].pivots![0].id, '=Sheet1!Block']);
  });
  it('also in a PivotTable that came from an Excel file', async () => {
    const files = unzipSync(await writeXlsx(book('=$A$1:$B$3'), pictures));
    for (const n of Object.keys(files)) if (/customXml|chemweave/i.test(n)) delete files[n];
    files['xl/_rels/workbook.xml.rels'] = strToU8(strFromU8(files['xl/_rels/workbook.xml.rels']).replace(/<Relationship [^>]*customXml[^>]*>/g, ''));
    // (with a calculated field, which only Excel makes, so its own parts are kept)
    for (const n of Object.keys(files)) {
      const add = /pivotCacheDefinition\d+\.xml$/.test(n) ? ['</cacheFields>', '<cacheField name="Double" numFmtId="0" formula="Yield*2" databaseField="0"/>'] : /pivotTable\d+\.xml$/.test(n) ? ['</pivotFields>', '<pivotField dragToRow="0" dragToCol="0" dragToPage="0"/>'] : null;
      if (add) files[n] = strToU8(strFromU8(files[n]).replace(add[0], add[1] + add[0]).replace(/(<(?:cache|pivot)Fields count=")\d+/, '$13'));
    }
    const { book: wb } = await readXlsx(zipSync(files)), s = wb.sheets[0];
    expect(s.pivots![0].file).toBeTruthy();
    wb.edit('Source', () => s.setPivots([{ ...s.pivots![0], source: '=Sheet1!Runs' }]));
    const f = unzipSync(await writeXlsx(wb, pictures));
    expect(/<worksheetSource[^>]*>/.exec(strFromU8(f[Object.keys(f).find((n) => /pivotCacheDefinition\d+\.xml$/.test(n))!]))![0]).toBe('<worksheetSource name="Runs"/>');
  });
});

describe('a cell and a PivotTable value in one of Excel\'s built-in currency formats', () => {
  it('keeps it in a cell', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('Cell', () => { wb.sheet.setInput(0, 0, '5'); wb.sheet.patchStyle(R('A1'), { numFmt: '0.0000' }); });
    const files = unzipSync(await writeXlsx(wb, pictures)), styles = strFromU8(files['xl/styles.xml']), id = /numFmtId="(\d+)" formatCode="0.0000"/.exec(styles)![1];
    // (as openpyxl writes it: the number alone)
    files['xl/styles.xml'] = strToU8(styles.replace(/<numFmts.*?<\/numFmts>/, '').replaceAll(`numFmtId="${id}"`, 'numFmtId="44"'));
    expect((await readXlsx(zipSync(files))).book.sheets[0].styleAt(0, 0)?.numFmt).toBe('_("$"* #,##0.00_);_("$"* (#,##0.00);_("$"* "-"??_);_(@_)');
  });
  it('keeps it in a PivotTable', async () => {
    // (ECMA-376 part 1, 18.8.30 leaves 5 to 8 and 41 to 44 to the language of the program; these are U.S. English Excel's)
    const wb = book('=Runs');
    wb.edit('Format', () => { wb.sheet.pivots![0].values[0].numFmt = '0.00'; });
    const files = unzipSync(await writeXlsx(wb, pictures)), part = Object.keys(files).find((n) => /pivotTable\d+\.xml$/.test(n))!, table = strFromU8(files[part]);
    // as Excel's own file, with nothing of Chemweave's in it
    for (const n of Object.keys(files)) if (/chemweave/i.test(n)) delete files[n];
    const read = async (id: number) => (await readXlsx(zipSync({ ...files, [part]: strToU8(table.replace(/(<dataField [^>]*numFmtId=")\d+/, `$1${id}`)) }))).book.sheets[0].pivots![0].values[0].numFmt;
    expect(await read(2)).toBe('0.00');
    expect(await read(5)).toBe('"$"#,##0_);("$"#,##0)');
    expect(await read(8)).toBe('"$"#,##0.00_);[Red]("$"#,##0.00)');
    expect(await read(43)).toBe('_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)');
    expect(await read(44)).toBe('_("$"* #,##0.00_);_("$"* (#,##0.00);_("$"* "-"??_);_(@_)');
  });
});

describe('a text effect kept in a document that is no sound XML', () => {
  it('is not written to a Word file', async () => {
    const file = async (wfx: string) => { const d = newDocument(); d.runs = [{ text: 'x', wfx }]; d.paras = [{}]; return strFromU8(unzipSync(await writeDocx(d, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } } as unknown as Parameters<typeof writeDocx>[1]))['word/document.xml']); };
    const good = '<w14:ligatures w14:val="standard"/>';
    expect(await file(good)).toContain(good);
    // another namespace, a DOCTYPE inside, and what Chromium puts in XML it could not read to its end
    for (const bad of ['<w14:ligatures xmlns:w14="urn:example" w14:val="standard"/>', '<w14:ligatures w14:val="standard"><!DOCTYPE x></w14:ligatures>', '<w14:ligatures w14:val="standard"><parsererror/></w14:ligatures>', '<w14:ligatures w14:val="standard"><y:other xmlns:y="urn:example"/></w14:ligatures>']) {
      const got = await file(bad);
      expect(got, bad).not.toMatch(/ligatures|DOCTYPE/);
      expect(xml(got).getElementsByTagName('parsererror')).toHaveLength(0);
    }
  });
});
