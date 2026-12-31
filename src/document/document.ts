// A document (Document mode, as in Word): one long styled text, each paragraph with its own
// formatting, plus the named styles (Normal, Heading 1…), the page setup, the header and
// footer, and the figures, tables and fields that sit in the text. It is a RichText, so the
// text editing every other mode uses works on it, and it is plain data changed by making new
// copies, so Undo can put back any earlier state.
//
// Every paragraph and run holds its formatting in full (a Heading 1 paragraph's runs say
// bold, 13 pt). A named style is applied by changing the runs and paragraphs that look the
// way the style did into the way it looks now, so changing a style once changes the whole
// document, while anything formatted by hand (an italic word, a paragraph centred on its
// own) keeps its own look.

import type { TableStyleDef } from './table-styles';
import type { CommentThread } from './comments';
import type { Protection } from './protect';
import type { Contents, Justify, ParaBorders, ParaStyle, PictureFx, TableData, TextRun } from '../model';
import type { RichText } from '../text/editing';
import { DEFAULT_TAB, type Measure } from '../text/layout';
import { ACS_1996, type DocStyle } from '../style';
import * as rt from '../richtext';
import { cleanPara, fitParas, paraCount, paraRange, wholeParas } from '../text/paragraphs';
import { cleanBorders } from './para-borders';
import { citationTexts, type CiteStyle, type Reference } from './references';
import type { CiteFormat } from './cite-styles';
import type { BibLive, CiteLive, CiteManager } from './live-cites';
import type { ContentControl, KeptParts } from '../io/kept-parts';
import type { ChartBox } from '../sheet/chart-box';
import type { DocHyphenation } from '../text/hyphenate';
import { allHf, hfObjectIds } from './hf-bodies';
import { innerObjects, innerPlaces, MOST_WORDS, objectsInText, type PageOf } from './inner-objects';
import { fieldText, needsPages, SEQ_HIDDEN_TEXT, type DocProps, type FieldDoc, type FieldObj } from './fields';
import { pushAll } from '../io/min-max';

/** The character that stands for a figure, table or field in the text (Unicode's object replacement character). */
export const OBJECT_CHAR = '￼';

/** A named paragraph style: the look of its text and of its paragraphs. */
export interface NamedStyle {
  /** Word's style id (Normal, Heading1…), so files keep their styles. */
  id: string;
  /** The settings that stayed when the style it is based on changed them: its own, though that one comes to have the same. */
  own?: string[];
  /** The name shown (Heading 1). */
  name: string;
  font: string;
  size: number;
  bold: boolean;
  italic: boolean;
  color?: string;
  /** Word's theme colour and font for the style, as its file had them (JSON, io/docx-read.ts), written back while `color` and `font` are what they gave. */
  wth?: string;
  align: Justify;
  /** Space above and below, in points. */
  spaceBefore: number;
  spaceAfter: number;
  /** Line spacing as a multiple of single. */
  line: number;
  /** Left indent, and the first line's indent from it, in points. */
  indent: number;
  firstLine: number;
  /** Kept on the page with the next paragraph (headings). */
  keepNext: boolean;
  /** Its paragraphs' lines kept together on one page, and widow and orphan lines allowed (Word's settings, kept from its files). */
  keepLines?: boolean;
  noWidow?: boolean;
  /** Its paragraphs run right to left (Word's w:bidi in the style). */
  rtl?: boolean;
  /** The style a new paragraph gets after Enter at the end of one of these (Normal after a heading). */
  next?: string;
  /** A heading's level (1 to 9). */
  outline?: number;
  /** Lines round its paragraphs (Word's w:pBdr in the style), and the colour behind them (w:shd's fill). */
  border?: ParaBorders;
  shade?: string;
  /** Made by the person (Styles pane > New Style), so it can be deleted. */
  custom?: boolean;
  /** Word's character style linked to it (w:link: the same look for words, Quote Char for Quote), by its Word id, written back while that style is in the file. */
  link?: string;
  /**
   * The style it is based on in Word (w:basedOn), by id, where it isn't Normal: written back while
   * that style is one of these (each is written with all its settings). Its settings here are its own and those it inherits, all written.
   */
  basedOn?: string;
  /**
   * Word's numbering in the style (w:numPr: the file's list, by its w:numId, and the level), kept to
   * write back while that list is in the file. Its paragraphs are lists here as read; one that isn't
   * says so to Word (list 0).
   */
  wnum?: { num: string; ilvl?: number; /** Its indent and first line as read, where the list's level gives its paragraphs theirs (the style sets none with the numbering): not written while they are so. */ ind?: string };
}

/**
 * A character style (Emphasis, Strong…): a look for words rather than whole paragraphs. It sets
 * only what it gives; the rest comes from the paragraph. Text in it carries its id (TextRun.cstyle).
 */
export interface CharStyle {
  id: string;
  name: string;
  /** The settings that stayed when the style it is based on changed them (NamedStyle.own). */
  own?: string[];
  font?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** Its underline's kind in Word (dotted, wave...; TextRun.ukind), where it isn't single. */
  ukind?: string;
  color?: string;
  smallCaps?: boolean;
  allCaps?: boolean;
  strike?: boolean;
  /** Its strikethrough is a double one (TextRun.dstrike), while `strike` is on. */
  dstrike?: boolean;
  custom?: boolean;
  /** Word's theme colour and font for the style (see NamedStyle.wth). */
  wth?: string;
  /** The character style it is based on in Word (w:basedOn), by id: written back while that one is a style here. */
  basedOn?: string;
}

/** A watermark (Design > Watermark): words across every page, behind the text, as Word's text watermarks. */
export interface Watermark {
  text: string;
  font: string;
  color: string;
  /** Across the page corner to corner, or straight across. */
  layout: 'diagonal' | 'horizontal';
  /** Faded half way into the paper (Word's Semitransparent). */
  faded: boolean;
}

/** A line round every page (Design > Page Borders), as Word's box border. */
export interface PageBorder {
  style: 'single' | 'double' | 'dotted' | 'dashed' | 'thick';
  /** Its width, in points. */
  width: number;
  color: string;
  /** Measured from the edge of the paper or from the text (the margins), and how far from it, in points. */
  from: 'page' | 'text';
  space: number;
}

/** Word's watermark presets. */
export const WATERMARKS = ['CONFIDENTIAL', 'DRAFT', 'DO NOT COPY', 'SAMPLE', 'PRELIMINARY', 'NOT FOR DISTRIBUTION', 'ASAP', 'URGENT'];

export function defaultWatermark(text = 'DRAFT'): Watermark {
  return { text, font: 'Calibri', color: '#c0c0c0', layout: 'diagonal', faded: true };
}

/** Two page borders (or none) are the same. */
export function samePageBorder(a: PageBorder | null | undefined, b: PageBorder | null | undefined): boolean {
  if (!a || !b) return !a === !b;
  return a.style === b.style && a.width === b.width && a.color.toLowerCase() === b.color.toLowerCase() && a.from === b.from && a.space === b.space;
}

export function defaultPageBorder(): PageBorder {
  return { style: 'single', width: 0.5, color: '#000000', from: 'page', space: 24 };
}

/** A page as placed: its top left corner, size and setup (a laid-out page, or a page of a Word file). */
export interface PagePlace { x: number; top: number; w: number; h: number; setup: PageSetup }

/** The size and place of a watermark's words on a page: their font size, the middle of the margins, and how far they are turned. */
export function watermarkPlace(w: Watermark, p: PagePlace, measure: Measure): { size: number; cx: number; cy: number; angle: number; width: number } {
  const pg = p.setup;
  const tw = Math.max(36, p.w - pg.left - pg.right), th = Math.max(36, p.h - pg.top - pg.bottom);
  const k = Math.max(0.1, measure(w.text, 100, w.font, 'bold ') / 100);
  const diag = w.layout === 'diagonal';
  const size = diag ? (Math.min(tw, th) * Math.SQRT2) / (k + 1) : Math.min((tw * 0.95) / k, th / 2);
  return { size, cx: p.x + pg.left + tw / 2, cy: p.top + pg.top + th / 2, angle: diag ? -Math.PI / 4 : 0, width: size * k };
}

/** The rectangle a page border is drawn on (the middle of its line). */
export function borderRect(b: PageBorder, p: PagePlace): { x: number; y: number; w: number; h: number } {
  const pg = p.setup;
  const half = b.width / 2;
  if (b.from === 'text') {
    const x = p.x + pg.left - b.space - half, y = p.top + pg.top - b.space - half;
    return { x, y, w: p.w - pg.left - pg.right + 2 * (b.space + half), h: p.h - pg.top - pg.bottom + 2 * (b.space + half) };
  }
  return { x: p.x + b.space + half, y: p.top + b.space + half, w: p.w - 2 * (b.space + half), h: p.h - 2 * (b.space + half) };
}


/** Page size and margins, in points. */
export interface PageSetup {
  w: number;
  h: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** How far the header is from the top of the page, and the footer from the bottom. */
  header: number;
  footer: number;
  /** Columns of text (one when left out), and the space between them in points. */
  cols?: number;
  colGap?: number;
}

/** The space between columns unless set (Word's half inch). */
export const COL_GAP = 36;

/** The narrowest column (points). */
const MIN_COL = 36;
/** The number of columns and the width of each, for a page whose text is `textW` wide. */
export function columnsOf(page: PageSetup, textW: number): { n: number; gap: number; w: number } {
  const n = Math.max(1, Math.min(4, Math.round(page.cols ?? 1)));
  // (never so wide that the columns have no room left, as a damaged file can give)
  const gap = n > 1 ? Math.max(0, Math.min(page.colGap ?? COL_GAP, (textW - MIN_COL * n) / (n - 1))) : 0;
  return { n, gap, w: Math.max(MIN_COL, (textW - gap * (n - 1)) / n) };
}

export type NumberPlace = 'none' | 'footer-left' | 'footer-center' | 'footer-right' | 'header-left' | 'header-center' | 'header-right';

/** The header and footer: text at the left, centre and right, and where the page number goes. */
export interface HeaderFooter {
  header: [string, string, string];
  footer: [string, string, string];
  numbers: NumberPlace;
  /** Before each page number ("S" for S1, S2… in Supporting Information). */
  prefix: string;
  /** The first page's number. */
  start: number;
  /** Shown on the first page (often left off a cover or title page). */
  onFirst: boolean;
  /** Its plain text is as large as Normal's, as a Word file has it; without this it is 10 pt at most. */
  fullSize?: boolean;
  /** Different First Page (Word's titlePg): the section's first page has its own header and footer (`first`). */
  firstPage?: boolean;
  first?: HfZones;
  /** Different Odd & Even Pages: even pages have their own header and footer (`even`), the page number on the other side. */
  oddEven?: boolean;
  even?: HfZones;
  /** Headers and footers with more than plain text (pictures, tables, formatted text, fields): each in place of the plain text of its place. */
  bodies?: Partial<Record<HfKey, HfBody>>;
}

/** The plain text of a first or even page's header and footer: left, centre and right. */
export interface HfZones { header: [string, string, string]; footer: [string, string, string] }

/** Which header or footer: the usual one, the first page's, or even pages'. */
export type HfKey = 'header' | 'footer' | 'firstHeader' | 'firstFooter' | 'evenHeader' | 'evenFooter';

/** A header or footer as Word has it: paragraphs of formatted text, with fields, pictures and tables (objects in the document's objects). */
export interface HfBody { runs: TextRun[]; paras?: ParaStyle[] }

/** How a section starts: on a new page (Next Page), on the same page (Continuous), or on the next even or odd page. */
export type BreakKind = 'nextPage' | 'continuous' | 'evenPage' | 'oddPage';

/** How page numbers are written, by Word's names: 1, 2, 3; i, ii, iii; I, II, III; a, b, c; A, B, C. */
export type PageNumFormat = 'decimal' | 'lowerRoman' | 'upperRoman' | 'lowerLetter' | 'upperLetter';

/** Line numbers in the margin beside the text (Layout > Line Numbers), as in Word. */
export interface LineNumbers {
  /** The first number. */
  start: number;
  /** Show every nth number (1: every line; 5: 5, 10, 15…). Every line is still counted. */
  countBy: number;
  /** From the text to the numbers, in points (Word's Auto, a quarter inch, when left out). */
  distance?: number;
  /** Count from the start again on each page, in each section, or never. */
  restart: 'page' | 'section' | 'continuous';
}

/** Word's Auto distance from the text to the line numbers (a quarter inch). */
export const LINE_NUMBER_GAP = 18;

/**
 * A section break: the paragraph holding it starts a new section, with its own page setup,
 * header and footer, page numbering and line numbers (the first section's are the document's).
 */
export interface SectionBreak {
  kind: BreakKind;
  /** Its paper, margins and columns (the section before's when left out). */
  page?: PageSetup;
  /** Its own header and footer; left out, the section before's (Word's Link to Previous). */
  hf?: HeaderFooter;
  /**
   * Different First Page (Word's titlePg, which each section has for itself) of a section whose
   * header and footer are the section before's; left out (made before this was kept), as the
   * section before has it.
   */
  titlePg?: boolean;
  /**
   * The page number shown on its first page or not (Number the First Page), for a section whose
   * header and footer are the section before's; left out, as `titlePg` and the section before have it.
   */
  firstNumber?: boolean;
  /** Its own page border (Word's pgBorders, which each section has for itself), or null for none; left out, the document's. */
  pageBorder?: PageBorder | null;
  /** Page numbers start again here, from this; left out, they carry on from the section before. */
  restart?: number;
  /** How its page numbers are written (1, 2, 3 when left out). */
  format?: PageNumFormat;
  /** Its line numbers (none when left out). */
  lines?: LineNumbers;
}

/** A figure's or picture's frame and shadow (Word's Picture Format). */
/**
 * Cropping (fractions of the picture cut from each side) and color changes (Recolor, brightness,
 * contrast, transparency) Word made to a structure's picture, with a print of the structure and
 * the picture's size as they were (when either changes here, the picture is drawn afresh and
 * they no longer fit it).
 */
export interface WordLook {
  crop?: { l: number; t: number; r: number; b: number };
  fx?: PictureFx;
  print: string;
  w: number;
  h: number;
}

