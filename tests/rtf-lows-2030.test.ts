// @vitest-environment jsdom
//
// RTF files: rows set out in groups after a break, section words in a cell, sections one after another, and legal numbers
// under bullets. Every file here is built in the test itself; its words are of RTF 1.9.1 (Table Definitions, Section
// Formatting Properties, List Table).

import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { readRtf, writeRtf } from '../src/io/rtf';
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
});

describe('RTF lists', () => {
  it('legal and outline numbers under bullets, or under a level of another scheme, come back as they were', async () => {
    const n = (level: number, scheme?: string): ParaStyle => ({ list: 'number', level, ...(scheme ? { scheme } : {}) }), b = (level: number): ParaStyle => ({ list: 'bullet', level });
    for (const s of ['legal', 'outline'])
      for (const paras of [[b(0), n(1, s)], [b(0), b(1), n(2, s)], [n(0), n(1), n(2, s)], [n(0, s), b(1), n(2, s)]]) {
        const d: DocText = { ...newDocument(), runs: [{ text: paras.map((_, i) => `p${i}`).join('\n') }], paras };
        const back = readRtf(await writeRtf(d)).doc;
        expect(listInfo(back.paras).map((x) => x.marker)).toEqual(listInfo(paras).map((x) => x.marker));
        expect(back.paras.map((p) => p.scheme)).toEqual(paras.map((p) => p.scheme));
      }
  });
});
