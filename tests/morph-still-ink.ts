// Compares what the reaction animation paints with what the still drawing does: both are recorded
// as vector pictures, turned into pixels (resvg) and compared, each one's ink against the other's,
// letting a line's edge be off by a third of a point (the ends of plain lines are rounder in the
// animation). Used by tests/batch-1519-morph.test.ts.

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { Doc } from '../src/model';
import { VectorContext, VecPath, type Item } from '../src/render/vector';
import { itemsToSvg } from '../src/render/svg';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { sceneOf, type MScene } from '../src/morph/scene';
import { frame, type FrameData } from '../src/morph/frame';
import { paintFrame } from '../src/morph/paint';
import type { Mapping } from '../src/morph/mapping';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
export const newRenderer = () => { const r = new Renderer(noCanvas, noCanvas); r.showWarnings = false; r.makePath = () => new VecPath() as unknown as Path2D; return r; };
export const arial = <T>(fn: () => T): T => withMeasure((t, s) => arialWidth(t, s), fn);

let ready: Promise<void> | null = null;
export const startPixels = () => (ready ??= initWasm(readFileSync(join(dirname(createRequire(import.meta.url).resolve('@resvg/resvg-wasm')), 'index_bg.wasm'))));

const SCALE = 6, SLACK = 2;
export interface Area { x1: number; y1: number; x2: number; y2: number }

export function stillItems(doc: Doc): Item[] {
  const ctx = new VectorContext();
  arial(() => newRenderer().drawDocument(ctx as unknown as CanvasRenderingContext2D, doc));
  return ctx.items;
}
export function frameItems(F: FrameData, sc: MScene, t: number): Item[] {
  const ctx = new VectorContext();
  paintFrame(ctx as unknown as CanvasRenderingContext2D, F, sc.style, t);
  return ctx.items;
}
export const wholeScene = (doc: Doc): MScene => arial(() => sceneOf(doc, doc.atoms.keys(), newRenderer()));
/** Pairs each atom and bond with the one of the same id. */
export const sameIds = (A: MScene, B: MScene): Mapping => ({
  nmap: new Map([...A.nodes.keys()].filter((k) => B.nodes.has(k)).map((k) => [k, k])), bmap: new Map([...A.bonds.keys()].filter((k) => B.bonds.has(k)).map((k) => [k, k])), shifts: new Map(), slides: [],
});
export const frameOf = (A: MScene, B: MScene, t: number): Item[] => frameItems(frame(A, B, sameIds(A, B), t), A, t);

/** The picture's pixels: how dark each is, and its red, green and blue. */
export function pixels(items: Item[], box: Area): { w: number; h: number; px: Uint8Array } {
  const svg = itemsToSvg(items.filter((it) => it.kind === 'path'), box);
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: Math.round((box.x2 - box.x1) * SCALE) }, background: '#ffffff' });
  const got = r.render();
  const out = { w: got.width, h: got.height, px: got.pixels };
  got.free(); r.free();
  return out;
}

/** How many of the darker pixels of each picture have no ink of the other near them. */
export function inkApart(a: Item[], b: Item[], box: Area): number {
  const pa = pixels(a, box), pb = pixels(b, box);
  const dark = (p: { px: Uint8Array }, i: number) => 765 - p.px[4 * i] - p.px[4 * i + 1] - p.px[4 * i + 2];
  let n = 0;
  for (const [p, q] of [[pa, pb], [pb, pa]]) {
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      if (dark(p, y * p.w + x) < 500) continue;
      let near = false;
      for (let v = Math.max(0, y - SLACK); v <= Math.min(p.h - 1, y + SLACK) && !near; v++) for (let u = Math.max(0, x - SLACK); u <= Math.min(p.w - 1, x + SLACK); u++) if (dark(q, v * q.w + u) >= 250) { near = true; break; }
      if (!near) n++;
    }
  }
  return n;
}
