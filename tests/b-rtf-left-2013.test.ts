// @vitest-environment jsdom
//
// RTF, OpenDocument and Word files, and pasted code: small leftovers of 23 December 2026. Files are built here: control
// words as Rich Text Format 1.9.1 (Document Formatting Properties, Font Table, Drawing Objects), attributes as OpenDocument
// 1.3 part 3, WordprocessingML as ECMA-376 part 1 describe them. (no source needed: the values are the test files' own text)

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { OBJECT_CHAR, defaultPage, newDocument, roomyPage, type DocObject, type DocText, type PageSetup } from '../src/document/document';
import { srcTurn } from '../src/render/upright';
import { htmlToRich } from '../src/text/html';
import * as rt from '../src/richtext';
import type { ParaStyle, TableData, TextRun } from '../src/model';

const deps: DocxDeps = { async picture() { return null; } };
const rtf = (s: string) => readRtf(Uint8Array.from(`{\\rtf1\\ansi ${s}}`, (c) => c.charCodeAt(0))).doc;
const latin = (u: Uint8Array) => new TextDecoder('latin1').decode(u);
const doc = (runs: TextRun[], paras: ParaStyle[], objects: DocText['objects'] = {}): DocText => ({ ...newDocument(), runs, paras, objects });
const objs = <K extends DocObject['kind']>(d: DocText, kind: K) => Object.values(d.objects).filter((o): o is Extract<DocObject, { kind: K }> => o.kind === kind);
const sides = (p: PageSetup | Partial<PageSetup> | undefined) => p && [p.w, p.h, p.left, p.right, p.top, p.bottom];
// (a PNG and a JPEG of one point: their first bytes are all these readers and writers need)
const PNG = '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489';
const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==';

const ONS = 'office style text table drawing:draw xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ');
function odt(body: string, layout: string, auto = ''): Uint8Array {
  return zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ONS}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
    ['styles.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${ONS}><office:automatic-styles><style:page-layout style:name="L"><style:page-layout-properties ${layout}/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="L"/></office:master-styles></office:document-styles>`), true],
  ]);
}
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const docx = (sect: string) => new Uint8Array(zipSync({
  '[Content_Types].xml': new Uint8Array(strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>')),
  '_rels/.rels': new Uint8Array(strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`)),
  'word/document.xml': new Uint8Array(strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Text</w:t></w:r></w:p><w:sectPr>${sect}</w:sectPr></w:body></w:document>`)),
}));

