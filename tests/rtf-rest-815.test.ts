// @vitest-environment jsdom
//
// RTF follow-ups of the Word batch (#815, after #989): headers and footers read and written
// (with their page numbers as fields), tables of contents, figures, indexes and tables of
// authorities written as Word's fields with the bookmarks their lines link to, and the
// bibliography as a live field. Field codes as Word's field reference gives them (TOC, INDEX,
// TOA, BIBLIOGRAPHY); RTF's words as RTF 1.9.1 gives them (\header, \headerf, \headerl,
// \titlepg, \facingp, \chpgn, \field, \bkmkstart).

import { describe, it, expect } from 'vitest';
import { captionRuns, documentPlainText, newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { blankRef } from '../src/document/references';
import { writeDocx } from '../src/io/docx-write';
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

  it('reads a file with no header or footer as having no page numbers, and writes none back', async () => {
    const d = readRtf(bytes('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard Body text.\\par}')).doc;
    expect(d.hf.numbers).toBe('none');
    const out = text(await writeRtf(d));
    expect(out).not.toContain('PAGE');
    expect(out).not.toContain('{\\footer');
    // (and a document of this program's with no page numbers and no header text stays so)
    const e = doc();
    e.hf = { ...e.hf, header: ['', '', ''], footer: ['', '', ''], numbers: 'none' };
    expect(readRtf(bytes(text(await writeRtf(e)))).doc.hf.numbers).toBe('none');
  });

  it('takes the headers and Different First Page of the first section only, \\sectd setting \\titlepg back', () => {
    const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\sectd\\titlepg\\sectd\\headery500{\\header \\pard\\qc First Section\\par}\\pard One.\\par'
      + '\\sect\\sectd\\titlepg\\headery900\\footery900{\\header \\pard\\qc Second Section\\par}{\\footer \\pard\\qc Later Footer\\par}{\\headerf \\pard\\qc Later First\\par}\\pard Two.\\par}';
    const d = readRtf(bytes(src)).doc;
    expect(d.hf.header).toEqual(['', 'First Section', '']);
    expect(d.hf.footer).toEqual(['', '', '']);
    expect(d.hf.firstPage).toBeFalsy();
    expect(d.page.header).toBe(25);
    expect(d.page.footer).toBe(36);
    expect(plain(d.runs)).toBe('One.\nTwo.');
  });

  it('reads \\titlepg without a first page\'s own header as a blank first-page header, as Word shows it', () => {
    const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\sectd\\titlepg{\\header \\pard\\qc Example Lab\\par}\\pard Body.\\par}';
    const hf = readRtf(bytes(src)).doc.hf;
    expect(hf.header).toEqual(['', 'Example Lab', '']);
    expect(hf.firstPage).toBe(true);
    expect(hf.first?.header).toEqual(['', '', '']);
  });

  it('keeps a tracked deletion in a plain header as a tracked change, not as header text (#1119)', () => {
    const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}{\\*\\revtbl {Unknown;}{Researcher;}}\\sectd{\\header \\pard\\qc Example Lab {\\deleted\\revauthdel1 Draft }Report\\par}\\pard Body.\\par}';
    const hf = readRtf(bytes(src)).doc.hf;
    // (not the three plain places, which would keep "Draft" whatever Accept All does)
    expect(hf.header.join('')).not.toContain('Draft');
    const body = hf.bodies?.header;
    expect(body).toBeDefined();
    const del = body!.runs.find((r) => r.text.includes('Draft'));
    expect(del?.rev).toBeDefined();
    expect(plain(body!.runs)).toBe('Example Lab Draft Report');
  });

  it('reads an empty first-page header written with \\titlepg as a blank first page, the others\' header not on it (#1119)', async () => {
    const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\sectd\\titlepg{\\header \\pard\\qc Example Lab\\par}{\\headerf \\pard\\par}\\pard Body.\\par}';
    const hf = readRtf(bytes(src)).doc.hf;
    expect(hf.header).toEqual(['', 'Example Lab', '']);
    expect(hf.firstPage).toBe(true);
    expect(hf.first?.header).toEqual(['', '', '']);
    // and this program's own: a blank first-page header and footer round-trip
    const d = doc();
    d.hf = { ...d.hf, header: ['', 'Chapter 2', ''], footer: ['', '', ''], numbers: 'none', firstPage: true, first: { header: ['', '', ''], footer: ['', '', ''] } };
    const back = readRtf(bytes(text(await writeRtf(d)))).doc.hf;
    expect(back.header).toEqual(['', 'Chapter 2', '']);
    expect(back.firstPage).toBe(true);
    expect(back.first?.header).toEqual(['', '', '']);
  });

  it('keeps a header in another size than Normal\'s (24 pt Arial) as its paragraphs, and one in Normal\'s look as plain text', () => {
    const big = readRtf(bytes('{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}{\\stylesheet{\\s0\\fs22 Normal;}}\\sectd{\\header \\pard\\qc \\fs48 Example Lab\\par}\\pard Body.\\par}')).doc.hf;
    expect(big.header).toEqual(['', '', '']);
    expect(plain(big.bodies?.header?.runs ?? [])).toBe('Example Lab');
    expect(big.bodies?.header?.runs[0].size).toBe(24);
    const normal = readRtf(bytes('{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}{\\stylesheet{\\s0\\fs22 Normal;}}\\sectd{\\header \\pard\\qc \\fs22 Example Lab\\par}\\pard Body.\\par}')).doc.hf;
    expect(normal.header).toEqual(['', 'Example Lab', '']);
    expect(normal.bodies).toBeUndefined();
    // (a blank paragraph above the text moves it down the page: kept as its paragraphs, as docx-read keeps Word's)
    const lowered = readRtf(bytes('{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\sectd{\\header \\pard\\par\\pard\\qc Example Lab\\par}\\pard Body.\\par}')).doc.hf;
    expect(lowered.bodies?.header).toBeDefined();
  });

  it('reads and writes the page number format (\\pgnlcrm, PAGE \\* ROMAN) as the document\'s', async () => {
    const sect = readRtf(bytes('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\sectd\\pgnlcrm{\\footer \\pard\\qc {\\field{\\*\\fldinst{ PAGE }}{\\fldrslt{i}}}\\par}\\pard Body.\\par}')).doc;
    expect(sect.numFormat).toBe('lowerRoman');
    expect(sect.hf.numbers).toBe('footer-center');
    const sw = readRtf(bytes('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\sectd{\\footer \\pard\\qc {\\field{\\*\\fldinst{ PAGE \\\\* ROMAN }}{\\fldrslt{I}}}\\par}\\pard Body.\\par}')).doc;
    expect(sw.numFormat).toBe('upperRoman');
    const alpha = readRtf(bytes('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\sectd{\\footer \\pard\\qc {\\field{\\*\\fldinst{ PAGE \\\\* alphabetic }}{\\fldrslt{a}}}\\par}\\pard Body.\\par}')).doc;
    expect(alpha.numFormat).toBe('lowerLetter');
    const d = doc();
    d.numFormat = 'upperLetter';
    const out = text(await writeRtf(d));
    expect(out).toContain('\\pgnucltr');
    expect(out).toContain('{\\*\\fldinst{ PAGE \\\\* ALPHABETIC }}');
    expect(readRtf(bytes(out)).doc.numFormat).toBe('upperLetter');
  });

  it('reads a negative or huge header distance or margin within the page, and a first page number of 0 back as 0', async () => {
    const d = readRtf(bytes('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\paperw100000\\margl-1440\\margr99999999\\sectd\\headery-720\\footery99999999\\pard Body.\\par}')).doc;
    expect(d.page.left).toBe(72);
    expect(d.page.header).toBe(36);
    // (off the paper: the usual distance)
    expect(d.page.footer).toBe(36);
    // (on paper wide enough for it: where margins leave no room, the usual ones are taken)
    expect(d.page.right).toBe(1584);
    const z = doc();
    z.hf = { ...z.hf, start: 0 };
    const out = text(await writeRtf(z));
    expect(out).toContain('\\pgnstarts0');
    expect(readRtf(bytes(out)).doc.hf.start).toBe(0);
  });

  it('reads a table in a header as its table, as it is written', async () => {
    const d = doc();
    d.objects = { 9: { kind: 'table', table: { cols: [100, 100], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'Example Lab' }] }, { runs: [{ text: 'Draft' }] }]] } } };
    d.hf = { ...d.hf, numbers: 'none', bodies: { header: { runs: [{ obj: 9, text: '\uFFFC' }] } } };
    const { doc: back, warnings } = readRtf(bytes(text(await writeRtf(d))));
    expect(warnings.join(' ')).not.toMatch(/table/i);
    const runs = back.hf.bodies?.header?.runs ?? [];
    const tb = runs.map((r) => (r.obj !== undefined ? back.objects[r.obj] : undefined)).find((o) => o?.kind === 'table');
    expect(tb?.kind).toBe('table');
    if (tb?.kind === 'table') expect(tb.table.rows[0].map((c) => plain(c.runs))).toEqual(['Example Lab', 'Draft']);
    // (not in the body)
    expect(plain(back.runs)).not.toContain('Example Lab');
  });
});

