// Laying out styled text: where every piece of text goes, line by line. One layout serves the
// page (captions and text boxes), the pictures made for Word and PowerPoint, and the text
// editor (caret, selection, clicking into text), so all of them agree to the point.
//
// A text has paragraphs (split at line breaks), each with its own list bullet or number,
// indent, spacing and alignment. In a text box (`wrap` set) lines also break between words to
// fit its width; a word longer than the width sticks out, as in ChemDraw. Coordinates are in points with
// the origin at the left end of the first line's baseline, as captions are placed.

import { UNSEEN, midCharacter } from './graphemes';
import type { Justify, ParaStyle, TabStop, TextFx, TextRun } from '../model';
import { textFx } from './fx';
import type { Rect } from '../geom';
import { formulaReader } from '../richtext';
import { fitParas, laidParas, listMarkers, paraCount } from './paragraphs';
import { fallbackFonts, lineFactor } from './font-standins';
import { bracketDirs, dirChunks, hasRtl, visualOrder, type Dir } from './bidi';
import { wordLook, type WordLook } from './word-look';
import { anyWithin } from '../sorted';
import { trimEndSpaces } from './space-runs';
import { charCount, charsBefore, charStarts, lineAround } from './clusters';

export const FONT_STACK = "Arial, 'Liberation Sans', Helvetica, sans-serif";

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'math']);

/**
 * A font's name as CSS can read it in a font list: quoted, unless it is already quoted, a list,
 * or a generic family. Unquoted, a name with a word starting with a digit (Source Sans 3) is not
 * valid CSS, and the browser then ignores the whole font setting.
 */
