// Pictures of the structures in cells. Each structure is recorded once (its shapes and size);
// bitmaps are made at the sizes the grid shows them, a little larger than needed so zooming a
// step doesn't make them again, and the least recently used are let go.

import type { Doc } from '../model';
import { ACS_1996, type DocStyle } from '../style';
import type { Sheet, Structure, Workbook } from '../sheet/workbook';
import { structureDoc } from '../sheet/structure-doc';
import { recordPicture, pictureCanvas, Picture } from '../render/picture';

/** Bitmaps kept at most. */
const KEEP = 400;
/**
 * Bitmaps used this recently (ms) are not let go to stay under KEEP, so a screenful of more than KEEP
 * pictures shown again and again isn't made over and over (a cyclic scan over a smaller LRU misses
 * every time); past twice KEEP the oldest go whatever their use, so the memory held stays bounded.
 */
const RECENT = 400;
/** Sizes are rounded up to steps of this ratio. */
const STEP = 1.25;

export class StructurePictures {
  private recorded = new Map<number, { doc: Doc; pic: Picture | null; labels: number }>();
  private bitmaps = new Map<string, { canvas: HTMLCanvasElement; used: number }>();

  private style: () => DocStyle;

  /** `style`: the drawing style now (none, as while no workbook shows: ACS 1996). */
  constructor(style: () => DocStyle | null | undefined) {
    this.style = () => style() ?? ACS_1996;
  }

  /** The style the pictures were made in: when it changes (a new style, or one undone), they are made again. */
  private madeIn: DocStyle | null = null;

  private fresh(): void {
    if (this.madeIn === this.style()) return;
    this.clear();
    this.madeIn = this.style();
  }

  private record(s: Structure): { doc: Doc; pic: Picture | null; labels: number } {
    this.fresh();
    let r = this.recorded.get(s.id);
    // (made again once more of its R/S and E/Z labels are known: chem/off-screen-stereo.ts)
    if (!r || r.labels !== (r.doc.stereo?.version ?? 0)) {
      const doc = structureDoc(s.contents, this.style());
      const labels = doc.stereo?.version ?? 0;
      r = { doc, pic: recordPicture(doc, 1.5), labels };
      this.recorded.set(s.id, r);
      if (this.recorded.size > KEEP * 4) this.recorded.delete(this.recorded.keys().next().value as number);
    }
    return r;
  }

  /** The drawing a structure's picture is made from (don't change it). */
  doc(s: Structure): Doc {
    return this.record(s).doc;
  }

  /** The picture's size in points. */
  box(s: Structure): { w: number; h: number } {
    const p = this.record(s).pic;
    return p ? { w: p.box.x2 - p.box.x1, h: p.box.y2 - p.box.y1 } : { w: 1, h: 1 };
  }

  /** The picture as a bitmap at `scale` pixels per point (or a little more). Null when it isn't made yet, unless `make`. */
  bitmap(s: Structure, scale: number, make: boolean): HTMLCanvasElement | null {
    this.fresh();
    const step = Math.pow(STEP, Math.ceil(Math.log(Math.max(0.05, scale)) / Math.log(STEP)));
    // (recorded first: the bitmap is kept under the labels it is drawn with)
    if (!make && !this.recorded.has(s.id)) return null;
    const r = this.record(s);
    const key = `${s.id}@${step.toFixed(3)}@${r.labels}`;
    const got = this.bitmaps.get(key);
    if (got) {
      // used again: to the end of the queue
      got.used = Date.now();
      this.bitmaps.delete(key);
      this.bitmaps.set(key, got);
      return got.canvas;
    }
    if (!make) return null;
    if (!r.pic) return null;
    const { canvas } = pictureCanvas(r.doc, r.pic, step * 72);
    const now = Date.now();
    this.bitmaps.set(key, { canvas, used: now });
    while (this.bitmaps.size > KEEP) {
      const [oldest, v] = this.bitmaps.entries().next().value as [string, { used: number }];
      if (now - v.used < RECENT && this.bitmaps.size <= KEEP * 2) break;
      this.bitmaps.delete(oldest);
    }
    return canvas;
  }

  /**
   * The drawing a structure's picture is made from, and the picture fitted into w × h CSS pixels:
   * `at` turns a point of the drawing into those pixels, to mark atoms on it.
   */
  fitted(s: Structure, w: number, h: number): { doc: Doc; canvas: HTMLCanvasElement; w: number; h: number; at(p: { x: number; y: number }): { x: number; y: number } } | null {
    const r = this.record(s);
    if (!r.pic) return null;
    const b = r.pic.box, pw = b.x2 - b.x1, ph = b.y2 - b.y1;
    const k = Math.min(w / pw, h / ph, 3);
    const { canvas } = pictureCanvas(r.doc, r.pic, k * 72 * (globalThis.devicePixelRatio || 1) * 1.5);
    return { doc: r.doc, canvas, w: pw * k, h: ph * k, at: (p) => ({ x: (p.x - b.x1) * k, y: (p.y - b.y1) * k }) };
  }

  /** Forget everything (the drawing style changed). */
  clear(): void {
    this.recorded.clear();
    this.bitmaps.clear();
  }
}

const filePictures = new WeakMap<DocStyle, StructurePictures>();

/** Pictures of structures for files written (Excel's), drawn in the workbook's drawing style. */
export function picturesFor(style: DocStyle): StructurePictures {
  let p = filePictures.get(style);
  if (!p) { p = new StructurePictures(() => style); filePictures.set(style, p); }
  return p;
}

/** What measures the rows of a workbook that may not be the one showing (SheetView.autoHeightsIn). */
type RowMeasurer = { autoHeightsIn(book: Workbook, s: Sheet, box: (st: Structure) => { w: number; h: number }): Map<number, number> };

/**
 * The row heights a file is written with, in the drawing style and theme of the workbook being written,
 * which may not be the one showing: a recovery copy or AutoSave of a tab behind another.
 */
export function fileRowHeights(view: () => RowMeasurer | null | undefined): (s: Sheet, book: Workbook) => Map<number, number> {
  return (s, book) => view()?.autoHeightsIn(book, s, (st) => picturesFor(book.drawingStyle).box(st)) ?? new Map<number, number>();
}
