// @vitest-environment jsdom
//
// Outside review, final fixes: a file that says it was saved here (its own part or generator
// mark) can open tables wider than Word's 63 columns, but a crafted one still can't make a table
// of millions of cells: at most 1024 columns and a million cells a table, said so in a note.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import type { TableData } from '../src/model';
import { readRtf } from '../src/io/rtf';
import { readOdt, zipFiles } from '../src/io/odt';
import { emptyTable } from '../src/table';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const tableOf = (d: DocText): TableData => Object.values(d.objects).find((o) => o.kind === 'table')!.table as TableData;
/** The table of a drawn table (a drawing that is one table). */
const drawnTableOf = (d: DocText): TableData => {
  const o = Object.values(d.objects).find((x) => x.kind === 'drawing');
  return (o?.kind === 'drawing' ? o.contents.shapes[0]?.table : undefined) as TableData;
};
const cells = (t: TableData) => t.rows.reduce((n, r) => n + r.length, 0);

/** A document saved here with one small table in it (a table in the text, or a drawn table). */
async function ownDocx(drawn = false): Promise<Record<string, Uint8Array>> {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  const table = emptyTable(2, 3, 10);
  const obj: DocText['objects'][number] = drawn
    ? { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 200, y2: 40, table }] } as never }
    : { kind: 'table', table };
  const doc: DocText = { ...d, runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: obj } };
  return unzipSync(await writeDocx(doc, deps));
}

/** The program's own part, changed by `edit` (the JSON model it holds). */
function editModel(files: Record<string, Uint8Array>, edit: (m: Record<string, any>) => void): void {
  const x = new DOMParser().parseFromString(strFromU8(files['customXml/item1.xml']), 'application/xml');
  const root = x.documentElement;
  const m = JSON.parse(root.textContent ?? '');
  edit(m);
  root.textContent = JSON.stringify(m);
  files['customXml/item1.xml'] = strToU8(new XMLSerializer().serializeToString(x));
}

// Each test builds a table of about a million cells; the tests check their own 10 s bound, so
// vitest's 5 s default must not cut them off on a slow CI runner.
describe('a crafted file marked as saved here still has a ceiling on table size', { timeout: 30_000 }, () => {
  it('Word: a table of ours whose saved columns are not a list, or say millions', async () => {
    for (const cols of [{ length: 200000 }, Array.from({ length: 5000 }, () => 72)]) {
      const files = await ownDocx(true);
      editModel(files, (m) => {
        expect(Object.keys(m.tables)).toHaveLength(1);
        for (const t of Object.values(m.tables as Record<string, { table: { cols: unknown } }>)) t.table.cols = cols;
      });
      const xml = strFromU8(files['word/document.xml']);
      files['word/document.xml'] = strToU8(xml.replace('<w:tcPr>', '<w:tcPr><w:gridSpan w:val="200000"/>'));
      expect(strFromU8(files['word/document.xml'])).toContain('w:gridSpan w:val="200000"');
      const t0 = Date.now();
      const { doc, warnings } = await readDocx(zipSync(files));
      expect(Date.now() - t0).toBeLessThan(5000);
      const t = drawnTableOf(doc);
      // (no wider than the grid the file sets out, here 3 columns, and never past 1024)
      expect(t.cols.length).toBeLessThanOrEqual(1024);
      expect(t.cols.length).toBe(63);
      expect(t.rows.every((r) => r.length === t.cols.length)).toBe(true);
      expect(warnings.join(' ')).toMatch(/columns/);
    }
  });

  it('Word: a table from Word in a file with our part, with thousands of columns and rows', async () => {
    const files = await ownDocx();
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const row = '<w:tr><w:tc><w:tcPr><w:gridSpan w:val="5000"/></w:tcPr><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr>';
    const wide = `<w:tr>${'<w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc>'.repeat(1100)}</w:tr>`;
    const tbl = `<w:tbl><w:tblPr/><w:tblGrid>${'<w:gridCol w:w="100"/>'.repeat(5000)}</w:tblGrid>${wide}${row.repeat(1500)}</w:tbl>`;
    files['word/document.xml'] = strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${tbl}<w:p/><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`);
    const t0 = Date.now();
    const { doc, warnings } = await readDocx(zipSync(files));
    expect(Date.now() - t0).toBeLessThan(10000);
    const t = tableOf(doc);
    expect(t.cols.length).toBe(1024);
    expect(cells(t)).toBeLessThanOrEqual(1_000_000);
    expect(t.rows.length).toBe(Math.floor(1_000_000 / 1024));
    expect(warnings.join(' ')).toMatch(/1024 columns/);
    expect(warnings.join(' ')).toMatch(/million cells/);
  });

  it('RTF marked as saved here', () => {
    const row = `\\trowd${Array.from({ length: 5000 }, (_, i) => `\\cellx${(i + 1) * 20}`).join('')}\\intbl x\\cell\\row`;
    const src = `{\\rtf1\\ansi{\\*\\generator Chemweave;}\n${row}${'\\trowd\\intbl y\\cell\\row'.repeat(1500)}\\pard}`;
    const t0 = Date.now();
    const { doc, warnings } = readRtf(strToU8(src));
    expect(Date.now() - t0).toBeLessThan(10000);
    const t = tableOf(doc);
    expect(t.cols.length).toBe(1024);
    expect(cells(t)).toBeLessThanOrEqual(1_000_000);
    expect(warnings.join(' ')).toMatch(/1024 columns/);
    expect(warnings.join(' ')).toMatch(/million cells/);
  });

  it('OpenDocument marked as saved here', () => {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"';
    const table = '<table:table-column/>'.repeat(5000)
      + '<table:table-row><table:table-cell office:value-type="string"><text:p>a</text:p></table:table-cell><table:table-cell table:number-columns-repeated="5000"/></table:table-row>'
      + '<table:table-row table:number-rows-repeated="4000"><table:table-cell office:value-type="string"><text:p>b</text:p></table:table-cell></table:table-row>';
    const bytes = zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
      ['meta.xml', strToU8('<?xml version="1.0" encoding="UTF-8"?><office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"><office:meta><meta:generator>Chemweave</meta:generator></office:meta></office:document-meta>'), true],
      ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:text><table:table table:name="T1">${table}</table:table></office:text></office:body></office:document-content>`), true]]);
    const t0 = Date.now();
    const { doc, warnings } = readOdt(bytes);
    expect(Date.now() - t0).toBeLessThan(10000);
    const t = tableOf(doc);
    expect(t.cols.length).toBe(1024);
    expect(cells(t)).toBeLessThanOrEqual(1_000_000);
    expect(warnings.join(' ')).toMatch(/million cells/);
  });
});
