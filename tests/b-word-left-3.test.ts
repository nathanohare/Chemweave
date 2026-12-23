// @vitest-environment jsdom
//
// Word and RTF files, tables and underlines: small leftovers of 23 December 2026. Files are built here: WordprocessingML as
// ECMA-376 part 1 (5th edition), control words as Rich Text Format 1.9.1 describe them. (no source needed: the values are the
// test files' own text)

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, zipFiles } from '../src/io/odt';
import { lookPatch } from '../src/document/find';
import { newDocument, type DocObject, type DocText } from '../src/document/document';
import { tableToText } from '../src/document/table-convert';
import { parseToc, tocIsPart } from '../src/document/toc';
import { listInfo, ownSchemeId, schemeOf } from '../src/text/paragraphs';
import { toggleLooks } from '../src/sheet/rich-text';
import { Workbook } from '../src/sheet/workbook';
import * as rt from '../src/richtext';
import type { ParaStyle, TableData, TextRun } from '../src/model';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NSS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`;
const deps: DocxDeps = { async picture() { return null; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));
type Part = { id: string; path: string; type: string; data: string | Uint8Array };
function wordFile(body: string, parts: Part[] = []): Uint8Array<ArrayBuffer> {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="txt" ContentType="text/plain"/><Default Extension="bin" ContentType="application/octet-stream"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${NSS}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${parts.map((p) => `<Relationship Id="${p.id}" Type="${REL}/${p.type}" Target="${p.path.replace(/^word\//, '')}"/>`).join('')}</Relationships>`),
  };
  for (const p of parts) files[p.path] = typeof p.data === 'string' ? u8(p.data) : p.data;
  return new Uint8Array(zipSync(files));
}
const T = (text: string, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const P = (inner: string) => `<w:p>${inner}</w:p>`;
const begin = (instr: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>`;
const END = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
const fld = (instr: string, result: string) => begin(instr) + result + END;
const objs = <K extends DocObject['kind']>(d: DocText, kind: K) => Object.values(d.objects).filter((o): o is Extract<DocObject, { kind: K }> => o.kind === kind);
const docXml = async (d: DocText, more: Partial<DocxDeps> = {}) => strFromU8(unzipSync(await writeDocx(d, { ...deps, ...more }))['word/document.xml']);

const rtf = (s: string) => readRtf(Uint8Array.from(s, (c) => c.charCodeAt(0)));
const latin = (u: Uint8Array) => new TextDecoder('latin1').decode(u);
const doc = (runs: TextRun[], paras: ParaStyle[], objects: DocText['objects'] = {}): DocText => ({ ...newDocument(), runs, paras, objects });

const ONS = 'office style text table drawing:draw xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ');
function odt(body: string, auto = ''): Uint8Array {
  return zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ONS}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
    ['styles.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${ONS}><office:styles/></office:document-styles>`), true],
  ]);
}
const ONE = String.fromCharCode(0xfffc);

describe('an RTF index whose separator stands in its entries or page numbers too', () => {
  it.each([[' ', 'aspirin 1, 3'], [' ', 'acetic acid 1, 3'], [', p. ', 'aspirin, p. 1, 3']])('is found with "%s" in "%s"', (sep, line) => {
    const entry = line.startsWith('acetic') ? 'acetic acid' : 'aspirin';
    const { doc: d } = rtf(`{\\rtf1 \\pard Text{\\v{\\xe ${entry}}}\\par{\\field{\\*\\fldinst INDEX \\\\e "${sep}"}{\\fldrslt \\pard ${line}\\par}}\\pard End\\par}`);
    expect(objs(d, 'index')).toMatchObject([{ sep }]);
  });
  it('is found with a great many page numbers', () => {
    const { doc: d } = rtf(`{\\rtf1 \\pard Text{\\v{\\xe aspirin}}\\par{\\field{\\*\\fldinst INDEX \\\\e " "}{\\fldrslt \\pard aspirin ${Array.from({ length: 300 }, (_, i) => i + 1).join(', ')}\\par}}\\pard End\\par}`);
    expect(objs(d, 'index')).toHaveLength(1);
  });
  it('is read quickly however long a line is', () => {
    const line = (n: number) => `{\\rtf1 \\pard Text{\\v{\\xe aspirin}}\\par{\\field{\\*\\fldinst INDEX \\\\e " "}{\\fldrslt \\pard menthol ${Array.from({ length: n }, () => '1').join(', ')}\\par}}\\pard End\\par}`;
    const start = performance.now();
    expect(objs(rtf(line(30000)).doc, 'index')).toEqual([]);
    // (read again from the start at each separator, it took minutes)
    expect(performance.now() - start).toBeLessThan(10000);
  });
  it('and a line whose entry goes on after a word the text has is kept as text', () => {
    for (const line of ['vitamin C, 4', 'vitamin c, 4', 'vitamin c, v', 'vitamin d, iv', 'vitamin B12, 4']) {
      const { doc: d } = rtf(`{\\rtf1 \\pard Text{\\v{\\xe vitamin}}\\par{\\field{\\*\\fldinst INDEX \\\\e " "}{\\fldrslt \\pard ${line}\\par}}\\pard End\\par}`);
      expect(objs(d, 'index'), line).toEqual([]);
      expect(rt.plainText(d.runs)).toContain(line);
    }
  });
  it('and lines the text has no entry for are kept as text', () => {
    const { doc: d } = rtf('{\\rtf1 \\pard Text{\\v{\\xe aspirin}}\\par{\\field{\\*\\fldinst INDEX \\\\e " "}{\\fldrslt \\pard menthol 1, 3\\par}}\\pard End\\par}');
    expect(objs(d, 'index')).toEqual([]);
  });
});

