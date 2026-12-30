// @vitest-environment jsdom
//
// Damaged and unusual Word and OpenDocument files, separators typed as several characters, form fields in a table's text
// box, a formula with @ that can't be split, and a deck made from a canvas whose theme colors were changed.
// no source needed: no chemistry values

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (_title: string, fields: { name: string; value?: string }[]) => ({ ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), value: 'Researcher' }),
}));

import { docMode } from './doc-mode-harness';
import { cellsWith } from './c-doc-sweep-2576-harness';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { protection } from '../src/document/protect';
import { revText } from '../src/document/revisions';
import { otherChar, tableToText, textToTable } from '../src/document/table-convert';
import { Doc, type Shape, type TableData, type TextRun } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readOdt, zipFiles } from '../src/io/odt';
import { readDocx } from '../src/io/docx';
import { fileFormula, needsDynamic } from '../src/sheet/array-formulas';
import { splitText } from '../src/sheet/data-tools';

const words = (t: { runs: { text: string }[] }) => t.runs.map((r) => r.text).join('');
const u8 = (s: string) => new Uint8Array(strToU8(s));
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';
const W = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`;
/** A Word file of these paragraphs (ECMA-376 part 1), with other parts beside them. */
const word = (body: string, parts: [type: string, name: string, xml: string][] = [], more: Record<string, string> = {}) => new Uint8Array(zipSync({
  '[Content_Types].xml': u8(`<Types xmlns="${PKG}/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>`),
  '_rels/.rels': u8(`<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/document.xml': u8(`<w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
  'word/_rels/document.xml.rels': u8(`<Relationships xmlns="${PKG}/relationships">${parts.map(([type, name], i) => `<Relationship Id="rP${i}" Type="${REL}/${type}" Target="${name}"/>`).join('')}</Relationships>`),
  ...Object.fromEntries(parts.map(([, name, xml]) => [`word/${name}`, u8(xml)])), ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, u8(v)])),
}));

describe('a Word file', () => {
  it('opens when the list of the links in its footnotes is damaged', async () => {
    const note = `<w:footnotes ${W}><w:footnote w:id="2"><w:p><w:hyperlink r:id="rId7"><w:r><w:t>a note</w:t></w:r></w:hyperlink></w:p></w:footnote></w:footnotes>`;
    const got = await readDocx(word('<w:p><w:r><w:t>Text</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>', [['footnotes', 'footnotes.xml', note]], { 'word/_rels/footnotes.xml.rels': '<Relationships><broken' }));
    expect(words(got.doc)).toContain('Text');
    const kept = Object.values(got.doc.objects).find((o) => o.kind === 'note') as { runs: TextRun[] };
    expect(words(kept)).toContain('a note');
    expect(got.warnings.join()).toMatch(/links and pictures/);
    // (a comment's too)
    const about = `<w:comments ${W}><w:comment w:id="1" w:author="Researcher"><w:p><w:hyperlink r:id="rId7"><w:r><w:rPr><w:b/></w:rPr><w:t>a comment</w:t></w:r></w:hyperlink></w:p></w:comment></w:comments>`;
    const two = await readDocx(word('<w:p><w:commentRangeStart w:id="1"/><w:r><w:t>Text</w:t></w:r><w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r></w:p>', [['comments', 'comments.xml', about]], { 'word/_rels/comments.xml.rels': '<Relationships><broken' }));
    expect(words(two.doc)).toContain('Text');
  });
  it('has no space, indent or tab larger than 22 inches', async () => {
    const ppr = '<w:tabs><w:tab w:val="left" w:pos="99999999"/></w:tabs><w:spacing w:before="99999999" w:after="2147483647"/><w:ind w:left="-99999999" w:right="99999999" w:firstLine="99999999"/>';
    const p = (await readDocx(word(`<w:p><w:pPr>${ppr}</w:pPr><w:r><w:t>x</w:t></w:r></w:p>`))).doc.paras[0];
    const all = [p.spaceBefore, p.spaceAfter, p.indent, p.right, p.firstLine, ...(p.tabs ?? []).map((t) => t.pos)].map((v) => Math.abs(v ?? 0));
    expect(Math.max(...all)).toBe(1584);
    expect(all.filter((v) => v === 1584).length).toBeGreaterThan(3);
  });
  it('with a style called constructor or toString has that style as it is', async () => {
    for (const id of ['constructor', 'toString', 'valueOf']) {
      const styles = `<w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:rPr><w:b/></w:rPr></w:style></w:styles>`;
      const { doc } = await readDocx(word(`<w:p><w:pPr><w:pStyle w:val="${id}"/></w:pPr><w:r><w:t>One</w:t></w:r></w:p>`, [['styles', 'styles.xml', styles]]));
      expect(doc.styles[doc.paras[0].style ?? '']?.name).toBe(id);
    }
  });
});

