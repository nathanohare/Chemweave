// Printing a sheet as Excel does: the print area (or everything in use) cut into pages by the
// sheet's page setup, each page with its margins, the rows and columns repeated as titles, the
// gridlines and headings if asked for, the charts, pictures and shapes over the cells, and the
// header and footer. Pages are HTML at the paper's size, for the Print screen's preview and the
// printer (print-screen.ts).

import type { Sheet, Workbook } from '../sheet/workbook';
import { colName } from '../sheet/refs';
import { PageSetup, paginate, HeaderFooter, headerRuns, HfContext, DEFAULT_MARGINS, PrintPage, Pagination } from '../sheet/page-setup';
import { printedRange, sheetSizes } from '../sheet/print-range';
import { canRunOn, freeForText, runsAs, textRun, textSpan, type TextWidth } from '../sheet/text-run';
import type { SheetSizes } from '../sheet/page-setup';
import { objectSvg, objectLook, isLine, pictureCrop, pictureClip, cropDrawRect, type SheetObject } from '../sheet/sheet-objects';
import { shapeDef } from '../render/picture-fx';
import { flatten } from '../design/geo';
import { keepLastPart, ownPixels, placed, type ReadPixels } from '../render/emf';
import { rgbaToPng } from '../render/emf-read';
import { cropPicturesForSvg } from '../render/svg';
import { cropFraction } from '../render/crop';
import type { EmfPixels } from '../render/emf';
import type { ImageItem } from '../render/vector';
import { chartData } from '../sheet/chart';
import { chartCanvas } from '../render/chart-draw';
import { canvasPngUrl } from '../render/canvas-url';
import { defaultPaper } from '../print-layout';
import { cssFamily, safeColor } from '../render/css-string';
import type { Range } from '../sheet/refs';

export interface SheetPrintDeps {
  /** A cell's contents and look as a <td> (without the tag's span), for the cells printed (`w`: how wide the part of a merged block on the page is, in pixels); `look`: the text's own look, as CSS escaped for an attribute; `indent`: how much further than other text it is moved in, in pixels; `paint`: its fill and borders alone, as CSS. */
  cellHtml(s: Sheet, r: number, c: number, w?: number): { attrs: string; body: string; look?: string; indent?: number; paint?: string };
  /** Heights of rows grown to fit structures and wrapped text, as the grid shows them. */
  rowHeight(r: number): number;
  /** How wide a cell's text is on one line (text runs on over the empty cells beside it when given). */
  textWidth?: TextWidth;
}

