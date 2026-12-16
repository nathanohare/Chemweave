// @vitest-environment jsdom
//
// Word, RTF and ODT lows: one describe block for each item taken. Every file
// here is built in the test itself (simulated, not made by Word, LibreOffice or any other program).
// Word's XML is ECMA-376 Part 1 (w:ins 17.13.5.18, w:del 17.13.5.14, w:tblPr/w:shd, DrawingML cNvPr hidden);
// OpenDocument's is ODF 1.3 Part 3 (text:a 6.1.8, draw:frame 10.4.2, text:list 5.3.1, table:number-rows-repeated 19.675);
// RTF is the 1.9.1 spec (\sect, Section Formatting Properties; \listlevel, List Table); the .doc layout is [MS-DOC] 2.5.4 FibRgLw97.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readDoc } from '../src/io/doc-binary';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { tableHtml } from '../src/io/table-clip';
import { resolveTable } from '../src/document/table-styles';
import { deleteColumn, insertColumn, setColumnAlign } from '../src/table';
import { makeDoc } from './doc-binary-maker';
import { defaultHeaderFooter, fieldTexts, newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { revText } from '../src/document/revisions';
import type { ParaStyle, TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return new Uint8Array(); } };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const bytesText = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

/** A document of plain paragraphs (text joined by line feeds), each with the paragraph settings given. */
function docOf(text: string, paras: Partial<ParaStyle>[] = []): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const n = text.split('\n').length;
  return { ...d, runs: [{ ...N, text }], paras: Array.from({ length: n }, (_, i) => paraFromStyle(d.styles.Normal, paras[i] ?? {})) };
}

// ---------------------------------------------------------------- 1. pictures with effects in files

describe('picture effects: the picture a file gets is worked at more than the screen\'s 4096 pixels', () => {
  const real = { ctx: HTMLCanvasElement.prototype.getContext, blob: HTMLCanvasElement.prototype.toBlob };
  let sizes: { w: number; h: number }[] = [];
  const IMG = { w: 6000, h: 10 };
  beforeEach(() => {
    sizes = [];
    // a pretend canvas: its size is noted when it is saved as PNG, and its pixels are a block of zeros
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
      const c = this;
      return new Proxy({}, {
        get: (_t, k) => (k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(c.width * c.height * 4) }) : () => undefined),
        set: () => true,
      });
    } as never;
    HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback) {
      sizes.push({ w: this.width, h: this.height });
      // (a canvas too big to be saved gives no PNG, as a browser's does)
      cb(this.width > failAbove ? null : { arrayBuffer: async () => new ArrayBuffer(4) } as unknown as Blob);
    } as never;
  });
  afterEach(() => { HTMLCanvasElement.prototype.getContext = real.ctx; HTMLCanvasElement.prototype.toBlob = real.blob; vi.resetModules(); vi.doUnmock('../src/render/images'); });

  let failAbove = Infinity;
  async function fxPngOf(img: { w: number; h: number }, fx: object, opts?: { large?: boolean }) {
    failAbove = Infinity;
    return fxPngWith(img, fx, opts);
  }
  async function fxPngWith(img: { w: number; h: number }, fx: object, opts?: { large?: boolean }) {
    vi.resetModules();
    vi.doMock('../src/render/images', async (orig) => ({ ...(await orig<typeof import('../src/render/images')>()), loadImage: async () => ({ width: img.w, height: img.h, naturalWidth: img.w, naturalHeight: img.h }) }));
    const m = await import('../src/render/picture-fx');
    const png = await (m.fxPng as (p: never, only?: undefined, o?: { large?: boolean }) => Promise<Uint8Array | null>)({ src: 'data:image/png;base64,AAAA', fx } as never, undefined, opts);
    return { ...sizes[0], png, tried: sizes.length };
  }

  it('keeps a photo wider than 4096 pixels at its own width when a brightness change is worked in for a file', async () => {
    const got = await fxPngOf(IMG, { bright: 0.2 }, { large: true });
    expect({ w: got.w, h: got.h }).toEqual({ w: 6000, h: 10 });
  });
  it('still keeps a canvas within 40 million pixels, shrinking a huge photo to fit', async () => {
    const got = await fxPngOf({ w: 12000, h: 12000 }, { shape: 'ellipse' }, { large: true });
    expect(got.w * got.h).toBeLessThanOrEqual(40_000_000);
    expect(got.w).toBeGreaterThan(4096);
    expect(got.w).toBe(got.h);
  });
  it('works at the screen\'s 4096 pixels for every other caller (no large size asked for)', async () => {
    const got = await fxPngOf(IMG, { bright: 0.2 });
    expect(got.w).toBe(4096);
  });
  it('makes the picture again at 4096 pixels when the large canvas cannot be saved, rather than leaving it out', async () => {
    failAbove = 4096;
    const got = await fxPngWith(IMG, { bright: 0.2 }, { large: true });
    expect(got.png).not.toBeNull();
    expect(got.tried).toBe(2);
    expect(sizes.map((x) => x.w)).toEqual([6000, 4096]);
  });
});

// ---------------------------------------------------------------- 2. .doc comments gate (already right)

