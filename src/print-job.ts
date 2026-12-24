// File > Print: the choices on the Print screen, which pages they pick, and how the pages are put
// on the paper (its size and orientation, margins, scaling and pages per sheet). The pages of every
// mode come in at their own size; what is here lays them out on sheets of paper, the same way for
// the preview and for the printer, so what the preview shows is what prints. Sizes in points.

import { PAPERS, type Rect } from './print-layout';
import type { LongNotes } from './deck/notes-pages';

export type PrintMode = 'drawing' | 'slides' | 'design' | 'document' | 'sheet';
export type ColorMode = 'color' | 'gray' | 'bw';
export type PictureDpi = 300 | 600 | 1200;
export type PerSheet = 1 | 2 | 4 | 6 | 9 | 16;
export type MarginPreset = 'none' | 'narrow' | 'normal' | 'wide' | 'custom';

export interface Sides { top: number; right: number; bottom: number; left: number }

/** Everything the Print screen asks (a mode shows only the choices that apply to it). */
export interface PrintOptions {
  copies: number;
  collate: boolean;
  /** One sided, or both sides flipped on the long or the short edge (where the printer can). */
  duplex: 'one' | 'long' | 'short';
  /** All pages, the current page (slide), what is selected, or the pages typed in `range`. */
  which: 'all' | 'current' | 'selection' | 'custom';
  /** Page (in Presentation mode, slide) numbers: "1-3, 5, 8-". */
  range: string;
  parity: 'all' | 'odd' | 'even';
  color: ColorMode;
  /** Spreadsheet, in Pure Black and White: structures in cells in black and white too, not as gray pictures. */
  structuresBw: boolean;
  /** The most dots per inch a picture is printed at (larger ones are made smaller to this). */
  pictureDpi: PictureDpi;
  /** Document: tracked changes marked as on screen; Presentation: a page of comments after each slide that has any. */
  markup: boolean;
  /** 'setup': the paper the file is set up for (the page's own size when it has none). */
  paper: 'setup' | keyof typeof PAPERS;
  orientation: 'auto' | 'portrait' | 'landscape';
  margins: MarginPreset;
  /** Custom margins, in inches. */
  marginIn: Sides;
  scaling: 'actual' | 'fit' | 'custom';
  /** Custom scaling, in percent (10 to 400). */
  scalePct: number;
  perSheet: PerSheet;
  /** Canvas on pages: each page of the grid, or the whole drawing on one sheet. */
  canvasLayout: 'pages' | 'one';
  skipBlank: boolean;
  /** Presentation: full page slides, notes pages, the outline, handouts as the Handout Master sets them, or n slides to a page. */
  slideLayout: '1' | 'notes' | 'outline' | 'master' | '2' | '3' | '4' | '6' | '9';
  frame: boolean;
  /** Notes pages: what notes longer than their page do (deck/notes-pages.ts). */
  longNotes: LongNotes;
  /** Notes pages: the notes with their bold, italic and underlined words. */
  notesFormatting: boolean;
  /** Hidden slides printed with the others (PowerPoint's default). */
  hiddenSlides: boolean;
  /** Spreadsheet: the print area (or the sheet), the whole sheet ignoring the print area, the selected cells, or every sheet. */
  sheetWhat: 'area' | 'used' | 'selection' | 'workbook';
}

/** Margins of the presets, in inches. */
export const MARGIN_INCHES: Record<Exclude<MarginPreset, 'custom'>, number> = { none: 0, narrow: 0.25, normal: 0.5, wide: 1 };

/** The choices a new Print screen starts with in a mode. */
export function defaultOptions(mode: PrintMode): PrintOptions {
  const canvas = mode === 'drawing';
  return {
    copies: 1, collate: true, duplex: 'one',
    which: 'all', range: '', parity: 'all',
    color: 'color', structuresBw: false, pictureDpi: 600, markup: true,
    paper: 'setup', orientation: 'auto',
    // a drawing has no margins of its own: half an inch round it, as printing it always had
    margins: canvas ? 'normal' : 'none', marginIn: { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 },
    // a drawing prints at its own size (smaller only when it would not fit); pages fill the paper
    scaling: canvas ? 'actual' : 'fit', scalePct: 100,
    perSheet: 1,
    canvasLayout: 'pages', skipBlank: true,
    slideLayout: '1', frame: false, longNotes: 'pages', notesFormatting: true, hiddenSlides: true,
    sheetWhat: 'area',
  };
}

