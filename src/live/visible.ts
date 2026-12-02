// What an assistant is shown of a drawing (Live Link's app_read_drawing): what the person can see.
// A text box or shape hidden in the Selection Pane or the Layers panel is not drawn or printed, so
// it is not sent either; the file keeps it, but the person hid it.

import { Doc } from '../model';

/**
 * The drawing without its hidden text boxes and shapes: `d` itself when nothing is hidden, else a
 * copy (the drawing in the window is not touched). An arrow glued to a hidden shape is let go of it.
 */
export function withoutHidden(d: Doc): Doc {
  const c = d.contents();
  if (!c.captions.some((x) => x.hidden) && !c.shapes.some((x) => x.hidden)) return d;
  const gone = new Set(c.shapes.filter((s) => s.hidden).map((s) => s.id));
  const out = new Doc();
  out.loadFrom(d);
  out.textStyles = d.textStyles;
  out.restoreContents({
    atoms: c.atoms,
    bonds: c.bonds,
    captions: c.captions.filter((x) => !x.hidden),
    arrows: c.arrows.map((r) => (gone.has(r.from?.shape ?? -1) || gone.has(r.to?.shape ?? -1)
      ? { ...r, ...(gone.has(r.from?.shape ?? -1) ? { from: undefined } : {}), ...(gone.has(r.to?.shape ?? -1) ? { to: undefined } : {}) } : r)),
    shapes: c.shapes.filter((s) => !s.hidden),
  });
  return out;
}
