// @vitest-environment jsdom
//
// RTF follow-ups of the Word batch (#815, after #989): headers and footers read and written
// (with their page numbers as fields), tables of contents, figures, indexes and tables of
// authorities written as Word's fields with the bookmarks their lines link to, and the
// bibliography as a live field. Field codes as Word's field reference gives them (TOC, INDEX,
// TOA, BIBLIOGRAPHY); RTF's words as RTF 1.9.1 gives them (\header, \headerf, \headerl,
// \titlepg, \facingp, \chpgn, \field, \bkmkstart).

import { describe, it, expect } from 'vitest';
import { captionRuns, newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { blankRef } from '../src/document/references';
import { readRtf, writeRtf } from '../src/io/rtf';
import type { ParaStyle, TextRun } from '../src/model';

const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const plain = (runs: TextRun[]) => runs.map((r) => r.text).join('');

/** A document with two headings and some body text, and the objects given after them. */
function doc(extra: { runs?: TextRun[]; paras?: ParaStyle[]; objects?: DocText['objects'] } = {}): DocText {
  const d = newDocument();
  const H1 = d.styles.Heading1, N = d.styles.Normal;
  const runs: TextRun[] = [
    ...(extra.runs ?? []),
    { ...runStyleOf(H1), text: `${extra.runs?.length ? '\n' : ''}Introduction\n` },
    { ...runStyleOf(N), text: 'Benzene is aromatic.\n' },
    { ...runStyleOf(H1), text: 'Results' },
  ];
  const paras = [...(extra.paras ?? []), paraFromStyle(H1, { style: 'Heading1' }), paraFromStyle(N, {}), paraFromStyle(H1, { style: 'Heading1' })];
  return { ...d, runs, paras, objects: extra.objects ?? {} };
}

describe('RTF headers and footers', () => {
  it('reads a header and a footer with a PAGE field as the plain header and footer, the page number in its place', () => {
    const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\sectd{\\header \\pard\\qc Example Lab Report\\par}'
      + '{\\footer \\pard\\qr Page S{\\field{\\*\\fldinst{ PAGE }}{\\fldrslt{3}}}\\par}\\pard Body text.\\par}';
    const { doc: d } = readRtf(bytes(src));
    expect(d.hf.header).toEqual(['', 'Example Lab Report', '']);
    expect(d.hf.footer).toEqual(['', '', 'Page']);
    expect(d.hf.numbers).toBe('footer-right');
    expect(d.hf.prefix).toBe('S');
    // (the header's text is not in the body)
    expect(plain(d.runs)).toBe('Body text.');
  });

  it('reads the old page number (\\chpgn), a first page of its own (\\titlepg) and even pages of their own (\\facingp)', () => {
    const src = '{\\rtf1\\ansi\\facingp{\\fonttbl{\\f0 Arial;}}\\sectd\\titlepg\\pgnstarts4\\pgnrestart'
      + '{\\footerr \\pard\\qr \\chpgn\\par}{\\footerl \\pard\\ql \\chpgn\\par}{\\headerf \\pard\\qc Title Page\\par}{\\footerf \\pard\\par}'
      + '\\pard Body.\\par}';
    const { doc: d } = readRtf(bytes(src));
    expect(d.hf.numbers).toBe('footer-right');
    expect(d.hf.start).toBe(4);
    expect(d.hf.firstPage).toBe(true);
    expect(d.hf.first?.header).toEqual(['', 'Title Page', '']);
    // (no number on the first page: its footer is empty)
    expect(d.hf.onFirst).toBe(false);
    expect(d.hf.oddEven).toBe(true);
    expect(d.hf.bodies).toBeUndefined();
  });

  it('writes the header and footer, the page number as a PAGE field, and reads them back the same', async () => {
    const d = doc();
    d.hf = { ...d.hf, header: ['Example Lab', '', 'Draft'], footer: ['', '', ''], numbers: 'footer-center', prefix: 'S', start: 2, onFirst: true };
    const out = text(await writeRtf(d));
    expect(out).toContain('{\\header ');
    expect(out).toContain('{\\footer ');
    expect(out).toMatch(/\{\\field\{\\\*\\fldinst\{ PAGE \}\}/);
    const back = readRtf(bytes(out)).doc;
    expect(back.hf.header).toEqual(['Example Lab', '', 'Draft']);
    expect(back.hf.footer).toEqual(['', '', '']);
    expect(back.hf.numbers).toBe('footer-center');
    expect(back.hf.prefix).toBe('S');
    expect(back.hf.start).toBe(2);
    expect(back.hf.onFirst).toBe(true);
    expect(back.page.header).toBeCloseTo(d.page.header, 1);
  });

  it('round-trips a different first page, even pages and a first page without its number', async () => {
    const d = doc();
    d.hf = {
      ...d.hf, header: ['', 'Chapter 2', ''], footer: ['', '', ''], numbers: 'footer-right', prefix: '', start: 1, onFirst: false,
      firstPage: true, first: { header: ['', 'Cover', ''], footer: ['', '', ''] },
      oddEven: true, even: { header: ['Example Lab', '', ''], footer: ['', '', ''] },
    };
    const out = text(await writeRtf(d));
    expect(out).toContain('\\facingp');
    expect(out).toContain('\\titlepg');
    expect(out).toContain('{\\headerf ');
    expect(out).toContain('{\\headerl ');
    const back = readRtf(bytes(out)).doc.hf;
    expect(back.header).toEqual(['', 'Chapter 2', '']);
    expect(back.numbers).toBe('footer-right');
    expect(back.firstPage).toBe(true);
    expect(back.first?.header).toEqual(['', 'Cover', '']);
    expect(back.onFirst).toBe(false);
    expect(back.oddEven).toBe(true);
    expect(back.even?.header).toEqual(['Example Lab', '', '']);
    expect(back.bodies).toBeUndefined();

    // only the first page's number left off: the first page as the others, without its number
    const e = doc();
    e.hf = { ...e.hf, header: ['', 'Chapter 2', ''], numbers: 'footer-center', onFirst: false };
    const back2 = readRtf(bytes(text(await writeRtf(e)))).doc.hf;
    expect(back2.header).toEqual(['', 'Chapter 2', '']);
    expect(back2.numbers).toBe('footer-center');
    expect(back2.onFirst).toBe(false);
    expect(back2.firstPage).toBeFalsy();
  });

  it('round-trips a header with formatted text and two lines as its paragraphs', async () => {
    const d = doc();
    d.hf = { ...d.hf, numbers: 'none', bodies: { header: { runs: [{ font: 'Arial', size: 10, bold: true, text: 'Example Lab' }, { font: 'Arial', size: 10, text: '\nInternal Report' }] } } };
    const back = readRtf(bytes(text(await writeRtf(d)))).doc.hf;
    const body = back.bodies?.header;
    expect(body).toBeDefined();
    expect(plain(body!.runs)).toBe('Example Lab\nInternal Report');
    expect(body!.runs.find((r) => r.text.includes('Example'))?.bold).toBe(true);
    expect(back.numbers).toBe('none');
  });
});

describe('RTF contents, figures, index and authorities as fields', () => {
  it('writes a table of contents as a TOC field with its lines, each a link to its heading\'s _Toc bookmark', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t = doc({ runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'toc', levels: 3 } } });
    const out = text(await writeRtf(t));
    expect(out).toContain('{\\field{\\*\\fldinst{ TOC \\\\o "1-3" \\\\h \\\\z \\\\u }}{\\fldrslt{');
    // its lines: the headings, linked to the bookmarks round the headings (paragraphs 1 and 3, as docx-write names them)
    expect(out).toContain('HYPERLINK \\\\l "_Toc100000001"');
    expect(out).toContain('HYPERLINK \\\\l "_Toc100000003"');
    expect(out).toMatch(/\{\\\*\\bkmkstart _Toc100000001\}.*Introduction.*\{\\\*\\bkmkend _Toc100000001\}/);
    const fld = out.slice(out.indexOf('TOC \\\\o'));
    expect(fld.indexOf('Introduction')).toBeLessThan(fld.indexOf('Results'));
  });

  it('writes a table of figures as a TOC field for its caption label', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal), c = runStyleOf(d.styles.Caption);
    const t: DocText = {
      ...d,
      runs: [objectRun(1, n), { ...n, text: '\n' }, ...captionRuns('Scheme', 'S', 2, c), { ...c, text: ' Nitration of benzene' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Caption, {})],
      objects: { 1: { kind: 'tof', name: 'Scheme' }, 2: { kind: 'seq', name: 'Scheme' } },
    };
    const out = text(await writeRtf(t));
    expect(out).toContain('{\\*\\fldinst{ TOC \\\\h \\\\z \\\\c "Scheme" }}');
    expect(out).toContain('Nitration of benzene');
    expect(out).toContain('HYPERLINK \\\\l "_Toc100000001"');
    expect(out).toContain('{\\*\\bkmkstart _Toc100000001}');
  });

  it('writes an index as an INDEX field and a table of authorities as a TOA field, with their entries', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      runs: [objectRun(1, n), { ...n, text: '\nBenzene is aromatic.\n' }, objectRun(2, n)],
      paras: [paraFromStyle(d.styles.Normal, {}), { ...paraFromStyle(d.styles.Normal, {}), xe: [{ main: 'benzene' }], ta: [{ short: 'Example Act', long: 'Example Act of 1900', cat: 2 }] }, paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'index' }, 2: { kind: 'toa', cat: 2 } },
    };
    const out = text(await writeRtf(t));
    expect(out).toContain('{\\*\\fldinst{ INDEX \\\\c "1" \\\\z "1033" }}');
    expect(out).toMatch(/INDEX[^]*\{\\fldrslt\{[^]*benzene/);
    expect(out).toContain('{\\*\\fldinst{ TOA \\\\h \\\\c "2" }}');
    expect(out).toMatch(/TOA[^]*\{\\fldrslt\{[^]*Example Act of 1900/);
  });

  it('gives a link to a heading by its place (#heading:N) the heading\'s bookmark', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t = doc({ runs: [{ ...n, link: '#heading:3', text: 'see Results' }], paras: [paraFromStyle(d.styles.Normal, {})] });
    const out = text(await writeRtf(t));
    expect(out).toContain('HYPERLINK \\\\l "_Toc100000003"');
    expect(out).toMatch(/\{\\\*\\bkmkstart _Toc100000003\}.*Results.*\{\\\*\\bkmkend _Toc100000003\}/);
    expect(out).not.toContain('heading:3');
  });
});

