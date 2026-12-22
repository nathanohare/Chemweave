// Format Painter (Home > Clipboard in every mode, as in Office): take the look of what is
// selected, then give it to the next thing clicked or dragged over. One click on the button
// paints once; a double-click keeps the brush until Escape or another click on the button.
//
// Only the look goes across, never the content or its meaning: in text, the font, size,
// colour, bold and so on (and the paragraph's look when a whole paragraph, or just a caret, was
// picked); on a drawing, colours, lines, fills and shadows, but not a bond's order or wedge,
// an arrow's kind of head (one or two electrons) or a shape's kind; in a sheet, the cells' formats.

import * as rt from './richtext';
import { isInk } from './design/ink';
import { isDataFrame, type Arrow, type Atom, type Bond, type Caption, type Doc, type ParaStyle, type Shape, type TextRun } from './model';
import type { Sheet, CellBlock, CellStyle } from './sheet/workbook';
import { MAX_COLS, MAX_ROWS, rowOf, colOf, type Range } from './sheet/refs';
import { wordAt } from './text/layout';
import { paraAt, paraRange } from './text/paragraphs';

// ------------------------------------------------------------------ text

/** What of a run is its look (not its words, figures, links, comments or tracked changes). */
// duplicate-ok: the looks the brush copies, not every key of a run (richtext.ts KEYS), most of the rest being what the text is
export const RUN_LOOK_KEYS = ['bold', 'italic', 'underline', 'sub', 'sup', 'formula', 'size', 'font', 'color', 'highlight', 'strike', 'spacing', 'smallCaps', 'allCaps', 'cstyle', 'noKern', 'kernAt', 'noFill', 'transparency', 'outline', 'outlineW', 'shadow', 'ukind', 'ucolor', 'dstrike', 'raise'] as const;
/** What of a paragraph is its look (not its breaks, section or bookmarks). */
// duplicate-ok: what the brush copies, not what the SI preview's Format compares, which has other keys
export const PARA_LOOK_KEYS = ['list', 'level', 'align', 'spaceBefore', 'spaceAfter', 'indent', 'style', 'firstLine', 'line', 'keepNext', 'keepLines', 'noWidow', 'noHyphen', 'indentRight', 'linePt', 'lineRule', 'tabs', 'scheme', 'bullet', 'numType', 'border', 'shade'] as const;

export type RunLook = Pick<TextRun, (typeof RUN_LOOK_KEYS)[number]>;
export type ParaLook = Pick<ParaStyle, (typeof PARA_LOOK_KEYS)[number]>;

/** The look of some text: its characters', and its paragraph's when that was picked too. */
export interface TextLook {
  run: RunLook;
  para?: ParaLook;
  /** Picked from a whole text box or shape: painted on some words of a text, its paragraph's look is left out. */
  ofObject?: boolean;
}

function pick<T extends object, K extends keyof T>(o: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) if (o[k] !== undefined) out[k] = Array.isArray(o[k]) ? ([...(o[k] as unknown[])] as T[K]) : o[k];
  return out;
}

/** Everything but the look keys, with the look put in their place. */
function relook<T extends object>(o: T, keys: readonly string[], look: object): T {
  const out = { ...o } as Record<string, unknown>;
  for (const k of keys) delete out[k];
  return { ...out, ...look } as T;
}

/**
 * A patch that gives each look key the look's value, or takes it off (undefined) where the look has none:
 * painting something plain over something styled makes it plain, as in Office, not a patch of only what the source has.
 */
function wholeLook(keys: readonly string[], look: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = (look as Record<string, unknown>)[k];
  return out;
}

export const runLook = (s: rt.RunStyle): RunLook => pick(s as TextRun, RUN_LOOK_KEYS);
export const paraLook = (p: ParaStyle): ParaLook => pick(p, PARA_LOOK_KEYS);

/** Give a stretch of text a look: each character keeps its words, links and so on. Figures in the text are left as they are. */
export function paintRuns(runs: TextRun[], start: number, end: number, look: RunLook): TextRun[] {
  if (end <= start) return runs;
  const mid = rt.sliceRuns(runs, start, end).map((r) => (r.obj !== undefined ? r : relook(r, RUN_LOOK_KEYS, look)));
  return rt.normalizeRuns(rt.replaceRange(runs, start, end, mid));
}

