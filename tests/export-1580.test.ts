// @vitest-environment jsdom
//
// Coordinators #1580, problems seen on printed and compiled pages: numbers too wide for their column
// were cut off mid-digit where the grid rounds them or shows ####, and a heading was left alone at
// the foot of a page when more than one paragraph after it is kept with the next.
//
// What to expect comes from Excel's and Word's documentation: a number too wide for its column in the
// General format is rounded or shown as a power of ten, in any other format as #### ("Number formats
// you can use", "Correct a ##### error"), and Keep with next keeps a paragraph on the page of the one
// after it ("Keep text together in Word"), so a run of such paragraphs stays together.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { strFromU8 } from 'fflate';
import { rig, stubBrowser } from './review-batch12-harness';
import { cellsPicture } from '../src/render/object-picture';
import { fromDataUrl } from '../src/render/images';
import { wrapWords } from '../src/sheet/numfmt';
import { Workbook } from '../src/sheet/workbook';
import { DEFAULT_THEME } from '../src/sheet/themes';
import { newDocument, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { documentMeasure } from '../src/text/font-measure';
import type { ParaStyle, TextRun } from '../src/model';

vi.setConfig({ testTimeout: 60000 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (m: unknown): any => m;

// (first, with no stub: the widths are Arial's published ones)
describe('Numbers too wide for their column in the picture of an embedded workbook', () => {
  it('are rounded or shown as ####', () => {
    const wb = new Workbook();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, '11111111.02'); s.setInput(1, 0, '12345678.9'); s.setInput(2, 0, '12.5'); s.patchStyle({ r1: 1, c1: 0, r2: 2, c2: 0 }, { numFmt: '#,##0.00' }); });
    const svg = strFromU8(fromDataUrl(cellsPicture(wb)!.src).bytes);
    const texts = [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    expect(texts[0]).not.toBe('11111111.02');
    expect(Number(texts[0]) / 11111111.02).toBeCloseTo(1, 1);
    expect(texts[1]).toMatch(/^#+$/);
    expect(texts[2]).toBe('12.50');
  });

  /** The picture's texts and their fonts, for a workbook with one cell. */
  const shown = (input: string, look: Record<string, unknown>, theme?: string) => {
    const wb = new Workbook();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, input); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, look); if (theme) wb.setTheme({ ...DEFAULT_THEME, minor: theme }); });
    const svg = strFromU8(fromDataUrl(cellsPicture(wb)!.src).bytes);
    return [...svg.matchAll(/<text [^>]*font-family="([^"]*)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({ font: m[1], text: m[2] }));
  };

  it('are left on their lines with Wrap Text on when each line fits, and text wraps too', () => {
    // (a date on two lines, each short enough, a line break between them: 1 March 2026 is day 46082 in Excel's calendar)
    expect(shown('46082', { numFmt: 'd mmmm yyyy', wrap: true }).map((x) => x.text)).toEqual(['1 March', '2026']);
    expect(shown('melting point', { wrap: true }).map((x) => x.text)).toEqual(['melting', 'point']);
    expect(shown('melting point', {}).map((x) => x.text)).toEqual(['melting point']);
  });

  it('make their row taller for a date on two lines', () => {
    const wb = new Workbook();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, '46082'); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { numFmt: 'd mmmm yyyy', wrap: true }); });
    // (a row is 20 pixels, 15 points, tall with one line in it)
    expect(cellsPicture(wb)!.h).toBeGreaterThan(20);
  });

  it('leave a word longer than a line to be broken inside, as the grid breaks it', () => {
    const lines = shown('dichloromethane', { wrap: true }).map((x) => x.text);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe('dichloromethane');
  });

  it('are broken into lines as the grid breaks them: a word that just fits stays, its space past the edge', () => {
    const chars = (t: string) => t.length;
    expect(wrapWords('aaaa bbb cc', 8, chars, true)).toEqual(['aaaa bbb', 'cc']);
    expect(wrapWords('aaaa bbb cc', 7, chars, true)).toEqual(['aaaa', 'bbb cc']);
    expect(wrapWords('a\r\nb\rc', 8, chars, true)).toEqual(['a', 'b', 'c']);
  });

  it('are in the theme\'s body font where the cell has none', () => {
    expect(shown('12.5', {}, 'Georgia')[0].font).toContain('Georgia');
    expect(shown('12.5', { font: 'Arial' }, 'Georgia')[0].font).not.toContain('Georgia');
  });
});

