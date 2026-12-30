// @vitest-environment jsdom
//
// Word, OpenDocument and Rich Text files with unusual or damaged parts, coordinators #2752 and #2227. Files are built here:
// WordprocessingML as ECMA-376 part 1 (5th edition), OpenDocument 1.3 (OASIS, part 3), control words as Rich Text Format 1.9.1
// describe them. (no source needed: the values are the test files' own text)
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync, zlibSync } from 'fflate';
import { newDocument, type DocObject, type DocText } from '../src/document/document';
import { CaptionRefs } from '../src/io/doc-build';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { readRtf } from '../src/io/rtf';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NSS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"`;
const deps: DocxDeps = { async picture() { return null; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));
interface Part { id: string; name: string; type: string; xml: string }
function wordFile(body: string, parts: Part[] = [], sect = '', more: Record<string, string> = {}): Uint8Array<ArrayBuffer> {
  return new Uint8Array(zipSync({
    '[Content_Types].xml': u8(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${NSS}><w:body>${body}<w:sectPr>${sect}</w:sectPr></w:body></w:document>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${parts.map((p) => `<Relationship Id="${p.id}" Type="${REL}/${p.type}" Target="${p.name}"/>`).join('')}<Relationship Id="rIdL" Type="${REL}/hyperlink" Target="https://example.org/" TargetMode="External"/></Relationships>`),
    ...Object.fromEntries(parts.map((p) => [`word/${p.name}`, u8(p.xml)])), ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, u8(v)])),
  }));
}
const P = (inner: string, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
const T = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`;
const plain = (t: { runs: { text: string }[] }) => t.runs.map((r) => r.text).join('');
const objs = <K extends DocObject['kind']>(d: DocText, kind: K) => Object.values(d.objects).filter((o): o is Extract<DocObject, { kind: K }> => o.kind === kind);

describe('a Word file', () => {
  it('opens when its header is nested thousands of levels deep', async () => {
    const deep = (n: number) => `<?xml version="1.0"?><w:hdr ${NSS}>${P('<w:smartTag w:element="x">'.repeat(n) + T('Deep') + '</w:smartTag>'.repeat(n))}</w:hdr>`;
    const got = await readDocx(wordFile(P(T('Body')), [{ id: 'rIdH', name: 'header1.xml', type: 'header', xml: deep(6000) }], '<w:headerReference w:type="default" r:id="rIdH"/>'), deps);
    expect(plain(got.doc)).toBe('Body');
  });
  it('with a style called __proto__ can be saved', async () => {
    const styles = `<?xml version="1.0"?><w:styles ${NSS}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:customStyle="1" w:styleId="__proto__"><w:name w:val="My Note"/><w:rPr><w:b/></w:rPr></w:style></w:styles>`;
    const { doc } = await readDocx(wordFile(P(T('One'), '<w:pStyle w:val="__proto__"/>'), [{ id: 'rIdS', name: 'styles.xml', type: 'styles', xml: styles }]), deps);
    const again = (await readDocx(new Uint8Array(await writeDocx(doc, deps)), deps)).doc;
    expect(plain(again)).toBe('One');
    expect(again.styles[again.paras[0].style ?? '']).toMatchObject({ name: 'My Note', bold: true });
  });
  it('gives the text of a text box no link or tracked change of the box’s own', async () => {
    const box = `<w:r><w:drawing><wp:inline><wp:extent cx="1270000" cy="635000"/><wp:docPr id="1" name="Box"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="635000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>${P(T('Inside'))}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    const { doc } = await readDocx(wordFile(P(`<w:hyperlink r:id="rIdL">${box}${T('after')}</w:hyperlink><w:ins w:id="7" w:author="Researcher">${box}</w:ins>`)), deps);
    const boxes = objs(doc, 'textbox');
    expect(boxes.map((b) => [plain(b), b.runs.some((r) => r.link), b.runs.some((r) => r.rev)])).toEqual([['Inside', false, false], ['Inside', false, false]]);
    // (the box, and the words after it, still have it)
    expect(doc.runs.filter((r) => r.link).length).toBe(2);
    expect(doc.runs.some((r) => r.obj !== undefined && r.rev)).toBe(true);
  });
  it('opens when the list of parts of its font table is damaged', async () => {
    const fonts = `<?xml version="1.0"?><w:fonts ${NSS}><w:font w:name="Example Sans"><w:family w:val="swiss"/><w:embedRegular r:id="rId1" w:fontKey="{00000000-0000-0000-0000-000000000000}"/></w:font></w:fonts>`;
    const file = wordFile(P(T('Body')), [{ id: 'rIdF', name: 'fontTable.xml', type: 'fontTable', xml: fonts }], '', { 'word/_rels/fontTable.xml.rels': '<Relationships><broken' });
    const got = await readDocx(file, { embeddedFont: () => {} });
    expect(plain(got.doc)).toBe('Body');
    expect(got.warnings.some((w) => w.includes('font list'))).toBe(true);
    // (and saves without the names of fonts it no longer has)
    expect(Object.values(unzipSync(new Uint8Array(await writeDocx(got.doc, deps)))).some((b) => strFromU8(b).includes('embedRegular'))).toBe(false);
  });
});

const NS = 'office style text table drawing:draw xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ') + ' xmlns:xlink="http://www.w3.org/1999/xlink"';
/** A white PNG of 1 by 1 pixel. */
function png(): Uint8Array {
  const be = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const crc = (b: number[]) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return be(~c >>> 0); };
  const chunk = (name: string, data: number[]) => { const b = [...strToU8(name), ...data]; return [...be(data.length), ...b, ...crc(b)]; };
  return Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be(1), ...be(1), 8, 2, 0, 0, 0]), ...chunk('IDAT', [...zlibSync(new Uint8Array([0, 255, 255, 255]))]), ...chunk('IEND', [])]);
}
const odt = (body: string, master = '', extra: [string, Uint8Array, boolean][] = []) => zipFiles([
  ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
  ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
  ['styles.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS}><office:styles/><office:automatic-styles><style:page-layout style:name="L"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin="2cm"/></style:page-layout><style:style style:name="HF" style:family="paragraph"><style:text-properties fo:font-family="Courier New"/></style:style></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="L">${master}</style:master-page></office:master-styles></office:document-styles>`), true],
  ...extra,
]);

describe('an OpenDocument text file', () => {
  it('shows a picture whose first format can’t be read here from its second', () => {
    const frame = '<draw:frame text:anchor-type="as-char" svg:width="2cm" svg:height="2cm"><draw:image xlink:href="Pictures/a.svm"/><draw:image xlink:href="Pictures/a.png"/></draw:frame>';
    const got = readOdt(odt(`<text:p>${frame}</text:p>`, '', [['Pictures/a.svm', strToU8('VCLMTF\u0001'), false], ['Pictures/a.png', png(), false]]));
    expect(objs(got.doc, 'picture').map((p) => p.src.slice(0, 22))).toEqual(['data:image/png;base64,']);
    expect(got.warnings).toEqual([]);
  });
  it('keeps the font of a header that is plain text in another font than the text', async () => {
    const got = readOdt(odt('<text:p>Body</text:p>', '<style:header><text:p text:style-name="HF">Notes</text:p></style:header>')).doc;
    const font = (d: DocText) => d.hf?.bodies?.header?.runs.find((r) => r.text === 'Notes')?.font;
    expect(font(got)).toBe('Courier New');
    expect(font(readOdt(await writeOdt(got)).doc)).toBe('Courier New');
    // (one in the text's own font is still the three places of Header & Footer)
    const same = readOdt(odt('<text:p>Body</text:p>', '<style:header><text:p>Notes</text:p></style:header>')).doc;
    expect(same.hf?.bodies?.header).toBeUndefined();
  });
});

describe('a Rich Text file', () => {
  it('whose sections share a header keeps the spaces round a caption’s number there once', () => {
    const d = newDocument(), refs = new CaptionRefs(), seq: DocObject = { kind: 'seq', name: 'Figure' };
    refs.number('fig', seq);
    const { obj } = refs.add('fig', [{ text: ' Figure 1 ' }]);
    const body = { runs: [{ text: 'See' }, { text: '\uFFFC', obj: 2 }, { text: 'here' }], paras: [{}] };
    const doc: DocText = {
      ...d, runs: [{ text: 'Figure ' }, { text: '\uFFFC', obj: 1 }, { text: '\nNext\nLast' }], objects: { 1: seq, 2: obj }, hf: { ...d.hf!, bodies: { header: body } },
      paras: [{}, { section: { kind: 'nextPage', hf: { ...d.hf!, bodies: { header: body } } } }, {}],
    };
    refs.settle(doc);
    expect(body.runs.map((r) => r.text)).toEqual(['See', ' ', '\uFFFC', ' ', 'here']);
  });
  it('with a number of hundreds of digits opens with spacing that is a number', async () => {
    const { doc } = await readRtf(Uint8Array.from(`{\\rtf1\\ansi\\pard\\sb${'9'.repeat(400)}\\li-${'9'.repeat(400)} One\\par}`, (c) => c.charCodeAt(0)));
    expect(plain(doc)).toBe('One');
    for (const v of Object.values(doc.paras[0])) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
  });
});
