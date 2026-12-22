// PNG pictures for the command line and the MCP server. Node has no canvas, so the drawing's own
// SVG (the app's picture of it) is turned into pixels by resvg (WebAssembly, MPL-2.0), with the
// fonts the app's PDF export uses (png-fonts.ts): the bundled free fonts and their stand-ins
// (Arimo for Arial, Tinos for Times New Roman, Cousine for Courier New, same letter widths, SIL
// Open Font License), then the Noto fonts for symbols, arrows and other scripts.

import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg, type ResvgRenderOptions } from '@resvg/resvg-wasm';
import { pngWithDpi } from '../render/emf-read';
import { bitmapScale, pictureSvg, EXPORT_MAX_SIDE, type Picture } from '../render/picture';
import { dataUrl, svgSize } from '../render/images';
import { fitFonts } from './png-fonts';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));

/**
 * The most pixels in a picture made here: fewer than the app's 64 million, since the command line
 * and MCP server often run beside other programs (25 million pixels take about 300 MB while drawn).
 */
export const CLI_MAX_PIXELS = 25e6;

let wasm: Promise<void> | null = null;

/** resvg's WebAssembly, started once (a failure is not kept: the next picture tries again). */
function start(): Promise<void> {
  if (!wasm) {
    const beside = join(here, 'resvg', 'index_bg.wasm');
    const made = (async () => initWasm(readFileSync(existsSync(beside) ? beside : join(dirname(require.resolve('@resvg/resvg-wasm')), 'index_bg.wasm'))))();
    wasm = made;
    made.catch(() => { if (wasm === made) wasm = null; });
  }
  return wasm;
}

/** Backgrounds already checked, so a color is tried once however many pictures use it. */
const goodColors = new Set<string>();

/** Refuses a background that isn't a color resvg can read, with words a person can act on. */
export async function checkColor(color: string): Promise<void> {
  if (goodColors.has(color)) return;
  await start();
  try {
    // (resvg reads the color only when it draws)
    const r = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>', { background: color });
    try { r.render().free(); } finally { r.free(); }
    goodColors.add(color);
  } catch {
    throw new Error(`"${color}" is not a color: give a name such as white, or #ffffff, or rgb(255, 255, 255).`);
  }
}

export interface PngOptions {
  /** Dots per inch (300 when left out); turned down for very large drawings. */
  dpi?: number;
  /** A CSS color behind the drawing; transparent when left out. */
  background?: string;
}

/**
 * A picture of a drawing as PNG, with its resolution recorded in it; the dpi used comes back too,
 * with notes (characters no font here has).
 */
