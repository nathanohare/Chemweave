// @vitest-environment jsdom
//
// OpenDocument text files (.odt), what was left of coordinators #2227. One describe for each line of the change file. Elements and attributes as the OpenDocument 1.3 standard
// (OASIS, part 3) defines them.
// (no source needed for chemistry: the texts hold none)

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8, strToU8, zlibSync } from 'fflate';
import { newDocument, runStyleOf, type DocText } from '../src/document/document';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { listMarkers, ownSchemeId } from '../src/text/paragraphs';
import * as rt from '../src/richtext';
import { blankRef } from '../src/document/references';
import type { ParaStyle, TableData, TextRun } from '../src/model';

const NS = 'office style text table drawing:draw xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ') + ' xmlns:xlink="http://www.w3.org/1999/xlink"';
/** A black PNG of 300 by 300 pixels that says it has `perMetre` pixels a metre (pHYs, PNG 1.2, 4.2.4.2). */
function png(perMetre: number): Uint8Array {
  const be = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const crc = (b: number[]) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return be(~c >>> 0); };
  const chunk = (name: string, data: number[]) => { const b = [...strToU8(name), ...data]; return [...be(data.length), ...b, ...crc(b)]; };
  return Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be(300), ...be(300), 8, 2, 0, 0, 0]), ...chunk('pHYs', [...be(perMetre), ...be(perMetre), 1]), ...chunk('IDAT', [...zlibSync(new Uint8Array(300 * 901))]), ...chunk('IEND', [])]);
}
interface Parts { auto?: string; styles?: string; layout?: string; picture?: Uint8Array }
function odt(body: string, p: Parts = {}): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${p.auto ?? ''}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS}><office:styles>${p.styles ?? ''}</office:styles><office:automatic-styles>${p.layout ?? ''}</office:automatic-styles><office:master-styles>${p.layout ? '<style:master-page style:name="Standard" style:page-layout-name="pl"/>' : ''}</office:master-styles></office:document-styles>`;
  return zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ['styles.xml', strToU8(styles), true],
    ...(p.picture ? [['Pictures/a.png', p.picture, false] as [string, Uint8Array, boolean]] : []),
  ]);
}
const N = runStyleOf(newDocument().styles.Normal);
const cell = (text: string, more: Partial<TableData['rows'][0][0]> = {}) => ({ runs: [{ ...N, text }], ...more });
const P = (s: string, style = '') => `<text:p${style ? ` text:style-name="${style}"` : ''}>${s}</text:p>`;
const para = (name: string, props: string, more = '') => `<style:style style:name="${name}" style:family="paragraph" ${more}><style:paragraph-properties ${props}/></style:style>`;
const graphic = (name: string, props: string) => `<style:style style:name="${name}" style:family="graphic"><style:graphic-properties ${props}/></style:style>`;
const picture = (at: string) => `<draw:frame ${at} svg:width="36pt" svg:height="36pt"><draw:image xlink:href="Pictures/a.png"/></draw:frame>`;
const box = (at: string, words: string) => `<draw:frame ${at} svg:width="50pt" svg:height="20pt"><draw:text-box><text:p>${words}</text:p></draw:text-box></draw:frame>`;
const content = async (t: DocText) => strFromU8(unzipSync(await writeOdt(t))['content.xml']);
const lines = (d: DocText) => rt.plainText(d.runs).split('\n');
/** The paragraph (counted from 0) each figure of a document is in, with its place. */
const figures = (d: DocText) => { let p = 0; return d.runs.flatMap((r) => { p += r.text.split('\n').length - 1; const o = r.obj !== undefined ? d.objects[r.obj] : undefined; return o?.kind === 'picture' || o?.kind === 'textbox' ? [{ p, kind: o.kind, x: o.float?.x, y: o.float?.y, from: [o.float?.xFrom, o.float?.yFrom], link: r.link }] : []; }); };
/** A document of these paragraphs. */
const text = (ps: [string, ParaStyle?][]): DocText => ({ ...newDocument(), runs: ps.flatMap(([x], i): TextRun[] => [...(i ? [{ ...N, text: '\n' }] : []), { ...N, text: x }]), paras: ps.map(([, p]) => p ?? {}) });

// (ODF 1.3 part 3: draw:g, 10.3.15; text:anchor-type, 19.874)
describe('a group of figures in an .odt file', () => {
  const look = graphic('g', 'style:horizontal-rel="page" style:vertical-rel="page" style:wrap="run-through" style:run-through="foreground"') + graphic('h', 'style:wrap="run-through" style:run-through="background"');
  it('has its pictures where they were, on the page or by its paragraph', () => {
    const inside = picture('svg:x="100pt" svg:y="200pt"') + `<draw:g>${picture('svg:x="150pt" svg:y="210pt"')}</draw:g>` + box('svg:x="90pt" svg:y="240pt"', 'Label');
    const page = readOdt(odt(`<draw:g text:anchor-type="page" text:anchor-page-number="1" draw:style-name="g">${inside}</draw:g>${P('one')}`, { auto: look, picture: png(2835) }));
    expect(figures(page.doc).map((f) => [f.kind, f.x, f.y, ...f.from])).toEqual([['picture', 100, 200, 'page', 'page'], ['picture', 150, 210, 'page', 'page'], ['textbox', 90, 240, 'page', 'page']]);
    const by = readOdt(odt(P(`one<draw:g text:anchor-type="paragraph" draw:style-name="h">${picture('svg:x="10pt" svg:y="20pt"')}${picture('svg:x="60pt" svg:y="20pt"')}</draw:g>`), { auto: look, picture: png(2835) }));
    expect(figures(by.doc).map((f) => [f.kind, f.x, f.y, ...f.from])).toEqual([['picture', 10, 20, 'margin', 'para'], ['picture', 60, 20, 'margin', 'para']]);
    expect(Object.values(by.doc.objects).map((o) => o.kind === 'picture' && o.float?.wrap)).toEqual(['behind', 'behind']);
    // (one in the line of text keeps its pictures there)
    const line = readOdt(odt(P(`one<draw:g text:anchor-type="as-char">${picture('svg:x="10pt" svg:y="20pt"')}</draw:g>`), { picture: png(2835) }));
    expect(figures(line.doc).map((f) => f.x)).toEqual([undefined]);
    const words = readOdt(odt(P(`one<draw:g text:anchor-type="as-char">${box('svg:x="10pt" svg:y="20pt"', 'Label')}</draw:g>`)));
    expect(Object.values(words.doc.objects).map((o) => o.kind === 'textbox' && o.float?.inline)).toEqual([true]);
  });
});

describe('figures anchored to a later page of an .odt file', () => {
  const master = '<style:page-layout style:name="pl"><style:page-layout-properties fo:page-width="600pt" fo:page-height="800pt"/></style:page-layout>';
  const auto = para('New', 'fo:break-before="page"') + para('Again', 'style:page-number="1"', 'style:master-page-name="Standard"') + '<style:style style:name="T" style:family="table" style:master-page-name="Standard"><style:table-properties style:page-number="1"/></style:style>';
  const at = (n: number, words: string) => box(`text:anchor-type="page" text:anchor-page-number="${n}" svg:x="10pt" svg:y="10pt"`, words);
  it('are on that page when a link is round them', () => {
    const { doc } = readOdt(odt(`<draw:a xlink:href="https://example.org/">${at(3, 'third')}</draw:a>${P('one')}${P('two', 'New')}${P('three', 'New')}`, { auto, layout: master }));
    expect(figures(doc).map((f) => [f.p, f.link])).toEqual([[2, 'https://example.org/']]);
  });
  it('are on that page after page numbers that start again, at a paragraph or a table', () => {
    const table = '<table:table table:style-name="T"><table:table-column/><table:table-row><table:table-cell><text:p>cell</text:p></table:table-cell></table:table-row></table:table>';
    for (const two of [P('two', 'Again'), table]) {
      const { doc } = readOdt(odt(`${at(3, 'third')}${P('one')}${two}${P('three', 'New')}`, { auto, layout: master }));
      expect(figures(doc).map((f) => f.p), two).toEqual([2]);
    }
  });
});

describe('a link round shapes that has no address, or one that would run a script', () => {
  it('gives its shapes no link of another', () => {
    const { doc } = readOdt(odt(P(`<text:a xlink:href="https://example.org/"><draw:a xlink:href="javascript:alert(1)">${picture('text:anchor-type="as-char"')}</draw:a></text:a>`), { picture: png(2835) }));
    expect(doc.runs.filter((r) => r.obj !== undefined).map((r) => r.link)).toEqual([undefined]);
  });
});

// (ODF 1.3 part 3, 20.184 fo:break-before: "column")
describe('a column break in an .odt file', () => {
  it('is saved and opened again, before a paragraph and before a table', async () => {
    const t = text([['one'], ['two', { colBreak: true }], ['three']]);
    expect(readOdt(await writeOdt(t)).doc.paras.map((p) => !!p.colBreak)).toEqual([false, true, false]);
    const tb: DocText = { ...t, runs: [{ ...N, text: 'one\n' }, { ...N, obj: 1, text: '\uFFFC' }], paras: [{}, { colBreak: true }], objects: { 1: { kind: 'table', table: { cols: [80], lines: 'grid', rows: [[cell('a')]] } } } };
    expect(readOdt(await writeOdt(tb)).doc.paras.map((p) => !!p.colBreak)).toEqual([false, true]);
    // (a bibliography of its own: before its first entry only)
    const refs = ['r1', 'r2', 'r3'].map((id) => ({ ...blankRef(), id, title: id }));
    const bib = { ...t, references: refs, runs: [{ ...N, text: 'one' }, { ...N, obj: 1, text: '\uFFFC' }, { ...N, obj: 2, text: '\uFFFC' }, { ...N, text: '\n' }, { ...N, obj: 3, text: '\uFFFC' }], paras: [{}, { colBreak: true }], objects: { 1: { kind: 'cite', refs: ['r1', 'r2'] }, 2: { kind: 'cite', refs: ['r3'] }, 3: { kind: 'bib' } } } as unknown as DocText;
    expect(readOdt(await writeOdt(bib)).doc.paras.map((p) => !!p.colBreak)).toEqual([false, true, false, false]);
    // (a style can switch its parent's off)
    const auto = para('Col', 'fo:break-before="column"') + para('No', 'fo:break-before="auto"', 'style:parent-style-name="Col"');
    expect(readOdt(odt(P('one') + P('two', 'Col') + P('three', 'No'), { auto })).doc.paras.map((p) => !!p.colBreak)).toEqual([false, true, false]);
    // (or have the break after it)
    expect(readOdt(odt(P('one', 'After') + P('two'), { auto: para('After', 'fo:break-after="column"') })).doc.paras.map((p) => !!p.colBreak)).toEqual([false, true]);
  });
  it('is kept before a table of contents', async () => {
    const t: DocText = { ...text([['one'], [''], ['Intro', { style: 'Heading1' }]]), objects: { 1: { kind: 'toc', levels: 1 } } };
    t.runs = [{ ...N, text: 'one\n' }, { ...N, obj: 1, text: '\uFFFC' }, { ...N, text: '\nIntro' }];
    t.paras[1] = { colBreak: true };
    expect(readOdt(await writeOdt(t)).doc.paras.map((p) => !!p.colBreak)).toEqual([false, true, false]);
  });
});

describe('index entries on a table’s paragraph', () => {
  it('are saved to .odt', async () => {
    const t: DocText = { ...newDocument(), runs: [{ ...N, obj: 1, text: '\uFFFC' }], paras: [{ marks: ['here'], xe: [{ main: 'amine' }] }], objects: { 1: { kind: 'table', table: { cols: [80], lines: 'grid', rows: [[cell('a')]] } } } };
    const o = Object.values(readOdt(await writeOdt(t)).doc.objects).find((x) => x.kind === 'table');
    expect(o?.kind === 'table' && o.table.rows[0][0].paras?.[0]).toMatchObject({ marks: ['here'], xe: [{ main: 'amine' }] });
  });
});

const toc = (first: string, line = 'Intro') => `<text:table-of-content text:name="C"><text:table-of-content-source text:outline-level="1"><text:table-of-content-entry-template text:outline-level="1"><text:index-entry-text/><text:index-entry-page-number/></text:table-of-content-entry-template></text:table-of-content-source><text:index-body><text:p>${first}${line}<text:tab/>1</text:p></text:index-body></text:table-of-content><text:h text:outline-level="1">Intro</text:h>`;
describe('an index entry in the first line of a table of contents', () => {
  it('is kept: with live contents where it is before the words, else with the lines', () => {
    const mark = '<text:alphabetical-index-mark text:string-value="amine"/>';
    const live = readOdt(odt(toc(mark))).doc;
    expect(Object.values(live.objects).map((o) => o.kind)).toEqual(['toc']);
    expect(live.paras[0].xe).toEqual([{ main: 'amine' }]);
    const lined = readOdt(odt(toc('', `In${mark}tro`))).doc;
    expect(Object.values(lined.objects)).toEqual([]);
    expect(lined.paras[0].xe).toEqual([{ main: 'amine' }]);
    // (and is saved again)
    return content(live).then((x) => expect(x).toContain('text:string-value="amine"'));
  });
});

describe('a table of contents that lists more than the headings', () => {
  it('is said to be kept as text', () => {
    const got = readOdt(odt(toc('', 'Something else')));
    expect(lines(got.doc)[0]).toBe('Something else\t1');
    expect(got.warnings.join(' ')).toContain('table of contents was kept as the text it had');
    expect(readOdt(odt(toc(''))).warnings).toEqual([]);
    // (in a table's cell too, where none is live)
    expect(readOdt(odt(`<table:table><table:table-column/><table:table-row><table:table-cell>${toc('')}</table:table-cell></table:table-row></table:table>`)).warnings.join(' ')).toContain('does not update');
  });
});

describe('a reference to a caption that is opened as text', () => {
  it('keeps the bold and italic words in it', () => {
    const styles = '<style:style style:name="B" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>';
    const { doc } = readOdt(odt(P('See <text:sequence-ref text:ref-name="none" text:reference-format="category-and-value"><text:span text:style-name="B">Figure</text:span> 7</text:sequence-ref>.'), { auto: styles }));
    expect(rt.normalizeRuns(doc.runs).map((r) => [r.text, !!r.bold])).toEqual([['See ', false], ['Figure', true], [' 7.', false]]);
    // (in a link, all of it is in the link)
    const linked = readOdt(odt(P('<text:a xlink:href="https://example.org/"><text:sequence-ref text:ref-name="none" text:reference-format="category-and-value"><text:span text:style-name="B">Figure</text:span> 7</text:sequence-ref></text:a>'), { auto: styles })).doc;
    expect(linked.runs.map((r) => [r.text, r.link])).toEqual([['Figure', 'https://example.org/'], [' 7', 'https://example.org/']]);
    // (a row that repeats one of very many pieces is cut as one with all their looks is, not by its few words)
    const pieces = Array.from({ length: 2000 }, (_, n) => `<text:span${n % 2 ? ' text:style-name="B"' : ''}>x</text:span>`).join('');
    const { warnings } = readOdt(odt(`<table:table><table:table-column/><table:table-row table:number-rows-repeated="900"><table:table-cell>${P(`<text:sequence-ref text:ref-name="none" text:reference-format="category-and-value">${pieces}</text:sequence-ref>`)}</table:table-cell></table:table-row></table:table>`, { auto: styles }));
    expect(warnings.join(' ')).toContain('Tables holding too much text');
  });
});

describe('damaged or unusual sizes in the styles of an .odt file', () => {
  const size = (name: string, v: string, parent: string) => `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${parent}"><style:text-properties fo:font-size="${v}"/></style:style>`;
  it('count once each where styles are based on one another in a circle', () => {
    const { doc } = readOdt(odt(P('x', 'A'), { styles: size('A', '120%', 'B') + size('B', '100%', 'A') }));
    // 120% of 12 pt
    expect(doc.runs.find((r) => r.text === 'x')?.size).toBeCloseTo(14.4, 5);
  });
  it('are of the style’s own where the paragraphs’ default is a percentage too', () => {
    const fallback = '<style:default-style style:family="paragraph"><style:text-properties fo:font-size="200%"/></style:default-style>';
    const sizes = readOdt(odt(P('w') + P('x', 'A') + P('y', 'B') + P('z', 'C'), { styles: fallback + size('A', '150%', 'None') + size('B', '100%', 'None') + size('C', '10pt', 'A') })).doc;
    const of = (t: string) => sizes.runs.find((r) => r.text.includes(t))!.size!;
    expect([of('x') / of('w'), of('y') / of('w'), of('z')]).toEqual([1.5, 1, 10]);
  });
});

