// @vitest-environment jsdom
/**
 * Word files: note marks, long drop-down lists, contents and references to a bookmark's words (coordinators #2250). Every file is built here.
 */
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readDoc } from '../src/io/doc-binary';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { writeRtf } from '../src/io/rtf';
import { parseToc } from '../src/document/toc';
import { fieldTexts, newDocument, type DocObject, type DocText } from '../src/document/document';
import { itemsFromText } from '../src/document/form-items';
import { makeDoc } from './doc-binary-maker';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const wordFile = (body: string) => zipSync({
  '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>${body}<w:sectPr/></w:body></w:document>`),
});
const deps = (warned: string[]): DocxDeps => ({ async picture() { return null; }, warn: (n: string) => { warned.push(n); } } as unknown as DocxDeps);
const textDoc = (runs: DocText['runs'], paras: DocText['paras'], objects: Record<number, unknown>): DocText => ({ ...newDocument(), runs, paras, objects: objects as Record<number, DocObject> });

describe('A footnote with a mark typed by hand in an old .doc file', () => {
  it('keeps its text and its mark, in the text and in a table', () => {
    const body = 'one** two\x02 three\r';
    const { doc } = readDoc(makeDoc([{ text: body }], [{ at: 3, text: 'By hand', mark: '**' }, { at: body.indexOf('\x02'), text: 'Counted' }]));
    expect(rt.plainText(doc.runs)).toBe('one\ufffc two\ufffc three');
    const notes = Object.values(doc.objects).flatMap((o) => (o.kind === 'note' ? [[o.mark, rt.plainText(o.runs)]] : []));
    expect(notes).toEqual([['**', 'By hand'], [undefined, 'Counted']]);
    const intbl = [0x16, 0x24, 1], rowEnd = [...intbl, 0x17, 0x24, 1];
    const table = readDoc(makeDoc([{ text: 'a*b\x07', pap: intbl }, { text: '\x07', pap: rowEnd }, { text: 'z\r' }], [{ at: 1, text: 'In a cell', mark: '*' }])).doc;
    const o = Object.values(table.objects).find((x) => x.kind === 'table');
    expect(o?.kind === 'table' && rt.plainText(o.table.rows[0][0].runs)).toBe('a\ufffcb');
    expect(Object.values(table.objects).some((x) => x.kind === 'note' && x.mark === '*' && rt.plainText(x.runs) === 'In a cell')).toBe(true);
  });
});

describe('A footnote mark in an old .doc file that is harder to tell', () => {
  const read = (text: string, note: string, mark: string, at: number, runs: [number, number, number[]][] = []) => {
    const { doc, warnings } = readDoc(makeDoc([{ text, runs }], [{ at, text: note, mark }], undefined, {}, [], [], []));
    const o = Object.values(doc.objects).find((x) => x.kind === 'note');
    return { text: rt.plainText(doc.runs), mark: o?.kind === 'note' && o.mark, note: o?.kind === 'note' && rt.plainText(o.runs), warnings, doc, o };
  };
  // sprmCSymbol 0x6A09 (font index, character), sprmCFSpec 0x0855, [MS-DOC] 2.6.1: the dagger, put in with Insert Symbol in Arial
  const dagger = [0x09, 0x6a, 1, 0, 0x20, 0x20, 0x55, 0x08, 1], sup = [0x48, 0x2a, 1];

  it('is the character shown, all of it, and shortened with a word', () => {
    expect(read('ab( cd\r', 'By hand', '\u2020', 2, [[2, 3, dagger]])).toMatchObject({ text: 'ab\ufffc cd', mark: '\u2020', note: 'By hand' });
    // (one the note doesn't start with: what looks the same)
    expect(read('ab** cd\r', 'By hand', 'So', 2, [[2, 4, sup]])).toMatchObject({ text: 'ab\ufffc cd', mark: '**', note: 'So By hand' });
    expect(read('ab[SI-note-1] cd\r', 'By hand', '[SI-note-1]', 2)).toMatchObject({ text: 'ab\ufffc cd', mark: '[SI-note-1', note: 'By hand', warnings: expect.arrayContaining([expect.stringMatching(/^Note marks longer/)]) });
  });

  it('stays where it is a picture, and the note has a number', () => {
    // (Insert Symbol, a character of the private range, as Word has one of Wingdings)
    const got = read('ab( cd\r', 'By hand', '\uf0fc', 2, [[2, 3, [0x09, 0x6a, 1, 0, 0xfc, 0xf0, 0x55, 0x08, 1]]]);
    expect(got).toMatchObject({ text: 'ab\ufffc\uf0fc cd', mark: undefined, note: expect.stringContaining('By hand') });
  });

  it('leaves the next note its mark, and the note its lines', () => {
    const { doc } = readDoc(makeDoc([{ text: 'ab** cd\r' }], [{ at: 2, text: 'one', mark: '**' }, { at: 3, text: 'two', mark: '*' }]));
    expect(Object.values(doc.objects).flatMap((x) => (x.kind === 'note' ? [x.mark] : []))).toEqual(['*', '*']);
    const lines = read('ab* cd\r', 'first\x0bsecond\rthird', '\r*', 2);
    expect(lines.note).toBe('first\nsecond\nthird');
    expect(lines.o?.kind === 'note' && lines.o.paras).toEqual([{}, { soft: true }, {}]);
  });
});

