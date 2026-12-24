// @vitest-environment jsdom
//
// Excel files: the charts a dashboard is saved as, values kept for formulas this program can't work out, PivotTables' number formats and sources,
// data tables whose input cell was deleted, page breaks Excel put in itself, and shapes whose style has no line or fill.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Package, REL } from '../src/io/ooxml';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { dashboardStandIn } from '../src/io/xlsx-dashboard';
import { chartOfColumns, newDashboard, resolveSource, type ChartTile, type Tile } from '../src/sheet/dashboard';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { sourceRange, writePivot } from '../src/sheet/pivot-sheet';
import { newTable } from '../src/sheet/table-styles';
import { Workbook } from '../src/sheet/workbook';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const parts = (bytes: Uint8Array) => { const all = unzipSync(bytes); return (name: string) => strFromU8(all[name]); };
/** A saved file without this program's own copy of the workbook in it. */
const without = (bytes: Uint8Array): Uint8Array => {
  const all: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(unzipSync(bytes))) if (!name.startsWith('customXml/')) all[name] = name === 'xl/_rels/workbook.xml.rels' ? strToU8(strFromU8(data).replace(/<Relationship [^>]*customXml[^>]*>/g, '')) : new Uint8Array(data);
  return zipSync(all);
};
/** A file with one sheet, Data, as Excel writes one. */
function excelFile(sheet: string, more?: (pkg: Package) => void): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${RNS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  pkg.relate('xl/workbook.xml', `${RNS}/worksheet`, 'worksheets/sheet1.xml');
  pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}" xmlns:r="${RNS}">${sheet}</worksheet>`);
  more?.(pkg);
  return pkg.build();
}
/** Ligands and their yields in a table, Screen, on the first of two sheets. */
function screen(): Workbook {
  const wb = new Workbook(['Data', 'Dash']), s = wb.sheets[0];
  wb.edit('fill', () => {
    s.setInput(0, 0, 'Ligand'); s.setInput(0, 1, 'Yield');
    ['PPh3', 'dppf', 'XPhos', 'SPhos'].forEach((n, i) => { s.setInput(i + 1, 0, n); s.setInput(i + 1, 1, String(40 + 10 * i)); });
    s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 4, c2: 1 }, []), name: 'Screen' }]);
  });
  return wb;
}

describe('the charts a dashboard is saved as', () => {
  const tile = (wb: Workbook, kind: 'bar' | 'box', labels?: string): ChartTile => ({ id: 1, kind: 'chart', x: 0, y: 0, w: 6, h: 6, chart: chartOfColumns(resolveSource(wb, { table: 'Screen' })!, kind, labels, ['Yield'], 11) });
  const standIn = (wb: Workbook, t: ChartTile) => { wb.edit('dash', () => wb.sheets[1].setDashboard({ ...newDashboard(), tiles: [t] })); return dashboardStandIn(wb, wb.sheets[1]); };
  it('take their name from the cells under them, and no error bars the tile does not show', () => {
    const wb = screen(), t = tile(wb, 'bar', 'Ligand');
    t.chart.series[0] = { ...t.chart.series[0], name: 'Isolated yield', nameText: true, errors: { kind: 'cells', plus: '=Data!$C$2:$C$5' } };
    const out = standIn(wb, { ...t, group: 'sum' }).sheet.charts[0].series[0];
    expect(out.nameText).toBeUndefined();
    expect(out.name).toMatch(/Dash/);
    expect(out.errors?.kind === 'cells' ? out.errors.plus : '').not.toContain('Data!');
  });
  it('read cells with no sheet named on the dashboard, not on the sheet that is showing', () => {
    const wb = screen(), t = tile(wb, 'bar', 'Ligand');
    wb.edit('cells', () => { wb.sheets[1].setInput(1, 1, '7'); wb.sheets[1].setInput(2, 1, '8'); });
    t.chart.series[0] = { ...t.chart.series[0], y: '=$B$2:$B$3' };
    expect(wb.sheet).toBe(wb.sheets[0]);
    expect([...standIn(wb, t).data.values()][0][0].ys).toEqual([7, 8]);
    // (a headline number's formula, and a table's block)
    wb.edit('dash', () => wb.sheets[1].setDashboard({ ...newDashboard(), tiles: [{ id: 2, kind: 'kpi', x: 0, y: 0, w: 3, h: 3, agg: 'sum', formula: '=SUM(B2:B3)' } as Tile, { id: 3, kind: 'table', x: 6, y: 0, w: 6, h: 6, source: { range: '=$B$1:$B$3' } } as Tile] }));
    const { sheet } = dashboardStandIn(wb, wb.sheets[1]), shown = [...sheet.cells.values()].map((c) => c.input);
    expect(shown).toContain('15');
    expect(shown).toContain('8');
    expect(shown).not.toContain('40');
  });
  it('box charts with no categories stay one box a series', () => {
    const wb = screen(), made = standIn(wb, tile(wb, 'box')).sheet;
    expect(made.charts[0].series[0].x).toBeUndefined();
    expect(made.charts[0].series[0].y).toMatch(/\$2:/);
  });
});

