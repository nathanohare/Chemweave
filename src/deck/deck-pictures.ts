// The pictures some slides are drawn with, to wait for before a PDF, printout or picture of them is made.

import type { Shape } from '../model';
import type { FxPicture } from '../render/picture-fx';
import { layoutDef, slideBackground, type Deck } from './deck';
import { pushAll } from '../io/min-max';

/** Whether a picture's data is in the file itself: only such a picture is asked for (an address in a file edited by hand is not). */
const inFile = (src: string | undefined): src is string => !!src && /^data:/i.test(src);

/** The pictures among a drawing's shapes: its pictures, and those shapes are filled with (cut to the shape once loaded). */
export function shapePictures(shapes: Iterable<Shape> | undefined): FxPicture[] {
  const out: FxPicture[] = [];
  for (const s of shapes ?? []) {
    if (s.kind === 'picture') { if (inFile(s.src)) out.push(s); }
    else if (inFile(s.picFill?.src)) out.push({ src: s.picFill.src });
  }
  return out;
}

/**
 * The pictures drawn on slides `slides` of a deck: their own, their backgrounds', and those of the
 * master, its logo and the layouts these slides use. Not the other layouts' artwork: a template of
 * many layouts with large photos would hold up one slide's export for pictures it doesn't show.
 */
export function deckPictures(deck: Deck, slides: Iterable<number>): FxPicture[] {
  const out: FxPicture[] = [];
  const m = deck.master;
  const layouts = new Set<string>();
  const bg = (b: { kind: string; src?: string } | undefined) => { if (b?.kind === 'picture' && inFile(b.src)) out.push({ src: b.src }); };
  for (const i of slides) {
    const s = deck.slides[i];
    if (!s) continue;
    pushAll(out, shapePictures(deck.docOf(i).shapes.values()));
    // (a canvas slide's keyframes are exported as slides of these two layouts: canvas-export.ts)
    for (const l of s.canvas ? [s.layout, 'blank', 'title-only'] : [s.layout]) { layouts.add(l); bg(slideBackground(m, l, s.background)); }
  }
  pushAll(out, [...shapePictures(m.items?.shapes), ...shapePictures(m.art?.master?.contents?.shapes)]);
  for (const l of layouts) pushAll(out, [...shapePictures(layoutDef(m, l).items?.shapes), ...shapePictures(m.art?.layouts?.[l]?.contents?.shapes)]);
  if (inFile(m.logo?.src)) out.push({ src: m.logo.src });
  return out;
}
