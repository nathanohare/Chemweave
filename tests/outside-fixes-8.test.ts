// @vitest-environment jsdom
//
// Fixes found by a fifth look at the Word, RTF, OpenDocument and PowerPoint work: one describe block for each item.
// Every file here is built in the test itself (simulated, not made by Word, LibreOffice, PowerPoint or any other program).
// Word's XML is ECMA-376 Part 1 (17.16.5 fields: REF, PAGEREF; 17.13.6 bookmarks; 17.13.5 tracked changes); RTF is the 1.9.1 spec
// (Fields; Tables; List Table; Bookmarks; Pictures, \binN); OpenDocument is ODF 1.3 Part 3 (text fields); PowerPoint's DrawingML is
// ECMA-376 Part 1, 20.1.7.5 (a:xfrm) and 19.3.1 (shapes, groups and placeholders).

import { describe, it, expect, vi } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt } from '../src/io/odt';
import { readPptx } from '../src/io/pptx-read';
import { Package, NS, REL as PREL } from '../src/io/ooxml';
import { revText, goneInView } from '../src/document/revisions';
import * as bookmarks from '../src/document/bookmarks';
import { saveNoteWith } from '../src/workspace';
import { documentPictureSvgToShare } from '../src/io/clipboard';
import { DocLayouter, shownSize } from '../src/document/doc-layout';
import { fieldTexts, newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { listInfo } from '../src/text/paragraphs';
import type { ParaStyle, TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const PNG_URI = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return PNG; } };
const rtfBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const rtfText = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const partOf = (files: Record<string, Uint8Array>, name: string) => strFromU8(files[name]);
const measure = (t: string, size: number) => t.length * size * 0.5;
const odtPlain = (xml: string) => { let s = xml.replace(/<text:s\/>/g, ' '); for (let was = ''; was !== s; ) { was = s; s = s.replace(/<[^>]*>/g, ''); } return s; };
const rtfPlain = (s: string) => s.replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '');
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });

const NORMAL = (d: DocText, extra: Partial<ParaStyle> = {}) => paraFromStyle(d.styles.Normal, extra);
/** A document of plain paragraphs, each with the paragraph settings given. */
function docOf(paras: { text: string; ps?: Partial<ParaStyle> }[]): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = paras.map((p, i) => ({ ...N, text: p.text + (i < paras.length - 1 ? '\n' : '') }));
  return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, p.ps ?? {})) };
}
const del = revText({ kind: 'del', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
const ins = revText({ kind: 'ins', author: 'Researcher', date: '2026-01-01T00:00:00Z' });

describe('Fields ▸ a cross-reference to a bookmarked table cell leaves out text a markup view does not show', () => {
  // (a cell "Dose 50 mg" changed to "Dose 5 mg" while tracked: the old amount deleted, the new one inserted)
  const doc = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [120], head: 0, lines: 'grid', rows: [[{ runs: [{ ...N, text: 'Dose ' }, { ...N, text: '50 mg', rev: del }, { ...N, text: '5 mg', rev: ins }], paras: [{ marks: ['amount'] }] }]] };
    return { ...d, runs: [{ ...N, text: 'See ' }, objectRun(2, N), { ...N, text: '\n' }, objectRun(1, N), { ...N, text: '\n' }], paras: [NORMAL(d), NORMAL(d), NORMAL(d)],
      objects: { 1: { kind: 'table', table }, 2: { kind: 'field', code: 'ref', target: 'amount' } } };
  };
  it('No Markup: "Dose 5 mg", not "Dose 505 mg"', () => {
    const view = { mode: 'none' as const };
    expect(fieldTexts(doc(), undefined, undefined, (r) => goneInView(r, view)).get(2)).toBe('Dose 5 mg');
  });
  it('as the layout shows it, with the changes only in the cell', () => {
    const lay = layouter();
    lay.review = { mode: 'none' };
    expect(lay.layout(doc()).fields.get(2)).toBe('Dose 5 mg');
  });
  it('deleted text that holds a paragraph break leaves out what it has after the break too', () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [120], head: 0, lines: 'grid', rows: [[{ runs: [{ ...N, text: 'One' }, { ...N, text: '\nOld', rev: del }, { ...N, text: ' New', rev: ins }], paras: [{}, { marks: ['second'] }] }]] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'See ' }, objectRun(2, N), { ...N, text: '\n' }, objectRun(1, N), { ...N, text: '\n' }], paras: [NORMAL(d), NORMAL(d), NORMAL(d)],
      objects: { 1: { kind: 'table', table }, 2: { kind: 'field', code: 'ref', target: 'second' } } };
    expect(fieldTexts(t, undefined, undefined, (r) => goneInView(r, { mode: 'none' })).get(2)).toBe('New');
  });
  it('a paragraph of the body is the same', () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, text: 'Dose ' }, { ...N, text: '50 mg', rev: del }, { ...N, text: '5 mg\nSee ', rev: ins }, objectRun(1, N)], paras: [NORMAL(d, { marks: ['amount'] }), NORMAL(d)], objects: { 1: { kind: 'field', code: 'ref', target: 'amount' } } };
    expect(fieldTexts(t, undefined, undefined, (r) => goneInView(r, { mode: 'none' })).get(1)).toBe('Dose 5 mg');
  });
});