export function cssFamily(name: string): string {
  const n = name.trim();
  if (!n || /^['"]/.test(n) || n.includes(',') || GENERIC.has(n.toLowerCase())) return n;
  return `"${n.replace(/["\\]/g, '')}"`;
}

/**
 * A font, then the usual fallbacks: first a free font with the same letter widths where there is
 * one (Carlito for Calibri, Caladea for Cambria, Times New Roman or Tinos for a serif font), so
 * text keeps its line breaks on a computer without the font.
 */
export const withStack = (font: string): string => {
  const extra = fallbackFonts(font);
  return `${cssFamily(font)}, ${extra.length ? `${extra.map(cssFamily).join(', ')}, ` : ''}${FONT_STACK}`;
};

/**
 * Added to the style a document measures unkerned text with (Word's kerning off). Only documents'
 * measures (documentMeasure) are given it; they take it off before measuring on screen.
 */
export const NO_KERN = 'nokern ';

/** Width in points of text in a font: (text, size in points, CSS font family, 'bold '/'italic '). */
export type Measure = (text: string, size: number, family: string, style: string) => number;

/** What a text needs for its layout (a caption has all of these). */
export interface TextFrame {
  runs: TextRun[];
  paras?: ParaStyle[];
  justify: Justify;
  wrap?: number;
  width?: number;
  lineHeight?: number;
  lineSpacing?: number;
  /** ChemDraw's variable line spacing: each line goes down by how far the ink of its own line reaches up and the line above's reaches down (inkGap). */
  inkLines?: boolean;
  /**
   * Single line spacing as a multiple of the text size, for lines that step down by the size of
   * the line above (not `boxes`): SINGLE when not given. Slides give PPT_SINGLE, PowerPoint's.
   */
  single?: number;
  /** Bullets and numbers worked out elsewhere (a document lays out one paragraph at a time). */
  markers?: (string | null)[];
  /** How each paragraph's number is set ('bold ', 'italic '...): documents set it in the paragraph style's (Word's); plain when not given. */
  markerStyles?: string[];
  /** The font of a paragraph with no text (a document's empty paragraph is as tall as its style's font makes it). */
  font?: string;
  /**
   * Lines stack as boxes of single spacing (times the line spacing), as in Word. Without it a
   * line steps down by the size of the line above, as ChemDraw's captions do.
   */
  boxes?: boolean;
  /** How big a figure is, or what a field shows, given the room the line has (documents). */
  inline?: (id: number, room: number) => InlineBox | null;
  /**
   * Documents: room taken from a line by figures beside it (text wrapping round them). Asked
   * for each line with the top of its box (from the top of the first line's box) and its
   * height; gives how much to leave at the left and right, or how far down to move the line
   * to get past them. The tops are worked out as the lines are filled, from the lines' own heights; a line
   * with a picture or larger text in it is asked for again at the height it turns out to have.
   * `line` is the line's number in its paragraph (asked again for one moved down).
   */
  narrow?: (top: number, height: number, line: number) => Narrow | null;
  /** Columns in a text box (with `wrap` its whole width), and the room between them in points. */
  cols?: number;
  colGap?: number;
  /** A text box of fixed height (from the top of its first line): columns fill to it, and shrink-to-fit fits the text in it. */
  boxH?: number;
  /** The margins at the top and bottom of that box, where it has them (InBox): the text has the room between them. */
  inBox?: { t: number; b: number };
  /** AutoFit: 'shrink' makes the text smaller until it fits in boxH; otherwise it doesn't change size. */
  fit?: 'shrink' | 'fixed';
  /** A slide's placeholder. */
  ph?: string;
  /** Which way a slide's text runs. Text that runs down or up has lines as long as its box is high, which can be too short for a word: it is cut there, as PowerPoint cuts it, and doesn't run off the slide. */
  dir?: string;
  /** Automatic hyphenation (documents): words that don't fit are broken where the hyphenation patterns allow. */
  hyphenate?: Hyphenation;
  /** How far apart the default tab stops are (points): DEFAULT_TAB when not given (a document's own, from Paragraph > Tabs). */
  defaultTab?: number;
}

/** How words are hyphenated at the ends of lines, as Word's Hyphenation Options. */
export interface Hyphenation {
  /** Where a word may be broken: offsets into it (after the first letters, before the last). */
  points: (word: string) => number[];
  /** Hyphenation zone: a word is broken only if leaving it whole would leave more than this much room (points). */
  zone: number;
  /** At most this many lines one after another ending in a hyphen (0: no limit). */
  limit: number;
  /** Words in capitals are broken too. */
  caps: boolean;
}

/** Room a line gives up to a figure beside it, or how far it moves down past one. */
export interface Narrow { left: number; right: number; down?: number }

/** A figure in a line (sitting on the baseline), or a field's text. */
export type InlineBox = { w: number; ascent: number; descent?: number } | { text: string };

/** Which of a text's lines are drawn as two. */
export interface Twice { under?: boolean; through?: boolean }
const twiceOf = (r: TextRun): Twice | undefined => {
  const under = !!r.underline && (r.ukind === 'double' || r.ukind === 'dbl'), through = !!r.strike && !!r.dstrike;
  return under || through ? { ...(under ? { under } : {}), ...(through ? { through } : {}) } : undefined;
};

/** A piece of a line in one style. */
export interface Glyphs {
  text: string;
  /**
   * Drawn right to left (Hebrew, Arabic, and spaces or punctuation among them): its first character
   * at its right end, brackets turned. Set where a line has right-to-left text.
   */
  rtl?: boolean;
  /** Its text's own direction, in a line with right-to-left text: right to left, left to right or digits (unset: spaces and punctuation). */
  dir?: Exclude<Dir, 'N'>;
  /** Its direction is only the one rule N0 gave its brackets (a piece of brackets alone): not a letter that makes digits after it left to right (W7). */
  paired?: boolean;
  /** Word's character effects it shows (word-look.ts). */
  look?: WordLook;
  /** Where its first character is in the whole text (line breaks count one). */
  start: number;
  /** Left end of the piece and its width, in points from the origin. */
  x: number;
  w: number;
  /** Shift of the baseline (down for subscripts, up for superscripts). */
  dy: number;
  /** Size the piece is drawn at (subscripts are smaller than their run). */
  size: number;
  /** CSS font family list, and 'italic ' / 'bold ' for the style. */
  family: string;
  style: string;
  color?: string;
  underline?: boolean;
  /** A line through the piece (deleted text, while changes are tracked). */
  strike?: boolean;
  /** Which of its lines are two: a double underline, a double strikethrough. */
  twice?: Twice;
  /** Background colour behind the piece (a highlighter). */
  highlight?: string;
  /** Character spacing: points added after each character. */
  spacing?: number;
  /** Text effects: kerning off, no fill, see-through, an outline, a shadow. */
  fx?: TextFx;
  /** Measured with kerning off (a document's text): the places inside the piece are too. */
  unkerned?: true;
  /** Extra width each space gets in a justified line. */
  spread?: number;
  /** Extra width between two Chinese or Japanese characters in a justified line (stretchesAt). */
  wide?: number;
  /** A figure, table or field (documents): its id. Its one character isn't drawn. */
  obj?: number;
  /** What a field shows (a figure number, a page number). */
  shown?: string;
  /** Text shown that is not in the text (a bibliography's lines): drawn, but the caret passes it by. */
  decor?: boolean;
  /** A tab (its one character isn't drawn), with the dots or line that lead across it to its tab stop. */
  tab?: boolean;
  leader?: TabStop['leader'];
  /** Not drawn and no width: text a markup view hides (deleted text in Simple Markup). The caret still passes through it. */
  hidden?: boolean;
  /** Where shown text that is not in the text links to (a contents line: its heading, as `#name`). Text's own links are on its runs. */
  link?: string;
}

export interface LaidLine {
  /** Paragraph this line belongs to. */
  para: number;
  /** Its text in the whole text: from `start` up to `end` (after any spaces it ends with). */
  start: number;
  end: number;
  /** Baseline, and how far the text reaches above and below it. */
  y: number;
  ascent: number;
  descent: number;
  /** The size of the largest text on the line (not counting sub- and superscripts' smaller size). */
  size: number;
  /** Documents: the line's box above and below the baseline (with the line spacing). */
  above?: number;
  below?: number;
  /** Where the text of the line starts (after its indent) and the room it has. */
  left: number;
  room: number;
  /** Where the line's text begins once lined up (left, centred or right). */
  x: number;
  /** Width of the text, not counting spaces at the end. */
  width: number;
  pieces: Glyphs[];
  /** The bullet or number in front of a list item's first line. */
  marker?: Glyphs;
  /** Room given up at the right to a figure beside the line (documents). */
  cutRight?: number;
  /** Room given up at the left to a figure beside the line (documents: in `left` too; kept for right-to-left lines). */
  cutLeft?: number;
  /** Documents in columns: the left and right of the line's column (clicks find lines in it). */
  band?: [number, number];
  /** The last line of its paragraph. */
  last: boolean;
  /** Its paragraph's shading, and where that starts and ends on this line, from the start indent to the end one. */
  shade?: { color: string; x1: number; x2: number };
  /** A line of a block that a field shows (a bibliography): the field's id. */
  block?: number;
  /** A table's row (the table is `block`): which row it is. */
  row?: number;
}

export interface TextLayout {
  lines: LaidLine[];
  /** Width of the text box: the wrap width, the width from a file, or the longest line. */
  boxWidth: number;
  /** The area the text covers, from the origin (a text box covers its whole width). */
  box: Rect;
  /** Number of characters in the text, line breaks included. */
  length: number;
  measure: Measure;
  /** Shrunk to fit its box: the share of its size the text is drawn at. */
  fontScale?: number;
}

const NO_CUT: Narrow = { left: 0, right: 0 };

/** Word's default tab stops: every half inch from the left margin. */
export const DEFAULT_TAB = 36;
/** Small capitals' size, as a part of the text's. */
export const SMALL_CAPS = 0.8;

/** Fraction of the text size above and below the baseline (Arial). */
export const ASCENT = 0.8;
export const DESCENT = 0.25;
/**
 * How narrow Word (2013 on) lets the spaces of a justified line get to fit one more word on it,
 * as a part of their width. Measured from Word's own PDF of a document: the narrowest spaces in
 * its justified lines are about 0.76 to 0.8 of a space (LibreOffice's Word-compatible
 * justification allows 0.8); not a value Word publishes.
 */
export const SQUEEZE = 0.8;
/** Single line spacing as a multiple of the text size. */
export const SINGLE = 1.15;
/**
 * PowerPoint's single line spacing as a multiple of the text size: it spaces lines at the
 * percentage times 1.2 times the size (90% of 20 pt is 21.6 pt, 120% is 28.8 pt). Used for text
 * on slides (TextFrame.single); Word's line spacing is its own.
 */
export const PPT_SINGLE = 1.2;
/** Fraction of the text size PowerPoint puts above a first line's baseline (Arial's ascent). */
export const PPT_ASCENT = 0.905;

/**
 * ChemDraw's variable line spacing, measured from its own drawings (Arial and Times New Roman,
 * 10 and 20 point): a line's baseline is 7/6 of its ink's height above the baseline below the
 * line above's, plus how far the line above's ink reaches below it. So AAA under BBB is 0.83 of
 * the size apart, x under x 0.61, and lll under ggg 1.04. A line with no ink counts as capitals.
 */
function inkGap(above: LaidLine, line: LaidLine): number {
  const reach = (l: LaidLine) => {
    let up = 0, down = 0;
    for (const p of l.pieces) {
      if (!p.text.trim()) continue;
      const [a, d] = inkOf(p.text, p.size, p.family, p.style);
      up = Math.max(up, a - p.dy);
      down = Math.max(down, d + p.dy);
    }
    return up > 0 ? [up, down] : [0.716 * l.size, 0];
  };
  return (7 / 6) * reach(line)[0] + reach(above)[1];
}

let inkCtx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null | undefined;
/** How far text's ink reaches above and below its baseline: the browser's measure, else a close guess. */
function inkOf(text: string, size: number, family: string, style: string): [number, number] {
  if (inkCtx === undefined) {
    try { inkCtx = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8).getContext('2d') : typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null; } catch { inkCtx = null; }
  }
  if (inkCtx) {
    inkCtx.font = `${style}100px ${family}`;
    const m = inkCtx.measureText(text);
    if (Number.isFinite(m.actualBoundingBoxAscent) && Number.isFinite(m.actualBoundingBoxDescent)) return [(m.actualBoundingBoxAscent / 100) * size, (m.actualBoundingBoxDescent / 100) * size];
  }
  // capitals, digits and letters with ascenders; x-height letters; descenders (Arial's proportions)
  const up = /[A-Z0-9bdfhiklt()[\]{}|/\\'"!?#$%&@]/.test(text) ? 0.716 : /[a-z]/.test(text) ? 0.53 : 0.716;
  const down = /[gjpqy()[\]{}|,;Q]/.test(text) ? 0.21 : 0;
  return [up * size, down * size];
}

interface Seg {
  text: string; start: number; size: number; base: number; dy: number; family: string; style: string; color?: string; underline?: boolean; strike?: boolean; twice?: Twice; highlight?: string;
  /** Character spacing: points added after each character. */
  spacing?: number;
  /** Word's character effects it shows (word-look.ts). */
  look?: WordLook;
  /** Text effects (kerning, fill, outline, shadow). */
  fx?: TextFx;
  /** Raised or lowered by some points (Word's position): a document's line makes room for it. */
  raised?: boolean;
  /** A figure, table or field (documents): its id, and once laid out its width, what it shows and its height. */
  obj?: number; w?: number; shown?: string; objAscent?: number; objDescent?: number;
  /** A tab: its width (`w`) is worked out from where it starts and its tab stop. */
  tab?: boolean; leader?: TabStop['leader'];
  /** Not shown, and taking no room (tracked changes a markup view hides). */
  hide?: boolean;
}

/**
 * Text in capitals (all caps), or in small capitals: lower-case letters as capitals, smaller.
 * Letters whose capital is longer (ß) stay as they are, so every place in the text keeps its offset.
 */
function capsParts(text: string, small: boolean): { text: string; small: boolean }[] {
  const out: { text: string; small: boolean }[] = [];
  for (const ch of text) {
    const up = ch.toUpperCase();
    const lower = up !== ch && up.length === ch.length;
    const t = lower ? up : ch;
    const sm = small && lower;
    const last = out[out.length - 1];
    if (last && last.small === sm) last.text += t;
    else out.push({ text: t, small: sm });
  }
  return out;
}

/** Cut runs into pieces of one look, with formula style worked out, paragraph by paragraph. */
/**
 * Subscripts and superscripts: their size and how far they are lowered and raised, as fractions of
 * the text's size. Drawings and slides keep the program's own; documents (lines stacked as boxes,
 * as Word's) use Word's, measured on Word's own PDFs (12 pt Times New Roman: 8 pt figures, a
 * subscript's baseline 0.08 em down, a superscript's a third of an em up), so text spaced for Word
 * (a subscript lowered more with Word's position) doesn't reach the next line.
 */
export const SCRIPTS = { size: 0.75, sub: 0.22, sup: 0.42 };
export const WORD_SCRIPTS = { size: 2 / 3, sub: 0.08, sup: 1 / 3 };

function segments(runs: TextRun[], defaultSize: number, n: number, sc = SCRIPTS, font?: string): { segs: Seg[][]; sizes: number[]; fams: string[] } {
  const segs: Seg[][] = Array.from({ length: n }, () => []);
  // the size (and font) an empty paragraph takes: that of the text its line break was typed in
  const sizes: number[] = Array.from({ length: n }, () => 0);
  const fams: string[] = Array.from({ length: n }, () => (font ? withStack(font) : FONT_STACK));
  let p = 0, off = 0;
  const partsOf = formulaReader(runs);
  if (runs.length) { sizes[0] = runs[0].size ?? defaultSize; if (runs[0].font) fams[0] = withStack(runs[0].font); }
  for (const [k, r] of runs.entries()) {
    const from0 = { p, k: segs[p]?.length ?? 0 };
    collect(r, k);
    // hidden text (a markup view's): every piece the run made
    if (r.hide) for (let q = from0.p; q <= Math.min(p, n - 1); q++) for (const sg of segs[q].slice(q === from0.p ? from0.k : 0)) sg.hide = true;
  }
  return { segs, sizes, fams };

  function collect(r: TextRun, k: number): void {
    const base = r.size ?? defaultSize;
    const style = `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}`;
    const family = r.font ? withStack(r.font) : FONT_STACK;
    if (r.obj !== undefined) {
      // each object character is a piece of its own (a field in superscript, a citation, shows its text raised)
      const size = r.sub || r.sup ? base * sc.size : base;
      // a run raised or lowered by some points (Word's position) moves on top of that
      const dy = (r.sub ? base * sc.sub : r.sup ? -base * sc.sup : 0) - (r.raise ?? 0);
      for (const ch of r.text) {
        if (ch === '\n') { off++; p++; if (p < n) { sizes[p] = base; fams[p] = family; } continue; }
        if (p < n) segs[p].push({ text: ch, start: off, size, base, dy, family, style, color: r.color, underline: r.underline, strike: r.strike, twice: twiceOf(r), highlight: r.highlight, obj: r.obj });
        off += ch.length;
      }
      return;
    }
    const from = { p, k: segs[p]?.length ?? 0 };
    const parts = r.formula && !r.sub && !r.sup ? partsOf(k) : [{ text: r.text, pos: r.sub ? 'sub' : r.sup ? 'sup' : 'base' }];
    for (const part of parts) {
      const small = part.pos !== 'base';
      const size = small ? base * sc.size : base;
      const dy = (part.pos === 'sub' ? base * sc.sub : part.pos === 'sup' ? -base * sc.sup : 0) - (r.raise ?? 0);
      const chunks = part.text.split('\n');
      chunks.forEach((t, i) => {
        if (i > 0) {
          off++;
          p++;
          if (p < n) { sizes[p] = base; fams[p] = family; }
        }
        if (!t || p >= n) { off += t.length; return; }
        // tabs are pieces of their own (their width depends on where they are)
        t.split('\t').forEach((piece, k) => {
          if (k > 0) {
            segs[p].push({ text: '\t', start: off, size, base, dy, family, style, color: r.color, underline: r.underline, strike: r.strike, twice: twiceOf(r), highlight: r.highlight, tab: true, w: 0 });
            off++;
          }
          if (!piece) return;
          const caps = r.smallCaps || r.allCaps ? capsParts(piece, !!r.smallCaps && !r.allCaps) : [{ text: piece, small: false }];
          for (const c of caps) {
            segs[p].push({ text: c.text, start: off, size: c.small ? size * SMALL_CAPS : size, base, dy, family, style, color: r.color, underline: r.underline, strike: r.strike, twice: twiceOf(r), highlight: r.highlight });
            off += c.text.length;
          }
        });
      });
    }
    // character spacing goes on every piece the run made
    if (r.spacing) for (let q = from.p; q <= Math.min(p, n - 1); q++) for (const sg of segs[q].slice(q === from.p ? from.k : 0)) sg.spacing = r.spacing;
    // and so do its text effects
    const fx = textFx(r);
    if (fx) for (let q = from.p; q <= Math.min(p, n - 1); q++) for (const sg of segs[q].slice(q === from.p ? from.k : 0)) sg.fx = fx;
    // and Word's character effects kept from the file
    const look = r.wrx || r.wfx ? wordLook(r) : undefined;
    if (look) for (let q = from.p; q <= Math.min(p, n - 1); q++) for (const sg of segs[q].slice(q === from.p ? from.k : 0)) sg.look = look;
    if (r.raise) for (let q = from.p; q <= Math.min(p, n - 1); q++) for (const sg of segs[q].slice(q === from.p ? from.k : 0)) sg.raised = true;
  }
}

/**
 * Where a line may break in Chinese and Japanese, by the Unicode Line Breaking Algorithm (UAX #14,
 * https://www.unicode.org/reports/tr14/; its classes from LineBreak.txt): either side of an
 * ideograph, kana or full-width character (ID, LB31), but not before what closes or goes on what
 * is in front of it (LB13: CL, CP, EX, IS, SY; LB21: NS with the small kana, BA, HY; LB22: IN;
 * LB23a: PO; LB9: combining marks), nor after what opens (LB14: OP; LB23a: PR), nor just inside
 * quotation marks (LB19, LB19a), nor beside a no-break space or word joiner (LB11, LB12).
 */
const WIDE = /[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Bopo}\u3000-\u303f\u30fb\u30fc\u3200-\u33ff\uff01-\uff9f\uffe0-\uffe6]/u;
const NO_BREAK_BEFORE = /[\s\p{M}、。〉》」』】〕〗〙〛〞〟，．：；！？）］｝｠｡｣､･ﾞﾟ々〻゛゜ゝゞ・ー〜゠ヽヾぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ\u31f0-\u31ff\uff67-\uff70,.:;!?)\]}\/|"'’”»›…‥‼⁇⁈⁉\-‐‑–—%‰°℃℉′″％￠¢\u00ad\u200b-\u200d\u2060\ufeff\ufffc]/u;
const NO_BREAK_AFTER = /[〈《「『【〔〖〘〚〝（［｛｟｢([{"'‘“«‹$£¥€№±＄￡￥￦\u00a0\u00ad\u2007\u200d\u202f\u2011\u2060\ufeff]/u;
/** Marks that go on the character before them: accents, and the kana's voicing marks. */
const JOINED = /[\p{M}ﾞﾟ゛゜]/u;
/** A quick look for such text, a code unit at a time, so other text is not gone through for it (Hangul, which has spaces between words, is caught too and left as it is). */
const MAYBE_WIDE = /[\u2e80-\ufaff\uff00-\uffef\ud840-\ud8bf]/;

/** Brackets that open, and what stays close to the character before it (closing brackets, commas, full stops, question marks and the like). */
const OPENS = /[〈《「『【〔〖〘〚〝（［｛｟｢]/;
const STAYS_CLOSE = /[、。〉》」』】〕〗〙〛〞〟，．！？：；）］｝｠｡｣､]/;

/**
 * Whether a justified line may be stretched before the character at `i`: between two Chinese or Japanese
 * ones, but not just inside a bracket, nor before a comma or full stop
 * (the W3C's Requirements for Japanese Text Layout, on where a line may be spaced out).
 */
export function stretchesAt(text: string, i: number): boolean {
  if (i <= 0 || i >= text.length) return false;
  const low = (k: number): boolean => { const c = text.charCodeAt(k); return c >= 0xdc00 && c <= 0xdfff; };
  if (low(i)) return false;
  const ch = low(i + 1) ? text.slice(i, i + 2) : text[i];
  // (asked first: in a long run of marks each of them would look back over the whole run)
  if (!WIDE.test(ch) || JOINED.test(ch) || STAYS_CLOSE.test(ch)) return false;
  // (a character with a mark on it counts as itself)
  let b = i - 1;
  while (b > 0 && JOINED.test(text[b])) b--;
  const prev = low(b) ? text.slice(Math.max(0, b - 1), b + 1) : text[b];
  return WIDE.test(prev) && !OPENS.test(prev);
}

/** Whether a line may break before the character at `i` for the Chinese or Japanese either side of it. */
function wideBreak(text: string, i: number): boolean {
  const low = (k: number): boolean => { const c = text.charCodeAt(k); return c >= 0xdc00 && c <= 0xdfff; };
  if (low(i)) return false;
  const prev = low(i - 1) ? text.slice(Math.max(0, i - 2), i) : text[i - 1], ch = low(i + 1) ? text.slice(i, i + 2) : text[i];
  return (WIDE.test(ch) || WIDE.test(prev)) && !NO_BREAK_BEFORE.test(ch) && !NO_BREAK_AFTER.test(prev);
}

/**
 * Text in Thai, Lao, Burmese and Khmer, written with no spaces between words: UAX #14 leaves its line breaks to a
 * dictionary (class SA), which the browser has (Intl.Segmenter). Without one it is left whole, as before.
 */
const UNSPACED = /[\u0e01-\u0e3a\u0e40-\u0e4f\u0e81-\u0eff\u1000-\u109f\u1780-\u17df\ua9e0-\ua9fe\uaa60-\uaa7f]+/g;
const MAYBE_UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\ua9e0-\ua9fe\uaa60-\uaa7f]/;
/** What goes on the line of the word before it: the marks for a repeat and a word cut short, a full stop, and marks written on a letter. */
const UNSPACED_STAYS = /^[\u0e2f\u0e30\u0e32\u0e33\u0e45\u0e46\u0eb0\u0eb2\u0eb3\u0eaf\u0ec6\u104a\u104b\u17d4-\u17d7\p{M}]|^[\u1000-\u109f][\u1039\u103a]/u;
/** What the next letter belongs to: a vowel written before its consonant, and the signs that stack one consonant under another. */
const UNSPACED_GOES_ON = /[\u0e40-\u0e44\u0ec0-\u0ec4\u1039\u17d2]$/;
let words: Intl.Segmenter | null | undefined;

/** Where a line may break inside words written together (Thai, Lao, Burmese, Khmer), or null for none. */
function unspacedBreaks(text: string): Set<number> | null {
  // (a zero-width space marks the end of a word: LB8)
  const marked = text.includes('\u200b'), out = new Set<number>();
  if (marked) for (let i = 1; i < text.length; i++) if (text[i - 1] === '\u200b' && !/[\s\u200b]/.test(text[i])) out.add(i);
  if (!MAYBE_UNSPACED.test(text)) return marked ? out : null;
  words ??= typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
  if (!words) return marked ? out : null;
  for (const m of text.matchAll(UNSPACED)) {
    for (const s of words.segment(m[0])) if (s.index && !UNSPACED_STAYS.test(m[0].slice(s.index, s.index + 2)) && !UNSPACED_GOES_ON.test(m[0][s.index - 1])) out.add(m.index + s.index);
  }
  return out;
}

/** A word (no spaces in it) cut where a line may break in Chinese, Japanese, Thai, Lao, Burmese or Khmer text; whole for any other. */
export function widePieces(word: string): string[] {
  const wide = MAYBE_WIDE.test(word), unspaced = unspacedBreaks(word);
  if (!wide && !unspaced) return [word];
  const out: string[] = [];
  let from = 0;
  for (let i = 1; i < word.length; i++) if ((wide && wideBreak(word, i)) || unspaced?.has(i)) { out.push(word.slice(from, i)); from = i; }
  out.push(word.slice(from));
  return out;
}

/**
 * Places a line may break before (offsets into the paragraph): after spaces, and after a hyphen
 * or slash inside a word, as ChemDraw breaks lines; between Chinese and Japanese characters
 * (wideBreak) and between the words of Thai, Lao, Burmese and Khmer; and either side of a figure (`around`).
 * Documents (`word`) break as Word does: after a tab, a hyphen or dash, but not after a slash ("EtOAc/hexanes")
 * or a degree sign.
 */
export function breakPoints(text: string, around: ReadonlySet<number> = new Set(), word = false): number[] {
  const out: number[] = [];
  const wide = MAYBE_WIDE.test(text), unspaced = unspacedBreaks(text);
  for (let i = 1; i < text.length; i++) {
    const prev = text[i - 1], ch = text[i];
    if ((prev === ' ' || (prev === '\t' && word)) && ch !== ' ') out.push(i);
    else if ((around.has(i) || around.has(i - 1)) && ch !== ' ') out.push(i);
    else if ((prev === '-' || prev === '–' || prev === '—' || (prev === '/' && !word)) && ch !== ' ' && i >= 2 && /[\p{L}\p{N})\]]/u.test(text[i - 2]) && !(wide && NO_BREAK_BEFORE.test(ch))) out.push(i);
    // ChemDraw also breaks between a degree sign and a letter ("−78 °" | "C")
    else if (prev === '°' && !word && /\p{L}/u.test(ch)) out.push(i);
    else if ((wide && wideBreak(text, i)) || unspaced?.has(i)) out.push(i);
  }
  out.push(text.length);
  return out;
}

interface Word { start: number; end: number; body: number; spaces: number; /** Longer than `body` says, which is itself more than any line has room for. */ more?: boolean }

/** Word's soft (optional) hyphen: no width, and a hyphen only where a line breaks at it. */
const SHY = '\u00ad';
const unshy = (t: string): string => (t.includes(SHY) ? t.split(SHY).join('') : t);

export function layoutText(f: TextFrame, defaultSize: number, measure: Measure): TextLayout {
  if (f.inBox && f.boxH) return layoutText({ ...f, inBox: undefined, boxH: Math.max(1, f.boxH - f.inBox.t - f.inBox.b) }, defaultSize, measure);
  if (f.fit === 'shrink' && f.boxH && f.boxH > 0) return shrunk(f, defaultSize, measure);
  if (f.cols && f.cols > 1 && f.wrap !== undefined) return inColumns(f, defaultSize, measure);
  return layoutPlain(f, defaultSize, measure);
}

/** Height of a layout from the top of its first line to the bottom of its last. */
const heightOf = (lay: TextLayout) => lay.box.y2 - lay.box.y1;

/**
 * Shrink text on overflow: the largest size, in steps of PowerPoint's fontScale, at which the
 * text fits its box's height.
 */
function shrunk(f: TextFrame, defaultSize: number, measure: Measure): TextLayout {
  const plain = { ...f, fit: undefined };
  const full = layoutText(plain, defaultSize, measure);
  if (heightOf(full) <= f.boxH! + 0.01) return full;
  const at = (k: number) => layoutText({
    ...plain,
    runs: f.runs.map((r) => ({ ...r, size: (r.size ?? defaultSize) * k })),
    lineHeight: f.lineHeight !== undefined ? f.lineHeight * k : undefined,
  }, defaultSize * k, measure);
  let lo = 0.25, hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (heightOf(at(mid)) <= f.boxH!) lo = mid; else hi = mid;
  }
  const k = Math.floor(lo * 40) / 40;
  return { ...at(k), fontScale: k };
}

