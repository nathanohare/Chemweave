// How the words in an empty placeholder ("Click to add title") show on the slide being edited: in a
// gray that can be read on what is behind them, and not over a table, chart or structure put there.

import type { Doc, Shape } from '../model';
import type { Rect } from '../geom';
import { shapeHit, shapeRect } from '../objects';
import { contrastRatio, fillOver, hexOf, luminance } from '../accessibility';

/** The usual gray, a light one for a dark place and a dark one for a middling place. */
export const PROMPT_INK = '#8a909b';
const INKS = [PROMPT_INK, '#dde1e7', '#3c424c'];
/** The least contrast (WCAG 2.2's ratio) the usual gray is kept at, on something lighter: it has 3.2 on white. */
const ENOUGH = 2.5;

/** The color for the words at `box` on a slide: what is there is the background (`ground`: the colors of a gradient), the template's shapes (`behind`, back to front) and the slide's own filled shapes. */
export function promptInk(doc: Doc, box: Rect, behind: readonly Shape[], ground: readonly string[] = [doc.background]): string {
  const mid = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
  const own = [...doc.shapes.values()].filter((s) => (s.kind === 'rect' || s.kind === 'oval' || s.kind === 'geo') && s.filled && !s.picFill && shapeHit(s, mid, 0)).sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  let seen = ground.map((c) => hexOf(c) ?? '#ffffff');
  for (const s of [...behind.filter((x) => shapeHit(x, mid, 0)), ...own]) if (!s.hidden && (s.transparency ?? 0) < 1) seen = fillOver(s, seen);
  // (of a fill that runs from one color to another, the one hardest to read on)
  const under = seen.map(hexOf).filter((x): x is string => !!x), of = (ink: string) => Math.min(21, ...under.map((c) => contrastRatio(ink, c)));
  if (under.every((c) => luminance(c) > luminance(PROMPT_INK)) && of(PROMPT_INK) >= ENOUGH) return PROMPT_INK;
  return INKS.reduce((a, b) => (of(b) > of(a) ? b : a));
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