/** A print of a structure's drawing, to tell whether it changed since Word cropped or recolored its picture. */
export const contentsPrint = (c: Contents): string => {
  const text = JSON.stringify(c, (_k, v: unknown) => (typeof v === 'number' ? +v.toFixed(3) : v));
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length}|${h.toString(36)}`;
};

export interface FigureLook {
  /** A line round it, this many points wide, in `frameColor` (black when not set). */
  frame?: number;
  frameColor?: string;
  /** A shadow down and to the right (the figure then gets a white background, so the shadow is a box's). */
  shadow?: 'soft' | 'hard';
}

/** The two shadows: how far down and right, how blurred and how dark, in points. */
export const SHADOWS: Record<'soft' | 'hard', { off: number; blur: number; alpha: number }> = {
  soft: { off: 3, blur: 6, alpha: 0.35 },
  hard: { off: 3, blur: 0, alpha: 0.5 },
};

/** How far a frame and shadow reach outside a figure's box: left, top, right, bottom, in points. */
export function lookExtent(look: FigureLook | undefined): [number, number, number, number] {
  const f = (look?.frame ?? 0) / 2;
  const s = look?.shadow ? SHADOWS[look.shadow] : null;
  const r = s ? s.off + s.blur : 0;
  return [f, f, Math.max(f, r), Math.max(f, r)];
}

/**
 * How text goes round a figure taken out of the line (Word's Wrap Text): beside it on its wider
 * side (square), above and below only (top and bottom), or not at all, with the figure behind or
 * in front of the text.
 */
export type WrapKind = 'square' | 'topBottom' | 'behind' | 'front';

/**
 * A figure placed on the page instead of in a line. Its character stays in the text where it is
 * anchored (its paragraph). `x` is from the left margin (or the page's edge), `y` from the top of
 * the anchor paragraph (or of the margin, or the page), in points.
 */
/** A figure's name and hidden mark in Word's Selection Pane (wp:docPr name and hidden, ECMA-376 Part 1 §20.4.2.5). */
export interface WordPane { name?: string; hidden?: boolean }

export interface Float {
  wrap: WrapKind;
  /**
   * Which side of a figure wrapped square the text goes (Word's wrapText): only at its left or
   * its right, or both sides; left out, the wider side (Word's "largest"). Text on both sides is
   * laid out here on the wider side.
   */
  side?: 'bothSides' | 'left' | 'right';
  x: number;
  y: number;
  xFrom?: 'margin' | 'page';
  yFrom?: 'para' | 'margin' | 'page';
  /**
   * Lined up at the left, in the middle or at the right of the margins (or of the page, with
   * `xFrom`) instead of at `x`, whatever its width (Word's horizontal Alignment); `x` keeps where
   * that put it.
   */
  align?: 'left' | 'center' | 'right';
  /** Room kept between the figure and the text round it, in points (Word's is 0.13 in). */
  gap?: number;
  /**
   * The room above, below and at the right instead, where it isn't `gap` (Word keeps each side's
   * distance from text; its own figures keep none above and below).
   */
  gapTop?: number;
  gapBottom?: number;
  gapRight?: number;
  /** Which is drawn over which (Bring Forward, Send Backward): higher on top; unset, in the order of the text. */
  z?: number;
  /** Figures grouped together (Arrange > Group) share a number, and move together. */
  group?: number;
  /** Its name in the Selection Pane (unset: "Picture 3", "Text Box 2"). */
  name?: string;
  /** Hidden from the page in the Selection Pane (still in the document). */
  hidden?: boolean;
  /**
   * In line with text in Word (a shape or text box read so, shown here on its own line): written
   * back so while it is still where it was put (at 0, 0, top and bottom wrap).
   */
  inline?: boolean;
  /**
   * A picture over or behind the text whose `y` is past its page's bottom is on the page that far on, as ink and
   * drawings are: so a drawing comes back from an OpenDocument file (Word keeps such a picture on its own page).
   */
  past?: boolean;
  /**
   * Room Word's own effects take round the figure (a border or shadow Word drew, wp:effectExtent),
   * beyond what its look here takes, in points: text keeps clear of it too, as in Word.
   */
  effect?: { l: number; t: number; r: number; b: number };
}

/** The room text keeps from a floating figure unless set (Word's 0.13 inch). */
export const FLOAT_GAP = 9;

/** The room a floating figure keeps from the text round it on each side, in points. */
export function floatGaps(fl: Float): { t: number; b: number; l: number; r: number } {
  const g = fl.gap ?? FLOAT_GAP;
  return { t: fl.gapTop ?? g, b: fl.gapBottom ?? g, l: g, r: fl.gapRight ?? g };
}

/** A text box's inner margins, in points (Word's: 0.1 in at the sides, 0.05 in above and below). */
export const BOX_PAD = { x: 7.2, y: 3.6 };

/** Nothing drawn (a figure waiting for its structures). */
export function emptyContents(c: Contents): boolean {
  return !c.atoms.length && !c.bonds.length && !c.arrows.length && !c.shapes.length && !c.captions.length;
}

/** A figure's area in its drawing's own points (x, y its top left). */
export interface FigureFrame { x: number; y: number; w: number; h: number }

/**
 * A drawing's own size in points: its figure's area when it has one, else what its structures
 * take up (`natural`, worked out only when needed).
 */
export function drawingOwnSize(o: { frame?: FigureFrame }, natural: () => { w: number; h: number }): { w: number; h: number } {
  return o.frame ? { w: o.frame.w, h: o.frame.h } : natural();
}

/** A figure's, picture's or text box's frame and shadow (none for other objects). */
export function lookOf(o: DocObject | undefined): FigureLook | undefined {
  return o && (o.kind === 'drawing' || o.kind === 'picture' || o.kind === 'textbox') ? o.look : undefined;
}

/** Where a figure, picture or text box floats on the page (none when it sits in its line). */
/**
 * A picture or drawing put in the line or made to float (Position, In Line with Text): its name
 * and hidden mark in Word's Selection Pane go with it, from its float to its wordPr or back.
 */
export function withFloat(o: DocObject, float: Float | undefined): DocObject {
  if (o.kind !== 'picture' && o.kind !== 'drawing') return { ...o, float } as DocObject;
  const was: WordPane = o.float ? { name: o.float.name, hidden: o.float.hidden } : { ...o.wordPr };
  const pane: WordPane = { ...(was.name ? { name: was.name } : {}), ...(was.hidden ? { hidden: true } : {}) };
  const { wordPr: _w, float: _f, ...rest } = o;
  if (float) {
    const { name: _n, hidden: _h, ...fl } = float;
    return { ...rest, float: { ...fl, ...pane } } as DocObject;
  }
  return { ...rest, ...(Object.keys(pane).length ? { wordPr: pane } : {}) } as DocObject;
}

export function floatOf(o: DocObject | undefined): Float | undefined {
  return o && (o.kind === 'drawing' || o.kind === 'picture' || o.kind === 'textbox') ? o.float : undefined;
}

/** Something that sits in the text in place of one character. */
/**
 * Another program's file kept whole in the document, shown as its picture (Insert > Document > Object, or
 * an object in a Word file): double-clicking it opens the file in its program.
 */
/**
 * Make Editable: the picture a structure was made from (a picture of a structure pasted from
 * another program), kept with it so the two can be compared and the picture put back.
 */
export type FromPictureRead = { box?: { x: number; y: number; w: number; h: number } } & (
  | { graph: { symbols: string[]; coords: [number, number][]; edges: number[][]; confidence: number }; frame: { x: number; y: number; w: number; h: number } }
  | { molblock: string });

export interface FromPicture {
  /** The picture as it was: its object whole (size, place on the page, look, cropping). */
  picture: Extract<DocObject, { kind: 'picture' }>;
  /** Where the whole picture lies in the structure's points (it is shown over the structure there to compare). */
  at: { x: number; y: number; w: number; h: number };
  /** Drawn to look like the picture, or in the document's style. */
  style: 'match' | 'default';
  /** How the picture was drawn, as measured (points): kept to say so, and to change style without reading it again. */
  look?: { bondLength: number; lineWidth: number | null; labelSize: number | null; preset?: string };
  /**
   * What the reader read, one entry for each structure: the whole picture (no `box`), or each
   * drawing of a scheme read on its own (`box`, in the pixels read). Its atoms and their places
   * (the reader on this computer), or a molfile (an AI model). `px` is the size of the pixels read.
   */
  parts?: FromPictureRead[];
  px?: { w: number; h: number };
  /** The text read in the rest of the picture (a scheme's reagents, conditions, compound numbers): each line's words with their boxes and how sure (0 to 100), and its baseline, in the pixels read. */
  texts?: { words: { t: string; box: [number, number, number, number]; c: number }[]; base: number }[];
  /** Tracing: the picture shown faintly on the structure, where it was, while it is drawn (Convert to Figure, or a structure made editable). */
  trace?: TraceLook;
}

/** How the picture is shown to trace over: on or off, how strongly (0 to 1), and in what color. */
export interface TraceLook {
  on: boolean;
  opacity: number;
  tint: TraceTint;
}
export type TraceTint = 'original' | 'gray' | 'blue' | 'red';
/** Tracing as it starts: off, at 35% in gray. */
export const TRACE_START: TraceLook = { on: false, opacity: 0.35, tint: 'gray' };
/** Tracing as kept, or as it starts. */
export const traceOf = (fp: FromPicture): TraceLook => ({ ...TRACE_START, ...fp.trace });

export interface Embedded {
  /** The program's name for the kind of object, as Word records it (Excel.Sheet.12, Package). */
  prog: string;
  /** Kept as Word keeps it: an OLE compound file, or an Office file as a part of its own. */
  part: 'ole' | 'package';
  /** The part's extension in a Word file (bin, xlsx, docx, pptx). */
  ext: string;
  /** The part's bytes, as a data URL. */
  data: string;
  /** The name of the file it was made from, when known. */
  name?: string;
  /** Shown as an icon with its name, rather than its contents. */
  icon?: boolean;
}

/** How one level of a table of contents looked in Word (its last update's own formatting). */
export interface TocLook { font?: string; size?: number; bold?: boolean; italic?: boolean }

export type DocObject =
  /** A structure, scheme or table: a drawing, edited with the drawing tools. `scale` 1 is the drawing's own size. */
  | { kind: 'drawing'; contents: Contents; scale?: number; look?: FigureLook; float?: Float; /** In line with text: its name and hidden mark in Word's Selection Pane (a floating one keeps them on its float), saved back to Word; it is shown here. */ wordPr?: WordPane; alt?: string; /** A figure: a set area of the page (in the drawing's points) its structures are drawn in, sized by it rather than by them, so drawing inside it never moves the text round it. Never drawn when printed. */ frame?: FigureFrame; /** Turned and flipped, as a picture (Arrange > Rotate). */ rot?: number; flipH?: boolean; flipV?: boolean; /** A Chem4Word structure: its id in the file's CML part, and a fingerprint of the drawing as read (changed = the CML is written afresh). */ c4w?: { guid: string; sig: string }; /** Saved as a ChemDraw object, by this program name (ChemDraw.Document.6.0): one that came from a ChemDraw object stays one, to open in ChemDraw from Word. */ ole?: string; /** Cropping and color changes Word made to its picture: not shown here, saved back to Word while the structure is as read. */ wordLook?: WordLook; /** Made from a picture (Make Editable): the picture, kept to compare with and to go back to. */ fromPicture?: FromPicture }
  /**
   * A picture: its own size is w × h points (`px` its pixels); `scale` 1 is that size. A chart
   * (Insert > Chart) is a picture with its chart and data: drawn from them, saved as Word's chart.
   * `crop` cuts parts off (fractions of the whole image from each side; w × h is the part left),
   * and `fx` is its Picture Format settings (corrections, colour, background, shape). An
   * embedded object (Insert > Document > Object) is a picture with another program's file in `embed`. `alt` is
   * its alt text (a structure without it is described by its SMILES).
   */
  | { kind: 'picture'; src: string; w: number; h: number; px?: { w: number; h: number }; scale?: number; look?: FigureLook; float?: Float; /** In line with text: its name and hidden mark in Word's Selection Pane (a floating one keeps them on its float), saved back to Word; it is shown here. */ wordPr?: WordPane; chart?: ChartBox; crop?: { l: number; t: number; r: number; b: number }; fx?: PictureFx; embed?: Embedded; alt?: string; /** Turned clockwise about its middle, in degrees, and flipped (Arrange > Rotate). */ rot?: number; flipH?: boolean; flipV?: boolean }
  /**
   * A text box: text of its own (typed into in place), `w` wide; it grows to fit its text, and is
   * at least `h` tall when that is set. Always placed on the page. `fill` is its background.
   */
  | { kind: 'textbox'; runs: TextRun[]; paras?: ParaStyle[]; w: number; h?: number; fill?: string; look?: FigureLook; float: Float; /** Word's gradient fill as the file had it (its a:gradFill), shown as `fill` (its first colour) and written back while that is unchanged. */ wfill?: string; /** A shape (Insert > Shapes): the library's outline (design/geo.ts) instead of a plain box, `w` × `h` (it doesn't grow down), its text in the middle; a click picks it and drags it, typing or a double-click goes into its text, as in PowerPoint. */ geo?: string; /** A line of ink's transparency, 0 to 1 (its `geo` holds its points: ink-objects.ts). */ clear?: number; /** The pen it was drawn with, where its transparency doesn't say it (design/ink.ts, pagePenOf). */ pen?: 'pen' | 'highlighter' }
  /**
   * A table in the text, typed into in place as in Word: its own paragraph, cells of text that
   * can hold structures and pictures (objects of the document, like those in the text), and
   * grid lines, the ACS rules, or none.
   */
  | { kind: 'table'; table: TableData }
  /** A caption's number (Figure 1, Scheme 2): it counts the captions of its name. */
  | {
    kind: 'seq'; name: string; /** A compound number's compounds in the linked SI: by the letter typed after the number ('' for none), the compound's id in the SI project. */ si?: Record<string, string>;
    /**
     * A SEQ field from Word kept as Word had it, its number not this program's own: its switches
     * (\c, \r 7, \* ROMAN…) and the text Word showed (`text`, shown as it is). It still counts in
     * its sequence, as in Word (seqStep), so the numbers after it stay Word's.
     */
    switches?: string; text?: string;
    /**
     * Counted but shown as nothing (a \h field, or one whose result is hidden text): `text` is still the number Word cached
     * for it, which a \s or \r after it reads, and what is drawn is a zero width space (SEQ_HIDDEN_TEXT).
     */
    hidden?: boolean;
  }
  /** A reference to a caption ("see Figure 2"), which follows its number. */
  | { kind: 'ref'; target: number }
  /** A citation of references in the document's list (by their ids): numbers in order of first citation. */
  | { kind: 'cite'; refs: string[]; live?: CiteLive }
  /** The bibliography: the references cited, in citation order, in the citation style (a block of its own). */
  | { kind: 'bib'; /** Kept by Zotero, citing live through it: its field's code and entries. */ live?: BibLive }
  /** A table of contents: the headings down to `levels` (1 to 3) deep with their page numbers (a block of its own). */
  | { kind: 'toc'; levels: number; /** From a Word file: how its entries looked there, level by level (index 0 for level 1), which wins over the TOC 1 to 3 styles until Word updates the table. */ look?: (TocLook | null)[]; /** Its lines are not links to their headings (Word's TOC field without \\h). */ noLinks?: boolean }
  /**
   * A table of figures: the captions of one label (Figure, Scheme, Table, Chart), or of all of
   * them when `name` is '', with their page numbers (a block of its own, like the contents).
   */
  | { kind: 'tof'; name: string }
  /**
   * A footnote (or, with `end`, an endnote): its number in the text, and its own text, typed into
   * in place at the bottom of the page (or at the end of the document), as in Word.
   */
  | { kind: 'note'; end?: boolean; runs: TextRun[]; paras?: ParaStyle[]; /** From a Word file: what came between its number and its text, when not the one space Word puts there ('' for nothing, a tab). */ lead?: string; /** From a Word file: the note's own mark (Custom mark: *), shown in place of a number; the note isn't counted. */ mark?: string }
  /** An equation, typed as LaTeX and shown laid out as maths (see math.ts); a Word equation in .docx files. */
  | { kind: 'math'; tex: string; /** Changed with Track Changes by several people (or at several times): each of its math runs' own change, in the order its runs are written to Word (an empty one takes its run's), so each keeps its own author and time. */ revs?: string[] }
  /** A field: the date, a document property, the file's name, a page number, a bookmark's text or page (see fields.ts). */
  | FieldObj
  /**
   * An index (References > Insert Index): the entries marked with Mark Entry, A to Z, each with
   * its page numbers (a block of its own, like the contents). `cols` is how many columns it is
   * set in (its own section's), `right` puts the page numbers at the right after dots, and
   * `letters` puts a letter over each part (A, B, C). `sep` is what stands between an entry and its
   * page numbers where Word had something else than a comma there (INDEX \e " - ").
   */
  | { kind: 'index'; cols?: number; right?: boolean; letters?: boolean; /** What stands before the page numbers where that isn't a comma ('' for nothing). */ sep?: string; /** What stands between two page numbers where that isn't a comma. */ between?: string }
  /**
   * A table of authorities (References > Insert Table of Authorities): the citations marked with
   * Mark Citation in one category (Cases, Statutes…; 0 for every category, each under its
   * heading), with their pages after dots, or "passim" for those on five pages or more.
   */
  | { kind: 'toa'; cat: number; passim?: boolean }
  /**
   * A form field (Word's legacy form fields): a box to type into, a check box or a drop-down
   * list, filled in by whoever has the document, also when it is protected for filling in forms
   * (Review > Restrict Editing). `name` is its name in Word (Text1, Check1, Dropdown1).
   */
  | { kind: 'form'; type: FormType; name?: string; value?: string; checked?: boolean; items?: string[]; help?: string }
  /**
   * Something of the linked SI project (`DocText.siLink`, see si/manuscript.ts): a compound's ID
   * (`id`, by the compound's id in the project), a table's, figure's or scheme's label (`label`,
   * "Table S1") or the SI page a compound or label is on (`page`, "S6"). `text` is what it showed
   * when last brought up to date from the SI, so it shows the same with the SI closed.
   */
  | { kind: 'si'; what: SiFieldWhat; key: string; text: string };

/** What an SI field shows: a compound's ID, a label, or the SI page something is on. */
export type SiFieldWhat = 'id' | 'label' | 'page';

/** The SI project a manuscript is linked to: its folder, and its title when linked (to name it while it is closed). */
export interface SiLink { path: string; title: string }

/** A form field's kind: a text box, a check box or a drop-down list. */
export type FormType = 'text' | 'check' | 'drop';

export interface DocText extends RichText {
  styles: Record<string, NamedStyle>;
  /** The language the text is spell-checked in (Word's default w:lang), when not US English. */
  lang?: string;
  page: PageSetup;
  hf: HeaderFooter;
  objects: Record<number, DocObject>;
  /** How structures are drawn (bond length, line widths, label fonts). */
  drawingStyle: DocStyle;
  /** The document's references (References > Manage References), cited or not. */
  references?: Reference[];
  /** How citations and the bibliography are printed (when not chosen, the person's own style: ACS unless changed). */
  citeStyle?: CiteStyle;
  /** Details of that style changed for this document (References > Manage References > Style Options). */
  citeOptions?: Partial<CiteFormat>;
  /**
   * The reference manager whose fields citations are saved as in Word files (Zotero, Mendeley,
   * EndNote: see live-cites.ts), so it can go on managing them; our own fields when not set.
   */
  citeManager?: CiteManager;
  /** Zotero's document preferences as the file had them (its style and settings), saved back with it. */
  zoteroPrefs?: string;
  /** The citations struck through when Zotero last set the others, and not given to it: not counted in the numbers while struck through. */
  zoteroUnlisted?: number[];
  /** Changes are being tracked (Review > Track Changes): edits are marked, not made outright. */
  track?: boolean;
  /** Don't Ask for This File on the Convert to Figures offer: opening this document doesn't offer to make its structures figures. */
  noFigureOffer?: boolean;
  /** Comments (Review > New Comment), by id; the text they are on carries the id (see comments.ts). */
  comments?: Record<number, CommentThread>;
  /** How footnotes and endnotes are numbered (1, 2, 3 and i, ii, iii unless chosen). */
  notes?: NoteFormats;
  /** How the first section's page numbers are written (1, 2, 3 unless chosen; later sections have their own). */
  numFormat?: PageNumFormat;
  /** The first section's line numbers (none unless chosen). */
  lineNumbers?: LineNumbers;
  /** Character styles changed or made here (the standard ones are used where none is given; see charStylesOf). */
  charStyles?: Record<string, CharStyle>;
  /** Design > Watermark, Page Color and Page Borders. */
  watermark?: Watermark;
  pageColor?: string;
  pageBorder?: PageBorder;
  /** Table styles read from a Word file that aren't built in, by style id (see table-styles). */
  tableStyles?: Record<string, TableStyleDef>;
  /** The document's properties: title, author and the rest (File > Properties), shown by fields and cover pages. */
  props?: DocProps;
  /** Layout > Hyphenation: words broken at the ends of lines (settings.xml's autoHyphenation and its options). */
  hyphen?: DocHyphenation;
  /**
   * How far apart the default tab stops are, in points (Paragraph > Tabs > Default tab stops;
   * settings.xml's w:defaultTabStop): tabs after a paragraph's own stops go to the next multiple
   * of it. Word's 0.5 in (36 pt) when not set.
   */
  defaultTab?: number;
  /** Review > Restrict Editing: what can still be changed, and the password that stops it (see protect.ts). */
  protect?: Protection;
  /** Design > Document Formatting: the theme, style set and paragraph spacing chosen (by name; see themes.ts). */
  design?: DocDesign;
  /**
   * Other programs' content controls (Chem4Word's structures, a template's fields), by id: the
   * runs and paragraphs inside carry the id (`cc`), and the control goes back round them on saving.
   */
  controls?: Record<string, ContentControl>;
  /** Other programs' data in the file that nothing here uses (custom XML, custom properties, add-in settings), saved back as it was. */
  kept?: KeptParts;
  /** The SI project this manuscript is linked to (References ▸ Linked SI): its compounds' IDs and labels show here. */
  siLink?: SiLink;
}

/** What Design has set: names of the choices made (kept with the document, so the galleries show them). */
export interface DocDesign { theme?: string; fonts?: string; colors?: string; styleSet?: string; spacing?: string }

/** How footnotes or endnotes are numbered, by Word's names: 1, 2, 3; i, ii, iii; a, b, c; *, †, ‡ (chicago). */
export type NoteFormat = 'decimal' | 'lowerRoman' | 'upperRoman' | 'lowerLetter' | 'upperLetter' | 'chicago';

export interface NoteFormats { foot?: NoteFormat; end?: NoteFormat }

/** Word's own numbering: footnotes 1, 2, 3 and endnotes i, ii, iii. */
export const FOOT_FORMAT: NoteFormat = 'decimal';
export const END_FORMAT: NoteFormat = 'lowerRoman';

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const CHICAGO = ['*', '†', '‡', '§'];

/** The `n`th note's mark (from 1) in a numbering format: 3, iii, c, ‡ (then **, ††… as Word goes on). */
export function noteLabel(n: number, fmt: NoteFormat): string {
  // (no mark for a number that is none, NaN or Infinity, as romanId and letterId give none)
  if (!Number.isFinite(n)) return '';
  n = Math.max(1, Math.floor(n));
  // (a number read from a file, such as a section's first page number, can be any size: past what Roman numerals
  // reach, or where letters or symbols would repeat more than 100 times, it is written in digits, as formatNumber does)
  if (n > 3999 && (fmt === 'lowerRoman' || fmt === 'upperRoman')) return String(n);
  if (n > 26 * 100 && (fmt === 'lowerLetter' || fmt === 'upperLetter')) return String(n);
  if (n > 4 * 100 && fmt === 'chicago') return String(n);
  switch (fmt) {
    case 'lowerRoman': case 'upperRoman': {
      let out = '', v = n;
      for (const [k, s] of ROMAN) while (v >= k) { out += s; v -= k; } // bounded: n ≤ 3,999 (checked above)
      return fmt === 'upperRoman' ? out.toUpperCase() : out;
    }
    case 'lowerLetter': case 'upperLetter': {
      // a, b … z, then aa, bb … (Word's way)
      const ch = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1);
      return fmt === 'upperLetter' ? ch.toUpperCase() : ch;
    }
    case 'chicago': return CHICAGO[(n - 1) % 4].repeat(Math.floor((n - 1) / 4) + 1);
    default: return String(n);
  }
}

/** The style of footnote and endnote text: the document's Footnote Text style, or Normal a point smaller, single spaced, with no space round paragraphs. */
export function noteStyle(t: Pick<DocText, 'styles'>): NamedStyle {
  const own = t.styles.FootnoteText;
  if (own) return own;
  const N = styleOf(t, undefined);
  return { ...N, id: 'FootnoteText', name: 'Footnote Text', size: Math.max(6, N.size - 1), align: 'left', spaceBefore: 0, spaceAfter: 0, line: 1, indent: 0, firstLine: 0, keepNext: false, next: undefined, outline: undefined, border: undefined, shade: undefined, link: undefined, basedOn: undefined, wnum: undefined };
}

// ---------------------------------------------------------------- defaults

/** Paper sizes in points. */
/** The least and the most width and height of a page, in points (0.1 in and 22 in, Word's own limits). */
export const MIN_PAPER = 7.2, MAX_PAPER = 1584;
/** The largest page side read from a file, in points: 3 m, wider than any poster paper. A file's page past MAX_PAPER (a poster) is shown as it is; a damaged file can give any number. */
export const MOST_PAPER = 8504;
/** The largest font size read from a file, in points: Word's own largest. */
export const MOST_SIZE = 1638;

/** The least width and height of the text on a page: what the layout uses when the margins leave less. */
export const MIN_TEXT = 36;

/**
 * Whether a page's new paper, margins and columns leave room for its text (each column of it), with
 * its header and footer on the page. One that had less before (a file made elsewhere) can still be
 * changed, as long as it doesn't get worse.
 */
export function pageFits(was: PageSetup, now: PageSetup): boolean {
  return pageRefusal(was, now) === null;
}

/** Why pageFits refuses a page, to be shown; null when it doesn't. */
export function pageRefusal(was: PageSetup, now: PageSetup): string | null {
  const room = (p: PageSetup): number[] => {
    const n = Math.max(1, Math.min(4, Math.round(p.cols ?? 1)));
    const gaps = n > 1 ? Math.max(0, p.colGap ?? COL_GAP) * (n - 1) : 0;
    return [(p.w - p.left - p.right - gaps) / n - MIN_TEXT, p.h - p.top - p.bottom - MIN_TEXT, p.h - p.header, p.h - p.footer];
  };
  const a = room(was), b = room(now);
  const bad = b.findIndex((x, i) => x < Math.min(0, a[i]) - 0.01);
  return bad < 0 ? null : bad < 2 ? PAGE_NO_ROOM : HF_OFF_PAGE;
}

/** Said when Page Setup refuses a page its header or footer would be off. */
export const HF_OFF_PAGE = 'These settings put the header or footer off the page: its distance from the edge can be no more than the height of the page.';

/** Said when Page Setup refuses a page with no room for its text. */
export const PAGE_NO_ROOM = 'These settings leave no room for the text: leave at least 0.5 in (1.27 cm) between the margins, and for each column.';

export const LETTER = { w: 612, h: 792 };
export const A4 = { w: 595.3, h: 841.9 };
export const INCH = 72;
export const CM = 72 / 2.54;

const FONT = 'Times New Roman';

/** Headings 4 to 9: size, bold and italic, each a little quieter than the one above. */
const LOWER_HEADINGS: [number, boolean, boolean][] = [[11, false, true], [11, false, false], [10.5, false, true], [10.5, false, false], [10, false, true], [10, false, false]];

/**
 * The standard styles, as in a journal's Supporting Information (taken from SI Assistant's ACS
 * style): Times New Roman 11 pt, justified, headings in bold, captions 10 pt. All can be changed.
 */
export function defaultStyles(): Record<string, NamedStyle> {
  const base = { font: FONT, bold: false, italic: false, indent: 0, firstLine: 0, line: 1, keepNext: false };
  const list: NamedStyle[] = [
    { ...base, id: 'Normal', name: 'Normal', size: 11, align: 'justify', spaceBefore: 0, spaceAfter: 8 },
    { ...base, id: 'Title', name: 'Title', size: 16, bold: true, align: 'center', spaceBefore: 0, spaceAfter: 12, next: 'Normal' },
    { ...base, id: 'Heading1', name: 'Heading 1', size: 13, bold: true, align: 'left', spaceBefore: 18, spaceAfter: 8, keepNext: true, next: 'Normal', outline: 1 },
    { ...base, id: 'Heading2', name: 'Heading 2', size: 11.5, bold: true, align: 'left', spaceBefore: 12, spaceAfter: 6, keepNext: true, next: 'Normal', outline: 2 },
    { ...base, id: 'Heading3', name: 'Heading 3', size: 11, bold: true, italic: true, align: 'left', spaceBefore: 10, spaceAfter: 4, keepNext: true, next: 'Normal', outline: 3 },
    ...LOWER_HEADINGS.map(([size, bold, italic], i) => ({ ...base, id: `Heading${i + 4}`, name: `Heading ${i + 4}`, size, bold, italic, align: 'left' as const, spaceBefore: 8, spaceAfter: 4, keepNext: true, next: 'Normal', outline: i + 4 })),
    { ...base, id: 'Caption', name: 'Caption', size: 10, align: 'justify', spaceBefore: 4, spaceAfter: 12, next: 'Normal' },
  ];
  return Object.fromEntries(list.map((s) => [s.id, s]));
}

export function defaultPage(): PageSetup {
  return { ...LETTER, top: INCH, bottom: INCH, left: INCH, right: INCH, header: 0.5 * INCH, footer: 0.5 * INCH };
}

/**
 * A page read from a file, with the usual margins in place of ones that meet or cross on its paper, as a damaged file can give (less of
 * them on paper too small for those). Margins that leave little room, but some, stay as the file has them.
 */
export function roomyPage(p: PageSetup): PageSetup {
  const d = defaultPage(), out = { ...p };
  // (paper too small to lay out on, on either side: the usual paper as a whole)
  if (p.w < MIN_PAPER || p.h < MIN_PAPER) { out.w = d.w; out.h = d.h; }
  if (out.left + out.right >= out.w) out.left = out.right = Math.min(d.left, out.w / 4);
  if (out.top + out.bottom >= out.h) {
    out.top = out.bottom = Math.min(d.top, out.h / 4);
    // (the header and footer stay within them, as the usual page has them)
    out.header = Math.min(out.header, out.top / 2);
    out.footer = Math.min(out.footer, out.bottom / 2);
  }
  // (a header or footer that would start off the paper: at the usual distance)
  if (out.header >= out.h) out.header = d.header;
  if (out.footer >= out.h) out.footer = d.footer;
  return out;
}

export function defaultHeaderFooter(): HeaderFooter {
  return { header: ['', '', ''], footer: ['', '', ''], numbers: 'footer-center', prefix: '', start: 1, onFirst: true };
}

/** A new, empty document. */
export function newDocument(): DocText {
  const styles = defaultStyles();
  return {
    runs: [],
    paras: [paraFromStyle(styles.Normal, {})],
    justify: 'left',
    styles,
    page: defaultPage(),
    hf: defaultHeaderFooter(),
    objects: {},
    drawingStyle: { ...ACS_1996 },
  };
}

// ---------------------------------------------------------------- styles

/** The named style of a paragraph (Normal when it names none, or one the document doesn't have). */
/**
 * How a paragraph's list number is set, as Word sets it: in its paragraph style's bold and italic,
 * unless the paragraph gives the number its own ('bold ', 'italic bold ', '' as layouts write them).
 */
export function numberStyle(t: Pick<DocText, 'styles'>, p: ParaStyle | undefined): string {
  if (p?.list !== 'number') return '';
  const st = styleOf(t, p);
  const bold = p.numLook?.bold ?? !!st.bold, italic = p.numLook?.italic ?? !!st.italic;
  return `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}`;
}

export function styleOf(t: Pick<DocText, 'styles'>, p: ParaStyle | undefined): NamedStyle {
  return t.styles[p?.style ?? 'Normal'] ?? t.styles.Normal ?? defaultStyles().Normal;
}

/** The text formatting a style gives. */
export function runStyleOf(s: NamedStyle): rt.RunStyle {
  return rt.cleanStyle({ font: s.font, size: s.size, bold: s.bold, italic: s.italic, color: s.color });
}

/** Word's kept settings that say which of the file's lists a list paragraph is in (io/docx-read.ts, docx-write.ts). */
const LIST_WPX = ['num', 'nk', 'nl', 'ni', 'nv', 'nr', 'nd'];

/**
 * Of a paragraph's kept Word settings (ParaStyle.wpx), only those naming its list: the rest are
 * its own formatting (contextual spacing, an outline level, text direction...), which a style
 * applied or Clear All Formatting replaces.
 */
const listWpx = (wpx: string | undefined): string | undefined => wpxPart(wpx, true);
/** The rest of them: for text put in another document, whose lists are its own. */
export const withoutListWpx = (wpx: string | undefined): string | undefined => wpxPart(wpx, false);

function wpxPart(wpx: string | undefined, list: boolean): string | undefined {
  if (!wpx) return undefined;
  let raw: Record<string, string>;
  try { raw = JSON.parse(wpx) as Record<string, string>; } catch { return undefined; }
  const kept = Object.fromEntries(Object.entries(raw).filter(([k]) => LIST_WPX.includes(k) === list));
  return Object.keys(kept).length ? JSON.stringify(kept) : undefined;
}

/** A paragraph in a style: the style's spacing, indents and alignment, keeping its list, level and page break. */
export function paraFromStyle(s: NamedStyle, keep: ParaStyle, was?: NamedStyle): ParaStyle {
  // (lines and shading the paragraph had from its old style give way to the new style's; its own stay)
  const ownBorder = keep.border && !(was && JSON.stringify(cleanBorders(keep.border) ?? null) === JSON.stringify(cleanBorders(was.border) ?? null)) ? keep.border : undefined;
  const ownShade = keep.shade && !(was && keep.shade.toLowerCase() === (was.shade ?? '').toLowerCase()) ? keep.shade : undefined;
  return cleanPara({
    list: keep.list, level: keep.level, cont: keep.cont, pageBreak: keep.pageBreak, colBreak: keep.colBreak, section: keep.section, noLineNumbers: keep.noLineNumbers,
    marks: keep.marks, tabs: keep.tabs, scheme: keep.scheme, bullet: keep.bullet,
    // what the paragraph is or holds, not its look: index and authority marks, its content
    // control, a Shift+Enter line, its list numbering, a frame, Word's kept settings
    xe: keep.xe, ta: keep.ta, cc: keep.cc, soft: keep.soft, clear: keep.clear, frame: keep.frame, wpx: keep.list ? listWpx(keep.wpx) : undefined,
    startAt: keep.startAt, restart: keep.restart, numLook: keep.numLook, numType: keep.numType, noHyphen: keep.noHyphen, border: was ? ownBorder ?? s.border : s.border ?? keep.border, shade: was ? ownShade ?? s.shade : s.shade ?? keep.shade,
    style: s.id === 'Normal' ? undefined : s.id,
    align: s.align === 'left' ? undefined : s.align,
    spaceBefore: s.spaceBefore, spaceAfter: s.spaceAfter,
    line: s.line === 1 ? undefined : s.line,
    indent: s.indent, firstLine: s.firstLine, keepNext: s.keepNext, keepLines: s.keepLines, noWidow: s.noWidow, rtl: s.rtl,
  });
}

/** A paragraph's own value of a style setting (as stored: missing means 0, left, single, off). */
function paraValue(p: ParaStyle, k: (typeof PARA_KEYS)[number]): unknown {
  switch (k) {
    case 'align': return p.align ?? 'left';
    case 'line': return p.line ?? 1;
    case 'keepNext': case 'keepLines': case 'noWidow': case 'rtl': return !!p[k];
    default: return p[k] ?? 0;
  }
}

/** The settings of a paragraph that a style has too (its lines and shading aside). */
export const PARA_KEYS = ['align', 'spaceBefore', 'spaceAfter', 'line', 'indent', 'firstLine', 'keepNext', 'keepLines', 'noWidow', 'rtl'] as const;

/** A paragraph after its style changed from `from` to `to`: what looked like `from` now looks like `to`. */
export function restylePara(p: ParaStyle, from: NamedStyle, to: NamedStyle): ParaStyle {
  const want = paraFromStyle(to, p, from);
  // (lines and shading as the other settings: where the paragraph had the old style's, the new style's)
  const sameLines = JSON.stringify(cleanBorders(p.border) ?? null) === JSON.stringify(cleanBorders(from.border) ?? null);
  const sameShade = (p.shade ?? '').toLowerCase() === (from.shade ?? '').toLowerCase();
  const out: ParaStyle = { ...p, style: want.style, border: sameLines ? to.border : p.border, shade: sameShade ? to.shade : p.shade };
  for (const k of PARA_KEYS) {
    const fromV = k === 'keepLines' || k === 'noWidow' || k === 'rtl' ? !!from[k] : from[k];
    if (paraValue(p, k) === fromV) (out as Record<string, unknown>)[k] = (want as Record<string, unknown>)[k];
  }
  return cleanPara(out);
}

/** A run after its paragraph's style changed: each setting that matched the old style takes the new one. */
export function restyleRun(r: TextRun, from: NamedStyle, to: NamedStyle): TextRun {
  const out: TextRun = { ...r };
  // (a font's name, too)
  if ((r.font ?? from.font).toLowerCase() === from.font.toLowerCase()) out.font = to.font;
  if ((r.size ?? from.size) === from.size) out.size = to.size;
  if (!!r.bold === from.bold) out.bold = to.bold || undefined;
  if (!!r.italic === from.italic) out.italic = to.italic || undefined;
  // (a color is the same in either case)
  if (r.color?.toLowerCase() === from.color?.toLowerCase()) out.color = to.color;
  return out;
}

/** Runs of the text, each paragraph's runs changed by `f` (which gets the paragraph's index). */
function mapParagraphRuns(runs: TextRun[], f: (r: TextRun, para: number) => TextRun): TextRun[] {
  const out: TextRun[] = [];
  let p = 0;
  for (const r of runs) {
    const parts = r.text.split('\n');
    parts.forEach((text, i) => {
      // a line break takes the look of the paragraph it ends
      if (i > 0) { out.push(f({ ...r, text: '\n' }, p)); p++; }
      if (text) out.push(f({ ...r, text }, p));
    });
  }
  return rt.normalizeRuns(out);
}

/** The paragraphs from `first` to `last` out to the whole of those with line breaks in them (Shift+Enter): what a style is given to. A table, contents or reference list in the text is one of its own. */
export function wholeLines(t: DocText, first: number, last: number): [number, number] {
  return wholeParas(t.paras, first, last, ownParagraph(t));
}

/** The kinds of object that are a paragraph of their own (ownParagraph). */
const OWN_PARAGRAPH: ReadonlySet<string | undefined> = new Set(['table', 'bib', 'toc', 'tof', 'index', 'toa']);

/** Whether a paragraph is a table, contents or reference list in the text, which no line goes on from or into (one in a text box or a note is not in this paragraph). */
export function ownParagraph(t: Pick<DocText, 'runs' | 'objects'>): (p: number) => boolean {
  const own = new Set<number>();
  // (asked at each layout: the paragraphs are counted only as far as the last such object)
  let p = 0, counted = 0;
  t.runs.forEach((r, i) => {
    if (r.obj === undefined || !OWN_PARAGRAPH.has(t.objects[r.obj]?.kind)) return;
    for (; counted < i; counted++) if (t.runs[counted].obj === undefined) p += paraCount(t.runs[counted].text) - 1;
    own.add(p);
  });
  return (k) => own.has(k);
}

/** Give paragraphs `first` to `last` a named style (Normal, Heading 1…). */
export function setParaStyle(t: DocText, first: number, last: number, id: string): DocText {
  if (!t.styles[id]) return t;
  return setParaStyles(t, (p) => (p < first || p > last ? null : id));
}

/**
 * Give each paragraph the named style `pick` names for it (null or an unknown id: left as it
 * is), all in one pass over the text.
 */
export function setParaStyles(t: DocText, pick: (para: number, ps: ParaStyle) => string | null): DocText {
  const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
  const to = paras.map((ps, i) => { const id = pick(i, ps); return id ? t.styles[id] ?? null : null; });
  if (!to.some(Boolean)) return t;
  const from = paras.map((p) => styleOf(t, p));
  const runs = mapParagraphRuns(t.runs, (r, p) => { const s = to[p]; return s ? restyleRun(r, from[p], s) : r; });
  return { ...t, runs, paras: paras.map((p, i) => { const s = to[i]; return s ? paraFromStyle(s, p, from[i]) : p; }) };
}

/** Change a named style: every paragraph in it changes too (except what was formatted by hand), in table cells, text boxes, notes, headers and footers as in the text. */
export function modifyStyle(t: DocText, s: NamedStyle): DocText { return modifyStyles(t, [s]); }

/** The same for several styles, each once, all in one pass over the text (hundreds can be based on one). */
export function modifyStyles(t: DocText, all: NamedStyle[]): DocText {
  const styles = { ...t.styles, ...Object.fromEntries(all.map((s) => [s.id, s])) };
  /** Each style that changes, as it was and as it is. */
  const changed = new Map(all.flatMap((s) => (t.styles[s.id] ? [[s.id, { from: t.styles[s.id], to: s }] as const] : [])));
  if (!changed.size) return { ...t, styles };
  const of = (p: ParaStyle | undefined) => changed.get(p?.style ?? 'Normal');
  const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
  const mine = paras.map(of);
  const runs = mapParagraphRuns(t.runs, (r, p) => { const c = mine[p]; return c ? restyleRun(r, c.from, c.to) : r; });
  const out: DocText = { ...t, styles, runs, paras: paras.map((p, i) => { const c = mine[i]; return c ? restylePara(p, c.from, c.to) : p; }) };
  // the text in table cells, text boxes, notes, headers and footers too
  const note = { from: noteStyle(t), to: noteStyle(out) };
  // (the notes' text follows Normal where the document has no style of its own for it)
  const notes = changed.has(t.styles.FootnoteText ? 'FootnoteText' : 'Normal');
  return mapInnerTexts(out, (x, where) => {
    const n = paraCount(rt.plainText(x.runs));
    const ps = fitParas(x.paras, n);
    const by = ps.map((p) => (where === 'note' && !p.style ? (notes ? note : undefined) : of(p)));
    if (!by.some(Boolean)) return x;
    const next = mapInnerRuns(x.runs, (r, i) => { const c = by[i]; return c ? restyleInnerRun(r, c.from, c.to, where === 'header' && !ps[i]?.style) : r; });
    const restyled = ps.map((p, i) => { const c = by[i]; return c ? restyleInnerPara(p, c.from, c.to, where) : p; });
    return { ...x, runs: next, ...(x.paras || restyled.some((p) => Object.keys(p).length) ? { paras: restyled } : {}) };
  });
}

/** A style after the one it is based on changed from `from` to `to`: each of `keys` it had as that one did follows it (`was` gives a setting as it counts: none is off, and no lines). */
function inherited<S extends { own?: string[] }>(s: S, from: S, to: S, keys: readonly (keyof S)[], was: (x: S, k: keyof S) => unknown): S {
  const out = { ...s };
  const own = new Set(s.own);
  for (const k of keys) {
    if (was(from, k) === was(to, k) || own.has(k as string)) continue;
    // (one that differs is the style's own from now on: it stays when the other passes through the same value)
    if (was(s, k) === was(from, k)) out[k] = to[k]; else own.add(k as string);
  }
  if (own.size) out.own = [...own];
  return out;
}

/** A style changed by hand from `old`: what was changed is no longer noted as its own (`own`), as it may now be as the style it is based on has it. */
function settled<S extends { own?: string[] }>(s: S, old: S | undefined): S {
  if (!s.own || !old) return s;
  const own = s.own.filter((k) => JSON.stringify(s[k as keyof S]) === JSON.stringify(old[k as keyof S]));
  const { own: _own, ...rest } = s;
  return own.length ? { ...s, own } : rest as S;
}

/** The styles to change with `first` (changed from `old`), each after the one it is based on, as [the style, what it was]. */
function passedOn<S extends { id: string }>(all: Record<string, S>, first: S, old: S, baseOf: (s: S) => string | undefined, follow: (s: S, from: S, to: S) => S): S[] {
  const on = new Map<string, S[]>();
  for (const s of Object.values(all)) { const b = baseOf(s); if (b !== undefined) { const list = on.get(b); if (list) list.push(s); else on.set(b, [s]); } }
  const out: S[] = [], met = new Set([first.id]);
  // bounded: each style is taken once (`met`), however they are based on one another
  const todo: [S, S][] = [[old, first]];
  for (const [from, to] of todo) for (const s of on.get(from.id) ?? []) {
    if (met.has(s.id)) continue;
    met.add(s.id);
    const next = follow(s, from, to);
    if (JSON.stringify(next) === JSON.stringify(s)) continue;
    out.push(next);
    todo.push([s, next]);
  }
  return out;
}

const PASSED_KEYS = ['font', 'size', 'bold', 'italic', 'color', ...PARA_KEYS, 'border', 'shade'] as const;

/**
 * Change a named style by hand, and with it the styles based on it: what they had as it did follows,
 * as in Word (a setting of their own stays). A style that names no other is based on Normal, as it is
 * saved; the standard ones each keep what they set.
 */
export function changeStyle(t: DocText, s: NamedStyle): DocText {
  const old = t.styles[s.id];
  s = settled(s, old);
  if (!old) return modifyStyle(t, s);
  const value = (x: NamedStyle, k: keyof NamedStyle): unknown => {
    if (k === 'border') return JSON.stringify(cleanBorders(x.border) ?? null);
    if (k === 'shade' || k === 'color' || k === 'font') return x[k]?.toLowerCase();
    return k === 'keepLines' || k === 'noWidow' || k === 'rtl' ? !!x[k] : x[k];
  };
  const baseOf = (x: NamedStyle) => (x.id === 'Normal' ? undefined : x.basedOn && t.styles[x.basedOn] ? x.basedOn : STANDARD_STYLES.has(x.id) ? undefined : 'Normal');
  return modifyStyles(t, [s, ...passedOn(t.styles, s, old, baseOf, (y, from, to) => inherited(y, from, to, PASSED_KEYS, value))]);
}

/** Where text inside a document's objects is: a table cell, a text box, a footnote or endnote, a header or footer. */
type InnerPlace = 'cell' | 'box' | 'note' | 'header';
interface InnerText { runs: TextRun[]; paras?: ParaStyle[] }

/** The document with `f` made of each text its objects hold (table cells, text boxes, notes) and of its and its sections' formatted headers and footers. What `f` gives back as it was stays the same object. */
export function mapInnerTexts(t: DocText, f: <X extends InnerText>(x: X, where: InnerPlace) => X): DocText {
  let changed = false;
  const objects: DocText['objects'] = { ...t.objects };
  for (const [k, o] of Object.entries(t.objects)) {
    let next: DocObject = o;
    if (o.kind === 'textbox') next = f(o, 'box');
    else if (o.kind === 'note') next = f(o, 'note');
    else if (o.kind === 'table') {
      const rows = o.table.rows.map((row) => { const cells = row.map((c) => f(c, 'cell')); return cells.some((c, i) => c !== row[i]) ? cells : row; });
      if (rows.some((row, i) => row !== o.table.rows[i])) next = { ...o, table: { ...o.table, rows } };
    }
    if (next !== o) { objects[Number(k)] = next; changed = true; }
  }
  const hfOf = (hf: HeaderFooter): HeaderFooter => {
    const bodies = { ...hf.bodies };
    let any = false;
    for (const [k, b] of Object.entries(hf.bodies ?? {}) as [HfKey, HfBody | undefined][]) {
      const next = b && f(b, 'header');
      if (next !== b) { bodies[k] = next; any = true; }
    }
    return any ? { ...hf, bodies } : hf;
  };
  const hf = hfOf(t.hf);
  let paras = t.paras;
  t.paras.forEach((p, i) => {
    const was = p?.section?.hf;
    const now = was && hfOf(was);
    if (now === was) return;
    if (paras === t.paras) paras = [...t.paras];
    paras[i] = { ...p, section: { ...p.section!, hf: now } };
  });
  return changed || hf !== t.hf || paras !== t.paras ? { ...t, objects: changed ? objects : t.objects, hf, paras } : t;
}

/** As mapParagraphRuns; an empty cell, box or note keeps its run with no text, which has the look typing starts in. */
const mapInnerRuns = (runs: TextRun[], f: (r: TextRun, para: number) => TextRun): TextRun[] => (runs.some((r) => r.text) ? mapParagraphRuns(runs, f) : runs.map((r) => f(r, 0)));

/**
 * A run in a table cell, text box, note, header or footer after its paragraph's style changed, by
 * the same rule as the body text (restyleRun). A font or size left out is the style's as it is
 * drawn, so it stays left out.
 * `header`: text as plain headers are drawn (Normal's font, 10 pt at most) stays that way.
 */
function restyleInnerRun(r: TextRun, from: NamedStyle, to: NamedStyle, header: boolean): TextRun {
  const small = (s: NamedStyle) => Math.min(10, s.size);
  const out = header && r.font === from.font && r.size === small(from) && !r.bold && !r.italic && !r.color
    ? { ...r, font: to.font, size: small(to) }
    : restyleRun(r, from, to);
  if (r.font === undefined) delete out.font;
  if (r.size === undefined) delete out.size;
  return out;
}

/**
 * A paragraph in a table cell, text box, note, header or footer after its style changed, by the
 * same rule as the body text (restylePara). One with no spacing or indents of its own and no style
 * named, as these texts start out, keeps none: it never had Normal's. In a cell, a paragraph with
 * no alignment of its own keeps its column's.
 */
function restyleInnerPara(p: ParaStyle, from: NamedStyle, to: NamedStyle, where: InnerPlace): ParaStyle {
  const align = p.align === undefined && where === 'cell' ? undefined : paraValue(p, 'align') === from.align ? to.align : p.align;
  if (!p.style && !PARA_KEYS.some((k) => k !== 'align' && p[k] !== undefined)) return p.align === undefined || align === p.align ? p : cleanPara({ ...p, align });
  return cleanPara({ ...restylePara(p, from, to), style: p.style, align: where !== 'cell' && align === 'left' ? undefined : align });
}

/** The standard paragraph styles' ids (they can be changed but not deleted). */
export const STANDARD_STYLES = new Set(Object.keys(defaultStyles()));

/** A document with a standard style it may lack (one read from a file, or made before Heading 4 to 9 were added). */
export function withStyle(t: DocText, id: string): DocText {
  if (t.styles[id]) return t;
  const all = defaultStyles(), d = Object.hasOwn(all, id) ? all[id] : undefined;
  return d ? { ...t, styles: { ...t.styles, [id]: d } } : t;
}

/** A style id from a name: its letters and digits (Word's way), unlike any id the document has. */
export function styleIdFor(name: string, taken: (id: string) => boolean): string {
  const base = name.replace(/[^\p{L}\p{N}]/gu, '') || 'Style';
  let id = base;
  for (let k = 2; taken(id); k++) id = `${base}${k}`;
  return id;
}

/**
 * Styles pane > New Style: a paragraph style that looks like the paragraph the caret is in (its
 * text's look and its spacing), given to that paragraph.
 */
export function newParaStyle(t: DocText, name: string, para: number, look: rt.RunStyle): { t: DocText; id: string } {
  const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
  const p = paras[para] ?? {};
  const from = styleOf(t, p);
  const id = styleIdFor(name, (x) => !!t.styles[x] || !!charStylesOf(t)[x] || !!t.kept?.styles?.some((k) => k.id === x));
  const s: NamedStyle = {
    ...from, id, name: name.trim() || id, custom: true, outline: undefined, link: undefined, basedOn: undefined, own: undefined, wnum: undefined,
    font: look.font ?? from.font, size: look.size ?? from.size, bold: !!look.bold, italic: !!look.italic, color: look.color,
    keepLines: p.keepLines, noWidow: p.noWidow, rtl: p.rtl, align: p.align ?? 'left', spaceBefore: p.spaceBefore ?? 0, spaceAfter: p.spaceAfter ?? 0, line: p.line ?? 1,
    indent: p.indent ?? 0, firstLine: p.firstLine ?? 0, keepNext: !!p.keepNext, next: undefined,
    // (the paragraph's lines and shading, as it shows)
    border: cleanBorders(p.border), shade: p.shade,
  };
  // (the whole paragraph, its lines after line breaks too)
  const [first, last] = wholeLines(t, para, para);
  const made = setParaStyle({ ...t, styles: { ...t.styles, [id]: s } }, first, last, id);
  // (its right indent and its spacing in points, which a style here doesn't hold, stay its own)
  const { indentRight, linePt, lineRule } = p;
  return { t: { ...made, paras: made.paras.map((q, i) => (i >= first && i <= last ? cleanPara({ ...q, indentRight, linePt, lineRule }) : q)) }, id };
}

/** Delete a style made here: its paragraphs go back to Normal (and its text to the paragraph's look). */
export function deleteStyle(t: DocText, id: string): DocText {
  if (t.styles[id] && !STANDARD_STYLES.has(id)) {
    const from = t.styles[id], N = styleOf(t, undefined);
    const out = mapInnerTexts(setParaStyles(t, (_p, ps) => (ps.style === id ? 'Normal' : null)), (x, where) => {
      if (!x.paras?.some((p) => p?.style === id)) return x;
      const mine = x.paras.map((p) => p?.style === id);
      // (text here that names no style is a note's, or Normal's, with no spacing, indents or lines of its own)
      const to: NamedStyle = { ...(where === 'note' ? noteStyle(t) : N), id: 'Normal', align: 'left', spaceBefore: 0, spaceAfter: 0, line: 1, indent: 0, firstLine: 0, keepNext: false, keepLines: undefined, noWidow: undefined, border: undefined, shade: undefined };
      return { ...x, runs: mapInnerRuns(x.runs, (r, i) => (mine[i] ? restyleInnerRun(r, from, to, false) : r)), paras: x.paras.map((p, i) => (mine[i] ? paraFromStyle(to, p, from) : p)) };
    });
    const { [id]: _, ...rest } = out.styles;
    // (those based on it: on Normal)
    const styles = Object.fromEntries(Object.entries(rest).map(([k, s]) => [k, s.basedOn === id ? { ...s, basedOn: undefined } : s]));
    return { ...out, styles };
  }
  const cs = t.charStyles?.[id];
  if (cs?.custom) {
    const { [id]: _, ...charStyles } = t.charStyles!;
    const out = clearCharStyle(t, 0, rt.plainText(t.runs).length, id);
    return { ...mapInnerTexts(out, (x, where) => (x.runs.some((r) => r.cstyle === id) ? { ...x, runs: withoutCharStyle(t, x.runs, x.paras, 0, Infinity, id, where === 'note' ? noteStyle(t) : undefined) } : x)), charStyles };
  }
  return t;
}

// ---------------------------------------------------------------- character styles

/** Word's own character styles (and one for compound numbers, which journals set in bold). */
export function defaultCharStyles(): Record<string, CharStyle> {
  const list: CharStyle[] = [
    { id: 'Emphasis', name: 'Emphasis', italic: true },
    { id: 'Strong', name: 'Strong', bold: true },
    { id: 'SubtleEmphasis', name: 'Subtle Emphasis', italic: true, color: '#404040' },
    { id: 'IntenseEmphasis', name: 'Intense Emphasis', italic: true, color: '#2f5496' },
    { id: 'CompoundNumber', name: 'Compound Number', bold: true, custom: false },
  ];
  return Object.fromEntries(list.map((s) => [s.id, s]));
}

/** The document's character styles: the standard ones, with any changed or made here. */
export function charStylesOf(t: Pick<DocText, 'charStyles'>): Record<string, CharStyle> {
  return { ...defaultCharStyles(), ...(t.charStyles ?? {}) };
}

// duplicate-ok: what a character style can set, not every look a run has
const CHAR_KEYS = ['font', 'size', 'bold', 'italic', 'underline', 'ukind', 'color', 'smallCaps', 'allCaps', 'strike', 'dstrike'] as const;

/** The text formatting a character style gives (only what it sets; off-switches included, so Strong on bold text stays bold). */
export function charStyleLook(s: CharStyle): Partial<rt.RunStyle> {
  const o: Partial<rt.RunStyle> = {};
  for (const k of CHAR_KEYS) if (s[k] !== undefined) (o as Record<string, unknown>)[k] = s[k];
  // (a single strikethrough, or none, takes the place of a double one)
  if (s.strike !== undefined && !s.dstrike) o.dstrike = undefined;
  return o;
}

/** Put the text between two offsets in a character style. */
export function applyCharStyle(t: DocText, start: number, end: number, id: string): DocText {
  const s = charStylesOf(t)[id];
  if (!s || end <= start) return t;
  return { ...t, runs: rt.applyStyle(t.runs, start, end, { ...charStyleLook(s), cstyle: id }) };
}

/**
 * Take text out of a character style (all of them when `id` isn't given): what the style gave
 * goes back to the look of the paragraph's style.
 */
export function clearCharStyle(t: DocText, start: number, end: number, id?: string): DocText {
  return { ...t, runs: withoutCharStyle(t, t.runs, t.paras, start, end, id) };
}

/** The runs of the text, or of a text inside an object (`plain`: the look of its paragraphs that name no style), taken out of a character style between two offsets. */
function withoutCharStyle(t: DocText, runs: TextRun[], ps: ParaStyle[] | undefined, start: number, end: number, id?: string, plain?: NamedStyle): TextRun[] {
  const all = charStylesOf(t);
  const paras = fitParas(ps, paraCount(rt.plainText(runs)));
  let at = 0, p = 0;
  const out: TextRun[] = [];
  for (const r of runs) {
    for (const piece of r.text.split(/(\n)/)) {
      if (!piece) continue;
      const a = Math.max(start, at), b = Math.min(end, at + piece.length);
      const cs = r.cstyle ? all[r.cstyle] : undefined;
      if (b > a && r.cstyle && (!id || r.cstyle === id)) {
        const back = runStyleOf(plain && !paras[p]?.style ? plain : styleOf(t, paras[p]));
        const patch: Partial<rt.RunStyle> = { cstyle: undefined };
        for (const k of CHAR_KEYS) if (cs && cs[k] !== undefined) (patch as Record<string, unknown>)[k] = back[k];
        const fixed = rt.applyStyle([{ ...r, text: piece }], a - at, b - at, patch);
        pushAll(out, fixed);
      } else out.push({ ...r, text: piece });
      if (piece === '\n') p++;
      at += piece.length;
    }
  }
  return rt.normalizeRuns(out);
}

/** Change a character style: text in it changes too, where it still looked the way the style did. */
export function modifyCharStyle(t: DocText, s: CharStyle): DocText { return modifyCharStyles(t, [s]); }

/** The same for several styles, each once, all in one pass over the text. */
function modifyCharStyles(t: DocText, all: CharStyle[]): DocText {
  const had = charStylesOf(t), charStyles = { ...(t.charStyles ?? {}), ...Object.fromEntries(all.map((s) => [s.id, s])) };
  const changed = new Map(all.flatMap((s) => (had[s.id] ? [[s.id, { old: had[s.id], s }] as const] : [])));
  if (!changed.size) return { ...t, charStyles };
  /** How many cells of each table have each size and font, and how many have text, by its cells' text. */
  const tables = new Map<TextRun[], { size: Map<unknown, number>; font: Map<unknown, number>; cells: number }>();
  for (const o of Object.values(t.objects)) {
    if (o.kind !== 'table') continue;
    const got = { size: new Map<unknown, number>(), font: new Map<unknown, number>(), cells: 0 };
    for (const c of o.table.rows.flat()) {
      const text = c.runs.filter((x) => x.text.trim() && x.obj === undefined);
      if (text.length) got.cells++;
      for (const k of ['size', 'font'] as const) for (const v of new Set(text.map((x) => x[k]))) got[k].set(v, (got[k].get(v) ?? 0) + 1);
      tables.set(c.runs, got);
    }
  }
  const styled = (runs: TextRun[], paras: ParaStyle[] | undefined, where?: InnerPlace): TextRun[] => {
    const inTable = tables.get(runs);
    /** The sizes and fonts of a cell's text that isn't in a style. */
    const cells = new Map<string, { size: Set<unknown>; font: Set<unknown> }>();
    const cellOf = (id: string) => {
      let got = cells.get(id);
      if (!got) { const text = runs.filter((x) => x.text.trim() && x.cstyle !== id).slice(0, 200); cells.set(id, (got = { size: new Set(text.map((x) => x.size)), font: new Set(text.map((x) => x.font)) })); }
      return got;
    };
    return mapInnerRuns(runs, (r, p) => {
      const change = r.cstyle ? changed.get(r.cstyle) : undefined;
      if (!change) return r;
      const { old, s } = change, cell = where === 'cell' ? cellOf(s.id) : null;
      // (a note's or header's text with no style named is drawn smaller than Normal's)
      const plain = paras?.[p]?.style ? undefined : where, N = plain === 'note' ? noteStyle(t) : styleOf(t, paras?.[p]);
      const para = runStyleOf(plain === 'header' ? { ...N, size: Math.min(10, N.size) } : N);
      const out: Record<string, unknown> = { ...r };
      for (const k of CHAR_KEYS) {
        if (s[k] === old[k]) continue;
        // what the style gave changes, or, where it gave nothing, what the paragraph's style gives; what was changed by hand stays
        // (a color, and a font's name, is the same in either case)
        const same = (v: unknown): unknown => ((k === 'color' || k === 'font') && typeof v === 'string' ? v.toLowerCase() : v) ?? undefined, had = same(r[k]);
        // (a cell's size and font can be the table style's, which its runs say as if set by hand: they are by hand where the cell's other text has another, or, with none, where no other cell of its table has the same)
        const table = !!cell && (k === 'size' || k === 'font') && (cell[k].size ? [...cell[k]].every((v) => same(v) === had) : !inTable || inTable.cells < 2 || (inTable[k].get(r[k]) ?? 0) > 1);
        if (had === same(old[k] || undefined) || (old[k] === undefined && (table || had === same(para[k as keyof typeof para] || undefined)))) out[k] = s[k] === false ? undefined : s[k];
      }
      return out as unknown as TextRun;
    });
  };
  return mapInnerTexts({ ...t, charStyles, runs: styled(t.runs, t.paras) }, (x, where) => (x.runs.some((r) => r.cstyle && changed.has(r.cstyle)) ? { ...x, runs: styled(x.runs, x.paras, where) } : x));
}

/** Change a character style by hand, and with it the ones based on it (changeStyle). */
export function changeCharStyle(t: DocText, s: CharStyle): DocText {
  // (no underline, no kind of one)
  if (!s.underline && s.ukind) { const { ukind: _u, ...rest } = s; s = rest; }
  const all = charStylesOf(t), old = all[s.id];
  s = settled(s, old);
  if (!old) return modifyCharStyle(t, s);
  // (a color is the same in either case)
  return modifyCharStyles(t, [s, ...passedOn(all, s, old, (y) => y.basedOn, (y, from, to) => inherited(y, from, to, CHAR_KEYS, (z, k) => (k === 'color' || k === 'font' ? z[k]?.toLowerCase() : z[k]))).map((x) => (!x.underline && x.ukind ? { ...x, ukind: undefined } : x))]);
}

/** Styles pane > New Style (character): a character style with the look of the selected text, given to it. */
export function newCharStyle(t: DocText, name: string, start: number, end: number, look: rt.RunStyle, para: ParaStyle): { t: DocText; id: string } {
  const N = styleOf(t, para);
  const id = styleIdFor(name, (x) => !!t.styles[x] || !!charStylesOf(t)[x] || !!t.kept?.styles?.some((k) => k.id === x));
  const s: CharStyle = { id, name: name.trim() || id, custom: true };
  if (look.font && look.font !== N.font) s.font = look.font;
  if (look.size && look.size !== N.size) s.size = look.size;
  if (!!look.bold !== N.bold) s.bold = !!look.bold;
  if (!!look.italic !== N.italic) s.italic = !!look.italic;
  if (look.color && look.color !== N.color) s.color = look.color;
  for (const k of ['underline', 'smallCaps', 'allCaps', 'strike'] as const) if (look[k]) s[k] = true;
  if (look.strike && look.dstrike) s.dstrike = true;
  const withIt = { ...t, charStyles: { ...(t.charStyles ?? {}), [id]: s } };
  return { t: end > start ? applyCharStyle(withIt, start, end, id) : withIt, id };
}

// ---------------------------------------------------------------- clear formatting

/**
 * Home > Clear All Formatting: the selected text goes back to the plain look of Normal (or of
 * its paragraph's style, `keepStyle`), and its paragraphs to Normal. What the text is (links,
 * comments, tracked changes, figures) stays; a formula stays a formula.
 */
export function clearFormatting(t: DocText, start: number, end: number, first: number, last: number, keepStyle = false): DocText {
  const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
  const out: TextRun[] = [];
  let at = 0, p = 0;
  for (const r of t.runs) {
    for (const piece of r.text.split(/(\n)/)) {
      if (!piece) continue;
      const a = Math.max(start, at), b = Math.min(end, at + piece.length);
      if (b > a || (start === end && p >= first && p <= last)) {
        const st = keepStyle ? styleOf(t, paras[p]) : styleOf(t, undefined);
        const plain: TextRun = { ...runStyleOf(st), text: '' } as TextRun;
        // (and what the text is or belongs to: its field or citation, its content control, its language, a tracked format change)
        for (const k of ['obj', 'rev', 'fmt', 'cmt', 'link', 'formula', 'field', 'cite', 'cc', 'lang', 'noProof'] as const) if (r[k] !== undefined) (plain as unknown as Record<string, unknown>)[k] = r[k];
        Object.assign(plain, rt.keptNotLook(r));
        // a link keeps its link look
        if (r.link) { plain.color = r.color; plain.underline = r.underline; }
        const lo = start === end ? 0 : a - at, hi = start === end ? piece.length : b - at;
        out.push({ ...r, text: piece.slice(0, lo) }, { ...plain, text: piece.slice(lo, hi) }, { ...r, text: piece.slice(hi) });
      } else out.push({ ...r, text: piece });
      if (piece === '\n') p++;
      at += piece.length;
    }
  }
  let next: DocText = { ...t, runs: rt.normalizeRuns(out) };
  if (!keepStyle) {
    const ps = fitParas(next.paras, paras.length).map((q, i) => (i < first || i > last ? q : paraFromStyle(styleOf(t, undefined), { ...q, list: undefined, level: undefined, cont: undefined, tabs: undefined, border: undefined, shade: undefined, startAt: undefined, restart: undefined, numLook: undefined, numType: undefined } as ParaStyle)));
    next = { ...next, paras: ps.map((q, i) => (i < first || i > last ? q : cleanPara({ ...q, pageBreak: paras[i].pageBreak, colBreak: paras[i].colBreak, section: paras[i].section, marks: paras[i].marks }))) };
  }
  return next;
}

/**
 * Clear All Formatting in a table cell, text box, note or header: a paragraph's look back to that
 * of a new one there. What the paragraph is or holds (its breaks, marks, content control) stays.
 */
export function clearBoxPara(p: ParaStyle): ParaStyle {
  return cleanPara({
    pageBreak: p.pageBreak, colBreak: p.colBreak, section: p.section, noLineNumbers: p.noLineNumbers, marks: p.marks,
    xe: p.xe, ta: p.ta, cc: p.cc, soft: p.soft, clear: p.clear, frame: p.frame, noHyphen: p.noHyphen,
  });
}

// ---------------------------------------------------------------- objects and fields

export { innerObjects, objectsInText };

export function nextObjectId(t: Pick<DocText, 'objects'>): number {
  let max = 0;
  for (const k of Object.keys(t.objects)) max = Math.max(max, Number(k));
  return max + 1;
}

/** The runs that put an object in the text, in the formatting of the text around it. */
export function objectRun(id: number, style: rt.RunStyle): TextRun {
  return { ...style, obj: id, text: OBJECT_CHAR };
}

/** An equation's run (Insert ▸ Equation): an object in the look of the text around it, never raised or lowered. */
export function equationRun(id: number, style: rt.RunStyle): TextRun {
  return objectRun(id, rt.cleanStyle({ ...style, sub: undefined, sup: undefined }));
}


/**
 * The text with each table's cells' text after its character, cell by cell: the order the
 * objects come in, for numbering captions and compounds wherever they are. Text the markup view
 * leaves out (`gone`) is left out with all it holds, but for its paragraph breaks.
 */
export function flatRuns(t: Pick<DocText, 'runs' | 'objects'>, cellBreaks = false, gone?: (r: TextRun) => boolean): TextRun[] {
  // (only those in these runs: a document can have thousands of others, and thousands of headers to ask for)
  if (!gone && !t.runs.some((r) => { const o = r.obj !== undefined ? t.objects[r.obj] : undefined; return o?.kind === 'table' || o?.kind === 'textbox' || o?.kind === 'note'; })) return t.runs;
  const out: TextRun[] = [];
  const seen = new Set<number>();
  const add = (runs: TextRun[]) => {
    for (const r of runs) {
      if (gone?.(r)) {
        const breaks = r.obj === undefined ? r.text.replace(/[^\n]/g, '') : '';
        if (breaks) out.push({ ...r, text: breaks });
        continue;
      }
      out.push(r);
      const o = r.obj !== undefined ? t.objects[r.obj] : undefined;
      // a table's cells (and those of any table inside them)
      if (o?.kind === 'table' && !seen.has(r.obj!)) {
        seen.add(r.obj!);
        // (a paragraph break around each cell, so a caption's label never reads into the cell before it)
        for (const row of o.table.rows) for (const c of row) { if (cellBreaks) out.push({ text: '\n' }); add(c.runs); }
        if (cellBreaks) out.push({ text: '\n' });
      } else if ((o?.kind === 'textbox' || o?.kind === 'note') && !seen.has(r.obj!)) {
        seen.add(r.obj!);
        if (cellBreaks) out.push({ text: '\n' });
        add(o.runs);
        if (cellBreaks) out.push({ text: '\n' });
      }
    }
  };
  add(t.runs);
  return out;
}

/**
 * The tables inside table cells, the innermost first (each laid out before the cell holding
 * it), with how deep each one is (1 for a table in a cell of a table in the text).
 */
export function nestedTables(t: Pick<DocText, 'objects'>): { id: number; depth: number; parent: number }[] {
  const out: { id: number; depth: number; parent: number }[] = [];
  const seen = new Set<number>();
  const held = new Set<number>();
  for (const o of Object.values(t.objects)) {
    if (o.kind === 'table') for (const row of o.table.rows) for (const c of row) for (const r of c.runs) if (r.obj !== undefined && t.objects[r.obj]?.kind === 'table') held.add(r.obj);
  }
  const visit = (id: number, depth: number) => {
    const o = t.objects[id];
    if (o?.kind !== 'table') return;
    for (const row of o.table.rows) for (const c of row) for (const r of c.runs) {
      if (r.obj === undefined || t.objects[r.obj]?.kind !== 'table' || seen.has(r.obj)) continue;
      seen.add(r.obj);
      visit(r.obj, depth + 1);
      out.push({ id: r.obj, depth: depth + 1, parent: id });
    }
  };
  for (const [k, o] of Object.entries(t.objects)) {
    const id = Number(k);
    if (o.kind === 'table' && !held.has(id)) { seen.add(id); visit(id, 0); }
  }
  return out;
}

/** The table cell an object sits in (a structure or picture in a table), or null for one in the text. */
export function cellHolding(t: Pick<DocText, 'objects'>, id: number): { id: number; r: number; c: number } | null {
  for (const [k, o] of Object.entries(t.objects)) {
    if (o.kind !== 'table') continue;
    for (let r = 0; r < o.table.rows.length; r++) {
      const c = o.table.rows[r].findIndex((cell) => cell.runs.some((x) => x.obj === id));
      if (c >= 0) return { id: Number(k), r, c };
    }
  }
  return null;
}

/** Whether an object is in the text of a text box, footnote or endnote. */
export function inBoxOrNote(t: Pick<DocText, 'objects'>, id: number): boolean {
  return boxHolding(t, id) !== null;
}

/** The text box, footnote or endnote whose text holds an object, if any. */
export function boxHolding(t: Pick<DocText, 'objects'>, id: number): number | null {
  const at = Object.entries(t.objects).find(([, o]) => (o.kind === 'textbox' || o.kind === 'note') && o.runs.some((x) => x.obj === id));
  return at ? Number(at[0]) : null;
}

/** Every object the text uses, with those inside tables. */
export function usedObjects(t: Pick<DocText, 'runs' | 'objects'> & Partial<Pick<DocText, 'hf' | 'paras'>>): Set<number> {
  const used = new Set(objectsInText(flatRuns(t)));
  // with those in the headers and footers
  if (t.hf) for (const id of hfObjectIds(allHf({ hf: t.hf, paras: t.paras }), t.objects)) used.add(id);
  // and those inside them (citations in footnotes), at any depth: a Set's loop also visits the ids
  // added while it runs (an equation in a text box in a table cell)
  for (const id of used) for (const x of innerObjects(t.objects[id])) used.add(x);
  return used;
}

/** Keep only the objects the text still uses (before saving). */
export function pruneObjects(t: DocText): DocText {
  t = promoteCompoundMentions(t);
  const used = usedObjects(t);
  const objects: Record<number, DocObject> = {};
  for (const [k, v] of Object.entries(t.objects)) if (used.has(Number(k))) objects[Number(k)] = v;
  return { ...t, objects };
}

/** Where each object's character is in the text. */
/**
 * Moving an in-line figure (the one character at `at`) to the text place `to`: where to put the copy
 * first and then where the old one is left to delete. Null when the drop is on or beside itself.
 */
export function inlineMove(at: number, to: number | null): { insertAt: number; removeAt: number } | null {
  if (to === null || to === at || to === at + 1) return null;
  return to > at ? { insertAt: to, removeAt: at } : { insertAt: to, removeAt: at + 1 };
}

export function objectOffsets(runs: TextRun[]): Map<number, number> {
  const out = new Map<number, number>();
  let at = 0;
  for (const r of runs) {
    if (r.obj !== undefined) for (let i = 0; i < r.text.length; i++) if (!out.has(r.obj)) out.set(r.obj, at + i);
    at += r.text.length;
  }
  return out;
}

/** What compound numbers count: each new compound gets the next number, in order of first mention. */
export const COMPOUND = 'Compound';

/**
 * Compound numbers whose first mention (the number itself) was deleted while later mentions
 * remain: the first mention left stands in for it (by the deleted number's id, the mention's id).
 */
export function compoundStandIns(t: Pick<DocText, 'objects'>, order: readonly number[]): Map<number, number> {
  const out = new Map<number, number>();
  let present: Set<number> | null = null;
  for (const id of order) {
    const o = t.objects[id];
    if (o?.kind !== 'ref') continue;
    const s = t.objects[o.target];
    if (s?.kind !== 'seq' || s.name !== COMPOUND) continue;
    present ??= new Set(order);
    if (!present.has(o.target) && !out.has(o.target)) out.set(o.target, id);
  }
  return out;
}

/**
 * The same made real (before saving): the first mention left becomes the number, with its link
 * to the SI, and the other mentions refer to it.
 */
export function promoteCompoundMentions(t: DocText): DocText {
  const standIns = compoundStandIns(t, objectsInText(flatRuns(t)));
  if (!standIns.size) return t;
  const objects = { ...t.objects };
  for (const [seq, ref] of standIns) objects[ref] = objects[seq];
  const retarget = (o: DocObject): DocObject => (o.kind === 'ref' && standIns.has(o.target) ? { ...o, target: standIns.get(o.target)! } : o);
  for (const [k, o] of Object.entries(objects)) {
    const id = Number(k);
    if (o.kind === 'ref' && standIns.has(o.target) && standIns.get(o.target) !== id) objects[id] = retarget(o);
  }
  for (const seq of standIns.keys()) delete objects[seq];
  return { ...t, objects };
}

/**
 * The objects of a copy pasted into a document, each under a new id (`ids`: its id in the copy →
 * here). A compound number copied from this same document (`sameDoc`) must not give one compound
 * two numbers: while its number is still in the text the copy is another mention of it, and when
 * its number was cut out it is put back as it was (so the mentions left still refer to it).
 */
export function pastedObjects(t: DocText, own: Record<number, DocObject>, sameDoc: boolean): { ids: Map<number, number>; objects: Record<number, DocObject> } {
  let next = nextObjectId(t);
  const ids = new Map<number, number>();
  const objects = { ...t.objects };
  const inText = sameDoc ? new Set(objectsInText(flatRuns(t))) : null;
  const sameNumber = (k: number, o: DocObject): boolean => {
    const mine = t.objects[k];
    return !!inText && o.kind === 'seq' && o.name === COMPOUND && mine?.kind === 'seq' && mine.name === COMPOUND && JSON.stringify(mine.si ?? {}) === JSON.stringify(o.si ?? {});
  };
  for (const [k, o] of Object.entries(own)) {
    const was = Number(k);
    if (sameNumber(was, o) && !inText!.has(was)) { ids.set(was, was); inText!.add(was); continue; }
    const id = next++;
    ids.set(was, id);
    objects[id] = sameNumber(was, o) ? { kind: 'ref', target: was } : o;
  }
  // figures copied as a group are a group of their own here, never part of one already in the document
  const used = new Set<number | undefined>(Object.values(t.objects).map((o) => floatOf(o)?.group));
  const groups = new Map<number, number[]>();
  for (const id of ids.values()) {
    const g = t.objects[id] ? undefined : floatOf(objects[id])?.group;
    if (g !== undefined) groups.set(g, [...groups.get(g) ?? [], id]);
  }
  let free = 1;
  for (const members of groups.values()) {
    while (used.has(free)) free++;
    // (one figure of a group, copied without the others, is in no group)
    const g = members.length > 1 ? free++ : undefined;
    for (const id of members) {
      const { group: _g, ...fl } = floatOf(objects[id])!;
      objects[id] = { ...objects[id], float: g === undefined ? fl : { ...fl, group: g } } as DocObject;
    }
  }
  // a reference copied from another document, to a caption or number that was not copied with it, points at nothing here (its number there is some other object's here)
  if (!sameDoc) for (const id of ids.values()) {
    const o = objects[id];
    if (o.kind === 'ref' && !ids.has(o.target)) objects[id] = { ...o, target: -1 };
  }
  return { ids, objects };
}

/** The compound numbers (Compound seq fields) in the order of the text, tables included. */
export function compoundSeqs(t: Pick<DocText, 'runs' | 'objects'>): number[] {
  return objectsInText(flatRuns(t)).filter((id) => { const o = t.objects[id]; return o?.kind === 'seq' && o.name === COMPOUND; });
}

/**
 * A sequence's number after a caption number of it, `n` the number before: one more; for a SEQ
 * field kept as Word had it, as Word counts it (Word's field reference, SEQ): \c repeats the
 * number before, \r starts again at its number, \s (again at each heading) at the number it showed.
 */
export function seqStep(o: { switches?: string; text?: string }, n: number): number {
  const sw = o.switches;
  if (sw === undefined) return n + 1;
  if (/\\c\b/i.test(sw)) return n;
  const r = /\\r\s*(\d+)/i.exec(sw);
  if (r) return Number(r[1]);
  const t = o.text?.trim() ?? '';
  // (\s written with or without a space before its heading level: \s 1, \s1)
  if (/\\s(?![a-z])/i.test(sw)) {
    // (the number it showed, in arabic numbers, roman numerals (\* ROMAN, \* roman) or letters (\* ALPHABETIC: A to Z, then AA, BB…))
    if (/^\d+$/.test(t)) return Number(t);
    const roman = /\\\*\s*roman\b/i.test(sw) ? romanValue(t) : null;
    if (roman) return roman;
    if (/\\\*\s*alphabetic\b/i.test(sw) && /^([a-z])\1*$/i.test(t)) return (t.length - 1) * 26 + t.toLowerCase().charCodeAt(0) - 96;
    // (another format led by its number, as \* Ordinal's 1st)
    const lead = /^(\d+)/.exec(t);
    if (lead) return Number(lead[1]);
    // (in words: \* CardText's "three", \* OrdText's "third")
    if (/\\\*\s*(?:cardtext|ordtext)\b/i.test(sw)) {
      const words = numberWords(t);
      if (words !== null) return words;
    }
  }
  return n + 1;
}

// (Maps, not objects: a word from a file such as "constructor" must not find anything through the prototype)
const WORD_UNITS = new Map<string, number>(Object.entries({ zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }));
const WORD_TENS = new Map<string, number>(Object.entries({ twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }));
/** An ordinal word's cardinal one (Word's \* OrdText: first, second, third, fifth, eighth, ninth, twelfth, twentieth, and the rest by -th). */
const ORDINAL_WORDS = new Map<string, string>(Object.entries({ first: 'one', second: 'two', third: 'three', fifth: 'five', eighth: 'eight', ninth: 'nine', twelfth: 'twelve' }));

/**
 * The number words say, as Word's \* CardText ("twenty-one", "one hundred five") and \* OrdText
 * ("twenty-first") show it, up to 999,999; null when they are not such a number.
 */
export function numberWords(text: string): number | null {
  // (spaces, hyphens and the non-breaking hyphen Word may write between the words of a number)
  const parts = text.toLowerCase().trim().split(/[\s\-\u2010\u2011]+/).filter((w) => w && w !== 'and');
  if (!parts.length || parts.length > 12) return null;
  // (only the last word of an ordinal is one)
  const last = parts[parts.length - 1];
  const card = ORDINAL_WORDS.get(last) ?? (/(?:hundred|thousand|ie)th$/.test(last) ? last.replace(/ieth$/, 'y').replace(/th$/, '') : last.endsWith('th') ? last.slice(0, -2) : last);
  parts[parts.length - 1] = card;
  let total = 0, group = 0;
  for (const w of parts) {
    const unit = WORD_UNITS.get(w), tens = WORD_TENS.get(w);
    if (unit !== undefined) group += unit;
    else if (tens !== undefined) group += tens;
    else if (w === 'hundred') group = (group || 1) * 100;
    else if (w === 'thousand') { total += (group || 1) * 1000; group = 0; }
    else return null;
  }
  const n = total + group;
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** A roman numeral's value (either case), or null when it isn't one written the usual way. */
function romanValue(text: string): number | null {
  const t = text.toLowerCase();
  if (!/^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(t) || !t) return null;
  const val: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  let n = 0;
  for (let i = 0; i < t.length; i++) n += val[t[i]] < (val[t[i + 1]] ?? 0) ? -val[t[i]] : val[t[i]];
  return n;
}

/** The objects in the headers and footers (also in the tables and text boxes there), each with the paragraph its section starts at. */
function hfObjects(t: Pick<DocText, 'objects'> & Partial<Pick<DocText, 'hf' | 'paras'>>, gone?: (r: TextRun) => boolean): [number, number][] {
  const out: [number, number][] = [];
  const take = (hf: HeaderFooter | undefined, para: number) => {
    for (const b of Object.values(hf?.bodies ?? {})) if (b) for (const id of objectsInText(flatRuns({ runs: b.runs, objects: t.objects }, false, gone))) out.push([id, para]);
  };
  take(t.hf, 0);
  t.paras?.forEach((p, i) => take(p?.section?.hf, i));
  return out;
}

/** The fields of the headers and footers the view shown leaves out (`gone`): still in a saved file as tracked changes, showing what they do with everything counted (savedFieldTexts). */
export function hfFieldsLeftOut(t: Parameters<typeof hfObjects>[0], gone?: (r: TextRun) => boolean): Set<number> {
  const out = new Set(gone ? hfObjects(t).map(([id]) => id) : []);
  if (out.size) for (const [id] of hfObjects(t, gone)) out.delete(id);
  return out;
}

/**
 * What a text's fields show (`t.shown`) with what those in its headers and footers do: the words of a bookmark there, which a reference in
 * the text or in another header shows. A page number there is the one its section starts on. `forHf`: asked for by a reference in a header or
 * footer, which needs nothing worked out where it is the only field there. `also`: the text's own references, worked out with those.
 */
export function withHfFields(t: FieldDoc, pages?: PageOf, pageCount?: number, forHf = false, also: readonly [number, FieldObj, number][] = []): Map<number, string> {
  const all = new Map(t.shown), objects = t.objects ?? {}, theirs = hfObjects({ objects, hf: t.hf, paras: t.paras }, t.gone).filter(([id]) => !all.has(id));
  if (forHf && theirs.length < 2) return all;
  for (const [id] of theirs) {
    const o = objects[id];
    if (o?.kind === 'form') all.set(id, formShown(o));
    else if (o?.kind === 'si') all.set(id, o.text || '??');
    else if (o?.kind === 'seq' && o.text) all.set(id, o.text);
  }
  const doc = { ...t, shown: all }, cache = {}, refs: [number, FieldObj, number][] = [];
  for (const [id, para] of theirs) {
    const o = objects[id];
    if (o?.kind !== 'field') continue;
    if (o.code === 'ref') refs.push([id, o, para]);
    else all.set(id, fieldText(o, doc, para, pages, pageCount, cache) || (needsPages(o) ? '1' : ''));
  }
  refWords([...refs, ...also], doc, pages, pageCount);
  return all;
}

/** A reference among a bookmark's words, before those are known: its ID between two codes that no text can have. */
const REF_AT = /\uFDD0(\d+)\uFDD1/g;
/** The most that references holding others show in all: past this, one shows its words without those in it (a small made-up file could ask for more than fits in memory). */
const MOST_REF_WORDS = 2_000_000;
/** The most that is looked through for references in others' words, in all: a small made-up file can have thousands of bookmarks on one long paragraph. Those past it show nothing. */
const MOST_REF_READ = 4_000_000;
/**
 * What references to bookmarks show (each with the paragraph it is in), put into `t.shown`: a bookmark's words can hold another
 * reference, whose words are part of them. Worked out once for each bookmark. Where bookmarks hold one another in a circle, each
 * shows its words without the references that go round in it.
 */
function refWords(refs: readonly [number, FieldObj, number][], t: FieldDoc & { shown: Map<number, string> }, pages?: PageOf, pageCount?: number): void {
  const markOf = new Map(refs.map(([id, o]) => [id, (o.target ?? '').toLowerCase()])), plain = new Map<string, string>(), cache = {};
  for (const [id] of refs) t.shown.set(id, `\uFDD0${id}\uFDD1`);
  let toRead = MOST_REF_READ;
  for (const [id, o, para] of refs) {
    const mark = markOf.get(id)!;
    if (plain.has(mark)) continue;
    const text = toRead > 0 ? fieldText(o, t, para, pages, pageCount, cache) : '';
    toRead -= text.length;
    plain.set(mark, text);
  }
  // (one list for all the bookmarks with the same words, those on one paragraph)
  const lists = new Map<string, string[]>();
  const within = (mark: string): string[] => {
    const text = plain.get(mark) ?? '';
    let list = lists.get(text);
    if (!list) lists.set(text, list = [...new Set([...text.matchAll(REF_AT)].flatMap((m) => markOf.get(Number(m[1])) ?? []))]);
    return list;
  };
  const done = new Map<string, string>(), bare = new Map<string, string>();
  let left = MOST_REF_WORDS;
  /** The words of a bookmark with those of the references in them, but for the ones `round` in a circle with it. */
  const words = (mark: string, round: ReadonlySet<string>): string => {
    const text = plain.get(mark)!, own = text.replace(REF_AT, (at, n: string) => (markOf.has(Number(n)) ? '' : at));
    if (own === text) return text;
    bare.set(mark, own.trim());
    let room = Math.max(0, Math.min(MOST_WORDS, left) - own.length);
    const all = text.replace(REF_AT, (at, n: string) => {
      const of = markOf.get(Number(n));
      if (of === undefined) return at;
      if (round.has(of)) return '';
      // (cut before the half of a character that takes two)
      const w = (done.get(of) ?? '').slice(0, room).replace(/[\uD800-\uDBFF]$/, '');
      room -= w.length;
      return w;
    }).trim();
    left -= all.length;
    return all;
  };
  // (Tarjan's strongly connected components, without recursion: each circle of bookmarks comes after all that it holds)
  const index = new Map<string, number>(), low = new Map<string, number>(), open: string[] = [], isOpen = new Set<string>();
  const begin = (mark: string): { mark: string; next: string[]; at: number } => { index.set(mark, index.size); low.set(mark, index.size - 1); open.push(mark); isOpen.add(mark); return { mark, next: within(mark), at: 0 }; };
  for (const start of plain.keys()) {
    if (index.has(start)) continue;
    // bounded: each bookmark begins once, and each one within it is looked at once
    for (const path = [begin(start)]; path.length;) {
      const here = path[path.length - 1], { mark } = here, next = here.next[here.at++];
      if (next !== undefined) {
        if (!index.has(next)) path.push(begin(next));
        else if (isOpen.has(next)) low.set(mark, Math.min(low.get(mark)!, index.get(next)!));
        continue;
      }
      path.pop();
      const up = path[path.length - 1]?.mark;
      if (up !== undefined) low.set(up, Math.min(low.get(up)!, low.get(mark)!));
      if (low.get(mark) !== index.get(mark)) continue;
      const circle = new Set(open.splice(open.lastIndexOf(mark)));
      for (const m of circle) { isOpen.delete(m); done.set(m, words(m, circle)); }
    }
  }
  // (many references to one bookmark share its words, and count each time: they are all laid out)
  let shows = MOST_REF_WORDS;
  for (const [id] of refs) {
    const mark = markOf.get(id)!, all = done.get(mark) ?? '', own = bare.get(mark);
    if (own !== undefined) shows -= all.length;
    t.shown.set(id, own !== undefined && shows < 0 ? own : all);
  }
}

/** The letters that the references in a caption's text bring into its label, at most: with captions that each refer to the one before, a label doubled with each. */
const MOST_IN_LABEL = 5000;
/** The most letters that the references to captions show in all, each with everything before its caption's number: past it, one with a long text before the number shows only the last of it. */
const MOST_LABEL_WORDS = 2_000_000;
/** The letters before a caption's number that a reference shows all the same: a label such as "Supplementary Figure S12". */
const LEAST_IN_LABEL = 100;
/** How much the references to captions show in all (fieldTexts). */
interface LabelLimit { most: number; again?: ReadonlyMap<number, number>; reached?: boolean }

/**
 * What each field shows: a caption's number counts the captions of its name before it (the
 * third Figure caption shows 3); a reference shows its caption's label and number, as Word's
 * "label and number" does: the caption's text from its start up to the number ("Figure S3").
 * A reference to a compound shows just its number. A citation shows the numbers of the
 * references it cites (in the order references are first cited).
 * Text the markup view leaves out (`gone`: deleted text in No Markup) takes no number, and is given none here;
 * a reference still shown to a caption left out keeps the text it has with everything counted, until the deletion is accepted.
 * `limit`: how many letters the references to captions show in all before those with a long text before their number are cut short (`most`), and
 * whether some are, or would be in another order (`reached`, set here); `again` = how many more references there are to the caption of one.
 * `numbers`, if given, is filled with the count each caption number reached (a hidden one shows nothing, but a file writes the number it counts to).
 */
export function fieldTexts(t: Pick<DocText, 'runs' | 'objects'> & Partial<Pick<DocText, 'references' | 'citeStyle' | 'citeOptions' | 'notes' | 'paras' | 'props' | 'styles' | 'hf'>>, pages?: PageOf, pageCount?: number, gone?: (r: TextRun) => boolean, numbers?: Map<number, number>, limit: LabelLimit = { most: MOST_LABEL_WORDS }): Map<number, string> {
  const shown = new Map<number, string>();
  const counts = new Map<string, number>();
  const top = t.runs, whole = t;
  const resets = headingResets(t, gone);
  // numbers inside tables count in their place too
  t = { ...t, runs: flatRuns(t, false, gone) };
  const order = objectsInText(t.runs);
  let foot = 0, end = 0;
  // a compound number deleted while later mentions remain: the first of them is the number now
  const standIns = order.some((id) => t.objects[id]?.kind === 'ref') ? compoundStandIns(t, order) : null;
  for (const id of order) {
    const o = t.objects[id];
    if (o?.kind === 'ref' && standIns?.get(o.target) === id) {
      const n = (counts.get(COMPOUND) ?? 0) + 1;
      counts.set(COMPOUND, n);
      shown.set(id, String(n));
      shown.set(o.target, String(n));
      continue;
    }
    // footnotes and endnotes are numbered apart, each in its own format
    if (o?.kind === 'note') {
      if (o.mark) { shown.set(id, o.mark); continue; }
      shown.set(id, o.end ? noteLabel(++end, t.notes?.end ?? END_FORMAT) : noteLabel(++foot, t.notes?.foot ?? FOOT_FORMAT));
      continue;
    }
    if (o?.kind === 'form') { shown.set(id, formShown(o)); continue; }
    if (o?.kind === 'si') { shown.set(id, o.text || '??'); continue; }
    if (o?.kind !== 'seq') continue;
    // (one that starts again at each heading of a level, \s, counts from 0 after such a heading: what a hidden one with no number kept shows)
    const n = seqStep(o, resets?.(id, o) ? 0 : counts.get(o.name) ?? 0);
    counts.set(o.name, n);
    numbers?.set(id, n);
    // (one kept as Word had it but with no result in its file: the number it counts to; a hidden one shows nothing but its cached number stays in its text)
    shown.set(id, o.hidden ? SEQ_HIDDEN_TEXT : o.text || String(n));
  }
  if (order.some((id) => t.objects[id]?.kind === 'ref')) {
    // (a stray object character, which stands for nothing, shows nothing: taken out first, as a small file can have hundreds of thousands)
    const lined = flatRuns({ runs: top, objects: t.objects }, true, gone).map((r) => (r.obj === undefined && r.text.includes(OBJECT_CHAR) ? { ...r, text: r.text.split(OBJECT_CHAR).join('') } : r));
    const text = rt.plainText(lined);
    const at = objectOffsets(lined);
    const places: number[] = [];
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 0xfffc) places.push(i);
    const objAt = new Map<number, number | undefined>();
    let off = 0;
    for (const r of lined) { if (r.obj !== undefined) for (let k = 0; k < r.text.length; k++) objAt.set(off + k, r.obj); off += r.text.length; }
    let everything: Map<number, string> | null = null;
    // (what a caption with no reference of its own shows is found once for all the references to it, of which there can be thousands)
    const labels = new Map<number, string>(), shorts = new Map<number, string>(), lineAt = new Map<number, number>();
    // (each caption number's place, and the one before it)
    const before = new Map<number, number>();
    let last = -1, line = 0, toShow = limit.most, longest = LEAST_IN_LABEL;
    for (const i of places) {
      const x = objAt.get(i);
      if (x === undefined || t.objects[x]?.kind !== 'seq') continue;
      before.set(i, last);
      // (where its paragraph starts: looked for back to the caption before it only, as thousands can follow one very long paragraph)
      const end = text.slice(last + 1, i).lastIndexOf('\n');
      if (end >= 0) line = last + 1 + end + 1;
      lineAt.set(i, line);
      last = i;
    }
    for (const id of order) {
      const o = t.objects[id];
      if (o?.kind !== 'ref') continue;
      // (a hidden caption number shows nothing, in a reference to it too: no invisible character in its text)
      if (standIns?.has(o.target)) { shown.set(id, shown.get(o.target)!.split(SEQ_HIDDEN_TEXT).join('')); continue; }
      const target = at.get(o.target);
      if (target === undefined || !shown.has(o.target)) {
        if (gone) everything ??= fieldTexts(whole);
        shown.set(id, everything?.get(id) ?? 'Error! Reference source not found.');
        continue;
      }
      const seq = t.objects[o.target];
      if (seq?.kind === 'seq' && seq.name === COMPOUND) { shown.set(id, shown.get(o.target)!.split(SEQ_HIDDEN_TEXT).join('')); continue; }
      let start = lineAt.get(target);
      if (start === undefined) lineAt.set(target, (start = text.lastIndexOf('\n', target - 1) + 1));
      // (a short one is whole, however many there are)
      const short = target - start > Math.max(toShow, LEAST_IN_LABEL), known = short ? shorts : labels;
      longest = Math.max(longest, target - start);
      if (short) limit.reached = true;
      let label = known.get(target);
      if (label === undefined) {
        let again = false, room = short || toShow <= 0 ? LEAST_IN_LABEL : MOST_IN_LABEL, from = start;
        if (short) {
          from = Math.max(from, (before.get(target) ?? -1) + 1, target - LEAST_IN_LABEL);
          if (/[\uDC00-\uDFFF]/.test(text[from])) from++;
        }
        label = labelText(text, from, target, places, (i) => {
          const x = objAt.get(i), says = x === undefined ? '' : shown.get(x) ?? '';
          if (x === undefined || t.objects[x]?.kind !== 'ref') return says;
          // (cut before the half of a character that takes two)
          // (nor inside a number, which would be another caption's: Figure 1 of Figure 12, X of XII, 2. of 2.12: the word it is in is left out whole, but for one longer than any number)
          let end = room;
          if (says.length > room) while (end > room - 40 && end > 0 && /\S/.test(says[end]) && /\S/.test(says[end - 1])) end--; // bounded: by 40 letters
          const some = says.length > room ? says.slice(0, end).replace(/[\uD800-\uDBFF]$/, '') : says;
          again = true;
          room = some.length < says.length ? 0 : room - some.length;
          return some;
        }).split(SEQ_HIDDEN_TEXT).join('').trim();
        if (!again) known.set(target, label);
        // (gone through, whatever it shows)
        toShow -= Math.max(0, target - from - label.length);
      }
      toShow -= label.length * (1 + (limit.again?.get(id) ?? 0));
      shown.set(id, label);
    }
    if (toShow < longest) limit.reached = true;
  }
  // (citations in footnotes too, as note styles put them)
  if (Object.values(t.objects).some((o) => o.kind === 'cite')) for (const [id, s] of citationTexts({ ...t, runs: top }, gone)) shown.set(id, s);
  if (order.some((id) => t.objects[id]?.kind === 'field')) {
    const at = objectParas({ runs: top, objects: t.objects });
    // (a page number in a table is its row's, in a text box or an endnote its own)
    const inside = pages && order.some((id) => { const o = t.objects[id]; return o?.kind === 'field' && o.code === 'page'; }) ? innerPlaces({ runs: top, objects: t.objects }) : undefined;
    const doc = { runs: top, paras: t.paras ?? [], objects: t.objects, hf: t.hf, props: t.props, gone, shown }, cache = {}, refs: [number, FieldObj, number][] = [];
    for (const id of order) {
      const o = t.objects[id], para = at.get(id) ?? 0;
      if (o?.kind !== 'field') continue;
      if (o.code === 'ref') refs.push([id, o, para]);
      else shown.set(id, fieldText(o, doc, para, pages, pageCount, cache, inside?.get(id)) || (needsPages(o) ? '1' : ''));
    }
    // (a reference to a bookmark's words last, with its own idea of the words: the other fields in them are part of those, also those in the headers and footers)
    if (refs.length) {
      const all = withHfFields(doc, pages, pageCount, false, refs);
      for (const [id] of refs) shown.set(id, all.get(id)!);
    }
  }
  return shown;
}

/**
 * What each field shows, with every reference to a caption far into a long paragraph as it is past the limit, cut short: what a file saved
 * here may say. Empty where the text does not reach the limit: nothing is cut then, and "Figure 1" is no label of a caption with
 * a passage before it. `again`: as fieldTexts' limit has it.
 */
export function shortLabels(t: Parameters<typeof fieldTexts>[0], again?: ReadonlyMap<number, number>): Map<number, string> {
  const limit: LabelLimit = { most: MOST_LABEL_WORDS, again };
  fieldTexts(t, undefined, undefined, undefined, undefined, limit);
  return limit.reached ? fieldTexts(t, undefined, undefined, undefined, undefined, { most: 0 }) : new Map();
}

/**
 * What each field shows in a saved file: as fieldTexts in the view shown (`gone`), and for the fields
 * that view leaves out, still in the file as tracked changes, what they show with everything counted.
 */
export function savedFieldTexts(t: Parameters<typeof fieldTexts>[0], pages?: PageOf, pageCount?: number, gone?: (r: TextRun) => boolean, numbers?: Map<number, number>): Map<number, string> {
  const shown = fieldTexts(t, pages, pageCount, gone, numbers);
  if (!gone) return shown;
  const all = new Map<number, number>();
  for (const [id, s] of fieldTexts(t, pages, pageCount, undefined, all)) if (!shown.has(id)) shown.set(id, s);
  for (const [id, n] of all) if (numbers && !numbers.has(id)) numbers.set(id, n);
  return shown;
}

/**
 * For caption numbers that start again at each heading of a level (SEQ's \s n: at Heading n, and so at the headings above it), whether one
 * comes after such a heading with no number of its name between: null when the text has no styles or no such caption number. Each caption
 * number is asked in the order of the text, once.
 */
function headingResets(t: Pick<DocText, 'runs' | 'objects'> & Partial<Pick<DocText, 'paras' | 'styles'>>, gone?: (r: TextRun) => boolean): ((id: number, o: { name: string; switches?: string }) => boolean) | null {
  const styles = t.styles;
  if (!styles || !Object.values(t.objects).some((o) => o.kind === 'seq' && o.switches !== undefined && /\\s\s*\d/i.test(o.switches))) return null;
  const at = objectParas(t);
  const paras = fitParas(t.paras ?? [], paraCount(rt.plainText(t.runs)));
  const levels = paras.map((ps) => styleOf({ styles }, ps).outline ?? 0);
  if (gone) {
    // (a heading the view leaves out starts nothing again; paragraphs joined by a mark it leaves out are one, in the style of the first with text shown, or the last)
    const shows = levels.map(() => false), joined = levels.map(() => false);
    let q = 0;
    for (const r of t.runs) {
      const off = gone(r);
      r.text.split('\n').forEach((x, i) => { if (i) joined[q++] = off; if (x && !off) shows[q] = true; });
    }
    for (let a = 0; a < levels.length;) {
      let b = a;
      while (joined[b] && b + 1 < levels.length) b++;
      let own = a;
      while (own < b && !shows[own]) own++;
      for (let p = a; p <= b; p++) if (p !== own) levels[p] = 0;
      a = b + 1;
    }
  }
  // (each level's last heading at or before each paragraph, made when a caption number of that level is first met)
  const upTo = new Map<number, number[]>();
  const lastHead = (n: number, p: number): number => {
    let a = upTo.get(n);
    if (!a) { a = []; let last = -1; for (let q = 0; q < levels.length; q++) { if (levels[q] >= 1 && levels[q] <= n) last = q; a.push(last); } upTo.set(n, a); }
    return a[Math.min(p, a.length - 1)] ?? -1;
  };
  // (where the last number of each name was: a heading after it starts the count again)
  const seen = new Map<string, number>();
  return (id, o) => {
    // (one that repeats the number before it, \c, starts nothing again: it shows that number, as Word does; one set to a number, \r, is that number)
    if (o.switches !== undefined && /\\c\b/i.test(o.switches)) return false;
    const p = at.get(id) ?? 0;
    const before = seen.get(o.name);
    seen.set(o.name, p);
    const lv = o.switches === undefined ? null : /\\s\s*(\d)/i.exec(o.switches);
    if (!lv || /\\r\s*\d/i.test(o.switches!)) return false;
    const h = lastHead(Math.max(1, Number(lv[1])), p);
    return h >= 0 && (before === undefined || h > before);
  };
}

/** The paragraph each object is in (an object in a table's cell, also in a table in a cell at any depth: the outer table's paragraph). */
export function objectParas(t: Pick<DocText, 'runs' | 'objects'>): Map<number, number> {
  const out = new Map<number, number>();
  let p = 0;
  for (const r of t.runs) {
    if (r.obj !== undefined) {
      out.set(r.obj, p);
      // (without calling itself, each object once: a damaged file's table that holds itself is met once)
      const stack = [...innerObjects(t.objects[r.obj])];
      while (stack.length) {
        const inner = stack.pop()!;
        if (out.has(inner)) continue;
        out.set(inner, p);
        for (const x of innerObjects(t.objects[inner])) stack.push(x);
      }
    } else p += paraCount(r.text) - 1;
  }
  return out;
}

/** What a form field shows: its entry (five wide spaces when empty, as in Word), its box ticked or not, its item chosen. */
export function formShown(o: Extract<DocObject, { kind: 'form' }>): string {
  if (o.type === 'check') return o.checked ? '\u2612' : '\u2610';
  if (o.type === 'drop') return o.value || (o.value === '' && o.items?.includes('') ? EMPTY_FORM : o.items?.[0] || EMPTY_FORM);
  return o.value || EMPTY_FORM;
}

/** The most entries a drop-down form field of Word has, and what is said when one here has more. */
export const MAX_FORM_ITEMS = 25;
export const FORM_ITEMS_NOTE = `Drop-down lists with more than ${MAX_FORM_ITEMS} entries were saved with the first of them and the one chosen, ${MAX_FORM_ITEMS} in all: Word's drop-down form fields hold no more.`;
/** The entries of a drop-down a Word file or an .rtf file holds: the first ones, and the one chosen where it comes after them. */
export function formItems(o: Extract<DocObject, { kind: 'form' }>): string[] {
  const all = o.items ?? [], first = all.slice(0, MAX_FORM_ITEMS);
  if (o.value !== undefined && all.includes(o.value) && !first.includes(o.value)) first[MAX_FORM_ITEMS - 1] = o.value;
  return first;
}