describe('Margins that leave no room on the paper', () => {
  it('are the usual ones when they meet or cross, less on small paper, and stay as they are otherwise', () => {
    const p = defaultPage();
    expect(sides(roomyPage({ ...p, left: 306, right: 306 }))).toEqual([612, 792, 72, 72, 72, 72]);
    expect(sides(roomyPage({ ...p, top: 700, bottom: 300, left: 10 }))).toEqual([612, 792, 10, 72, 72, 72]);
    expect(sides(roomyPage({ ...p, w: 100, h: 80, left: 72, right: 72 }))).toEqual([100, 80, 25, 25, 20, 20]);
    // (a header below where the text now starts comes back above it, and paper too small on one side is the usual paper)
    expect(roomyPage({ ...p, top: 700, bottom: 300, header: 700 }).header).toBe(36);
    expect(sides(roomyPage({ ...p, w: 1, h: 1440 }))).toEqual([612, 792, 72, 72, 72, 72]);
    expect(roomyPage({ ...p, left: 300, right: 300 })).toEqual({ ...p, left: 300, right: 300 });
  });
  it('are not taken from RTF, for the document or a later section', () => {
    expect(sides(rtf('\\paperw12240\\paperh15840\\margl9000\\margr9000 Text\\par').page)).toEqual([612, 792, 72, 72, 72, 72]);
    expect(sides(rtf('\\paperw12240\\paperh15840\\margt9000\\margb9000 Text\\par').page)).toEqual([612, 792, 72, 72, 72, 72]);
    const d = rtf('\\paperw12240\\paperh15840\\margl1440\\margr1440 One\\par\\sect\\sectd\\marglsxn9000\\margrsxn9000\\margtsxn720 Two\\par');
    expect(sides({ ...d.page, ...d.paras[1].section?.page })).toEqual([612, 792, 72, 72, 36, 72]);
  });
  it('are not taken from an OpenDocument or a Word file', async () => {
    const o = (await readOdt(odt('<text:p>Text</text:p>', 'fo:page-width="8.5in" fo:page-height="11in" fo:margin-left="6in" fo:margin-right="6in" fo:margin-top="1in" fo:margin-bottom="1in"'))).doc;
    expect(sides(o.page)).toEqual([612, 792, 72, 72, 72, 72]);
    const w = (await readDocx(docx('<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:left="9000" w:right="9000" w:top="720" w:bottom="720"/>'))).doc;
    expect(sides(w.page)).toEqual([612, 792, 72, 72, 36, 36]);
  });
  it('and an OpenDocument page with one side too small is the usual paper, as in a Word file', async () => {
    const page = async (w: string, h: string) => { const p = (await readOdt(odt('<text:p>Text</text:p>', `fo:page-width="${w}" fo:page-height="${h}"`))).doc.page; return [p.w, p.h]; };
    expect(await page('0.01in', '20in')).toEqual([612, 792]);
    expect(await page('20in', '0.01in')).toEqual([612, 792]);
    expect(await page('5in', '20in')).toEqual([360, 1440]);
  });
  it('and so is an RTF page; a section with one keeps the paper before it', () => {
    expect(sides(rtf('\\paperw10\\paperh28800 Text\\par').page)).toEqual([612, 792, 72, 72, 72, 72]);
    const d = rtf('\\paperw15840\\paperh12240 One\\par\\sect\\sectd\\pgwsxn10\\pghsxn28800 Two\\par');
    expect([d.page.w, d.page.h, d.paras[1].section?.page]).toEqual([792, 612, undefined]);
  });
  it('do not place an OpenDocument picture either', async () => {
    const x = async (right: string) => {
      const file = odt('<text:p><draw:frame draw:style-name="G" text:anchor-type="paragraph" svg:x="0in" svg:y="0in" svg:width="1in" svg:height="1in"><draw:text-box><text:p>Box</text:p></draw:text-box></draw:frame>Text</text:p>', `fo:page-width="8.5in" fo:page-height="11in" fo:margin-left="1in" fo:margin-right="${right}"`, '<style:style style:name="G" style:family="graphic"><style:graphic-properties style:horizontal-rel="page-end-margin" style:horizontal-pos="from-left"/></style:style>');
      return objs((await readOdt(file)).doc, 'textbox')[0]?.float.x;
    };
    expect(await x('1in')).toBe(540);
    expect(await x('7.6in')).toBe(540);
  });
});

