// @vitest-environment jsdom
// PivotTables this program can't lay out (dates grouped into months, calculated fields, records in
// another workbook) keep their parts from Excel's file (ECMA-376 Part 1, 18.10: databaseField and
// fieldGroup on cacheField, calculated fields' formula, worksheetSource's r:id). coordinators #1494.

import { describe, it, expect, vi } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { reportOf, sourceRange, writePivot, removePivot } from '../src/sheet/pivot-sheet';
import { newTable } from '../src/sheet/table-styles';
import { filePivot, sourceOf } from '../src/sheet/pivot';
import { SheetPivots } from '../src/ui/sheet-pivot-ui';
import { pictureNoteOf } from '../src/workspace';
import { PackageReader } from '../src/io/ooxml';

const opts: XlsxPictures = { box: () => ({ w: 0, h: 0 }), picture: async () => null };
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
type Parts = Record<string, string>;
const partsOf = (b: Uint8Array): Parts => Object.fromEntries(Object.entries(unzipSync(b)).map(([k, v]) => [k, strFromU8(v)]));
const zip = (p: Parts) => zipSync(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, strToU8(v)])));
const dom = (x: string) => new DOMParser().parseFromString(x, 'application/xml');

const groupItems = ['&lt;1/1/2026', 'Jan', 'Feb', '&gt;3/1/2026'].map((x) => `<s v="${x}"/>`).join('');
/** Date, Yield, then what Excel adds: Months (groups of Date) and a calculated field. */
const CACHE_FIELDS = '<cacheFields count="4">'
  + '<cacheField name="Date" numFmtId="164"><sharedItems containsSemiMixedTypes="0" containsNonDate="0" containsDate="1" containsString="0" minDate="2026-01-05T00:00:00" maxDate="2026-02-11T00:00:00" count="3"><d v="2026-01-05T00:00:00"/><d v="2026-01-20T00:00:00"/><d v="2026-02-10T00:00:00"/></sharedItems>'
  + '<fieldGroup par="2"/></cacheField>'
  + '<cacheField name="Yield" numFmtId="0"><sharedItems containsSemiMixedTypes="0" containsString="0" containsNumber="1" containsInteger="1" minValue="50" maxValue="70"/></cacheField>'
  + `<cacheField name="Months" numFmtId="0" databaseField="0"><fieldGroup base="0"><rangePr groupBy="months" startDate="2026-01-05T00:00:00" endDate="2026-02-11T00:00:00"/><groupItems count="4">${groupItems}</groupItems></fieldGroup></cacheField>`
  + '<cacheField name="Double" numFmtId="0" formula="Yield*2" databaseField="0"/></cacheFields>';
const SOURCE = '<worksheetSource ref="A1:B4" sheet="Data"/>';
const cacheXml = (source = SOURCE, fields = CACHE_FIELDS) => `${HEAD}<pivotCacheDefinition xmlns="${MAIN}" xmlns:r="${R}" r:id="rId1" refreshedBy="Researcher" createdVersion="8" refreshedVersion="8" minRefreshableVersion="3" recordCount="3"><cacheSource type="worksheet">${source}</cacheSource>${fields}</pivotCacheDefinition>`;
const RECORDS = `${HEAD}<pivotCacheRecords xmlns="${MAIN}" xmlns:r="${R}" count="3"><r><x v="0"/><n v="50"/></r><r><x v="1"/><n v="60"/></r><r><x v="2"/><n v="70"/></r></pivotCacheRecords>`;
const tableXml = (name = 'PivotTable1', ref = 'A3:B6') => `${HEAD}<pivotTableDefinition xmlns="${MAIN}" name="${name}" cacheId="7" dataCaption="Values" updatedVersion="8" minRefreshableVersion="3" useAutoFormatting="1" itemPrintTitles="1" createdVersion="8" indent="0" outline="1" outlineData="1" multipleFieldFilters="0">`
  + `<location ref="${ref}" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/><pivotFields count="4">`
  + '<pivotField axis="axisRow" numFmtId="164" showAll="0"><items count="4"><item x="0"/><item x="1"/><item x="2"/><item t="default"/></items></pivotField><pivotField dataField="1" showAll="0"/>'
  + '<pivotField axis="axisRow" showAll="0" defaultSubtotal="0"><items count="4"><item sd="0" x="0"/><item sd="0" x="1"/><item sd="0" x="2"/><item sd="0" x="3"/></items></pivotField>'
  + '<pivotField dataField="1" dragToRow="0" dragToCol="0" dragToPage="0" showAll="0" defaultSubtotal="0"/></pivotFields>'
  + '<rowFields count="2"><field x="2"/><field x="0"/></rowFields><rowItems count="3"><i><x v="1"/></i><i><x v="2"/></i><i t="grand"><x/></i></rowItems><colItems count="1"><i/></colItems>'
  + '<dataFields count="1"><dataField name="Sum of Double" fld="3" baseField="0" baseItem="0" numFmtId="165"/></dataFields>'
  + '<formats count="2"><format dxfId="0"><pivotArea outline="0" collapsedLevelsAreSubtotals="1" fieldPosition="0"/></format><format dxfId="99"><pivotArea type="all" dataOnly="0" outline="0" fieldPosition="0"/></format></formats>'
  + '<chartFormats count="1"><chartFormat chart="0" format="0" series="1"><pivotArea type="data" outline="0" fieldPosition="0"/></chartFormat></chartFormats>'
  + '<pivotTableStyleInfo name="PivotStyleMedium4" showRowHeaders="1" showColHeaders="1" showRowStripes="0" showColStripes="0" showLastColumn="1"/></pivotTableDefinition>';

