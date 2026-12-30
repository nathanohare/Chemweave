// Laying a document out on pages. Each paragraph is laid out by the same text layout as every
// caption and text box (so typing, the caret and selection work the same), once, and again
// only when it changes; the paragraphs' lines are then stacked onto pages. A paragraph can run
// on to the next page, but never leaves its first or last line alone (Word's widow and orphan
// control), headings stay with the paragraph after them, and a page break starts a new page.
//
// The pages sit one under another with a gap between them, all in one set of coordinates (in
// points), and the lines of every page together make one text layout, so the text editing's
// caret, selection and arrow keys run across pages without knowing about them.

import { hyphenation } from '../text/hyphenate';
import { allHf, hfFieldText, hfKeyFor, hfObjectIds } from './hf-bodies';
import type { FieldObj } from './fields';
import type { CellMargins, Contents, Justify, ParaStyle, TableData, TextRun } from '../model';
import type { DocStyle } from '../style';
import { withStack, layoutText, DEFAULT_TAB, type Glyphs, type InlineBox, type LaidLine, type Measure, type Narrow, type TextFrame, type TextLayout } from '../text/layout';
import { fitParas, laidParas, listMarkers, paraCount, paragraphMarks, splitParagraphs } from '../text/paragraphs';
import { isCovered, rowSpanOf, spanOf } from '../table';
import * as rt from '../richtext';
import type { Float, PageBorder } from './document';
import { pictureScale } from './picture-scale';
import { isInkId } from '../design/geo';
import { defaultTabOf, flatRuns, drawingOwnSize, nestedTables, BOX_PAD, LINE_NUMBER_GAP, OBJECT_CHAR, objectOffsets, columnsOf, fieldTexts, floatOf, floatGaps, lookExtent, lookOf, noteStyle, objectsInText, ownParagraph, styleOf, numberStyle, FORM_SHADE, type DocObject, type DocText, type HeaderFooter, type HfBody, type HfKey, type NamedStyle, type PageSetup, type WrapKind } from './document';
import type { PageText } from './pages-left';
import { pageNumText, samePaper, sectionOfParas, sectionsOf } from './sections';
import { bibliographies, type BibEntry } from './references';
import { emptyTof, tocLevelStyle, tocLines, tocWithLeftOut, tofEntries, type TocEntry } from './toc';
import { EMPTY_INDEX, emptyToa, indexItems, indexSep, pageSep, listLines, markedPlaces, toaItems, type ListItem } from './index-toa';
import { ALL_MARKUP, changesIn, documentColours, goneInView, hasChanges, hasChangesAnywhere, showChanges, type Change, type ReviewView } from './revisions';
import { maxOf } from '../io/min-max';
import { layoutMath, type MathBox } from './math';
import { needsPages } from './fields';
import { endnotePageKey, innerPageKey, pageOfPlace, type InnerPages, type InnerPlace } from './inner-objects';
import { borderRoom, paraFrames, type ParaFrame, type ParaSpan } from './para-borders';

/** A table row is at least one line of Normal text tall. */
export const SINGLE_ROW = 1.15;

/** Space between pages on screen, in points. */
export const PAGE_GAP = 18;

export interface LayoutDeps {
  measure: Measure;
  /** A drawing's own size in points (that of its picture). */
  drawingSize(contents: Contents, style: DocStyle): { w: number; h: number };
}

/** Outline view: paragraphs left out, and those shown by their first line only. */
export interface ShownParas {
  hidden?: Set<number>;
  firstLine?: Set<number>;
  /** The views without pages: footnotes go after the text, with the endnotes. */
  notesAtEnd?: boolean;
  /** The views without pages: each paragraph's page number as printed, how many pages there are, and the pages the endnotes and the insides of tables and text boxes are on. */
  printed?: { numbers: string[]; count: number; ends: Map<number, string>; inner: InnerPages };
}

/** Whether something in a document's text shows page numbers (a contents, an index, a page field), so the views without pages need the printed ones. */
export function showsPages(t: DocText): boolean {
  const ids = Object.keys(t.objects).filter((k) => { const o = t.objects[Number(k)]; return o.kind === 'toc' || o.kind === 'tof' || o.kind === 'index' || o.kind === 'toa' || (o.kind === 'field' && needsPages(o)); });
  if (!ids.length) return false;
  // (a header's or footer's page number isn't shown in those views)
  const inHf = new Set(hfObjectIds(allHf(t), t.objects));
  return ids.some((k) => !inHf.has(Number(k)));
}

/** The short line between the text and its footnotes (or the endnotes): Word's two inches. */
export const NOTE_RULE = 144;

/** A footnote or endnote as placed: its text laid out where it is, its number before it. */
export interface PlacedNote {
  id: number;
  page: number;
  /** Its top left corner and width (the text's lines are in `lay`, already in place). */
  x: number;
  y: number;
  w: number;
  h: number;
  lay: TextLayout;
}

export interface PageBox {
  index: number;
  /** Top of the page in the document's coordinates. */
  top: number;
  /** Its lines: from `first` up to (not including) `end` in the layout's lines. */
  first: number;
  end: number;
  /** The page number as shown ("S3"), or '' where none is shown. */
  label: string;
  /** Its number whether shown or not, as a table of contents lists it. */
  number: string;
  /** Its left edge (narrower pages sit in the middle of wider ones), width and height. */
  x: number;
  w: number;
  h: number;
  /** Its paper and margins, and its header and footer: those of the section it starts in. */
  setup: PageSetup;
  hf: HeaderFooter;
  /** That section's index. */
  section: number;
  /** The border round it (Design ▸ Page Borders, or its section's own), or null for none. */
  border: PageBorder | null;
  /** The first page of its section, its page number as a number, and that number as written (no prefix), for headers and footers. */
  starts?: boolean;
  n?: number;
  num?: string;
}

/** A bar in the left margin by lines with tracked changes. */
export interface ChangeBar { page: number; x: number; y1: number; y2: number; simple: boolean }

/** A page's header or footer with more than plain text, laid out where it goes on the page (when it is first asked for: HeldHfs). */
export interface PlacedHf {
  page: number;
  /** Header or footer, and which of the section's (the first page's, even pages' or the usual one). */
  kind: 'header' | 'footer';
  key: HfKey;
  /** All of it as one text (its paragraphs one after another, a table as its one character), to type into on the page. */
  whole: TextLayout;
  /** Its paragraphs' text (in the document's coordinates). */
  texts: TextLayout[];
  /** Its tables, each with its rows placed on this page. */
  tables: { id: number; tb: TableBox }[];
  /** Its pictures and drawings (in its text or its tables' cells). */
  objects: PlacedObject[];
}

/** What of a header or footer is laid out when it is first asked for. */
type HfPlaced = Pick<PlacedHf, 'whole' | 'texts' | 'tables' | 'objects'>;

/** The most lines of headers and footers kept laid out, besides those of the last few asked for (a page has its header and its footer). */
const HF_LINES_HELD = 100_000, HFS_HELD = 4;

/**
 * The headers and footers of a layout. Every page shows one, from one text for its whole section and those linked to it, so
 * each is laid out on its page only when something asks for it (the page is drawn, printed or typed in), and those asked for
 * longest ago are let go: a long header on very many pages takes no more than the pages being looked at.
 */
class HeldHfs {
  private made = new Map<PlacedHf, HfPlaced>();
  private lines = 0;

  later(page: number, kind: 'header' | 'footer', key: HfKey, make: () => HfPlaced): PlacedHf {
    const get = (): HfPlaced => {
      let got = this.made.get(h);
      if (got) return got;
      got = make();
      this.made.set(h, got);
      this.lines += linesOf(got);
      for (const [old, was] of this.made) {
        if (this.lines <= HF_LINES_HELD || this.made.size <= HFS_HELD) break;
        this.made.delete(old);
        this.lines -= linesOf(was);
      }
      return got;
    };
    const h: PlacedHf = {
      page, kind, key,
      get whole() { return get().whole; },
      get texts() { return get().texts; },
      get tables() { return get().tables; },
      get objects() { return get().objects; },
    };
    return h;
  }
}
const linesOf = (h: HfPlaced): number => h.whole.lines.length + h.tables.reduce((n, { tb }) => n + tb.hs.length * tb.xs.length, 0);

/** A line's number in the margin: its text, right-aligned to end `distance` left of the text (`x` is its left edge), on the line's baseline. */
export interface LineNumber { page: number; x: number; y: number; text: string; size: number; family: string }

/** What the bibliography shows when nothing is cited yet (on screen and in the PDF only). */
export const EMPTY_BIBLIOGRAPHY = 'Bibliography: no references are cited yet. Cite one with References ▸ Insert Citation.';

/**
 * How far a bibliography's entries hang their numbers out: the widest number ("(12)") and a
 * little space, so every entry's text starts at the same place.
 */
export function bibHang(labels: string[], size: number, font: string, measure: Measure): number {
  const family = withStack(font);
  const widest = maxOf([0, ...labels.map((l) => measure(l, size, family, ''))]);
  return Math.max(1.5 * size, widest + 0.5 * size);
}

/**
 * The bibliography's entries as text: each a paragraph with its number hanging out, the text
 * in italics and bold as the style prints it. A spacer after the number (an object with a
 * negative id, `spacer` its width) brings the text to the hanging indent.
 */
export function bibFrame(entries: BibEntry[], st: NamedStyle, ps: ParaStyle, measure: Measure): { runs: TextRun[]; paras: ParaStyle[]; spacer: (id: number) => number } {
  const font = st.font, size = st.size;
  const base = { font, size };
  if (!entries.length) return { runs: [{ ...base, italic: true, color: '#8a8f98', text: EMPTY_BIBLIOGRAPHY }], paras: [{ line: ps.line }], spacer: () => 0 };
  const hang = bibHang(entries.map((e) => e.label), size, font, measure);
  const family = withStack(font);
  const runs: TextRun[] = [];
  const widths: number[] = [];
  entries.forEach((e, i) => {
    if (i) runs.push({ ...base, text: '\n' });
    runs.push({ ...base, text: e.label }, { ...base, obj: -(i + 1), text: OBJECT_CHAR });
    widths.push(Math.max(0.25 * size, hang - measure(e.label, size, family, '')));
    for (const p of e.pieces) runs.push({ ...rt.cleanStyle({ ...base, italic: p.italic, bold: p.bold, underline: p.underline, smallCaps: p.smallCaps, sup: p.sup, sub: p.sub, link: p.link }), text: p.text });
  });
  const paras = entries.map((): ParaStyle => ({ indent: hang, firstLine: -hang, line: ps.line }));
  return { runs, paras, spacer: (id) => widths[-id - 1] ?? 0 };
}