describe('Fields ▸ a cross-reference to a bookmarked paragraph or cell shows the caption numbers and references in it', () => {
  it('a caption paragraph: "Figure 1. Overview"', () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, text: 'Figure ' }, objectRun(1, N), { ...N, text: '. Overview\nSee: ' }, objectRun(2, N)], paras: [NORMAL(d, { marks: ['cap'] }), NORMAL(d)],
      objects: { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'field', code: 'ref', target: 'cap' } } };
    expect(fieldTexts(t).get(2)).toBe('Figure 1. Overview');
  });
  it('a cell with a compound number: "Compound 1 (82%)"', () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [120], head: 0, lines: 'grid', rows: [[{ runs: [{ ...N, text: 'Compound ' }, objectRun(3, N), { ...N, text: ' (82%)' }], paras: [{ marks: ['yield'] }] }]] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'See ' }, objectRun(2, N), { ...N, text: '\n' }, objectRun(1, N), { ...N, text: '\n' }], paras: [NORMAL(d), NORMAL(d), NORMAL(d)],
      objects: { 1: { kind: 'table', table }, 2: { kind: 'field', code: 'ref', target: 'yield' }, 3: { kind: 'seq', name: 'Compound' } } };
    expect(fieldTexts(t).get(2)).toBe('Compound 1 (82%)');
  });
});

describe('Word, RTF and OpenDocument writers ▸ a cross-reference in a header or footer shows the page of its bookmark', () => {
  const doc = (header: TextRun[], objects: Record<number, DocObject>): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return { ...d, runs: [{ ...N, text: 'Intro\nTarget\nEnd' }], paras: [NORMAL(d), NORMAL(d, { marks: ['target'] }), NORMAL(d)], objects,
      hf: { ...d.hf, bodies: { header: { runs: header.map((r) => ({ ...N, ...r })), paras: [{}] } } } };
  };
  const N = (): TextRun => ({ text: '' });
  const pageref = (): DocText => doc([{ ...N(), text: 'Page ' }, objectRun(5, runStyleOf(newDocument().styles.Normal))], { 5: { kind: 'field', code: 'pageref', target: 'target' } });
  // (the bookmark's paragraph, the second, is on page 7 as laid out: the pages' labels by paragraph)
  const pages = ['5', '7', '8'];
  it('Word', async () => {
    const files = unzipSync(await writeDocx(pageref(), { ...deps, pages: () => pages, pageCount: () => 8 }));
    const header = Object.keys(files).filter((k) => /^word\/header\d*\.xml$/.test(k)).map((k) => partOf(files, k)).join('');
    expect(header).toContain('PAGEREF');
    expect(header).toContain('>7</w:t>');
    expect(header).not.toContain('>1</w:t>');
  });
  it('RTF', async () => {
    const out = rtfText(await writeRtf(pageref(), { pages, pageCount: 8 }));
    expect(rtfPlain(out)).toContain('Page 7');
    expect(rtfPlain(out)).not.toContain('Page 1');
  });
  it('OpenDocument', async () => {
    const files = unzipSync(await writeOdt(pageref(), { pages, pageCount: 8 }));
    const styles = partOf(files, 'styles.xml');
    expect(odtPlain(styles)).toContain('Page 7');
  });
  it('a PAGEREF in the text of an RTF or OpenDocument file shows its page too', async () => {
    const d = newDocument();
    const Nr = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...Nr, text: 'Intro\nTarget\nsee page ' }, objectRun(5, Nr)], paras: [NORMAL(d), NORMAL(d, { marks: ['target'] }), NORMAL(d)], objects: { 5: { kind: 'field', code: 'pageref', target: 'target' } } };
    expect(rtfPlain(rtfText(await writeRtf(t, { pages, pageCount: 8 })))).toContain('see page 7');
    expect(odtPlain(partOf(unzipSync(await writeOdt(t, { pages, pageCount: 8 })), 'content.xml'))).toContain('see page 7');
  });
});

