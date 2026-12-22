// @vitest-environment jsdom
//
// Word, RTF and OpenDocument files, issue 1701: small things lost or changed on opening and saving. Files are built
// here: WordprocessingML as ECMA-376 part 1 (5th edition), control words as Rich Text Format 1.9.1, elements and
// attributes as OpenDocument 1.3 part 3 describe them. (no source needed: the values are the test files' own text)

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { fieldTexts, newDocument, type DocObject, type DocText } from '../src/document/document';
import { readTree } from '../src/io/kept-parts';
import { PackageReader } from '../src/io/ooxml';
import { listMarkers } from '../src/text/paragraphs';
import * as rt from '../src/richtext';
import type { ParaStyle, TableCell, TableData, TextRun } from '../src/model';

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
/** The text with each field's shown text in its place. */
const shownText = (d: DocText) => { const s = fieldTexts(d); return d.runs.map((r) => (r.obj === undefined ? r.text : s.get(r.obj) ?? '\ufffc')).join(''); };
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

/** A numbered list (1 decimal level, starting at `start`) and its override, as an .rtf's tables. */
const LIST = (start: number) => `{\\*\\listtable{\\list\\listtemplateid1{\\listlevel\\levelnfc0\\levelstartat${start}{\\leveltext\\'02\\'00.;}{\\levelnumbers\\'01;}}\\listid7}}{\\*\\listoverridetable{\\listoverride\\listid7\\listoverridecount0\\ls1}}`;
const numbers = (o: { paras?: ParaStyle[] }) => listMarkers(o.paras ?? []).map((m) => (typeof m === 'string' ? m : (m as { text?: string } | null)?.text ?? ''));

describe('a numbered list in an .rtf footnote', () => {
  it('starts at the number its list gives', () => {
    const { doc: d } = rtf(`{\\rtf1\\ansi${LIST(5)}Yield{\\super\\chftn}{\\footnote\\pard\\plain{\\super\\chftn} \\ls1\\ilvl0 Dry THF.\\par\\ls1\\ilvl0 Degassed.}\\par}`);
    expect(numbers(objs(d, 'note')[0])).toEqual(['5.', '6.']);
  });
  it('goes on in the next footnote, and leaves the numbers of the same list in the text alone', () => {
    const note = (s: string) => `{\\super\\chftn}{\\footnote\\pard\\plain{\\super\\chftn} \\ls1\\ilvl0 ${s}}`;
    const { doc: d } = rtf(`{\\rtf1\\ansi${LIST(1)}\\pard\\ls1\\ilvl0 One${note('First.')}\\par\\pard\\ls1\\ilvl0 Two${note('Second.')}\\par}`);
    expect(objs(d, 'note').map(numbers)).toEqual([['1.'], ['2.']]);
    expect(numbers(d)).toEqual(['1.', '2.']);
  });
  it('is read back from a file saved here', async () => {
    const t = doc([{ text: 'Yield' }, { text: '\ufffc', obj: 1 }], [{}], { 1: { kind: 'note', runs: [{ text: 'Dry THF.\nDegassed.' }], paras: [{ list: 'number', startAt: 4 }, { list: 'number' }] } });
    expect(numbers(objs(readRtf(await writeRtf(t)).doc, 'note')[0])).toEqual(['4.', '5.']);
  });
});

describe('plain text embedded in a Word file with <P> in it', () => {
  const chunk = (text: string) => readDocx(wordFile(`${P(T('Before'))}<w:altChunk r:id="rIdC"/>${P(T('After'))}`, [{ id: 'rIdC', path: 'word/notes.txt', type: 'aFChunk', data: text }]));
  it('keeps all of its text', async () => {
    expect(rt.plainText((await chunk('The <P> value was 0.03 here.')).doc.runs)).toBe('Before\nThe <P> value was 0.03 here.\nAfter');
  });
  it.each(['<P>One<P>Two', 'One\n<p>Two'])('still reads a web page that ends no paragraph: %s', async (html) => {
    const text = rt.plainText((await chunk(html)).doc.runs);
    expect(text).not.toMatch(/<p>/i);
    expect(text).toMatch(/One\s+Two/);
  });
});

