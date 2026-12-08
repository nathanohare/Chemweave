// @vitest-environment jsdom
//
// Office follow-ups (batch 948, spreadsheets): deleted pictures placed in cells leave the file,
// a chart series name written out in a file stays text, and parts kept from a file are numbered
// without regard to the case of their names (OPC part names compare as ASCII lowercase,
// ECMA-376 part 2, 6.3.5).

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeXlsx, readXlsx, XlsxPictures } from '../src/io/xlsx';
import { Package, REL } from '../src/io/ooxml';
import { pruneRichValues, type RichValues } from '../src/io/xlsx-rich';
import { adjustChart, renameInChart } from '../src/sheet/chart';
import { rechart } from '../src/ui/chart-editor';
import { Workbook } from '../src/sheet/workbook';
import { writeTree, type KeptTree } from '../src/io/kept-parts';
import { chartXml, readChartXml } from '../src/io/xlsx-chart';
import { nameIsRef, type Chart } from '../src/sheet/chart';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const RD = 'http://schemas.microsoft.com/office/spreadsheetml/2017/richdata';
const RD_REL = 'http://schemas.microsoft.com/office/2017/06/relationships';
const TYPE = 'minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1"';
const rvb = (i: number) => `<bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="${i}"/></ext></extLst></bk>`;