describe('the header of an OpenDocument file', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
  /** Where the text starts, with this in the header and the page's margin 36 pt. */
  const top = (head: string, auto = '') => {
    const styles = `<office:document-styles ${NS}><office:automatic-styles>${auto}<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="612pt" fo:page-height="792pt" fo:margin-top="36pt" fo:margin-bottom="72pt"/><style:header-style><style:header-footer-properties fo:min-height="0pt"/></style:header-style></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"><style:header>${head}</style:header></style:master-page></office:master-styles></office:document-styles>`;
    const content = `<office:document-content ${NS}><office:body><office:text><text:p>x</text:p></office:text></office:body></office:document-content>`;
    return readOdt(zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ['styles.xml', strToU8(styles), true]])).doc.page.top;
  };
  it('is as tall as a picture in its line, and as its table with the room in its cells and its rows\' own heights', () => {
    const line = top('<text:p>Head</text:p>') - 36;
    expect(top('<text:p><draw:frame text:anchor-type="as-char" svg:width="80pt" svg:height="70pt"><draw:image/></draw:frame></text:p>')).toBe(36 + 70);
    // (one placed on the page beside the text takes no room in the line)
    expect(top('<text:p>Head<draw:frame text:anchor-type="paragraph" svg:width="80pt" svg:height="70pt"><draw:image/></draw:frame></text:p>') - 36).toBe(line);
    // (nor what is in a box beside the text; and a link round the picture is in the line)
    expect(top('<text:p>Head<draw:frame text:anchor-type="paragraph" svg:height="10pt"><draw:text-box><text:p><draw:frame text:anchor-type="as-char" svg:height="70pt"><draw:image/></draw:frame></text:p></draw:text-box></draw:frame></text:p>') - 36).toBe(line);
    expect(top('<text:p><text:span>a</text:span><draw:a><draw:frame text:anchor-type="as-char" svg:height="70pt"><draw:image/></draw:frame></draw:a></text:p>')).toBe(36 + 70);
    // (25 rows, however they are written)
    const row = '<table:table-row><table:table-cell><text:p>Head</text:p></table:table-cell></table:table-row>';
    for (const rows of [row.repeat(25), row.replace('<table:table-row', '<table:table-row table:number-rows-repeated="25"')]) expect(top(`<table:table>${rows}</table:table>`)).toBeCloseTo(36 + 25 * line, 1);
    // (time does not grow with the square of the pictures)
    const start = performance.now();
    top(`<text:p>${'<draw:frame text:anchor-type="as-char" svg:height="5pt"><draw:image/></draw:frame>'.repeat(8000)}</text:p>`);
    expect(performance.now() - start).toBeLessThan(2000);
    const cell = '<table:table-cell table:style-name="c"><text:p>Head</text:p></table:table-cell>', styles = '<style:style style:name="c" style:family="table-cell"><style:table-cell-properties fo:padding="5pt"/></style:style><style:style style:name="r" style:family="table-row"><style:table-row-properties style:min-row-height="40pt"/></style:style>';
    expect(top(`<table:table><table:table-row>${cell}</table:table-row></table:table>`, styles) - 36).toBeCloseTo(line + 10, 1);
    // (a cell over two rows: what its picture needs more than they have goes to the last of them)
    const two = '<table:table-cell table:number-rows-spanned="2"><text:p><draw:frame text:anchor-type="as-char" svg:height="80pt"><draw:image/></draw:frame></text:p></table:table-cell>', one = '<table:table-cell><text:p>Head</text:p></table:table-cell>';
    expect(top(`<table:table><table:table-row>${two}${one}</table:table-row><table:table-row><table:covered-table-cell/>${one}</table:table-row></table:table>`)).toBe(36 + 80);
    expect(top(`<table:table><table:table-row>${two}${one}</table:table-row></table:table>`)).toBe(36 + 80);
    expect(top(`<table:table><table:table-row table:style-name="r" table:number-rows-repeated="3">${cell}</table:table-row></table:table>`, styles)).toBe(36 + 120);
  });
});