/** Give paragraphs first..last a paragraph's look (their breaks, sections and bookmarks stay). */
export function paintParas(paras: ParaStyle[], first: number, last: number, look: ParaLook): ParaStyle[] {
  const out = paras.slice();
  for (let i = first; i <= last; i++) out[i] = relook(out[i] ?? {}, PARA_LOOK_KEYS, look);
  return out;
}

/**
 * What the brush paints in a text: the selection, or the word at the caret (as in Word, a click on
 * a word paints the whole word).
 */
export function paintRange(text: string, start: number, end: number): [number, number] {
  return start === end ? wordAt(text, start) : [start, end];
}

/**
 * Does picking this selection take the paragraph's look as well? As in Word: yes for a caret
 * (nothing selected) or for whole paragraphs, no for some words in a paragraph.
 */
export function picksParagraph(text: string, start: number, end: number): boolean {
  if (start === end) return true;
  const a = paraRange(text, paraAt(text, start)), b = paraRange(text, paraAt(text, end));
  return start === a.start && (end === b.end || end === b.start);
}

// ------------------------------------------------------------------ drawings, slides, designs

const ATOM_KEYS = ['color', 'highlight', 'hl'] as const;
const BOND_KEYS = ['color', 'highlight', 'hl'] as const;
/** An arrow's line and head size, not which heads it has (a fishhook means one electron). */
const ARROW_KEYS = ['color', 'lineWidth', 'line', 'headType', 'headLength', 'headWidth'] as const;
const SHAPE_KEYS = ['color', 'fillColor', 'filled', 'fill', 'fill2', 'gradAngle', 'gradRadial', 'pattern', 'patternColor', 'patternSize', 'patternTransparency',
  'transparency', 'lineWidth', 'lineTransparency', 'dashed', 'dotted', 'bold', 'shadow', 'shadowSize', 'shadowColor', 'shadowOpacity', 'shadowAngle', 'shadowBlur', 'shadowBetween', 'glow', 'softEdge', 'bevel', 'reflection', 'picFill', 'textAlign', 'textValign'] as const;
const PICTURE_KEYS = ['look'] as const;

/** Shapes whose outline and fill are their look (not tables, charts, equations, videos, or the invisible frames of diagrams). */
const LOOK_KINDS = new Set<Shape['kind']>(['rect', 'oval', 'geo', 'ring', 'line', 'bracket', 'symbol']);
const paintableShape = (s: Shape) => LOOK_KINDS.has(s.kind) && !isDataFrame(s);
const plainPicture = (s: Shape) => s.kind === 'picture' && !s.chart && !s.math && !s.video && !s.zoom;

/** The look taken from things on a drawing: one of each kind, so a mixed selection paints each kind from its own. */
export interface ObjectLook {
  atom?: Pick<Atom, (typeof ATOM_KEYS)[number]>;
  bond?: Pick<Bond, (typeof BOND_KEYS)[number]>;
  arrow?: Pick<Arrow, (typeof ARROW_KEYS)[number]>;
  shape?: Pick<Shape, (typeof SHAPE_KEYS)[number]>;
  picture?: Pick<Shape, (typeof PICTURE_KEYS)[number]>;
  /** The text of a caption or of a shape. */
  text?: TextLook & { justify?: Caption['justify'] };
  /** The colour of what was picked (a shape's first, then an arrow's, then a structure's; undefined: the drawing's own), for things of another kind. */
  colour?: { color?: string };
}

export interface PickedThings {
  atoms: Iterable<number>;
  bonds: Iterable<number>;
  captions: Iterable<number>;
  arrows: Iterable<number>;
  shapes: Iterable<number>;
}

const first = <T>(ids: Iterable<number>, get: (id: number) => T | undefined, ok: (x: T) => boolean = () => true): T | undefined => {
  for (const id of ids) { const x = get(id); if (x && ok(x)) return x; }
  return undefined;
};