const PICTURE_DPIS: readonly number[] = [300, 600, 1200];
const PER_SHEET: readonly number[] = [1, 2, 4, 6, 9, 16];
const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/**
 * Choices kept from before (in the app's storage, so possibly old or hand-edited) made safe: each
 * one a value the screen offers, else the mode's default. The pages picked aren't kept: a new
 * printout starts with all of them, as Office's does.
 */
export function cleanOptions(mode: PrintMode, raw: unknown): PrintOptions {
  const d = defaultOptions(mode);
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const m = (o.marginIn && typeof o.marginIn === 'object' ? o.marginIn : {}) as Record<string, unknown>;
  return {
    ...d,
    collate: typeof o.collate === 'boolean' ? o.collate : d.collate,
    duplex: pick(o.duplex, ['one', 'long', 'short'] as const, d.duplex),
    parity: 'all',
    color: pick(o.color, ['color', 'gray', 'bw'] as const, d.color),
    structuresBw: typeof o.structuresBw === 'boolean' ? o.structuresBw : d.structuresBw,
    pictureDpi: (PICTURE_DPIS.includes(o.pictureDpi as number) ? o.pictureDpi : d.pictureDpi) as PictureDpi,
    markup: typeof o.markup === 'boolean' ? o.markup : d.markup,
    paper: o.paper === 'setup' || (typeof o.paper === 'string' && Object.hasOwn(PAPERS, o.paper)) ? (o.paper as PrintOptions['paper']) : d.paper,
    orientation: pick(o.orientation, ['auto', 'portrait', 'landscape'] as const, d.orientation),
    margins: pick(o.margins, ['none', 'narrow', 'normal', 'wide', 'custom'] as const, d.margins),
    marginIn: { top: num(m.top, 0, 5, d.marginIn.top), right: num(m.right, 0, 5, d.marginIn.right), bottom: num(m.bottom, 0, 5, d.marginIn.bottom), left: num(m.left, 0, 5, d.marginIn.left) },
    scaling: pick(o.scaling, ['actual', 'fit', 'custom'] as const, d.scaling),
    scalePct: Math.round(num(o.scalePct, 10, 400, d.scalePct)),
    perSheet: (PER_SHEET.includes(o.perSheet as number) ? o.perSheet : d.perSheet) as PerSheet,
    canvasLayout: pick(o.canvasLayout, ['pages', 'one'] as const, d.canvasLayout),
    skipBlank: typeof o.skipBlank === 'boolean' ? o.skipBlank : d.skipBlank,
    slideLayout: pick(o.slideLayout, ['1', 'notes', 'outline', 'master', '2', '3', '4', '6', '9'] as const, d.slideLayout),
    frame: typeof o.frame === 'boolean' ? o.frame : d.frame,
    longNotes: pick(o.longNotes, ['pages', 'shrink', 'cut'] as const, d.longNotes),
    notesFormatting: typeof o.notesFormatting === 'boolean' ? o.notesFormatting : d.notesFormatting,
    hiddenSlides: typeof o.hiddenSlides === 'boolean' ? o.hiddenSlides : d.hiddenSlides,
    // (what of the workbook to print is never kept: a new printout starts with the active sheet)
    sheetWhat: 'area',
  };
}

/** The most pages a typed range prints (a page may be typed more than once). */
const MAX_TYPED_PAGES = 100_000;

/**
 * Page numbers as typed ("1-3, 5, 8-"): single pages, ranges, and a range left open at its end
 * (to the last page), in the order typed. Returns 0-based indexes, or what is wrong with the text.
 */