describe('.doc reader: the comments story count (ccpAtn, long 7) needs cslw of 8, the endnotes (ccpEdn, long 8) 9 (already right: pinned)', () => {
  // [MS-DOC] 2.5.4 FibRgLw97: cslw counts the longs it holds; ccpAtn is the 8th (byte 28), ccpEdn the 9th (byte 32)
  const warned = (cslw: number) => {
    const streams = cfbStreams(makeDoc([{ text: 'Textbook ethanol, C2H5OH.\r' }], [], undefined, { ccpAtn: 7, ccpEdn: 7 }));
    const wd = streams.get('WordDocument')!.slice();
    // FibBase is 32 bytes; csw (a short) and FibRgW97 (csw shorts) follow; then cslw (a short)
    const at = 34 + (wd[32] | (wd[33] << 8)) * 2;
    wd[at] = cslw & 255; wd[at + 1] = cslw >> 8;
    // the FibRgFcLcb97 (its count, then 93 pairs) follows the longs directly: moved to where the shorter list ends
    const lw = at + 2, oldAt = lw + 22 * 4, newAt = lw + cslw * 4;
    if (cslw < 22) wd.set(wd.slice(oldAt, oldAt + 2 + 93 * 8), newAt);
    const { warnings } = readDoc(writeCfb([...[...streams].map(([k, v]): [string, Uint8Array] => [k, k === 'WordDocument' ? wd : v])]));
    return warnings.map((w) => w.split(' were')[0]).filter((w) => w === 'Comments' || w === 'Endnotes').sort();
  };
  it('reads the comments count from a list of 8 longs, and not the endnotes', () => {
    expect(warned(8)).toEqual(['Comments']);
  });
  it('reads neither from a list of 7', () => {
    expect(warned(7)).toEqual([]);
  });
  it('reads both from a list of 9 or the usual 22', () => {
    expect(warned(9)).toEqual(['Comments', 'Endnotes']);
    expect(warned(22)).toEqual(['Comments', 'Endnotes']);
  });
});

// ---------------------------------------------------------------- 4. a copied table's columns

describe('a table copied as HTML: columns with no alignment', () => {
  const t: TableData = { cols: [60, 60, 60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }, { runs: [{ text: 'C' }] }]] };
  const aligns = (html: string) => [...html.matchAll(/text-align:(\w+)/g)].map((m) => m[1]);
  it('are left in a Document table, as the Word, RTF and OpenDocument writers have them', () => {
    expect(aligns(tableHtml(t, { document: true }))).toEqual(['left', 'left', 'left']);
  });
  it('keep a column\'s or cell\'s own alignment in a Document table', () => {
    const own: TableData = { ...t, align: ['left', 'right', 'center'], rows: [[{ runs: [{ text: 'A' }], align: 'right' }, { runs: [{ text: 'B' }] }, { runs: [{ text: 'C' }] }]] };
    expect(aligns(tableHtml(own, { document: true }))).toEqual(['right', 'right', 'center']);
  });
  it('are still centered after the first in a drawing\'s table', () => {
    expect(aligns(tableHtml(t))).toEqual(['left', 'center', 'center']);
  });
});

// ---------------------------------------------------------------- 5. ODT text boxes in links

describe('ODT: a text box inside a link keeps the link (as a picture does)', () => {
  const LINK = 'https://example.org/notes';
  const withBox = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const box: DocObject = { kind: 'textbox', runs: [{ ...N, text: 'Boxed text' }], w: 120, float: { wrap: 'topBottom', x: 0, y: 0, inline: true } };
    return { ...d, objects: { 1: box }, runs: [{ ...N, text: 'See ' }, { ...objectRun(1, N), link: LINK }], paras: [paraFromStyle(d.styles.Normal, {})] };
  };
  it('is written inside the link', async () => {
    const out = await writeOdt(withBox());
    const content = strFromU8(unzipSync(out)['content.xml']);
    expect(content).toMatch(/<text:a [^>]*xlink:href="https:\/\/example\.org\/notes"[^>]*><draw:frame [^>]*><draw:text-box/);
  });
  it('is read back with the link on its place in the text', async () => {
    const { doc } = readOdt(await writeOdt(withBox()));
    const run = doc.runs.find((r) => r.obj !== undefined);
    expect(run?.link).toBe(LINK);
    expect(doc.objects[run!.obj!].kind).toBe('textbox');
  });
});

// ---------------------------------------------------------------- 6. ODT repeated picture rows

describe('ODT reader: a row of pictures repeated many times is capped by how many objects it makes', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
    + 'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
  const file = (rows: number) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['Pictures/a.png', PNG, false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3"><office:body><office:text><table:table table:name="T"><table:table-column/>`
      + `<table:table-row table:number-rows-repeated="${rows}"><table:table-cell><text:p><draw:frame draw:name="f" text:anchor-type="as-char" svg:width="10pt" svg:height="10pt"><draw:image xlink:href="Pictures/a.png"/></draw:frame></text:p></table:table-cell></table:table-row>`
      + `</table:table></office:text></office:body></office:document-content>`), true],
  ]);
  const pictures = (d: DocText) => Object.values(d.objects).filter((o) => o.kind === 'picture').length;
  it('holds at most 10,000 copies of the picture, and says the table was cut', () => {
    // (20,000 copies of a 100-character picture are far inside the text budget, which counted only their data)
    const { doc, warnings } = readOdt(file(20000));
    expect(pictures(doc)).toBeLessThanOrEqual(10_001);
    expect(pictures(doc)).toBeGreaterThan(5000);
    expect(warnings.some((w) => /too many pictures or other objects/.test(w))).toBe(true);
  });
  it('reads an ordinary repeat whole, with no note', () => {
    const { doc, warnings } = readOdt(file(30));
    expect(pictures(doc)).toBe(30);
    expect(warnings.filter((w) => /too many/.test(w))).toEqual([]);
  });
});

