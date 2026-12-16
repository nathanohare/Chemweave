// @vitest-environment jsdom
//
// Word, RTF and ODT lows (coordinators #954): one describe block for each item taken. Every file
// here is built in the test itself (simulated, not made by Word, LibreOffice or any other program).
// The .doc layout is [MS-DOC] 2.5.4 FibRgLw97, 2.5.5 FibRgFcLcb97 (fcPlcfHdd, lcbPlcfHdd), Headers and
// Plcfhdd; Word's XML is ECMA-376 Part 1 (w:hyperlink 17.16.22, w:br 17.3.3.1, m:ctrlPr 22.1.2.23);
// OpenDocument's is ODF 1.3 Part 3 (text:list 5.3.1, text:section 5.4, text:span 6.1.7).

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, zipFiles } from '../src/io/odt';
import { readDoc } from '../src/io/doc-binary';
import { cfbStreams } from '../src/io/cfb';
import { checkedOwn } from '../src/document/own-clip';
import { decideEverywhere, parseRev, revText } from '../src/document/revisions';
import { lineGroups } from '../src/text/paragraphs';
import { makeDoc } from './doc-binary-maker';
import { newDocument, objectRun, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import type { ParaStyle, TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return new Uint8Array(); } };
const partOf = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
const paragraphsIn = (xml: string) => (xml.match(/<w:p[ >]/g) ?? []).length;

/** A document of plain paragraphs, each with the paragraph settings given. */
function docOf(paras: { text: string; ps?: Partial<ParaStyle> }[]): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = paras.map((p, i) => ({ ...N, text: p.text + (i < paras.length - 1 ? '\n' : '') }));
  return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, p.ps ?? {})) };
}

// ---------------------------------------------------------------- .doc: stories that are left out

describe('.doc reader: headers, footers and text boxes ([MS-DOC] 2.5.4 FibRgLw97 ccpTxbx, ccpHdrTxbx; Plcfhdd for headers)', () => {
  const body = [{ text: 'Textbook ethanol, C2H5OH.\r' }];
  // the header document's stories ([MS-DOC] Headers): the six footnote and endnote separators (a separator mark
  // and its guard paragraph mark, or empty), then six for each section (even header, odd header, even footer, odd footer, first header, first footer)
  const separators = ['\x03', '\x04', '', '\x03', '\x04', ''];
  const noHeaders = ['', '', '', '', '', ''];
  const left = (stories: string[]) => readDoc(makeDoc(body, [], undefined, {}, [], [], stories));
  it('says nothing about headers when the header document holds only the footnote separators (ccpHdd is not zero)', () => {
    const { warnings, doc } = left([...separators, ...noHeaders]);
    expect(warnings.filter((w) => /Headers/.test(w))).toEqual([]);
    expect(rt.plainText(doc.runs)).toBe('Textbook ethanol, C2H5OH.');
  });
  it('says nothing about headers when a header story is only an empty paragraph', () => {
    const { warnings } = left([...separators, '\r', '', '', '', '', '']);
    expect(warnings.filter((w) => /Headers/.test(w))).toEqual([]);
  });
  it('says when a header or footer has text in it, and still reads the body', () => {
    const { warnings, doc } = left([...separators, '', 'Example Lab notebook\r', '', '', '', '']);
    expect(warnings.some((w) => /^Headers and footers were left out/.test(w))).toBe(true);
    expect(rt.plainText(doc.runs)).toBe('Textbook ethanol, C2H5OH.');
  });
  it('says so for a footer in a second section too', () => {
    const { warnings } = left([...separators, ...noHeaders, '', '', '', 'Page footer', '', '']);
    expect(warnings.some((w) => /^Headers and footers were left out/.test(w))).toBe(true);
  });
  it('reads a file whose ccpHdd has no PlcfHdd to go by (damaged) without a note about headers', () => {
    const { warnings } = readDoc(makeDoc(body, [], undefined, { ccpHdd: 40 }));
    expect(warnings.filter((w) => /Headers/.test(w))).toEqual([]);
  });
  it('says when the file has text boxes (ccpTxbx at byte 36)', () => {
    const { warnings } = readDoc(makeDoc(body, [], undefined, { ccpTxbx: 25 }));
    expect(warnings.some((w) => /^Text boxes were left out/.test(w))).toBe(true);
  });
  it('says when the file has text boxes in its headers (ccpHdrTxbx at byte 40)', () => {
    const { warnings } = readDoc(makeDoc(body, [], undefined, { ccpHdrTxbx: 9 }));
    expect(warnings.some((w) => /^Text boxes were left out/.test(w))).toBe(true);
  });
  it('says nothing about them when the file has none', () => {
    const { warnings } = readDoc(makeDoc(body));
    expect(warnings.filter((w) => /Headers|Text boxes/.test(w))).toEqual([]);
  });
});

