// @vitest-environment jsdom
//
// Word, RTF and OpenDocument files: more small leftovers of 23 December 2026. Files are built here: WordprocessingML as
// ECMA-376 part 1 (5th edition), control words as Rich Text Format 1.9.1, attributes as OpenDocument 1.3 part 3
// describe them. (no source needed: the values are the test files' own text)

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { newDocument, type DocObject, type DocText } from '../src/document/document';
import { tableToText, textToTable } from '../src/document/table-convert';
import { indexInstr, listLines, parseIndex } from '../src/document/index-toa';
import { parseToc, tocIsPart } from '../src/document/toc';
import { readOds } from '../src/io/ods';
import { readDoc } from '../src/io/doc-binary';
import { makeDoc, sprm } from './doc-binary-maker';
import { cmtIds } from '../src/document/comments';
import * as rt from '../src/richtext';
import type { ParaStyle, TextRun } from '../src/model';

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
const body = (d: DocText) => rt.plainText(d.runs).split('\n');
const again = async (d: DocText) => (await readDocx(await writeDocx(d, deps))).doc;

describe('RTF line kinds', () => {
  // (RTF 1.9.1, Paragraph Borders; the names on the right are ECMA-376 Part 1, 17.18.2 ST_Border's)
  it.each([['brdrtriple', 'triple', 'double'], ['brdrdashd', 'dotDash', 'dashed'], ['brdrwavydb', 'doubleWave', 'double'], ['brdrtnthsg', 'thinThickSmallGap', 'double'], ['brdremboss', 'threeDEmboss', 'single']])('keeps \\%s when saved as Word and as RTF', async (word, name, style) => {
    const { doc: d } = rtf(`{\\rtf1 {\\colortbl;}\\pard\\brdrb\\${word}\\brdrw10 Text\\par}`);
    expect(d.paras[0].border?.bottom).toMatchObject({ style, w: 0.5, word: name });
    expect(await docXml(d)).toContain(`<w:bottom w:val="${name}"`);
    expect(latin(await writeRtf(d))).toContain(`\\brdrb\\${word}\\brdrw10`);
  });
  it('takes a kind given after another in its place', () => {
    expect(rtf('{\\rtf1 \\pard\\brdrb\\brdrtriple\\brdrs\\brdrw10 Text\\par}').doc.paras[0].border?.bottom).toEqual({ style: 'single', w: 0.5, color: '#000000' });
  });
  it('still reads a thick line as twice its width, whichever comes first', () => {
    for (const x of ['\\brdrth\\brdrw40', '\\brdrw40\\brdrth']) expect(rtf(`{\\rtf1 \\pard\\brdrb${x} Text\\par}`).doc.paras[0].border?.bottom).toEqual({ style: 'single', w: 4, color: '#000000' });
  });
  it('goes on with a line after a group, a thick one given another kind, and one with a shadow', () => {
    const line = (x: string) => rtf(`{\\rtf1 \\pard\\brdrb${x} Text\\par}`).doc.paras[0].border?.bottom;
    expect(line('\\brdrs{\\brdrcf1}\\brdrw40')).toMatchObject({ style: 'single', w: 2 });
    expect(line('\\brdrth\\brdrs\\brdrw40')).toMatchObject({ style: 'single', w: 2 });
    expect(line('\\brdrtriple\\brdrsh\\brdrw10')).toMatchObject({ style: 'double', word: 'triple' });
    expect(line('\\brdrdashdot\\brdrw10')).toMatchObject({ style: 'dashed', word: 'dotDash' });
  });
  it('writes a line too thick for its kind as thick as it is', async () => {
    const d = doc([{ text: 'Text' }], [{ border: { bottom: { style: 'single', w: 6, color: '#000000', word: 'wave' } } }]);
    expect(rtf(latin(await writeRtf(d))).doc.paras[0].border?.bottom).toMatchObject({ style: 'single', w: 6 });
  });
  it('leaves a paragraph\'s line as it is when a group has line words of its own', () => {
    for (const inner of ['{\\brdrw60 x}', '{\\brdrdb x}']) expect(rtf(`{\\rtf1 \\pard\\brdrb\\brdrs\\brdrw10${inner} Text\\par}`).doc.paras[0].border?.bottom).toEqual({ style: 'single', w: 0.5, color: '#000000' });
  });
});