// ---------------------------------------------------------------- 7. RTF bullets from the library

describe('RTF reader: a bullet from the bullet library comes back as that bullet', () => {
  const read = async (paras: Partial<ParaStyle>[]) => readRtf(await writeRtf(docOf(paras.map((_, i) => `Item ${i + 1}`).join('\n'), paras))).doc;
  it('keeps a star, a check mark and an arrow bullet', async () => {
    // (one document for each: a list's levels have one bullet each in an RTF file)
    const got: (string | undefined)[] = [];
    for (const bullet of ['★', '✓', '➢']) got.push((await read([{ list: 'bullet', bullet }])).paras[0].bullet);
    expect(got).toEqual(['★', '✓', '➢']);
  });
  it('keeps the level\'s own bullet as no bullet of its own', async () => {
    const doc = await read([{ list: 'bullet' }, { list: 'bullet', level: 1 }]);
    expect(doc.paras.map((p) => p.bullet)).toEqual([undefined, undefined]);
  });
  it('keeps a library bullet at a deeper level', async () => {
    const doc = await read([{ list: 'bullet', bullet: '■', level: 1 }]);
    expect(doc.paras[0]).toMatchObject({ list: 'bullet', level: 1, bullet: '■' });
  });
});

// ---------------------------------------------------------------- 8. Word: hidden grouped picture, table shading

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" '
  + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const EMU = 12700;
/** A Word file with the body given, and any extra parts (and their relationships). */
function wordFile(body: string, parts: Record<string, string> = {}, rels = '', sect = ''): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/media/image1.png': PNG,
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="${REL}image" Target="media/image1.png"/>${rels}</Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W_NS}><w:body>${body}<w:sectPr>${sect}<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    ...Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])),
  });
}

