// @vitest-environment jsdom
// Word, RTF and OpenDocument files (coordinators #1866 and #1867). Every file read here is built here; the text is made up.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, objectRun, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { cmtIds } from '../src/document/comments';
import { parasAfterCuts, revText } from '../src/document/revisions';
import { Doc, type TextRun } from '../src/model';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt } from '../src/io/odt';
import { listInfo } from '../src/text/paragraphs';
import * as rt from '../src/richtext';

const PNG = new Uint8Array([137, 80, 78, 71]);
const deps: DocxDeps = { async picture() { return { png: PNG, x: 0, y: 0, w: 100, h: 50 }; } };
const MAIN = 'word/document.xml';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const part = (b: Uint8Array, name = MAIN) => strFromU8(unzipSync(b)[name]);
const plain = (d: DocText) => rt.plainText(d.runs);

/** A Word file: its body, its section's properties, and other parts (by file name in word/, with the kind of each). */
function word(body: string, sect = '', parts: Record<string, [kind: string, xml: string]> = {}): Uint8Array {
  const names = Object.entries(parts);
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map(([n, [kind]], i) => `<Relationship Id="p${i}" Type="${R}${kind}" Target="${n}"/>`).join('')}</Relationships>`),
    [MAIN]: strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr>${sect}</w:sectPr></w:body></w:document>`),
    ...Object.fromEntries(names.map(([n, [, x]]) => [`word/${n}`, strToU8(`<?xml version="1.0"?>${x}`)])),
  });
}
const p = (text: string, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

describe('the alternative text of a flipped structure', () => {
  // PubChem: L-alanine, CID 5950, C[C@@H](C(=O)O)N; D-alanine, CID 71080, C[C@H](C(=O)O)N
  const L = 'C[C@@H](C(=O)O)N', D = 'C[C@H](C(=O)O)N';
  const saved = async (more: object, smiles = L) => {
    const d = new Doc();
    d.edit('draw', () => { d.addAtom({ el: 'C', x: 0, y: 0 } as never); });
    const t = newDocument();
    const o = { kind: 'drawing', contents: d.contents(), ...more } as DocObject;
    const doc: DocText = { ...t, runs: [objectRun(1, runStyleOf(t.styles.Normal))], paras: [{}], objects: { 1: o } };
    return /<wp:docPr\b[^>]*\bdescr="([^"]*)"/.exec(part(await writeDocx(doc, { ...deps, smiles: async () => smiles })))![1];
  };
  it('names the enantiomer the picture shows', async () => {
    expect(await saved({})).toContain(L);
    expect(await saved({ flipH: true })).toBe(`Chemical structure (SMILES): ${D}`);
    expect(await saved({ flipV: true })).toBe(`Chemical structure (SMILES): ${D}`);
    // (both ways is half a turn, and turned is the same molecule)
    expect(await saved({ flipH: true, flipV: true })).toContain(L);
    expect(await saved({ rot: 90 })).toContain(L);
  });
  it('keeps what it says of a racemate, and says no SMILES where the mirror image is not known', async () => {
    expect(await saved({ flipH: true }, `${L} |&1:1|`)).toBe(`Chemical structure (SMILES): ${D}, racemic`);
    expect(await saved({ flipH: true }, 'F[Pt@SP1](Cl)(Br)I')).toBe('Chemical structure or scheme');
  });
});

