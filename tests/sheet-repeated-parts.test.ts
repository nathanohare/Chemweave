// @vitest-environment jsdom
//
// A workbook keeps each sheet, drawing, table and picture in a part of the file, and any number of places
// may name one part. Excel gives each sheet parts of its own (only a picture, and the records of
// PivotTables, are shared), so a file that names one sheet or drawing again and again is a damaged or
// made-up one: what reading it again makes is limited, and said. A picture shown in many places is
// held once and written once.

import { describe, expect, it } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { ObjectNotes } from '../src/io/chemdraw-object';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rels = (xs: [string, string, string][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${xs.map(([id, t, to]) => `<Relationship Id="${id}" Type="${t.includes(':') ? t : R + '/' + t}" Target="${to}"/>`).join('')}</Relationships>`;
const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing', A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
type F = Record<string, string | Uint8Array>;
function book(nSheets: number, sheet: (i: number) => string, more: F, sheetTo = (i: number) => `worksheets/sheet${i}.xml`): Uint8Array {
  const f: F = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>',
    '_rels/.rels': rels([['r1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${Array.from({ length: nSheets }, (_, i) => `<sheet name="S${i}" sheetId="${i + 1}" r:id="s${i}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(Array.from({ length: nSheets }, (_, i) => [`s${i}`, 'worksheet', sheetTo(i)])),
    ...more,
  };
  for (let i = 0; i < nSheets; i++) { const p = 'xl/' + sheetTo(i); if (!f[p]) f[p] = `<worksheet xmlns="${M}" xmlns:r="${R}">${sheet(i)}</worksheet>`; }
  return zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])));
}
const rows = (n: number) => `<sheetData>${Array.from({ length: n }, (_, r) => `<row r="${r + 1}"><c r="A${r + 1}"><v>${r}</v></c><c r="B${r + 1}"><v>1</v></c></row>`).join('')}</sheetData>`;
const anchor = (inner: string, r = 0) => `<xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${r}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${r + 5}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${inner}<xdr:clientData/></xdr:twoCellAnchor>`;
const drawing = (x: string) => `<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${A}" xmlns:r="${R}">${x}</xdr:wsDr>`;
const pic = (i: number, id = 'p') => anchor(`<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="Picture ${i}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`, i);
const shape = (i: number) => anchor(`<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="${i + 2}" name="Box ${i}"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr><xdr:txBody><a:bodyPr/><a:p><a:r><a:t>text</a:t></a:r></a:p></xdr:txBody></xdr:sp>`, i);
const png = (n: number) => { const b = new Uint8Array(n); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]); return b; };
const sheetRels = (n: number, xs: [string, string, string][]): F => Object.fromEntries(Array.from({ length: n }, (_, i) => [`xl/worksheets/_rels/sheet${i}.xml.rels`, rels(xs)]));
const picsOf = (o: { kind: string }[]) => o.filter((x) => x.kind === 'picture').length;
const deps = { box: () => ({ w: 60, h: 40 }), picture: async () => png(100) };
const CUT = 'This workbook uses the same part (a sheet, drawing, chart, table, PivotTable or list of notes, say) in a great many places. Past a limit, the repeats were left out.';
const shapes = (n: number) => drawing(Array.from({ length: n }, (_, i) => shape(i)).join(''));
const notes = (n: number) => `<comments xmlns="${M}"><authors><author>A</author></authors><commentList>${Array.from({ length: n }, (_, i) => `<comment ref="A${i + 1}" authorId="0"><text><r><t>x</t></r></text></comment>`).join('')}</commentList></comments>`;
const table = (cols: number) => `<table xmlns="${M}" id="1" name="T" displayName="T" ref="A1:ALL3"><tableColumns count="${cols}">${Array.from({ length: cols }, (_, i) => `<tableColumn id="${i + 1}" name="C${i}"/>`).join('')}</tableColumns></table>`;

