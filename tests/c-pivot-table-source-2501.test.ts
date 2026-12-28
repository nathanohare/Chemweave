// @vitest-environment jsdom
//
// Coordinators #2501: a PivotTable's source with a sheet before its name, in a workbook saved here and changed in Excel since, is told to
// be a table by the tables the file has now. Every file is built here; the numbers are made up, not chemistry.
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

describe('a PivotTable\'s source in a workbook changed in Excel', () => {
  it('is no table\'s once the table has another name there', async () => {
    const wb = book(), files = unzipSync(await writeXlsx(wb, none));
    scoped(files);
    changed(files, /tables\/table1\.xml$/, /name="Runs" displayName="Runs"/, 'name="Batches" displayName="Batches"');
    changed(files, /xl\/workbook\.xml$/, /<definedNames>|<\/sheets>/, (strFromU8(files['xl/workbook.xml']).includes('<definedNames>') ? NAMED.replace('</definedNames>', '') : `</sheets>${NAMED}`));
    const got = await pivotOf(files);
    expect(got.source).toBe('=Data!Runs');
    expect(got.id).not.toBe(wb.sheets[0].pivots![0].id);
  });
  it('is the table\'s once its sheet has another name there', async () => {
    const wb = book('=Data!Runs'), files = unzipSync(await writeXlsx(wb, none));
    changed(files, /xl\/workbook\.xml$/, 'name="Data"', 'name="Results"');
    const got = await pivotOf(files);
    expect([got.id, got.source.replace(/^=.*!/, '=')]).toEqual([wb.sheets[0].pivots![0].id, '=Runs']);
  });
  it('is the table\'s on a later sheet', async () => {
    const wb = book(), files = unzipSync(await writeXlsx(wb, none));
    scoped(files);
    expect([(await pivotOf(files)).id, (await pivotOf(files)).source]).toEqual([wb.sheets[0].pivots![0].id, '=Runs']);
  });
});