/** The look of what is selected; null when nothing selected has one to give. */
export function pickObjectLook(doc: Doc, sel: PickedThings): ObjectLook | null {
  const out: ObjectLook = {};
  const atom = first(sel.atoms, (id) => doc.atoms.get(id));
  const bond = first(sel.bonds, (id) => doc.bonds.get(id));
  const arrow = first(sel.arrows, (id) => doc.arrows.get(id));
  const shape = first(sel.shapes, (id) => doc.shapes.get(id), paintableShape);
  const picture = first(sel.shapes, (id) => doc.shapes.get(id), plainPicture);
  const caption = first(sel.captions, (id) => doc.captions.get(id));
  const texted = caption ?? (shape?.text?.runs.length ? shape : undefined);
  if (atom) out.atom = pick(atom, ATOM_KEYS);
  if (bond) out.bond = pick(bond, BOND_KEYS);
  if (arrow) out.arrow = pick(arrow, ARROW_KEYS);
  // (ink gives its color: it has no fill and outline to give)
  if (shape && !isInk(shape)) out.shape = pick(shape, SHAPE_KEYS);
  if (picture) out.picture = { look: picture.look && { ...picture.look } };
  if (texted) {
    const runs = 'runs' in texted ? texted.runs : texted.text!.runs;
    const paras = 'runs' in texted ? texted.paras : texted.text!.paras;
    const n = rt.plainText(runs).length;
    out.text = { run: runLook(rt.commonStyle(runs, 0, n)), para: paraLook(paras?.[0] ?? {}), ofObject: true, ...('runs' in texted ? { justify: texted.justify } : {}) };
  }
  const c = shape ?? arrow ?? atom ?? bond;
  if (c) out.colour = { color: c.color };
  else if (out.text) out.colour = { color: out.text.run.color };
  return Object.keys(out).length ? out : null;
}

/** Text of a caption or a shape with the text look given to all of it. */
function paintAllText(runs: TextRun[], paras: ParaStyle[] | undefined, look: TextLook): { runs: TextRun[]; paras?: ParaStyle[] } {
  const text = rt.plainText(runs);
  const n = text.length;
  const out = { runs: paintRuns(runs, 0, n, look.run) } as { runs: TextRun[]; paras?: ParaStyle[] };
  // (plain text painted on plain text needs no paragraph looks)
  if (look.para && (paras || Object.keys(look.para).length)) {
    const count = text.split('\n').length;
    out.paras = paintParas(Array.from({ length: count }, (_, i) => paras?.[i] ?? {}), 0, count - 1, look.para);
  } else if (paras) out.paras = paras;
  return out;
}

/**
 * Give things on a drawing the look picked (call inside an undo step). Each takes the look of
 * its own kind, or else just the colour of what was picked. Returns how many changed.
 */
export function paintObjects(doc: Doc, sel: PickedThings, look: ObjectLook): number {
  let n = 0;
  const colour = look.colour;
  for (const id of sel.atoms) {
    const p = look.atom ?? look.bond ?? colour;
    if (p && doc.atoms.has(id)) { doc.updateAtom(id, look.atom || look.bond ? wholeLook(ATOM_KEYS, p) : relook({}, ['color'], p)); n++; }
  }
  for (const id of sel.bonds) {
    const p = look.bond ?? look.atom ?? colour;
    if (p && doc.bonds.has(id)) { doc.updateBond(id, look.bond || look.atom ? wholeLook(BOND_KEYS, p) : relook({}, ['color'], p)); n++; }
  }
  for (const id of sel.arrows) {
    const p = look.arrow ?? colour;
    if (p && doc.arrows.has(id)) { doc.updateArrow(id, look.arrow ? wholeLook(ARROW_KEYS, p) : relook({}, ['color'], p)); n++; }
  }
  for (const id of sel.shapes) {
    const s = doc.shapes.get(id);
    if (!s) continue;
    if (plainPicture(s)) {
      if (look.picture) { doc.updateShape(id, { look: look.picture.look && { ...look.picture.look } }); n++; }
      continue;
    }
    if (!paintableShape(s)) continue;
    // (and takes one: a box's fill, or its line)
    if (isInk(s)) {
      const c = look.shape ? (look.shape.filled && look.shape.fillColor) || look.shape.color : colour?.color;
      if (look.shape ?? colour) { doc.updateShape(id, { color: c ?? '#000000', fillColor: c ?? '#000000' }); n++; }
      continue;
    }
    const p = look.shape ?? colour;
    const patch: Partial<Shape> = p ? (look.shape ? wholeLook(SHAPE_KEYS, p) : relook({}, ['color'], p)) : {};
    if (s.text?.runs.length && look.text) patch.text = paintAllText(s.text.runs, s.text.paras, look.text);
    if (Object.keys(patch).length) { doc.updateShape(id, patch); n++; }
  }
  for (const id of sel.captions) {
    const c = doc.captions.get(id);
    if (!c) continue;
    if (look.text) {
      doc.updateCaption(id, { ...paintAllText(c.runs, c.paras, look.text), ...(look.text.justify ? { justify: look.text.justify } : {}) });
      n++;
    } else if (colour) {
      // only the colour from a thing that isn't text: the caption keeps its fonts and sizes
      doc.updateCaption(id, { runs: rt.applyStyle(c.runs, 0, rt.plainText(c.runs).length, { color: colour.color }) });
      n++;
    }
  }
  return n;
}

