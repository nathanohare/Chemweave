// @vitest-environment jsdom
//
// Outside review of #1147 (documents): a Word first page that only leaves off its number gets the
// other pages' header and footer (plain or not, whatever first page header was kept), but only for
// the section's own first page; Different First Page with the same text and no page numbers is
// kept; and a SEQ field kept as Word had it (\c, \r, \* ROMAN, \# "000") still counts in its
// sequence, in RTF and Word files, while one in an RTF header keeps its text.
// ECMA-376 Part 1, §17.10.5 headerReference and §17.10.6 titlePg; Word's field reference, SEQ
// (\c repeats the number before, \r n starts again at n, \* and \# format the number, \h hides it).

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { newDocument, documentPlainText, fieldTexts, type DocText } from '../src/document/document';
import { sectionsOf, changeSection } from '../src/document/sections';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const PG = '<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>';
const zones = (a: string, b = '', c = ''): [string, string, string] => [a, b, c];
const bytes = (s: string) => new TextEncoder().encode(s);

/** A Word file of `body`, its last section `sect`, with header parts named by id (rH1… → header1.xml…). */
function wordFile(body: string, sect: string, headers: Record<string, string> = {}): Uint8Array {
  const part = (t: string) => `<?xml version="1.0"?><w:hdr ${W}>${t ? `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>` : '<w:p/>'}</w:hdr>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr>${sect}</w:sectPr></w:body></w:document>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Object.keys(headers).map((id) => `<Relationship Id="${id}" Type="${R}header" Target="${id.replace('rH', 'header')}.xml"/>`).join('')}</Relationships>`),
    ...Object.fromEntries(Object.entries(headers).map(([id, t]) => [`word/${id.replace('rH', 'header')}.xml`, strToU8(part(t))])),
  });
}

/** The text of each header part a Word file's sections name as their first page's. */
function firstHeaders(f: Record<string, Uint8Array>): string[] {
  const doc = strFromU8(f['word/document.xml']), rels = strFromU8(f['word/_rels/document.xml.rels']);
  return [...doc.matchAll(/<w:headerReference w:type="first" r:id="([^"]+)"/g)].map((m) => {
    const rel = [...rels.matchAll(/<Relationship [^>]*>/g)].map((r) => r[0]).find((r) => r.includes(`Id="${m[1]}"`));
    const target = /Target="([^"]+)"/.exec(rel ?? '')?.[1];
    return strFromU8(f[`word/${target}`]).replace(/<[^>]+>/g, '');
  });
}

describe('a Word first page only without its number (#1147 review)', () => {
  it('shows the other pages\' header there though a blank first page header was kept from before', async () => {
    const d = newDocument();
    // (Different First Page turned on and off again: its blank header is kept, not used)
    d.hf = { ...d.hf, header: zones('', 'Chapter 2'), footer: zones(''), numbers: 'footer-center', onFirst: false, firstPage: false, first: { header: zones(''), footer: zones('') } };
    const f = unzipSync(await writeDocx(d, deps));
    expect(firstHeaders(f).join('|')).toContain('Chapter 2');
  });

  it('shows the other pages\' header there when it has more than plain text', async () => {
    const d = newDocument();
    d.hf = { ...d.hf, header: zones(''), footer: zones(''), numbers: 'footer-center', onFirst: false, firstPage: false, bodies: { header: { runs: [{ text: 'Example Lab report' }] } } };
    const f = unzipSync(await writeDocx(d, deps));
    expect(firstHeaders(f).join('|')).toContain('Example Lab report');
  });

  it('does not put a section\'s header on the first page of a linked section after it with Different First Page', async () => {
    const body = `<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rH1"/>${PG}</w:sectPr></w:pPr><w:r><w:t>one</w:t></w:r></w:p><w:p><w:r><w:t>two</w:t></w:r></w:p>`;
    const { doc } = await readDocx(wordFile(body, PG, { rH1: 'Running head' }));
    // (section 1 numbers no first page of its own; section 2, linked, has Different First Page: a blank first page, as linkedHf gives it)
    const t = changeSection(doc, 1, { titlePg: true });
    expect(sectionsOf(t)[1].hf.first?.header).toEqual(zones(''));
    const f = unzipSync(await writeDocx(t, deps));
    expect(firstHeaders(f).some((x) => x.includes('Running head'))).toBe(false);
  });

  it('keeps Word\'s Different First Page with the same header text on both, where the pages have no number', async () => {
    const sect = `<w:headerReference w:type="default" r:id="rH1"/><w:headerReference w:type="first" r:id="rH2"/>${PG}<w:titlePg/>`;
    const { doc } = await readDocx(wordFile('<w:p><w:r><w:t>one</w:t></w:r></w:p>', sect, { rH1: 'Example Lab', rH2: 'Example Lab' }));
    expect(doc.hf.firstPage).toBe(true);
    expect(doc.hf.first?.header).toEqual(zones('Example Lab'));
  });
});

