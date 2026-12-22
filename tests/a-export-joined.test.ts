// @vitest-environment jsdom
// The five export branches joined: Windows metafiles with a background but no letters to draw, damaged letters in
// them, sharp corners at a picture's edge, and an unknown label that looks like deuterium once it is written.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { readCmlFile, readMrv, writeCmlFile, writeMrvFile } from '../src/io/chem-formats';
import { documentPictureSvgToShare } from '../src/io/clipboard';
import { emfToSvg } from '../src/render/emf-read';
import { svgSize } from '../src/render/images';
import { recordPicture } from '../src/render/picture';
import { Renderer } from '../src/render/renderer';
import { mitersInside, readColor, VecPath, VectorContext, type Item, type Seg } from '../src/render/vector';
import { newChartBox } from '../src/sheet/chart-box';
import { forcedRtlText } from '../src/text/bidi';

afterEach(() => vi.restoreAllMocks());

// ---------------------------------------------------------------- metafiles built here ([MS-EMF] 2.3, [MS-EMFPLUS] 2.3)

const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of p) { o.set(x, at); at += x.length; } return o; };
const ints = (...v: number[]) => { const b = new DataView(new ArrayBuffer(v.length * 4)); v.forEach((x, i) => b.setInt32(i * 4, x | 0, true)); return new Uint8Array(b.buffer); };
const floats = (...v: number[]) => { const b = new DataView(new ArrayBuffer(v.length * 4)); v.forEach((x, i) => b.setFloat32(i * 4, x, true)); return new Uint8Array(b.buffer); };
const units = (...v: number[]) => { const b = new DataView(new ArrayBuffer(Math.ceil(v.length / 2) * 4)); v.forEach((x, i) => b.setUint16(i * 2, x, true)); return new Uint8Array(b.buffer); };
const rec = (type: number, ...data: Uint8Array[]) => { const d = cat(...data), pad = new Uint8Array((4 - (d.length % 4)) % 4); return cat(ints(type, 8 + d.length + pad.length), d, pad); };
/** A header for a picture of `w` × `h` hundredths of a millimeter, one pixel each. */
const header = (w = 1000, h = 500) => ints(1, 108, 0, 0, w - 1, h - 1, 0, 0, w, h, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000);
const EOF = rec(14, ints(0, 16, 20));
const emf = (...recs: Uint8Array[]) => cat(header(), ...recs, EOF);
const red = rec(25, ints(0x0000ff)); // SetBkColor
/** An EXTTEXTOUTW record at (20, 30) with an opaque rectangle unless told otherwise. */
const extText = (chars: number[], options: number, rect = [10, 20, 110, 70]) => rec(84, ints(0, 0, 0, 0, 1, 0, 0, 20, 30, chars.length, 76, options, ...rect, 0), units(...chars));
const plus = (type: number, flags: number, d: Uint8Array) => cat(ints(type | (flags << 16), 12 + d.length, d.length), d);
/** An EMF+ comment that draws `image` (an Object record's data) from `src` to `to`. */
const comment = (image: Uint8Array, src: number[], to: number[]) => {
  const stream = cat(plus(0x4001, 1, ints(0xdbc01002, 1, 96, 96)), plus(0x4008, 0x0501, image), plus(0x401a, 1, cat(ints(0, 2), floats(...src, ...to))), plus(0x4002, 0, new Uint8Array(0)));
  return rec(70, ints(stream.length + 4, 0x2b464d45), stream);
};
const metafile = (file: Uint8Array) => cat(ints(0xdbc01002, 2, 3, file.length), file);
const inner = cat(header(), rec(43, ints(0, 0, 100, 100)), EOF);
const shown = (svg: string) => [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

describe('EMF: a background with no letters that can be drawn', () => {
  const drawn = comment(metafile(inner), [0, 0, 1000, 500], [10, 20, 200, 100]);
  // (ETO_GLYPH_INDEX 0x10: the record gives glyph numbers, which are not drawn; ETO_OPAQUE 0x2)
  const glyphs = extText([5, 6], 0x12);
  it('leaves the EMF+ drawing beside it to be drawn, over the background', () => {
    const got = emfToSvg(emf(red, glyphs, drawn))!;
    expect(got.svg).toContain('<image');
    expect(got.svg.indexOf('fill="#ff0000"')).toBeGreaterThan(-1);
    expect(got.svg.indexOf('fill="#ff0000"')).toBeLessThan(got.svg.indexOf('<image'));
    expect(got.vectors).toBe(0);
  });
  it('is still a picture on its own, and lines beside it are drawn, not the EMF+ copy of them', () => {
    const alone = emfToSvg(emf(red, glyphs))!;
    expect(alone.svg).toContain('fill="#ff0000"');
    expect(alone.vectors).toBe(1);
    const dual = emfToSvg(emf(red, glyphs, rec(43, ints(0, 0, 100, 100)), drawn))!;
    expect(dual.svg).not.toContain('<image');
    // (the one rectangle's fill and outline, and the background)
    expect(dual.vectors).toBe(3);
  });
});

describe('EMF: half a character pair', () => {
  it('is a replacement character, and the rest of the picture is drawn', () => {
    // (UTF-16: a high half, D800 to DBFF, counts only with a low one, DC00 to DFFF, after it: Unicode 16.0, 3.9, D91)
    const texts = [[0xdbff, 0xffff, 0x61], [0x62, 0xd835], [0xdc00, 0x63], [0xd835, 0xdefc]].map((c) => extText(c, 0));
    expect(shown(emfToSvg(emf(rec(43, ints(0, 0, 100, 100)), ...texts))!.svg)).toEqual(['\ufffd a', 'b\ufffd', '\ufffdc', '\u{1d6fc}']);
  });
});

describe('EMF+: a picture much bigger than its place', () => {
  it('keeps its size and place to a small part of a pixel', () => {
    const big = cat(header(400000, 200000), rec(43, ints(0, 0, 100, 100)), EOF);
    const svg = emfToSvg(emf(comment(metafile(big), [0, 0, 400000, 200000], [10, 20, 100, 50])))!.svg;
    const m = /matrix\(([^)]*)\)/.exec(svg)![1].split(' ').map(Number);
    expect(m[0] * 400000).toBeCloseTo(100, 3);
    expect(m[3] * 200000).toBeCloseTo(50, 3);
    // (a part of it far from its corner: the cut and the place agree)
    const part = emfToSvg(emf(comment(metafile(big), [300000, 100000, 30000, 30000], [10, 20, 100, 50])))!.svg;
    const p = /matrix\(([^)]*)\)/.exec(part)![1].split(' ').map(Number);
    expect(p[0] * 300000 + p[4]).toBeCloseTo(10, 2);
    expect(p[3] * 100000 + p[5]).toBeCloseTo(20, 2);
  });
});

