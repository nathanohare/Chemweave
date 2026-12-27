// @vitest-environment jsdom
//
// Word, RTF and ODT lows (batch Word 11): one describe block for each item taken. Every file here is
// built in the test itself (simulated, not made by Word, LibreOffice or any other program).
// RTF is the 1.9.1 spec (Character Sets and Code Pages: \'hh and \mac, \ansicpgN; Tables: \cell, \row;
// Special Characters: \page; List Table: \levelstartat); Word's XML is ECMA-376 Part 1.

import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readDoc } from '../src/io/doc-binary';
import { makeDoc } from './doc-binary-maker';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { defaultHeaderFooter, newDocument, paraFromStyle, runStyleOf, objectRun, type DocObject, type DocText } from '../src/document/document';
import type { TableData } from '../src/model';
import { blankRef } from '../src/document/references';
import * as rt from '../src/richtext';
import * as files from '../src/io/files';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { defaultMaster } from '../src/deck/deck';
import { Doc } from '../src/model';
import { revText } from '../src/document/revisions';
import { writeXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { molblockContents } from '../src/io/sheet-files';
import { ACS_1996 } from '../src/style';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return PNG; } };
const rtfBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const bytesText = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const plain = (d: DocText) => rt.plainText(d.runs);

function docOf(text: string, paras: object[] = []): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const n = text.split('\n').length;
  return { ...d, runs: [{ ...N, text }], paras: Array.from({ length: n }, (_, i) => paraFromStyle(d.styles.Normal, paras[i] ?? {})) };
}

describe('DOCX reader: a text box right after a drawn table is not taken for the table\'s notes', () => {
  it('keeps the box\'s first line when it matches the notes the table was saved with', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [60], head: 0, lines: 'acs', rows: [[{ runs: [{ text: 'A' }] }]], notes: [{ text: 'a Note.' }] };
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 60, y2: 20, table }] } as never;
    const t: DocText = { ...d, runs: [objectRun(1, N), { ...N, text: '\n' }, objectRun(2, N)], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'drawing', contents }, 2: { kind: 'textbox', runs: [{ ...N, text: 'a Note.' }], w: 100, float: { x: 0, y: 0, wrap: 'square' } } as never } };
    const files = unzipSync(await writeDocx(t, deps));
    // (the paragraph of notes the table was written with, taken out, as when it is deleted in Word: the next paragraph is the one with the box)
    const xml = strFromU8(files['word/document.xml']);
    const at = xml.indexOf('</w:tbl>') + 8;
    const cut = xml.slice(0, at) + xml.slice(xml.indexOf('</w:p>', at) + 6);
    expect(cut.length).toBeLessThan(xml.length);
    const back = (await readDocx(zipSync({ ...files, 'word/document.xml': strToU8(cut) }))).doc;
    const boxes = Object.values(back.objects).filter((o): o is Extract<DocObject, { kind: 'textbox' }> => o.kind === 'textbox');
    expect(boxes.map((b) => rt.plainText(b.runs))).toEqual(['a Note.']);
  });
});

const tableIn = (d: DocText): TableData => Object.values(d.objects).find((o) => o.kind === 'table')!.table as TableData;
const cellText = (d: DocText) => tableIn(d).rows.map((r) => r.map((c) => rt.plainText(c.runs)));

describe('RTF reader: a file that ends inside a table cell keeps the cell\'s text', () => {
  it('keeps the text of a last cell with no \\cell or \\row', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\intbl\\qc Hello}'));
    expect(cellText(doc)).toEqual([['Hello']]);
  });
  it('keeps the cells before it too, and a row ended by \\cell alone', () => {
    expect(cellText(readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\cellx2000\\intbl a\\cell b}')).doc)).toEqual([['a', 'b']]);
    expect(cellText(readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\cellx2000\\intbl a\\cell b\\cell}')).doc)).toEqual([['a', 'b']]);
  });
  it('still reads a finished table and the text after it as before', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\intbl a\\cell\\row\\pard After}'));
    expect(cellText(doc)).toEqual([['a']]);
    expect(plain(doc)).toContain('After');
  });
});

describe('RTF reader: a character of a multi-byte code page is read whole however its bytes are written', () => {
  // Shift_JIS (code page 932): "日本" is 93 FA 96 7B, and 81 40 is the ideographic space U+3000 (JIS X 0208 row 1 and the Shift_JIS lead and trail byte ranges, WHATWG Encoding Standard index-jis0208)
  const read = (body: string, head = '\\ansi\\ansicpg932') => plain(readRtf(rtfBytes(`{\\rtf1${head} ${body}}`)).doc);
  it('joins a raw lead byte and an escaped trail byte (\\x96\\\'7b)', () => {
    expect(read('\x93\\\'fa\x96\\\'7b')).toBe('日本');
  });
  it('joins an escaped lead byte and a raw trail byte, an ASCII one too', () => {
    expect(read('\\\'93\xfa\\\'96\\\'7b')).toBe('日本');
    expect(read('\\\'93\xfa')).toBe('日');
    expect(read('\\\'81@x')).toBe('　x');
  });
  it('still reads all-escaped and all-raw runs, and ASCII round them', () => {
    expect(read('a\\\'93\\\'fa\\\'96\\\'7bb')).toBe('a日本b');
    // (a raw 7B would open a group: a trail byte that is a brace or backslash can only be escaped)
    expect(read('a\x93\xfa\x96\\\'7bb')).toBe('a日本b');
    expect(read('a\x93\xfa\x88\xea b')).toBe('a日一 b');
  });
  it('reads \\ansicpg65001 text as UTF-8 (café is 63 61 66 C3 A9; the euro sign E2 82 AC, Unicode U+20AC)', () => {
    expect(read('caf\\\'c3\\\'a9 \\\'e2\\\'82\\\'ac', '\\ansi\\ansicpg65001')).toBe('café €');
    expect(read('caf\\\'c3\xa9 \xe2\\\'82\xac', '\\ansi\\ansicpg65001')).toBe('café €');
  });
  it('reads \\mac text as Mac OS Roman (byte 8E is é, 80 is Ä: the Mac OS Roman table)', () => {
    expect(read('caf\\\'8e \\\'80', '\\mac')).toBe('café Ä');
    expect(read('caf\x8e', '\\mac')).toBe('café');
  });
  it('leaves a Windows-1252 file as it was (E9 is é)', () => {
    expect(read('caf\\\'e9 caf\xe9', '\\ansi\\ansicpg1252')).toBe('café café');
  });
});

describe('RTF reader: \\page in a note that starts the document splits the note\'s paragraph', () => {
  const noteParas = (src: string) => {
    const { doc } = readRtf(rtfBytes(src));
    const n = Object.values(doc.objects).find((o): o is Extract<DocObject, { kind: 'note' }> => o.kind === 'note')!;
    return rt.plainText(n.runs).split('\n');
  };
  it('splits at \\page when the body has no text before the note', () => {
    expect(noteParas('{\\rtf1\\ansi{\\footnote\\pard\\plain First\\page Second}}')).toEqual(['First', 'Second']);
  });
  it('splits the same after body text', () => {
    expect(noteParas('{\\rtf1\\ansi Body{\\footnote\\pard\\plain First\\page Second}}')).toEqual(['First', 'Second']);
  });
  it('adds no empty paragraph for a \\page at the start of a note', () => {
    expect(noteParas('{\\rtf1\\ansi Body{\\footnote\\page Only}}')).toEqual(['Only']);
  });
});