describe('SEQ fields kept as Word had them still count (#1147 review)', () => {
  const rtfField = (instr: string, shown: string) => `{\\field{\\*\\fldinst{ ${instr} }}{\\fldrslt{${shown}}}}`;
  const rtf = (body: string) => `{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}${body}}`;
  /** What each caption number shows, in the order of the text. */
  const seqs = (t: DocText) => { const shown = fieldTexts(t); return Object.entries(t.objects).filter(([, o]) => o.kind === 'seq').map(([id]) => shown.get(Number(id))); };

  it('counts on from one that starts again in an RTF file (\\r 7: the next is 8)', () => {
    const back = readRtf(bytes(rtf(`\\pard Compound ${rtfField('SEQ Compound \\\\r 7', '7')}\\par\\pard Compound ${rtfField('SEQ Compound \\\\* ARABIC', '8')}\\par`))).doc;
    expect(seqs(back)).toEqual(['7', '8']);
  });

  it('counts one in roman numbers in an RTF file and a Word file, and saves it back as it was', async () => {
    const back = readRtf(bytes(rtf(`\\pard Figure ${rtfField('SEQ Figure \\\\* ROMAN', 'I')}\\par\\pard Figure ${rtfField('SEQ Figure \\\\* ARABIC', '2')}\\par`))).doc;
    expect(seqs(back)).toEqual(['I', '2']);
    const seq = (instr: string, shown: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${shown}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const { doc } = await readDocx(wordFile(`<w:p><w:r><w:t xml:space="preserve">Figure </w:t></w:r>${seq('SEQ Figure \\* ROMAN', 'I')}</w:p><w:p><w:r><w:t xml:space="preserve">Figure </w:t></w:r>${seq('SEQ Figure \\* ARABIC', '2')}</w:p>`, PG));
    expect(documentPlainText(doc)).toBe('Figure I\nFigure 2');
    const xml = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    expect(xml).toContain('SEQ Figure \\* ROMAN');
    expect(strFromU8(new Uint8Array(await writeRtf(doc)))).toContain('SEQ Figure \\\\* ROMAN');
  });

  it('counts on from one that starts again at a heading in roman numbers or letters (\\s with \\* ROMAN, \\* ALPHABETIC) (#1147 outside review)', () => {
    // (Word's field reference, SEQ: \\s n resets the number at each heading of level n; the next caption counts on from it)
    const back = readRtf(bytes(rtf(`\\pard Figure ${rtfField('SEQ Figure \\\\* ARABIC', '1')}\\par\\pard Figure ${rtfField('SEQ Figure \\\\* ARABIC', '2')}\\par\\pard Figure ${rtfField('SEQ Figure \\\\s 1 \\\\* ROMAN', 'I')}\\par\\pard Figure ${rtfField('SEQ Figure \\\\* ARABIC', '2')}\\par`
      + `\\pard Table ${rtfField('SEQ Table \\\\s 1 \\\\* ALPHABETIC', 'B')}\\par\\pard Table ${rtfField('SEQ Table \\\\* ARABIC', '3')}\\par`))).doc;
    expect(seqs(back)).toEqual(['1', '2', 'I', '2', 'B', '3']);
  });

  // (#1147 outside review, round 3; Word's field reference, SEQ: \\r n resets the number to n, \\s n at each heading of level n)
  it('reads \\r and \\s written without a space before the number (\\r7, \\s1)', () => {
    const back = readRtf(bytes(rtf(`\\pard Compound ${rtfField('SEQ Compound \\\\r7', '7')}\\par\\pard Compound ${rtfField('SEQ Compound \\\\* ARABIC', '8')}\\par`
      + `\\pard Figure ${rtfField('SEQ Figure \\\\* ARABIC', '1')}\\par\\pard Figure ${rtfField('SEQ Figure \\\\* ARABIC', '2')}\\par\\pard Figure ${rtfField('SEQ Figure \\\\s1 \\\\* ROMAN', 'I')}\\par\\pard Figure ${rtfField('SEQ Figure \\\\* ARABIC', '2')}\\par`))).doc;
    expect(seqs(back)).toEqual(['7', '8', '1', '2', 'I', '2']);
  });

  it('reads \\r written without a space before the number in a Word file (\\r7)', async () => {
    const seq = (instr: string, shown: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${shown}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const { doc } = await readDocx(wordFile(`<w:p>${seq('SEQ Compound \\r7', '7')}</w:p><w:p>${seq('SEQ Compound \\* ARABIC', '8')}</w:p>`, PG));
    expect(seqs(doc)).toEqual(['7', '8']);
  });

  it('shows the number of one that starts again with no result in the file, not a blank', () => {
    const back = readRtf(bytes(rtf(`\\pard Compound ${rtfField('SEQ Compound \\\\r 7', '')}\\par\\pard Compound ${rtfField('SEQ Compound \\\\* ARABIC', '8')}\\par`))).doc;
    expect(seqs(back)).toEqual(['7', '8']);
  });

  it('counts on from one that starts again at a heading in ordinal numbers (\\s with \\* Ordinal: 1st)', () => {
    const back = readRtf(bytes(rtf(`\\pard Figure ${rtfField('SEQ Figure \\\\* ARABIC', '1')}\\par\\pard Figure ${rtfField('SEQ Figure \\\\* ARABIC', '2')}\\par\\pard Figure ${rtfField('SEQ Figure \\\\s 1 \\\\* Ordinal', '1st')}\\par\\pard Figure ${rtfField('SEQ Figure \\\\* ARABIC', '2')}\\par`))).doc;
    expect(seqs(back)).toEqual(['1', '2', '1st', '2']);
  });

  it('keeps the zeros of a numeric picture in an RTF file (\\# "000")', () => {
    const back = readRtf(bytes(rtf(`\\pard Compound ${rtfField('SEQ Compound \\\\# "000"', '001')}\\par`))).doc;
    expect(documentPlainText(back)).toContain('Compound 001');
  });

  it('keeps the text of a SEQ field in an RTF header', () => {
    const back = readRtf(bytes(rtf(`{\\header \\pard Chapter ${rtfField('SEQ Chapter \\\\* ARABIC', '3')}\\par}\\pard Body\\par`))).doc;
    const head = back.hf.bodies?.header ? back.hf.bodies.header.runs.map((r) => r.text).join('') : back.hf.header.join('');
    expect(head).toContain('Chapter 3');
  });
});