// ------------------------------------------------------------------ sheets

/**
 * Where cells picked up with the brush go: a single cell clicked takes the whole block (as many
 * rows and columns as were picked); a range dragged over is filled, the block repeated across it.
 */
export function cellPaintTarget(block: { rows: number; cols: number; colStyles?: unknown[]; rowStyles?: unknown[] }, target: Range): Range {
  const single = target.c1 === target.c2 && target.r1 === target.r2;
  // whole columns picked up go onto the columns from the row clicked (or the top of those dragged
  // over) down to the end of the sheet: whole columns when that is the first row
  if (block.colStyles) {
    return { r1: target.r1, c1: target.c1, r2: block.rows - 1, c2: Math.min(MAX_COLS - 1, single ? target.c1 + block.cols - 1 : Math.max(target.c2, target.c1 + block.cols - 1)) };
  }
  // whole rows go onto whole rows the same way, from the row clicked or across those dragged over
  if (block.rowStyles) {
    return { r1: target.r1, c1: 0, r2: Math.min(MAX_ROWS - 1, single ? target.r1 + block.rows - 1 : Math.max(target.r2, target.r1 + block.rows - 1)), c2: block.cols - 1 };
  }
  // (a click near the sheet's last row or column: the block as far as the sheet goes)
  if (target.r1 === target.r2 && target.c1 === target.c2) return { r1: target.r1, c1: target.c1, r2: Math.min(MAX_ROWS - 1, target.r1 + block.rows - 1), c2: Math.min(MAX_COLS - 1, target.c1 + block.cols - 1) };
  return target;
}

/** Cells painted one by one at most (the sheet's SMALL_BLOCK, not imported: the sheet's code loads only with Spreadsheet mode). */
const SMALL_BLOCK = 50_000;
/** Cells a block of several looks is painted over in full at most; past it, only as far as the cells in use. */
const PAINT_CAP = 2_000_000;

/** The look every row of a block of whole rows has (its own formatting, and each cell's), or null when they differ. */
function oneRowLook(block: CellBlock): { style: CellStyle | undefined } | null {
  if (block.blocks?.length || !block.rowStyles) return null;
  const key = JSON.stringify(block.rowStyles[0] ?? null);
  for (let i = 0; i < block.rows; i++) {
    if (JSON.stringify(block.rowStyles[i] ?? null) !== key) return null;
    // (an empty cell of a formatted row shows the row's formatting)
    for (const c of block.cells[i] ?? []) if (c?.style && JSON.stringify(c.style) !== key) return null;
  }
  return { style: block.rowStyles[0] };
}

/** The one look every cell of a block has (`style` undefined: no formatting), or null when its cells differ. */
function oneLook(block: CellBlock): { style: CellStyle | undefined } | null {
  if (block.blocks?.length) return null;
  let first: string | undefined, style: CellStyle | undefined;
  for (let i = 0; i < block.rows; i++) {
    for (let j = 0; j < block.cols; j++) {
      const st = block.cells[i]?.[j]?.style;
      const key = JSON.stringify(st ?? null);
      if (first === undefined) { first = key; style = st; } else if (key !== first) return null;
    }
  }
  return { style };
}

/**
 * Whole rows copied, repeated down to `n` rows as one block: the copied lines and rows' own
 * formatting shared, not copied, and its blocks repeated, each joined with the one above it when
 * they meet with the same look (a block the height of the copied rows is one block all the way down).
 */
function rowsRepeated(block: CellBlock, n: number): CellBlock {
  const rows = block.rows;
  const cells = Array.from({ length: n }, (_, i) => block.cells[i % rows] ?? []);
  const rowStyles = Array.from({ length: n }, (_, i) => block.rowStyles?.[i % rows]);
  const blocks: NonNullable<CellBlock['blocks']> = [];
  // (the last block laid for each copied block, to join the next repeat onto)
  const lastOf = new Map<number, NonNullable<CellBlock['blocks']>[number]>();
  for (let top = 0; top < n; top += rows) {
    (block.blocks ?? []).forEach((b, k) => {
      if (top + b.range.r1 >= n) return;
      const r1 = top + b.range.r1, r2 = Math.min(top + b.range.r2, n - 1);
      const prev = lastOf.get(k);
      if (prev && prev.range.r2 + 1 === r1) { prev.range = { ...prev.range, r2 }; return; }
      const laid = { ...b, range: { ...b.range, r1, r2 } };
      blocks.push(laid);
      lastOf.set(k, laid);
    });
  }
  return { rows: n, cols: block.cols, cells, origin: null, rowStyles, ...(blocks.length ? { blocks } : {}) };
}

