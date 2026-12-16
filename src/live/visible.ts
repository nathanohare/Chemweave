// What an assistant is shown of a drawing (Live Link's app_read_drawing): what the person can see.
// A text box or shape hidden in the Selection Pane or the Layers panel is not drawn or printed, so
// it is not sent either; the file keeps it, but the person hid it.

import { Doc, frozenStereo } from '../model';
import { figureHeld } from '../editor/frames';
import { holdsRef } from '../io/extract-drawing';

/** Hidden in the Selection Pane or Layers panel: its own Hide, or the ChemDraw object from PowerPoint it is part of (OleMark). */
export const isHidden = (x: { hidden?: boolean; ole?: { hidden?: boolean } }): boolean => !!x.hidden || !!x.ole?.hidden;

/**
 * The drawing without its hidden text boxes, shapes and ChemDraw objects: `d` itself when nothing is
 * hidden, else a copy (the drawing in the window is not touched) with its stereo labels and
 * highlights-only setting. An arrow glued to a hidden shape is
 * let go of it. The text, arrows and drawn structures of a hidden figure (an energy diagram, a Newman projection, a
 * torsional energy chart: figureHeld) go with it, and so do the kept ChemDraw objects (Doc.kept) that name
 * something left out or name nothing.
 */
export function withoutHidden(d: Doc): Doc {
  const c = d.contents();
  if (!c.captions.some(isHidden) && !c.shapes.some(isHidden) && !c.atoms.some(isHidden) && !c.arrows.some(isHidden)) return d;
  const held = figureHeld(d).hidden;
  const gone = new Set(c.shapes.filter(isHidden).map((s) => s.id));
  const atoms = c.atoms.filter((a) => !isHidden(a) && !held.atoms.has(a.id));
  const kept = new Set(atoms.map((a) => a.id));
  const out = new Doc();
  out.loadFrom(d);
  out.textStyles = d.textStyles;
  out.restoreContents({
    atoms,
    bonds: c.bonds.filter((b) => kept.has(b.a1) && kept.has(b.a2)),
    captions: c.captions.filter((x) => !isHidden(x) && !held.captions.has(x.id)),
    arrows: c.arrows.filter((r) => !isHidden(r) && !held.arrows.has(r.id)).map((r) => (gone.has(r.from?.shape ?? -1) || gone.has(r.to?.shape ?? -1)
      ? { ...r, ...(gone.has(r.from?.shape ?? -1) ? { from: undefined } : {}), ...(gone.has(r.to?.shape ?? -1) ? { to: undefined } : {}) } : r)),
    shapes: c.shapes.filter((s) => !isHidden(s)),
  });
  // (the stereo labels the chemistry engine worked out, and whether only highlights are drawn, as
  // the drawing has them: a picture made from the copy shows what the drawing shows)
  out.onlyHighlights = d.onlyHighlights;
  out.stereo = frozenStereo(d.stereo, d.atoms.keys(), d.bonds.keys());
  // (a kept ChemDraw object, not drawn here, goes only with the shown things it names: one that names something
  // left out is only meaningful with it, and one that names nothing shown here (no names, or only names of things
  // the drawing hasn't got) can't be told apart from hidden content)
  out.kept = out.kept.filter((k) => {
    const refs = Object.values(k.refs);
    return refs.some((r) => holdsRef(out, r)) && !refs.some((r) => holdsRef(d, r) && !holdsRef(out, r));
  });
  return out;
}

/**
 * The structures that are shown: the drawing's structures (Doc.fragments) without those hidden in
 * the Selection Pane (a ChemDraw object from PowerPoint hidden there, OleMark) or drawn by a hidden
 * figure. A structure with any hidden atom is left out whole: a command run on the whole drawing,
 * with nothing selected (Clean Up, Arrange, Match Focal Points, Show Terminal Methyls), leaves
 * what is hidden as it is, as the person can't see it change.
 */
export function shownFragments(d: Doc): Set<number>[] {
  const all = d.fragments();
  const held = figureHeld(d).hidden.atoms;
  const hidden = (id: number): boolean => { const a = d.atoms.get(id); return !!a && (isHidden(a) || held.has(id)); };
  if (!held.size && ![...d.atoms.values()].some(isHidden)) return all;
  return all.filter((f) => ![...f].some(hidden));
}