describe('comments and text boxes', () => {
  const start = (id: number) => `<w:commentRangeStart w:id="${id}"/>`, end = (id: number) => `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`;
  const box = (inside: string) => `<w:r><w:drawing><wp:anchor simplePos="0" relativeHeight="1" behindDoc="0"><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="1270000" cy="635000"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="9" name="Box"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:prstGeom prst="rect"/></wps:spPr><wps:txbx><w:txbxContent>${inside}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
  const comments = (...ids: number[]): [string, string] => ['comments', `<w:comments ${W}>${ids.map((id) => `<w:comment w:id="${id}" w:author="Researcher"><w:p><w:r><w:t>Note ${id}</w:t></w:r></w:p></w:comment>`).join('')}</w:comments>`];
  const marked = (d: DocText) => new Map(d.runs.flatMap((r) => cmtIds(r.cmt).map((id): [string, string] => [`${d.comments?.[id]?.text}`, `${d.runs.filter((x) => cmtIds(x.cmt).includes(id)).map((x) => (x.obj === undefined ? x.text : '[box]')).join('')}`])));
  const inner = (d: DocText) => Object.values(d.objects).flatMap((o) => (o.kind === 'textbox' ? o.runs : []));

  it('keeps a comment on text inside a text box, on the box', async () => {
    const file = word(`<w:p><w:r><w:t>Before </w:t></w:r>${box(`<w:p>${start(1)}<w:r><w:t>Yield</w:t></w:r>${end(1)}</w:p>`)}<w:r><w:t> after</w:t></w:r></w:p>`, '', { 'comments.xml': comments(1) });
    const { doc, warnings } = await readDocx(file);
    expect(marked(doc)).toEqual(new Map([['Note 1', '[box]']]));
    expect(inner(doc).some((r) => r.cmt)).toBe(false);
    expect(warnings.some((w) => /text box/.test(w) && /Comments/.test(w))).toBe(true);
    expect(marked((await readDocx(await writeDocx(doc, deps))).doc)).toEqual(marked(doc));
  });
  it('keeps a comment round a text box round it, its end in the body', async () => {
    const body = `<w:p>${start(1)}<w:r><w:t>Before </w:t></w:r>${box(p('Yield of the first run, by weight'))}<w:r><w:t> after</w:t></w:r>${end(1)}<w:r><w:t> rest</w:t></w:r></w:p>`;
    const { doc } = await readDocx(word(body, '', { 'comments.xml': comments(1) }));
    expect(marked(doc)).toEqual(new Map([['Note 1', 'Before [box] after']]));
    // (as a text box pasted or read before could have it: its own text marked too)
    const with_ = { ...doc, objects: Object.fromEntries(Object.entries(doc.objects).map(([k, o]) => [k, o.kind === 'textbox' ? { ...o, runs: o.runs.map((r) => ({ ...r, cmt: doc.runs.find((x) => x.cmt)!.cmt })) } : o])) } as DocText;
    const x = part(await writeDocx(with_, deps));
    const inBox = x.slice(x.indexOf('<w:txbxContent>'), x.indexOf('</w:txbxContent>'));
    expect(inBox).not.toContain('comment');
    expect(x.match(/<w:commentRangeEnd /g)).toHaveLength(1);
    expect(marked((await readDocx(await writeDocx(with_, deps))).doc)).toEqual(marked(doc));
  });
  it('reads one whose end an earlier save put inside the box', async () => {
    const body = `<w:p>${start(1)}<w:r><w:t>Before </w:t></w:r>${box(`<w:p><w:r><w:t>Yield</w:t></w:r>${end(1)}</w:p>`)}<w:r><w:t> after</w:t></w:r></w:p>${p('Next')}`;
    const { doc } = await readDocx(word(body, '', { 'comments.xml': comments(1) }));
    expect(marked(doc)).toEqual(new Map([['Note 1', 'Before [box]']]));
  });
  it('keeps one that begins in the box and ends after it on both', async () => {
    const body = `<w:p><w:r><w:t>Before </w:t></w:r>${box(`<w:p>${start(1)}<w:r><w:t>Yield</w:t></w:r></w:p>`)}<w:r><w:t> after</w:t></w:r>${end(1)}<w:r><w:t> rest</w:t></w:r></w:p>`;
    expect(marked((await readDocx(word(body, '', { 'comments.xml': comments(1) }))).doc)).toEqual(new Map([['Note 1', '[box] after']]));
    // (one that never ends stays on the box)
    expect(marked((await readDocx(word(body.replace('<w:commentRangeEnd w:id="1"/>', ''), '', { 'comments.xml': comments(1) }))).doc)).toEqual(new Map([['Note 1', '[box]']]));
  });
});

describe('Word headers and footers', () => {
  const PAGE = '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
  const file = (header: string, footer = '') => word(p('Text'), `<w:headerReference w:type="default" r:id="p0"/>${footer ? '<w:footerReference w:type="default" r:id="p1"/>' : ''}`, { 'header1.xml': ['header', `<w:hdr ${W}>${header}</w:hdr>`], ...(footer ? { 'footer1.xml': ['footer', `<w:ftr ${W}>${footer}</w:ftr>`] as [string, string] } : {}) });
  const again = async (b: Uint8Array) => { const files = unzipSync(await writeDocx((await readDocx(b)).doc, deps)); return Object.entries(files).filter(([n]) => /^word\/(header|footer)\d+\.xml$/.test(n)).map(([n, x]): [string, string] => [n.slice(5, 11), strFromU8(x)]); };

  it('keep a line under the text, its shading and its indents', async () => {
    const [[, x]] = await again(file(p('Example Lab', '<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="1" w:color="FF0000"/></w:pBdr>')));
    expect(x).toMatch(/<w:bottom w:val="single" w:sz="8"[^>]*w:color="FF0000"/);
    expect((await again(file(p('Example Lab', '<w:shd w:val="clear" w:color="auto" w:fill="DDEEFF"/>'))))[0][1]).toMatch(/w:fill="DDEEFF"/i);
    expect((await again(file(p('Example Lab', '<w:ind w:left="720"/>'))))[0][1]).toMatch(/<w:ind w:left="720"/);
  });
  it('keep a page number in both', async () => {
    const got = await again(file(`<w:p>${PAGE}</w:p>`, `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${PAGE}</w:p>`));
    expect(got.map(([kind, x]) => [kind, (x.match(/ PAGE /g) ?? []).length])).toEqual([['header', 1], ['footer', 1]]);
  });
  it('stay plain where they are', async () => {
    const { doc } = await readDocx(file(p('Example Lab'), `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${PAGE}</w:p>`));
    expect(doc.hf.bodies).toBeUndefined();
    expect([doc.hf.header[0], doc.hf.numbers]).toEqual(['Example Lab', 'footer-center']);
  });
  it('with a page number on a first page where the others have none, or have it in the footer, keep it there', async () => {
    const sect = '<w:headerReference w:type="default" r:id="p0"/><w:headerReference w:type="first" r:id="p1"/><w:footerReference w:type="default" r:id="p2"/><w:titlePg/>';
    const b = word(p('Text'), sect, { 'header1.xml': ['header', `<w:hdr ${W}>${p('Example Lab')}</w:hdr>`], 'header2.xml': ['header', `<w:hdr ${W}><w:p>${PAGE}</w:p></w:hdr>`], 'footer1.xml': ['footer', `<w:ftr ${W}><w:p>${PAGE}</w:p></w:ftr>`] });
    const got = await again(b);
    expect(got.filter(([kind, x]) => kind === 'header' && / PAGE /.test(x))).toHaveLength(1);
    // (and not a second one in the first page's footer, which the file has none of)
    expect(got.filter(([kind, x]) => kind === 'footer' && / PAGE /.test(x))).toHaveLength(1);
  });
});

describe('pages in a saved file after tracked deletions', () => {
  const rev = revText({ kind: 'del', author: 'Researcher', date: '2026-12-01T10:00:00Z' });
  /** Three paragraphs, the break after the first deleted with changes tracked, then headings on pages 3 and 4, with a table of contents. */
  function doc(): { t: DocText; pages: string[] } {
    const t = newDocument();
    const N = runStyleOf(t.styles.Normal);
    const runs: TextRun[] = [{ ...N, text: 'One' }, { ...N, text: '\n', rev }, { ...N, text: 'two\nResults\nMethods\n' }, objectRun(1, N)];
    return { t: { ...t, runs, paras: [{}, {}, { style: 'Heading1' }, { style: 'Heading1' }, {}], objects: { 1: { kind: 'toc', levels: 3 } } }, pages: ['1', '2', '3', '4', '5'] };
  }
  it('are the ones the headings are on, in a contents (OpenDocument) and a reference to a page (RTF)', async () => {
    const { t, pages } = doc();
    const odt = part(await writeOdt(t, { pages }), 'content.xml').replace(/<text:tab\/>/g, '\t').replace(/<[^>]+>/g, '');
    expect(odt).toContain('Results\t3');
    expect(odt).toContain('Methods\t4');
    // (RTF has no page in a contents' lines, which Word fills in, but in a reference to a bookmark's page)
    const ref: DocText = { ...t, paras: t.paras.map((x, i) => (i === 3 ? { ...x, marks: ['Methods'] } : x)), objects: { 1: { kind: 'field', code: 'pageref', target: 'Methods' } } };
    expect(strFromU8(await writeRtf(ref, { pages }), true)).toContain('\\fs22 4}\\par');
  });
  it('are found by the first character left of each paragraph', () => {
    const del = (text: string): TextRun => ({ text, rev });
    expect(parasAfterCuts([{ text: 'a\nb\nc' }])).toBeUndefined();
    // a whole paragraph gone, the start of one, and a break between two
    expect(parasAfterCuts([{ text: 'a\n' }, del('b\n'), { text: 'c\nd' }])).toEqual([0, 2, 3]);
    expect(parasAfterCuts([{ text: 'a' }, del('\n'), { text: 'b\nc' }])).toEqual([0, 2]);
    expect(parasAfterCuts([del('a\nb'), { text: 'c\nd' }])).toEqual([1, 2]);
    expect(parasAfterCuts([{ text: 'a' }, del('\n')])).toEqual([0]);
  });
});

/** An OpenDocument text: its body, content.xml's automatic styles, and styles.xml's automatic styles and master page. */
function odt(body: string, auto = '', styles = '', master = ''): Uint8Array {
  const ns = ['office', 'style', 'text', 'table'].map((k) => `xmlns:${k}="urn:oasis:names:tc:opendocument:xmlns:${k}:1.0"`).join(' ') + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
  return zipSync({
    mimetype: strToU8('application/vnd.oasis.opendocument.text'),
    'content.xml': strToU8(`<office:document-content ${ns}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
    'styles.xml': strToU8(`<office:document-styles ${ns}><office:styles/><office:automatic-styles>${styles}</office:automatic-styles><office:master-styles><style:master-page style:name="Standard">${master}</style:master-page></office:master-styles></office:document-styles>`),
  });
}