describe('a SYMBOL field whose result is blank', () => {
  // 97 is alpha and 0x44 capital Delta in Adobe's Symbol encoding; 169 is the copyright sign in Windows-1252; 252 is Wingdings' check mark
  it.each([['97 \\f "Symbol"', 'α'], ['0x44 \\f Symbol \\s 12', 'Δ'], ['169', '©'], ['252 \\f Wingdings', '\uf0fc']])('shows the character of SYMBOL %s, from a .docx', async (ins, ch) => {
    const { doc: d } = await readDocx(wordFile(P(T('x') + fld(`SYMBOL ${ins}`, T(' ')) + T('y'))));
    expect(shownText(d)).toBe(`x${ch}y`);
    const xml = await docXml(d);
    expect(xml).toContain('SYMBOL');
    expect(shownText((await readDocx(await writeDocx(d, deps))).doc)).toBe(`x${ch}y`);
  });
  it.each([['97 \\f "Symbol"', 'α'], ['169', '©'], ['252 \\f Wingdings', '\uf0fc']])('shows the character of SYMBOL %s, from an .rtf', (ins, ch) => {
    const src = ins.replaceAll('\\', '\\\\');
    const { doc: d } = rtf(`{\\rtf1\\ansi x{\\field{\\*\\fldinst SYMBOL ${src}}{\\fldrslt  }}y\\par}`);
    expect(rt.plainText(d.runs).trimEnd()).toBe(`x${ch}y`);
  });
  it('keeps a result that shows something', async () => {
    const { doc: d } = await readDocx(wordFile(P(fld('SYMBOL 97 \\f "Symbol"', T('β')))));
    expect(shownText(d)).toBe('β');
    expect(rt.plainText(rtf('{\\rtf1\\ansi {\\field{\\*\\fldinst SYMBOL 169}{\\fldrslt R }}y\\par}').doc.runs).trimEnd()).toBe('R y');
  });
});

describe('an index of only some entries in a Word file', () => {
  it.each(['INDEX \\f "a"', 'INDEX \\p a-m', 'INDEX \\b part', 'TOA \\c 1 \\b part'])('keeps the lines %s showed', async (ins) => {
    const { doc: d } = await readDocx(wordFile(P(begin(ins) + T('benzene, 1')) + P(T('toluene, 2') + END) + P(T('After'))));
    expect(shownText(d)).toBe('benzene, 1\ntoluene, 2\nAfter');
    expect(objs(d, 'index').length + objs(d, 'toa').length).toBe(0);
  });
  it('still makes a whole index live', async () => {
    const { doc: d } = await readDocx(wordFile(P(begin('INDEX \\c 2') + T('benzene, 1') + END)));
    expect(objs(d, 'index')).toHaveLength(1);
  });
});

describe('a long note mark in an .odt', () => {
  it('is shortened, and said so', () => {
    const { doc: d, warnings } = readOdt(odt('<text:p>Yield<text:note text:note-class="footnote"><text:note-citation text:label="corresponding">corresponding</text:note-citation><text:note-body><text:p>Isolated.</text:p></text:note-body></text:note></text:p>'));
    expect(objs(d, 'note')[0].mark).toBe('correspond');
    expect(warnings.join()).toContain('shortened');
  });
});

describe('the number of pages in roman numerals in an .odt', () => {
  const count = (fmt: string) => `<text:page-count style:num-format="${fmt}">3</text:page-count>`, page = (fmt: string) => `<text:page-number style:num-format="${fmt}" text:select-page="current">1</text:page-number>`;
  it('keeps its own format, and leaves the page numbers 1, 2, 3', () => {
    const { doc: d } = readOdt(odt(`<text:p>${count('i')} ${page('1')}</text:p>`));
    expect(d.numFormat).toBeUndefined();
    expect(objs(d, 'field')).toEqual([{ kind: 'field', code: 'numpages', instr: 'NUMPAGES \\* roman' }, { kind: 'field', code: 'page' }]);
  });
  it('comes back from a file saved here', async () => {
    const d = readOdt(await writeOdt(readOdt(odt(`<text:p>${count('i')}</text:p>`)).doc)).doc;
    expect(d.numFormat).toBeUndefined();
    expect(objs(d, 'field')).toMatchObject([{ code: 'numpages', instr: 'NUMPAGES \\* roman' }]);
  });
  it('is not the page numbers\' format when they have another', () => {
    const { doc: d } = readOdt(odt(`<text:p>${page('i')} ${count('I')}</text:p>`));
    expect(d.numFormat).toBe('lowerRoman');
    expect(objs(d, 'field')).toMatchObject([{ code: 'page' }, { code: 'numpages', instr: 'NUMPAGES \\* ROMAN' }]);
  });
});

