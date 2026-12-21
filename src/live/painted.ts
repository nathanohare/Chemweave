// Where the things on a drawing are, as painted: a text box as wide and tall as its lines (turned
// too), an arrow as far as it curves, a shape with its line and shadow. For what must not be drawn
// over, printed short or pointed at wrongly: the pages in use, Expand Generic Structure, the edge arrows.

import type { Doc } from '../model';
import type { Rect } from '../geom';
import type { Measure } from '../editor/arrange';
import { figureHeld } from '../editor/frames';
import { arrowBox, paintedBox } from '../objects';
import { isHidden, shownFragments } from './visible';

export interface PaintedThing { what: 'structure' | 'text' | 'arrow' | 'shape'; box: Rect }

/** The painted box of each text box, arrow and shape; with `shownOnly`, not of the hidden ones (nor of what goes with a hidden figure). */
export function paintedObjects(doc: Doc, shownOnly = false): PaintedThing[] {
  const held = shownOnly ? figureHeld(doc).hidden : null;
  const out: PaintedThing[] = [];
  for (const c of doc.captions.values()) if (!held || !(isHidden(c) || held.captions.has(c.id))) out.push({ what: 'text', box: doc.captionExtent(c) });
  for (const r of doc.arrows.values()) if (!held || !(isHidden(r) || held.arrows.has(r.id))) out.push({ what: 'arrow', box: arrowBox(r) });
  for (const s of doc.shapes.values()) if (!held || !isHidden(s)) out.push({ what: 'shape', box: paintedBox(s, doc.style.lineWidth) });
  return out;
}

/** What an arrow at the window's edge can point to: each structure that is shown and, with `everything`, the text, arrows and shapes that are. */
export function edgeTargets(doc: Doc, everything: boolean): PaintedThing[] {
  const list: PaintedThing[] = shownFragments(doc).map((f) => {
    const box = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    for (const id of f) {
      const p = doc.atoms.get(id)!;
      box.x1 = Math.min(box.x1, p.x); box.y1 = Math.min(box.y1, p.y); box.x2 = Math.max(box.x2, p.x); box.y2 = Math.max(box.y2, p.y);
    }
    return { what: 'structure', box };
  });
  return everything ? list.concat(paintedObjects(doc, true)) : list;
}

/** How far right anything on the drawing reaches, hidden things too (they can be shown again): what is drawn past it covers nothing. -Infinity on an empty drawing. */
export function rightOfEverything(doc: Doc, m: Measure): number {
  let right = -Infinity;
  for (const a of doc.atoms.values()) {
    right = Math.max(right, a.x);
    if (a.label || a.z !== 6) for (const b of m.atomBoxes(a)) right = Math.max(right, b.x2);
  }
  for (const o of paintedObjects(doc)) right = Math.max(right, o.box.x2);
  return right;
}
