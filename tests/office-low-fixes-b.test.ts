// @vitest-environment jsdom
//
// Word, OpenDocument, Word 97, PowerPoint and zip-reading fixes from the outside reviews
// (coordinators #298, #446, #386, #447, #223, #218). Every test file is built here from strings;
// the spec section each case follows is named with it.

import { describe, it, expect, vi } from 'vitest';

// (the test browser loads no pictures: a 4 × 1 one, red green blue white, stands in for each)
vi.mock('../src/render/images', async (orig) => ({
  ...(await orig<typeof import('../src/render/images')>()),
  imagePixels: async () => ({ w: 4, h: 1, rgba: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]) }),
}));
import { zipSync, unzipSync, unzlibSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { unzipPackage, ZipTooBigError, zipEntryBytes } from '../src/io/ooxml';
import { readDoc } from '../src/io/doc-binary';
import { readRtf } from '../src/io/rtf';
import { makeDoc, sprm } from './doc-binary-maker';
import { readModernComments, readLegacyComments } from '../src/io/pptx-comments';
import { readParaKept, keptFrame, frameNow } from '../src/io/pptx-keep';
import { paragraphsXml } from '../src/io/pptx-write';
import { embeddedPart, fileInside, packageObject } from '../src/io/ole-object';
import { writeCfb } from '../src/io/cfb';
import { cropPicturesForSvg, itemsToSvg } from '../src/render/svg';
import { dataUrl } from '../src/render/images';
import { drawingSvgToShare } from '../src/io/clipboard';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { Doc, type Caption, type TableData } from '../src/model';
import type { ImageItem } from '../src/render/vector';
import * as rt from '../src/richtext';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };

function wordFile(body: string, extra: Record<string, string> = {}, rels = ''): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
  };
  for (const [k, v] of Object.entries(extra)) files[k] = strToU8(v);
  return zipSync(files);
}
const text = (s: string) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`;

const ODF_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
const odt = (body: string, styles = '') => zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
  ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODF_NS}><office:automatic-styles>${styles}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true]]);
const tableOf = (d: DocText): TableData => Object.values(d.objects).find((o) => o.kind === 'table')!.table as TableData;

describe('#446 ODT tables are held to a million cells, not 5,000 rows', () => {
  // ODF 1.3 Part 3 §19.678 table:number-rows-repeated: a narrow table of many rows opens whole
  const cell = (t: string) => `<table:table-cell office:value-type="string"><text:p>${t}</text:p></table:table-cell>`;

  it('keeps all 6,000 rows of a two-column table, with no note', () => {
    const rows = `<table:table-row>${cell('Entry')}${cell('Yield')}</table:table-row><table:table-row table:number-rows-repeated="5999">${cell('1')}${cell('85%')}</table:table-row>`;
    const { doc, warnings } = readOdt(odt(`<table:table table:name="T1"><table:table-column table:number-columns-repeated="2"/>${rows}</table:table>`));
    expect(tableOf(doc).rows.length).toBe(6000);
    expect(warnings.join(' ')).not.toMatch(/million/);
  });

  it('says so when rows past a million cells are left out of a narrow table', () => {
    const rows = `<table:table-row table:number-rows-repeated="1000500">${cell('x')}</table:table-row>${'<table:table-row>' + cell('last') + '</table:table-row>'}`;
    const { doc, warnings } = readOdt(odt(`<table:table table:name="T1"><table:table-column/>${rows}</table:table>`));
    expect(tableOf(doc).rows.length).toBe(1_000_000);
    expect(warnings.join(' ')).toMatch(/million cells/);
  }, 30000);

  it('holds a long cell repeated a million times to so much text, not gigabytes', () => {
    const long = 'x'.repeat(2000);
    const rows = `<table:table-row table:number-rows-repeated="1000000">${cell(long)}</table:table-row><table:table-row>${cell('last')}</table:table-row>`;
    const { doc, warnings } = readOdt(odt(`<table:table table:name="T1"><table:table-column/>${rows}</table:table>`));
    const n = tableOf(doc).rows.length;
    expect(n).toBeGreaterThan(1000);
    expect(n).toBeLessThan(100_000);
    expect(warnings.join(' ')).toMatch(/too much text/);
  });
});

describe('#386 stored zip entries count at the size they unpack to', () => {
  it('counts a stored entry at its packed size, whatever unpacked size it lists', () => {
    // (APPNOTE.TXT 4.4.5: method 0 is stored; fflate copies `size` bytes for it)
    expect(zipEntryBytes({ size: 8_000_000, originalSize: 0 })).toBe(8_000_000);
    expect(zipEntryBytes({ size: 100, originalSize: 5000 })).toBe(5000);
  });

  it('refuses a small file whose many entries point at one stored blob', () => {
    // one stored entry of 1 MB, then 1,100 central-directory entries pointing at its local header,
    // each listing an unpacked size of 0: 1.1 GB unpacked from a 1 MB file
    const blob = new Uint8Array(1024 * 1024);
    const one = zipSync({ 'a.bin': [blob, { level: 0 }] });
    const dv = new DataView(one.buffer, one.byteOffset, one.byteLength);
    const eocd = one.length - 22;
    const cdAt = dv.getUint32(eocd + 16, true), cdLen = dv.getUint32(eocd + 12, true);
    // (APPNOTE.TXT 4.3.12: the central header's uncompressed size is at offset 24)
    const entry = one.slice(cdAt, cdAt + cdLen);
    new DataView(entry.buffer).setUint32(24, 0, true);
    const n = 1100;
    const cd = new Uint8Array(cdLen * n);
    for (let i = 0; i < n; i++) cd.set(entry, i * cdLen);
    const end = new Uint8Array(22);
    end.set(one.subarray(eocd, eocd + 22));
    const edv = new DataView(end.buffer);
    edv.setUint16(8, n, true); edv.setUint16(10, n, true); edv.setUint32(12, cd.length, true); edv.setUint32(16, cdAt, true);
    const bad = new Uint8Array(cdAt + cd.length + 22);
    bad.set(one.subarray(0, cdAt)); bad.set(cd, cdAt); bad.set(end, cdAt + cd.length);
    expect(() => unzipPackage(bad)).toThrow(ZipTooBigError);
  });
});

describe('#298 Word 97 (.doc) reading', () => {
  it('does not read an operand that runs past the end of its run\'s properties', () => {
    // [MS-DOC] 2.9.36 Chpx: grpprl is cb bytes. sprmCFBold (0x0835) takes one byte; a list of two
    // bytes holds only its code, so its operand is not there and the text stays not bold.
    const { doc } = readDoc(makeDoc([{ text: 'Aspirin\r', runs: [[0, 8, sprm(0x0835)]] }]));
    expect(doc.runs.some((r) => r.bold)).toBe(false);
  });

  it('puts a page break after a table on the paragraph after it, not on the table', () => {
    const inTable = sprm(0x2416, 1);
    const rowEnd = [...sprm(0x2416, 1), ...sprm(0x2417, 1), ...sprm(0xd608, 8, 0, 2, 0, 0, 0x08, 0x07, 0x10, 0x0e)];
    const { doc } = readDoc(makeDoc([
      { text: 'Before\r' },
      { text: 'Entry\x07', pap: inTable }, { text: 'Yield\x07', pap: inTable }, { text: '\x07', pap: rowEnd },
      { text: '\x0cAfter\r' },
    ]));
    const paras = rt.plainText(doc.runs).split('\n');
    expect(paras).toEqual(['Before', '￼', 'After']);
    expect(doc.paras.map((p) => !!p.pageBreak)).toEqual([false, false, true]);
  });
});

describe('#298 RTF reading', () => {
  it('puts a page break after a table in an RTF file on the paragraph after it', () => {
    // RTF 1.9.1 spec: \trowd starts a row, \cell ends a cell, \row ends the row, \page breaks the page
    const rtf = '{\\rtf1\\ansi Before\\par\\trowd\\cellx1000\\cellx2000\\pard\\intbl Entry\\cell Yield\\cell\\row\\pard\\page After\\par}';
    const { doc } = readRtf(strToU8(rtf));
    expect(rt.plainText(doc.runs).split('\n')).toEqual(['Before', '￼', 'After']);
    expect(doc.paras.map((p) => !!p.pageBreak)).toEqual([false, false, true]);
  });
});

describe('#298 Word (.docx) reading', () => {
  it('leaves text deleted under Track Changes out of a cross-reference\'s result', async () => {
    // ECMA-376 Part 1 §17.13.5.14 w:del: deleted run content; §17.16.5.51 REF
    const ref = '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> REF _Ref1 \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
      + '<w:r><w:t>Table 1</w:t></w:r><w:del w:id="9" w:author="Researcher" w:date="2026-01-01T00:00:00Z"><w:r><w:delText xml:space="preserve"> (old)</w:delText></w:r></w:del><w:r><w:fldChar w:fldCharType="end"/></w:r>';
    const endnotes = `<?xml version="1.0"?><w:endnotes ${W}><w:endnote w:id="1"><w:p><w:r><w:endnoteRef/></w:r>${text(' See ')}${ref}</w:p></w:endnote></w:endnotes>`;
    const body = `<w:p>${text('Yield')}<w:r><w:endnoteReference w:id="1"/></w:r></w:p>`;
    const { doc } = await readDocx(wordFile(body, { 'word/endnotes.xml': endnotes }, `<Relationship Id="rId9" Type="${R}endnotes" Target="endnotes.xml"/>`));
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' && rt.plainText(note.runs)).toMatch(/See Table 1$/);
  });

});

describe('#298 a field deleted whole under Track Changes', () => {
  it('keeps the result it showed, so rejecting the deletion brings it back', async () => {
    const field = '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> REF _Ref1 \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:delText>Table 1</w:delText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
    const del = `<w:del w:id="9" w:author="Researcher" w:date="2026-01-01T00:00:00Z">${field}</w:del>`;
    const endnotes = `<?xml version="1.0"?><w:endnotes ${W}><w:endnote w:id="1"><w:p><w:r><w:endnoteRef/></w:r>${text(' See ')}${del}</w:p></w:endnote></w:endnotes>`;
    const { doc } = await readDocx(wordFile(`<w:p>${text('Yield')}<w:r><w:endnoteReference w:id="1"/></w:r></w:p>`, { 'word/endnotes.xml': endnotes }, `<Relationship Id="rId9" Type="${R}endnotes" Target="endnotes.xml"/>`));
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' && rt.plainText(note.runs)).toMatch(/See Table 1$/);
  });
});

describe('#298 Word (.docx) watermark', () => {
  it('goes after the header paragraph\'s own properties, not inside a text box in it', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    // a header whose first paragraph has no properties of its own and holds a text box with a paragraph
    const box = { kind: 'textbox' as const, w: 100, h: 30, runs: [{ ...n, text: 'Draft' }], paras: [paraFromStyle(d.styles.Normal, { align: 'center' })] };
    const t: DocText = {
      ...d, runs: [{ ...n, text: 'Body' }], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 2: box },
      watermark: { text: 'CONFIDENTIAL', font: 'Calibri', color: '#c0c0c0', layout: 'diagonal', faded: true },
      hf: { ...d.hf, bodies: { header: { runs: [objectRun(2, n), { ...n, text: ' Example Lab' }], paras: [{}] } } },
    } as DocText;
    const files = unzipSync(await writeDocx(t, deps, 't'));
    const hdr = Object.keys(files).filter((k) => /^word\/header\d*\.xml$/.test(k)).map((k) => strFromU8(files[k])).find((x) => x.includes('CONFIDENTIAL'));
    expect(hdr).toBeTruthy();
    // the watermark's shape is in the header's first paragraph itself, before its text box
    const first = hdr!.slice(hdr!.indexOf('<w:p'));
    expect(first.indexOf('CONFIDENTIAL')).toBeLessThan(first.indexOf('Draft'));
  });
});

describe('#298 ODT reading and writing', () => {
  it('keeps a paragraph style and a text style of the same name apart', () => {
    // ODF 1.3 Part 3 §19.480 style:family: styles are named within their family
    const styles = '<style:style style:name="X" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/></style:style>'
      + '<style:style style:name="X" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>';
    const { doc } = readOdt(odt('<text:p text:style-name="X">Plain <text:span text:style-name="X">bold</text:span></text:p>', styles));
    expect(doc.paras[0].align).toBe('center');
    expect(doc.runs.find((r) => r.text.includes('Plain'))?.bold).toBeFalsy();
    expect(doc.runs.find((r) => r.text.includes('bold'))?.bold).toBe(true);
  });

  it('numbers a list whose paragraph style names a numbered list style', () => {
    // ODF 1.3 Part 3 §19.509 style:list-style-name on a paragraph style
    const styles = '<text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."/></text:list-style>'
      + '<style:style style:name="P1" style:family="paragraph" style:list-style-name="L1"/>';
    const { doc } = readOdt(odt('<text:list><text:list-item><text:p text:style-name="P1">First</text:p></text:list-item><text:list-item><text:p text:style-name="P1">Second</text:p></text:list-item></text:list>', styles));
    expect(doc.paras.map((p) => p.list)).toEqual(['number', 'number']);
  });

  it('leaves out a damaged picture and says so rather than stopping the save', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, text: 'A ' }, objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'picture', src: 'data:image/png;base64,@@not base64@@', w: 20, h: 20 } } };
    const notes: string[] = [];
    const bytes = await writeOdt(t, { warn: (m) => notes.push(m) });
    expect(strFromU8(unzipSync(bytes)['content.xml'])).toContain('A ');
    expect(notes.join(' ')).toMatch(/could not be read/);
  });

  it('says so when it leaves out a picture of a kind OpenDocument text cannot hold', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, text: 'A ' }, objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'picture', src: 'data:image/tiff;base64,AAAA', w: 20, h: 20 } } };
    const notes: string[] = [];
    await writeOdt(t, { warn: (m) => notes.push(m) });
    expect(notes.join(' ')).toMatch(/could not be read/);
  });

  it('escapes a text colour written into an attribute', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, color: '#123456" fo:x="1', text: 'Aspirin' }], paras: [paraFromStyle(d.styles.Normal, {})], objects: {} };
    const content = strFromU8(unzipSync(await writeOdt(t, {}))['content.xml']);
    expect(content).not.toContain('" fo:x="1');
    expect(() => new DOMParser().parseFromString(content, 'application/xml')).not.toThrow();
    expect(new DOMParser().parseFromString(content, 'application/xml').getElementsByTagName('parsererror').length).toBe(0);
  });
});

describe('#298 embedded objects', () => {
  /** An Ole10Native stream ([MS-OLEDS] 2.3.6 is the native data; the Packager's layout inside it). */
  const native = (label: string, path: string, bytes: Uint8Array) => {
    const z = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat(0);
    const head = [2, 0, ...z(label), ...z(path), 0, 0, 3, 0];
    const temp = z(path);
    const body = new Uint8Array(head.length + 4 + temp.length + 4 + bytes.length);
    const dv = new DataView(body.buffer);
    let at = 0;
    body.set(head, at); at += head.length;
    dv.setUint32(at, temp.length, true); at += 4;
    body.set(temp, at); at += temp.length;
    dv.setUint32(at, bytes.length, true); at += 4;
    body.set(bytes, at);
    const out = new Uint8Array(4 + body.length);
    new DataView(out.buffer).setUint32(0, body.length, true);
    out.set(body, 4);
    return out;
  };
  const ole = (streams: [string, Uint8Array][]) => ({ prog: 'Package', part: 'ole' as const, ext: 'bin', data: dataUrl(writeCfb(streams), 'application/octet-stream') });

  it('names a packaged file by its path when its label is a caption with no file type', () => {
    const got = fileInside(ole([['\u0001Ole10Native', native('Results', 'report.pdf', strToU8('%PDF-1.4'))]]));
    expect(got?.name).toBe('report.pdf');
    // (a label with a file type is still the name)
    expect(fileInside(ole([['\u0001Ole10Native', native('summary.pdf', 'report.pdf', strToU8('%PDF-1.4'))]]))?.name).toBe('summary.pdf');
    // (a caption with a dot in it is not a file type)
    expect(fileInside(ole([['\u0001Ole10Native', native('Fig. 1', 'report.pdf', strToU8('%PDF-1.4'))]]))?.name).toBe('report.pdf');
  });

  it('tries the object\'s other streams when its native stream is damaged', () => {
    const xlsx = zipSync({ '[Content_Types].xml': strToU8('<Types/>') });
    const got = fileInside({ ...ole([['\u0001Ole10Native', new Uint8Array([1, 0, 0, 0, 2])], ['Package', xlsx]]), prog: 'Excel.Sheet.12' });
    expect(got?.name).toMatch(/\.xlsx$/);
    // (a sound package still comes out as before)
    expect(fileInside({ prog: 'Package', part: 'ole', ext: 'bin', data: dataUrl(packageObject('a.txt', strToU8('x')), 'application/octet-stream') })?.name).toBe('a.txt');
  });

  it('writes only a short plain extension into an embedded object\'s part name (#447)', () => {
    const e = { prog: 'Package', part: 'package' as const, ext: '../../evil', data: dataUrl(strToU8('x'), 'application/octet-stream') };
    expect(embeddedPart(e).ext).toBe('bin');
    expect(embeddedPart({ ...e, part: 'ole', ext: 'x"/><y' }).ext).toBe('bin');
    expect(embeddedPart({ ...e, ext: 'xlsx' }).ext).toBe('xlsx');
  });

});

describe('#298 PowerPoint comments', () => {
  const P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p15="http://schemas.microsoft.com/office/powerpoint/2012/main"';
  const parse = (x: string) => new DOMParser().parseFromString(x, 'application/xml');

  it('puts a reply to a reply under the same comment', () => {
    // [MS-PPTX] 2.3.1 p15:threadingInfo / p15:parentCm
    const reply = (idx: number, parent: number, t: string) => `<p:cm authorId="0" idx="${idx}"><p:pos x="0" y="0"/><p:text>${t}</p:text><p:extLst><p:ext uri="{C676402C-5697-4E1C-873F-D02D1690AC5C}"><p15:threadingInfo><p15:parentCm authorId="0" idx="${parent}"/></p15:threadingInfo></p:ext></p:extLst></p:cm>`;
    const xml = `<p:cmLst ${P}><p:cm authorId="0" idx="1"><p:pos x="0" y="0"/><p:text>Check the yield.</p:text></p:cm>${reply(2, 1, 'Done.')}${reply(3, 2, 'Thanks.')}</p:cmLst>`;
    const got = readLegacyComments(parse(xml), new Map([['0', 'Researcher']]));
    expect(got).toHaveLength(1);
    expect(got[0].replies?.map((r) => r.text)).toEqual(['Done.', 'Thanks.']);
  });

  it('keeps the look of a comment with an @mention', () => {
    const xml = `<p188:cmLst xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p188:cm id="{1}" authorId="0" created="2026-01-01T00:00:00Z"><p188:txBody><a:bodyPr/><a:p><a:r><a:rPr b="1"/><a:t>Ask </a:t></a:r><a:fld id="{2}" type="mention"><a:rPr i="1"/><a:t>@Researcher</a:t></a:fld></a:p></p188:txBody></p188:cm></p188:cmLst>`;
    const [c] = readModernComments(parse(xml), new Map([['0', 'Researcher']]));
    expect(c.text).toBe('Ask @Researcher');
    expect(c.runs?.map((r) => [r.text, !!r.bold, !!r.italic])).toEqual([['Ask ', true, false], ['@Researcher', false, true]]);
  });
});

describe('#298 PowerPoint text boxes and paragraphs', () => {
  const parse = (x: string) => new DOMParser().parseFromString(`<a:root xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${x}</a:root>`, 'application/xml').documentElement.firstElementChild!;
  const measure = (t: string, size: number) => t.length * size * 0.5;
  const caption = (over: Partial<Caption> = {}): Caption => ({ id: 1, x: 10, y: 10, runs: [{ text: 'One\nTwo\nThree' }], justify: 'left', ...over } as Caption);

  it('keeps a first-line indent PowerPoint set with no left margin', () => {
    // ECMA-376 Part 1 §21.1.2.2.7 a:pPr indent and marL are each optional
    const k = readParaKept(parse('<a:pPr indent="457200"/>'), false);
    expect(k?.indent).toBe('457200');
    // (whole numbers only: anything else would be written back into the attribute as it is)
    expect(readParaKept(parse('<a:pPr indent="0&quot;x" marL="1&lt;"/>'), false)?.indent).toBeUndefined();
  });

  it('writes the column count changed here into a kept text box', () => {
    const sp = parse('<p:sp><p:spPr><a:xfrm><a:off x="127000" y="127000"/><a:ext cx="2540000" cy="635000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr wrap="square" numCol="2" spcCol="91440" anchor="ctr"/></p:txBody></p:sp>');
    const c = caption({ wrap: 200, cols: 2, colGap: 7.2 });
    const pbox = keptFrame(sp, c);
    expect(pbox).toBeTruthy();
    const emu = (pt: number) => Math.round(pt * 12700);
    // (unchanged: the bodyPr as read)
    expect(frameNow({ ...c, pbox: pbox! }, emu)?.bodyPr).toMatch(/numCol="2"/);
    const now = frameNow({ ...c, cols: 3, pbox: pbox! }, emu);
    expect(now?.bodyPr).toMatch(/numCol="3"/);
    expect(now?.bodyPr).toMatch(/anchor="ctr"/);
    // (no gap between columns is written as one, not left to PowerPoint's 0.1 in)
    expect(frameNow({ ...c, colGap: 0, pbox: pbox! }, emu)?.bodyPr).toMatch(/spcCol="0"/);
    // (back to one column: said outright, as a placeholder would take its layout's columns again)
    const one = frameNow({ ...c, cols: undefined, colGap: undefined, pbox: pbox! }, emu)?.bodyPr;
    expect(one).toMatch(/numCol="1"/);
    expect(one).not.toMatch(/spcCol/);
  });

  it('numbers items from the list\'s start, not a hard number on each', () => {
    // ECMA-376 Part 1 §21.1.2.4.1 a:buAutoNum startAt: the number the run of items starts at
    const c = caption({ paras: [{ list: 'number' }, { list: 'number' }, { list: 'number' }] });
    const out = paragraphsXml(c, null, 18, measure);
    expect(out.match(/<a:buAutoNum [^>]*>/g)).toEqual(Array(3).fill('<a:buAutoNum type="arabicPeriod"/>'));
    // (a list that starts at 3: each item says so, as PowerPoint writes it)
    const from3 = paragraphsXml(caption({ paras: [{ list: 'number', startAt: 3 }, { list: 'number', startAt: 3 }, { list: 'number', startAt: 3 }] }), null, 18, measure);
    expect(from3.match(/startAt="(\d+)"/g)).toEqual(Array(3).fill('startAt="3"'));
    // (a list restarted at 5 partway: a new run from there, 1, 2, 5, 6)
    const restarted = paragraphsXml(caption({ runs: [{ text: 'a\nb\nc\nd' }], paras: [{ list: 'number' }, { list: 'number' }, { list: 'number', startAt: 5 }, { list: 'number' }] }), null, 18, measure);
    expect(restarted.match(/<a:buAutoNum [^>]*>/g)).toEqual(['<a:buAutoNum type="arabicPeriod"/>', '<a:buAutoNum type="arabicPeriod"/>', '<a:buAutoNum type="arabicPeriod" startAt="5"/>', '<a:buAutoNum type="arabicPeriod" startAt="5"/>']);
  });
});

describe('#218 SVG export cuts a cropped picture down to the part shown', () => {
  it('puts only the part shown in the file', async () => {
    // a 4 × 1 picture, red green blue white, cropped to its middle half
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
    const item: ImageItem = { kind: 'image', src: 'data:image/png;base64,AAAA', x: 0, y: 0, w: 20, h: 10, crop: { l: 0.25, t: 0, r: 0.25, b: 0 } };
    const { items, missed } = await cropPicturesForSvg([item], async () => ({ w: 4, h: 1, rgba }));
    expect(missed).toBe(0);
    const out = items[0] as ImageItem;
    expect(out.crop).toBeUndefined();
    expect(out.src).not.toBe(item.src);
    const svg = itemsToSvg(items, { x1: 0, y1: 0, x2: 20, y2: 10 });
    expect(svg).not.toContain('clipPath');
    // the PNG written holds green and blue only
    const png = Uint8Array.from(atob(out.src.split(',')[1]), (ch) => ch.charCodeAt(0));
    const view = new DataView(png.buffer);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([2, 1]);
    // (PNG chunks: length, type, data, CRC; the pixels are in IDAT, one filter byte before each row)
    let at = 8;
    const idat: number[] = [];
    while (at < png.length) {
      const len = view.getUint32(at);
      if (strFromU8(png.subarray(at + 4, at + 8)) === 'IDAT') idat.push(...png.subarray(at + 8, at + 8 + len));
      at += 12 + len;
    }
    const px = unzlibSync(Uint8Array.from(idat));
    expect(px[0]).toBe(0);
    expect([...px.subarray(1, 9)]).toEqual([0, 255, 0, 255, 0, 0, 255, 255]);
  });

  it('copies a drawing with a cropped picture as SVG without the part cut away', async () => {
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'data:image/png;base64,AAAA', px: { w: 4, h: 1 }, crop: { l: 0.25, t: 0, r: 0.25, b: 0 } }));
    const got = await drawingSvgToShare(d, null);
    expect(got?.cropped).toBe(true);
    expect(got?.missed).toBe(0);
    // (the picture's data, whole, is not in the copy: cut down to the part shown)
    expect(got?.svg).not.toContain('base64,AAAA');
    expect(got?.svg).toContain('data:image/png;base64,');
    expect(got?.svg).not.toContain('clipPath');
  }, 30_000); // (up to 5.0 s on a slow Checks machine, near the 5 s default; only the time limit changed)

  it('leaves out a cropped picture it can\'t read rather than writing it whole', async () => {
    const item: ImageItem = { kind: 'image', src: 'data:image/png;base64,AAAA', x: 0, y: 0, w: 20, h: 10, crop: { l: 0.25, t: 0, r: 0, b: 0 } };
    const { items, missed } = await cropPicturesForSvg([item, { ...item, crop: undefined }], async () => null);
    expect(missed).toBe(1);
    expect(items).toHaveLength(1);
    expect((items[0] as ImageItem).crop).toBeUndefined();
  });
});