describe('a workbook that uses one part in many places', () => {
  // (each part large enough that a handful of uses is past the limit)
  it('one sheet: the first is read, and the repeats past the limit are left out and said', async () => {
    const big = `<worksheet xmlns="${M}">${rows(100)}<!--${'x'.repeat(2_400_000)}--></worksheet>`;
    const got = await readXlsx(book(8, () => '', { 'xl/worksheets/one.xml': big }, () => 'worksheets/one.xml'));
    expect(got.book.sheets).toHaveLength(8);
    expect(got.book.sheets.map((s) => s.value(9, 0))).toEqual([9, 9, 9, ...Array(5).fill(null)]);
    expect(got.warnings).toContain(CUT);
  });

  it('one drawing, one table, one list of notes', async () => {
    const pad = `<!--${'x'.repeat(2_400_000)}-->`;
    const drawn = await readXlsx(book(8, () => '<sheetData/><drawing r:id="d"/>', { ...sheetRels(8, [['d', 'drawing', '../drawings/d.xml']]), 'xl/drawings/d.xml': shapes(20).replace('</xdr:wsDr>', `${pad}</xdr:wsDr>`) }));
    expect(drawn.book.sheets.map((s) => s.objects.length)).toEqual([20, 20, 20, 0, 0, 0, 0, 0]);
    expect(drawn.warnings).toContain(CUT);
    const tabled = await readXlsx(book(1, () => '<sheetData/>', { ...sheetRels(1, Array.from({ length: 8 }, (_, i) => [`t${i}`, 'table', '../tables/t.xml'])), 'xl/tables/t.xml': table(5).replace('</table>', `${pad}</table>`) }));
    expect(tabled.book.sheet.tables).toHaveLength(3);
    expect(tabled.warnings).toContain(CUT);
    const noted = await readXlsx(book(8, () => '<sheetData/>', { ...sheetRels(8, [['c', 'comments', '../comments1.xml']]), 'xl/comments1.xml': notes(30).replace('</comments>', `${pad}</comments>`) }));
    expect(noted.book.sheets.map((s) => s.notes.size)).toEqual([30, 30, 30, 0, 0, 0, 0, 0]);
    expect(noted.warnings).toContain(CUT);
  });

  it('sheets with large parts of their own are all read', async () => {
    const pad = `<!--${'x'.repeat(2_400_000)}-->`;
    const more: F = {};
    for (let i = 0; i < 8; i++) Object.assign(more, { [`xl/worksheets/_rels/sheet${i}.xml.rels`]: rels([['d', 'drawing', `../drawings/d${i}.xml`]]), [`xl/drawings/d${i}.xml`]: shapes(5).replace('</xdr:wsDr>', `${pad}</xdr:wsDr>`) });
    const got = await readXlsx(book(8, (i) => `<sheetData><row r="1"><c r="A1"><v>${i}</v></c></row></sheetData><drawing r:id="d"/>${pad}`, more));
    expect(got.book.sheets.map((s) => [s.value(0, 0), s.objects.length])).toEqual(Array.from({ length: 8 }, (_, i) => [i, 5]));
    expect(got.warnings).toEqual([]);
  });

  it('a picture shown many times, on several sheets, is all there, held once and saved once', async () => {
    const more: F = { 'xl/media/p.png': png(200_000) };
    for (let i = 0; i < 3; i++) Object.assign(more, { [`xl/worksheets/_rels/sheet${i}.xml.rels`]: rels([['d', 'drawing', `../drawings/d${i}.xml`]]), [`xl/drawings/d${i}.xml`]: drawing(Array.from({ length: 40 }, (_, k) => pic(k)).join('')), [`xl/drawings/_rels/d${i}.xml.rels`]: rels([['p', 'image', '../media/p.png']]) });
    const got = await readXlsx(book(3, () => '<sheetData/><drawing r:id="d"/>', more));
    expect(got.book.sheets.map((s) => picsOf(s.objects))).toEqual([40, 40, 40]);
    const saved = await writeXlsx(got.book, deps), files = unzipSync(saved);
    expect(Object.keys(files).filter((k) => k.startsWith('xl/media/'))).toHaveLength(1);
    const back = await readXlsx(saved);
    expect(back.book.sheets.map((s) => picsOf(s.objects))).toEqual([40, 40, 40]);
    const src = (b: typeof got) => b.book.sheets.flatMap((s) => s.objects.map((o) => o.src));
    expect(new Set([...src(got), ...src(back)]).size).toBe(1);
  });

  it('two different pictures stay two', async () => {
    const more: F = { ...sheetRels(1, [['d', 'drawing', '../drawings/d.xml']]), 'xl/drawings/d.xml': drawing(pic(0, 'p') + pic(1, 'q')), 'xl/drawings/_rels/d.xml.rels': rels([['p', 'image', '../media/p.png'], ['q', 'image', '../media/q.png']]), 'xl/media/p.png': png(100), 'xl/media/q.png': png(101) };
    const saved = await writeXlsx((await readXlsx(book(1, () => '<sheetData/><drawing r:id="d"/>', more))).book, deps);
    expect(Object.entries(unzipSync(saved)).filter(([k]) => k.startsWith('xl/media/')).map(([, b]) => b.length).sort()).toEqual([100, 101]);
  });

  it('an embedded file several objects share is saved once, and each object keeps it', async () => {
    const list = `<sheetData/><oleObjects>${Array.from({ length: 30 }, (_, i) => `<oleObject progId="Word.Document.12" shapeId="${1025 + i}" r:id="o"/>`).join('')}</oleObjects>`;
    const got = await readXlsx(book(1, () => list, { ...sheetRels(1, [['o', 'package', '../embeddings/o.docx']]), 'xl/embeddings/o.docx': png(50_000) }));
    const saved = await writeXlsx(got.book, deps);
    expect(Object.keys(unzipSync(saved)).filter((k) => k.startsWith('xl/embeddings/'))).toHaveLength(1);
    const ole = (await readXlsx(saved)).book.sheet.ole!;
    expect(ole.map((o) => o.parts[0].bytes.length)).toEqual(Array(30).fill(50_000));
  });

  // (a few letters of a sheet can hide a million rows, link 250,000 cells or name every column)
  it('what a small sheet makes is counted: columns, links and hidden rows', async () => {
    const one = (inner: string) => ({ 'xl/worksheets/one.xml': `<worksheet xmlns="${M}">${inner}</worksheet>` });
    const cols = await readXlsx(book(6, () => '', one('<cols><col min="1" max="16384" width="20" customWidth="1"/></cols><sheetData/>'), () => 'worksheets/one.xml'));
    expect(cols.book.sheets.map((s) => s.colWidths.size)).toEqual([16384, 16384, 16384, 16384, 16384, 16384]);
    const more = await readXlsx(book(9, () => '', one('<cols><col min="1" max="16384" width="20" customWidth="1"/></cols><sheetData/>'), () => 'worksheets/one.xml'));
    expect(more.book.sheets.map((s) => s.colWidths.size)).toEqual([...Array(7).fill(16384), 0, 0]);
    expect(more.warnings).toContain(CUT);
  });

  it('the columns a sheet\'s default width fills are counted, for a repeated sheet and for the workbook', async () => {
    const wide = `<sheetFormatPr defaultColWidth="20" defaultRowHeight="15"/><sheetData><row r="1"><c r="XFD1"><v>1</v></c></row></sheetData>`;
    const same = await readXlsx(book(40, () => wide, {}, () => 'worksheets/one.xml'));
    expect(same.book.sheets.filter((s) => s.colWidths.size === 16_384)).toHaveLength(7);
    expect(same.warnings).toContain(CUT);
    const own = await readXlsx(book(70, () => wide, {}));
    expect(own.book.sheets.map((s) => s.colWidths.size)).toEqual(Array(70).fill(16_384));
    expect(own.warnings).toEqual([]);
  });
  it('one chart that many frames name is read for a limited number of them; charts of their own all are', async () => {
    const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart', n = 5; // (more than are read of one: few, as each is megabytes to read)
    const chart = (pad: string) => `<c:chartSpace xmlns:c="${C}" xmlns:a="${A}" xmlns:r="${R}"><c:chart><c:plotArea><c:lineChart><c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>S0!$A$1:$A$3</c:f></c:numRef></c:val></c:ser></c:lineChart></c:plotArea></c:chart>${pad}</c:chartSpace>`;
    const frame = (i: number, id: string) => anchor(`<xdr:graphicFrame><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="G${i}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><a:graphic><a:graphicData uri="${C}"><c:chart xmlns:c="${C}" r:id="${id}"/></a:graphicData></a:graphic></xdr:graphicFrame>`, i);
    const made = (own: boolean) => readXlsx(book(1, () => `${rows(3)}<drawing r:id="d"/>`, {
      ...sheetRels(1, [['d', 'drawing', '../drawings/d.xml']]),
      'xl/drawings/d.xml': drawing(Array.from({ length: n }, (_, i) => frame(i, `c${own ? i : 0}`)).join('')),
      'xl/drawings/_rels/d.xml.rels': rels(Array.from({ length: n }, (_, i) => [`c${i}`, 'chart', `../charts/chart${i}.xml`])),
      ...Object.fromEntries(Array.from({ length: own ? n : 1 }, (_, i) => [`xl/charts/chart${i}.xml`, chart(`<!--${'x'.repeat(2_400_000)}-->`)])),
    }));
    const one = await made(false), own = await made(true);
    expect(one.book.sheets[0].charts).toHaveLength(3);
    expect(one.warnings).toContain(CUT);
    expect(own.book.sheets[0].charts).toHaveLength(n);
    expect(own.book.sheets[0].charts.every((c) => c.file)).toBe(true);
    expect(own.warnings).not.toContain(CUT);
  });
  it('charts of their own that share a large picture hold it once, and past a limit keep no more of the file\'s parts', async () => {
    const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart', n = 60, size = 9_000_000;
    const chart = `<c:chartSpace xmlns:c="${C}" xmlns:a="${A}" xmlns:r="${R}"><c:chart><c:plotArea><c:lineChart><c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>S0!$A$1:$A$3</c:f></c:numRef></c:val></c:ser></c:lineChart></c:plotArea></c:chart></c:chartSpace>`;
    const frame = (i: number) => anchor(`<xdr:graphicFrame><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="G${i}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><a:graphic><a:graphicData uri="${C}"><c:chart xmlns:c="${C}" r:id="c${i}"/></a:graphicData></a:graphic></xdr:graphicFrame>`, i);
    const each = (f: (i: number) => [string, string | Uint8Array]) => Object.fromEntries(Array.from({ length: n }, (_, i) => f(i)));
    const file = book(1, () => `${rows(3)}<drawing r:id="d"/>`, {
      ...sheetRels(1, [['d', 'drawing', '../drawings/d.xml']]),
      'xl/drawings/d.xml': drawing(Array.from({ length: n }, (_, i) => frame(i)).join('')),
      'xl/drawings/_rels/d.xml.rels': rels(Array.from({ length: n }, (_, i) => [`c${i}`, 'chart', `../charts/chart${i}.xml`])),
      'xl/media/image1.png': png(size),
      ...each((i) => [`xl/charts/chart${i}.xml`, chart]),
      ...each((i) => [`xl/charts/_rels/chart${i}.xml.rels`, rels([['p', 'image', '../media/image1.png']])]),
    });
    const btoaReal = globalThis.btoa;
    let encoded = 0;
    globalThis.btoa = (s: string) => { encoded += s.length; return btoaReal(s); };
    try {
      const got = await readXlsx(file), charts = got.book.sheets[0].charts;
      expect(charts).toHaveLength(n);
      const kept = charts.filter((c) => c.file);
      expect(kept.length).toBeGreaterThan(5);
      expect(kept.length).toBeLessThan(15);
      expect(got.warnings).toContain(CUT);
      // (made into text once for them all)
      expect(encoded).toBeLessThan(size * 1.5);
    } finally { globalThis.btoa = btoaReal; }
  });
  it('links and rows hidden by default have a limit for the workbook, said', async () => {
    const linked = await readXlsx(book(6, () => '<sheetData/><hyperlinks><hyperlink ref="A1:J25000" location="S0!A1"/></hyperlinks>', {}));
    expect(linked.book.sheets.map((s) => !!s.cell(24_999, 9)?.link)).toEqual([true, true, true, true, false, false]);
    expect(linked.warnings.join(' ')).toContain('links past the first million linked cells of the workbook');
    const hidden = await readXlsx(book(4, () => '<sheetFormatPr defaultRowHeight="15" zeroHeight="1"/><sheetData><row r="1048576"/></sheetData>', {}));
    expect(hidden.book.sheets.reduce((n, s) => n + s.hiddenRows.size, 0)).toBe(2 * 1_048_576);
    expect(hidden.warnings.join(' ')).toContain('hidden rows of some sheets (shown here)');
  }, 60_000);

  const connected = (n: number, tableTo: (i: number) => string, size: number): F => ({
    'xl/_rels/workbook.xml.rels': rels([['s0', 'worksheet', 'worksheets/sheet0.xml'], ['c', 'connections', 'connections.xml']]),
    'xl/connections.xml': `<connections xmlns="${M}"><connection id="1" name="q" type="5"/></connections>`,
    ...sheetRels(1, Array.from({ length: n }, (_, i) => [`t${i}`, 'table', `../tables/${tableTo(i)}`])),
    ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`xl/tables/_rels/${tableTo(i)}.rels`, rels([['q', 'queryTable', '../queryTables/q.xml']])])),
    ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`xl/tables/${tableTo(i)}`, `<table xmlns="${M}" id="${i + 1}" name="T${i}" displayName="T${i}" ref="A${3 * i + 1}:A${3 * i + 2}" tableType="queryTable"><tableColumns count="1"><tableColumn id="1" name="C" queryTableFieldId="1"/></tableColumns></table>`])),
    'xl/queryTables/q.xml': `<queryTable xmlns="${M}" name="q" connectionId="1"><!--${'x'.repeat(size)}--></queryTable>`,
  });
  it('one query table that many tables name is kept for a limited number of them', async () => {
    const cells = `<sheetData>${Array.from({ length: 20 }, (_, i) => `<row r="${3 * i + 1}"><c r="A${3 * i + 1}" t="inlineStr"><is><t>C</t></is></c></row>`).join('')}</sheetData>`;
    const kept = (await readXlsx(book(1, () => cells, connected(20, (i) => `t${i}.xml`, 100)))).book.sheet.tables;
    expect(kept.filter((t) => t.query)).toHaveLength(20);
    const got = await readXlsx(book(1, () => cells, connected(20, (i) => `t${i}.xml`, 1_000_000)));
    expect(got.book.sheet.tables).toHaveLength(20);
    expect(got.book.sheet.tables.filter((t) => t.query).length).toBeLessThan(8);
    expect(got.warnings).toContain(CUT);
  });

  it('one linked workbook named again and again, and one add-in part, are kept for a limited number', async () => {
    const link = `<externalLink xmlns="${M}"><!--${'x'.repeat(1_000_000)}--></externalLink>`;
    const wb = (n: number) => `<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="S" sheetId="1" r:id="s0"/></sheets><externalReferences>${'<externalReference r:id="e"/>'.repeat(n)}</externalReferences></workbook>`;
    const got = await readXlsx(book(1, () => '<sheetData/>', { 'xl/workbook.xml': wb(60), 'xl/_rels/workbook.xml.rels': rels([['s0', 'worksheet', 'worksheets/sheet0.xml'], ['e', 'externalLink', 'externalLinks/e.xml']]), 'xl/externalLinks/e.xml': link }));
    // (the others are left bare, each in its place: formulas name a linked workbook by its number)
    expect(got.book.externalLinks).toHaveLength(60);
    expect(got.book.externalLinks.filter((l) => JSON.stringify(l).length > 100_000).length).toBeLessThan(8);
    expect(got.warnings).toContain(CUT);
    const PANES = 'http://schemas.microsoft.com/office/2011/relationships/webextensiontaskpanes';
    const panes = await readXlsx(book(1, () => '<sheetData/>', { '_rels/.rels': rels([['r1', 'officeDocument', 'xl/workbook.xml'], ...Array.from({ length: 40 }, (_, i) => [`p${i}`, PANES, 'xl/panes.xml'] as [string, string, string])]), 'xl/panes.xml': '<taskpanes xmlns="urn:x"/>' }));
    expect(panes.book.kept?.trees).toHaveLength(1);
  });

  const P = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pivotBook = (n: number, pivotTo: (i: number) => string, pad: number, records?: string) => book(1, () => `<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Kind</t></is></c><c r="B1" t="inlineStr"><is><t>Yield</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>a</t></is></c><c r="B2"><v>5</v></c></row></sheetData>`, {
    ...sheetRels(1, Array.from({ length: n }, (_, i) => [`p${i}`, `${P}/pivotTable`, `../pivotTables/${pivotTo(i)}`])),
    ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`xl/pivotTables/_rels/${pivotTo(i)}.rels`, rels([['c', `${P}/pivotCacheDefinition`, '../pivotCache/c.xml']])])),
    ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`xl/pivotTables/${pivotTo(i)}`, `<pivotTableDefinition xmlns="${M}" name="P${i}" cacheId="1"><location ref="${`E${5 * i + 1}:F${5 * i + 3}`}" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/><pivotFields count="2"><pivotField axis="axisRow"><items count="1"><item x="0"/></items></pivotField><pivotField dataField="1"/></pivotFields><rowFields count="1"><field x="0"/></rowFields><dataFields count="1"><dataField name="Sum of Yield" fld="1"/></dataFields></pivotTableDefinition>`])),
    'xl/pivotCache/c.xml': `<pivotCacheDefinition xmlns="${M}" xmlns:r="${R}"><cacheSource type="worksheet"><worksheetSource ref="A1:B2" sheet="${records === undefined ? 'S0' : 'Gone'}"/></cacheSource><cacheFields count="2"><cacheField name="Kind"><sharedItems count="1"><s v="a"/></sharedItems></cacheField><cacheField name="Yield"><sharedItems/></cacheField></cacheFields><!--${'x'.repeat(pad)}--></pivotCacheDefinition>`,
    ...(records === undefined ? {} : { 'xl/pivotCache/_rels/c.xml.rels': rels([['r', `${P}/pivotCacheRecords`, 'r.xml']]), 'xl/pivotCache/r.xml': records }),
  });
  it('many PivotTables that share their records are all read, the records once', async () => {
    const got = await readXlsx(pivotBook(120, (i) => `p${i}.xml`, 5_000_000));
    expect(got.book.sheet.pivots).toHaveLength(120);
    expect(got.warnings).not.toContain(CUT);
  });

  it('records that can\'t be read are tried once, not for every PivotTable', async () => {
    const got = await readXlsx(pivotBook(150, (i) => `p${i}.xml`, 0, `<pivotCacheRecords xmlns="${M}">${'<r><x v="0"/></r>'.repeat(40_000)}`));
    expect(got.book.sheet.pivots).toHaveLength(150);
  });

  it('a photo turned as its tag says is held once, however its places say the angle', async () => {
    // (a JPEG of an Exif part alone, whose orientation is 6: turned 90 degrees)
    const exif = [0xff, 0xd8, 0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0xff, 0xd9];
    const turned = (i: number) => pic(i).replace('<xdr:spPr>', `<xdr:spPr><a:xfrm rot="${(90 + 360 * (i % 4)) * 60000}"><a:off x="0" y="0"/><a:ext cx="100" cy="100"/></a:xfrm>`);
    const got = await readXlsx(book(1, () => '<sheetData/><drawing r:id="d"/>', { ...sheetRels(1, [['d', 'drawing', '../drawings/d.xml']]), 'xl/drawings/d.xml': drawing(Array.from({ length: 12 }, (_, i) => turned(i)).join('')), 'xl/drawings/_rels/d.xml.rels': rels([['p', 'image', '../media/p.jpg']]), 'xl/media/p.jpg': new Uint8Array(exif) }));
    const pics = got.book.sheet.objects.filter((o) => o.kind === 'picture');
    expect(pics).toHaveLength(12);
    expect(new Set(pics.map((o) => o.src)).size).toBe(1);
  });

  it('one shape that many embedded objects name is kept for a limited number of them', async () => {
    const list = (same: boolean) => `<sheetData/><legacyDrawing r:id="v"/><oleObjects>${Array.from({ length: 60 }, (_, i) => `<oleObject progId="Word.Document.12" shapeId="${same ? 1025 : 1025 + i}" r:id="o"/>`).join('')}</oleObjects>`;
    const vml = `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">${Array.from({ length: 60 }, (_, i) => `<v:shape id="_x0000_s${1025 + i}" type="#t"><!--${i ? '' : 'x'.repeat(1_000_000)}--></v:shape>`).join('')}</xml>`;
    const open = async (same: boolean) => (await readXlsx(book(1, () => list(same), { ...sheetRels(1, [['o', 'package', '../embeddings/o.docx'], ['v', 'vmlDrawing', '../drawings/v.vml']]), 'xl/embeddings/o.docx': png(500), 'xl/drawings/v.vml': vml })));
    expect((await open(false)).book.sheet.ole!.filter((o) => o.vml)).toHaveLength(60);
    const got = await open(true);
    expect(got.book.sheet.ole).toHaveLength(60);
    expect(got.book.sheet.ole!.filter((o) => o.vml).length).toBeLessThan(8);
    expect(got.warnings).toContain(CUT);
  });
  it('a copy of an object\'s notes adds up apart from them', () => {
    const one = new ObjectNotes();
    one.add({ skipped: { plate: 1 } });
    const said = one.texts(), sum = one.copy();
    for (let i = 0; i < 3; i++) sum.join(one);
    expect(one.texts()).toEqual(said);
    expect(sum.texts()).not.toEqual(said);
  });
});