describe('a sharp corner at the edge of an exported picture', () => {
  const stroke = (segs: Seg[], more: Partial<Extract<Item, { kind: 'path' }>> = {}, miter?: number, join: CanvasLineJoin = 'miter'): Item => ({ kind: 'path', segs, stroke: { color: '#000000', width: 2, cap: 'butt', join, ...(miter ? { miter } : {}) }, ...more });
  const M = (x: number, y: number): Seg => ({ k: 'M', x, y }), L = (x: number, y: number): Seg => ({ k: 'L', x, y }), Z: Seg = { k: 'Z' };
  const box = { x1: -2, y1: -2, x2: 52, y2: 12 };
  // a corner at (50, 5) with sides of slope 1/10: the point reaches (w/2)/sin(half the angle) past it (SVG 1.1, 11.4)
  const reach = 50 + Math.hypot(50, 5) / 5;
  it('is inside it: the open arrowhead of a drawing', () => {
    const doc = new Doc();
    doc.bulk(() => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 60, y: 0 }, headType: 'angle', headStyle: 'full', tailStyle: 'none', headLength: 24, headWidth: 2.6, line: 'plain' } as Parameters<Doc['addArrow']>[0]));
    const p = recordPicture(doc)!;
    let tip = -Infinity;
    for (const it of p.items) {
      if (it.kind !== 'path' || it.stroke?.join !== 'miter') continue;
      it.segs.forEach((s, i) => {
        const a = it.segs[i - 1], b = it.segs[i + 1];
        if (s.k !== 'L' || !a || !b || a.k === 'Z' || b.k !== 'L') return;
        const half = Math.abs(Math.atan2(a.y - s.y, a.x - s.x) - Math.atan2(b.y - s.y, b.x - s.x)) / 2, sin = Math.abs(Math.sin(half));
        if (1 / sin <= (it.stroke!.miter ?? 10)) tip = Math.max(tip, s.x + it.stroke!.width / 2 / sin);
      });
    }
    // (past the margin of 2 points beside the line itself, where it was cut off)
    expect(tip).toBeGreaterThan(62.5);
    expect(p.box.x2).toBeGreaterThanOrEqual(tip - 1e-6);
  });
  it('reaches as far as its point, unless its limit cuts it off, and a rounded one no further than the line', () => {
    const v = [M(0, 0), L(50, 5), L(0, 10)];
    expect(mitersInside([stroke(v)], box).x2).toBeCloseTo(52, 6); // (10.05 half widths: past a limit of 10)
    expect(mitersInside([stroke(v, {}, 11)], box).x2).toBeCloseTo(reach, 6);
    expect(mitersInside([stroke(v, {}, 11, 'round')], box)).toEqual(box);
    expect(mitersInside([stroke(v, { clip: { x1: 0, y1: 0, x2: 53, y2: 10 } }, 11)], box).x2).toBeCloseTo(53, 6);
    // (a fill has no corner, and a repeated point is no side)
    expect(mitersInside([{ kind: 'path', segs: v, fill: '#000000' }], box)).toEqual(box);
    expect(mitersInside([stroke([M(0, 0), L(50, 5), L(50, 5), L(0, 10)], {}, 11)], box).x2).toBeCloseTo(reach, 6);
  });
  it('is found where a closed line starts, and between curves', () => {
    expect(mitersInside([stroke([M(50, 5), L(0, 10), L(0, 0), Z], {}, 11)], box).x2).toBeCloseTo(reach, 6);
    expect(mitersInside([stroke([M(50, 5), L(0, 10), L(0, 0), L(50, 5), Z], {}, 11)], box).x2).toBeCloseTo(reach, 6);
    const c = (x1: number, y1: number, x2: number, y2: number, x: number, y: number): Seg => ({ k: 'C', x1, y1, x2, y2, x, y });
    expect(mitersInside([stroke([M(0, 0), c(10, 1, 40, 4, 50, 5), c(50, 5, 20, 8, 0, 10)], {}, 11)], box).x2).toBeCloseTo(reach, 6);
  });
  it('leaves the size of an ordinary drawing as it was', () => {
    expect(mitersInside([stroke([M(0, 0), L(50, 0), L(50, 10), L(0, 10), Z])], { x1: -3, y1: -3, x2: 53, y2: 13 })).toEqual({ x1: -3, y1: -3, x2: 53, y2: 13 });
  });
});

