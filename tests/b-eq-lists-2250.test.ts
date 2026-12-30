// @vitest-environment jsdom
/**
 * Word's EQ fields, list levels of words, bullets of old files and merged cells (coordinators #2250, #2343, #2489, #2432, #2229). Every file is built here.
 * What an EQ field's switches show: ECMA-376 Part 1, 17.16.5 (EQ), and Microsoft's "Field codes: Eq (Equation) field".
 */
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { eqFieldTex } from '../src/io/eq-field';
import { readDoc } from '../src/io/doc-binary';
import { readRtf } from '../src/io/rtf';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readSiDocx } from '../src/si/si-import-read';
import { mathProblems, mathText } from '../src/document/math';
import type { DocObject, DocText } from '../src/document/document';
import { fitDocColumns } from '../src/ui/doc-mode';
import { listMarkers } from '../src/text/paragraphs';
import * as rt from '../src/richtext';
import { makeDoc } from './doc-binary-maker';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const wordFile = (body: string, numbering = '') => zipSync({
  '[Content_Types].xml': strToU8(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`),
  '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${OFFICE}/numbering" Target="numbering.xml"/></Relationships>`),
  'word/numbering.xml': strToU8(`<?xml version="1.0"?><w:numbering xmlns:w="${W}">${numbering}</w:numbering>`),
  'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`),
});
const deps = { async picture() { return null; }, warn() {} } as unknown as DocxDeps;
const run = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`, mark = (t: string) => `<w:r><w:fldChar w:fldCharType="${t}"/></w:r>`;
const code = (...parts: string[]) => mark('begin') + parts.map((p) => (p.startsWith('<') ? p : `<w:r><w:instrText xml:space="preserve">${p}</w:instrText></w:r>`)).join('') + mark('end');
const rtf = (s: string) => readRtf(strToU8(`{\\rtf1\\ansi ${s}}`));
const field = (inst: string) => `{\\field{\\*\\fldinst ${inst.replace(/\\/g, '\\\\')}}{\\fldrslt }}`;
const equations = (doc: DocText) => Object.values(doc.objects).flatMap((o: DocObject) => (o.kind === 'math' ? [mathText(o.tex)] : []));
const scripts = (doc: DocText) => doc.runs.map((r) => [r.text, r.sub ? 'sub' : r.sup ? 'sup' : '']);
const HALF = 'EQ \\f(1,2)', half = '(1)/(2)', SULFATE = 'EQ \\o(\\s\\up 5(2-),\\s\\do 3(4))', GUIDE = 'EQ \\* jc2 \\* hps10 \\o\\ad(\\s\\up 9(guide),BASE)';

describe('An equation made with Word\'s EQ field', () => {
  it('is read, whichever switches it has', () => {
    const of = (s: string) => { const tex = eqFieldTex(s); expect(mathProblems(tex), s).toEqual({ unknown: [], braces: false }); return tex && mathText(tex); };
    expect([HALF, 'EQ \\r(3,x)', 'EQ \\r(x)', 'EQ \\b \\bc\\{ (\\r(3,x))', 'EQ \\b(\\f(a,b))', 'EQ \\b\\lc\\[(a)', 'EQ k = \\f(ln 2,t) \\* MERGEFORMAT'].map(of)).toEqual([half, '√[3](x)', '√(x)', '{√[3](x)}', '((a)/(b))', '[a', 'k = (ln 2)/(t)']);
    expect(['EQ \\a \\al \\co2 \\vs3 \\hs3(Axy,Bxy,A,B)', 'EQ \\i \\su(1,5,3)', 'EQ \\i(0,1,f(x,y))', 'EQ \\l(A,B)', 'EQ \\x\\le\\ri(x)', 'EQ \\x(5)'].map(of)).toEqual(['[Axy, Bxy; A, B]', '∑_1^5 3', '∫_0^1 f(x,y)', 'A, B', '|x|', '5']);
    // (a comma that is the decimal sign, and one that is text)
    expect(['EQ \\f(1,5;2)', 'EQ \\f(a\\,b,c)', 'EQ \\s\\up8(UB)\\s\\do8(2)'].map(of)).toEqual(['(1,5)/(2)', '(a,b)/(c)', '_2^UB']);
    // (what can't be read as one, and other fields)
    for (const no of ['EQ \\f(1)', 'EQ \\f(1,2', 'EQ \\q(1)', `EQ ${'\\r('.repeat(60)}x${')'.repeat(60)}`, `EQ \\r(${'x'.repeat(30_000)})`, 'PAGE', '']) expect(eqFieldTex(no), no.slice(0, 20)).toBe('');
  });

  it('is an equation in the text, a table and a footnote of an old .doc file', () => {
    const { doc, warnings } = readDoc(makeDoc([{ text: `x \x13 ${HALF}\x14\x15y \x13 EQ \\f(1,\x13 EQ \\r(2)\x15)\x15 n\x02\r` }], [{ at: 2 + HALF.length + 25, text: `Note \x13 ${HALF}\x15` }]));
    expect(rt.plainText(doc.runs).startsWith('x \ufffcy \ufffc n')).toBe(true);
    expect(equations(doc).sort()).toEqual([half, '(1)/(√(2))'].sort());
    expect(warnings).toEqual([]);
    const intbl = [0x16, 0x24, 1], rowEnd = [...intbl, 0x17, 0x24, 1];
    const t = readDoc(makeDoc([{ text: `a\x13 ${HALF}\x15b\x07`, pap: intbl }, { text: '\x07', pap: rowEnd }, { text: 'z\r' }])).doc, table = Object.values(t.objects).find((o) => o.kind === 'table');
    expect(table?.kind === 'table' && rt.plainText(table.table.rows[0][0].runs)).toBe('a\ufffcb');
    expect(equations(t)).toEqual([half]);
  });

  it('is an equation in the text, a table and a footnote of an .rtf file, and text in a header', () => {
    const { doc, warnings } = rtf(`x ${field(HALF)}y ${field(`EQ \\f(1,${field('EQ \\r(2)').replace(/\\\\/g, '\\')})`).replace(/\\\\(field|\*|fldinst|fldrslt)/g, '\\$1')}\\par`);
    expect(rt.plainText(doc.runs)).toBe('x \ufffcy \ufffc');
    expect(equations(doc)).toEqual([half, '(1)/(√(2))']);
    expect(warnings).toEqual([]);
    expect(equations(rtf(`a{\\footnote n ${field(HALF)}}\\par\\trowd\\cellx3000\\pard\\intbl b ${field(HALF)}\\cell\\row\\pard z\\par`).doc)).toEqual([half, half]);
    expect(rtf(`{\\header ${field(HALF)}\\par}text\\par`).doc.hf.header[0]).toBe(half);
  });

  it('shows in one line in a .docx file, and is saved as the field it was', async () => {
    const { doc, warnings } = await readDocx(wordFile(`<w:p>${run('k = ')}${code(` ${HALF} `)}${code(' EQ \\f(1,', code(' EQ \\r(2)'), ')')}</w:p>`));
    expect(Object.values(doc.objects)).toEqual([expect.objectContaining({ kind: 'field', text: half }), expect.objectContaining({ kind: 'field', text: '(1)/(√(2))' })]);
    expect(warnings).toEqual([]);
    const xml = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    expect(xml).toContain(` ${HALF} </w:instrText>`);
    expect(xml).toContain('EQ \\f(1,\\r(2))');
    expect(xml).not.toContain(half);
  });

  it('is read by Import SI', () => {
    expect(readSiDocx('a.docx', wordFile(`<w:p>${run('Ratio ')}${code(HALF)}${run(' end')}</w:p>`)).paras.map((p) => p.runs.map((r) => r.text).join(''))).toEqual([`Ratio ${half} end`]);
  });
});

describe('An index under a charge made with Word\'s EQ field', () => {
  it('is a subscript and a superscript', () => {
    expect(scripts(rtf(`SO${field(SULFATE)} z\\par`).doc)).toEqual([['SO', ''], ['4', 'sub'], ['2-', 'sup'], [' z', '']]);
    expect(scripts(readDoc(makeDoc([{ text: `SO\x13 ${SULFATE}\x15 z\r` }])).doc)).toEqual([['SO', ''], ['4', 'sub'], ['2-', 'sup'], [' z', '']]);
  });
});

describe('An index entry with a phonetic guide or an equation in it', () => {
  it('has the text it shows', async () => {
    const xe = (doc: DocText) => [rt.plainText(doc.runs), doc.paras[0].xe];
    expect(xe(rtf(`a {\\xe {b ${field(GUIDE)}}}c\\par`).doc)).toEqual(['a c', [{ main: 'b BASE' }]]);
    // (one with a result of its own shows that)
    expect(xe(rtf(`a {\\xe {b {\\field{\\*\\fldinst EQ \\\\f(1,2)}{\\fldrslt half}}}}c\\par`).doc)).toEqual(['a c', [{ main: 'b half' }]]);
    expect(xe(rtf(`a {\\field{\\*\\fldinst XE "b ${field(HALF)}"}}c\\par`).doc)).toEqual(['a c', [{ main: `b ${half}` }]]);
    expect(xe((await readDocx(wordFile(`<w:p>${run('a ')}${code(' XE "b ', code(GUIDE), '" ')}${run('c')}</w:p>`))).doc)).toEqual(['a c', [{ main: 'b BASE' }]]);
  });
});

describe('A list level with words and no number', () => {
  const words = ['Part', 'Part'];

  it('shows its words in .docx, .rtf and old .doc files', async () => {
    const item = (t: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${run(t)}</w:p>`;
    const level = (text: string) => `<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="none"/><w:lvlText w:val="${text}"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
    const docx = async (text: string) => listMarkers((await readDocx(wordFile(item('one') + item('two'), level(text)))).doc.paras);
    expect(await docx('Part')).toEqual(words);
    // (a number of its own there shows nothing in Word)
    expect(await docx('Part%1')).toEqual(words);
    expect(await docx('')).toEqual([null, null]);
    const list = (text: string) => `{\\*\\listtable{\\list{\\listlevel\\levelnfc255\\levelstartat1{\\leveltext\\'0${text.length}${text};}{\\levelnumbers;}}\\listid1}}{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount0\\ls1}}\\pard\\ls1\\ilvl0 one\\par two\\par`;
    expect(listMarkers(rtf(list('Part')).doc.paras)).toEqual(words);
    expect(listMarkers(rtf(list('')).doc.paras)).toEqual([null, null]);
    // sprmPIlfo ([MS-DOC] 2.6.2), 0x460B
    const pap = [0x0b, 0x46, 1, 0], old = (text: string) => listMarkers(readDoc(makeDoc([{ text: 'one\r', pap }, { text: 'two\r', pap }], [], undefined, {}, [{ nfc: 255, words: text }])).doc.paras);
    expect(old('Part')).toEqual(words);
    expect(old('')).toEqual([null, null]);
  });
});