/** A workbook [Data, Report] with PivotTables on Report as Excel writes them, all on one cache. */
async function excelFile(tables: string[] = [tableXml()], cache = cacheXml(), extra: Parts = {}, cacheRels = ''): Promise<Uint8Array> {
  const wb = new Workbook(['Data', 'Report']);
  wb.edit('t', () => {
    [['Date', 'Yield'], ['46027', '50'], ['46042', '60'], ['46063', '70']].forEach((row, r) => row.forEach((input, c) => wb.sheets[0].setCell(r, c, { input })));
    [['Row Labels', 'Sum of Double'], ['Jan', '220'], ['Feb', '140'], ['Grand Total', '360']].forEach((row, r) => row.forEach((input, c) => wb.sheets[1].setCell(r + 2, c, { input })));
  });
  const p = partsOf(await writeXlsx(wb, opts));
  for (const k of Object.keys(p)) if (/customXml|chemillustrator/i.test(k)) delete p[k];
  p['xl/styles.xml'] = p['xl/styles.xml'].replace(/(<styleSheet[^>]*>)/, '$1<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="0.0000"/></numFmts>')
    .replace(/<dxfs[^>]*>(<\/dxfs>)?/, '<dxfs count="1"><dxf><font><b/></font></dxf></dxfs>');
  const types = [['pivotCache/pivotCacheDefinition1', 'pivotCacheDefinition'], ['pivotCache/pivotCacheRecords1', 'pivotCacheRecords'], ...tables.map((_, i) => [`pivotTables/pivotTable${i + 1}`, 'pivotTable'])];
  p['[Content_Types].xml'] = p['[Content_Types].xml'].replace('</Types>', types.map(([n, t]) => `<Override PartName="/xl/${n}.xml" ContentType="${CT}${t}+xml"/>`).join('') + '</Types>');
  p['xl/pivotCache/pivotCacheDefinition1.xml'] = cache;
  p['xl/pivotCache/pivotCacheRecords1.xml'] = RECORDS;
  p['xl/pivotCache/_rels/pivotCacheDefinition1.xml.rels'] = `${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${R}/pivotCacheRecords" Target="pivotCacheRecords1.xml"/>${cacheRels}</Relationships>`;
  tables.forEach((t, i) => {
    p[`xl/pivotTables/pivotTable${i + 1}.xml`] = t;
    p[`xl/pivotTables/_rels/pivotTable${i + 1}.xml.rels`] = `${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${R}/pivotCacheDefinition" Target="../pivotCache/pivotCacheDefinition1.xml"/></Relationships>`;
  });
  p['xl/worksheets/_rels/sheet2.xml.rels'] = `${HEAD}<Relationships xmlns="${PKG}">${tables.map((_, i) => `<Relationship Id="rId${i + 50}" Type="${R}/pivotTable" Target="../pivotTables/pivotTable${i + 1}.xml"/>`).join('')}</Relationships>`;
  p['xl/_rels/workbook.xml.rels'] = p['xl/_rels/workbook.xml.rels'].replace('</Relationships>', `<Relationship Id="rId90" Type="${R}/pivotCacheDefinition" Target="pivotCache/pivotCacheDefinition1.xml"/></Relationships>`);
  p['xl/workbook.xml'] = p['xl/workbook.xml'].replace('</workbook>', '<pivotCaches><pivotCache cacheId="7" r:id="rId90"/></pivotCaches></workbook>');
  return zip({ ...p, ...extra });
}
const save = async (book: Workbook) => { const notes: string[] = []; return { p: partsOf(await writeXlsx(book, opts, { notes })), notes }; };
const T1 = 'xl/pivotTables/pivotTable1.xml', C1 = 'xl/pivotCache/pivotCacheDefinition1.xml';

