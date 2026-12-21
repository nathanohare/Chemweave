// Export batch 1507: Windows metafiles read (rectangles and text that were left out, the right part of a bitmap, the
// header, a metafile inside an EMF+ picture), EPS hyphens, and gradients, shadows and sharp corners the same in an
// exported picture as on screen; notes pages with long text without spaces.
import { describe, expect, it } from 'vitest';
import { unzlibSync } from 'fflate';
import { Doc, type Shape } from '../src/model';
import { notesLines } from '../src/deck/notes-pages';
import { setIconData } from '../src/design/icons';
import { emfToSvg } from '../src/render/emf-read';
import { itemsToEps } from '../src/render/eps';
import { recordPicture, pictureSvg } from '../src/render/picture';
import { flatten, parseColor, VectorContext, type Item } from '../src/render/vector';

// ---------------------------------------------------------------- metafiles built here

const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of p) { o.set(x, at); at += x.length; } return o; };
const ints = (...v: number[]) => { const b = new DataView(new ArrayBuffer(v.length * 4)); v.forEach((x, i) => b.setInt32(i * 4, x | 0, true)); return new Uint8Array(b.buffer); };
const floats = (...v: number[]) => { const b = new DataView(new ArrayBuffer(v.length * 4)); v.forEach((x, i) => b.setFloat32(i * 4, x, true)); return new Uint8Array(b.buffer); };
const utf16 = (t: string) => { const b = new DataView(new ArrayBuffer(Math.ceil(t.length / 2) * 4)); for (let i = 0; i < t.length; i++) b.setUint16(i * 2, t.charCodeAt(i), true); return new Uint8Array(b.buffer); };
/** A record ([MS-EMF] 2.3): type, size, then its data, padded to 4 bytes. */
const rec = (type: number, ...data: Uint8Array[]) => { const d = cat(...data), pad = new Uint8Array((4 - (d.length % 4)) % 4); return cat(ints(type, 8 + d.length + pad.length), d, pad); };
/** A header ([MS-EMF] 2.3.4.2) for a 10 × 5 mm picture, `at` hundredths of a millimeter from the corner, on a device of 100 pixels a millimeter, so one unit of its frame is one pixel. `tail`: what follows the 88 bytes. */
const header = (tail: Uint8Array, at = [0, 0], nDescription = 0, offDescription = 0) => cat(
  ints(1, 88 + tail.length, at[0], at[1], at[0] + 999, at[1] + 499, at[0], at[1], at[0] + 1000, at[1] + 500, 0x464d4520, 0x10000, 0, 0, 0, nDescription, offDescription, 0, 10000, 10000, 100, 100), tail);