export interface PlacedObject {
  id: number;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The line it is on (in the layout's lines); for a floating one, its anchor paragraph's first line. */
  line: number;
  /** How text wraps round it, when it floats on the page instead of sitting in its line. */
  wrap?: WrapKind;
  /** The text box or note it is in: it is drawn with that, not on its own. */
  box?: number;
}

/** A table in the text: its columns and rows, each cell's text, and where each row went. */
export interface TableBox {
  id: number;
  /** Left edge of each column from the table's left, and the right edge of the last one. */
  xs: number[];
  /** Each row's height. */
  hs: number[];
  /** Each cell's text, laid out from the top left of the inside of the cell (null where a cell spans over it). */
  cells: (TextLayout | null)[][];
  /** How far each cell's text is moved down to sit in the middle or at the bottom of its row. */
  drop: number[][];
  /** Each cell's margins (its text starts at its left and top margin). */
  pads: CellMargins[][];
  /** Each row's page and top left corner (in the document's coordinates), as placed. */
  rows: { page: number; x: number; y: number }[];
  /** 0 for a table in the text, 1 for one in a cell of such a table, and so on. */
  depth: number;
  /** How far it is moved in from the left margin when it lines up at the left (Word's indent from left). */
  indent?: number;
  /** The rows each vertically merged cell spans (the first, and the one after the last): kept on one page, as the cell is drawn whole at its first row. */
  merges?: [number, number][];
}

/**
 * The rows of a table to keep on one page, as the row each group starts at and the one after its
 * last: merged cells that overlap are kept together as far as they fit on a page (`room`) as one,
 * the shortest joined first, so one taller than a page (which is cut wherever it breaks) doesn't
 * take the others with it. `hs` gives the rows' heights.
 */
export function keptGroups(merges: [number, number][], hs: number[], room: number): Map<number, number> {
  const upTo = [0];
  for (const h of hs) upTo.push(upTo[upTo.length - 1] + h);
  const high = (a: number, b: number) => (upTo[b] ?? upTo[upTo.length - 1]) - (upTo[a] ?? 0);
  // (the group each row is in, so a merge looks only at its own rows, a page of them at most)
  const of: ([number, number] | undefined)[] = [];
  for (const [from, end] of [...merges].sort((x, y) => high(...x) - high(...y))) {
    const to = Math.min(end, hs.length);
    if (from >= to || high(from, to) > room) continue;
    let a = from, b = to;
    for (let r = from; r < to; r++) { const g = of[r]; if (g) { a = Math.min(a, g[0]); b = Math.max(b, g[1]); r = g[1] - 1; } }
    const had = of[a];
    if (high(a, b) > room || (had && had[0] === a && had[1] === b)) continue;
    const g: [number, number] = [a, b];
    for (let r = a; r < b; r++) of[r] = g;
  }
  const groups = new Map<number, number>();
  for (let r = 0; r < of.length; r++) { const g = of[r]; if (g) { groups.set(g[0], g[1]); r = g[1] - 1; } }
  return groups;
}

export { CELL_PAD, GRID_LINE, ACS_LINE } from './table-styles';
import { CELL_PAD, cellMargins, resolveTable, type CellText, type Edge } from './table-styles';
import { pushAll } from '../io/min-max';

/** How a cell's text lines up across: its own choice, its column's, or left. */
export function docCellAlign(t: TableData, r: number, c: number): Justify {
  return t.rows[r]?.[c]?.align ?? t.align?.[c] ?? 'left';
}

/** Room a floating figure keeps clear on its page, from the top left of the margins (gap included). */
export interface WrapRect { x1: number; y1: number; x2: number; y2: number; wrap: WrapKind; /** The side the text goes (see Float.side). */ side?: Float['side']; /** Known before its paragraph is set (see AheadFloat). */ ahead?: boolean }

/** A figure that reaches above the paragraph it floats from, over lines set before it: the paragraph, its page, its box's corner there, and the room those lines leave for it. */
interface AheadFloat { id: number; para: number; page: number; x: number; y: number; rect: WrapRect }

/** A part of a paragraph beside figures: its lines from `line` on (to the next part), from `y` down, with the figures measured from that part's left and top. */
interface WrapPart { line: number; y: number; near: WrapRect[] }

/** How often a document is laid out again for its AheadFloats, at most (once, unless the longer text reaches another figure). */
const AHEAD_PASSES = 3;

/** Less room than this beside a figure (an inch) and text goes below it instead (as Word does). */
export const MIN_BESIDE = 72;

/** Two paragraphs' frames are one frame (Word: the same frame properties). */
export function sameFrame(a: ParaStyle['frame'], b: ParaStyle['frame']): boolean {
  return !!a && !!b && a.w === b.w && a.align === b.align && a.wrap === b.wrap && a.gap === b.gap;
}

/**
 * The room a document line gives up to floating figures beside it. `y1`–`y2` is the line's
 * box (from the top of the margins), `textW` the width between them. Text wraps on the wider
 * side of a figure ("square"), or on the side it says (Float.side: left or right only), or moves
 * down past it ("top and bottom", or when too little room is left on that side).
 */
export function narrowLine(rects: WrapRect[], y1: number, y2: number, textW: number): Narrow | null {
  let left = 0, right = 0, hit = false, below = Infinity, block = false;
  for (const r of rects) {
    if (r.wrap !== 'square' && r.wrap !== 'topBottom') continue;
    if (r.y2 <= y1 + 0.01 || r.y1 >= y2 - 0.01 || r.x2 <= 0 || r.x1 >= textW) continue;
    hit = true;
    below = Math.min(below, r.y2);
    const roomL = r.x1, roomR = textW - r.x2;
    // (text only at the left or the right: there, or below when too little room is left there)
    const onLeft = r.side === 'left' ? true : r.side === 'right' ? false : roomL >= roomR;
    if (r.wrap === 'topBottom' || (onLeft ? roomL : roomR) < MIN_BESIDE) block = true;
    else if (onLeft) right = Math.max(right, textW - r.x1);
    else left = Math.max(left, r.x2);
  }
  if (!hit) return null;
  if (block || textW - left - right < MIN_BESIDE) return { left: 0, right: 0, down: Math.max(0.5, below - y1) };
  return { left, right };
}

export interface DocLayout {
  /** Every line of every page, for the text editing. */
  text: TextLayout;
  pages: PageBox[];
  objects: PlacedObject[];
  /** What each field shows (caption numbers, references). */
  fields: Map<number, string>;
  /** Size each figure, picture and text box is shown at. */
  sizes: Map<number, { w: number; h: number }>;
  /** The width each figure and picture has to fit in (one wider is shown smaller). */
  rooms?: Map<number, number>;
  /** Each text box's text, laid out from the top left of the inside of the box. */
  boxes: Map<number, TextLayout>;
  /** The tables in the text. */
  tables: Map<number, TableBox>;
  /** Each equation laid out, with the font and colour it is drawn in. */
  maths: Map<number, PlacedMath>;
  /** The top of each paragraph (after its space above), in the document's coordinates, and its page. */
  paraTops: { y: number; page: number }[];
  /** By figure, for those whose own room moved their paragraph down (layoutRound): the top it was measured from. See floatTop. */
  aheadTops: Map<number, { para: number; y: number; page: number }>;
  /** The page size, and the width of the text between the margins. */
  pageW: number;
  pageH: number;
  /** The width text is set in: between the margins, or a column's when there are columns. */
  textW: number;
  /** The columns: how many, and the left edge of each from the left margin. */
  cols: { n: number; w: number; x: number[] };
  /** Footnotes at the bottom of their pages, and endnotes after the text. */
  notes: Map<number, PlacedNote>;
  /** The short line above each page's footnotes, and above the endnotes. */
  noteRules: { page: number; x: number; y: number; w: number }[];
  /** Line numbers in the margins (Layout > Line Numbers). */
  lineNums: LineNumber[];
  /** Paragraph borders and shading (Home > Borders, Shading), page by page. */
  frames: ParaFrame[];
  /** Headers and footers with pictures, tables or formatted text, page by page (each is laid out when it is first asked for: HfPlacer). */
  hfs: PlacedHf[];
  /** Bars in the left margin by lines with tracked changes (All and Simple Markup), page by page; `simple` in Simple Markup's red. */
  readonly changeBars: ChangeBar[];
  /** Those of one page (which lays out no other page's header and footer). */
  barsOn(page: number): ChangeBar[];
}

/** A page setup's text area: the width between the margins, the columns, and the height. */
interface Geometry { page: PageSetup; fullW: number; textW: number; cs: { n: number; gap: number; w: number }; colX: number[]; textH: number }

function geometry(page: PageSetup): Geometry {
  const fullW = Math.max(36, page.w - page.left - page.right);
  const cs = columnsOf(page, fullW);
  const colX = Array.from({ length: cs.n }, (_, c) => c * (cs.w + cs.gap));
  return { page, fullW, textW: cs.w, cs, colX, textH: Math.max(36, page.h - page.top - page.bottom) };
}

/** The top a floating figure in a paragraph is measured from (Float.y from a paragraph): the paragraph's, but for a figure whose own room moved it. */
export function floatTop(lay: Pick<DocLayout, 'paraTops' | 'aheadTops'>, para: number, id: number): { y: number; page: number } | undefined {
  const ahead = lay.aheadTops.get(id);
  return ahead?.para === para ? ahead : lay.paraTops[para];
}

/** An equation as laid out: drawn with its baseline `ascent` below the top of its box. */
export interface PlacedMath extends MathBox { family: string; color: string }

/** The page number shown on a page (index from 0), or '' for none. */
export function pageLabel(hf: HeaderFooter, index: number): string {
  if (hf.numbers === 'none' || (index === 0 && !hf.onFirst)) return '';
  return pageNumber(hf, index);
}

/** The floating figures put in the order they are drawn (Bring Forward, Send Backward), each in a place a floating one had. */
function stackFloats(objects: PlacedObject[], t: DocText): void {
  const slots: number[] = [];
  objects.forEach((o, i) => { if (o.wrap) slots.push(i); });
  if (slots.length < 2 || !slots.some((i) => floatOf(t.objects[objects[i].id])?.z !== undefined)) return;
  const z = (o: PlacedObject, k: number) => floatOf(t.objects[o.id])?.z ?? k;
  const sorted = slots.map((i, k) => ({ o: objects[i], z: z(objects[i], k), k })).sort((a, b) => a.z - b.z || a.k - b.k);
  slots.forEach((i, k) => { objects[i] = sorted[k].o; });
}

/**
 * Ink placed from its page's edges and anchored in a later line of a paragraph that began on an earlier
 * page: on the page that line is on, where it was drawn (other figures go with the paragraph's first line).
 * A drawing over or under the text that is placed past its page's edges is on the page that far on, as ink is, and so is
 * a picture that says so (Float.past).
 */
function placeInk(objects: PlacedObject[], t: DocText, lines: LaidLine[], pages: PageBox[]): void {
  const over = (o: PlacedObject) => (o.wrap === 'front' || o.wrap === 'behind') && (t.objects[o.id]?.kind === 'drawing' || (t.objects[o.id]?.kind === 'picture' && floatOf(t.objects[o.id])?.past));
  const at = objects.some((o) => o.wrap && (isInk(t.objects[o.id]) || over(o))) ? objectOffsets(t.runs) : null;
  if (!at) return;
  objects.forEach((o, i) => {
    const d = t.objects[o.id], c = at.get(o.id);
    const f = floatOf(d);
    const ink = isInk(d);
    if (!o.wrap || !(ink || over(o)) || f?.yFrom !== 'page' || c === undefined) return;
    let l = o.line;
    while (ink && l + 1 < lines.length && lines[l].end <= c && lines[l + 1].start <= c) l++;
    let page = o.page;
    while (ink && page + 1 < pages.length && l >= pages[page].end) page++;
    // (over a page with no text to anchor it in, such as one a table fills: so many page heights from its anchor's)
    let y = f.y;
    while (y >= pages[page].h && page + 1 < pages.length) y -= pages[page++].h; // bounded: once a page
    while (y + o.h <= 0 && page > 0) y += pages[--page].h; // bounded: once a page
    if (page === o.page) return;
    const from = pages[o.page], to = pages[page];
    objects[i] = { ...o, page, line: l, x: o.x - from.x + to.x, y: to.top + Math.max(Math.min(0, INK_ON_PAGE - o.h), Math.min(y, to.h - Math.min(o.h, INK_ON_PAGE))) };
  });
}
/** How much of a line of ink is always on its page, wherever a file puts it. */
const INK_ON_PAGE = 6;
/** (ink-objects.ts, which knows ink's points, imports this file's types: only the shape's id is looked at here) */
const isInk = (o: DocObject | undefined): boolean => o?.kind === 'textbox' && isInkId(o.geo);

/**
 * Where a floating figure's box (its frame's or shadow's room `ext` included) goes, from the page's
 * top left corner: lined up in the margins or on the page whatever its width (Word's Alignment),
 * else at its place, kept on the page whole (ink drawn over the page's edge stays where it was drawn, some of it on the page). `paraTop` is the top of its paragraph, from the page's.
 */
function floatSpot(fl: Float, s: { w: number; h: number }, ext: number[], page: PageSetup, paraTop: number, ink = false): { bx: number; by: number; bw: number; bh: number } {
  const bw = s.w + ext[0] + ext[2], bh = s.h + ext[1] + ext[3];
  const roomX = fl.xFrom === 'page' ? page.w : page.w - page.left - page.right;
  const bx = (fl.xFrom === 'page' ? 0 : page.left) + (fl.align === 'center' ? (roomX - bw) / 2 : fl.align === 'right' ? roomX - bw : fl.align === 'left' ? 0 : fl.x);
  const by = (fl.yFrom === 'page' ? 0 : fl.yFrom === 'margin' ? page.top : paraTop) + fl.y;
  const kept = (at: number, size: number, room: number) => (ink ? Math.max(Math.min(0, INK_ON_PAGE - size), Math.min(at, room - Math.min(size, INK_ON_PAGE))) : Math.max(0, Math.min(at, room - size)));
  return { bx: kept(bx, bw, page.w), by: kept(by, bh, page.h), bw, bh };
}

/** How far left of the text the bar by a changed line is (Word's is in the margin, about a fifth of an inch out). */
const CHANGE_BAR_GAP = 14;

/** A page's number as a table of contents lists it, shown on the page or not (S1 on a first page whose number is hidden). */
export function pageNumber(hf: HeaderFooter, index: number): string {
  return `${hf.prefix ?? ''}${(hf.start ?? 1) + index}`;
}

/** The size a figure or picture is shown at: its own size (times its scale), made smaller to fit the width between the margins. */
export function shownSize(own: { w: number; h: number }, scale: number | undefined, textW: number): { w: number; h: number } {
  // (a scale that is no number above zero, as a damaged file may give, is none; one out of range is the nearest end of it)
  const k = pictureScale(scale);
  let w = own.w * k, h = own.h * k;
  if (w > textW && w > 0) { h *= textW / w; w = textW; }
  return { w, h };
}

/** Whether a figure takes no room in a table cell's text: one in front of or behind the text, or hidden. */
function noRoomInCell(o: DocObject | undefined): boolean {
  const fl = floatOf(o);
  return !!fl && (!!fl.hidden || (fl.wrap !== 'square' && fl.wrap !== 'topBottom'));
}

/** What the text keeps clear of round a floating figure whose box is at (x, y), `w` by `h`: with the distances it keeps from the text. */
function keptClear(fl: Float, x: number, y: number, w: number, h: number): WrapRect {
  const g = floatGaps(fl);
  // (text keeps clear of Word's effects round it too: a border Word drew on a group)
  const fx = fl.effect ?? { l: 0, t: 0, r: 0, b: 0 };
  return { x1: x - g.l - fx.l, y1: y - g.t - fx.t, x2: x + w + g.r + fx.r, y2: y + h + g.b + fx.b, wrap: fl.wrap, ...(fl.side ? { side: fl.side } : {}) };
}

/** The text on each page (PageText): its lines', and the character of each table that has rows there. */
function pageTextOf(t: DocText, lay: DocLayout): PageText {
  const lines = lay.text.lines, starts = lay.pages.map((pg) => (pg.end > pg.first ? lines[pg.first].start : -1));
  // (a page's text goes up to the next page's, the line breaks and paragraph ends between them too)
  let next = lay.text.length + 1;
  const out: [number, number][][] = lay.pages.map(() => []);
  for (let i = starts.length - 1; i >= 0; i--) if (starts[i] >= 0) { out[i].push([starts[i], next]); next = starts[i]; }
  // (a contents, index or bibliography goes on on the next pages, its lines after the first past its character)
  lay.pages.forEach((pg, i) => { const l = pg.end > pg.first ? lines[pg.first] : undefined; if (l?.block !== undefined && !l.pieces.some((g) => g.obj === l.block)) out[i].push([l.start - 1, l.start]); });
  let at = 0;
  for (const r of t.runs) {
    const tb = r.obj === undefined ? undefined : lay.tables.get(r.obj);
    if (tb) for (const page of new Set(tb.rows.map((row) => row.page))) if (starts[page] === -1 || starts[page] > at) out[page]?.push([at, at + 1]);
    at += r.text.length;
  }
  return out;
}

/** How many pages are left out of the document (ParaStyle.leftOut): counted in its number of pages. */
const pagesLeftOut = (t: DocText): number => t.paras.reduce((n, p) => n + (p?.leftOut?.pages ?? 0), 0);

/** Which heading on pages left out of the document an entry of its contents is. */
const leftKey = (e: TocEntry): string => `${e.para}:${e.left!.after ? 1 : 0}:${e.left!.at}`;
/** Its page number: before its paragraph's page, whose own number has gone on past the pages left out, or after the last page. */
function leftPage(t: DocText, lay: DocLayout, e: TocEntry): string {
  const { at, pages, after } = e.left!;
  const i = after ? lay.pages.length - 1 : lay.paraTops[e.para]?.page ?? 0;
  const pg = lay.pages[i];
  if (!pg) return '';
  return `${pg.hf.prefix ?? ''}${pageNumText((pg.n ?? i + 1) + (after ? 1 : -pages) + at, sectionsOf(t)[pg.section]?.format)}`;
}

export class DocLayouter {
  private cache = new Map<string, TextLayout>();
  private used = new Set<string>();
  /** What was used from one layout to the next, headers and footers laid out after it included. */
  private usedBefore = new Set<string>();
  /** How tracked changes show (Review > Display for Review). */
  review: ReviewView = ALL_MARKUP;

  constructor(private deps: LayoutDeps) {}

  /** The document's default tab stops (DocText.defaultTab), as the last layout had them. */
  private tab = DEFAULT_TAB;

  /** layoutText with the document's default tab stops. */
  private laidText(f: TextFrame, size: number, measure: Measure): TextLayout {
    return layoutText(this.tab !== DEFAULT_TAB ? { ...f, defaultTab: this.tab } : f, size, measure);
  }

  /** Each reviewer's colour, the same everywhere in the document (undefined: no changes), as the last layout had them. */
  private colours: Map<string, string> | undefined;

  /** Lay out with a document's default tab stops from now on: every cached layout is forgotten when they changed. */
  private tabsOf(t: DocText): void {
    const tab = defaultTabOf(t);
    if (tab !== this.tab) { this.tab = tab; this.cache.clear(); }
  }

  /**
   * A paragraph holding a bibliography: the text before it and after it laid out as any
   * paragraph's, and in between the bibliography's entries, each line shown but not part of
   * the text (the caret passes over the whole bibliography as its one character). The lines
   * flow onto the next page like any others.
   */
  withBlocks(frame: TextFrame, st: NamedStyle, block: (id: number, st: NamedStyle, ps: ParaStyle, wrap: number) => LaidLine[] | null, table?: (id: number) => TableBox | null): TextLayout {
    const measure = this.deps.measure;
    const ps = frame.paras?.[0] ?? {};
    const lines: LaidLine[] = [];
    let at = 0;
    let part: TextRun[] = [];
    let first = true;
    const flush = () => {
      const len = part.reduce((a, r) => a + r.text.length, 0);
      if (len) {
        const sub = this.laidText({ ...frame, runs: part, paras: [first ? ps : { ...ps, firstLine: undefined }], markers: first ? frame.markers : [null] }, st.size, measure);
        for (const l of sub.lines) lines.push({ ...shiftLine(l, 0, 0, at - len, 0), last: false });
        first = false;
      }
      part = [];
    };
    for (const r of frame.runs) {
      // a table or block a markup view leaves out (deleted in No Markup, inserted in Original) is hidden text: no rows, no room
      if (r.hide) { part.push(r); at += r.text.length; continue; }
      const tb = r.obj !== undefined ? table?.(r.obj) ?? null : null;
      if (tb) {
        // a table: a line for each row, the caret passing over the whole table as its one character
        flush();
        const w = tb.xs[tb.xs.length - 1];
        const room = frame.wrap ?? w;
        const align = ps.align ?? 'left';
        const x = align === 'center' ? Math.max(0, (room - w) / 2) : align === 'right' ? Math.max(0, room - w) : tb.indent ?? 0;
        const family = withStack(st.font);
        let y = 0;
        tb.hs.forEach((h, i) => {
          y += h;
          const pieces: Glyphs[] = [];
          if (i === 0) pieces.push({ text: OBJECT_CHAR, start: at, x, w, dy: 0, size: st.size, family, style: '', obj: r.obj, shown: '' });
          if (i === tb.hs.length - 1) pieces.push({ text: '', start: at + 1, x: x + w, w: 0, dy: 0, size: st.size, family, style: '' });
          lines.push({
            para: 0, start: i === 0 ? at : at + 1, end: at + 1, y, ascent: Math.min(h, st.size), descent: 0, above: h, below: 0,
            size: st.size, left: x, room, x, width: w, pieces, last: false, block: r.obj, row: i,
          });
        });
        at += 1;
        first = false;
        continue;
      }
      const bl = r.obj !== undefined ? block(r.obj, st, ps, frame.wrap ?? 0) : null;
      if (!bl) { part.push(r); at += r.text.length; continue; }
      flush();
      const id = r.obj!;
      bl.forEach((l, i) => {
        const shown: Glyphs[] = l.pieces.filter((g) => g.obj === undefined).map((g) => ({ ...g, start: at, decor: true }));
        const pieces: Glyphs[] = [];
        if (i === 0) pieces.push({ text: OBJECT_CHAR, start: at, x: l.x, w: l.width, dy: 0, size: st.size, family: withStack(st.font), style: '', obj: id, shown: '' });
        pushAll(pieces, shown);
        if (i === bl.length - 1 && i > 0) pieces.push({ text: '', start: at + 1, x: l.x + l.width, w: 0, dy: 0, size: st.size, family: withStack(st.font), style: '' });
        // (the space between the block's own paragraphs, a contents' TOC 1 space above, kept in the line's height)
        const prev = bl[i - 1];
        const above = prev ? Math.max(l.above ?? l.ascent, l.y - prev.y - (prev.below ?? prev.descent)) : l.above;
        lines.push({ ...l, para: 0, block: id, marker: undefined, start: i === 0 ? at : at + 1, end: at + 1, last: false, pieces, ...(above !== undefined ? { above } : {}) });
      });
      at += 1;
      first = false;
    }
    flush();
    if (lines.length) lines[lines.length - 1].last = true;
    const box = { x1: 0, y1: 0, x2: frame.wrap ?? 0, y2: 0 };
    return { lines, boxWidth: frame.wrap ?? 0, box, length: at, measure };
  }

  /** What a table cell's text is laid out with, from the last layout (for typing into a cell). */
  cellCtx: { N: NamedStyle; inline: (id: number) => InlineBox | null; objKey: (id: number) => string; t: DocText } | null = null;

  /** A table cell's text as it would be laid out in the document now (typing into the cell). */
  cellNow(tb: TableData, r: number, c: number, runs: TextRun[], paras: ParaStyle[] | undefined): TextLayout | null {
    const cx = this.cellCtx;
    if (!cx) return null;
    this.tabsOf(cx.t);
    const xs = [0];
    for (const w of tb.cols) xs.push(xs[xs.length - 1] + w);
    const look = resolveTable(tb, cx.t.tableStyles).text[r]?.[c];
    return this.cellText(cx.N, runs, paras, xs[c + spanOf(tb, r, c)] - xs[c], docCellAlign(tb, r, c), cx.inline, cx.objKey, cellMargins(tb, r, c), look);
  }

  /**
   * How wide a table cell's text is without wrapping, structures and pictures at their own
   * size, with the cell's margins: what Fit Columns makes its column.
   */
  naturalWidth(t: DocText, runs: TextRun[], paras: ParaStyle[] | undefined): number {
    this.tabsOf(t);
    const cx = this.cellCtx;
    const N = cx?.N ?? t.styles.Normal ?? styleOf(t, {});
    const inline = (id: number): InlineBox | null => {
      const o = t.objects[id];
      const k = o && (o.kind === 'drawing' || o.kind === 'picture') ? pictureScale(o.scale) : 1;
      const own = o?.kind === 'drawing' ? drawingOwnSize(o, () => this.deps.drawingSize(o.contents, t.drawingStyle)) : o?.kind === 'picture' ? { w: o.w, h: o.h } : null;
      if (own && noRoomInCell(o)) return { w: 0, ascent: 0 };
      if (own) {
        const [l, tp, r, b] = lookExtent(lookOf(o));
        return { w: own.w * k + l + r, ascent: own.h * k + tp, descent: b };
      }
      return cx?.inline(id) ?? null;
    };
    const resolved = runs.map((r) => (r.font && r.size ? r : { ...r, font: r.font ?? N.font, size: r.size ?? N.size }));
    const ps = fitParas(paras, paraCount(rt.plainText(runs)));
    const lay = this.laidText({ runs: resolved, paras: ps, justify: 'left', boxes: true, markers: listMarkers(ps), markerStyles: ps.map((x) => numberStyle(t, x)), font: N.font, inline }, N.size, this.deps.measure);
    return maxOf([0, ...lay.lines.map((l) => l.x + l.width)]) + 2 * CELL_PAD.x;
  }

  /** naturalWidth with a cell's own margins. */
  naturalCellWidth(t: DocText, tb: TableData, r: number, c: number): number {
    const cell = tb.rows[r]?.[c];
    if (!cell) return 0;
    const m = cellMargins(tb, r, c);
    return this.naturalWidth(t, cell.runs, cell.paras) - 2 * CELL_PAD.x + m.left + m.right;
  }

  /** Forget every paragraph's layout (fonts were loaded, measurements changed). */
  clear(): void {
    this.cache.clear();
  }

  /** Each paragraph's page number as last laid out, for the tables of contents. */
  private tocPages: string[] = [];
  /** The page numbers of the headings on pages left out (tocWithLeftOut), as last laid out, by leftKey. */
  private leftPages = new Map<string, string>();
  /** Each endnote's page number as last laid out (after the text, not where its number is), for the index and the table of authorities. */
  private notePages = new Map<number, string>();
  /** The pages of table rows and text boxes as last laid out, for a bookmark in one. */
  private innerPages: InnerPages = new Map();

  /** What this view leaves out of the text (deleted text in No Markup), or undefined when nothing was changed. */
  private goneOf(t: DocText): ((r: TextRun) => boolean) | undefined {
    return hasChangesAnywhere(t) ? (r) => goneInView(r, this.review) : undefined;
  }