describe('RTF writer: a list that starts at 0 (already right: pinned)', () => {
  const t = (...extra: object[]): DocText => docOf(extra.map((_, i) => `item ${i}`).join('\n'), extra);
  it('writes \\levelstartat0 and reads the 0 back, for the first level and a nested one', async () => {
    for (const lead of [{ list: 'number', startAt: 0 }, { list: 'number', level: 1, startAt: 0 }]) {
      const out = await writeRtf(t(lead, { ...lead }));
      const s = bytesText(out);
      expect(s).toContain('\\levelstartat0');
      const { doc } = readRtf(out);
      expect(doc.paras[0].startAt).toBe(0);
    }
  });
});

describe('RTF writer: a table\'s notes are written at the notes\' scale (already the same value: pinned)', () => {
  it('writes the notes of a 12 pt table at 9.6 pt, \\fs19', async () => {
    const d = docOf('\n');
    const N = runStyleOf(d.styles.Normal);
    // (the table says its size: one that says none has the document's, not RTF's 12 pt)
    const table: TableData = { cols: [60], head: 0, size: 12, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }]], notes: [{ text: 'Marker' }] };
    const out = bytesText(await writeRtf({ ...d, runs: [objectRun(1, N), { ...N, text: '\n' }], objects: { 1: { kind: 'table', table } } }));
    expect(out).toMatch(/\\fs19[^}]*Marker/);
  });
});

// ---------------------------------------------------------------- DOCX

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
function docxBody(body: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R_NS}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W_NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
  });
}

describe('DOCX reader: a drop-down form field\'s selected entry is counted in the list as written', () => {
  const field = (entries: string[], result: number | null, shown: string) =>
    `<w:p><w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="D1"/><w:ddList>${result === null ? '' : `<w:result w:val="${result}"/>`}${entries.map((e) => `<w:listEntry w:val="${e}"/>`).join('')}</w:ddList></w:ffData></w:fldChar></w:r>`
    + `<w:r><w:instrText xml:space="preserve"> FORMDROPDOWN </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${shown}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;
  const formOf = async (xml: string) => {
    const o = Object.values((await readDocx(docxBody(xml))).doc.objects).find((x) => x.kind === 'form');
    return o as Extract<DocObject, { kind: 'form' }>;
  };
  it('picks the entry at w:result when an empty entry comes before it', async () => {
    const f = await formOf(field(['', 'Alpha', 'Beta'], 1, 'Alpha'));
    expect(f.value).toBe('Alpha');
    expect(f.items).toEqual(['', 'Alpha', 'Beta']);
  });
  it('picks the last entry when w:result is the last index of the list as written', async () => {
    const f = await formOf(field(['Alpha', '', 'Beta'], 2, 'Beta'));
    expect(f.value).toBe('Beta');
  });
  it('has an empty value when the selected entry is itself empty, and the first entry without a result', async () => {
    expect((await formOf(field(['Alpha', '', 'Beta'], 1, ''))).value).toBe('');
    expect((await formOf(field(['Alpha', 'Beta'], null, 'Alpha'))).value).toBe('Alpha');
  });
});

describe('.doc reader: a field inside an outer field\'s instruction shows nothing of its own', () => {
  // [MS-DOC] 2.4.1 (Fields): 0x13 begins a field, 0x14 separates its instruction from its result, 0x15 ends it; a field met before the outer one's 0x14 is part of the outer instruction
  const NESTED = 'IF \x13 MERGEFIELD x \x14HIDDEN\x15 = 1 ';
  it('leaves out the result of a nested field in the text\'s instruction, and keeps the outer result', () => {
    const { doc } = readDoc(makeDoc([{ text: `Before \x13 ${NESTED}\x14shown\x15 after\r` }]));
    expect(plain(doc)).toBe('Before shown after');
  });
  it('does the same in a footnote', () => {
    const body = 'See\x02.\r';
    const { doc } = readDoc(makeDoc([{ text: body }], [{ at: body.indexOf('\x02'), text: `Note \x13 ${NESTED}\x14shown\x15 end` }]));
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    if (note?.kind !== 'note') throw new Error('no note');
    expect(rt.plainText(note.runs)).toBe('Note shown end');
  });
  it('still shows the result of a field in the result of another', () => {
    const { doc } = readDoc(makeDoc([{ text: 'A \x13 OUTER \x14one \x13 INNER \x14two\x15 three\x15 B\r' }]));
    expect(plain(doc)).toBe('A one two three B');
  });
});

describe('DOCX reader: a field inside another field\'s instruction shows nothing of its own (already so: pinned)', () => {
  const fc = (t: string) => `<w:r><w:fldChar w:fldCharType="${t}"/></w:r>`;
  const it_ = (t: string) => `<w:r><w:instrText xml:space="preserve">${t}</w:instrText></w:r>`;
  const tx = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`;
  it('leaves out the result of a nested field in the instruction (w:fldChar), and keeps the outer result', async () => {
    const p = `<w:p>${tx('Before ')}${fc('begin')}${it_(' IF ')}${fc('begin')}${it_(' MERGEFIELD x ')}${fc('separate')}${tx('HIDDEN')}${fc('end')}${it_(' = 1 ')}${fc('separate')}${tx('shown')}${fc('end')}${tx(' after')}</w:p>`;
    expect(plain((await readDocx(docxBody(p))).doc).trim()).toBe('Before shown after');
  });
  it('leaves out a w:fldSimple that is the result of a field in the instruction too', async () => {
    const p = `<w:p>${tx('Before ')}${fc('begin')}${it_(' IF ')}${fc('begin')}${it_(' X ')}${fc('separate')}<w:fldSimple w:instr=" Y "><w:r><w:t>SIMPLE</w:t></w:r></w:fldSimple>${fc('end')}${fc('separate')}${tx('shown')}${fc('end')}</w:p>`;
    expect(plain((await readDocx(docxBody(p))).doc).trim()).toBe('Before shown');
  });
});

describe('.doc reader: thousands of fields that never end do not make each character slow', () => {
  // each "begin, instruction, separator" leaves a field open; every character after them used to look through all of them
  const many = 40000;
  const body = `${'\x13 A \x14'.repeat(many)}${'x'.repeat(many)}\r`;
  it('reads the text after them in a time that does not grow with the open fields', () => {
    const t0 = Date.now();
    const { doc } = readDoc(makeDoc([{ text: body }]));
    const ms = Date.now() - t0;
    expect(plain(doc).replace(/[^x]/g, '').length).toBe(many);
    // (the loop used to take seconds here: over a hundred million steps; now a few milliseconds of work, and a generous bound)
    expect(ms).toBeLessThan(2500);
  });
  it('reads a field nested more than 64 deep as flat text, and the field after it as before', () => {
    const deep = '\x13 A \x14'.repeat(100);
    const { doc } = readDoc(makeDoc([{ text: `${deep}in${'\x15'.repeat(100)} then \x13 HYPERLINK "#t" \x14link\x15 end\r` }]));
    expect(plain(doc)).toContain('in then link end');
  });
});

// ---------------------------------------------------------------- ODT

const ODF_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
  + 'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
  + 'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" '
  + 'xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
