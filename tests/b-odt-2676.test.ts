// @vitest-environment jsdom
//
// Small faults of OpenDocument text files (.odt), coordinators #2676. Elements and attributes as the OpenDocument 1.3
// standard (OASIS, part 3) defines them. (no source needed for chemistry: the texts hold none)

import { describe, it, expect } from 'vitest';
import { strToU8 } from 'fflate';
import { newDocument, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { listMarkers, ownSchemeId } from '../src/text/paragraphs';
import * as rt from '../src/richtext';

const NS = `${'office style text table drawing:draw xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ')} xmlns:xlink="http://www.w3.org/1999/xlink"`;
interface Parts { auto?: string; styles?: string; layout?: string; header?: string }
function odt(body: string, p: Parts = {}): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${p.auto ?? ''}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const master = `<style:master-page style:name="Standard" style:page-layout-name="pl">${p.header ?? ''}</style:master-page>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS}><office:styles>${p.styles ?? ''}</office:styles><office:automatic-styles>${p.layout ?? ''}</office:automatic-styles><office:master-styles>${p.layout ? master : ''}</office:master-styles></office:document-styles>`;
  return zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ['styles.xml', strToU8(styles), true]]);
}
const N = runStyleOf(newDocument().styles.Normal);
const P = (s: string, style = '') => `<text:p${style ? ` text:style-name="${style}"` : ''}>${s}</text:p>`;
const para = (name: string, props: string, more = '') => `<style:style style:name="${name}" style:family="paragraph" ${more}><style:paragraph-properties ${props}/></style:style>`;
const tableStyle = (name: string, props: string) => `<style:style style:name="${name}" style:family="table"><style:table-properties ${props}/></style:style>`;
const table = (style = '', rows = ['cell']) => `<table:table${style ? ` table:style-name="${style}"` : ''}><table:table-column/>${rows.map((x) => `<table:table-row><table:table-cell>${x.startsWith('<') ? x : P(x)}</table:table-cell></table:table-row>`).join('')}</table:table>`;
const box = (words: string, page: number, more = '') => `<draw:frame text:anchor-type="page" text:anchor-page-number="${page}" svg:x="10pt" svg:y="10pt" svg:width="50pt" svg:height="20pt" ${more}><draw:text-box><text:p>${words}</text:p></draw:text-box></draw:frame>`;
const page = (cols = 1) => `<style:page-layout style:name="pl"><style:page-layout-properties fo:page-width="600pt" fo:page-height="800pt">${cols > 1 ? `<style:columns fo:column-count="${cols}" fo:column-gap="10pt"/>` : ''}</style:page-layout-properties></style:page-layout>`;
/** The words of the paragraph each text box is in, or what holds it there: "table" for one beside a table's place, "" for one alone. */
const boxesIn = (d: DocText) => {
  const lines = rt.plainText(d.runs).split('\n'); let p = 0;
  return d.runs.flatMap((r) => { p += r.text.split('\n').length - 1; const o = r.obj !== undefined ? d.objects[r.obj] : undefined; return o?.kind === 'textbox' ? [[rt.plainText(o.runs), lines[p].replace(/\ufffc/g, '')]] : []; });
};
const breaksOf = (d: DocText) => d.paras.map((p) => (p.section ? 'section' : p.pageBreak ? 'page' : '') + (p.colBreak ? 'column' : ''));

const auto = para('New', 'fo:break-before="page"') + para('Col', 'fo:break-before="column"') + para('AfterCol', 'fo:break-after="column"') + tableStyle('TCol', 'fo:break-before="column"') + tableStyle('TNew', 'fo:break-before="page"');
/** The style this program saves a table's title in. */
const titled = `<style:style style:name="Table_20_Title" style:display-name="Table Title" style:family="paragraph"/>`;

// (fo:break-before and fo:break-after: 20.184 and 20.185)
describe('column and page breaks of an .odt file', () => {
  it('a table with a title above it keeps the column break of its own style', () => {
    expect(breaksOf(readOdt(odt(P('one') + P('Yields', 'Table_20_Title') + table('TCol'), { auto, styles: titled })).doc)).toEqual(['', 'column']);
  });
  it('a paragraph that starts a page starts no new column as well', () => {
    expect(breaksOf(readOdt(odt(P('one', 'AfterCol') + P('two', 'New') + P('three'), { auto })).doc)).toEqual(['', 'page', '']);
  });
});