const text = (...lines: TextRun[][]): DocText => ({ ...newDocument(), runs: lines.flatMap((l, i) => (i ? [{ text: '\n' }, ...l] : l)), paras: lines.map(() => ({})), objects: {} });
describe('a separator typed as several characters', () => {
  const cells = (t: DocText, other: string) => { const r = textToTable(t, 0, 0, { sep: { other }, width: 400 }); return (r.t.objects[r.id] as { table: TableData }).table.rows.map((row) => row.map((c) => words({ runs: c?.runs ?? [] }))); };
  it('cuts text into a table where the character is written another way, or in two looks', () => {
    // é as one character and as an e with an accent
    expect(cells(text([{ text: 'a\u00e9b\u00e9c' }]), 'e\u0301')).toEqual([['a', 'b', 'c']]);
    expect(cells(text([{ text: 'ae\u0301b' }]), '\u00e9')).toEqual([['a', 'b']]);
    expect(cells(text([{ text: 'ae' }, { text: '\u0301b', bold: true }]), 'e\u0301')).toEqual([['a', 'b']]);
    // (an e alone is not the start of an é)
    expect(cells(text([{ text: 'aeb e\u0301 c' }]), 'e')).toEqual([['a', 'b e\u0301 c']]);
  });
  it('takes a whole emoji, in Text to Columns too', () => {
    const family = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}';
    expect(otherChar(family + 'x')).toBe(family);
    expect([otherChar('--'), otherChar('e\u0301x'), otherChar('')]).toEqual(['-', 'e\u0301', '']);
    expect(cells(text([{ text: `a${family}b` }]), family)).toEqual([['a', 'b']]);
    const split = (t: string, delimiters: string | string[], consecutive = false) => splitText(t, { mode: 'delimited', delimiters, consecutive });
    // (two emoji that start with the same half)
    expect(split('a\u{1f600}b\u{1f601}c', '\u{1f600}')).toEqual(['a', 'b\u{1f601}c']);
    expect(split('\u{1f600}a\u{1f600}\u{1f600}b', '\u{1f600}', true)).toEqual(['a', 'b']);
    expect(split('a, b;c', ',; ', true)).toEqual(['a', 'b', 'c']);
    // (é either way, an e that is not the start of one, and a part of an emoji)
    for (const [t, d] of [['a\u00e9b', 'e\u0301'], ['ae\u0301b', '\u00e9']]) { expect(split(t, [d])).toEqual(['a', 'b']); expect(cells(text([{ text: t }]), d)).toEqual([['a', 'b']]); }
    for (const [t, d] of [['ae\u0301b', 'e'], [`a${family}b`, '\u{1f468}'], ['a\u{1f44d}\u{1f3fd}b', '\u{1f44d}']]) { expect(split(t, [d])).toEqual([t]); expect(cells(text([{ text: t }]), d)).toEqual([[t]]); }
    expect(split('a\u2764b\u2764\ufe0fc', ['\u2764\ufe0f'])).toEqual(['a', 'b', 'c']);
    // (a mark on its own beside a ticked one)
    expect(split('a b\u0301c', [' ', '\u0301'])).toEqual(['a', 'b', 'c']);
    // (a picture's place in the text is no separator)
    const held = textToTable({ ...text([{ text: 'a' }, objectRun(5), { text: 'b' }]), objects: { 5: cellsWith(['x']) } } as DocText, 0, 0, { sep: { other: '\ufffc' }, width: 400 });
    expect((held.t.objects[held.id] as { table: TableData }).table.rows[0][0]!.runs.some((r) => r.obj === 5)).toBe(true);
  });
});