function odtWith(body: string, styles: { auto?: string; master?: string }, contentStyles = ''): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODF_NS} office:version="1.3"><office:automatic-styles>${contentStyles}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const st = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${ODF_NS} office:version="1.3"><office:automatic-styles>${styles.auto ?? ''}</office:automatic-styles><office:master-styles>${styles.master ?? ''}</office:master-styles></office:document-styles>`;
  return zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(content), true],
    ['styles.xml', strToU8(st), true],
  ]);
}
const layout = (name: string, w: number, h: number, m: number) => `<style:page-layout style:name="${name}"><style:page-layout-properties fo:page-width="${w}pt" fo:page-height="${h}pt" fo:margin-top="${m}pt" fo:margin-bottom="${m}pt" fo:margin-left="${m}pt" fo:margin-right="${m}pt"/></style:page-layout>`;

describe('ODT reader: the page layout is the one the text\'s master page names', () => {
  // ODF 1.3 Part 3, 16.9 (style:master-page): style:page-layout-name names the page layout (16.5, style:page-layout) of its pages
  const AUTO = layout('pm1', 612, 792, 72) + layout('pm2', 360, 504, 36) + layout('pm3', 300, 400, 20);
  it('uses the layout of the Standard master page, not the first layout in the file', () => {
    const { doc } = readOdt(odtWith('<text:p>Text</text:p>', { auto: AUTO, master: '<style:master-page style:name="Other" style:page-layout-name="pm1"/><style:master-page style:name="Standard" style:page-layout-name="pm2"/>' }));
    expect(doc.page).toMatchObject({ w: 360, h: 504, left: 36, top: 36 });
  });
  it('uses the layout of the master page the first paragraph\'s style names', () => {
    const { doc } = readOdt(odtWith('<text:p text:style-name="P1">Text</text:p>', { auto: AUTO, master: '<style:master-page style:name="Standard" style:page-layout-name="pm1"/><style:master-page style:name="Wide" style:page-layout-name="pm3"/>' }, '<style:style style:name="P1" style:family="paragraph" style:master-page-name="Wide"/>'));
    expect(doc.page).toMatchObject({ w: 300, h: 400, left: 20 });
  });
  it('still reads the first layout when the master page names none (or one that is not there)', () => {
    expect(readOdt(odtWith('<text:p>Text</text:p>', { auto: AUTO, master: '<style:master-page style:name="Standard"/>' })).doc.page).toMatchObject({ w: 612, h: 792 });
    expect(readOdt(odtWith('<text:p>Text</text:p>', { auto: AUTO, master: '<style:master-page style:name="Standard" style:page-layout-name="nope"/>' })).doc.page).toMatchObject({ w: 612, h: 792 });
  });
});

describe('ODT writer: bookmarks are written once each, and on table, bibliography, header and footer paragraphs too', () => {
  // ODF 1.3 Part 3, 6.2.1 (text:bookmark): its text:name names the place
  const count = (xml: string, name: string) => xml.split(`<text:bookmark text:name="${name}"/>`).length - 1;
  const marked = (ps: object = {}, marks: string[] = []) => ({ ...ps, marks });
  it('writes a name two paragraphs share once, at the first', async () => {
    const d = docOf('One\nTwo\nThree', [marked({}, ['dup', 'one']), marked({}, ['dup', 'two']), marked({}, ['dup'])]);
    const files = unzipSync(await writeOdt(d));
    const xml = strFromU8(files['content.xml']);
    expect(count(xml, 'dup')).toBe(1);
    expect(xml.indexOf('text:name="dup"')).toBeLessThan(xml.indexOf('Two'));
    expect(count(xml, 'one')).toBe(1);
    expect(count(xml, 'two')).toBe(1);
  });
  it('keeps the bookmarks of the paragraph a table stands in, at the start of its first cell', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [60, 60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]] };
    const t: DocText = { ...d, runs: [objectRun(1, N), { ...N, text: '\nAfter' }], paras: [paraFromStyle(d.styles.Normal, { marks: ['tbl'] } as never), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
    const xml = strFromU8(unzipSync(await writeOdt(t))['content.xml']);
    expect(count(xml, 'tbl')).toBe(1);
    expect(xml.indexOf('text:name="tbl"')).toBeGreaterThan(xml.indexOf('<table:table '));
    expect(xml.indexOf('text:name="tbl"')).toBeLessThan(xml.indexOf('>A<'));
    const { doc } = readOdt(await writeOdt(t));
    const cell = Object.values(doc.objects).find((o) => o.kind === 'table')!;
    expect(cell.kind === 'table' && cell.table.rows[0][0].paras?.[0]?.marks).toEqual(['tbl']);
  });
  it('keeps the bookmarks of a bibliography\'s paragraph, at its first entry', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const refs = [{ ...blankRef('article'), id: 'r-a', authors: ['Researcher, Example'], title: 'First Example', journal: 'J. Example Lab', year: '2020', volume: '1', pages: '1–2' },
      { ...blankRef('article'), id: 'r-b', authors: ['Lab, Example'], title: 'Second Example', journal: 'J. Example Lab', year: '2021', volume: '2', pages: '3–4' }];
    const t: DocText = { ...d, references: refs, runs: [objectRun(1, N), objectRun(2, N), { ...N, text: '\n' }, objectRun(3, N)], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: ['bib'] } as never)],
      objects: { 1: { kind: 'cite', refs: ['r-a'] }, 2: { kind: 'cite', refs: ['r-b'] }, 3: { kind: 'bib' } } };
    const xml = strFromU8(unzipSync(await writeOdt(t))['content.xml']);
    expect(count(xml, 'bib')).toBe(1);
    expect(xml.indexOf('text:name="bib"')).toBeLessThan(xml.indexOf('First Example'));
  });
  it('keeps the bookmarks of a header\'s and a footer\'s paragraphs', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const hf = { ...defaultHeaderFooter(), bodies: { header: { runs: [{ ...N, text: 'Head' }], paras: [{ marks: ['hdr'] }] }, footer: { runs: [{ ...N, text: 'Foot' }], paras: [{ marks: ['ftr', 'hdr'] }] } } };
    const files = unzipSync(await writeOdt({ ...docOf('Body'), hf: hf as never }));
    const styles = strFromU8(files['styles.xml']);
    expect(count(styles, 'hdr')).toBe(1);
    expect(count(styles, 'ftr')).toBe(1);
    expect(styles.indexOf('text:name="hdr"')).toBeLessThan(styles.indexOf('>Head<'));
  });
});

describe('ODT writer: bookmark names are one name whatever their case, and none is lost with an empty table or bibliography', () => {
  const count = (xml: string, name: string) => xml.split(`<text:bookmark text:name="${name}"/>`).length - 1;
  it('writes Report and report once (names are not case-sensitive in Word), at the first', async () => {
    const d = docOf('One\nTwo', [{ marks: ['Report'] }, { marks: ['report', 'REPORT', 'other'] }]);
    const xml = strFromU8(unzipSync(await writeOdt(d))['content.xml']);
    expect(count(xml, 'Report')).toBe(1);
    expect(count(xml, 'report')).toBe(0);
    expect(count(xml, 'REPORT')).toBe(0);
    expect(count(xml, 'other')).toBe(1);
  });
  it('writes the bookmarks of a table with no cells on an empty paragraph before it', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [60], head: 0, lines: 'grid', rows: [] };
    const t: DocText = { ...d, runs: [objectRun(1, N), { ...N, text: '\nAfter' }], paras: [paraFromStyle(d.styles.Normal, { marks: ['empty'] } as never), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
    const xml = strFromU8(unzipSync(await writeOdt(t))['content.xml']);
    expect(count(xml, 'empty')).toBe(1);
    expect(xml.indexOf('text:name="empty"')).toBeLessThan(xml.indexOf('<table:table '));
  });
  it('writes the bookmarks of a bibliography with no entries on an empty paragraph', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, references: [], runs: [objectRun(1, N), { ...N, text: '\nAfter' }], paras: [paraFromStyle(d.styles.Normal, { marks: ['nobib'] } as never), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'bib' } } };
    const xml = strFromU8(unzipSync(await writeOdt(t))['content.xml']);
    expect(count(xml, 'nobib')).toBe(1);
  });
});

describe('ODT reader: the master page the text starts on, with tracked changes and a table first', () => {
  const AUTO = layout('pm1', 612, 792, 72) + layout('pm3', 300, 400, 20);
  const MASTER = '<style:master-page style:name="Standard" style:page-layout-name="pm1"/><style:master-page style:name="Wide" style:page-layout-name="pm3"/>';
  it('skips a deleted paragraph kept in text:tracked-changes when finding the first paragraph', () => {
    const tracked = '<text:tracked-changes><text:changed-region text:id="ct1"><text:deletion><office:change-info><dc:creator xmlns:dc="http://purl.org/dc/elements/1.1/">Researcher</dc:creator></office:change-info><text:p text:style-name="P2">Gone</text:p></text:deletion></text:changed-region></text:tracked-changes>';
    const styles = '<style:style style:name="P1" style:family="paragraph" style:master-page-name="Wide"/><style:style style:name="P2" style:family="paragraph" style:master-page-name="Standard"/>';
    const { doc } = readOdt(odtWith(`${tracked}<text:p text:style-name="P1">Text</text:p>`, { auto: AUTO, master: MASTER }, styles));
    expect(doc.page).toMatchObject({ w: 300, h: 400, left: 20 });
  });
  it('reads the master page from the first table\'s style when the text starts with a table', () => {
    const styles = '<style:style style:name="Tbl" style:family="table" style:master-page-name="Wide"/>';
    const body = '<table:table table:name="T" table:style-name="Tbl"><table:table-column/><table:table-row><table:table-cell><text:p>Cell</text:p></table:table-cell></table:table-row></table:table><text:p>After</text:p>';
    const { doc } = readOdt(odtWith(body, { auto: AUTO, master: MASTER }, styles));
    expect(doc.page).toMatchObject({ w: 300, h: 400, left: 20 });
  });
  it('still uses the first paragraph\'s style when no table comes first', () => {
    const styles = '<style:style style:name="P1" style:family="paragraph" style:master-page-name="Wide"/><style:style style:name="Tbl" style:family="table" style:master-page-name="Standard"/>';
    const body = '<text:p text:style-name="P1">Text</text:p><table:table table:name="T" table:style-name="Tbl"><table:table-column/><table:table-row><table:table-cell><text:p>Cell</text:p></table:table-cell></table:table-row></table:table>';
    expect(readOdt(odtWith(body, { auto: AUTO, master: MASTER }, styles)).doc.page).toMatchObject({ w: 300, h: 400 });
  });
});

describe('.doc reader: bookmarks (SttbfBkmk, PlcfBkf, PlcfBkl) are the targets of #bookmark links', () => {
  // [MS-DOC] FibRgFcLcb97 entries 21 (fcSttbfBkmk), 22 (fcPlcfBkf) and 23 (fcPlcfBkl); an SttbfBkmk is an STTB with fExtend 0xFFFF, cData, cbExtra 0 and each name as its length and UTF-16 characters;
  // a Plcfbkf is the CPs of the starts (one more than there are bookmarks) and an FBKF (ibkl, bkc: 2 bytes each) for each; the nth name is the nth start's
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  function withBookmarks(text: string, marks: [string, number][]): Uint8Array {
    const streams = cfbStreams(makeDoc([{ text }]));
    const wd = streams.get('WordDocument')!.slice();
    const key = streams.has('1Table') ? '1Table' : '0Table';
    const tbl = streams.get(key)!;
    const names = [...u16(0xffff), ...u16(marks.length), ...u16(0), ...marks.flatMap(([n]) => [...u16(n.length), ...[...n].flatMap((c) => u16(c.charCodeAt(0)))])];
    const bkf = [...marks.flatMap(([, cp]) => u32(cp)), ...u32(text.length), ...marks.flatMap((_, i) => [...u16(i), ...u16(0)])];
    const bkl = [...marks.flatMap(([, cp]) => u32(cp + 1)), ...u32(text.length)];
    const out = new Uint8Array(tbl.length + names.length + bkf.length + bkl.length);
    out.set(tbl);
    out.set(names, tbl.length);
    out.set(bkf, tbl.length + names.length);
    out.set(bkl, tbl.length + names.length + bkf.length);
    const fcl = 34 + (wd[32] | (wd[33] << 8)) * 2 + 2 + 22 * 4 + 2;
    const pair = (k: number, fc: number, lcb: number) => wd.set([...u32(fc), ...u32(lcb)], fcl + 8 * k);
    pair(21, tbl.length, names.length);
    pair(22, tbl.length + names.length, bkf.length);
    pair(23, tbl.length + names.length + bkf.length, bkl.length);
    return writeCfb([...[...streams].map(([k, v]): [string, Uint8Array] => [k, k === 'WordDocument' ? wd : k === key ? out : v])]);
  }
  const TEXT = 'Intro\rTarget here\rHidden\rRef\rSee \x13 HYPERLINK \\l "_Ref7" \x14the ref\x15 and \x13 HYPERLINK \\l "target" \x14the target\x15\r';
  const at = (s: string) => TEXT.indexOf(s);

  it('puts each bookmark on the paragraph its start is in, so links to it have a target', () => {
    const { doc } = readDoc(withBookmarks(TEXT, [['target', at('Target')], ['_Toc99', at('Hidden')], ['_Ref7', at('Ref\r')]]));
    expect(doc.paras[1].marks).toEqual(['target']);
    expect(doc.paras[3].marks).toEqual(['_Ref7']);
    // (a hidden one nothing links to is left out, as for a .docx file)
    expect(doc.paras[2].marks).toBeUndefined();
    expect(doc.paras[0].marks).toBeUndefined();
    expect(doc.runs.filter((r) => r.link).map((r) => r.link)).toEqual(['#_Ref7', '#target']);
  });
  it('reads a name once, and one that starts at the same place as another', () => {
    const { doc } = readDoc(withBookmarks(TEXT, [['target', at('Target')], ['target', at('Hidden')], ['second', at('Target')]]));
    expect(doc.paras[1].marks).toEqual(['target', 'second']);
    expect(doc.paras[2].marks).toBeUndefined();
  });
  it('puts a mark that starts after a line break (0x0B) on the paragraph\'s first line, the one the ODT writer writes marks from', () => {
    const text = 'Lead\rFirst line\x0bSecond line\x0bThird\rEnd\r';
    const { doc } = readDoc(withBookmarks(text, [['late', text.indexOf('Second')], ['early', text.indexOf('First')], ['third', text.indexOf('Third')]]));
    expect(doc.paras.map((p) => p.marks)).toEqual([undefined, ['early', 'late', 'third'], undefined, undefined, undefined]);
    expect(doc.paras.map((p) => !!p.soft)).toEqual([false, false, true, true, false]);
  });
  it('keeps a mark that starts after the last paragraph mark, on the last paragraph', () => {
    const text = 'One\rTwo';
    const { doc } = readDoc(withBookmarks(text, [['tail', text.indexOf('Two')], ['head', 0]]));
    expect(doc.paras.map((p) => p.marks)).toEqual([['head'], ['tail']]);
  });
  it('reads a file with no bookmarks, or a damaged table, as before', () => {
    expect(readDoc(makeDoc([{ text: TEXT }])).doc.paras.every((p) => !p.marks)).toBe(true);
    const bytes = withBookmarks(TEXT, [['target', at('Target')]]);
    const streams = cfbStreams(bytes);
    const wd = streams.get('WordDocument')!.slice();
    const fcl = 34 + (wd[32] | (wd[33] << 8)) * 2 + 2 + 22 * 4 + 2;
    wd.set(u32(0x7fffffff), fcl + 8 * 22);
    const { doc } = readDoc(writeCfb([...[...streams].map(([k, v]): [string, Uint8Array] => [k, k === 'WordDocument' ? wd : v])]));
    expect(doc.paras.every((p) => !p.marks)).toBe(true);
  });
});

// ---------------------------------------------------------------- Office routing

describe('command line: macro-enabled files, templates and slide shows are read as the Office file they are', () => {
  // (the same packages as .pptx and .docx under another extension: read by the extension's kind, and by what the package holds when that differs, as the app opens a file)
  const make = async (format: 'pptx' | 'docx') => {
    const { drawingOfMany } = await import('../src/cli/ops');
    const { writeOffice } = await import('../src/cli/office');
    const d = await drawingOfMany([{ text: 'CCO' }]);
    return (await writeOffice({ name: 'ethanol', doc: d.doc }, format)).data as Uint8Array;
  };
  it.each(['pptm', 'potx', 'potm', 'ppsx', 'ppsm'])('reads a slide package named .%s', async (ext) => {
    const { readDrawings, IN_EXTENSIONS } = await import('../src/cli/ops');
    expect(IN_EXTENSIONS).toContain(ext);
    const got = await readDrawings(`deck.${ext}`, await make('pptx'));
    expect(got.drawings.length).toBeGreaterThan(0);
  }, 60000);
  it.each(['docm', 'dotx', 'dotm'])('reads a Word package named .%s', async (ext) => {
    const { readDrawings, IN_EXTENSIONS } = await import('../src/cli/ops');
    expect(IN_EXTENSIONS).toContain(ext);
    const got = await readDrawings(`paper.${ext}`, await make('docx'));
    expect(got.drawings.length).toBeGreaterThan(0);
  }, 60000);
  it('reads a PowerPoint package named .docx, and a Word package named .pptx, by what they hold', async () => {
    const { readDrawings } = await import('../src/cli/ops');
    const slides = await readDrawings('deck.docx', await make('pptx'));
    expect(slides.drawings.length).toBeGreaterThan(0);
    const word = await readDrawings('paper.pptx', await make('docx'));
    expect(word.drawings.length).toBeGreaterThan(0);
  }, 60000);
  it('still refuses what it does not read', async () => {
    const { readDrawings } = await import('../src/cli/ops');
    await expect(readDrawings('paper.doc', new Uint8Array([1, 2, 3]))).rejects.toThrow(/not read here/);
  });
});

describe('Review ▸ Compare: the file pickers offer the files the app opens', () => {
  it('offers macro-enabled files, templates and slide shows beside .pptx', () => {
    expect(files.SLIDES_PICK.types.map((t) => t.extension)).toEqual(['pptx']);
    expect(files.SLIDES_PICK.extra).toEqual(expect.arrayContaining(['pptm', 'potx', 'potm', 'ppsx', 'ppsm']));
  });
  it('offers Word files the way File ▸ Open does: .docx, RTF, OpenDocument text, and macro-enabled files, templates and old .doc open only', () => {
    expect(files.WORD_PICK.types.map((t) => t.extension)).toEqual(['docx', 'rtf', 'odt']);
    expect(files.WORD_PICK.extra).toEqual(expect.arrayContaining(['docm', 'dotx', 'dotm', 'doc']));
  });
  it('is what the two pickers in the app use, and the Word one reads by readDocumentFile, not readDocx alone', () => {
    const src = fs.readFileSync('src/main.ts', 'utf8');
    expect(src).toContain('openBytesDialog(SLIDES_PICK.label, SLIDES_PICK.types, SLIDES_PICK.extra)');
    const at = src.indexOf('pickDocument: async () => {');
    const picker = src.slice(at, src.indexOf('showDocument:', at));
    expect(picker).toContain('openBytesDialog(WORD_PICK.label, WORD_PICK.types, WORD_PICK.extra)');
    expect(picker).toContain('readDocumentFile(f.bytes, f.name, docRead)');
    expect(picker).not.toContain('readDocx');
  });
});

// ---------------------------------------------------------------- pictures that can't be made

describe('a picture that cannot be made is left out with a note, never an aborted save', () => {
  const NOTE = 'A picture that could not be drawn was left out.';
  const STANDIN = 'A picture that could not be drawn was saved as a gray box; its chemistry is kept.';
  const SVG = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>')}`;
  const PNG_URL = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
  const boom = async (): Promise<never> => { throw new Error('cannot draw'); };
  const contents = { atoms: [{ id: 1, x: 0, y: 0, z: 6 }], bonds: [], captions: [], arrows: [], shapes: [] } as never;
  const docWith = (objects: Record<number, DocObject>): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return { ...d, runs: [{ ...N, text: 'Before ' }, objectRun(1, N), { ...N, text: ' after' }], paras: [paraFromStyle(d.styles.Normal, {})], objects };
  };
  const drawing = (): DocText => docWith({ 1: { kind: 'drawing', contents } });
  const picture = (src: string, extra: object = {}): DocText => docWith({ 1: { kind: 'picture', src, w: 40, h: 20, ...extra } as never });

  describe('DOCX writer', () => {
    it('saves the rest and says so when the drawing\'s picture can\'t be made (a ChemDraw object too)', async () => {
      for (const chemdrawObjects of [false, true]) {
        const notes: string[] = [];
        const out = await writeDocx(drawing(), { ...deps, picture: boom, chemdrawObjects, cdx: () => new Uint8Array([1]), warn: (n) => notes.push(n) } as never);
        expect(notes).toContain(STANDIN);
        expect(plain((await readDocx(out)).doc)).toContain('Before');
      }
    });
    it('says so for a picture that is in no format Word holds, bad data, or an SVG with no way to draw it', async () => {
      for (const t of [picture('data:image/x-unknown;base64,AAAA'), picture('not a data url'), picture(SVG)]) {
        const notes: string[] = [];
        const out = await writeDocx(t, { picture: boom, warn: (n) => notes.push(n) } as never);
        expect(notes).toEqual([NOTE]);
        expect(plain((await readDocx(out)).doc)).toContain('after');
      }
    });
    it('says so for an embedded object whose picture can\'t be made, and a picture converter that throws at once', async () => {
      const embed = { prog: 'Package', part: 'ole', ext: 'bin', data: `data:application/octet-stream;base64,AAAA`, name: 'x.bin' };
      const notes: string[] = [];
      const saved = await writeDocx(picture(SVG, { embed }), { picture: boom, warn: (n) => notes.push(n) } as never);
      // (the object is kept, under a gray box: its own data still opens in its program)
      expect(notes).toEqual(["An embedded object's picture could not be drawn, so it was saved as a gray box; the object itself is kept."]);
      expect(Object.keys(unzipSync(saved)).some((k) => k.startsWith('word/embeddings/'))).toBe(true);
      const webp = 'data:image/webp;base64,AAAA';
      const notes2: string[] = [];
      const out = await writeDocx(picture(webp), { picture: boom, pictureToPng: (() => { throw new Error('sync'); }) as never, warn: (n) => notes2.push(n) } as never);
      expect(notes2).toEqual([NOTE]);
      expect(plain((await readDocx(out)).doc)).toContain('after');
    });
    it('writes a picture it can draw with no note', async () => {
      const notes: string[] = [];
      await writeDocx(picture(PNG_URL), { picture: boom, warn: (n) => notes.push(n) } as never);
      expect(notes).toEqual([]);
    });
  });

  describe('RTF and ODT writers', () => {
    it('leave out a drawing whose picture can\'t be made, with a note, and save the rest', async () => {
      const rtfNotes: string[] = [], odtNotes: string[] = [];
      const rtf = await writeRtf(drawing(), { picture: boom, warn: (n) => rtfNotes.push(n) });
      expect(plain(readRtf(rtf).doc)).toContain('after');
      expect(rtfNotes.length).toBeGreaterThan(0);
      const odt = await writeOdt(drawing(), { picture: boom, warn: (n) => odtNotes.push(n) });
      expect(plain(readOdt(odt).doc)).toContain('after');
      expect(odtNotes.length).toBeGreaterThan(0);
    });
    it('saves a WebP picture as it is in ODT when the converter throws at once', async () => {
      const notes: string[] = [];
      const out = await writeOdt(picture('data:image/webp;base64,AAAA'), { pictureToPng: (() => { throw new Error('sync'); }) as never, warn: (n) => notes.push(n) });
      expect(plain(readOdt(out).doc)).toContain('after');
    });
  });

  describe('PowerPoint writer', () => {
    const write = (doc: Doc, opts: Partial<PptxOptions>, background?: object) => {
      const notes: string[] = [];
      const o: PptxOptions = { async picture() { return null; }, svgToPng: boom, notes, ...opts };
      return writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '', ...(background ? { background } : {}) } as never] }, o).then((out) => ({ out, notes }));
    };
    it('says so when a slide\'s background picture can\'t be drawn', async () => {
      const { out, notes } = await write(new Doc(), {}, { kind: 'picture', src: SVG, px: { w: 40, h: 20 }, fit: 'stretch' });
      expect(notes).toEqual([NOTE]);
      expect(unzipSync(out)['ppt/slides/slide1.xml']).toBeTruthy();
    });
    it('says so when a shape\'s SVG picture fill can\'t be drawn', async () => {
      const doc = new Doc();
      doc.edit('fill', () => { doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 300, y2: 200, picFill: { src: SVG } } as never); });
      const { notes } = await write(doc, {});
      expect(notes).toEqual([NOTE]);
    });
    it('saves the deck and says so when the picture of a structure can\'t be made', async () => {
      const doc = new Doc();
      doc.edit('structure', () => { const a = doc.addAtom(300, 300), b = doc.addAtom(330, 300); doc.addBond(a.id, b.id); });
      const { out, notes } = await write(doc, { picture: boom });
      expect(notes).toEqual([STANDIN]);
      expect(unzipSync(out)['ppt/slides/slide1.xml']).toBeTruthy();
    });
    it('says so, and keeps the structure under a gray box, when the option gives no picture for a structure with parts', async () => {
      const doc = new Doc();
      doc.edit('structure', () => { const a = doc.addAtom(300, 300), b = doc.addAtom(330, 300); doc.addBond(a.id, b.id); });
      const { notes } = await write(doc, { async picture() { return null; } });
      expect(notes).toEqual([STANDIN]);
    });
  });
});