describe('Numbers too wide for their column', () => {
  // (the stub measures every character as 6 px: a 64 px column, 3 px in at each side, holds 9)
  beforeEach(() => stubBrowser());
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  /** The first printed page's cells, by row. */
  const printed = (inputs: string[], look?: (s: Workbook['sheets'][number]) => void): string[] => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { inputs.forEach((x, r) => s.setInput(r, 0, x)); look?.(s); });
    const page = mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.pages[0];
    return [...new DOMParser().parseFromString(page, 'text/html').querySelectorAll('td')].map((td) => td.textContent ?? '');
  };
  const column = (n: number) => ({ r1: 0, c1: 0, r2: n - 1, c2: 0 });

  it('are rounded on the printed page in the General format, as in the grid', () => {
    expect(printed(['11111111.02', '14814814.69', '12.5'])).toEqual(['11111111', '14814815', '12.5']);
  });

  it('print as #### in a number format', () => {
    const got = printed(['12345678.9', '12.5'], (s) => s.patchStyle(column(2), { numFmt: '#,##0.00' }));
    expect(got).toEqual(['#########', '12.50']);
  });

  it('print as #### with Wrap Text on, unless the format breaks the line itself', () => {
    expect(printed(['12345678.9'], (s) => s.patchStyle(column(1), { numFmt: '#,##0.00', wrap: true }))).toEqual(['#########']);
    // (a date on two lines, each short enough, a line break between them: 1 January 2026 is day 46023 in Excel's calendar)
    expect(printed(['46023'], (s) => s.patchStyle(column(1), { numFmt: 'd mmmm yyyy', wrap: true }))).toEqual(['1 January2026']);
  });

  it('are never broken at the spaces between their digits', () => {
    expect(printed(['12345678'], (s) => s.patchStyle(column(1), { numFmt: '# ### ##0', wrap: true }))).toEqual(['#########']);
  });

  it('are printed whole in a merged block wide enough for them, and rounded to the part of one on the page', () => {
    // (with something in column B, so that the page has both of the block's columns)
    expect(printed(['11111111.02'], (s) => { s.merge({ r1: 0, c1: 0, r2: 0, c2: 1 }); s.setInput(1, 1, 'x'); })).toContain('11111111.02');
    // (a manual break between its two columns)
    const cut = printed(['11111111.02'], (s) => { s.merge({ r1: 0, c1: 0, r2: 0, c2: 1 }); s.setInput(1, 1, 'x'); s.setPageSetup({ colBreaks: [1] }); });
    expect(cut).toContain('11111111');
    expect(cut).not.toContain('11111111.02');
  });

  it('are measured in the font they print in, the theme\'s body font where the cell has none', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => s.setInput(0, 0, '12.5'));
    wb.edit('t', () => wb.setTheme({ ...DEFAULT_THEME, minor: 'Georgia' }));
    const page = mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.pages[0];
    expect(new DOMParser().parseFromString(page, 'text/html').querySelector('td')!.style.fontFamily).toContain('Georgia');
  });

  it('are copied in full, whatever the column', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => s.setInput(0, 0, '11111111.02'));
    expect(priv(mode).cellHtml(s, 0, 0, false).body).toBe('11111111.02');
  });

  it('show as #### in the grid with Wrap Text on', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { s.setInput(0, 0, '12345678.9'); s.patchStyle(column(1), { numFmt: '#,##0.00', wrap: true }); });
    const lines: string[] = [];
    vi.spyOn(priv(mode.view), 'drawLine').mockImplementation((...a: unknown[]) => { lines.push(String(a[0])); });
    priv(mode.view).drawText(0, 0, 0, 0, 64, 20, s.styleAt(0, 0), { r1: 0, c1: 0, r2: 5, c2: 5 }, (c: number) => c * 64);
    expect(lines).toEqual(['#########']);
  });

  it('make their row no taller with Wrap Text on, though a long word does', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    wb.edit('t', () => { ['12345678.9', 'dichloromethane', 'THF'].forEach((x, r) => s.setInput(r, 0, x)); s.patchStyle(column(3), { wrap: true }); s.patchStyle(column(1), { numFmt: '#,##0.00' }); });
    const tall = (r: number): number => priv(mode.view).cellAutoHeight(s, r, 0, s.cell(r, 0));
    expect(tall(0)).toBe(tall(2));
    expect(tall(1)).toBeGreaterThan(tall(2));
  });
});

