// @vitest-environment jsdom
//
// Whole-app review #1497: OpenDocument text (.odt). Elements and attributes as the OpenDocument 1.3
// standard (OASIS, part 3) defines them; the lengths a header's area has as LibreOffice 24.2 lays them out.

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8, strToU8 } from 'fflate';
import { floatOf, newDocument, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { floatingIds, stackOrder } from '../src/document/arrange';
import * as rt from '../src/richtext';
import { listMarkers, ownSchemeId, LIST_SCHEMES } from '../src/text/paragraphs';
import type { ParaStyle, TextRun } from '../src/model';

const PNG64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const NS = 'office style text table drawing:draw xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ') + ' xmlns:xlink="http://www.w3.org/1999/xlink"';

interface Parts { auto?: string; styles?: string; layout?: string; master?: string; settings?: string; meta?: string }
/** An .odt with this text, automatic styles (content.xml), named styles, page layout and master pages (styles.xml). */
function odt(body: string, p: Parts = {}): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${p.auto ?? ''}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS}><office:styles>${p.styles ?? ''}</office:styles><office:automatic-styles>${p.layout ?? ''}</office:automatic-styles><office:master-styles>${p.master ?? ''}</office:master-styles></office:document-styles>`;
  return zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ['styles.xml', strToU8(styles), true],
    ...(p.settings ? [['settings.xml', strToU8(p.settings), true] as [string, Uint8Array, boolean]] : []), ...(p.meta ? [['meta.xml', strToU8(p.meta), true] as [string, Uint8Array, boolean]] : []),
    ['Pictures/a.png', Uint8Array.from(atob(PNG64), (c) => c.charCodeAt(0)), false],
  ]);
}
const para = (name: string, props: string, attrs = '') => `<style:style style:name="${name}" style:family="paragraph" ${attrs}>${props}</style:style>`;
const N = runStyleOf(newDocument().styles.Normal);
const doc = (runs: TextRun[], paras: ParaStyle[], objects: DocText['objects'] = {}, more: Partial<DocText> = {}): DocText => ({ ...newDocument(), runs, paras, objects, ...more });
const parts = async (t: DocText) => { const f = unzipSync(await writeOdt(t)); return { content: strFromU8(f['content.xml']), styles: strFromU8(f['styles.xml']) }; };
const again = async (t: DocText) => readOdt(await writeOdt(t)).doc;
const lines = (d: DocText) => rt.plainText(d.runs).split('\n');
const objectOf = <K extends DocObject['kind']>(d: DocText, kind: K) => { const o = Object.values(d.objects).find((x) => x.kind === kind); if (!o) throw new Error(`no ${kind}`); return o as Extract<DocObject, { kind: K }>; };

describe('ODT indexes (V09-22)', () => {
  it('keeps the text of lists of tables, object indexes and user-defined indexes', () => {
    const index = (name: string, line: string) => `<text:${name} text:name="i"><text:${name}-source><text:index-title-template>Template</text:index-title-template></text:${name}-source><text:index-body><text:index-title text:name="h"><text:p>${line} title</text:p></text:index-title><text:p>${line} 1</text:p></text:index-body></text:${name}>`;
    const { doc: d } = readOdt(odt(index('table-index', 'Tables') + index('object-index', 'Objects') + index('user-index', 'Own') + '<text:p>After</text:p>'));
    expect(lines(d)).toEqual(['Tables title', 'Tables 1', 'Objects title', 'Objects 1', 'Own title', 'Own 1', 'After']);
  });
});

describe('ODT floating pictures (V09-23)', () => {
  const float = (f: Partial<NonNullable<Extract<DocObject, { kind: 'picture' }>['float']>>) => doc([{ ...N, obj: 1, text: '￼' }, { ...N, text: 'Beside' }], [{}], { 1: { kind: 'picture', src: `data:image/png;base64,${PNG64}`, w: 100, h: 60, float: { wrap: 'square', x: 0, y: 0, ...f } } });

  it('a picture that floats is saved placed on the page with its wrap, and opens so', async () => {
    const t = float({ x: 300, y: 12, name: 'Setup', gap: 5 });
    const { content } = await parts(t);
    const frame = /<draw:frame [^>]*draw:name="Setup"[^>]*>/.exec(content)![0];
    expect(frame).toContain('text:anchor-type="paragraph"');
    expect(frame).toContain('svg:x="300pt" svg:y="12pt"');
    const style = /draw:style-name="([^"]+)"/.exec(frame)![1];
    expect(content.split('<style:style ').find((x) => x.startsWith(`style:name="${style}"`))).toContain('style:wrap="biggest"');
    expect(objectOf(await again(t), 'picture').float).toMatchObject({ wrap: 'square', x: 300, y: 12, name: 'Setup', gap: 5 });
  });

  it('keeps each wrap, a side for the text, and a place lined up at the right margin or from the page', async () => {
    for (const f of [{ wrap: 'topBottom' }, { wrap: 'behind' }, { wrap: 'front' }, { wrap: 'square', side: 'left' }, { wrap: 'square', side: 'bothSides' }, { align: 'right' }, { xFrom: 'page', yFrom: 'page', x: 20, y: 30 }, { yFrom: 'margin', y: 40 }] as const) {
      expect(objectOf(await again(float(f)), 'picture').float).toMatchObject(f);
    }
  });

  it('a picture in the line of text stays in it', async () => {
    const t = float({});
    delete (t.objects[1] as { float?: unknown }).float;
    expect((await parts(t)).content).toContain('text:anchor-type="as-char"');
    expect(objectOf(await again(t), 'picture').float).toBeUndefined();
    // (while one anchored to its paragraph in another program's file floats: 19.874 text:anchor-type)
    const other = odt('<text:p><draw:frame text:anchor-type="char" svg:width="50pt" svg:height="40pt" svg:x="9pt" svg:y="8pt"><draw:image xlink:href="Pictures/a.png"/></draw:frame>x</text:p>');
    expect(objectOf(readOdt(other).doc, 'picture').float).toMatchObject({ x: 9, y: 8 });
  });

  it('a picture that floats in a table cell, header, note or text box is in the line there', () => {
    const pic = (at: string) => `<text:p><draw:frame draw:name="Logo" text:anchor-type="${at}" svg:x="300pt" svg:y="200pt" svg:width="50pt" svg:height="40pt"><draw:image xlink:href="Pictures/a.png"/></draw:frame>x</text:p>`;
    const table = `<table:table><table:table-column/><table:table-row><table:table-cell>${pic('paragraph')}</table:table-cell></table:table-row></table:table>`;
    const note = `<text:p>x<text:note text:note-class="footnote"><text:note-body>${pic('char')}</text:note-body></text:note></text:p>`;
    const box = `<text:p><draw:frame text:anchor-type="as-char" svg:width="90pt"><draw:text-box>${pic('paragraph')}</draw:text-box></draw:frame></text:p>`;
    for (const [body, more] of [[table, {}], [note, {}], [box, {}], ['<text:p>x</text:p>', { master: `<style:master-page style:name="Standard"><style:header>${pic('paragraph')}</style:header></style:master-page>` }]] as [string, Parts][]) {
      const p = objectOf(readOdt(odt(body, more)).doc, 'picture');
      expect(p.float).toBeUndefined();
      expect(p).toMatchObject({ w: 50, h: 40, wordPr: { name: 'Logo' } });
    }
    expect(objectOf(readOdt(odt(pic('paragraph'))).doc, 'picture').float).toMatchObject({ x: 300, y: 200 });
  });

  it('keeps which figure is over which, where it is not the order of the text', async () => {
    const o = (z?: number): DocObject => ({ kind: 'picture', src: `data:image/png;base64,${PNG64}`, w: 100, h: 60, float: { wrap: 'front', x: 0, y: 0, ...(z !== undefined ? { z } : {}) } });
    const t = (...zs: (number | undefined)[]) => doc([...zs.map((_, i) => ({ ...N, obj: i + 1, text: '￼' })), { ...N, text: 'x' }], [{}], Object.fromEntries(zs.map((z, i) => [i + 1, o(z)])));
    for (const zs of [[2, 0, 1], [5, undefined, -3], [undefined, undefined, undefined]]) {
      const was = t(...zs), back = await again(was);
      const place = (d: DocText) => { const ids = floatingIds(d); return stackOrder(d).map((id) => ids.indexOf(id)); };
      expect(place(back)).toEqual(place(was));
      // (none kept where it is the text's order)
      if (zs.every((z) => z === undefined)) expect(floatingIds(back).map((id) => floatOf(back.objects[id])?.z)).toEqual(zs);
    }
  });

  it('reads a picture centered between the margins at its place, and damaged places within a page\'s size', () => {
    const pic = (props: string, attrs = '') => objectOf(readOdt(odt(`<text:p><draw:frame draw:style-name="g" text:anchor-type="paragraph" svg:width="100pt" svg:height="40pt" ${attrs}><draw:image xlink:href="Pictures/a.png"/></draw:frame>x</text:p>`, { auto: `<style:style style:name="g" style:family="graphic"><style:graphic-properties ${props}/></style:style>` })).doc, 'picture').float!;
    // letter paper with 1 in margins: 468 pt between them
    expect(pic('style:horizontal-pos="center" style:horizontal-rel="paragraph" style:wrap="none"')).toMatchObject({ align: 'center', x: 184, wrap: 'topBottom' });
    const far = pic('style:wrap="nonsense" fo:margin-left="99999999in"', 'svg:x="99999999in" svg:y="-99999999in"');
    expect(Math.abs(far.x)).toBeLessThan(10000);
    expect(Math.abs(far.y)).toBeLessThan(10000);
    expect(far.gap).toBeLessThan(10000);
  });
});

describe('ODT page breaks (V09-27)', () => {
  const auto = para('M', '', 'style:master-page-name="Landscape"') + para('M0', '', 'style:parent-style-name="M" style:master-page-name=""') + para('MK', '', 'style:parent-style-name="M"')
    + para('A', '<style:paragraph-properties fo:break-after="page"/>') + '<style:style style:name="T" style:family="table" style:master-page-name="Standard"/><style:style style:name="TB" style:family="table"><style:table-properties fo:break-before="page"/></style:style>';
  const p = (style: string, text: string) => `<text:p text:style-name="${style}">${text}</text:p>`;
  const breaks = (body: string) => readOdt(odt(body, { auto })).doc.paras.map((x) => !!x.pageBreak);

  it('a paragraph whose style names a master page starts a new page, unless it is where the text starts', () => {
    expect(breaks(p('M', 'one') + p('x', 'two') + p('M', 'three') + p('MK', 'four'))).toEqual([false, false, true, true]);
    // (an empty name takes a parent style's away: 19.505)
    expect(breaks(p('x', 'one') + p('M0', 'two') + p('M', 'three'))).toEqual([false, false, true]);
  });

  it('a break after a paragraph starts the next one, or a table, on a new page', () => {
    const table = '<table:table><table:table-column/><table:table-row><table:table-cell><text:p>c</text:p></table:table-cell></table:table-row></table:table>';
    expect(breaks(p('A', 'one') + p('x', 'two') + p('A', 'three') + table)).toEqual([false, true, false, true]);
  });

  it('a table whose style breaks the page, or names a master page, starts a new page', () => {
    const table = (s: string) => `<table:table table:style-name="${s}"><table:table-column/><table:table-row><table:table-cell><text:p>c</text:p></table:table-cell></table:table-row></table:table>`;
    expect(breaks(p('x', 'one') + table('T') + p('x', 'two') + table('TB'))).toEqual([false, true, false, true]);
  });

  it('a table that starts a new page is saved so, with or without a title', async () => {
    for (const title of [undefined, [{ text: 'Table 1' }]]) {
      const t = doc([{ ...N, text: 'one\n' }, { ...N, obj: 1, text: '￼' }], [{}, { pageBreak: true }], { 1: { kind: 'table', table: { cols: [50], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'c' }] }]], ...(title ? { title } : {}) } } });
      const back = await again(t);
      expect(back.paras.map((x) => !!x.pageBreak)).toEqual([false, true]);
      expect(rt.plainText(objectOf(back, 'table').table.title ?? [])).toBe(title ? 'Table 1' : '');
    }
  });
});

describe('ODT paragraph settings saved as the document has them (V09-28)', () => {
  it('a left-aligned paragraph with no space after it is saved so, whatever its style has', async () => {
    // (Normal here is justified, with 8 pt after)
    const { content } = await parts(doc([{ ...N, text: 'Left' }], [{}]));
    const p1 = /<style:style style:name="P1"[^>]*><style:paragraph-properties ([^>]*)\/>/.exec(content)![1];
    expect(p1).toContain('fo:text-align="start"');
    expect(p1).toContain('fo:margin-bottom="0pt"');
    expect(p1).toContain('fo:line-height="100%"');
    expect((await again(doc([{ ...N, text: 'Left' }], [{}]))).paras[0].align).toBeUndefined();
  });

  it('a table cell\'s paragraph gets no space the cell doesn\'t have', async () => {
    const t = doc([{ ...N, obj: 1, text: '￼' }], [{}], { 1: { kind: 'table', table: { cols: [50], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'c' }] }]] } } });
    expect(objectOf(await again(t), 'table').table.rows[0][0].paras?.[0]?.spaceAfter ?? 0).toBe(0);
  });
});

describe('ODT tab stops, borders and shading (V09-30)', () => {
  const line = { style: 'single' as const, w: 1, color: '#0000ff' };
  const full: ParaStyle = {
    indent: 36, indentRight: 10, tabs: [{ pos: 72, kind: 'center' }, { pos: 200, kind: 'decimal', leader: 'hyphen' }, { pos: 300, kind: 'right', leader: 'dot' }, { pos: 400, kind: 'left', leader: 'underscore' }],
    border: { top: line, bottom: line, left: { style: 'double', w: 0.5, color: '#ff0000' }, right: { style: 'dashed', w: 2, color: '#000000' } }, shade: '#ffff00', keepLines: true,
  };

  it('keeps a paragraph\'s tab stops with their leaders, borders, shading and lines kept together', async () => {
    const back = await again(doc([{ ...N, text: 'a\tb' }], [full]));
    expect(back.paras[0]).toMatchObject(full);
  });

  it('keeps them in table cells, notes and text boxes', async () => {
    const own: ParaStyle = { tabs: [{ pos: 90, kind: 'right', leader: 'dot' }], shade: '#eeeeee' };
    const t = doc([{ ...N, obj: 1, text: '￼' }, { ...N, text: '\n' }, { ...N, obj: 2, text: '￼' }, { ...N, obj: 3, text: '￼' }], [{}, {}], {
      1: { kind: 'table', table: { cols: [50], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'c' }], paras: [own] }]] } },
      2: { kind: 'note', runs: [{ ...N, text: 'n' }], paras: [own] },
      3: { kind: 'textbox', runs: [{ ...N, text: 'b' }], paras: [own], w: 100, float: { wrap: 'square', x: 0, y: 0 } },
    });
    const back = await again(t);
    expect(objectOf(back, 'table').table.rows[0][0].paras?.[0]).toMatchObject(own);
    expect(objectOf(back, 'note').paras?.[0]).toMatchObject(own);
    expect(objectOf(back, 'textbox').paras?.[0]).toMatchObject(own);
  });

  it('measures tab stops from the paragraph\'s indent, or from the margin where the file\'s settings say so', () => {
    const auto = para('P', '<style:paragraph-properties fo:margin-left="20pt"><style:tab-stops><style:tab-stop style:position="100pt" style:type="right" style:leader-style="dotted" style:leader-text="."/></style:tab-stops></style:paragraph-properties>');
    const settings = '<office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"><config:config-item config:name="TabsRelativeToIndent" config:type="boolean">false</config:config-item></office:document-settings>';
    const body = '<text:p text:style-name="P">x</text:p>';
    expect(readOdt(odt(body, { auto })).doc.paras[0].tabs).toEqual([{ pos: 120, kind: 'right', leader: 'dot' }]);
    expect(readOdt(odt(body, { auto, settings })).doc.paras[0].tabs?.[0].pos).toBe(100);
  });

  it('keeps a right-to-left paragraph and the side its text is at', async () => {
    const t = doc([{ ...N, text: 'one\ntwo' }], [{ rtl: true }, { rtl: true, align: 'right' }]);
    // (its start, left here, is at the right of the page)
    expect((await parts(t)).content).toMatch(/fo:text-align="right"[^>]*style:writing-mode="rl-tb"/);
    expect((await again(t)).paras.map((p) => [p.rtl, p.align])).toEqual([[true, undefined], [true, 'right']]);
  });

  it('a right-to-left paragraph\'s indents and borders are at their own sides', async () => {
    // (the start indent is fo:margin-left there too, as LibreOffice 24.2 lays such a paragraph out; its borders are the page's left and right)
    const p: ParaStyle = { rtl: true, indent: 40, indentRight: 12, border: { right: line } };
    const { content } = await parts(doc([{ ...N, text: 'x' }], [p]));
    // (the right border and its room, 1 + 4 pt, are inside the start's margin)
    expect(content).toContain('fo:margin-left="35pt" fo:margin-right="12pt"');
    expect((await again(doc([{ ...N, text: 'x' }], [p]))).paras[0]).toMatchObject(p);
  });

  it('a line only between paragraphs is drawn between them', async () => {
    const between = { between: line };
    const t = doc([{ ...N, text: 'a\nb\nc\nd' }], [{ border: between }, { border: between }, { border: between }, {}]);
    const back = await again(t);
    expect(back.paras.map((p) => p.border?.top)).toEqual([undefined, line, line, undefined]);
    expect(back.paras.some((p) => p.border?.bottom)).toBe(false);
    // (the same in a table cell)
    const cell = doc([{ ...N, obj: 1, text: '￼' }], [{}], { 1: { kind: 'table', table: { cols: [50], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'a\nb' }], paras: [{ border: between }, { border: between }] }]] } } });
    expect(objectOf(await again(cell), 'table').table.rows[0][0].paras?.map((p) => p.border?.top)).toEqual([undefined, line]);
  });

  it('keeps damaged indents, spaces and tab stops within a page\'s size', () => {
    const far = 'fo:margin-left="1000000in" fo:margin-right="-1000000in" fo:text-indent="1000000in" fo:margin-top="1000000in" fo:margin-bottom="1000000in"';
    const auto = para('P', `<style:paragraph-properties ${far}><style:tab-stops><style:tab-stop style:position="1000000in"/></style:tab-stops></style:paragraph-properties>`);
    const p = readOdt(odt('<text:p text:style-name="P">x</text:p>', { auto })).doc.paras[0];
    for (const v of [p.indent, p.indentRight, p.firstLine, p.spaceBefore, p.spaceAfter, p.tabs?.[0].pos]) expect(Math.abs(v!)).toBeLessThanOrEqual(2 * 1584);
  });

  it('a style without a border takes its parent\'s away, and a side can have its own', () => {
    const auto = para('B', '<style:paragraph-properties fo:border="1pt solid #112233" fo:background-color="#ffff00"/>') + para('NB', '<style:paragraph-properties fo:border="none" fo:background-color="transparent"/>', 'style:parent-style-name="B"') + para('S', '<style:paragraph-properties fo:border-top="none"/>', 'style:parent-style-name="B"');
    const { doc: d } = readOdt(odt(['B', 'NB', 'S'].map((s) => `<text:p text:style-name="${s}">x</text:p>`).join(''), { auto }));
    expect(d.paras.map((p) => Object.keys(p.border ?? {}).sort().join())).toEqual(['bottom,left,right,top', '', 'bottom,left,right']);
    expect(d.paras.map((p) => p.shade)).toEqual(['#ffff00', undefined, '#ffff00']);
  });
});

describe('ODT list numbers and bullets (V09-31)', () => {
  const list = (style: string, items: string) => `<text:list text:style-name="${style}">${items}</text:list>`;
  const item = (t: string, more = '') => `<text:list-item><text:p>${t}</text:p>${more}</text:list-item>`;
  const L = '<text:list-style style:name="L"><text:list-level-style-number text:level="1" style:num-suffix=")" style:num-format="A"/><text:list-level-style-number text:level="2" style:num-prefix="(" style:num-suffix=")" style:num-format="i" text:display-levels="2"/><text:list-level-style-bullet text:level="3" text:bullet-char="✓"/></text:list-style>';
  const R = '<text:list-style style:name="R"><text:list-level-style-number text:level="1" style:num-suffix="." style:num-format="I"/></text:list-style>';
  const body = list('L', item('one', list('L', item('sub', list('L', item('deep'))))) + item('two')) + '<text:p>x</text:p>' + list('R', item('first') + item('second'));

  it('reads each level\'s number format, what is round it, the levels it shows, and its bullet', () => {
    const { doc: d } = readOdt(odt(body, { styles: L + R }));
    expect(listMarkers(d.paras)).toEqual(['A)', '(A.i)', '✓', 'B)', null, 'I.', 'II.']);
  });

  it('saves them so they open the same again', async () => {
    const { doc: d } = readOdt(odt(body, { styles: L + R }));
    expect(listMarkers((await again(d)).paras)).toEqual(['A)', '(A.i)', '✓', 'B)', null, 'I.', 'II.']);
    // (and a list of each of the library's schemes)
    for (const sc of LIST_SCHEMES) {
      const t = doc([{ ...N, text: 'a\nb\nc' }], [0, 1, 2].map((level) => ({ list: 'number' as const, level, ...(sc.id ? { scheme: sc.id } : {}) })));
      expect(listMarkers((await again(t)).paras)).toEqual(listMarkers(t.paras));
    }
  });

  it('saves lists of different bullets and numbers one after another each as its own', async () => {
    const own = ownSchemeId(LIST_SCHEMES[0].levels.map((l, i) => (i ? l : { fmt: 'upperRoman', text: '§%1' })))!;
    const paras: ParaStyle[] = [{ list: 'bullet', bullet: '★' }, { list: 'bullet' }, { list: 'number' }, { list: 'number', cont: true }, { list: 'number' }, { list: 'number', scheme: own }];
    const t = doc([{ ...N, text: paras.map((_, i) => `p${i}`).join('\n') }], paras);
    expect(listMarkers((await again(t)).paras)).toEqual(['★', '•', '1.', null, '2.', '§I']);
  });

  it('keeps a list\'s other levels where one label has a character the list can\'t hold', () => {
    const styles = '<text:list-style style:name="P"><text:list-level-style-number text:level="1" style:num-prefix="|" style:num-suffix="|" style:num-format="A"/><text:list-level-style-number text:level="2" style:num-suffix="&#9;)" style:num-format="I"/></text:list-style>';
    const { doc: d } = readOdt(odt(list('P', item('one', list('P', item('sub')))), { styles }));
    expect(listMarkers(d.paras)).toEqual(['¦A¦', 'I )']);
  });

  it('a list paragraph keeps its own indent past its level\'s', async () => {
    const back = await again(doc([{ ...N, text: 'a\nb\nc' }], [{ list: 'number' }, { list: 'number', indent: 20 }, { list: 'bullet', level: 1, indent: 9 }]));
    expect(back.paras.map((p) => p.indent)).toEqual([undefined, 20, 9]);
    // (a paragraph no further in than its level, as another program's list styles have, has none)
    const styles = '<text:list-style style:name="E"><text:list-level-style-number text:level="1" style:num-format="1"><style:list-level-properties><style:list-level-label-alignment fo:margin-left="36pt"/></style:list-level-properties></text:list-level-style-number></text:list-style>';
    for (const m of ['36pt', '10pt']) expect(readOdt(odt('<text:list text:style-name="E"><text:list-item><text:p text:style-name="Q">x</text:p></text:list-item></text:list>', { styles, auto: para('Q', `<style:paragraph-properties fo:margin-left="${m}"/>`) })).doc.paras[0].indent).toBeUndefined();
  });

  it('a label with levels joined otherwise than ODF can say is kept with what joined them, as LibreOffice writes it', async () => {
    const own = (text: string) => ownSchemeId(LIST_SCHEMES[0].levels.map((l, i) => (i === 1 ? { fmt: 'decimal' as const, text } : l)))!;
    for (const [text, shown] of [['%1-%2)', '1-1)'], ['(%1-%2)', '(1-1)'], ['Part %1, step %2:', 'Part 1, step 1:'], ['%1.%2.', '1.1.']]) {
      const t = doc([{ ...N, text: 'a\nb' }], [0, 1].map((level) => ({ list: 'number' as const, level, scheme: own(text) })));
      expect(listMarkers((await again(t)).paras)[1]).toBe(shown);
    }
  });

  it('a level with no number has none, and its paragraph keeps the level\'s indent', () => {
    const styles = '<text:list-style style:name="E"><text:list-level-style-number text:level="1" style:num-format=""><style:list-level-properties><style:list-level-label-alignment fo:margin-left="30pt"/></style:list-level-properties></text:list-level-style-number></text:list-style>';
    const { doc: d } = readOdt(odt(list('E', item('one')), { styles }));
    expect(d.paras[0].list).toBeUndefined();
    expect(d.paras[0].indent).toBe(30);
  });

  it('reads the Symbol font\'s bullet as the bullet it shows, and damaged labels as the usual ones', () => {
    const styles = '<text:list-style style:name="S"><text:list-level-style-bullet text:level="1" text:bullet-char="&#xF0FC;"/></text:list-style>'
      + `<text:list-style style:name="D"><text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="." style:num-prefix="%1${'x'.repeat(50000)}"/></text:list-style>`;
    const { doc: d } = readOdt(odt(list('S', item('a')) + list('D', item('b')), { styles }));
    expect(listMarkers(d.paras)).toEqual(['✓', '1.']);
  });
});

describe('ODT default style (V09-32)', () => {
  const styles = '<style:default-style style:family="paragraph"><style:paragraph-properties fo:margin-bottom="3pt"/><style:text-properties fo:color="#000000" fo:font-family="Liberation Serif" fo:font-size="12pt"/></style:default-style>' + para('S', '<style:text-properties fo:font-size="20pt"/>');

  it('text takes the file\'s default font, size and spacing where its styles don\'t say', () => {
    const { doc: d } = readOdt(odt('<text:p>plain</text:p><text:p text:style-name="S">big</text:p>', { styles }));
    expect(d.runs.find((r) => r.text.includes('plain'))).toMatchObject({ font: 'Liberation Serif', size: 12 });
    expect(d.runs.find((r) => r.text.includes('big'))).toMatchObject({ font: 'Liberation Serif', size: 20 });
    expect(d.paras.map((p) => p.spaceAfter)).toEqual([3, 3]);
    // (black by default is automatic color)
    expect(d.runs.some((r) => r.color)).toBe(false);
  });

  it('so does text in table cells and notes', () => {
    const body = '<table:table><table:table-column/><table:table-row><table:table-cell><text:p>c</text:p></table:table-cell></table:table-row></table:table><text:p>x<text:note text:note-class="footnote"><text:note-body><text:p>n</text:p></text:note-body></text:note></text:p>';
    const { doc: d } = readOdt(odt(body, { styles }));
    expect(objectOf(d, 'table').table.rows[0][0].runs[0]).toMatchObject({ font: 'Liberation Serif', size: 12 });
    expect(objectOf(d, 'note').runs[0]).toMatchObject({ font: 'Liberation Serif', size: 12 });
  });
});

describe('ODT text set back from its style (V09-35)', () => {
  it('a regular word in a bold, italic or colored heading stays regular', async () => {
    const d = newDocument();
    const H = { ...d.styles.Heading3, color: '#c00000' };
    const styles = { ...d.styles, Heading3: H };
    const plain = { font: H.font, size: H.size };
    const back = await again(doc([{ ...runStyleOf(H), text: 'Bold ' }, { ...plain, text: 'regular' }], [{ style: 'Heading3' }], {}, { styles }));
    expect(back.runs.find((r) => r.text === 'Bold ')).toMatchObject({ bold: true, italic: true, color: '#c00000' });
    const r = back.runs.find((x) => x.text === 'regular')!;
    expect([r.bold, r.italic, r.color]).toEqual([undefined, undefined, undefined]);
  });

  it('the same in a table cell and a footnote of a document whose Normal is bold, and in a heading that isn\'t', async () => {
    const d = newDocument();
    const styles = { ...d.styles, Normal: { ...d.styles.Normal, bold: true }, Heading1: { ...d.styles.Heading1, bold: false } };
    const t = doc([{ ...N, text: 'Head\n' }, { ...N, obj: 1, text: '￼' }, { ...N, text: '\nx' }, { ...N, obj: 2, text: '￼' }], [{ style: 'Heading1' }, {}, {}], {
      1: { kind: 'table', table: { cols: [50], head: 0, lines: 'grid', rows: [[{ runs: [{ ...N, text: 'c' }] }]] } }, 2: { kind: 'note', runs: [{ ...N, text: 'n' }] },
    }, { styles });
    const back = await again(t);
    // (the note's own mark has no look of its own to save)
    expect(back.runs.filter((r) => r.obj === undefined && r.text.trim()).map((r) => [r.text.trim(), r.bold])).toEqual([['Head', undefined], ['x', undefined]]);
    expect(objectOf(back, 'table').table.rows[0][0].runs[0].bold).toBeUndefined();
    expect(objectOf(back, 'note').runs[0].bold).toBeUndefined();
    expect((await parts(t)).styles).toMatch(/style:name="Heading_20_1"[^>]*><style:text-properties [^>]*fo:font-weight="normal"/);
  });
});

describe('ODT header and footer space (V09-39)', () => {
  const page = { ...newDocument().page, top: 90, header: 30, bottom: 80, footer: 25 };
  const layout = (props: string) => `<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="612pt" fo:page-height="792pt" fo:margin-top="36pt" fo:margin-bottom="72pt"/>${props}</style:page-layout>`;
  const master = (inner: string) => `<style:master-page style:name="Standard" style:page-layout-name="pm1">${inner}</style:master-page>`;
  const pageOf = (l: string, m: string) => readOdt(odt('<text:p>x</text:p>', { layout: layout(l), master: master(m) })).doc.page;

  it('saves the page\'s margin at the header, and the header\'s area down to where the text starts', async () => {
    const t = doc([{ ...N, text: 'x' }], [{}], {}, { page, hf: { ...newDocument().hf, header: ['Report', '', ''] } });
    const { styles } = await parts(t);
    expect(styles).toMatch(/<style:page-layout-properties [^>]*fo:margin-top="30pt" fo:margin-bottom="25pt"/);
    expect(styles).toContain('<style:header-style><style:header-footer-properties fo:min-height="60pt"/></style:header-style><style:footer-style><style:header-footer-properties fo:min-height="55pt"/></style:footer-style></style:page-layout>');
    expect((await again(t)).page).toMatchObject({ top: 90, header: 30, bottom: 80, footer: 25 });
  });

  it('a header only on the first page, or only on even pages, comes with an empty one for the others', async () => {
    // (style:header-left and style:header-first stand only after a style:header: ODF 1.3 schema, style:master-page)
    for (const [hf, tag] of [[{ firstPage: true, first: { header: ['Cover', '', ''], footer: ['', '', ''] } }, 'first'], [{ oddEven: true, even: { header: ['Even', '', ''], footer: ['', '', ''] } }, 'left']] as const) {
      const t = doc([{ ...N, text: 'x' }], [{}], {}, { page, hf: { ...newDocument().hf, ...structuredClone(hf) as Partial<DocText['hf']>, numbers: 'none' } });
      const { styles } = await parts(t);
      expect(styles).toContain(`<style:header><text:p/></style:header><style:header-${tag}>`);
      // (with nothing in any footer there is none)
      expect(styles).not.toContain('<style:footer');
      const back = await again(t);
      expect(back.hf).toMatchObject(hf);
      expect(back.page).toMatchObject({ top: 90, header: 30, bottom: 80 });
    }
    // (even pages that have nothing of their own are still said to differ)
    const none = { ...newDocument().hf, numbers: 'none' as const, oddEven: true, even: { header: ['', '', ''] as [string, string, string], footer: ['', '', ''] as [string, string, string] } };
    expect((await again(doc([{ ...N, text: 'x' }], [{}], {}, { page, hf: none }))).hf.oddEven).toBe(true);
  });

  it('a page with a footer alone has only the footer\'s area', async () => {
    const t = doc([{ ...N, text: 'x' }], [{}], {}, { page });
    const { styles } = await parts(t);
    expect(styles).not.toContain('header-style');
    expect(styles).toMatch(/fo:margin-top="90pt" fo:margin-bottom="25pt"/);
  });

  it('reads where the text starts below a header, as LibreOffice lays it out', () => {
    const area = (props: string) => `<style:header-style><style:header-footer-properties ${props}/></style:header-style>`;
    const head = '<style:header><text:p>Head</text:p></style:header>';
    // the area with its space, or the header's line (12 pt text, 13.8 pt tall) and the space, whichever is more
    expect(pageOf(area('fo:min-height="50pt" fo:margin-bottom="30pt"'), head)).toMatchObject({ top: 86, header: 36 });
    const small = pageOf(area('fo:min-height="0pt" fo:margin-bottom="30pt"'), head).top;
    expect(small).toBeGreaterThan(36 + 30 + 10);
    expect(small).toBeLessThan(36 + 30 + 18);
    // (no header on the page: its margin is where the text starts)
    expect(pageOf(area('fo:min-height="50pt"'), '').top).toBe(36);
    // (a damaged height leaves room for text)
    expect(pageOf(area('fo:min-height="99999in"'), head).top).toBeLessThanOrEqual(36 + 396);
  });
});
