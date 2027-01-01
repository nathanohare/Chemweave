// PDF.js, loaded when a PDF is first opened, and the files it fetches while it draws: the picture
// decoders scanned PDFs need (JPEG 2000, JBIG2, fax) and the character maps of Chinese, Japanese
// and Korean PDFs. The app carries them (scripts/pdfjs-files.mjs), so they work offline.
// Its "legacy" build, which brings the newest JavaScript it uses with it: the Mac and Linux app
// windows don't have all of it.

import pdfjsPackage from 'pdfjs-dist/package.json';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { said } from '../error-text';

/** Where the files are: beside the page, in the web version and the desktop app alike. */
const folder = (): string => new URL(`pdfjs-${pdfjsPackage.version}/`, document.baseURI).href;

/** What PDF.js is asked for besides the file: the options its getDocument takes. */
type Options = Omit<Extract<Parameters<typeof import('pdfjs-dist/legacy/build/pdf.mjs').getDocument>[0], { data?: unknown }>, 'data'>;

/**
 * PDF.js with its worker set, and a PDF being opened (`task.promise`; call `task.destroy()` when
 * done with it). `leftOut` says whether a page just drawn lacks a picture, and `files.missed`
 * whether one of the files could not be loaded, so that trying again may help.
 */
export async function pdfTask(bytes: Uint8Array, more: Options = {}) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('../pdf-worker?worker&url')).default;
  }
  const files = { missed: false };
  /** Fetches a file for the worker. PDF.js's own way reads the answer with Response.bytes(), which older WebKit hasn't got. */
  class PdfFiles {
    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
      // (its stand-in fonts aren't carried: the computer's own are used)
      if (kind === 'standardFontDataUrl') throw new Error('No stand-in fonts are carried.');
      try {
        const r = await fetch(folder() + filename);
        if (!r.ok) throw said`${filename} could not be loaded.`;
        return new Uint8Array(await r.arrayBuffer());
      } catch (e) {
        files.missed = true;
        throw e;
      }
    }
  }
  const open = (options: Options) => pdfjs.getDocument({
    data: bytes.slice(),
    // (outside a window, as in a test, there is nowhere to fetch the files from)
    // (the worker imports a decoder's JavaScript form from here itself, where its WebAssembly can't run)
    ...(typeof document === 'undefined' ? {} : { BinaryDataFactory: PdfFiles, wasmUrl: folder(), cMapUrl: folder() }),
    ...options,
  });
  const task = open(more);
  let strict: ReturnType<typeof open> | null = null;
  /** Whether it can lose a stencil: looked for once, not for each page. */
  let stencils: boolean | undefined;
  const destroy = task.destroy.bind(task);
  task.destroy = async () => { await Promise.all([strict?.destroy(), destroy()]); };

  /**
   * Whether a page just drawn left a picture out: PDF.js draws a page without a picture it can't
   * decode, and only logs it. A one-color stencil (as many JBIG2 scans are) it drops from the
   * page's list without a trace, so a PDF that can have one is read a second time, stopping at errors:
   * the list then ends where the stencil was.
   */
  async function leftOut(page: PDFPageProxy): Promise<boolean> {
    if (await picturesLost(page)) return true;
    if (!(stencils ??= mayLoseStencil(bytes))) return false;
    strict ??= open({ ...more, stopAtErrors: true });
    const all = await page.getOperatorList();
    try {
      const again = await (await strict.promise).getPage(page.pageNumber);
      const upTo = await again.getOperatorList();
      again.cleanup();
      return upTo.fnArray.length < all.fnArray.length;
    } catch {
      return true;
    }
  }
  return { pdfjs, task, files, leftOut };
}

/** Whether a PDF has stencils and a picture packed in a way that needs a decoder. (A picture's own entries are never packed.) */
function mayLoseStencil(b: Uint8Array): boolean {
  return holds(b, '/ImageMask') && ['/JBIG2Decode', '/JPXDecode', '/CCITTFaxDecode'].some((f) => holds(b, f));
}
/** Whether a name is in the file, its letters as they are or as their codes ("/Image#4Dask", ISO 32000-1, 7.3.5). */
function holds(b: Uint8Array, word: string): boolean {
  for (let i = b.indexOf(0x2f); i >= 0; i = b.indexOf(0x2f, i + 1)) {
    let k = 1, at = i + 1;
    for (; k < word.length; k++) {
      const code = b[at] === 0x23 ? parseInt(String.fromCharCode(b[at + 1] ?? 0, b[at + 2] ?? 0), 16) : -1;
      if ((code >= 0 ? code : b[at]) !== word.charCodeAt(k)) break;
      at += code >= 0 ? 3 : 1;
    }
    if (k === word.length) return true;
  }
  return false;
}

async function picturesLost(page: PDFPageProxy): Promise<boolean> {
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