const EOF = rec(14, ints(0, 16, 20));
const emf = (...recs: Uint8Array[]) => cat(header(ints(0, 0, 0, 100000, 100000)), ...recs, EOF);
/** An EmrText object ([MS-EMF] 2.2.5): where, how many characters, where they are, options, rectangle, advances. */
const emrText = (x: number, y: number, n: number, off: number, options: number, rect = [0, 0, -1, -1], offDx = 0) => ints(x, y, n, off, options, ...rect, offDx);
const extText = (n: number, options: number, rect: number[], text = '') => rec(84, ints(0, 0, 0, 0, 1, 0, 0), emrText(20, 30, n, 76, options, rect), utf16(text));
const shown = (svg: string) => [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

/** The red, green and blue of a PNG made here (rgbaToPng: no filter, 8 bits RGBA), pixel by pixel. */
function pngColors(href: string): string[] {
  const png = Uint8Array.from(atob(href.split(',')[1]), (c) => c.charCodeAt(0)), dv = new DataView(png.buffer);
  const w = dv.getUint32(16), h = dv.getUint32(20), raw = unzlibSync(png.subarray(41, 41 + dv.getUint32(33)));
  return Array.from({ length: w * h }, (_, i) => { const p = Math.floor(i / w) * (w * 4 + 1) + 1 + (i % w) * 4; return `${raw[p]},${raw[p + 1]},${raw[p + 2]}`; });
}
const bmiHeader = (w: number, h: number, bpp: number) => ints(40, w, h, 1 | (bpp << 16), 0, 0, 0, 0, 0, 0);

describe('EMF: a solid rectangle drawn as a text record', () => {
  const red = rec(25, ints(0x0000ff)); // SetBkColor
  it('is filled when the record has no characters', () => {
    expect(emfToSvg(emf(red, extText(0, 0x2, [10, 20, 110, 70])))?.svg).toContain('d="M10 20L110 20L110 70L10 70Z" fill="#ff0000"');
  });
  it('is filled under text given as glyph numbers, which are not drawn', () => {
    const svg = emfToSvg(emf(red, extText(2, 0x12, [10, 20, 110, 70], 'ab')))!.svg;
    expect(svg).toContain('d="M10 20L110 20L110 70L10 70Z" fill="#ff0000"');
    expect(shown(svg)).toEqual([]);
  });
  it('is not drawn when it is not opaque, or its rectangle is empty', () => {
    expect(emfToSvg(emf(red, extText(0, 0, [10, 20, 110, 70])))).toBeNull();
    expect(emfToSvg(emf(red, extText(0, 0x2, [10, 20, 10, 70])))).toBeNull();
  });
});

describe('EMF: which rows of a bitmap a record draws', () => {
  // 1 × 4 pixels, 24 bits, bottom row first: from the top red, green, blue, white (blue, green, red order, rows padded to 4 bytes)
  const bits = new Uint8Array([255, 255, 255, 0, 255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0]);
  const blt = (type: number, sy: number, rows: number) => {
    const at = type === 76 ? 100 : 108;
    return rec(type, ints(0, 0, 9, 9, 0, 0, 1, rows, type === 114 ? 0x00ff0000 : 0xcc0020, 0, sy), floats(1, 0, 0, 1, 0, 0), ints(0, 0, at, 40, at + 40, bits.length, ...(type === 76 ? [] : [1, rows])), bmiHeader(1, 4, 24), bits);
  };
  const colors = (r: Uint8Array) => pngColors(/href="([^"]*)"/.exec(emfToSvg(emf(r))!.svg)![1]);
  it.each([['BitBlt', 76], ['StretchBlt', 77], ['AlphaBlend', 114]])('%s counts them from the top', (_name, type) => {
    expect(colors(blt(type, 0, 2))).toEqual(['255,0,0', '0,255,0']);
    expect(colors(blt(type, 2, 1))).toEqual(['0,0,255']);
  });
  it('StretchDIBits still counts a bottom-up bitmap\'s from the bottom', () => {
    const r = rec(81, ints(0, 0, 9, 9, 0, 0, 0, 0, 1, 1, 80, 40, 120, bits.length, 0, 0xcc0020, 1, 1), bmiHeader(1, 4, 24), bits);
    expect(colors(r)).toEqual(['255,255,255']);
  });
});

describe('EMF: the header\'s description', () => {
  const box = rec(43, ints(0, 0, 100, 100));
  it('is not read as the size of the device', () => {
    const words = 'Origin\0A line chart\0\0';
    const r = emfToSvg(cat(header(utf16(words), [0, 0], words.length, 88), box, EOF))!;
    // 10 mm wide at 100 pixels a millimeter
    expect(r.svg).toContain('viewBox="0 0 1000 500"');
    expect(r.w).toBeCloseTo((10 / 25.4) * 72, 2);
  });
  it('after a full header leaves the device\'s size in micrometers read', () => {
    const words = 'Origin\0A line chart\0\0';
    // (100,000 × 50,000 micrometers: twice as many pixels a millimeter down as the size in millimeters says)
    const r = emfToSvg(cat(header(cat(ints(0, 0, 0, 100000, 50000), utf16(words)), [0, 0], words.length, 108), box, EOF))!;
    expect(r.svg).toContain('viewBox="0 0 1000 1000"');
  });
  it('that points outside the record is ignored', () => {
    const r = emfToSvg(cat(header(ints(0, 0, 0, 100000, 100000), [0, 0], 0x7fffffff, 90), box, EOF))!;
    expect(r.svg).toContain('viewBox="0 0 1000 500"');
  });
});