// (ODF 1.3 part 3, 19.797 text:display-levels: a level with no number of its own shows nothing)
describe('headings numbered with a level between that has no number', () => {
  it('keep the number of the level above it when saved and opened again', async () => {
    const level = (n: number, fmt: string, shown = 1) => `<text:outline-level-style text:level="${n}" style:num-format="${fmt}" style:num-suffix="${fmt ? '.' : ''}" text:display-levels="${shown}"/>`;
    const styles = `<text:outline-style style:name="Outline">${level(1, '1')}${level(2, '')}${level(3, '1', 3)}</text:outline-style>`;
    const h = (n: number, s: string) => `<text:h text:outline-level="${n}">${s}</text:h>`;
    const { doc } = readOdt(odt(h(1, 'A') + h(1, 'B') + h(3, 'C'), { styles }));
    const was = listMarkers(doc.paras);
    expect(was[2]).toMatch(/^2\..*1\.$/);
    expect(listMarkers(readOdt(await writeOdt(doc)).doc.paras)).toEqual(was);
  });
  it('and a list whose numbers show a level that is only words keeps them all', async () => {
    const scheme = ownSchemeId([{ fmt: 'decimal', text: '%1.' }, { fmt: 'decimal', text: 'Part' }, { fmt: 'decimal', text: '%1.%2.%3)' }])!;
    const t = text([['a', { list: 'number', scheme }], ['b', { list: 'number', level: 1, scheme }], ['c', { list: 'number', level: 2, scheme }], ['d', { list: 'number', level: 2, scheme }]]);
    expect(listMarkers(readOdt(await writeOdt(t)).doc.paras)).toEqual(['1.', 'Part', '1.1.1)', '1.1.2)']);
  });
});