describe('Fields ▸ a cross-reference in a header or footer on the page shows what it shows in the saved file', () => {
  /** A caption paragraph "Figure 1. Overview" with a deleted word in it, and a header that refers to it. */
  const doc = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return { ...d, runs: [{ ...N, text: 'Figure ' }, objectRun(1, N), { ...N, text: '. Overview' }, { ...N, text: ' draft', rev: del }, { ...N, text: '\nBody' }], paras: [NORMAL(d, { marks: ['cap'] }), NORMAL(d)],
      objects: { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'field', code: 'ref', target: 'cap' } },
      hf: { ...d.hf, bodies: { header: { runs: [{ ...N, text: 'See: ' }, objectRun(2, N)], paras: [{}] } } } };
  };
  const shownOf = (lay: ReturnType<DocLayouter['layout']>) => lay.hfs.filter((h) => h.kind === 'header').flatMap((h) => h.texts.flatMap((l) => l.lines.flatMap((x) => x.pieces.map((g) => g.shown ?? (g.obj === undefined ? g.text : ''))))).join('');
  it('the page: the caption number is in it, and text No Markup leaves out is not', () => {
    const lay = layouter();
    lay.review = { mode: 'none' };
    expect(shownOf(lay.layout(doc()))).toContain('See: Figure 1. Overview');
    expect(shownOf(lay.layout(doc()))).not.toContain('draft');
  });
  it('the page with all markup shows the deleted text', () => {
    expect(shownOf(layouter().layout(doc()))).toContain('See: Figure 1. Overview draft');
  });
  it('an OpenDocument table title that refers to the paragraph, written first, does not leave the header\'s reference without the number', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [120], head: 0, lines: 'grid', rows: [[{ runs: [{ ...N, text: 'x' }] }]], title: [{ ...N, text: 'As in ' }, objectRun(2, N)] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'Figure ' }, objectRun(1, N), { ...N, text: '. Overview\n' }, objectRun(3, N), { ...N, text: '\n' }], paras: [NORMAL(d, { marks: ['cap'] }), NORMAL(d), NORMAL(d)],
      objects: { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'field', code: 'ref', target: 'cap' }, 3: { kind: 'table', table }, 4: { kind: 'field', code: 'ref', target: 'cap' } },
      hf: { ...d.hf, bodies: { header: { runs: [{ ...N, text: 'See: ' }, objectRun(4, N)], paras: [{}] } } } };
    const files = unzipSync(await writeOdt(t));
    expect(odtPlain(partOf(files, 'styles.xml'))).toContain('See: Figure 1. Overview');
    expect(odtPlain(partOf(files, 'content.xml'))).toContain('As in Figure 1. Overview');
  });
});

describe('OpenDocument writer ▸ a cross-reference in a header or footer is written, not left out', () => {
  it('a REF and an above or below field in the header show their text, with no note that they were left out', async () => {
    const d = newDocument();
    const Nr = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...Nr, text: 'Intro\nTarget\nEnd' }], paras: [NORMAL(d), NORMAL(d, { marks: ['target'] }), NORMAL(d)],
      objects: { 5: { kind: 'field', code: 'ref', target: 'target' }, 6: { kind: 'field', code: 'abovebelow', target: 'target' } },
      hf: { ...d.hf, bodies: { header: { runs: [{ ...Nr, text: 'Ref: ' }, objectRun(5, Nr), { ...Nr, text: ' is ' }, objectRun(6, Nr)], paras: [{}] } } } };
    const notes: string[] = [];
    const files = unzipSync(await writeOdt(t, { warn: (n: string) => notes.push(n) }));
    expect(odtPlain(partOf(files, 'styles.xml'))).toContain('Ref: Target is below');
    expect(notes).toEqual([]);
  });
});