describe('EMF: short and several texts in one record', () => {
  // EMR_SMALLTEXTOUT ([MS-EMF] 2.3.5.37): x, y, characters, options, graphics mode, scales, then a rectangle unless ETO_NO_RECT (0x100), then the text
  const small = (n: number, options: number, ...rest: Uint8Array[]) => rec(108, ints(20, 30, n, options, 1, 0, 0), ...rest);
  it('draws an EMR_SMALLTEXTOUT record, its characters one or two bytes each, with and without a rectangle', () => {
    expect(shown(emfToSvg(emf(small(3, 0x100, utf16('δ 7'))))!.svg)).toEqual(['δ 7']);
    expect(shown(emfToSvg(emf(small(3, 0x300, new Uint8Array([0x70, 0x70, 0x6d]))))!.svg)).toEqual(['ppm']);
    const svg = emfToSvg(emf(rec(25, ints(0x0000ff)), small(3, 0x202, ints(10, 20, 110, 70), new Uint8Array([0x70, 0x70, 0x6d]))))!.svg;
    expect(shown(svg)).toEqual(['ppm']);
    expect(svg).toContain('d="M10 20L110 20L110 70L10 70Z" fill="#ff0000"');
    expect(svg).toContain('translate(20 30)');
  });
  it('draws every text of a POLYTEXTOUT record', () => {
    // two EmrText objects after the 40 bytes before them, their strings after those
    const poly = (type: number, text: (t: string) => Uint8Array, second: number) => rec(type, ints(0, 0, 0, 0, 1, 0, 0, 2), emrText(20, 30, 2, 120, 0), emrText(20, 60, 2, second, 0), text('ab'), text('cd'));
    expect(shown(emfToSvg(emf(poly(97, utf16, 124)))!.svg)).toEqual(['ab', 'cd']);
    expect(shown(emfToSvg(emf(poly(96, (t) => new Uint8Array([...t].map((c) => c.charCodeAt(0))), 122)))!.svg)).toEqual(['ab', 'cd']);
  });
  it('leaves out a damaged record without losing the rest of the picture', () => {
    const line = rec(43, ints(0, 0, 100, 100));
    for (const bad of [rec(108, ints(1)), small(0x7fffffff, 0x100), small(4, 0), rec(97, ints(0, 0, 0, 0, 1, 0, 0, 0x7fffffff)), rec(97)]) expect(emfToSvg(emf(bad, line))?.svg).toContain('M0 0L100 0L100 100L0 100Z');
  });
  it('does not copy one long string for thousands of texts that all name it', () => {
    const n = 2000, long = 'x'.repeat(20000), at = 40 + n * 40;
    const r = rec(97, ints(0, 0, 0, 0, 1, 0, 0, n), ...Array.from({ length: n }, () => emrText(0, 0, long.length, at, 0)), utf16(long));
    expect(emfToSvg(emf(r))!.svg.length).toBeLessThan(1e6);
  });
});

