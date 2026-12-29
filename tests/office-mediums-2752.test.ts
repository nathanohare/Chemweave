// @vitest-environment jsdom
//
// Lists, headers, moved text, line breaks and groups that Word, OpenDocument, RTF and PowerPoint files lost or changed (coordinators
// #2752). The files are written here by hand from ECMA-376 Part 1, ODF 1.3 Part 3 and RTF 1.9.1, not made in another program.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { OBJECT_CHAR, type DocText } from '../src/document/document';
import { listInfo } from '../src/text/paragraphs';
import { dataUrl } from '../src/render/images';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { readOdt } from '../src/io/odt';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData } from '../src/io/pptx-write';
import { readRtf } from '../src/io/rtf';
import { Deck } from '../src/deck/deck';
import { Doc } from '../src/model';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const u8 = (s: string) => new Uint8Array(strToU8(s));
const rels = (all: [id: string, type: string, target: string][]) => u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${all.map(([id, type, target]) => `<Relationship Id="${id}" Type="${R}${type}" Target="${target}"/>`).join('')}</Relationships>`);
/** A Word file of this body, whose list 1 has these levels, with these parts beside it. */
const docx = (body: string, levels: [format: string, text: string][] = [], more: Record<string, Uint8Array> = {}, linked: [string, string, string][] = [], sect = '<w:sectPr/>'): Uint8Array => zipSync({
  '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="bin" ContentType="application/octet-stream"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': rels([['rId1', 'officeDocument', 'word/document.xml']]),
  'word/_rels/document.xml.rels': rels([['rId1', 'numbering', 'numbering.xml'], ...linked]),
  'word/numbering.xml': u8(`<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="7"><w:nsid w:val="1A2B3C4D"/><w:multiLevelType w:val="multilevel"/>${levels.map(([format, text], i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="7"/></w:num></w:numbering>`),
  'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}${sect}</w:body></w:document>`),
  ...more,
});
const item = (s: string, level = 0) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${s}</w:t></w:r></w:p>`;
const partsOf = async (doc: DocText) => { const files = unzipSync(await writeDocx(doc, 'x')); return (name: string) => strFromU8(files[name]); };
const numbers = (doc: DocText) => listInfo(doc.paras).map((x) => x.n);
const PNG = dataUrl(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]), 'image/png');

describe('a Word file saved', () => {
  it('numbers its list on past a header with items of the same list', async () => {
    const { doc } = await readDocx(docx(['a', 'b', 'c', 'd', 'e'].map((x, i) => (i === 2 ? item(x).replace('</w:pPr>', '<w:sectPr/></w:pPr>') : item(x))).join(''), [['decimal', '%1.']]));
    expect(numbers(doc)).toEqual([1, 2, 3, 4, 5]);
    // (its first items pasted in the first section's header)
    const pasted = { runs: [{ text: 'a\nb' }], paras: doc.paras.slice(0, 2).map((p) => ({ ...p })) };
    const at = Object.values(doc.paras).findIndex((p) => p.section);
    const hf = { ...doc.hf, bodies: { ...doc.hf.bodies, header: pasted } };
    const paras = doc.paras.map((p, i) => (i === at ? { ...p, section: { ...p.section!, hf } } : p));
    const again = (await readDocx(await writeDocx({ ...doc, paras, hf }, 'x'))).doc;
    expect(numbers(again)).toEqual([1, 2, 3, 4, 5]);
  });

  it('numbers its list on past a text box with items of the same list', async () => {
    const { doc } = await readDocx(docx(item('a') + item('b') + '<w:p><w:r><w:t>Text</w:t></w:r></w:p>' + item('c') + item('d'), [['decimal', '%1.']]));
    const shown = (d: DocText) => numbers(d).filter((n) => n !== undefined);
    expect(shown(doc)).toEqual([1, 2, 3, 4]);
    const box = { kind: 'textbox', w: 200, h: 60, runs: [{ text: 'a\nb' }], paras: doc.paras.slice(0, 2).map((p) => ({ ...p })) };
    const runs = doc.runs.flatMap((r) => { const at = r.text.indexOf('Text'); return at < 0 ? [r] : [{ ...r, text: r.text.slice(0, at) }, { text: OBJECT_CHAR, obj: 900 }, { ...r, text: r.text.slice(at) }].filter((x) => x.text); });
    const again = (await readDocx(await writeDocx({ ...doc, runs, objects: { ...doc.objects, 900: box as never } }, 'x'))).doc;
    expect(Object.values(again.objects).some((o) => o?.kind === 'textbox')).toBe(true);
    expect(shown(again)).toEqual([1, 2, 3, 4]);
  });

  it('keeps a list\'s own levels where one of them has a format not shown here', async () => {
    const { doc } = await readDocx(docx(item('a') + item('b', 1) + item('c', 1) + item('d'), [['decimal', '%1.'], ['decimalZero', 'Step %2)']]));
    const xml = (await partsOf(doc))('word/numbering.xml'), body = (await partsOf(doc))('word/document.xml');
    const used = [...body.matchAll(/<w:numId w:val="(\d+)"/g)].map((m) => m[1]);
    const kept = [...xml.matchAll(/<w:num w:numId="(\d+)"[^>]*><w:abstractNumId w:val="(\d+)"/g)].find((m) => m[1] === used[0])![2];
    expect(new Set(used).size).toBe(1);
    expect([...xml.matchAll(/<w:abstractNum [^>]*w:abstractNumId="(\d+)"[^]*?<\/w:abstractNum>/g)].find((m) => m[1] === kept)![0]).toContain('Step %2)');
  });

  it('closes each range of moved text it opens, at a contents, an embedded part, and a note\'s picture', async () => {
    const base = (await readDocx(docx('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Scope</w:t></w:r></w:p>'))).doc;
    const rev = (await readDocx(docx('<w:p><w:moveFromRangeStart w:id="1" w:name="move1" w:author="Researcher" w:date="2026-12-01T00:00:00Z"/><w:moveFrom w:id="2" w:author="Researcher" w:date="2026-12-01T00:00:00Z"><w:r><w:t>gone</w:t></w:r></w:moveFrom><w:moveFromRangeEnd w:id="1"/></w:p>'))).doc.runs.find((r) => r.rev)!.rev!;
    /** Every range of moved text has a start and, after it, an end. */
    const balanced = (xml: string) => {
      const marks = [...xml.matchAll(/<w:move(?:From|To)Range(Start|End) w:id="(\d+)"/g)].map((m) => ({ side: m[1], id: m[2] }));
      expect(marks.length).toBeGreaterThan(0);
      for (const { id } of marks) expect(marks.filter((m) => m.id === id).map((m) => m.side)).toEqual(['Start', 'End']);
    };
    const o = (obj: number, more = {}) => ({ text: OBJECT_CHAR, obj, ...more });
    const contents: DocText = { ...base, runs: [{ text: 'Moved ', rev }, o(1, { rev }), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: { kind: 'toc', levels: 2 } as never } };
    balanced((await partsOf(contents))('word/document.xml'));
    const note: DocText = { ...base, runs: [{ text: 'Text' }, o(1)], paras: [{}], objects: { 1: { kind: 'note', runs: [{ text: 'Moved ', rev }, o(2, { rev })] } as never, 2: { kind: 'picture', src: PNG, w: 20, h: 15 } as never } };
    balanced((await partsOf(note))('word/footnotes.xml'));
    // an embedded part (w:altChunk) read from a file, then moved
    const chunk = (await readDocx(docx('<w:p><w:r><w:t>Text</w:t></w:r></w:p><w:altChunk r:id="rId5"/>', [], { 'word/a.bin': new Uint8Array([1, 0, 2, 0, 3]) }, [['rId5', 'aFChunk', 'a.bin']]))).doc;
    const all: DocText = { ...chunk, runs: chunk.runs.map((r) => (r.text === '\n' ? r : { ...r, rev })) };
    const body = (await partsOf(all))('word/document.xml');
    expect(body).toContain('<w:altChunk');
    balanced(body);
    // (a part between text that stays and text moved with it: the part is written after the line's text)
    const part = chunk.runs.find((r) => r.obj !== undefined)!;
    const mid = (await partsOf({ ...chunk, runs: [{ text: 'Before ' }, { ...part, rev }, { text: 'moved after', rev }], paras: [{}] }))('word/document.xml');
    expect(mid).toContain('<w:altChunk');
    balanced(mid);
  });

  it('keeps a header\'s picture as wide as it is on a page of two columns', async () => {
    const { doc } = await readDocx(docx('<w:p><w:r><w:t>Text</w:t></w:r></w:p>', [], {}, [], '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:num="2" w:space="720"/></w:sectPr>'));
    expect(doc.page.cols).toBe(2);
    const wide: DocText = { ...doc, objects: { ...doc.objects, 900: { kind: 'picture', src: PNG, w: 400, h: 60 } as never }, hf: { ...doc.hf, bodies: { header: { runs: [{ text: OBJECT_CHAR, obj: 900 }], paras: [{}] } } } };
    // (12,700 EMU to a point, ECMA-376 Part 1, 20.1.2.1)
    expect(/<wp:extent cx="(\d+)"/.exec((await partsOf(wide))('word/header1.xml'))![1]).toBe(String(400 * 12700));
  });
});

describe('an OpenDocument text\'s header', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
  const p1 = (size: number) => `<style:style style:name="P1" style:family="paragraph"><style:text-properties fo:font-size="${size}pt"/></style:style>`;
  const list = (more = '') => `<text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."/></text:list-style>${more}`;
  const odt = (header: string, bodySize: number, defaults = '', own = '') => zipSync({
    mimetype: strToU8('application/vnd.oasis.opendocument.text'),
    'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${NS}><office:automatic-styles>${own}${p1(bodySize)}</office:automatic-styles><office:body><office:text><text:p text:style-name="P1">Body</text:p></office:text></office:body></office:document-content>`),
    'styles.xml': strToU8(`<?xml version="1.0"?><office:document-styles ${NS}>${defaults ? `<office:styles>${defaults}</office:styles>` : ''}<office:automatic-styles>${p1(10)}${list()}<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="8.5in" fo:page-height="11in" fo:margin-top="0.5in" fo:margin-bottom="0.5in" fo:margin-left="1in" fo:margin-right="1in"/><style:header-style><style:header-footer-properties fo:margin-bottom="0.1in"/></style:header-style></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"><style:header>${header}</style:header></style:master-page></office:master-styles></office:document-styles>`),
  });
  it('is as tall as its own style says, whatever the text\'s style of that name', () => {
    const top = (size: number) => readOdt(odt('<text:p text:style-name="P1">Header</text:p>', size)).doc.page.top;
    expect(top(80)).toBe(top(10));
  });
  it('leaves the text its own default font size', () => {
    const size = (pt: number) => `<style:default-style style:family="paragraph"><style:text-properties fo:font-size="${pt}pt"/></style:default-style>`;
    const file = unzipSync(odt('<text:p>Header</text:p>', 12, size(12), size(20)));
    const plain = zipSync({ ...file, 'content.xml': strToU8(strFromU8(file['content.xml']).replace('<text:p text:style-name="P1">', '<text:p>')) });
    expect(readOdt(plain).doc.runs.find((r) => r.text.includes('Body'))!.size).toBe(20);
  });
  it('goes on with a list after a table as the text does', () => {
    const items = '<text:list text:style-name="L1"><text:list-item><text:p>a</text:p></text:list-item><text:list-item><text:p>b</text:p></text:list-item></text:list>';
    const table = '<table:table><table:table-column/><table:table-row><table:table-cell><text:p>x</text:p></table:table-cell></table:table-row></table:table>';
    const { doc } = readOdt(odt(`${items}${table}<text:list text:style-name="L1" text:continue-numbering="true"><text:list-item><text:p>c</text:p></text:list-item></text:list>`, 10));
    const paras = doc.hf.bodies!.header!.paras!;
    expect(listInfo(paras).map((x) => x.n).filter((n) => n !== undefined)).toEqual([1, 2, 3]);
  });
});

