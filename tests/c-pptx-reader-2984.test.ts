// @vitest-environment jsdom
//
// The PowerPoint reader and writer, January 2027 (coordinators #2984). Every file here is saved by this
// program in the test itself and then changed as PowerPoint or a damaged file would have it; the lengths
// and percentages are those of ECMA-376 Part 1 (20.1.10.66 ST_TextMargin, 20.1.10.63 ST_TextIndent,
// 20.1.10.46 ST_PositiveFixedPercentage, 20.1.10.19 ST_Coordinate). Nothing in it was made by PowerPoint.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Shape } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Deck } from '../src/deck/deck';
import { MAX_TEXT_MARGIN } from '../src/io/ooxml';
import { ITEM_TOO_LARGE_NOTE } from '../src/io/picture-note';

// (the same values as the code's, written out here, so that the tests say what PowerPoint takes)
const MARGIN = 51206400, COORD = 27273042316900, TOO_LARGE = 'An item too large for any length PowerPoint reads was left out.';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const S1 = 'ppt/slides/slide1.xml';
const opts = (notes: string[] = []): PptxOptions => ({ async picture() { return null; }, async svgToPng() { return PNG; }, notes } as PptxOptions);
const SVG = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30"><text x="0" y="20">E=mc2</text></svg>')}`;
/** A one-slide deck of what `make` puts in it. */
const saved = (make: (d: Doc) => void, notes?: string[]): Promise<Uint8Array> => {
  const d = new Doc();
  d.bulk(() => make(d));
  return writePptx({ size: Deck.blank(new Doc()).size, master: Deck.blank(new Doc()).master, slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as DeckData, opts(notes));
};
/** The slide as it opens again. */
const opened = (bytes: Uint8Array): Doc => {
  const got = readPptx(bytes);
  const back = new Doc();
  back.style = { ...got.master.drawing };
  back.restoreContents(got.slides[0].contents);
  return back;
};
const slideXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)[S1]);
const numbers = (xml: string, attr: string) => [...xml.matchAll(new RegExp(`${attr}="(-?\\d+)"`, 'g'))].map((m) => Number(m[1]));

// The SVG PowerPoint shows and the picture beside it are both saved with a drawing's print, so that
// what was saved is used only while PowerPoint still shows those pictures (Change Picture there).
describe('a picture replaced in PowerPoint', () => {
  const equation = (d: Doc) => { d.addShape({ kind: 'picture', x1: 40, y1: 40, x2: 100, y2: 70, src: SVG, px: { w: 60, h: 30 }, crop: { l: 0.1, t: 0, r: 0, b: 0 }, math: { tex: 'E=mc^2', size: 18 } } as never as Shape); };
  const maths = (bytes: Uint8Array) => [...opened(bytes).shapes.values()].map((s) => !!s.math);

  it('keeps a cropped equation while both its pictures are the ones saved with it', async () => {
    expect(maths(await saved(equation))).toEqual([true]);
  });

  it('lets it go when the SVG is replaced and the picture beside it is not', async () => {
    const files = unzipSync(await saved(equation));
    const svg = Object.keys(files).find((k) => /^ppt\/media\/.*\.svg$/.test(k))!;
    files[svg] = strToU8('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30"><text x="0" y="20">a picture of something else</text></svg>');
    expect(maths(zipSync(files))).toEqual([false]);
  });

  it('lets it go when the picture beside the SVG is replaced', async () => {
    const files = unzipSync(await saved(equation));
    const png = Object.keys(files).find((k) => /^ppt\/media\/.*\.png$/.test(k))!;
    files[png] = new Uint8Array([...PNG, 1, 2, 3]);
    expect(maths(zipSync(files))).toEqual([false]);
  });
});