describe('EMF+: a metafile inside a picture', () => {
  const plus = (type: number, flags: number, d: Uint8Array) => cat(ints(type | (flags << 16), 12 + d.length, d.length), d);
  const nested = (at: number[], src: number[]) => {
    const inner = cat(header(ints(0, 0, 0, 100000, 100000), at), rec(43, ints(at[0], at[1], at[0] + 100, at[1] + 100)), EOF);
    // an Object record holding a metafile (type 2, EMF), drawn by DrawImage from `src` (in pixels) to 200 × 100 at (10, 20)
    const image = cat(ints(0xdbc01002, 2, 3, inner.length), inner);
    const stream = cat(plus(0x4001, 1, ints(0xdbc01002, 1, 96, 96)), plus(0x4008, 0x0501, image), plus(0x401a, 1, cat(ints(0, 2), floats(...src, 10, 20, 200, 100))), plus(0x4002, 0, new Uint8Array(0)));
    return emfToSvg(emf(rec(70, ints(stream.length + 4, 0x2b464d45), stream)))!.svg;
  };
  it('fills its place, whole, when all of its pixels are drawn', () => {
    const svg = nested([0, 0], [0, 0, 1000, 500]);
    expect(svg).toContain('<g transform="matrix(0.2 0 0 0.2 10 20)">');
    expect(svg).toMatch(/<image width="1000" height="500"/);
  });
  it('starts where its own area starts', () => {
    const svg = nested([300, 200], [300, 200, 1000, 500]);
    expect(svg).toContain('<g transform="matrix(0.2 0 0 0.2 -50 -20)">');
    expect(svg).toMatch(/<image x="300" y="200" width="1000" height="500"/);
    // no source rectangle: the whole of it
    expect(nested([300, 200], [0, 0, 0, 0])).toBe(svg);
  });
});

// ---------------------------------------------------------------- EPS

describe('EPS: hyphens', () => {
  it('are hyphens in the fonts\' encoding, not the minus sign ISOLatin1Encoding has at their code', async () => {
    const it0: Item = { kind: 'text', text: 'tert-butyl', x: 0, y: 10, size: 10, family: 'Arial', bold: false, italic: false, color: '#000000', widths: Array(10).fill(5) };
    const eps = await itemsToEps([it0], { x1: 0, y1: 0, x2: 60, y2: 20 }, async () => null);
    // (PostScript Language Reference, third edition, Appendix E: ISOLatin1Encoding has minus at octal 055, hyphen at 255)
    expect(eps).toContain('dup 45 /hyphen put');
    expect(eps).toContain('(tert-butyl) show');
  });
});

// ---------------------------------------------------------------- exported pictures as on screen

function record(...shapes: Partial<Shape>[]) {
  const doc = new Doc();
  doc.bulk(() => { for (const s of shapes) doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 160, y2: 60, ...s } as Omit<Shape, 'id'>); });
  return recordPicture(doc)!;
}
/** The color of the last fill over a point, by the non-zero winding rule; null: none. */
function colorAt(items: Item[], x: number, y: number): { r: number; g: number; b: number } | null {
  let got: string | null = null;
  for (const it of items) {
    if (it.kind !== 'path' || !it.fill) continue;
    let wind = 0;
    for (const { pts } of flatten(it.segs)) pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      if ((p.y > y) !== (q.y > y) && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) wind += q.y > p.y ? 1 : -1;
    });
    if (wind) got = it.fill;
  }
  return got ? parseColor(got) : null;
}
const gradient = { filled: true, fill: 'gradient' as const, fillColor: '#000000', fill2: '#ffffff', color: '#000000' };
/** How far along a black to white gradient a point's color is, 0 to 1. */
const along = (items: Item[], x: number, y: number) => colorAt(items, x, y)!.r / 255;