describe('Saved RTF', () => {
  it('has a photo whose type goes by another name, as an OpenDocument file does', async () => {
    for (const mime of ['image/pjpeg', 'image/jpg']) {
      const d = doc([{ text: OBJECT_CHAR, obj: 1 }], [{}], { 1: { kind: 'picture', src: `data:${mime};base64,${JPEG}`, w: 20, h: 20 } as DocObject });
      const notes: string[] = [];
      expect(latin(await writeRtf(d, { warn: (n) => { notes.push(n); } }))).toContain('\\jpegblip');
      expect(Object.keys(unzipSync(await writeOdt(d, { warn: (n) => { notes.push(n); } }))).filter((f) => f.endsWith('.jpg'))).toHaveLength(1);
      expect(notes).toEqual([]);
    }
  });
  it('names Wingdings and Webdings symbol fonts, and reads their signs back', async () => {
    const d = doc([{ text: 'a', font: 'Wingdings' }, { text: 'b', font: 'Webdings' }, { text: 'c', font: 'Arial' }], [{}]);
    const out = await writeRtf(d);
    for (const [f, n] of [['Wingdings', 2], ['Webdings', 2], ['Arial', 0]]) expect(latin(out)).toContain(`\\fcharset${n} ${f};`);
    const back = readRtf(out).doc;
    expect(back.runs.map((r) => r.font)).toEqual(['Wingdings', 'Webdings', 'Arial']);
    expect(rt.plainText(back.runs)).toBe(rt.plainText(readRtf(strToU8(latin(out).split('\\fcharset2').join('\\fcharset0'))).doc.runs));
  });
  it('leaves a deleted paragraph that is hidden out of its index and table of authorities', async () => {
    const rev = 'del|Researcher|2026-10-14T21:00:00Z';
    const d = doc(
      [{ text: 'Kept\n' }, { text: 'Hidden\n', rev }, { text: `Last\n` }, { text: OBJECT_CHAR, obj: 1 }, { text: '\n' }, { text: OBJECT_CHAR, obj: 2 }],
      [{ xe: [{ main: 'Alpha' }], ta: [{ short: 'Case Alpha', long: 'Case Alpha', cat: 1 }] } as ParaStyle, { xe: [{ main: 'Beta' }], ta: [{ short: 'Case Beta', long: 'Case Beta', cat: 2 }] } as ParaStyle, {}, {}, {}],
      { 1: { kind: 'index' } as DocObject, 2: { kind: 'toa', cat: 0 } as DocObject },
    );
    const out = latin(await writeRtf(d, { gone: (r) => !!r.rev }));
    const lists = out.slice(out.indexOf(' INDEX'));
    expect(lists).toContain('{Alpha}');
    expect(lists).toContain('Case Alpha');
    expect(lists).not.toContain('Beta');
    // (its text is kept, as a tracked deletion)
    expect(out).toContain('Hidden');
  });
});

describe('Saved lists, photos and names, further', () => {
  it('lists nothing of a deleted table, whose entries are only in the table itself', async () => {
    const rev = 'del|Researcher|2026-10-14T21:00:00Z';
    const table = { rows: [[{ runs: [{ text: 'Cell' }], paras: [{ xe: [{ main: 'Gamma' }], ta: [{ short: 'Case Gamma', long: 'Case Gamma', cat: 1 }] }] }]], cols: [100] } as unknown as TableData;
    const make = (r: Partial<TextRun>) => doc([{ text: 'Kept\n' }, { text: OBJECT_CHAR, obj: 3, ...r }, { text: '\n' }, { text: OBJECT_CHAR, obj: 1 }, { text: '\n' }, { text: OBJECT_CHAR, obj: 2 }], [{ xe: [{ main: 'Alpha' }] }, {}, {}, {}], { 1: { kind: 'index' } as DocObject, 2: { kind: 'toa', cat: 0 } as DocObject, 3: { kind: 'table', table } as DocObject });
    expect(latin(await writeRtf(make({})))).toContain('{Gamma}');
    const out = latin(await writeRtf(make({ rev })));
    expect(out).toContain('{Alpha}');
    // (the table stays in the file with its deletion marked, so rejecting that brings it back, its entries with it)
    expect(out).toMatch(/\\intbl.*XE "Gamma".*\\deleted.*Cell/);
    expect(out.split('\n').filter((l) => l.includes('Gamma') && !l.includes('\\intbl'))).toEqual([]);
  });
  it('stands a photo upright that was taken sideways, whatever name its type has', async () => {
    // (Exif 2.32, 4.6.2: an APP1 segment, a big-endian TIFF header and one entry, Orientation (0x0112) = 6; then an 8 by 4 frame header)
    const jpeg = [0xff, 0xd8, 0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0,
      0xff, 0xc0, 0, 11, 8, 0, 4, 0, 8, 1, 1, 0x11, 0, 0xff, 0xd9];
    for (const mime of ['image/jpeg', 'image/pjpeg']) {
      const d = doc([{ text: OBJECT_CHAR, obj: 1 }], [{}], { 1: { kind: 'picture', src: `data:${mime};base64,${btoa(String.fromCharCode(...jpeg))}`, w: 20, h: 40 } as DocObject });
      const out = latin(await writeRtf(d, { svgToPng: async () => Uint8Array.from(PNG.match(/../g)!, (x) => parseInt(x, 16)) }));
      expect(srcTurn((d.objects[1] as { src: string }).src)).toBe(6);
      expect([mime, out.includes('\\pngblip')]).toEqual([mime, true]);
    }
  });
});

