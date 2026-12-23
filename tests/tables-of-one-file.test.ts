// @vitest-environment jsdom
//
// The tables of a Word, RTF or OpenDocument file open with at most a million cells each and two
// million together, and say so when rows were left out. A large document's own tables stay whole.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import type { TableData } from '../src/model';
import { readRtf } from '../src/io/rtf';
import { readOdt } from '../src/io/odt';
import { emptyTable } from '../src/table';
import * as rt from '../src/richtext';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const docx = (body: string) => zipSync({
  '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': strToU8(`<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/document.xml': strToU8(`<w:document ${W}><w:body>${body}<w:p><w:r><w:t>After</w:t></w:r></w:p></w:body></w:document>`),
});
const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"';
const odt = (body: string) => zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.text'),
  'content.xml': strToU8(`<office:document-content ${NS}><office:body><office:text>${body}<text:p>After</text:p></office:text></office:body></office:document-content>`),
});
const rtf = (body: string) => strToU8(`{\\rtf1\\ansi ${body}\\pard After\\par}`);

const tables = (d: DocText): TableData[] => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? [o.table] : []));
const cells = (ts: TableData[]) => ts.reduce((n, t) => n + t.rows.reduce((k, r) => k + r.length, 0), 0);
const lastCell = (t: TableData) => rt.plainText(t.rows[t.rows.length - 1][t.cols.length - 1].runs);
const LONG = 'Tables with more than a million cells were cut to their first rows.';
const MANY = 'The tables in this file have more than two million cells in all. The ones past that were cut to their first rows.';

const edges = (n: number) => Array.from({ length: n }, (_, i) => `\\cellx${(i + 1) * 200}`).join('');
const grid = (n: number) => `<w:tblGrid>${'<w:gridCol w:w="200"/>'.repeat(n)}</w:tblGrid>`;
const odtRows = (n: number) => `<table:table><table:table-column table:number-columns-repeated="63"/><table:table-row table:number-rows-repeated="${n}"><table:table-cell><text:p>x</text:p></table:table-cell></table:table-row></table:table>`;

/** The one table of `d`, cut to the rows of 63 columns a million cells hold, with the text after it. */
function expectCut(d: { doc: DocText; warnings: string[] }): void {
  const [t] = tables(d.doc);
  expect(t.cols.length).toBe(63);
  expect(t.rows.length).toBe(Math.floor(1_000_000 / 63));
  expect(d.warnings).toEqual([LONG]);
  expect(rt.plainText(d.doc.runs)).toContain('After');
}

/** Tables that come to more than two million cells: the first whole, the last its first cell, and the text after them. */
function expectTotal(d: { doc: DocText; warnings: string[] }, count: number): void {
  const ts = tables(d.doc);
  expect(ts.length).toBe(count);
  expect(ts[0].rows.length).toBe(15_000);
  expect(cells(ts)).toBeLessThanOrEqual(2_000_000 + count);
  expect(rt.plainText(ts[count - 1].rows[0][0].runs)).toBe('x');
  expect([ts[count - 1].rows.length, ts[count - 1].cols.length]).toEqual([1, 1]);
  expect(d.warnings).toEqual([MANY]);
  expect(rt.plainText(d.doc.runs)).toContain('After');
}

describe('the tables of one file', { timeout: 30_000 }, () => {
  it('RTF: rows that say only where they end fill a million cells at most', () => {
    expectCut(readRtf(rtf(`\\trowd${edges(63)}\\intbl x\\cell\\row${'\\row'.repeat(17_000)}`)));
  });

  it('RTF: many tables hold two million cells together at most', () => {
    const one = `\\trowd${edges(63)}\\intbl x\\cell\\row${'\\row'.repeat(14_999)}\\pard Between\\par `;
    expectTotal(readRtf(rtf(one.repeat(4))), 4);
  });

  it('Word: rows with no cells under a wide grid fill a million cells at most', async () => {
    expectCut(await readDocx(docx(`<w:tbl>${grid(63)}<w:tr><w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr>${'<w:tr/>'.repeat(17_000)}</w:tbl>`)));
  });

  it('Word: rows that only skip columns fill a million cells at most', async () => {
    expectCut(await readDocx(docx(`<w:tbl>${'<w:tr><w:trPr><w:gridBefore w:val="63"/></w:trPr></w:tr>'.repeat(17_000)}</w:tbl>`)));
  });

  it('Word: many tables hold two million cells together at most', async () => {
    const one = `<w:tbl>${grid(63)}<w:tr><w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr>${'<w:tr/>'.repeat(14_999)}</w:tbl><w:p/>`;
    expectTotal(await readDocx(docx(one.repeat(4))), 4);
  });

  it('Word: a drawn table saved here, with rows added to it, holds a million cells at most', async () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
    const d = newDocument();
    const shape = { id: 1, kind: 'table', x1: 0, y1: 0, x2: 900, y2: 40, table: emptyTable(2, 63, 10) };
    const doc: DocText = {
      ...d, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [shape] } as never } },
    };
    const files = unzipSync(await writeDocx(doc, deps));
    const xml = strFromU8(files['word/document.xml']);
    expect(xml).toContain('</w:tbl>');
    files['word/document.xml'] = strToU8(xml.replace('</w:tbl>', `${'<w:tr/>'.repeat(17_000)}</w:tbl>`));
    const got = await readDocx(zipSync(files));
    const o = Object.values(got.doc.objects).find((x) => x.kind === 'drawing');
    const t = (o?.kind === 'drawing' ? o.contents.shapes[0].table : undefined)!;
    expect(t.cols.length).toBe(63);
    expect(t.rows.length).toBe(Math.floor(1_000_000 / 63));
    expect(got.warnings).toContain(LONG);
  });

  it('OpenDocument: many tables hold two million cells together at most', () => {
    expectTotal(readOdt(odt(odtRows(15_000).repeat(4))), 4);
  });

  it('a long table and hundreds of short ones stay whole in every format', async () => {
    const ROWS = 6_000, COLS = 8, MORE = 300;
    const cols = Array.from({ length: COLS }, (_, c) => c);
    const rows = (n: number, row: (r: number) => string) => Array.from({ length: n }, (_, r) => row(r)).join('');
    const rtfTable = (n: number) => `${rows(n, (r) => `\\trowd${edges(COLS)}\\intbl ${cols.map((c) => `r${r}c${c}\\cell `).join('')}\\row `)}\\pard Text\\par `;
    const wordTable = (n: number) => `<w:tbl>${grid(COLS)}${rows(n, (r) => `<w:tr>${cols.map((c) => `<w:tc><w:p><w:r><w:t>r${r}c${c}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`)}</w:tbl><w:p/>`;
    const odtTable = (n: number) => `<table:table><table:table-column table:number-columns-repeated="${COLS}"/>${rows(n, (r) => `<table:table-row>${cols.map((c) => `<table:table-cell><text:p>r${r}c${c}</text:p></table:table-cell>`).join('')}</table:table-row>`)}</table:table><text:p/>`;
    for (const got of [
      readRtf(rtf(rtfTable(ROWS) + rtfTable(5).repeat(MORE))),
      await readDocx(docx(wordTable(ROWS) + wordTable(5).repeat(MORE))),
      readOdt(odt(odtTable(ROWS) + odtTable(5).repeat(MORE))),
    ]) {
      const ts = tables(got.doc);
      expect(ts.length).toBe(MORE + 1);
      expect([ts[0].rows.length, ts[0].cols.length]).toEqual([ROWS, COLS]);
      expect(lastCell(ts[0])).toBe(`r${ROWS - 1}c${COLS - 1}`);
      expect(ts.slice(1).every((t) => t.rows.length === 5 && t.cols.length === COLS && lastCell(t) === `r4c${COLS - 1}`)).toBe(true);
      expect(got.warnings).toEqual([]);
    }
  });

  it('two tables of nearly a million cells each stay whole', () => {
    const one = `\\trowd${edges(63)}\\intbl x\\cell\\row${'\\row'.repeat(15_800)}\\pard Between\\par `;
    const got = readRtf(rtf(one.repeat(2)));
    expect(tables(got.doc).map((t) => t.rows.length)).toEqual([15_801, 15_801]);
    expect(got.warnings).toEqual([]);
  });
});