// ---------------------------------------------------------------- .doc test maker: offsets from the published layout

describe('.doc test maker: the FIB offsets are the published ones, not the reader\'s own', () => {
  // [MS-DOC] 2.5.4 FibRgLw97, 4 bytes each from its start: cbMac 0, reserved1 4, reserved2 8, ccpText 12, ccpFtn 16,
  // ccpHdd 20, reserved3 24, ccpAtn 28, ccpEdn 32, ccpTxbx 36, ccpHdrTxbx 40 (22 values, 88 bytes: cslw is 22)
  const OFFSET: Record<string, number> = { ccpText: 12, ccpFtn: 16, ccpHdd: 20, ccpAtn: 28, ccpEdn: 32, ccpTxbx: 36, ccpHdrTxbx: 40 };
  const file = (damage: Record<string, number>) => {
    const wd = cfbStreams(makeDoc([{ text: 'Textbook ethanol, C2H5OH.\r' }], [], undefined, damage)).get('WordDocument')!;
    // FibBase is 32 bytes; csw (a short) and FibRgW97 (csw shorts) follow; then cslw (a short) and FibRgLw97 ([MS-DOC] 2.5.1)
    const csw = wd[32] | (wd[33] << 8), cslwAt = 34 + csw * 2;
    const lw = cslwAt + 2;
    const u32 = (at: number) => (wd[at] | (wd[at + 1] << 8) | (wd[at + 2] << 16) | (wd[at + 3] << 24)) >>> 0;
    return { csw, cslw: wd[cslwAt] | (wd[cslwAt + 1] << 8), field: (name: string) => u32(lw + OFFSET[name]), lw };
  };
  it('has the FibRgLw97 of 22 values at byte 64, after 14 values of FibRgW97', () => {
    const f = file({});
    expect(f.csw).toBe(14);
    expect(f.cslw).toBe(22);
    // 32 (FibBase) + 2 (csw) + 14 x 2 (FibRgW97) + 2 (cslw)
    expect(f.lw).toBe(64);
  });
  it('writes each story length at the place the layout gives it', () => {
    const f = file({ ccpHdd: 11, ccpAtn: 22, ccpEdn: 33, ccpTxbx: 44, ccpHdrTxbx: 55 });
    expect(f.field('ccpText')).toBe('Textbook ethanol, C2H5OH.\r'.length);
    expect(f.field('ccpHdd')).toBe(11);
    expect(f.field('ccpAtn')).toBe(22);
    expect(f.field('ccpEdn')).toBe(33);
    expect(f.field('ccpTxbx')).toBe(44);
    expect(f.field('ccpHdrTxbx')).toBe(55);
  });
  it('is read back by the reader as comments and endnotes', () => {
    const { warnings } = readDoc(makeDoc([{ text: 'Textbook ethanol, C2H5OH.\r' }], [], undefined, { ccpAtn: 22, ccpEdn: 33 }));
    expect(warnings.map((w) => w.split(' were')[0]).sort()).toEqual(['Comments', 'Endnotes']);
  });
});

// ---------------------------------------------------------------- one meaning of "the same paragraph" for a line break

