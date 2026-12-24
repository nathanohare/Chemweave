// What the outside review of the joined Document fixes found: the marks of a paragraph split at its
// start and joined again, superscripts in the titles of imported references, and numbers turned in
// a cell that is too short for them.
import { describe, it, expect } from 'vitest';
import { cleanPara, editParas } from '../src/text/paragraphs';
import { decide, shownOnly, trackedReplace } from '../src/document/revisions';
import { newDocument } from '../src/document/document';
import { fromCrossref, parseBibtex, parseRis, plainTitle } from '../src/document/references';
import { cellsPicture } from '../src/render/object-picture';
import { fromDataUrl } from '../src/render/images';
import { turnedNumber } from '../src/sheet/numfmt';
import { Workbook } from '../src/sheet/workbook';
import type { ParaStyle } from '../src/model';

describe('a paragraph split at its start and joined again', () => {
  const xe = [{ text: 'Ethanol' }] as unknown as ParaStyle['xe'], ta = [{ long: 'Case' }] as unknown as ParaStyle['ta'];
  // everything a paragraph can carry that Enter leaves on the first part of it
  const kinds: Record<string, ParaStyle> = {
    bookmarks: { marks: ['intro', 'other'] }, 'index entries': { xe }, 'marked citations': { ta }, 'a page break': { pageBreak: true }, 'a column break': { colBreak: true },
    'a section break': { section: { cols: 2 } as unknown as ParaStyle['section'] }, 'a start below figures': { clear: true } as ParaStyle,
    'a start number': { list: 'number', startAt: 4 }, 'a restart': { list: 'number', restart: true }, 'all of them': { marks: ['m'], xe, ta, pageBreak: true, align: 'center' },
  };
  for (const [name, p] of Object.entries(kinds)) it(`keeps ${name}`, () => {
    const text = 'before\nWater boils\nafter', at = 7, was = [{}, cleanPara(p), {}];
    const split = editParas(was, text, at, at, '\n');
    expect(editParas(split, 'before\n\nWater boils\nafter', at, at + 1, '')).toEqual(was);
    // several empty lines, and the text typed over them
    const twice = editParas(split, 'before\n\nWater boils\nafter', at, at, '\n');
    expect(editParas(twice, 'before\n\n\nWater boils\nafter', at, at + 2, '')).toEqual(was);
    expect(editParas(twice, 'before\n\n\nWater boils\nafter', at, at + 2, 'x')).toEqual(was);
    // Enter, or a line of text and Enter, with Track Changes on, and rejected or seen in the Original view
    for (const typed of ['\n', 'New line\n']) {
      const doc = { ...newDocument(), runs: [{ text }], paras: was };
      const put = trackedReplace(doc, at, at, [{ text: typed }], undefined, { author: 'Researcher', date: '2026-01-01T00:00:00Z' }).t;
      expect(decide(put, false).paras).toEqual(was);
      expect(shownOnly(put, { mode: 'original' } as Parameters<typeof shownOnly>[1]).paras).toEqual(was);
    }
  });
  it('a paragraph with text that is deleted takes its marks with it', () => {
    expect(editParas([{ marks: ['gone'] }, { marks: ['stays'] }], 'one\ntwo', 0, 4, '')).toEqual([{ marks: ['stays'] }]);
  });
});

describe('superscripts in the titles of imported references', () => {
  const want = 'At 10⁶ CFU/mL, SO4²⁻ and ¹³C, ΔG‡, 4th, tBu';
  const html = 'At 10<sup>6</sup> CFU/mL, SO<sub>4</sub><sup>2−</sup> and <sup>13</sup>C, ΔG<sup>‡</sup>, 4<sup>th</sup>, <sup><i>t</i></sup>Bu';
  it('stay apart from the number before them, from every source', () => {
    expect(plainTitle(html)).toBe(want);
    expect(plainTitle(html.replace(/</g, '&lt;').replace(/>/g, '&gt;'))).toBe(want);
    expect(parseRis(`TY  - JOUR\nTI  - ${html}\nER  - `)[0].title).toBe(want);
    expect(fromCrossref({ type: 'journal-article', title: [html] }).title).toBe(want);
    expect(parseBibtex('@article{k, title = {At $10^{6}$ {CFU/mL}, SO$_4^{2-}$ and $^{13}$C, $\\Delta G^{\\ddagger}$, 4\\textsuperscript{th}, $^{\\mathrm{t}}$Bu}}')[0].title).toBe(want);
    expect(plainTitle('x<sup>2a</sup> and 10<sup>−3</sup>')).toBe('x^2a and 10⁻³');
  });
  it('are raised in MathML too', () => {
    const mml = '<mml:math><mml:msup><mml:mn>10</mml:mn><mml:mrow><mml:mo>-</mml:mo><mml:mn>6</mml:mn></mml:mrow></mml:msup></mml:math> M <math><msubsup><mi>SO</mi><mn>4</mn><mrow><mn>2</mn><mo>-</mo></mrow></msubsup></math>';
    expect(plainTitle(mml)).toBe('10⁻⁶ M SO4²⁻');
  });
  it('take out a tag cut in two by another, and keep what only looks like one', () => {
    expect(fromCrossref({ type: 'journal-article', title: ['<<named-content>named-content>Example</<named-content>named-content>'] }).title).toBe('Example');
    expect(fromCrossref({ title: ['n < 5 and m > 3'] }).title).toBe('n < 5 and m > 3');
  });
  it('of any length are read, and a damaged one is read quickly', () => {
    const long = 'word '.repeat(2000).trim();
    expect(fromCrossref({ title: [long] }).title).toBe(long);
    const start = performance.now();
    fromCrossref({ title: ['<x'.repeat(20_000) + '>'.repeat(20_000)] });
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe('a number turned in a cell too short for it', () => {
  const shown = (input: string, style: object, h?: number) => {
    const wb = new Workbook();
    wb.sheet.setInput(0, 0, input);
    wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, style);
    if (h) wb.sheet.rowHeights.set(0, h);
    const svg = new TextDecoder().decode(fromDataUrl(cellsPicture(wb).src).bytes);
    return [...svg.matchAll(/<text [^>]*>([^<]*)</g)].map((m) => m[1]);
  };
  it('shows #, not the number without its sign', () => {
    expect(shown('-12', { rotate: 90 }, 18).join('')).toMatch(/^#+$/);
    expect(shown('-12', { rotate: 255 }, 18).join('')).toMatch(/^#+$/);
    expect(shown('-12', { rotate: 90 }, 60)).toEqual(['-12']);
    expect(shown('-12345', { rotate: 90 })).toEqual(['-12345']);
    // (words are cut at the edge, as before)
    expect(shown('Yield', { rotate: 90 }, 18)).toEqual(['Yield']);
  });
  it('gives up decimals first, on the sheet as in its picture', () => {
    // (room for 5 characters of 8 pixels, and the 2 the text is placed in from the cell's end)
    const cell = { w: 64, h: 42, line: 20 }, widthOf = (t: string) => 8 * t.length;
    expect(turnedNumber(-1.23456, '-1.23456', undefined, 90, cell, widthOf)).toBe('-1.23');
    expect(turnedNumber(-1.23456, '-1.23456', '0.00000', 90, cell, widthOf)).toBe('#####');
    expect(turnedNumber(-1.23456, '-1.23456', undefined, 0, { ...cell, w: 70 }, widthOf)).toBe('-1.23456');
  });
});