const groupPic = (id: number, x: number, y: number, extra = '') => `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"${extra}/><pic:cNvPicPr/></pic:nvPicPr>`
  + `<pic:blipFill><a:blip r:embed="rId5"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${50 * EMU}" cy="${50 * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
const groupShape = (id: number, x: number, y: number) => `<wps:wsp><wps:cNvPr id="${id}" name="Rectangle ${id}"/><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${80 * EMU}" cy="${80 * EMU}"/></a:xfrm>`
  + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></wps:spPr><wps:bodyPr/></wps:wsp>`;
const groupOf = (members: string) => `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wpg wps"><w:drawing>`
  + `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="5" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">`
  + `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
  + `<wp:extent cx="${200 * EMU}" cy="${100 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="3" name="Group 3"/><wp:cNvGraphicFramePr/>`
  + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp><wpg:cNvGrpSpPr/>`
  + `<wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${200 * EMU}" cy="${100 * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${200 * EMU}" cy="${100 * EMU}"/></a:xfrm></wpg:grpSpPr>`
  + `${members}</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:r><w:t>group</w:t></w:r></mc:Fallback></mc:AlternateContent></w:r></w:p>`;

type Fl = { hidden?: boolean; z?: number };
const floatsOf = (d: DocText, kind: string) => Object.values(d.objects).filter((o) => o.kind === kind).map((o) => (o as unknown as { float?: Fl }).float);

describe('Word: a hidden mark on a grouped picture\'s own cNvPr (Selection Pane)', () => {
  it('hides that picture and not the others in the group', async () => {
    const { doc } = await readDocx(wordFile(groupOf(groupPic(31, 0, 0) + groupPic(32, 100 * EMU, 0, ' hidden="1"'))));
    const f = floatsOf(doc, 'picture');
    expect(f).toHaveLength(2);
    expect(f.map((x) => !!x?.hidden)).toEqual([false, true]);
  });
});

describe('Word: shading on the whole table (w:tblPr/w:shd) is each cell\'s shading unless the cell has its own', () => {
  const cell = (text: string, shd = '') => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${shd}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
  const table = (shd: string) => `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${shd}</w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>`
    + `<w:tr>${cell('Entry')}${cell('Yield', '<w:shd w:val="clear" w:color="auto" w:fill="00FF00"/>')}</w:tr></w:tbl><w:p/>`;
  const read = async (shd: string) => {
    const { doc } = await readDocx(wordFile(table(shd)));
    const o = Object.values(doc.objects).find((x) => x.kind === 'table');
    return o?.kind === 'table' ? o.table : null;
  };
  it('gives a cell with no shading of its own the table\'s', async () => {
    const t = await read('<w:shd w:val="clear" w:color="auto" w:fill="FFFF00"/>');
    expect(t?.rows[0][0].fill).toBe('#ffff00');
  });
  it('leaves a cell\'s own shading as it is', async () => {
    const t = await read('<w:shd w:val="clear" w:color="auto" w:fill="FFFF00"/>');
    expect(t?.rows[0][1].fill).toBe('#00ff00');
  });
  it('shades nothing when the table has none', async () => {
    const t = await read('');
    expect(t?.rows[0][0].fill).toBeUndefined();
  });
});

// ---------------------------------------------------------------- 10. Word headers with tracked changes

describe('Word: a header with a tracked insertion or deletion is kept as Word\'s paragraphs, where the change shows', () => {
  const HDR = (inner: string) => `<?xml version="1.0"?><w:hdr ${W_NS}><w:p><w:r><w:t xml:space="preserve">Example Lab </w:t></w:r>${inner}</w:p></w:hdr>`;
  const file = (inner: string) => wordFile('<w:p><w:r><w:t>Body</w:t></w:r></w:p>', { 'word/header1.xml': HDR(inner) },
    `<Relationship Id="rId9" Type="${REL}header" Target="header1.xml"/>`, '<w:headerReference w:type="default" r:id="rId9"/>');
  const rev = (kind: string) => `<w:${kind} w:id="1" w:author="Reviewer" w:date="2026-01-06T11:00:00Z">`;
  it('keeps an inserted run as a tracked insertion', async () => {
    const { doc } = await readDocx(file(`${rev('ins')}<w:r><w:t>notebook</w:t></w:r></w:ins>`));
    const body = doc.hf.bodies?.header;
    expect(body).toBeDefined();
    expect(body!.runs.some((r) => r.text.includes('notebook') && r.rev?.startsWith('ins|Reviewer'))).toBe(true);
  });
  it('keeps a deleted run as a tracked deletion, not dropped', async () => {
    const { doc } = await readDocx(file(`${rev('del')}<w:r><w:delText>draft</w:delText></w:r></w:del>`));
    const body = doc.hf.bodies?.header;
    expect(body?.runs.some((r) => r.text.includes('draft') && r.rev?.startsWith('del|Reviewer'))).toBe(true);
  });
  it('still reads a header with no tracked change as plain text at its left', async () => {
    const { doc } = await readDocx(file('<w:r><w:t>notebook</w:t></w:r>'));
    expect(doc.hf.bodies?.header).toBeUndefined();
    expect(doc.hf.header[0]).toBe('Example Lab notebook');
  });
});

// ---------------------------------------------------------------- 15/16. RTF: an empty paragraph before a section break

describe('RTF: the empty paragraph at a section break in a file saved here', () => {
  const sectioned = (text: string, at: number) => docOf(text, Array.from({ length: text.split('\n').length }, (_, i) => (i === at ? { section: { kind: 'nextPage' as const } } : {})));
  it('is kept when it comes just before the break', async () => {
    const { doc } = readRtf(await writeRtf(sectioned('One\n\nTwo', 2)));
    expect(rt.plainText(doc.runs)).toBe('One\n\nTwo');
    expect(doc.paras.map((p) => !!p.section)).toEqual([false, false, true]);
  });
  it('is kept when it is the first paragraph, and the section break after it too', async () => {
    const { doc } = readRtf(await writeRtf(sectioned('\nTwo', 1)));
    expect(rt.plainText(doc.runs)).toBe('\nTwo');
    expect(doc.paras.map((p) => !!p.section)).toEqual([false, true]);
  });
  it('does not add a paragraph where the break follows text (the paragraph before ends at \\sect)', async () => {
    const { doc } = readRtf(await writeRtf(sectioned('One\nTwo', 1)));
    expect(rt.plainText(doc.runs)).toBe('One\nTwo');
    expect(doc.paras.map((p) => !!p.section)).toEqual([false, true]);
  });
  it('reads a \\sect another program writes after a paragraph\'s own \\par as just the break', () => {
    const src = String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0 Times New Roman;}}\sectd\pard One\par\sect\sectd\pard Two\par}`;
    const { doc } = readRtf(new TextEncoder().encode(src));
    expect(rt.plainText(doc.runs)).toBe('One\nTwo');
  });
});

// ---------------------------------------------------------------- 17. ODT: titles scan, header/footer lists

describe('ODT reader: paragraphs in the table title style inside a list item are looked at once', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const file = (n: number) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3"><office:body><office:text><text:list><text:list-item>${'<text:p text:style-name="Table_20_Title">x</text:p>'.repeat(n)}</text:list-item></text:list></office:text></office:body></office:document-content>`), true],
  ]);
  /** How many attribute reads reading n such paragraphs takes (the scan for a table under them reads each paragraph's style). */
  const reads = (n: number) => {
    const spy = vi.spyOn(Element.prototype, 'getAttributeNS');
    try { readOdt(file(n)); return spy.mock.calls.length; } finally { spy.mockRestore(); }
  };
  it('reads twice the paragraphs with about twice the work, not four times', () => {
    const small = reads(800), big = reads(1600);
    expect(big / small).toBeLessThan(2.6);
  });
  it('keeps every paragraph', () => {
    expect(readOdt(file(50)).doc.paras).toHaveLength(50);
  });
});

describe('ODT writer: a bulleted or numbered paragraph in a header keeps its list', () => {
  const withHeader = (list: 'bullet' | 'number'): DocText => {
    const d = docOf('Body');
    const N = runStyleOf(d.styles.Normal);
    return { ...d, hf: { ...defaultHeaderFooter(), bodies: { header: { runs: [{ ...N, text: 'First point\nSecond point' }], paras: [{ list }, { list }] } } } };
  };
  it('writes the header\'s items as a list', async () => {
    const styles = strFromU8(unzipSync(await writeOdt(withHeader('bullet')))['styles.xml']);
    const header = /<style:header>[\s\S]*?<\/style:header>/.exec(styles)?.[0] ?? '';
    expect(header).toMatch(/<text:list text:style-name="Bullets"><text:list-item><text:p [^>]*>(<text:span [^>]*>)?First point(<\/text:span>)?<\/text:p><\/text:list-item><text:list-item><text:p [^>]*>(<text:span [^>]*>)?Second point(<\/text:span>)?<\/text:p><\/text:list-item><\/text:list>/);
  });
  it('opens it again with its numbered items', async () => {
    const { doc } = readOdt(await writeOdt(withHeader('number')));
    const body = doc.hf.bodies?.header;
    expect(body?.paras?.map((p) => p.list)).toEqual(['number', 'number']);
  });
});