describe('A drop-down list with more entries than Word\'s hold', () => {
  const items = Array.from({ length: 30 }, (_, i) => `Entry ${i + 1}`);
  const doc = (value: string) => textDoc([{ text: '\ufffc', obj: 1 }], [{}], { 1: { kind: 'form', type: 'drop', items, value } });

  it('keeps the entry chosen in .docx and .rtf files, and says the rest were left out', async () => {
    const warned: string[] = [];
    const xml = strFromU8(unzipSync(await writeDocx(doc('Entry 28'), deps(warned)))['word/document.xml']);
    const list = [...xml.matchAll(/<w:listEntry w:val="([^"]*)"/g)].map((m) => m[1]);
    expect(list).toEqual([...items.slice(0, 24), 'Entry 28']);
    expect(xml).toContain('<w:result w:val="24"/>');
    expect(warned).toEqual([expect.stringMatching(/^Drop-down lists with more than 25 entries/)]);
    warned.length = 0;
    const rtf = strFromU8(await writeRtf(doc('Entry 28'), { warn: (n: string) => { warned.push(n); } }));
    expect(rtf).toContain('\\ffres24');
    expect(rtf.match(/\\ffl /g)).toHaveLength(25);
    expect(warned).toEqual([expect.stringMatching(/^Drop-down lists with more than 25 entries/)]);
    expect(itemsFromText(items.join('\n'), items, 'Entry 28')).toEqual(list);
    // (one of the first: they are as they were)
    expect(strFromU8(unzipSync(await writeDocx(doc('Entry 2'), deps([])))['word/document.xml'])).toContain('<w:result w:val="1"/>');
  });
});

describe('A table of contents of headings and captions in a Word file', () => {
  it('is not a table of figures', () => {
    expect(parseToc(' TOC \\o "1-3" \\h \\t "Caption,1" ')).toMatchObject({ kind: 'toc' });
    expect(parseToc(' TOC \\u \\t "Caption,1" ')).toMatchObject({ kind: 'toc' });
    // (captions alone are one)
    expect(parseToc(' TOC \\h \\t "Caption,1" ')).toEqual({ kind: 'tof', name: '' });
    expect(parseToc(' TOC \\o "1-3" \\c "Figure" ')).toEqual({ kind: 'tof', name: 'Figure' });
  });
});

