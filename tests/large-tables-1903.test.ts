// @vitest-environment jsdom
//
// Very large tables open in a moment: a Word table's rows past the most cells one opens with are not read when they hold only text;
// a page of an SI project draws its boxes' spelling lines once, not once for each box; and a very wide table is laid out.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readDocx } from '../src/io/docx';
import { DocLayouter } from '../src/document/doc-layout';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import type { TableData } from '../src/model';
import { setTypingPrefs } from '../src/text/typing';
import { tableFromCells, tableFromText } from '../src/table';
import * as rt from '../src/richtext';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const docx = (body: string, parts: Record<string, string> = {}) => zipSync({
  '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': strToU8(`<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
  ...Object.fromEntries(Object.entries(parts).map(([k, v]) => [`word/${k}.xml`, strToU8(v)])),
  'word/_rels/document.xml.rels': strToU8(`<Relationships xmlns="${REL}">${Object.keys(parts).map((k, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${k}" Target="${k}.xml"/>`).join('')}</Relationships>`),
  'word/document.xml': strToU8(`<w:document ${W}><w:body>${body}<w:p><w:r><w:t>After</w:t></w:r></w:p></w:body></w:document>`),
});
const LONG = 'Tables with more than a million cells were cut to their first rows.';
const table = (d: DocText): TableData => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? [o.table] : []))[0];
/** Rows that fill the table to a million cells, 63 columns across. */
const FULL = '<w:tr><w:trPr><w:gridBefore w:val="63"/></w:trPr></w:tr>'.repeat(17_000);
const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
const row = (inside: string) => `<w:tr><w:tc><w:p>${inside}</w:p></w:tc></w:tr>`;

afterEach(() => vi.unstubAllGlobals());

describe('Word: rows left out of a table', () => {
  it('that hold only text are not read, and the text after the table is', async () => {
    const { doc, warnings } = await readDocx(docx(`<w:tbl>${FULL}${row('<w:r><w:t>x</w:t></w:r>').repeat(20_000)}</w:tbl>`));
    expect(table(doc).rows.length).toBe(Math.floor(1_000_000 / 63));
    expect(warnings).toEqual([LONG]);
    expect(rt.plainText(doc.runs)).toContain('After');
  }, 60_000);
  it('do not say what a cell in them would', async () => {
    const turned = '<w:tr><w:tc><w:tcPr><w:textDirection w:val="btLr"/></w:tcPr><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr>';
    expect((await readDocx(docx(`<w:tbl>${FULL}${turned}</w:tbl>`))).warnings).toEqual([LONG]);
  }, 60_000);
  it('end a field begun before the table, and no other, wherever its parts are', async () => {
    const instr = '<w:r><w:instrText> HYPERLINK "https://example.org/" </w:instrText></w:r>', text = '<w:r><w:t>Link</w:t></w:r>';
    const link = `<w:p>${mark('begin')}${instr}${mark('separate')}${text}</w:p>`;
    const open = async (before: string, rows: string) => (await readDocx(docx(`${before}<w:tbl>${FULL}${rows}</w:tbl>`))).doc.runs.find((r) => r.text.includes('After'))?.link;
    expect(await open(link, row(`${mark('begin')}${mark('separate')}${mark('end')}${mark('end')}`))).toBeUndefined();
    expect(await open(link, row(mark('end')))).toBeUndefined();
    // (none ends it: the link goes on, also past a field begun in one row and ended in the next)
    expect(await open(link, row(`${mark('begin')}${mark('end')}`))).toBe('https://example.org/');
    expect(await open(link, row(mark('begin')) + row(text) + row(mark('end')))).toBe('https://example.org/');
    // begun in a row, or with its code there
    expect(await open('', row(`${mark('begin')}${instr}${mark('separate')}`))).toBe('https://example.org/');
    expect(await open(`<w:p>${mark('begin')}</w:p>`, row(`${instr}${mark('separate')}`))).toBe('https://example.org/');
  }, 90_000);
  it('count in a numbered list that goes on after the table', async () => {
    const item = (t: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
    const { doc } = await readDocx(docx(`${item('one')}<w:tbl>${FULL}<w:tr><w:tc>${item('a')}${item('b')}${item('c')}</w:tc></w:tr></w:tbl>${item('Next')}`, { numbering }));
    expect(doc.paras.find((p) => p.startAt)?.startAt).toBe(5);
  }, 60_000);
  it('keep a comment on a point in them', async () => {
    const comments = `<w:comments ${W}><w:comment w:id="5" w:author="Researcher"><w:p><w:r><w:t>Check</w:t></w:r></w:p></w:comment></w:comments>`;
    const { doc } = await readDocx(docx(`<w:tbl>${FULL}${row('<w:r><w:t>x</w:t></w:r><w:r><w:commentReference w:id="5"/></w:r>')}</w:tbl>`, { comments }));
    expect(JSON.stringify(doc.comments)).toContain('Check');
  }, 60_000);
});

describe('a page of an SI project with many boxes', () => {
  it('draws the spelling lines once for all of them', async () => {
    setTypingPrefs({ spelling: false, chemCheck: true });
    const shown = new Map<string, Set<Range>>(), set = vi.spyOn(shown, 'set');
    vi.stubGlobal('CSS', { highlights: shown });
    vi.stubGlobal('Highlight', class extends Set<Range> {});
    const { checkSpelling } = await import('../src/ui/si-spell');
    const boxes = Array.from({ length: 300 }, () => { const b = document.createElement('div'); b.className = 'si-rich'; b.textContent = 'PdCl2'; return b; });
    document.body.replaceChildren(...boxes);
    // (as the boxes ask, each in a timer of its own)
    for (const b of boxes) setTimeout(() => checkSpelling(b), 0);
    await vi.waitFor(() => expect(shown.get('si-format')?.size).toBe(300));
    // (two kinds of line)
    expect(set.mock.calls.length).toBeLessThanOrEqual(4);
    // a box taken off the page takes its lines with it
    boxes[0].remove();
    checkSpelling(boxes[1]);
    await vi.waitFor(() => expect(shown.get('si-format')?.size).toBe(299));
  });
});

describe('a table of 130,000 rows', () => {
  it('is made from pasted text and pasted cells', () => {
    const measure = (s: string, size: number) => s.length * size * 0.5, rows = Array.from({ length: 130_000 }, () => ['x']);
    expect(tableFromText(rows, measure, 10).rows.length).toBe(130_000);
    expect(tableFromCells(rows.map(([t]) => [{ runs: [{ text: t }] }]), measure, 10).rows.length).toBe(130_000);
  }, 60_000);
});

describe('a table of 130,000 columns', () => {
  it('is laid out', () => {
    const d = newDocument();
    const n = 130_000, t: TableData = { cols: Array.from({ length: n }, () => 20), rows: [Array.from({ length: n }, () => ({ runs: [] }))], head: 0, lines: 'grid' };
    d.objects[1] = { kind: 'table', table: t };
    d.runs = [objectRun(1), { text: '\n' }];
    expect(() => new DocLayouter({ measure: (s, size) => s.length * size * 0.5, drawingSize: () => ({ w: 20, h: 20 }) }).layout(d)).not.toThrow();
  }, 60_000);
});
