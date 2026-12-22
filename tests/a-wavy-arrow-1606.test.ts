// @vitest-environment jsdom
//
// A reaction arrow whose Line is Wavy (Arrow Properties, and ChemDraw XML's LineType="Wavy") is drawn with
// waves, whatever its shape, and its waves stay inside the box it is painted and exported in.

import { describe, it, expect } from 'vitest';
import { Renderer } from '../src/render/renderer';
import { arrowBox } from '../src/objects';
import type { Arrow } from '../src/model';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const LW = 0.6;

/** What a pretend canvas is asked to stroke: the waves (each a quadratic curve) and where each stroke starts and ends. */
function drawn(extra: Partial<Arrow>) {
  const r: Arrow = {
    id: 1, tail: { x: 0, y: 0 }, head: { x: 60, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid',
    line: 'wavy', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.6, ...extra,
  };
  const waves: { mid: { x: number; y: number }; to: { x: number; y: number } }[] = [], starts: { x: number; y: number }[] = [];
  let at = { x: 0, y: 0 };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => t[k] ?? (k === 'moveTo' ? (x: number, y: number) => { at = { x, y }; starts.push(at); }
      : k === 'quadraticCurveTo' ? (cx: number, cy: number, x: number, y: number) => {
        waves.push({ mid: { x: (at.x + x) / 4 + cx / 2, y: (at.y + y) / 4 + cy / 2 }, to: { x, y } });
        at = { x, y };
      } : () => {}),
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  new Renderer(noCanvas, noCanvas).drawArrow(ctx as unknown as CanvasRenderingContext2D, r, LW);
  return { r, waves, starts };
}

describe('a wavy reaction arrow', () => {
  const kinds: [string, Partial<Arrow>][] = [
    ['straight', {}], ['equilibrium', { equilibrium: true }], ['retrosynthetic', { shaftSpacing: 3 }],
    ['curved', { sweep: 1.5 }], ['S-shaped', { bez: [{ x: 0.25, y: -0.5 }, { x: 0.75, y: 0.5 }] }],
    ['bent retrosynthetic', { shaftSpacing: 3, bez: [{ x: 0.25, y: -0.3 }, { x: 0.75, y: -0.3 }] }],
    ['elbow', { elbow: true, head: { x: 60, y: 40 } }],
  ];
  it.each(kinds)('is drawn with waves inside its box when it is %s', (_n, extra) => {
    const { r, waves } = drawn(extra);
    expect(waves.length).toBeGreaterThan(20);
    const b = arrowBox(r);
    for (const w of waves) {
      expect(w.mid.x).toBeGreaterThan(b.x1 + LW / 2); expect(w.mid.x).toBeLessThan(b.x2 - LW / 2);
      expect(w.mid.y).toBeGreaterThan(b.y1 + LW / 2); expect(w.mid.y).toBeLessThan(b.y2 - LW / 2);
    }
  });

  it('starts at the tail, ends on the line inside the head and waves to both sides', () => {
    const { waves, starts } = drawn({});
    expect(starts[0]).toEqual({ x: 0, y: 0 });
    const end = waves[waves.length - 1].to;
    expect(end.y).toBeCloseTo(0, 9);
    expect(end.x).toBeGreaterThan(54); expect(end.x).toBeLessThan(60);
    expect(Math.min(...waves.map((w) => w.mid.y))).toBeCloseTo(-2 * LW, 6);
    expect(Math.max(...waves.map((w) => w.mid.y))).toBeCloseTo(2 * LW, 6);
  });

  it('has waves within its box with no head', () => {
    const { r, waves } = drawn({ headStyle: 'none', headWidth: 0, lineWidth: LW });
    const b = arrowBox(r);
    for (const w of waves) expect(Math.abs(w.mid.y) + LW / 2).toBeLessThan(b.y2);
  });

  it('is left as it was for a plain, dashed or bold line', () => {
    for (const line of ['solid', 'dashed', 'bold'] as const) expect(drawn({ line }).waves).toEqual([]);
  });

  it('keeps to a set number of waves when very long, and draws one of no length without failing', () => {
    expect(drawn({ head: { x: 1e7, y: 0 } }).waves.length).toBeLessThan(1e4);
    expect(() => drawn({ head: { x: 0, y: 0 } })).not.toThrow();
  });
});
