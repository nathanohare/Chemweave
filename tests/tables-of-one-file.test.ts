// @vitest-environment jsdom
//
// The tables of a Word, RTF or OpenDocument file open with at most a million cells each, and with at
// most a million empty or repeated cells filled in for all of them together, and say so when some were
// left out. The cells a file holds take no room, so a large document's own tables stay whole.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import type { TableData } from '../src/model';
import { readRtf } from '../src/io/rtf';
import { readOdt } from '../src/io/odt';
import { readDoc } from '../src/io/doc-binary';
import { makeDoc, sprm } from './doc-binary-maker';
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
const FILLED = 'The tables in this file have more than a million empty or repeated cells to fill in. Some of their last rows and columns were left out.';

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

/** Tables with more than a million cells to fill in: the first whole, every one with its text, and the text after them. */
function expectTotal(d: { doc: DocText; warnings: string[] }, count: number): void {
  const ts = tables(d.doc);
  expect(ts.length).toBe(count);
  expect([ts[0].rows.length, ts[0].cols.length]).toEqual([15_000, 63]);
  expect(cells(ts)).toBeLessThanOrEqual(1_000_000 + 5 * count);
  expect(ts.every((t) => rt.plainText(t.rows[0][0].runs) === 'x' && t.rows.every((r) => r.length === t.cols.length))).toBe(true);
  expect(d.warnings).toEqual([FILLED]);
  expect(rt.plainText(d.doc.runs)).toContain('After');
}

const wordCell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
const wordRows = (n: number, cols = 63) => `<w:tbl>${grid(cols)}<w:tr>${wordCell('x')}</w:tr>${'<w:tr/>'.repeat(n - 1)}</w:tbl><w:p/>`;
const texts = (t: TableData) => t.rows.map((r) => r.map((c) => rt.plainText(c.runs)));

