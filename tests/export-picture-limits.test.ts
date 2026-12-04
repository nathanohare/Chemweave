// @vitest-environment jsdom
//
// Export Picture (PNG and TIFF) makes bitmaps up to its own, larger limits (64 MP, 16,000 px a
// side), not the 12 MP kept for copies and previews (coordinators #357).

import { describe, it, expect, beforeAll } from 'vitest';
import { pictureCanvas, EXPORT_MAX_SIDE, EXPORT_MAX_PIXELS } from '../src/render/picture';
import { Doc } from '../src/model';

const fills: (string | number)[][] = [];

beforeAll(() => {
  // (jsdom draws nothing: a context whose every method does nothing)
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (t, k) => (k in t ? t[k] : k === 'canvas' ? undefined : k === 'measureText' ? () => ({ width: 0 }) : k === 'fillRect' ? (...a: number[]) => { fills.push([String(t.fillStyle), ...a]); } : () => undefined),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext'];
});

describe('Export Picture bitmap size', () => {
  // a drawing 1,000 points square at 600 dpi wants 8,334 px a side (69 MP)
  const pic = { box: { x1: 0, y1: 0, x2: 1000, y2: 1000 }, items: [] };

  it('is held to 64 MP when the export limits are given', () => {
    const { canvas } = pictureCanvas(new Doc(), pic as never, 600, undefined, { maxSide: EXPORT_MAX_SIDE, maxPixels: EXPORT_MAX_PIXELS });
    // √(64e6 / 1e6) = 8 px a point
    expect(canvas.width).toBe(8000);
    expect(canvas.height).toBe(8000);
  });

  it('keeps the smaller limit for other pictures', () => {
    const { canvas } = pictureCanvas(new Doc(), pic as never, 600);
    // √(12e6 / 1e6) ≈ 3.46 px a point
    expect(canvas.width).toBe(Math.ceil(1000 * Math.sqrt(12)));
  });

  it('paints the background on the same canvas, first', () => {
    fills.length = 0;
    const { canvas } = pictureCanvas(new Doc(), { box: { x1: 0, y1: 0, x2: 100, y2: 50 }, items: [] } as never, 144, undefined, { background: '#ffffff' });
    expect(fills[0]).toEqual(['#ffffff', 0, 0, canvas.width, canvas.height]);
  });
});