describe('Keep with next over several paragraphs', () => {
  const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
  const LONG = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');

  /** `filler` one-line paragraphs, then the paragraphs given. */
  const docOf = (filler: number, after: [string, Partial<ParaStyle>][]): DocText => {
    const d = newDocument();
    const s = d.styles.Normal;
    const all: [string, Partial<ParaStyle>][] = [...Array.from({ length: filler }, (_, i) => [`line ${i}`, {}] as [string, Partial<ParaStyle>]), ...after];
    const runs: TextRun[] = all.map(([text], i) => ({ ...runStyleOf(s), text: i < all.length - 1 ? `${text}\n` : text }));
    return { ...d, runs, paras: all.map(([, ps]) => ({ ...paraFromStyle(s, {}), ...ps })) };
  };
  /** The page each paragraph's first line is on. */
  const pages = (t: DocText): number[] => {
    const lay = new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) }).layout(t);
    return t.paras.map((_, p) => { const i = lay.text.lines.findIndex((l) => l.para === p); return lay.pages.findIndex((q) => i >= q.first && i < q.end); });
  };
  /** The pages of the paragraphs after the filler, for every filler round the first page's end. */
  const placed = (after: [string, Partial<ParaStyle>][]) => {
    let full = 1;
    while (pages(docOf(full + 1, []))[full] === 0) full++;
    return Array.from({ length: 12 }, (_, k) => pages(docOf(full - k, after)).slice(full - k));
  };

  it('moves a heading with the title under it when the text after the title does not fit', () => {
    const got = placed([['Section', { keepNext: true }], ['Compound', { keepNext: true }], [LONG, {}]]);
    for (const [head, title, text] of got) expect([title, text]).toEqual([head, head]);
    // (both ways round: some start on page 1, some on page 2)
    expect(new Set(got.map((g) => g[0]))).toEqual(new Set([0, 1]));
  });

  it('moves a heading with a paragraph whose lines are kept together', () => {
    const got = placed([['Section', { keepNext: true }], [LONG, { keepLines: true }]]);
    for (const [head, text] of got) expect(text).toBe(head);
    expect(new Set(got.map((g) => g[0]))).toEqual(new Set([0, 1]));
  });

  it('counts the room of a border above the paragraph a heading is kept with', () => {
    const edge = { w: 6, color: '#000000' };
    // (the heading's space after it moves the rest down a point at a time)
    for (let gap = 0; gap < 14; gap++) {
      const got = placed([['Section', { keepNext: true, spaceAfter: gap }], [LONG, { border: { top: edge } } as unknown as Partial<ParaStyle>]]);
      for (const [head, text] of got) expect(text).toBe(head);
    }
  });

  it('counts the room of a border below the heading itself', () => {
    const edge = { w: 6, color: '#000000' };
    for (const text of [{ keepLines: true }, {}]) for (let gap = 0; gap < 14; gap++) {
      const got = placed([['Section', { keepNext: true, spaceAfter: gap, border: { bottom: edge } } as unknown as Partial<ParaStyle>], [LONG, text]]);
      for (const [head, next] of got) expect(next).toBe(head);
    }
  });

  it('moves a heading with its title above a long paragraph, itself kept with the next, that has to split', () => {
    const huge = Array.from({ length: 8 }, () => LONG).join(' ');
    const got = placed([['Section', { keepNext: true }], ['Compound', { keepNext: true }], [huge, { keepNext: true }], ['end', {}]]);
    for (const [head, title, text] of got) expect([title, text]).toEqual([head, head]);
    expect(new Set(got.map((g) => g[0]))).toEqual(new Set([0, 1]));
  });

  it('leaves a heading where it is before a page break, and a run taller than a page as it was', () => {
    const got = placed([['Section', { keepNext: true }], [LONG, { pageBreak: true }]]);
    expect(got[1]).toEqual([0, 1]);
    const run = Array.from({ length: 200 }, (_, i) => [`kept ${i}`, { keepNext: true }] as [string, Partial<ParaStyle>]);
    expect(placed([...run, ['end', {}]])[3][0]).toBe(0);
    // (and it fills its pages: no page is left with a line or two before the last of the run)
    const all = pages(docOf(3, [...run, ['end', {}]]));
    const count = all.filter((x) => x === 1).length;
    expect(all.filter((x) => x === 2).length).toBeGreaterThan(count - 3);
  });
});