/** An RTF whose section headers each hold a binary payload with an open brace: its lookahead is not to run to the end of the file for each. */
describe('RTF reader ▸ a header\'s look ahead for a table row does not read binary data, and does not run on for every section', () => {
  // the characters the look aheads go through are counted from what they report (not timed)
  const stepsFor = async (src: Uint8Array) => {
    const at = '../src/io/rtf-look';
    const look = await import(/* @vite-ignore */ at) as typeof import('../src/io/rtf-look');
    const real = look.rowAheadIn;
    let steps = 0, calls = 0;
    const spy = vi.spyOn(look, 'rowAheadIn').mockImplementation((s, from, work) => {
      // bounded: a look ahead that is not cut short by now is not going to be
      if (++calls > 100000) throw new Error('too many look aheads');
      const r = real(s, from, work);
      steps += r.steps;
      return r;
    });
    try { await readRtf(src); } finally { spy.mockRestore(); }
    // (the headers' look aheads are made by the shared scan, and are all counted)
    expect(calls).toBeGreaterThan(0);
    return steps;
  };
  it('headers with an open brace in \\bin data go through no more than a few times the text, however many there are', async () => {
    const N = 2000;
    let body = '';
    for (let i = 0; i < N; i++) body += `\\sectd{\\header\\pard H${i} {\\*\\x \\bin1 {}\\par}Body ${i}\\sect `;
    const src = rtfBytes(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}${body}}`);
    expect(await stepsFor(src)).toBeLessThan(8 * src.length);
  });
  it('a picture whose \\bin count is wrong (read up to the first brace) does not hide the end of the header from the look ahead', async () => {
    const N = 2000;
    let body = '';
    for (let i = 0; i < N; i++) body += '\\sectd{\\header{\\f0\\pict\\bin2 }}Body\\sect ';
    const src = rtfBytes(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}${body}\\trowd\\cellx1000 \\intbl x\\cell\\row}`);
    expect(await stepsFor(src)).toBeLessThan(8 * src.length);
  });
  it('a \\trowd inside a destination that is skipped is not the header\'s row: its stray \\intbl paragraphs stay paragraphs', async () => {
    const src = rtfBytes('{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}{\\header\\pard\\intbl A\\par\\pard\\intbl B\\par{\\*\\hidden \\trowd\\cellx1000 \\intbl x\\cell\\row}}\\pard Body\\par}');
    const { doc } = await readRtf(src);
    const header = doc.hf.bodies?.header;
    expect(header).toBeDefined();
    expect(Object.values(doc.objects).some((o) => o.kind === 'table')).toBe(false);
    expect(rt.plainText(header!.runs)).toBe('A\nB');
  });
  it('a header with a real row of its own still reads it as a table', async () => {
    const src = rtfBytes('{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}{\\header\\pard\\intbl A\\cell\\pard\\intbl B\\cell\\trowd\\cellx1000\\cellx2000\\row}\\pard Body\\par}');
    const { doc } = await readRtf(src);
    expect(Object.values(doc.objects).some((o) => o.kind === 'table')).toBe(true);
  });
});

describe('RTF reader ▸ an index entry in the body\'s paragraph stays on it when a header with a table begins inside it', () => {
  it('the paragraph keeps its entry, and the header\'s cell has none', async () => {
    const src = rtfBytes('{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\pard Water{\\field{\\*\\fldinst XE "Water"}{\\fldrslt }}{\\header\\trowd\\cellx1000\\pard\\intbl H\\cell\\row}\\par}');
    const { doc } = await readRtf(src);
    expect(doc.paras[0]?.xe?.length).toBe(1);
    // (the header's table is there, and its cell has no entry of the body's)
    const table = Object.values(doc.objects).find((o) => o.kind === 'table');
    expect(table?.kind === 'table' ? table.table.rows[0][0].paras?.some((p) => p?.xe?.length) : undefined).toBeFalsy();
  });
});

describe('RTF reader ▸ a last cell with no \\cell ends its paragraph, so it does not run into the next one', () => {
  it('"A", "B" with no \\cell, then "C": three paragraphs', async () => {
    const src = rtfBytes('{\\rtf1\\pard\\intbl A\\cell\\pard\\intbl B\\row\\pard C\\par}');
    const { doc } = await readRtf(src);
    expect(rt.plainText(doc.runs).split('\n').map((x) => x.trim()).filter(Boolean)).toEqual(['A', 'B', 'C']);
  });
  it('a last cell the input ends in is a paragraph of its own', async () => {
    const { doc } = await readRtf(rtfBytes('{\\rtf1\\pard Before\\par\\pard\\intbl A\\cell\\pard\\intbl B}'));
    expect(rt.plainText(doc.runs).split('\n').map((x) => x.trim()).filter(Boolean)).toEqual(['Before', 'A', 'B']);
  });
  it('text that goes on in the paragraph of a cell with no \\cell, after a header, stays in it', async () => {
    const { doc } = await readRtf(rtfBytes('{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\pard\\intbl Hello {\\header H\\par}world\\par}'));
    expect(rt.plainText(doc.runs).split('\n').map((x) => x.trim()).filter(Boolean)).toEqual(['Hello world']);
  });
  it('a \\pard in the middle of such a paragraph does not split it', async () => {
    const { doc } = await readRtf(rtfBytes('{\\rtf1\\pard\\intbl A \\pard B\\par}'));
    expect(rt.plainText(doc.runs).split('\n').map((x) => x.trim()).filter(Boolean)).toEqual(['A B']);
  });
});

