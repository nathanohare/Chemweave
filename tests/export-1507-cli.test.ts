// @vitest-environment node
// Export batch 1507: right-to-left text and accents in the command line's PNG pictures. resvg reads neither
// `direction` nor `unicode-bidi`, so Hebrew came out back to front, or on the wrong side of its place.
import { describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { svgPng } from '../src/cli/png';
import { fitFonts } from '../src/cli/png-fonts';
import { visualText } from '../src/text/bidi';

/** An 8-bit PNG's pixels as RGBA (PNG, sections 9 and 11.2.2: rows filtered with one of five filters). */
function decode(png: Uint8Array): { w: number; rgba: Uint8Array } {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength), parts: Uint8Array[] = [];
  const w = v.getUint32(16), h = v.getUint32(20), n = png[25] === 6 ? 4 : 3;
  for (let at = 8; at < png.length; at += 12 + v.getUint32(at)) if (v.getUint32(at + 4) === 0x49444154) parts.push(png.subarray(at + 8, at + 8 + v.getUint32(at)));
  const raw = inflateSync(Buffer.concat(parts)), row = w * n, out = new Uint8Array(row * h), rgba = new Uint8Array(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const a = i >= n ? out[y * row + i - n] : 0, b = y ? out[(y - 1) * row + i] : 0, c = i >= n && y ? out[(y - 1) * row + i - n] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      out[y * row + i] = raw[y * (row + 1) + 1 + i] + (f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0);
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < n; k++) rgba[(y * w + x) * 4 + k] = out[y * row + x * n + k];
  }
  return { w, rgba };
}

const W = 400, H = 60;
const TEXT = 'אבגד (12) ABC';
/** The columns with ink in them, first and last, and the picture's pixels, of a text at x = 200. */
async function drawn(attrs: string, body: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#ffffff"/><text x="200" y="40" font-size="24" font-family="Arial" ${attrs}>${body}</text></svg>`;
  const { w, rgba } = decode(await svgPng(svg, W));
  let first = Infinity, last = -1;
  for (let i = 0; i < rgba.length; i += 4) if (rgba[i] < 128) { const x = (i / 4) % w; first = Math.min(first, x); last = Math.max(last, x); }
  return { first, last, rgba };
}
/** Two pictures the same but for a few edge pixels (letters placed a fraction of a pixel apart). */
const alike = (a: Uint8Array, b: Uint8Array) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 128) n++; return n < 20; };

describe('Hebrew in a command-line PNG', () => {
  it('reads as in the app where the letters are given in the order they are seen', async () => {
    // (as render/svg.ts writes a right-to-left piece; the word alone, which resvg orders rightly by itself, is the reference)
    const word = 'אבגד', seen = visualText(word, [...word].map(() => 1), true).text;
    const want = await drawn('', word);
    const got = await drawn('direction="ltr" unicode-bidi="bidi-override"', seen);
    expect(alike(got.rgba, want.rgba)).toBe(true);
    // (and the letters back to front would not pass)
    expect(alike((await drawn('', [...word].reverse().join(''))).rgba, want.rgba)).toBe(false);
  });
  it('starts at the anchor a right-to-left text has, its number and Latin in their places', async () => {
    // (SVG 1.1, 10.9.1: with direction rtl, "end" is the text's left edge and "start" its right one; the order is UAX #9's)
    const seen = visualText(TEXT, [...TEXT].map(() => 1), true).text;
    const want = await drawn('direction="ltr" unicode-bidi="bidi-override"', seen);
    const end = await drawn('text-anchor="end" direction="rtl"', TEXT);
    expect(alike(end.rgba, want.rgba)).toBe(true);
    expect(end.first).toBeGreaterThanOrEqual(198);
    expect((await drawn('direction="rtl"', TEXT)).last).toBeLessThanOrEqual(202);
    const mid = await drawn('text-anchor="middle" direction="rtl"', TEXT);
    expect(Math.abs((mid.first + mid.last) / 2 - 200)).toBeLessThan(6);
  });
  it('leaves a text with a place for each letter as it is', async () => {
    const xs = [200, 220, 240, 260].join(' ');
    const at = async (attrs: string) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#ffffff"/><text x="${xs}" y="40" font-size="24" font-family="Arial" ${attrs}>דגבא</text></svg>`;
      return decode(await svgPng(svg, W)).rgba;
    };
    expect(alike(await at('direction="ltr" unicode-bidi="bidi-override"'), await at(''))).toBe(true);
  });
});

describe('accents in a command-line PNG that the font lacks', () => {
  const fit = (t: string) => fitFonts(`<svg xmlns="http://www.w3.org/2000/svg"><text x="0" y="9" font-size="9" font-family="Arial">${t}</text></svg>`);
  const runs = (svg: string) => [...svg.matchAll(/<tspan [^>]*>([^<]*)<\/tspan>/g)].map((m) => m[1]);
  it('are said to be missing when no font has them, not drawn as an empty box without a word', () => {
    // (U+20D7, the arrow over a vector's letter: none of the bundled fonts has it)
    expect(fit('v\u20D7').missing).toEqual(['\u20D7']);
    expect(fit('\u20D7').missing).toEqual(['\u20D7']);
    expect(fit('v\u20D7'.repeat(3)).missing).toEqual(['\u20D7']);
  });
  it('stay in the letter\'s font when it has them, and spaces, joiners and variation selectors are never missing', () => {
    const got = fit('e\u0301 x\u200D\uFE0F');
    expect(got.missing).toEqual([]);
    expect(runs(got.svg)).toEqual([]);
  });
});
