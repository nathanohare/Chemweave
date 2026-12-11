// @vitest-environment jsdom
//
// OpenDocument text mediums (batch #991): a table's title inside a list item, and headers and
// footers (style:master-page in styles.xml) with their page number and page count fields.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { writeOdt, readOdt } from '../src/io/odt';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import type { TableData } from '../src/model';
import * as rt from '../src/richtext';

describe('a table title inside a list item', () => {
  // ODF 1.3 Part 3, 5.3.4 text:list-item may hold tables as well as paragraphs; this program writes a
  // table's title as a paragraph in its Table Title style just above the table, and reads it back so.
  it("is read as the table's title, and its notes as its notes, not as paragraphs of the item", async () => {
    const d = newDocument();
    const table: TableData = { cols: [60, 60], head: 1, lines: 'acs', title: [{ text: 'Table 1. Yields' }], notes: [{ text: 'Isolated yields.' }], rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '2' }] }]] };
    const N = runStyleOf(d.styles.Normal);
    const doc: DocText = { ...d, runs: [objectRun(1, N)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
    const files = unzipSync(await writeOdt(doc));
    const x = strFromU8(files['content.xml']);
    const from = x.indexOf('<text:p', x.indexOf('<office:text'));
    const to = x.indexOf('</office:text>');
    const body = x.slice(from, to);
    expect(body).toContain('Table 1. Yields');
    // the title, table and notes put in a numbered list's item, as a word processor may write them
    files['content.xml'] = strToU8(x.slice(0, from) + `<text:list><text:list-item>${body}</text:list-item></text:list>` + x.slice(to));
    const back = readOdt(zipSync(files)).doc;
    const t = Object.values(back.objects).find((o) => o.kind === 'table');
    expect(t?.kind === 'table' && rt.plainText(t.table.title ?? [])).toBe('Table 1. Yields');
    expect(t?.kind === 'table' && rt.plainText(t.table.notes ?? [])).toBe('Isolated yields.');
    expect(rt.plainText(back.runs)).not.toContain('Yields');
  });
});

describe('OpenDocument headers and footers', () => {
  const N = (d: DocText) => runStyleOf(d.styles.Normal);
  const plainDoc = (hf: Partial<DocText['hf']>): DocText => {
    const d = newDocument();
    return { ...d, hf: { ...d.hf, ...hf }, runs: [{ ...N(d), text: 'Body text' }], paras: [paraFromStyle(d.styles.Normal, {})] };
  };
  const stylesOf = async (d: DocText) => strFromU8(unzipSync(await writeOdt(d))['styles.xml']);

  // ODF 1.3 Part 3, 16.9 style:master-page: style:header, style:footer, style:header-left (even
  // pages), style:header-first (the first page); 7.7 text:page-number and text:page-count
  it('saves the header and footer on the master page, the page number a live field, and opens them again', async () => {
    const d = plainDoc({ header: ['Example Lab', '', 'Report'], footer: ['', '', ''], numbers: 'footer-center' });
    const x = await stylesOf(d);
    expect(x).toMatch(/<style:master-page style:name="Standard" style:page-layout-name="pm1"><style:header>.*Example Lab.*<\/style:header><style:footer>.*<text:page-number text:select-page="current">1<\/text:page-number>.*<\/style:footer><\/style:master-page>/);
    // (the styles its paragraphs use in styles.xml with it, where a master page's must be)
    const used = [...x.matchAll(/<style:(?:header|footer)>.*?<\/style:(?:header|footer)>/g)].flatMap((m) => [...m[0].matchAll(/text:style-name="([^"]+)"/g)].map((n) => n[1]));
    for (const name of used) expect(x).toContain(`style:name="${name}"`);
    const back = readOdt(await writeOdt(d)).doc;
    expect(back.hf).toMatchObject({ header: ['Example Lab', '', 'Report'], footer: ['', '', ''], numbers: 'footer-center' });
    expect(back.hf.bodies).toBeUndefined();
  });

  it('keeps a first page of its own and even pages of their own, with the page number on the outside', async () => {
    const d = plainDoc({
      header: ['', 'Chapter', ''], numbers: 'footer-right', prefix: 'S',
      firstPage: true, onFirst: false, first: { header: ['Title page', '', ''], footer: ['', '', ''] },
      oddEven: true, even: { header: ['', 'Chapter', ''], footer: ['', '', ''] },
    });
    const x = await stylesOf(d);
    expect(x).toMatch(/<style:header>.*<style:header-left>.*<style:header-first>.*<style:footer>.*<style:footer-left>.*<style:footer-first>/);
    const back = readOdt(await writeOdt(d)).doc.hf;
    expect(back).toMatchObject({ header: ['', 'Chapter', ''], numbers: 'footer-right', prefix: 'S', firstPage: true, onFirst: false, oddEven: true });
    expect(back.first?.header).toEqual(['Title page', '', '']);
    expect(back.even?.header).toEqual(['', 'Chapter', '']);
  });

  it('opens a LibreOffice header with the number of pages as its paragraphs, fields and all', () => {
    const NSD = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
    const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NSD} office:version="1.3"><office:master-styles><style:master-page style:name="Standard"><style:footer><text:p>Page <text:page-number text:select-page="current">1</text:page-number> of <text:page-count>2</text:page-count></text:p></style:footer></style:master-page></office:master-styles></office:document-styles>`;
    const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NSD} office:version="1.3"><office:body><office:text><text:p>Body</text:p></office:text></office:body></office:document-content>`;
    const file = zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) });
    const back = readOdt(file).doc;
    expect(back.hf.numbers).toBe('none');
    const foot = back.hf.bodies?.footer;
    expect(foot && rt.plainText(foot.runs.filter((r) => r.obj === undefined))).toBe('Page  of ');
    const codes = (foot?.runs ?? []).filter((r) => r.obj !== undefined).map((r) => { const o = back.objects[r.obj!]; return o?.kind === 'field' ? o.code : o?.kind; });
    expect(codes).toEqual(['page', 'numpages']);
  });

  it('opens a file with no header or footer with no page numbers', () => {
    const NSD = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
    const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NSD} office:version="1.3"><office:master-styles><style:master-page style:name="Standard"/></office:master-styles></office:document-styles>`;
    const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NSD} office:version="1.3"><office:body><office:text><text:p>Body</text:p></office:text></office:body></office:document-content>`;
    const back = readOdt(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) })).doc;
    expect(back.hf.numbers).toBe('none');
  });
  // ODF 1.3 Part 3, 16.9 and 19.484 style:display: a header or footer with style:display="false" is
  // not shown; LibreOffice writes an empty style:header-left so when even pages share the odd pages'
  it('reads a left or first header with style:display="false" as none, so even and first pages share the usual one', () => {
    const NSD = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
    const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NSD} office:version="1.3"><office:master-styles><style:master-page style:name="Standard"><style:header><text:p>Example Lab</text:p></style:header><style:header-left style:display="false"/><style:header-first style:display="false"/><style:footer><text:p>Report</text:p></style:footer><style:footer-left style:display="false"/><style:footer-first style:display="false"/></style:master-page></office:master-styles></office:document-styles>`;
    const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NSD} office:version="1.3"><office:body><office:text><text:p>Body</text:p></office:text></office:body></office:document-content>`;
    const hf = readOdt(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) })).doc.hf;
    expect(hf.header).toEqual(['Example Lab', '', '']);
    expect(hf.footer).toEqual(['Report', '', '']);
    expect(hf.oddEven).toBeFalsy();
    expect(hf.firstPage).toBeFalsy();
  });

  it('keeps Different Odd & Even Pages with empty even pages when saved and opened', async () => {
    const d = plainDoc({ header: ['Example Lab', '', ''], oddEven: true, even: { header: ['', '', ''], footer: ['', '', ''] } });
    const x = await stylesOf(d);
    expect(x).toContain('<style:header-left>');
    expect(x).toContain('<style:footer-left>');
    const back = readOdt(await writeOdt(d)).doc.hf;
    expect(back.oddEven).toBe(true);
    expect(back.header).toEqual(['Example Lab', '', '']);
    expect(back.even?.header).toEqual(['', '', '']);
  });
});