describe('a label that would read as deuterium once a character is left out', () => {
  // (XML 1.0, 2.2 has no U+0001: left out of "D\u0001" it left D, which a reader takes as deuterium)
  it.each([['Marvin', writeMrvFile, readMrv], ['CML', writeCmlFile, readCmlFile]] as const)('stays a label in a %s file', (_name, write, read) => {
    for (const bad of ['D\u0001', 'T\u000B', '\uFFFED']) {
      const doc = new Doc();
      doc.bulk(() => { const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14, 0, 6); b.label = bad; doc.addBond(a.id, b.id, 1); });
      const atoms = read(write(doc).text)!.mols[0].atoms;
      expect(atoms.map((a) => a.iso ?? 0)).toEqual([0, 0]);
      expect(atoms[1].sym).not.toMatch(/^[DTH]$/);
    }
  });
});

describe('text forced to run right to left', () => {
  it('is joined as it is written, then turned round, its marks still on their letters', () => {
    // (lam and alef are one sign, U+FEFB alone and U+FEFC after a letter: Unicode, Arabic Presentation Forms-B)
    expect(forcedRtlText('\u0644\u0627')).toBe('\ufefb');
    expect(forcedRtlText('ab')).toBe('ba');
    // (UAX #9, rules L3 and L4: a mark stays with its letter, a bracket is mirrored)
    expect(forcedRtlText('\u05D0\u05B8\u05D1')).toBe('\u05D1\u05D0\u05B8');
    expect(forcedRtlText('(\u05D0')).toBe('\u05D0)');
  });
});