  /** Each endnote's page number in a layout. */
  endPages(t: DocText, lay: DocLayout): Map<number, string> {
    const out = new Map<number, string>();
    for (const n of lay.notes.values()) { const o = t.objects[n.id]; if (o?.kind === 'note' && o.end) out.set(n.id, lay.pages[n.page]?.number ?? ''); }
    return out;
  }

  /** The page number of each table's rows and of each text box in a layout. */
  innerPagesOf(t: DocText, lay: DocLayout): InnerPages {
    const out = new Map<string, string>(), sheets = new Map<string, number>();
    const put = (key: string, page: number): void => { out.set(key, lay.pages[page]?.number ?? ''); sheets.set(key, page); };
    for (const [id, tb] of lay.tables) tb.rows.forEach((row, r) => put(innerPageKey(id, r), row.page));
    for (const o of lay.objects) if (t.objects[o.id]?.kind === 'textbox') put(innerPageKey(o.id), o.page);
    // (an endnote is at the end, not where its mark is)
    for (const n of lay.notes.values()) { const o = t.objects[n.id]; if (o?.kind === 'note' && o.end) put(endnotePageKey(n.id), n.page); }
    return Object.assign(out, { sheets: { inner: sheets, paras: lay.paraTops.map((pt) => pt.page), text: pageTextOf(t, lay) } });
  }

  /**
   * The document laid out on its pages. With a table of contents, its page numbers are those
   * of the layout before; when a heading turns out to be on another page, it is laid out again
   * (only the contents change, so it settles at once, and the rest comes from the cache).
   * In the views without pages the numbers are the printed pages' (`only.printed`).
   */
  layout(t: DocText, only?: ShownParas): DocLayout {
    if (only?.printed) {
      this.tocPages = only.printed.numbers;
      this.notePages = only.printed.ends;
      this.innerPages = only.printed.inner;
      this.pageCount = only.printed.count;
      return this.layoutOnce(t, only);
    }
    const hasToc = !this.whole && Object.values(t.objects).some((o) => o.kind === 'toc' || o.kind === 'tof' || o.kind === 'index' || o.kind === 'toa');
    // an index or table of authorities lists the pages of the paragraphs marked for it
    const marked = Object.values(t.objects).some((o) => o.kind === 'index' || o.kind === 'toa') ? markedPlaces(t, this.goneOf(t)) : [];
    // fields that show page numbers (a bookmark's page, the page, the number of pages) settle the same way
    const paged = !this.whole && Object.values(t.objects).some((o) => o.kind === 'field' && needsPages(o));
    let lay = this.layoutRound(t, only);
    for (let pass = 0; (hasToc || paged) && pass < 3; pass++) {
      const now = lay.paraTops.map((pt) => lay.pages[pt.page]?.number ?? '');
      const ends = this.endPages(t, lay), inner = this.innerPagesOf(t, lay);
      const heads = Object.values(t.objects).flatMap((o) => (o.kind === 'toc' ? tocWithLeftOut(t, o.levels, lay.fields) : o.kind === 'tof' ? tofEntries(t, o.name, lay.fields) : []));
      const left = new Map(heads.filter((e) => e.left).map((e) => [leftKey(e), leftPage(t, lay, e)]));
      const listed = pageOfPlace(this.tocPages, this.innerPages), found = pageOfPlace(now, inner);
      const settled = heads.every((e) => (e.left ? this.leftPages.get(leftKey(e)) === left.get(leftKey(e)) : listed(e.para, e.at) === found(e.para, e.at))) && marked.every((m) => listed(m.para, m.at) === found(m.para, m.at) && listed.sheet?.(m.para, m.at) === found.sheet?.(m.para, m.at)) && (!marked.length || [...ends].every(([id, x]) => this.notePages.get(id) === x)) && (!paged || (now.every((x, i) => this.tocPages[i] === x) && [...inner].every(([k, x]) => this.innerPages.get(k) === x) && this.pageCount === lay.pages.length + pagesLeftOut(t)));
      if (settled) break;
      this.tocPages = now;
      this.leftPages = left;
      this.notePages = ends;
      this.innerPages = inner;
      this.pageCount = lay.pages.length + pagesLeftOut(t);
      lay = this.layoutRound(t, only);
    }
    return lay;
  }

  /** What the fields, references and note numbers show, in place of working it out from the text (a part of a document laid out by itself: File > Print > Print Selection). */
  fieldsFrom: Map<number, string> | null = null;
  /** The document this text is a part of and its pages: a table of contents, a table of figures, an index or a table of authorities in the part lists what it does there. */
  private whole: { t: DocText; lay: DocLayout } | null = null;
  /** Lays out a part of a document by itself (as fieldsFrom). */
  partOf(t: DocText, lay: DocLayout): void {
    this.whole = { t, lay };
    this.tocPages = lay.paraTops.map((pt) => lay.pages[pt.page]?.number ?? '');
    this.innerPages = this.innerPagesOf(t, lay);
    this.notePages = this.endPages(t, lay);
  }
  /** The bibliography's entries, in place of the references cited in the text laid out (as fieldsFrom). */
  entriesFrom: ((id?: number) => BibEntry[]) | null = null;

  /** How many pages the last layout had (for the Number of Pages field). */
  private pageCount = 1;

  /** The figures the last layoutOnce found reaching over lines set before them, but for those it was told of. */
  private ahead: AheadFloat[] = [];
  /** The first paragraphs of the headings with a figure floating from them, or from the text after them, that the last layoutOnce left on another page than that text. */
  private parted: number[] = [];

  /**
   * The document laid out, and laid out once more when a figure lies over lines set before the
   * paragraph it floats from (that paragraph is further down the page, as beside one carried over
   * from the page before): those lines then go round it, as Word's do. The figure stays where the
   * first layout put it, though the room made for it can move its own paragraph down, so this
   * always settles (DocLayout.aheadTops has the top it is measured from). A figure the longer text
   * now reaches is looked at in turn. A document without such a figure is laid out once.
   */
  private layoutRound(t: DocText, only?: ShownParas): DocLayout {
    let lay = this.layoutOnce(t, only);
    // (how far lines go round a figure is known only once they are set: headings it takes off the page of the text after
    // them are set again from the top of a page, unless they can't be with it there either)
    // (one after the other, as moving one moves all below it. Not with a figure over lines set before it: those are set again below)
    const starts = new Set<number>(), tried = new Set<number>();
    let left = this.parted, last = true;
    for (let pass = 0; pass < AHEAD_PASSES && !this.ahead.length; pass++) {
      const p = left.find((q) => !tried.has(q));
      if (p === undefined) break;
      tried.add(p);
      starts.add(p);
      const moved = this.layoutOnce(t, only, [], starts);
      last = this.parted.length < left.length && !this.ahead.length;
      if (last) { lay = moved; left = this.parted; } else { starts.delete(p); this.ahead = []; }
    }
    // (the last one tried was no better: as before it)
    if (!last) lay = this.layoutOnce(t, only, [], starts);
    const known: AheadFloat[] = [];
    // (the tops the figures placed by an earlier layout were measured from; any other figure, also one in the same paragraph, is measured from the last one's)
    const placed: DocLayout['aheadTops'] = new Map();
    for (let pass = 0; pass < AHEAD_PASSES && this.ahead.length; pass++) {
      pushAll(known, this.ahead);
      for (const a of this.ahead) placed.set(a.id, { para: a.para, ...lay.paraTops[a.para] });
      lay = Object.assign(this.layoutOnce(t, only, known, starts), { aheadTops: placed });
    }
    return lay;
  }

