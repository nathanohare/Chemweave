// @vitest-environment jsdom
/**
 * Word, RTF and OpenDocument files and reference titles: what was left out or put in the wrong place (coordinators #2343). Every file is built here.
 */
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readRtf } from '../src/io/rtf';
import { readDocx } from '../src/io/docx';
import { readDoc } from '../src/io/doc-binary';
import { readSiDocx } from '../src/si/si-import-read';
import { writeOdt } from '../src/io/odt';
import { marksOnce } from '../src/document/bookmarks';
import { fromCrossref, parseBibtex, parseRis, plainTitle } from '../src/document/references';
import { cslFromRef, refFromCsl } from '../src/document/live-cites';
import { fromPubmed, fromZotero } from '../src/library/online';
import { PackageReader } from '../src/io/ooxml';
import { readKeptParts } from '../src/io/kept-parts';
import { makeDoc } from './doc-binary-maker';
import * as rt from '../src/richtext';
import { newDocument, type DocObject, type DocText } from '../src/document/document';

const GUIDE = 'EQ \\* jc2 \\* hps10 \\o\\ad(\\s\\up 9(guide),BASE)';
const textOf = (d: DocText) => rt.plainText(d.runs);
const rtf = (body: string) => readRtf(strToU8(`{\\rtf1\\ansi ${body}}`));
const esc = (s: string) => s.replace(/\\/g, '\\\\');
const field = (inst: string, result = '') => `{\\field{\\*\\fldinst {${esc(inst)}}}{\\fldrslt ${result}}}`;

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** A Word file of one paragraph. */
const wordFile = (body: string, more: Record<string, Uint8Array> = {}) => zipSync({
  '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body><w:p>${body}</w:p><w:sectPr/></w:body></w:document>`),
  ...more,
});