describe('the size of an SVG picture whose first tag never ends', () => {
  it('is not known, told in one pass through the file', () => {
    const t0 = performance.now();
    expect(svgSize('<svg '.repeat(60000))).toBeNull();
    // (300,000 characters looked through again from every "<svg" took over ten seconds)
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(svgSize('<svg width="3" height="4" id="a>b">')).toEqual(svgSize('<svg id="ab" width="3" height="4">'));
  });
});

describe('Copy as SVG of a chart picked in a document', () => {
  it('is the chart as it is now, whole, not the picture kept with it', async () => {
    const png = (t: string) => `data:image/png;base64,iVBORw0KGgoAAAANSUhEUg${t}`;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => ({ width: 0 }) }) as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => png('new'));
    const got = await documentPictureSvgToShare({ kind: 'picture', src: png('old'), w: 300, h: 200, chart: newChartBox('column', 300, 200), fx: { bright: 0.2 } });
    expect(got!.missed).toBe(0);
    expect(got!.svg).toContain(png('new'));
    expect(got!.svg).not.toContain(png('old'));
  });
});

describe('A soft-edged shape in an exported picture', () => {
  /** What a picture of the shape is made from. */
  const recorded = (s: Partial<Shape>): Item[] => {
    const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    const r = new Renderer(noCanvas, noCanvas);
    r.makePath = () => new VecPath() as unknown as Path2D;
    const ctx = new VectorContext();
    (r as unknown as { drawShape(ctx: unknown, s: Shape, lw: number): void }).drawShape(ctx, { id: 1, kind: 'geo', geo: 'ellipse', x1: 0, y1: 0, x2: 200, y2: 100, filled: true, fillColor: '#000000', color: '#000000', lineWidth: 0, ...s } as Shape, 1);
    return ctx.items;
  };
  /** The gray the filled areas give a point on white paper, by how often each area's outlines wind round it. */
  const grayAt = (items: Item[], x: number, y: number): number => {
    let c = 255;
    for (const it of items) {
      if (it.kind !== 'path' || !it.fill) continue;
      let n = 0, from = { x: 0, y: 0 }, a = from;
      const edge = (b: { x: number; y: number }) => { if (a.y <= y !== b.y <= y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) n += b.y > a.y ? 1 : -1; a = b; };
      for (const g of it.segs) { if (g.k === 'M') { edge(from); a = from = g; } else if (g.k === 'Z') edge(from); else edge(g); }
      edge(from);
      const k = readColor(it.fill)!;
      if (n) c += (k.r - c) * k.a;
    }
    return c;
  };
  it('shades as the same shape without soft edges does', () => {
    for (const fill of [{ fill: 'gradient', gradRadial: true, fill2: '#ffffff' }, { fill: 'gradient', gradAngle: 45, fill2: '#ffffff' }] as Partial<Shape>[]) {
      const plain = recorded(fill), soft = recorded({ ...fill, softEdge: 6 });
      for (const [x, y] of [[100, 50], [70, 30], [100, 85], [160, 50], [40, 60]]) expect(Math.abs(grayAt(soft, x, y) - grayAt(plain, x, y)), `${x}, ${y}`).toBeLessThan(10);
    }
  });
});
