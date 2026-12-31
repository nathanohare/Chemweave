// @vitest-environment jsdom
//
// Small faults of OpenDocument and Word files, equations and the reference library left from earlier batches.
// OpenDocument elements as the OpenDocument 1.3 standard (OASIS, part 3) defines them.

import { expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { newDocument, type DocText } from '../src/document/document';
import { sectionsOf } from '../src/document/sections';
import { ODT_PAGE_NOTE, readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { layoutMath, mathText, ommlToTex, toOmml } from '../src/document/math';
import { eqFieldTex } from '../src/io/eq-field';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { readRtf, writeRtf } from '../src/io/rtf';
import { emptyLibrary, libraryText, parseLibrary, type LibReference } from '../src/library/library';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { blankRef } from '../src/document/references';
import { bulletIn, listMarkers } from '../src/text/paragraphs';
import * as rt from '../src/richtext';

const NS = `${'office style text table drawing:draw xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ')} xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"`;
const P = (s: string) => `<text:p>${s}</text:p>`;
function odt(body: string, auto = '', columns = ''): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS}><office:automatic-styles><style:page-layout style:name="pl"><style:page-layout-properties fo:page-width="600pt" fo:page-height="800pt">${columns}</style:page-layout-properties></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pl"/></office:master-styles></office:document-styles>`;
  return zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ['styles.xml', strToU8(styles), true]]);
}
const section = (name: string, inner: string) => `<text:section text:style-name="${name}" text:name="S">${inner}</text:section>`;
const cols = (name: string, n: number, gap = 20) => `<style:style style:name="${name}" style:family="section"><style:section-properties><style:columns fo:column-count="${n}" fo:column-gap="${gap}pt"/></style:section-properties></style:style>`;
const shape = (d: DocText) => sectionsOf(d).map((s) => [s.first, s.end, s.page.cols ?? 1, s.page.cols ? s.page.colGap : 0, s.kind]);

const t0 = (): DocText => ({ ...newDocument(), runs: [{ text: 'Title\none\ntwo' }], paras: [{}, { section: { kind: 'continuous', page: { ...newDocument().page, cols: 2, colGap: 30 } } }, {}] });

// (style:section-properties 17.11 and style:columns 17.12)
it('the columns of a section in an OpenDocument file are read, and saved again', async () => {
  const { doc } = readOdt(odt(P('Title') + section('Two', P('one') + P('two')) + P('after'), cols('Two', 2)));
  const was = [[0, 1, 1, 0, 'nextPage'], [1, 3, 2, 20, 'continuous'], [3, 4, 1, 0, 'continuous']];
  expect(shape(doc)).toEqual(was);
  const said: string[] = [], file = await writeOdt(doc, { warn: (s) => said.push(s) }), again = readOdt(file).doc;
  expect(shape(again)).toEqual(was);
  expect(rt.plainText(again.runs)).toBe(rt.plainText(doc.runs));
  expect(said).not.toContain(ODT_PAGE_NOTE);
  // (a section the text starts with, one in it with columns of its own, and one on a page that has columns)
  const first = readOdt(odt(section('Two', P('one') + section('Three', P('in it'))) + P('after'), cols('Two', 2) + cols('Three', 3))).doc;
  expect(shape(first)).toEqual([[0, 2, 2, 20, 'nextPage'], [2, 3, 1, 0, 'continuous']]);
  const kept = await writeOdt(first);
  expect(shape(readOdt(kept).doc)).toEqual(shape(first));
  expect(strFromU8(unzipSync(kept)['styles.xml'])).not.toContain('column-count');
  expect(shape(readOdt(odt(section('Two', P('one')) + P('after'), cols('Two', 3), '<style:columns fo:column-count="2" fo:column-gap="9pt"/>')).doc)).toEqual([[0, 2, 2, 9, 'nextPage']]);
  // (the page numbers of the document go on through them, i, ii, iii; its first page's header is not theirs)
  const roman: DocText = { ...t0(), numFormat: 'lowerRoman', hf: { ...newDocument().hf, numbers: 'footer-center', onFirst: false } };
  const parts = sectionsOf(readOdt(await writeOdt(roman)).doc);
  expect(parts.map((s) => [s.format, s.index ? s.hf.onFirst : false])).toEqual([['lowerRoman', false], ['lowerRoman', true]]);
  // (a document whose text has columns to its end)
  expect(shape(readOdt(await writeOdt(t0())).doc)).toEqual([[0, 1, 1, 0, 'nextPage'], [1, 3, 2, 30, 'continuous']]);
});