describe('Text with a phonetic guide whose field has only spaces as its result', () => {
  it('is read from an .rtf file, once', () => {
    expect(textOf(rtf(`x${field(GUIDE, '{ }{ }')}y\\par`).doc)).toBe('xBASEy');
    // (one with a result of its own keeps that)
    expect(textOf(rtf(`x${field(GUIDE, '{ }{own}')}y\\par`).doc)).toBe('x owny');
  });

  it('is read from an old .doc file, in the text and in a note', () => {
    const body = `x\x13 ${GUIDE} \x14  \x15y\x13 ${GUIDE} \x14own words\x15 n\x02\r`, at = body.indexOf('\x02');
    const { doc } = readDoc(makeDoc([{ text: body, runs: [[at, at + 1, [0x55, 0x08, 1]]] }], [{ at, text: `N\x13 ${GUIDE}\x14 \x15 end` }]));
    expect(textOf(doc).replace('\ufffc', '')).toBe('xBASEyown words n');
    expect(Object.values(doc.objects).flatMap((o) => (o.kind === 'note' ? [rt.plainText(o.runs)] : []))).toEqual(['NBASE end']);
    expect(textOf(readDoc(makeDoc([{ text: `x\x13 ${GUIDE} \x14  own\x15y\r` }])).doc)).toBe('x  owny');
    expect(textOf(readDoc(makeDoc([{ text: `x\x13 ${GUIDE} \x14 \x13 EQ \\o(a,b)\x15\x15y\r` }])).doc)).toBe('x aby');
    // (a field in the result shows what it shows)
    expect(textOf(readDoc(makeDoc([{ text: `x\x13 ${GUIDE} \x14\x13 PAGEREF a \x147\x15\x15y\r` }])).doc)).toBe('x7y');
  });

  it('is read by Import SI', () => {
    const read = (body: string) => readSiDocx('a.docx', wordFile(body)).paras.map((x) => x.runs.map((r) => r.text).join(''));
    const t = (s: string) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`, mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
    const complex = (result: string) => `${t('Acid ')}${mark('begin')}<w:r><w:instrText>${GUIDE}</w:instrText></w:r>${mark('separate')}${result}${mark('end')}${t(' end')}`;
    expect(read(complex(t(' ')))).toEqual(['Acid BASE end']);
    expect(read(complex(t('')))).toEqual(['Acid BASE end']);
    expect(read(complex(t('own')))).toEqual(['Acid own end']);
    const simple = (result: string) => `${t('Acid ')}<w:fldSimple w:instr="${GUIDE}">${result}</w:fldSimple>${t(' end')}`;
    expect(read(simple(t(' ')))).toEqual(['Acid BASE end']);
    expect(read(simple(t('own')))).toEqual(['Acid own end']);
  });
});

describe('Characters of the Symbol font laid over one another in an old .doc file', () => {
  it('are the Greek letters they show', () => {
    const inst = ' EQ \\o(a,\\s\\up -5(b)) ', body = `x\x13${inst}\x15y\r`, a = body.indexOf('(a') + 1, b = body.indexOf('(b') + 1;
    // sprmCRgFtc0 (0x4A4F): the font table's third font, Symbol
    const symbol = [0x4f, 0x4a, 2, 0], fonts = ['Times New Roman', 'Arial', 'Symbol'];
    const { doc } = readDoc(makeDoc([{ text: body, runs: [[a, a + 1, symbol], [b, b + 1, symbol]] }], [], undefined, {}, [], [], [], fonts));
    expect(textOf(doc)).toBe('xαβy');
    // (the whole instruction in it: its switches are still switches)
    const all = readDoc(makeDoc([{ text: body, runs: [[2, 3 + inst.length, symbol]] }], [], undefined, {}, [], [], [], fonts));
    expect(textOf(all.doc)).toBe('xαβy');
    expect(all.doc.runs.some((r) => rt.isSymbolFont(r.font ?? ''))).toBe(false);
  });
});

describe('An equation field between the rows of a table in an .rtf file', () => {
  const row = (s: string) => `\\trowd\\cellx3000\\pard\\intbl ${s}\\cell\\row`;

  it('leaves the table whole', () => {
    const { doc, warnings } = rtf(`${row('a')}\\pard ${field('EQ \\f(1,2)')}${row('b')}\\pard z\\par`);
    const tables = Object.values(doc.objects).filter((o) => o.kind === 'table');
    expect(tables.map((o) => o.kind === 'table' && o.table.rows.length)).toEqual([2]);
    expect(warnings).toEqual(['Equations made with Word\'s EQ fields were left out.']);
  });
});

describe('Text with a phonetic guide in an index entry of an .rtf file', () => {
  it('is part of the entry', () => {
    const { doc } = rtf(`x{\\field{\\*\\fldinst { XE "a ${field(GUIDE)} b" }}{\\fldrslt }}\\par`);
    expect(doc.paras.flatMap((p) => p.xe ?? [])).toEqual([expect.objectContaining({ main: 'a BASE b' })]);
    // (and in one that is hidden text)
    expect(rtf(`x{\\v{\\field{\\*\\fldinst { XE "a ${field(GUIDE)} b" }}{\\fldrslt }}}\\par`).doc.paras.flatMap((p) => p.xe ?? [])).toEqual([expect.objectContaining({ main: 'a BASE b' })]);
  });
});

describe('A bookmark that is in a header and in a text box or table too', () => {
  const box = (name: string): DocObject => ({ kind: 'textbox', runs: [{ text: 'box' }], paras: [{ marks: [name] }] } as unknown as DocObject);
  const doc = (inHeader: boolean): DocText => {
    const d = newDocument();
    return { ...d, runs: [{ text: 'body' }], paras: [{}], objects: { 1: box('Here') }, hf: { ...d.hf, bodies: { header: { runs: [{ text: 'head' }, ...(inHeader ? [{ text: '\ufffc', obj: 1 }] : [])], paras: [{ marks: ['here'] }] } } } } as unknown as DocText;
  };
  const marksIn = (t: DocText) => ({ header: t.hf?.bodies?.header?.paras?.[0]?.marks, box: (t.objects[1] as { paras?: { marks?: string[] }[] } | undefined)?.paras?.[0]?.marks });

  it('stays on the header\'s paragraph', () => {
    expect(marksIn(marksOnce(doc(true)))).toEqual({ header: ['here'], box: undefined });
    expect(marksIn(marksOnce(doc(false)))).toEqual({ header: ['here'], box: undefined });
  });

  it('stays on the paragraph of a later section\'s header, and in its table where only tables have it', () => {
    const cell = (name: string) => ({ runs: [{ text: 'c' }], paras: [{ marks: [name] }] }), table = (a: string, b: string): DocObject => ({ kind: 'table', table: { cols: [50, 50], head: 0, lines: 'grid', rows: [[cell(a), cell(b)]] } } as unknown as DocObject);
    const d = doc(false), head = d.hf!, later = { ...d, hf: undefined, paras: [{ section: { hf: head } }] } as unknown as DocText;
    expect((marksOnce(later).paras[0].section?.hf as typeof head).bodies?.header?.paras?.[0]?.marks).toEqual(['here']);
    // (object 1 is no longer in the text; 2 is in the header)
    const tables = { ...d, objects: { 1: table('T', 'x'), 2: table('y', 't') }, hf: { ...head, bodies: { header: { runs: [{ text: '\ufffc', obj: 2 }], paras: [{}] } } } } as unknown as DocText;
    expect(Object.values(marksOnce(tables).objects).map((o) => (o.kind === 'table' ? o.table.rows[0].map((c) => c.paras?.[0]?.marks) : null))).toEqual([[undefined, ['x']], [['y'], ['t']]]);
  });

  it('is in the .odt file where the other is in a text box no longer in the text', async () => {
    const files = unzipSync(await writeOdt(doc(false)));
    expect(strFromU8(files['styles.xml'])).toContain('text:name="here"');
  });
});

describe('Titles and names of references with a publisher\'s own tags', () => {
  const T = 'Effect of <inline-formula>x</inline-formula> on yield', PLAIN = 'Effect of x on yield';

  it('are without them from Zotero, a reference manager\'s citation, RIS and BibTeX', () => {
    expect(fromZotero({ key: 'A', data: { itemType: 'journalArticle', title: T, publicationTitle: '<named-content content-type="j">J</named-content>. Ex.' } } as never)).toMatchObject({ title: PLAIN, journal: 'J. Ex.' });
    expect(refFromCsl({ type: 'article-journal', title: T })).toMatchObject({ title: PLAIN });
    expect(parseRis(`TY  - JOUR\nTI  - ${T}\nAU  - <x-name>Doe</x-name>, J.\nER  - \n`)).toEqual([expect.objectContaining({ title: PLAIN, authors: ['Doe, J.'] })]);
    expect(parseBibtex(`@article{a, title={${T}}, author={Doe, J.}}`)).toEqual([expect.objectContaining({ title: PLAIN })]);
    expect(parseBibtex(`@article{a, title={A}, journal={${T}}, publisher={${T}}, author={<x-name>Doe</x-name>, J.}}`)).toEqual([expect.objectContaining({ journal: PLAIN, publisher: PLAIN, authors: ['Doe, J.'] })]);
    expect(parseRis(`TY  - JOUR\nTI  - A\nJO  - ${T}\nPB  - ${T}\nER  - \n`)).toEqual([expect.objectContaining({ journal: PLAIN, publisher: PLAIN })]);
    expect(fromPubmed('1', { title: T, source: T })).toMatchObject({ title: PLAIN, journal: PLAIN });
  });

  it('keep a word in such brackets that no tag closes, one typed here too', () => {
    for (const title of ['The mean radius <r> of a polymer', 'Glide of <a> and <c> dislocations']) expect(refFromCsl({ title }).title).toBe(title);
    const stored = refFromCsl({ type: 'article-journal', title: 'Spin in rings' });
    const live = { app: 'zotero', id: 1, item: { type: 'article-journal', title: 'Spin in rings' } };
    expect(cslFromRef({ ...stored, title: 'Spin <S> in rings', live } as never).title).toBe('Spin <S> in rings');
    expect(refFromCsl({ title: 'Rings with n < 5 and m > 3' }).title).toBe('Rings with n < 5 and m > 3');
  });

  it('are without them in the authors, volume, issue and pages Crossref sends', () => {
    expect(fromCrossref({ type: 'journal-article', title: ['A'], author: [{ family: '<b>Doe</b>', given: '<i>J.</i>' }, { name: '<x-group>Example Lab</x-group>' }], volume: '<b>12</b>', issue: '<i>3</i>', page: '<x-p>4</x-p>-9' }))
      .toMatchObject({ authors: ['Doe, J.', '{Example Lab}'], volume: '12', issue: '3', pages: expect.stringMatching(/^4.9$/) });
  });

  it('are without a tag that another one cuts in two', () => {
    expect(plainTitle('<<i>i>A')).toBe('A');
  });
});

describe('Other programs\' data nested too deep in an Office file', () => {
  it('is said to be nested too deeply, not damaged, on opening a Word file', async () => {
    const { warnings } = await readDocx(wordFile('<w:r><w:t>x</w:t></w:r>', { 'customXml/item1.xml': strToU8(`${'<a>'.repeat(6000)}${'</a>'.repeat(6000)}`) }));
    expect(warnings).toEqual([expect.stringMatching(/ was nested too deeply to be read and was left out\.$/)]);
  });

  it('is left out alone', () => {
    const said: string[] = [], deep = `${'<a>'.repeat(6000)}${'</a>'.repeat(6000)}`;
    const pkg = new PackageReader(zipSync({ 'word/document.xml': strToU8('<d/>'), 'customXml/item1.xml': strToU8(deep), 'customXml/item2.xml': strToU8('<b/>') }));
    expect(readKeptParts(pkg, { main: 'word/document.xml', damaged: (note) => said.push(note) })?.xml).toEqual([{ xml: '<b/>' }]);
    expect(said).toEqual([expect.stringMatching(/ was nested too deeply to be read and was left out\.$/)]);
  });
});