describe('writers: converters that throw at once (not only reject) never abort a save', () => {
  const PNG_URL = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
  const sync = (): never => { throw new Error('sync'); };
  const contents = { atoms: [{ id: 1, x: 0, y: 0, z: 6 }], bonds: [], captions: [], arrows: [], shapes: [] } as never;
  const docWith = (objects: Record<number, DocObject>): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return { ...d, runs: [{ ...N, text: 'Before ' }, objectRun(1, N), { ...N, text: ' after' }], paras: [paraFromStyle(d.styles.Normal, {})], objects };
  };
  const pic = async () => ({ png: PNG, w: 40, h: 20 });
  it('DOCX: a drawing\'s SMILES converter that throws at once leaves the picture and the save', async () => {
    for (const chemdrawObjects of [false, true]) {
      const out = await writeDocx(docWith({ 1: { kind: 'drawing', contents } }), { ...deps, picture: pic, smiles: sync, chemdrawObjects, cdx: () => new Uint8Array([1]) } as never);
      expect(plain((await readDocx(out)).doc)).toContain('after');
      expect(Object.values((await readDocx(out)).doc.objects).some((o) => o.kind === 'drawing')).toBe(true);
    }
  });
  it('DOCX: a picture-effects converter that throws at once saves the picture as it is', async () => {
    let called = 0;
    const out = await writeDocx(docWith({ 1: { kind: 'picture', src: PNG_URL, w: 40, h: 20, px: { w: 1, h: 1 }, fx: { sharpen: 0.5 } } as never }), { ...deps, bakePicture: () => { called++; return sync(); } } as never);
    expect(called).toBeGreaterThan(0);
    expect(plain((await readDocx(out)).doc)).toContain('after');
  });
  it('DOCX: an SVG picture with its sharpening worked in is saved though a plain copy of it can\'t be drawn', async () => {
    const src = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>');
    const warned: string[] = [];
    const out = await writeDocx(docWith({ 1: { kind: 'picture', src, w: 40, h: 20, px: { w: 40, h: 20 }, fx: { sharpen: 0.5 } } as never }), { ...deps, svgToPng: sync, bakePicture: async () => PNG, warn: (w: string) => warned.push(w) } as never);
    expect(Object.values((await readDocx(out)).doc.objects).filter((o) => o.kind === 'picture')).toHaveLength(1);
    expect(warned).toEqual(['A picture was saved with its sharpening or background removal worked in, without its original.']);
  });
  describe('PowerPoint', () => {
    const write = (doc: Doc, opts: Partial<PptxOptions>) => {
      const notes: string[] = [];
      return writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' } as never] }, { async picture() { return null; }, svgToPng: sync, notes, ...opts }).then((out) => ({ out, notes }));
    };
    it('a SMILES converter that throws at once leaves the structure\'s picture in and saves the deck', async () => {
      const doc = new Doc();
      doc.edit('structure', () => { const a = doc.addAtom(300, 300), b = doc.addAtom(330, 300); doc.addBond(a.id, b.id); });
      let called = 0;
      const { out } = await write(doc, { async picture() { return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>', png: PNG, box: { x1: 0, y1: 0, x2: 40, y2: 20 } }; }, smiles: () => { called++; return sync(); } });
      expect(called).toBeGreaterThan(0);
      expect(unzipSync(out)['ppt/slides/slide1.xml']).toBeTruthy();
    });
    it('a picture-effects converter that throws at once keeps the picture and saves the deck', async () => {
      const doc = new Doc();
      doc.edit('Picture', () => doc.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 300, y2: 200, src: PNG_URL, px: { w: 1, h: 1 }, fx: { sharpen: 0.5 } } as never));
      let called = 0;
      const { out } = await write(doc, { bakePicture: () => { called++; return sync(); } });
      expect(called).toBeGreaterThan(0);
      expect(unzipSync(out)['ppt/slides/slide1.xml']).toBeTruthy();
    });
  });
  it('Excel: a structure\'s picture converter that throws leaves the picture out, says so, and saves the workbook', async () => {
    const mol = ['ethanol', '  Chemweave', '', '  3  2  0  0  0  0  0  0  0  0999 V2000', '    0.0000    0.0000    0.0000 C   0  0', '    1.2990    0.7500    0.0000 C   0  0', '    2.5980    0.0000    0.0000 O   0  0', '  1  2  1  0', '  2  3  1  0', 'M  END'].join('\n');
    const wb = new Workbook();
    wb.edit('Structure', () => { wb.sheet.setStructure(1, 0, molblockContents(mol, ACS_1996)!); });
    const notes: string[] = [];
    const out = await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: sync } as never, { notes });
    expect(notes).toEqual(['A picture that could not be drawn was left out.']);
    expect(unzipSync(out)['xl/worksheets/sheet1.xml']).toBeTruthy();
  });
});

