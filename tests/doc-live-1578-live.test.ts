// @vitest-environment jsdom
//
// Found by using the app: headings in a row at the foot of a page, columns evened up, the size of a
// Word file's plain header, lists on the clipboard, and author marks in the spelling check.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { newDocument, paraFromStyle, runStyleOf, type DocText, type HeaderFooter } from '../src/document/document';
import { DocLayouter, type DocLayout } from '../src/document/doc-layout';
import { drawHeaderFooter, headerFooterText } from '../src/document/doc-paint';
import { docMeasure } from '../src/document/doc-file';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt } from '../src/io/odt';
import { pastedTable } from '../src/io/table-clip';
import { readPasteEvent } from '../src/io/clipboard';
import { htmlToRich } from '../src/text/html';
import { Speller } from '../src/text/spelling';
import type { ParaStyle, TextRun } from '../src/model';

// (every letter as wide as any other, so where lines break doesn't hang on a font)
const measure = (t: string, size: number) => t.length * size * 0.5;
const layout = (t: DocText): DocLayout => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) }).layout(t);
const words = (n: number, w = 'word') => Array.from({ length: n }, () => w).join(' ');

type P = [string, Partial<ParaStyle>?];
const many = (n: number, text = 'line', extra: Partial<ParaStyle> = {}): P[] => Array.from({ length: n }, () => [text, extra]);

/** A document 240 points wide between its margins, 300 high, with no space between paragraphs. */
function docOf(ps: P[], page: Partial<DocText['page']> = {}): DocText {
  const d = newDocument();
  const look = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = ps.flatMap(([text], i) => [...(i ? [{ ...look, text: '\n' }] : []), ...(text ? [{ ...look, text }] : [])]);
  const paras = ps.map(([, extra]) => ({ ...paraFromStyle(d.styles.Normal, {}), spaceBefore: 0, spaceAfter: 0, line: 1, ...extra }));
  return { ...d, runs, paras, page: { ...d.page, w: 340, h: 400, left: 50, right: 50, top: 50, bottom: 50, ...page } };
}
/** The page each of a paragraph's lines is on. */
const pagesOf = (lay: DocLayout, para: number): number[] => lay.text.lines.flatMap((l, i) => (l.para === para ? [lay.pages.findIndex((p) => i >= p.first && i < p.end)] : []));
/** The column (from 0) each of a paragraph's lines is in. */
const colsOf = (lay: DocLayout, para: number): number[] => lay.text.lines.flatMap((l) => (l.para === para ? [l.x > 170 ? 1 : 0] : []));
/** How many one-line paragraphs fill a page. */
const LINES = layout(docOf(many(100))).pages[0].end;
const NEXT = { keepNext: true };

describe('headings in a row at the foot of a page', () => {
  it('all go to the next page with the text after them', () => {
    // room for the first heading and the second, not for the text's first two lines
    const lay = layout(docOf([...many(LINES - 3), ['One', NEXT], ['Two', NEXT], [words(40)]]));
    expect(pagesOf(lay, LINES - 3)).toEqual([1]);
    expect(pagesOf(lay, LINES - 2)).toEqual([1]);
    expect(pagesOf(lay, LINES - 1)[0]).toBe(1);
  });

  it('go together when there are three of them, and stay where all fit', () => {
    const three = (above: number) => layout(docOf([...many(above), ['One', NEXT], ['Two', NEXT], ['Three', NEXT], ['Text']]));
    const moved = three(LINES - 3), stays = three(LINES - 4);
    expect([0, 1, 2, 3].map((k) => pagesOf(moved, LINES - 3 + k)[0])).toEqual([1, 1, 1, 1]);
    expect([0, 1, 2, 3].map((k) => pagesOf(stays, LINES - 4 + k)[0])).toEqual([0, 0, 0, 0]);
  });

  it('stop at one that starts a page of its own', () => {
    const lay = layout(docOf([...many(LINES - 2), ['One', NEXT], ['Two', NEXT], ['Text', { pageBreak: true }]]));
    expect([0, 1, 2].map((k) => pagesOf(lay, LINES - 2 + k)[0])).toEqual([0, 0, 1]);
  });

  it('taller than a page together, break over pages as other text does', () => {
    const lay = layout(docOf([...many(3), ...many(LINES * 3, 'kept', NEXT), ['end']]));
    expect(lay.pages.length).toBe(4);
    // (no page left nearly empty)
    for (const p of lay.pages.slice(0, 3)) expect(p.end - p.first).toBeGreaterThanOrEqual(LINES - 1);
    // and ones at the very end of the document
    expect(layout(docOf([...many(LINES - 1), ...many(3, 'kept', NEXT)])).pages.length).toBe(2);
  });
});