describe('an RTF file', () => {
  const said = (rtf: string) => readRtf(u8(rtf)).doc;
  it('has nothing of an unknown destination with a line break before its \\*, and keeps a link with one after it', () => {
    for (const br of ['\n', '\r\n']) {
      const text = said(`{\\rtf1\\ansi Before {${br}\\*\\unknowndest Hidden words}after\\par}`).runs.map((r) => r.text).join('');
      expect(text).toContain('Before after');
      expect(text).not.toContain('Hidden');
      const link = said(`{\\rtf1\\ansi {\\field{\\*${br}\\fldinst HYPERLINK "https://example.com/"}{\\fldrslt Page}}\\par}`);
      expect(link.runs.find((r) => r.text === 'Page')?.link).toBe('https://example.com/');
    }
  });
  it('with many sections that share a large first page header opens in step with their number', () => {
    const rich = Array.from({ length: 3000 }, (_, i) => `{\\b word${i}} {\\i word}`).join(' ');
    const file = `{\\rtf1\\ansi{\\header ${rich}\\par}{\\headerf ${rich}\\par}\\titlepg Text${Array.from({ length: 400 }, () => '\\sect\\sectd\\titlepg{\\footer x\\par}a').join('')}\\par}`;
    const from = performance.now();
    said(file);
    expect(performance.now() - from).toBeLessThan(6000);
  }, 120_000);
  it('with thousands of sections that go on with one large header opens in step with their number', () => {
    const rich = Array.from({ length: 3000 }, (_, i) => `{\\b word${i}} {\\i word}`).join(' ');
    const file = `{\\rtf1\\ansi\\facingp{\\header ${rich}\\par}Text${Array.from({ length: 6000 }, () => '\\sect\\sectd{\\footer x\\par}a').join('')}\\par}`;
    const from = performance.now();
    const doc = said(file);
    expect(performance.now() - from).toBeLessThan(6000);
    expect(doc.paras.filter((p) => p.section).length).toBeGreaterThan(5000);
  }, 120_000);
});

