// @vitest-environment jsdom
// Spreadsheet and Excel file faults left on coordinators #2573, #2574 and #2618. The numbers are made up and
// worked by hand, not chemistry; methane's molar mass is that of IUPAC's 2021 standard atomic weights (16.043 g/mol).
// Element names as in ECMA-376 Part 1 (18.2.28 workbookPr date1904, 18.5.1.1 calculatedColumnFormula).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { columnFormulas } from '../src/io/xlsx-format';
import { readPivot } from '../src/io/xlsx-pivot';
import { findCells } from '../src/sheet/data-tools';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { MAX_ROWS, type Range } from '../src/sheet/refs';
import { newTableId, type TableDef } from '../src/sheet/table-styles';
import { listItems, listSourceCells, newValidation } from '../src/sheet/validation';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { rig, stubBrowser } from './review-batch12-harness';

const pictures = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } } as unknown as XlsxPictures;
const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const fill = (s: Sheet, rows: string[][]): void => rows.forEach((row, r) => row.forEach((v, c) => { if (v) s.setInput(r, c, v); }));
const part = async (wb: Workbook, name: string) => strFromU8(unzipSync(await writeXlsx(wb, pictures))[name]);

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('spreadsheet leftovers', () => {
  it('a list whose source is the whole sheet asks only the cells in use', () => {
    const wb = new Workbook(['Sheet1', 'Items']), [s, items] = wb.sheets;
    wb.edit('t', () => { items.setInput(0, 1, 'b'); items.setInput(0, 0, 'a'); items.setInput(20_000, 500, 'far'); });
    const shown = items.shownText.bind(items);
    let asked = 0;
    items.shownText = (r, c) => { if (++asked > 1000) throw new Error('every cell is asked'); return shown(r, c); };
    const rule = newValidation([R(0, 0)], { kind: 'list', value1: '=Items!$A:$XFD' });
    expect(listItems(rule, s, wb.validationHost(s))).toEqual(['a', 'b', 'far']);
    expect(listSourceCells(rule, s, wb.validationHost(s)).map((x) => [x.row, x.col])).toEqual([[0, 0], [0, 1], [20_000, 500]]);
    wb.edit('n', () => wb.setNames([{ name: 'Everything', formula: '=Items!$A:$XFD' }]));
    expect(listItems({ ...rule, value1: '=Everything' }, s, wb.validationHost(s))).toEqual(['a', 'b', 'far']);
    expect(listSourceCells({ ...rule, value1: '=Everything' }, s, wb.validationHost(s))).toHaveLength(3);
  });

  it('Find in thousands of separate pieces of one row or column looks each cell up once', () => {
    const wb = new Workbook(), s = wb.sheet, n = 2000;
    wb.edit('t', () => { for (let i = 0; i < n; i++) s.setInput(0, i, 'x'); });
    // every other cell of the row, last first, with one piece inside a longer one
    let read = 0;
    const areas = [R(0, 0, 0, 4), ...Array.from({ length: n / 2 }, (_, i) => R(0, n - 2 - 2 * i))].map((x) => ({ ...x, get c1() { read++; return x.c1; } }));
    const hits = findCells(s, { text: 'x' }, areas);
    expect(hits.map((h) => h.c).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, ...Array.from({ length: n / 2 - 3 }, (_, i) => 6 + 2 * i)]);
    expect(read).toBeLessThan(20 * areas.length);
  });

  it('MAP over whole columns is not held up by the place of a cell on another sheet', () => {
    const wb = new Workbook(['Sheet1', 'Data']), [s, d] = wb.sheets;
    wb.edit('t', () => { d.setInput(0, 0, '1'); s.setInput(0, 5, '=LET(k,Sheet1!A2,SUM(MAP(Data!A:D,LAMBDA(x,x*0+ROW(k)))))'); });
    // (each of the four columns' cells gives 2, the row of k)
    expect(s.value(0, 5)).toBe(2 * 4 * MAX_ROWS);
  });

  it('a name of the workbook said with a sheet outlives that sheet', () => {
    const wb = new Workbook(['One', 'Two', 'Three']), [one, two, three] = wb.sheets;
    wb.edit('t', () => {
      fill(three, [['5', '7', '9']]);
      wb.setNames([{ name: 'Rate', formula: '=Three!$A$1' }, { name: 'Rate', formula: '=Three!$B$1', sheet: one }, { name: 'Own', formula: '=Three!$C$1', sheet: two }]);
      fill(one, [['=Two!Rate*2', '=Rate', '=Two!Own']]);
    });
    expect([0, 1].map((c) => one.value(0, c))).toEqual([10, 7]);
    wb.edit('d', () => wb.removeSheet(two));
    // (One has a Rate of its own, so the workbook's is said with the sheet that has none; a name of Two's own went with it)
    expect(one.cell(0, 0)?.input).toBe('=Three!Rate*2');
    expect(one.value(0, 0)).toBe(10);
    expect(one.cell(0, 2)?.input).toBe('=#REF!');
    wb.undo();
    expect(one.cell(0, 0)?.input).toBe('=Two!Rate*2');
    // (a name of cells with no sheet is of those of the sheet it is said with, also through another name: they are gone)
    wb.edit('n', () => { wb.setNames([{ name: 'Here', formula: '=$A$1' }, { name: 'Through', formula: '=Here+1' }, { name: 'Said', formula: '=INDIRECT("A1")' }]); fill(one, [['=Two!Here', '=Two!Through', '=Two!Said']]); });
    wb.edit('d', () => wb.removeSheet(two));
    expect([0, 1, 2].map((c) => one.cell(0, c)?.input)).toEqual(['=#REF!', '=#REF!', '=#REF!']);
  });

  it('deletes many separate rows of a sheet with a property column in one pass', () => {
    const wb = new Workbook(), s = wb.sheet, n = 60;
    wb.edit('t', () => {
      for (let r = 0; r < n; r++) s.setInput(r, 0, String(r));
      s.setColDef(1, { formula: '=A2*2', firstRow: 1 });
    });
    const single = vi.spyOn(s, 'deleteRows');
    wb.edit('d', () => s.deleteRowRuns(Array.from({ length: 25 }, (_, i) => ({ at: 49 - 2 * i, n: 1 }))));
    expect(single).not.toHaveBeenCalled();
    // rows 0, 2, 4 … 50 and 51 to 59 are left, each doubled beside it
    expect([1, 2, 25, 26].map((r) => [s.value(r, 0), s.value(r, 1)])).toEqual([[2, 4], [4, 8], [50, 100], [51, 102]]);
    expect(s.colDefs.get(1)).toMatchObject({ formula: '=A2*2', firstRow: 1 });
    // one that reads the row above keeps to the single deletes, and reads the same cells
    wb.undo();
    wb.edit('t', () => s.setColDef(1, { formula: '=A1+A2', firstRow: 1 }));
    wb.edit('d', () => s.deleteRowRuns(Array.from({ length: 25 }, (_, i) => ({ at: 49 - 2 * i, n: 1 }))));
    expect(single).toHaveBeenCalled();
  });

  it('a PivotTable from an Excel file is marked as cut when many rows are deleted at once, some in its report', () => {
    const wb = new Workbook(), s = wb.sheet;
    const pivot = { id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$H$1:$I$4', at: { row: 2, col: 0 }, last: R(2, 0, 40, 1), rows: [], cols: [], values: [], filters: [], hidden: {}, file: { print: '' } } as unknown as PivotTable;
    wb.edit('t', () => { for (let r = 0; r < 80; r++) s.setInput(r, 5, String(r)); s.setPivots([pivot]); });
    const runs = (from: number) => Array.from({ length: 22 }, (_, i) => ({ at: from + 2 * (21 - i), n: 1 }));
    wb.edit('d', () => s.deleteRowRuns(runs(10)));
    expect(s.pivots[0].cut).toBe(true);
    wb.undo();
    // (rows below it alone leave it as it was)
    wb.edit('d', () => s.deleteRowRuns(runs(42)));
    expect(s.pivots[0].cut).toBeUndefined();
  });

  const copying = () => {
    const clip = { own: '', text: 'before' };
    let give = () => {};
    const gate = new Promise<void>((ok) => { give = ok; });
    const r = rig(['Sheet1'], {
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own || undefined, text: clip.text }),
    } as never);
    r.priv.chem.engine = { ready: true, props: async (m: string[]) => { await gate; return m.map(() => ({ mw: 16.043, smiles: 'C', formula: 'CH4' })); }, substructure: async () => ({ results: [] }) };
    const s = r.wb.sheet;
    r.wb.edit('t', () => fill(s, [['C', '=MW(A1)', 'later']]));
    return { ...r, s, clip, give: () => give() };
  };

  it('a paste that waits for a copy does not paste what was copied in its place', async () => {
    const { s, mode, clip, give, flashes } = copying();
    mode.view.select(R(0, 0, 0, 1), { r: 0, c: 0 });
    const first = mode.copy();
    mode.view.selectCell(3, 0);
    const pasted = mode.paste(null);
    mode.view.select(R(0, 2), { r: 0, c: 2 });
    await mode.copy();
    give();
    await Promise.all([first, pasted]);
    expect(clip.text).toBe('later\r\n');
    expect([s.cell(3, 0)?.input, s.cell(0, 2)?.input]).toEqual([undefined, 'later']);
    expect(flashes.some((f) => f.startsWith('Copy was used again'))).toBe(true);
  });
});

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rels = (x: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
/** A workbook of one sheet named Data; cell style 1 is a date. */
const excel = (row: string, pr = '') => zipSync(Object.fromEntries(Object.entries({
  '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
  '_rels/.rels': rels(`<Relationship Id="a" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>`),
  'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}">${pr}<sheets><sheet name="Data" sheetId="1" r:id="r1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': rels(`<Relationship Id="r1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="${REL}/styles" Target="styles.xml"/>`),
  'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><sheetData><row r="1">${row}</row></sheetData></worksheet>`,
  'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`,
}).map(([k, v]) => [k, strToU8(v)])));

describe('Excel files', () => {
  const table = (calc: string): TableDef => ({ id: newTableId(), name: 'Runs', range: R(0, 0, 3, 1), style: 'TableStyleMedium2', header: true, totals: false, bandedRows: true, bandedCols: false, firstCol: false, lastCol: false, columns: [{ name: 'Mass' }, { name: 'Twice', calc }] } as TableDef);
  const twice = (f: string) => `<calculatedColumnFormula>${f}</calculatedColumnFormula>`;

  it('save a moved table\'s calculated column with the formula its cells have', async () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { fill(s, [['Mass', 'Twice'], ['1', '=A2*2'], ['2', '=A3*2'], ['3', '=A4*2']]); s.setTables([table(twice('A2*2'))]); });
    expect(await part(wb, 'xl/tables/table1.xml')).toContain(twice('A2*2'));
    wb.edit('m', () => s.move(R(0, 0, 3, 1), { row: 9, col: 3 }));
    expect(s.cell(10, 4)?.input).toBe('=D11*2');
    expect(await part(wb, 'xl/tables/table1.xml')).toContain(twice('D11*2'));
    // (one cell with a formula of its own changes nothing of what new rows get)
    wb.edit('o', () => s.setInput(11, 4, '=D12*3'));
    expect(await part(wb, 'xl/tables/table1.xml')).toContain(twice('D11*2'));
    // (nor does the only formula left in a column typed over with values)
    const over = new Workbook();
    over.edit('t', () => { fill(over.sheet, [['Mass', 'Twice'], ['1', '2'], ['2', '=A3*7'], ['3', '6']]); over.sheet.setTables([table(twice('A2*2'))]); });
    expect(await part(over, 'xl/tables/table1.xml')).toContain(twice('A2*2'));
    // (nor do the first thousand records, where the rest have the column's formula)
    const long = new Workbook(), rows = 2400;
    long.edit('t', () => {
      fill(long.sheet, [['Mass', 'Twice'], ...Array.from({ length: rows }, (_, i) => ['1', `=A${i + 2}*${i < 1100 ? 3 : 2}`])]);
      long.sheet.setTables([{ ...table(twice('A2*2')), range: R(0, 0, rows, 1) }]);
    });
    expect(await part(long, 'xl/tables/table1.xml')).toContain(twice('A2*2'));
    // (nor does one that reads the row above, which the first record has not)
    const above = new Workbook();
    above.edit('t', () => { fill(above.sheet, [['Mass', 'Twice'], ['1', '2'], ['2', '=A1*2'], ['3', '=A2*2'], ['4', '=A3*2']]); above.sheet.setTables([{ ...table(twice('A9*2')), range: R(0, 0, 4, 1) }]); });
    expect(await part(above, 'xl/tables/table1.xml')).not.toContain('#REF!');
    // (and text that differs only in its spaces is another formula)
    const text = new Workbook();
    text.edit('t', () => { fill(text.sheet, [['Mass', 'Twice'], ['1', '="a b"&A2'], ['2', '="ab"&A3'], ['3', '="ab"&A4']]); text.sheet.setTables([table(twice('A9*2'))]); });
    expect(await part(text, 'xl/tables/table1.xml')).toContain(twice('"ab"&amp;A2'.replace(/"/g, '&quot;')));
  });

  it('read the cells of a calculated column once, however often a damaged table says it', () => {
    const wb = new Workbook(), s = wb.sheet, n = 1000;
    wb.edit('t', () => { for (let r = 1; r <= n; r++) s.setInput(r, 1, `=A${r + 1}*3`); });
    let asked = 0;
    const t = { ...table(twice('A2*2')), range: R(0, 0, n, 1), columns: [{ name: 'Mass' }, ...Array.from({ length: 5000 }, () => ({ name: 'Twice', calc: twice('A2*2') }))] };
    const got = columnFormulas(s, t, ['Mass', 'Twice'], (f) => { asked++; return f.replace(/^=/, ''); });
    expect(got?.[1].calc).toBe(twice('A2*3'));
    expect(asked).toBe(n);
    // (nor more often for many tables one over another)
    const room = { cells: s.cells.size };
    for (let i = 0; i < 50; i++) columnFormulas(s, t, ['Mass', 'Twice'], (f) => { asked++; return f.replace(/^=/, ''); }, room);
    expect(asked).toBe(2 * n);
  });

  it('keep a calculated column’s formula where its rows take turns with another', () => {
    const wb = new Workbook(), s = wb.sheet, write = (f: string) => f.replace(/^=/, '');
    wb.edit('t', () => { for (let r = 1; r <= 4000; r++) s.setInput(r, 1, `=A${r + 1}*${r % 2 ? 3 : 2}`); });
    for (const rows of [2000, 4000]) {
      expect(columnFormulas(s, { ...table(twice('A2*2')), range: R(0, 0, rows, 1) }, ['Mass', 'Twice'], write), String(rows)).toBeNull();
    }
  });

  it('read a PivotTable filter field once, however often a damaged file repeats it', () => {
    const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
    const cache = xml(`<pivotCacheDefinition xmlns="${MAIN}"><cacheSource type="worksheet"><worksheetSource ref="A1:B4" sheet="Data"/></cacheSource><cacheFields count="2"><cacheField name="Kind"><sharedItems count="3"><s v="a"/><s v="b"/><s v="c"/></sharedItems></cacheField><cacheField name="n"><sharedItems containsSemiMixedTypes="0" containsString="0" containsNumber="1"/></cacheField></cacheFields></pivotCacheDefinition>`);
    const table = xml(`<pivotTableDefinition xmlns="${MAIN}" name="P"><location ref="D3:E4" firstHeaderRow="1" firstDataRow="1" firstDataCol="1" rowPageCount="1" colPageCount="1"/><pivotFields count="2"><pivotField axis="axisPage"><items count="3"><item x="0"/><item x="1"/><item x="2"/></items></pivotField><pivotField dataField="1"/></pivotFields><pageFields>${'<pageField fld="0" item="1"/>'.repeat(50)}</pageFields><dataFields count="1"><dataField name="Sum of n" fld="1"/></dataFields></pivotTableDefinition>`);
    const got = readPivot(table, cache, 'Data');
    expect([got?.filters, got?.hidden.Kind]).toEqual([['Kind'], ['a', 'c']]);
  });

  it('counting from 1904 drop the kept value of a formula once a date it reads is no longer shown as one', async () => {
    const file = excel('<c r="A1" s="1"><v>43000</v></c><c r="B1" t="b"><f>A1=43000</f><v>1</v></c>', '<workbookPr date1904="1"/>');
    const saved = async (wb: Workbook) => (await part(wb, 'xl/worksheets/sheet1.xml')).replace(/ s="\d+"/g, '');
    const { book } = await readXlsx(file), s = book.sheet;
    expect(await saved(book)).toMatch(/<c r="A1"><v>43000<\/v>.*<c r="B1" t="b"><f>A1=43000<\/f><v>1<\/v>/);
    // (43000 counted from 1904 is 44462 from 1900: with no date format that is what is saved, and A1=43000 is no longer so)
    book.edit('General', () => s.patchStyle(R(0, 0), { numFmt: undefined }));
    expect(await saved(book)).toMatch(/<c r="A1"><v>44462<\/v>.*<c r="B1" t="b"><f>A1=43000<\/f><v>0<\/v>/);
  });

  it('counting from 1904 tell a function of today\'s date from a text that only says its name', async () => {
    const note = async (f: string) => (await readXlsx(excel(`<c r="A1" s="1"><v>43000</v></c><c r="B1" t="str"><f>${f}</f><v>as in Excel</v></c>`, '<workbookPr date1904="1"/>'))).warnings.filter((w) => w.includes('1904')).join();
    expect(await note('IF(A1=43000,"as in Excel","see TODAY() below")')).toContain('Data!B1');
    expect(await note('IF(A1=43000,"as in Excel",TODAY())')).not.toContain('Data!B1');
    // (an apostrophe in a table column's name opens no quotes)
    expect(await note("IF(A1=43000,Runs[Lot'#]+TODAY()+Runs[Run'#],1)")).not.toContain('Data!B1');
  });
});