describe('Word, RTF and OpenDocument writers ▸ a picture scale out of range gives a size that can be written', () => {
  const pic = (scale: number): DocText => {
    const d = newDocument();
    const Nr = runStyleOf(d.styles.Normal);
    return { ...d, runs: [objectRun(1, Nr)], paras: [NORMAL(d)], objects: { 1: { kind: 'picture', src: PNG_URI, w: 40, h: 30, px: { w: 40, h: 30 }, scale } } };
  };
  it('shownSize keeps a huge scale within the page and a tiny one above nothing', () => {
    const big = shownSize({ w: 24, h: 24 }, 1e308, 400);
    expect(Number.isFinite(big.w) && Number.isFinite(big.h)).toBe(true);
    expect(big.w).toBeLessThanOrEqual(400);
    const small = shownSize({ w: 24, h: 24 }, 1e-9, 400);
    expect(small.w).toBeGreaterThan(0.1);
    expect(shownSize({ w: 0, h: 24 }, 1e308, 400).h).not.toBeNaN();
  });
  it('RTF: no infinite size, and a tiny one is not 0', async () => {
    const huge = rtfText(await writeRtf(pic(1e308), { async picture() { return null; } } as never));
    expect(huge).not.toContain('Infinity');
    expect(huge).not.toContain('NaN');
    const tiny = rtfText(await writeRtf(pic(1e-9), {}));
    const goal = /\\picwgoal(\d+)/.exec(tiny);
    expect(goal).not.toBeNull();
    expect(Number(goal![1])).toBeGreaterThan(0);
  });
  it('OpenDocument: no infinite size, and a tiny one is not 0', async () => {
    const huge = partOf(unzipSync(await writeOdt(pic(1e308), {})), 'content.xml');
    expect(huge).not.toContain('Infinity');
    expect(huge).not.toContain('NaN');
    const tiny = partOf(unzipSync(await writeOdt(pic(1e-9), {})), 'content.xml');
    const w = /svg:width="([\d.e+-]+)pt"/.exec(tiny);
    expect(w).not.toBeNull();
    expect(Number(w![1])).toBeGreaterThan(0.05);
  });
  it('Word: no infinite size', async () => {
    const xml = partOf(unzipSync(await writeDocx(pic(1e308), deps)), 'word/document.xml');
    expect(xml).not.toContain('Infinity');
    expect(xml).not.toContain('NaN');
  });
  it('Fit Columns: a picture of an extreme scale in a cell gives a column of a width', () => {
    const t = pic(1e308);
    const lay = layouter();
    const w = lay.naturalWidth(t, t.runs, t.paras);
    expect(Number.isFinite(w)).toBe(true);
    expect(w).toBeLessThanOrEqual(40 * 100 + 100);
  });
  it('Copy as SVG: a picture of an extreme scale is given at a size', async () => {
    const got = await documentPictureSvgToShare({ kind: 'picture', src: PNG_URI, w: 40, h: 30, scale: 1e308 });
    expect(got?.svg).toBeDefined();
    expect(got!.svg).not.toContain('Infinity');
    expect(got!.svg).toContain('width="4000"');
  });
});

describe('Form fields ▸ the blank items at the end of a Drop-Down list can be taken out and typed into', () => {
  const items = async (text: string, had: string[]) => {
    const at = '../src/document/form-items';
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/document/form-items');
    return m.itemsFromText(text, had);
  };
  it('two blanks kept as they were', async () => { expect(await items('a\nb\n\n', ['a', 'b', '', ''])).toEqual(['a', 'b', '', '']); });
  it('a blank taken out is gone', async () => { expect(await items('a\nb\n', ['a', 'b', '', ''])).toEqual(['a', 'b', '']); });
  it('every blank taken out is gone', async () => { expect(await items('a\nb', ['a', 'b', '', ''])).toEqual(['a', 'b']); });
  it('one typed into is an item, and the blank before it stays', async () => { expect(await items('a\nb\n\nMaybe', ['a', 'b', '', ''])).toEqual(['a', 'b', '', 'Maybe']); });
  it('an Enter typed at the end adds no blank', async () => { expect(await items('a\nb\n\n\n\n', ['a', 'b', ''])).toEqual(['a', 'b', '']); });
});

describe('Saving ▸ a writer\'s note that starts in lower case starts a sentence', () => {
  it('"Saved Map.json (…). Atom-atom map numbers left out."', async () => {
    expect(saveNoteWith(' (as MOL)', ['atom-atom map numbers left out', 'written as V3000.'])).toBe(' (as MOL). Atom-atom map numbers left out. Written as V3000.');
  });
  it('a first word that is a name with a capital or a digit inside, or a one-letter prefix, stays as it is ("pH", "n-butyl")', () => {
    expect(saveNoteWith('', ['pH values left out', 'n-butyl labels kept as text', 'cis-2-butene drawn flat'])).toBe('. pH values left out. n-butyl labels kept as text. cis-2-butene drawn flat.');
  });
});