describe('a contents field with a switch\'s letters in another quoted part', () => {
  it('is read by its own switches', () => {
    expect(parseToc('TOC \\o "1-2" \\h \\p "\\o 2-3"')).toEqual({ kind: 'toc', levels: 2 });
    expect(parseToc('TOC \\p "\\o 2-3" \\o "1-2" \\h')).toEqual({ kind: 'toc', levels: 2 });
    expect(parseToc('TOC \\p "\\c x" \\o "1-2" \\h')).toEqual({ kind: 'toc', levels: 2 });
    expect(tocIsPart('TOC \\p "\\o 2-3" \\o "1-2" \\h')).toBe(false);
    expect(parseToc('TOC \\h \\c "Figure"')).toEqual({ kind: 'tof', name: 'Figure' });
    expect(parseToc('TOC \\o "1-2" \\p "\\t caption" \\h')).toEqual({ kind: 'toc', levels: 2 });
    // (a label with only its closing quote, as captionLabelOf reads it)
    expect(parseToc('TOC \\c Figure" \\o "1-3"')).toEqual({ kind: 'tof', name: 'Figure' });
    expect(parseToc('TOC \\h \\z \\t "Caption"')).toEqual({ kind: 'tof', name: '' });
  });
});

describe('a thick RTF line', () => {
  it('stays twice as thick when a group inside it has a thick line of its own', () => {
    const { doc: d } = rtf('{\\rtf1 \\pard\\brdrb\\brdrth{\\brdrt\\brdrth\\brdrw20 }\\brdrw40 Text\\par}');
    expect(d.paras[0].border?.bottom).toMatchObject({ w: 4 });
  });
});

