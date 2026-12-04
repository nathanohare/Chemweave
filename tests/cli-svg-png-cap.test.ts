// SVG pictures made into PNGs on the command line (chart and equation fallbacks): kept within the
// bitmap limits, the shape read from the SVG itself, and the fonts loaded once.

import { expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { addFigure } from '../src/cli/figures';
import { svgPng } from '../src/cli/png';

const { render, made } = vi.hoisted(() => ({
  made: [] as { font?: unknown }[],
  render: vi.fn((_fit: { mode: string; value: number } | undefined) => ({
    asPng: () => new Uint8Array([137, 80, 78, 71]),
    free: () => {},
  })),
}));

// Check the render request without allocating the oversized bitmap.
vi.mock('@resvg/resvg-wasm', () => ({
  initWasm: vi.fn(),
  Resvg: class {
    constructor(private svg: string, private opts: { fitTo?: { mode: string; value: number }; font?: unknown } = {}) { made.push(opts); }
    toString() { return this.svg; }
    render() { return render(this.opts.fitTo); }
    free() {}
  },
}));

it('caps a large chart fallback while keeping the chart at its requested size', async () => {
  const doc = new Doc();
  const { id, notes } = await addFigure(doc, 'chart', {
    data: [['Label', 'Count'], ['A', 2], ['B', 4]], width: 5000, height: 5000,
  });
  expect(notes).toEqual([]);
  expect(render).toHaveBeenLastCalledWith({ mode: 'width', value: 5000 });
  const s = doc.shapes.get(id)!;
  expect([s.x2 - s.x1, s.y2 - s.y1]).toEqual([5000, 5000]);
});

it('limits both sides using the SVG aspect ratio and keeps small images at full resolution', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="1000"/>';
  await svgPng(svg, 2000);
  expect(render).toHaveBeenLastCalledWith({ mode: 'width', value: 1581 });
  await svgPng(svg.replace('width="100"', 'width="10"'), 300);
  expect(render).toHaveBeenLastCalledWith({ mode: 'width', value: 160 });
  await svgPng(svg, 20);
  expect(render).toHaveBeenLastCalledWith({ mode: 'width', value: 20 });
});

it('reads the size from the SVG tag and loads the fonts only for the one render', async () => {
  made.length = 0;
  await svgPng('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="5"><text>A</text></svg>', 20);
  expect(made).toHaveLength(1);
  expect(made[0].font).toBeDefined();
  expect(render).toHaveBeenLastCalledWith({ mode: 'width', value: 20 });
});