/** How form fields are shaded (Word's grey). */
export const FORM_SHADE = '#d9d9d9';

/** An empty text field's look in Word: five en spaces, shaded. */
export const EMPTY_FORM = '\u2002'.repeat(5);

/** A caption's label and number: its paragraph's text from its start (or later: `from`) through the number at `at`. `places`: where the object characters of the text are, in order; `says`: what the one at a place shows. */
function labelText(text: string, from: number, at: number, places: readonly number[], says: (i: number) => string): string {
  // (the text between two objects is taken whole, their places known beforehand: letter by letter, or a search for each, took seconds with thousands of captions)
  let out = '', lo = 0, hi = places.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (places[mid] < from) lo = mid + 1; else hi = mid; }
  for (; lo < places.length && places[lo] <= at; lo++) {
    out += text.slice(from, places[lo]) + says(places[lo]);
    from = places[lo] + 1;
  }
  return out + text.slice(from, at + 1);
}

/** The kinds of caption, with what each counts. */
export const CAPTION_NAMES = ['Figure', 'Scheme', 'Table', 'Chart', 'Equation'] as const;

/**
 * A new caption paragraph's runs: "Figure 1. " with the label and number in bold, as journals
 * set them, then a space for the caption itself. `prefix` goes before the number (S for S1).
 */