describe('A list with bullets of its own in an old .doc file', () => {
  it('keeps them', () => {
    const pap = [0x0b, 0x46, 1, 0], bullet = (sign: string, font?: number) => readDoc(makeDoc([{ text: 'one\r', pap }], [], undefined, {}, [{ nfc: 0x17, words: sign, ...(font !== undefined ? { font } : {}) }], [], [], ['Arial', 'Symbol'])).doc.paras[0];
    expect(bullet('\u2013')).toMatchObject({ list: 'bullet', bullet: '\u2013' });
    // (Wingdings' arrow, U+F0D8 as Word writes it)
    expect(bullet('\uf0d8')).toMatchObject({ list: 'bullet', bullet: '\u27a2' });
    expect(bullet('\u2022').bullet).toBeUndefined();
    // (a letter in the Symbol font is a sign: 0xB7 is its dot; in another font it is itself)
    expect(bullet('\u00b7', 1).bullet).toBeUndefined();
    expect(bullet('\u00b7', 0).bullet).toBe('\u00b7');
  });
});

describe('Fit Columns on a table with a merged cell', () => {
  it('makes room for its text too', () => {
    const wide = { 0: 100, 1: 20, 2: 30 } as Record<number, number>;
    const f = { t: {}, layouter: { naturalCellWidth: (_t: unknown, tb: { rows: { runs: { text: string }[] }[][] }, r: number, c: number) => wide[Number(tb.rows[r][c].runs[0].text)] } } as never;
    const cell = (n: number, more = {}) => ({ runs: [{ text: String(n) }], ...more });
    const table = { cols: [50, 50], rows: [[cell(0, { span: 2 }), cell(1)], [cell(1), cell(2)]], head: 0, lines: 'grid' } as never;
    const cols = fitDocColumns(table, f, 400).cols;
    expect(cols).toEqual([45, 55]);
    // (one with room enough changes nothing)
    wide[0] = 40;
    expect(fitDocColumns(table, f, 400).cols).toEqual([20, 30]);
  });
});