describe('RTF writer ▸ numbered items after a list split twice at one level, and a Start At on a nested item', () => {
  const markers = async (paras: { text: string; ps: Partial<ParaStyle> }[]) => listInfo((await readRtf(await writeRtf(docOf(paras)))).doc.paras).map((x) => x.marker);
  it('1., bullet, a., bullet, a. reads back with a., as the page numbers it after an item of another kind at its level', async () => {
    expect(await markers([
      { text: 'One', ps: { list: 'number' } },
      { text: 'Dot', ps: { list: 'bullet', level: 1, bullet: '•' } },
      { text: 'Aye', ps: { list: 'number', level: 1 } },
      { text: 'Star', ps: { list: 'bullet', level: 1, bullet: '★' } },
      { text: 'Bee', ps: { list: 'number', level: 1 } },
      { text: 'Two', ps: { list: 'number' } },
    ])).toEqual(['1.', '•', 'a.', '★', 'a.', '2.']);
  });
  it('1., bullet, a., bullet, bullet, e. (Start At 5) reads back with e.', async () => {
    expect(await markers([
      { text: 'One', ps: { list: 'number' } },
      { text: 'Dot', ps: { list: 'bullet', level: 1, bullet: '•' } },
      { text: 'Aye', ps: { list: 'number', level: 1 } },
      { text: 'Dot', ps: { list: 'bullet', level: 2, bullet: '•' } },
      { text: 'Star', ps: { list: 'bullet', level: 2, bullet: '★' } },
      { text: 'Eee', ps: { list: 'number', level: 1, startAt: 5 } },
    ])).toEqual(['1.', '•', 'a.', '•', '★', 'e.']);
  });
});

describe('RTF writer ▸ a nested numbered list starts again after an item above it, and by Restart Numbering or a Start At', () => {
  const markers = async (paras: { text: string; ps: Partial<ParaStyle> }[]) => listInfo((await readRtf(await writeRtf(docOf(paras)))).doc.paras).map((x) => x.marker);
  const item = (text: string, level: number, list: 'number' | 'bullet' = 'number', more: Partial<ParaStyle> = {}) => ({ text, ps: { list, level, ...(list === 'bullet' ? { bullet: '•' } : {}), ...more } as Partial<ParaStyle> });
  it('1., bullet, a., b., 2., a., b. reads back with a., b. under 2.', async () => {
    expect(await markers([item('One', 0), item('Dot', 1, 'bullet'), item('A', 1), item('B', 1), item('Two', 0), item('A', 1), item('B', 1)]))
      .toEqual(['1.', '•', 'a.', 'b.', '2.', 'a.', 'b.']);
  });
  it('a nested item with Restart Numbering starts again at a.', async () => {
    expect(await markers([item('One', 0), item('A', 1), item('B', 1), item('C', 1, 'number', { restart: true }), item('D', 1)]))
      .toEqual(['1.', 'a.', 'b.', 'a.', 'b.']);
  });
  it('a nested item with Start At 1 after items with none starts again at a.', async () => {
    expect(await markers([item('One', 0), item('A', 1), item('B', 1), item('C', 1, 'number', { startAt: 1 }), item('D', 1, 'number', { startAt: 1 })]))
      .toEqual(['1.', 'a.', 'b.', 'a.', 'b.']);
  });
  it('a nested Start At the item before it shares goes on', async () => {
    expect(await markers([item('One', 0), item('A', 1, 'number', { startAt: 3 }), item('B', 1, 'number', { startAt: 3 })]))
      .toEqual(['1.', 'c.', 'd.']);
  });
});

describe('RTF writer ▸ a caption\'s bookmark that a later section\'s header links to is kept', () => {
  it('the _Ref bookmark of a caption with a link only in a section break\'s header is written', async () => {
    const d = newDocument();
    const Nr = runStyleOf(d.styles.Normal);
    // (a caption bookmark under the name this program gives a caption number, which is dropped when nothing goes to it)
    const t: DocText = { ...d, runs: [{ ...Nr, text: 'Intro\nFigure ' }, objectRun(1, Nr), { ...Nr, text: '. Cap\nNext section' }], paras: [NORMAL(d), NORMAL(d, { marks: ['_Ref100000001'] }),
      NORMAL(d, { section: { kind: 'nextPage', hf: { ...d.hf, bodies: { header: { runs: [{ ...Nr, text: 'Go to caption', link: '#_Ref100000001' }], paras: [{}] } } } } })],
      objects: { 1: { kind: 'seq', name: 'Figure' } } };
    const out = rtfText(await writeRtf(t));
    expect(out).toContain('\\*\\bkmkstart _Ref100000001');
  });
});