// ---------------------------------------------------------------- 18. Word: an insertion accepted in Word in a drawn table

describe('Word: an insertion in a drawn table that was accepted in Word comes back as plain text', () => {
  const who = { author: 'Reviewer', date: '2026-01-06T11:00:00Z' };
  const drawn = (): DocText => {
    const table: TableData = { cols: [120], head: 0, lines: 'acs', rows: [[{ runs: [{ text: 'Yield ' }, { text: 'high', rev: revText({ kind: 'ins', ...who }) }] }]] };
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 120, y2: 20, table }] } as never;
    const d = newDocument();
    return { ...d, objects: { 1: { kind: 'drawing', contents, scale: 0.5 } }, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})] };
  };
  const cellRuns = async (bytes: Uint8Array) => {
    const { doc } = await readDocx(bytes);
    const o = Object.values(doc.objects).find((x) => x.kind === 'drawing');
    const table = o?.kind === 'drawing' ? (o.contents.shapes as { table?: TableData }[]).find((s) => s.table)?.table : undefined;
    return table?.rows[0][0].runs ?? [];
  };
  it('is saved as a tracked insertion and read back as one (nothing accepted)', async () => {
    const bytes = await writeDocx(drawn(), deps);
    expect(strFromU8(unzipSync(bytes)['word/document.xml'])).toMatch(/<w:ins [^>]*>/);
    expect((await cellRuns(bytes)).find((r) => r.text.includes('high'))?.rev).toMatch(/^ins\|Reviewer/);
  });
  it('is plain text once Word takes the w:ins off the run (Accept)', async () => {
    const parts = unzipSync(await writeDocx(drawn(), deps));
    const x = strFromU8(parts['word/document.xml']);
    const accepted = x.replace(/<w:ins [^>]*>/g, '').replace(/<\/w:ins>/g, '');
    expect(accepted).not.toBe(x);
    const bytes = zipSync({ ...parts, 'word/document.xml': strToU8(accepted) });
    const runs = await cellRuns(bytes);
    expect(runs.map((r) => r.text).join('')).toContain('high');
    expect(runs.every((r) => !r.rev)).toBe(true);
  });
});

// ---------------------------------------------------------------- 19. RTF: a caption number in hidden text