describe('double strikethrough', () => {
  const struck = (d: DocText) => d.runs.filter((r) => r.strike).map((r) => [r.text.trim(), !!r.dstrike]);
  it('is kept in RTF', async () => {
    const { doc: d } = rtf('{\\rtf1 \\pard{\\striked1 two}{\\strike one}{\\striked1\\strike last}{\\striked1\\striked0 none}{\\striked1\\plain plain}\\par}');
    expect(struck(d)).toEqual([['two', true], ['onelast', false]]);
    expect(struck(rtf(latin(await writeRtf(d))).doc)).toEqual(struck(d));
  });
  it('is kept in OpenDocument text', async () => {
    const st = (n: string, more: string) => `<style:style style:name="${n}" style:family="text"><style:text-properties style:text-line-through-style="solid"${more}/></style:style>`;
    const { doc: d } = await readOdt(odt('<text:p><text:span text:style-name="A">two</text:span><text:span text:style-name="B">one</text:span></text:p>', st('A', ' style:text-line-through-type="double"') + st('B', ' style:text-line-through-type="single"')));
    expect(struck(d)).toEqual([['two', true], ['one', false]]);
    expect(struck((await readOdt(await writeOdt(d))).doc)).toEqual(struck(d));
  });
  it('is taken from the style a style is based on, in OpenDocument text', async () => {
    const st = (n: string, more: string) => `<style:style style:name="${n}" style:family="text"${more}/></style:style>`;
    const auto = st('A', '><style:text-properties style:text-line-through-style="solid" style:text-line-through-type="double"') + st('B', ' style:parent-style-name="A"><style:text-properties style:text-line-through-style="solid"') + st('C', ' style:parent-style-name="A"><style:text-properties style:text-line-through-style="none"');
    const { doc: d } = await readOdt(odt('<text:p><text:span text:style-name="B">two</text:span><text:span text:style-name="C">none</text:span></text:p>', auto));
    expect(struck(d)).toEqual([['two', true]]);
    expect(d.runs.some((r) => !r.strike && r.dstrike)).toBe(false);
  });
  it('is a setting of its own in RTF', () => {
    expect(struck(rtf('{\\rtf1 \\pard\\striked1\\strike0 two\\par}').doc)).toEqual([['two', true]]);
  });
  it('is read from a .doc file, with its kinds of underline', () => {
    // (sprmCFDStrike 0x2A53, sprmCFStrike 0x0837, sprmCKul 0x2A3E: [MS-DOC] 2.6.1; the kinds: 2.9.127 Kul)
    const { doc: d } = readDoc(makeDoc([{ text: 'two one wave line\r', runs: [[0, 3, sprm(0x2a53, 1)], [4, 7, sprm(0x0837, 1)], [8, 12, sprm(0x2a3e, 0x0b)], [13, 17, sprm(0x2a3e, 1)]] }]));
    expect(struck(d)).toEqual([['two', true], ['one', false]]);
    expect(d.runs.filter((r) => r.underline).map((r) => [r.text, r.ukind])).toEqual([['wave', 'wave'], ['line', undefined]]);
  });
});

