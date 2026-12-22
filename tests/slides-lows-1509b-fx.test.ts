// [A] batch 1509, Shape Effects: a reflection, soft edges and a glow show the shape as it is, on
// screen and in what pictures, SVGs and PDFs are made from. Each test fails before its fix. Sizes
// are points and colors the test's own; no chemistry values.
import { describe, expect, it } from 'vitest';
import type { Shape } from '../src/model';
import type { Vec } from '../src/geom';
import { Renderer } from '../src/render/renderer';
import { shapePolygons } from '../src/render/fills';
import { polysMP, regionOf, type FxPaint } from '../src/render/highlight-fx';
import { offsetArea, shapeFx } from '../src/render/shape-fx';
import { VecPath, VectorContext, readColor, type Item, type Seg } from '../src/render/vector';

/** A 100 × 60 box at 0, 0, as drawn on a slide. */
const box = (more: Partial<Shape>): Shape => ({ id: 1, kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 100, y2: 60, filled: true, fillColor: '#0000ff', color: '#000000', lineWidth: 2, ...more } as Shape);

/** Whether a point is inside outlines, by how often they wind round it (as canvases, SVG and PDF fill them). */
function within(rings: Vec[][], p: Vec): boolean {
  let n = 0;
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      if (a.y <= p.y !== b.y <= p.y && p.x < a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x)) n += b.y > a.y ? 1 : -1;
    }
  }
  return n !== 0;
}

/** What a picture of the shape (an SVG, a PDF) is made from. */
function recorded(s: Shape): Item[] {
  const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  const r = new Renderer(noCanvas, noCanvas);
  r.makePath = () => new VecPath() as unknown as Path2D;
  const ctx = new VectorContext();
  (r as unknown as { drawShape(ctx: unknown, s: Shape, lw: number): void }).drawShape(ctx, s, 1);
  return ctx.items;
}
const ringsOf = (segs: Seg[]): Vec[][] => {
  const out: Vec[][] = [];
  for (const g of segs) { if (g.k === 'M') out.push([]); if (g.k !== 'Z') out[out.length - 1].push({ x: g.x, y: g.y }); }
  return out;
};
/** The color the filled areas give a point on white paper, red, green and blue. */
function inkAt(items: Item[], p: Vec): [number, number, number] {
  let c = [255, 255, 255];
  for (const it of items) {
    if (it.kind !== 'path' || !it.fill || !within(ringsOf(it.segs), p)) continue;
    const k = readColor(it.fill)!;
    c = [k.r, k.g, k.b].map((v, i) => c[i] + (v - c[i]) * k.a);
  }
  return c as [number, number, number];
}

describe('The reflection of a shape', () => {
  const reflection = { size: 0.9, opacity: 0.5, dist: 4 };
  it('with no fill is its outline\'s, not a solid block', () => {
    const s = box({ filled: false, fillColor: undefined, color: '#ff0000', reflection });
    const paints = shapeFx(s, shapePolygons(s), '#ff0000', 2).under;
    const at = (p: Vec) => paints.some((q) => within(q.region, p));
    // (the box's bottom edge is at 60, so its reflection hangs from 64; its left side is at 0)
    expect(at({ x: 50, y: 80 })).toBe(false);
    expect(at({ x: 0.5, y: 80 })).toBe(true);
    expect(at({ x: 50, y: 64.5 })).toBe(true);
    // and in a picture of it
    expect(inkAt(recorded(s), { x: 50, y: 80 })).toEqual([255, 255, 255]);
    expect(inkAt(recorded(s), { x: 0.5, y: 80 })[1]).toBeLessThan(200);
  });

  it('with a gradient has the gradient, upside down', () => {
    // red at the top, blue at the bottom: the reflection starts blue
    const s = box({ fillColor: '#ff0000', fill: 'gradient', fill2: '#0000ff', gradAngle: 90, reflection: { size: 0.9, opacity: 1, dist: 0 } });
    const items = recorded(s);
    const [r1, , b1] = inkAt(items, { x: 50, y: 63 }), [r2, , b2] = inkAt(items, { x: 50, y: 108 });
    expect(b1).toBeGreaterThan(r1 + 100);
    expect(r2).toBeGreaterThan(b2);
  });
});