/** A workbook with two pictures placed in cells (D1 and E1), made the way Excel 365 writes them. */
function pictureBook(): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  const sheet = pkg.relate('xl/workbook.xml', `${R}/worksheet`, 'worksheets/sheet1.xml');
  pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><v>1</v></c>` +
    '<c r="D1" vm="1" t="e"><v>#VALUE!</v></c><c r="E1" vm="2" t="e"><v>#VALUE!</v></c></row></sheetData></worksheet>');
  pkg.relate('xl/workbook.xml', `${R}/sheetMetadata`, 'metadata.xml');
  pkg.add('xl/metadata.xml', `<metadata xmlns="${MAIN}" xmlns:xlrd="${RD}"><metadataTypes count="1"><metadataType name="XLRICHVALUE" ${TYPE}/></metadataTypes>` +
    `<futureMetadata name="XLRICHVALUE" count="2">${rvb(0)}${rvb(1)}</futureMetadata>` +
    '<valueMetadata count="2"><bk><rc t="1" v="0"/></bk><bk><rc t="1" v="1"/></bk></valueMetadata></metadata>',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml');
  pkg.relate('xl/workbook.xml', `${RD_REL}/rdRichValueStructure`, 'richData/rdrichvaluestructure.xml');
  pkg.add('xl/richData/rdrichvaluestructure.xml', `<rvStructures xmlns="${RD}" count="1"><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>`, 'application/vnd.ms-excel.rdrichvaluestructure+xml');
  pkg.relate('xl/workbook.xml', `${RD_REL}/rdRichValue`, 'richData/rdrichvalue.xml');
  pkg.add('xl/richData/rdrichvalue.xml', `<rvData xmlns="${RD}" count="2"><rv s="0"><v>0</v><v>5</v></rv><rv s="0"><v>1</v><v>5</v></rv></rvData>`, 'application/vnd.ms-excel.rdrichvalue+xml');
  pkg.relate('xl/workbook.xml', 'http://schemas.microsoft.com/office/2022/10/relationships/richValueRel', 'richData/richValueRel.xml');
  pkg.add('xl/richData/richValueRel.xml', `<richValueRels xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel" xmlns:r="${R}"><rel r:id="rId1"/><rel r:id="rId2"/></richValueRels>`, 'application/vnd.ms-excel.richvaluerel+xml');
  pkg.relate('xl/richData/richValueRel.xml', `${R}/image`, '../media/image1.png', false, 'rId1');
  pkg.relate('xl/richData/richValueRel.xml', `${R}/image`, '../media/image2.png', false, 'rId2');
  pkg.add('xl/media/image1.png', new Uint8Array([1, 1, 1, 1]), 'image/png');
  pkg.add('xl/media/image2.png', new Uint8Array([2, 2, 2, 2]), 'image/png');
  pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets><sheet name="Data" sheetId="1" r:id="${sheet}"/></sheets></workbook>`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  return pkg.build();
}

describe('pictures placed in cells that are deleted', () => {
  it('leave the file, and the pictures still used are renumbered', async () => {
    const { book } = await readXlsx(pictureBook());
    book.edit('clear', () => { book.sheets[0].setInput(0, 3, ''); });
    const z = unzipSync(await writeXlsx(book, pictures));
    const sheet = strFromU8(z['xl/worksheets/sheet1.xml']);
    expect(sheet).not.toContain('r="D1" vm=');
    expect(/<c r="E1"[^>]*vm="1"/.test(sheet)).toBe(true);
    expect(strFromU8(z['xl/metadata.xml'])).toContain('<valueMetadata count="1"><bk><rc t="1" v="0"/></bk></valueMetadata>');
    const values = strFromU8(z['xl/richData/rdrichvalue.xml']);
    expect(values).toContain('count="1"');
    expect(values.match(/<rv /g)).toHaveLength(1);
    expect(values).toMatch(/<v>0<\/v>/);
    expect(strFromU8(z['xl/richData/richValueRel.xml']).match(/<rel /g)).toHaveLength(1);
    const media = Object.keys(z).filter((k) => k.startsWith('xl/media/'));
    expect(media).toHaveLength(1);
    expect([...z[media[0]]]).toEqual([2, 2, 2, 2]);
    expect(strFromU8(z['xl/richData/_rels/richValueRel.xml.rels'])).toContain(media[0].replace('xl/', '../'));
  });

  it('are all kept while every cell still holds one', async () => {
    const { book } = await readXlsx(pictureBook());
    const z = unzipSync(await writeXlsx(book, pictures));
    expect(Object.keys(z).filter((k) => k.startsWith('xl/media/'))).toHaveLength(2);
    expect(strFromU8(z['xl/metadata.xml'])).toContain('<valueMetadata count="2">');
  });
});

describe('a chart series name', () => {
  const part = (tx: string) => `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/>` +
    `<c:ser><c:idx val="0"/><c:order val="0"/>${tx}<c:val><c:numRef><c:f>Data!$B$2:$B$3</c:f></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`;
  const read = (tx: string) => readChartXml(new DOMParser().parseFromString(part(tx), 'application/xml'), { sheet: 0, r: 0, c: 0 } as unknown as Chart['at'], 300, 200, 1)!.chart;

  it('written out in the file stays text when it starts with =', () => {
    const s = read('<c:tx><c:v>=x is the rate</c:v></c:tx>').series[0];
    expect(s.name).toBe('=x is the rate');
    expect(nameIsRef(s)).toBe(false);
  });

  it('still reads as a cell when the file gives a reference', () => {
    const s = read('<c:tx><c:strRef><c:f>Data!$B$1</c:f></c:strRef></c:tx>').series[0];
    expect(s.name).toBe('=Data!$B$1');
    expect(nameIsRef(s)).toBe(true);
  });

  it('typed with a leading = is written as text and reads back as text', () => {
    const chart: Chart = { ...read('<c:tx><c:v>plain</c:v></c:tx>'), series: [{ y: '=Data!$B$2:$B$3', name: '=rate', nameText: true }] };
    const out = chartXml(chart, [{ name: '=rate', xs: [], cats: [], ys: [1, 2], color: '#4472c4', index: 0 }]);
    expect(out).toContain('<c:tx><c:v>=rate</c:v></c:tx>');
    expect(out).not.toContain('<c:strRef><c:f>rate');
    const back = readChartXml(new DOMParser().parseFromString(out, 'application/xml'), chart.at, 300, 200, 1)!.chart.series[0];
    expect(back.name).toBe('=rate');
    expect(nameIsRef(back)).toBe(false);
  });
});

describe('a text series name', () => {
  const chart: Chart = { kind: 'bar', series: [{ y: '=Data!$B$2:$B$3', name: '=B2', nameText: true }, { y: '=Data!$C$2:$C$3', name: '=Data!$C$1' }] } as unknown as Chart;

  it('is not changed by a row insert or a sheet rename, a cell reference name is', () => {
    const renamed = renameInChart(chart, 'Data', 'Runs');
    expect(renamed.series[0].name).toBe('=B2');
    expect(renamed.series[1].name).toBe('=Runs!$C$1');
    const moved = adjustChart(chart, 'Data', { sheet: 'Data', axis: 'row', at: 0, count: 2 });
    expect(moved.series[0].name).toBe('=B2');
  });
});

describe('rechart', () => {
  // (a name typed in stays as it was, with its text mark, when the chart takes in more cells: batch #809, Chart Pane
  // series names; a name that is a cell reference comes afresh from the cells, with no stale mark)
  it('keeps a typed text name with its text mark', () => {
    const book = new Workbook(['Data']);
    const sh = book.sheets[0];
    sh.setInput(0, 0, 'X'); sh.setInput(0, 1, 'Rate'); sh.setInput(1, 0, '1'); sh.setInput(1, 1, '2');
    const c = { kind: 'line', series: [{ y: '=Data!$B$2:$B$2', name: '=literal', nameText: true }] } as unknown as Chart;
    const out = rechart(c, sh, { r1: 0, c1: 0, r2: 1, c2: 1 });
    // (the typed name stays with its data, column B: the second series now, as column A charts as a series of its own)
    expect(out.series[1]).toMatchObject({ y: '=Data!$B$2', name: '=literal', nameText: true });
    expect(nameIsRef(out.series[1])).toBe(false);
    expect(out.series[0]).toMatchObject({ y: '=Data!$A$2', name: '=Data!$A$1' });
  });
  it('takes a cell-reference name afresh, with no text mark', () => {
    const book = new Workbook(['Data']);
    const sh = book.sheets[0];
    sh.setInput(0, 0, 'X'); sh.setInput(0, 1, 'Rate'); sh.setInput(1, 0, '1'); sh.setInput(1, 1, '2');
    const c = { kind: 'line', series: [{ y: '=Data!$B$2:$B$2', name: '=Data!$Z$9' }] } as unknown as Chart;
    const out = rechart(c, sh, { r1: 0, c1: 0, r2: 1, c2: 1 });
    expect(out.series[0].nameText).toBeUndefined();
    expect(out.series[0].name).not.toBe('=Data!$Z$9');
    expect(nameIsRef(out.series[0])).toBe(true);
  });
});

describe('pruneRichValues that cannot follow the rich values', () => {
  const future = (n: number) => `<futureMetadata name="XLRICHVALUE" count="${n}" xmlns:xlrd="${RD}">${Array.from({ length: n }, (_, i) => rvb(i)).join('')}</futureMetadata>`;
  const rich = (over: { future?: string | undefined; rv?: string } = {}): RichValues => ({
    trees: [
      { from: 'main', type: `${RD_REL}/rdRichValue`, path: 'xl/richData/rdrichvalue.xml', rels: [], parts: [{ path: 'xl/richData/rdrichvalue.xml', xml: over.rv ?? `<rvData xmlns="${RD}" count="2"><rv s="0"><v>5</v></rv><rv s="0"><v>6</v></rv></rvData>` }] },
      { from: 'main', type: `${RD_REL}/rdRichValueStructure`, path: 'xl/richData/rdrichvaluestructure.xml', rels: [], parts: [{ path: 'xl/richData/rdrichvaluestructure.xml', xml: `<rvStructures xmlns="${RD}" count="1"><s t="x"><k n="CalcOrigin" t="i"/></s></rvStructures>` }] },
    ],
    metadata: { types: [{ name: 'XLRICHVALUE', type: '<metadataType name="XLRICHVALUE"/>', ...('future' in over ? (over.future ? { future: over.future } : {}) : { future: future(2) }) }], blocks: [[['XLRICHVALUE', 0]], [['XLRICHVALUE', 1]]] },
  });

  it('prunes a followable one (control)', () => {
    const out = pruneRichValues(rich(), new Set([2]))!;
    expect(out.map.get(2)).toBe(1);
    expect(out.rich.metadata.types).toHaveLength(1);
  });
  it('keeps everything when a kind has no futureMetadata', () => {
    expect(pruneRichValues(rich({ future: undefined }), new Set([2]))).toBeNull();
  });
  it('keeps everything when an rvb has no i', () => {
    expect(pruneRichValues(rich({ future: future(2).replace('rvb i="1"', 'rvb') }), new Set([2]))).toBeNull();
  });
  it('keeps everything when an rv has no s', () => {
    expect(pruneRichValues(rich({ rv: `<rvData xmlns="${RD}" count="2"><rv s="0"><v>5</v></rv><rv><v>6</v></rv></rvData>` }), new Set([2]))).toBeNull();
  });
});

describe('kept parts named in another case', () => {
  it('keep a relationship that spells a part in another case', () => {
    const pkg = new Package();
    const t: KeptTree = { from: 'main', type: 'http://example.test/rel', path: 'a/x.xml', parts: [{ path: 'a/x.xml', xml: '<x/>' }, { path: 'a/Y.xml', xml: '<y/>' }],
      rels: [{ from: 'a/x.xml', type: 'http://example.test/y', target: 'a/y.xml', id: 'rId7' }] };
    writeTree(pkg, t, 'a/main.xml');
    const z = unzipSync(pkg.build());
    expect(strFromU8(z['a/_rels/x.xml.rels'])).toContain('Id="rId7"');
  });


  const tree = (path: string, parts: string[]): KeptTree => ({
    from: 'main', type: 'http://example.test/rel', path,
    parts: parts.map((p) => ({ path: p, xml: `<x n="${p}"/>` })), rels: [],
  });

  it('are not given one name twice when two parts differ in case only', () => {
    const pkg = new Package();
    writeTree(pkg, tree('a/x.xml', ['a/x.xml', 'a/Y.xml', 'a/y.xml']), 'a/main.xml');
    const names = Object.keys(unzipSync(pkg.build())).map((n) => n.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => n.startsWith('a/y'))).toHaveLength(2);
  });
});
