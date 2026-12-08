// What goes inside an exported picture so it opens again as a drawing (src/io/picture-drawing.ts),
// and what is kept of the drawing while a Save As window is open.
//
// Only what the picture shows goes inside. Things hidden from it (Selection Pane, Layers panel) are
// drawn nowhere in the picture, so they are not in the drawing kept inside it either: anyone with the
// picture file can read that drawing. This is the one place that decides it (the maintainer's
// recommendation, to be confirmed; it is easy to take out: make embedDrawingOf return a copy of
// the drawing as it is). A picture of the selection holds only the selection; a picture of the whole
// drawing holds everything but what is hidden, with its page setup, guides and kept ChemDraw
// source, so it opens as the file would except for the hidden things.
//
// Used where the file is a picture: Export Picture, Export PDF, Copy as SVG, Batch Convert, the
// metafile's own copy of the drawing on a Ctrl+C copy and in a Word object's picture, and a Slides
// file's SVG. The editable drawing a person reopens (Embed Source, ChemDraw's copy, a Word object's
// data, a Slides file's tag, Chemweave's own clipboard formats) keeps everything, hidden things too.

import { Doc, DATA_FRAME_KINDS, type Shape } from '../model';
import type { Selection } from '../editor/editor';
import { plainText } from '../richtext';
import { withoutHidden, isHidden } from '../live/visible';
import { extractDrawing } from './extract-drawing';
import { writeCdxml } from './cdxml-write';
import { fitsInside } from './picture-drawing';
import { recordPicture, holdsCroppedPicture, type Picture } from '../render/picture';

/**
 * An independent copy of the drawing as it is now (hidden things too, and the stereo labels the
 * chemistry engine worked out), to draw a picture from after a window that may let another tab
 * come to the front. The window's own drawing is one object that tabs swap their contents into.
 */
export function snapshotOf(doc: Doc): Doc {
  const out = new Doc();
  out.loadFrom(doc);
  out.textStyles = doc.textStyles;
  out.onlyHighlights = doc.onlyHighlights;
  out.stereo = doc.stereo;
  return out;
}

/** `part`, a copy of some of `doc`, with `doc`'s stereo labels and highlights-only setting, as snapshotOf keeps them. */
function withLabels(part: Doc, doc: Doc): Doc {
  part.onlyHighlights = doc.onlyHighlights;
  part.stereo = doc.stereo;
  return part;
}

/**
 * A drawing of the things a picture of `sel` (the whole drawing when null) shows, a copy that is
 * the caller's to keep: less any that are hidden, and less what a frame drawn from data (an energy
 * diagram, TLC plate, Newman projection...) remembers of a hidden label. The drawing itself is not
 * changed.
 */
export function embedDrawingOf(doc: Doc, sel: Selection | null = null): Doc {
  // (a ChemDraw object from PowerPoint hidden there is left out whole: its structures and arrows too)
  const hiddenCaptions = [...doc.captions.values()].filter(isHidden);
  const hiddenShapes = new Set([...doc.shapes.values()].filter(isHidden).map((s) => s.id));
  const hiddenOle = [...doc.atoms.values()].some(isHidden) || [...doc.arrows.values()].some(isHidden);
  // (nothing hidden, the usual case: no look through the whole drawing for it)
  if (!hiddenCaptions.length && !hiddenShapes.size && !hiddenOle) return sel ? withLabels(extractDrawing(doc, sel), doc) : snapshotOf(doc);
  const shown = withoutHidden(doc);
  const part = sel ? withLabels(extractDrawing(shown, sel), doc) : shown;
  const gone = new Set<string>([...hiddenCaptions.map((c) => `c${c.id}`), ...[...hiddenShapes].map((id) => `s${id}`)]);
  const words = new Set(hiddenCaptions.map((c) => plainText(c.runs)).filter((t) => t));
  // (a kept ChemDraw object that names a hidden thing is only meaningful with it)
  part.kept = part.kept.filter((k) => !Object.values(k.refs).some((r) => gone.has(r.startsWith('frag:') ? r.slice(5) : r)));
  part.bulk(() => {
    for (const s of [...part.shapes.values()]) {
      const patch = framePatch(part, s, hiddenCaptions, hiddenShapes, words);
      if (patch) part.updateShape(s.id, patch);
    }
  });
  return part;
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
    patch.frame = { ...f, atoms: f.atoms.filter((id) => part.atoms.has(id)), captions: f.captions.filter((id) => part.captions.has(id)), arrows: f.arrows.filter((id) => part.arrows.has(id)), shapes: f.shapes.filter((id) => part.shapes.has(id)) };
  }
  // (a label the frame drew from its data, hidden by hand: its words are in the frame's labels and data too; a frame
  // with no list of members is told by the label's place)
  if (s.madeLabels?.some((m) => words.has(m.text))) touched = true;
  if (data && !touched) {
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
 * What an export of the drawing takes before its Save As window opens: a copy of the drawing (the
 * bitmap is painted from it after the window), the picture recorded from it, and the CDXML to go
 * inside (null when `keep` is off, the drawing is too big to read back, or it holds a cropped
 * picture, which the drawing keeps whole; `note` says which, ready for the message after Saved).
 */
export function takeForExport(doc: Doc, o: { keep: boolean; cdxmlName: string; margin: number; measure?: (t: string, size: number, family: string, style: string) => number }): { snap: Doc; pic: Picture | null; inside: string | null; note: string } {
  const snap = snapshotOf(doc);
  const pic = recordPicture(snap, o.margin);
  if (!pic || !o.keep) return { snap, pic, inside: null, note: '' };
  const part = embedDrawingOf(snap);
  const text = writeCdxml(part, { name: o.cdxmlName, textMeasure: o.measure, own: true });
  // (a drawing too big to read back, with large photos in it, is left out)
  if (!fitsInside(text)) return { snap, pic, inside: null, note: ' without the drawing inside (it is too big)' };
  // (a drawing with a cropped picture keeps the whole picture: left out, so the cropped-away part isn't in the file;
  // asked of what goes inside, so a hidden picture does not count)
  if (holdsCroppedPicture(part)) return { snap, pic, inside: null, note: ' without the drawing inside (it has a cropped picture, kept whole in the drawing)' };
  return { snap, pic, inside: text, note: '' };
}