describe('DOCX writer ▸ a caption\'s bookmark and the names of paragraphs in table cells and text boxes', () => {
  it('a caption is not given the name a cell paragraph\'s bookmark has', async () => {
    const d = newDocument();
    const Nr = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [120], head: 0, lines: 'grid', rows: [[{ runs: [{ ...Nr, text: 'Cell' }], paras: [{ marks: ['_Ref100000001'] }] }]] };
    const t: DocText = { ...d, runs: [{ ...Nr, text: 'See ' }, objectRun(3, Nr), { ...Nr, text: '\nFigure ' }, objectRun(1, Nr), { ...Nr, text: '. Cap\n' }, objectRun(2, Nr), { ...Nr, text: '\n' }],
      paras: [NORMAL(d), NORMAL(d), NORMAL(d)], objects: { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'table', table }, 3: { kind: 'ref', target: 1 } } };
    const xml = partOf(unzipSync(await writeDocx(t, deps)), 'word/document.xml');
    const names = Array.from(xml.matchAll(/<w:bookmarkStart [^>]*w:name="([^"]+)"/g), (m) => m[1]);
    expect(names.filter((x) => x === '_Ref100000001')).toHaveLength(1);
    expect(new Set(names).size).toBe(names.length);
  });
  it('a file with many references to one caption looks for its name once', async () => {
    const d = newDocument();
    const Nr = runStyleOf(d.styles.Normal);
    const N = 400;
    const objects: Record<number, DocObject> = { 1: { kind: 'seq', name: 'Figure' } };
    const runs: TextRun[] = [{ ...Nr, text: 'Figure ' }, objectRun(1, Nr), { ...Nr, text: '.\n' }];
    for (let i = 0; i < N; i++) { objects[10 + i] = { kind: 'ref', target: 1 }; runs.push(objectRun(10 + i, Nr), { ...Nr, text: ' ' }); }
    // (the names a caption could be given are all taken but the last: each search that starts again from the first walks them all)
    const marks = Array.from({ length: 200 }, (_, k) => `_Ref${k + 1}100000001`).concat('_Ref100000001');
    const t: DocText = { ...d, runs, paras: [NORMAL(d, { marks }), NORMAL(d)], objects };
    // (the searches for a name are counted from the function that makes one: a search for each reference is a call for each)
    const real = bookmarks.captionRefName;
    let calls = 0;
    const spy = vi.spyOn(bookmarks, 'captionRefName').mockImplementation((id, kept) => {
      // bounded: more than one call for each reference is not going to stop
      if (++calls > 2 * N) throw new Error('a search for each reference');
      return real(id, kept);
    });
    try { await writeDocx(t, deps); } finally { spy.mockRestore(); }
    expect(calls).toBe(1);
  });
});