// (text:anchor-page-number, 19.873; draw:a, 10.4.12)
describe('a text box on a page of an .odt file', () => {
  it('is on that page where its link holds something else before it', () => {
    const { doc } = readOdt(odt(`<draw:a xlink:href="https://example.org/"><office:event-listeners/>${box('second', 2)}</draw:a>${P('one')}${P('two', 'New')}`, { auto }));
    expect(boxesIn(doc)).toEqual([['second', 'two']]);
  });
  it('is on that page after a table of contents that starts one or goes over several', () => {
    const toc = (style: string, more = '') => `<text:table-of-content text:name="C"><text:table-of-content-source text:outline-level="1"><text:table-of-content-entry-template text:outline-level="1"><text:index-entry-text/><text:index-entry-page-number/></text:table-of-content-entry-template></text:table-of-content-source><text:index-body><text:p text:style-name="${style}">Intro<text:tab/>1</text:p>${more}</text:index-body></text:table-of-content>`;
    const h = '<text:h text:outline-level="1">Intro</text:h>';
    expect(boxesIn(readOdt(odt(box('third', 3) + P('one') + toc('New') + h + P('three', 'New') + P('four', 'New'), { auto })).doc)).toEqual([['third', 'three']]);
    // (alone on its page: in a line of its own before it)
    const over = (inner: string) => boxesIn(readOdt(odt(inner, { auto })).doc);
    expect(over(box('second', 2) + P('one') + toc('', '<text:soft-page-break/>') + h + P('three', 'New'))).toEqual([['second', 'Intro']]);
    expect(over(box('second', 2) + P('one') + toc('New') + P('three', 'New') + h)).toEqual([['second', '']]);
    // (the first thing in the text starts no other page)
    expect(over(box('second', 2) + toc('New') + h + P('two', 'New'))).toEqual([['second', 'two']]);
  });
  it('is on that page where a column break in the last column starts it', () => {
    // (pages as LibreOffice 24.2 lays them out: a column break on a page of one column does nothing, and neither break has a soft one with it)
    const body = box('second', 2) + P('one') + P('two', 'Col') + P('three', 'Col') + P('four', 'New'), on = (x: string, cols: number) => boxesIn(readOdt(odt(x, { auto, layout: page(cols) })).doc);
    expect(on(body, 2)).toEqual([['second', 'three']]);
    expect(on(body, 1)).toEqual([['second', 'four']]);
    expect(on(body, 6)).toEqual([['second', 'four']]);
    // (nor does one in a section, which has columns of its own)
    expect(on(box('second', 2) + P('one') + `<text:section text:name="s">${P('two', 'Col')}${P('three', 'Col')}</text:section>` + P('four', 'New'), 2)).toEqual([['second', 'four']]);
    // (not counted twice where the file says too that the page ends there)
    for (const two of [`<text:soft-page-break/>${P('two', 'New')}`, P('<text:soft-page-break/>two', 'New')]) expect(on(box('third', 3) + P('one') + two + P('three', 'New'), 1), two).toEqual([['third', 'three']]);
  });
  it('is on that page where a table is all there is on it', () => {
    const { doc } = readOdt(odt(box('second', 2) + P('one') + table('TNew') + P('three', 'New'), { auto }));
    expect(boxesIn(doc)).toEqual([['second', '']]);
    expect(breaksOf(doc)).toEqual(['', 'page', '', 'page']);
    // (also where the next page is said some other way)
    const list = `<text:list><text:list-item>${P('three', 'New')}</text:list-item></text:list>`;
    for (const after of [P('<text:soft-page-break/>three'), list, `<text:section text:name="s">${P('three', 'New')}</text:section>`, P('Yields', 'Table_20_Title') + table('TNew')]) expect(boxesIn(readOdt(odt(box('second', 2) + P('one') + table('TNew') + after, { auto, styles: titled })).doc), after).toEqual([['second', '']]);
    // (its line takes no room above the table; and there is none where text on the page can hold it)
    expect(doc.paras[1]).toMatchObject({ linePt: 1, lineRule: 'exact' });
    expect(boxesIn(readOdt(odt(box('second', 2) + P('one') + table('TNew') + P('two'), { auto })).doc)).toEqual([['second', 'two']]);
  });
  it('is on that page where a page ends right after a table, or between it and its title or notes', () => {
    const SB = '<text:soft-page-break/>', T = P('Yields', 'Table_20_Title'), N = P('a. Isolated.', 'Table_20_Notes');
    const on = (n: number, x: string) => boxesIn(readOdt(odt(box('b', n) + x, { auto, styles: titled })).doc);
    expect(on(2, P('one') + table() + SB + P('two') + P('three', 'New'))).toEqual([['b', 'two']]);
    expect(on(3, P('one') + table() + SB + P('two') + P('three', 'New'))).toEqual([['b', 'three']]);
    expect(on(3, P('one') + table() + table() + SB + P('end') + P('three', 'New'))).toEqual([['b', 'three']]);
    for (const x of [T + SB + table() + P('two'), table() + SB + N + P('two'), T + table() + N + SB + P('two')]) {
      expect(on(2, P('one') + x + P('three', 'New')), x).toEqual([['b', 'two']]);
      expect(on(3, P('one') + x + P('three', 'New')), x).toEqual([['b', 'three']]);
    }
  });
  it('is over and under the others as the file says, also where it does not say it of one', () => {
    const { doc } = readOdt(odt(box('low', 1, 'draw:z-index="1"') + box('none', 1) + box('top', 1, 'draw:z-index="5"') + box('middle', 1, 'draw:z-index="3"') + P('one')));
    const z = Object.values(doc.objects).flatMap((o) => (o.kind === 'textbox' ? [[rt.plainText(o.runs), o.float?.z] as [string, number]] : [])).sort((a, b) => a[1] - b[1]);
    expect(z.map(([name]) => name)).toEqual(['low', 'none', 'middle', 'top']);
  });
  it('stays in the order of the file with thousands of others, each on a page of its own', () => {
    const n = 4000, { doc } = readOdt(odt(Array.from({ length: n }, (_, i) => box(`b${n - i}`, n - i)).join('') + Array.from({ length: n }, (_, i) => P(`p${i + 1}`, 'New')).join(''), { auto }));
    expect(boxesIn(doc).every(([b, p]) => b.slice(1) === p.slice(1))).toBe(true);
  });
});