describe('columns evened up above a Continuous break', () => {
  const evened = (ps: P[]) => {
    const d = docOf([...ps, ['after']], { cols: 2, colGap: 20 });
    const section = { kind: 'continuous' as const, page: { ...d.page, cols: 1 } };
    d.paras[ps.length] = { ...d.paras[ps.length], section } as ParaStyle;
    return layout(d);
  };
  // (a column of 110 points takes 20 letters of 11 points: four words to the line)
  const four = words(16);

  it('do not leave the first line of a paragraph alone at the foot of the first column', () => {
    const lay = evened([...many(3), [four], ['end']]);
    expect(colsOf(lay, 3).length).toBe(4);
    expect(new Set(colsOf(lay, 4))).toEqual(new Set([1]));
    const split = colsOf(lay, 3).filter((c) => c === 0).length;
    expect([0, 2, 4]).toContain(split);
  });

  it('never leave one line of a paragraph alone, at any length', () => {
    const bad: string[] = [];
    for (let n = 0; n < 9; n++) for (let m = 0; m < 9; m++) {
      const cols = colsOf(evened([...many(n), [four], ...many(m), ['end']]), n);
      expect(cols.length).toBe(4);
      const a = cols.filter((c) => c === 0).length;
      if (a === 1 || a === 3) bad.push(`${n} above, ${m} below: ${cols.join('')}`);
    }
    expect(bad).toEqual([]);
  });

  it('keep a heading with the text after it, and a paragraph with Keep Lines Together whole', () => {
    for (let n = 0; n < 9; n++) {
      const a = evened([...many(n), ['Head', NEXT], ['text'], ...many(4)]);
      expect([n, colsOf(a, n)[0]]).toEqual([n, colsOf(a, n + 1)[0]]);
      const b = evened([...many(n), [four, { keepLines: true }], ...many(4)]);
      expect([n, new Set(colsOf(b, n)).size]).toEqual([n, 1]);
    }
  });

  it('may split anywhere with Widow/Orphan Control off', () => {
    const splits = new Set<number>();
    for (let n = 0; n < 9; n++) splits.add(colsOf(evened([...many(n), [four, { noWidow: true }], ...many(3)]), n).filter((c) => c === 0).length);
    expect([...splits].some((k) => k === 1 || k === 3)).toBe(true);
  });
});

// ---------------------------------------------------------------- headers

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };

/** A Word file whose Normal is 11 points, with a header and a footer. */
function wordFile(header: string, footer = ''): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="${R}styles" Target="styles.xml"/><Relationship Id="rIdH" Type="${R}header" Target="header1.xml"/><Relationship Id="rIdF" Type="${R}footer" Target="footer1.xml"/></Relationships>`),
    'word/styles.xml': strToU8(`<?xml version="1.0"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`),
    'word/header1.xml': strToU8(`<?xml version="1.0"?><w:hdr ${W}>${header}</w:hdr>`),
    'word/footer1.xml': strToU8(`<?xml version="1.0"?><w:ftr ${W}>${footer || '<w:p/>'}</w:ftr>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>x</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
  });
}
const line = (t: string, half?: number) => `<w:p><w:r>${half ? `<w:rPr><w:sz w:val="${half}"/></w:rPr>` : ''}<w:t>${t}</w:t></w:r></w:p>`;
const sizes = (t: DocText) => headerFooterText(t, '1').map((p) => p.size);
/** The sizes (in half points) a saved .docx gives a header or footer. */
const saved = async (t: DocText, part: string) => [...new Set([...strFromU8(unzipSync(await writeDocx(t, deps))[`word/${part}1.xml`]).matchAll(/<w:sz w:val="(\d+)"/g)].map((m) => m[1]))];