export function captionRuns(name: string, prefix: string, seqId: number, style: rt.RunStyle): TextRun[] {
  const bold = { ...style, bold: true };
  return [
    { ...bold, text: `${name} ${prefix}` },
    objectRun(seqId, bold),
    { ...bold, text: '.' },
    { ...style, text: ' ' },
  ];
}

// ---------------------------------------------------------------- paragraphs

/** The paragraph range around an offset (start, end, index). */
export function paragraphAt(t: Pick<RichText, 'runs'>, offset: number): { index: number; start: number; end: number } {
  const text = rt.plainText(t.runs);
  let index = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) index++;
  return { index, ...paraRange(text, index) };
}

/** Text of a document without objects (for word counts, searching and plain copies). */
export function documentPlainText(t: Pick<DocText, 'runs' | 'objects'> & Partial<Pick<DocText, 'references' | 'citeStyle' | 'citeOptions' | 'notes'>>): string {
  const shown = fieldTexts(t);
  let out = '';
  for (const r of t.runs) {
    if (r.obj === undefined) { out += r.text; continue; }
    const s = shown.get(r.obj);
    // (a hidden caption number is nothing: no invisible character in a plain copy)
    if (s !== undefined) out += s.split(SEQ_HIDDEN_TEXT).join('');
  }
  return out;
}

/** The document's default tab stops apart, in points (Word's 0.5 in when not set). */
export function defaultTabOf(t: { defaultTab?: number }): number {
  return t.defaultTab !== undefined && Number.isFinite(t.defaultTab) && t.defaultTab > 0 ? t.defaultTab : DEFAULT_TAB;
}