export interface PrintedSheet {
  /** How many pages there are. */
  count: number;
  /** One page as HTML, `w` × `h` points, made the first time it is asked for. */
  page(i: number): string;
  /** How many cells page `i` draws, known before it is made. */
  cells(i: number): number;
  /** Every page (all made). */
  readonly pages: string[];
  w: number;
  h: number;
  scale: number;
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

/** What to print of a sheet: `selection`, only these cells (in place of the print area); `ignoreArea`, everything in use. */
export interface SheetPrintOptions { selection?: { r1: number; c1: number; r2: number; c2: number }; ignoreArea?: boolean; file: string; date?: Date; /** The page numbers of a workbook printed whole: this sheet's first, and the last in all (workbookNumbers). */ numbers?: { from: number; total: number } }

/** The sheet cut into pages as it would be printed, or null when there is nothing to print. */
function sheetLayout(s: Sheet, deps: SheetPrintDeps, opts: SheetPrintOptions) {
  const sizes = sheetSizes(s, (r) => deps.rowHeight(r));
  let ps: PageSetup | null = s.pageSetup;
  if (opts.selection) ps = { ...ps, printArea: [opts.selection] };
  else if (opts.ignoreArea && ps) ps = { ...ps, printArea: undefined };
  const used = printedRange(s, sizes, deps.textWidth && ((r, c) => deps.textWidth!(r, c)));
  const pag = paginate(ps, sizes, used, defaultPaper(navigator.language), MAX_PAGES_LISTED);
  if (!pag.pages.length) return null;
  return { sizes, ps, pag, colPos: new Positions(sizes.colW), rowPos: new Positions(sizes.rowH) };
}

/**
 * The pages of a sheet. `objects`: the objects to draw in place of the sheet's own (its pictures cut
 * by cropSheetPictures), only when they are this sheet's: those of another sheet (the person moved
 * to it meanwhile) print nothing.
 */
export function printSheet(wb: Workbook, s: Sheet, deps: SheetPrintDeps, opts: SheetPrintOptions & { cut?: CutObjects }): PrintedSheet | null {
  if (opts.cut && opts.cut.sheet && opts.cut.sheet !== s) return null;
  const L = sheetLayout(s, deps, opts);
  if (!L) return null;
  const { sizes, ps, pag, colPos, rowPos } = L;
  const date = opts.date ?? new Date();
  const first = opts.numbers?.from ?? ps?.firstPage ?? 1;
  const last = opts.numbers?.total ?? first + pag.pages.length - 1;
  const paints = new Map<Range, string>();
  const made: string[] = [], count = pag.pages.length;
  const page = (i: number) => (made[i] ??= pageHtml(wb, s, opts.cut?.objects ?? s.objects, ps, pag, pag.pages[i], sizes, colPos, rowPos, deps, { page: first + i, pages: last, sheet: s.name, file: opts.file, date }, i === 0, paints));
  return { count, page, cells: cellCounter(pag, ps, sizes), get pages() { return pag.pages.map((_p, i) => page(i)); }, w: pag.paper.w, h: pag.paper.h, scale: pag.scale };
}

/** The most pages listed for printing (a few are picked from them; the Print screen makes far fewer at once). */
const MAX_PAGES_LISTED = 200_000;

/** The title rows (or columns) a page starting at `first` repeats: titles print on the pages after the ones they are on. */
const titlesBefore = (titles: readonly [number, number] | null | undefined, first: number): readonly [number, number] | null => (titles && first > titles[1] ? titles : null);

/** How many cells each page draws, its repeated titles too; hidden rows and columns apart. */
function cellCounter(pag: Pagination, ps: PageSetup | null, sizes: SheetSizes): (i: number) => number {
  const known = new Map<string, number>();
  const shown = (kind: 'r' | 'c', [from, to]: readonly [number, number]) => {
    const key = `${kind}${from},${to}`, size = kind === 'r' ? sizes.rowH : sizes.colW;
    let n = known.get(key);
    if (n === undefined) {
      n = 0;
      for (let i = from; i <= to; i++) if (size(i) > 0) n++;
      known.set(key, n);
    }
    return n;
  };
  return (i) => {
    const p = pag.pages[i];
    const tr = titlesBefore(ps?.titleRows, p.rows[0]), tc = titlesBefore(ps?.titleCols, p.cols[0]);
    return (shown('r', p.rows) + (tr ? shown('r', tr) : 0)) * (shown('c', p.cols) + (tc ? shown('c', tc) : 0));
  };
}

/**
 * The page numbers of a workbook printed whole, sheet by sheet (`count` pages each): they go on from sheet to sheet, as Excel
 * prints a workbook, and start again at a sheet's own First Page Number (`first`). The last number is that of the last sheet
 * before the next one that starts again, so no page's number is above it.
 */
export function workbookNumbers(sheets: readonly { count: number; first?: number }[]): { from: number; total: number }[] {
  let next = 1;
  const out = sheets.map(({ count, first }) => {
    const from = (count ? first : undefined) ?? next;
    next = from + count;
    return { from, total: next - 1 };
  });
  for (let i = sheets.length - 2; i >= 0; i--) if (!sheets[i + 1].count || sheets[i + 1].first === undefined) out[i].total = out[i + 1].total;
  return out;
}

/** How many pages a sheet prints on. */
export function pagesPrinted(s: Sheet, deps: SheetPrintDeps, opts: SheetPrintOptions): number {
  return sheetLayout(s, deps, opts)?.pag.pages.length ?? 0;
}

/** The sheet's objects on any page printed (the print area, the selected cells or the whole sheet), in order. */
export function objectsPrinted(s: Sheet, deps: SheetPrintDeps, opts: SheetPrintOptions): SheetObject[] {
  return s.objects.filter(onPrintedPage(s, deps, opts));
}

/** Whether an object (or a piece of one placed on its own, as cropSheetPictures may) is on any page printed. */
export function onPrintedPage(s: Sheet, deps: SheetPrintDeps, opts: SheetPrintOptions): (o: Floating) => boolean {
  const L = sheetLayout(s, deps, opts);
  if (!L) return () => false;
  return (o) => L.pag.pages.some((p) => !!onBlock(o, p, L.colPos, L.rowPos));
}

/** Where a chart, picture or shape is on the sheet: its box, turned by `rot` degrees about its middle. */
interface Floating { at: { row: number; col: number; dx: number; dy: number }; w: number; h: number; rot?: number }

/** Where a float's box (not turned) sits in a page's block of cells, or null when what shows of it, turned, is off the block. */
function onBlock(f: Floating, p: PrintPage, colPos: Positions, rowPos: Positions): { x: number; y: number } | null {
  const bx = colPos.at(p.cols[0]), by = rowPos.at(p.rows[0]);
  const bw = colPos.at(p.cols[1] + 1) - bx, bh = rowPos.at(p.rows[1] + 1) - by;
  const x = colPos.at(f.at.col) + f.at.dx - bx, y = rowPos.at(f.at.row) + f.at.dy - by;
  // (the upright box round the turned one, about the same middle; an angle that is no number is drawn unturned)
  const a = Number.isFinite(f.rot) && f.rot! % 360 !== 0 ? (f.rot! * Math.PI) / 180 : 0;
  const cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const gx = (f.w * cos + f.h * sin - f.w) / 2, gy = (f.w * sin + f.h * cos - f.h) / 2;
  return x + f.w + gx <= 0 || y + f.h + gy <= 0 || x - gx >= bw || y - gy >= bh ? null : { x, y };
}

/**
 * The sheet's objects with each cropped picture cut down to the part shown, for a printout someone
 * else gets: drawn whole under a clip (objectSvg), the cropped-away part would still be in a PDF
 * printed from the sheet for anyone to take out (as File ▸ Print cuts pictures in the other modes,
 * render/svg.ts cropPicturesForSvg). A picture cut to a shape (Crop to Shape) has the pixels outside
 * the shape made clear too, for the same reason. A side inset (a negative crop) hides nothing and is
 * kept as an inset of the cut picture. A cropped picture that can't be read or cut is left out
 * (`missed`). Each picture is read once, however many copies of it there are. The objects
 * themselves are not changed; `sheet` is the sheet they are of, so they are printed with no other.
 * `printed` says whether a piece placed on its own is on a page printed (onPrintedPage): a turned
 * part kept that lands off every page is not drawn, so it is counted in `missed` too.
 */
export async function cropSheetPictures(objects: SheetObject[], pixels: ReadPixels, sheet: Sheet | null = null, /** Told how many of the cropped pictures are done, before each and at the end. */ progress?: (done: number, total: number) => void, printed?: (o: SheetObject) => boolean): Promise<CutObjects> {
  let missed = 0;
  const out: SheetObject[] = [];
  const hides = (o: SheetObject) => {
    const c = pictureCrop(o);
    return !!o.src && (!!pictureClip(o) || (!!c && (c.l > 0 || c.t > 0 || c.r > 0 || c.b > 0)));
  };
  // (each picture read once, and let go after its last copy here)
  const uses = new Map<string, number>();
  for (const o of objects) if (hides(o)) uses.set(o.src!, (uses.get(o.src!) ?? 0) + 1);
  const read = new Map<string, Promise<EmfPixels | null>>();
  const pixelsOnce = (src: string) => {
    const got = read.get(src) ?? pixels(src);
    const left = (uses.get(src) ?? 1) - 1;
    uses.set(src, left);
    if (left > 0) read.set(src, got); else read.delete(src);
    return got;
  };
  // (the part last read of a photo too large to read whole: copies cropped alike read it once)
  const partOnce = keepLastPart(pixels);
  const total = progress ? objects.filter(hides).length : 0;
  let done = 0;
  for (const o of objects) {
    if (!hides(o)) { out.push(o); continue; }
    progress?.(done++, total);
    const c = pictureCrop(o) ?? { l: 0, t: 0, r: 0, b: 0 };
    // the sides cut off, and the insets left
    const cut = { l: Math.max(0, c.l), t: Math.max(0, c.t), r: Math.max(0, c.r), b: Math.max(0, c.b) };
    const fx = cropFraction(cut.l, cut.r), fy = cropFraction(cut.t, cut.b);
    // the part kept, at the size objectSvg draws it (the whole picture is o.w / cropFraction(l, r) across)
    const W = o.w / cropFraction(c.l, c.r), H = o.h / cropFraction(c.t, c.b);
    const item: ImageItem = { kind: 'image', x: 0, y: 0, w: W * fx, h: H * fy, src: o.src!, ...(cut.l || cut.t || cut.r || cut.b ? { crop: cut } : {}) };
    const src = await cutPicture(item, await pixelsOnce(o.src!).catch(() => null), pictureClip(o), c, o.w, o.h, partOnce);
    if (!src) { missed++; continue; }
    // an inset, as a fraction of the cut picture
    const inset = { l: Math.min(0, c.l) / fx, t: Math.min(0, c.t) / fy, r: Math.min(0, c.r) / fx, b: Math.min(0, c.b) / fy };
    const next: SheetObject = { ...o, src };
    if (inset.l || inset.t || inset.r || inset.b) {
      next.crop = inset;
      // (an inset past what a picture may have, once made relative to the part kept, on either
      // side: the cut picture drawn where the part kept is in the box, with no inset, never drawn at
      // another size; a turned box turns the smaller one by as much, about the whole box's middle)
      const k = pictureCrop(next);
      if (!k || k.l !== inset.l || k.t !== inset.t || k.r !== inset.r || k.b !== inset.b) {
        const d = cropDrawRect(c, 1, 1, o.w, o.h);
        // (a flipped box mirrors where the part kept sits in it)
        let dx = o.flipH ? o.w - d.dx - d.dw : d.dx, dy = o.flipV ? o.h - d.dy - d.dh : d.dy;
        // (a box is turned about its own middle, flipped first: the smaller box's middle is turned about the whole one's, and
        // the smaller box placed round it, turned by as much about its own)
        // (an angle that is no number, NaN or Infinity from a damaged file, is drawn unturned: sheet-objects.ts objectSvg)
        const rot = Number.isFinite(o.rot) ? o.rot! : 0;
        if (rot % 360 !== 0) {
          const a = (rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
          const ox = dx + d.dw / 2 - o.w / 2, oy = dy + d.dh / 2 - o.h / 2;
          dx = o.w / 2 + ox * cos - oy * sin - d.dw / 2;
          dy = o.h / 2 + ox * sin + oy * cos - d.dh / 2;
        }
        const moved: SheetObject = { ...next, at: { ...o.at, dx: o.at.dx + dx, dy: o.at.dy + dy }, w: d.dw, h: d.dh };
        // (its Crop to Shape is already worked into the cut picture, in the whole box, and its outline is the whole box's: neither is drawn
        // again round the smaller one, but the outline is drawn where it was, round the whole box and its shape, on its own)
        delete moved.crop;
        delete moved.clip;
        delete moved.clipAdj;
        delete moved.line;
        delete moved.lineW;
        if (printed && !printed(moved)) missed++;
        else out.push(moved);
        if (objectLook(o).line !== 'none') {
          const frame: SheetObject = { ...o };
          delete frame.src;
          delete frame.crop;
          out.push(frame);
        }
        continue;
      }
    } else delete next.crop;
    out.push(next);
  }
  if (total) progress?.(total, total);
  return { sheet, objects: out, missed };
}

/** A sheet's objects as printed (cropSheetPictures), the sheet they are of, and how many were left out. */
export interface CutObjects { sheet: Sheet | null; objects: SheetObject[]; missed: number }

/**
 * The part of a picture shown (`it`, cut by its crop) as a PNG, with what lies outside the shape it
 * is cut to (`prst`, in its `w` × `h` box, where the part sits as `c` says) made clear; null when it
 * can't be read or made.
 */
async function cutPicture(it: ImageItem, px: EmfPixels | null, prst: string | null, c: { l: number; t: number; r: number; b: number }, w: number, h: number, pixels: ReadPixels): Promise<string | null> {
  if (!px) return null;
  if (!prst) {
    const got = await cropPicturesForSvg([it], async (src, part) => (part ? pixels(src, part) : px));
    const pic = got.items[0];
    return !got.missed && pic?.kind === 'image' ? pic.src : null;
  }
  try {
    const own = await ownPixels(it, px, pixels);
    const got = placed({ ...own.it, rot: 0, flipH: false, flipV: false, radius: 0 }, own.px, Infinity);
    const def = shapeDef(prst);
    if (!got || !def) return null;
    const { w: PW, h: PH } = got.pixels;
    // (a copy: the pixels read may be the picture's own, used again for another copy of it)
    const rgba = new Uint8Array(got.pixels.rgba.buffer, got.pixels.rgba.byteOffset, PW * PH * 4).slice();
    // where the part shown sits in the box the shape fills
    const at = cropDrawRect(c, 1, 1, w, h);
    const outline = flatten(def.draw(w, h).body, 24);
    // (row by row: where the outline crosses the row's middle, the parts inside between each pair, even-odd)
    for (let y = 0; y < PH; y++) {
      const by = at.dy + ((y + 0.5) / PH) * at.dh;
      const xs: number[] = [];
      for (const poly of outline) {
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const a = poly[i], b = poly[j];
          if ((a.y > by) !== (b.y > by)) xs.push(((b.x - a.x) * (by - a.y)) / (b.y - a.y) + a.x);
        }
      }
      xs.sort((m, n) => m - n);
      // (each pixel whose middle is inside stays; the rest is made clear)
      let x = 0;
      const clearTo = (end: number) => { if (end > x) rgba.fill(0, (y * PW + x) * 4, (y * PW + end) * 4); };
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const from = Math.min(PW, Math.max(0, Math.ceil(((xs[i] - at.dx) / at.dw) * PW - 0.5)));
        const to = Math.min(PW, Math.max(0, Math.ceil(((xs[i + 1] - at.dx) / at.dw) * PW - 0.5)));
        clearTo(from);
        x = Math.max(x, to);
      }
      clearTo(PW);
    }
    const png = rgbaToPng(rgba, PW, PH);
    let bin = '';
    for (let i = 0; i < png.length; i += 0x8000) bin += String.fromCharCode(...png.subarray(i, i + 0x8000));
    return `data:image/png;base64,${btoa(bin)}`;
  } catch { return null; }
}

