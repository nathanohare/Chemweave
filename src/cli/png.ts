// PNG pictures for the command line and the MCP server. Node has no canvas, so the drawing's own
// SVG (the app's picture of it) is turned into pixels by resvg (WebAssembly, MPL-2.0), with the
// app's free fonts: Arimo for Arial and Helvetica, Tinos for Times, Cousine for Courier (the
// same letter widths, SIL Open Font License), and Noto Sans Symbols for arrows and signs.

import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { woffToSfnt } from '../io/font-embed';
import { pngWithDpi } from '../render/emf-read';
import { bitmapScale, pictureSvg, EXPORT_MAX_SIDE, EXPORT_MAX_PIXELS, type Picture } from '../render/picture';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));

/**
 * A file shipped beside the built command line (dist-cli/<dir>/<name>), or else the package's own
 * (`path` inside it, found from where the package's main file is: their export maps hide the rest).
 */
function packageFile(dir: string, name: string, module: string, path: string): string {
  const beside = join(here, dir, name);
  return existsSync(beside) ? beside : join(dirname(require.resolve(module)), path);
}

/** The font files, as Fontsource ships them (WOFF, turned into TrueType for resvg). */
export const PNG_FONTS: { module: string; files: string[] }[] = [
  ...['arimo', 'tinos', 'cousine'].map((f) => ({
    module: `@fontsource/${f}`,
    files: ['latin', 'latin-ext', 'greek'].flatMap((sub) => ['400-normal', '400-italic', '700-normal', '700-italic'].map((w) => `files/${f}-${sub}-${w}.woff`)),
  })),
  { module: '@fontsource/noto-sans-symbols', files: ['files/noto-sans-symbols-symbols-400-normal.woff'] },
  { module: '@fontsource/noto-sans-symbols-2', files: ['files/noto-sans-symbols-2-symbols-400-normal.woff', 'files/noto-sans-symbols-2-math-400-normal.woff'] },
];

let ready: Promise<Uint8Array[]> | null = null;

/** resvg and the fonts, loaded once. */
function load(): Promise<Uint8Array[]> {
  if (!ready) {
    ready = (async () => {
      await initWasm(readFileSync(packageFile('resvg', 'index_bg.wasm', '@resvg/resvg-wasm', 'index_bg.wasm')));
      const fonts: Uint8Array[] = [];
      for (const f of PNG_FONTS) {
        for (const file of f.files) {
          const path = packageFile('fonts', file.replace(/^files\//, ''), f.module, file);
          fonts.push(woffToSfnt(new Uint8Array(readFileSync(path))));
        }
      }
      return fonts;
    })();
    // (a failure is not kept: the next picture tries again)
    ready.catch(() => { ready = null; });
  }
  return ready;
}

export interface PngOptions {
  /** Dots per inch (300 when left out); turned down for very large drawings. */
  dpi?: number;
  /** A CSS color behind the drawing; transparent when left out. */
  background?: string;
}

/** A picture of a drawing as PNG, with its resolution recorded in it; the dpi used comes back too. */
export async function picturePng(p: Picture, o: PngOptions = {}): Promise<{ png: Uint8Array; dpi: number }> {
  const fontBuffers = await load();
  const w = p.box.x2 - p.box.x1, h = p.box.y2 - p.box.y1;
  // (the SVG is sized in points; resvg counts 96 pixels to the inch)
  const perPoint = bitmapScale(w, h, o.dpi ?? 300, EXPORT_MAX_SIDE, EXPORT_MAX_PIXELS);
  const r = new Resvg(pictureSvg(p), {
    fitTo: { mode: 'zoom', value: perPoint * 72 / 96 },
    ...(o.background ? { background: o.background } : {}),
    font: { fontBuffers, defaultFontFamily: 'Arimo', sansSerifFamily: 'Arimo', serifFamily: 'Tinos', monospaceFamily: 'Cousine' },
  });
  try {
    const img = r.render();
    try {
      const dpi = Math.round(perPoint * 72);
      return { png: pngWithDpi(img.asPng(), dpi), dpi };
    } finally {
      img.free();
    }
  } finally {
    r.free();
  }
}