describe('gradient fills in an exported picture run as on screen', () => {
  it('a radial one is round on a wide shape, from its middle to its corners', () => {
    const { items } = record({ ...gradient, gradRadial: true });
    const r = Math.hypot(160, 60) / 2;
    for (const [x, y] of [[80, 3], [80, 57], [20, 30], [3, 30], [140, 50]]) expect(Math.abs(along(items, x, y) - Math.hypot(x - 80, y - 30) / r)).toBeLessThan(0.035);
  });
  it('a shaded oval is lightest at its upper left', () => {
    const { items } = record({ kind: 'oval', filled: true, fill: 'shaded', fillColor: '#000000', color: '#000000' });
    const light = (x: number, y: number) => colorAt(items, x, y)!.r;
    // (the canvas's gradient between two circles: at a share t of the way the circle about focus + t · (middle - focus), radius t · 96)
    const share = (x: number, y: number) => { let t = 0; while (t < 1 && Math.hypot(x - (56 + 24 * t), y - (18 + 12 * t)) > 96 * t) t += 0.001; return t; };
    const top = light(56, 18);
    expect(top).toBeGreaterThan(200);
    for (const [x, y] of [[80, 30], [10, 30], [150, 30], [80, 55]]) expect(Math.abs(light(x, y) / top - (1 - share(x, y)))).toBeLessThan(0.05);
  });
  it('a straight one runs across the shape\'s box, not the part of it an oval fills', () => {
    const { items } = record({ ...gradient, kind: 'oval', gradAngle: 45 });
    // (from corner to corner of the box along 45 degrees: (160 + 60) · cos 45° long)
    for (const [x, y] of [[25, 14], [80, 30], [135, 46]]) expect(Math.abs(along(items, x, y) - (x + y) / 220)).toBeLessThan(0.03);
  });
  it('a see-through radial one has one ring over each point', () => {
    const { items } = record({ ...gradient, gradRadial: true, transparency: 0.5 });
    const over = (x: number, y: number) => items.filter((it) => it.kind === 'path' && it.fill && colorAt([it], x, y)).length;
    for (const [x, y] of [[80.3, 30.2], [21.3, 11.7], [4.1, 57.3]]) expect(over(x, y)).toBe(1);
  });
  it('a shape of no height is no error', () => {
    expect(() => record({ ...gradient, y2: 0 }, { ...gradient, gradRadial: true, x2: 0, y2: 0 })).not.toThrow();
  });
});

describe('a gradient fill of a hollow shape', () => {
  it('leaves its hole empty in an exported picture', () => {
    // a ring: a circle of radius 12 with a hole of radius 5, on the icons' 24 × 24 grid
    setIconData({ set: 'x', version: '1', groups: ['Other'], icons: [['ring-1507', [0], '', 'M12 0A12 12 0 0 0 12 24A12 12 0 0 0 12 0ZM12 7A5 5 0 0 1 12 17A5 5 0 0 1 12 7Z']] } as unknown as Parameters<typeof setIconData>[0]);
    for (const how of [{ gradAngle: 0 }, { gradRadial: true }, { gradRadial: true, transparency: 0.5 }]) {
      const { items } = record({ ...gradient, ...how, kind: 'geo', geo: 'icon:ring-1507', x2: 96, y2: 96 });
      expect(colorAt(items, 48, 48)).toBeNull();
      expect(colorAt(items, 48, 12)).not.toBeNull();
    }
  });
});

describe('a picture\'s shadow in an exported picture', () => {
  const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  it.each<[string, Partial<Shape>]>([['level', {}], ['turned half round', { rot: 180 }], ['turned', { rot: 30 }], ['flipped', { flipH: true }], ['flipped up and down', { flipV: true }], ['flipped and turned', { flipH: true, flipV: true, rot: 75 }]])('falls down and to the right: %s', (_name, how) => {
    const { items } = record({ kind: 'picture', src, px: { w: 1, h: 1 }, look: { shadow: 'hard' }, ...how });
    const shadow = items.find((it) => it.kind === 'path' && it.fill)!;
    const pts = shadow.kind === 'path' ? flatten(shadow.segs)[0].pts : [];
    const mid = (k: 'x' | 'y') => { const v = pts.map((p) => p[k]); return (Math.min(...v) + Math.max(...v)) / 2; };
    // (the picture's middle is at 80, 30)
    expect(mid('x') - 80).toBeGreaterThan(1);
    expect(mid('y') - 30).toBeCloseTo(mid('x') - 80, 6);
  });
});

