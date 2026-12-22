// Where a new compound number goes when a yield or other text is under its structure already
// (Number Compounds, Add ID Label): below that text, or above it with the text moved down
// (Scheme Settings, "Number a structure that has a yield").

import type { Doc } from '../model';
import type { TextsUnder } from '../chem/scheme-layout';
import type { Measure } from './arrange';
import { placeAttached } from './attached';
import { figureHeld } from './frames';

/** Puts a new number, tied to its structure and placed there, clear of the texts under it (inside an edit). Returns whether they are to move down (moveBelow) once every number is in its place. */
export function placeNumber(doc: Doc, id: number, under: TextsUnder | undefined, above: boolean, m: Measure): boolean {
  // (an ID the drawing style puts above or beside its structure is clear of them)
  if (!under || doc.captions.get(id)!.attach!.side !== 'below') return false;
  // (a locked figure's text and an arrow's conditions stay where they are, so the number goes below them)
  if (above && !under.fixed) { const { locked } = figureHeld(doc); if (!under.ids.some((t) => locked.captions.has(t))) return true; }
  const tie = (patch: { outer?: true; gap?: number }) => {
    doc.updateCaption(id, { attach: { ...doc.captions.get(id)!.attach!, ...patch } });
    placeAttached(doc, doc.captions.get(id)!, m);
  };
  if (under.tied) tie({ outer: true });
  const over = under.box.y2 + 0.1 * doc.style.bondLength - m.captionBox(doc.captions.get(id)!).y1;
  if (over > 0) tie({ gap: doc.captions.get(id)!.attach!.gap + over });
  return false;
}

/** Moves the texts under a structure down, in the order they stand, until they clear its number put above them (inside an edit). */
export function moveBelow(doc: Doc, under: TextsUnder, number: number, m: Measure): void {
  const clear = m.captionBox(doc.captions.get(number)!).y2 + 0.1 * doc.style.bondLength;
  // how far the texts so far moved: the next ones move as far, so they stay apart as they were
  let down = Math.max(0, clear - under.box.y1);
  for (const id of under.ids) {
    const c = doc.captions.get(id)!, y = m.captionBox(c).y1;
    if (c.attach) placeAttached(doc, c, m);
    const now = doc.captions.get(id)!, moved = m.captionBox(now).y1 - y;
    if (moved < down) doc.updateCaption(id, { y: now.y + down - moved });
    else down = moved;
  }
}
