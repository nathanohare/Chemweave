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
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function shownPage<T extends { transform: number[] }>(page: any, items: T[]): { items: T[]; top: number; height: number } {
  const rotate = (((Number(page.rotate) || 0) % 360) + 360) % 360;
  if (!rotate) return { items, top: page.view[3], height: page.view[3] - page.view[1] };
  const view = page.getViewport({ scale: 1 });
  const [a, b, c, d, e, f] = view.transform as number[];
  // (the view's places run down from its top; pdfSpans's run up from `top`)
  const turn = [a, -b, c, -d, e, view.height - f];
  return { items: items.map((it) => ({ ...it, transform: timesMatrix(turn, it.transform) })), top: view.height, height: view.height };
}