describe('RTF reader: a SEQ field inside hidden text stays hidden', () => {
  const read = (body: string) => readRtf(new TextEncoder().encode(String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0 Times New Roman;}}\pard ${body}\par}`)).doc;
  const seqs = (d: DocText) => Object.values(d.objects).filter((o) => o.kind === 'seq');
  // what each caption number of the document shows, in the order of the text
  const shown = (d: DocText) => { const t = fieldTexts(d); return d.runs.filter((r) => r.obj !== undefined && d.objects[r.obj]?.kind === 'seq').map((r) => t.get(r.obj!)); };
  it('shows nothing for a field in a hidden group', () => {
    const d = read(String.raw`Figure {\v {\field{\*\fldinst SEQ Figure \\* ARABIC}{\fldrslt 1}}} caption`);
    expect(shown(d)).toEqual(['\u200b']);
    expect(rt.plainText(d.runs)).not.toContain('1');
  });
  it('shows nothing for a field whose result is all hidden', () => {
    const d = read(String.raw`Figure {\field{\*\fldinst SEQ Figure \\* ARABIC}{\fldrslt {\v 1}}} caption`);
    expect(shown(d)).toEqual(['\u200b']);
  });
  it('still shows the number of a field in shown text', () => {
    const d = read(String.raw`Figure {\field{\*\fldinst SEQ Figure \\* ARABIC}{\fldrslt 1}} caption`);
    expect(seqs(d)).toHaveLength(1);
    expect(shown(d)).toEqual(['1']);
  });
  it('shows the number of a field whose result is only partly hidden', () => {
    const d = read(String.raw`Figure {\field{\*\fldinst SEQ Figure \\* ARABIC}{\fldrslt {\v x}1}} caption`);
    expect(seqs(d)).toHaveLength(1);
    expect(shown(d)).toEqual(['1']);
  });
  it('counts a hidden field, so the caption after it is one higher (as Word counts it)', () => {
    const d = read(String.raw`{\v {\field{\*\fldinst SEQ Figure \\* ARABIC}{\fldrslt 1}}}Figure {\field{\*\fldinst SEQ Figure \\* ARABIC}{\fldrslt 2}} caption`);
    expect(shown(d)).toEqual(['\u200b', '2']);
  });
  it('counts a field with \\h (its result hidden) and shows nothing for it', () => {
    const d = read(String.raw`{\field{\*\fldinst SEQ Figure \\h}{\fldrslt 1}}Figure {\field{\*\fldinst SEQ Figure \\* ARABIC}{\fldrslt 2}} caption`);
    expect(shown(d)).toEqual(['\u200b', '2']);
  });
});

// ---------------------------------------------------------------- 20. Word: a content control round a whole table

describe('Word: a content control round a whole table is kept on its paragraph', () => {
  const cell = (t: string) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  const table = `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${cell('Entry')}${cell('Yield')}</w:tr></w:tbl>`;
  const body = `<w:sdt><w:sdtPr><w:alias w:val="Results"/><w:tag w:val="results"/><w:id w:val="42"/></w:sdtPr><w:sdtContent>${table}<w:p/></w:sdtContent></w:sdt><w:p><w:r><w:t>After</w:t></w:r></w:p>`;
  it('puts the control on the table\'s paragraph, and not on the paragraph after it', async () => {
    const { doc } = await readDocx(wordFile(body));
    const at = doc.paras.findIndex((_, i) => rt.plainText(doc.runs).split('\n')[i]?.includes('￼'));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(doc.paras[at].cc).toBeDefined();
    expect(doc.paras[doc.paras.length - 1].cc).toBeUndefined();
  });
  it('is written round the table again when the file is saved', async () => {
    const { doc } = await readDocx(wordFile(body));
    const xml = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    expect(xml).toMatch(/<w:sdt>[\s\S]*?<w:tbl>/);
    expect(xml).toContain('w:val="results"');
  });
});

// ---------------------------------------------------------------- 23. Word: a picture in front of a shape in a group

describe('Word: in a group, a picture drawn after (in front of) an opaque shape stays in front', () => {
  const zOf = (d: DocText, kind: string) => (floatsOf(d, kind)[0] ?? {}).z;
  it('puts the picture above the shape when it comes after it in the group', async () => {
    const { doc } = await readDocx(wordFile(groupOf(groupShape(21, 0, 0) + groupPic(31, 10 * EMU, 10 * EMU))));
    const pz = zOf(doc, 'picture'), sz = zOf(doc, 'textbox');
    expect(pz).toBeDefined();
    expect(sz).toBeDefined();
    expect(pz!).toBeGreaterThan(sz!);
  });
  it('keeps the picture below the shape when it comes before it', async () => {
    const { doc } = await readDocx(wordFile(groupOf(groupPic(31, 10 * EMU, 10 * EMU) + groupShape(21, 0, 0))));
    const pz = zOf(doc, 'picture') ?? 0, sz = zOf(doc, 'textbox') ?? 0;
    expect(sz).toBeGreaterThanOrEqual(pz);
  });
});

// ---------------------------------------------------------------- review fixes

describe('RTF: a table before a section break in a file saved here', () => {
  const withTable = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [72, 72], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]] };
    return {
      ...d, objects: { 1: { kind: 'table', table } },
      runs: [{ ...N, text: 'One\n' }, objectRun(1, N), { ...N, text: '\nTwo' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { section: { kind: 'nextPage' } })],
    };
  };
  it('opens with no empty paragraph between the table and the new section', async () => {
    const { doc } = readRtf(await writeRtf(withTable()));
    expect(doc.paras).toHaveLength(3);
    expect(rt.plainText(doc.runs).split('\n').map((x) => x.replace('￼', 'T'))).toEqual(['One', 'T', 'Two']);
    expect(doc.paras.map((p) => !!p.section)).toEqual([false, false, true]);
  });
});

describe('RTF: a bullet that differs from the others in its list', () => {
  it('comes back on its own paragraph, not as the first one\'s', async () => {
    const doc = docOf('A\nB\nC', [{ list: 'bullet', bullet: '★' }, { list: 'bullet' }, { list: 'bullet', bullet: '✓' }]);
    const back = readRtf(await writeRtf(doc)).doc;
    expect(back.paras.map((p) => p.bullet)).toEqual(['★', undefined, '✓']);
  });
  it('keeps the same bullet in one list, and a deeper level\'s own', async () => {
    const doc = docOf('A\nB\nC', [{ list: 'bullet', bullet: '★' }, { list: 'bullet', bullet: '★' }, { list: 'bullet', bullet: '■', level: 1 }]);
    const back = readRtf(await writeRtf(doc)).doc;
    expect(back.paras.map((p) => p.bullet)).toEqual(['★', '★', '■']);
  });
});

describe('a table copied as HTML: alignment set on the cell\'s only paragraph', () => {
  const para = (align: 'left' | 'center' | 'right'): TableData => ({ cols: [60, 60], head: 0, lines: 'grid', align: ['center', 'center'], rows: [[{ runs: [{ text: 'A' }], paras: [{ align }] }, { runs: [{ text: 'B' }] }]] });
  const aligns = (html: string) => [...html.matchAll(/text-align:(\w+)/g)].map((m) => m[1]);
  it('is the cell\'s alignment (a table opened from RTF or OpenDocument has it there)', () => {
    expect(aligns(tableHtml(para('right'), { document: true }))).toEqual(['right', 'center']);
  });
  it('is read from a table opened from RTF', async () => {
    const t: TableData = { cols: [72, 72], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }], align: 'right' }, { runs: [{ text: 'B' }] }]] };
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const { doc } = readRtf(await writeRtf({ ...d, objects: { 1: { kind: 'table', table: t } }, runs: [objectRun(1, N), { ...N, text: '\n' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})] }));
    const o = Object.values(doc.objects).find((x) => x.kind === 'table');
    expect(o?.kind === 'table' ? aligns(tableHtml(o.table, { document: true })) : []).toEqual(['right', 'left']);
  });
});

describe('Document table commands: a column with no alignment set is left, not centered', () => {
  const t: TableData = { cols: [60, 60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]] };
  it('insertColumn keeps the other columns and the new one left', () => {
    expect(insertColumn(t, 1, undefined, 'left').align).toEqual(['left', 'left', 'left']);
  });
  it('deleteColumn keeps the columns left', () => {
    expect(deleteColumn({ ...t, cols: [60, 60, 60], rows: [[...t.rows[0], { runs: [{ text: 'C' }] }]] }, 0, 'left').align).toEqual(['left', 'left']);
  });
  it('setColumnAlign leaves the other columns left', () => {
    expect(setColumnAlign(t, 0, 'right', 'left').align).toEqual(['right', 'left']);
  });
  it('a drawing\'s table keeps its own default, the columns after the first centered', () => {
    expect(insertColumn(t, 1).align).toEqual(['left', 'center', 'center']);
    expect(setColumnAlign(t, 0, 'right').align).toEqual(['right', 'center']);
  });
});

describe('Word: shading from the theme, the row and the table style', () => {
  const THEME = `<?xml version="1.0"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="Test">`
    + '<a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="222222"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2>'
    + '<a:accent1><a:srgbClr val="FF0000"/></a:accent1><a:accent2><a:srgbClr val="0000FF"/></a:accent2></a:clrScheme></a:themeElements></a:theme>';
  const STYLES = (inner: string) => `<?xml version="1.0"?><w:styles ${W_NS}><w:style w:type="table" w:customStyle="1" w:styleId="Banded"><w:name w:val="Banded"/>${inner}</w:style></w:styles>`;
  const withParts = (body: string, styles = '') => wordFile(body, {
    'word/theme/theme1.xml': THEME, ...(styles ? { 'word/styles.xml': styles } : {}),
  }, `<Relationship Id="rId8" Type="${REL}theme" Target="theme/theme1.xml"/>${styles ? `<Relationship Id="rId9" Type="${REL}styles" Target="styles.xml"/>` : ''}`);
  const cell = (text: string, shd = '') => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${shd}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
  const tbl = (pr: string, rows: string) => `<w:tbl><w:tblPr>${pr}<w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>${rows}</w:tbl><w:p/>`;
  const read = async (bytes: Uint8Array) => {
    const { doc } = await readDocx(bytes);
    const o = Object.values(doc.objects).find((x) => x.kind === 'table');
    return { t: o?.kind === 'table' ? o.table : null, doc };
  };
  const THEME_SHD = '<w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="accent1"/>';
  const YELLOW = '<w:shd w:val="clear" w:color="auto" w:fill="FFFF00"/>';
  const GREEN = '00FF00';

  it('gives a cell its theme fill when w:fill is auto', async () => {
    const { t } = await read(withParts(tbl('', `<w:tr>${cell('A', THEME_SHD)}${cell('B')}</w:tr>`)));
    expect(t?.rows[0][0].fill).toBe('#ff0000');
    expect(t?.rows[0][1].fill).toBeUndefined();
  });
  it('lightens a theme fill by its tint', async () => {
    const tint = '<w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="accent2" w:themeFillTint="80"/>';
    const { t } = await read(withParts(tbl('', `<w:tr>${cell('A', tint)}${cell('B')}</w:tr>`)));
    const fill = t?.rows[0][0].fill ?? '';
    expect(fill).toMatch(/^#[0-9a-f]{6}$/);
    expect(fill).not.toBe('#0000ff');
    expect(parseInt(fill.slice(1, 3), 16)).toBeGreaterThan(0);
  });
  it('gives the whole table its theme fill', async () => {
    const { t } = await read(withParts(tbl(THEME_SHD, `<w:tr>${cell('A')}${cell('B')}</w:tr>`)));
    expect(t?.rows[0].map((c) => c.fill)).toEqual(['#ff0000', '#ff0000']);
  });
  it('sees a table style whose fill is only a theme fill', async () => {
    const styles = STYLES(`<w:tblStylePr w:type="firstRow"><w:tcPr>${THEME_SHD}</w:tcPr></w:tblStylePr>`);
    const { doc, t } = await read(withParts(tbl('<w:tblStyle w:val="Banded"/><w:tblLook w:firstRow="1" w:noHBand="1"/>', `<w:tr>${cell('A')}${cell('B')}</w:tr><w:tr>${cell('C')}${cell('D')}</w:tr>`), styles));
    expect(doc.tableStyles?.Banded?.parts.firstRow?.fill).toBe('#ff0000');
    expect(resolveTable(t!, doc.tableStyles).fill[0][0]).toBe('#ff0000');
  });
  it('draws the style\'s header fill over the table\'s own shading, which fills the cells the style leaves', async () => {
    const styles = STYLES(`<w:tblStylePr w:type="firstRow"><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="${GREEN}"/></w:tcPr></w:tblStylePr>`);
    const { doc, t } = await read(withParts(tbl(`<w:tblStyle w:val="Banded"/>${YELLOW}<w:tblLook w:firstRow="1" w:noHBand="1"/>`, `<w:tr>${cell('A')}${cell('B')}</w:tr><w:tr>${cell('C')}${cell('D')}</w:tr>`), styles));
    const fill = resolveTable(t!, doc.tableStyles).fill;
    expect(fill[0]).toEqual(['#00ff00', '#00ff00']);
    expect(fill[1]).toEqual(['#ffff00', '#ffff00']);
  });
  it('draws a cell\'s own shading over the style, and a row\'s exception (w:tblPrEx) over the table\'s', async () => {
    const styles = STYLES(`<w:tblStylePr w:type="firstRow"><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="${GREEN}"/></w:tcPr></w:tblStylePr>`);
    const own = '<w:shd w:val="clear" w:color="auto" w:fill="FF00FF"/>';
    const ex = '<w:tblPrEx><w:shd w:val="clear" w:color="auto" w:fill="00FFFF"/></w:tblPrEx>';
    const rows = `<w:tr>${cell('A', own)}${cell('B')}</w:tr><w:tr>${ex}${cell('C')}${cell('D')}</w:tr><w:tr>${cell('E')}${cell('F')}</w:tr>`;
    const { doc, t } = await read(withParts(tbl(`<w:tblStyle w:val="Banded"/>${YELLOW}<w:tblLook w:firstRow="1" w:noHBand="1"/>`, rows), styles));
    expect(resolveTable(t!, doc.tableStyles).fill).toEqual([['#ff00ff', '#00ff00'], ['#00ffff', '#00ffff'], ['#ffff00', '#ffff00']]);
  });
});

describe('Word: a hidden shape in a group, and a group with a hidden member', () => {
  it('hides a text box or shape hidden on its own wps:cNvPr', async () => {
    const hiddenShape = groupShape(21, 0, 0).replace('name="Rectangle 21"', 'name="Rectangle 21" hidden="1"');
    const { doc } = await readDocx(wordFile(groupOf(groupPic(31, 100 * EMU, 0) + hiddenShape)));
    expect(floatsOf(doc, 'textbox').map((f) => !!f?.hidden)).toEqual([true]);
    expect(floatsOf(doc, 'picture').map((f) => !!f?.hidden)).toEqual([false]);
  });
  it('is saved as one Word group, the hidden member marked on its own cNvPr, and opens the same', async () => {
    const first = await readDocx(wordFile(groupOf(groupPic(31, 0, 0) + groupPic(32, 100 * EMU, 0, ' hidden="1"'))));
    const xml = strFromU8(unzipSync(await writeDocx(first.doc, deps))['word/document.xml']);
    expect(xml.match(/<wpg:wgp>/g)).toHaveLength(1);
    expect(xml.match(/<pic:cNvPr [^>]*hidden="1"/g)).toHaveLength(1);
    const again = await readDocx(zipSync({ ...unzipSync(await writeDocx(first.doc, deps)) }));
    expect(floatsOf(again.doc, 'picture').map((f) => !!f?.hidden)).toEqual([false, true]);
  });
});

describe('Word: in an inline group, a picture in front of a shape stays in front', () => {
  // the same group as an inline drawing (wp:inline, which has no place in Word's stack)
  const inline = (members: string) => groupOf(members)
    .replace(/<wp:anchor [^>]*>/, '<wp:inline distT="0" distB="0" distL="0" distR="0">')
    .replace(/<wp:simplePos[^>]*\/><wp:positionH[\s\S]*?<\/wp:positionV>/, '')
    .replace('<wp:wrapTopAndBottom/>', '')
    .replace('</wp:anchor>', '</wp:inline>');
  const kinds = (d: DocText) => d.runs.filter((r) => r.obj !== undefined).map((r) => d.objects[r.obj!]?.kind);
  it('puts the picture after the shape when it comes after it in the group', async () => {
    const { doc } = await readDocx(wordFile(inline(groupShape(21, 0, 0) + groupPic(31, 10 * EMU, 10 * EMU))));
    expect(kinds(doc)).toEqual(['textbox', 'picture']);
  });
  it('puts the picture before the shape when it comes before it', async () => {
    const { doc } = await readDocx(wordFile(inline(groupPic(31, 10 * EMU, 10 * EMU) + groupShape(21, 0, 0))));
    expect(kinds(doc)).toEqual(['picture', 'textbox']);
  });
});

describe('Word: a table print stored by an earlier build (without the marks for tracked insertions)', () => {
  const tbl = (inner: string) => new DOMParser().parseFromString(`<w:tbl xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:tr><w:tc><w:p>${inner}</w:p></w:tc></w:tr></w:tbl>`, 'application/xml').documentElement;
  it('still matches the table it was made from', async () => {
    const { wordTablePrint, wordTablePrintMatches } = await import('../src/io/native-print');
    const t = tbl('<w:r><w:t>Yield </w:t></w:r><w:ins w:id="1" w:author="Reviewer"><w:r><w:t>high</w:t></w:r></w:ins>');
    const old = wordTablePrint(t, false);
    expect(wordTablePrintMatches(old, t)).toBe(true);
    expect(old).not.toBe(wordTablePrint(t));
  });
  it('does not match a table whose text was changed', async () => {
    const { wordTablePrint, wordTablePrintMatches } = await import('../src/io/native-print');
    const old = wordTablePrint(tbl('<w:r><w:rPr><w:b/></w:rPr><w:t>Yield</w:t></w:r>'), false);
    expect(wordTablePrintMatches(old, tbl('<w:r><w:t>Yield</w:t></w:r>'))).toBe(false);
  });
  it('and the print made now still tells an accepted insertion from a tracked one', async () => {
    const { wordTablePrint, wordTablePrintMatches } = await import('../src/io/native-print');
    const tracked = tbl('<w:ins w:id="1" w:author="Reviewer"><w:r><w:t>high</w:t></w:r></w:ins>');
    const accepted = tbl('<w:r><w:t>high</w:t></w:r>');
    expect(wordTablePrintMatches(wordTablePrint(tracked), tracked)).toBe(true);
    expect(wordTablePrintMatches(wordTablePrint(tracked), accepted)).toBe(false);
  });
});

describe('the bullet a level shows by default is the same in the RTF and Word readers', () => {
  it('reads a bullet at a level past 8 as the level 8 default', async () => {
    const { defaultBullet } = await import('../src/text/paragraphs');
    expect(defaultBullet(12)).toBe(defaultBullet(8));
    expect(defaultBullet(-1)).toBe(defaultBullet(0));
  });
});