describe("a Word file's plain header", () => {
  it("is as large as the file has it, on the page and saved again", async () => {
    const { doc } = await readDocx(wordFile(line('Esterification'), line('Example Lab')));
    expect(doc.hf.header[0]).toBe('Esterification');
    expect(sizes(doc)).toEqual([11, 11]);
    expect(await saved(doc, 'header')).toEqual(['22']);
    const again = (await readDocx(await writeDocx(doc, deps))).doc;
    expect(again.hf).toEqual(doc.hf);
    expect(sizes(again)).toEqual([11, 11]);
  });

  it('stays at 10 points where the file has 10, and in documents saved before', async () => {
    const { doc } = await readDocx(wordFile(line('Esterification', 20)));
    expect(sizes(doc)).toEqual([10]);
    expect(await saved(doc, 'header')).toEqual(['20']);
    const old = { ...newDocument(), hf: { ...newDocument().hf, header: ['Old', '', ''] } } as DocText;
    old.styles = { ...old.styles, Normal: { ...old.styles.Normal, size: 12 } };
    expect(sizes(old)[0]).toBe(10);
    expect((await readDocx(await writeDocx(old, deps))).doc.hf.header[0]).toBe('Old');
    expect(await saved(old, 'header')).toEqual(['20']);
  });

  it('and a footer of another size each keep their own', async () => {
    const { doc } = await readDocx(wordFile(line('Esterification'), line('Example Lab', 20)));
    expect(await saved(doc, 'header')).toEqual(['22']);
    expect(await saved(doc, 'footer')).toEqual(['20']);
  });

  it('of two sizes on one line keeps both', async () => {
    const two = '<w:p><w:r><w:t>Large </w:t></w:r><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>small</w:t></w:r></w:p>';
    const { doc } = await readDocx(wordFile(two));
    expect(doc.hf.bodies?.header?.runs.filter((r) => r.text.trim()).map((r) => r.size)).toEqual([11, 10]);
  });

  it('is plain though a space in it has another size', async () => {
    const { doc } = await readDocx(wordFile('<w:p><w:r><w:t>Example</w:t></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve"> </w:t></w:r><w:r><w:t>Lab</w:t></w:r></w:p>'));
    expect(doc.hf.bodies?.header).toBeUndefined();
    expect(doc.hf.header[0]).toBe('Example Lab');
    expect(sizes(doc)).toEqual([11]);
  });

  it('keeps its size in RTF and OpenDocument files too', async () => {
    const { doc } = await readDocx(wordFile(line('Esterification')));
    for (const back of [readRtf(await writeRtf(doc)).doc, readOdt(await writeOdt(doc)).doc]) {
      expect(back.hf.header[0]).toBe('Esterification');
      expect(sizes(back)).toEqual([11]);
    }
    // (and one at 10 points stays so)
    const small = (await readDocx(wordFile(line('Esterification', 20)))).doc;
    for (const back of [readRtf(await writeRtf(small)).doc, readOdt(await writeOdt(small)).doc]) expect(sizes(back)).toEqual([10]);
  });

  it('puts a middle part after a long left part, not over it', () => {
    const t = docOf([['x']]);
    const hf = { ...t.hf, header: [words(12), 'Middle', 'Right'], numbers: 'none' } as HeaderFooter;
    const doc = { ...t, hf };
    const drawn: { text: string; x: number; y: number }[] = [];
    const ctx = { fillText: (text: string, x: number, y: number) => drawn.push({ text, x, y }) } as unknown as CanvasRenderingContext2D;
    drawHeaderFooter(ctx, doc, { ...layout(doc).pages[0], hf });
    const parts = headerFooterText(doc, '1', hf);
    expect(drawn.map((d) => d.text).join('').replace(/\s/g, '')).toBe(parts.map((p) => p.text).join('').replace(/\s/g, ''));
    // (a part goes on to the line below where there is no room for it: each is after the one before on its line, or on a lower one)
    const wide = (text: string) => docMeasure(text, parts[0].size, parts[0].font, '');
    drawn.forEach((d, i) => {
      const was = drawn[i - 1];
      if (!was) return;
      if (Math.abs(d.y - was.y) < 0.01) expect(d.x).toBeGreaterThanOrEqual(was.x + wide(was.text) - 0.01);
      else expect(d.y).toBeGreaterThan(was.y);
    });
  });
});