it('Convert Table to Text leaves no empty lines for a deleted table in a cell of an inserted one', () => {
  const who = { author: 'Researcher', date: '2026-01-02T03:04:05Z' }, put = revText({ kind: 'ins', ...who }), cut = revText({ kind: 'del', ...who });
  const table = (...rows: TextRun[][][]): DocObject => { const o = cellsWith(...rows.map((r) => r.map(() => ''))) as never as { table: TableData }; o.table.rows.forEach((row, r) => row.forEach((c, k) => { c.runs = rows[r][k]; c.paras = undefined; })); return o as never; };
  const made = (rev?: string) => ({ ...text([{ text: 'Before' }], [{ ...objectRun(1), rev: put }], [{ text: 'After' }]), objects: { 1: table([[{ text: 'One\n' }, { ...objectRun(2), ...(rev ? { rev } : {}) }, { text: '\nTwo' }]]), 2: table([[{ text: 'a' }]], [[{ text: 'b' }]], [[{ text: 'c' }]]) } }) as DocText;
  expect(words(tableToText(made(cut), 1, 'tab')!.t).split('\n')).toEqual(['Before', 'One', 'Two', 'After']);
  expect(words(tableToText(made(), 1, 'tab')!.t).split('\n')).toEqual(['Before', 'One', 'a', 'b', 'c', 'Two', 'After']);
  // (the one put in is itself in a table)
  const t = made(cut), outer = { ...t, runs: [{ text: 'Before\n' }, objectRun(4), { text: '\nAfter' }], objects: { ...t.objects, 4: table([[{ ...objectRun(1), rev: put }]]) } } as DocText;
  expect(words(tableToText(outer, 4, 'tab')!.t).split('\n')).toEqual(['Before', 'One', 'Two', 'After']);
});

it('a form field in a text box in a table\'s cell is filled in with a click', async () => {
  const cell = cellsWith(['Name', '']) as never as { table: TableData };
  cell.table.rows[0][1].runs = [objectRun(2)];
  const { dm, f } = await docMode({ runs: [objectRun(1), { text: '\nend' }], paras: [{}, {}], protect: protection('forms', ''),
    objects: { 1: cell as never, 2: { kind: 'textbox', w: 100, h: 40, runs: [objectRun(3)], paras: [{}] } as never, 3: { kind: 'form', type: 'text', name: 'Box' } as never } });
  const v = (dm as never as { view: { scroller: HTMLElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number } } }).view;
  Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
  Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
  v.scroller.setPointerCapture = v.scroller.releasePointerCapture = () => {};
  v.setZoom(1);
  const at = f.layout().objects.find((o) => o.id === 2)!, s = v.toScreen(at.x + 12, at.y + 12);
  v.scroller.dispatchEvent(new MouseEvent('pointerdown', { clientX: s.x, clientY: s.y, button: 0, bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 5));
  expect((f.t.objects[3] as { value?: string }).value).toBe('Researcher');
}, 60_000);

