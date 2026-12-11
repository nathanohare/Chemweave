/** PDF text pieces placed as a page is shown, for the readers that read text from PDFs. */

/** A text piece as pdf.js gives it. */
export interface PdfPiece { str: string; transform: number[]; width: number; fontName?: string; hasEOL?: boolean }

const timesMatrix = (m: number[], n: number[]): number[] =>
  [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/**
 * A PDF page's text pieces placed as the page is shown, for pdfSpans: with the height they are
 * measured from (`top`) and the page's height. A page with a /Rotate (often a landscape page) is
 * shown turned, and its text, upright as shown, is turned in the page's own coordinates; placed
 * as shown, it is read as upright text, and its places are those of the page as cut() draws it.
 * Text written upright on such a page (shown on its side) is placed as written (`turned` false): a
 * reader that cuts pictures from the page by its text's places (Import SI's spectra, si-import-pdf.ts)
 * draws and measures it as written too.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function shownPage<T extends { transform: number[] }>(page: any, items: T[]): { items: T[]; top: number; height: number; turned: boolean } {
  const rotate = (((Number(page.rotate) || 0) % 360) + 360) % 360;
  if (!rotate) return { items, top: page.view[3], height: page.view[3] - page.view[1], turned: false };
  const view = page.getViewport({ scale: 1 });
  const [a, b, c, d, e, f] = view.transform as number[];
  // (the view's places run down from its top; pdfSpans's run up from `top`)
  const turn = [a, -b, c, -d, e, view.height - f];
  const turned = items.map((it) => ({ ...it, transform: timesMatrix(turn, it.transform) }));
  // (only when its text is written turned, to read upright as shown: text written upright on the page, which
  // shows it on its side, is read as written, as before, where turning it would make its rows columns)
  // (upright: running left to right, not upside down, as a page turned 180° shows text written upright)
  const level = (m: number[]) => m[0] > 0 && Math.abs(m[0]) >= Math.abs(m[1]);
  const asShown = turned.filter((it) => level(it.transform)).length, asWritten = items.filter((it) => level(it.transform)).length;
  // (a page with no text read level either way, a scanned spectrum, is shown turned, as before)
  if (asWritten > 0 && asShown <= asWritten) return { items, top: page.view[3], height: page.view[3] - page.view[1], turned: false };
  return { items: turned, top: view.height, height: view.height, turned: true };
}