describe('OpenDocument first and even pages read as they were saved', () => {
  // ODF 1.3 Part 3, 16.9 style:master-page: style:header-first is the first page's header (shown
  // even when it is empty); style:header-left is even pages', and with none the even pages show
  // style:header.
  const NSD = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const file = (master: string) => {
    const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NSD} office:version="1.3"><office:master-styles><style:master-page style:name="Standard">${master}</style:master-page></office:master-styles></office:document-styles>`;
    const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NSD} office:version="1.3"><office:body><office:text><text:p>Body</text:p></office:text></office:body></office:document-content>`;
    return zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) });
  };

  it('keeps Different First Page with a blank first page header and footer when saved and opened', async () => {
    const d = newDocument();
    const doc: DocText = {
      ...d, runs: [{ ...runStyleOf(d.styles.Normal), text: 'Body text' }], paras: [paraFromStyle(d.styles.Normal, {})],
      hf: { ...d.hf, header: ['Example Lab', '', ''], firstPage: true, first: { header: ['', '', ''], footer: ['', '', ''] } },
    };
    const back = readOdt(await writeOdt(doc)).doc.hf;
    expect(back.header).toEqual(['Example Lab', '', '']);
    expect(back.firstPage).toBe(true);
    expect(back.first?.header).toEqual(['', '', '']);
  });

  it('shows a header of two lines on even pages too when only the footer has an even pages\' one', () => {
    const hf = readOdt(file('<style:header><text:p>Example Lab</text:p><text:p>Report</text:p></style:header><style:footer><text:p>Odd</text:p></style:footer><style:footer-left><text:p>Even</text:p></style:footer-left>')).doc.hf;
    expect(hf.oddEven).toBe(true);
    expect(hf.bodies?.header && rt.plainText(hf.bodies.header.runs)).toBe('Example Lab\nReport');
    expect(hf.bodies?.evenHeader && rt.plainText(hf.bodies.evenHeader.runs)).toBe('Example Lab\nReport');
    expect(hf.even?.footer).toEqual(['Even', '', '']);
  });
});