it('the signs between the numbers of a list\'s levels are read from an OpenDocument file', async () => {
  const lv = (n: number, more = '') => `<text:list-level-style-number text:level="${n}" style:num-suffix=")" style:num-format="1" text:display-levels="${n}" ${more}/>`;
  const list = (more: string) => readOdt(odt(`<text:list text:style-name="L"><text:list-item>${P('a')}<text:list><text:list-item>${P('b')}</text:list-item></text:list></text:list-item></text:list>`, `<text:list-style style:name="L">${lv(1)}${lv(2, more)}</text:list-style>`)).doc;
  const doc = list('loext:num-list-format="%1%-%2%)"');
  expect(listMarkers(doc.paras)).toEqual(['1)', '1-1)']);
  expect(listMarkers(readOdt(await writeOdt(doc)).doc.paras)).toEqual(['1)', '1-1)']);
  // (one that says nothing of its own number, or names a level below, is not a label)
  for (const odd of ['%1%-', '%2%-%5%', '100 % %2%']) expect(listMarkers(list(`loext:num-list-format="${odd}"`).paras)).toEqual(['1)', '1.1)']);
});

// (EQ \\x: ECMA-376 part 1, 17.16.5.17; a border box, m:borderBox: 22.1.2.11)
it('an equation field with a border on all sides, and a border box of Word, are an equation in a box', () => {
  const tex = eqFieldTex('EQ \\x(5)');
  expect([tex, eqFieldTex('EQ \\x\\to\\bo\\le\\ri(5)'), eqFieldTex('EQ \\x\\to(5)'), eqFieldTex('EQ \\x()')]).toEqual(['\\boxed{\\text{5}}', '\\boxed{\\text{5}}', '\\overline{\\text{5}}', '']);
  expect(mathText(tex)).toBe('5');
  const measure = (t: string, size: number) => t.length * size * 0.5;
  const plain = layoutMath('\\text{5}', 10, 'serif', measure as never), boxed = layoutMath(tex, 10, 'serif', measure as never);
  expect([boxed.w > plain.w, boxed.ascent > plain.ascent, boxed.descent > plain.descent]).toEqual([true, true, true]);
  // (its four sides, closed)
  expect(boxed.items.some((i) => i.k === 'path' && i.d.length === 5 && i.d[4][0] === 'Z')).toBe(true);
  const M = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
  const back = (omml: string) => ommlToTex(new DOMParser().parseFromString(`<m:oMath ${M}>${omml}</m:oMath>`, 'application/xml').documentElement).replace(/\s/g, '');
  expect(toOmml('\\boxed{x}')).toContain('<m:borderBox><m:e>');
  expect(back(toOmml('\\boxed{x}').replace(/^<m:oMath[^>]*>|<\/m:oMath>$/g, ''))).toBe('\\boxed{x}');
  const run = '<m:e><m:r><m:t>x</m:t></m:r></m:e>';
  expect([back(`<m:borderBox><m:borderBoxPr><m:hideTop m:val="1"/></m:borderBoxPr>${run}</m:borderBox>`), back(`<m:borderBox><m:borderBoxPr><m:hideTop m:val="0"/></m:borderBoxPr>${run}</m:borderBox>`)]).toEqual(['x', '\\boxed{x}']);
});

it('a bullet of several characters is read whole from Word and Rich Text files', async () => {
  const t: DocText = { ...newDocument(), runs: [{ text: 'one\ntwo' }], paras: [{ list: 'bullet', bullet: '->' }, { list: 'bullet', bullet: '->' }] };
  expect(listMarkers((await readDocx(await writeDocx(t, {} as never))).doc.paras)).toEqual(['->', '->']);
  expect(listMarkers(readRtf(await writeRtf(t)).doc.paras)).toEqual(['->', '->']);
  expect(listMarkers(readOdt(await writeOdt(t)).doc.paras)).toEqual(['->', '->']);
  // (not signs that show nothing or turn the text round)
  expect(['»»', ' - ', '\u202e\u202e', 'a\u2028b', '--------------'].map((s) => bulletIn(s))).toEqual(['»»', '-', undefined, 'a', '-']);
});