describe('PivotTables with grouped dates or a calculated field', () => {
  it('are in the saved file, with their groups, formula and records', async () => {
    const { book } = await readXlsx(await excelFile());
    const { p, notes } = await save(book);
    expect(notes).toEqual([]);
    const cache = dom(p[C1]);
    expect([...cache.getElementsByTagName('cacheField')].map((f) => f.getAttribute('name'))).toEqual(['Date', 'Yield', 'Months', 'Double']);
    expect(p[C1]).toContain('groupBy="months"');
    expect(p[C1]).toContain('formula="Yield*2"');
    expect(p['xl/pivotCache/pivotCacheRecords1.xml']).toBe(RECORDS);
    expect(dom(p[T1]).getElementsByTagName('rowItems').length).toBe(1);
    // the parts name each other, and the workbook the cache
    const rid = cache.documentElement.getAttributeNS(R, 'id');
    const rel = [...dom(p['xl/pivotCache/_rels/pivotCacheDefinition1.xml.rels']).getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid);
    expect(rel?.getAttribute('Target')).toBe('pivotCacheRecords1.xml');
    const id = /<pivotCache cacheId="(\d+)"/.exec(p['xl/workbook.xml'])![1];
    expect(dom(p[T1]).documentElement.getAttribute('cacheId')).toBe(id);
  });

  it('read back the same after a save here, and are kept again', async () => {
    const first = (await readXlsx(await excelFile())).book;
    const again = await readXlsx(await writeXlsx(first, opts));
    expect(again.book.sheets[1].pivots[0].rows).toEqual(['Months', 'Date']);
    const { p } = await save(again.book);
    expect(p[C1]).toContain('groupBy="months"');
    // (not a second copy in our own data)
    expect(Object.entries(p).filter(([k, v]) => !k.startsWith('xl/pivotCache/') && v.includes('groupBy=')).length).toBe(0);
  });

  it('point at the saved file\'s own number and highlight formats', async () => {
    const { book } = await readXlsx(await excelFile());
    const { p } = await save(book);
    const styles = dom(p['xl/styles.xml']);
    const code = (id: string | null | undefined) => [...styles.getElementsByTagName('numFmt')].find((f) => f.getAttribute('numFmtId') === id)?.getAttribute('formatCode');
    const t = dom(p[T1]);
    expect(code(t.getElementsByTagName('dataField')[0].getAttribute('numFmtId'))).toBe('0.0000');
    expect(code(dom(p[C1]).getElementsByTagName('cacheField')[0].getAttribute('numFmtId'))).toBe('yyyy\\-mm\\-dd');
    const formats = [...t.getElementsByTagName('format')];
    expect(formats.length).toBe(1);
    const dxf = styles.getElementsByTagName('dxf')[Number(formats[0].getAttribute('dxfId'))];
    expect(dxf.getElementsByTagName('b').length).toBe(1);
    expect(t.getElementsByTagName('chartFormats').length).toBe(0);
  });

  it('share one cache when they did in the file', async () => {
    const { book } = await readXlsx(await excelFile([tableXml(), tableXml('PivotTable2', 'E3:F6')]));
    const { p } = await save(book);
    expect(Object.keys(p).filter((k) => /pivotCacheDefinition\d+\.xml$/.test(k)).length).toBe(1);
    expect(p['xl/workbook.xml'].match(/<pivotCache /g)!.length).toBe(1);
    const ids = [T1, 'xl/pivotTables/pivotTable2.xml'].map((k) => dom(p[k]).documentElement.getAttribute('cacheId'));
    expect(ids[0]).toBe(ids[1]);
  });

  it('follow rows inserted above the report and in the records, and a renamed sheet', async () => {
    const { book } = await readXlsx(await excelFile());
    const [data, report] = book.sheets;
    book.edit('t', () => { report.insertRows(0, 2); data.insertRows(0, 1); book.sheets[0].rename('Runs'); });
    const { p } = await save(book);
    expect(dom(p[T1]).getElementsByTagName('location')[0].getAttribute('ref')).toBe('A5:B8');
    const ws = dom(p[C1]).getElementsByTagName('worksheetSource')[0];
    expect([ws.getAttribute('sheet'), ws.getAttribute('ref')]).toEqual(['Runs', 'A2:B5']);
  });

  it('are not laid out again without their groups: Refresh says why', async () => {
    const { book } = await readXlsx(await excelFile());
    const s = book.sheets[1];
    expect(reportOf(book, s, s.pivots[0])).toMatch(/Refresh it in Excel/);
  });

  it('take a change to their fields here, are saved as laid out here, and come back with Undo', async () => {
    const { book } = await readXlsx(await excelFile());
    const s = book.sheets[1];
    const sum = { field: 'Yield', fn: 'sum' as const };
    book.edit('t', () => { expect(typeof writePivot(s, { ...s.pivots[0], rows: ['Date'], values: [sum] })).toBe('object'); });
    expect((await save(book)).p[C1]).not.toContain('groupBy');
    book.undo();
    expect((await save(book)).p[C1]).toContain('groupBy="months"');
  });

  it('cleared here, they are gone from the file without a note', async () => {
    const { book } = await readXlsx(await excelFile());
    book.edit('t', () => removePivot(book.sheets[1], book.sheets[1].pivots[0]));
    const { p, notes } = await save(book);
    expect(p[T1]).toBeUndefined();
    expect(notes).toEqual([]);
  });

  it('numbers put in groups under their own name are kept', async () => {
    // (Group on a number field makes no new field: the field itself has groupItems)
    const fields = '<cacheFields count="2"><cacheField name="Date" numFmtId="0"><sharedItems/></cacheField><cacheField name="Yield" numFmtId="0"><sharedItems containsSemiMixedTypes="0" containsString="0" containsNumber="1" count="3"><n v="50"/><n v="60"/><n v="70"/></sharedItems>'
      + '<fieldGroup base="1"><rangePr startNum="50" endNum="70" groupInterval="20"/><groupItems count="3"><s v="&lt;50"/><s v="50-70"/><s v="&gt;70"/></groupItems></fieldGroup></cacheField></cacheFields>';
    const table = tableXml().replace(/<pivotFields[\s\S]*<\/colItems>/, '<pivotFields count="2"><pivotField dataField="1" showAll="0"/><pivotField axis="axisRow" showAll="0"><items count="4"><item x="0"/><item h="1" x="1"/><item x="2"/><item t="default"/></items></pivotField></pivotFields><rowFields count="1"><field x="1"/></rowFields>').replace('fld="3"', 'fld="0"');
    const { book } = await readXlsx(await excelFile([table], cacheXml(SOURCE, fields)));
    expect(book.sheets[1].pivots[0].hidden.Yield).toEqual(['50-70']);
    expect((await save(book)).p[C1]).toContain('groupInterval="20"');
  });
});

