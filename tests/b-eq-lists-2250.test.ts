// @vitest-environment jsdom
/**
 * Word's EQ fields, list levels of words, bullets of old files and merged cells (coordinators #2250, #2343, #2489, #2432, #2229). Every file is built here.
 * What an EQ field's switches show: ECMA-376 Part 1, 17.16.5 (EQ), and Microsoft's "Field codes: Eq (Equation) field".
 */
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readDoc } from '../src/io/doc-binary';
import { readRtf } from '../src/io/rtf';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readSiDocx } from '../src/si/si-import-read';
import { mathText } from '../src/document/math';
import type { DocObject, DocText } from '../src/document/document';
import { fitDocColumns } from '../src/ui/doc-mode';
import { fitColumns } from '../src/table';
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

  // a power of ten, and Delta G over RT: raised text in the instruction, a letter of the Symbol font (D is its Delta), a sign put in with a SYMBOL field (0x44)
  const POWER = '(1)/(10^-3)', DELTA = '(ΔG)/(RT)';
  it('keeps its superscripts and its Greek letters', async () => {
    const raised = 'x {\\field{\\*\\fldinst EQ \\\\f(1,10{\\super -3})}{\\fldrslt }}\\par', fonts = '{\\fonttbl{\\f0 Times New Roman;}{\\f1\\fcharset2 Symbol;}}\\f0 ';
    expect(equations(rtf(raised).doc)).toEqual([POWER]);
    expect(equations(rtf(`${fonts}{\\field{\\*\\fldinst EQ \\\\f({\\f1 D}G,RT)}{\\fldrslt }}\\par`).doc)).toEqual([DELTA]);
    expect(equations(rtf(`${fonts}{\\field{\\*\\fldinst EQ \\\\f({\\field{\\*\\fldinst SYMBOL 68 \\\\f Symbol}{\\fldrslt }}G,RT)}{\\fldrslt }}\\par`).doc)).toEqual([DELTA]);
    const power = 'EQ \\f(1,10-3)', at = 2 + power.indexOf('-3');
    // sprmCIss ([MS-DOC] 2.6.1), 0x2A48: 1 is a superscript
    expect(equations(readDoc(makeDoc([{ text: `\x13 ${power}\x15\r`, runs: [[at, at + 2, [0x48, 0x2a, 1]]] }])).doc)).toEqual([POWER]);
    expect(equations(readDoc(makeDoc([{ text: '\x13 EQ \\f(\x13 SYMBOL 68 \\f Symbol \x15G,RT)\x15\r' }])).doc)).toEqual([DELTA]);
    // (a field raised as a whole is not raised in itself)
    expect(equations(rtf(`{\\super ${field(HALF)}}\\par`).doc)).toEqual([half]);
    const inst = (t: string, look = '') => `<w:r><w:rPr>${look}</w:rPr><w:instrText xml:space="preserve">${t}</w:instrText></w:r>`, symbol = '<w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/>';
    const file = wordFile(`<w:p>${code(inst(' EQ \\f(1,10'), inst('-3', '<w:vertAlign w:val="superscript"/>'), inst(') '))}${code(inst('EQ \\f('), inst('D', symbol), inst('G,RT)'))}${code('EQ \\f(', '<w:r><w:sym w:font="Symbol" w:char="F044"/></w:r>', 'G,RT)')}</w:p>`);
    const { doc } = await readDocx(file), shown = (d: DocText) => Object.values(d.objects).map((o) => o.kind === 'field' && o.text);
    expect(shown(doc)).toEqual([POWER, DELTA, DELTA]);
    expect(shown((await readDocx(await writeDocx(doc, deps))).doc)).toEqual([POWER, DELTA, DELTA]);
    expect(readSiDocx('a.docx', file).paras[0].runs.map((r) => r.text).join('')).toContain(POWER);
  });

  const inst = (t: string, look = '') => `<w:r><w:rPr>${look}</w:rPr><w:instrText xml:space="preserve">${t}</w:instrText></w:r>`, SYMBOL = '<w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/>';
  const si = (body: string) => readSiDocx('a.docx', wordFile(`<w:p>${body}</w:p>`)).paras[0].runs;
  const fieldText = async (body: string) => { const { doc } = await readDocx(wordFile(`<w:p>${body}</w:p>`)); return Object.values(doc.objects).flatMap((o) => (o.kind === 'field' ? [o.text] : [])); };

  it('that is raised or lowered text only shows as a superscript or a subscript in a .docx file', async () => {
    const power = run('10') + code('EQ \\s\\up 6(3)') + run(' mM');
    expect(await fieldText(power)).toEqual(['³']);
    expect(await fieldText(code(SULFATE))).toEqual(['₄²⁻']);
    expect(si(power).map((r) => [r.text, r.valign])).toEqual([['10', 'normal'], ['3', 'super'], [' mM', 'normal']]);
    // (an exponent of more than one term keeps together)
    expect(await fieldText(code('EQ x\\s\\up 6(n+1)'))).toEqual(['x^(n+1)']);
    expect(await fieldText(run('x') + code('EQ \\s\\up 6(n+1)'))).toEqual(['ⁿ⁺¹']);
    expect(await fieldText(code('EQ e\\s\\up 6(-Ea/RT)'))).toEqual(['e^(-Ea/RT)']);
    expect(si(code('EQ e\\s\\up 6(-Ea/RT)')).map((r) => r.text).join('')).toBe('e^(-Ea/RT)');
    // (in a table's cell too)
    const { doc } = await readDocx(wordFile(`<w:tbl><w:tr><w:tc><w:p>${power}</w:p></w:tc></w:tr></w:tbl><w:p/>`)), table = Object.values(doc.objects).find((o) => o.kind === 'table');
    expect(table?.kind === 'table' && table.table.rows[0][0].runs.map((r) => { const o = r.obj === undefined ? null : doc.objects[r.obj]; return o?.kind === 'field' ? o.text : r.text; }).join('')).toBe('10³ mM');
  });

  it('has a superscript raised by hand (Font, Position)', async () => {
    const raised = inst('EQ \\f(1,10') + inst('3', '<w:position w:val="6"/>') + inst(')'), CUBE = '(1)/(10^3)';
    expect(await fieldText(code(raised))).toEqual([CUBE]);
    expect(si(code(raised)).map((r) => r.text).join('')).toBe(CUBE);
    expect(equations(rtf('{\\field{\\*\\fldinst EQ \\\\f(1,10{\\up6 3})}{\\fldrslt }}\\par').doc)).toEqual([CUBE]);
    // sprmCHpsPos ([MS-DOC] 2.6.1), 0x4845: half-points
    const power = 'EQ \\f(1,103)', at = 2 + power.indexOf('3)');
    expect(equations(readDoc(makeDoc([{ text: `\x13 ${power}\x15\r`, runs: [[at, at + 1, [0x45, 0x48, 6, 0]]] }])).doc)).toEqual([CUBE]);
    // (a nudge of a point is none)
    expect(await fieldText(code(inst('EQ \\f(1,10') + inst('3', '<w:position w:val="2"/>') + inst(')')))).toEqual(['(1)/(103)']);
  });

  it('has its signs in Import SI, however they were put in', () => {
    const text = (...parts: string[]) => si(run('a ') + code(...parts) + run(' z')).map((r) => r.text).join('');
    expect(text('EQ \\f(', code('SYMBOL 68 \\f Symbol'), 'G,RT)')).toBe(`a ${DELTA} z`);
    expect(text('EQ \\f(', '<w:r><w:sym w:font="Symbol" w:char="F044"/></w:r>', 'G,RT)')).toBe(`a ${DELTA} z`);
    expect(text('EQ \\f(1,', code('EQ', ' \\r(2)'), ')')).toBe('a (1)/(√(2)) z');
    // (a part that has no letter here, or was deleted with Track Changes)
    expect(text('EQ \\f(', '<w:r><w:sym w:font="Wingdings" w:char="F04A"/></w:r>', 'G,RT)')).toBe('a  z');
    expect(text('EQ \\f(', `<w:del>${code('SYMBOL 68 \\f Symbol')}</w:del>`, 'G,RT)')).toBe('a (G)/(RT) z');
  });

  it('all in the Symbol font is saved as the field it was', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${code(inst(' EQ \\f(D,2) \\* MERGEFORMAT ', SYMBOL))}</w:p>`));
    expect(strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml'])).toContain(' EQ \\f(Δ,2) \\* MERGEFORMAT ');
  });

  it('is without what was deleted from it with Track Changes in an .rtf file', () => {
    expect(equations(rtf('{\\field{\\*\\fldinst EQ \\\\f(1,{\\deleted 2}{\\revised 3})}{\\fldrslt }}\\par').doc)).toEqual(['(1)/(3)']);
    expect(equations(rtf(`{\\field{\\*\\fldinst EQ \\\\f(1,{\\deleted ${field('EQ \\r(2)')}}3)}{\\fldrslt }}\\par`).doc)).toEqual(['(1)/(3)']);
    // (one deleted whole is still there, as deleted)
    expect(equations(rtf(`a{\\deleted ${field(HALF)}}\\par`).doc)).toEqual([half]);
  });

  it('is left out where a part of it can not be read', () => {
    const note = [expect.stringContaining('were left out')];
    for (const inner of ['EQ \\q(2)', 'PAGE']) {
      const doc = readDoc(makeDoc([{ text: `x \x13 EQ \\f(1,\x13 ${inner}\x15)\x15\r` }]));
      expect([equations(doc.doc), doc.warnings], inner).toEqual([[], note]);
      const text = rtf(`x {\\field{\\*\\fldinst EQ \\\\f(1,${field(inner)})}{\\fldrslt }}\\par`);
      expect([equations(text.doc), text.warnings], inner).toEqual([[], note]);
    }
  });

  it('shows nothing in a contents entry of a .docx file', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${run('a')}${code(' TC "b ', code(HALF), '" ')}</w:p>`));
    expect(Object.values(doc.objects).some((o) => o.kind === 'field' && !!o.text)).toBe(false);
  });

  it('is read by Import SI', () => {
    expect(readSiDocx('a.docx', wordFile(`<w:p>${code('EQ \\f(1,', code('EQ \\r(2)'), ')')}</w:p>`)).paras[0].runs.map((r) => r.text).join('')).toBe('(1)/(√(2))');
    expect(readSiDocx('a.docx', wordFile(`<w:p>${run('Ratio ')}${code(HALF)}${run(' end')}</w:p>`)).paras.map((p) => p.runs.map((r) => r.text).join(''))).toEqual([`Ratio ${half} end`]);
  });
});