describe('Opened RTF', () => {
  const shp = (inner: string) => `{\\shp{\\*\\shpinst\\shpleft0\\shptop0\\shpright2160\\shpbottom1440\\shpwr3${inner}}}`;
  const pic = shp(`{\\sp{\\sn shapeType}{\\sv 75}}{\\sp{\\sn pib}{\\sv {\\pict\\pngblip\\picw40\\pich30\\picwgoal800\\pichgoal600 ${PNG}}}}`);
  it('keeps a floating picture held only in a shape\'s properties inside a text box, and in a footnote there', () => {
    expect(objs(rtf(`Body ${pic}\\par`), 'picture')).toHaveLength(1);
    for (const at of [pic, `{\\footnote Note ${pic}}`]) {
      const d = rtf(`Body ${shp(`{\\shptxt In the box ${at} after\\par}`)}\\par`);
      expect(objs(d, 'picture'), at.slice(0, 12)).toHaveLength(1);
      expect(rt.plainText(objs(d, 'textbox')[0]?.runs ?? [])).toContain('In the box');
    }
  });
});

describe('Saved Word files', () => {
  it('write a table\'s bookmark once where a form field in it has its name in other capitals', async () => {
    const table = { rows: [[{ runs: [{ text: OBJECT_CHAR, obj: 2 }] }]], cols: [100] } as unknown as TableData;
    const d = doc([{ text: OBJECT_CHAR, obj: 1 }, { text: '\nText' }], [{ marks: ['MASS', 'Yield', 'yield'] }, {}], { 1: { kind: 'table', table } as DocObject, 2: { kind: 'form', type: 'text', name: 'Mass' } as DocObject });
    const names = [...strFromU8(unzipSync(await writeDocx(d, deps))['word/document.xml']).matchAll(/<w:bookmarkStart [^>]*w:name="([^"]*)"/g)].map((m) => m[1]);
    expect(names.map((n) => n.toLowerCase()).sort()).toEqual(['mass', 'yield']);
    const para = strFromU8(unzipSync(await writeDocx(doc([{ text: 'Text' }], [{ marks: ['Yield', 'yield'] }]), deps))['word/document.xml']);
    expect(para.match(/<w:bookmarkStart /g)).toHaveLength(1);
  });
});

describe('Pasted code', () => {
  const text = (html: string) => rt.plainText(htmlToRich(html)?.runs ?? []);
  it('keeps a line break at the end of a colored word', () => {
    expect(text('<pre><span>a\n</span><span>b</span></pre>')).toBe('a\nb');
    expect(text('<pre><code><span><b>a\n</b></span>b\n</code></pre>')).toBe('a\nb');
    expect(text('<pre><span>a\n</span></pre><p>c</p>')).toBe('a\nc');
    expect(text('<div style="white-space:pre"><span>a\n</span><p>c</p></div>')).toBe('a\nc');
  });
  it('and adds none at the end of the code, whatever empty tag or comment stands there', () => {
    expect(text('<!--StartFragment--><span style="white-space:pre">a\n</span><!--EndFragment-->')).toBe('a');
    for (const x of ['<!-- c -->', '<span></span>', '<b></b><!-- c -->', '<samp><i></i></samp>', '<wbr>', '\n']) expect(text(`<pre><span>a\n</span>${x}</pre><p>c</p>`), x).toBe('a\nc');
  });
});
