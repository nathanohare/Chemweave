// How the words in an empty placeholder ("Click to add title") show on the slide being edited: in a
// gray that can be read on what is behind them, and not over a table, chart or structure put there.

import type { Doc, Shape } from '../model';
import type { Rect } from '../geom';
import { shapeHit, shapeRect } from '../objects';
import { colorChannels } from '../render/css-color';

/** The usual gray, a light one for a dark place and a dark one for a middling place. */
export const PROMPT_INK = '#8a909b';
const INKS = [PROMPT_INK, '#dde1e7', '#3c424c'];
/** The least contrast (WCAG 2.2's ratio) the usual gray is kept at, on something lighter: it has 3.2 on white. */
const ENOUGH = 2.5;

type RGB = [number, number, number];
const rgbOf = (c: string | undefined): RGB | null => { const v = c ? colorChannels(c.trim().toLowerCase()) : null; return v ? [v[0], v[1], v[2]] : null; };
const luminance = (c: RGB): number => {
  const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: RGB, b: RGB): number => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** The color for the words at `box` on a slide: what is there is the background, the template's shapes (`behind`, back to front) and the slide's own filled shapes. */
export function promptInk(doc: Doc, box: Rect, behind: readonly Shape[]): string {
  const mid = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
  let under = rgbOf(doc.background) ?? [255, 255, 255];
  const own = [...doc.shapes.values()].filter((s) => (s.kind === 'rect' || s.kind === 'oval' || s.kind === 'geo') && s.filled && !s.picFill).sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  for (const s of [...behind, ...own]) {
    if (s.hidden || !shapeHit(s, mid, 0)) continue;
    const c = rgbOf(s.fillColor ?? s.color ?? '#000000'), t = Math.max(0, Math.min(1, s.transparency ?? 0));
    if (c) under = under.map((v, k) => c[k] * (1 - t) + v * t) as RGB;
  }
  const of = (ink: string) => contrast(rgbOf(ink)!, under);
  return luminance(under) > luminance(rgbOf(PROMPT_INK)!) && of(PROMPT_INK) >= ENOUGH ? PROMPT_INK : INKS.reduce((a, b) => (of(b) > of(a) ? b : a));
}

/** Whether a table, chart, equation, video or structure of the slide lies over the words at `box`. */
export function promptCovered(doc: Doc, box: Rect): boolean {
  for (const s of doc.shapes.values()) {
    if (s.hidden || !(s.table || s.chart || s.math || s.video)) continue;
    const r = shapeRect(s);
    if (r.x1 < box.x2 && r.x2 > box.x1 && r.y1 < box.y2 && r.y2 > box.y1) return true;
  }
  return doc.atomsIn(box).some((a) => !a.ole?.hidden && a.x >= box.x1 && a.x <= box.x2 && a.y >= box.y1 && a.y <= box.y2);
}
