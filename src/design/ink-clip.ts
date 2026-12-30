// Ink on the clipboard: the lines picked with Lasso Select on a document's page or a sheet's cells,
// in the clipboard's HTML, so they paste in this window or another as the same ink.

import type { Stroke } from './ink';
import { INK_WIDEST } from './geo';

const MARK = 'data-chemweave-ink';
/** More than any copy made here holds: a page's own, made up or damaged. */
const MOST_LINES = 5000, MOST_POINTS = 200_000, MOST_TEXT = 20_000_000;
/** How far down ink can be, in points: past the last row of a sheet whose rows are all as tall as rows go (1,048,576 of 409.5 pt, Excel's tallest). */
const FAR = 5e8;

/** Why lines of ink can't be copied or cut, which a paste would not take (inkFromClip); null when they can. `html`: what inkClipHtml made of them. */
export function inkRefused(strokes: readonly Stroke[], html: string): string | null {
  const much = strokes.length > MOST_LINES ? [MOST_LINES, 'lines'] as const : strokes.reduce((n, s) => n + s.pts.length, 0) > MOST_POINTS || html.length > MOST_TEXT ? [MOST_POINTS, 'points'] as const : null;
  if (much) return `The ink was not copied or cut: it has more than ${much[0].toLocaleString('en-US')} ${much[1]}. Select less of it.`;
  return inkFromClip(html) ? null : 'The ink was not copied or cut: some of it has a color, width or place that can’t be read.';
}

/** Lines of ink as clipboard HTML. */
export function inkClipHtml(strokes: Stroke[]): string {
  const rd = (x: number) => Math.round(x * 100) / 100;
  const list = strokes.map((s) => [s.tool, s.color, s.width, s.transparency ?? 0, s.pts.flatMap((p) => [rd(p.x), rd(p.y)])]);
  return `<span ${MARK}="${encodeURIComponent(JSON.stringify(list))}"></span>`;
}

/** The lines of ink in clipboard HTML, checked (any page or program can have written it); null when it holds none. */
export function inkFromClip(html: string | null | undefined): Stroke[] | null {
  if (!html || html.length > MOST_TEXT || !html.includes(MARK)) return null;
  const text = /data-chemweave-ink="([^"]*)"/.exec(html)?.[1];
  if (!text) return null;
  let list: unknown;
  try { list = JSON.parse(decodeURIComponent(text)); } catch { return null; }
  if (!Array.isArray(list) || list.length > MOST_LINES) return null;
  const out: Stroke[] = [];
  let points = 0;
  for (const one of list) {
    if (!Array.isArray(one)) return null;
    const [tool, color, width, transparency, at] = one as unknown[];
    if ((tool !== 'pen' && tool !== 'highlighter') || typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color) || !Array.isArray(at) || !at.length || at.length % 2 || (points += at.length / 2) > MOST_POINTS) return null;
    if (typeof width !== 'number' || !(width > 0) || typeof transparency !== 'number' || !(transparency >= 0 && transparency <= 1)) return null;
    if (!at.every((v) => typeof v === 'number' && Math.abs(v) < FAR)) return null;
    out.push({ tool, color: color.toLowerCase(), width: Math.max(0.1, Math.min(INK_WIDEST, width)), transparency, pts: Array.from({ length: at.length / 2 }, (_, i) => ({ x: at[2 * i] as number, y: at[2 * i + 1] as number })) });
  }
  return out.length ? out : null;
}