  private layoutOnce(t: DocText, only?: ShownParas, known: readonly AheadFloat[] = [], starts: ReadonlySet<number> = new Set()): DocLayout {
    this.tabsOf(t);
    [this.used, this.usedBefore] = [this.usedBefore, this.used];
    this.used.clear();
    const tracked = hasChangesAnywhere(t);
    this.colours = tracked ? documentColours(t) : undefined;
    const text = rt.plainText(t.runs);
    const n = paraCount(text);
    const paras = laidParas(fitParas(t.paras, n), ownParagraph(t));
    const markers = listMarkers(paras);
    const fields = this.fieldsFrom ?? fieldTexts(t, pageOfPlace(this.tocPages, this.innerPages), this.pageCount, this.goneOf(t));
    const hyph = hyphenation(t.hyphen);
    const paraRuns = splitParagraphs(t.runs);
    const marks = paragraphMarks(t.runs);
    const colours = hasChanges(t.runs) ? this.colours : undefined;
    // the sections, each with its own paper, margins and columns (in columns, text is set in a column's width)
    const secs = sectionsOf({ ...t, paras });
    const secOf = sectionOfParas(secs);
    const geoms = secs.map((x) => geometry(x.page));
    // (a paragraph in a frame is set in the frame's width)
    const widthOf = (p: number) => { const W = geoms[secOf[p] ?? 0].textW, fr = paras[p]?.frame; return fr && fr.w > 0 ? Math.min(fr.w, W) : W; };
    // pages of different sizes sit one under another, each in the middle of the widest
    const maxW = maxOf(secs.map((x) => x.page.w));
    const maxH = maxOf(secs.map((x) => x.page.h));
    let G = geoms[0];
    let page = G.page, fullW = G.fullW, cs = G.cs, textW = G.textW, colX = G.colX, textH = G.textH;
    let ox = (maxW - page.w) / 2;
    let sec = 0;
    const useSection = (i: number) => {
      sec = i;
      G = geoms[i];
      ({ page, fullW, cs, textW, colX, textH } = G);
      ox = (maxW - page.w) / 2;
    };

    // sizes of figures and pictures (fitting the width of the section each is in)
    const objWidth = new Map<number, number>();
    paraRuns.forEach((runs, p) => { for (const r of runs) if (r.obj !== undefined) objWidth.set(r.obj, widthOf(p)); });
    // (one in a header or footer: between the margins of the sections that show it, the narrowest of them)
    // (sections linked to one another share its text, so its width comes first and the text is read once)
    const hfWidth = new Map<HfBody, number>();
    secs.forEach((x, i) => { for (const b of Object.values(x.hf.bodies ?? {})) if (b) hfWidth.set(b, Math.min(hfWidth.get(b) ?? Infinity, Math.max(36, geoms[i].fullW))); });
    for (const [b, w] of hfWidth) for (const r of b.runs) if (r.obj !== undefined) objWidth.set(r.obj, Math.min(objWidth.get(r.obj) ?? Infinity, w));
    const sizes = new Map<number, { w: number; h: number }>(), rooms = new Map<number, number>();
    for (const [k, o] of Object.entries(t.objects)) {
      // (one in its line, with its frame's or shadow's; a floating one can stand in the margin)
      const [el, , er] = (o.kind === 'drawing' || o.kind === 'picture') && !floatOf(o) ? lookExtent(lookOf(o)) : [0, 0, 0, 0];
      const room = Math.max(6, (objWidth.get(Number(k)) ?? textW) - el - er);
      if (o.kind === 'drawing' || o.kind === 'picture') rooms.set(Number(k), room);
      if (o.kind === 'drawing') sizes.set(Number(k), shownSize(drawingOwnSize(o, () => this.deps.drawingSize(o.contents, t.drawingStyle)), o.scale ?? 1, room));
      else if (o.kind === 'picture') sizes.set(Number(k), shownSize({ w: o.w, h: o.h }, o.scale ?? 1, room));
    }
    // equations: laid out in the font and size of the text round them
    const maths = new Map<number, PlacedMath>();
    const mathAt = (r: TextRun, st: NamedStyle) => {
      const o = r.obj !== undefined ? t.objects[r.obj] : undefined;
      if (o?.kind !== 'math') return;
      const size = r.size ?? st.size, family = withStack(r.font ?? st.font);
      const m = layoutMath(o.tex, size, family, this.deps.measure, 0);
      maths.set(r.obj!, { ...m, family, color: r.color ?? '#000' });
      sizes.set(r.obj!, { w: m.w, h: m.ascent + m.descent });
    };
    if (Object.values(t.objects).some((o) => o.kind === 'math')) {
      const N0 = t.styles.Normal ?? styleOf(t, {});
      paraRuns.forEach((runs, p) => { const st = styleOf(t, paras[p]); for (const r of runs) mathAt(r, st); });
      for (const o of Object.values(t.objects)) {
        if (o.kind === 'table') for (const row of o.table.rows) for (const cell of row) for (const r of cell.runs) mathAt(r, N0);
        if (o.kind === 'textbox') for (const r of o.runs) mathAt(r, N0);
        // footnotes and endnotes: in the notes' style
        if (o.kind === 'note') { const nst = noteStyle(t); for (const r of o.runs) mathAt(r, nst); }
      }
      // headers and footers (the document's own and each section's), in their paragraphs' style
      for (const hf of allHf(t)) {
        for (const b of Object.values(hf?.bodies ?? {})) {
          if (!b) continue;
          const bps = fitParas(b.paras, paraCount(rt.plainText(b.runs)));
          splitParagraphs(b.runs).forEach((runs, p) => { const st = styleOf(t, bps[p]); for (const r of runs) mathAt(r, st); });
        }
      }
    }
    // structures and pictures in a box, a cell or a note fit the room there, with their frame's or shadow's
    const fitIn = (runs: TextRun[], room: number) => {
      for (const x of runs) {
        const n = x.obj !== undefined ? t.objects[x.obj] : undefined;
        if (n?.kind !== 'drawing' && n?.kind !== 'picture') continue;
        const [l, , r] = lookExtent(lookOf(n));
        const own = n.kind === 'drawing' ? drawingOwnSize(n, () => this.deps.drawingSize(n.contents, t.drawingStyle)) : { w: n.w, h: n.h };
        const most = Math.max(6, room - l - r);
        rooms.set(x.obj!, most);
        sizes.set(x.obj!, shownSize(own, n.scale ?? 1, most));
      }
    };
    // (in a text box, between its inner margins)
    for (const o of Object.values(t.objects)) {
      if (o.kind === 'textbox') fitIn(o.runs, o.w - 2 * BOX_PAD.x);
    }
    // text boxes: their text laid out in the box, which grows to fit it
    const boxes = new Map<number, TextLayout>();
    for (const [k, o] of Object.entries(t.objects)) {
      if (o.kind !== 'textbox') continue;
      const lay = this.boxText(t, o.runs, o.paras, o.w, fields, maths, sizes);
      boxes.set(Number(k), lay);
      // (ink, or a shape with nothing written in it, has no line of text to be as tall as)
      const own = o.h !== undefined && (isInk(o) || (o.geo && rt.plainText(o.runs) === ''));
      sizes.set(Number(k), { w: o.w, h: own ? o.h! : Math.max(o.h ?? 0, lay.box.y2 - lay.box.y1 + 2 * BOX_PAD.y) });
    }
    // tables: structures and pictures in a cell fit its width
    for (const o of Object.values(t.objects)) {
      if (o.kind !== 'table') continue;
      const tb = o.table;
      const xs = [0];
      for (const w of tb.cols) xs.push(xs[xs.length - 1] + w);
      tb.rows.forEach((row, r) => row.forEach((cell, c) => {
        if (isCovered(tb, r, c)) return;
        const m = cellMargins(tb, r, c);
        fitIn(cell.runs, xs[c + spanOf(tb, r, c)] - xs[c] - m.left - m.right);
      }));
    }
    // each bibliography's entries (one kept as its reference manager wrote it has its own)
    const entriesOf = new Map<number, BibEntry[]>();
    let bibs = this.entriesFrom;
    for (const [k, o] of Object.entries(t.objects)) if (o.kind === 'bib') entriesOf.set(Number(k), (bibs ??= bibliographies(t, this.goneOf(t)))(Number(k)));
    // the contents' headings, for each depth asked for, and their page numbers from the last layout
    const listed = this.whole?.t ?? t;
    const tocs = new Map<number, TocEntry[]>();
    for (const o of Object.values(t.objects)) if (o.kind === 'toc' && !tocs.has(o.levels)) tocs.set(o.levels, tocWithLeftOut(listed, o.levels, fields));
    // the tables of figures' captions, for each label asked for
    const tofs = new Map<string, TocEntry[]>();
    for (const o of Object.values(t.objects)) if (o.kind === 'tof' && !tofs.has(o.name)) tofs.set(o.name, tofEntries(listed, o.name, fields));
    const placed = pageOfPlace(this.tocPages, this.innerPages);
    const pageOf = (p: number, e?: TocEntry) => (e?.left ? (this.whole ? leftPage(this.whole.t, this.whole.lay, e) : this.leftPages.get(leftKey(e)) ?? '') : placed(p, e?.at));
    const listKey = (m: Map<unknown, TocEntry[]>) => [...m].map(([k, es]) => [k, es.map((e) => [e.level, e.num, e.runs ?? e.text, pageOf(e.para, e), e.para])]);
    // the indexes' and tables of authorities' lines, each kind asked for worked out once
    // (an entry in an endnote is on the endnote's page, as Word lists it; one in deleted text this view hides is not listed)
    const lists = new Map<string, ListItem[]>();
    const markPage = Object.assign((p: number, end?: number, at?: InnerPlace) => (end !== undefined ? this.notePages.get(end) : undefined) ?? placed(p, at), { sheet: placed.sheet });
    const gone = this.goneOf(listed);
    const listOf = (o: Extract<DocObject, { kind: 'index' | 'toa' }>): ListItem[] => {
      const k = o.kind === 'index' ? `i${o.letters ? 1 : 0}` : `a${o.cat}${o.passim ? 'p' : ''}`;
      let got = lists.get(k);
      if (!got) { got = o.kind === 'index' ? indexItems(listed, markPage, o.letters, gone) : toaItems(listed, o.cat, markPage, o.passim, gone); lists.set(k, got); }
      return got;
    };
    for (const o of Object.values(t.objects)) if (o.kind === 'index' || o.kind === 'toa') listOf(o);
    const tocKey = tocs.size || tofs.size || lists.size ? JSON.stringify([listKey(tocs), listKey(tofs), [...lists]]) : 0;
    // the settings a block is drawn with: its own, and for the contents the look of each level (its TOC 1 to 3 styles)
    const blockLook = (id: number) => {
      const o = t.objects[id];
      if (o?.kind === 'toc') return [id, o.levels, !!o.noLinks, Array.from({ length: Math.min(9, o.levels) }, (_, i) => tocLevelStyle(t, o, i + 1) ?? null)];
      return [id, o?.kind === 'index' ? [!!o.right, !!o.letters, o.sep, o.between] : o?.kind === 'toa' ? [o.cat, !!o.passim] : o?.kind === 'tof' ? o.name : 0];
    };
    const isBib = (r: { obj?: number }) => r.obj !== undefined && ['bib', 'toc', 'tof', 'index', 'toa'].includes(t.objects[r.obj]?.kind);
    const blockLines = (id: number, st: NamedStyle, ps: ParaStyle, wrap: number): LaidLine[] | null => {
      const o = t.objects[id];
      if (o?.kind === 'toc') return tocLines(tocs.get(o.levels) ?? [], pageOf, st, ps.line, wrap, this.deps.measure, undefined, true, (n) => tocLevelStyle(t, o, n), !o.noLinks, this.tab);
      if (o?.kind === 'tof') return tocLines(tofs.get(o.name) ?? [], pageOf, st, ps.line, wrap, this.deps.measure, emptyTof(o.name), false, undefined, true, this.tab);
      if (o?.kind === 'index') return listLines(listOf(o), st, ps.line, wrap, this.deps.measure, EMPTY_INDEX, !!o.right, this.tab, indexSep(o), pageSep(o));
      // (a category's heading with nothing marked under it is empty too: its words on what to do)
      if (o?.kind === 'toa') { const items = listOf(o); return listLines(items.some((i) => i.level) ? items : [], st, ps.line, wrap, this.deps.measure, emptyToa(o.cat), true, this.tab); }
      if (o?.kind !== 'bib') return null;
      const bf = bibFrame(entriesOf.get(id) ?? [], st, ps, this.deps.measure);
      return this.laidText({
        runs: bf.runs, paras: bf.paras, justify: 'left', wrap, boxes: true,
        inline: (x) => (x < 0 ? { w: bf.spacer(x), ascent: 0 } : null),
      }, st.size, this.deps.measure).lines;
    };
    const extentOf = (id: number) => lookExtent(lookOf(t.objects[id]));
    const floating = (id: number) => floatOf(t.objects[id]) !== undefined;
    const inline = (id: number): InlineBox | null => {
      const f = fields.get(id);
      if (f !== undefined) return { text: f };
      // a floating figure keeps its place in the text but takes no room in the line
      if (floating(id)) return { w: 0, ascent: 0 };
      // an equation sits on the baseline like a letter, with its lower part below it
      const m = maths.get(id);
      if (m) return { w: m.w, ascent: m.ascent, descent: m.descent };
      const s = sizes.get(id);
      if (!s) return null;
      // a frame or shadow takes room round the figure
      const [l, tp, r, b] = extentOf(id);
      return { w: s.w + l + r, ascent: s.h + tp, descent: b };
    };
    // (nothing floats in a table's cell, as in a text box or note: a figure said to, with text round it or above and
    // below it, takes its room in its line there; one in front of or behind the text takes none, as in the text)
    const inCell = (id: number): InlineBox | null => (floating(id) && !noRoomInCell(t.objects[id]) ? figureRoom(t, sizes, id) : null) ?? inline(id);
    // each table's cells laid out, and its rows' heights
    const tables = new Map<number, TableBox>();
    const N = t.styles.Normal ?? styleOf(t, {});
    const objKey = (x: number) => {
      const f = fields.get(x), s = sizes.get(x);
      // (an equation sits on the baseline by its own split above and below it)
      const m = maths.get(x);
      const fl = floatOf(t.objects[x]);
      return f !== undefined ? `=${f}` : s ? `${s.w.toFixed(3)}x${s.h.toFixed(3)}/${extentOf(x).join(',')}${m ? `/${m.descent.toFixed(3)}` : ''}${fl ? `~${fl.hidden ? 'hidden' : fl.wrap}` : ''}` : '?';
    };
    this.cellCtx = { N, inline: inCell, objKey, t };
    const tableOf = (id: number): TableBox | null => {
      const o = t.objects[id];
      if (o?.kind !== 'table') return null;
      let tb = tables.get(id);
      if (!tb) {
        tb = this.tableBox(id, o.table, N, inCell, objKey, 0, t.tableStyles);
        tables.set(id, tb);
      }
      return tb;
    };
    // tables inside table cells, the innermost first: each sits in its cell's text as a figure does
    const nested = nestedTables(t);
    for (const { id, depth } of nested) {
      const o = t.objects[id];
      if (o?.kind !== 'table') continue;
      const tb = this.tableBox(id, o.table, N, inCell, objKey, depth, t.tableStyles);
      tables.set(id, tb);
      sizes.set(id, { w: tb.xs[tb.xs.length - 1], h: sum(tb.hs) });
    }
    const isTable = (r: { obj?: number }) => r.obj !== undefined && t.objects[r.obj]?.kind === 'table' && !tables.get(r.obj)?.depth;

    // each paragraph's lines (from the cache when nothing about it changed)
    const laid: TextLayout[] = [];
    const again: ({ key: string; frame: TextFrame; size: number } | null)[] = [];
    for (let p = 0; p < n; p++) {
      const runs = paraRuns[p] ?? [];
      const ps = paras[p];
      const st = styleOf(t, ps);
      // runs without a font or size of their own take their paragraph style's
      // tracked changes: inserted text underlined, deleted text struck through, in each author's colour
      const shownRuns = colours ? showChanges(runs, this.review, colours) : runs;
      const resolved = shownRuns.map((r) => {
        // form fields are shaded, as Word shows them
        if (r.obj !== undefined && !r.highlight && t.objects[r.obj]?.kind === 'form') r = { ...r, highlight: FORM_SHADE };
        return r.font && r.size ? r : { ...r, font: r.font ?? st.font, size: r.size ?? st.size };
      });
      // an empty paragraph: as tall as its mark's font and size (Word's paragraph mark)
      const mk = marks[p];
      if (!resolved.length && mk && (mk.font || mk.size) && !mk.obj) resolved.push({ font: mk.font ?? st.font, size: mk.size ?? st.size, text: '' });
      const objs = runs.filter((r) => r.obj !== undefined).map((r) => {
        const f = fields.get(r.obj!);
        const s = sizes.get(r.obj!);
        if (floating(r.obj!)) return `${r.obj}~`;
        return f !== undefined ? `${r.obj}=${f}` : s ? `${r.obj}:${s.w.toFixed(3)}x${s.h.toFixed(3)}/${extentOf(r.obj!).join(',')}` : `${r.obj}?`;
      });
      const tabs = runs.filter((r) => isTable(r) && !goneInView(r, this.review)).map((r) => tableOf(r.obj!)!);
      const bib = runs.some(isBib) || tabs.length > 0;
      const W = widthOf(p);
      // (its section's settings are the page's: a long header there isn't written out for each)
      const key = JSON.stringify([resolved, ps.section ? { ...ps, section: undefined } : ps, markers[p], numberStyle(t, ps), W, objs, st.size, st.font, bib ? [t.citeStyle, t.citeOptions, [...new Set(tabs.length ? entriesOf.values() : runs.filter(isBib).map((r) => entriesOf.get(r.obj!) ?? []))].map((list) => list.map((e) => [e.label, e.pieces])), st.font, tocKey, runs.filter(isBib).map((r) => blockLook(r.obj!))] : 0, tabs.map((x) => [x.xs, x.hs]), hyph && !ps.noHyphen ? t.hyphen : 0]);
      const hy = hyph && !ps.noHyphen ? { hyphenate: hyph } : {};
      let lay = this.cache.get(key);
      if (!lay) {
        const frame: TextFrame = {
          runs: resolved, paras: [ps], justify: 'left', wrap: W, boxes: true, markers: [markers[p]], markerStyles: [numberStyle(t, ps)], font: st.font, inline, ...hy,
        };
        lay = bib ? this.withBlocks(frame, st, blockLines, tableOf) : this.laidText(frame, st.size, this.deps.measure);
        this.cache.set(key, lay);
      }
      this.used.add(key);
      laid.push(lay);
      again.push(bib ? null : { key, frame: { runs: resolved, paras: [ps], justify: 'left', wrap: W, boxes: true, markers: [markers[p]], markerStyles: [numberStyle(t, ps)], font: st.font, inline, ...hy }, size: st.size });
    }
    // the figures beside a paragraph, or beside its lines from `line` on, carried over to another page (`y` their top there, `dx` the column's left edge)
    const partAt = (line: number, y: number, all: WrapRect[], dx: number): WrapPart =>
      ({ line, y, near: all.filter((r) => r.y2 > y && (r.wrap === 'square' || r.wrap === 'topBottom')).map((r) => ({ ...r, x1: r.x1 - dx, x2: r.x2 - dx })) });
    // a paragraph laid out again round the floating figures beside it
    const wrapped = (p: number, parts: WrapPart[]): TextLayout => {
      const a = again[p];
      if (!a || !parts.some((q) => q.near.length)) return laid[p];
      const rel = parts.map(({ line, y, near }) => [line, ...near.map((r) => [r.x1, r.y1 - y, r.x2, r.y2 - y, r.wrap, r.side ?? ''].map((v) => (typeof v === 'number' ? +v.toFixed(2) : v)))]);
      const key = `${a.key}|${JSON.stringify(rel)}|${textH}`;
      let lay = this.cache.get(key);
      if (!lay) {
        // (a part's own top: where its first line is first asked about)
        const from = parts.map((q) => (q.line ? NaN : 0));
        const narrow = (top: number, h: number, line: number) => {
          let k = parts.length - 1;
          while (k > 0 && parts[k].line > line) k--;
          if (Number.isNaN(from[k])) from[k] = top;
          const y = parts[k].y + top - from[k];
          return y > textH ? null : narrowLine(parts[k].near, y, y + h, textW);
        };
        lay = this.laidText({ ...a.frame, narrow }, a.size, this.deps.measure);
        this.cache.set(key, lay);
      }
      this.used.add(key);
      return lay;
    };
    // forget paragraphs no longer in the document
    if (this.cache.size > this.used.size * 2 + 200) for (const k of [...this.cache.keys()]) if (!this.used.has(k) && !this.usedBefore.has(k)) this.cache.delete(k);

    // stack the lines onto pages
    const pages: PageBox[] = [];
    const lines: LaidLine[] = [];
    const objects: PlacedObject[] = [];
    const paraTops: { y: number; page: number }[] = [];
    let pageIdx = 0;
    let cursor = 0;
    let hasContent = false;
    let col = 0;
    // where the columns start on the page (lower after a Continuous section break), and the lowest any column reached
    let regionTop = 0;
    let low = 0;
    // the first line of the section (for evening up its columns at a Continuous break)
    let secLine = 0;
    // the floating figures on the page so far
    let rects: WrapRect[] = [];
    const pageTop = (i: number) => pages[i].top;
    // those that reach above their paragraph: found on the way, and known from the layout before (AheadFloat)
    const found: AheadFloat[] = [];
    const aheadOn = (i: number): WrapRect[] => known.filter((a) => a.page === i).map((a) => ({ ...a.rect, ahead: true }));
    rects = aheadOn(0);

    // footnotes: those whose numbers are on the page so far (with the line each is on) take room
    // at its foot, below a short line; a line goes to the next page when it and its notes don't fit.
    // In columns, each column has its own notes at its foot, as wide as the column.
    const notes = new Map<number, PlacedNote>();
    const noteRules: DocLayout['noteRules'] = [];
    const nst = noteStyle(t);
    const sep = 1.2 * nst.size;
    // (each note laid out once for a width: its height is asked for with every line on its page)
    const noteLays = new Map<string, TextLayout | null>();
    const noteLay = (id: number, w: number): TextLayout | null => {
      const k = `${id}|${w}`;
      let l = noteLays.get(k);
      const o = t.objects[id];
      const label = o?.kind === 'note' ? fields.get(id) ?? '' : '';
      // (beside its number, in the width of the section it is in; each time, as the sizes are those of the width asked for last)
      if (o?.kind === 'note' && l !== null && o.runs.some((r) => r.obj !== undefined)) fitIn(o.runs, w - this.noteLabelRoom(label, nst));
      if (l === undefined) {
        l = null;
        if (o?.kind === 'note') {
          l = this.noteText(t, o.runs, o.paras, label, w, fields, maths, sizes);
        }
        noteLays.set(k, l);
      }
      return l;
    };
    const noteH = (id: number, w: number) => { const l = noteLay(id, w); return l ? l.box.y2 - l.box.y1 : 0; };
    /** The room notes take at the foot of a column `w` wide, with the short line above them. */
    const noteArea = (ids: number[], w = textW) => (ids.length ? sep + ids.reduce((a, id) => a + noteH(id, w), 0) : 0);
    type Foot = { id: number; line: number };
    // the notes of the column being filled, and of the section's columns before it on the page
    let feet: Foot[] = [];
    let colFeet: Foot[][] = [];
    // the notes of the sections above a Continuous break on the page: they keep room under every column after it
    let bands: { cols: Foot[][]; x: number[]; w: number; h: number }[] = [];
    const bandsH = () => bands.reduce((a, b) => a + b.h, 0);
    const footArea = (more: number[] = []) => bandsH() + noteArea([...feet.map((f) => f.id), ...more]);
    const room = () => textH - footArea();
    const lineFeet = (l: LaidLine): number[] => {
      if (only?.notesAtEnd) return [];
      const out: number[] = [];
      const add = (x: LaidLine) => {
        for (const g of x.pieces) {
          const o = g.obj !== undefined && !g.hidden ? t.objects[g.obj] : undefined;
          if (o?.kind === 'note' && !o.end && !out.includes(g.obj!)) out.push(g.obj!);
          // (a table in a cell: those of all its cells)
          const tb = o?.kind === 'table' ? tables.get(g.obj!) : undefined;
          if (tb?.depth) for (const row of tb.cells) for (const cl of row) cl?.lines.forEach(add);
        }
      };
      add(l);
      // a table's row: those numbered in its cells
      const tb = l.row !== undefined ? tables.get(l.block!) : undefined;
      for (const cl of tb?.cells[l.row!] ?? []) cl?.lines.forEach(add);
      return out;
    };
    const putNote = (id: number, x: number, y: number, w: number, line: number) => {
      const l = noteLay(id, w);
      if (!l) return 0;
      const h = l.box.y2 - l.box.y1;
      notes.set(id, { id, page: pageIdx, x, y, w, h, lay: movedLayout(l, x, y - l.box.y1) });
      objects.push({ id, page: pageIdx, x, y, w, h, line });
      return h;
    };
    /** The section's notes on the page are complete: they keep their room from now on. */
    const closeFeet = () => {
      const cols = [...colFeet];
      cols[col] = feet;
      const h = Math.max(0, ...cols.map((c) => noteArea(c.map((f) => f.id))));
      if (h) bands.push({ cols, x: colX.map((x) => ox + page.left + x), w: textW, h });
      feet = [];
      colFeet = [];
    };
    // the page's footnotes, at its foot
    const placeFeet = () => {
      closeFeet();
      if (!bands.length) return;
      const foot = pageTop(pageIdx) + page.top + textH;
      let y = foot - bandsH();
      // each section's notes below those of the section above it; where a column of the last one goes
      // too far down for that, the other way round, which always has room (each section's text was
      // kept clear of the notes of the sections above it)
      if (bands.length > 1) {
        let lowest = 0;
        for (let i = pages[pageIdx].first; i < lines.length; i++) lowest = Math.max(lowest, lines[i].y + (lines[i].below ?? lines[i].descent));
        if (lowest > y + 0.01) bands.reverse();
      }
      for (const b of bands) {
        b.cols.forEach((c, k) => {
          if (!c.length) return;
          let at = y + b.h - noteArea(c.map((f) => f.id), b.w);
          noteRules.push({ page: pageIdx, x: b.x[k], y: at + sep / 2, w: Math.min(NOTE_RULE, b.w) });
          at += sep;
          for (const f of c) at += putNote(f.id, b.x[k], at, b.w, f.line);
        });
        y += b.h;
      }
      bands = [];
    };

    // page numbers: carried on from page to page, started again where a section says
    let num = (secs[0].restart ?? 1) + (paras[0]?.leftOut && !paras[0].leftOut.after ? paras[0].leftOut.pages : 0);
    let restartAt: number | undefined;
    // (pages left out before the next page: its number goes on past them)
    let leftOut = 0;
    const makePage = (index: number, top: number, starts: boolean): PageBox => {
      const hf = secs[sec].hf;
      const number = `${hf.prefix ?? ''}${pageNumText(num, secs[sec].format)}`;
      const label = hf.numbers === 'none' || (starts && !hf.onFirst) ? '' : number;
      return { index, top, first: lines.length, end: lines.length, label, number, x: ox, w: page.w, h: page.h, setup: page, hf, section: sec, border: secs[sec].border, starts, n: num, num: pageNumText(num, secs[sec].format) };
    };
    pages.push(makePage(0, 0, true));
    /** The next page, in section `to` when given (its first page). */
    const newPage = (to?: number) => {
      placeFeet();
      pages[pageIdx].end = lines.length;
      const prev = pages[pageIdx];
      if (to !== undefined) {
        useSection(to);
        if (secs[to].restart !== undefined) restartAt = secs[to].restart;
      }
      num = restartAt ?? num + 1 + leftOut;
      restartAt = undefined;
      leftOut = 0;
      pageIdx++;
      pages.push(makePage(pageIdx, prev.top + prev.h + PAGE_GAP, to !== undefined));
      cursor = 0;
      hasContent = false;
      rects = known.length ? aheadOn(pageIdx) : [];
      col = 0;
      regionTop = 0;
      low = 0;
    };
    // the next column, or the next page after the last column
    const nextColumn = () => {
      if (col + 1 >= cs.n) { newPage(); return; }
      low = Math.max(low, cursor);
      colFeet[col] = feet;
      feet = [];
      col++;
      cursor = regionTop;
      hasContent = false;
    };
    /** Another column or page may have more room than this one, even empty: not at the top of a page with nothing else on it. */
    const canMove = () => hasContent || regionTop > 0 || bands.length > 0;
    const heightOf0 = (l: LaidLine) => (l.above ?? l.ascent) + (l.below ?? l.descent);
    /**
     * At a Continuous section break, the section's lines on this page shared out evenly between
     * its columns (as Word does), and the page's lowest point after them, for the next section to start at.
     * A column break still starts a new column, and each line's footnotes go to the column it goes to.
     * Where that doesn't fit, the lines stay as they are.
     */
    const evenColumns = () => {
      const from = Math.max(secLine, pages[pageIdx].first);
      const top0 = pageTop(pageIdx) + page.top + regionTop;
      if (cs.n > 1 && lines.length - from > 1) {
        const run = lines.slice(from);
        const hs = run.map(heightOf0);
        // space between paragraphs (none at the top of a column)
        const gaps = run.map((l, i) => (i > 0 && l.para !== run[i - 1].para ? (paras[run[i - 1].para]?.spaceAfter ?? 0) + (paras[l.para]?.spaceBefore ?? 0) : 0));
        const broken = run.map((l, i) => i > 0 && l.para !== run[i - 1].para && !!paras[l.para]?.colBreak);
        // the lines' notes, and those the first column had from the section above
        const all = [...colFeet.flat(), ...feet];
        const carried = all.filter((f) => f.line < from);
        const feetOf = run.map((_l, i) => (all.length ? all.filter((f) => f.line === from + i) : []));
        const most = textH - bandsH() - regionTop;
        // (a column break before the section's first line put it in a later column: it stays there)
        const c0 = paras[run[0].para]?.colBreak ? Math.max(0, colX.findIndex((x) => Math.abs(ox + page.left + x - (run[0].band?.[0] ?? 0)) < 0.01)) : 0;
        // lines that stay together, as on a page: a paragraph's first two and last two lines, a
        // paragraph with Keep Lines Together, and one with Keep with Next and the one after it (each
        // group's height at its first line; one too tall for a column is split at any line)
        const opens = run.map((l, i) => (i > 0 ? run[i - 1].para : lines[from - 1]?.para) !== l.para);
        const joined = run.map((l, i) => {
          if (i === 0 || broken[i]) return false;
          const q = paras[l.para] ?? {};
          if (opens[i]) return !!paras[run[i - 1].para]?.keepNext;
          // (a table's rows are not lines of text)
          return !!q.keepLines || (l.row === undefined && run[i - 1].row === undefined && !q.noWidow && (opens[i - 1] || i + 1 === run.length || opens[i + 1]));
        });
        const groups = (): { h: number; ids: number[] }[] => {
          const out: { h: number; ids: number[] }[] = [];
          for (let i = 0; i < run.length;) {
            let e = i + 1;
            while (e < run.length && joined[e]) e++;
            const h = sum(hs.slice(i, e)) + sum(gaps.slice(i + 1, e)), ids = feetOf.slice(i, e).flat().map((f) => f.id);
            const whole = h + noteArea(ids) <= most;
            for (let k = i; k < e; k++) {
              if (!whole) joined[k] = false;
              out.push(whole ? { h, ids } : { h: hs[k], ids: feetOf[k].map((f) => f.id) });
            }
            i = e;
          }
          return out;
        };
        let held = groups();
        const fill = (T: number, place?: (i: number, c: number, y: number) => void): number => {
          let c = c0, y = 0;
          let ids = c0 ? [] : carried.map((f) => f.id);
          for (let i = 0; i < run.length; i++) {
            const own = feetOf[i].map((f) => f.id);
            const need = y > 0 ? y + gaps[i] + held[i].h : held[i].h;
            if (broken[i] || (!joined[i] && ((y > 0 && need > T + 0.01) || ((y > 0 || (c === 0 && ids.length)) && need + noteArea([...ids, ...held[i].ids]) > most + 0.01)))) { c++; y = 0; ids = []; }
            pushAll(ids, own);
            const at = y > 0 ? y + gaps[i] : 0;
            place?.(i, c, at);
            y = at + hs[i];
          }
          return c + 1;
        };
        const all1 = sum(hs) + sum(gaps);
        // (where they don't fit in the columns kept together, line by line)
        if (fill(all1) > cs.n && joined.some(Boolean)) { joined.fill(false); held = groups(); }
        let lo = maxOf(held.map((g) => g.h)), hi = all1;
        for (let k = 0; k < 30 && hi - lo > 0.25; k++) { const mid = (lo + hi) / 2; if (fill(mid) <= cs.n) hi = mid; else lo = mid; }
        if (fill(hi) > cs.n) { low = cursor = Math.max(low, cursor); return; }
        let bottom = 0;
        const shared: Foot[][] = colX.map((_x, c) => (c === 0 ? carried : []));
        fill(hi, (i, c, y) => {
          pushAll(shared[c], feetOf[i]);
          const l = run[i];
          const above = l.above ?? l.ascent;
          const x0 = ox + page.left + colX[c];
          const dx = x0 - (l.band?.[0] ?? ox + page.left);
          const dy = top0 + y + above - l.y;
          const moved = shiftLine(l, dx, dy, 0, l.para);
          moved.band = [x0, x0 + textW];
          lines[from + i] = moved;
          for (const o of objects) if (o.line === from + i && !o.wrap) { o.x += dx; o.y += dy; }
          if (i === 0 || l.para !== run[i - 1].para) { const pt = paraTops[l.para]; if (pt && pt.page === pageIdx) pt.y = top0 + y; }
          bottom = Math.max(bottom, y + hs[i]);
        });
        colFeet = shared;
        feet = shared[col];
        cursor = regionTop + bottom;
      } else cursor = Math.max(low, cursor);
      low = cursor;
    };
    const heightOf = heightOf0;

    // room for paragraph borders above and below the text
    const bRoom = paras.some((q) => q.border) ? borderRoom(paras) : null;
    let paraStart = 0;
    /** Each paragraph's first line and its last, and the paragraphs that start a page or column. */
    const setIn: number[] = [], endIn: number[] = [], atTop = new Set<number>();
    /** The frame being set (its top, and its left edge from the column's, and width), while its paragraphs are. */
    let frameAt: { top: number; x: number; w: number } | null = null;
    /** A paragraph is in the frame of the one above it (Word: the same frame properties, and no clearing break between them). */
    const inFrameAbove = (q: number): boolean => q > 0 && !paras[q].clear && sameFrame(paras[q - 1].frame, paras[q].frame);
    /** How far below a paragraph's top the figures floating from it (placed from the paragraph, text kept off them) reach; 0 for none, or when they can't fit on any page. */
    const floatsBelow = (p: number): number => {
      let most = 0;
      for (const r of paraRuns[p] ?? []) {
        const fl = r.obj !== undefined ? floatOf(t.objects[r.obj]) : undefined;
        const s = r.obj !== undefined ? sizes.get(r.obj) : undefined;
        if (!fl || !s || fl.hidden || goneInView(r, this.review) || fl.yFrom || (fl.wrap !== 'topBottom' && fl.wrap !== 'square')) continue;
        const [, et, , eb] = extentOf(r.obj!);
        most = Math.max(most, fl.y + s.h + et + eb);
      }
      return most <= textH ? most : 0;
    };
    /**
     * How many of a paragraph's first lines must go on one page: two, so its first isn't left alone,
     * or all three of three, so its last isn't either; one with Widow/Orphan control off, or of a table
     * (its rows are not lines of text).
     */
    const startLines = (q: ParaStyle, ls: LaidLine[]): number =>
      q.noWidow || ls[0]?.row !== undefined ? 1 : ls.length === 3 && ls.every((l) => l.block === undefined) && sum(ls.map(heightOf)) <= textH ? 3 : 2;
    /**
     * Whether a paragraph with Keep Lines Together can be on one page with the headings kept with it: where it
     * can't, it is split, so the last of them isn't left alone.
     */
    const wholeWithHeads = (p: number): boolean => {
      const ids: number[] = [];
      let need = 0;
      for (let q = p; q >= 0; q--) {
        if (q < p && (!paras[q].keepNext || startsAnew(q + 1))) return true;
        // (one taller than a page goes by the rule for such a paragraph; what is left of it is kept with nothing)
        const own = sum(laid[q].lines.map(heightOf)), feet = laid[q].lines.flatMap(lineFeet);
        for (const id of feet) ids.push(id);
        need += own + (q < p ? (paras[q].spaceAfter ?? 0) + (paras[q + 1].spaceBefore ?? 0) : 0);
        // (one its own footnotes take past a page goes whole without them, but under a heading kept with it, which would be left alone)
        if (need + noteArea(ids) > textH) return q === p && own <= textH && !(p > 0 && paras[p - 1].keepNext && !startsAnew(p));
      }
      return true;
    };
    /** A paragraph whose lines all stay on one page (Keep lines together, where it can be on one: wholeWithHeads). */
    const keptWhole = (q: number): boolean => !!paras[q].keepLines && wholeWithHeads(q);
    /** A paragraph that may go on to the next page after its first lines. */
    const canSplit = (q: number): boolean => laid[q].lines.length > startLines(paras[q], laid[q].lines) && !keptWhole(q);
    /** A paragraph that starts a page or column whatever is above it: nothing is kept with it. */
    const startsAnew = (q: number): boolean => {
      const s = secOf[q] ?? 0;
      return !!paras[q].pageBreak || !!paras[q].colBreak || (q > 0 && s !== (secOf[q - 1] ?? 0) && (secs[s].kind !== 'continuous' || !samePaper(secs[s].page, secs[secOf[q - 1] ?? 0].page)));
    };
    for (let p = 0; p < n; p++) {
      const ps = paras[p];
      const lay = laid[p];
      if (p && ps.leftOut && !ps.leftOut.after) leftOut += ps.leftOut.pages;
      // a new section: on a new page (in its page setup), or on this one below what is there
      const si = secOf[p] ?? 0;
      if (si !== sec) {
        const s = secs[si];
        if (s.kind === 'continuous' && samePaper(s.page, page)) {
          evenColumns();
          // (one column's notes go on in the next section's first column, where they fit there)
          const to = geoms[si];
          if (cs.n > 1 || cursor + bandsH() + noteArea(feet.map((f) => f.id), to.textW) > to.textH) closeFeet();
          // (everything on the page is measured from the top margin and the left one: from the new section's from here on)
          const { top, left } = page;
          useSection(si);
          const dy = top - page.top, dx = left - page.left;
          cursor += dy;
          low += dy;
          rects = rects.map((r) => ({ ...r, x1: r.x1 + dx, x2: r.x2 + dx, y1: r.y1 + dy, y2: r.y2 + dy }));
          if (s.restart !== undefined) restartAt = s.restart;
          regionTop = cursor;
          col = 0;
        } else {
          // an Even Page or Odd Page break leaves a blank page when the next would be the wrong one
          const next = s.restart ?? restartAt ?? num + 1 + leftOut;
          if ((s.kind === 'evenPage' && next % 2 === 1) || (s.kind === 'oddPage' && next % 2 === 0)) newPage();
          newPage(si);
        }
        secLine = lines.length;
      }
      // a paragraph left out of view (Outline's folded headings): it takes no room
      if (only?.hidden?.has(p)) {
        paraTops.push({ y: pageTop(pageIdx) + page.top + cursor, page: pageIdx });
        paraStart += (paraRuns[p] ?? []).reduce((a, r) => a + r.text.length, 0) + 1;
        continue;
      }
      let pl = only?.firstLine?.has(p) ? lay.lines.slice(0, 1) : lay.lines;
      let hs = pl.map(heightOf);
      if ((ps.pageBreak || (ps.leftOut && !ps.leftOut.after)) && (hasContent || col > 0)) newPage();
      else if (ps.colBreak && hasContent) nextColumn();
      // a paragraph that clears the figures floating beside it starts below them
      if (ps.clear && hasContent) for (const r of rects) if ((r.wrap === 'square' || r.wrap === 'topBottom') && r.y2 > cursor && r.x2 > colX[col] && r.x1 < colX[col] + textW) cursor = r.y2;
      // a frame (ps.frame, with the paragraphs after it in the same one) starts whole on a page,
      // below any figure it would run into, at the left, center or right of the column
      const fr = ps.frame;
      if (fr && !inFrameAbove(p)) {
        let end = p + 1;
        while (end < n && inFrameAbove(end)) end++;
        let need = 0;
        for (let q = p; q < end; q++) need += (q > p || hasContent ? paras[q].spaceBefore ?? 0 : 0) + sum(laid[q].lines.map(heightOf)) + (paras[q].spaceAfter ?? 0);
        while (canMove() && cursor + need > room() + 0.01 && need <= textH) nextColumn();
        for (let moved = true; moved;) {
          moved = false;
          for (const r of rects) if ((r.wrap === 'square' || r.wrap === 'topBottom') && r.y1 < cursor + need - 0.01 && r.y2 > cursor + 0.01) { cursor = r.y2; moved = true; }
        }
        const w = widthOf(p);
        frameAt = { top: -1, x: fr.align === 'right' ? textW - w : fr.align === 'center' ? (textW - w) / 2 : 0, w };
      }
      // space above a paragraph isn't kept at the top of a page, except on the first page
      const before = () => (hasContent || pageIdx === 0 ? ps.spaceBefore ?? 0 : 0) + (bRoom?.above[p] ?? 0);
      // (what of it is left out at the top of the next page, so it is no part of what must fit there)
      const goes = () => (hasContent || pageIdx === 0 ? ps.spaceBefore ?? 0 : 0);
      // a heading moves to the next page when the start of the paragraph after it won't fit beside it
      // (nor the figures that float below that paragraph's top)
      // (a table whose first row starts a vertically merged cell: the rows that cell spans, which go
      // to the next page together, unless taller than a page)
      // (the lines' heights worked out only for such a table)
      const keptCount = (ls: LaidLine[], h: (l: LaidLine, i: number) => number): number => {
        const tb = ls[0]?.block !== undefined ? tables.get(ls[0].block) : undefined;
        if (!tb?.merges) return 0;
        return keptGroups(tb.merges, ls.map(h), textH).get(0) ?? 0;
      };
      const keptRows = (ls: LaidLine[], h: (l: LaidLine, i: number) => number): number => sum(ls.slice(0, keptCount(ls, h)).map(h));
      if (ps.keepNext && canMove() && p + 1 < n && !startsAnew(p + 1)) {
        // the room it takes with the paragraphs kept with it, up to `last`, and the start of the one after them (with
        // the footnotes of them all); null when that is taller than a page
        const kept = (last: number): { need: number; ids: number[] } | null => {
          let need = before() + sum(hs) + (ps.spaceAfter ?? 0) + (bRoom?.below[p] ?? 0);
          const ids = pl.flatMap(lineFeet);
          // (how far down a figure floating from one of them reaches: the text after it goes beside it. In columns a figure is
          // often wider than its column, and the text below it is counted as under it)
          const beside = cs.n === 1;
          let reach = first && beside ? before() + floatsBelow(p) : 0;
          for (let q = p + 1; q < n; q++) {
            const next = laid[q].lines;
            const more = q < last && !!paras[q].keepNext && q + 1 < n && !startsAnew(q + 1);
            // (all of one with Keep Lines Together, which goes to the next page whole)
            const part = more || keptWhole(q) ? next : next.slice(0, startLines(paras[q], next));
            need += (paras[q].spaceBefore ?? 0) + (bRoom?.above[q] ?? 0);
            reach = Math.max(reach, need + floatsBelow(q));
            need += Math.max(sum(part.map(heightOf)), more ? 0 : keptRows(next, heightOf), beside ? 0 : floatsBelow(q)) + (more ? (paras[q].spaceAfter ?? 0) + (bRoom?.below[q] ?? 0) : 0);
            // (with the notes of all the rows a merged cell in its first one spans, unless they take them past a page)
            const rows = more ? 0 : keptCount(next, heightOf), spanned = rows > part.length ? next.slice(0, rows).flatMap(lineFeet) : [];
            pushAll(ids, spanned.length && need - goes() + noteArea([...ids, ...spanned]) <= textH ? spanned : part.flatMap(lineFeet));
            if (Math.max(need, reach) - goes() + noteArea(ids) > textH) return null;
            if (!more) return { need: Math.max(need, reach), ids };
          }
          return null;
        };
        // (several in a row, a heading and the subheading below it, all go with the text after them: worked out once,
        // at the first of them; of a row taller than a page, those down to the start of the first that can be split
        // stay together, or else it breaks as if each were kept only with the next)
        const first = !(p > 0 && paras[p - 1].keepNext) || startsAnew(p);
        const downTo = () => { let q = p + 1; while (q < n && paras[q].keepNext && !canSplit(q)) q++; return q; };
        // (one that can be split isn't taken from the one above it: its last lines go on with the paragraph after it)
        const k = (first ? kept(n) ?? kept(downTo()) : null) ?? (first || !canSplit(p) ? kept(p + 1) : null);
        while (k && canMove() && cursor + k.need > textH - footArea(k.ids) + 0.01) nextColumn();
      }
      // Keep lines together (Word's): a paragraph that won't fit in what is left of the page goes
      // to the next one whole, unless it is taller than a page
      if (canMove() && keptWhole(p)) {
        const need = before() + sum(hs), alone = need - goes(), ids = pl.flatMap(lineFeet);
        // (with its footnotes, unless they take it past a page: then as if it had none)
        const own = alone + noteArea(ids) <= textH ? ids : [];
        while (canMove() && cursor + need > textH - footArea(own) + 0.01 && alone <= textH) nextColumn();
      }
      // a paragraph's first line isn't left alone at the bottom of a page; and a paragraph whose
      // figures (floating from it, text above and below or round them) would run off the page goes
      // to the next one with them, as Word moves it
      // (and a table whose rows must stay together goes before its top is set, so its place, as the
      // contents and a bookmark see it, is the page it is on)
      const firstNeed = Math.max(sum(hs.slice(0, startLines(ps, pl))), keptRows(pl, (_l, i) => hs[i]), floatsBelow(p));
      while (canMove() && cursor + before() + firstNeed > room() + 0.01) nextColumn();
      if (starts.has(p) && canMove()) nextColumn();
      cursor += before();
      paraTops.push({ y: pageTop(pageIdx) + page.top + cursor, page: pageIdx });
      // (the frame's top: its first paragraph's, after the space above it)
      if (fr && frameAt && frameAt.top < 0) frameAt.top = cursor;

      // figures floating from this paragraph go on its page, and text on the page wraps round them
      const own = lay.lines;
      /** Whether a box on the page (from its corner) covers text set there already, but for a table's or a frame's. */
      const covers = (x: number, y: number, w: number, h: number): boolean => {
        const x1 = ox + x + 1, y1 = pageTop(pageIdx) + y + 1, x2 = x1 + w - 2, y2 = y1 + h - 2;
        for (let k = pages[pageIdx].first; k < lines.length; k++) {
          const l = lines[k];
          if (l.y + l.descent > y1 && l.y - l.ascent < y2 && l.x + l.width > x1 && l.x < x2 && l.width > 0 && l.block === undefined && !paras[l.para]?.frame) return true;
        }
        return false;
      };
      let parts: WrapPart[] = [];
      const placeFloats = () => {
        // a paragraph whose first line would run into a figure above it (text above and below the
        // figure) starts below that figure, as in Word: the figures floating from it go from there too
        for (let moved = true; moved && hs.length;) {
          moved = false;
          for (const r of rects) {
            // (not one beside this column)
            if (r.x2 <= colX[col] || r.x1 >= colX[col] + textW) continue;
            if (r.wrap === 'topBottom' && r.y1 < cursor + hs[0] - 0.01 && r.y2 > cursor + 0.01) { cursor = r.y2; moved = true; }
          }
        }
        paraTops[paraTops.length - 1] = { y: pageTop(pageIdx) + page.top + cursor, page: pageIdx };
        for (const r of paraRuns[p] ?? []) {
          const fl = r.obj !== undefined ? floatOf(t.objects[r.obj]) : undefined;
          const s = r.obj !== undefined ? sizes.get(r.obj) : undefined;
          // (hidden in the Selection Pane: not on the page, and the text doesn't go round it)
          // (and a figure in text the markup view leaves out, as deleted text in No Markup, is not on the page either)
          if (!fl || !s || fl.hidden || goneInView(r, this.review)) continue;
          const [el, et] = extentOf(r.obj!);
          // (known ahead: where the text has made room for it)
          const a = known.find((x) => x.id === r.obj && x.page <= pageIdx);
          if (a) {
            objects.push({ id: a.id, page: a.page, x: pages[a.page].x + a.x + el, y: pageTop(a.page) + a.y + et, w: s.w, h: s.h, line: lines.length, wrap: fl.wrap });
            continue;
          }
          const { bx, by, bw, bh } = floatSpot(fl, s, extentOf(r.obj!), page, page.top + cursor, isInk(t.objects[r.obj!]));
          objects.push({ id: r.obj!, page: pageIdx, x: ox + bx + el, y: pageTop(pageIdx) + by + et, w: s.w, h: s.h, line: lines.length, wrap: fl.wrap });
          const rect = keptClear(fl, bx - page.left, by - page.top, bw, bh);
          rects.push(rect);
          // (one as tall as the page leaves no room to go round it)
          if ((fl.wrap === 'square' || fl.wrap === 'topBottom') && bh < 0.9 * textH && !known.some((x) => x.id === r.obj) && covers(bx, by, bw, bh)) found.push({ id: r.obj!, para: p, page: pageIdx, x: bx, y: by, rect });
        }
        parts = [partAt(0, cursor, rects, colX[col])];
        const wl = rects.length ? wrapped(p, parts).lines : own;
        pl = only?.firstLine?.has(p) ? wl.slice(0, 1) : wl;
        hs = pl.map(heightOf);
      };
      const objectsAt = objects.length, rectsBefore = rects.slice(), foundAt = found.length;
      // (a frame's text is set in the frame, never round the figures beside it)
      if (fr && frameAt) paraTops[paraTops.length - 1] = { y: pageTop(pageIdx) + page.top + cursor, page: pageIdx };
      else placeFloats();
      // a paragraph whose first lines (moved down past a figure above it, or with their footnotes)
      // don't fit goes to the next page whole, laid out there afresh: the figure it was moved past
      // isn't on that page
      while (!fr && pl.length && canMove()) {
        const start = startLines(ps, pl);
        const ids = pl.slice(0, start).flatMap(lineFeet);
        const need = sum(hs.slice(0, start));
        // (lines that fit on no page with their notes are split)
        const [h, notesOf] = need + noteArea(ids) <= textH ? [need, ids] : [hs[0], lineFeet(pl[0])];
        if (cursor + h <= textH - footArea(notesOf) + 0.01) break;
        objects.length = objectsAt;
        // (a copy each time: the paragraph's own figures are added to it, and it may go on to one more column)
        rects = rectsBefore.slice();
        found.length = foundAt;
        nextColumn();
        cursor += bRoom?.above[p] ?? 0;
        placeFloats();
      }

      let i = 0;
      let onPage = 0;
      // the lines from here on, carried over beside a figure known ahead on this page, or one placed in
      // this column already (from a paragraph above, in the column before), go round it
      const carry = () => {
        if (fr || !rects.some((r) => r.ahead || (r.y2 > cursor && r.x2 > colX[col] && r.x1 < colX[col] + textW))) return;
        // (a table's rows go under it, not round it: below)
        if (pl[i].block !== undefined) return;
        const next = [...parts.filter((q) => q.line < i), partAt(i, cursor, rects, colX[col])];
        const wl = wrapped(p, next).lines;
        // (no room above or below it for a line: under it)
        if (!wl[i] || cursor + heightOf(wl[i]) > room() + 0.01) return;
        parts = next;
        pl = wl;
        hs = pl.map(heightOf);
      };
      // (the row of its table each line is, counted once: for the merged cells, and a figure in a row's way)
      let rowNo: { of: LaidLine[]; at: number[] } | null = null;
      const rowOf = (k: number): number => {
        if (rowNo?.of !== pl) { const at: number[] = []; for (let j = 0; j < pl.length; j++) at.push(j > 0 && pl[j - 1].block === pl[j].block ? at[j - 1] + 1 : 0); rowNo = { of: pl, at }; }
        return rowNo.at[k];
      };
      let kept: { of: TableBox; groups: Map<number, number> } | null = null;
      while (i < pl.length) {
        let ft = lineFeet(pl[i]);
        // a table row that starts a vertically merged cell goes to the next page with the rows the
        // cell spans when they don't all fit (the merged cell is drawn whole with its first row),
        // unless they wouldn't fit on a page of their own either
        const tbk = pl[i].block !== undefined ? tables.get(pl[i].block!) : undefined;
        if (tbk?.merges && hasContent) {
          const row = rowOf(i);
          if (!kept || kept.of !== tbk) kept = { of: tbk, groups: keptGroups(tbk.merges, hs.slice(i - row, i - row + tbk.hs.length), textH) };
          const to = kept.groups.get(row);
          if (to !== undefined) {
            const need = sum(hs.slice(i, i + to - row));
            // (with the notes of all of them, unless they take the rows past a page)
            const all = pl.slice(i, i + to - row).flatMap(lineFeet), ids = need + noteArea(all) <= textH ? all : ft;
            while (canMove() && need <= textH && cursor + need > textH - footArea(ids) + 0.01) { nextColumn(); onPage = 0; }
          }
        }
        let stay = false;
        const over = () => !stay && canMove() && cursor + hs[i] > textH - footArea(ft) + 0.01;
        // notes too tall for a column go under all of them, on a page that starts with their line
        if (cs.n > 1 && ft.length && hs[i] + noteArea(ft) > textH) {
          if (col > 0 || canMove()) newPage();
          bands.push({ cols: [ft.map((id) => ({ id, line: lines.length }))], x: [ox + page.left], w: fullW, h: noteArea(ft, fullW) });
          ft = [];
          onPage = 0;
          // (its line stays with it, also when both together are taller than the page)
          stay = true;
        }
        if (over()) {
          // its last line isn't left alone at the top of the next page either
          if (pl.length - i === 1 && onPage >= 3 && !tbk && pl[i - 1].row === undefined && !ps.noWidow) {
            i--;
            // (the line taken back to the next page brings its own footnotes)
            ft = lineFeet(pl[i]);
            lines.pop();
            while (objects.length && objects[objects.length - 1].line === lines.length && !objects[objects.length - 1].wrap) objects.pop();
            feet = feet.filter((f) => f.line !== lines.length);
          }
          do nextColumn(); while (over());
          onPage = 0;
          if (rects.length) { carry(); ft = lineFeet(pl[i]); }
        }
        // a table's row that a figure on this page is in the way of goes under the figure (with the rows its
        // merged cell spans), or on to the next column or page where there is no room for it there
        if (tbk && !fr && !stay && rects.length) {
          const row = rowOf(i);
          // (room its line has above it already, to clear a figure)
          const gap = Math.max(0, hs[i] - (tbk.hs[row] ?? hs[i]));
          // (of this table: a paragraph can hold two; and at the top of a column too, where the check above has nothing to do)
          if (tbk.merges && kept?.of !== tbk) kept = { of: tbk, groups: keptGroups(tbk.merges, hs.slice(i - row, i - row + tbk.hs.length), textH) };
          const to = tbk.merges ? kept?.groups.get(row) : undefined, group = to === undefined ? [pl[i]] : pl.slice(i, i + to - row);
          const all = group.flatMap(lineFeet), high = sum(hs.slice(i, i + group.length)) - gap;
          const left = pl[i].x, right = left + (pl[i].width || textW);
          const inWay = () => rects.filter((r) => r.wrap === 'square' || r.wrap === 'topBottom').sort((q, z) => q.y1 - z.y1);
          // bounded: a column or two are tried, never more
          for (let k = 0; k < cs.n + 1; k++) {
            let y = cursor + gap;
            for (const r of inWay()) if (r.x2 > colX[col] + left && r.x1 < colX[col] + right && r.y1 < y + high - 0.01 && r.y2 > y + 0.01) y = r.y2;
            if (y === cursor + gap) break;
            if (y + high <= textH - footArea(all) + 0.01) { cursor = y - gap; break; }
            if (high > textH) break;
            nextColumn();
            onPage = 0;
          }
        }
        // (its first line went to the next page after all, for its footnote: the paragraph is there, for
        // the contents, a bookmark's page and links)
        if (i === 0) {
          paraTops[paraTops.length - 1] = { y: pageTop(pageIdx) + page.top + cursor, page: pageIdx };
          if (!canMove()) atTop.add(p);
          setIn[p] = lines.length;
        }
        endIn[p] = lines.length;
        const l = pl[i];
        const above = l.above ?? l.ascent;
        const top = pageTop(pageIdx) + page.top + cursor;
        const placed = shiftLine(l, ox + page.left + colX[col] + (fr && frameAt ? frameAt.x : 0), top + above - l.y, paraStart, p);
        if (cs.n > 1) placed.band = [ox + page.left + colX[col], ox + page.left + colX[col] + textW];
        lines.push(placed);
        for (const id of ft) feet.push({ id, line: lines.length - 1 });
        for (const g of placed.pieces) {
          const s = g.obj !== undefined ? sizes.get(g.obj) : undefined;
          if (s && !g.hidden && !fields.has(g.obj!) && !floating(g.obj!)) objects.push({ id: g.obj!, page: pageIdx, x: g.x + extentOf(g.obj!)[0], y: placed.y - s.h + (maths.get(g.obj!)?.descent ?? 0), w: s.w, h: s.h, line: lines.length - 1 });
        }
        cursor += hs[i];
        hasContent = true;
        onPage++;
        i++;
      }
      cursor += (ps.spaceAfter ?? 0) + (bRoom?.below[p] ?? 0);
      // the frame's end: the text after it goes beside it (Square) or below it
      if (fr && frameAt && !(p + 1 < n && inFrameAbove(p + 1))) {
        const g = Math.max(0, fr.gap);
        rects.push({ x1: colX[col] + frameAt.x - g, y1: frameAt.top, x2: colX[col] + frameAt.x + frameAt.w + g, y2: cursor, wrap: fr.wrap });
        if (fr.wrap === 'square') cursor = frameAt.top;
        frameAt = null;
      }
      paraStart += (paraRuns[p] ?? []).reduce((a, r) => a + r.text.length, 0) + 1;
    }

    // every paragraph left out of view (Outline showing a level no heading has): one empty line at
    // the end of the text, so the caret still has a place to be (above the notes put after the text)
    if (!lines.length) {
      const size = N.size;
      lines.push({ para: Math.max(0, n - 1), start: text.length, end: text.length, y: pageTop(pageIdx) + page.top + cursor + size, ascent: size, descent: size * 0.25, size, left: ox + page.left, room: textW, x: ox + page.left, width: 0, pieces: [], last: true });
      cursor += size * 1.25;
    }
    // endnotes after the text, in the order of their numbers, each kept whole on a page (in the
    // views without pages, the footnotes too, before them), under a short line
    // (a note whose number a tracked change took out of this view is left out, as at the foot of a page)
    // (nor one numbered in a paragraph Outline leaves out, while any of the text shows)
    const outOfView = only?.hidden;
    const some = !!outOfView?.size && outOfView.size < n, cut = only?.firstLine;
    // (nor one numbered past the first line, where that is all of the paragraph it shows)
    const shownObjs = cut?.size && (outOfView?.size ?? 0) < n ? new Set(lines.flatMap((l) => l.pieces.flatMap((g) => g.obj ?? []))) : null;
    const viewRuns = some || shownObjs ? splitParagraphs(t.runs).filter((_r, p) => !some || !outOfView!.has(p))
      .flat().filter((r) => !shownObjs || r.obj === undefined || (t.objects[r.obj]?.kind !== 'note' && t.objects[r.obj]?.kind !== 'table') || shownObjs.has(r.obj)) : t.runs;
    // (and those numbered in a table's cells)
    const inText = objectsInText(flatRuns({ runs: viewRuns, objects: t.objects }, false, (r) => goneInView(r, this.review)));
    const tail = (end: boolean) => inText.filter((id, i) => { const o = t.objects[id]; return o?.kind === 'note' && !!o.end === end && inText.indexOf(id) === i; });
    const lastLine = Math.max(0, lines.length - 1);
    for (const group of [only?.notesAtEnd ? tail(false) : [], tail(true)]) {
      let first = true;
      for (const id of group) {
        const l = noteLay(id, textW);
        if (!l) continue;
        const need = (first ? sep : 0) + l.box.y2 - l.box.y1;
        while (canMove() && cursor + need > room() + 0.01) nextColumn();
        if (first) {
          noteRules.push({ page: pageIdx, x: ox + page.left + colX[col], y: pageTop(pageIdx) + page.top + cursor + sep / 2, w: Math.min(NOTE_RULE, textW) });
          cursor += sep;
          first = false;
        }
        cursor += putNote(id, ox + page.left + colX[col], pageTop(pageIdx) + page.top + cursor, textW, lastLine);
        hasContent = true;
      }
    }
    placeFeet();
    pages[pageIdx].end = lines.length;
    this.ahead = found;
    this.parted = [];
    const lastSec = sec;
    // (where the lines are now: the columns a section ends with are evened out after they are set)
    // (a line across the whole page and one in the columns under or over it are not in two columns)
    const parted = (i: number, k: number): boolean => { const a = lines[i].band?.[0], b = lines[k].band?.[0]; return pages.findIndex((g) => i >= g.first && i < g.end) !== pages.findIndex((g) => k >= g.first && k < g.end) || (a !== undefined && b !== undefined && a !== b); };
    for (let p = 0; p < n; p++) {
      if (!paras[p].keepNext) continue;
      const first = p;
      while (p + 1 < n && paras[p].keepNext && !startsAnew(p + 1)) p++;
      if (p === first || (atTop.has(first) && !starts.has(first))) continue;
      // (on their own section's page, which can be another size than the last one's)
      useSection(secOf[first] ?? 0);
      const chain = Array.from({ length: p - first + 1 }, (_, i) => first + i), reach = chain.map(floatsBelow);
      if (!reach.some(Boolean) || !chain.slice(1).some((q) => endIn[q - 1] !== undefined && setIn[q] !== undefined && parted(endIn[q - 1]!, setIn[q]!))) continue;
      // (started on a page of their own, and still not with the text: that was no help, and is taken back)
      if (starts.has(first)) { this.parted.push(first); continue; }
      // (not those no page can hold: the headings, and the start of the text or the figures beside them)
      let at = 0, low = 0;
      chain.forEach((q, i) => {
        if (i) at += paras[q].spaceBefore ?? 0;
        low = Math.max(low, at + reach[i]);
        at += sum(q < p ? laid[q].lines.map(heightOf) : laid[q].lines.slice(0, 1).map(heightOf)) + (q < p ? paras[q].spaceAfter ?? 0 : 0);
      });
      if (Math.max(low, at) <= textH) this.parted.push(first);
    }
    useSection(lastSec);

    // where each table's rows went, and the structures and pictures (and tables) in its cells
    for (const tb of tables.values()) tb.rows = [];
    const placeRow = (tb: TableBox, r: number, page: number, x: number, top: number, line: number) => {
      tb.rows.push({ page, x, y: top });
      tb.cells[r]?.forEach((cl, c) => {
        if (!cl) return;
        const m = tb.pads[r][c];
        const ox = x + tb.xs[c] + m.left, oy = top + m.top + tb.drop[r][c] - cl.box.y1;
        for (const cline of cl.lines) for (const g of cline.pieces) {
          const s = g.obj !== undefined ? sizes.get(g.obj) : undefined;
          // (not a figure in text the markup view leaves out, as in the body)
          if (s && !g.hidden && !fields.has(g.obj!)) objects.push({ id: g.obj!, page, x: ox + g.x + extentOf(g.obj!)[0], y: oy + cline.y - s.h + (maths.get(g.obj!)?.descent ?? 0), w: s.w, h: s.h, line });
        }
      });
    };
    pages.forEach((pg) => {
      for (let i = pg.first; i < pg.end; i++) {
        const l = lines[i];
        const tb = l.block !== undefined ? tables.get(l.block) : undefined;
        if (!tb) continue;
        placeRow(tb, tb.rows.length, pg.index, l.x, l.y - (l.above ?? 0), i);
      }
    });
    // a table in a cell: its rows one under another where it sits in the cell (all on that page)
    for (const { id } of [...nested].reverse()) {
      const tb = tables.get(id);
      const at = objects.find((o) => o.id === id);
      if (!tb || !at) continue;
      let y = at.y;
      tb.hs.forEach((h, r) => { placeRow(tb, r, at.page, at.x, y, at.line); y += h; });
    }

    // a bibliography or table is picked by clicking anywhere on it: its box on each page it is on
    const blocks = new Map<string, PlacedObject>();
    pages.forEach((pg) => {
      for (let i = pg.first; i < pg.end; i++) {
        const l = lines[i];
        if (l.block === undefined) continue;
        const k = `${l.block}@${pg.index}`;
        const y1 = l.y - (l.above ?? l.ascent), y2 = l.y + (l.below ?? l.descent);
        const got = blocks.get(k);
        const tb = tables.get(l.block);
        if (!got) blocks.set(k, tb ? { id: l.block, page: pg.index, x: l.x, y: y1, w: l.width, h: y2 - y1, line: i } : { id: l.block, page: pg.index, x: l.band?.[0] ?? pg.x + pg.setup.left, y: y1, w: l.band ? l.band[1] - l.band[0] : geometry(pg.setup).textW, h: y2 - y1, line: i });
        else got.h = y2 - got.y;
      }
    });
    pushAll(objects, blocks.values());

    const lineNums = this.lineNumbers(t, lines, pages, paras, secs, secOf);
    const frames = paras.some((q) => q.border || q.shade) ? paraFrames(paraSpans(lines, pages, paras, bRoom), paras) : [];
    const last = pages[pages.length - 1];
    const box = { x1: 0, y1: 0, x2: maxW, y2: last.top + last.h };
    const g0 = geoms[0];
    const textLayout: TextLayout = { lines, boxWidth: g0.textW, box, length: text.length, measure: this.deps.measure };
    const hfs = this.hfBodies(t, pages, sizes, inline, inCell, objKey, N, extentOf, lines, maths, fields);
    placeInk(objects, t, lines, pages);
    const barsOn = tracked ? this.changeBars(t, lines, pages, { tables, boxes, notes, objects, hfs }) : () => [];
    stackFloats(objects, t);
    // the structures and pictures in the text boxes and notes, for picking them (each is drawn with its box or note)
    for (const o of objects.slice()) pushAll(objects, boxObjects(t, { boxes, sizes, notes }, o));
    return { text: textLayout, pages, objects, fields, sizes, rooms, boxes, tables, maths, paraTops, aheadTops: new Map(), pageW: maxW, pageH: maxH, textW: g0.textW, cols: { n: g0.cs.n, w: g0.textW, x: g0.colX }, notes, noteRules, lineNums, frames, hfs, barsOn, get changeBars() { return pages.flatMap((p) => barsOn(p.index)); } };
  }