describe('a line after a line break (Shift+Enter): Word and the RTF and OpenDocument writers agree on what joins', () => {
  const item = (second: Partial<ParaStyle>, first: Partial<ParaStyle> = {}) => docOf([
    { text: 'First line', ps: { list: 'number', ...first } },
    { text: 'second line', ps: { list: 'number', soft: true, cont: true, ...second } },
  ]);
  it('keeps the line in its Word paragraph when only the item\'s Start At is on the paragraph above', async () => {
    const d = item({}, { startAt: 3 });
    expect(lineGroups(d.paras)).toEqual([[0, 1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(1);
  });
  it('keeps the line in its Word paragraph when only the item\'s restart is on the paragraph above', async () => {
    const d = item({}, { restart: true });
    expect(lineGroups(d.paras)).toEqual([[0, 1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(1);
  });
  it('keeps the line in its Word paragraph when only the line has a Start At of its own', async () => {
    const d = item({ startAt: 5 });
    expect(lineGroups(d.paras)).toEqual([[0, 1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(1);
  });
  it('keeps a numbered line that is not a continuation, with its own Start At, as a paragraph of its own', async () => {
    const d = item({ cont: undefined, startAt: 5 });
    expect(lineGroups(d.paras)).toEqual([[0], [1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(2);
  });
  it('keeps a numbered line that is not a continuation, with a restart of its own, as a paragraph of its own', async () => {
    const d = item({ cont: undefined, restart: true });
    expect(lineGroups(d.paras)).toEqual([[0], [1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(2);
  });
  it('ignores a Start At on a line that is in no list', async () => {
    const d = docOf([{ text: 'First line' }, { text: 'second line', ps: { soft: true, startAt: 5 } }]);
    expect(lineGroups(d.paras)).toEqual([[0, 1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(1);
  });
  it('still starts a paragraph of its own for a line that looks different', async () => {
    const d = docOf([{ text: 'First line', ps: { list: 'number' } }, { text: 'second line', ps: { list: 'number', soft: true, cont: true } }]);
    d.paras[1] = { ...d.paras[1], align: 'center' };
    expect(lineGroups(d.paras)).toEqual([[0], [1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(2);
  });
  it('keeps the one difference between them: Word holds a page break inside a paragraph, RTF and OpenDocument do not', async () => {
    const d = docOf([{ text: 'First line' }, { text: 'second line', ps: { soft: true, pageBreak: true } }]);
    expect(lineGroups(d.paras)).toEqual([[0], [1]]);
    const xml = partOf(await writeDocx(d, deps), 'word/document.xml');
    expect(paragraphsIn(xml)).toBe(1);
    expect(xml).toContain('<w:br w:type="page"/>');
  });
});

// ---------------------------------------------------------------- links in a drawn table's cells

describe('Word writer: a link in a drawn table\'s cell', () => {
  const table = (): TableData => ({
    cols: [120], head: 0, lines: 'acs',
    rows: [[{ runs: [{ text: 'See ' }, { text: 'the example site', link: 'https://example.org/data' }] }]],
    title: [{ text: 'Linked title', link: 'https://example.org/title' }],
  });
  const drawn = (): DocText => {
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 120, y2: 20, table: table() }] } as never;
    const d = newDocument();
    return { ...d, objects: { 1: { kind: 'drawing', contents, scale: 0.5 } }, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})] };
  };
  it('is saved as a Word link, with its address in the document\'s relationships', async () => {
    const out = await writeDocx(drawn(), deps);
    const xml = partOf(out, 'word/document.xml');
    expect(xml).toMatch(/<w:hyperlink r:id="[^"]+"[^>]*><w:r>[\s\S]*?the example site[\s\S]*?<\/w:hyperlink>/);
    const rels = partOf(out, 'word/_rels/document.xml.rels');
    expect(rels).toContain('Target="https://example.org/data"');
    expect(rels).toContain('Target="https://example.org/title"');
  });
  it('is still a link on its text when the file is opened again', async () => {
    const { doc } = await readDocx(await writeDocx(drawn(), deps));
    const drawing = Object.values(doc.objects).find((o) => o.kind === 'drawing');
    const shape = drawing?.kind === 'drawing' ? (drawing.contents.shapes as { table?: TableData }[]).find((s) => s.table)?.table : undefined;
    const runs = shape?.rows[0][0].runs ?? [];
    expect(runs.find((r) => r.text.includes('the example site'))?.link).toBe('https://example.org/data');
    expect(runs.find((r) => r.text.startsWith('See'))?.link).toBeUndefined();
  });
});

// ---------------------------------------------------------------- OpenDocument: things inside themselves

describe('ODT reader: lists, sections and spans nested very deep', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const file = (body: string) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3"><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
  ]);
  // (a damaged file can nest them thousands deep: jsdom's own parser takes longer than quadratic time past this, and it overflowed the stack before)
  const DEEP = 1000;
  const lists = (n: number) => '<text:list><text:list-item><text:p>x</text:p>'.repeat(n) + '</text:list-item></text:list>'.repeat(n);
  const headers = (n: number) => '<text:list><text:list-header><text:p>x</text:p>'.repeat(n) + '</text:list-header></text:list>'.repeat(n);
  const mixed = (n: number) => Array.from({ length: n }, (_, i) => (i % 2 ? '<text:list><text:list-item><text:p>x</text:p>' : '<text:list><text:list-header><text:p>x</text:p>')).join('')
    + Array.from({ length: n }, (_, i) => (i % 2 === 0 ? '</text:list-header></text:list>' : '</text:list-item></text:list>')).reverse().join('');
  const sections = (n: number) => '<text:section text:name="s"><text:p>x</text:p>'.repeat(n) + '</text:section>'.repeat(n);
  const indexes = (n: number) => '<text:table-of-content><text:index-body><text:p>x</text:p>'.repeat(n) + '</text:index-body></text:table-of-content>'.repeat(n);
  const spans = (n: number) => '<text:p>' + '<text:span>x'.repeat(n) + '</text:span>'.repeat(n) + '</text:p>';
  const xs = (d: { runs: TextRun[] }) => (rt.plainText(d.runs).match(/x/g) ?? []).length;
  const NOTE = /^Lists, sections and text nested more than \d+ levels deep were read flat/;

  it('reads plain lists nested thousands deep, keeping every paragraph, and says what was read flat', () => {
    const { doc, warnings } = readOdt(file(lists(DEEP)));
    expect(doc.paras).toHaveLength(DEEP);
    expect(xs(doc)).toBe(DEEP);
    expect(warnings.some((w) => NOTE.test(w))).toBe(true);
  });
  it('reads lists inside list headers (which start the level again) nested thousands deep', () => {
    const { doc, warnings } = readOdt(file(headers(DEEP)));
    expect(xs(doc)).toBe(DEEP);
    expect(warnings.some((w) => NOTE.test(w))).toBe(true);
  });
  it('reads lists alternately in list items and list headers nested thousands deep', () => {
    const { doc, warnings } = readOdt(file(mixed(DEEP)));
    expect(xs(doc)).toBe(DEEP);
    expect(warnings.some((w) => NOTE.test(w))).toBe(true);
  });
  it('reads sections nested thousands deep', () => {
    const { doc, warnings } = readOdt(file(sections(DEEP)));
    expect(doc.paras).toHaveLength(DEEP);
    expect(xs(doc)).toBe(DEEP);
    expect(warnings.some((w) => NOTE.test(w))).toBe(true);
  });
  it('reads index bodies nested thousands deep', () => {
    const { doc, warnings } = readOdt(file(indexes(DEEP)));
    expect(xs(doc)).toBe(DEEP);
    expect(warnings.some((w) => NOTE.test(w))).toBe(true);
  });
  it('reads spans nested thousands deep, keeping their text', () => {
    const { doc, warnings } = readOdt(file(spans(DEEP)));
    expect(xs(doc)).toBe(DEEP);
    expect(warnings.some((w) => NOTE.test(w))).toBe(true);
  });
  it('reads ordinary nesting whole, with no note', () => {
    for (const body of [lists(9), headers(9), sections(5), indexes(3), spans(8)]) {
      const { doc, warnings } = readOdt(file(body));
      expect(xs(doc)).toBe(body === spans(8) ? 8 : body.split('<text:p>').length - 1);
      expect(warnings.filter((w) => NOTE.test(w))).toEqual([]);
    }
  });
  it('keeps the levels of an ordinary nested list', () => {
    const { doc } = readOdt(file(lists(9)));
    expect(doc.paras.map((p) => p.level ?? 0)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

// ---------------------------------------------------------------- tracked changes in an equation (tests only)

describe('tracked changes in an equation: through the clipboard, and when the changes cannot be matched to the runs', () => {
  const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
  const A = { author: 'Researcher', date: '2026-01-05T10:00:00Z' }, B = { author: 'Reviewer', date: '2026-01-06T11:00:00Z' };
  const mark = (who: typeof A, id: number) => `<w:ins w:id="${id}" w:author="${who.author}" w:date="${who.date}"/>`;
  const file = () => zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W_NS}><w:body><w:p><m:oMath><m:r><m:t>x=</m:t></m:r><m:r><w:rPr>${mark(A, 1)}</w:rPr><m:t>a</m:t></m:r><m:r><w:rPr>${mark(B, 2)}</w:rPr><m:t>b</m:t></m:r></m:oMath></w:p><w:sectPr/></w:body></w:document>`),
  });
  // (the equation as changed: the one with a change for each of its runs, not the one before the changes)
  const mathOf = (d: DocText) => Object.entries(d.objects).find(([, o]) => o.kind === 'math' && o.revs) as [string, Extract<DocObject, { kind: 'math' }>];
  const authorsIn = (xml: string) => [...xml.matchAll(/w:author="([^"]+)"/g)].map((m) => m[1]);

  it('keeps each run\'s own author after a copy and paste (the clipboard\'s own type)', async () => {
    const { doc } = await readDocx(file());
    const [, math] = mathOf(doc);
    expect(math.revs?.length).toBeGreaterThan(1);
    // what Copy puts on the clipboard, and what comes back from it
    const copy = JSON.parse(JSON.stringify({ runs: doc.runs, paras: doc.paras, objects: doc.objects }));
    const pasted = checkedOwn(copy);
    expect(pasted).not.toBeNull();
    const back = Object.values(pasted!.objects).find((o) => o.kind === 'math' && o.revs) as Extract<DocObject, { kind: 'math' }>;
    expect(back.revs).toEqual(math.revs);
    const out = await writeDocx({ ...doc, runs: pasted!.runs, paras: pasted!.paras, objects: pasted!.objects }, deps);
    const authors = authorsIn(partOf(out, 'word/document.xml'));
    expect(authors).toContain('Researcher');
    expect(authors).toContain('Reviewer');
  });

  it('gives every run the equation\'s own change when the list of changes does not match its runs', async () => {
    const { doc } = await readDocx(file());
    const [id, math] = mathOf(doc);
    // the equation's own change is the Researcher's; one change in the list where the equation has several runs
    const own = parseRev(doc.runs.find((r) => r.obj === Number(id))?.rev);
    expect(own?.author).toBe('Researcher');
    const odd: DocText = { ...doc, objects: { ...doc.objects, [id]: { ...math, revs: [revText({ kind: 'ins', ...B })] } } };
    const authors = authorsIn(partOf(await writeDocx(odd, deps), 'word/document.xml'));
    expect(authors.length).toBeGreaterThan(0);
    expect(new Set(authors)).toEqual(new Set(['Researcher']));
  });

  it('keeps nothing of the equation in either view after Reject All on a pasted copy', async () => {
    const { doc } = await readDocx(file());
    const pasted = checkedOwn(JSON.parse(JSON.stringify({ runs: doc.runs, paras: doc.paras, objects: doc.objects })))!;
    const rejected = decideEverywhere({ ...doc, runs: pasted.runs, paras: pasted.paras, objects: pasted.objects }, false);
    const eq = rejected.runs.filter((r) => r.obj !== undefined && rejected.objects[r.obj]?.kind === 'math').map((r) => (rejected.objects[r.obj!] as { tex: string }).tex);
    expect(eq).toEqual(['x=']);
  });
});