describe('OpenDocument texts', () => {
  it('count a list item that starts with a page\'s end or with the number it showed', () => {
    const list = '<text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1"/></text:list-style>';
    const item = (text: string, before = '') => `<text:list-item>${before}<text:p>${text}</text:p></text:list-item>`;
    const { doc } = readOdt(odt(`<text:list text:style-name="L1">${item('a')}${item('b', '<text:soft-page-break/>')}${item('c', '<text:number>3.</text:number>')}${item('d', '<text:bookmark-start text:name="m"/>')}</text:list>`, list));
    expect(plain(doc)).toBe('a\nb\nc\nd');
    expect(listInfo(doc.paras).map((x) => x?.n)).toEqual([1, 2, 3, 4]);
    // (an item's own number is kept, and an ordinary item after two such ones is the third)
    const own = item('b', '<text:soft-page-break/>').replace('<text:list-item>', '<text:list-item text:start-value="5">');
    const numbers = (items: string) => listInfo(readOdt(odt(`<text:list text:style-name="L1">${items}</text:list>`, list)).doc.paras).map((x) => x?.n);
    expect(numbers(item('a') + own + item('c'))).toEqual([1, 5, 6]);
    expect(numbers(item('a', '<text:soft-page-break/>') + item('b', '<text:soft-page-break/>') + item('c'))).toEqual([1, 2, 3]);
  });
  it('have a header in its own styles, not the text\'s of the same name', () => {
    const style = (props: string) => `<style:style style:name="P1" style:family="paragraph"><style:paragraph-properties fo:text-align="${props}"/></style:style>`;
    const { doc } = readOdt(odt('<text:p text:style-name="P1">Text</text:p>', style('end'), style('center'), '<style:header><text:p text:style-name="P1">Example Lab</text:p></style:header>'));
    expect(doc.paras[0]?.align).toBe('right');
    expect(doc.hf.header).toEqual(['', 'Example Lab', '']);
  });
  it('keep the line, shading and indents of a header', () => {
    for (const props of ['fo:border-bottom="1pt solid #ff0000"', 'fo:background-color="#ddeeff"', 'fo:margin-left="36pt"']) {
      const { doc } = readOdt(odt('<text:p>Text</text:p>', '', `<style:style style:name="MP1" style:family="paragraph"><style:paragraph-properties ${props}/></style:style>`, '<style:header><text:p text:style-name="MP1">Example Lab</text:p></style:header>'));
      expect(doc.hf.bodies?.header?.paras?.[0], props).toBeTruthy();
    }
  });
  it('keep compound numbers live where the first mention is gone', async () => {
    const t = newDocument(), N = runStyleOf(t.styles.Normal);
    const d: DocText = { ...t, runs: [{ ...N, text: 'See ' }, objectRun(2, N), { ...N, text: ' and ' }, objectRun(3, N)], paras: [{}], objects: { 1: { kind: 'seq', name: 'Compound' }, 2: { kind: 'ref', target: 1 }, 3: { kind: 'ref', target: 1 } } };
    const x = part(await writeOdt(d), 'content.xml');
    expect(x).toContain('<text:sequence ');
    expect(x.replace(/<text:s[^>]*\/>/g, ' ').replace(/<[^>]+>/g, '')).toContain('See 1 and 1');
  });
});