describe('RTF contents, figures, index and authorities as fields', () => {
  it('writes a table of contents as a TOC field with its lines, each a link to its heading\'s _Toc bookmark', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t = doc({ runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'toc', levels: 3 } } });
    const out = text(await writeRtf(t));
    expect(out).toContain('{\\field\\flddirty{\\*\\fldinst{ TOC \\\\o "1-3" \\\\h \\\\z \\\\u }}{\\fldrslt{');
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

  it('writes a contents in a table cell as the cell\'s lines, read back in the cell, its last line ended with its own properties', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t = doc({ runs: [objectRun(2, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'toc', levels: 3 }, 2: { kind: 'table', table: { cols: [300], head: 0, lines: 'grid', rows: [[{ runs: [objectRun(1, n)] }]] } } } });
    const out = text(await writeRtf(t));
    expect(out).toMatch(/\\fldrslt\{\\pard\\plain\\intbl\\ql/);
    // (after the field, the last line's properties again, in the cell)
    expect(out).toMatch(/\}\}\}\\pard\\plain\\intbl\\ql\\tqr\\tldot\\tx\d+ \\cell/);
    const back = readRtf(bytes(out)).doc;
    const tb = Object.values(back.objects).find((o) => o.kind === 'table');
    expect(tb?.kind).toBe('table');
    if (tb?.kind === 'table') expect(plain(tb.table.rows[0][0].runs)).toMatch(/Introduction[^]*Results/);
    // (the body has the headings once each, not the contents' lines)
    expect(plain(back.runs).split('Introduction').length).toBe(2);
  });

  it('marks a contents, an index and a table of authorities to be worked out again (\\flddirty), having no page numbers here', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      runs: [objectRun(1, n), { ...n, text: '\nBenzene is aromatic.\n' }, objectRun(2, n)],
      paras: [paraFromStyle(d.styles.Normal, {}), { ...paraFromStyle(d.styles.Normal, {}), xe: [{ main: 'benzene' }], ta: [{ short: 'Example Act', long: 'Example Act of 1900', cat: 2 }] }, paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'index' }, 2: { kind: 'toa', cat: 2 } },
    };
    const out = text(await writeRtf(t));
    expect(out).toContain('{\\field\\flddirty{\\*\\fldinst{ INDEX');
    expect(out).toContain('{\\field\\flddirty{\\*\\fldinst{ TOA');
  });

  it('writes index entries and marked citations as XE and TA fields in their paragraphs, read back as marks, not text (#1119)', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      runs: [objectRun(1, n), { ...n, text: '\nBenzene is aromatic.\n' }, objectRun(2, n)],
      paras: [paraFromStyle(d.styles.Normal, {}), { ...paraFromStyle(d.styles.Normal, {}), xe: [{ main: 'benzene', sub: 'aromaticity' }], ta: [{ short: 'Example Act', long: 'Example Act of 1900', cat: 2 }] }, paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'index' }, 2: { kind: 'toa', cat: 2 } },
    };
    const out = text(await writeRtf(t));
    // (Word's field codes, as docx-write writes them: Update Field on the INDEX and TOA finds them)
    expect(out).toContain('{\\field{\\*\\fldinst{ XE "benzene:aromaticity" }}{\\fldrslt{}}}');
    expect(out).toContain('{\\field{\\*\\fldinst{ TA \\\\l "Example Act of 1900" \\\\s "Example Act" \\\\c 2 }}{\\fldrslt{}}}');
    expect(out).toMatch(/\{\\fldrslt\{\}\}\}\{[^{}]*Benzene is aromatic\./);
    const back = readRtf(bytes(out)).doc;
    // the marks on their paragraph, and none of their codes in the text
    const at = back.paras.findIndex((p) => p.xe);
    expect(back.paras[at].xe).toEqual([{ main: 'benzene', sub: 'aromaticity' }]);
    expect(back.paras[at].ta).toEqual([{ short: 'Example Act', long: 'Example Act of 1900', cat: 2 }]);
    // (the INDEX and TOA fields' results list them; the marked paragraph is its own text only)
    expect(plain(back.runs)).not.toMatch(/XE |TA /);
    expect(plain(back.runs).split('\n')[at]).toBe('Benzene is aromatic.');
  });

  it('writes the index entries and marked citations of a line after a line break (Shift+Enter) too (#1119 review)', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      runs: [objectRun(1, n), { ...n, text: '\nBenzene is aromatic.\nToluene is too.\n' }, objectRun(2, n)],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {}),
        { ...paraFromStyle(d.styles.Normal, {}), soft: true, xe: [{ main: 'toluene' }], ta: [{ short: 'Example Act', long: 'Example Act of 1900', cat: 2 }] }, paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'index' }, 2: { kind: 'toa', cat: 2 } },
    };
    const out = text(await writeRtf(t));
    // (after the line break, in the line they belong to, as docx-write writes them in its own paragraph)
    expect(out).toMatch(/\\line \{\\field\{\\\*\\fldinst\{ XE "toluene" \}\}\{\\fldrslt\{\}\}\}\{\\field\{\\\*\\fldinst\{ TA [^]*?Toluene is too\./);
    const back = readRtf(bytes(out)).doc;
    expect(back.paras.flatMap((p) => p.xe ?? [])).toEqual([{ main: 'toluene' }]);
    expect(back.paras.flatMap((p) => p.ta ?? [])).toEqual([{ short: 'Example Act', long: 'Example Act of 1900', cat: 2 }]);
  });

  it('keeps a SEQ field that repeats the last number or is not in arabic numbers as the text it showed (#1119 review)', () => {
    // (Word's field reference, SEQ: \\c inserts the last number again; \\* ALPHABETIC shows letters)
    const f = (instr: string, shown: string) => `{\\field{\\*\\fldinst{ ${instr} }}{\\fldrslt{${shown}}}}`;
    const src = `{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard Table ${f('SEQ Table \\\\* ALPHABETIC', 'C')}\\par\\pard again ${f('SEQ Figure \\\\c', '5')}\\par\\pard Figure ${f('SEQ Figure \\\\* ARABIC', '1')}\\par}`;
    const back = readRtf(bytes(src)).doc;
    // (only the arabic one is a caption number of this program's own; the others are kept as Word had
    // them, showing that text and still counting in their sequences: #1147 review)
    expect(Object.values(back.objects).filter((o) => o.kind === 'seq')).toEqual([
      { kind: 'seq', name: 'Table', switches: '\\* ALPHABETIC', text: 'C' }, { kind: 'seq', name: 'Figure', switches: '\\c', text: '5' }, { kind: 'seq', name: 'Figure' },
    ]);
    expect(documentPlainText(back).split('\n').slice(0, 3)).toEqual(['Table C', 'again 5', 'Figure 1']);
  });

  it('writes caption numbers as SEQ fields and the Caption style in the stylesheet, read back as caption numbers (#1119)', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal), c = runStyleOf(d.styles.Caption);
    const t: DocText = {
      ...d,
      runs: [objectRun(1, n), { ...n, text: '\n' }, ...captionRuns('Figure', '', 2, c), { ...c, text: ' Benzene\n' }, ...captionRuns('Figure', '', 3, c), { ...c, text: ' Toluene' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Caption, { style: 'Caption' }), paraFromStyle(d.styles.Caption, { style: 'Caption' })],
      objects: { 1: { kind: 'tof' }, 2: { kind: 'seq', name: 'Figure' }, 3: { kind: 'seq', name: 'Figure' } },
    };
    const out = text(await writeRtf(t));
    // (a table of figures without a label lists the Caption style: TOC \t "Caption,1"; Word's name for it is "caption")
    expect(out).toContain('TOC \\\\h \\\\z \\\\t "Caption,1"');
    expect(out).toMatch(/\{\\stylesheet[^]*\{\\s16 caption;\}[^]*\}/);
    expect(out).toMatch(/\\pard\\plain\\s16\\q[lcrj][^]*Benzene/);
    expect(out).toMatch(/\{\\field\{\\\*\\fldinst\{ SEQ Figure \\\\\* ARABIC \\\\\* CHARFORMAT \}\}\{\\fldrslt\{\{[^{}]*\s1\}\}\}\}/);
    expect(out).toMatch(/\{\\field\{\\\*\\fldinst\{ SEQ Figure \\\\\* ARABIC \\\\\* CHARFORMAT \}\}\{\\fldrslt\{\{[^{}]*\s2\}\}\}\}/);
    const back = readRtf(bytes(out)).doc;
    // read back: the captions in the Caption style, their numbers this program's own again, the text the same
    const caps = back.paras.filter((p) => p.style === 'Caption');
    expect(caps).toHaveLength(2);
    const seqs = Object.values(back.objects).filter((o) => o.kind === 'seq');
    expect(seqs).toEqual([{ kind: 'seq', name: 'Figure' }, { kind: 'seq', name: 'Figure' }]);
    const { fieldTexts } = await import('../src/document/document');
    const lines = (x: DocText) => { const shown = fieldTexts(x); return x.runs.map((r) => (r.obj !== undefined && x.objects[r.obj]?.kind === 'seq' ? shown.get(r.obj) : r.text)).join('').split('\n').slice(-2); };
    // (the caption paragraphs themselves, after the figure list's own lines: as they were)
    expect(lines(back)).toEqual(lines(t));
    expect(lines(back)[1]).toMatch(/^Figure 2\. +Toluene$/);
  });

  it('writes each bookmark name once: an old _Toc mark no link goes to, or one now another heading\'s, is left out', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    // the first heading (paragraph 1) still has the mark it had when it was paragraph 3; the contents now gives paragraph 3 that name
    const t = doc({ runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'toc', levels: 3 } } });
    t.paras[1] = { ...t.paras[1], marks: ['_Toc100000003', '_Toc999', 'Results_Section'] };
    const out = text(await writeRtf(t));
    expect(out.split('{\\*\\bkmkstart _Toc100000003}').length).toBe(2);
    expect(out).toMatch(/\{\\\*\\bkmkstart _Toc100000003\}\{\\f0\\fs26\\b Results\}/);
    expect(out).not.toContain('_Toc999');
    // (a bookmark of the person's own stays)
    expect(out).toContain('{\\*\\bkmkstart Results_Section}');
  });

  it('strips quotes and backslashes from a figure list\'s caption name in its \\c switch (RTF and .docx)', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'tof', name: 'Sch"eme\\' } } };
    const out = text(await writeRtf(t));
    expect(out).toContain('TOC \\\\h \\\\z \\\\c "Scheme" }');
    const { unzipSync, strFromU8 } = await import('fflate');
    const x = strFromU8(unzipSync(await writeDocx(t, {}))['word/document.xml']);
    expect(x).toMatch(/TOC \\h \\z \\c (?:"|&quot;)Scheme(?:"|&quot;) /);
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

  it('writes every bibliography as its entries, with no field: Chemweave\'s own (Word would redo it from its own empty source list) and a reference manager\'s (it would redo it from citation fields RTF doesn\'t keep)', async () => {
    const out = text(await writeRtf(cited()));
    expect(out).not.toContain('BIBLIOGRAPHY');
    expect(out).toContain('An Example Study');
    const t: DocText = { ...cited(), citeManager: 'zotero' };
    t.objects = { ...t.objects, 2: { kind: 'bib', live: { code: 'BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY' } } };
    const z = text(await writeRtf(t));
    expect(z).not.toContain('ZOTERO_BIBL');
    expect(z).not.toContain('\\fldinst{ ADDIN');
    expect(z).toContain('An Example Study');
    expect(plain(readRtf(bytes(z)).doc.runs)).toContain('An Example Study');
  });
});