/** Give a range the formats of a copied block, repeating the block across it (call inside an undo step). */
export function paintCells(sheet: Sheet, block: CellBlock, target: Range): Range {
  const to = cellPaintTarget(block, target);
  paintOver(sheet, block, to);
  return to;
}

/** Paint the block over exactly `to`, repeating it (paintCells, once the range is worked out: a part of it painted again is not grown to the block's size). */
function paintOver(sheet: Sheet, block: CellBlock, to: Range): Range {
  const rows = to.r2 - to.r1 + 1, cols = to.c2 - to.c1 + 1;
  // the block as it is (whole columns: only their rows in use, with the columns' own formatting)
  if (rows === block.rows && cols === block.cols) {
    sheet.paste({ row: to.r1, col: to.c1 }, { ...block, origin: null }, 'formats');
    return to;
  }
  // whole columns from a row down: the clicked row and each below it take the picked column's
  // same row, to the end of the sheet; the rows above stay as they were (only the rows in use are
  // visited)
  if (block.colStyles && to.r1 > 0) {
    // (one batch over every column of the target, the block repeated across it)
    sheet.pasteColumnsFrom(to.r1, to.c1, block, to.c2);
    return to;
  }
  // whole columns over more columns: the block once for each group of its columns, so each column
  // takes the picked column's own formatting and only the rows in use are visited
  if (block.colStyles && to.r1 === 0 && rows === block.rows) {
    // (one batch over every column of the target, the block repeated across it: a paste for each
    // group searched the sheet's cells once per column, which grew as the square of the columns)
    sheet.pasteColumnsFrom(0, to.c1, block, to.c2);
    return to;
  }
  // whole rows over more rows: the block once for each group of its rows, each row taking the picked row's own formatting
  if (block.rowStyles && to.c1 === 0 && cols === block.cols) {
    // (to the end of the sheet, or a great many rows: the rows in use take the block row by row;
    // the empty rows past them take its formatting as one block when its rows all look the same,
    // rather than a paste for each of a million rows; rows that differ repeat as far as the rows in use)
    // (the cells painted in each row: as far as the sheet's cells in use or the block's own cells
    // reach; the paste visits no more than that of each row's 16,384 columns)
    let width = Math.max(sheet.lastCol + 1, 1);
    for (const line of block.cells) width = Math.max(width, line?.length ?? 0);
    width = Math.min(block.cols, width);
    let end = to.r2;
    // (to the end of the sheet: a long run of rows; a few rows at the foot of the sheet are painted in full)
    if ((to.r2 >= MAX_ROWS - 1 && rows * width > SMALL_BLOCK) || rows * width > PAINT_CAP) {
      end = Math.min(to.r2, Math.max(sheet.lastRow, sheet.lastDataRow, to.r1 + block.rows - 1));
      const one = oneRowLook(block);
      if (one && end < to.r2) sheet.setRangeStyle({ r1: end + 1, c1: 0, r2: to.r2, c2: MAX_COLS - 1 }, one.style);
    }
    // (one paste of the block repeated down to there, not one for each group of its rows: each
    // paste searched the sheet's cells and its kept blocks again)
    if (end >= to.r1) sheet.paste({ row: to.r1, col: 0 }, rowsRepeated(block, end - to.r1 + 1), 'formats');
    return to;
  }
  // a large target (whole columns, whole rows, the whole sheet, or a great many cells): only the
  // cells in use (and the block's own size) take the block cell by cell. The empty cells past them
  // keep its formatting as one block (a RangeStyle) when the block has one look, rather than a cell
  // each for a million rows; a block of several looks repeats as far as the cells in use when the
  // target runs to the end of the sheet or past PAINT_CAP cells, and in full otherwise
  // (a run to the sheet's last row or column, such as C2 down to the foot of the sheet, is
  // treated as whole; a small range at the sheet's last row or column is not)
  const whole = (to.r1 === 0 && to.r2 >= MAX_ROWS - 1) || (to.c1 === 0 && to.c2 >= MAX_COLS - 1) || ((to.r2 >= MAX_ROWS - 1 || to.c2 >= MAX_COLS - 1) && rows * cols > SMALL_BLOCK);
  if ((rows * cols > SMALL_BLOCK || whole) && !block.colStyles && !block.rowStyles) {
    const one = oneLook(block);
    if (one || whole || rows * cols > PAINT_CAP) {
      const r2 = Math.min(to.r2, Math.max(sheet.lastRow, sheet.lastDataRow, to.r1 + block.rows - 1));
      const c2 = Math.min(to.c2, Math.max(sheet.lastCol, to.c1 + block.cols - 1));
      if (one) {
        sheet.setRangeStyle({ r1: r2 + 1, c1: to.c1, r2: to.r2, c2: to.c2 }, one.style);
        sheet.setRangeStyle({ r1: to.r1, c1: c2 + 1, r2, c2: to.c2 }, one.style);
      }
      const inUse: Range = { r1: to.r1, c1: to.c1, r2, c2 };
      if ((r2 - to.r1 + 1) * (c2 - to.c1 + 1) < rows * cols) { paintOver(sheet, block, inUse); return to; }
    }
  }
  // still more cells than can be painted one by one (one far cell makes the cells in use a huge
  // rectangle): the cells that exist take the block's formatting, each from its place in the
  // repeated block; the empty ones between them take it as one block when it has one look
  if (rows * cols > PAINT_CAP && !block.colStyles && !block.rowStyles) {
    const one = oneLook(block);
    if (one) sheet.setRangeStyle(to, one.style);
    for (const k of sheet.keysIn(to)) {
      const r = rowOf(k), c = colOf(k);
      const src = block.cells[(r - to.r1) % block.rows]?.[(c - to.c1) % block.cols];
      sheet.setCell(r, c, { ...sheet.cell(r, c), style: src?.style });
    }
    return to;
  }
  const cells = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => block.cells[i % block.rows]?.[j % block.cols]));
  // (whole rows or columns repeated in a range that is still whole rows or columns keep their own formatting)
  const rowStyles = block.rowStyles && to.c1 === 0 && to.c2 >= MAX_COLS - 1 ? Array.from({ length: rows }, (_, i) => block.rowStyles![i % block.rows]) : undefined;
  const colStyles = block.colStyles && to.r1 === 0 ? Array.from({ length: cols }, (_, j) => block.colStyles![j % block.cols]) : undefined;
  sheet.paste({ row: to.r1, col: to.c1 }, { rows, cols, cells, origin: null, ...(rowStyles ? { rowStyles } : {}), ...(colStyles ? { colStyles } : {}) }, 'formats');
  return to;
}