describe('sharp corners in an SVG file', () => {
  it('an open arrowhead\'s point keeps the canvas\'s limit, not SVG\'s lower one', () => {
    const doc = new Doc();
    doc.bulk(() => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 60, y: 0 }, headType: 'angle', headStyle: 'full', tailStyle: 'none', headLength: 12, headWidth: 3, line: 'plain' } as Parameters<Doc['addArrow']>[0]));
    const svg = pictureSvg(recordPicture(doc)!);
    // (a canvas's miterLimit is 10 unless set, SVG's stroke-miterlimit 4: HTML Standard, 4.12.5.1.2; SVG 1.1, 11.4)
    const mitered = svg.match(/<path [^>]*stroke-linejoin="miter"[^>]*>/g)!;
    expect(mitered.length).toBeGreaterThan(0);
    for (const p of mitered) expect(p).toContain('stroke-miterlimit="10"');
  });
  it('a limit set for drawing goes with the line, until restored, and an impossible one is ignored', () => {
    const ctx = new VectorContext();
    const line = () => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(9, 0); ctx.stroke(); };
    ctx.save(); ctx.miterLimit = 4; ctx.miterLimit = NaN; ctx.miterLimit = 0; line(); ctx.restore(); line();
    expect(ctx.items.map((it) => (it.kind === 'path' ? it.stroke?.miter ?? 10 : null))).toEqual([4, 10]);
  });
});

// ---------------------------------------------------------------- notes pages

describe('long text without spaces on a notes page', () => {
  const box = { x: 0, y: 0, w: 60, h: 500 };
  const measure = (s: string, size: number) => s.length * size * 0.5; // 12 letters of 10 points to a line
  const lines = (t: string, m = measure, b = box) => notesLines(t, b, 10, m).map((l) => l.text);
  it('is broken between characters', () => {
    expect(lines('漢'.repeat(30))).toEqual(['漢'.repeat(12), '漢'.repeat(12), '漢'.repeat(6)]);
    expect(lines('see https://example.com/a-long-page now')).toEqual(['see', 'https://exam', 'ple.com/a-lo', 'ng-page now']);
  });
  it('never in the middle of a character', () => {
    // an emoji of two halves, and a letter with a combining accent, over the end of the line
    expect(lines('a'.repeat(11) + '😀b')).toEqual(['a'.repeat(11), '😀b']);
    expect(lines('a'.repeat(11) + 'e\u0301b')).toEqual(['a'.repeat(11), 'e\u0301b']);
  });
  it('takes at least a character a line in a box too narrow for one, and one line when the width is not known', () => {
    expect(lines('漢字😀', measure, { ...box, w: 1 })).toEqual(['漢', '字', '😀']);
    expect(lines('漢'.repeat(30), () => NaN)).toEqual(['漢'.repeat(30)]);
  });
  it('is measured about a line at a time, however long it is', () => {
    let read = 0;
    notesLines('漢'.repeat(100000), box, 10, (s, size) => { read += s.length; return measure(s, size); });
    expect(read).toBeLessThan(5e6);
  });
});

// ---------------------------------------------------------------- characters XML can't hold

describe('text with a control character in an SVG file', () => {
  // (XML 1.0, 2.2: Char leaves out the control characters but tab, line feed and carriage return, and U+FFFE and U+FFFF)
  it('is written without it, a vertical tab as a space, so the file can be read', () => {
    const doc = new Doc();
    doc.bulk(() => doc.addCaption({ x: 0, y: 0, runs: [{ text: 'one\u000Btwo\u0001 \uFFFEthree' }], justify: 'left' }));
    const svg = pictureSvg(recordPicture(doc)!);
    expect(svg).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/);
    expect(shown(svg).join('')).toMatch(/one two/);
  });
  it('keeps the places of the letters after it in a metafile', () => {
    const dx = [5, 6, 7], text = 'a\u0001b';
    const svg = emfToSvg(emf(rec(84, ints(0, 0, 0, 0, 1, 0, 0), emrText(20, 30, 3, 76, 0, undefined, 84), utf16(text), ints(...dx))))!.svg;
    expect(shown(svg)).toEqual(['a b']);
  });
});
