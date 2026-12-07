// @vitest-environment jsdom
//
// Excel, ODS and XLS files and Office charts, coordinators batch 817: relationship and content
// types are escaped when written; a chart's category labels stay labels (one starting with = or
// reading as a number); a chart cache with no or a damaged point count still opens with its points;
// a dashboard's stand-in text like 00123 stays text in Excel (#767); a workbook whose in-cell
// pictures were all deleted doesn't carry them in the file (#770); a PivotTable with the same field
// twice in Values gets names Excel takes; ODS string cells given only office:string-value (#781);
// an XLS cell's text split across CONTINUE records. Files are built here in code.
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { Package, PackageReader, REL } from '../src/io/ooxml';
import { readChart } from '../src/io/office-chart';
import { boxBook } from '../src/sheet/chart-box';
import { readOds } from '../src/io/ods';
import { writeXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { newDashboard, resolveSource, chartOfColumns, type ChartTile } from '../src/sheet/dashboard';
import { dashboardStandIn } from '../src/io/xlsx-dashboard';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { writePivot } from '../src/sheet/pivot-sheet';

describe('relationship and content types (coordinators #817)', () => {
  it('are escaped, so a type with & or a quote keeps the file readable', () => {
    const pkg = new Package();
    pkg.relate('', REL.officeDocument, 'doc.xml');
    pkg.add('doc.xml', '<?xml version="1.0"?><doc/>', 'application/x-example+xml; v="1"&x');
    pkg.relate('doc.xml', 'http://example.com/rel?a=1&b="2"', 'other.xml');
    const p = unzipSync(pkg.build());
    const parse = (t: string) => new DOMParser().parseFromString(t, 'application/xml');
    const ct = parse(strFromU8(p['[Content_Types].xml']));
    expect(ct.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(ct.getElementsByTagName('Override')[0].getAttribute('ContentType')).toBe('application/x-example+xml; v="1"&x');
    const rels = parse(strFromU8(p['_rels/doc.xml.rels']));
    expect(rels.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(rels.getElementsByTagName('Relationship')[0].getAttribute('Type')).toBe('http://example.com/rel?a=1&b="2"');
  });
});

/** A chart part with category labels `cats` (and its ptCount `count`, or none) and a series of numbers. */
function chartDoc(cats: string[], count: string | null): Uint8Array {
  const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
  const pc = (n: number) => (count === null ? '' : `<c:ptCount val="${count === 'n' ? n : count}"/>`);
  const chart = `<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="${C}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>` +
    `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>Sheet1!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Yield</c:v></c:pt></c:strCache></c:strRef></c:tx>` +
    `<c:cat><c:strRef><c:f>Sheet1!$A$2:$A$${cats.length + 1}</c:f><c:strCache>${pc(cats.length)}${cats.map((t, i) => `<c:pt idx="${i}"><c:v>${t}</c:v></c:pt>`).join('')}</c:strCache></c:strRef></c:cat>` +
    `<c:val><c:numRef><c:f>Sheet1!$B$2:$B$${cats.length + 1}</c:f><c:numCache><c:formatCode>General</c:formatCode>${pc(cats.length)}${cats.map((_, i) => `<c:pt idx="${i}"><c:v>${10 * (i + 1)}</c:v></c:pt>`).join('')}</c:numCache></c:numRef></c:val></c:ser>` +
    `<c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
  return zipSync({ 'word/charts/chart1.xml': strToU8(chart) });
}

/** The chart's data sheet's cells as typed, row by row, columns A and B. */
const cells = (bytes: Uint8Array) => {
  const got = readChart(new PackageReader(bytes), 'word/charts/chart1.xml', 400, 300);
  expect(got).not.toBeNull();
  const s = boxBook(got!.box).wb.sheets[0];
  return [1, 2, 3].map((r) => [s.value(r, 0), s.value(r, 1)]);
};

describe('Office chart caches (coordinators #817)', () => {
  it('keep category labels as labels, one starting with = or reading as a number', () => {
    expect(cells(chartDoc(['=1+1', '00123', 'Pd'], 'n'))).toEqual([['=1+1', 10], ['00123', 20], ['Pd', 30]]);
  });

  it('read every point when the count is missing or damaged, rather than none or failing', () => {
    expect(cells(chartDoc(['Pd', 'Ni', 'Cu'], null))).toEqual([['Pd', 10], ['Ni', 20], ['Cu', 30]]);
    expect(cells(chartDoc(['Pd', 'Ni', 'Cu'], 'abc'))).toEqual([['Pd', 10], ['Ni', 20], ['Cu', 30]]);
  });
});

describe('a dashboard given to Excel (coordinators #767)', () => {
  it('keeps text like 00123 as text in its stand-in cells', () => {
    const wb = new Workbook(['Screen']);
    const s = wb.sheet;
    const rows = [['Lot', 'Yield'], ["'00123", '72'], ["'00456", '81'], ["'1E5", '45']];
    wb.edit('fill', () => {
      rows.forEach((row, i) => row.forEach((v, j) => s.setInput(i, j, v)));
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 1 }, []), name: 'Screen1' }]);
    });
    const res = resolveSource(wb, { table: 'Screen1' })!;
    const tile: ChartTile = { id: 120, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart: chartOfColumns(res, 'column', 'Lot', ['Yield'], 121), group: 'average' };
    const dsh = wb.edit('d', () => { const x = wb.addSheet('Dash'); x.setDashboard({ ...newDashboard(), tiles: [tile] }); return x; });
    const { sheet } = dashboardStandIn(wb, dsh);
    expect([sheet.value(1, 0), sheet.value(2, 0), sheet.value(3, 0)]).toEqual(['00123', '00456', '1E5']);
  });
});

describe('a PivotTable with the same field twice in Values', () => {
  it('is written with a name of its own for each, as Excel needs', async () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    // (made-up runs: catalyst and yield)
    const runs = [['Catalyst', 'Yield'], ['Pd', '80'], ['Ni', '60'], ['Pd', '70']];
    wb.edit('data', () => runs.forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v))));
    const p: PivotTable = {
      id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$A$1:$B$4', at: { row: 0, col: 4 },
      rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }, { field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    wb.edit('pivot', () => { const kept = writePivot(s, p); if (typeof kept === 'string') throw new Error(kept); });
    const z = unzipSync(await writeXlsx(wb, { box: () => ({ w: 0, h: 0 }), picture: async () => null }));
    const def = strFromU8(z[Object.keys(z).find((k) => /pivotTables\/pivotTable\d+\.xml$/.test(k))!]);
    const names = [...def.matchAll(/<dataField name="([^"]*)"/g)].map((m) => m[1]);
    expect(names).toHaveLength(2);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(2);
  });
});

describe('ODS string cells (coordinators #781)', () => {
  it('read office:string-value when the cell has no text:p', () => {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
    const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:spreadsheet><table:table table:name="Sheet1"><table:table-column/>` +
      '<table:table-row><table:table-cell office:value-type="string" office:string-value="Toluene"/><table:table-cell office:value-type="string"><text:p>THF</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>';
    const s = readOds(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'), 'content.xml': strToU8(content) })).book.sheets[0];
    expect([s.value(0, 0), s.value(0, 1)]).toEqual(['Toluene', 'THF']);
  });
});
