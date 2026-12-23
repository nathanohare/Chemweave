// @vitest-environment jsdom
//
// RTF (and OpenDocument) files: rows set out in groups after a break, section words in a cell, sections one after another, and legal numbers
// under bullets. Every file here is built in the test itself; its words are of RTF 1.9.1 (Table Definitions, Section
// Formatting Properties, List Table).

import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, zipFiles } from '../src/io/odt';
import { newDocument, type DocText } from '../src/document/document';
import type { ParaStyle } from '../src/model';
import { listInfo } from '../src/text/paragraphs';
import * as rt from '../src/richtext';

const doc = (body: string): DocText => readRtf(strToU8(`{\\rtf1\\ansi ${body}}`)).doc;
const lines = (d: DocText) => rt.plainText(d.runs).split('\n');
const cells = (d: DocText) => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? o.table.rows.map((r) => r.map((c) => rt.plainText(c.runs))) : []));

describe('RTF table cells', () => {
  it('a row set out some groups down from a break in its first cell is one row', () => {
    for (const open of ['{\\pard{', '{\\pard{{', '{{\\pard{'])
      for (const brk of ['\\sect', '\\page']) {
        const d = doc(`Before\\par\\pard\\intbl${brk}${open}\\trowd\\cellx2000\\cellx4000${'}'.repeat(open.split('{').length - 1)}two\\cell three\\cell\\row\\pard After\\par`);
        expect(cells(d), open + brk).toEqual([['two', 'three']]);
        expect(lines(d).filter((l) => /[a-z]/i.test(l)), open + brk).toEqual(['Before', 'After']);
        expect(d.paras.filter((p) => p.section || p.pageBreak).length, open + brk).toBe(1);
      }
  });

  it('section words after \\pard in a cell set no paper', () => {
    const row = (words: string) => doc(`First\\par\\trowd\\cellx2000\\pard\\intbl a${words} b\\cell\\row\\pard After\\par`);
    expect(row('\\sect\\sectd\\pard\\intbl\\pgwsxn9000').page.w).toBe(612);
    expect(row('\\sect\\pard\\plain\\intbl\\sectd\\pgwsxn9000').page.w).toBe(612);
    // (after the table they are the text's)
    const d = doc('First\\par\\trowd\\cellx2000\\pard\\intbl a\\sect b\\cell\\row\\pard After\\par\\sect\\sectd\\pgwsxn8000 Next\\par');
    expect(d.paras.find((p) => p.section)?.section?.page?.w).toBe(400);
  });
});

describe('RTF sections', () => {
  const sections = (body: string) => doc(body).paras.flatMap((p) => (p.section ? [[p.section.format, !!p.section.titlePg]] : []));
  it('one with no \\sectd keeps the page number format and title page of the one before it', () => {
    expect(sections('One\\par\\sect\\sectd\\pgnlcrm\\titlepg\\sect Two\\par')).toEqual([['lowerRoman', true]]);
    expect(sections('One\\par\\sect\\sectd\\pgnlcrm\\titlepg Mid\\par\\sect Two\\par')).toEqual([['lowerRoman', true], ['lowerRoman', true]]);
    expect(sections('One\\par\\sect\\sectd\\pgnlcrm\\titlepg\\sect\\sectd Two\\par')).toEqual([[undefined, false]]);
  });

  it('one with no \\sectd starts, and numbers its pages, as the one before it', () => {
    const starts = (body: string) => doc(body).paras.flatMap((p) => (p.section ? [[p.section.kind, p.section.restart]] : []));
    expect(starts('One\\par\\sect\\sectd\\sbknone\\pgnrestart\\pgnstarts5 Mid\\par\\sect Two\\par')).toEqual([['continuous', 5], ['continuous', 5]]);
    expect(starts('One\\par\\sect\\sectd\\sbknone\\pgnrestart\\pgnstarts5 Mid\\par\\sect\\sectd Two\\par')).toEqual([['continuous', 5], ['nextPage', undefined]]);
  });
});

describe('RTF and OpenDocument lists', () => {
  const n = (level: number, scheme?: string): ParaStyle => ({ list: 'number', level, ...(scheme ? { scheme } : {}) }), b = (level: number): ParaStyle => ({ list: 'bullet', level });
  const mixes = (s: string) => [[b(0), n(1, s)], [b(0), b(1), n(2, s)], [n(0), n(1), n(2, s)], [n(0, s), b(1), n(2, s)]];
  const written = (paras: ParaStyle[]): DocText => ({ ...newDocument(), runs: [{ text: paras.map((_, i) => `p${i}`).join('\n') }], paras });
  const marks = (d: DocText) => listInfo(d.paras).map((x) => x.marker);

  it('legal and outline numbers under bullets, or under a level of another scheme, come back as they were', async () => {
    for (const s of ['legal', 'outline'])
      for (const paras of mixes(s)) {
        const rtf = readRtf(await writeRtf(written(paras))).doc;
        expect(marks(rtf)).toEqual(marks(written(paras)));
        expect(rtf.paras.map((p) => p.scheme)).toEqual(paras.map((p) => p.scheme));
      }
  });

  const list = (levels: [number, string][], at: number) => doc(`{\\*\\listtable{\\list ${levels.map(([nfc, t]) => `{\\listlevel\\levelnfc${nfc}\\levelnfcn${nfc}\\levelstartat1{\\leveltext${t};}{\\levelnumbers;}}`).join('')}\\listid1}}{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount0\\ls1}}\\pard\\ls1\\ilvl${at} x\\par`);
  it('a list with only three levels, two of them bullets, is 1.1.1 too', () => {
    expect(marks(list([[23, `\\'01\\'b7`], [23, `\\'01\\'b7`], [0, `\\'05\\'00.\\'01.\\'02`]], 2))[0]).toBe('1.1.1');
  });

  it('1.1.1 under two levels of bullets in an OpenDocument file is 1.1.1', () => {
    // (ODF 1.3 Part 3: a list style has a style for each of its levels; text:display-levels is how many levels' numbers one shows)
    const ns = 'urn:oasis:names:tc:opendocument:xmlns';
    const bullet = (l: number) => `<text:list-level-style-bullet text:level="${l}" text:bullet-char="•"/>`;
    const nested = '<text:list text:style-name="L1"><text:list-item><text:list><text:list-item><text:list><text:list-item><text:p>x</text:p></text:list-item></text:list></text:list-item></text:list></text:list-item></text:list>';
    const xml = `<office:document-content xmlns:office="${ns}:office:1.0" xmlns:style="${ns}:style:1.0" xmlns:text="${ns}:text:1.0"><office:automatic-styles><text:list-style style:name="L1">${bullet(1)}${bullet(2)}<text:list-level-style-number text:level="3" style:num-format="1" text:display-levels="3"/></text:list-style></office:automatic-styles><office:body><office:text>${nested}</office:text></office:body></office:document-content>`;
    const d = readOdt(zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(xml), true]])).doc;
    expect(marks(d)).toEqual(['1.1.1']);
  });

  it('a level of A. under bullets says nothing of Roman numbers above it', () => {
    const d = list([[23, `\\'01\\'b7`], [3, `\\'02\\'01.`], ...Array.from({ length: 7 }, (): [number, string] => [23, `\\'01\\'b7`])], 1);
    expect(marks(d)[0]).toBe('A.');
    expect(d.paras[0].scheme).not.toBe('roman');
  });
});