// (text:display-levels, 19.797; text:outline-level-style, 16.35)
describe('numbers of an .odt file that show those of the levels above', () => {
  const h = (n: number, s: string) => `<text:h text:outline-level="${n}">${s}</text:h>`;
  const level = (n: number, shown = 1) => `<text:outline-level-style text:level="${n}" style:num-format="1" style:num-suffix="." text:display-levels="${shown}"/>`;
  it('keep the heading above when the file says nothing of a level between', async () => {
    const { doc } = readOdt(odt(h(1, 'A') + h(1, 'B') + h(3, 'C'), { styles: `<text:outline-style style:name="Outline">${level(1)}${level(3, 3)}</text:outline-style>` }));
    const was = listMarkers(doc.paras);
    expect(was[2]).toBe('2.1.');
    expect(listMarkers(readOdt(await writeOdt(doc)).doc.paras)).toEqual(was);
  });
  it('pass over a level that is only words', async () => {
    const item = (s: string, inner = '') => `<text:list-item>${s ? P(s) : ''}${inner ? `<text:list>${inner}</text:list>` : ''}</text:list-item>`;
    const lv = (n: number, fmt: string, prefix: string, shown = 1) => `<text:list-level-style-number text:level="${n}" style:num-prefix="${prefix}" style:num-format="${fmt}" text:display-levels="${shown}"/>`;
    const styles = `<text:list-style style:name="L">${lv(1, '1', '')}${lv(2, '', 'Part')}${lv(3, '1', '', 3)}</text:list-style>`;
    const markers = (l3: string) => listMarkers(readOdt(odt(`<text:list text:style-name="L">${item('a', item('b', item('c') + item('d')))}</text:list>`, { styles: styles.replace(lv(3, '1', '', 3), l3) })).doc.paras);
    expect(markers(lv(3, '1', '', 3))).toEqual(['1', 'Part', '1.1', '1.2']);
    // (LibreOffice 24.2 names that level in its own format too, and passes over it)
    expect(markers(lv(3, '1', '', 3).replace('/>', ' xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0" loext:num-list-format="%1%.%2%.%3%"/>'))).toEqual(['1', 'Part', '1.1', '1.2']);
    // (also after it is saved here, and where the list's own numbers do show that level)
    for (const third of ['%1.%3)', '%1.%2.%3)']) {
      const scheme = ownSchemeId([{ fmt: 'decimal', text: '%1.' }, { fmt: 'decimal', text: 'Part' }, { fmt: 'decimal', text: third }])!;
      const t: DocText = { ...newDocument(), runs: [{ ...N, text: 'a\nb\nc' }], paras: [0, 1, 2].map((l) => ({ list: 'number', level: l, scheme })) };
      expect(listMarkers(readOdt(await writeOdt(t)).doc.paras), third).toEqual(listMarkers(t.paras));
    }
  });
});

