// @vitest-environment node
// The command line's PNG pictures of SVG text written in other ways than the app writes it.
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { fitFonts } from '../src/cli/png-fonts';

const MIXED = 'مرحبا abc';
const fit = (attrs: string, body = MIXED, more = '') => fitFonts(`<svg xmlns="http://www.w3.org/2000/svg"><text ${attrs}>${body}</text>${more}</svg>`);
const places = (svg: string) => [...svg.matchAll(/<tspan x="([^"]*)"/g)].map((m) => m[1]);
/** The file parses as XML (DOM Parsing: an error gives a parsererror element), and its first text. */
const text = (svg: string) => {
  const d = new (new JSDOM('').window.DOMParser)().parseFromString(svg, 'image/svg+xml');
  expect(d.getElementsByTagName('parsererror').length, svg.slice(0, 400)).toBe(0);
  return d.getElementsByTagName('text')[0];
};

describe('the place of a text of several fonts in a command-line PNG', () => {
  it('is a number however long it is written', () => {
    const { svg } = fit(`x="12.5${'0'.repeat(20000)}" y="9"`);
    expect(new Set(places(svg))).toEqual(new Set(['12.5']));
    // (once in the text's own attributes, not again for each run)
    expect(svg.length).toBeLessThan(23000);
  });
  it('keeps its unit, and is 0 when it is no number', () => {
    expect(places(fit('x="10mm" y="9"').svg)[0]).toBe('10mm');
    expect(places(fit('x="1e400" y="9"').svg)[0]).toBe('0');
    expect(places(fit('x="25%" y="9"').svg)[0]).toBe('25%');
    expect(places(fit('x="here" y="9"').svg)[0]).toBe('0');
  });
  it('is read with spaces around its equals sign and in single quotes', () => {
    for (const x of ['x = "180"', "x= '180'", 'x\n="180"']) expect(places(fit(`${x} y="9"`).svg)[0], x).toBe('180');
    // (a list of places, or a shift, written that way is still left to resvg)
    expect(places(fit('x = "1 2 3" y="9"').svg)).toEqual([]);
    expect(places(fit('x="1" dx = "4" y="9"').svg)).toEqual([]);
  });
});

describe('a text\'s attributes in a command-line PNG', () => {
  it('name a font once, whichever quotes the file has them in', () => {
    for (const f of ["font-family='Times New Roman'", 'font-family = "Times New Roman"']) for (const body of ['abc', MIXED]) {
      const t = text(fit(`x="1" y="9" ${f}`, body).svg);
      expect(t.getAttribute('font-family')).toMatch(/^Chemweave (tinos|noto)/);
    }
    // (and bold and italic, which choose the font file)
    const names = (a: string) => fit(`x="1" y="9" font-family="Arial" ${a}`, 'abc').fonts.length;
    expect(names("font-weight='bold'")).toBe(names('font-weight="bold"'));
  });
  it('have only an anchor SVG knows', () => {
    // (SVG 1.1, 10.9.1: start, middle or end)
    for (const a of [`text-anchor='mid"dle'`, `style='text-anchor:"x'`]) expect(['start', 'middle', 'end']).toContain(text(fit(`x="1" y="9" direction="rtl" ${a}`, 'abc').svg).getAttribute('text-anchor'));
  });
});
