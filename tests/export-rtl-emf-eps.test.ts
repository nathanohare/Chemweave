// Right-to-left text (Hebrew, Arabic) in EMF and EPS pictures, as the screen, the SVG and the PDF have it.
// The order a line's letters are seen in comes from the Unicode Bidirectional Algorithm (UAX #9,
// https://www.unicode.org/reports/tr9/): a right-to-left word reads from the right, a number keeps its
// order (rules W2, N1, L2), and spaces and punctuation at the end of a right-to-left piece take the
// piece's direction (N1, N2, with the paragraph's direction at its ends). EMF's ExtTextOut takes the
// letters in the order they are written and Windows orders them (MS-EMF 2.1.11: ETO_RTLREADING 0x80 is
// a piece that runs right to left); EPS's show draws them in the order given.
// "shalom" (U+05E9 U+05DC U+05D5 U+05DD) is a plain Hebrew word; the other text is made up.

import { describe, it, expect } from 'vitest';
import type { Item } from '../src/render/vector';
import { itemsToEmf } from '../src/render/emf';
import { emfToSvg } from '../src/render/emf-read';
import { itemsToEps } from '../src/render/eps';

const BOX = { x1: 0, y1: 0, x2: 200, y2: 100 };
const WORD = 'שלום';
const text = (t: string, rtl: boolean, widths = [...t].map(() => 6)): Item => ({ kind: 'text', text: t, x: 10, y: 20, size: 12, family: 'Arial', bold: false, italic: false, color: '#000000', widths, ...(rtl ? { rtl: true } : {}) });

/** The options of each ExtTextOutW record (type 84) of an EMF, and its letters. */
function textRecords(emf: Uint8Array): { options: number; text: string }[] {
  const dv = new DataView(emf.buffer, emf.byteOffset, emf.byteLength);
  const out: { options: number; text: string }[] = [];
  for (let o = 0; o + 8 <= emf.length;) {
    const type = dv.getUint32(o, true), size = dv.getUint32(o + 4, true);
    if (type === 84) {
      const n = dv.getUint32(o + 44, true), off = dv.getUint32(o + 48, true);
      let t = '';
      for (let i = 0; i < n; i++) t += String.fromCharCode(dv.getUint16(o + off + i * 2, true));
      out.push({ options: dv.getUint32(o + 52, true), text: t });
    }
    if (type === 14 || size < 8) break;
    o += size;
  }
  return out;
}

describe('right-to-left text in an EMF picture', () => {
  it('marks a right-to-left piece to run right to left, its letters in the order they are written', () => {
    const recs = textRecords(itemsToEmf([text(`${WORD} 123`, true), text('NaCl', false)], BOX));
    expect(recs).toEqual([{ options: 0x80, text: `${WORD} 123` }, { options: 0, text: 'NaCl' }]);
  });

  it('is shown here in the order Windows shows it: the word read from the right, the number in its order', () => {
    const svg = emfToSvg(itemsToEmf([text(`${WORD} 123`, true)], BOX))!.svg;
    const el = /<text[^>]*>([^<]*)<\/text>/.exec(svg)!;
    // (from the left: 123, a space, then the word's letters last to first; each letter placed by itself)
    expect(el[1]).toBe(`123 ${[...WORD].reverse().join('')}`);
    expect(el[0]).toContain('unicode-bidi="bidi-override"');
  });

  it('puts the end punctuation of a right-to-left piece on its left, as the screen does', () => {
    const svg = emfToSvg(itemsToEmf([text('NaCl!', true)], BOX))!.svg;
    expect(/<text[^>]*>([^<]*)<\/text>/.exec(svg)![1]).toBe('!NaCl');
  });

  it('leaves left-to-right text as it was', () => {
    const svg = emfToSvg(itemsToEmf([text('NaCl (aq)', false)], BOX))!.svg;
    const el = /<text[^>]*>([^<]*)<\/text>/.exec(svg)!;
    expect(el[1]).toBe('NaCl (aq)');
    expect(el[0]).not.toContain('bidi-override');
  });
});

describe('right-to-left text in an EPS picture', () => {
  const noImage = async () => null;
  it('draws the letters of a right-to-left piece in the order they are seen', async () => {
    // (the "!" 4 wide and the letters 6: the letters start after the "!")
    const eps = await itemsToEps([text('NaCl!', true, [6, 6, 6, 6, 4])], BOX, noImage);
    expect(eps).toContain('0 0 m (!NaCl) show');
  });

  it('turns a Hebrew word round, the number kept in its order', async () => {
    // (EPS's Western fonts have no Hebrew letters: each shows as "?", in its place)
    const eps = await itemsToEps([text(`${WORD} 123`, true)], BOX, noImage);
    expect(eps).toContain('0 0 m (123 ????) show');
  });

  it('leaves left-to-right text as it was', async () => {
    const eps = await itemsToEps([text('NaCl!', false)], BOX, noImage);
    expect(eps).toContain('0 0 m (NaCl!) show');
  });
});