describe('DOCX writer: a converter that gives no picture for a drawing with something in it says so', () => {
  const NOTE = 'A picture that could not be drawn was saved as a gray box; its chemistry is kept.';
  const make = (contents: object): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return { ...d, runs: [{ ...N, text: 'Before ' }, objectRun(1, N), { ...N, text: ' after' }], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'drawing', contents } as never } };
  };
  const full = { atoms: [{ id: 1, x: 0, y: 0, z: 6 }], bonds: [], captions: [], arrows: [], shapes: [] };
  const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
  it('notes a drawing with an atom whose picture comes back as nothing', async () => {
    const notes: string[] = [];
    const out = await writeDocx(make(full), { picture: async () => null, warn: (n: string) => notes.push(n) } as never);
    expect(notes).toEqual([NOTE]);
    expect(plain((await readDocx(out)).doc)).toContain('after');
  });
  it('says nothing for a figure with nothing drawn in it yet', async () => {
    const notes: string[] = [];
    await writeDocx(make(empty), { picture: async () => null, warn: (n: string) => notes.push(n) } as never);
    expect(notes).toEqual([]);
  });
});

describe('the note for a picture left out is one text for every writer', () => {
  it('is exported from one module and used by the Word and PowerPoint writers', () => {
    const src = (f: string) => fs.readFileSync(`src/io/${f}`, 'utf8');
    expect(src('picture-note.ts')).toContain('export const PICTURE_LOST_NOTE');
    for (const f of ['docx-write.ts', 'pptx-write.ts', 'xlsx.ts']) {
      expect(src(f)).toContain("from './picture-note'");
      expect(src(f)).not.toContain('export const PICTURE_LOST_NOTE');
    }
  });
});