describe('vertical text in table cells, in .rtf and .odt files', () => {
  const cell = (text: string, textDir?: TableCell['textDir']): TableCell => ({ runs: [{ text }], ...(textDir ? { textDir } : {}) });
  const table = (cells: TableCell[]): DocText => doc([{ text: '\ufffc', obj: 1 }, { text: '\nEnd' }], [{}, {}], { 1: { kind: 'table', table: { cols: cells.map(() => 60), rows: [cells], head: 0, lines: 'grid' } as TableData } });
  const dirs = (d: DocText) => objs(d, 'table')[0].table.rows[0].map((c) => c.textDir);
  const t = table([cell('Entry', 'btLr'), cell('Solvent', 'tbRl'), cell('Yield')]);
  it('is saved in an .rtf and read back', async () => {
    const bytes = await writeRtf(t);
    expect(latin(bytes)).toMatch(/\\cltxbtlr\\cellx\d+[^x]*\\cltxtbrl\\cellx/);
    expect(dirs(readRtf(bytes).doc)).toEqual(['btLr', 'tbRl', undefined]);
  });
  it('is saved in an .odt and read back', async () => {
    const bytes = await writeOdt(t);
    expect(strFromU8(unzipSync(bytes)['content.xml'])).toContain('style:writing-mode="tb-rl"');
    expect(dirs(readOdt(bytes).doc)).toEqual(['btLr', 'tbRl', undefined]);
  });
  it('is read from the style a cell\'s style is based on, and said to show across', () => {
    const style = (name: string, parent: string, props: string) => `<style:style style:name="${name}" style:family="table-cell"${parent}><style:table-cell-properties ${props}/></style:style>`;
    const { doc: d, warnings } = readOdt(odt('<table:table><table:table-column/><table:table-column/><table:table-row><table:table-cell table:style-name="B"><text:p>Entry</text:p></table:table-cell><table:table-cell><text:p>1</text:p></table:table-cell></table:table-row></table:table><text:p>End</text:p>',
      style('A', '', 'style:writing-mode="tb-rl"') + style('B', ' style:parent-style-name="A"', 'fo:padding="2pt"')));
    expect(dirs(d)).toEqual(['tbRl', undefined]);
    expect(warnings.join()).toContain('Vertical text');
  });
});

describe('a kept part in another encoding', () => {
  it('keeps the parts it leads to', () => {
    // "é" as one byte (0xE9) in Windows-1252, which isn't UTF-8
    const xml = Uint8Array.from('<?xml version="1.0" encoding="windows-1252"?><a>\xe9</a>', (c) => c.charCodeAt(0));
    const zip = zipSync({
      '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="bin" ContentType="application/octet-stream"/></Types>'),
      'word/a.xml': xml, 'word/b.bin': new Uint8Array([1, 2, 3]),
      'word/_rels/a.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/image" Target="b.bin"/></Relationships>`),
    });
    const tree = readTree(new PackageReader(new Uint8Array(zip)), 'word/a.xml');
    expect(tree?.parts.map((p) => p.path)).toEqual(['word/a.xml', 'word/b.bin']);
    expect(tree?.parts[0].data).toContain('base64');
  });
});

describe('a document with embedded content not shown', () => {
  const bin = () => readDocx(wordFile(`${P(T('Before'))}<w:altChunk r:id="rIdC"/>${P(T('After'))}`, [{ id: 'rIdC', path: 'word/part.bin', type: 'aFChunk', data: new Uint8Array([1, 0, 2, 0, 3]) }]));
  const notes = async (save: (d: DocText, warn: (n: string) => void) => Promise<unknown>, change = (d: DocText) => d) => { const got: string[] = []; await save(change((await bin()).doc), (n) => got.push(n)); return got.join(); };
  it('says that an .rtf and an .odt leave it out', async () => {
    expect(await notes((d, warn) => writeRtf(d, { warn }))).toContain('embedded');
    expect(await notes((d, warn) => writeOdt(d, { warn }))).toContain('embedded');
  });
  it('says so for a Word file only where the line was copied from another document', async () => {
    expect(await notes((d, warn) => writeDocx(d, { ...deps, warn }))).toBe('');
    expect(await notes((d, warn) => writeDocx(d, { ...deps, warn }), (d) => ({ ...d, kept: undefined }))).toContain('copied from another document');
  });
});

describe('the line for embedded content joined to the next paragraph', () => {
  it('is saved before that paragraph, and after one it ends', async () => {
    const { doc: d } = await readDocx(wordFile(`${P(T('Before'))}<w:altChunk r:id="rIdC"/>${P(T('After'))}`, [{ id: 'rIdC', path: 'word/part.bin', type: 'aFChunk', data: new Uint8Array([1, 0, 2, 0, 3]) }]));
    const at = d.runs.findIndex((r) => r.obj !== undefined);
    // Backspace at the start of "After": the paragraph break after the line is gone
    const next = d.runs.findIndex((r, i) => i > at && r.text.includes('\n'));
    const joined: DocText = { ...d, runs: d.runs.map((r, i) => (i === next ? { ...r, text: r.text.replace('\n', '') } : r)), paras: [d.paras[0], d.paras[2]] };
    const xml = await docXml(joined);
    expect(xml.indexOf('<w:altChunk')).toBeGreaterThan(xml.indexOf('Before'));
    expect(xml.indexOf('<w:altChunk')).toBeLessThan(xml.indexOf('After'));
    const prev = d.runs.findIndex((r) => r.text.includes('\n'));
    const ended: DocText = { ...d, runs: d.runs.map((r, i) => (i === prev ? { ...r, text: r.text.replace('\n', '') } : r)), paras: [d.paras[0], d.paras[2]] };
    const xml2 = await docXml(ended);
    expect(xml2.indexOf('<w:altChunk')).toBeGreaterThan(xml2.indexOf('Before'));
    expect(xml2.indexOf('<w:altChunk')).toBeLessThan(xml2.indexOf('After'));
  });
});