  /**
   * The headers and footers that are more than plain text, laid out on each page: the header's
   * top at the header distance from the top of the page, the footer's bottom at the footer
   * distance from the bottom, between the margins. Tables in them are placed row by row, and
   * pictures where their lines (or cells) put them.
   */
  private hfBodies(t: DocText, pages: PageBox[], sizes: Map<number, { w: number; h: number }>, inline: (id: number, room: number) => InlineBox | null, inCell: (id: number, room: number) => InlineBox | null, objKey: (id: number) => string, N: NamedStyle, extentOf: (id: number) => number[], lines: LaidLine[], maths: Map<number, PlacedMath>, bodyFields: Map<number, string>): PlacedHf[] {
    const out: PlacedHf[] = [];
    if (!pages.some((p) => p.hf.bodies)) return out;
    // (the bookmarks and paragraph texts fields look up, found once for all the pages)
    const fieldCache: { marks?: Map<string, number>; texts?: string[]; cells?: Map<string, string> } = {};
    // (a part of a document, printed by itself: a bookmark's words and page are the whole document's)
    const whole = this.whole?.t, wholeCache: typeof fieldCache = {};
    // a bookmark's page as the text's own fields have it (settled by layout's passes)
    const pageOfPara = pageOfPlace(this.tocPages, this.innerPages);
    // (the words of a bookmarked paragraph as the view shows them: without the text it leaves out, with what the objects in it show)
    // (as this layout is made, whenever they are asked for: what the next one is made with may differ)
    const { review, colours, cellCtx } = this;
    const goneFrom = (x: DocText) => (hasChangesAnywhere(x) ? (r: TextRun) => goneInView(r, review) : undefined), gone = goneFrom(t), goneWhole = whole && goneFrom(whole);
    const place = (pg: PageBox, kind: 'header' | 'footer', body: HfBody): HfPlaced => {
      const W = Math.max(36, pg.w - pg.setup.left - pg.setup.right);
      // fields show this page's number (none on a first page left unnumbered)
      const num = pg.starts && !pg.hf.onFirst && !pg.hf.firstPage && pg.hf.numbers !== 'none' ? '' : pg.num ?? pg.number;
      const shown = new Map<number, string>();
      const fieldShown = (id: number, o: FieldObj): string => {
        let s = shown.get(id);
        if (s === undefined) { const far = whole && o.target !== undefined && o.code !== 'abovebelow'; s = hfFieldText(o, far ? whole : t, num, pages.length + pagesLeftOut(t), pageOfPara, far ? wholeCache : fieldCache, lines[pg.first]?.para ?? 0, bodyFields, far ? goneWhole : gone); shown.set(id, s); }
        return s;
      };
      const own = (id: number, room: number): InlineBox | null => {
        const o = t.objects[id];
        if (o?.kind === 'field') return { text: fieldShown(id, o) };
        return inline(id, room);
      };
      const ownCell = (id: number, room: number): InlineBox | null => (t.objects[id]?.kind === 'field' ? own(id, room) : inCell(id, room));
      const ownKey = (id: number) => { const o = t.objects[id]; return o?.kind === 'field' ? `=${fieldShown(id, o)}` : objKey(id); };
      const parts: ({ lay: TextLayout; frame: TextFrame; size: number; key: string; before: number; after: number } | { id: number; tb: TableBox; align: Justify })[] = [];
      // (as in the text: what the view leaves out is hidden, and a hidden table has no rows)
      const shownBody = hasChanges(body.runs) ? showChanges(body.runs, this.review, this.colours) : body.runs;
      const runsOf = splitParagraphs(shownBody);
      const hfMarks = paragraphMarks(shownBody);
      // (a line after a line break, Shift+Enter, has no space above it, as in the text)
      const ps = laidParas(fitParas(body.paras, runsOf.length), ownParagraph({ runs: shownBody, objects: t.objects }));
      let h = 0;
      runsOf.forEach((runs, p) => {
        const solo = runs.filter((r) => r.obj !== undefined || r.text);
        const tbo = solo.length === 1 && solo[0].obj !== undefined && !solo[0].hide ? t.objects[solo[0].obj] : undefined;
        if (tbo?.kind === 'table') {
          const tb = this.tableBox(solo[0].obj!, tbo.table, N, ownCell, ownKey, 0, t.tableStyles);
          parts.push({ id: solo[0].obj!, tb, align: ps[p].align ?? 'left' });
          h += sum(tb.hs);
          return;
        }
        const st = styleOf(t, ps[p]);
        const resolved = runs.map((r) => (r.font && r.size ? r : { ...r, font: r.font ?? st.font, size: r.size ?? st.size }));
        const mk = hfMarks[p];
        const lr = resolved.length ? resolved : [{ font: mk?.font ?? st.font, size: mk?.size ?? st.size, text: '' }];
        const lp = [{ ...ps[p], spaceBefore: ps[p].spaceBefore ?? 0, spaceAfter: ps[p].spaceAfter ?? 0 }];
        // (laid out once for each look it has: the same on every page but for what its fields show)
        const objs = runs.filter((r) => r.obj !== undefined).map((r) => `${r.obj}${ownKey(r.obj!)}`);
        const key = `hf|${JSON.stringify([lr, lp, W, st.size, objs])}`;
        const frame: TextFrame = { runs: lr, paras: lp, justify: 'left', wrap: W, boxes: true, inline: own };
        let lay = this.cache.get(key);
        if (!lay) {
          lay = this.laidText(frame, st.size, this.deps.measure);
          this.cache.set(key, lay);
        }
        this.used.add(key);
        const before = ps[p].spaceBefore ?? 0, after = ps[p].spaceAfter ?? 0;
        parts.push({ lay, frame, size: st.size, key, before, after });
        h += before + lay.box.y2 - lay.box.y1 + after;
      });
      const x0 = pg.x + pg.setup.left;
      const topOf = (tall: number) => (kind === 'header' ? pg.setup.header : pg.h - pg.setup.footer - tall);
      // the text goes round the figures floating in it (or below them), as the page's own does; a footer's
      // height, and so its top, can change with that: laid out again from there, at most a few times
      const texts = parts.map((q) => ('lay' in q ? q.lay : null));
      const floatsIn = (lay: TextLayout) => lay.lines.flatMap((l) => l.pieces.flatMap((g) => {
        const fl = g.obj !== undefined && !g.hidden ? floatOf(t.objects[g.obj]) : undefined, s = g.obj !== undefined ? sizes.get(g.obj) : undefined;
        return fl && s && !fl.hidden && (fl.wrap === 'square' || fl.wrap === 'topBottom') ? [{ id: g.obj!, fl, s }] : [];
      }));
      let top = topOf(h);
      if (parts.some((q) => 'lay' in q && floatsIn(q.lay).length)) {
        // (the pass whose text ends nearest above the footer's distance, for one that never settles)
        let fit: { top: number; room: number; texts: typeof texts } | null = null, done = false;
        for (let pass = 0; pass < 3 && !done; pass++) {
          const rects: WrapRect[] = [];
          top = topOf(h);
          let at = top, tall = 0;
          parts.forEach((q, i) => {
            if (!('lay' in q)) { const th = sum(q.tb.hs); at += th; tall += th; return; }
            at += q.before;
            for (const { id, fl, s } of floatsIn(q.lay)) {
              const { bx, by, bw, bh } = floatSpot(fl, s, extentOf(id), pg.setup, at, isInk(t.objects[id]));
              rects.push(keptClear(fl, bx - pg.setup.left, by, bw, bh));
            }
            const near = rects.filter((r) => r.y2 > at).map((r) => ({ ...r, y1: r.y1 - at, y2: r.y2 - at }));
            let lay = q.lay;
            if (near.length) {
              const key = `${q.key}|${JSON.stringify(near.map((r) => [r.x1, r.y1, r.x2, r.y2, r.wrap, r.side ?? ''].map((v) => (typeof v === 'number' ? +v.toFixed(2) : v))))}`;
              const got = this.cache.get(key);
              lay = got ?? this.laidText({ ...q.frame, narrow: (top, lh) => narrowLine(near, top, top + lh, W) }, q.size, this.deps.measure);
              if (!got) this.cache.set(key, lay);
              this.used.add(key);
            }
            texts[i] = lay;
            const th = lay.box.y2 - lay.box.y1 + q.after;
            at += th;
            tall += q.before + th;
          });
          done = Math.abs(tall - h) < 0.01 || kind === 'header';
          if (!done && tall < h && (!fit || h - tall < fit.room)) fit = { top, room: h - tall, texts: [...texts] };
          h = tall;
        }
        // (none ended above it: moved up to it, over its figure, but never off the page)
        if (!done && fit) { top = fit.top; fit.texts.forEach((t, i) => { texts[i] = t; }); } else if (!done) top = topOf(h);
      }
      let y = pg.top + top;
      const placed: HfPlaced = { whole: { lines: [], boxWidth: W, box: { x1: x0, y1: y, x2: x0 + W, y2: y }, length: rt.plainText(body.runs).length, measure: this.deps.measure }, texts: [], tables: [], objects: [] };
      // where each paragraph starts in the whole text
      const starts: number[] = [];
      runsOf.reduce((at, runs) => { starts.push(at); return at + rt.plainText(runs).length + 1; }, 0);
      let p = 0;
      // (`top`: the paragraph's top from the page's, which the figures floating from it are placed from; in a cell they stay in their line)
      const picsIn = (lay: TextLayout, dx: number, dy: number, top?: number) => {
        for (const l of lay.lines) for (const g of l.pieces) {
          const s = g.obj !== undefined ? sizes.get(g.obj) : undefined;
          if (!s || g.hidden || t.objects[g.obj!]?.kind === 'field') continue;
          const fl = floatOf(t.objects[g.obj!]);
          if (fl?.hidden) continue;
          if (fl && top !== undefined) {
            const ext = extentOf(g.obj!);
            const { bx, by } = floatSpot(fl, s, ext, pg.setup, top, isInk(t.objects[g.obj!]));
            placed.objects.push({ id: g.obj!, page: pg.index, x: pg.x + bx + ext[0], y: pg.top + by + ext[1], w: s.w, h: s.h, line: -1, wrap: fl.wrap });
            continue;
          }
          placed.objects.push({ id: g.obj!, page: pg.index, x: dx + g.x + (extentOf(g.obj!)[0] ?? 0), y: dy + l.y - s.h + (maths.get(g.obj!)?.descent ?? 0), w: s.w, h: s.h, line: -1 });
        }
      };
      for (const [i, part] of parts.entries()) {
        if ('lay' in part) {
          const lay = texts[i] ?? part.lay;
          y += part.before;
          const moved = movedLayout(lay, x0, y - lay.box.y1);
          placed.texts.push(moved);
          for (const l of moved.lines) placed.whole.lines.push(shiftLine(l, 0, 0, starts[p], p));
          picsIn(lay, x0, y - lay.box.y1, y - pg.top);
          y += lay.box.y2 - lay.box.y1 + part.after;
          p++;
          continue;
        }
        const { tb } = part;
        const tw = tb.xs[tb.xs.length - 1];
        const tx = x0 + (part.align === 'center' ? (W - tw) / 2 : part.align === 'right' ? W - tw : tb.indent ?? 0);
        const rows = tb.hs.map((_rh, r) => { const at = { page: pg.index, x: tx, y: y + sum(tb.hs.slice(0, r)) }; return at; });
        const box: TableBox = { ...tb, rows };
        placed.tables.push({ id: part.id, tb: box });
        // the table as its one character: the caret goes before or after it
        const th = sum(tb.hs);
        placed.whole.lines.push({ para: p, start: starts[p], end: starts[p] + 1, y: y + th, ascent: th, descent: 0, size: N.size, left: x0, room: W, x: tx, width: tw, last: true,
          pieces: [{ text: OBJECT_CHAR, start: starts[p], x: tx, w: tw, dy: 0, size: N.size, family: withStack(N.font), style: '', obj: part.id }] });
        p++;
        tb.cells.forEach((row, r) => row.forEach((cl, c) => {
          if (!cl) return;
          const m = tb.pads[r][c];
          picsIn(cl, rows[r].x + tb.xs[c] + m.left, rows[r].y + m.top + tb.drop[r][c] - cl.box.y1);
        }));
        y += sum(tb.hs);
      }
      placed.whole.box.y2 = y;
      stackFloats(placed.objects, t);
      return placed;
    };
    const held = new HeldHfs();
    for (const pg of pages) {
      const bodies = pg.hf.bodies;
      if (!bodies) continue;
      for (const kind of ['header', 'footer'] as const) {
        const key = hfKeyFor(pg.hf, kind, !!pg.starts, pg.n ?? pg.index + 1);
        const body = bodies[key];
        if (body) out.push(held.later(pg.index, kind, key, () => this.asWas(t, { review, colours, cellCtx }, () => place(pg, kind, body))));
      }
    }
    return out;
  }