describe('PivotTables whose records are not where they can be read', () => {
  it('in another workbook: kept with the link, and never taken from a sheet here of the same name', async () => {
    const plain = '<cacheFields count="2"><cacheField name="Date" numFmtId="0"><sharedItems/></cacheField><cacheField name="Yield" numFmtId="0"><sharedItems/></cacheField></cacheFields>';
    const table = tableXml().replace(/<pivotFields[\s\S]*<\/colItems>/, '<pivotFields count="2"><pivotField showAll="0"/><pivotField dataField="1" showAll="0"/></pivotFields>').replace('fld="3"', 'fld="1"');
    const src = '<worksheetSource ref="A1:B4" sheet="Data" r:id="rId2"/>';
    const link = `<Relationship Id="rId2" Type="${R}/externalLinkPath" Target="runs%202.xlsx" TargetMode="External"/>`;
    const { book } = await readXlsx(await excelFile([table], cacheXml(src, plain), {}, link));
    const s = book.sheets[1];
    expect(typeof reportOf(book, s, s.pivots[0])).toBe('string');
    expect(s.pivots[0].source).toContain('[runs 2.xlsx]Data');
    book.edit('t', () => book.sheets[0].rename('Runs'));
    const { p, notes } = await save(book);
    expect(notes).toEqual([]);
    const ws = dom(p[C1]).getElementsByTagName('worksheetSource')[0];
    expect([ws.getAttribute('sheet'), ws.getAttributeNS(R, 'id')]).toEqual(['Data', 'rId2']);
    expect(p['xl/pivotCache/_rels/pivotCacheDefinition1.xml.rels']).toMatch(/Id="rId2"[^>]*Target="runs%202\.xlsx"[^>]*TargetMode="External"/);
  });

  it('whose source is gone and that was made here: the save says only its cells were kept', async () => {
    const wb = new Workbook(['Data', 'Report']);
    wb.edit('t', () => {
      [['Solvent', 'Yield'], ['DMF', '50'], ['THF', '60']].forEach((row, r) => row.forEach((input, c) => wb.sheets[0].setCell(r, c, { input })));
    });
    wb.edit('t', () => {
      const made = writePivot(wb.sheets[1], { id: 901, name: 'Yields', source: '=Data!$A$1:$B$3', at: { row: 0, col: 0 }, rows: ['Solvent'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true });
      expect(typeof made).toBe('object');
      wb.sheets[0].setCell(0, 0, { input: 'Medium' });
    });
    const { notes } = await save(wb);
    expect(notes.join()).toMatch(/PivotTable "Yields"/);
    // (AutoSave shows only these notes: this one too)
    expect(pictureNoteOf(notes).pictureNote).toMatch(/PivotTable "Yields"/);
  });
});

/** The table with only Date on rows and Sum of Yield: none of the fields Excel made. */
const plainTable = () => tableXml().replace(/(<pivotField) axis="axisRow"( showAll="0" defaultSubtotal="0"><items)/, '$1$2').replace('<field x="2"/>', '').replace('rowFields count="2"', 'rowFields count="1"')
  .replace('name="Sum of Double" fld="3"', 'name="Sum of Yield" fld="1"');

describe('reviews of the kept PivotTables', () => {
  /** The PivotTable's own commands on the Report sheet. */
  function commands(book: Workbook, active = { r: 2, c: 0 }) {
    const flash = vi.fn();
    const view = { wb: book, sheet: book.sheets[1], sel: { active, range: { r1: active.r, c1: active.c, r2: active.r, c2: active.c } }, commitEdit() {}, refresh() {}, place: () => undefined, select() {}, goSheet() {} };
    const ui = new SheetPivots({ view: view as never, flash });
    return { ui, flash };
  }
  const pick = async (label: string) => {
    [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent === label)!.click();
    await new Promise((r) => setTimeout(r, 20));
  };

  it('one change in the Fields window lays it out from its source, without every field Excel made, and says which', async () => {
    const { book } = await readXlsx(await excelFile());
    const { ui, flash } = commands(book);
    ui.subtotalsMenu(0, 0);
    await pick('Show All Subtotals');
    const pt = book.sheets[1].pivots[0];
    expect([pt.rows, pt.values, pt.subtotals, !!pt.file]).toEqual([['Date'], [], true, false]);
    expect(flash.mock.calls.at(-1)![0]).toMatch(/Months, Double.*Undo/);
    book.undo();
    expect(filePivot(book.sheets[1].pivots[0])?.grouped).toBe(true);
  });

  it('a group left out by a filter does not stay among the hidden items once laid out here', async () => {
    const fields = '<cacheFields count="2"><cacheField name="Date" numFmtId="0"><sharedItems/></cacheField><cacheField name="Yield" numFmtId="0"><sharedItems containsSemiMixedTypes="0" containsString="0" containsNumber="1" count="3"><n v="50"/><n v="60"/><n v="70"/></sharedItems>'
      + '<fieldGroup base="1"><rangePr startNum="50" endNum="70" groupInterval="20"/><groupItems count="3"><s v="&lt;50"/><s v="50-70"/><s v="&gt;70"/></groupItems></fieldGroup></cacheField></cacheFields>';
    const table = tableXml().replace(/<pivotFields[\s\S]*<\/colItems>/, '<pivotFields count="2"><pivotField dataField="1" showAll="0"/><pivotField axis="axisRow" showAll="0"><items count="4"><item x="0"/><item h="1" x="1"/><item x="2"/><item t="default"/></items></pivotField></pivotFields><rowFields count="1"><field x="1"/></rowFields>').replace('fld="3"', 'fld="0"');
    const { book } = await readXlsx(await excelFile([table], cacheXml(SOURCE, fields)));
    const { ui, flash } = commands(book);
    ui.subtotalsMenu(0, 0);
    await pick('Do Not Show Subtotals');
    const pt = book.sheets[1].pivots[0];
    expect([pt.rows, Object.keys(pt.hidden)]).toEqual([['Yield'], []]);
    expect(flash.mock.calls.at(-1)![0]).toMatch(/\(Yield\)/);
  });

  it('Show Details says why there are no records to show', async () => {
    const { book } = await readXlsx(await excelFile());
    const { ui, flash } = commands(book, { r: 3, c: 1 });
    ui.showDetails();
    expect(flash.mock.calls.at(-1)![0]).toMatch(/Refresh it in Excel/);
  });

  it('a PivotTable that shows none of the fields Excel made refreshes here, and until then keeps them in the file', async () => {
    const { book } = await readXlsx(await excelFile([plainTable()]));
    const s = book.sheets[1];
    expect(s.pivots[0].rows).toEqual(['Date']);
    expect(typeof reportOf(book, s, s.pivots[0])).toBe('object');
    expect((await save(book)).p[C1]).toContain('formula="Yield*2"');
    const { problems } = commands(book).ui.refreshAll(true);
    expect(problems.join()).toMatch(/Months, Double/);
    expect(s.pivots[0].last).toBeTruthy();
    const { p, notes } = await save(book);
    expect(p[C1]).not.toContain('formula=');
    expect(notes).toEqual([]);
  });

  it('a calculated item counts for the field it is in', async () => {
    const items = '<calculatedItems count="1"><calculatedItem field="0" formula="1"><pivotArea cacheIndex="1" outline="0" fieldPosition="0"><references count="1"><reference field="0" count="1"><x v="0"/></reference></references></pivotArea></calculatedItem></calculatedItems>';
    const { book } = await readXlsx(await excelFile([plainTable()], cacheXml().replace('</cacheFields>', `</cacheFields>${items}`)));
    expect(book.sheets[1].pivots[0].file?.grouped).toBe(true);
  });

  it('databaseField="off" is a field Excel made', async () => {
    const { book } = await readXlsx(await excelFile([tableXml()], cacheXml().replace(/ formula="Yield\*2" databaseField="0"/, ' databaseField="off"')));
    expect(book.sheets[1].pivots[0].file?.made).toEqual(['Months', 'Double']);
  });

  it('rows or columns deleted from inside the report: its cells are saved, with a word, never a report with no room for its values', async () => {
    for (const cut of ['row', 'col'] as const) {
      const { book } = await readXlsx(await excelFile());
      const s = book.sheets[1];
      book.edit('t', () => { if (cut === 'row') s.deleteRows(3, 2); else s.deleteCols(1, 1); });
      const { p, notes } = await save(book);
      expect(p[T1]).toBeUndefined();
      expect(p[C1]).toBeUndefined();
      expect(notes.join()).toMatch(/PivotTable1.*rows or columns inserted in or deleted from its report/);
      book.undo();
      expect((await save(book)).p[C1]).toContain('groupBy="months"');
    }
  });

  it('a number format of a value is a change to it', async () => {
    const { book } = await readXlsx(await excelFile());
    const pt = book.sheets[1].pivots[0];
    expect(filePivot({ ...pt, values: pt.values.map((v) => ({ ...v, numFmt: '0.0' })) })).toBeUndefined();
  });

  it('the records are not compared at each edit, nor read for a PivotTable laid out here', async () => {
    const { book } = await readXlsx(await excelFile());
    const pt = book.sheets[1].pivots[0];
    expect(pt.file!.cache.records).toBe(RECORDS);
    expect(JSON.stringify(pt)).not.toMatch(/pivotCache|pivotTableDefinition/);
    const text = vi.spyOn(PackageReader.prototype, 'text');
    const plain = '<cacheFields count="2"><cacheField name="Date" numFmtId="0"><sharedItems/></cacheField><cacheField name="Yield" numFmtId="0"><sharedItems/></cacheField></cacheFields>';
    const table = tableXml().replace(/<pivotFields[\s\S]*<\/colItems>/, '<pivotFields count="2"><pivotField showAll="0"/><pivotField dataField="1" showAll="0"/></pivotFields>').replace('fld="3"', 'fld="1"');
    const own = await readXlsx(await excelFile([table], cacheXml(SOURCE, plain)));
    expect(own.book.sheets[1].pivots[0].file).toBeUndefined();
    expect(text.mock.calls.filter(([p]) => /pivotCacheRecords/.test(p))).toEqual([]);
    text.mockRestore();
  });

  // (outside review of #1403)
  const unusedMade = () => plainTable();
  it('a report with rows deleted or put in is not written over other cells, also when it shows no field Excel made', async () => {
    for (const how of ['delete', 'delete all', 'insert', 'insert col'] as const) for (const table of [tableXml(), unusedMade()]) {
      const { book } = await readXlsx(await excelFile([table]));
      const s = book.sheets[1];
      book.edit('t', () => { if (how === 'delete') s.deleteRows(3, 1); else if (how === 'delete all') s.deleteRows(0, 20); else if (how === 'insert') s.insertRows(4, 1); else s.insertCols(1, 1); });
      const { p, notes } = await save(book);
      expect([how, p[T1]]).toEqual([how, undefined]);
      expect(notes.join()).toMatch(/PivotTable1.*inserted in or deleted from/);
      expect((await readXlsx(zip(p))).book.sheets[1].pivots).toEqual([]);
    }
  });

  it('whose records\' sheet was deleted is never tied to a new sheet of that name', async () => {
    const { book } = await readXlsx(await excelFile());
    book.edit('t', () => { book.removeSheet(book.sheets[0]); });
    book.edit('t', () => { book.addSheet('Data'); });
    const { p } = await save(book);
    expect(dom(p[C1]).querySelector('worksheetSource')!.getAttribute('sheet')).toBe('Data (deleted)');
    const again = await readXlsx(zip(p));
    const back = again.book.sheets.find((s) => s.name === 'Report')!.pivots[0];
    expect(back.source).toContain('Data (deleted)');
    expect((await save(again.book)).p[C1]).toContain('Data (deleted)');
  });

  it('nor when its records were a table of that sheet and a new table has its name', async () => {
    const { book } = await readXlsx(await excelFile([tableXml()], cacheXml('<worksheetSource name="Table1"/>')));
    const table = () => ({ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 1 }, []), name: 'Table1' });
    const data = book.sheets[0];
    book.edit('t', () => data.setTables([table()]));
    book.edit('delete', () => { book.removeSheet(data); });
    book.edit('t', () => { const s = book.addSheet('Other'); ['Date', 'Yield'].forEach((input, c) => s.setCell(0, c, { input })); s.setTables([table()]); });
    const report = book.sheets.find((s) => s.name === 'Report')!;
    expect(typeof sourceRange(book, report.pivots[0].source, report)).toBe('string');
    const named = dom((await save(book)).p[C1]).querySelector('worksheetSource')!.getAttribute('name');
    expect(named).toBe('Table1_deleted');
    book.undo(); book.undo();
    expect(report.pivots[0].source).toBe('Table1');
  });

  it('a row put in and another taken out: its cells are saved, with a word', async () => {
    const { book } = await readXlsx(await excelFile());
    book.edit('t', () => { book.sheets[1].insertRows(4, 1); book.sheets[1].deleteRows(3, 1); });
    const { p, notes } = await save(book);
    expect(p[T1]).toBeUndefined();
    expect(notes.join()).toMatch(/PivotTable1.*inserted in or deleted from/);
  });

  it('a source made shorter in Excel after a save here stays short', async () => {
    const { book } = await readXlsx(await excelFile());
    const { p } = await save(book);
    p[C1] = p[C1].replace('A1:B4', 'A1:B3');
    const again = await readXlsx(zip(p));
    expect(again.book.sheets[1].pivots[0].source).toMatch(/\$B\$3$/);
    expect((await save(again.book)).p[C1]).toContain('ref="A1:B3"');
  });

  it('parts only our own copy names are not trusted', async () => {
    const wb = new Workbook(['Data', 'Report']);
    wb.edit('t', () => {
      [['Solvent', 'Yield'], ['THF', '50'], ['DMF', '60']].forEach((row, r) => row.forEach((input, c) => wb.sheets[0].setCell(r, c, { input })));
    });
    wb.edit('t', () => {
      writePivot(wb.sheets[1], { id: 'p1', name: 'Own', source: '=Data!$A$1:$B$3', at: { row: 2, col: 0 }, rows: ['Solvent'], cols: [], filters: [], values: [{ field: 'Yield', fn: 'sum' }], hidden: {}, layout: 'compact', subtotals: false, grandRows: true, grandCols: true });
    });
    const p = partsOf(await writeXlsx(wb, opts));
    const k = Object.keys(p).find((x) => /("|&quot;)pivots\1:\[\{/.test(p[x]))!;
    expect(k).toBeTruthy();
    p[k] = p[k].replace(/("|&quot;)pivots\1:\[\{/, (m, q: string) => `${m}"file":{"print":"x","cache":{"xml":"","links":null}},`.replaceAll('"', q));
    const { book } = await readXlsx(zip(p));
    expect(book.sheets[1].pivots[0].name).toBe('Own');
    expect(book.sheets[1].pivots[0].file).toBeUndefined();
  });

  it('damaged records are left out, and a DOCTYPE does not reach the saved file', async () => {
    const f = partsOf(await excelFile());
    f['xl/pivotCache/pivotCacheRecords1.xml'] = RECORDS.slice(0, -30);
    const cut = await save((await readXlsx(zip(f))).book);
    expect(cut.p['xl/pivotCache/pivotCacheRecords1.xml']).toBeUndefined();
    expect(cut.p[C1]).not.toMatch(/r:id=/);
    const g = partsOf(await excelFile());
    const dtd = '<!DOCTYPE pivotCacheDefinition [<!ATTLIST worksheetSource name CDATA "Other">]>';
    for (const x of ['xl/pivotCache/pivotCacheRecords1.xml', 'xl/pivotCache/pivotCacheDefinition1.xml']) g[x] = g[x].replace(HEAD, HEAD + dtd);
    const { p } = await save((await readXlsx(zip(g))).book);
    expect(p['xl/pivotCache/pivotCacheRecords1.xml']).toContain('<n v="50"/>');
    expect(p['xl/pivotCache/pivotCacheRecords1.xml'] + p[C1]).not.toMatch(/DOCTYPE|Other/);
  });

  it('fields named only by the lists of each axis count as shown', async () => {
    const { book } = await readXlsx(await excelFile([tableXml().replaceAll(' axis="axisRow"', '')]));
    expect(filePivot(book.sheets[1].pivots[0])?.grouped).toBe(true);
  });

  it('many headings alike are told apart quickly, as before', () => {
    const src = sourceOf([[...Array<string>(20000).fill('Yield'), 'Yield2', 'Yield'], Array<number>(20002).fill(1)]);
    if (typeof src === 'string') throw new Error(src);
    expect([src.fields[0], src.fields[1], src.fields[19999], src.fields[20000], src.fields[20001]]).toEqual(['Yield', 'Yield2', 'Yield20000', 'Yield21000', 'Yield20001']);
    expect(new Set(src.fields).size).toBe(20002);
  });

  it('Change Data Source on grouped numbers lays the report out from the new records', async () => {
    const fields = '<cacheFields count="2"><cacheField name="Date" numFmtId="0"><sharedItems/></cacheField><cacheField name="Yield" numFmtId="0"><sharedItems containsSemiMixedTypes="0" containsString="0" containsNumber="1" count="3"><n v="50"/><n v="60"/><n v="70"/></sharedItems>'
      + '<fieldGroup base="1"><rangePr startNum="50" endNum="70" groupInterval="20"/><groupItems count="3"><s v="&lt;50"/><s v="50-70"/><s v="&gt;70"/></groupItems></fieldGroup></cacheField></cacheFields>';
    const table = tableXml().replace(/<pivotFields[\s\S]*<\/colItems>/, '<pivotFields count="2"><pivotField dataField="1" showAll="0"/><pivotField axis="axisRow" showAll="0"><items count="4"><item x="0"/><item x="1"/><item x="2"/><item t="default"/></items></pivotField></pivotFields><rowFields count="1"><field x="1"/></rowFields>').replace('fld="3"', 'fld="0"');
    const { book } = await readXlsx(await excelFile([table], cacheXml(SOURCE, fields)));
    expect(filePivot(book.sheets[1].pivots[0])?.grouped).toBe(true);
    const { ui } = commands(book);
    HTMLDialogElement.prototype.show = function show() { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
    ui.changeSource();
    const box = [...document.querySelectorAll<HTMLInputElement>('input')].at(-1)!;
    box.value = 'Data!A1:B3';
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Update Source')!.click();
    await new Promise((r) => setTimeout(r, 20));
    const pt = book.sheets[1].pivots[0];
    expect([pt.source.replace(/^=/, ''), pt.file]).toEqual(['Data!$A$1:$B$3', undefined]);
    expect(book.sheets[1].value(3, 0)).toBe('50');
  });
});