describe('a PowerPoint slide with very many groups', () => {
  const size = (x: number, y: number) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="100000" cy="100000"/></a:xfrm>`;
  const sp = (id: number, x: number) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Rectangle ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${size(x, 100000)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="336699"/></a:solidFill></p:spPr></p:sp>`;
  const group = (i: number) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${3 * i + 2}" name="Group ${3 * i + 2}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="900000" cy="900000"/><a:chOff x="0" y="0"/><a:chExt cx="900000" cy="900000"/></a:xfrm></p:grpSpPr>${sp(3 * i + 3, 0)}${sp(3 * i + 4, 300000)}</p:grpSp>`;
  it('has each in a group of its own', async () => {
    const deck = Deck.blank(new Doc());
    const blank = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: new Doc(), notes: '' }] } as unknown as DeckData, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } }));
    const at = 'ppt/slides/slide1.xml', n = 200;
    const file = zipSync({ ...blank, [at]: strToU8(strFromU8(blank[at]).replace('</p:spTree>', `${Array.from({ length: n }, (_, i) => group(i)).join('')}</p:spTree>`)) });
    const shapes = (await readPptx(file)).slides[0].contents.shapes;
    const sizes = new Map<number, number>();
    for (const s of shapes) sizes.set(s.grp!, (sizes.get(s.grp!) ?? 0) + 1);
    expect(sizes.size).toBe(n);
    expect(new Set(sizes.values())).toEqual(new Set([2]));
  });
});