/**
 * Text in columns: laid out to a column's width, then its lines shared between the columns,
 * filling each to the box's height (or evenly, in a box that grows with its text).
 */
function inColumns(f: TextFrame, defaultSize: number, measure: Measure): TextLayout {
  const n = Math.max(2, Math.min(16, Math.round(f.cols!)));
  // (a space the box has no room for leaves each column a character's width, and none past the box's side)
  const asked = Math.max(0, f.colGap ?? 0), gap = asked * (n - 1) < f.wrap! - n ? asked : Math.max(0, (f.wrap! - n * defaultSize) / (n - 1));
  const w = Math.max(1, (f.wrap! - gap * (n - 1)) / n);
  const lay = layoutPlain({ ...f, cols: undefined, wrap: w }, defaultSize, measure);
  const ls = lay.lines;
  const top0 = ls[0].y - (ls[0].above ?? ls[0].ascent);
  const per = Math.ceil(ls.length / n);
  let col = 0, colTop = top0, inCol = 0;
  let y2 = -Infinity;
  for (const l of ls) {
    const bottom = l.y + (l.below ?? l.descent);
    const full = f.boxH ? inCol > 0 && bottom - colTop > f.boxH + 0.01 : inCol >= per;
    if (full && col < n - 1) { col++; colTop = l.y - (l.above ?? l.ascent); inCol = 0; }
    const dx = col * (w + gap), dy = top0 - colTop;
    l.y += dy;
    l.x += dx;
    l.left += dx;
    for (const g of l.pieces) g.x += dx;
    if (l.marker) l.marker = { ...l.marker, x: l.marker.x + dx };
    if (l.shade) l.shade = { ...l.shade, x1: l.shade.x1 + dx, x2: l.shade.x2 + dx };
    l.band = [dx, dx + w];
    inCol++;
    y2 = Math.max(y2, l.y + (l.below ?? l.descent));
  }
  return { ...lay, boxWidth: f.wrap!, box: { x1: 0, y1: top0, x2: f.wrap!, y2 } };
}

/**
 * How far in from its paragraph's indent a list item's bullet or number starts (`mark`), and its text (`text`), in
 * points: `em` is the item's text size, `markWidth` its number's width (a long one pushes the text along).
 */
export function listPlaces(ps: Pick<ParaStyle, 'list' | 'level'>, em: number, markWidth = 0): { mark: number; text: number } {
  const mark = Math.max(0, Math.min(8, ps.level ?? 0)) * 1.6 * em;
  return { mark, text: mark + Math.max((ps.list === 'number' ? 1.6 : 1.1) * em, markWidth ? markWidth + 0.3 * em : 0) };
}