describe('A cross-reference to a bookmark\'s text with fields in it', () => {
  it('shows what the fields show', () => {
    const t = textDoc([{ text: 'see ' }, { text: '\ufffc', obj: 1 }, { text: '\nBy ' }, { text: '\ufffc', obj: 2 }, { text: ' on S' }, { text: '\ufffc', obj: 3 }], [{}, { marks: ['here'] }],
      { 1: { kind: 'field', code: 'ref', target: 'here' }, 2: { kind: 'field', code: 'author' }, 3: { kind: 'si', what: 'page', key: 'a', text: '12' } });
    expect(fieldTexts({ ...t, props: { author: 'Researcher' } }).get(1)).toBe('By Researcher on S12');
    expect(fieldTexts(textDoc([{ text: '\ufffc', obj: 1 }, { text: '\np. ' }, { text: '\ufffc', obj: 2 }], [{}, { marks: ['here'] }], { 1: { kind: 'field', code: 'ref', target: 'here' }, 2: { kind: 'field', code: 'page' } }), () => '7').get(1)).toBe('p. 7');
  });

  it('still updates when the file is opened again', async () => {
    const t = textDoc([{ text: 'see ' }, { text: '\ufffc', obj: 1 }, { text: '\nBy ' }, { text: '\ufffc', obj: 2 }, { text: ' here' }], [{}, { marks: ['here'] }], { 1: { kind: 'field', code: 'ref', target: 'here' }, 2: { kind: 'field', code: 'author' } });
    const file = await writeDocx({ ...t, props: { author: 'Researcher' } }, deps([]));
    const { doc } = await readDocx(file);
    expect(Object.values(doc.objects)).toContainEqual(expect.objectContaining({ kind: 'field', code: 'ref', target: 'here' }));
    // (one whose saved words are not the paragraph's stays the text it was)
    const files = unzipSync(file);
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace('By Researcher here', 'By Researcher there'));
    expect(rt.plainText((await readDocx(zipSync(files))).doc.runs)).toContain('see By Researcher there');
  });

  it('is not taken for all of a paragraph of fields alone when it shows a part of one', async () => {
    const save = async (runs: TextRun[], words: string, props = {}) => {
      const t = textDoc([{ text: 'see ' }, { text: '\ufffc', obj: 1 }, { text: '\n' }, ...runs], [{}, { marks: ['here'] }], { 1: { kind: 'field', code: 'ref', target: 'here' }, 2: { kind: 'field', code: 'author' }, 3: { kind: 'field', code: 'title' } });
      const files = unzipSync(await writeDocx({ ...t, props }, deps([]))), x = strFromU8(files['word/document.xml']);
      const now = words ? x.replace('One Two', words) : x;
      return (await readDocx(zipSync({ ...files, 'word/document.xml': strToU8(now) }))).doc;
    };
    const fields: TextRun[] = [{ text: '\ufffc', obj: 2 }, { text: ' ' }, { text: '\ufffc', obj: 3 }];
    expect(rt.plainText((await save(fields, 'One of Two', { author: 'One', title: 'Two' })).runs)).toContain('see One of Two');
    // (a field that shows nothing, with only a space beside it)
    const { objects } = await save([...fields, { text: ' here' }], '', { title: 'Two' });
    expect(Object.values(objects)).toContainEqual(expect.objectContaining({ kind: 'field', code: 'ref', target: 'here' }));
  });

  it('is not made longer than fits in memory by many fields', () => {
    const many = Array.from({ length: 6000 }, () => ({ text: '\ufffc', obj: 2 }));
    const t = textDoc([{ text: '\ufffc', obj: 1 }, { text: '\n' }, ...many], [{}, { marks: ['here'] }], { 1: { kind: 'field', code: 'ref', target: 'here' }, 2: { kind: 'field', code: 'author' } });
    expect(fieldTexts({ ...t, props: { author: 'x'.repeat(100_000) } }).get(1)!.length).toBeLessThan(1e6);
  });
});

describe('A cross-reference to a bookmark\'s text after a form field with several lines', () => {
  it('is to its own paragraph after a form field with several lines', () => {
    const t = textDoc([{ text: '\ufffc', obj: 2 }, { text: '\nnext\n' }, { text: '\ufffc', obj: 1 }], [{}, { marks: ['here'] }, {}], { 1: { kind: 'field', code: 'ref', target: 'here' }, 2: { kind: 'form', type: 'text', value: 'a\nb' } });
    expect(fieldTexts(t).get(1)).toBe('next');
  });
});

describe('What is said of a list in a Word file that was not kept', () => {
  const field = (inst: string, result: string) => `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve">${inst}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${result}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;

  it('names what it was', async () => {
    const { warnings } = await readDocx(wordFile(`<w:p><w:pPr><w:pStyle w:val="Caption"/></w:pPr><w:r><w:t>Plot</w:t></w:r></w:p>${field(' TOC \\o &quot;1-3&quot; \\h \\t &quot;Caption,1&quot; ', 'Plot 2')}`));
    expect(warnings).toEqual([expect.stringMatching(/^A table of contents or figures that is made up differently from one inserted here .*captions/)]);
  });

  it('is a reference list, not a text box, in a table cell', async () => {
    const { warnings } = await readDocx(wordFile(`<w:tbl><w:tr><w:tc>${field(' ADDIN ZOTERO_BIBL {} CSL_BIBLIOGRAPHY ', '1. Doe, J.')}</w:tc></w:tr></w:tbl><w:p/>`));
    expect(warnings.join('\n')).toBe('Reference lists inside table cells were left out.');
  });
});
