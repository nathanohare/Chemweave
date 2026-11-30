// @vitest-environment jsdom
//
// Bug sweep, batch 4: the pictures of structures in cells. Failed before the fix.

import { describe, it, expect, vi } from 'vitest';
import { StructurePictures } from '../src/ui/structure-pictures';
import type { Structure } from '../src/sheet/workbook';

const made = vi.hoisted(() => ({ canvases: 0 }));
vi.mock('../src/render/picture', () => ({
  recordPicture: () => ({ box: { x1: 0, y1: 0, x2: 10, y2: 10 } }),
  pictureCanvas: () => { made.canvases++; return { canvas: document.createElement('canvas') }; },
}));
vi.mock('../src/sheet/structure-doc', () => ({ structureDoc: () => ({}) }));

const style = {} as never;

describe('Pictures of structures in cells', () => {
  it('more pictures on screen than the cache keeps are not made again on every pass', () => {
    const pics = new StructurePictures(() => style);
    const list = Array.from({ length: 450 }, (_, i) => ({ id: i + 1, contents: {} }) as unknown as Structure);
    for (const s of list) pics.bitmap(s, 1, true);
    const first = made.canvases;
    expect(first).toBe(450);
    // the next frames scan the same cells in the same order
    for (let pass = 0; pass < 3; pass++) for (const s of list) pics.bitmap(s, 1, true);
    expect(made.canvases).toBe(first);
  });
});