function layoutPlain(f: TextFrame, defaultSize: number, measure: Measure): TextLayout {
  const text = f.runs.map((r) => r.text).join('');
  const n = paraCount(text);
  const paras = laidParas(fitParas(f.paras, n));
  const markers = f.markers ?? listMarkers(paras);
  const { segs, sizes, fams } = segments(f.runs, defaultSize, n, f.boxes ? WORD_SCRIPTS : SCRIPTS, f.font);
  const spacing = f.lineSpacing && f.lineSpacing > 0 ? f.lineSpacing : 1;
  const lines: LaidLine[] = [];
  let paraStart = 0;
  let y = 0;
  for (let p = 0; p < n; p++) {
    const ps = paras[p];
    const pSegs = segs[p];
    const pText = pSegs.map((s) => s.text).join('');
    const pLen = pText.length;
    /** The paragraph's paired brackets and their directions (rule N0), worked out when a line first needs them. */
    let paraBrackets: Brackets | null = null;
    const em = pSegs.length ? pSegs[0].base : sizes[p] || defaultSize;
    const pSpacing = ps.line && ps.line > 0 ? ps.line : spacing;
    // indents: list items hang their bullet or number in front of the text
    let left = ps.indent ?? 0;
    let firstLine = 0;
    let marker: Glyphs | undefined;
    if (ps.list) {
      const indent = left;
      const markLeft = indent + listPlaces(ps, em).mark;
      left = indent + listPlaces(ps, em).text;
      const m = markers[p];
      if (m) {
        const first = pSegs[0];
        const family = first?.family ?? FONT_STACK;
        // bullets and numbers are plain (not bold or italic) unless a document says otherwise, in the colour of the text
        const style = (ps.list === 'number' && f.markerStyles?.[p]) || '';
        marker = { text: m, start: paraStart, x: markLeft, w: measure(m, em, family, style), dy: 0, size: em, family, style, color: first?.color };
        left = indent + listPlaces(ps, em, marker.w).text;
        // (text not painted at all has no bullet or number either)
        if (first && pSegs.every((s) => s.fx?.noFill && !s.fx.outline)) marker = undefined;
      }
    } else firstLine = ps.firstLine ?? 0;
    const right = ps.indentRight ?? 0;
    const room = f.wrap !== undefined ? Math.max(1, f.wrap - left - right) : Infinity;

    // figures and fields: their size, and what a field shows
    const around = new Set<number>();
    for (const s of pSegs) {
      if (s.obj === undefined) continue;
      const box = f.inline?.(s.obj, room) ?? null;
      if (box && 'text' in box) {
        s.shown = box.text;
        s.w = measure(box.text, s.size, s.family, s.style);
      } else {
        s.w = box?.w ?? 0;
        s.objAscent = box?.ascent ?? 0;
        s.objDescent = box?.descent ?? 0;
        around.add(s.start - paraStart);
      }
    }
    const segWidth = (s: Seg, a: number, b: number): number =>
      s.hide ? 0 : s.obj !== undefined || s.tab ? (b > a ? s.w ?? 0 : 0) : measure(unshy(s.text.slice(a, b)), s.size, s.family, f.boxes && s.fx?.noKern ? s.style + NO_KERN : s.style) + (s.spacing ? s.spacing * charCount(s.text.slice(a, b)) : 0);

    /** The first piece that ends after an offset (found by halving: a paragraph can have thousands, one for each tab or look). */
    const segFrom = (at: number): number => {
      let lo = 0, hi = pSegs.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (pSegs[m].start - paraStart + pSegs[m].text.length <= at) lo = m + 1; else hi = m; }
      return lo;
    };
    // the width of part of the paragraph (offsets within it), piece by piece
    const widthOf = (a: number, b: number): number => {
      let w = 0;
      for (let i = segFrom(a); i < pSegs.length; i++) {
        const s = pSegs[i];
        const s0 = s.start - paraStart, s1 = s0 + s.text.length;
        if (s0 >= b) break;
        const x0 = Math.max(a, s0), x1 = Math.min(b, s1);
        if (x1 > x0) w += segWidth(s, x0 - s0, x1 - s0);
      }
      return w;
    };
    // tabs: each reaches to the next tab stop (a right, centre or decimal stop lines up the text
    // after it there); worked out for the paragraph as one line, then again for each line
    const stops = (ps.tabs ?? []).filter((x) => x.pos > 0).sort((x, y) => x.pos - y.pos);
    const lastStop = stops.length ? stops[stops.length - 1].pos : 0;
    const hasTabs = pSegs.some((s) => s.tab && !s.hide);
    const every = f.defaultTab && f.defaultTab > 0 ? f.defaultTab : DEFAULT_TAB;
    /** Set the widths of the tabs between two offsets of the paragraph, the first at `lineLeft` from the margin (as far as `reach` along the line). Gives how much wider they made the line. */
    const widened = new Map<Seg, number>();
    const fitTabs = (a: number, b: number, lineLeft: number, hang: number | null, reach = Infinity): number => {
      let x = 0, delta = 0;
      widened.clear();
      for (let i = segFrom(a); i < pSegs.length; i++) {
        const s = pSegs[i];
        const s0 = s.start - paraStart, s1 = s0 + s.text.length;
        if (s0 >= b || x > reach) break;
        // (hidden by a markup view: drawn with no width, a tab too)
        if (s.hide) { if (s.tab) s.w = 0; continue; }
        if (!s.tab) {
          const from = Math.max(a, s0) - s0, to = Math.min(b, s1) - s0;
          // (a word far longer than the line is measured only until it is past its end)
          let past = false;
          for (let far = 256; reach < Infinity && !past && from + far < to; far *= 2) if (x + segWidth(s, from, from + far) > reach) past = true;
          if (past) break;
          x += segWidth(s, from, to);
          continue;
        }
        const at = lineLeft + x;
        let stop: TabStop | undefined = stops.find((st) => st.pos > at + 0.01);
        // a hanging indent is a tab stop too (a list's or a reference's number, then a tab)
        if (hang !== null && hang > at + 0.01 && (!stop || hang < stop.pos)) stop = { pos: hang, kind: 'left' };
        if (!stop) {
          stop = { pos: (Math.floor(Math.max(at, lastStop) / every + 1e-9) + 1) * every, kind: 'left' };
          // (in a document, a tab with no stop before the right margin goes only as far as the
          // margin, as in Word, so a tab after the last words doesn't push them onto a new line)
          const edge = f.boxes && f.wrap ? f.wrap - (ps.indentRight ?? 0) : Infinity;
          if (stop.pos > edge) stop = { pos: Math.max(at, edge), kind: 'left' };
        }
        // the text after the tab, up to the next tab or the end of the line
        let after = 0, toPoint = -1;
        for (let j = i + 1; stop.kind !== 'left' && j < pSegs.length; j++) {
          const n2 = pSegs[j];
          const t0 = n2.start - paraStart;
          if (t0 >= b) break;
          if (n2.hide) continue;
          if (n2.tab) break;
          const t1 = Math.min(b, t0 + n2.text.length);
          if (stop.kind === 'decimal' && toPoint < 0 && n2.obj === undefined) {
            const dot = n2.text.slice(0, t1 - t0).search(/[.,·]/);
            if (dot >= 0) toPoint = after + segWidth(n2, 0, dot);
          }
          after += segWidth(n2, 0, t1 - t0);
        }
        const lead = stop.kind === 'right' ? after : stop.kind === 'center' ? after / 2 : stop.kind === 'decimal' ? (toPoint >= 0 ? toPoint : after) : 0;
        const w = Math.max(0, stop.pos - at - lead);
        // (a center or right tab widened: what it may give back when its line runs past the edge)
        if ((stop.kind === 'center' || stop.kind === 'right') && w > (s.w ?? 0)) widened.set(s, w - (s.w ?? 0));
        delta += w - (s.w ?? 0);
        s.w = w;
        if (stop.leader) s.leader = stop.leader; else delete s.leader;
        x += w;
      }
      return delta;
    };
    if (hasTabs) fitTabs(0, pLen, left + (ps.list ? 0 : firstLine), !ps.list && firstLine < 0 ? left : null);

    // words: from one break point to the next, with the spaces after them
    const words: Word[] = [];
    let ws = 0;
    // (not after a hidden tab, nor after as many tabs as there are stops where text is lined up at
    // a center, right or decimal one: a contents line's page number goes on to the next line with
    // the words before its tab)
    const kept = new Set<number>();
    let atStops = stops.some((st) => st.kind !== 'left') ? stops.length + (!ps.list && firstLine < 0 ? 1 : 0) : 0;
    let lined = hasTabs && atStops > 0;
    for (const s of pSegs) {
      if (!s.tab) continue;
      if (s.hide || atStops-- > 0) kept.add(s.start - paraStart + 1);
      else if (f.boxes) lined = false;
    }
    for (const bp of breakPoints(pText, around, !!f.boxes)) {
      if (bp < pLen && kept.has(bp)) continue;
      let be = bp;
      while (be > ws && pText[be - 1] === ' ') be--;
      words.push({ start: ws, end: bp, body: widthOf(ws, be), spaces: widthOf(be, bp) });
      ws = bp;
    }
    if (!words.length) words.push({ start: 0, end: 0, body: 0, spaces: 0 });

    // fill lines word by word (the first line has the first-line indent taken off its room);
    // beside a figure a line gives up room to it, or moves down past it
    type PLine = { start: number; end: number; width: number; cut: Narrow; hyphen?: Glyphs };
    const pLines: PLine[] = [];
    const step = SINGLE * pSpacing * em;
    const lineGuess = ps.linePt && ps.linePt > 0 ? (ps.lineRule === 'exact' ? ps.linePt : Math.max(ps.linePt, step)) : step;
    /** How big the text from `from` to `to` is on a line of its own: its largest size, its figures' reach above and below the baseline and, in a document, the line's. */
    const tall = (from: number, to: number) => {
      let size = 0;
      // (a document's line is as tall as its tallest font's single spacing: Calibri's is taller)
      let single = 0;
      let objUp = 0, objDown = 0;
      // (text raised or lowered by some points reaches above or below the line's own height in a
      // document, and the line makes room for it, as Word does; a plain subscript or superscript doesn't)
      let liftUp = 0, liftDown = 0;
      for (let si = segFrom(from); si < pSegs.length; si++) {
        const s = pSegs[si], s0 = s.start - paraStart;
        if (s0 >= to) break;
        if (s.hide || Math.min(to, s0 + s.text.length) <= Math.max(from, s0)) continue;
        if (s.obj !== undefined) {
          objUp = Math.max(objUp, s.objAscent ?? 0);
          objDown = Math.max(objDown, s.objDescent ?? 0);
        }
        size = Math.max(size, s.base);
        if (f.boxes) single = Math.max(single, lineFactor(s.family) * s.base);
        if (f.boxes && s.raised) {
          liftUp = Math.max(liftUp, (lineFactor(s.family) - DESCENT) * s.size - s.dy);
          liftDown = Math.max(liftDown, DESCENT * s.size + s.dy);
        }
      }
      if (!size) size = em;
      const ascent = Math.max(ASCENT * size, objUp), descent = Math.max(DESCENT * size, objDown);
      if (!f.boxes) return { size, ascent, descent, above: ascent, below: descent };
      if (!single) single = lineFactor(pSegs[0]?.family ?? fams[p]) * size;
      // a document's line: the height of single spacing (times the line spacing), or of its tallest figure;
      // the extra of spacing over single goes below the text, as Word puts it (less than single takes from above)
      const sgl = single / size;
      let above = Math.max((sgl * Math.min(1, pSpacing) - DESCENT) * size, objUp);
      let below = descent + Math.max(0, sgl * (pSpacing - 1) * size);
      if (liftUp > above) above = liftUp;
      if (liftDown > descent) below += liftDown - descent;
      // spacing in points: exactly (figures may then reach into the line above), or at least
      if (ps.linePt && ps.linePt > 0) above = ps.lineRule === 'exact' ? Math.max(0, ps.linePt - below) : Math.max(above, ps.linePt - below);
      return { size, ascent, descent, above, below };
    };
    // (`high`: the height of the line being filled, one line of text's until it is known to be taller)
    let top = 0, high = lineGuess;
    const cutAt = (): Narrow => {
      if (!f.narrow) return NO_CUT;
      let down = 0;
      for (let k = 0; k < 50; k++) {
        const c = f.narrow(top + down, high, pLines.length);
        if (!c) break;
        if (!c.down) return { left: c.left, right: c.right, down: down || undefined };
        down += c.down;
      }
      return down ? { left: 0, right: 0, down } : NO_CUT;
    };
    let cut = cutAt();
    if (cut.down) top += cut.down;
    // (spc: the width of the spaces between the line's words so far)
    let cur: { start: number; end: number; width: number; full: number; spc: number } | null = null;
    let hyphensInRow = 0;
    // a document's justified line may take one more word by narrowing its spaces, as Word (2013 on)
    // does, down to SQUEEZE of their width; and spaces at the end of a document's line hang past
    // the margin, as in Word, so they don't push the last word onto the next line
    // (a word longer than the line: cut in a document, and in any text on a slide that runs down or
    // up, placeholder or not, whose lines are only as long as its box is high)
    const cuts = !!f.boxes || !!f.dir;
    const squeeze = f.boxes && (ps.align ?? f.justify) === 'justify' ? 1 - SQUEEZE : 0;
    const trailing = (w: Word) => (f.boxes ? 0 : w.spaces);
    // (a line begun at word `k`, or the rest of it, `w`)
    let begun: { k: number; w: Word } | null = null;
    /**
     * Ends the line. False when it is taller than was thought (a picture or larger text in it) and so meets a figure beside
     * it that it was not made narrower for: it is then to be filled again from where it began, in the room it has at that height.
     */
    const emit = (hyphen?: Glyphs): boolean => {
      if (cur) {
        if (f.narrow) {
          const box = tall(cur.start, cur.end), h = f.boxes ? box.above + box.below : lineGuess;
          const met = h > high + 0.01 ? f.narrow(top, h, pLines.length) : null;
          if (met && (met.down || met.left > cut.left + 0.01 || met.right > cut.right + 0.01)) {
            // (from where it was, had it been moved down already)
            top -= cut.down ?? 0;
            high = h;
            cut = cutAt();
            if (cut.down) top += cut.down;
            cur = null;
            return false;
          }
          // (a figure of no known height is as tall as a line)
          top += h || lineGuess;
        }
        pLines.push({ start: cur.start, end: cur.end, width: cur.width, cut, ...(hyphen ? { hyphen } : {}) });
        hyphensInRow = hyphen ? hyphensInRow + 1 : 0;
        high = lineGuess;
        cut = cutAt();
        if (cut.down) top += cut.down;
      }
      cur = null;
      return true;
    };
    const segAt = (at: number): Seg | undefined => { const s = pSegs[segFrom(at)]; return s && s.start - paraStart <= at ? s : undefined; };
    /** The last soft hyphen in a word that leaves the start of it on the line; undefined when the word has none. */
    const softBreak = (w: Word, room: number): { at: number; width: number; hyphen: Glyphs } | null | undefined => {
      const text = pText.slice(w.start, w.end);
      if (!text.includes(SHY)) return undefined;
      const body = text.trimEnd().length;
      // (a long word is looked at only as far as a line can reach)
      let reach = 64;
      while (reach < body && widthOf(w.start, w.start + reach) <= room + 1e-6) reach *= 2;
      for (let k = Math.min(body - 2, reach); k >= 1; k--) {
        if (text[k] !== SHY) continue;
        const s = segAt(w.start + k);
        if (!s || s.obj !== undefined || s.tab) continue;
        const hw = measure('-', s.size, s.family, s.style);
        const width = widthOf(w.start, w.start + k + 1) + hw;
        if (width <= room + 1e-6) return { at: w.start + k + 1, width, hyphen: { text: '-', start: 0, x: 0, w: hw, dy: s.dy, size: s.size, family: s.family, style: s.style, color: s.color, decor: true } };
      }
      return null;
    };
    /**
     * Where to break a word that doesn't fit on the line (`room` left after the line so far, its
     * spaces squeezed; `gap` without squeezing them), with the hyphen to draw; null to leave it whole.
     */
    const hyphenBreak = (w: Word, room: number, gap = room): { at: number; width: number; hyphen: Glyphs } | null => {
      // an optional hyphen the writer put in (Word's soft hyphen) breaks the word there, hyphenation on or off
      const shy = softBreak(w, room);
      if (shy !== undefined) return shy;
      const hy = f.hyphenate;
      if (!hy || gap <= hy.zone || (hy.limit > 0 && hyphensInRow >= hy.limit)) return null;
      // (in a document, as in Word, also a word in brackets, or with more after its letters:
      // "(methylenedioxy)phenylboronic" breaks in "methylenedioxy")
      // redos-ok: what follows the letters starts with none of them, so there is one way to split them
      const m = (f.boxes ? /^([(\[{"'\u201c\u2018]*)(\p{L}+)((?:[^\p{L}\s]\S*)?)\s*$/u : /^()(\p{L}+)([^\p{L}\d\s]*)\s*$/u).exec(pText.slice(w.start, w.end));
      if (!m || m[2].length < 5 || (!hy.caps && m[2] === m[2].toUpperCase())) return null;
      // (a name with digits after its letters, such as triethylamine-d15, is never broken, though it
      // is several words here, split after its hyphen: from the word on to the next space is looked
      // at; a locant in front, as in 4-methoxybenzaldehyde, doesn't stop it)
      let tb = w.end;
      while (tb < pText.length && !/\s/.test(pText[tb])) tb++;
      if (/\d/.test(pText.slice(w.start, tb))) return null;
      const at0 = w.start + m[1].length;
      // the word in one plain piece of text (not a formula, figure or field)
      const s = segAt(at0);
      if (!s || s.obj !== undefined || s.tab || s.start - paraStart + s.text.length < at0 + m[2].length) return null;
      const points = hy.points(m[2]).filter((k) => k >= 2 && k <= m[2].length - 2).sort((a, b) => b - a);
      for (const k0 of points) {
        const k = m[1].length + k0;
        const hw = measure('-', s.size, s.family, s.style);
        const width = widthOf(w.start, w.start + k) + hw;
        if (width <= room + 1e-6) return { at: w.start + k, width, hyphen: { text: '-', start: 0, x: 0, w: hw, dy: s.dy, size: s.size, family: s.family, style: s.style, color: s.color, decor: true } };
      }
      return null;
    };
    // (no line of the paragraph is wider than this)
    const widest = room + Math.max(0, -firstLine) + 1;
    /**
     * In a document (and any slide text that runs down or up), where a word wider than the whole line is cut to go on on the next one, as Word cuts it: after the
     * last character that fits, one at least, and with no hyphen. Undefined where it isn't cut: a figure, a field or a tab.
     */
    const cutWord = (w: Word, room: number): number | undefined => {
      let be = w.end;
      while (be > w.start && pText[be - 1] === ' ') be--;
      let at = w.start, wide = 0;
      for (let i = segFrom(w.start); i < pSegs.length; i++) {
        const s = pSegs[i], from = Math.max(w.start, s.start - paraStart), to = Math.min(be, s.start - paraStart + s.text.length);
        if (from >= be) return undefined;
        const whole = s.obj !== undefined || s.tab || s.hide;
        // (a long piece is measured only as far as a line can reach)
        let end = to;
        if (!whole) for (let far = 64; from + far < to; far *= 2) if (wide + widthOf(from, from + far) > room + 1e-6) { end = from + far; break; }
        const all = widthOf(from, end);
        if (end === to && wide + all <= room + 1e-6) { wide += all; at = to; continue; }
        if (whole) return at > w.start ? at : undefined;
        let lo = from, hi = end;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (wide + widthOf(from, m) <= room + 1e-6) lo = m; else hi = m; }
        // (never within a letter and its accents, or a pair)
        const inOne = (k: number) => k < be && /^(?:[\uDC00-\uDFFF\u200D\uFE0F]|[\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]|\p{M})/u.test(pText.slice(k, k + 2)) || pText[k - 1] === '\u200D' || (k < be && (midFlag(k) || (!flag(k) && midCharacter(pText, k))));
        // (a flag is two regional indicators, counted from the start of their run: UAX #29, GB12)
        const flag = (k: number) => k >= w.start && /^\uD83C[\uDDE6-\uDDFF]/.test(pText.slice(k, k + 2));
        const midFlag = (k: number) => { if (!flag(k)) return false; let n = 0; while (flag(k - 2 * (n + 1))) n++; return n % 2 === 1; };
        while (lo > w.start && inOne(lo)) lo--;
        if (lo > w.start) return lo;
        lo = w.start + 1;
        while (lo < be && inOne(lo)) lo++;
        return lo < be ? lo : undefined;
      }
      return undefined;
    };
    /** The rest of a word after a break at `at`. */
    const restOf = (w: Word, at: number): Word => {
      let be = w.end;
      while (be > at && pText[be - 1] === ' ') be--;
      // (of one still far longer than a line, only that it is)
      // (not past a tab, whose width depends on where it starts)
      for (let far = 256; at + far < be && !(hasTabs && pText.slice(at, at + far).includes('\t')); far *= 2) { const body = widthOf(at, at + far); if (body > widest) return { start: at, end: w.end, body, spaces: w.spaces, more: true }; }
      return { start: at, end: w.end, body: widthOf(at, be), spaces: w.spaces };
    };
    // (a tab is as wide as where it starts on its line makes it: from each new line's start on, they are fitted again)
    let fitted = 0;
    const tabOf = (w: Word): boolean => hasTabs && pText.slice(w.start, w.end).includes('\t');
    // (the end of the word cut last)
    let cutEnd = -1;
    let k = 0, w = words[0];
    const again = () => { k = begun!.k; w = begun!.w; fitted = -1; };
    // bounded: each turn takes a word or part of one, or ends a line; a line is begun again only for a greater height of its own
    for (;;) {
      if (k === words.length) {
        if (emit()) break;
        again();
        continue;
      }
      if (hasTabs && !lined && !cur && pLines.length && w.start !== fitted) {
        fitted = w.start;
        fitTabs(w.start, pLen, left + cut.left, null, room);
      }
      if (fitted && tabOf(w)) w = restOf(w, w.start);
      const lineRoom = (pLines.length ? room : room - firstLine) - cut.left - cut.right;
      // a word fits when it and the space after it do (ChemDraw counts that space too; Word doesn't)
      // (the spaces between the words already on the line may be squeezed; counting the space before
      // this word as well matched Word's line ends less well: 283 against 307 of 504 lines)
      const give = cur ? squeeze * cur.spc : 0;
      if (cur && cur.full + w.body + trailing(w) - give > lineRoom + 1e-6) {
        const hb = hyphenBreak(w, lineRoom - cur.full + give, lineRoom - cur.full);
        // (after nothing but the place of a floating figure, a word too long for a line starts on this one)
        const at = f.boxes && !hb && !cur.full && !tabOf(w) ? cutWord(w, lineRoom) : undefined;
        if (at !== undefined) {
          cur.end = at;
          cur.width = cur.full = widthOf(w.start, at);
          if (emit()) { cutEnd = w.end; w = restOf(w, at); } else again();
          continue;
        }
        if (hb) {
          // the start of the word, and a hyphen, end this line; the rest starts the next
          cur.end = hb.at;
          cur.width = cur.full + hb.width;
        }
        if (!emit(hb?.hyphen)) again();
        else if (hb) w = restOf(w, hb.at);
        continue;
      }
      if (!cur && w.body + trailing(w) > lineRoom + 1e-6) {
        // a word wider than the whole line (the rest of a broken word, the first word of the
        // paragraph, or a word moved whole to a new line): broken at the last soft hyphen or
        // hyphenation point that fits there, so it doesn't run past the edge
        // (the rest of a word cut before has no hyphenation points of its own, only its writer's hyphens)
        const at = cuts ? cutWord(w, lineRoom) : undefined;
        const hb = w.end !== cutEnd || at === undefined ? hyphenBreak(w, lineRoom) : pText.slice(w.start, at).includes(SHY) ? softBreak({ ...w, end: at }, lineRoom) ?? null : null;
        if (hb) {
          cur = { start: w.start, end: hb.at, width: hb.width, full: hb.width, spc: 0 };
          begun = { k, w };
          if (emit(hb.hyphen)) w = restOf(w, hb.at); else again();
          continue;
        }
        if (at !== undefined) {
          const width = widthOf(w.start, at);
          cur = { start: w.start, end: at, width, full: width, spc: 0 };
          begun = { k, w };
          if (emit()) { cutEnd = w.end; w = restOf(w, at); } else again();
          continue;
        }
      }
      // (nothing cuts it after all: how long it is)
      if (w.more) w = { ...w, body: widthOf(w.start, w.start + trimEndSpaces(pText.slice(w.start, w.end)).length), more: undefined };
      if (!cur) { cur = { start: w.start, end: w.end, width: w.body, full: w.body + w.spaces, spc: 0 }; begun = { k, w }; }
      else { cur.spc = tabOf(w) ? 0 : cur.spc + cur.full - cur.width; cur.end = w.end; cur.width = cur.full + w.body; cur.full += w.body + w.spaces; }
      w = words[++k];
    }
    if (!pLines.length) pLines.push({ start: 0, end: 0, width: 0, cut });

    // place the pieces of each line
    pLines.forEach((pl, li) => {
      // refit each line's tabs from where that line starts and ends (line 0 too, when wrapped or narrowed)
      if (hasTabs && (li > 0 || pLines.length > 1 || pl.cut.left)) {
        let tabEnd = pl.end;
        if (li < pLines.length - 1) while (tabEnd > pl.start && pText[tabEnd - 1] === ' ') tabEnd--;
        const grew = fitTabs(pl.start, tabEnd, (li === 0 ? left + (ps.list ? 0 : firstLine) : left) + pl.cut.left, li === 0 && !ps.list && firstLine < 0 ? left + pl.cut.left : null);
        pl.width += grew;
        // (the line was broken with its tabs as wide as they were for the whole paragraph: a center or
        // right tab widened now, for the text of this line alone, gives back what would run past the
        // right edge, so the text after it ends at the edge and not past it; only such a tab, and no
        // more than it widened: a left or decimal tab keeps its text at its stop)
        const over = pl.width - ((li ? room : room - firstLine) - pl.cut.left - pl.cut.right);
        if (grew > 0 && over > 1e-6) {
          let give = Math.min(grew, over);
          for (let i = pSegs.length - 1; i >= 0 && give > 0; i--) {
            const s = pSegs[i];
            const more = widened.get(s);
            if (!more || !s.w) continue;
            const g = Math.min(give, more, s.w);
            s.w -= g;
            pl.width -= g;
            give -= g;
          }
        }
      }
      const pieces: Glyphs[] = [];
      let x = 0;
      // (rule N0 over the whole paragraph's shown text, by offset in the paragraph, as UAX #9 pairs brackets
      // before lines are made: a pair of brackets takes one direction, also when the line breaks between
      // them, and the pieces are cut where that says, though the line is cut into pieces, and runs, before
      // the brackets could be paired. Only on a line with right-to-left letters, or in a right-to-left paragraph)
      const brackets = ps.rtl || shownHasRtl(pSegs, segFrom(pl.start), paraStart, pl.start, pl.end) ? (paraBrackets ??= paragraphBrackets(pSegs, paraStart, pLen, !!ps.rtl)) : NO_BRACKETS;
      for (let si = segFrom(pl.start); si < pSegs.length; si++) {
        const s = pSegs[si];
        const s0 = s.start - paraStart, s1 = s0 + s.text.length;
        if (s0 >= pl.end) break;
        const a = Math.max(pl.start, s0), b = Math.min(pl.end, s1);
        if (b <= a) continue;
        const t = s.text.slice(a - s0, b - s0);
        // (text with right-to-left letters, or a bracket given a direction: a piece for each stretch of one direction)
        if (s.obj === undefined && !s.tab && !s.hide && (ps.rtl || hasRtl(t) || anyWithin(brackets.at, a, b))) {
          for (const [ca, cb, rtl, paired] of dirChunks(t, (k) => brackets.dirs.get(a + k))) {
            const w = segWidth(s, a - s0 + ca, a - s0 + cb);
            const g: Glyphs = { text: t.slice(ca, cb), start: paraStart + a + ca, x, w, dy: s.dy, size: s.size, family: s.family, style: s.style, color: s.color, underline: s.underline };
            if (rtl) g.dir = rtl;
            if (paired) g.paired = true;
            if (rtl === 'R') g.rtl = true;
            if (s.highlight) g.highlight = s.highlight;
            if (s.strike) g.strike = true;
            if (s.twice) g.twice = s.twice;
            if (s.spacing) g.spacing = s.spacing;
            if (s.fx) g.fx = s.fx;
            if (f.boxes && s.fx?.noKern) g.unkerned = true;
            if (s.look) g.look = s.look;
            pieces.push(g);
            x += w;
          }
          continue;
        }
        const w = segWidth(s, a - s0, b - s0);
        const g: Glyphs = { text: t, start: paraStart + a, x, w, dy: s.dy, size: s.size, family: s.family, style: s.style, color: s.color, underline: s.underline };
        if (s.highlight) g.highlight = s.highlight;
        if (s.strike) g.strike = true;
        if (s.twice) g.twice = s.twice;
        if (s.spacing) g.spacing = s.spacing;
        if (s.fx) g.fx = s.fx;
        if (f.boxes && s.fx?.noKern) g.unkerned = true;
        if (s.look) g.look = s.look;
        if (s.tab) { g.tab = true; if (s.leader) g.leader = s.leader; }
        if (s.hide) { g.hidden = true; pieces.push(g); continue; }
        if (s.obj !== undefined) {
          g.obj = s.obj;
          if (s.shown !== undefined) g.shown = s.shown;
        }
        pieces.push(g);
        x += w;
      }
      if (pl.hyphen) pieces.push({ ...pl.hyphen, start: paraStart + pl.end, x });
      const { size, ascent, descent, above, below } = tall(pl.start, pl.end);
      const last = li === pLines.length - 1;
      const lineLeft = (li === 0 ? left + firstLine : left) + pl.cut.left;
      const l: LaidLine = {
        para: p, start: paraStart + pl.start, end: paraStart + pl.end, y: 0, ascent, descent,
        size, left: lineLeft, room: (li === 0 ? room - firstLine : room) - pl.cut.left - pl.cut.right, x: lineLeft, width: pl.width, pieces, marker: li === 0 ? marker : undefined, last,
      };
      if (pl.cut.right) l.cutRight = pl.cut.right;
      if (pl.cut.left) l.cutLeft = pl.cut.left;
      if (l.marker && pl.cut.left) l.marker = { ...l.marker, x: l.marker.x + pl.cut.left };
      if (f.boxes) {
        l.above = above;
        l.below = below;
        // moved down past a figure
        if (pl.cut.down) l.above += pl.cut.down;
      }
      lines.push(l);
    });
    paraStart += pLen + 1;
  }

  // box width, then line positions
  let widest = 0;
  for (const l of lines) widest = Math.max(widest, l.left + l.width, l.marker ? l.marker.x + l.marker.w : 0);
  const boxWidth = f.wrap ?? f.width ?? widest;
  let prev: LaidLine | null = null;
  for (const l of lines) {
    if (prev) {
      if (f.boxes) y += prev.below! + l.above!;
      else {
        const sp = paras[prev.para].line && paras[prev.para].line! > 0 ? paras[prev.para].line! : spacing;
        y += f.lineHeight ?? (f.inkLines && sp === 1 ? inkGap(prev, l) : (f.single ?? SINGLE) * sp * prev.size);
      }
      if (prev.para !== l.para) y += (paras[prev.para].spaceAfter ?? 0) + (paras[l.para].spaceBefore ?? 0);
    }
    l.y = y;
    const prev0 = prev;
    prev = l;
    const room = Math.max(0, boxWidth - l.left - (paras[l.para].indentRight ?? 0) - (l.cutRight ?? 0));
    const p = paras[l.para];
    if (p.shade) {
      // (a first line set in is shaded from where its paragraph's other lines start; a hanging one, or a list's bullet, further out)
      const inset = prev0?.para === l.para || p.list ? 0 : Math.max(0, p.firstLine ?? 0);
      const from = Math.min(l.left - (l.cutLeft ?? 0) - inset, l.marker?.x ?? Infinity), to = l.left + room + (l.cutRight ?? 0);
      l.shade = p.rtl ? { color: p.shade, x1: boxWidth - to, x2: boxWidth - from } : { color: p.shade, x1: from, x2: to };
    }
    const align = paras[l.para].align ?? f.justify;
    let shift = 0;
    if (align === 'center') shift = (room - l.width) / 2;
    else if (align === 'right') shift = room - l.width;
    else if (align === 'justify' && f.wrap !== undefined && (!l.last ? l.width < room || f.boxes : f.boxes && l.width > room + 1e-6)) spread(l, room, text);
    l.x = l.left + shift;
    for (const g of l.pieces) g.x += l.x;
    // a bullet or number moves with its centred or right-aligned text, as in Word
    if (l.marker && shift > 0) l.marker.x += shift;
    // right to left: the paragraph's lines from the right, and the pieces of either direction in the order they are seen
    if (paras[l.para].rtl || l.pieces.some((g) => g.rtl)) seenOrder(l, boxWidth, !!paras[l.para].rtl);
  }
  // the area covered
  let x1 = Infinity, x2 = -Infinity;
  for (const l of lines) {
    if (l.pieces.length) { const lo = Math.min(...l.pieces.map((g) => g.x)); x1 = Math.min(x1, lo); x2 = Math.max(x2, lo + l.width); }
    if (l.marker) { x1 = Math.min(x1, l.marker.x); x2 = Math.max(x2, l.marker.x + l.marker.w); }
  }
  if (x1 > x2) { x1 = x2 = 0; }
  if (f.wrap !== undefined) { x1 = Math.min(x1, 0); x2 = Math.max(x2, f.wrap); }
  const first = lines[0], lastLine = lines[lines.length - 1];
  const box = { x1, y1: first.y - (first.above ?? first.ascent), x2, y2: lastLine.y + (lastLine.below ?? lastLine.descent) };
  return { lines, boxWidth, box, length: text.length, measure };
}

/** The paired brackets of a paragraph and the directions rule N0 gives them, by offset in the paragraph; `at` the same offsets in order. */
type Brackets = { dirs: Map<number, 'L' | 'R'>; at: number[] };
const NO_BRACKETS: Brackets = { dirs: new Map(), at: [] };

/**
 * The directions rule N0 gives the paired brackets of a paragraph (offsets 0 to `len`), by offset in
 * the paragraph: over the shown text of every run, a tab ending a stretch and a figure counted as
 * punctuation. Empty when the paragraph has no right-to-left letter and runs left to right.
 */
function paragraphBrackets(pSegs: readonly Seg[], paraStart: number, len: number, rtl: boolean): Brackets {
  let text = '';
  const at: number[] = [];
  for (const s of pSegs) {
    if (s.hide) continue;
    const s0 = s.start - paraStart;
    const a = Math.max(0, s0), b = Math.min(len, s0 + s.text.length);
    if (b <= a) continue;
    const t = s.tab ? '\t' : s.obj !== undefined ? '\uFFFC' : s.text.slice(a - s0, b - s0);
    for (let k = 0; k < t.length; k++) at.push(s.tab || s.obj !== undefined ? a : a + k);
    text += t;
  }
  if (!rtl && !hasRtl(text)) return NO_BRACKETS;
  const dirs = new Map<number, 'L' | 'R'>();
  for (const [k, d] of bracketDirs(text, rtl)) dirs.set(at[k], d);
  return { dirs, at: [...dirs.keys()].sort((x, y) => x - y) };
}

/** Whether the shown text of a line (paragraph offsets `start` to `end`, the piece numbered `from` its first) has a right-to-left letter. */
function shownHasRtl(pSegs: readonly Seg[], from: number, paraStart: number, start: number, end: number): boolean {
  for (let i = from; i < pSegs.length && pSegs[i].start - paraStart < end; i++) {
    const s = pSegs[i];
    if (s.hide || s.tab || s.obj !== undefined) continue;
    const s0 = s.start - paraStart;
    const a = Math.max(start, s0), b = Math.min(end, s0 + s.text.length);
    if (b > a && hasRtl(s.text.slice(a - s0, b - s0))) return true;
  }
  return false;
}

/**
 * A line laid out from the left, as seen: a right-to-left paragraph's turned round in its box of
 * `boxWidth` (so its start, indents, alignment and bullet are on the right), and the pieces of each
 * direction in the order they read (visualOrder), in the room the line's pieces take.
 */
function seenOrder(l: LaidLine, boxWidth: number, rtl: boolean): void {
  // (turned round in the room the line has: the box, less what figures beside it take at either side)
  const left = l.cutLeft ?? 0, right = boxWidth - (l.cutRight ?? 0);
  if (rtl) {
    for (const g of l.pieces) g.x = left + right - g.x - (g.hidden ? 0 : g.w);
    if (l.marker) l.marker.x = left + right - l.marker.x - l.marker.w;
    l.x = left + right - l.x;
  }
  const shown = l.pieces.filter((g) => !g.hidden);
  if (!shown.length) return;
  const lo = Math.min(...shown.map((g) => g.x));
  // (each piece's own direction; a tab the paragraph's, ending a stretch; a figure none)
  const dir = (g: Glyphs): Dir | 'B' | null => {
    if (g.tab) return 'B';
    if (g.dir) return g.dir;
    if (g.obj !== undefined) return null;
    return hasRtl(g.text) ? 'R' : /\p{L}/u.test(g.text) ? 'L' : /\p{Nd}/u.test(g.text) ? 'EN' : null;
  };
  const { order, levels } = visualOrder(shown.map(dir), rtl, shown.map((g) => !!g.paired));
  shown.forEach((g, i) => { if (levels[i] % 2 === 1 && !g.tab && g.obj === undefined) g.rtl = true; else delete g.rtl; });
  let x = lo;
  for (const i of order) { shown[i].x = x; x += shown[i].w; }
  // where the line's text is seen to begin: its left end
  l.x = lo;
  // (hidden pieces, which take no room, where the next piece in the text is)
  for (let i = 0; i < l.pieces.length; i++) {
    const g = l.pieces[i];
    if (!g.hidden) continue;
    const next = l.pieces.slice(i + 1).find((h) => !h.hidden) ?? l.pieces.slice(0, i).reverse().find((h) => !h.hidden);
    if (next) g.x = next.rtl ? next.x + next.w : next.x;
  }
}

function trailingSpaces(text: string, a: number, b: number): number {
  let k = 0;
  while (b - k > a && text[b - k - 1] === ' ') k++;
  return k;
}

/** Stretch the spaces of a line so it fills its room (justified text): only those after its last tab, as in Word, so text stays at its tab stops. */
function spread(l: LaidLine, room: number, text: string): void {
  const extra = room - l.width;
  // (a negative extra narrows the spaces: a document's line squeezed to take one more word)
  if (Math.abs(extra) < 1e-6) return;
  // spaces inside the line (not the ones it ends with)
  let inner = 0;
  const end = l.end - trailingSpaces(text, l.start, l.end);
  let from = l.start;
  for (const g of l.pieces) if (g.tab && !g.hidden) from = Math.max(from, g.start + 1);
  for (let i = from; i < end; i++) if (text[i] === ' ') inner++;
  // spaces in hidden text (a markup view's) don't widen
  for (const g of l.pieces) if (g.hidden) for (let i = 0; i < g.text.length; i++) if (g.text[i] === ' ' && g.start + i >= from && g.start + i < end) inner--;
  // (Chinese and Japanese have no spaces to widen: the room goes between their characters too)
  const wide = extra > 0 ? wideGaps(l, from, end) : null;
  for (const n of wide?.values() ?? []) inner += n;
  if (!inner) return;
  const each = extra / inner;
  let added = 0;
  for (const g of l.pieces) {
    g.x += added;
    if (g.hidden) continue;
    let k = 0;
    for (let i = 0; i < g.text.length; i++) if (g.text[i] === ' ' && g.start + i >= from && g.start + i < end) k++;
    if (k) g.spread = each;
    const n = wide?.get(g) ?? 0;
    if (n) { g.wide = each; k += n; }
    if (k) { g.w += each * k; added += each * k; }
  }
  l.width += added;
}

/** How many places between Chinese or Japanese characters each piece of a line has (stretchesAt), from `from` to `end`; one between two pieces is the first one's. Null for a line with none. */
function wideGaps(l: LaidLine, from: number, end: number): Map<Glyphs, number> | null {
  const mine = l.pieces.filter((g) => !g.hidden && !g.tab && g.obj === undefined && g.shown === undefined && !g.rtl && g.start >= from);
  if (!mine.some((g) => MAYBE_WIDE.test(g.text))) return null;
  const out = new Map<Glyphs, number>();
  mine.forEach((g, i) => {
    let n = 0;
    for (let k = 1; k < g.text.length; k++) if (stretchesAt(g.text, k)) n++;
    const next = mine[i + 1];
    if (next && next.start < end && next.start === g.start + g.text.length && stretchesAt(g.text + next.text, g.text.length)) n++;
    if (n) out.set(g, n);
  });
  return out.size ? out : null;
}

// ------------------------------------------------------------------ caret and selection

/** Distance from a piece's left end to the place before its k-th character. */
export function pieceX(lay: TextLayout, g: Glyphs, k: number): number {
  if (k <= 0 || g.hidden) return 0;
  if (k >= g.text.length) return g.w;
  const t = g.text.slice(0, k);
  // (soft hyphens have no width, as in the piece's own: segWidth)
  let w = lay.measure(unshy(t), g.size, g.family, g.unkerned ? g.style + NO_KERN : g.style);
  if (g.spacing) w += g.spacing * charsBefore(g.text, k);
  if (g.spread) for (const ch of t) if (ch === ' ') w += g.spread;
  if (g.wide) for (let i = 1; i <= k; i++) if (stretchesAt(g.text, i)) w += g.wide;
  return w;
}

/** Where the place before a piece's k-th character is, from the piece's left end: from its right end in right-to-left text. */
export function placeX(lay: TextLayout, g: Glyphs, k: number): number {
  return g.rtl ? g.w - pieceX(lay, g, k) : pieceX(lay, g, k);
}

/**
 * Whether a wrapped line ends in spaces: they hang past its end, so the caret goes at the end of
 * its text, before them. A line broken after a hyphen, a slash, a dash or at a hyphenation point
 * doesn't: the caret can go after its last character.
 */
export function endsInSpace(l: LaidLine): boolean {
  if (l.end <= l.start) return false;
  for (const g of textPieces(l)) {
    const k = l.end - 1 - g.start;
    if (k >= 0 && k < g.text.length) return /\s/.test(g.text[k]);
  }
  return false;
}

/**
 * Where End puts the caret on a line: the end of its text (before the spaces a wrapped line ends
 * with, which hang past it).
 */
export function lineEndCaret(l: LaidLine): number {
  return l.last || !endsInSpace(l) ? l.end : Math.max(l.start, l.end - 1);
}

/**
 * The line a place in the text is on. A place where a line wraps belongs to the next line, unless
 * `upstream` (the caret was put after the last character of the line before, by End, a click past
 * its end or typing) and that line doesn't end in spaces.
 */
export function lineOf(lay: TextLayout, offset: number, upstream = false): number {
  const ls = lay.lines;
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    if (offset < l.start) return Math.max(0, i - 1);
    if (offset < l.end || (offset === l.end && (l.last || i === ls.length - 1))) return i;
    if (upstream && offset === l.end && l.end > l.start && !endsInSpace(l)) return i;
  }
  return ls.length - 1;
}

/** Where the caret goes for a place in the text: x and the line it is on (`upstream`: see lineOf). */
export function caretPos(lay: TextLayout, offset: number, upstream = false): { x: number; line: number } {
  const li = lineOf(lay, offset, upstream);
  const l = lay.lines[li];
  const pieces = textPieces(l);
  for (const g of pieces) {
    if (offset >= g.start && offset <= g.start + g.text.length) return { x: g.x + placeX(lay, g, offset - g.start), line: li };
  }
  // an empty line, or past the end: after the last piece or where the text would start
  const lastPiece = pieces[pieces.length - 1];
  if (lastPiece && offset > lastPiece.start) return { x: lastPiece.x + placeX(lay, lastPiece, lastPiece.text.length), line: li };
  return { x: pieces[0]?.x ?? l.x, line: li };
}

/** A place for the caret: an offset, and whether it is at the end of the line before (see lineOf). */
export interface Place { offset: number; upstream: boolean }

/** The place in the text nearest a point (relative to the origin). */
export function offsetAt(lay: TextLayout, x: number, y: number): number {
  return placeAt(lay, x, y).offset;
}

/** The place nearest a point, with the line it is on: past the end of a line broken after a hyphen, at its end, not the next line's start. */
export function placeAt(lay: TextLayout, x: number, y: number): Place {
  let idx = lay.lines.map((_, i) => i);
  // text in columns: pick the multi-column block nearest y, then the column band nearest x
  if (lay.lines.some((l) => l.band)) {
    const sameBand = (a: [number, number], b: [number, number]) => Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;
    type Block = { y1: number; y2: number; lines: number[]; banded: boolean };
    const blocks: Block[] = [];
    for (let i = 0; i < lay.lines.length; i++) {
      const l = lay.lines[i];
      const top = l.y - l.ascent, bot = l.y + l.descent;
      const cur = blocks[blocks.length - 1];
      if (!l.band) {
        blocks.push({ y1: top, y2: bot, lines: [i], banded: false });
        continue;
      }
      const prev = cur?.banded ? lay.lines[cur.lines[cur.lines.length - 1]] : undefined;
      if (cur?.banded && prev?.band && (sameBand(prev.band, l.band) || top < cur.y2 - 0.5)) {
        cur.lines.push(i);
        cur.y1 = Math.min(cur.y1, top);
        cur.y2 = Math.max(cur.y2, bot);
      } else {
        blocks.push({ y1: top, y2: bot, lines: [i], banded: true });
      }
    }
    const yGap = (b: Block) => Math.max(0, b.y1 - y, y - b.y2);
    let bestBlock = blocks[0], bestY = yGap(blocks[0]);
    for (let k = 1; k < blocks.length; k++) {
      const g = yGap(blocks[k]);
      if (g < bestY) { bestY = g; bestBlock = blocks[k]; }
    }
    if (bestBlock.banded) {
      const gap = (l: LaidLine) => (l.band ? Math.max(0, l.band[0] - x, x - l.band[1]) : Infinity);
      let bestX = Infinity;
      for (const i of bestBlock.lines) bestX = Math.min(bestX, gap(lay.lines[i]));
      const band = lay.lines[bestBlock.lines.find((i) => gap(lay.lines[i]) === bestX)!].band!;
      idx = bestBlock.lines.filter((i) => sameBand(lay.lines[i].band!, band));
    } else {
      idx = bestBlock.lines;
    }
  }
  const ls = idx.map((i) => lay.lines[i]);
  let li = ls.length - 1;
  for (let i = 0; i < ls.length; i++) {
    if (y < ls[i].y + ls[i].descent + (i + 1 < ls.length ? (ls[i + 1].y - ls[i + 1].ascent - ls[i].y - ls[i].descent) / 2 : Infinity)) { li = i; break; }
  }
  return placeInLine(lay, idx[Math.max(0, li)], x);
}

/** The place on a line nearest an x position. */
export function offsetInLine(lay: TextLayout, li: number, x: number): number {
  return placeInLine(lay, li, x).offset;
}

/** The place on a line nearest an x position, with the line it is on (the end of a wrapped line is on that line). */
export function placeInLine(lay: TextLayout, li: number, x: number): Place {
  const l = lay.lines[li];
  // a wrapped line's trailing spaces belong to it, but the caret can't sit after them; after a
  // hyphen, slash or dash it can sit after the last character, on this line
  const lastPos = lineEndCaret(l);
  let best = l.start, bestD = Infinity;
  const consider = (o: number, ox: number) => {
    const d = Math.abs(ox - x);
    if (d < bestD && o <= lastPos) { bestD = d; best = o; }
  };
  const pieces = textPieces(l);
  if (!pieces.length) return { offset: l.start, upstream: false };
  for (const g of pieces) {
    // (never inside a character of several units, a letter and its accent or an emoji, nor between its halves where they are in two pieces)
    const starts = charStarts(g.text);
    if (starts) for (const k of [...starts, g.text.length]) { if (!insideChar(g.text, k)) consider(g.start + k, g.x + placeX(lay, g, k)); }
    else for (let k = 0; k <= g.text.length; k++) if (!insideChar(g.text, k)) consider(g.start + k, g.x + placeX(lay, g, k));
  }
  return { offset: best, upstream: !l.last && best === l.end && best > l.start };
}

/**
 * A line's ink from top to bottom, reaching halfway into the gaps to the lines above and below it
 * in the same paragraph (where offsetAt changes lines), so a paragraph's lines meet with no gap.
 * A line far from its neighbour (another page or column) keeps its own edge.
 */
export function joinedBand(lines: readonly LaidLine[], i: number): { y1: number; y2: number } {
  const l = lines[i], prev = lines[i - 1], next = lines[i + 1];
  let y1 = l.y - l.ascent, y2 = l.y + l.descent;
  // (up to triple spacing; a line on the next page or in the next column is farther, or above)
  const near = (gap: number, h: number): boolean => gap >= 0 && gap <= 3 * h;
  if (prev && !prev.last) {
    const gap = y1 - (prev.y + prev.descent);
    if (near(gap, l.ascent + l.descent)) y1 -= gap / 2;
  }
  if (next && !l.last) {
    const gap = next.y - next.ascent - y2;
    if (near(gap, l.ascent + l.descent)) y2 += gap / 2;
  }
  return { y1, y2 };
}

/**
 * Rectangles covering the text between two places (relative to the origin), one per line;
 * `joined`: each reaching into the gaps between the lines of its paragraph (joinedBand), so they
 * meet as one stretch.
 */
export function selectionRects(lay: TextLayout, a: number, b: number, joined = false): Rect[] {
  if (b <= a) return [];
  const out: Rect[] = [];
  lay.lines.forEach((l, i) => {
    const s = Math.max(a, l.start), e = Math.min(b, l.end);
    const crossesBreak = l.last && b > l.end && a <= l.end && i < lay.lines.length - 1;
    if (e < s || (e === s && !crossesBreak)) return;
    const band = joined ? joinedBand(lay.lines, i) : { y1: l.y - l.ascent, y2: l.y + l.descent };
    // (text of both directions: each piece's part, as its letters are seen)
    if (l.pieces.some((g) => g.rtl) && e > s) {
      for (const g of textPieces(l)) {
        const ga = Math.max(s, g.start), gb = Math.min(e, g.start + g.text.length);
        if (gb <= ga) continue;
        const p = g.x + placeX(lay, g, ga - g.start), q = g.x + placeX(lay, g, gb - g.start);
        out.push({ x1: Math.min(p, q), x2: Math.max(p, q), ...band });
      }
      // a selected line break: a little space at the end of the line (its left, in a right-to-left paragraph)
      if (crossesBreak) {
        const xs = textPieces(l).map((g) => [g.x, g.x + g.w]).flat();
        const end = l.pieces.some((g) => g.rtl) && caretPos(lay, l.end).x <= Math.min(...xs) + 1e-6 ? Math.min(...xs) : Math.max(...xs);
        const w = l.ascent * 0.35;
        out.push(end === Math.min(...xs) ? { x1: end - w, x2: end, ...band } : { x1: end, x2: end + w, ...band });
      }
      return;
    }
    const x1 = caretPos(lay, s).x;
    let x2 = e === s ? x1 : xAt(lay, i, e);
    // a selected line break shows as a little space at the end of the line
    if (crossesBreak) x2 += l.ascent * 0.35;
    out.push(joined ? { x1, x2, ...joinedBand(lay.lines, i) } : { x1, y1: l.y - l.ascent, x2, y2: l.y + l.descent });
  });
  return out;
}

/**
 * selectionRects for a short stretch of one text whose lines are in the text's order (a table
 * cell's), looking only at the lines around it: for many finds in a long cell.
 */
export function selectionRectsNear(lay: TextLayout, a: number, b: number): Rect[] {
  const { lines } = lay;
  /** The first line `past` is true of (it stays true for those after it). */
  const first = (past: (l: LaidLine) => boolean) => { let lo = 0, hi = lines.length; while (lo < hi) { const m = (lo + hi) >> 1; if (past(lines[m])) hi = m; else lo = m + 1; } return lo; };
  // (and one more each way, for a break at the end of a line)
  return selectionRects({ ...lay, lines: lines.slice(Math.max(0, first((l) => l.end >= a) - 1), first((l) => l.start > b) + 1) }, a, b);
}

/** How far below the baseline a wavy underline runs, in text sizes. */
const WAVY_BELOW = 0.125;

/**
 * Where the wavy underline of the text between two places goes, line by line: just below that text
 * itself, however tall the line's figure, equation or other text makes the line.
 */
export function wavyLines(lay: TextLayout, a: number, b: number): { x1: number; x2: number; y: number }[] {
  return lay.lines.flatMap((l) => {
    if (b <= l.start || a >= l.end) return [];
    const own = textPieces(l).filter((g) => g.obj === undefined && g.start < b && g.start + g.text.length > a);
    const below = own.length ? Math.max(...own.map((g) => g.dy + WAVY_BELOW * g.size)) : WAVY_BELOW * l.size;
    return selectionRects({ ...lay, lines: [l] }, a, b).map((r) => ({ x1: r.x1, x2: r.x2, y: l.y + below }));
  });
}

/** x of a place on a given line (the end of a wrapped line stays on that line). */
function xAt(lay: TextLayout, li: number, offset: number): number {
  const pieces = textPieces(lay.lines[li]);
  for (const g of pieces) if (offset >= g.start && offset <= g.start + g.text.length) return g.x + placeX(lay, g, offset - g.start);
  const last = pieces[pieces.length - 1];
  return last ? last.x + placeX(lay, last, last.text.length) : lay.lines[li].x;
}

/**
 * Whether x (from the origin) falls in a run of spaces on a line at least `wide` across: the
 * room left in a line for something drawn there (an equation set among the words).
 */
export function blankRoomAt(lay: TextLayout, l: LaidLine, x: number, wide: number): boolean {
  for (const g of textPieces(l)) {
    if (g.hidden || x < g.x || x > g.x + g.w) continue;
    let k = 0;
    while (k < g.text.length && g.x + pieceX(lay, g, k + 1) < x) k++;
    if (!/\s/.test(g.text[k] ?? '')) return false;
    let a = k, b = k + 1;
    while (a > 0 && /\s/.test(g.text[a - 1])) a--;
    while (b < g.text.length && /\s/.test(g.text[b])) b++;
    return pieceX(lay, g, b) - pieceX(lay, g, a) >= wide;
  }
  return false;
}

/** A line's pieces that hold its text (not the ones only shown, as a bibliography's). */
function textPieces(l: LaidLine): Glyphs[] {
  return l.pieces.some((g) => g.decor) ? l.pieces.filter((g) => !g.decor) : l.pieces;
}

/** Whether a place in a piece of a line is between the two halves (UTF-16) of one character: its first or last can be half of one, the other half in the next piece. */
const insideChar = (piece: string, k: number): boolean => /[\udc00-\udfff]/.test(piece[k] ?? '') || (k > 0 && k === piece.length && /[\ud800-\udbff]/.test(piece[k - 1]));

/** Start and end of the word around a place (for double-click). */
export function wordAt(text: string, offset: number): [number, number] {
  // (whole characters: 𝑥, a letter with its accents and an emoji of several parts)
  const [from, to] = lineAround(text, offset), line = text.slice(from, to), starts = charStarts(line);
  const n = starts?.length ?? line.length, at = (k: number): number => (k >= n ? line.length : starts ? starts[k] : k);
  const isWord = (k: number): boolean => { for (let i = 0; i < 32 && k > 0 && k < n && UNSEEN.test(line[at(k)]); i++) k--; return k >= 0 && k < n && /^[\p{L}\p{N}_'’\-]/u.test(line.slice(at(k), at(k + 1))); };
  const here = charsBefore(line, offset - from + 1) - 1, k = offset >= to ? n : here;
  let a = k;
  if (!isWord(k) && isWord(k - 1)) a = k - 1;
  if (!isWord(a)) return [from + at(k), from + at(k + 1)];
  let b = a;
  while (isWord(a - 1)) a--;
  while (isWord(b)) b++;
  return [from + at(a), from + at(b)];
}
