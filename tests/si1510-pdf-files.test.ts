// The decoder files and character maps of PDF.js that the build and the dev server carry (scripts/pdfjs-files.mjs).

import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { FOLDER, pdfjsFiles } from '../scripts/pdfjs-files.mjs';

describe('the files the app carries for PDF.js', () => {
  it('are both forms of each decoder, every character map, and their licenses', () => {
    expect(FOLDER).toBe(`pdfjs-${pdfjs.version}`);
    const files = [...pdfjsFiles().keys()];
    expect(files).toEqual(expect.arrayContaining(['openjpeg.wasm', 'openjpeg_nowasm_fallback.js', 'jbig2.wasm', 'jbig2_nowasm_fallback.js', '90ms-RKSJ-H.bcmap', 'Adobe-Japan1-UCS2.bcmap', 'LICENSE_CMAPS', 'LICENSE_OPENJPEG', 'LICENSE_JBIG2']));
    // (fonts are bundled under the SIL Open Font License only)
    expect(files.filter((f) => /\.(?:pfb|ttf)$/.test(f))).toEqual([]);
    for (const f of pdfjsFiles().values()) expect(existsSync(f), f).toBe(true);
  });
});