  /** What `make` lays out, as a layout of `t` made earlier with these did. */
  private asWas<T>(t: DocText, was: { review: ReviewView; colours: Map<string, string> | undefined; cellCtx: DocLayouter['cellCtx'] }, make: () => T): T {
    const { review, colours, cellCtx, tab } = this;
    this.tabsOf(t);
    Object.assign(this, was);
    try { return make(); } finally {
      Object.assign(this, { review, colours, cellCtx });
      if (tab !== this.tab) { this.tab = tab; this.cache.clear(); }
    }
  }

  /**
   * Line numbers, as Word counts them: every line of text in a section that has them (not
   * tables, contents or bibliographies, nor paragraphs that turn them off), starting again on
   * each page, in each section, or never; every nth shown, at the left of its column.
   */
  /**
   * A bar in the left margin by each line holding a tracked change (a reviewer's hidden or not), as Word marks them:
   * lines of the text, of table cells, text boxes and notes, and of headers and footers.
   */
  private changeBars(t: DocText, lines: LaidLine[], pages: PageBox[], at: Pick<DocLayout, 'tables' | 'boxes' | 'notes' | 'objects' | 'hfs'>): (page: number) => ChangeBar[] {
    const mode = this.review.mode;
    if (mode !== 'all' && mode !== 'simple') return () => [];
    let raw: { page: number; x: number; y1: number; y2: number }[] = [];
    // (each text's changes found once, though a header is on every page)
    const found = new Map<TextRun[], Change[]>();
    const changesOf = (runs: TextRun[]) => { let c = found.get(runs); if (!c) { c = changesIn(runs); found.set(runs, c); } return c; };
    const marginOf = (pg: PageBox) => pg.x + pg.setup.left;
    /** The bars by a laid-out text's changed lines, drawn at (dy down the page), no lower than `end`. */
    const inText = (runs: TextRun[], lay: TextLayout, dy: number, page: number, left: number, end = Infinity) => {
      const hit = changedLines(changesOf(runs));
      for (const l of changesOf(runs).length ? lay.lines : []) {
        const y1 = dy + l.y - (l.above ?? l.ascent), y2 = Math.min(end, dy + l.y + (l.below ?? l.descent));
        if (hit(l) && y2 > y1) raw.push({ page, x: left, y1, y2 });
      }
    };
    /** The bars by a row of a table. */
    const inRow = (id: number, tb: TableBox, r: number, left: number) => {
      const o = t.objects[id], row = tb.rows[r];
      if (o?.kind !== 'table' || !row) return;
      tb.cells[r]?.forEach((cl, c) => {
        const cell = o.table.rows[r]?.[c];
        if (cl && cell) inText(cell.runs, cl, row.y + tb.pads[r][c].top + tb.drop[r][c] - cl.box.y1, row.page, left, row.y + sum(tb.hs.slice(r, r + rowSpanOf(o.table, r, c))));
      });
    };
    const inBox = (o: PlacedObject, left: number) => {
      const b = t.objects[o.id], bl = at.boxes.get(o.id);
      if (b?.kind === 'textbox' && bl) inText(b.runs, bl, boxTextTop(b, o, bl), o.page, left, o.y + o.h);
    };
    // the text's lines, and the rows of its tables (the changes are in text order, and so are the lines, page after page)
    const body = changedLines(changesOf(t.runs));
    const rowNo = new Map<number, number>();
    for (const pg of pages) {
      for (let i = pg.first; i < pg.end; i++) {
        const l = lines[i];
        const left = l.band?.[0] ?? marginOf(pg);
        if (body(l)) raw.push({ page: pg.index, x: left, y1: l.y - (l.above ?? l.ascent), y2: l.y + (l.below ?? l.descent) });
        const tb = l.block !== undefined ? at.tables.get(l.block) : undefined;
        if (!tb) continue;
        const r = rowNo.get(l.block!) ?? 0;
        rowNo.set(l.block!, r + 1);
        inRow(l.block!, tb, r, left);
      }
    }
    // text boxes and tables in cells, by the column they are in; notes, by their own text
    for (const o of at.objects) {
      const kind = t.objects[o.id]?.kind;
      if (kind !== 'textbox' && kind !== 'table') continue;
      const left = lines[o.line]?.band?.[0] ?? marginOf(pages[o.page]);
      if (kind === 'textbox') { inBox(o, left); continue; }
      const tb = at.tables.get(o.id);
      if (tb?.depth) tb.rows.forEach((_row, r) => inRow(o.id, tb, r, left));
    }
    for (const n of at.notes.values()) { const o = t.objects[n.id]; if (o?.kind === 'note') inText(o.runs, n.lay, 0, n.page, n.x); }
    /** Bars that touch as one. */
    const joined = (): ChangeBar[] => {
      raw.sort((a, b) => a.page - b.page || a.x - b.x || a.y1 - b.y1);
      const out: ChangeBar[] = [];
      for (const b of raw) {
        const prev = out[out.length - 1], x = b.x - CHANGE_BAR_GAP;
        if (prev && prev.page === b.page && Math.abs(prev.x - x) < 0.5 && b.y1 - prev.y2 < 0.5) prev.y2 = Math.max(prev.y2, b.y2);
        else out.push({ page: b.page, x, y1: b.y1, y2: b.y2, simple: mode === 'simple' });
      }
      return out;
    };
    const ofText = new Map<number, typeof raw>(), hfsOn = new Map<number, PlacedHf[]>();
    for (const b of raw) { const on = ofText.get(b.page); if (on) on.push(b); else ofText.set(b.page, [b]); }
    for (const h of at.hfs) { const on = hfsOn.get(h.page); if (on) on.push(h); else hfsOn.set(h.page, [h]); }
    const known = new Map<number, ChangeBar[]>();
    return (page) => {
      let bars = known.get(page);
      if (bars) return bars;
      raw = ofText.get(page)?.slice() ?? [];
      for (const h of hfsOn.get(page) ?? []) {
        const pg = pages[page], runs = pg.hf.bodies?.[h.key]?.runs;
        if (runs) inText(runs, h.whole, 0, page, marginOf(pg));
        for (const { id, tb } of h.tables) tb.rows.forEach((_row, r) => inRow(id, tb, r, marginOf(pg)));
        for (const o of h.objects) inBox(o, marginOf(pg));
      }
      known.set(page, (bars = joined()));
      return bars;
    };
  }