describe('ODT: what it leaves out, said', () => {
  it('says when a table of contents, figures, index or authorities, or a header or footer, is left out', async () => {
    const { writeOdt, ODT_TABLES_NOTE, ODT_HF_NOTE } = await import('../src/io/odt');
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    // (a table of figures: a table of contents is saved since #1378, tests/word-rtf-odt-1378.test.ts)
    // (the document's own header is saved, on the master page, batch #991; a later section's own is not)
    const t = doc({ runs: [objectRun(1, n), { ...n, text: '\nPart two' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { section: { kind: 'nextPage', hf: { ...d.hf, header: ['', 'Part two', ''] } } })], objects: { 1: { kind: 'tof', name: 'Figure' } } });
    t.hf = { ...t.hf, header: ['', 'Example Lab', ''] };
    const warned: string[] = [];
    await writeOdt(t, { warn: (w) => warned.push(w) });
    expect(warned).toContain(ODT_TABLES_NOTE);
    expect(warned).toContain(ODT_HF_NOTE);
    const own: string[] = [];
    await writeOdt({ ...t, paras: [t.paras[0], { ...t.paras[1], section: undefined }] }, { warn: (w) => own.push(w) });
    expect(own).not.toContain(ODT_HF_NOTE);
    // (a document with neither: not said)
    const plainDoc = doc();
    plainDoc.hf = { ...plainDoc.hf, header: ['', '', ''], footer: ['', '', ''] };
    const none: string[] = [];
    await writeOdt(plainDoc, { warn: (w) => none.push(w) });
    expect(none).toEqual([]);
  });
});