describe('a list on the clipboard', () => {
  it.each([
    ['bullets', '<ul><li>ethanol</li><li>acetic acid</li></ul>', '•\tethanol\n•\tacetic acid'],
    ['numbers', '<ol><li>ethanol</li><li>acetic acid</li></ol>', '1.\tethanol\n2.\tacetic acid'],
    ['one item', '<ul>\n<li class="a">ethanol</li></ul>', '•\tethanol'],
    ["Word's list paragraphs", '<p class=MsoListParagraph style=\'text-indent:-.25in;mso-list:l0 level1 lfo1\'>·  ethanol</p>', '·\tethanol\n·\twater'],
  ])('is not taken for a table: %s', (_name, html, text) => {
    expect(pastedTable(html, text)).toBeNull();
  });

  it.each([
    ['[1]', '[1]\tDoe\n[2]\tRoe'], ['1', '1\tDoe\n2\tRoe'], ['Step 1:', 'Step 1:\tDoe\nStep 2:\tRoe'], ['(一)', '(一)\tDoe\n(二)\tRoe'], ['1. and then a line with a tab', '1.\tDoe\n2.\tRoe\nYield\t85%'],
  ])('is not taken for a table with numbers such as %s', (_name, text) => {
    const lines = text.split('\n').slice(0, 2).map((l) => l.split('\t'));
    const word = lines.map(([n, x]) => `<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>${n}<span>&nbsp;&nbsp; </span></span><![endif]>${x}<o:p></o:p></p>`).join('\n');
    expect(pastedTable(`${word}<p>Yield 85%</p>`, text)).toBeNull();
    expect(pastedTable(`<ol>${lines.map(([, x]) => `<li><p>${x}</p></li>`).join('')}</ol>`, text)).toBeNull();
  });

  it('leaves tables as they are', () => {
    const cells = [['a', 'b'], ['c', 'd']];
    const got = (html: string | null, text: string | null) => pastedTable(html, text)?.map((r) => r.map((c) => c.runs.map((x) => x.text).join('')));
    expect(got(null, 'a\tb\nc\td')).toEqual(cells);
    expect(got('<p>a\tb</p><p>c\td</p>', 'a\tb\nc\td')).toEqual(cells);
    // (a paragraph Word marks as in no list, and a table whose cell holds a list)
    expect(got('<p style="mso-list:none">a</p>', 'a\tb\nc\td')).toEqual(cells);
    expect(pastedTable('<table><tr><td><ul><li>a</li></ul></td><td>b</td></tr></table>', 'a\tb')?.[0].length).toBe(2);
  });

  it('leaves tab-separated text beside a page\'s menu a table', () => {
    expect(pastedTable('<ul><li>Home</li></ul><pre>Entry\tYield\n1\t85</pre>', 'Home\nEntry\tYield\n1\t85')).not.toBeNull();
  });

  it('pastes as text with its list, though a picture of it is beside it', async () => {
    const html = '<ul><li>ethanol</li><li>acetic acid</li></ul>', text = '•\tethanol\n•\tacetic acid';
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'image.png', { type: 'image/png' });
    const data = { getData: (t: string) => (t === 'text/html' ? html : t === 'text/plain' ? text : ''), files: [file], items: [], types: ['text/plain', 'text/html', 'Files'] };
    expect(await readPasteEvent({ clipboardData: data } as unknown as ClipboardEvent)).toEqual({ kind: 'text', text, html });
    const rich = htmlToRich(html)!;
    expect(rich.paras.map((x) => x.list)).toEqual(['bullet', 'bullet']);
    expect(rich.runs.map((r) => r.text).join('')).toBe('ethanol\nacetic acid');
  });
});

describe('spelling beside a superscript', () => {
  const read = (f: string) => readFileSync(join(__dirname, '../public/dict', f), 'utf8');
  const sp = new Speller({ english: read('english.txt'), chemistry: read('chemistry.txt'), lab: read('lab-words.txt') });
  /** The words underlined in a text whose superscripts are in ^{}. */
  const wrong = (marked: string): string[] => {
    let text = '';
    const up = new Set<number>();
    for (const part of marked.split(/(\^\{[^}]*\})/)) {
      const own = part.startsWith('^{') ? part.slice(2, -1) : part;
      if (own !== part) for (let i = 0; i < own.length; i++) up.add(text.length + i);
      text += own;
    }
    return (sp.misspelled as (t: string, raised?: (i: number) => boolean) => [number, number][]).call(sp, text, (i) => up.has(i)).map(([a, b]) => text.slice(a, b));
  };

  it('leaves out an author mark before or after a word', () => {
    expect(wrong('Researcher^{a}, Example^{ab} and ^{a}Department of ^{b}Chemistry')).toEqual([]);
  });

  it('still finds a word that is wrong, without its mark', () => {
    expect(wrong('Reseacrher^{a} of the ^{b}Deparmtent')).toEqual(['Reseacrher', 'Deparmtent']);
    expect(wrong('a word^{seperate}')).toEqual(['seperate']);
    expect(wrong('Reseacrher')).toEqual(['Reseacrher']);
    // (an ordinal is a word as it is)
    expect(wrong('the 1^{st} step')).toEqual([]);
    expect(wrong('')).toEqual([]);
  });
});