  private lineNumbers(t: DocText, lines: LaidLine[], pages: PageBox[], paras: ParaStyle[], secs: ReturnType<typeof sectionsOf>, secOf: number[]): LineNumber[] {
    if (!secs.some((s) => s.lines)) return [];
    const N = t.styles.Normal ?? styleOf(t, {});
    const family = withStack(N.font), size = N.size;
    const out: LineNumber[] = [];
    let count: number | null = null;
    let lastPage = -1, lastSec = -1;
    for (const pg of pages) {
      for (let i = pg.first; i < pg.end; i++) {
        const l = lines[i];
        const si = secOf[l.para] ?? 0;
        const L = secs[si]?.lines;
        if (!L || l.block !== undefined || paras[l.para]?.noLineNumbers) continue;
        if (count === null || (L.restart === 'page' && pg.index !== lastPage) || (L.restart === 'section' && si !== lastSec)) count = Math.max(0, Math.round(L.start));
        lastPage = pg.index;
        lastSec = si;
        const n = count++;
        const every = Math.max(1, Math.round(L.countBy));
        if (n % every !== 0) continue;
        const text = String(n);
        const w = this.deps.measure(text, size, family, '');
        const left = l.band?.[0] ?? pg.x + pg.setup.left;
        out.push({ page: pg.index, x: left - (L.distance ?? LINE_NUMBER_GAP) - w, y: l.y, text, size, family });
      }
    }
    return out;
  }