describe('DOCX writer: a table\'s notes are at the notes\' scale (NOTE_SCALE), read from the one constant', () => {
  it('writes the notes of a table through NOTE_SCALE, not a number of its own', () => {
    const src = fs.readFileSync('src/io/docx-write.ts', 'utf8');
    expect(src).toContain("cellPara(tab.notes, undefined, 'left', NOTE_SCALE)");
  });
});

describe('File ▸ Save: the note about a picture that could not be drawn is said once, however many pictures (already so: pinned)', () => {
  const SVG = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>')}`;
  const twoPictures = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const pic = { kind: 'picture', src: SVG, w: 40, h: 20 } as const;
    return { ...d, runs: [objectRun(1, N), { ...N, text: ' and ' }, objectRun(2, N), { ...N, text: ' and ' }, objectRun(3, N)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: pic, 2: pic, 3: pic } };
  };
  // (an OpenDocument file holds the SVG picture as it is, so it has nothing to say)
  it.each(['a.docx', 'a.rtf'])('writes one note for three pictures saved as %s', async (name) => {
    const { writeDocumentFile } = await import('../src/io/doc-files');
    const notes: string[] = [];
    const boom = async (): Promise<never> => { throw new Error('cannot draw'); };
    await writeDocumentFile(twoPictures(), name, { ...deps, svgToPng: boom } as never, notes);
    expect(notes.length).toBe(1);
  });
});

