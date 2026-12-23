// @vitest-environment jsdom
//
// A large photo with Picture Format settings keeps its detail in files and copies. The pretend canvas
// here draws nothing; what is checked is its size.
import { beforeEach, describe, expect, it, vi } from 'vitest';

let img = { width: 40, height: 20, naturalWidth: 40, naturalHeight: 20 };
vi.mock('../src/render/images', async (orig) => ({
  ...(await orig<typeof import('../src/render/images')>()), imageFor: () => img, loadImage: async () => img,
}));

import { fxSrc } from '../src/render/picture-fx';
import type { PictureFx } from '../src/model';

// (each picture its own data, so none is found kept from the test before)
let n = 0;
const jpeg = () => `data:image/jpeg;base64,${btoa(`photo${++n}`)}`;
const size = (w: number, h: number) => { img = { width: w, height: h, naturalWidth: w, naturalHeight: h }; };

/** What was asked of each canvas saved: its size, and the kind of picture. */
let saved: { w: number; h: number; type?: string }[] = [];
beforeEach(() => {
  saved = [];
  size(40, 20);
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (t, k) => (k in t ? t[k] : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }) : () => ({ width: 0 })),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  const p = HTMLCanvasElement.prototype;
  p.getContext = (() => ctx) as never;
  p.toDataURL = function (this: HTMLCanvasElement, type?: string) { saved.push({ w: this.width, h: this.height, type }); return `data:${type};base64,AAAA`; };
  p.toBlob = function (this: HTMLCanvasElement, done: BlobCallback, type?: string) { saved.push({ w: this.width, h: this.height, type }); done({ arrayBuffer: async () => new Uint8Array([1]).buffer } as Blob); };
});
const GREY: PictureFx = { recolor: { kind: 'grey' } } as PictureFx;

describe('a photo with Picture Format settings, saved or copied', () => {
  it('keeps more than 4096 pixels a side', () => {
    size(6000, 4000);
    fxSrc({ src: jpeg(), fx: GREY });
    expect(saved[0]).toMatchObject({ w: 6000, h: 4000 });
    // (a photo too large for a canvas is made smaller, in proportion)
    size(20000, 10000);
    fxSrc({ src: jpeg(), fx: GREY });
    expect(saved[1].w).toBeLessThanOrEqual(8192);
    expect(saved[1].w / saved[1].h).toBeCloseTo(2, 2);
  });

  it('is made at the usual size when a canvas that large cannot be saved', () => {
    size(6000, 4000);
    const p = HTMLCanvasElement.prototype, made = p.toDataURL;
    // (what a browser gives for a canvas it can't save)
    p.toDataURL = function (this: HTMLCanvasElement, type?: string) { return this.width > 4096 ? 'data:,' : made.call(this, type); };
    expect(fxSrc({ src: jpeg(), fx: GREY })).toMatch(/^data:image\/jpeg/);
    expect(saved[0].w).toBe(4096);
  });
});