  /** A table's cells laid out (each from the cache when nothing about it changed), and its rows' heights. */
  tableBox(id: number, tb: TableData, N: NamedStyle, inline: (id: number, room: number) => InlineBox | null, objKey: (id: number) => string, depth = 0, kept?: DocText['tableStyles']): TableBox {
    const xs = [0];
    for (const w of tb.cols) xs.push(xs[xs.length - 1] + w);
    const cells: (TextLayout | null)[][] = [];
    const hs: number[] = [];
    const pads: CellMargins[][] = [];
    const tall = (l: TextLayout | null) => (l ? l.box.y2 - l.box.y1 : 0);
    const resolved = resolveTable(tb, kept);
    const looks = resolved.text;
    // Word makes room for a row's lines: the line along its top (and, for the last row, along its bottom) adds its width
    const lineW = (e: Edge | null | undefined) => (e && e.style !== 'none' ? e.w : 0);
    const rowLine = (k: number) => maxOf([0, ...(resolved.h[k] ?? []).map(lineW)]);
    // cells merged down several rows: the rows they cover make room for them after
    const merged: { r: number; c: number; down: number }[] = [];
    tb.rows.forEach((row, r) => {
      const out: (TextLayout | null)[] = [];
      const ms: CellMargins[] = [];
      // every cell holds at least one paragraph, so its text sets the row's height (an empty cell is sized from its style)
      let h = 0;
      const top = rowLine(r);
      const bottom = r === tb.rows.length - 1 ? rowLine(r + 1) : 0;
      for (let c = 0; c < tb.cols.length; c++) {
        const m0 = cellMargins(tb, r, c);
        const m = top || bottom ? { ...m0, top: m0.top + top, bottom: m0.bottom + bottom } : m0;
        ms.push(m);
        if (isCovered(tb, r, c)) { out.push(null); continue; }
        const cell = row[c] ?? { runs: [] };
        const lay = this.cellText(N, cell.runs, cell.paras, xs[c + spanOf(tb, r, c)] - xs[c], docCellAlign(tb, r, c), inline, objKey, m, looks[r]?.[c]);
        out.push(lay);
        const down = rowSpanOf(tb, r, c);
        if (down > 1) merged.push({ r, c, down });
        else h = Math.max(h, tall(lay) + m.top + m.bottom);
      }
      // a row's own height (Word's row height): at least that tall, or exactly
      if (!h) h = SINGLE_ROW * N.size + top + bottom;
      const own = tb.rowH?.[r];
      if (own && own.h > 0) h = own.exact ? own.h : Math.max(h, own.h);
      hs.push(h);
      cells.push(out);
      pads.push(ms);
    });
    // a merged cell taller than its rows: the last of them grows (as in Word), unless its height is exact
    merged.sort((a, b) => a.r + a.down - (b.r + b.down));
    for (const m of merged) {
      const p = pads[m.r][m.c];
      const need = tall(cells[m.r][m.c]) + p.top + p.bottom;
      const have = sum(hs.slice(m.r, m.r + m.down));
      if (need > have && !tb.rowH?.[m.r + m.down - 1]?.exact) hs[m.r + m.down - 1] += need - have;
    }
    const drop = cells.map((out, r) => out.map((l, c) => {
      if (!l) return 0;
      const p = pads[r][c];
      const h = sum(hs.slice(r, r + rowSpanOf(tb, r, c)));
      const room = h - p.top - p.bottom - tall(l);
      const v = tb.rows[r]?.[c]?.valign;
      return v === 'center' ? room / 2 : v === 'bottom' ? room : 0;
    }));
    return { id, xs, hs, cells, drop, pads, rows: [], depth, ...(tb.indent ? { indent: tb.indent } : {}), ...(merged.length ? { merges: merged.map((m): [number, number] => [m.r, m.r + m.down]) } : {}) };
  }

  /** A table cell's text laid out in its width (`w`, the inner margins taken off). */
  cellText(N: NamedStyle, runs: TextRun[], paras: ParaStyle[] | undefined, w: number, align: Justify, inline: (id: number, room: number) => InlineBox | null, objKey: (id: number) => string, pad: CellMargins = { top: CELL_PAD.y, bottom: CELL_PAD.y, left: CELL_PAD.x, right: CELL_PAD.x }, look?: CellText): TextLayout {
    if (hasChanges(runs)) runs = showChanges(runs, this.review, this.colours);
    // the table style's bold, italic and colour, where the text has none of its own
    if (look) runs = runs.map((r) => ({ ...r, bold: r.bold ?? look.bold, italic: r.italic ?? look.italic, color: r.color ?? look.color }));
    const n = paraCount(rt.plainText(runs));
    const ps = fitParas(paras, n);
    // runs without a font or size of their own take their paragraph style's (a cell's paragraph in
    // a style of its own, Times in a Calibri document, is as tall as Times makes it)
    const styles = this.cellCtx?.t.styles;
    // (a run going on past a paragraph's end is cut there: each part in its own paragraph's style)
    let k = 0;
    const resolved = runs.flatMap((r) => {
      if (r.font && r.size) { k += (r.text.match(/\n/g) ?? []).length; return [r]; }
      const out: TextRun[] = [];
      for (const piece of r.obj === undefined && r.text.includes('\n') ? r.text.split(/(\n)/).filter(Boolean) : [r.text]) {
        const st = (ps[k]?.style && styles?.[ps[k].style!]) || N;
        out.push({ ...r, text: piece, font: r.font ?? st.font, size: r.size ?? st.size });
        if (piece === '\n') k++;
        else if (r.obj !== undefined) k += (piece.match(/\n/g) ?? []).length;
      }
      return out;
    });
    // (an empty cell: as tall as its paragraph's style makes it)
    const st0 = (ps[0]?.style && styles?.[ps[0].style!]) || N;
    if (!resolved.length) resolved.push({ font: st0.font, size: st0.size, text: '' });
    const objs = runs.filter((r) => r.obj !== undefined).map((r) => `${r.obj}${objKey(r.obj!)}`);
    const room = w - pad.left - pad.right;
    const key = `cell|${JSON.stringify([resolved, ps, room, align, objs, N.font, N.size])}`;
    let lay = this.cache.get(key);
    if (!lay) {
      lay = this.laidText({ runs: resolved, paras: ps, justify: align, wrap: Math.max(6, room), boxes: true, markers: listMarkers(ps), font: N.font, inline }, N.size, this.deps.measure);
      this.cache.set(key, lay);
    }
    this.used.add(key);
    return lay;
  }

  /** The room a note's number takes before its first line. */
  private noteLabelRoom(label: string, st: NamedStyle): number {
    return this.deps.measure(label, 0.75 * st.size, withStack(st.font), '') + 0.3 * st.size;
  }

  /**
   * A footnote's or endnote's text laid out `w` wide, in the notes' style: its number (`label`)
   * in superscript before the first line, which starts after it (the number is shown, not typed).
   */
  noteText(t: DocText, runs: TextRun[], paras: ParaStyle[] | undefined, label: string, w: number, fields?: Map<number, string>, maths?: Map<number, PlacedMath>, sizes?: Map<number, { w: number; h: number }>): TextLayout {
    this.tabsOf(t);
    const st = noteStyle(t);
    if (hasChanges(runs)) runs = showChanges(runs, this.review, this.colours);
    const resolved = runs.map((r) => (r.font && r.size ? r : { ...r, font: r.font ?? st.font, size: r.size ?? st.size }));
    const ps = fitParas(paras, paraCount(rt.plainText(runs)));
    const family = withStack(st.font);
    const small = 0.75 * st.size;
    const lw = this.noteLabelRoom(label, st);
    const first = ps.map((p, i) => (i === 0 ? { ...p, firstLine: (p.firstLine ?? 0) + lw } : p));
    // fields in the note (a citation, as note styles put them) show their text
    // (and equations, structures and pictures take their laid-out room, sitting on the baseline like a letter)
    const shownIn = resolved.filter((r) => r.obj !== undefined).map((r) => { const m = maths?.get(r.obj!); return fields?.get(r.obj!) ?? (m ? [m.w, m.ascent, m.descent] : figureRoom(t, sizes, r.obj!)); });
    const key = `note|${JSON.stringify([resolved, first, w, label, shownIn])}`;
    let lay = this.cache.get(key);
    if (!lay) {
      const inline = (x: number): InlineBox | null => {
        const f = fields?.get(x);
        if (f !== undefined) return { text: f };
        const m = maths?.get(x);
        return m ? { w: m.w, ascent: m.ascent, descent: m.descent } : figureRoom(t, sizes, x);
      };
      lay = this.laidText({ runs: resolved, paras: first, justify: 'left', wrap: Math.max(6, w), boxes: true, markers: listMarkers(first), markerStyles: first.map((x) => numberStyle(t, x)), inline }, st.size, this.deps.measure);
      const l0 = lay.lines[0];
      if (l0) {
        const mark: Glyphs = { text: label, start: 0, x: l0.x - lw, w: lw - 0.3 * st.size, dy: -0.42 * st.size, size: small, family, style: '', decor: true };
        lay = { ...lay, lines: [{ ...l0, pieces: [mark, ...l0.pieces] }, ...lay.lines.slice(1)] };
      }
      this.cache.set(key, lay);
    }
    this.used.add(key);
    return lay;
  }

  /** A text box's text laid out inside it (`w` the box's width), from the top left of its inner margins. */
  boxText(t: DocText, runs: TextRun[], paras: ParaStyle[] | undefined, w: number, fields?: Map<number, string>, maths?: Map<number, PlacedMath>, sizes?: Map<number, { w: number; h: number }>): TextLayout {
    this.tabsOf(t);
    const N = t.styles.Normal ?? styleOf(t, {});
    if (hasChanges(runs)) runs = showChanges(runs, this.review, this.colours);
    const resolved = runs.map((r) => (r.font && r.size ? r : { ...r, font: r.font ?? N.font, size: r.size ?? N.size }));
    const n = paraCount(rt.plainText(runs));
    const ps = fitParas(paras, n);
    const shownIn = resolved.filter((r) => r.obj !== undefined).map((r) => { const m = maths?.get(r.obj!); return fields?.get(r.obj!) ?? (m ? [m.w, m.ascent, m.descent] : figureRoom(t, sizes, r.obj!)); });
    const key = `box|${JSON.stringify([resolved, ps, w, N.font, shownIn])}`;
    let lay = this.cache.get(key);
    if (!lay) {
      const inline = (x: number): InlineBox | null => {
        const f = fields?.get(x);
        if (f !== undefined) return { text: f };
        const m = maths?.get(x);
        return m ? { w: m.w, ascent: m.ascent, descent: m.descent } : figureRoom(t, sizes, x);
      };
      const frame: TextFrame = { runs: resolved, paras: ps, justify: 'left', wrap: Math.max(6, w - 2 * BOX_PAD.x), boxes: true, markers: listMarkers(ps), markerStyles: ps.map((x) => numberStyle(t, x)), font: N.font, inline };
      lay = this.laidText(frame, N.size, this.deps.measure);
      this.cache.set(key, lay);
    }
    this.used.add(key);
    return lay;
  }
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Where the text of each paragraph with borders or shading went, page by page and column by
 * column: from the top of its first line there to the bottom of its last (with the borders' room
 * above and below), and from its left indent to its right one.
 */
function paraSpans(lines: LaidLine[], pages: PageBox[], paras: ParaStyle[], bRoom: { above: number[]; below: number[] } | null): ParaSpan[] {
  const out: ParaSpan[] = [];
  for (const pg of pages) {
    let cur: ParaSpan | null = null;
    for (let i = pg.first; i < pg.end; i++) {
      const l = lines[i];
      const ps = paras[l.para];
      if (!ps?.border && !ps?.shade) { cur = null; continue; }
      const col = l.band ? Math.round(l.band[0]) : 0;
      const firstOfPara = lines[i - 1]?.para !== l.para;
      const lastOfPara = lines[i + 1]?.para !== l.para;
      const y1 = l.y - (l.above ?? l.ascent) - (firstOfPara ? bRoom?.above[l.para] ?? 0 : 0);
      const y2 = l.y + (l.below ?? l.descent) + (lastOfPara ? bRoom?.below[l.para] ?? 0 : 0);
      let left = Math.min(firstOfPara ? l.left - Math.max(0, ps.firstLine ?? 0) : l.left, l.marker?.x ?? Infinity);
      let right = (l.band?.[1] ?? pg.x + pg.w - pg.setup.right) - (ps.indentRight ?? 0);
      // (right to left: the start indent on the right, the end one on the left, the bullet at the right)
      if (ps.rtl) {
        const colLeft = l.band?.[0] ?? pg.x + pg.setup.left, colRight = l.band?.[1] ?? pg.x + pg.w - pg.setup.right;
        const startIn = (firstOfPara ? l.left - Math.max(0, ps.firstLine ?? 0) : l.left) - colLeft;
        left = colLeft + (ps.indentRight ?? 0);
        right = Math.max(colRight - startIn, l.marker ? l.marker.x + l.marker.w : -Infinity);
      }
      if (cur && cur.para === l.para && cur.col === col) { cur.y2 = y2; cur.x1 = Math.min(cur.x1, left); cur.x2 = Math.max(cur.x2, right); continue; }
      cur = { para: l.para, page: pg.index, col, y1, y2, x1: left, x2: right };
      out.push(cur);
    }
  }
  return out;
}

/** A paragraph's line moved onto its page: shifted across and down, with offsets in the whole text. */
function shiftLine(l: LaidLine, dx: number, dy: number, offset: number, para: number): LaidLine {
  return {
    ...l,
    para,
    start: l.start + offset,
    end: l.end + offset,
    y: l.y + dy,
    left: l.left + dx,
    x: l.x + dx,
    pieces: l.pieces.map((g) => ({ ...g, start: g.start + offset, x: g.x + dx })),
    marker: l.marker ? { ...l.marker, start: l.marker.start + offset, x: l.marker.x + dx } : undefined,
    ...(l.shade ? { shade: { ...l.shade, x1: l.shade.x1 + dx, x2: l.shade.x2 + dx } } : {}),
  };
}

/** Whether each line asked about holds one of the changes (both in text order, so one walk over the two). */
function changedLines(changes: Change[]): (l: LaidLine) => boolean {
  let k = 0, lastStart = -1;
  return (l) => {
    if (l.start < lastStart) k = 0;
    lastStart = l.start;
    while (k < changes.length && changes[k].end < l.start) k++;
    // a change ending at the line's start belongs to the line before (unless it is empty, a paragraph mark)
    const stop = l.end + (l.last ? 1 : 0);
    for (let j = k; j < changes.length && changes[j].start < stop; j++) {
      const c = changes[j];
      if (c.end > l.start || (c.start === c.end && c.start === l.start)) return true;
    }
    return false;
  };
}

/** Where a text box's text starts down the page: at its top, or a shape's in its middle (as PowerPoint puts it). */
export function boxTextTop(o: { geo?: string }, at: { y: number; h: number }, bl: TextLayout): number {
  const textH = bl.box.y2 - bl.box.y1;
  const top = o.geo ? at.y + Math.max(BOX_PAD.y, (at.h - textH) / 2) : at.y + BOX_PAD.y;
  return top - bl.box.y1;
}

/** The room a structure or picture in a text box or note takes in its line, with its frame's or shadow's (one said to float too: nothing floats in there); null for anything else. */
function figureRoom(t: Pick<DocText, 'objects'>, sizes: Map<number, { w: number; h: number }> | undefined, id: number): InlineBox | null {
  const o = t.objects[id], s = sizes?.get(id);
  if (!s || (o?.kind !== 'drawing' && o?.kind !== 'picture')) return null;
  const [l, tp, r, b] = lookExtent(lookOf(o));
  return { w: s.w + l + r, ascent: s.h + tp, descent: b };
}

/** The structures and pictures in a text box's or note's text, each where it sits when the box is at `at` (its top left corner and size on a page); none for anything else. */
export function boxObjects(t: Pick<DocText, 'objects'>, lay: Pick<DocLayout, 'boxes' | 'sizes' | 'notes'>, at: PlacedObject): PlacedObject[] {
  const o = t.objects[at.id];
  // (a note's lines are laid out in place)
  const bl = o?.kind === 'textbox' ? lay.boxes.get(at.id) : o?.kind === 'note' ? lay.notes.get(at.id)?.lay : undefined;
  if (!o || !bl) return [];
  const out: PlacedObject[] = [];
  const bx = o.kind === 'textbox' ? at.x + BOX_PAD.x : 0, by = o.kind === 'textbox' ? boxTextTop(o, at, bl) : 0;
  for (const l of bl.lines) for (const g of l.pieces) {
    const x = g.obj !== undefined && !g.hidden ? t.objects[g.obj] : undefined;
    const s = x?.kind === 'drawing' || x?.kind === 'picture' ? lay.sizes.get(g.obj!) : undefined;
    if (s) out.push({ id: g.obj!, page: at.page, x: bx + g.x + lookExtent(lookOf(x))[0], y: by + l.y - s.h, w: s.w, h: s.h, line: at.line, box: at.id });
  }
  return out;
}

/** The equations in a laid-out text (a footnote's): each with where its baseline starts, for drawing it there. */
export function mathsIn(lay: TextLayout, maths: Map<number, PlacedMath>): { m: PlacedMath; x: number; y: number }[] {
  const out: { m: PlacedMath; x: number; y: number }[] = [];
  for (const l of lay.lines) for (const g of l.pieces) {
    const m = g.obj !== undefined && !g.hidden ? maths.get(g.obj) : undefined;
    if (m) out.push({ m, x: g.x, y: l.y });
  }
  return out;
}

/** A text layout moved across and down (a text box's text, onto its page). */
export function movedLayout(lay: TextLayout, dx: number, dy: number): TextLayout {
  const b = lay.box;
  return { ...lay, lines: lay.lines.map((l) => shiftLine(l, dx, dy, 0, l.para)), box: { x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy } };
}

/** The paragraph style a place in the text has. */
export function paraStyleAt(t: DocText, para: number): ParaStyle {
  return fitParas(t.paras, paraCount(rt.plainText(t.runs)))[para] ?? {};
}
