// Pictures of the drawings in a document (structures, schemes, tables). Each drawing is
// recorded once, for its size and for the pictures Word and the PDF get; bitmaps for the
// screen are made at the sizes shown, a little larger than needed so zooming a step doesn't
// make them again, and the least recently used are let go.

import type { Contents, Doc } from '../model';
import type { DocStyle } from '../style';
import { structureDoc } from '../sheet/structure-doc';
import { recordPicture, pictureCanvas, type Picture } from '../render/picture';
import { imageLoading } from '../render/images';

/** Space round a drawing's picture, in points (as for structures in sheet cells). */
export const FIGURE_MARGIN = 1.5;
const KEEP = 120;
/** At most this much memory for them, in bytes. */
const KEEP_BYTES = 96 * 1024 * 1024;
const STEP = 1.25;

export interface Recorded { doc: Doc; pic: Picture | null }

type Box = { x1: number; y1: number; x2: number; y2: number };

/**
 * A figure's area grown round structures that reach past it, or null when they fit: `drawn` is
 * what is drawn, `pic` its picture's box (with the margin round it). What is drawn up to the
 * edges still fits; a grown area takes in the picture too, so nothing is cut off.
 */
export function outgrownFrame(fr: { x: number; y: number; w: number; h: number }, drawn: Box | null, pic: Box | null): { x: number; y: number; w: number; h: number } | null {
  if (!drawn || !pic) return null;
  if (drawn.x1 >= fr.x - 0.5 && drawn.y1 >= fr.y - 0.5 && drawn.x2 <= fr.x + fr.w + 0.5 && drawn.y2 <= fr.y + fr.h + 0.5) return null;
  const all = { x1: Math.min(fr.x, pic.x1), y1: Math.min(fr.y, pic.y1), x2: Math.max(fr.x + fr.w, pic.x2), y2: Math.max(fr.y + fr.h, pic.y2) };
  const r = (x: number) => Math.round(x * 100) / 100;
  return { x: r(all.x1), y: r(all.y1), w: r(all.x2 - all.x1), h: r(all.y2 - all.y1) };
}

/** True while a picture in the drawing is still loading (a crystal structure, a photo). */
function picturesLoading(contents: Contents): boolean {
  return contents.shapes.some((s) => s.kind === 'picture' && !!s.src && !s.chart && !s.math && imageLoading(s.src));
}

/** Changes when more of a drawing's R/S and E/Z labels are known. */
const labelsOf = (d: Doc): number => d.stereo?.version ?? 0;

export class FigurePictures {
  private recorded = new WeakMap<Contents, { style: DocStyle; r: Recorded; labels: number }>();
  private bitmaps = new Map<string, HTMLCanvasElement>();
  /** Memory the bitmaps take. */
  private bytes = 0;
  private ids = new WeakMap<Contents, number>();
  private nextId = 1;

  /** The drawing as a document, and its recording (made once for each drawing and style). */
  record(contents: Contents, style: DocStyle): Recorded {
    const got = this.recorded.get(contents);
    // (R/S and E/Z labels worked out since are drawn: chem/off-screen-stereo.ts)
    if (got && got.style === style && got.labels === labelsOf(got.r.doc)) {
      if (got.r.doc.stereo?.settled === false) this.loadingSeen = true;
      return got.r;
    }
    const doc = structureDoc(contents, style);
    const labels = labelsOf(doc);
    const r = { doc, pic: recordPicture(doc, FIGURE_MARGIN) };
    // (one made while a picture in it is still loading is drawn without that picture: not kept, so
    // it is recorded again with the picture once it has loaded, for the screen, a PDF and print)
    if (!picturesLoading(contents)) this.recorded.set(contents, { style, r, labels });
    else this.loadingSeen = true;
    if (doc.stereo?.settled === false) this.loadingSeen = true;
    return r;
  }

  /** A drawing was recorded while a picture in it was loading, or its R/S and E/Z labels being worked out (so laid out without them): */
  private loadingSeen = false;

  /**
   * True once after a drawing was recorded while a picture in it was still loading: its size (and
   * so the document's layout) was worked out without the picture, and is worked out again when a
   * picture has loaded (a photo alone in a figure would stay 24 × 24 points until the next edit).
   */
  takeLoadingSeen(): boolean {
    const seen = this.loadingSeen;
    this.loadingSeen = false;
    if (seen) this.loadTick++;
    return seen;
  }

  /**
   * Counts the times takeLoadingSeen found a drawing recorded while its picture loaded: a document
   * laid out at an earlier count, not showing then, is laid out again when it is shown (DocMode).
   */
  loadTick = 0;

  /**
   * Let every recording and bitmap go, so the drawings are recorded again: the icons arrived (a
   * file with icons opened before they had loaded drew them empty, at the size of an empty drawing).
   */
  forget(): void {
    this.recorded = new WeakMap();
    this.bitmaps.clear();
    this.bytes = 0;
  }

  /** The drawing's own size in points. */
  size(contents: Contents, style: DocStyle): { w: number; h: number } {
    const p = this.record(contents, style).pic;
    return p ? { w: p.box.x2 - p.box.x1, h: p.box.y2 - p.box.y1 } : { w: 24, h: 24 };
  }

  /** A bitmap of the drawing at `scale` pixels per point (or a little more); null when not made yet, unless `make`. */
  bitmap(contents: Contents, style: DocStyle, scale: number, make: boolean): HTMLCanvasElement | null {
    let id = this.ids.get(contents);
    if (!id) { id = this.nextId++; this.ids.set(contents, id); }
    const step = Math.pow(STEP, Math.ceil(Math.log(Math.max(0.05, scale)) / Math.log(STEP)));
    // (recorded first: the bitmap is kept under the labels it is drawn with)
    if (!make && !this.recorded.has(contents)) return null;
    const r = this.record(contents, style);
    const key = `${id}@${step.toFixed(3)}@${this.recorded.get(contents)?.labels ?? 0}`;
    const got = this.bitmaps.get(key);
    if (got) {
      this.bitmaps.delete(key);
      this.bitmaps.set(key, got);
      return got;
    }
    if (!make) return null;
    if (!r.pic) return null;
    const { canvas } = pictureCanvas(r.doc, r.pic, step * 72);
    // a picture in it still loading (a crystal structure, a photo): drawn without it for now, and
    // not kept (nor its recording, in record()), so it is drawn again with the picture once it has loaded
    if (picturesLoading(contents)) return canvas;
    this.bitmaps.set(key, canvas);
    this.bytes += canvas.width * canvas.height * 4;
    // the oldest go first, when there are too many or they take too much memory (a figure zoomed right in is big)
    while (this.bitmaps.size > 1 && (this.bitmaps.size > KEEP || this.bytes > KEEP_BYTES)) {
      const old = this.bitmaps.keys().next().value as string;
      const c = this.bitmaps.get(old)!;
      this.bytes -= c.width * c.height * 4;
      this.bitmaps.delete(old);
    }
    return canvas;
  }
}