describe('test gaps: tracked equations, citations and the watermark come back from a .docx (already so: pinned)', () => {
  const INS = revText({ kind: 'ins', author: 'Reviewer', date: '2026-01-06T11:00:00Z' });
  const DEL = revText({ kind: 'del', author: 'Reviewer', date: '2026-01-06T11:00:00Z' });
  const ref = { ...blankRef('article'), id: 'r-a', authors: ['Researcher, Example'], title: 'First Example', journal: 'J. Example Lab', year: '2020', volume: '1', pages: '1–2' };
  const base = (): { d: DocText; N: ReturnType<typeof runStyleOf> } => { const d = newDocument(); return { d: { ...d, references: [ref] }, N: runStyleOf(d.styles.Normal) }; };
  const roundTrip = async (t: DocText) => (await readDocx(await writeDocx(t, deps))).doc;
  const revOf = (d: DocText, kind: string, objs?: DocText['runs']) => (objs ?? d.runs).find((r) => r.obj !== undefined && d.objects[r.obj]?.kind === kind);

  it('keeps a tracked insertion of a display equation (a paragraph of its own)', async () => {
    const { d, N } = base();
    const t: DocText = { ...d, runs: [{ ...N, text: 'Before\n' }, { ...N, obj: 1, text: '￼', rev: INS }, { ...N, text: '\nAfter' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'math', tex: 'x^2' } } };
    const back = await roundTrip(t);
    const eq = revOf(back, 'math');
    expect(eq?.rev).toBe(INS);
    expect(back.objects[eq!.obj!]).toMatchObject({ kind: 'math', tex: 'x^2' });
  });
  it('keeps a deleted citation, and a tracked citation inside a footnote', async () => {
    const { d, N } = base();
    const t: DocText = { ...d, runs: [{ ...N, text: 'Cite ' }, { ...N, obj: 1, text: '￼', rev: DEL }, { ...N, text: ' and ' }, { ...N, obj: 2, text: '￼' }], paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'cite', refs: ['r-a'] }, 2: { kind: 'note', runs: [{ ...N, text: 'See ' }, { ...N, obj: 3, text: '￼', rev: INS }] } as never, 3: { kind: 'cite', refs: ['r-a'] } } };
    const back = await roundTrip(t);
    expect(revOf(back, 'cite')?.rev).toBe(DEL);
    const note = Object.values(back.objects).find((o) => o.kind === 'note');
    if (note?.kind !== 'note') throw new Error('no note');
    expect(revOf(back, 'cite', note.runs)?.rev).toBe(INS);
  });
  it('keeps the watermark: its words, font, color, layout and fading', async () => {
    const { d } = base();
    const watermark = { text: 'DRAFT', font: 'Calibri', color: '#c0c0c0', layout: 'horizontal' as const, faded: false };
    expect((await roundTrip({ ...docOf('Body'), watermark, styles: d.styles })).watermark).toEqual(watermark);
  });
});

describe('test gaps: RTF keeps the look of a text box\'s anchor', () => {
  it('reads the anchor of a text box in the look it was written in', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, text: 'Before ' }, { ...N, bold: true, italic: true, obj: 1, text: '￼' }, { ...N, text: ' after' }], paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'textbox', runs: [{ ...N, text: 'Box text' }], w: 100, float: { x: 0, y: 0, wrap: 'square' } } as never } };
    const back = readRtf(await writeRtf(t)).doc;
    const anchor = back.runs.find((r) => r.obj !== undefined && back.objects[r.obj]?.kind === 'textbox');
    expect(anchor).toBeTruthy();
    expect(rt.plainText(back.runs)).toContain('after');
    expect(rt.plainText((back.objects[anchor!.obj!] as Extract<DocObject, { kind: 'textbox' }>).runs)).toBe('Box text');
    expect(anchor).toMatchObject({ bold: true, italic: true });
  });
});