describe('Soft edges', () => {
  it('keep a gradient, in the rings of the edge and in the middle', () => {
    const s = box({ fillColor: '#ff0000', fill: 'gradient', fill2: '#0000ff', gradAngle: 0, softEdge: 10 });
    const items = recorded(s);
    const left = inkAt(items, { x: 15, y: 31 }), right = inkAt(items, { x: 85, y: 31 });
    expect(left[0]).toBeGreaterThan(200);
    expect(right[2]).toBeGreaterThan(200);
    expect(right[0]).toBeLessThan(60);
    // (nearly at the right edge the fill is faint, and still the gradient's blue there, not its red)
    const edge = inkAt(items, { x: 98.4, y: 31 });
    expect(edge[2]).toBeGreaterThan(250);
    expect(edge[0]).toBeLessThan(250);
    expect(edge[0]).toBeGreaterThan(150);
  });

  it('keep a gradient out from the middle, with no part of it painted twice', () => {
    const s = box({ fillColor: '#ff0000', fill: 'gradient', fill2: '#0000ff', gradRadial: true, softEdge: 5, transparency: 0.5 });
    const items = recorded(s);
    const mid = inkAt(items, { x: 50.2, y: 30.3 }), corner = inkAt(items, { x: 91, y: 51 });
    // (half see-through red over white: 255, 127, 127)
    expect(mid[0]).toBeGreaterThan(245);
    expect(Math.abs(mid[1] - 127.5)).toBeLessThan(3);
    expect(corner[2]).toBeGreaterThan(corner[0] + 60);
  });

  it('keep the light tint of a faded fill', () => {
    const plain = inkAt(recorded(box({ fill: 'faded' })), { x: 50, y: 30 });
    expect(inkAt(recorded(box({ fill: 'faded', softEdge: 5 })), { x: 50, y: 30 })).toEqual(plain);
  });
});

describe('A glow', () => {
  it('much wider than its shape is one halo, not eight lobes', () => {
    const dot = box({ geo: 'ellipse', x2: 6, y2: 6, glow: { color: '#ffcc00', size: 18, transparency: 0.6 } });
    const paints = shapeFx(dot, shapePolygons(dot), '#0000ff').under;
    const seen = (p: Vec) => paints.filter((q: FxPaint) => within(q.region, p)).length;
    // (the dot's middle is at 3, 3 and its radius is 3: the glow reaches 21 from there)
    for (let deg = 0; deg < 360; deg += 5) {
      const at = (r: number) => ({ x: 3 + r * Math.cos((deg * Math.PI) / 180), y: 3 + r * Math.sin((deg * Math.PI) / 180) });
      for (const r of [4.1, 8.3, 14.1, 20.4]) expect(seen(at(r)), `${r} pt out at ${deg}°`).toBe(1);
      expect(seen(at(21.2))).toBe(0);
    }
  });

  it('follows any outline at the same distance all round, inward corners included', () => {
    // (an L, 40 pt each way with arms 4 pt wide, and points on a grid measured to its sides)
    const L = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 36 }, { x: 40, y: 36 }, { x: 40, y: 40 }, { x: 0, y: 40 }];
    const grown = regionOf(offsetArea(polysMP([L]), 12));
    const far = (p: Vec) => (within([L], p) ? 0 : Math.min(...L.map((a, i) => {
      const b = L[(i + 1) % L.length], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    })));
    for (let x = -15.3; x < 56; x += 2.1) {
      for (let y = -15.2; y < 56; y += 2.1) {
        const d = far({ x, y });
        if (Math.abs(d - 12) > 0.1) expect(within(grown, { x, y }), `${x}, ${y}: ${d} pt away`).toBe(d < 12);
      }
    }
  });
});

describe('The bevel of a round shape', () => {
  const areaOf = (rings: Vec[][]) => rings.reduce((t, r) => t + r.reduce((a, u, i) => { const v = r[(i + 1) % r.length]; return a + (u.x * v.y - v.x * u.y) / 2; }, 0), 0);
  it('has every ring, light and dark, wherever the shape is', () => {
    for (const geo of ['ellipse', 'roundRect', 'fcConnector', 'fcTerminator']) {
      for (let i = 0; i < 25; i++) {
        const x = i * 7.31, y = i * 3.77;
        const s = box({ geo: geo as Shape['geo'], x1: x, y1: y, x2: x + 100, y2: y + 60, bevel: { kind: 'circle', w: 12 } as Shape['bevel'] });
        const polys = shapePolygons(s), over = shapeFx(s, polys, '#0000ff').over;
        // (a Circle bevel fades in six rings, each half light and half dark)
        expect(over.length, `${geo} at ${x}, ${y}`).toBe(12);
        const whole = Math.abs(areaOf(regionOf(polysMP(polys)))), flat = Math.abs(areaOf(regionOf(offsetArea(polysMP(polys), -12))));
        const rings = over.reduce((t, q) => t + Math.abs(areaOf(q.region)), 0);
        expect(Math.abs(rings - (whole - flat)) / whole, `${geo} at ${x}, ${y}`).toBeLessThan(0.01);
      }
    }
  });
});