describe('a formatted footer on a first page only without its number, saved as RTF (#1147 outside review)', () => {
  it('leaves the page number field out of the first page footer (\\footerf), and keeps it in the others\' (\\footer)', async () => {
    // (RTF 1.9.1, Headers and Footers: \titlepg gives the first page \headerf and \footerf; Fields: a PAGE field gives the page number)
    const d = newDocument();
    d.objects = { 7: { kind: 'field', code: 'page' } };
    d.hf = { ...d.hf, header: ['', '', ''], footer: ['Page', '', ''], numbers: 'footer-center', onFirst: false, firstPage: false, first: undefined,
      bodies: { footer: { runs: [{ text: 'Page ' }, { obj: 7, text: '￼' }], paras: [{}] } } } as typeof d.hf;
    const out = text(await writeRtf(d));
    const group = (word: string) => { const at = out.indexOf(`{\\${word} `); return at < 0 ? '' : out.slice(at, out.indexOf('\\par}', at)); };
    expect(group('footer')).toContain('PAGE');
    expect(group('footerf')).toContain('Page');
    expect(group('footerf')).not.toContain('PAGE');
  });
});

describe('RTF Different First Page with the same header text and no page numbers (#1147 outside review)', () => {
  it('keeps the first page as one of its own, so editing the others\' header leaves page 1 alone', () => {
    // (RTF 1.9.1, Headers and Footers: \titlepg gives the first page \headerf; with no page number there is no number to leave off)
    const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\sectd\\titlepg{\\header \\pard\\qc Example Lab\\par}{\\headerf \\pard\\qc Example Lab\\par}\\pard Body.\\par}';
    const hf = readRtf(bytes(src)).doc.hf;
    expect(hf.numbers).toBe('none');
    expect(hf.firstPage).toBe(true);
  });
});