// ---------------------------------------------------------------------------------------------------
// Fixes from the three reviews of this batch.

describe('RTF reader: a file that ends inside a table makes no spare row, and keeps what is in the open cell', () => {
  const rtf = (b: string) => readRtf(rtfBytes(`{\\rtf1${b}}`)).doc;
  it('makes no last row from an empty paragraph or spaces after the last \\row', () => {
    expect(cellText(rtf('\\trowd\\cellx1000\\intbl A\\cell\\row\\pard\\intbl\\par'))).toEqual([['A']]);
    expect(cellText(rtf('\\trowd\\cellx1000\\intbl A\\cell\\row\\intbl  '))).toEqual([['A']]);
  });
  it('makes no extra cell from spaces after the last \\cell, and keeps the row', () => {
    expect(cellText(rtf('\\trowd\\cellx1000\\cellx2000\\intbl A\\cell\\intbl  '))).toEqual([['A', '']]);
  });
  it('puts the table before the text that follows a last cell with no \\row', () => {
    const d = rtf('\\trowd\\cellx1000\\intbl A\\cell\\pard Text\\par');
    expect(cellText(d)).toEqual([['A']]);
    const ids = d.runs.filter((r) => r.obj !== undefined).map((r) => r.obj);
    expect(d.objects[ids[0]!].kind).toBe('table');
    expect(plain(d).indexOf('Text')).toBeGreaterThan(plain(d).indexOf('￼'));
  });
  it('keeps the cell a header ends in, with no \\cell or \\row, at the group\'s end and at the end of the file', () => {
    const inHeader = (d: DocText) => {
      const id = d.hf?.bodies?.header?.runs.find((r) => r.obj !== undefined)?.obj;
      const o = id === undefined ? undefined : d.objects[id];
      return o?.kind === 'table' ? (o.table as TableData).rows.map((r) => r.map((c) => rt.plainText(c.runs))) : null;
    };
    expect(inHeader(rtf('{\\header\\trowd\\cellx1000\\intbl HeaderCell}Body'))).toEqual([['HeaderCell']]);
    expect(inHeader(readRtf(rtfBytes('{\\rtf1{\\header\\trowd\\cellx1000\\intbl HeaderCell')).doc)).toEqual([['HeaderCell']]);
  });
  it('reads a stray \\intbl with no \\trowd as a plain paragraph, not a table with invented widths', () => {
    const d = rtf('Body\\par\\intbl x');
    expect(Object.values(d.objects).filter((o) => o.kind === 'table')).toEqual([]);
    expect(plain(d)).toContain('x');
  });
  it('keeps a footnote the file ends inside, in a cell', () => {
    const d = rtf('\\trowd\\cellx1000\\intbl{\\footnote\\intbl x');
    const t = tableIn(d);
    const runs = t.rows[0][0].runs;
    const note = runs.find((r) => r.obj !== undefined);
    expect(note).toBeTruthy();
  });
});

describe('RTF reader: \\line before \\page counts as the paragraph\'s text', () => {
  const noteText = (src: string) => {
    const n = Object.values(readRtf(rtfBytes(src)).doc.objects).find((o): o is Extract<DocObject, { kind: 'note' }> => o.kind === 'note')!;
    return rt.plainText(n.runs);
  };
  it('splits a note at \\page after a line break', () => {
    expect(noteText('{\\rtf1\\ansi Body{\\footnote\\pard\\plain First\\line\\page Second}}')).toBe('First\n\nSecond');
  });
  it('splits a table cell at \\page after a line break', () => {
    expect(cellText(readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\intbl First\\line\\page Second\\cell\\row}')).doc)[0][0]).toBe('First\n\nSecond');
  });
  it('still adds nothing for \\page after an empty paragraph', () => {
    expect(noteText('{\\rtf1\\ansi Body{\\footnote\\pard\\plain First\\par\\page Second}}')).toBe('First\nSecond');
  });
});

describe('RTF reader: a character of a multi-byte code page across line breaks, braces and single-byte bytes', () => {
  // Shift_JIS: 93 FA 96 7B is 日本, and B1 is the single-byte katakana ｱ U+FF71 (JIS X 0201; WHATWG Encoding Standard, Shift_JIS decoder:
  // lead bytes 81 to 9F and E0 to FC, A1 to DF single-byte). GBK, EUC-KR and Big5: lead bytes 81 to FE (their decoders in the same standard).
  // UTF-8: C3 A9 is é (U+00E9).
  const read = (body: string, head = '\\ansi\\ansicpg932') => plain(readRtf(rtfBytes(`{\\rtf1${head} ${body}}`)).doc);
  it('skips a line break between a lead byte and its trail byte, raw or escaped', () => {
    expect(read('\x93\r\n\xfa')).toBe('日');
    expect(read('\\\'93\r\n\xfa')).toBe('日');
    expect(read('\x93\n\\\'fa')).toBe('日');
  });
  it('reads raw UTF-8 split across lines', () => {
    expect(read('caf\xc3\r\n\xa9', '\\ansi\\ansicpg65001')).toBe('café');
  });
  it('takes an escaped backslash, brace as the trail byte (5C, 7B, 7D) of a double-byte character', () => {
    // 96 7B is 本 (as above); 81 5C is ― (U+2015, the Shift_JIS index entry for 0x815C)
    expect(read('\\\'96\\{')).toBe('本');
    expect(read('\\\'81\\\\')).toBe('―');
  });
  it('does not take Shift_JIS katakana (A1 to DF) for a lead byte', () => {
    expect(read('\\\'b1\\\'93\\\'fa')).toBe('ｱ日');
    expect(read('\\\'b1\\\'96\\\'7b')).toBe('ｱ本');
    expect(read('\xb1\x93\xfa')).toBe('ｱ日');
  });
  it('takes 81 to FE as lead bytes in GBK (936): B0 A1 is 啊 U+554A', () => {
    expect(read('\\\'b0\\\'a1x', '\\ansi\\ansicpg936')).toBe('啊x');
    expect(read('\xb0\r\n\xa1x', '\\ansi\\ansicpg936')).toBe('啊x');
  });
});

describe('RTF reader: a field inside another field\'s instruction shows nothing of its own', () => {
  const read = (b: string) => plain(readRtf(rtfBytes(`{\\rtf1\\ansi ${b}}`)).doc);
  it('leaves out the result of a nested field in the instruction, and keeps the outer result', () => {
    expect(read('{\\field{\\*\\fldinst IF {\\field{\\*\\fldinst MERGEFIELD x}{\\fldrslt HIDDEN}} = 1 }{\\fldrslt shown}}')).toBe('shown');
  });
  it('does the same two levels deep, and still shows a field in the result of another', () => {
    expect(read('{\\field{\\*\\fldinst IF {\\field{\\*\\fldinst IF {\\field{\\*\\fldinst X}{\\fldrslt DEEP}} }{\\fldrslt MID}} }{\\fldrslt shown}}')).toBe('shown');
    expect(read('{\\field{\\*\\fldinst A}{\\fldrslt one {\\field{\\*\\fldinst B}{\\fldrslt two}}}}')).toBe('one two');
  });
});
