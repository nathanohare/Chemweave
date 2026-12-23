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
function odt(body: string, layout: string): Uint8Array {
  return zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ONS}><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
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
    const rev = 'del|Robin|2026-10-14T21:00:00Z';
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

describe('Saved OpenDocument contents', () => {
  it('has its page numbers at the right of the section it stands in', async () => {
    const toc = { kind: 'toc', levels: 2 } as DocObject;
    const wide = { w: 1224, h: 792 };
    const make = (section?: ParaStyle['section']) => doc([{ text: 'Methods\n' }, { text: OBJECT_CHAR, obj: 1 }, { text: '\nText' }], [{ style: 'Heading1' }, section ? { section } : {}, {}], { 1: toc });
    const content = async (d: DocText) => strFromU8(unzipSync(await writeOdt(d))['content.xml']);
    const stops = (x: string) => [...x.matchAll(/style:position="([\d.]+)pt" style:type="right"/g)].map((m) => +m[1]);
    expect(stops(await content(make()))).toEqual([]);
    // (17 inches less two margins of 1 inch; two columns with half an inch between them)
    expect(stops(await content(make({ kind: 'nextPage', page: { ...defaultPage(), ...wide } })))).toEqual([1080]);
    expect(stops(await content(make({ kind: 'nextPage', page: { ...defaultPage(), ...wide, cols: 2, colGap: 36 } })))).toEqual([522]);
  });
});

describe('Saved Word files', () => {
  it('write a table\'s bookmark once where a form field in it has its name in other capitals', async () => {
    const table = { rows: [[{ runs: [{ text: OBJECT_CHAR, obj: 2 }] }]], cols: [100] } as unknown as TableData;
    const d = doc([{ text: OBJECT_CHAR, obj: 1 }, { text: '\nText' }], [{ marks: ['MASS', 'Yield', 'yield'] }, {}], { 1: { kind: 'table', table } as DocObject, 2: { kind: 'form', type: 'text', name: 'Mass' } as DocObject });
    const names = [...strFromU8(unzipSync(await writeDocx(d, deps))['word/document.xml']).matchAll(/<w:bookmarkStart [^>]*w:name="([^"]*)"/g)].map((m) => m[1]);
    expect(names.map((n) => n.toLowerCase()).sort()).toEqual(['mass', 'yield']);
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
});
