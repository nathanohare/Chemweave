// Shape Effects and shadows of outlines with very many points or crossings (coordinators #2760): they took minutes.
// Every outline is made here; the time limits are many times what each takes.
import { describe, expect, it } from 'vitest';
import type { Vec } from '../src/geom';
import type { Shape } from '../src/model';
import { flatten, inkOutline } from '../src/design/geo';
import { EdgeField, halfOf, heavyOutlines } from '../src/render/fx-field';
import { shapeShadow, type FxPaint, type Region } from '../src/render/highlight-fx';
import { shapeFx } from '../src/render/shape-fx';

const seconds = (f: () => unknown): number => { const t = performance.now(); f(); return (performance.now() - t) / 1000; };
const shape = (more: Partial<Shape>): Shape => ({ id: 1, kind: 'geo', geo: 'ellipse', x1: 0, y1: 0, x2: 400, y2: 400, filled: true, ...more } as Shape);
const circle = (r: number, n: number, way = 1): Vec[] => Array.from({ length: n }, (_, i) => ({ x: 200 + r * Math.cos((way * i * 2 * Math.PI) / n), y: 200 + r * Math.sin((way * i * 2 * Math.PI) / n) }));
const spikes = (n: number, inner: number): Vec[][] => [circle(150, n).map((v, i) => (i % 2 ? v : { x: 200 + ((v.x - 200) * inner) / 150, y: 200 + ((v.y - 200) * inner) / 150 }))];
const from = (region: Region): number[] => region.flat().map((v) => Math.hypot(v.x - 200, v.y - 200));
/** The size of an area (its holes run the other way round). */
const size = (region: Region): number => Math.abs(region.reduce((t, r) => t + r.reduce((u, a, i) => { const b = r[(i + 1) % r.length]; return u + (a.x * b.y - b.x * a.y) / 2; }, 0), 0));
const LOOK = { colour: '#000000', opacity: 0.5, angle: 45, distance: 8, blur: 8 };
const EFFECTS: [string, Partial<Shape>][] = [['glow', { glow: { size: 8, color: '#ff0000', transparency: 0.4 } }], ['soft edges', { softEdge: 5 }], ['bevel', { bevel: { kind: 'softRound', w: 6 } }], ['reflection', { reflection: { size: 0.5, opacity: 0.5, dist: 4 } }], ['reflection of an outline', { filled: false, color: '#008000', reflection: { size: 0.5, opacity: 0.5, dist: 4 } }]];
const paints = (s: Shape, polys: Vec[][]): FxPaint[] => { const r = shapeFx(s, polys, '#3366cc'); return [...r.under, ...(r.fill ?? []), ...r.over]; };

/** The same effects, each about the same size, from an outline with few points and with many. */
function alike(light: Vec[][], many: Vec[][], shadow = true): void {
  expect([heavyOutlines(light), heavyOutlines(many)]).toEqual([false, true]);
  const both = (name: string, a: FxPaint[], b: FxPaint[]): void => {
    expect(b.map((p) => [p.colour, p.share]), name).toEqual(a.map((p) => [p.colour, p.share]));
    a.forEach((p, i) => expect(Math.abs(size(b[i].region) - size(p.region)), `${name} ${i}`).toBeLessThan(0.06 * size(p.region) + 12));
  };
  for (const [name, fx] of EFFECTS) if (name !== 'reflection') both(name, paints(shape(fx), light), paints(shape(fx), many));
  if (shadow) both('shadow', shapeShadow(light, LOOK, true), shapeShadow(many, LOOK, true));
}