export function parsePageRange(text: string, count: number, unit: 'page' | 'slide' = 'page'): { pages: number[] } | { error: string } {
  const parts = text.split(/[,;]/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { error: `Type the ${unit}s to print, such as 1-3, 5.` };
  const pages: number[] = [];
  for (const part of parts) {
    const m = /^(\d+)\s*(?:[-–]\s*(\d*))?$/.exec(part);
    if (!m) return { error: `“${part}” isn't a ${unit} or a range of ${unit}s: use numbers like 1-3, 5 or 8-.` };
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : m[2] === '' ? count : Number(m[2]);
    if (a < 1 || a > count) return { error: `There is no ${unit} ${a}: ${unit}s go from 1 to ${count}.` };
    if (b < a) return { error: `${part} goes backward: give its first ${unit} before its last.` };
    if (b > count) return { error: `There is no ${unit} ${b}: ${unit}s go from 1 to ${count}.` };
    if (pages.length + (b - a) >= MAX_TYPED_PAGES) return { error: `That is more than ${MAX_TYPED_PAGES.toLocaleString('en-US')} ${unit}s: print them in smaller parts.` };
    for (let i = a; i <= b; i++) pages.push(i - 1);
  }
  return { pages };
}

/**
 * The pages (0-based) the choices print, of `count`: all, the current one, those typed, then only
 * the odd or even ones of those (by their page number, as Word counts them).
 */
export function pickPages(count: number, o: Pick<PrintOptions, 'which' | 'range' | 'parity'>, current = 0, unit: 'page' | 'slide' = 'page'): { pages: number[] } | { error: string } {
  let pages: number[];
  if (o.which === 'current') pages = count ? [Math.min(Math.max(0, current), count - 1)] : [];
  else if (o.which === 'custom') {
    const got = parsePageRange(o.range, count, unit);
    if ('error' in got) return got;
    pages = got.pages;
  } else pages = Array.from({ length: count }, (_, i) => i);
  if (o.parity !== 'all') pages = pages.filter((i) => (i % 2 === 0) === (o.parity === 'odd'));
  return { pages };
}

/** A page as a mode makes it: SVG or HTML, w × h points (a sheet's `html` is made when it is first read, so pages not printed cost nothing). */
export interface LogicalPage { readonly html: string; w: number; h: number; /** How many cells it draws (a sheet's page), for refusing more than can be made. */ readonly cells?: number }

export interface SheetLayout {
  /** The paper, upright or turned; null: each page's own size (the first page's for them all). */
  paper: { w: number; h: number } | null;
  orientation: 'auto' | 'portrait' | 'landscape';
  /** Margins round the pages on the paper, in points. */
  margins: Sides;
  scaling: 'actual' | 'fit' | 'custom';
  /** Custom scaling as a factor (1 = 100%). */
  scale: number;
  perSheet: PerSheet;
  /** The pages have margins of their own (a drawing's page grid): Actual Size keeps them at 100% while they fit the paper itself. */
  ownMargins?: boolean;
}

/** The sheet layout the choices ask for; `setupPaper` is the paper the file is set up for, when it has one. */
export function sheetLayout(o: PrintOptions, setupPaper?: { w: number; h: number }): SheetLayout {
  const m = o.margins === 'custom' ? o.marginIn : (() => { const v = MARGIN_INCHES[o.margins]; return { top: v, right: v, bottom: v, left: v }; })();
  const paper = o.paper === 'setup' ? setupPaper ?? null : PAPERS[o.paper] ?? null;
  return {
    paper, orientation: o.orientation,
    margins: { top: m.top * 72, right: m.right * 72, bottom: m.bottom * 72, left: m.left * 72 },
    scaling: o.scaling, scale: o.scalePct / 100, perSheet: o.perSheet,
  };
}

/** Rows and columns for n pages to a sheet: the arrangement that lets the pages be largest. */
function gridFor(n: PerSheet, area: { w: number; h: number }, page: { w: number; h: number }): { cols: number; rows: number; k: number } {
  const pairs: [number, number][] = n === 1 ? [[1, 1]] : n === 2 ? [[2, 1], [1, 2]] : n === 4 ? [[2, 2]] : n === 6 ? [[3, 2], [2, 3]] : n === 9 ? [[3, 3]] : [[4, 4]];
  let best = { cols: 1, rows: 1, k: -1 };
  for (const [cols, rows] of pairs) {
    const k = Math.min(area.w / cols / page.w, area.h / rows / page.h);
    if (k > best.k + 1e-9) best = { cols, rows, k };
  }
  return best;
}

/** Where the pages of a sheet go, and its size: the same sums for the preview's margin lines and the printout. */
export function placeOnSheet(page: { w: number; h: number }, L: SheetLayout): { w: number; h: number; cells: Rect[]; scale: number; cols: number; rows: number } {
  page = { w: Math.max(1, page.w), h: Math.max(1, page.h) };
  const base = L.paper ?? page;
  const turned = (land: boolean) => (land ? { w: Math.max(base.w, base.h), h: Math.min(base.w, base.h) } : { w: Math.min(base.w, base.h), h: Math.max(base.w, base.h) });
  const try1 = (sheet: { w: number; h: number }) => {
    const area = { w: Math.max(1, sheet.w - L.margins.left - L.margins.right), h: Math.max(1, sheet.h - L.margins.top - L.margins.bottom) };
    const g = gridFor(L.perSheet, area, page);
    return { sheet, area, ...g };
  };
  let got;
  if (L.orientation === 'auto') {
    // the paper's own way round, unless turning it lets the pages be larger
    // (pages of their own size, with no paper set, keep their own orientation)
    const own = try1(L.paper ? turned(base.w > base.h) : base);
    const other = L.paper || L.perSheet > 1 ? try1(turned(!(own.sheet.w > own.sheet.h))) : own;
    got = other.k > own.k * 1.0001 ? other : own;
  } else got = try1(turned(L.orientation === 'landscape'));
  const { sheet, area, cols, rows } = got;
  const cw = area.w / cols, ch = area.h / rows;
  const fit = Math.min(cw / page.w, ch / page.h);
  const whole = !!L.ownMargins && L.perSheet === 1 && page.w <= sheet.w + 0.5 && page.h <= sheet.h + 0.5;
  // (with several pages to a sheet, never larger than a page's share of it: they would overlap)
  const scale = L.scaling === 'fit' ? fit : L.scaling === 'actual' ? (whole ? 1 : Math.min(1, fit)) : L.perSheet > 1 ? Math.min(L.scale, fit) : L.scale;
  const w = page.w * scale, h = page.h * scale;
  const cells: Rect[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // (centered in the margins; a whole page wider than those is kept on the paper)
      const x = L.margins.left + c * cw + (cw - w) / 2, y = L.margins.top + r * ch + (ch - h) / 2;
      cells.push(whole ? { x: Math.max(0, Math.min(x, sheet.w - w)), y: Math.max(0, Math.min(y, sheet.h - h)), w, h } : { x, y, w, h });
    }
  }
  return { w: sheet.w, h: sheet.h, cells: cells.slice(0, L.perSheet), scale, cols, rows };
}