// ------------------------------------------------------------------ the brush

/**
 * The brush itself, the same in every mode: what was picked up, and whether it stays after
 * painting. `take` is called by the button: a second press soon after the first (a double-click)
 * makes the brush stay; a press while it is held puts it down.
 */
export class Brush<T = unknown> {
  look: T | null = null;
  /** Kept after painting (double-click), until Escape or the button. */
  sticky = false;
  /** Which mode it was picked up in (it paints only there). */
  where = '';
  private at = 0;
  /** Called whenever it is picked up or put down (the buttons show it pressed, the pointer a brush). */
  onChange: () => void = () => {};
  /** The clock (replaceable in tests). */
  now: () => number = () => performance.now();

  get held(): boolean { return this.look !== null; }

  /**
   * The button was pressed. `pickUp` gives the look of the selection (null: nothing to take).
   * Returns what happened, for the status bar.
   */
  press(where: string, pickUp: () => T | null): 'picked' | 'sticky' | 'dropped' | 'nothing' {
    const t = this.now();
    if (this.held && this.where === where) {
      // the second click of a double-click: keep the brush
      if (!this.sticky && t - this.at < 500) { this.sticky = true; this.onChange(); return 'sticky'; }
      this.drop();
      return 'dropped';
    }
    const look = pickUp();
    if (look === null) { this.drop(); return 'nothing'; }
    this.look = look;
    this.where = where;
    this.sticky = false;
    this.at = t;
    this.onChange();
    return 'picked';
  }

  /** Painted once: the brush is put down unless it was double-clicked. */
  used(): void {
    if (!this.sticky) this.drop();
  }

  drop(): void {
    const was = this.held;
    this.look = null;
    this.sticky = false;
    this.where = '';
    if (was) this.onChange();
  }
}
