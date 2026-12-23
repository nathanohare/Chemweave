// @vitest-environment jsdom
//
// A sheet dense with structures (coordinators #1365): more small pictures on screen than were kept at most, made a few
// a frame, never settled, the sheet drawing itself again without end.

import { describe, it, expect, vi } from 'vitest';
import { StructurePictures } from '../src/ui/structure-pictures';
import type { Structure } from '../src/sheet/workbook';

const made = vi.hoisted(() => ({ canvases: 0, recorded: 0, w: 40, h: 30 }));
vi.mock('../src/render/picture', () => ({
  recordPicture: () => { made.recorded++; return { box: { x1: 0, y1: 0, x2: 10, y2: 10 } }; },
  pictureCanvas: () => { made.canvases++; const canvas = document.createElement('canvas'); canvas.width = made.w; canvas.height = made.h; return { canvas }; },
}));
vi.mock('../src/sheet/structure-doc', () => ({ structureDoc: () => ({}) }));

const style = {} as never;
const cells = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ id: from + i, contents: {} }) as unknown as Structure);

/** The sheet's own way: every cell asked for each frame, at most six pictures made in one. The frames it takes to settle. */
function frames(pics: StructurePictures, list: Structure[], most: number): number {
  for (let f = 1; f <= most; f++) {
    let budget = 6, missing = false;
    for (const s of list) {
      pics.box(s);
      if (pics.bitmap(s, 1, false)) continue;
      if (budget-- > 0) pics.bitmap(s, 1, true); else missing = true;
    }
    if (!missing) return f;
  }
  return Infinity;
}

describe('Pictures of a sheet dense with structures', () => {
  it('900 small pictures on screen are each made once, and the sheet settles', () => {
    Object.assign(made, { canvases: 0, w: 40, h: 30 });
    const pics = new StructurePictures(() => style);
    // (150 frames of six; no source needed)
    expect(frames(pics, cells(900, 1), 200)).toBe(150);
    expect(made.canvases).toBe(900);
  });

  it('large pictures are still let go, so the memory held stays bounded', () => {
    Object.assign(made, { canvases: 0, w: 600, h: 400 });
    const pics = new StructurePictures(() => style);
    for (const s of cells(1000, 5001)) pics.bitmap(s, 1, true);
    const held = [...(pics as unknown as { bitmaps: Map<string, { canvas: HTMLCanvasElement }> }).bitmaps.values()];
    // (at most 400 kept for later, or 36 million pixels when more were just used)
    expect(held.length).toBeLessThanOrEqual(400);
  });

  it('large pictures no longer shown go once their pixels pass the limit, however few they are', () => {
    vi.useFakeTimers();
    try {
      Object.assign(made, { canvases: 0, w: 1000, h: 1000 });
      const pics = new StructurePictures(() => style);
      const list = cells(100, 20001);
      for (const s of list) pics.bitmap(s, 1, true);
      vi.advanceTimersByTime(5000);
      pics.bitmap(cells(1, 30001)[0], 1, true);
      const held = (pics as unknown as { bitmaps: Map<string, unknown> }).bitmaps;
      // (36 million pixels are 36 pictures of 1,000 × 1,000)
      expect(held.size).toBe(36);
    } finally { vi.useRealTimers(); }
  });

  it('drawings of more structures than are kept are not recorded again on every frame', () => {
    Object.assign(made, { recorded: 0, w: 4, h: 4 });
    const pics = new StructurePictures(() => style);
    const list = cells(1700, 10001);
    for (let pass = 0; pass < 3; pass++) for (const s of list) pics.box(s);
    expect(made.recorded).toBe(1700);
  });
});