export async function picturePng(p: Picture, o: PngOptions = {}): Promise<{ png: Uint8Array; dpi: number; notes: string[] }> {
  if (o.background) await checkColor(o.background);
  await start();
  const w = p.box.x2 - p.box.x1, h = p.box.y2 - p.box.y1;
  // (the SVG is sized in points; resvg counts 96 pixels to the inch)
  const perPoint = bitmapScale(w, h, o.dpi ?? 300, EXPORT_MAX_SIDE, CLI_MAX_PIXELS);
  const fitted = fitFonts(pictureSvg(p));
  const r = new Resvg(fitted.svg, {
    fitTo: { mode: 'zoom', value: perPoint * 72 / 96 },
    ...(o.background ? { background: o.background } : {}),
    font: { fontBuffers: fitted.fonts, defaultFontFamily: fitted.defaultFamily, sansSerifFamily: fitted.defaultFamily },
  });
  try {
    const img = r.render();
    try {
      const dpi = Math.max(1, Math.round(perPoint * 72));
      const notes = fitted.missing.length ? [`no font here has ${fitted.missing.map((c) => `${c} (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')})`).join(', ')}, drawn as an empty box`] : [];
      return { png: pngWithDpi(img.asPng(), dpi), dpi, notes };
    } finally {
      img.free();
    }
  } finally {
    r.free();
  }
}

/** An SVG picture as a PNG, up to the requested width (and height, when given: it fits both) and within the bitmap limits. */
export async function svgPng(svg: string, w: number, h?: number, background?: string): Promise<Uint8Array> {
  await start();
  const fitted = fitFonts(svg);
  const font = { fontBuffers: fitted.fonts, defaultFontFamily: fitted.defaultFamily, sansSerifFamily: fitted.defaultFamily };
  // The SVG's own shape (Office may show it at another): read from its tag, or from the rasterizer
  // without fonts when the tag gives no size of its own.
  let size = svgSize(fitted.svg);
  if (!size) {
    const source = new Resvg(fitted.svg);
    try { size = svgSize(source.toString()); } finally { source.free(); }
  }
  if (!size || !Number.isFinite(size.h / size.w)) throw new Error('The SVG picture has no usable size.');
  const ratio = size.h / size.w;
  // (a height asked for too: the width is turned down only when the picture's own shape, at the width asked for,
  // would be more than a pixel taller; a picture too tall for even one pixel of width is made to the height instead, or, where that would
  // be less than half a pixel wide, which cannot be drawn, one pixel wide and then pressed down to the height)
  const limit = h !== undefined && h > 0 && Number.isFinite(h) ? h : undefined;
  let requested = Math.max(1, Math.round(w));
  let byHeight = false, press = false;
  if (limit !== undefined && requested * ratio > limit + 1) {
    const fit = Math.floor(limit / ratio);
    if (fit >= 1) requested = fit; else { requested = 1; byHeight = limit / ratio >= 0.5; press = !byHeight; }
  }
  const width = Math.floor(requested * bitmapScale(requested, requested * ratio, 72, EXPORT_MAX_SIDE, CLI_MAX_PIXELS));
  // Leave room for the rasterizer to round up the second dimension.
  const maxHeight = Math.min(EXPORT_MAX_SIDE, Math.floor(CLI_MAX_PIXELS / Math.max(1, width)));
  const cappedWidth = Math.min(width, Math.floor(maxHeight / ratio));
  const fitTo = byHeight ? { mode: 'height' as const, value: Math.max(1, Math.min(maxHeight, Math.floor(limit!))) } : cappedWidth >= 1 ? { mode: 'width' as const, value: cappedWidth } : { mode: 'height' as const, value: maxHeight };
  // (so tall, or so wide, that nothing of its thin side is left at that size: drawn stretched, one pixel across)
  if (maxHeight / ratio < 0.5) return stretched(fitted.svg, font, 1, Math.max(1, Math.min(maxHeight, Math.floor(limit ?? maxHeight))), background);
  if (cappedWidth >= 1 && cappedWidth * ratio < 0.5) return stretched(fitted.svg, font, cappedWidth, 1, background);
  const r = new Resvg(fitted.svg, { fitTo, font, ...(background ? { background } : {}) });
  try {
    const img = r.render();
    try { return press ? pressed(img.asPng(), Math.max(1, Math.floor(limit!))) : img.asPng(); } finally { img.free(); }
  } finally {
    r.free();
  }
}

/** An SVG picture drawn `w` by `h` pixels, whatever its own shape. */
function stretched(svg: string, font: ResvgRenderOptions['font'], w: number, h: number, background?: string): Uint8Array {
  // (as the rasterizer writes it out: no prolog, its size in pixels, its text as outlines)
  const source = new Resvg(svg, { font });
  let plain: string;
  try { plain = source.toString(); } finally { source.free(); }
  const size = svgSize(plain);
  if (!size) throw new Error('The SVG picture has no usable size.');
  const r = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${size.w} ${size.h}" preserveAspectRatio="none">${plain}</svg>`, background ? { background } : {});
  try {
    const img = r.render();
    try { return img.asPng(); } finally { img.free(); }
  } finally {
    r.free();
  }
}

/** A PNG one pixel wide made `h` pixels high, whatever its own shape (Office shows it stretched to its box all the same). */
function pressed(png: Uint8Array, h: number): Uint8Array {
  const r = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="${h}"><image width="1" height="${h}" preserveAspectRatio="none" href="${dataUrl(png, 'image/png')}"/></svg>`);
  try {
    const img = r.render();
    try { return img.asPng(); } finally { img.free(); }
  } finally {
    r.free();
  }
}