/** Where a column (or row) starts, in pixels at 100%, counting from the first. */
class Positions {
  private cache: number[] = [0];
  constructor(private size: (i: number) => number) {}
  at(i: number): number {
    while (this.cache.length <= i) this.cache.push(this.cache[this.cache.length - 1] + this.size(this.cache.length - 1));
    return this.cache[i];
  }
}

/** A cell's attributes with more CSS after its own. */
const withCss = (attrs: string, css: string[]): string =>
  !css.length ? attrs : / style="[^"]*"$/.test(attrs) ? `${attrs.slice(0, -1)};${css.join(';')}"` : `${attrs} style="${css.join(';')}"`;

/**
 * A text that runs on over the cells beside it. For one that is set to the right or centered (`as`), its box: `left`, how far the box
 * begins before the cell it is written in, and `own`, where the text's own cell begins in the box (left of it, or right of its end,
 * when that cell is on another page).
 */
interface Run { from: number; before: number; w: number; left?: number; own?: number; as?: 'right' | 'center'; /** Its text goes on, on the page before or after this one. */ cut?: { left: boolean; right: boolean } }

/**
 * The text of a row that runs on over the empty cells beside it, by the column it is written in on
 * this page: `from`, the cell it is of (a column of the page before when it comes on from there,
 * `before` pixels into the text), and `w`, the room it has. `joined`: the columns the text crosses the
 * right edge of, where no gridline is printed. A block of columns goes with the first column of
 * the pages that lead up to it, and the last column of those that go on after it (-1: none).
 */
function textRuns(s: Sheet, r: number, blocks: [number[], number, number][], sizes: SheetSizes, colPos: Positions, textWidth: TextWidth): { at: Map<number, Run>; joined: Set<number> } {
  const at = new Map<number, Run>(), joined = new Set<number>();
  for (const [all, least, next] of blocks) {
    if (!all.length) continue;
    const lo = all[0], hi = all[all.length - 1], shows = all.filter((c) => sizes.colW(c) > 0);
    const add = (from: number, first: number) => {
      const reach = textRun(s, r, from, sizes.colW, textWidth);
      if (reach <= from || reach < first) return;
      let end = Math.max(from, lo - 1);
      while (end < hi && freeForText(s, r, end + 1)) end++;
      const start = Math.max(from, lo);
      at.set(first, { from, before: colPos.at(start) - colPos.at(from), w: colPos.at(end + 1) - colPos.at(start) });
      for (let i = shows.indexOf(first); shows[i + 1] <= reach && shows[i + 1] <= end; i++) {
        // (a border given to either cell stays)
        if (!s.shownStyleAt(r, shows[i])?.borders?.right && !s.shownStyleAt(r, shows[i + 1])?.borders?.left) joined.add(shows[i]);
      }
    };
    /** The text of `from`, set to the right or centered, over the cells `first` to `end`, written in the cell `host`. */
    const aligned = (from: number, host: number, first: number, end: number, as: 'right' | 'center', span: { c1: number; c2: number }) => {
      at.set(host, { from, before: 0, w: colPos.at(end + 1) - colPos.at(first), left: colPos.at(host) - colPos.at(first), own: colPos.at(from) - colPos.at(first), as, cut: { left: least >= 0 && first === lo && Math.min(span.c1, from) < lo, right: next >= 0 && end === hi && Math.max(span.c2, from) > hi } });
      for (let i = 0; i + 1 < shows.length; i++) {
        if (shows[i] >= first && shows[i + 1] <= end && !s.shownStyleAt(r, shows[i])?.borders?.right && !s.shownStyleAt(r, shows[i + 1])?.borders?.left) joined.add(shows[i]);
      }
    };
    let taken = -1, from = lo - 1;
    if (least >= 0 && shows.length) {
      while (from > least && from > lo - 60 && (sizes.colW(from) === 0 || freeForText(s, r, from))) from--;
      // (the cells of the page before that its last text runs over: text of this page doesn't)
      const reach = sizes.colW(from) > 0 ? textRun(s, r, from, sizes.colW, textWidth) : from;
      if (reach > from) taken = reach;
    }
    if (least >= 0 && shows.length && freeForText(s, r, lo)) {
      if (sizes.colW(from) > 0 && canRunOn(s, r, from)) add(from, shows[0]);
      else if (sizes.colW(from) > 0 && runsAs(s, r, from) === 'center') {
        const span = textSpan(s, r, from, sizes.colW, textWidth), end = Math.min(span.c2, hi);
        if (end >= shows[0]) aligned(from, shows[0], lo, end, 'center', span);
      }
    }
    for (const c of shows) {
      if (at.has(c)) { taken = Math.max(taken, textRun(s, r, at.get(c)!.from, sizes.colW, textWidth)); continue; }
      const as = runsAs(s, r, c);
      if (as !== 'right' && as !== 'center') { add(c, c); const reach = textRun(s, r, c, sizes.colW, textWidth); if (reach > c) taken = reach; continue; }
      // (set to the right or centered: over the cells of this page beside it)
      const span = textSpan(s, r, c, sizes.colW, textWidth, taken), first = Math.max(span.c1, lo), end = Math.min(span.c2, hi);
      // (with no room beside it, cut off in its cell on the side it isn't set to, as on the sheet)
      if (first === c && end === c && textWidth(r, c) <= sizes.colW(c)) continue;
      aligned(c, c, first, end, as, span);
      taken = Math.max(taken, end);
    }
    // (one set to the right, or centered, that begins on the page after: its first part, at the end of this one)
    const host = shows[shows.length - 1];
    if (next >= 0 && host !== undefined && !at.has(host) && freeForText(s, r, hi)) {
      let from = hi + 1;
      while (from < next && from < hi + 60 && (sizes.colW(from) === 0 || freeForText(s, r, from))) from++;
      const as = sizes.colW(from) > 0 ? runsAs(s, r, from) : null;
      if (as === 'right' || as === 'center') {
        const span = textSpan(s, r, from, sizes.colW, textWidth, taken), first = Math.max(span.c1, lo);
        if (first <= host) aligned(from, host, first, hi, as, span);
      }
    }
  }
  return { at, joined };
}

/** The first and last of these rows or columns that show, looked for from each end. */
function ends(from: number, to: number, size: (i: number) => number): [number, number] {
  let a = from, b = to;
  while (a < to && size(a) <= 0) a++; // bounded: up to the block's end
  while (b > a && size(b) <= 0) b--; // bounded: down to its first
  return [a, b];
}

function pageHtml(wb: Workbook, s: Sheet, objects: SheetObject[], ps: PageSetup | null, pag: Pagination, p: PrintPage, sizes: SheetSizes, colPos: Positions, rowPos: Positions, deps: SheetPrintDeps, ctx: HfContext, isFirst: boolean, /** The fill and borders of merged blocks met so far, for their parts on later pages. */ paints = new Map<Range, string>()): string {
  const tr = titlesBefore(ps?.titleRows, p.rows[0]), tc = titlesBefore(ps?.titleCols, p.cols[0]);
  const titleRows = tr ? range(tr[0], tr[1]) : [], titleCols = tc ? range(tc[0], tc[1]) : [];
  const rows = [...titleRows, ...range(p.rows[0], p.rows[1])].filter((r) => sizes.rowH(r) > 0);
  const cols = [...titleCols, ...range(p.cols[0], p.cols[1])].filter((c) => sizes.colW(c) > 0);
  const headings = !!ps?.headings;
  const headW = headings ? 32 : 0, headH = headings ? 20 : 0;
  const grid = !!ps?.gridlines;
  const out: string[] = [];
  out.push(`<table class="sp-table${grid ? ' sp-grid' : ''}" style="table-layout:fixed;border-collapse:collapse;width:${headW + cols.reduce((a, c) => a + sizes.colW(c), 0)}px"><colgroup>`);
  if (headings) out.push(`<col style="width:${headW}px">`);
  for (const c of cols) out.push(`<col style="width:${sizes.colW(c)}px">`);
  out.push('</colgroup>');
  if (headings) out.push(`<tr style="height:${headH}px"><td class="sp-head"></td>${cols.map((c) => `<td class="sp-head">${colName(c)}</td>`).join('')}</tr>`);
  // (text comes on from the columns before and after these only as far as the same printed area goes, and not from under the repeated columns)
  const area = pag.blocks.find((b) => p.index >= b.first && p.index < b.first + b.rows.length * b.cols.length)?.cols ?? [p.cols];
  const from = Math.max(area[0][0], tc ? tc[1] + 1 : 0), last = area[area.length - 1][1];
  const blocks: [number[], number, number][] = [[titleCols, -1, -1], [range(p.cols[0], p.cols[1]), from < p.cols[0] ? from : -1, last > p.cols[1] ? last : -1]];
  for (const r of rows) {
    const tds: string[] = [];
    if (headings) tds.push(`<td class="sp-head">${r + 1}</td>`);
    const runs = deps.textWidth ? textRuns(s, r, blocks, sizes, colPos, deps.textWidth) : null;
    for (const c of cols) {
      const m = s.mergeAt(r, c);
      if (m) {
        // a merged block split by the page prints the part on it, from its first cell here
        const mr = rows.filter((x) => x >= m.r1 && x <= m.r2), mc = cols.filter((x) => x >= m.c1 && x <= m.c2);
        if (mr[0] !== r || mc[0] !== c) continue;
        const span = `${mc.length > 1 ? ` colspan="${mc.length}"` : ''}${mr.length > 1 ? ` rowspan="${mr.length}"` : ''}`;
        // (its contents print once, at the first of its cells that shows: a hidden first row or column doesn't take them away)
        const [top, bottom] = ends(m.r1, m.r2, sizes.rowH), [left, right] = ends(m.c1, m.c2, sizes.colW), isFirst = top === r && left === c;
        // (a later part needs its fill and borders alone: made once for all of them, not a picture of its structure for each page)
        const cell = isFirst ? deps.cellHtml(s, m.r1, m.c1, mc.reduce((a, x) => a + sizes.colW(x), 0)) : { attrs: '', body: '', paint: paints.get(m) ?? deps.cellHtml(s, m.r1, m.c1).paint };
        paints.set(m, cell.paint ?? '');
        // (its fill goes on over each part, and a border is at its own edge, not where the page cuts it)
        const cuts = [top === r ? '' : 'top', left === c ? '' : 'left', bottom === mr.at(-1) ? '' : 'bottom', right === mc.at(-1) ? '' : 'right'].filter(Boolean);
        const attrs = (isFirst ? cell.attrs : cell.paint ? ` style="${cell.paint}"` : '').replace(/border-(top|right|bottom|left):[^;"]*;?/g, (x: string, side: string) => (cuts.includes(side) ? '' : x));
        // (nor is a printed gridline there)
        tds.push(`<td${span}${withCss(attrs, grid ? cuts.map((x) => `border-${x}:none`) : [])}>${cell.body}</td>`);
        continue;
      }
      const cell = deps.cellHtml(s, r, c);
      const run = runs?.at.get(c);
      // (of a cell that shows text from the page before or after, only its fill and borders: the text has its own cell's formatting)
      const over = !!run && run.from !== c, attrs = over ? (cell.paint ? ` style="${cell.paint}"` : '') : cell.attrs;
      const css: string[] = runs?.joined.has(c) ? ['border-right:hidden'] : [];
      if (run?.as) {
        css.unshift('overflow:visible');
        // (a box over the cells it runs over, its text on one line at its place in its own cell, cut at the ends of the box)
        // (up to the edge of the page on a side where its text goes on, so the two parts meet: a cell's own 3 pixels there are not left)
        const shift = run.cut?.left ? 3 : 0, more = shift + (run.cut?.right ? 1 : 0);
        const l = run.left ?? 0, at = (run.own ?? l) + shift, own = sizes.colW(run.from), wide = Math.max(10_000, Math.ceil(deps.textWidth!(r, run.from)) + 16);
        // (one whose own cell is on the page before or after, in its own look)
        const from = run.from === c ? cell : deps.cellHtml(s, r, run.from);
        const inner = run.as === 'right' ? `margin-left:${at + own - 6 - (from.indent ?? 0) - wide}px;width:${wide}px;text-align:right` : `margin-left:${at + own / 2 - 3 - wide / 2}px;width:${wide}px;text-align:center`;
        if (run.from !== c && from.look) css.unshift(from.look);
        cell.body = `<div class="sp-run" style="position:relative;overflow:hidden;text-align:left;margin-left:${-l - shift}px;width:${Math.max(0, run.w - 4 + more)}px"><div style="${inner}">${from.body}</div></div>`;
      } else if (run) {
        css.unshift('overflow:visible');
        // text from the page before goes on from where that one cut it, in its own look
        const from = run.from === c ? cell : deps.cellHtml(s, r, run.from);
        if (run.from !== c && from.look) css.unshift(from.look);
        const text = run.from === c ? cell.body : `<div style="margin-left:${(from.indent ?? 0) - (run.before - 3)}px">${from.body}</div>`;
        cell.body = `<div class="sp-run" style="position:relative;overflow:hidden;width:${Math.max(0, run.w - (run.from === c ? 4 + (cell.indent ?? 0) : 1))}px${run.from === c ? '' : ';margin-left:-3px'}">${text}</div>`;
        if (run.from !== c) css.push('text-align:left');
      }
      tds.push(`<td${withCss(attrs, css)}>${cell.body}</td>`);
    }
    out.push(`<tr style="height:${sizes.rowH(r)}px">${tds.join('')}</tr>`);
  }
  out.push('</table>');

  // charts, pictures and shapes over the cells of the page's block
  const titleW = titleCols.reduce((a, c) => a + sizes.colW(c), 0) + headW, titleH = titleRows.reduce((a, r) => a + sizes.rowH(r), 0) + headH;
  const bx = colPos.at(p.cols[0]), by = rowPos.at(p.rows[0]);
  const bw = colPos.at(p.cols[1] + 1) - bx, bh = rowPos.at(p.rows[1] + 1) - by;
  const floats: string[] = [];
  const place = (f: Floating) => onBlock(f, p, colPos, rowPos);
  for (const ch of s.charts) {
    const at = place(ch);
    if (!at) continue;
    try {
      // (tried again at its own size when the sharp one is past what the browser can write; left off if that fails too)
      const png = canvasPngUrl(chartCanvas(ch, chartData(wb, s, ch), 3)) ?? canvasPngUrl(chartCanvas(ch, chartData(wb, s, ch), 1));
      if (!png) continue;
      floats.push(`<img src="${png}" alt="" style="position:absolute;left:${at.x}px;top:${at.y}px;width:${ch.w}px;height:${ch.h}px">`);
    } catch { /* a chart that can't be drawn is left off */ }
  }
  for (const o of objects) {
    const at = place(o);
    if (!at) continue;
    const look = objectLook(o);
    let inner = objectSvg(o);
    // (its text upside down when it is flipped vertically, as on the sheet)
    const turn = (o.rot ?? 0) + (o.flipV ? 180 : 0);
    if (o.text && o.kind !== 'picture' && !isLine(o)) {
      const align = o.align && /^(left|center|right|justify)$/.test(o.align) ? o.align : o.kind === 'text' ? 'left' : 'center', valign = o.valign ?? (o.kind === 'text' ? 'top' : 'middle');
      inner += `<div style="position:absolute;inset:0;padding:3.6pt 7.2pt;box-sizing:border-box;display:flex;flex-direction:column;justify-content:${valign === 'top' ? 'flex-start' : valign === 'bottom' ? 'flex-end' : 'center'};text-align:${align};` +
        `font:${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${Number(o.size ?? 11)}pt ${o.font ? `${esc(cssFamily(o.font))}, ` : ''}Calibri, Carlito, Arial, sans-serif;color:${safeColor(look.color) ?? '#000000'};white-space:pre-wrap;overflow-wrap:break-word;overflow:hidden${turn ? `;transform:rotate(${turn}deg)` : ''}">${esc(o.text)}</div>`;
    }
    floats.push(`<div style="position:absolute;left:${at.x}px;top:${at.y}px;width:${o.w}px;height:${Math.max(1, o.h)}px">${inner}</div>`);
  }
  const body = floats.length ? `<div style="position:absolute;left:${titleW}px;top:${titleH}px;width:${bw}px;height:${bh}px;overflow:hidden">${floats.join('')}</div>` : '';

  // the block, scaled, inside the margins (centred if asked)
  const k = pag.scale;
  const W = (headW + cols.reduce((a, c) => a + sizes.colW(c), 0)) * k * 0.75, H = (headH + rows.reduce((a, r) => a + sizes.rowH(r), 0)) * k * 0.75;
  const left = pag.inner.x + (ps?.centerH ? Math.max(0, (pag.inner.w - W) / 2) : 0);
  const top = pag.inner.y + (ps?.centerV ? Math.max(0, (pag.inner.h - H) / 2) : 0);
  const content = `<div class="sp-block" style="position:absolute;left:${left}pt;top:${top}pt;transform:scale(${k});transform-origin:0 0">${out.join('')}${body}</div>`;

  // header and footer
  const m = ps?.margins ?? DEFAULT_MARGINS;
  const firstHf = isFirst && ps?.differentFirst;
  const header = firstHf ? ps?.firstHeader : ps?.header, footer = firstHf ? ps?.firstFooter : ps?.footer;
  const band = (h: HeaderFooter | undefined, where: 'top' | 'bottom', at: number) => {
    if (!h) return '';
    const parts = (['left', 'center', 'right'] as const).map((side) => {
      const runs = headerRuns(h[side], ctx).map((r) => {
        const css = [r.bold ? 'font-weight:700' : '', r.italic ? 'font-style:italic' : '', r.underline ? 'text-decoration:underline' : '', r.size ? `font-size:${Number(r.size)}pt` : '', r.font ? `font-family:${esc(cssFamily(r.font))}, Calibri, Carlito, Arial, sans-serif` : '', r.sub ? 'vertical-align:sub;font-size:smaller' : '', r.sup ? 'vertical-align:super;font-size:smaller' : ''].filter(Boolean).join(';');
        return `<span${css ? ` style="${css}"` : ''}>${esc(r.text)}</span>`;
      }).join('');
      return `<div style="flex:1;text-align:${side};white-space:pre-wrap">${runs}</div>`;
    }).join('');
    return `<div class="sp-hf" style="position:absolute;left:${m.left * 72}pt;right:${m.right * 72}pt;${where}:${at * 72}pt;display:flex;gap:8pt;font:11pt Calibri, Carlito, Arial, sans-serif;color:#000">${parts}</div>`;
  };
  return `<div class="sp-page" style="position:relative;width:${pag.paper.w}pt;height:${pag.paper.h}pt;overflow:hidden;background:#fff;print-color-adjust:exact;-webkit-print-color-adjust:exact">${content}${band(header, 'top', m.header)}${band(footer, 'bottom', m.footer)}</div>`;
}
