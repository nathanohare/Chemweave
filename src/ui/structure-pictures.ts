// Pictures of the structures in cells. Each structure is recorded once (its shapes and size);
// bitmaps are made at the sizes the grid shows them, a little larger than needed so zooming a
// step doesn't make them again, and the least recently used are let go.

import type { Doc } from '../model';
import type { DocStyle } from '../style';
import type { Structure } from '../sheet/workbook';
import { structureDoc } from '../sheet/structure-doc';
import { recordPicture, pictureCanvas, Picture } from '../render/picture';

/** Bitmaps kept at most. */
const KEEP = 400;
/**
 * Bitmaps used this recently (ms) are not let go to stay under KEEP, so a screenful of more than KEEP
 * pictures shown again and again isn't made over and over (a cyclic scan over a smaller LRU misses
 * every time); past MAX_PIXELS the oldest go whatever their use, so the memory held stays bounded.
 */
const RECENT = 400;
/**
 * The most the bitmaps hold together, in pixels (4 bytes each), a small one counted as SMALLEST. It is
 * more than twice a 4K screen (3840 × 2160) covered with pictures, so what is on screen always fits: when it
 * didn't, the grid let go of one picture for each it made and went on drawing for good.
 */
const MAX_PIXELS = 36_000_000;
const SMALLEST = 4096;
const weight = (c: HTMLCanvasElement): number => Math.max(SMALLEST, c.width * c.height);
/** Drawings recorded at most, and how long (ms) one just used stays past that, as for the bitmaps. */
const KEEP_RECORDED = KEEP * 4, RECENT_RECORDED = 4000;
/** Sizes are rounded up to steps of this ratio. */
const STEP = 1.25;

export class StructurePictures {
  private recorded = new Map<number, { doc: Doc; pic: Picture | null; used: number }>();
  private bitmaps = new Map<string, { canvas: HTMLCanvasElement; used: number }>();
  private pixels = 0;

  constructor(private style: () => DocStyle) {}

  /** The style the pictures were made in: when it changes (a new style, or one undone), they are made again. */
  private madeIn: DocStyle | null = null;

  private fresh(): void {
    if (this.madeIn === this.style()) return;
    this.clear();
    this.madeIn = this.style();
  }

  private record(s: Structure): { doc: Doc; pic: Picture | null } {
    this.fresh();
    let r = this.recorded.get(s.id);
    const now = Date.now();
    if (r) {
      r.used = now;
      this.recorded.delete(s.id);
      this.recorded.set(s.id, r);
      return r;
    }
    const doc = structureDoc(s.contents, this.style());
    r = { doc, pic: recordPicture(doc, 1.5), used: now };
    this.recorded.set(s.id, r);
    while (this.recorded.size > KEEP_RECORDED) {
      const [oldest, v] = this.recorded.entries().next().value as [number, { used: number }];
      if (now - v.used < RECENT_RECORDED && this.recorded.size <= KEEP_RECORDED * 5) break;
      this.recorded.delete(oldest);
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
    const key = `${s.id}@${step.toFixed(3)}`;
    const got = this.bitmaps.get(key);
    if (got) {
      // used again: to the end of the queue
      got.used = Date.now();
      this.bitmaps.delete(key);
      this.bitmaps.set(key, got);
      return got.canvas;
    }
    if (!make) return null;
    const r = this.record(s);
    if (!r.pic) return null;
    const { canvas } = pictureCanvas(r.doc, r.pic, step * 72);
    const now = Date.now();
    this.bitmaps.set(key, { canvas, used: now });
    this.pixels += weight(canvas);
    while (this.bitmaps.size > KEEP) {
      const [oldest, v] = this.bitmaps.entries().next().value as [string, { canvas: HTMLCanvasElement; used: number }];
      if (now - v.used < RECENT && this.pixels <= MAX_PIXELS) break;
      this.bitmaps.delete(oldest);
      this.pixels -= weight(v.canvas);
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
    this.pixels = 0;
  }
}