describe('effects of a heavy outline', () => {
  const pen = Array.from({ length: 5000 }, (_, i) => ({ x: 200 + 150 * Math.sin(i / 37) + 15 * Math.sin(i / 3), y: 200 + 130 * Math.sin(i / 53) + 10 * Math.cos(i / 3) }));
  const heavy: [string, Vec[][]][] = [
    ['a long pen stroke', flatten(inkOutline(pen, 3))],
    ['a star of 499 points', [Array.from({ length: 499 }, (_, i) => ({ x: 200 + 150 * Math.cos((i * 498 * Math.PI) / 499), y: 200 + 150 * Math.sin((i * 498 * Math.PI) / 499) }))]],
    ['a tangle', [Array.from({ length: 480 }, (_, i) => ({ x: 20 + ((i * 7919) % 480) * 0.75, y: 20 + ((i * 104729 + i * i) % 480) * 0.75 }))]],
    ['a hundred thousand lines', [Array.from({ length: 100_000 }, (_, i) => ({ x: (i * 7919) % 400, y: (i * 104729 + ((i * i) % 977)) % 400 }))]],
    ['two hundred rings of 500 points in each other', Array.from({ length: 200 }, (_, i) => circle(20 + i * 0.6, 500, i % 2 ? 1 : -1))],
    ['a star of 28 thin spikes', spikes(56, 30)],
    ['a star of 150 thin spikes', spikes(300, 30)],
    ['a circle of 595 teeth', spikes(1190, 100)],
    ['148 small dots', Array.from({ length: 148 }, (_, i) => circle(8, 8).map((v) => ({ x: v.x - 180 + (i % 13) * 28, y: v.y - 180 + Math.floor(i / 13) * 28 })))],
    ['a thousand rings in each other', Array.from({ length: 1000 }, (_, i) => circle(20 + i * 0.15, 60, i % 2 ? 1 : -1))],
  ];
  it.each(heavy)('are drawn in a moment, none left out: %s', (_n, polys) => {
    expect(heavyOutlines(polys)).toBe(true);
    for (const [name, fx] of EFFECTS) {
      let got: FxPaint[] = [];
      expect(seconds(() => { got = paints(shape(fx), polys); }), name).toBeLessThan(12);
      expect(got.length, name).toBeGreaterThan(0);
      // (nor so finely that drawing them, or saving them in a file, takes long instead)
      if (name !== 'reflection') for (const p of got) expect(p.region.flat().length, name).toBeLessThan(100_000);
    }
    let n = 0;
    expect(seconds(() => { n = shapeShadow(polys, LOOK, true).length; })).toBeLessThan(12);
    expect(n).toBeGreaterThan(0);
  }, 120_000);
  it('and the shadow of a sheet of fused rings', () => {
    const rings = Array.from({ length: 1200 }, (_, i) => Array.from({ length: 6 }, (_, k) => ({ x: 10 + (i % 40) * 12.12 + (Math.floor(i / 40) % 2) * 6.06 + 7 * Math.sin((k * Math.PI) / 3), y: 10 + Math.floor(i / 40) * 10.5 + 7 * Math.cos((k * Math.PI) / 3) })));
    let got: FxPaint[] = [];
    expect(seconds(() => { got = shapeShadow(rings, LOOK, true, true); })).toBeLessThan(12);
    expect(got.length).toBeGreaterThan(5);
  }, 30_000);
  it('look as those of the same outline with fewer points, its hole and all', () => {
    // (a ring, 60 to 150 from its middle)
    const light = [circle(150, 180), circle(60, 180, -1)], many = [circle(150, 1500), circle(60, 1500, -1)];
    expect([heavyOutlines(light), heavyOutlines(many)]).toEqual([false, true]);
    alike(light, many);
    const core = from(shapeFx(shape({ softEdge: 5 }), many, '#0000ff').fill!.at(-1)!.region);
    for (const r of core) expect(Math.min(Math.abs(r - 145), Math.abs(r - 65))).toBeLessThan(0.15);
    expect(Math.min(...core)).toBeLessThan(66);
    const bevel = shapeFx(shape({ bevel: { kind: 'softRound', w: 6 } }), many, '#0000ff').over;
    // (no line across the flat face where light meets dark)
    for (const p of bevel) for (const r of p.region) r.forEach((v, i) => { const w = r[(i + 1) % r.length], mid = Math.hypot((v.x + w.x) / 2 - 200, (v.y + w.y) / 2 - 200); expect(mid < 67 || mid > 143).toBe(true); });
  }, 30_000);
  it('are filled where the line crosses itself or two parts overlap, with no seam there', () => {
    const eight = (n: number): Vec[][] => flatten(inkOutline(Array.from({ length: n }, (_, i) => { const t = (i / (n - 1)) * 2 * Math.PI; return { x: 200 + 150 * Math.sin(t), y: 200 + 104 * Math.sin(2 * t) }; }), 30));
    // (not its shadow: with few points that is the outline made larger about its middle, less true to a shape with bays)
    alike(eight(60), eight(1500), false);
    const two = (n: number): Vec[][] => [-50, 50].map((by) => circle(100, n).map((v) => ({ x: v.x + by, y: v.y })));
    alike(two(90), two(700));
    // (nothing begins or ends further in than the effects reach)
    const all = [...EFFECTS.filter(([n]) => !n.startsWith('reflection')).flatMap(([, fx]) => paints(shape(fx), two(700))), ...shapeShadow(two(700), LOOK, true)];
    for (const p of all) for (const v of p.region.flat()) expect(100 - Math.min(Math.hypot(v.x - 150, v.y - 200), Math.hypot(v.x - 250, v.y - 200))).toBeLessThan(7);
  }, 60_000);
  it('are none for a damaged outline with no place', () => {
    for (const bad of [NaN, Infinity, 1e300]) {
      const polys = [circle(150, 3000), [{ x: bad, y: 0 }, { x: 0, y: bad }, { x: 1, y: 1 }]];
      expect(seconds(() => { shapeShadow(polys, LOOK, true); for (const [, fx] of EFFECTS) paints(shape(fx), polys); })).toBeLessThan(12);
    }
  }, 30_000);
  it('one side of a line keeps holes that the line crosses, and what it doesn’t cross', () => {
    const ring = new EdgeField([circle(150, 1500), circle(60, 1500, -1)], 2).at(0);
    expect(size(ring)).toBeCloseTo(Math.PI * (150 ** 2 - 60 ** 2), -2);
    for (const [n, k, part] of [[{ x: 1, y: 0 }, 200, 0.5], [{ x: 0, y: -1 }, -200, 0.5], [{ x: 1, y: 0 }, 500, 1], [{ x: 1, y: 0 }, 0, 0]] as const) {
      expect(size(halfOf(ring, n, k)) / size(ring)).toBeCloseTo(part, 2);
    }
  });
});
