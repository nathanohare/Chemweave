// What goes inside an exported picture so it opens again as a drawing (src/io/picture-drawing.ts):
// only what the picture shows. Things hidden from it (Selection Pane and Layers panel) are drawn
// nowhere in the picture, so they are not in the drawing kept inside it either: anyone with the
// picture file can read that drawing. This is the one place that decides it (maintainer's
// recommendation, to be confirmed): a picture of the selection holds only the selection, and one of
// the whole drawing everything but what is hidden. Chemweave's own copy, which is meant for
// pasting back here whole, is not made from it.

import type { Doc } from '../model';
import type { Selection } from '../editor/editor';
import { extractDrawing } from './clipboard';

/**
 * A drawing of the things a picture of `sel` (the whole drawing when null) shows, a copy that is
 * the caller's to keep: the selected things, less any that are hidden. The drawing itself is not
 * changed.
 */
export function embedDrawingOf(doc: Doc, sel: Selection | null = null): Doc {
  const part = extractDrawing(doc, sel);
  // (the ids of hidden things, as the kept ChemDraw objects name them: "c12", "s5")
  const gone = new Set<string>();
  part.bulk(() => {
    for (const s of [...part.shapes.values()]) if (s.hidden) { gone.add(`s${s.id}`); part.removeShape(s.id); }
    for (const c of [...part.captions.values()]) if (c.hidden) { gone.add(`c${c.id}`); part.removeCaption(c.id); }
  });
  // (a kept object that names a hidden thing is only meaningful with it)
  if (gone.size) part.kept = part.kept.filter((k) => !Object.values(k.refs).some((r) => gone.has(r.startsWith('frag:') ? r.slice(5) : r)));
  return part;
}
