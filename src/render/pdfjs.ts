// PDF.js, loaded when a PDF is first opened, and the files it fetches while it draws: the picture
// decoders scanned PDFs need (JPEG 2000, JBIG2, fax) and the character maps of Chinese, Japanese
// and Korean PDFs. The app carries them (scripts/pdfjs-files.mjs), so they work offline.
// Its "legacy" build, which brings the newest JavaScript it uses with it: the Mac and Linux app
// windows don't have all of it.

import { version } from 'pdfjs-dist/package.json';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

/** Where the files are: beside the page, in the web version and the desktop app alike. */
const folder = (): string => new URL(`pdfjs-${version}/`, document.baseURI).href;

/**
 * Fetches one of the files for PDF.js's worker. PDF.js's own way reads the answer with
 * Response.bytes(), which older WebKit hasn't got.
 */
class PdfFiles {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    // (its stand-in fonts aren't carried: the computer's own are used)
    if (kind === 'standardFontDataUrl') throw new Error('No stand-in fonts are carried.');
    const r = await fetch(folder() + filename);
    if (!r.ok) throw new Error(`${filename} could not be loaded.`);
    return new Uint8Array(await r.arrayBuffer());
  }
}

/** PDF.js with its worker set, and a PDF being opened (`task.promise`; call `task.destroy()` when done with it). */
export async function pdfTask(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('../pdf-worker?worker&url')).default;
  }
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    BinaryDataFactory: PdfFiles,
    // (the worker imports a decoder's JavaScript form from here itself, where its WebAssembly can't run)
    wasmUrl: folder(),
    cMapUrl: folder(),
  });
  return { pdfjs, task };
}

/** Whether a page just drawn left a picture out: PDF.js draws a page without a picture it can't decode, and only logs it. */
export async function picturesLeftOut(page: PDFPageProxy): Promise<boolean> {
  const lost = (objs: unknown): Set<string> => {
    const out = new Set<string>();
    // (each picture by its id: null for one that could not be decoded)
    for (const [id, data] of (objs ?? []) as Iterable<[string, unknown]>) if (data === null) out.add(id);
    return out;
  };
  if (lost(page.objs).size) return true;
  // (a picture on several pages is kept for the whole PDF: is it on this one?)
  const shared = lost(page.commonObjs);
  if (!shared.size) return false;
  const ops = await page.getOperatorList();
  return ops.argsArray.some((args: unknown) => Array.isArray(args) && typeof args[0] === 'string' && shared.has(args[0]));
}
