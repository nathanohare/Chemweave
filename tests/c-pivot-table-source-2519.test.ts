// @vitest-environment jsdom
//
// Coordinators #2519: a table and a name of one sheet that take each other's place in Excel, as the source of a PivotTable saved here.
// Every file is built here; the numbers are made up, not chemistry.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { newPivotId } from '../src/sheet/pivot';
import { writePivot } from '../src/sheet/pivot-sheet';
import { parseRange } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { Workbook } from '../src/sheet/workbook';

const none = { picture: async () => null } as never;
/** A sheet Report with a PivotTable of the table Runs on the sheet Data, after it. */
function book(source = '=Runs'): Workbook {
  const wb = new Workbook(['Report', 'Data']), [s, data] = wb.sheets;
  wb.edit('Data', () => {
    [['Run', 'Yield'], ['a', '5'], ['b', '7']].forEach((r, i) => r.forEach((v, c) => data.setInput(i, c, v)));
    data.setTables([{ ...newTable(parseRange('A1:B3')!, []), name: 'Runs', columns: [{ name: 'Run' }, { name: 'Yield' }] } as never]);
    s.setPivots([{ id: newPivotId(), name: 'P', source, at: { row: 6, col: 0 }, rows: ['Run'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true }]);
    writePivot(s, s.pivots[0]);
  });
  return wb;
}
/** The file with some of its parts' text replaced, as another program would write them. */
const changed = (files: Record<string, Uint8Array>, part: RegExp, from: string | RegExp, to: string): void => {
  const n = Object.keys(files).find((k) => part.test(k))!, was = strFromU8(files[n]), now = was.replace(from, to);
  expect(now, n).not.toBe(was);
  files[n] = strToU8(now);
};
const scoped = (files: Record<string, Uint8Array>) => changed(files, /pivotCacheDefinition\d+\.xml$/, '<worksheetSource name="Runs"/>', '<worksheetSource name="Runs" sheet="Data"/>');
const NAMED = '<definedNames><definedName name="Runs">Data!$A$1:$B$3</definedName></definedNames>';
const pivotOf = async (files: Record<string, Uint8Array>) => (await readXlsx(zipSync(files))).book.sheets[0].pivots![0];

const names = (files: Record<string, Uint8Array>) => changed(files, /xl\/workbook\.xml$/, /<definedNames>|<\/sheets>/, strFromU8(files['xl/workbook.xml']).includes('<definedNames>') ? NAMED.replace('</definedNames>', '') : `</sheets>${NAMED}`);

describe('the source of a PivotTable saved here', () => {
  it('is another once the name it had on one sheet is a table there', async () => {
    const wb = book('=Data!Runs'), data = wb.sheets[1], id = wb.sheets[0].pivots![0].id;
    wb.edit('Name', () => { data.setTables([]); wb.setNames([{ name: 'Runs', formula: '=Data!$A$1:$B$3', sheet: data }]); });
    const files = unzipSync(await writeXlsx(wb, none));
    expect((await pivotOf({ ...files })).id).toBe(id);
    // (the name is gone, and the file has a table called Runs on that sheet)
    changed(files, /xl\/workbook\.xml$/, /<definedName [^>]*name="Runs"[^>]*>[^<]*<\/definedName>/, '');
    changed(files, /pivotCacheDefinition\d+\.xml$/, '<worksheetSource name="Runs" sheet="Data"/>', '<worksheetSource name="Runs"/>');
    const other = unzipSync(await writeXlsx(book(), none));
    for (const n of ['xl/tables/table1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/_rels/sheet2.xml.rels']) files[n] = other[n];
    const got = await pivotOf(files);
    expect([got.source.replace(/^=/, ''), got.id === id]).toEqual(['Runs', false]);
  });
  it('is another once the table it was is a name on that sheet', async () => {
    const wb = book('=Data!Runs'), id = wb.sheets[0].pivots![0].id, files = unzipSync(await writeXlsx(wb, none));
    expect((await pivotOf({ ...files })).id).toBe(id);
    changed(files, /tables\/table1\.xml$/, /name="Runs" displayName="Runs"/, 'name="Batches" displayName="Batches"');
    scoped(files);
    names(files);
    const got = await pivotOf(files);
    expect([got.source, got.id === id]).toEqual(['=Data!Runs', false]);
  });
  it('is the table still once its sheet has another name there, and can be found', async () => {
    const wb = book('=Data!Runs'), id = wb.sheets[0].pivots![0].id, files = unzipSync(await writeXlsx(wb, none));
    // (the sheet it is on has another name)
    changed(files, /xl\/workbook\.xml$/, 'name="Data"', 'name="Other"');
    const got = await pivotOf(files);
    expect([got.id, got.source]).toEqual([id, '=Runs']);
  });
});