const pt = (v: number) => `${+v.toFixed(3)}pt`;

/**
 * The pages laid out on sheets of paper. A page that goes on its sheet as it is (one to a sheet,
 * the sheet its own size, at 100% with no margins) is passed through untouched.
 */
export function layOutSheets(pages: readonly LogicalPage[], L: SheetLayout): { pages: string[]; w: number; h: number; scale: number } {
  if (!pages.length) return { pages: [], w: L.paper?.w ?? 612, h: L.paper?.h ?? 792, scale: 1 };
  const first = pages[0];
  const at = placeOnSheet(first, L);
  const same = L.perSheet === 1 && Math.abs(at.w - first.w) < 0.5 && Math.abs(at.h - first.h) < 0.5 && Math.abs(at.scale - 1) < 1e-6
    && Math.abs(at.cells[0].x) < 0.5 && Math.abs(at.cells[0].y) < 0.5;
  if (same && pages.every((p) => Math.abs(p.w - first.w) < 0.5 && Math.abs(p.h - first.h) < 0.5)) return { pages: pages.map((p) => p.html), w: first.w, h: first.h, scale: 1 };
  const out: string[] = [];
  const step = Math.max(1, L.perSheet);
  // bounded: step is at least 1 (above)
  for (let i = 0; i < pages.length; i += step) {
    const parts = pages.slice(i, i + step).map((p, j) => {
      const cell = at.cells[j];
      // (a page of another size than the first goes in the first's cell, made to fit it)
      // (one the same paper turned the other way, a landscape section among upright pages, is turned
      // a quarter to go on it at its own size, as it would on paper)
      if (L.perSheet === 1 && p.w > p.h !== first.w > first.h && Math.abs(p.w - first.h) < 1 && Math.abs(p.h - first.w) < 1) {
        const q = at.scale, x = cell.x + (cell.w + p.h * q) / 2, y = cell.y + (cell.h - p.w * q) / 2;
        return `<div class="print-cell" style="position:absolute;left:${pt(x)};top:${pt(y)};width:${pt(p.w)};height:${pt(p.h)};transform:rotate(90deg) scale(${+q.toFixed(6)});transform-origin:0 0;overflow:hidden">${p.html}</div>`;
      }
      const k = Math.min(cell.w / p.w, cell.h / p.h);
      const x = cell.x + (cell.w - p.w * k) / 2, y = cell.y + (cell.h - p.h * k) / 2;
      return `<div class="print-cell" style="position:absolute;left:${pt(x)};top:${pt(y)};width:${pt(p.w)};height:${pt(p.h)};transform:scale(${+k.toFixed(6)});transform-origin:0 0;overflow:hidden">${p.html}</div>`;
    });
    out.push(`<div class="print-sheet" style="position:relative;width:${pt(at.w)};height:${pt(at.h)};overflow:hidden;background:#fff">${parts.join('')}</div>`);
  }
  return { pages: out, w: at.w, h: at.h, scale: at.scale };
}