describe('a double underline in an OpenDocument spreadsheet', () => {
  it('is read as Excel\'s, also from the style a style is based on', () => {
    const NS = ONS.replace('xmlns:text=', 'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text=').replace(/ xmlns:table="[^"]*"(?=.* xmlns:table=)/, '');
    const st = (n: string, parent: string, more: string) => `<style:style style:name="${n}" style:family="table-cell"${parent}><style:text-properties style:text-underline-style="solid"${more}/></style:style>`;
    const cell = (n: string) => `<table:table-cell table:style-name="${n}" office:value-type="string"><text:p>x</text:p></table:table-cell>`;
    const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${st('A', '', ' style:text-underline-type="double"')}${st('B', ' style:parent-style-name="A"', '')}${st('C', ' style:parent-style-name="A"', ' style:text-underline-type="single"')}</office:automatic-styles><office:body><office:spreadsheet><table:table table:name="Sheet1"><table:table-column/><table:table-row>${cell('A')}${cell('B')}${cell('C')}</table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`;
    const s = readOds(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'), 'content.xml': strToU8(content) })).book.sheets[0];
    expect([0, 1, 2].map((c) => [s.cell(0, c)?.style?.underline, s.cell(0, c)?.style?.excel?.u])).toEqual([[true, 'double'], [true, 'double'], [true, undefined]]);
  });
});

describe('a contents field with a switch\'s letters in its quotes', () => {
  // (17.16.5.68 TOC: \t lists styles by name)
  it('is not taken as listing only part of the text', () => {
    expect(['TOC \\t "Heading \\o 2-3" \\o "1-3"', 'TOC \\o "1-3" \\h \\t "Note \\b x,2"', 'TOC \\o "1-3" \\t "My \\a,2"'].map(tocIsPart)).toEqual([false, false, false]);
    expect(parseToc('TOC \\t "My \\c x \\o 1-2,2" \\o "1-3" \\h')).toEqual({ kind: 'toc', levels: 3 });
    expect(parseToc('TOC \\h \\z \\t "Caption,1" \\c "Figure"')).toEqual({ kind: 'tof', name: 'Figure' });
    expect(['TOC \\o "1-3" \\b place', 'TOC \\o "2-3"', 'TOC \\p "x\\t" \\o "2-3"', 'TOC \\t "Mine,1"', 'TOC \\o "1-3" \\n'].map(tocIsPart)).toEqual([true, true, true, true, true]);
    expect(parseToc('TOC \\o "1-3" \\t "My \\h,2"')).toMatchObject({ noLinks: true });
  });
  it('stays a live contents when an .rtf is opened', () => {
    const { doc: d } = rtf('{\\rtf1 {\\stylesheet{\\s1 heading 1;}}{\\field{\\*\\fldinst TOC \\\\o "1-3" \\\\h \\\\t "Mine \\\\f,2"}{\\fldrslt \\pard Methods\\tab 1\\par}}\\pard\\s1\\outlinelevel0 Methods\\par}');
    expect(objs(d, 'toc')).toHaveLength(1);
  });
});

describe('an index with a separator of its own', () => {
  it('reads it, also right after its switch, and writes it', () => {
    expect(['INDEX \\e " - "', 'INDEX \\e" - "\\h "A"', 'INDEX \\e ", "', 'INDEX \\e "\t"', 'INDEX \\c "2"'].map((x) => parseIndex(x))).toEqual([{ sep: ' - ' }, { sep: ' - ', letters: true }, {}, { right: true }, { cols: 2 }]);
    for (const sep of [' - ', ' "to" ', ' \\ ']) expect(parseIndex(indexInstr({ sep }))).toMatchObject({ sep });
    expect(parseIndex(indexInstr({ sep: 'a\nb' }))).toMatchObject({ sep: 'a b' });
  });
  it('shows it before the page numbers', () => {
    const st = { ...newDocument().styles.Normal };
    const shown = listLines([{ level: 1, text: 'aspirin', pages: [{ label: '2' }, { label: '5' }], paras: [0] }] as unknown as Parameters<typeof listLines>[0], st, 1, 400, (t: string) => t.length * 5, '', false, undefined, ' - ');
    expect(shown.flatMap((l) => l.pieces.map((p) => p.text)).join('')).toBe('aspirin - 2, 5');
  });
  it('is found in an .rtf file with page numbers, as Word writes it', () => {
    const { doc: d } = rtf('{\\rtf1 \\pard Aspirin{\\v{\\xe aspirin}}\\par{\\field{\\*\\fldinst INDEX \\\\e " - "}{\\fldrslt \\pard aspirin - 1, 3\\par}}\\pard End\\par}');
    expect(objs(d, 'index')).toMatchObject([{ sep: ' - ' }]);
  });
  it('is kept in Word and RTF files', async () => {
    const d = doc([{ text: 'Aspirin\n' }, { text: '\ufffc', obj: 1 }], [{ xe: [{ main: 'aspirin' }] }, {}], { 1: { kind: 'index', sep: ' - ' } });
    expect(objs(await again(d), 'index')).toMatchObject([{ sep: ' - ' }]);
    expect(objs(rtf(latin(await writeRtf(d))).doc, 'index')).toMatchObject([{ sep: ' - ' }]);
  });
});

describe('a note that begins with a longer word than its mark', () => {
  const read = async (note: string) => {
    const notes = `<?xml version="1.0"?><w:footnotes ${NSS}><w:footnote w:id="2">${P(note)}</w:footnote></w:footnotes>`;
    const { doc: d } = await readDocx(wordFile(P(T('Yield') + '<w:r><w:footnoteReference w:customMarkFollows="1" w:id="2"/><w:t>corresponding</w:t></w:r>'), [{ id: 'rIdF', path: 'word/footnotes.xml', type: 'footnotes', data: notes }]));
    return objs(d, 'note').map((n) => rt.plainText(n.runs));
  };
  it('keeps the word', async () => {
    expect(await read(T('correspondingly low'))).toEqual(['correspondingly low']);
  });
  it('still leaves out the mark itself', async () => {
    expect(await read(T('corresponding author'))).toEqual(['author']);
    // (in a run of its own, the mark whatever its look)
    expect(await read(T('corresponding') + T('author'))).toEqual(['author']);
    expect(await read(T('corresponding', '<w:vertAlign w:val="superscript"/>') + T('author'))).toEqual(['author']);
  });
});

describe('embedded parts joined to a line before them', () => {
  const part = (id: string) => ({ id, path: `word/${id}.bin`, type: 'aFChunk', data: new Uint8Array([1, 0, 2, 0, 3]) });
  const chunk = (id: string) => `<w:altChunk r:id="${id}"/>`;
  it('keep the style of the text joined after a page break and a part', async () => {
    const { doc: d } = await readDocx(wordFile(`${P(T('Before'))}${chunk('rIdC')}${P(T('After'))}`, [part('rIdC')]));
    d.paras = [d.paras[0], { ...d.paras[1], soft: true, pageBreak: true }, { ...d.paras[2], soft: true, style: 'Heading1', align: 'center' }];
    const xml = await docXml(d);
    const after = xml.slice(xml.lastIndexOf('<w:p>', xml.indexOf('After')), xml.indexOf('After'));
    expect(after).toContain('<w:pStyle w:val="Heading1"/>');
    expect(after).toContain('<w:jc w:val="center"/>');
  });
  it('stay before the text joined after them, two parts after one page break', async () => {
    const { doc: d } = await readDocx(wordFile(`${P(T('Before'))}${chunk('rIdC')}${chunk('rIdD')}${P(T('After'))}`, [part('rIdC'), part('rIdD')]));
    d.paras = d.paras.map((x, i) => ({ ...x, ...(i ? { soft: true } : {}), ...(i === 1 ? { pageBreak: true } : {}) }));
    const xml = await docXml(d);
    expect(xml.lastIndexOf('<w:altChunk')).toBeGreaterThan(xml.indexOf('w:type="page"'));
    expect(xml.indexOf('After')).toBeGreaterThan(xml.lastIndexOf('<w:altChunk'));
  });
});

describe('the default table style of Word in another language', () => {
  const STYLES = `<?xml version="1.0"?><w:styles ${NSS}><w:style w:type="table" w:default="1" w:styleId="NormaleTabelle"><w:name w:val="Normal Table"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="FF0000"/></w:tblBorders></w:tblPr></w:style><w:style w:type="table" w:styleId="Tabellenraster"><w:name w:val="Mine"/><w:basedOn w:val="NormaleTabelle"/></w:style><w:style w:type="character" w:default="1" w:styleId="Absatz"><w:name w:val="Default Paragraph Font"/></w:style><w:style w:type="character" w:styleId="Zeichen"><w:name w:val="Mine too"/><w:basedOn w:val="Absatz"/></w:style></w:styles>`;
  it.each(['', '<w:tblStyle w:val="NormaleTabelle"/>', '<w:tblStyle w:val="Tabellenraster"/>'])('is one style in the saved file (table style "%s")', async (named) => {
    const { doc: d } = await readDocx(wordFile(`<w:tbl><w:tblPr>${named}</w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc>${P(T('a'))}</w:tc></w:tr></w:tbl>${P(T('End'))}`, [{ id: 'rIdS', path: 'word/styles.xml', type: 'styles', data: STYLES }]));
    const files = unzipSync(await writeDocx(d, deps)), xml = strFromU8(files['word/styles.xml']), text = strFromU8(files['word/document.xml']);
    expect(xml.split('<w:name w:val="Normal Table"/>')).toHaveLength(2);
    const ids = new Set(xml.split('w:styleId="').slice(1).map((x) => x.split('"')[0]));
    // (no style is based on, and no table uses, one that is not in the file)
    expect([...ids]).toContain('Zeichen');
    for (const at of [...xml.split('<w:basedOn w:val="').slice(1), ...text.split('<w:tblStyle w:val="').slice(1)]) expect([...ids]).toContain(at.split('"')[0]);
  });
});

describe('a table style only named as the default one', () => {
  it('stays a style of its own', async () => {
    const styles = `<?xml version="1.0"?><w:styles ${NSS}><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/></w:style><w:style w:type="table" w:styleId="Mine"><w:name w:val="normal table"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="24" w:color="FF0000"/></w:tblBorders></w:tblPr></w:style></w:styles>`;
    const { doc: d } = await readDocx(wordFile(`<w:tbl><w:tblPr><w:tblStyle w:val="Mine"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc>${P(T('a'))}</w:tc></w:tr></w:tbl>${P(T('End'))}`, [{ id: 'rIdS', path: 'word/styles.xml', type: 'styles', data: styles }]));
    const files = unzipSync(await writeDocx(d, deps)), xml = strFromU8(files['word/styles.xml']);
    expect(strFromU8(files['word/document.xml'])).toContain('<w:tblStyle w:val="Mine"/>');
    expect(xml.slice(xml.indexOf('w:styleId="TableNormal"')).split('</w:style>')[0]).not.toContain('FF0000');
  });
});

describe('comments and tables', () => {
  it('Text to Table takes one on the last paragraph\'s end mark, unless it goes on after it', () => {
    const marked = (cmtAfter?: string) => { const { t, id } = textToTable(doc([{ text: 'a\tb' }, { text: '\n', cmt: '3' }, { text: 'After', ...(cmtAfter ? { cmt: cmtAfter } : {}) }], [{}, {}]), 0, 0, { sep: 'tab', width: 400 }); return t.runs.filter((r) => r.cmt).map((r) => (r.obj === id ? 'table' : r.text)); };
    expect([marked(), marked('3')]).toEqual([['table'], ['\nAfter']]);
  });
  it('Text to Table at the end of the document leaves the new empty paragraph without one', () => {
    const { t: got, id } = textToTable(doc([{ text: 'a\tb', cmt: '3' }], [{}]), 0, 0, { sep: 'tab', width: 400 });
    expect(got.runs.filter((r) => r.cmt).map((r) => r.obj)).toEqual([id]);
  });
  it.each([['before text', '\nAfter', [{}, {}]], ['at the end', '', [{}]]] as const)('Table to Text keeps one on an empty table %s', (_n, tail, more) => {
    const { t: made, id } = textToTable(doc([{ text: 'Above\nx' + tail }], [{}, ...more]), 1, 1, { sep: 'tab', width: 400 });
    const o = made.objects[id];
    if (o.kind === 'table') o.table.rows = [[{ runs: [] }]];
    const runs = made.runs.map((r) => (r.obj === id ? { ...r, cmt: '3' } : r));
    const back = tableToText({ ...made, runs }, id, 'tab')!.t;
    expect(body(back).filter((x) => x)).toEqual(tail ? ['Above', 'After'] : ['Above']);
    expect(back.runs.filter((r) => cmtIds(r.cmt).includes(3)).map((r) => r.text)).toEqual(['\n']);
  });
});
