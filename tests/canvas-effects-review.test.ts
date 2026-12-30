// @vitest-environment jsdom
//
// Picture backgrounds, the shadows and effects of shapes with holes, and bent double arrows.
// (main.ts runs the app when imported, so its functions are run from their source with the app stubbed.)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { whiteToClear } from '../src/render/background';
import { regionOf, shapeShadow, type FxPaint } from '../src/render/highlight-fx';
import * as highlightFx from '../src/render/highlight-fx';
import { shapeFx } from '../src/render/shape-fx';
import { shapePolygons } from '../src/render/fills';
import { insideOutline } from '../src/design/geo';
import { setIconData } from '../src/design/icons';
import { recordPicture } from '../src/render/picture';
import type { Seg } from '../src/render/vector';
import { Renderer } from '../src/render/renderer';
import { arrowBox, arrowHit } from '../src/objects';
import { Doc, type Arrow, type Shape } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import type { Vec } from '../src/geom';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const cut = (head: string, end: string) => { const at = main.indexOf(head); expect(at, head).toBeGreaterThan(-1); return main.slice(at, main.indexOf(end, at) + end.length); };
/** Source of main.ts run with what it uses passed in. */
function run<T>(src: string, value: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${value};`)(...Object.values(deps)) as T;
}

describe('Remove White Background', () => {
  /** 7 × 7: a clear border (black where it is clear, as a canvas gives it), then `ring`, then a black square with `ring` inside it. */
  const picture = (ring: number) => {
    const px = new Uint8ClampedArray(7 * 7 * 4);
    for (let y = 1; y < 6; y++) for (let x = 1; x < 6; x++) {
      const dark = x > 1 && x < 5 && y > 1 && y < 5 && !(x === 3 && y === 3), v = dark ? 0 : ring;
      px.set([v, v, v, 255], (y * 7 + x) * 4);
    }
    return px;
  };
  const alpha = (px: Uint8ClampedArray, x: number, y: number) => px[(y * 7 + x) * 4 + 3];

  it('goes in through an edge that is already see-through', () => {
    const px = picture(255);
    expect(whiteToClear(px, 7, 7, 24, true)).toBe(16);
    expect(alpha(px, 1, 1)).toBe(0);
    expect(alpha(px, 2, 2)).toBe(255);
    expect(alpha(px, 3, 3)).toBe(255);
  });

  it('says so and makes no Undo step when there is nothing to remove', async () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('make', () => { id = doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 7, y2: 7, src: 'data:image/png;base64,AA==' }).id; });
    const steps = doc.undoLabel, said: string[] = [];
    const px = picture(100);
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage() {}, getImageData: () => ({ data: px }), putImageData() {} }) };
    const removeWhite = run<(ids: number[]) => Promise<void>>(cut('async function removeWhite(', '\n}\n'), 'removeWhite', {
      MOST_CLEARED: 100e6, doc, whiteToClear, sameDrawing: () => ({ left: () => false }), ask: async () => ({ which: 'edges', tol: '24' }),
      loadImage: async () => ({ naturalWidth: 7, naturalHeight: 7 }), document: { createElement: () => canvas }, showError: async () => {},
      canvasPng: async () => ({ arrayBuffer: async () => new ArrayBuffer(1) }), dataUrl: () => 'data:image/png;base64,BB==', editor: { changed() {} }, flash: (m: string) => said.push(m),
    });
    await removeWhite([id]);
    expect(doc.undoLabel).toBe(steps);
    expect(doc.shapes.get(id)!.src).toBe('data:image/png;base64,AA==');
    expect(said.join()).toContain('No white background');
  });
});

/** An icon 24 across: a square with a square hole, and a square island in the hole. */
const ICON = 'M2 2H22V22H2ZM5 5V19H19V5ZM10 10H14V14H10Z';
setIconData({ set: 't', version: '1', groups: ['Lab and science'], icons: [['holed', [0], '', ICON]] });
const icon = (extra: Partial<Shape> = {}): Shape => ({ id: 1, kind: 'geo', geo: 'icon:holed', x1: 0, y1: 0, x2: 72, y2: 72, filled: true, color: '#000000', lineWidth: 0, ...extra });
const HOLE = { x: 21, y: 21 }, BODY = { x: 10, y: 36 }, ISLAND = { x: 36, y: 36 };
const covers = (paints: FxPaint[], p: Vec) => paints.some((q) => insideOutline(q.region, p));

describe('a shape with holes', () => {
  it('keeps them clear in a blurred shadow, and shows its island', () => {
    const paints = shapeShadow(shapePolygons(icon()), { colour: '#000000', opacity: 0.4, angle: 0, distance: 0, blur: 3 }, false);
    expect(covers(paints, HOLE)).toBe(false);
    expect(covers(paints, BODY)).toBe(true);
    expect(covers(paints, ISLAND)).toBe(true);
  });

  it('shows the shadow through its holes when the fill is see-through', () => {
    // moved 6 to the right: the hole runs from 15 to 57, so its left edge's shadow is at 15 to 21
    const paints = shapeShadow(shapePolygons(icon()), { colour: '#000000', opacity: 0.4, angle: 0, distance: 6, blur: 0 }, true);
    expect(covers(paints, { x: 18, y: 36 })).toBe(true);
    expect(covers(paints, { x: 25, y: 25 })).toBe(false);
    expect(covers(paints, BODY)).toBe(false);
  });

  it('narrows its holes, not widens them, as the blur spreads', () => {
    const area = (highlightFx as unknown as { outlineArea?: (p: Vec[][], g: number) => highlightFx.MP }).outlineArea;
    expect(area).toBeTypeOf('function');
    const wide = regionOf(area!(shapePolygons(icon()), 2));
    expect(insideOutline(wide, { x: 16, y: 36 })).toBe(true);
    expect(insideOutline(wide, HOLE)).toBe(false);
  });

  it('keeps them clear in soft edges and a reflection', () => {
    const s = icon({ softEdge: 2, reflection: { size: 1, opacity: 0.5, dist: 0 } });
    const fx = shapeFx(s, shapePolygons(s), '#000000');
    expect(covers(fx.fill!, HOLE)).toBe(false);
    expect(covers(fx.fill!, BODY)).toBe(true);
    // (the reflection: the shape upside down below its bottom edge, at 66)
    expect(covers(fx.under, { x: 21, y: 66 + 66 - 21 })).toBe(false);
    expect(covers(fx.under, { x: 10, y: 66 + 66 - 36 })).toBe(true);
  });

  it('keeps them clear in a gradient fill in pictures', () => {
    const doc = new Doc();
    doc.edit('make', () => { const { id: _, ...s } = icon({ fill: 'gradient', fill2: '#ffffff', gradAngle: 0 }); doc.addShape(s); });
    // how often the fills of one path go round a point in all (a nonzero fill leaves it clear at none)
    const round = (segs: Seg[], p: Vec) => {
      let w = 0, at: Vec = { x: 0, y: 0 }, start = at;
      const edge = (a: Vec, b: Vec) => { const c = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y); if (a.y <= p.y) { if (b.y > p.y && c > 0) w++; } else if (b.y <= p.y && c < 0) w--; };
      for (const s of segs) {
        if (s.k === 'M') start = at = { x: s.x, y: s.y };
        else if (s.k === 'L') { const q = { x: s.x, y: s.y }; edge(at, q); at = q; } else if (s.k === 'Z') { edge(at, start); at = start; }
      }
      return w;
    };
    const fills = recordPicture(doc)!.items.filter((i) => i.kind === 'path' && i.fill) as { segs: Seg[] }[];
    expect(fills.length).toBeGreaterThan(10);
    expect(fills.some((f) => round(f.segs, BODY) !== 0)).toBe(true);
    expect(fills.some((f) => round(f.segs, HOLE) !== 0)).toBe(false);
  });

  it('joins fused rings\' shadows whichever way round each ring was drawn', () => {
    const big = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }], small = [{ x: 10, y: 10 }, { x: 10, y: 20 }, { x: 20, y: 20 }, { x: 20, y: 10 }];
    const paints = shapeShadow([big, small], { colour: '#000000', opacity: 0.4, angle: 0, distance: 0, blur: 0 }, false, true);
    expect(covers(paints, { x: 15, y: 15 })).toBe(true);
  });
});

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
interface Stroke { pts: Vec[]; dash: number[] }
/** A pretend canvas that keeps every line stroked (curves and arcs as points along them) and every shape filled. */
function recorder() {
  const strokes: Stroke[] = [], fills: Vec[][] = [];
  let subs: Vec[][] = [], dash: number[] = [];
  const last = () => subs[subs.length - 1];
  const ctx = {
    beginPath() { subs = []; }, closePath() {}, setLineDash(d: number[]) { dash = d; },
    fill() { fills.push(...subs); }, stroke() { for (const pts of subs) strokes.push({ pts, dash }); },
    moveTo(x: number, y: number) { subs.push([{ x, y }]); },
    lineTo(x: number, y: number) { last().push({ x, y }); },
    bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) {
      const p = last()[last().length - 1];
      for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t; last().push({ x: u ** 3 * p.x + 3 * u * u * t * a + 3 * u * t * t * c + t ** 3 * x, y: u ** 3 * p.y + 3 * u * u * t * b + 3 * u * t * t * d + t ** 3 * y }); }
    },
    arc(cx: number, cy: number, r: number, a0: number, a1: number) { if (!subs.length) subs.push([]); for (let i = 0; i <= 24; i++) { const a = a0 + ((a1 - a0) * i) / 24; last().push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }); } },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, strokes, fills };
}
const drawn = (r: Arrow) => { const c = recorder(); new Renderer(noCanvas, noCanvas).drawArrow(c.ctx, r, 0.6); return c; };
const arrow = (extra: Partial<Arrow>): Arrow => ({
  id: 1, tail: { x: 0, y: 0 }, head: { x: 60, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid',
  line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5, ...extra,
});
const EQ: Partial<Arrow> = { equilibrium: true, headStyle: 'halfLeft', tailStyle: 'halfLeft' };
const RETRO: Partial<Arrow> = { shaftSpacing: 3.6, headType: 'angle', headLength: 3.6, headWidth: 0.9 };
// a half turn from (0, 0) to (60, 0) goes round (30, 0), 30 away
const fromMiddle = (p: Vec) => Math.hypot(p.x - 30, p.y);
const S_BEND = [{ x: 0.25, y: 0.8 }, { x: 0.75, y: -0.8 }];

describe('bent double arrows', () => {
  for (const sweep of [Math.PI, -Math.PI]) {
    it(`an equilibrium arrow's two shafts run side by side round one center, a half head on each (${sweep > 0 ? 'up' : 'down'})`, () => {
      const { strokes, fills } = drawn(arrow({ ...EQ, sweep }));
      expect(strokes).toHaveLength(2);
      expect(fills).toHaveLength(2);
      const mid = strokes.map((s) => fromMiddle(s.pts[Math.floor(s.pts.length / 2)])).sort((a, b) => a - b);
      expect(mid[0]).toBeCloseTo(28.5, 1);
      expect(mid[1]).toBeCloseTo(31.5, 1);
      // one head at each end, its point on its own shaft's end
      const tips = fills.map((f) => f[0]).sort((a, b) => a.x - b.x);
      expect(Math.hypot(tips[0].x, tips[0].y)).toBeLessThan(2.2);
      expect(Math.hypot(tips[1].x - 60, tips[1].y)).toBeLessThan(2.2);
      // and the barbs on the outside of the pair
      for (const f of fills) { const barb = f[1], out = fromMiddle(f[0]) > 30; expect(fromMiddle(barb) > 30).toBe(out); }
    });
  }

  it('a retrosynthetic arrow keeps its double line, joined to its open head', () => {
    const { strokes } = drawn(arrow({ ...RETRO, sweep: Math.PI }));
    expect(strokes).toHaveLength(3);
    const [a, b, head] = strokes;
    const mid = [a, b].map((s) => fromMiddle(s.pts[Math.floor(s.pts.length / 2)])).sort((x, y) => x - y);
    expect(mid[0]).toBeCloseTo(28.2, 1);
    expect(mid[1]).toBeCloseTo(31.8, 1);
    expect(head.pts[1]).toEqual({ x: 60, y: 0 });
    // each shaft ends on one of the head's arms
    const off = (p: Vec, u: Vec, v: Vec) => Math.abs((v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x)) / Math.hypot(v.x - u.x, v.y - u.y);
    for (const s of [a, b]) { const e = s.pts[s.pts.length - 1]; expect(Math.min(off(e, head.pts[0], head.pts[1]), off(e, head.pts[1], head.pts[2]))).toBeLessThan(0.05); }
  });

  it('an S-shaped one follows its curve with both lines, and keeps them through a file', () => {
    const { strokes } = drawn(arrow({ ...RETRO, bez: S_BEND }));
    expect(strokes).toHaveLength(3);
    // (0.29 of the arrow's length off the straight line at a quarter of the way: far from straight)
    expect(Math.max(...strokes[0].pts.map((p) => Math.abs(p.y)))).toBeGreaterThan(10);
    const doc = new Doc();
    doc.edit('make', () => { const { id: _, ...r } = arrow({ ...RETRO, bez: S_BEND }); doc.addArrow(r); });
    const again = [...readCdxml(writeCdxml(doc, {})).doc.arrows.values()][0];
    expect(again.bez).toHaveLength(2);
    expect(again.shaftSpacing).toBeCloseTo(3.6, 3);
  });

  it('a no-go cross sits on the bent lines, not on the straight line between the ends', () => {
    const { strokes } = drawn(arrow({ ...EQ, sweep: Math.PI, noGo: true }));
    const cross = strokes.slice(2).flatMap((s) => s.pts);
    expect(cross.length).toBe(4);
    for (const p of cross) expect(Math.abs(fromMiddle(p) - 30)).toBeLessThan(4);
  });

  it('are picked up on either line, and their box holds the outer one and its head', () => {
    const r = arrow({ ...RETRO, sweep: Math.PI });
    expect(arrowHit(r, { x: 30, y: -31.8 }, 0.5)).toBe(true);
    expect(arrowBox(r).y1).toBeLessThan(-31.8 - 0.6);
    expect(arrowBox(r).x2).toBeGreaterThan(60 + 2.7);
  });
});