// (text:sequence and text:sequence-ref, 7.4 and 7.7.8)
describe('a reference to a caption in an .odt file', () => {
  const ref = (inner: string) => `<text:sequence-ref text:ref-name="none" text:reference-format="category-and-value">${inner}</text:sequence-ref>`;
  const seq = (n: number) => `<text:sequence text:name="Figure" text:formula="ooow:Figure+1" style:num-format="1">${n}</text:sequence>`;
  it('is no caption itself: the one after it keeps its number, however the reference is shown', () => {
    for (const as of ['category-and-value', 'text', 'page']) {
      const { doc } = readOdt(odt(P(`See ${ref(`Figure ${seq(1)}<text:bookmark text:name="inside"/>`).replace('category-and-value', as)}`) + P(`Figure ${seq(1)}`)));
      expect(Object.values(doc.objects).map((o: DocObject) => o.kind), as).toEqual(['seq']);
      expect(rt.plainText(doc.runs).split('\n'), as).toEqual(['See Figure 1', 'Figure \ufffc']);
      // (a bookmark in it is the paragraph's: links go there)
      expect(doc.paras[0].marks, as).toEqual(['inside']);
    }
  });
  it('gives no link to words whose own link can not be opened', () => {
    const { doc } = readOdt(odt(P(`<text:a xlink:href="https://example.org/">${ref('<text:a xlink:href="javascript:alert(1)">Figure</text:a> 7')}</text:a>`)));
    expect(doc.runs.filter((r) => r.text.trim()).map((r) => [r.text, r.link])).toEqual([['Figure', undefined], [' 7', 'https://example.org/']]);
  });
  it('with a line break in it leaves the paragraphs after it as they are', () => {
    const { doc } = readOdt(odt(P(`See ${ref('Figure<text:line-break/>7')}`) + P('two', 'New') + P('three'), { auto }));
    expect(rt.plainText(doc.runs)).toBe('See Figure 7\ntwo\nthree');
    expect(breaksOf(doc)).toEqual(['', 'page', '']);
  });
});

describe('the header of an .odt file', () => {
  it('has the room its text takes where the text’s size is a percentage', () => {
    const fallback = (v: string) => `<style:default-style style:family="paragraph"><style:text-properties fo:font-size="${v}"/></style:default-style>`;
    const layout = '<style:page-layout style:name="pl"><style:page-layout-properties fo:page-width="600pt" fo:page-height="800pt" fo:margin-top="50pt"/><style:header-style><style:header-footer-properties fo:min-height="0pt"/></style:header-style></style:page-layout>';
    const top = (v: string) => readOdt(odt(P('x'), { styles: fallback(v), layout, header: `<style:header>${P('Notes')}</style:header>` })).doc.page.top;
    const size = readOdt(odt(P('x'), { styles: fallback('300%') })).doc.runs[0].size!;
    expect(top('300%')).toBeCloseTo(50 + 1.15 * size, 1);
    expect(top('300%')).toBeCloseTo(top(`${size}pt`), 1);
  });
});

describe('a table of contents of an .odt file', () => {
  it('keeps the index entries after a bookmark with no name', () => {
    const { doc } = readOdt(odt(`<text:table-of-content text:name="C"><text:table-of-content-source text:outline-level="1"/><text:index-body><text:p><text:bookmark text:name=""/><text:alphabetical-index-mark text:string-value="amine"/>Intro<text:tab/>1</text:p></text:index-body></text:table-of-content><text:h text:outline-level="1">Intro</text:h>`));
    expect(Object.values(doc.objects).map((o) => o.kind)).toEqual(['toc']);
    expect(doc.paras[0].xe).toEqual([{ main: 'amine' }]);
  });
});