it('a change made while the library is moved goes over a copy there from a computer whose clock is ahead', async () => {
  const ref = (title: string, modified: number): LibReference => ({ ...blankRef('article', 'r-1'), title, added: 1, modified });
  const place = (text: string | null) => {
    const p = { text, read: async () => p.text, write: async (x: string) => { p.text = x; }, readFile: async () => null, writeFile: async () => {}, removeFile: async () => {}, where: async () => 'Example Lab', filePath: async () => null };
    return p as typeof p & LibraryPlace;
  };
  const text = (title: string, at: number) => libraryText({ ...emptyLibrary(), references: [ref(title, at)] });
  const here = place(text('Old', 1)), there = place(text('There', Date.now() + 86_400_000));
  const lib = new Library(here, 1e6, 1e9);
  await lib.load();
  const read = there.read;
  // (it is changed while the copy there is first read)
  there.read = async () => { there.read = read; lib.change((l) => ({ ...l, references: [{ ...l.references[0], title: 'Changed here', modified: Date.now() }] })); return read(); };
  await lib.moveTo(there);
  expect(parseLibrary(there.text!).references.map((r) => r.title)).toEqual(['Changed here']);
  // (also one saved in the old place while the PDFs are copied, and its PDF is kept beside the one there)
  const pdf = (n: number) => new Uint8Array([37, 80, 68, 70, n]), withPdf = (title: string, at: number) => libraryText({ ...emptyLibrary(), references: [{ ...ref(title, at), pdf: 'r-1.pdf' }] });
  const from = place(withPdf('Old', 1)), to = place(withPdf('There', Date.now() + 86_400_000)), files = new Map([['r-1.pdf', pdf(2)]]);
  from.readFile = async () => pdf(1);
  const slow = new Library(from, 1, 1e9);
  await slow.load();
  slow.change((l) => ({ ...l, references: [{ ...l.references[0], title: 'Changed here', modified: Date.now() }] }));
  to.readFile = async (name: string) => { await new Promise((r) => setTimeout(r, 30)); return files.get(name) ?? null; };
  to.writeFile = async (name: string, bytes: Uint8Array) => { files.set(name, bytes); };
  await slow.moveTo(to);
  const got = parseLibrary(to.text!).references[0];
  expect([got.title, files.get(got.pdf!), files.get('r-1.pdf')]).toEqual(['Changed here', pdf(1), pdf(2)]);
});

it('a list that goes on in a section with columns keeps the numbers of its levels in an OpenDocument file', async () => {
  const page = newDocument().page, n = (level = 0) => ({ list: 'number' as const, level, scheme: 'outline' });
  const make = (at: number, levels: number[]): DocText => ({ ...newDocument(), runs: [{ text: levels.map((_, i) => `s${i}`).join('\n') }], paras: levels.map((l, i) => ({ ...n(l), ...(i === at ? { section: { kind: 'continuous' as const, page: { ...page, cols: 2, colGap: 30 } } } : {}) })) });
  for (const levels of [[0, 0, 1, 1, 0], [0, 1, 1, 2, 2, 2, 1, 0], [0, 0, 2, 1]]) {
    for (let at = 1; at < levels.length; at++) {
      const doc = make(at, levels), again = readOdt(await writeOdt(doc)).doc;
      expect([at, listMarkers(again.paras)]).toEqual([at, listMarkers(doc.paras)]);
    }
  }
});

it('a power of a boxed fraction or sum has its brackets in the text of an equation', () => {
  expect(mathText('\\boxed{\\frac{6}{2}}^2')).toBe('((6)/(2))^2');
  expect(mathText('\\boxed{x^2}^3')).toBe(mathText('{x^2}^3'));
  expect(mathText('x^{\\boxed{2^3}}')).toBe(mathText('x^{2^3}'));
  expect(mathText('\\boxed{5}^2')).toBe('5^2');
});

// (text:bullet-char is one character, and style:num-suffix what comes after it: ODF 1.3 Part 3)
it('a bullet of more than one character is said once in an OpenDocument file', async () => {
  const doc: DocText = { ...newDocument(), runs: [{ text: 'one' }], paras: [{ list: 'bullet', bullet: '=>' }] };
  const file = await writeOdt(doc), xml = strFromU8(unzipSync(file)['styles.xml']);
  expect(xml).toMatch(/text:bullet-char="=" style:num-suffix="&gt;"/);
  expect(readOdt(file).doc.paras[0].bullet).toBe('=>');
});
