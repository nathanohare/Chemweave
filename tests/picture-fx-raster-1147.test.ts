// @vitest-environment jsdom
//
// A picture whose effects hide part of it (cut to a shape, its background removed, a color made see-through) is drawn on a
// canvas (the screen, Windows bitmap copy, the PNG Office gets) from a decoded copy with the effects worked in. When that
// copy can't be made (the canvas for it could not be had) the picture is left out as a gray box, never drawn whole with
// the hidden part in it, as the vector path does (#1147 outside review, round 3).
import { describe, it, expect, vi } from 'vitest';

const IMG = { width: 4, height: 2, naturalWidth: 4, naturalHeight: 2 };
vi.mock('../src/render/images', async (orig) => ({ ...(await orig<typeof import('../src/render/images')>()), imageFor: () => IMG }));
vi.mock('../src/render/picture-fx', async (orig) => ({ ...(await orig<typeof import('../src/render/picture-fx')>()), fxCanvas: () => null }));

import { Renderer } from '../src/render/renderer';
import type { Shape } from '../src/model';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;

/** A pretend canvas that notes the pictures drawn on it. */
function recorder() {
  const drawn: unknown[] = [];
  const state: Record<string | symbol, unknown> = { lineWidth: 1, globalAlpha: 1 };
  const ctx = new Proxy(state, {
    get: (t, k) => {
      if (k in t) return t[k];
      if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (k === 'drawImage') return (img: unknown) => { drawn.push(img); };
      return () => undefined;
    },
    set: (t, k, v) => { t[k] = v; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn };
}

const pic = (fx?: Shape['fx']): Shape => ({ id: 1, kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'data:image/png;base64,AAAA', px: { w: 4, h: 2 }, ...(fx ? { fx } : {}) } as Shape);
const draw = (s: Shape) => {
  const r = new Renderer(noCanvas, noCanvas);
  const rec = recorder();
  (r as unknown as Record<string, (...a: unknown[]) => void>).drawPicture(rec.ctx, s, 0, 0, 40, 20);
  return rec.drawn;
};

describe('a picture whose effects hide part of it, drawn on a canvas without its effects copy (#1147 outside review)', () => {
  it('is not drawn whole when its effects copy cannot be made', () => {
    for (const fx of [{ clear: '#ffffff' }, { shape: 'ellipse' }, { bg: { keep: [], drop: [] } }] as Shape['fx'][]) expect(draw(pic(fx))).not.toContain(IMG);
  });

  it('is still drawn when its effects hide nothing, or it has none', () => {
    expect(draw(pic({ recolor: { kind: 'grey' } } as Shape['fx']))).toContain(IMG);
    expect(draw(pic())).toContain(IMG);
  });
});