// ---------------------------------------------------------------- PowerPoint
const EMU = 12700;
const BOX_NOTE = 'Some slide items had a position or size that could not be read, so a default was used.';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
function pptDeck(body: string | ((rids: string[]) => string), layoutTree = '', masterTree = '', layoutType = 'blank', parts: { path: string; rel: string; bytes: Uint8Array }[] = []): Uint8Array {
  const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
  const S = 'ppt/slides/slide1.xml';
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.relate('', PREL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, PREL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, PREL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  pkg.relate(M, PREL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}${masterTree}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`
    + `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, PREL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="${layoutType}" preserve="1"><p:cSld name="Blank"><p:spTree>${GRP}${layoutTree}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const rids = parts.map((q) => { pkg.add(q.path, q.bytes); return pkg.relate(S, q.rel, '../' + q.path.slice('ppt/'.length)); });
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${typeof body === 'string' ? body : body(rids)}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}
const rect = (name: string, extra: string, fill = '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>') => `<p:sp><p:nvSpPr><p:cNvPr id="4" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${extra}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}</p:spPr></p:sp>`;

describe('PowerPoint reader ▸ picture placeholders that take their place from the master are counted with the others', () => {
  const ph = (id: number, idx: number, own: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Picture Placeholder ${id}"/><p:cNvSpPr/><p:nvPr><p:ph type="pic" idx="${idx}"/></p:nvPr></p:nvSpPr><p:spPr>${own}</p:spPr></p:sp>`;
  const masterPic = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Picture Master"/><p:cNvSpPr/><p:nvPr><p:ph type="pic" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xf(96, 54, 480, 270)}</p:spPr></p:sp>`;
  const slidePic = (idx: number) => (rids: string[]) => `<p:pic><p:nvPicPr><p:cNvPr id="9" name="Picture 8"/><p:cNvPicPr/><p:nvPr><p:ph type="pic" idx="${idx}"/></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${rids[0]}"/></p:blipFill><p:spPr/></p:pic>`;
  it('with one that inherits and one of its own, the second is picture 1', () => {
    // (the first has no a:xfrm and takes the master's; the second its own)
    const layout = ph(2, 1, '') + ph(5, 2, xf(500, 100, 200, 150));
    const got = readPptx(pptDeck(slidePic(2), layout, masterPic, 'picTx', [{ path: 'ppt/media/image1.png', rel: PREL.image, bytes: PNG }]));
    const pics = got.master.layouts?.flatMap((l) => l.pics ?? []) ?? [];
    expect(pics).toHaveLength(2);
    const shape = got.slides[0].contents.shapes.find((x) => x.kind === 'picture' || (x as { phPic?: number }).phPic !== undefined);
    expect((shape as { phPic?: number } | undefined)?.phPic).toBe(1);
  });
});

describe('PowerPoint reader ▸ a group with one attribute of its place or size missing keeps the others', () => {
  const grp = (xfrm: string) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="9" name="Group 8"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm}</p:grpSpPr>`
    + `<p:sp><p:nvSpPr><p:cNvPr id="4" name="A"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 100, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>`
    + `<p:sp><p:nvSpPr><p:cNvPr id="5" name="B"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(300, 120, 100, 80)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill></p:spPr></p:sp></p:grpSp>`;
  const kids = `<a:chOff x="${100 * EMU}" y="${100 * EMU}"/><a:chExt cx="${300 * EMU}" cy="${100 * EMU}"/>`;
  const read = (xfrm: string) => readPptx(pptDeck(grp(xfrm))).slides[0].contents.shapes.map((s) => [Math.round(s.x1), Math.round(s.y1), Math.round(s.x2), Math.round(s.y2)]);
  it('a flipped group with an off that has x but no y flips about its own middle, as with both', () => {
    const whole = read(`<a:xfrm flipH="1"><a:off x="${100 * EMU}" y="${100 * EMU}"/><a:ext cx="${300 * EMU}" cy="${100 * EMU}"/>${kids}</a:xfrm>`);
    const bad = read(`<a:xfrm flipH="1"><a:off x="${100 * EMU}"/><a:ext cx="${300 * EMU}" cy="${100 * EMU}"/>${kids}</a:xfrm>`);
    expect(bad).toEqual(whole);
  });
  it('an ext that has cy but no cx keeps the children\'s width on that side', () => {
    const whole = read(`<a:xfrm flipH="1"><a:off x="${100 * EMU}" y="${100 * EMU}"/><a:ext cx="${300 * EMU}" cy="${100 * EMU}"/>${kids}</a:xfrm>`);
    const bad = read(`<a:xfrm flipH="1"><a:off x="${100 * EMU}" y="${100 * EMU}"/><a:ext cy="${100 * EMU}"/>${kids}</a:xfrm>`);
    expect(bad).toEqual(whole);
  });
});

describe('PowerPoint reader ▸ a shape with no a:xfrm in a group whose children\'s place is not 0 is at the group\'s corner', () => {
  it('chOff 100 pt: the default place is the group\'s corner on the slide', () => {
    const grp = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="9" name="Group 8"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${200 * EMU}" y="${100 * EMU}"/><a:ext cx="${200 * EMU}" cy="${100 * EMU}"/>`
      + `<a:chOff x="${100 * EMU}" y="${50 * EMU}"/><a:chExt cx="${200 * EMU}" cy="${100 * EMU}"/></a:xfrm></p:grpSpPr>${rect('Rectangle 3', '')}</p:grpSp>`;
    const sh = readPptx(pptDeck(grp)).slides[0].contents.shapes[0];
    expect([Math.round(sh.x1), Math.round(sh.y1)]).toEqual([200, 100]);
  });
  it('a group inside it with no place of its own is at the outer group\'s corner too, its children keep their place in it', () => {
    const inner = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="10" name="Group 9"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:ext cx="${100 * EMU}" cy="${100 * EMU}"/><a:chExt cx="${100 * EMU}" cy="${100 * EMU}"/></a:xfrm></p:grpSpPr>`
      + `${rect('Rectangle 4', xf(10, 20, 30, 30))}</p:grpSp>`;
    const grp = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="9" name="Group 8"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${200 * EMU}" y="${100 * EMU}"/><a:ext cx="${200 * EMU}" cy="${100 * EMU}"/>`
      + `<a:chOff x="${100 * EMU}" y="${50 * EMU}"/><a:chExt cx="${200 * EMU}" cy="${100 * EMU}"/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`;
    const sh = readPptx(pptDeck(grp)).slides[0].contents.shapes[0];
    expect([Math.round(sh.x1), Math.round(sh.y1)]).toEqual([210, 120]);
  });
});

describe('PowerPoint reader ▸ an empty picture placeholder with a picture fill says picture fills were left out', () => {
  it('the note is given', () => {
    const layoutPic = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Picture Placeholder 1"/><p:cNvSpPr/><p:nvPr><p:ph type="pic" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xf(50, 50, 300, 200)}</p:spPr></p:sp>`;
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Picture Placeholder 3"/><p:cNvSpPr/><p:nvPr><p:ph type="pic" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:blipFill><a:blip r:embed="rId99"/><a:stretch><a:fillRect/></a:stretch></a:blipFill></p:spPr></p:sp>`;
    expect(readPptx(pptDeck(sp, layoutPic, '', 'picTx')).warnings).toContain('Picture fills in placeholders were left out.');
  });
});