describe('the tables of one file', { timeout: 30_000 }, () => {
  it('RTF: rows that say only where they end fill a million cells at most', () => {
    expectCut(readRtf(rtf(`\\trowd${edges(63)}\\intbl x\\cell\\row${'\\row'.repeat(17_000)}`)));
  });

  it('RTF: many tables are filled in with a million cells together at most', () => {
    const one = `\\trowd${edges(63)}\\intbl x\\cell\\row${'\\row'.repeat(14_999)}\\pard Between\\par `;
    expectTotal(readRtf(rtf(one.repeat(4))), 4);
  });

  it('Word: rows with no cells under a wide grid fill a million cells at most, all rows kept', async () => {
    const got = await readDocx(docx(wordRows(17_000)));
    const [t] = tables(got.doc);
    expect(t.rows.length).toBe(17_000);
    expect(cells([t])).toBeLessThanOrEqual(1_000_000);
    expect(got.warnings).toEqual([FILLED]);
  });

  it('Word: rows that only skip columns fill a million cells at most', async () => {
    expectCut(await readDocx(docx(`<w:tbl>${'<w:tr><w:trPr><w:gridBefore w:val="63"/></w:trPr></w:tr>'.repeat(17_000)}</w:tbl>`)));
  });

  it('Word: many tables are filled in with a million cells together at most', async () => {
    expectTotal(await readDocx(docx(wordRows(15_000).repeat(4))), 4);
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
    expect([t.rows.length, t.cols.length]).toEqual([Math.floor(1_000_000 / 63), 63]);
    expect(got.warnings).toContain(LONG);
  });

  /** A Word file saved here with one drawn table (inline in the text), its stored part and text changed by `edit`. */
  const savedWith = async (table: TableData, edit: (stored: { tables: Record<string, { table: TableData }>; drawings: Record<string, { contents: { shapes: { table?: TableData }[] } }> }) => void, body = (xml: string) => xml, more: object[] = []): Promise<Uint8Array> => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
    const d = newDocument();
    const shape = { id: 1, kind: 'table', x1: 0, y1: 0, x2: 900, y2: 40, table };
    const doc: DocText = {
      ...d, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [shape, ...more] } as never } },
    };
    const files = unzipSync(await writeDocx(doc, deps));
    const part = Object.keys(files).find((k) => /^customXml\/item\d+\.xml$/.test(k) && strFromU8(files[k]).includes('Chem Illustrator'))!;
    const xml = new DOMParser().parseFromString(strFromU8(files[part]), 'application/xml');
    const stored = JSON.parse(xml.documentElement.textContent!);
    edit(stored);
    xml.documentElement.textContent = JSON.stringify(stored);
    files[part] = strToU8(new XMLSerializer().serializeToString(xml));
    files['word/document.xml'] = strToU8(body(strFromU8(files['word/document.xml'])));
    return zipSync(files);
  };
  const drawn = (d: DocText): TableData[] => Object.values(d.objects).flatMap((o) => (o.kind === 'drawing' ? o.contents.shapes.flatMap((s) => (s.table ? [s.table] : [])) : []));
  const TOO_LARGE = 'Some drawings, tables or charts saved in this file are too large or damaged to open as they were made, so they came in as Word shows them.';
  const cross = { id: 2, kind: 'rect', x1: 0, y1: 60, x2: 20, y2: 80 };

  it('Word: a drawn table saved here opens as made, its title with it', async () => {
    const t = { ...emptyTable(2, 80, 10), title: [{ text: 'Yields' }], styleColor: '#123456' };
    const got = await readDocx(await savedWith(t, () => {}));
    expect(got.warnings).toEqual([]);
    expect(drawn(got.doc)).toHaveLength(1);
    expect(drawn(got.doc)[0]).toMatchObject({ title: [{ text: 'Yields' }], styleColor: '#123456' });
  });

  it('Word: a drawn table stored with more columns than its text shows opens as Word has it', async () => {
    const got = await readDocx(await savedWith(emptyTable(2, 3, 10), (m) => { for (const e of Object.values(m.tables)) e.table.cols = new Array(20_000).fill(10); }));
    expect(drawn(got.doc).map((t) => [t.rows.length, t.cols.length])).toEqual([[2, 3]]);
    expect(got.warnings).toEqual([TOO_LARGE]);
  });

  it('Word: a table stored in a drawing is no larger than one read from a file', async () => {
    const whole = await readDocx(await savedWith(emptyTable(2, 3, 10), () => {}, undefined, [cross]));
    expect(drawn(whole.doc).map((t) => [t.rows.length, t.cols.length])).toEqual([[2, 3]]);
    expect(whole.warnings).toEqual([]);
    const made = (cols: number, rows: number) => (m: Parameters<Parameters<typeof savedWith>[1]>[0]) => { for (const e of Object.values(m.drawings)) for (const s of e.contents.shapes) if (s.table) { s.table.cols = new Array(cols).fill(10); if (rows) s.table.rows = Array.from({ length: rows }, () => []); } };
    for (const [cols, rows] of [[20_000, 0], [1000, 1001]]) {
      const got = await readDocx(await savedWith(emptyTable(2, 3, 10), made(cols, rows), undefined, [cross]));
      expect(drawn(got.doc)).toEqual([]);
      expect(got.warnings).toEqual([TOO_LARGE]);
    }
  });

  it('Word: a stored drawing shown many times is copied only while there is room', async () => {
    const long = 'x'.repeat(3_000_000);
    const file = await savedWith(emptyTable(2, 3, 10), (m) => { for (const e of Object.values(m.drawings)) e.contents.shapes.push({ id: 9, kind: 'rect', x1: 0, y1: 60, x2: 20, y2: 80, note: long } as never); }, (xml) => xml.replace(/<w:drawing>.*?<\/w:drawing>/s, (d) => d.repeat(30)), [cross]);
    const got = await readDocx(file);
    // (the first, and as many 3 MB copies as 50 MB holds)
    expect(drawn(got.doc)).toHaveLength(17);
    expect(got.warnings).toEqual([TOO_LARGE]);
  });

  it('Word: the picture a stored drawing was made from is copied only while there is room, and the drawing without it', async () => {
    const shown = (n: number) => (xml: string) => xml.replace(/<w:drawing>.*?<\/w:drawing>/s, (d) => d.repeat(n));
    const withOriginal = (more: object) => (m: Parameters<Parameters<typeof savedWith>[1]>[0]) => { for (const e of Object.values(m.drawings)) Object.assign(e, { fromPicture: { picture: { kind: 'picture', src: 'data:image/png;base64,', w: 1, h: 1 }, at: { x: 0, y: 0, w: 1, h: 1 }, style: 'match', ...more } }); };
    const originals = (d: DocText) => Object.values(d.objects).filter((o) => o.kind === 'drawing' && o.fromPicture).length;
    // (the first, and as many copies as there is room for: 16 of 3 MB of text, 7 of 50,000 short entries)
    for (const [more, most] of [[{ picture: { kind: 'picture', src: `data:image/png;base64,${'x'.repeat(3_000_000)}`, w: 1, h: 1 } }, 17], [{ texts: new Array(5).fill({ base: 0, words: new Array(10_000).fill({ t: '', box: [], c: 0 }) }) }, 8]] as const) {
      const got = await readDocx(await savedWith(emptyTable(2, 3, 10), withOriginal(more), shown(40), [cross]));
      expect(drawn(got.doc)).toHaveLength(40);
      expect(originals(got.doc)).toBe(most);
      expect(got.warnings).toEqual(['Some drawings made from a picture are shown many times in this file. Their last copies came in without the picture they were made from.']);
    }
    // (one of an ordinary size keeps it everywhere)
    const small = await readDocx(await savedWith(emptyTable(2, 3, 10), withOriginal({ picture: { kind: 'picture', src: `data:image/png;base64,${'x'.repeat(200_000)}`, w: 1, h: 1 } }), shown(200), [cross]));
    expect(originals(small.doc)).toBe(200);
    expect(small.warnings).toEqual([]);
  });

  it('Word: a damaged picture a stored drawing was made from takes no room from the sound ones', async () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]), deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
    const d = newDocument(), at = { x: 0, y: 0, w: 1, h: 1 }, big = `data:image/png;base64,${'x'.repeat(4_000_000)}`;
    const drawing = (y2: number) => ({ kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 2, kind: 'rect', x1: 0, y1: 0, x2: 20, y2 }] }, fromPicture: { picture: { kind: 'picture', src: big, w: 1, h: 1 }, at, style: 'match' } }) as never;
    const files = unzipSync(await writeDocx({ ...d, runs: [1, 2].map((i) => objectRun(i, runStyleOf(d.styles.Normal))), paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: drawing(20), 2: drawing(30) } }, deps));
    const part = Object.keys(files).find((k) => /^customXml\/item\d+\.xml$/.test(k) && strFromU8(files[k]).includes('Chem Illustrator'))!;
    const xml = new DOMParser().parseFromString(strFromU8(files[part]), 'application/xml'), stored = JSON.parse(xml.documentElement.textContent!) as { drawings: Record<string, { fromPicture: { style: unknown } }> };
    // (the first is damaged, and shown 13 times; the second is sound, and shown twice)
    Object.values(stored.drawings)[0].fromPicture.style = 7;
    xml.documentElement.textContent = JSON.stringify(stored);
    files[part] = strToU8(new XMLSerializer().serializeToString(xml));
    let n = 0;
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace(/<w:drawing>.*?<\/w:drawing>/gs, (x) => x.repeat(n++ ? 2 : 13)));
    const got = await readDocx(zipSync(files));
    expect(Object.values(got.doc.objects).filter((o) => o.kind === 'drawing')).toHaveLength(15);
    expect(Object.values(got.doc.objects).filter((o) => o.kind === 'drawing' && o.fromPicture)).toHaveLength(2);
    expect(got.warnings).toHaveLength(1);
  });

  it('Word: a stored drawing of many short entries, or with a long frame, is copied only while there is room', async () => {
    const many = new Array(100_000).fill({});
    for (const add of [(e: object) => Object.assign((e as { contents: { shapes: object[] } }).contents.shapes[0], { list: many }), (e: object) => Object.assign(e, { frame: { x: 0, y: 0, w: 10, h: 10, list: many } })]) {
      const got = await readDocx(await savedWith(emptyTable(2, 3, 10), (m) => { for (const e of Object.values(m.drawings)) add(e); }, (xml) => xml.replace(/<w:drawing>.*?<\/w:drawing>/s, (d) => d.repeat(30)), [cross]));
      expect(drawn(got.doc)).toHaveLength(10);
      expect(got.warnings).toEqual([TOO_LARGE]);
    }
  });

  it('Word: a stored table with a damaged cell, or a list longer than any table, opens as Word has it', async () => {
    const wrong: ((t: TableData) => void)[] = [
      (t) => { t.rows[0][0] = null as never; }, (t) => { t.rows[1][1] = {} as never; }, (t) => { t.rows[0][1].runs = [null] as never; },
      (t) => { t.align = new Array(20_000).fill('left'); }, (t) => { t.rowH = new Array(1_000_001).fill(null); }, (t) => { t.edges = new Array(1_000_001).fill([]); }, (t) => { t.edges = [new Array(1_000_001).fill(0)]; },
    ];
    for (const spoil of wrong) {
      const got = await readDocx(await savedWith(emptyTable(2, 3, 10), (m) => { for (const e of Object.values(m.tables)) spoil(e.table); }));
      expect(drawn(got.doc).map((t) => [t.rows.length, t.cols.length])).toEqual([[2, 3]]);
      expect(got.warnings).toEqual([TOO_LARGE]);
    }
    // (lists left longer by columns and rows deleted since are not damaged)
    const old = await readDocx(await savedWith(emptyTable(2, 3, 10), (m) => { for (const e of Object.values(m.tables)) { e.table.align = new Array(9).fill('left'); e.table.rowH = new Array(9).fill(null); } }));
    expect(old.warnings).toEqual([]);
  });

  it('Word: a table inside a row left out takes no room from the tables after it', async () => {
    const inner = `<w:tbl>${grid(63)}${'<w:tr><w:tc><w:p/></w:tc></w:tr>'.repeat(15_800)}</w:tbl>`;
    const outer = `<w:tbl>${grid(63)}${'<w:tr><w:trPr><w:gridBefore w:val="63"/></w:trPr></w:tr>'.repeat(15_900)}<w:tr><w:tc>${inner}<w:p/></w:tc></w:tr></w:tbl><w:p/>`;
    const last = `<w:tbl>${grid(63)}<w:tr>${'<w:tc><w:p><w:r><w:t>a</w:t></w:r></w:p></w:tc>'.repeat(63)}</w:tr></w:tbl>`;
    const got = await readDocx(docx(outer + last));
    const ts = tables(got.doc);
    expect([ts[ts.length - 1].rows.length, ts[ts.length - 1].cols.length]).toEqual([1, 63]);
    expect(got.warnings).toEqual([LONG]);
  });

  it('OpenDocument: the places under a merged cell that the file writes out count as its own', () => {
    const row = '<table:table-row><table:table-cell table:number-columns-spanned="12"><text:p>x</text:p></table:table-cell>' + '<table:covered-table-cell/>'.repeat(11) + '</table:table-row>';
    const got = readOdt(odt(`<table:table><table:table-column table:number-columns-repeated="12"/>${row.repeat(1000)}</table:table>`.repeat(6) + odtRows(15_000)));
    expect(tables(got.doc).map((t) => t.rows.length)).toEqual([1000, 1000, 1000, 1000, 1000, 1000, 15_000]);
    expect(got.warnings).toEqual([]);
  });

  it('OpenDocument: a table after the room is used up keeps each cell of its first row to itself', () => {
    const wide = '<table:table><table:table-column table:number-columns-repeated="63"/><table:table-row><table:table-cell table:number-columns-spanned="62"><text:p>Head</text:p></table:table-cell><table:covered-table-cell table:number-columns-repeated="61"/><table:table-cell><text:p>Value</text:p></table:table-cell></table:table-row></table:table>';
    const got = readOdt(odt(odtRows(15_800) + odtRows(15_800) + wide));
    const t = tables(got.doc)[2];
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0].map((c) => [rt.plainText(c.runs), c.span])).toEqual([['Head', undefined], ['Value', undefined]]);
  });

  it('OpenDocument: many tables are filled in with a million cells together at most', () => {
    expectTotal(readOdt(odt(odtRows(15_000).repeat(4))), 4);
  });

  it('OpenDocument: rows with no cells in them count too', () => {
    const one = '<table:table><table:table-row table:number-rows-repeated="900000"><text:p>x</text:p></table:table-row></table:table>';
    const got = readOdt(odt(one.repeat(4)));
    expect(tables(got.doc).reduce((n, t) => n + t.rows.length, 0)).toBeLessThanOrEqual(1_000_004);
    expect(got.warnings).toEqual([FILLED]);
  });

  it('older Word files (.doc): rows that only end fill a million cells at most', () => {
    const inTable = sprm(0x2416, 1);
    const edgeBytes = Array.from({ length: 64 }, (_, i) => [(i * 100) & 0xff, (i * 100) >> 8]).flat();
    const rowEnd = [...inTable, ...sprm(0x2417, 1), ...sprm(0xd608, 130, 0, 63, ...edgeBytes)];
    expectCut(readDoc(makeDoc([{ text: 'x\x07'.repeat(63), pap: inTable }, { text: '\x07'.repeat(17_000), pap: rowEnd }, { text: 'After\r' }])));
  });

  it('Word: a field that ends in the rows left out ends there, and the text after the table is as it was', async () => {
    const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
    const start = `<w:p>${mark('begin')}<w:r><w:instrText> HYPERLINK "https://example.org/" </w:instrText></w:r>${mark('separate')}<w:r><w:t>Link</w:t></w:r></w:p>`;
    const skip = '<w:tr><w:trPr><w:gridBefore w:val="63"/></w:trPr></w:tr>';
    const { doc, warnings } = await readDocx(docx(`${start}<w:tbl>${skip.repeat(17_000)}<w:tr><w:tc><w:p>${mark('end')}</w:p></w:tc></w:tr></w:tbl>`));
    expect(warnings).toEqual([LONG]);
    expect(doc.runs.find((r) => r.text.includes('Link'))?.link).toBe('https://example.org/');
    expect(doc.runs.find((r) => r.text.includes('After'))).toBeDefined();
    expect(doc.runs.find((r) => r.text.includes('After'))?.link).toBeUndefined();
  });

  it('a small table after the room is used up stays whole', async () => {
    const got = await readDocx(docx(`${wordRows(15_000).repeat(2)}<w:tbl>${grid(2)}<w:tr>${wordCell('a')}${wordCell('b')}</w:tr><w:tr>${wordCell('c')}${wordCell('d')}</w:tr></w:tbl>`));
    expect(texts(tables(got.doc)[2])).toEqual([['a', 'b'], ['c', 'd']]);
    const row = (...x: string[]) => `\\trowd${edges(x.length)}\\intbl ${x.map((t) => `${t}\\cell `).join('')}\\row `;
    const big = `\\trowd${edges(63)}\\intbl x\\cell\\row${'\\row'.repeat(14_999)}\\pard Between\\par `;
    expect(texts(tables(readRtf(rtf(`${big.repeat(2)}${row('a', 'b')}${row('c', 'd')}`)).doc)[2])).toEqual([['a', 'b'], ['c', 'd']]);
  });

  it('a table round others that use up the room keeps its own text', async () => {
    const inner = wordRows(15_900);
    const got = await readDocx(docx(`<w:tbl>${grid(3)}<w:tr><w:tc>${inner}</w:tc><w:tc>${inner}</w:tc><w:tc>${inner}<w:p><w:r><w:t>Outer</w:t></w:r></w:p></w:tc></w:tr><w:tr>${wordCell('Second')}</w:tr></w:tbl>`));
    const outer = tables(got.doc).find((t) => t.rows.length === 2)!;
    expect(texts(outer)[0][2]).toContain('Outer');
    expect(texts(outer)[1][0]).toBe('Second');
  });

  it('a long narrow table keeps its rows when a wide one ends it', async () => {
    const got = await readDocx(docx(`<w:tbl>${`<w:tr>${wordCell('k')}</w:tr>`.repeat(17_000)}<w:tr>${wordCell('w').repeat(63)}</w:tr></w:tbl>`));
    expect(tables(got.doc).map((t) => [t.rows.length, t.cols.length])).toEqual([[17_000, 1]]);
    expect(got.warnings).toEqual([LONG]);
    const r = readRtf(rtf(`${`\\trowd${edges(1)}\\intbl k\\cell\\row `.repeat(17_000)}\\trowd${edges(63)}\\intbl ${'w\\cell '.repeat(63)}\\row `));
    expect(tables(r.doc).map((t) => [t.rows.length, t.cols.length])).toEqual([[17_000, 1]]);
    expect(r.warnings).toEqual([LONG]);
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

  it('tables with more than a million cells of their own together stay whole', () => {
    const one = `${`\\trowd${edges(50)}\\intbl ${'a\\cell '.repeat(50)}\\row`.repeat(100)}\\pard Between\\par `;
    const more = `\\trowd${edges(50)}${`\\intbl ${'a\\cell '.repeat(50)}\\row`.repeat(11_000)}\\pard Between\\par `;
    const got = readRtf(rtf(more.repeat(2) + one));
    expect(tables(got.doc).map((t) => t.rows.length)).toEqual([11_000, 11_000, 100]);
    expect(got.warnings).toEqual([]);
  });
});