// ECMA-376 part 1, 18.17.2: Excel has no @ in a file's formula; SINGLE is its name there ([MS-XLSX] 2.2.2)
it('a formula that can\'t be split has no @ left in front of a function or a column in an Excel file', () => {
  const odd = '~`';
  const one = (f: string, dynamic: boolean) => fileFormula(`=${f}+${odd}`, dynamic).replace(`+${odd}`, '');
  expect(one('@SUM(Table1[Col])', false)).toBe('SUM(Table1[Col])');
  expect(one('@SUM(Table1[Col])', true)).toBe('_xlfn.SINGLE(SUM(Table1[Col]))');
  expect(one('@Table1[Col]*2', true)).toBe('_xlfn.SINGLE(Table1[Col])*2');
  expect(one("@'My @Sheet'!A1:A3", true)).toBe("_xlfn.SINGLE('My @Sheet'!A1:A3)");
  expect(one('@SUM(@A1:A3,"a@b")', true)).toBe('_xlfn.SINGLE(SUM(_xlfn.SINGLE(A1:A3),"a@b"))');
  // (a column of the same row, and a bracket, as before)
  expect(one('Table1[@Col]+@(A1:A3)', true)).toBe('Table1[@Col]+_xlfn.SINGLE(A1:A3)');
  // (after a list of texts too)
  expect(one('SUM(COUNTIF(Table1[Col],{"a","b}"}))+@(Table1[Col])', true)).toBe('SUM(COUNTIF(Table1[Col],{"a","b}"}))+_xlfn.SINGLE(Table1[Col])');
  // (in a function the old way would go over the whole column: such a formula is saved as a dynamic one)
  expect(['=SUM(@Table1[Col])', '=SUM(@(Table1[Col]))', '=@Table1[Col]*2', '=SUM(Table1[@Col])', '=SUM(Table1[Col],"@x",{"@a"})', '=SUM(jdoe@example)+Table1[Col]'].map((f) => needsDynamic(f))).toEqual([true, true, false, false, false, false]);
  expect([one('@@SUM(A1)', true), one('@@SUM(A1)', false), one('@SUM (A1)', true), one('@-A1', true), one('@"x"', true), one('@{1,2}', true)])
    .toEqual(['_xlfn.SINGLE(SUM(A1))', 'SUM(A1)', '_xlfn.SINGLE(SUM (A1))', '_xlfn.SINGLE(-A1)', '_xlfn.SINGLE("x")', '_xlfn.SINGLE({1,2})']);
  expect(one("@'My Sheet'!A1:'My Sheet'!A3", true)).toBe("_xlfn.SINGLE('My Sheet'!A1:'My Sheet'!A3)");
  expect([one('jdoe@example.com', true), one('jdoe@example.com', false)]).toEqual(['jdoe@example.com', 'jdoe@example.com']);
  expect(one('@SUM('.repeat(300) + '1' + ')'.repeat(300), true)).not.toContain('@');
  const start = performance.now();
  fileFormula(`=${'@SUM('.repeat(50_000)}${odd}`, true);
  fileFormula(`=${'@SUM('.repeat(2_000)}1${')'.repeat(2_000)}${odd}`, true);
  expect(performance.now() - start).toBeLessThan(2000);
});

// 20.1.6.2 (clrScheme): choosing other theme colors changes the theme's part alone
it('slides made from a canvas are not taken for unchanged when other theme colors were chosen in PowerPoint', async () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } }, size = Deck.blank(new Doc()).size;
  const box = (d: Doc) => d.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 160, y2: 160, filled: true, fillColor: '#ff0000', color: '#ff0000', lineWidth: 2 } as Omit<Shape, 'id'>);
  const change = (b: Uint8Array, path: string, by: (x: string) => string) => { const files = unzipSync(b), was = strFromU8(files[path]), now = by(was); expect(now).not.toBe(was); return zipSync({ ...files, [path]: strToU8(now) }); };
  const plainDoc = new Doc();
  plainDoc.bulk(() => box(plainDoc));
  const plain = await writePptx({ size, master: Deck.blank(new Doc()).master, slides: [{ id: 1, layout: 'blank', doc: plainDoc, notes: '' }] } as DeckData, opts);
  // (as a file from PowerPoint: its box in an accent of the theme)
  const files = unzipSync(change(plain, 'ppt/slides/slide1.xml', (x) => x.replaceAll('<a:srgbClr val="FF0000"/>', '<a:schemeClr val="accent1"/>')));
  const theirs = zipSync(Object.fromEntries(Object.entries(files).map(([p, b]) => [p, p.endsWith('.xml') ? strToU8(strFromU8(b).replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, '')) : b])));
  const got = readPptx(theirs), doc = new Doc();
  doc.restoreContents(got.slides[0].contents);
  const saved = await writePptx({ size, master: got.master, slides: [{ id: 1, layout: 'blank', doc, notes: '', canvas: { keys: [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 20, y: 0, zoom: 1 }] } }] } as unknown as DeckData, opts);
  expect(strFromU8(unzipSync(saved)['ppt/slides/slide1.xml'])).toContain('schemeClr');
  const same = readPptx(saved);
  expect([same.slides.length, same.canvasEdited]).toEqual([1, undefined]);
  const other = change(saved, 'ppt/theme/theme1.xml', (x) => x.replace(/(<a:accent1><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1123456'));
  expect(readPptx(other).canvasEdited).toBe(1);
  const s = readPptx(other, { edited: 'slides' }).slides[0].contents.shapes[0];
  expect(s.fillColor ?? s.color).toBe('#123456');
  // (an accent the slides don't use says nothing)
  expect(readPptx(change(saved, 'ppt/theme/theme1.xml', (x) => x.replace(/(<a:accent2><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1123456'))).canvasEdited).toBeUndefined();
});