describe('numbers that show a level of bullets above them', () => {
  // (levels as RTF 1.9.1, List Table, has them: kind 23 is a bullet; \'05\'00-\'01-\'02 shows the numbers of all three)
  const list = (levels: [number, string][]) => `{\\rtf1{\\*\\listtable{\\list ${levels.map(([nfc, t]) => `{\\listlevel\\levelnfc${nfc}\\levelnfcn${nfc}\\levelstartat1{\\leveltext${t};}{\\levelnumbers;}}`).join('')}\\listid1}}{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount0\\ls1}}\\pard\\ls1\\ilvl2 Text\\par}`;
  it('are plain numbers for it', () => {
    const { doc: d } = rtf(list([[23, "\\'01\\u8226 ?"], [23, "\\'01\\u8226 ?"], [0, "\\'05\\'00-\\'01-\\'02"]]));
    expect(listInfo(d.paras)[0]?.marker).toBe('1-1-1');
    const three = { fmt: 'decimal' as const, text: '%1-%2-%3' };
    expect(schemeOf(ownSchemeId([undefined, undefined, three])!).levels.slice(0, 3)).toEqual([{ fmt: 'decimal', text: '%1.' }, { fmt: 'decimal', text: '%2.' }, three]);
    // (one no number shows is the usual one)
    expect(schemeOf(ownSchemeId([undefined, undefined, { fmt: 'decimal', text: '%3)' }])!).levels[1].fmt).toBe('lowerLetter');
  });
  it('are so in a Word file too', async () => {
    const lvl = (i: number, fmt: string, text: string) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl>`;
    const numbering = `<?xml version="1.0"?><w:numbering ${NSS}><w:abstractNum w:abstractNumId="0">${lvl(0, 'bullet', '•')}${lvl(1, 'bullet', '•')}${lvl(2, 'decimal', '%1-%2-%3')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
    const { doc: d } = await readDocx(wordFile(P(`<w:pPr><w:numPr><w:ilvl w:val="2"/><w:numId w:val="1"/></w:numPr></w:pPr>${T('Text')}`), [{ id: 'rIdN', path: 'word/numbering.xml', type: 'numbering', data: numbering }]));
    expect(listInfo(d.paras)[0]?.marker).toBe('1-1-1');
  });
  it('are so in an OpenDocument file too', () => {
    const LISTS = `<text:list-style style:name="L"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/><text:list-level-style-bullet text:level="2" text:bullet-char="•"/><text:list-level-style-number text:level="3" style:num-format="1" style:num-suffix=")" text:display-levels="3"/></text:list-style>`;
    const inner = '<text:list><text:list-item>', close = '</text:list-item></text:list>';
    const { doc: d } = readOdt(odt(`<text:list text:style-name="L"><text:list-item>${inner}${inner}<text:p>Text</text:p>${close}${close}</text:list-item></text:list>`, LISTS));
    expect(listInfo(d.paras)[0]?.marker).toBe('1.1.1)');
  });
  it('and levels past the ninth say nothing', () => {
    const plain: [number, string][] = [[0, "\\'02\\'00."], ...Array.from({ length: 8 }, (): [number, string] => [23, "\\'01\\u8226 ?"])];
    const at0 = (l: [number, string][]) => rtf(list(l).replace('\\ilvl2', '\\ilvl0')).doc.paras[0].scheme;
    expect(at0([...plain, [0, "\\'03\\'00.\\'01"]])).toBe(at0(plain));
  });
});

describe('text joined after an embedded part', () => {
  const part = (id: string) => ({ id, path: `word/${id}.bin`, type: 'aFChunk', data: new Uint8Array([1, 0, 2, 0, 3]) });
  const chunk = (id: string) => `<w:altChunk r:id="${id}"/>`;
  it('stays after it with no page break too', async () => {
    const { doc: d } = await readDocx(wordFile(`${P(T('Before'))}${chunk('rIdC')}${P(T('After'))}${P(T('Last'))}`, [part('rIdC')]));
    d.paras = d.paras.map((x, i) => (i ? { ...x, soft: true } : x));
    const xml = await docXml(d);
    expect(xml.split('<w:altChunk')).toHaveLength(2);
    const at = ['Before', '<w:altChunk', 'After', 'Last'].map((s) => xml.indexOf(s));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(rt.plainText((await readDocx(await writeDocx(d, deps))).doc.runs).split('\n').filter((x) => x !== ONE)).toEqual(['Before', 'After', 'Last']);
  });
});

describe('text joined after embedded parts, further', () => {
  const part = (id: string) => ({ id, path: `word/${id}.bin`, type: 'aFChunk', data: new Uint8Array([1, 0, 2, 0, 3]) });
  const chunk = (id: string) => `<w:altChunk r:id="${id}"/>`;
  const order = (xml: string, words: string[]) => { let at = 0; return words.map((w) => { const i = xml.indexOf(w, at); if (i >= 0) at = i + 1; return i >= 0; }); };
  it('stays after the parts at the end of a line', async () => {
    const { doc: d } = await readDocx(wordFile(`${P(T('Before'))}${chunk('rIdC')}${P(T('After'))}${chunk('rIdD')}${P(T('Last'))}`, [part('rIdC'), part('rIdD')]));
    const [one, two] = d.runs.filter((r) => r.obj !== undefined);
    const made = { ...d, runs: [{ text: 'Before\n' }, one, { text: '\nAfter' }, two, { text: '\nLast' }], paras: [{}, { soft: true }, { soft: true }, { soft: true }] };
    expect(order(await docXml(made), ['Before', '<w:altChunk', 'After', '<w:altChunk', 'Last'])).toEqual([true, true, true, true, true]);
  });
  it('and does so in a table cell', async () => {
    const { doc: d } = await readDocx(wordFile(`${P(T('Before'))}${chunk('rIdC')}${P(T('After'))}`, [part('rIdC')]));
    const own = d.runs.find((r) => r.obj !== undefined)!;
    const table = { rows: [[{ runs: [{ text: 'Before' }, own, { text: '\nAfter\nLast' }], paras: [{}, { soft: true }, { soft: true }] }]], cols: [200] } as unknown as TableData;
    const made = { ...d, runs: [{ text: ONE, obj: 90 }, { text: '\nEnd' }], paras: [{}, {}], objects: { ...d.objects, 90: { kind: 'table', table } as DocObject } };
    expect(order(await docXml(made), ['Before', '<w:altChunk', 'After', 'Last', 'End'])).toEqual([true, true, true, true, true]);
  });
});

describe('a kept table style based on one that is not written', () => {
  it('is based on the default one', async () => {
    // (two styles of different kinds with one id: only the first can be written)
    const styles = `<?xml version="1.0"?><w:styles ${NSS}><w:style w:type="character" w:styleId="Same"><w:name w:val="Same mark"/><w:rPr><w:b/></w:rPr></w:style><w:style w:type="table" w:styleId="Same"><w:name w:val="Same table"/></w:style><w:style w:type="table" w:styleId="Mine"><w:name w:val="Mine"/><w:basedOn w:val="Same"/></w:style></w:styles>`;
    const { doc: d } = await readDocx(wordFile(P(T('Text')), [{ id: 'rIdS', path: 'word/styles.xml', type: 'styles', data: styles }]));
    const xml = strFromU8(unzipSync(await writeDocx(d, deps))['word/styles.xml']);
    const mine = xml.slice(xml.indexOf('w:styleId="Mine"')).split('</w:style>')[0];
    expect(xml.split('w:styleId="Same"')).toHaveLength(2);
    expect(mine).toContain('<w:basedOn w:val="TableNormal"/>');
  });
});

describe('Convert Table to Text on an empty table that is all there is', () => {
  it('keeps its comment', () => {
    const table = { rows: [[{ runs: [] }]], cols: [100] } as unknown as TableData;
    const d = doc([{ text: ONE, obj: 1, cmt: '7' }], [{}], { 1: { kind: 'table', table } as DocObject });
    const got = tableToText(d, 1, 'tab')!.t;
    expect(got.runs).toEqual([{ text: '\n', cmt: '7' }]);
    expect(got.paras).toHaveLength(2);
    expect(got.objects[1]).toBeUndefined();
  });
});

describe('a note mark after an empty piece of text', () => {
  it('is left out of the note', async () => {
    const notes = `<?xml version="1.0"?><w:footnotes ${NSS}><w:footnote w:id="2">${P(T('') + T('corresponding') + T('author'))}</w:footnote></w:footnotes>`;
    const { doc: d } = await readDocx(wordFile(P(T('Yield') + '<w:r><w:footnoteReference w:customMarkFollows="1" w:id="2"/><w:t>corresponding</w:t></w:r>'), [{ id: 'rIdF', path: 'word/footnotes.xml', type: 'footnotes', data: notes }]));
    expect(objs(d, 'note').map((n) => rt.plainText(n.runs))).toEqual(['author']);
  });
});

describe('a double underline taken off', () => {
  it('is a single one when it is put on again, for a cell', () => {
    const s = new Workbook().sheets[0], cell = { r1: 0, c1: 0, r2: 0, c2: 0 };
    s.patchStyle(cell, { underline: true, excel: { u: 'double', shrinkToFit: true } });
    s.patchStyle(cell, { underline: undefined });
    s.patchStyle(cell, { underline: true });
    expect(s.cell(0, 0)?.style).toEqual({ underline: true, excel: { shrinkToFit: true } });
  });
  it('and so is one of words in a cell, or in a document, with its color, and a double strikethrough', () => {
    const twice = toggleLooks(toggleLooks([{ underline: true, ukind: 'double' }], 0, 1, 'underline'), 0, 1, 'underline');
    expect(twice).toEqual([{ underline: true }]);
    const runs = [{ text: 'ab', underline: true, ukind: 'double', ucolor: 'FF0000', strike: true, dstrike: true }];
    expect(rt.toggleStyle(rt.toggleStyle(runs, 0, 2, 'underline'), 0, 2, 'underline')).toEqual([{ text: 'ab', underline: true, strike: true, dstrike: true }]);
    expect(rt.toggleStyle(rt.toggleStyle(runs, 0, 2, 'strike'), 0, 2, 'strike')).toEqual([{ text: 'ab', underline: true, ukind: 'double', ucolor: 'FF0000', strike: true }]);
  });
  it('and Find and Replace takes the kind and color off with it', () => {
    expect(Object.keys(lookPatch({ plain: true } as Parameters<typeof lookPatch>[0])!)).toEqual(expect.arrayContaining(['underline', 'ukind', 'ucolor']));
  });
  it('is kept while the cell\'s other settings change', () => {
    const s = new Workbook().sheets[0], cell = { r1: 0, c1: 0, r2: 0, c2: 0 };
    s.patchStyle(cell, { underline: true, excel: { u: 'double' } });
    s.patchStyle(cell, { bold: true });
    expect(s.cell(0, 0)?.style).toEqual({ underline: true, bold: true, excel: { u: 'double' } });
  });
});
