// What an assistant is shown of a drawing (Live Link's app_read_drawing): what the person can see.
// A text box or shape hidden in the Selection Pane or the Layers panel is not drawn or printed, so
// it is not sent either; the file keeps it, but the person hid it.

import { Doc, DATA_FRAME_KINDS, carryStereo, mapSpeciesAtoms, type Shape } from '../model';
import { plainText } from '../richtext';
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
 * something left out or name nothing; a frame drawn from data forgets a hidden label it holds.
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
    kept: c.kept,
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
  carryStereo(out, d.stereo);
  // (a kept ChemDraw object, not drawn here, goes only with the shown things it names: one that names something
  // left out is only meaningful with it, and one that names nothing shown here (no names, or only names of things
  // the drawing hasn't got) can't be told apart from hidden content, unless it is of a ChemDraw object from
  // PowerPoint that shows whole)
  const partsOf = (doc: Doc) => {
    const n = new Map<number, number>();
    for (const list of [doc.atoms, doc.captions, doc.arrows, doc.shapes]) for (const x of list.values()) if (x.ole) n.set(x.ole.id, (n.get(x.ole.id) ?? 0) + 1);
    return n;
  };
  const bare = out.kept.some((k) => k.ole !== undefined && !Object.keys(k.refs).length);
  const was = bare ? partsOf(d) : new Map<number, number>(), shows = bare ? partsOf(out) : was;
  out.kept = out.kept.filter((k) => {
    if (k.ole !== undefined && !Object.keys(k.refs).length) return shows.has(k.ole) && shows.get(k.ole) === was.get(k.ole);
    const refs = Object.values(k.refs);
    return refs.some((r) => holdsRef(out, r)) && !refs.some((r) => holdsRef(d, r) && !holdsRef(out, r));
  });
  // (a frame drawn from data (an energy diagram, TLC plate, Newman projection...) forgets what it remembers of a
  // hidden label: in its member list, its labels and its data)
  const hiddenCaptions = c.captions.filter(isHidden);
  const words = new Set(hiddenCaptions.map((x) => plainText(x.runs)).filter((t) => t));
  out.bulk(() => {
    for (const s of [...out.shapes.values()]) {
      const patch = framePatch(out, s, hiddenCaptions, gone, words);
      if (patch) out.updateShape(s.id, patch);
    }
  });
  return out;
}

/** What a frame's own data must lose for the hidden things, or null when it holds nothing of them. */
function framePatch(part: Doc, s: Shape, hiddenCaptions: { id: number; x: number; y: number }[], hiddenShapes: Set<number>, words: Set<string>): Partial<Shape> | null {
  const f = s.frame;
  const data = DATA_FRAME_KINDS.some((k) => s[k] !== undefined);
  if (!f && !data && !s.madeLabels) return null;
  const patch: Partial<Shape> = {};
  let touched = false;
  if (f) {
    touched = f.captions.some((id) => hiddenCaptions.some((c) => c.id === id)) || f.shapes.some((id) => hiddenShapes.has(id));
    // (a frame that follows its members forgets the ones that are gone)
    patch.frame = { ...f, atoms: f.atoms.filter((id) => part.atoms.has(id)), ...(f.speciesAtoms ? { speciesAtoms: mapSpeciesAtoms(f.speciesAtoms, (id) => (part.atoms.has(id) ? id : undefined)) } : {}), captions: f.captions.filter((id) => part.captions.has(id)), arrows: f.arrows.filter((id) => part.arrows.has(id)), shapes: f.shapes.filter((id) => part.shapes.has(id)) };
  }
  // (a label the frame drew from its data, hidden by hand: its words are in the frame's labels and data too. A frame
  // with a list of members is told by it alone: another frame's shown label may have the same words. One with no list is
  // told by the label's words or its place)
  if (!f && s.madeLabels?.some((m) => words.has(m.text))) touched = true;
  if (!f && data && !touched) {
    const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
    touched = hiddenCaptions.some((c) => c.x >= x1 && c.x <= x2 && c.y >= y1 && c.y <= y2);
  }
  // (such a frame is left as the plain frame it draws: no data to draw it again from, and no labels to remember)
  if (touched && (data || s.madeLabels)) {
    for (const k of DATA_FRAME_KINDS) if (s[k] !== undefined) patch[k] = undefined;
    patch.madeLabels = undefined;
  }
  return patch;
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

/**
 * The problems the Warnings panel lists and Check Structure steps through, without those on what
 * isn't drawn: an atom or bond of a ChemDraw object hidden in the Selection Pane, or of a structure
 * drawn by a hidden figure, a text box hidden in the Selection Pane or the Layers panel or belonging to a
 * hidden figure, and a bracket hidden there. The person can't see them, so they aren't counted, and Check
 * Structure doesn't select one and zoom to a place where nothing shows.
 */
export function shownProblems<T extends { kind: 'atom' | 'bond' | 'caption' | 'shape'; id: number }>(d: Doc, list: T[]): T[] {
  const held = figureHeld(d).hidden;
  const atomHidden = (id: number): boolean => { const a = d.atoms.get(id); return !a || isHidden(a) || held.atoms.has(id); };
  return list.filter((w) => {
    if (w.kind === 'atom') return !atomHidden(w.id);
    if (w.kind === 'bond') { const b = d.bonds.get(w.id); return !!b && !atomHidden(b.a1) && !atomHidden(b.a2); }
    if (w.kind === 'shape') { const s = d.shapes.get(w.id); return !!s && !isHidden(s); }
    const c = d.captions.get(w.id);
    return !!c && !isHidden(c) && !held.captions.has(w.id);
  });
}