describe('values kept for formulas this program cannot work out', () => {
  const file = (rest: string) => excelFile('<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c></row><row r="2"><c r="A2"><v>3</v></c><c r="B2"><v>4</v></c></row>' +
    '<row r="5"><c r="A5"><f t="array" ref="A5:B6">NOSUCHMATRIX(A1:B2)</f><v>-2</v></c><c r="B5"><v>7</v></c></row><row r="6"><c r="A6"><v>1.5</v></c><c r="B6"><v>-0.5</v></c></row>' + rest + '</sheetData>');
  const saved = async (book: Workbook, cell: string) => /<v>([^<]*)<\/v>/.exec(parts(await writeXlsx(book, pictures))('xl/worksheets/sheet1.xml').split(`<c r="${cell}"`)[1]?.split('</c>')[0] ?? '')?.[1];
  it('are kept for what reads another cell of an array formula’s block', async () => {
    const { book } = await readXlsx(file('<row r="8"><c r="A8"><f>IFERROR(B5,0)</f><v>7</v></c></row>'));
    expect(await saved(book, 'A8')).toBe('7');
  });
  it('go when what that block reads changes', async () => {
    const { book } = await readXlsx(file('<row r="8"><c r="A8"><f>NOSUCHFUNCTION(B5)</f><v>70</v></c></row>'));
    expect(await saved(book, 'A8')).toBe('70');
    book.edit('type', () => book.sheet.setInput(0, 0, '5'));
    expect(await saved(book, 'A8')).not.toBe('70');
  });
  // (a dynamic array has the number of its metadata, cm: ECMA-376 Part 1, 18.3.1.4)
  const dynamic = (f: string) => file(`<row r="8"><c r="D8" cm="1"><f t="array" ref="D8:E9">NOSUCHMATRIX(A1:B2)</f><v>1</v></c><c r="E8"><v>2</v></c></row><row r="9"><c r="D9"><v>3</v></c><c r="E9"><v>4</v></c></row><row r="12"><c r="A12"><f>${f}</f><v>40</v></c></row>`);
  const D8 = 3, E8 = 4;
  it.each([
    ['is deleted', (b: Workbook) => b.sheet.setInput(7, D8, '')], ['is replaced', (b: Workbook) => b.sheet.setInput(7, D8, '5')],
    ['has something typed in its way', (b: Workbook) => b.sheet.setInput(7, E8, 'x')],
  ] as [string, (b: Workbook) => void][])('go when the dynamic array whose block they read %s', async (_, edit) => {
    for (const f of ['NOSUCHFUNCTION(E9)', 'NOSUCHFUNCTION(D8:D9)']) {
      const { book } = await readXlsx(dynamic(f));
      expect(await saved(book, 'A12')).toBe('40');
      book.edit('type', () => edit(book));
      expect(await saved(book, 'A12'), f).not.toBe('40');
      book.undo();
      expect(await saved(book, 'A12'), f).toBe('40');
    }
  });
  it('an array formula said to fill millions of cells fills none, and keeps its value', async () => {
    const { book } = await readXlsx(excelFile('<sheetData><row r="1"><c r="A1"><f t="array" ref="A1:E1048576">1+1</f><v>2</v></c></row></sheetData>'));
    expect(book.sheet.spillOwner.size).toBe(0);
    expect(await saved(book, 'A1')).toBe('2');
  });
  it('hundreds of large array formulas over the same cells are read without a long wait', async () => {
    // (each starts inside the one before it: none has room for its two million cells)
    const over = Array.from({ length: 300 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><f t="array" ref="A${i + 1}:B${i + 1_000_000}">1+1</f><v>2</v></c></row>`).join('');
    const start = performance.now();
    const first = (await readXlsx(excelFile(`<sheetData>${over}</sheetData>`))).book;
    expect(performance.now() - start).toBeLessThan(15000);
    expect(first.sheet.spillOwner.size).toBeLessThan(4_000_000);
  }, 60000);
  it('go only when a cell read changes, for a SUMIF of an array constant', async () => {
    const { book } = await readXlsx(file('<row r="8"><c r="A8"><f>NOSUCHFUNCTION(SUMIF(A1:A2,{1,2}))</f><v>8</v></c></row>'));
    book.edit('type', () => book.sheet.setInput(20, 5, '50'));
    expect(await saved(book, 'A8')).toBe('8');
  });
  it('go when a cell SUMIF adds changes, in a formula that cannot be read', async () => {
    // (the cells added are as many as those tested, B1:B2: Microsoft Support, "SUMIF function")
    const { book } = await readXlsx(file('<row r="8"><c r="A8"><f>SUMIF(A1:A2,"&gt;0",B1)+AREAS((A1,B1))</f><v>8</v></c></row>'));
    expect(await saved(book, 'A8')).toBe('8');
    book.edit('type', () => book.sheet.setInput(1, 1, '50'));
    expect(await saved(book, 'A8')).not.toBe('8');
  });
});

describe('PivotTables in an Excel file', () => {
  const pivot = (more: Partial<PivotTable> = {}): PivotTable => ({ id: newPivotId(), name: 'PivotTable1', source: 'Screen', at: { row: 0, col: 0 }, rows: ['Ligand'], cols: [], values: [{ field: 'Yield', fn: 'average' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true, ...more });
  const again = async (wb: Workbook, p: PivotTable) => {
    wb.edit('pivot', () => { wb.sheets[1].setPivots([p]); writePivot(wb.sheets[1], p); });
    const bytes = await writeXlsx(wb, pictures), xml = parts(bytes);
    return { table: xml('xl/pivotTables/pivotTable1.xml'), cache: xml('xl/pivotCache/pivotCacheDefinition1.xml'), styles: xml('xl/styles.xml'), bytes };
  };
  it('keep the number formats of their values', async () => {
    const { table, styles, bytes } = await again(screen(), pivot({ values: [{ field: 'Yield', fn: 'average', numFmt: '0.00' }, { field: 'Yield', fn: 'max', numFmt: '0.0" mg"' }] }));
    // 0.00 is number 2 of the formats built in (ECMA-376 Part 1, 18.8.30)
    expect(table).toMatch(/<dataField [^>]*numFmtId="2"/);
    const id = /numFmtId="(\d+)" formatCode="0.0&quot; mg&quot;"/.exec(styles)?.[1];
    expect(table).toContain(`numFmtId="${id}"`);
    // (as another program saves it: without the copy kept for this one)
    const { book } = await readXlsx(without(bytes));
    expect(book.sheets[1].pivots[0].values.map((v) => v.numFmt)).toEqual(['0.00', '0.0" mg"']);
  });
  it('keep the sheet of a source named on one sheet alone', async () => {
    const wb = screen();
    wb.edit('names', () => wb.setNames([{ name: 'Results', formula: '=Data!$A$1:$B$5', sheet: wb.sheets[0] }]));
    const { cache, bytes } = await again(wb, pivot({ source: 'Data!Results' }));
    expect(cache).toContain('<worksheetSource name="Results" sheet="Data"/>');
    const { book } = await readXlsx(without(bytes));
    expect(book.sheets[1].pivots[0].source).toBe('=Data!Results');
    // (and follows the sheet when it is renamed, however it was typed)
    book.edit('rename', () => book.sheets[0].rename('Raw data'));
    expect(parts(await writeXlsx(book, pictures))('xl/pivotCache/pivotCacheDefinition1.xml')).toContain('<worksheetSource name="Results" sheet="Raw data"/>');
    wb.edit('rename', () => wb.sheets[0].rename('Raw'));
    expect(wb.sheets[1].pivots[0].source).toBe('=Raw!Results');
    // (a table is the workbook's own, whatever sheet is written with it)
    const all = unzipSync(without((await again(screen(), pivot())).bytes)), cachePart = 'xl/pivotCache/pivotCacheDefinition1.xml';
    all[cachePart] = strToU8(strFromU8(all[cachePart]).replace('name="Screen"', 'name="Screen" sheet="Data"'));
    expect((await readXlsx(zipSync(all))).book.sheets[1].pivots[0].source).toBe('Screen');
    expect(sourceRange(book, "='Raw data'!Results", book.sheets[1])).toMatchObject({ range: { r1: 0, c1: 0, r2: 4, c2: 1 } });
  });
});

it('a data table whose input cell was deleted stays without one', async () => {
  const table = (f: string) => excelFile(`<sheetData><row r="1"><c r="B1"><v>10</v></c><c r="C1"><v>20</v></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2"><f t="dataTable" ref="B2:C2" ${f}/><v>5</v></c><c r="C2"><v>6</v></c></row></sheetData>`);
  const both = (await readXlsx(table('dt2D="1" dtr="1" r1="F1" r2="F2" del2="1"'))).book;
  expect(both.sheet.dataTables[0]).toMatchObject({ rowInput: '=$F$1', colInput: '=#REF!' });
  const one = (await readXlsx(table('dt2D="0" dtr="1" r1="F1" del1="1"'))).book;
  expect(one.sheet.dataTables[0].rowInput).toBe('=#REF!');
  // ECMA-376 Part 1, 18.3.1.40: del1 and del2 say that an input cell was deleted
  const xml = parts(await writeXlsx(both, pictures))('xl/worksheets/sheet1.xml');
  expect(xml).toMatch(/<f t="dataTable" ref="B2:C2" dt2D="1" dtr="1" r1="F1" del2="1"\/>/);
});

it('only page breaks put in by hand are read as such', async () => {
  // ECMA-376 Part 1, 18.3.1.3: man is off when it isn't there
  const { book } = await readXlsx(excelFile('<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><rowBreaks count="3" manualBreakCount="1"><brk id="5" max="16383" pt="1"/><brk id="9" max="16383"/><brk id="12" max="16383" man="1"/></rowBreaks>'));
  expect(book.sheet.pageSetup?.rowBreaks).toEqual([12]);
});

it('a shape whose style has no line and no fill has none', async () => {
  const A = 'http://schemas.openxmlformats.org/drawingml/2006/main', XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
  const style = (n: number) => `<xdr:style><a:lnRef idx="${n}"><a:srgbClr val="FF0000"/></a:lnRef><a:fillRef idx="${n}"><a:srgbClr val="00FF00"/></a:fillRef><a:effectRef idx="0"><a:srgbClr val="000000"/></a:effectRef><a:fontRef idx="minor"/></xdr:style>`;
  const shape = (id: number, n: number) => `<xdr:twoCellAnchor><xdr:from><xdr:col>${id}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${id + 1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>4</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
    `<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="${id}" name="Shape ${id}"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="600000" cy="500000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>${style(n)}</xdr:sp><xdr:clientData/></xdr:twoCellAnchor>`;
  const { book } = await readXlsx(excelFile('<sheetData/><drawing r:id="rId1"/>', (pkg) => {
    pkg.relate('xl/worksheets/sheet1.xml', `${RNS}/drawing`, '../drawings/drawing1.xml');
    pkg.add('xl/drawings/drawing1.xml', `<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${A}">${shape(2, 0)}${shape(4, 1)}</xdr:wsDr>`, 'application/vnd.openxmlformats-officedocument.drawing+xml');
  }));
  expect(book.sheet.objects.map((o) => [o.fill, o.line])).toEqual([['none', 'none'], ['#00ff00', '#ff0000']]);
});
