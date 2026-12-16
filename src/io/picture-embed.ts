// What goes inside an exported picture so it opens again as a drawing (src/io/picture-drawing.ts),
// and what is kept of the drawing while a Save As window is open.
//
// Only what the picture shows goes inside. Things hidden from it (Selection Pane, Layers panel) are
// drawn nowhere in the picture, so they are not in the drawing kept inside it either: anyone with the
// picture file can read that drawing. This is the one place that decides it (the maintainer's
// recommendation, to be confirmed; it is easy to take out: make embedDrawingOf return a copy of
// the drawing as it is). A picture of the selection holds only the selection; a picture of the
// whole drawing holds everything but what is hidden, with its page setup, guides and kept
// ChemDraw source, so it opens as the file would except for the hidden things.
//
// Used where the file is a picture: Export Picture, Export PDF, Copy as SVG, Batch Convert, the
// metafile's own copy of the drawing on a Ctrl+C copy and in a Word object's picture, and a Slides
// file's SVG. The editable drawing a person reopens (Embed Source, ChemDraw's copy, a Word object's
// data, a Slides file's tag, Chemweave's own clipboard formats) keeps everything, hidden things too.

import { Doc, frozenStereo } from '../model';
import type { Selection } from '../editor/editor';
import { withoutHidden } from '../live/visible';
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
  // (the labels as they are now, not the window's live ones, which change with another tab)
  out.stereo = frozenStereo(doc.stereo, doc.atoms.keys(), doc.bonds.keys());
  return out;
}

/**
 * A drawing of the things a picture of `sel` (the whole drawing when null) shows, a copy that is
 * the caller's to keep: less any that are hidden, and less what a frame drawn from data (an energy
 * diagram, TLC plate, Newman projection...) remembers of a hidden label. The drawing itself is not
 * changed.
 */
export function embedDrawingOf(doc: Doc, sel: Selection | null = null): Doc {
  // (nothing hidden, the usual case: withoutHidden gives the drawing itself, so a copy of it is taken)
  const shown = withoutHidden(doc);
  if (shown === doc) return sel ? extractDrawing(doc, sel) : snapshotOf(doc);
  // (a ChemDraw object from PowerPoint hidden there is left out whole, its structures and arrows too, and so is a kept
  // ChemDraw object that names a hidden thing or names nothing, and what a frame drawn from data remembers of a hidden
  // label: all by withoutHidden, which every Copy As CDXML and Live Link's drawing read use too)
  return sel ? extractDrawing(shown, sel) : shown;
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