describe('RTF bibliography', () => {
  const ref = { ...blankRef('article', 'r1'), authors: ['Researcher, Alex'], title: 'An Example Study', journal: 'Example J.', year: '2001', volume: '1', issue: '1', pages: '1–2' };
  function cited(): DocText {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    return {
      ...d,
      runs: [{ ...n, text: 'As shown' }, objectRun(1, n), { ...n, text: '.\n' }, objectRun(2, n)],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'cite', refs: ['r1'] }, 2: { kind: 'bib' } },
      references: [ref],
    };
  }

  it('writes the bibliography as a BIBLIOGRAPHY field with its entries as the result', async () => {
    const out = text(await writeRtf(cited()));
    expect(out).toContain('{\\field{\\*\\fldinst{ BIBLIOGRAPHY }}{\\fldrslt{');
    expect(out).toMatch(/BIBLIOGRAPHY[^]*\{\\fldrslt\{[^]*An Example Study/);
  });

  it('keeps a reference manager\'s bibliography field (Zotero), its braces escaped', async () => {
    const t: DocText = { ...cited(), citeManager: 'zotero' };
    t.objects = { ...t.objects, 2: { kind: 'bib', live: { code: 'BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY' } } };
    const out = text(await writeRtf(t));
    expect(out).toContain('{\\*\\fldinst{ ADDIN ZOTERO_BIBL \\{"uncited":[],"omitted":[],"custom":[]\\} CSL_BIBLIOGRAPHY }}');
    expect(out).toMatch(/ZOTERO_BIBL[^]*\{\\fldrslt\{[^]*An Example Study/);
    // (the file still reads, the entries as its text)
    expect(plain(readRtf(bytes(out)).doc.runs)).toContain('An Example Study');
  });
});