describe('lengths and percentages PowerPoint reads', () => {
  it('writes a paragraph margin and indent no larger than PowerPoint takes', async () => {
    // (the code's own constants are named here too, so a rename does not quietly stop these tests)
    expect([MAX_TEXT_MARGIN, ITEM_TOO_LARGE_NOTE]).toEqual([MARGIN, TOO_LARGE]);
    const xml = slideXml(await saved((d) => {
      d.addCaption({ x: 40, y: 40, wrap: 300, runs: [{ text: 'Indented' }], paras: [{ indent: 1e9 }] } as never);
    }));
    for (const v of numbers(xml, 'marL')) expect(v).toBeLessThanOrEqual(MARGIN);
    for (const v of numbers(xml, 'marL')) expect(v).toBeGreaterThanOrEqual(0);
    for (const v of numbers(xml, 'indent')) expect(Math.abs(v)).toBeLessThanOrEqual(MARGIN);
  });

  it('writes how solid a color is as a percentage in range', async () => {
    const xml = slideXml(await saved((d) => {
      d.addShape({ kind: 'geo', geo: 'rect', x1: 20, y1: 20, x2: 120, y2: 80, color: '#000000', filled: true, fillColor: '#ff0000', transparency: -3 } as never as Shape);
      d.addShape({ kind: 'geo', geo: 'rect', x1: 150, y1: 20, x2: 250, y2: 80, color: '#000000', filled: true, fillColor: '#00ff00', transparency: 7 } as never as Shape);
    }));
    const alphas = numbers(xml, 'val').concat(numbers(xml, 'amt'));
    for (const v of [...xml.matchAll(/<a:alpha val="(-?\d+)"/g)].map((m) => Number(m[1]))) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100000);
    }
    expect(alphas.length).toBeGreaterThan(0);
  });
});

// 20.1.10.19 ST_Coordinate: a length PowerPoint reads is at most 27,273,042,316,900 EMU, and a file
// with a longer one is refused whole, so an item that large is left out as a picture that large is
describe('an item too large for any length PowerPoint reads', () => {
  const HUGE = 1e10;

  it('leaves out a shape that large and says so, and saves the rest', async () => {
    const notes: string[] = [];
    const xml = slideXml(await saved((d) => {
      d.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: HUGE, y2: HUGE, color: '#ff0000', filled: true, fillColor: '#ff0000' } as never as Shape);
      d.addShape({ kind: 'geo', geo: 'rect', x1: 20, y1: 20, x2: 120, y2: 80, color: '#00ff00', filled: true, fillColor: '#00ff00' } as never as Shape);
    }, notes));
    expect(notes).toContain(TOO_LARGE);
    expect(xml).toContain('00FF00');
    expect(xml).not.toContain('FF0000');
    for (const v of numbers(xml, 'cx').concat(numbers(xml, 'cy'), numbers(xml, 'x'), numbers(xml, 'y'))) expect(Math.abs(v)).toBeLessThanOrEqual(COORD);
  });

  it('leaves out text that large and says so', async () => {
    const notes: string[] = [];
    const xml = slideXml(await saved((d) => {
      d.addCaption({ x: HUGE, y: HUGE, wrap: 300, runs: [{ text: 'Far away' }] } as never);
      d.addCaption({ x: 40, y: 40, wrap: 300, runs: [{ text: 'On the slide' }] } as never);
    }, notes));
    expect(notes).toContain(TOO_LARGE);
    expect(xml).toContain('On the slide');
    expect(xml).not.toContain('Far away');
  });

  it('writes both where they fit', async () => {
    const notes: string[] = [];
    const xml = slideXml(await saved((d) => {
      d.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 100, y2: 100, color: '#ff0000', filled: true, fillColor: '#ff0000' } as never as Shape);
      d.addCaption({ x: 40, y: 40, wrap: 300, runs: [{ text: 'On the slide' }] } as never);
    }, notes));
    expect(notes).not.toContain(TOO_LARGE);
    expect(xml).toContain('On the slide');
    expect(xml).toContain('FF0000');
  });
});