describe('an S-shaped equilibrium arrow', () => {
  it('is still one after the drawing is saved and opened', () => {
    const doc = new Doc();
    doc.edit('make', () => { const { id: _, ...r } = arrow({ ...EQ, bez: S_BEND }); doc.addArrow(r); });
    const again = [...readCdxml(writeCdxml(doc, {})).doc.arrows.values()][0];
    expect([again.equilibrium, again.bez?.length]).toEqual([true, 2]);
    expect(drawn(again).strokes.length).toBe(drawn(arrow({ ...EQ, bez: S_BEND })).strokes.length);
  });
});

describe('a dashed arrow', () => {
  it('keeps its own dash spacing when it is curved', () => {
    for (const extra of [{}, { sweep: 1 }, { bez: S_BEND }, { sweep: 1, ...EQ }, { sweep: 1, ...RETRO }]) {
      expect(drawn(arrow({ line: 'dashed', hashSpacing: 5, ...extra })).strokes[0].dash, JSON.stringify(extra)).toEqual([5, 5]);
    }
  });

  it('keeps it through a file when it is S-shaped', () => {
    const doc = new Doc();
    doc.edit('make', () => { const { id: _, ...r } = arrow({ line: 'dashed', hashSpacing: 5, bez: S_BEND }); doc.addArrow(r); });
    expect([...readCdxml(writeCdxml(doc, {})).doc.arrows.values()][0].hashSpacing).toBe(5);
  });
});