describe('An index under a charge made with Word\'s EQ field', () => {
  it('is a subscript and a superscript', () => {
    expect(scripts(rtf(`SO${field(SULFATE)} z\\par`).doc)).toEqual([['SO', ''], ['4', 'sub'], ['2-', 'sup'], [' z', '']]);
    expect(scripts(readDoc(makeDoc([{ text: `SO\x13 ${SULFATE}\x15 z\r` }])).doc)).toEqual([['SO', ''], ['4', 'sub'], ['2-', 'sup'], [' z', '']]);
    // (one alone, the 2 of water)
    expect(scripts(rtf(`H${field('EQ \\s\\do2(2)')}O\\par`).doc)).toEqual([['H', ''], ['2', 'sub'], ['O', '']]);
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
    // (a colon in it starts no entry under it)
    expect(xe(rtf(`a {\\xe {b ${field('EQ \\f(1:2,3)')}}}c\\par`).doc)[1]).toEqual([{ main: 'b (1:2)/(3)' }]);
    // (nor does one after a backslash, which stays)
    expect(xe(rtf(`a {\\xe {b ${field('EQ \\f(1\\\\:2,3)')}}}c\\par`).doc)[1]).toEqual([{ main: 'b (1\\:2)/(3)' }]);
    expect(xe((await readDocx(wordFile(`<w:p>${code(' XE "b ', code('EQ \\f(1:2,3)'), '" ')}</w:p>`))).doc)[1]).toEqual([{ main: 'b (1:2)/(3)' }]);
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
    expect(await docx('\u2014')).toEqual(['\u2014', '\u2014']);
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
    // (a long one takes the room left on the page and no more: the other cells keep theirs)
    wide[0] = 1000;
    expect(fitDocColumns(table, f, 70).cols).toEqual([30, 40]);
    // (one with room enough changes nothing)
    wide[0] = 40;
    expect(fitDocColumns(table, f, 400).cols).toEqual([20, 30]);
    // (a table in a drawing or on a slide)
    const measure = ((t: string) => t.length * 5) as never, words = (text: string, more = {}) => ({ runs: [{ text }], ...more });
    const one = fitColumns({ cols: [9, 9], rows: [[words('a merged cell with a good many words', { span: 2 }), words('')], [words('b'), words('c')]], head: 0, lines: 'grid' } as never, measure, 10);
    const none = fitColumns({ cols: [9, 9], rows: [[words('b'), words('c')]], head: 0, lines: 'grid' } as never, measure, 10);
    expect(one.cols[0]).toBeGreaterThan(none.cols[0] * 1.5);
  });
});