describe('Word files, smaller things', () => {
  const run = (rPr: string) => `<w:p><w:r><w:rPr>${rPr}</w:rPr><w:t>Text</w:t></w:r></w:p>`;
  const recolored = async (rPr: string, change: Partial<TextRun>) => { const { doc } = await readDocx(word(run(rPr))); return part(await writeDocx({ ...doc, runs: doc.runs.map((r) => ({ ...r, ...change })) }, deps)); };

  it('give see-through text its new color', async () => {
    // (Word writes text 80% see-through as w14:alpha 80000: https://lists.freedesktop.org/archives/libreoffice/2022-December/089724.html)
    const fill = '<w:color w:val="FF0000"/><w14:textFill><w14:solidFill><w14:srgbClr w14:val="FF0000"><w14:alpha w14:val="40000"/></w14:srgbClr></w14:solidFill></w14:textFill>';
    const same = await recolored(fill, {});
    expect(same).toMatch(/<w14:srgbClr w14:val="FF0000"><w14:alpha w14:val="40000"\/>/);
    const blue = await recolored(fill, { color: '#0000ff' });
    expect(blue).toMatch(/<w14:srgbClr w14:val="0000FF"><w14:alpha w14:val="40000"\/>/i);
    expect(blue).not.toMatch(/w14:val="FF0000"/);
    // (also in a document that does not say what color it was read with)
    expect(await recolored(fill, { color: '#0000ff', wrx: undefined })).not.toMatch(/w14:val="FF0000"/);
  });
  it('leave a text fill as it is where the text was not given a color, whatever color the text has beside it', async () => {
    const red = '<w14:srgbClr w14:val="FF0000"><w14:alpha w14:val="40000"/></w14:srgbClr>', theme = '<w14:schemeClr w14:val="tx1"/>';
    for (const [color, fill] of [['', red], ['<w:color w:val="auto"/>', red], ['<w:color w:val="00FF00"/>', red], ['<w:color w:val="000000"/>', theme]]) {
      expect(await recolored(`${color}<w14:textFill><w14:solidFill>${fill}</w14:solidFill></w14:textFill>`, {}), color + fill).toContain(fill);
    }
    expect(await recolored(`<w14:textFill><w14:solidFill>${theme}</w14:solidFill></w14:textFill>`, { color: '#0000ff' })).not.toContain(theme);
  });
  it('keep a highlight over a patterned shading', async () => {
    const x = await recolored('<w:highlight w:val="yellow"/><w:shd w:val="pct25" w:color="auto" w:fill="DDDDDD"/>', {});
    expect(x).toMatch(/<w:highlight w:val="yellow"\/><w:shd w:val="pct25"[^>]*w:fill="DDDDDD"\/>/);
  });
  it('keep a single underline over a character style with a double one', async () => {
    const styles: [string, string] = ['styles', `<w:styles ${W}><w:style w:type="character" w:customStyle="1" w:styleId="Twice"><w:name w:val="Twice"/><w:rPr><w:u w:val="double"/></w:rPr></w:style></w:styles>`];
    const { doc } = await readDocx(word(run('<w:rStyle w:val="Twice"/><w:u w:val="single"/>'), '', { 'styles.xml': styles }));
    expect(part(await writeDocx(doc, deps))).toContain('<w:u w:val="single"/>');
  });
  it('find a bookmark whose name a field gives in other letters or in quotes', async () => {
    const field = (code: string, shown: string) => `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${shown}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;
    const seq = '<w:p><w:bookmarkStart w:id="1" w:name="_Ref100"/><w:r><w:t xml:space="preserve">Figure </w:t></w:r><w:fldSimple w:instr=" SEQ Figure "><w:r><w:t>1</w:t></w:r></w:fldSimple><w:bookmarkEnd w:id="1"/></w:p>';
    const { doc } = await readDocx(word(`<w:p><w:bookmarkStart w:id="2" w:name="Results"/><w:r><w:t>Text</w:t></w:r><w:bookmarkEnd w:id="2"/></w:p>${seq}${field('PAGEREF &quot;results&quot; \\h', '1')}${field('REF "_REF100" \\h', 'Figure 1')}`));
    const objects = Object.values(doc.objects);
    expect(objects.filter((o) => o.kind === 'field')).toEqual([{ kind: 'field', code: 'pageref', target: 'results' }]);
    expect(objects.filter((o) => o.kind === 'ref')).toHaveLength(1);
  });
  it('have no two styles of one id where a paragraph style has the id of another kind\'s', async () => {
    const ids = ['Strong', 'NoList', 'TableNormal', 'DefaultParagraphFont'];
    const styles: [string, string] = ['styles', `<w:styles ${W}>${ids.map((id) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="My ${id}"/></w:style>`).join('')}</w:styles>`];
    const { doc } = await readDocx(word(ids.map((id) => p(id, `<w:pStyle w:val="${id}"/>`)).join(''), '', { 'styles.xml': styles }));
    const saved = [...part(await writeDocx(doc, deps), 'word/styles.xml').matchAll(/<w:style [^>]*w:styleId="([^"]+)"/g)].map((m) => m[1]);
    expect(saved).toHaveLength(new Set(saved).size);
    expect(doc.paras.map((x) => doc.styles[x!.style!].name)).toEqual(ids.map((id) => `My ${id}`));
  });
  it('have one Normal style, and one style of each id', async () => {
    const style = (id: string, name: string, size: number, more = '') => `<w:style w:type="paragraph" ${more} w:styleId="${id}"><w:name w:val="${name}"/><w:rPr><w:sz w:val="${size}"/></w:rPr></w:style>`;
    const styles: [string, string] = ['styles', `<w:styles ${W}>${style('Old', 'Normal', 40)}${style('Base', 'Standard', 24, 'w:default="1"')}</w:styles>`];
    const { doc } = await readDocx(word(p('Base') + p('Old', '<w:pStyle w:val="Old"/>'), '', { 'styles.xml': styles }));
    expect(doc.styles.Normal.size).toBe(12);
    expect(doc.styles[doc.paras[1]!.style!].size).toBe(20);
    const saved = part(await writeDocx({ ...doc, runs: [...doc.runs, objectRun(90, runStyleOf(doc.styles.Normal))], objects: { ...doc.objects, 90: { kind: 'note', runs: [{ text: 'A note' }] } as DocObject }, charStyles: { ...doc.charStyles, FootnoteReference: { id: 'FootnoteReference', name: 'Footnote Reference', bold: true } } }, deps), 'word/styles.xml');
    const all = (re: RegExp) => [...saved.matchAll(re)].map((m) => m[1]);
    const ids = all(/<w:style [^>]*w:styleId="([^"]+)"/g), names = all(/<w:name w:val="([^"]+)"/g).map((n) => n.toLowerCase());
    expect(ids).toHaveLength(new Set(ids).size);
    expect(names).toHaveLength(new Set(names).size);
    expect(/w:styleId="FootnoteReference">.*?<\/w:style>/.exec(saved)![0]).toContain('<w:vertAlign w:val="superscript"/>');
  });
});
