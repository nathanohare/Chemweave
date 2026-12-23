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
const CUT = 'This workbook uses the same sheet, drawing, table or notes in a great many places. Past a limit, the repeats were left out.';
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
});
