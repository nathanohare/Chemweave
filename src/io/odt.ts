// OpenDocument text (.odt: LibreOffice Writer, Google Docs' and Word's exports), opened and saved
// in Document mode as the OpenDocument 1.3 standard (OASIS) lays it out: content.xml's text,
// with its paragraph and text styles (fonts, sizes, bold and italic, underline, strikethrough,
// sub- and superscripts, colours; alignment, indents, spacing, page breaks), headings, lists,
// tables, pictures, footnotes and endnotes, links, and the page's size and margins from
// styles.xml, with the master page's headers and footers. The page number and page count stay live fields; what ODT can't hold of ours (other fields, citations) is saved as the text it shows.

import { marksOnce } from '../document/bookmarks';
import { PICTURE_STANDIN_FLAT_NOTE } from './picture-note';
import { pictureScale, placeholderPicture } from './picture-placeholder';
import type { PictureWant } from './docx-write';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { xmlPart } from './xml';
import * as rt from '../richtext';
import { countChanges, decideEverywhere, parasAfterCuts } from '../document/revisions';
import { BOX_MAX, CROP_PICTURE_NOTE, NO_CROP, boxLen, TURN_PICTURE_NOTE, croppedPart, cuts, shownSrc } from './rtf';
import { dataUrl, fromDataUrl, imageSize, pictureMime as sniffPicture, shownDpi, turnedSize } from '../render/images';
import { uprightPicture } from '../render/upright';
import { cropKeeps } from '../render/crop';
import { chartPictureAs } from '../render/chart-box-paint';
import { stackOrder, turnOf } from '../document/arrange';
import type { BorderLine, BorderSide, CellMargins, Contents, Justify, ParaBorders, ParaStyle, PictureFx, TabStop, TableCell, TableData, TextRun } from '../model';
import type { DocStyle } from '../style';
import { PAGE_SWITCHES, pageSwitchFormat } from '../document/fields';
import { bibliography } from '../document/references';
import { BOX_PAD, columnsOf, roomyPage, MIN_PAPER, MOST_PAPER, MOST_SIZE, COMPOUND, SHADOWS, emptyContents, promoteCompoundMentions, defaultHeaderFooter, fieldTexts, ownParagraph, styleOf, type DocObject, type DocText, type HeaderFooter, type HfBody, type HfKey, type HfZones, type NamedStyle, type NumberPlace, type PageNumFormat, type Float, FLOAT_GAP, floatGaps, withFloat } from '../document/document';
import { docCellAlign } from '../document/doc-layout';
import { DEFAULT_MARGINS, cellMargins, resolveTable, type CellText, type ResolvedTable } from '../document/table-styles';
import { linkFromTarget, linkKind, officeTarget } from '../links';
import { allowedLink } from '../text/own-copy';
import { pagesLeft } from '../document/pages-left';
import { pagesApart, tablesApart } from '../document/split-tables';
import { pageOfPlace, type InnerPages, type PageOf } from '../document/inner-objects';
import { atFirstColumn, hasTitlePg, pagedSections, sameHf, sectionsOf } from '../document/sections';
import { asPictureFile, brokenBitmap, canonicalPicture } from './picture-parts';
import { OneSize, bodyEmpty, bodyFromZones, hfFieldText, pageTotalOf, plainLook, sizeKind, boxesWithoutPageFields, withoutPageFields, zonesAsBody, zonesFor } from '../document/hf-bodies';
import { BORDER_SPACE, cleanBorders, joinsBox } from '../document/para-borders';
import { autoNumLabel, bulletIn, defaultBullet, fitParas, formatNumber, laidParas, lineGroups, LIST_SCHEMES, ListCounter, listInfo, ownSchemeId, paraCount, schemeLabel, schemeOf, splitParagraphs, type ListInfo, type NumFormat, type SchemeLevel } from '../text/paragraphs';
import { INK_WIDEST, inkId } from '../design/geo';
import { inkFileName, inkSteps, pagePenField, penOfFileName } from '../design/ink';
import { inkObjectLine, isInkObject, type InkObject } from '../document/ink-objects';
import { TOC_INDENT, listItems, listsAll, tocEntries, withAndWithoutEquations } from '../document/toc';
import { kid, kids, unzipPackage, MediaFiles, PackageError, xml } from './ooxml';
import { CaptionRefs, DocBuilder, LONG_MARK_NOTE, MAX_NOTE_MARK, headingId, shortMark, styleIdOf } from './doc-build';
import { isCovered, tableColumnLimit, wideTableNote, CellRoom, TableFit } from '../table';
import { maxOf, pushAll } from './min-max';
import { GUIDES_NOTE } from './phonetic';
import { linePoints, lineTimes } from '../text/line-spacing';
import { chunkLostNote, TURNED_CELLS_NOTE, chunkKey } from './docx-base';

/** In meta.xml: the links are written as OpenDocument has them (odfHref); a file saved here without it has them raw. */
const LINKS_MARK = '<meta:user-defined meta:name="Links">ODF</meta:user-defined>';

const NS = {
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0',
  style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
  text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
  table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0',
  fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
  xlink: 'http://www.w3.org/1999/xlink',
  svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0',
  meta: 'urn:oasis:names:tc:opendocument:xmlns:meta:1.0',
  dc: 'http://purl.org/dc/elements/1.1/',
  manifest: 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0',
  xml: 'http://www.w3.org/XML/1998/namespace',
  /** LibreOffice's formulas, by which a caption number counts (text:formula="ooow:Figure+1"). */
  ooow: 'http://openoffice.org/2004/writer',
  /** LibreOffice's own additions, such as text from bottom to top. */
  loext: 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0',
};
/** The most characters of a paragraph an index entry round some of its text takes. */
const MAX_ENTRY = 1000;
/** The text from an index entry's start (text:alphabetical-index-mark-start) to its end of the same text:id, in its paragraph; empty with no end. */
function textMarked(start: Element): string {
  const id = attr(start, 'text', 'id');
  let out = '', n: Node | null = start;
  // bounded: each pass goes on to the next node of the paragraph, and it ends at the paragraph's last one, once the text is too long for an entry, or after more nodes than that has
  for (let nodes = 0; n && out.length <= MAX_ENTRY && nodes < 2 * MAX_ENTRY; nodes++) {
    let next: Node | null = n === start ? null : n.nodeType === 1 && /^(note|annotation|frame|ruby-text)$/.test((n as Element).localName) ? null : n.firstChild;
    for (let up: Node | null = n; !next && up; up = up.parentNode) {
      if (up.nodeType === 1 && isPara(up as Element)) return '';
      next = up.nextSibling;
    }
    n = next;
    if (n?.nodeType === 3 || n?.nodeType === 4) out += n.textContent ?? '';
    else if (n?.nodeType === 1) {
      const e = n as Element;
      if (e.localName === 'alphabetical-index-mark-end' && attr(e, 'text', 'id') === id) return out;
      if (e.localName === 's' || e.localName === 'tab' || e.localName === 'line-break') out += ' ';
    }
  }
  return '';
}
/** A sequence's name that a formula can say. */
const SEQ_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const MIME = 'application/vnd.oasis.opendocument.text';
/** The gray of a text box's shadow: black as see-through as each of the two is (SHADOWS), on white, which tells them apart when read. */
const SHADOW_GRAY = { soft: '#a6a6a6', hard: '#808080' };

export { isOdt } from './doc-sniff';

/** A length ("2.5cm", "0.5in", "12pt", "10mm") in points; null when it isn't one, or is too long to be a number ("1.2.3cm", 400 digits). */
export function points(v: string | null | undefined): number | null {
  const m = /^(-?[\d.]+)(cm|mm|in|pt|pc|px)$/.exec((v ?? '').trim());
  if (!m) return null;
  const per = { cm: 72 / 2.54, mm: 72 / 25.4, in: 72, pt: 1, pc: 12, px: 0.75 }[m[2] as 'cm']!;
  const n = Math.round(Number(m[1]) * per * 100) / 100;
  return Number.isFinite(n) ? n : null;
}

/**
 * A link's address as an OpenDocument file has it: a path on its own is one from inside the file's package, so a file beside
 * the document is "../report.pdf" (ODF 1.3 Part 2, 3.7), its spaces and # encoded.
 */
export function odfHref(link: string): string {
  const to = officeTarget(link);
  return linkKind(link) !== 'file' || /^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(to) ? to : `../${to}`;
}
/** An address that would run a script or a macro when it is followed (its letters, whatever is typed between them). */
const RUNS = /^(?:(?:java|vb|live)script|data|macro|vnd\.sun\.star\.script):/i;
/** The link of such an address (the other way from odfHref); `raw`: from a file an earlier version saved, which has links as they are. */
function linkOfHref(href: string | null, raw: boolean): string | undefined {
  if (href === null) return undefined;
  const link = raw || href.startsWith('#') ? href : linkFromTarget(href.replace(/^\s*\.\.\//, ''));
  // (other kinds of link no browser opens, such as onenote: and zotero:, are kept as they are)
  return !allowedLink(link, true) && RUNS.test(link.replace(/[^a-z:.]/gi, '')) ? undefined : link;
}

/** The joined cell at each place one covers, by row times the number of columns plus column; undefined where a table has none. */
type Owners = Map<number, { r: number; c: number; r1: number; c1: number }> | undefined;
function ownersOf(tb: TableData): Owners {
  const out: NonNullable<Owners> = new Map(), rows = tb.rows.length, cols = tb.cols.length;
  tb.rows.forEach((row, r) => row.forEach((cell, c) => {
    const r1 = Math.min(rows, r + Math.max(1, Math.floor(cell.rowSpan ?? 1))), c1 = Math.min(cols, c + Math.max(1, Math.floor(cell.span ?? 1)));
    if ((r1 === r + 1 && c1 === c + 1) || isCovered(tb, r, c)) return;
    for (let y = r; y < r1; y++) for (let x = c; x < c1; x++) out.set(y * cols + x, { r, c, r1, c1 });
  }));
  return out.size ? out : undefined;
}

/** How many spaces a text:s is (text:c, ODF 1.3 Part 3, 19.763: 1 when not given; 0 is none). */
const spaceCount = (v: string | null): number => (v !== null && /^\s*\+?\d+\s*$/.test(v) ? Number(v) : 1);

/** A length no longer than a page's size, either way; null when it isn't one. */
const within = (v: number | null): number | null => (v === null ? null : boxLen(v, -BOX_MAX, 0));

// ---------------------------------------------------------------- reading

interface TextProps { bold?: boolean; italic?: boolean; underline?: boolean; /** The underline as ODF gives it, each setting its own, as a style can set one alone (cleanText puts them together). */ uStyle?: string; uType?: string; uWidth?: string; uMode?: string; uColor?: string; strike?: boolean; dstrike?: boolean; sub?: boolean; sup?: boolean; size?: number; /** A size given as a share of its parent's (fo:font-size in percent), until that is known (overText). */ sizeOf?: number; font?: string; color?: string; highlight?: string; smallCaps?: boolean; allCaps?: boolean }
interface ParaProps { align?: Justify; spaceBefore?: number; spaceAfter?: number; indent?: number; firstLine?: number; indentRight?: number; line?: number; linePt?: number; lineRule?: 'exact' | 'atLeast'; pageBreak?: boolean; colBreak?: boolean; keepNext?: boolean; /** A new page or column after the paragraph (fo:break-after). */ breakAfter?: boolean; columnAfter?: boolean; keepLines?: boolean; rtl?: boolean; /** Its alignment was given as start or end, not left or right. */ byEnd?: boolean; shade?: string; /** Tab stops, from the paragraph's indent (style:position). */ tabs?: TabStop[];
  // (each side's border and the room inside it a setting of its own, as a style can set one side alone; null for none)
  bTop?: BorderLine | null; bBottom?: BorderLine | null; bLeft?: BorderLine | null; bRight?: BorderLine | null; padLeft?: number; padRight?: number; /** False: paragraphs with the same borders each have their own (style:join-border). */ join?: boolean; /** Page numbers start again here, from this (style:page-number on a style that names a master page). */ restart?: number }
/** A list as numbered so far (ODF 1.3 Part 3, 5.3): the number each level last had; lists that go on share one. */
interface ListRun { n: (number | undefined)[] }
/** Where a list paragraph is: its kind and level, the number the standard gives its item (`want`, for a numbered one), the list it counts in and its list style. */
interface ListCtx { kind: 'bullet' | 'number'; level: number; cont?: boolean; want?: number; run: ListRun; style?: string; /** Its level shows no number at all (style:num-format=""): paragraphs of the text, indented. */ none?: boolean }
/** The text a block's paragraphs go into (a table cell, a note, a table's title), with a count of its own numbered items. */
interface Into { runs: TextRun[]; paras: ParaStyle[]; counter?: ListCounter; /** The last list of each list style met in it, for text:continue-numbering (each cell and note counts apart). */ last?: Map<string, ListRun>; /** Its numbered paragraphs' lists, by text:list-id. */ numbered?: Map<string, ListRun>; /** Runs take no look from the paragraph style but their own (a table's title and notes). */ bare?: boolean; /** What holds it, when not a table cell: a note, a text box, or a header or footer. */ holder?: 'note' | 'box' | 'hf' }

/** The largest number a list is started at (Word's own limit): a damaged file can give any, and a number past it is not written in digits. */
const MAX_START = 32767;

/** How deep notes and text boxes are read inside one another: a damaged file can nest them past what the reader's stack holds. */
const MAX_NEST = 8;
/** Said when notes or text boxes nested deeper than that are left out. */
export const NESTED_NOTE = 'Notes and text boxes inside more than 8 others were left out.';
/**
 * How many levels of lists, list items, sections, indexes and spans the reader goes down, counted on the
 * reader (one count for all of them: a list is read in two levels, itself and its item's contents). Word has 9
 * levels of list and OpenDocument 10; a damaged file can nest any of them past what the reader's stack holds.
 */
const MAX_DEPTH = 64;
/** How many times blocks past MAX_DEPTH can be read flat inside one another (a table in flat text holds more). */
const MAX_FLAT = 4;
/** Said when drawn shapes in the text (other than pictures and text boxes) are left out of an OpenDocument file. */
export const ODT_SHAPES_NOTE = 'Drawn shapes were left out (pictures and text boxes in shape groups were read).';
/** What a draw: element can hold that is not a shape of its own (ODF 1.3 Part 3, 10.3 and 10.6): not said as a shape left out. */
const DRAW_PARTS = new Set(['glue-point', 'enhanced-geometry', 'equation', 'handle', 'param', 'image-map', 'contour-polygon', 'contour-path']);
/** More numbers than any pen stroke's points have: a damaged or hostile file's. */
const MOST_INK = 100_000;
/** Said when styles.xml could not be read. */
const DAMAGED_STYLES = 'The styles of this file were damaged and were left out; the text was read.';
const DAMAGED_META = 'A part of this file that holds its properties was damaged and was left out; the text was read.';
/** Said when lists, sections or text nested deeper than that are read flat. */
export const NESTED_LIST = `Lists, sections and text nested more than ${MAX_DEPTH} levels deep were read flat: their text is kept, their nesting is not.`;

/** Said when tracked deletions in an OpenDocument file are left out (the text opens as it will read). */
export const TRACKED_DELETIONS_NOTE = 'Tracked deletions were left out (the text is as it will read).';
/** Said on opening of a table of contents that can't be a live one here (contentsKept, partOrMore). */
export const ODT_CONTENTS_NOTE = 'A table of contents was kept as the text it had, and does not update. To have one that does, delete it and insert a new one.';
/** Said when something in a table's title or notes can't be kept (only text and page numbers are). */
export const ODT_CAPTION_NOTE = 'Pictures, notes and other objects in table titles and notes were left out.';

/** The page number formats a field can have (style:num-format), as the document holds them. */
const PAGE_FORMATS = new Map<string, PageNumFormat>([['1', 'decimal'], ['i', 'lowerRoman'], ['I', 'upperRoman'], ['a', 'lowerLetter'], ['A', 'upperLetter']]);
/** After z: aa, bb, as numbers are shown here (without it OpenDocument counts on aa, ab). */
const LETTER_SYNC = ' style:num-letter-sync="true"';
const NUM_FORMAT_OF: Record<PageNumFormat, string> = { decimal: '1', lowerRoman: 'i', upperRoman: 'I', lowerLetter: 'a', upperLetter: 'A' };

/** The paragraph styles this program saves a table's title and notes in; paragraphs in them next to a table are its title and notes. */
const TITLE_STYLE = 'Table_20_Title';
const NOTES_STYLE = 'Table_20_Notes';

interface OdStyle { /** A table row's height, or its least. */ tall?: number; name: string; family: string; parent?: string; display?: string; text: TextProps; para: ParaProps; listStyle?: string; /** The master page it starts a page of (style:master-page-name; '' for none, over its parent's). */ master?: string; /** A frame's style (family graphic): its style:graphic-properties. */ graphic?: Element; /** A table cell's style: the way its text runs (TableCell.textDir), null for across. */ dir?: TableCell['textDir'] | null; /** Its lines, shading, place up and down and margins. */ cell?: CellLook }

/** The height, or least height, a table row's style gives, in points. */
const rowTall = (el: Element | null): number | undefined => { const h = points(attr(el, 'style', 'row-height')) ?? points(attr(el, 'style', 'min-row-height')); return h == null ? undefined : Math.max(0, h); };

/** What a table cell's style says of how it looks, each setting on its own; null for none. */
interface CellLook extends Partial<Record<BorderSide, BorderLine | null>> { fill?: string | null; valign?: TableCell['valign'] | null; pad?: Partial<CellMargins> }
const SIDES: BorderSide[] = ['top', 'bottom', 'left', 'right'];

/** The look a cell's style gives (ODF 1.3 Part 3, 17.18 style:table-cell-properties). `own`: in a file saved here, whose earlier ones all give the cell 2 pt of room that says nothing. */
function cellLook(el: Element | null, own: boolean): CellLook {
  const out: CellLook = {}, fo = (n: string) => attr(el, 'fo', n);
  const pad: Partial<CellMargins> = {}, all = own ? null : points(fo('padding'));
  for (const side of SIDES) {
    const v = fo(`border-${side}`) ?? fo('border');
    if (v !== null) out[side] = borderLine(v, attr(el, 'style', `border-line-width-${side}`) ?? attr(el, 'style', 'border-line-width'));
    const room = points(fo(`padding-${side}`)) ?? all;
    if (room !== null) pad[side] = Math.max(0, boxLen(room, 0, 0));
  }
  if (Object.keys(pad).length) out.pad = pad;
  const bg = fo('background-color'), va = attr(el, 'style', 'vertical-align');
  if (bg) out.fill = /^#[0-9a-f]{6}$/i.test(bg) ? bg.toLowerCase() : null;
  if (va) out.valign = va === 'middle' ? 'center' : va === 'bottom' ? 'bottom' : null;
  return out;
}

/** The way a turned cell's text runs, as style:writing-mode has it (ODF 1.3 Part 3, 20.404; from bottom to top is LibreOffice's own); lrTbV, across, has none. */
const CELL_FLOWS: Record<NonNullable<TableCell['textDir']>, string> = { tbRl: 'tb-rl', btLr: 'bt-lr', lrTbV: '', tbRlV: 'tb-rl', tbLrV: 'tb-lr' };
const FLOW_DIRS = new Map<string, TableCell['textDir']>([['tb-rl', 'tbRl'], ['tb', 'tbRl'], ['bt-lr', 'btLr'], ['tb-lr', 'tbLrV']]);
/** The way the text of a cell of this style runs; null for across, undefined where the style doesn't say. */
function cellFlow(el: Element | null): TableCell['textDir'] | null | undefined {
  const v = attr(el, 'loext', 'writing-mode') ?? attr(el, 'style', 'writing-mode');
  return v === null || v === 'page' ? undefined : FLOW_DIRS.get(v) ?? null;
}
const attr = (el: Element | null | undefined, ns: keyof typeof NS, name: string): string | null => el?.getAttributeNS(NS[ns], name) ?? null;

/** Word's kinds of underline (ECMA-376 Part 1, 17.18.99 ST_Underline) as ODF gives them: the line's style, whether it is thick, and whether it is double (ODF 1.3 Part 3, 20.387 to 20.391 style:text-underline-...). */
const ODF_UNDERLINES: Record<string, { style: string; bold?: boolean; double?: boolean; words?: boolean }> = {
  double: { style: 'solid', double: true }, doubleAccounting: { style: 'solid', double: true }, thick: { style: 'solid', bold: true }, words: { style: 'solid', words: true },
  dotted: { style: 'dotted' }, dottedHeavy: { style: 'dotted', bold: true }, dash: { style: 'dash' }, dashedHeavy: { style: 'dash', bold: true }, dashLong: { style: 'long-dash' }, dashLongHeavy: { style: 'long-dash', bold: true },
  dotDash: { style: 'dot-dash' }, dashDotHeavy: { style: 'dot-dash', bold: true }, dotDotDash: { style: 'dot-dot-dash' }, dashDotDotHeavy: { style: 'dot-dot-dash', bold: true },
  wave: { style: 'wave' }, wavyHeavy: { style: 'wave', bold: true }, wavyDouble: { style: 'wave', double: true },
};
/** An underline's kind by Word's name, from ODF's; undefined for a single line. */
function underlineKind({ uStyle: style, uType: type, uWidth: width, uMode: mode }: TextProps): string | undefined {
  const bold = width === 'bold' || width === 'thick', double = type === 'double', words = mode === 'skip-white-space';
  const of = (k: (typeof ODF_UNDERLINES)[string]) => k.style === style && !!k.double === double && (double || !!k.bold === bold);
  const found = Object.entries(ODF_UNDERLINES).find(([, k]) => of(k) && !k.words)?.[0];
  // (a double line of a style Word has only single: that style)
  return found ?? (words ? 'words' : Object.entries(ODF_UNDERLINES).find(([, k]) => k.style === style && !k.double && !k.bold && !k.words)?.[0]);
}

function textProps(el: Element | null, fonts: Map<string, string>): TextProps {
  if (!el) return {};
  const fo = (n: string) => attr(el, 'fo', n), st = (n: string) => attr(el, 'style', n);
  const out: TextProps = {};
  const w = fo('font-weight');
  if (w) out.bold = w === 'bold' || Number(w) >= 600;
  const s = fo('font-style');
  if (s) out.italic = s === 'italic' || s === 'oblique';
  const u = st('text-underline-style');
  if (u) { out.underline = u !== 'none'; out.uStyle = u; }
  for (const [k, n] of [['uType', 'type'], ['uWidth', 'width'], ['uMode', 'mode'], ['uColor', 'color']] as const) { const v = st(`text-underline-${n}`); if (v) out[k] = v; }
  const lt = st('text-line-through-style');
  if (lt) out.strike = lt !== 'none';
  const type = st('text-line-through-type');
  if (type) out.dstrike = type === 'double';
  const pos = st('text-position');
  if (pos) {
    const first = pos.split(/\s+/)[0];
    out.sup = first === 'super' || (parseFloat(first) > 0);
    out.sub = first === 'sub' || (parseFloat(first) < 0);
  }
  // (a size takes the place of a share a parent style gives, and the other way round)
  const given = fo('font-size'), size = points(given), share = /^\s*(\d{1,4}(?:\.\d{1,6})?)%\s*$/.exec(given ?? '');
  if (size && size > 0) { out.size = Math.min(MOST_SIZE, size); out.sizeOf = undefined; }
  else if (share && Number(share[1]) > 0) out.sizeOf = Number(share[1]) / 100;
  const name = st('font-name');
  const fam = (name && fonts.get(name)) || name || fo('font-family');
  if (fam) out.font = fam.replace(/^['"]|['"]$/g, '');
  const c = fo('color');
  if (c && /^#[0-9a-f]{6}$/i.test(c)) out.color = c.toLowerCase();
  // (automatic color, over a color given with it or by the paragraph's style: ODF 1.3 Part 3, style:use-window-font-color)
  if (st('use-window-font-color') === 'true') out.color = undefined;
  const bg = fo('background-color');
  // (transparent: none, over one of the style it is based on)
  if (bg) out.highlight = /^#[0-9a-f]{6}$/i.test(bg) ? bg.toLowerCase() : undefined;
  const v = fo('font-variant');
  if (v) out.smallCaps = v === 'small-caps';
  const tt = fo('text-transform');
  if (tt) out.allCaps = tt === 'uppercase';
  return out;
}

function paraProps(el: Element | null): ParaProps {
  if (!el) return {};
  const fo = (n: string) => attr(el, 'fo', n);
  const out: ParaProps = {};
  const a = fo('text-align');
  if (a) out.byEnd = a === 'start' || a === 'end';
  if (a) out.align = a === 'center' ? 'center' : a === 'end' || a === 'right' ? 'right' : a === 'justify' ? 'justify' : 'left';
  // (each within a page's size: a damaged file can give any)
  const mt = within(points(fo('margin-top'))), mb = within(points(fo('margin-bottom'))), ml = within(points(fo('margin-left'))), mr = within(points(fo('margin-right'))), ti = within(points(fo('text-indent')));
  if (mt !== null) out.spaceBefore = mt;
  if (mb !== null) out.spaceAfter = mb;
  if (ml !== null) out.indent = ml;
  if (mr !== null) out.indentRight = mr;
  if (ti !== null) out.firstLine = ti;
  const lh = fo('line-height');
  // (100% is single spacing, as Word's single)
  // (one kind of line spacing takes the place of another a parent style has)
  const exact = linePoints(points(lh) ?? 0);
  if (lh?.endsWith('%')) { const n = lineTimes(Math.round(parseFloat(lh)) / 100); if (n) { out.line = n; out.linePt = undefined; out.lineRule = undefined; } }
  else if (exact) { out.linePt = exact; out.lineRule = 'exact'; out.line = undefined; }
  const al = linePoints(points(attr(el, 'style', 'line-height-at-least')) ?? 0);
  if (al) { out.linePt = al; out.lineRule = 'atLeast'; out.line = undefined; }
  Object.assign(out, breaks(el));
  const next = fo('keep-with-next'), together = fo('keep-together');
  if (next) out.keepNext = next === 'always';
  if (together) out.keepLines = together === 'always';
  const mode = attr(el, 'style', 'writing-mode');
  if (mode) out.rtl = mode === 'rl-tb' || mode === 'rl';
  const bg = fo('background-color');
  if (bg) out.shade = /^#[0-9a-f]{6}$/i.test(bg) ? bg.toLowerCase() : undefined;
  for (const side of ['Top', 'Bottom', 'Left', 'Right'] as const) {
    const n = side.toLowerCase();
    const line = fo(`border-${n}`) ?? fo('border');
    if (line !== null) out[`b${side}`] = borderLine(line, attr(el, 'style', `border-line-width-${n}`) ?? attr(el, 'style', 'border-line-width'));
  }
  const pad = points(fo('padding')), pl = points(fo('padding-left')) ?? pad, pr = points(fo('padding-right')) ?? pad;
  if (pl !== null) out.padLeft = within(pl)!;
  if (pr !== null) out.padRight = within(pr)!;
  const join = attr(el, 'style', 'join-border');
  if (join) out.join = join !== 'false';
  const stops = kid(el, 'tab-stops');
  if (stops) {
    out.tabs = [];
    for (const t of kids(stops)) {
      const pos = within(points(attr(t, 'style', 'position')));
      // (Word's most tab stops, 64: a damaged file can have any number, and each paragraph has them)
      if (pos === null || out.tabs.length >= 64) continue;
      const type = attr(t, 'style', 'type'), leader = attr(t, 'style', 'leader-text'), drawn = attr(t, 'style', 'leader-style');
      out.tabs.push({
        pos, kind: type === 'center' || type === 'right' ? type : type === 'char' ? 'decimal' : 'left',
        ...((drawn && drawn !== 'none') || (!drawn && leader?.trim()) ? { leader: leader === '_' || (!leader && drawn === 'solid') ? 'underscore' as const : leader === '-' || (!leader && drawn !== 'dotted') ? 'hyphen' as const : 'dot' as const } : {}),
      });
    }
  }
  return out;
}

/** A frame anchored to the page, with the page it is on (text:anchor-page-number, ODF 1.3 Part 3, 19.873; the one it stands on when not given). */
const pageShape = (el: Element): { el: Element; page: number } => {
  // (a link round a frame, draw:a, has no place of its own: the frame's)
  let of: Element | null = el;
  // (what else a link can hold, its event listeners or a description, comes before or after the frame: 10.4.12)
  for (let n = 0; of?.localName === 'a' && n < MAX_DEPTH; n++) of = kids(of).find((k) => k.namespaceURI === NS.draw && !DRAW_PARTS.has(k.localName)) ?? null;
  return { el, page: Math.min(100_000, Math.max(0, Math.trunc(Number(attr(of, 'text', 'anchor-page-number'))) || 0)) };
};

/** A paragraph's or table's own page breaks, and column break before it (fo:break-before and fo:break-after, ODF 1.3 Part 3, 20.184 and 20.185). */
function breaks(el: Element | null): Pick<ParaProps, 'pageBreak' | 'colBreak' | 'breakAfter' | 'columnAfter'> {
  const before = attr(el, 'fo', 'break-before'), after = attr(el, 'fo', 'break-after');
  return { ...(before ? { pageBreak: before === 'page', colBreak: before === 'column' } : {}), ...(after ? { breakAfter: after === 'page', columnAfter: after === 'column' } : {}) };
}

/** A border as ODF gives it (fo:border, as XSL's: "width style color"), its lines' widths from style:border-line-width ("inner space outer") for a double one; null for none. */
function borderLine(v: string, widths: string | null): BorderLine | null {
  const parts = v.trim().split(/\s+/).slice(0, 4);
  const w = parts.map((x) => points(x)).find((x) => x !== null) ?? 0;
  if (w <= 0 || parts.includes('none') || parts.includes('hidden')) return null;
  const color = parts.find((x) => /^#[0-9a-f]{6}$/i.test(x))?.toLowerCase() ?? '#000000';
  const style = parts.includes('dotted') ? 'dotted' : parts.some((x) => /dash/.test(x)) ? 'dashed' : parts.some((x) => /^double/.test(x)) ? 'double' : 'single';
  const line = style === 'double' ? points(widths?.trim().split(/\s+/)[0]) ?? w / 3 : w;
  return { style, w: Math.min(72, Math.max(0.05, Math.round(line * 100) / 100)), color };
}

/** A level of a list style (ODF 1.3 Part 3, 16.31 and on), as it is shown here. */
interface OdLevel { /** Its number's format and label; none where the file doesn't say. */ number?: SchemeLevel; /** The levels its label shows, as LibreOffice also has them: "%1%.%3%". */ format?: string; /** It shows nothing in front of its paragraphs. */ none?: boolean; bullet?: string; /** Its paragraphs' left margin. */ left?: number }

/**
 * How a level is written (text:list-level-style-number: style:num-format with style:num-prefix, style:num-suffix and
 * text:display-levels, how many levels' numbers it shows with dots between them; text:list-level-style-bullet: text:bullet-char).
 */
function odLevel(el: Element, level: number): OdLevel {
  const align = Array.from(el.getElementsByTagNameNS(NS.style, 'list-level-label-alignment'))[0];
  const left = within(points(attr(align, 'fo', 'margin-left')));
  const out: OdLevel = left !== null ? { left } : {};
  if (el.localName === 'list-level-style-bullet') {
    // (text:bullet-char is one character: LibreOffice writes a longer bullet beside it)
    const more = attr(el, 'loext', 'num-list-format');
    const got = bulletIn(more && more.length > 1 && !more.includes('%') ? more : attr(el, 'text', 'bullet-char'), attr(kid(el, 'text-properties'), 'fo', 'font-family') ?? attr(kid(el, 'text-properties'), 'style', 'font-name') ?? undefined);
    if (got) out.bullet = got;
  } else if (el.localName === 'list-level-style-number' || el.localName === 'outline-level-style') {
    const f = attr(el, 'style', 'num-format');
    if (f === null) return out;
    // (a label longer than any is, in a damaged file, cut; it goes with every paragraph of the list)
    // (nor can a list's own scheme hold a tab or a |, ownSchemeId: what looks nearest them)
    const clean = (s: string) => s.slice(0, 128).replace(/\t/g, ' ').replace(/\|/g, '¦'), side = (n: string) => clean((attr(el, 'style', n) ?? '').slice(0, 64));
    const before = side('num-prefix'), after = side('num-suffix');
    // (headings with no number show no prefix or suffix either: LibreOffice's own outline has a "." on such levels)
    if (f === '') { if ((before + after).trim() && el.localName !== 'outline-level-style') out.number = { fmt: 'decimal', text: before + after }; else out.none = true; }
    else {
      const shown = Math.max(1, Math.min(level, Math.round(Number(attr(el, 'text', 'display-levels') ?? '1')) || 1));
      out.number = { fmt: PAGE_FORMATS.get(f) ?? 'decimal', text: before + Array.from({ length: shown }, (_, k) => `%${level - shown + 1 + k}`).join('.') + after };
    }
    const format = attr(el, 'loext', 'num-list-format');
    if (format) out.format = format.slice(0, 256);
    // (text that would itself be read as a level's number)
    if (/%\d/.test(before + after)) out.number = undefined;
    // (the label as LibreOffice writes it, with the signs between its levels' numbers, 1-2: text:display-levels has only dots)
    else if (f !== '' && out.format) {
      const label = clean(out.format), bare = label.replace(/%[1-9]%/g, '');
      if (label.includes(`%${level}%`) && !bare.includes('%') && [...label.matchAll(/%([1-9])%/g)].every((m) => Number(m[1]) <= level)) out.number = { fmt: out.number!.fmt, text: label.replace(/%([1-9])%/g, '%$1') };
    }
  }
  return out;
}

/** The columns a page's or a section's properties give (17.12 style:columns and 17.13 style:column), those shown here being four at most; null for one. */
function columnsIn(props: Element | null): { count: number; cols: number; colGap: number } | null {
  const columns = kid(props, 'columns'), count = Math.floor(Number(attr(columns, 'fo', 'column-count') ?? '1'));
  if (!columns || !(count > 1)) return null;
  const each = kids(columns).filter((k) => k.localName === 'column'), room = (e: Element | undefined, n: string) => points(attr(e, 'fo', n)) ?? 0;
  const gap = points(attr(columns, 'fo', 'column-gap')) || room(each[0], 'end-indent') + room(each[1], 'start-indent');
  return { count, cols: Math.min(4, count), colGap: Math.max(0, Math.min(MOST_PAPER, gap)) };
}

/** The name the headings' numbering (text:outline-style) has here among the list styles. */
const OUTLINE = '\u0000outline';

/** The multilevel scheme a list style's levels make: undefined for the usual 1. a. i., one of the library's, else the list's own (as docx-read's). */
function schemeOfStyle(levels: Map<number, OdLevel>, outline = false): string | undefined {
  const all = LIST_SCHEMES[0].levels.map((l, i) => levels.get(i + 1)?.number ?? l);
  // (a level with no number of its own says nothing of the scheme of numbers that show the levels above them, as in rtf's schemeOf)
  const showsAbove = all.some((l, i) => i > 0 && !!levels.get(i + 1)?.number && Array.from({ length: i }, (_, k) => `%${k + 1}`).some((t) => l.text.includes(t)));
  const whole = LIST_SCHEMES.find((sc) => all.every((l, i) => (showsAbove && !levels.get(i + 1)?.number) || (l.fmt === sc.levels[i].fmt && l.text === sc.levels[i].text)));
  // (a level with no number that a number below passes over, 1.1 of the first and third levels, says so: levelLabel writes it with that)
  // (a heading's level the file says nothing of has none either: readStyles)
  const passed = (i: number) => (!!levels.get(i + 1)?.none || (outline && !levels.get(i + 1)?.number)) && all.some((l, k) => k > i && !!levels.get(k + 1)?.number && !l.text.includes(`%${i + 1}`) && Array.from({ length: i }, (_, a) => `%${a + 1}`).some((t) => l.text.includes(t)));
  return (whole ? whole.id : ownSchemeId(all.map((_l, i) => (passed(i) ? { fmt: 'decimal' as const, text: '' } : levels.get(i + 1)?.number)))) || undefined;
}

/** A style's look with what it inherits. `own` is its text's look without the paragraphs' default style. */
interface Resolved { text: TextProps; own: TextProps; para: ParaProps; heading?: string; list?: string; master?: string }

/**
 * How a document's page numbers are written: 1, 2, 3 where any page number has no format of its own (style:num-format)
 * or that one, else as the first one is; undefined with no page number at all.
 */
function pageFormatOf(docs: (Document | null)[]): PageNumFormat | undefined {
  let first: PageNumFormat | undefined;
  for (const d of docs) for (const e of Array.from(d?.getElementsByTagNameNS(NS.text, 'page-number') ?? [])) {
    const fmt = attr(e, 'style', 'num-format');
    const format = fmt === null || fmt === '1' ? 'decimal' : PAGE_FORMATS.get(fmt);
    if (format === 'decimal') return format;
    first ??= format;
  }
  return first;
}

/** The page number a paragraph or table style starts again from (style:page-number, which counts on a style that names a master page: ODF 1.3 Part 3, 20.328). */
function pageStart(s: Element): { restart?: number } {
  const given = attr(kid(s, attr(s, 'style', 'family') === 'table' ? 'table-properties' : 'paragraph-properties'), 'style', 'page-number') ?? '';
  return attr(s, 'style', 'master-page-name') && /^\d+$/.test(given) && Number(given) <= MAX_START ? { restart: Number(given) } : {};
}

/** What holds paragraphs in a header or footer: lists, sections and tables (ODF 1.3 Part 3, 5.3, 5.4 and 9.1). */
const LINES_IN = new Set(['numbered-paragraph', 'table-of-content', 'index-body', 'list', 'list-header', 'list-item', 'section', 'table', 'table-header-rows', 'table-row-group', 'table-rows']);

class OdtReader {
  private b = new DocBuilder();
  private styles = new Map<string, OdStyle>();
  /** Each table column style's width (style:column-width), read once with the styles. */
  private columnWidths = new Map<string, string>();
  /** Each style's look with what it inherits, worked out once. */
  private resolvedCache = new Map<string, ReturnType<OdtReader['resolve']>>();
  private fonts = new Map<string, string>();
  /** List styles: whether each is numbered (by its first level). */
  private listKinds = new Map<string, 'bullet' | 'number'>();
  /** List styles: whether each level is numbered (by text:level, from 1), as each level has a style of its own (ODF 1.3 Part 3, 16.31). */
  private levelKinds = new Map<string, Map<number, 'bullet' | 'number'>>();
  /** List styles: how each level's number or bullet is written, and the scheme they make. */
  private levels = new Map<string, Map<number, OdLevel>>();
  private schemes = new Map<string, string | undefined>();
  /** What every paragraph starts from (style:default-style of the paragraph family, ODF 1.3 Part 3, 16.4). */
  private defaults: { text: TextProps; para: ParaProps } = { text: {}, para: {} };
  /** Whether a tab stop's place is from the paragraph's indent (as OpenDocument files have it unless their settings say otherwise). */
  private tabsFromIndent = true;
  /** The first page's number, and the index entries met in the paragraph being read. */
  private firstPage = 1;
  private entries: NonNullable<ParaStyle['xe']> = [];
  /** How many live caption numbers of each sequence were read. */
  private sequences = new Map<string, number>();
  /** The tables of contents read as live ones: which (counted from 0), how deep, and the lines the file shows for them. */
  private contents: { at: number; levels: number; lines: string[] }[] = [];
  private contentsMet = 0;
  /** The number each numbered level of a list style starts at (text:start-value on its level style), by style and level (1 is the first). */
  private listStarts = new Map<string, Map<number, number>>();
  /** Lists by their xml:id, for text:continue-list; and the last list of each list style, for text:continue-numbering. */
  private listsById = new Map<string, ListRun>();
  private lastList = new Map<string, ListRun>();
  /** Numbered items of the body counted as the reader's own counting does, to tell where the standard's numbers differ. */
  private counter = new ListCounter();
  private warnings = new Set<string>();
  private tableCells = new CellRoom(this.warnings);
  /** Text (with repeated copies) still allowed in tables, across the whole document: MAX_TABLE_TEXT in all. */
  private tableRoom = MAX_TABLE_TEXT;
  /** Pictures and other objects still allowed as copies of a repeated cell or row, across the whole document: MAX_TABLE_OBJECTS in all. */
  private objectRoom = MAX_TABLE_OBJECTS;
  private page: Partial<DocText['page']> = {};
  /** How many columns the file's pages have (more than the page here can). */
  private columns = 1;
  /** How the page number fields read are written (the first one's style:num-format), for the document's. */
  private pageFormat: PageNumFormat | undefined;

  /** Saved here by a version that wrote links as they are (odfHref). */
  private rawLinks = false;
  /** Saved here (its meta.xml names this program as its generator): its tables as wide as they were made. */
  private own: boolean;
  /** Saved by LibreOffice (or OpenOffice). */
  private libre: boolean;

  /** `asLines`: the tables of contents (counted from 0) kept as the lines the file has; none on a first reading (see contentsKept). */
  constructor(private files: Record<string, Uint8Array>, private asLines: ReadonlySet<number> = new Set()) {
    const meta = files['meta.xml'] ? strFromU8(files['meta.xml']) : '';
    this.own = /<meta:generator>Chemweave<\/meta:generator>/.test(meta);
    this.rawLinks = this.own && !meta.includes(LINKS_MARK);
    this.libre = /<meta:generator>[^<]{0,40}Office/.test(meta) && !/<meta:generator>[^<]{0,20}Microsoft/.test(meta);
  }

  read(): { doc: DocText; warnings: string[] } {
    // (its DOCTYPE cut out and one declaring entities refused, as the other XML readers do: an
    // entity swelling into a huge text would hang the app; a part that isn't XML is left out)
    const parse = (name: string) => xmlPart(this.part(name), name);
    const content = parse('content.xml');
    const body = content?.getElementsByTagNameNS(NS.office, 'text')[0];
    if (!content || !body) throw new Error('This is not an OpenDocument text document.');
    // (styles.xml is optional too: a damaged one, an unclosed comment or an entity, costs the styles, page and headers, not the text)
    let stylesDoc: Document | null = null;
    try { stylesDoc = parse('styles.xml'); } catch { this.warnings.add(DAMAGED_STYLES); }
    // (one that fails to parse is no document: the same said)
    if (!stylesDoc && this.part('styles.xml')) this.warnings.add(DAMAGED_STYLES);
    for (const d of [stylesDoc, content]) if (d) this.readStyles(d);
    for (const e of Array.from(body.getElementsByTagNameNS(NS.text, 'alphabetical-index-mark-end'))) this.endedMarks.add(attr(e, 'text', 'id'));
    // (of settings.xml only this is read: a file made from a Word document can have its tab stops from the margin)
    const settings = this.part('settings.xml');
    if (settings && /config:name="TabsRelativeToIndent"[^>]*>\s*false/.test(strFromU8(settings))) this.tabsFromIndent = false;
    if (stylesDoc) {
      const master = this.startMaster(stylesDoc, content, body);
      this.readPage(stylesDoc, master);
      // (what a later style's master page lays out is read from here: pageOfMaster)
      this.stylesDoc = stylesDoc;
      this.masterNow = attr(master, 'style', 'name') ?? '';
    }
    const defaultTab = stylesDoc ? this.defaultTab(stylesDoc) : null;
    this.pageFormat = pageFormatOf([content, stylesDoc]);
    this.blocks(kids(body), { list: null });
    // (frames and shapes anchored to the page after the last paragraph: in a paragraph of their own)
    if (this.pageShapes.size) {
      const runs: TextRun[] = [];
      if ([...this.pageShapes.keys()].some((page) => page > this.pageAt)) this.warnings.add('A picture or text box anchored to a page was put at the end of the text, because the file does not say where that page starts.');
      for (const f of this.shapesHere(true)) this.drawShapes(f, {}, runs, undefined, false, true);
      this.lineOfShapes(runs, {});
    }
    this.stack();
    const page = roomyPage({ ...this.b.doc.page, ...this.page });
    const hf = this.masterHf(stylesDoc, content, body);
    if (this.firstPage !== 1) hf.start = this.firstPage;
    // the document's title (dc:title in meta.xml, ODF 1.3 Part 3, 4.3.1; saved the same way)
    // (meta.xml is optional: a damaged one, an unclosed comment or an entity, costs the title, not the document)
    // (and is said, as docx-read says a damaged properties part; settings.xml holds only how the program last showed the file, which isn't read)
    let meta: Document | null = null;
    try { meta = parse('meta.xml'); } catch { meta = null; }
    if (!meta && this.part('meta.xml')) this.warnings.add(DAMAGED_META);
    const title = meta?.getElementsByTagNameNS(NS.dc, 'title')[0]?.textContent?.trim();
    const doc = atFirstColumn(this.columnSections(this.b.finish({ page, hf, ...(title ? { props: { title } } : {}), ...(defaultTab !== null ? { defaultTab } : {}), ...(this.pageFormat && this.pageFormat !== 'decimal' ? { numFormat: this.pageFormat } : {}) })));
    this.captions.settle(doc);
    return { doc, warnings: [...this.warnings] };
  }

  /** The tables of contents whose lines aren't all headings of the text as read (levels past the third, lines of marks or of other styles): a live one would lose those. */
  contentsKept(doc: DocText): Set<number> {
    const docs = withAndWithoutEquations(doc);
    const items = [1, 2, 3].map((n) => listItems(this.contents.some((c) => c.levels === n) ? docs.flatMap((d) => tocEntries(d, n)).flatMap((e) => [e.text, `${e.num ?? ''} ${e.text}`]) : []));
    return new Set(this.contents.filter((c) => !listsAll(c.lines, items[c.levels - 1])).map((c) => c.at));
  }

  /**
   * The master page the text starts on (style:master-page, ODF 1.3 Part 3, 16.9: the one its first
   * paragraph's style names, style:master-page-name, else Standard, else the first); null when the
   * styles have none.
   */
  private startMaster(stylesDoc: Document | null, content: Document, body: Element): Element | null {
    const masters = stylesDoc ? Array.from(stylesDoc.getElementsByTagNameNS(NS.style, 'master-page')) : [];
    if (!masters.length) return null;
    // (paragraph styles and table styles, each by its own name: either can name the master page the text starts on)
    const styleEls = new Map<string, Element>();
    for (const d of [stylesDoc, content]) for (const e of Array.from(d?.getElementsByTagNameNS(NS.style, 'style') ?? [])) {
      const family = attr(e, 'style', 'family');
      if (family === 'paragraph' || family === 'table') styleEls.set(styleKey(family, attr(e, 'style', 'name') ?? ''), e);
    }
    // the first block of the text: a paragraph or a table, in document order; a paragraph inside text:tracked-changes (a deleted one kept there) is not in the text
    let first: Element | null = null;
    outer: for (const e of Array.from(body.getElementsByTagName('*'))) {
      const isTable = e.namespaceURI === NS.table && e.localName === 'table';
      if (!isTable && !(e.namespaceURI === NS.text && isPara(e))) continue;
      // (and a paragraph inside a drawing (a frame, a custom shape, a rectangle, a group...), such as a text box anchored to the page that comes first, is the drawing's, not the text's)
      for (let up: Element | null = e.parentElement; up && up !== body; up = up.parentElement) if ((up.namespaceURI === NS.text && up.localName === 'tracked-changes') || up.namespaceURI === NS.draw) continue outer;
      first = e;
      break;
    }
    const family = first?.localName === 'table' ? 'table' : 'paragraph';
    let named: string | null = null;
    for (let st = styleEls.get(styleKey(family, attr(first, family === 'table' ? 'table' : 'text', 'style-name') ?? '')), n = 0; st && !named && n < 20; st = styleEls.get(styleKey(family, attr(st, 'style', 'parent-style-name') ?? '')), n++) named = attr(st, 'style', 'master-page-name') || null;
    return masters.find((m) => attr(m, 'style', 'name') === named) ?? masters.find((m) => attr(m, 'style', 'name') === 'Standard') ?? masters[0];
  }

  /**
   * The headers and footers of the text's master page (style:master-page, ODF 1.3 Part 3, 16.9: the
   * one its first paragraph's style names, style:master-page-name, else Standard, else the first):
   * style:header and style:footer, style:header-left and style:footer-left (even pages: Different
   * Odd & Even Pages), style:header-first and style:footer-first (the first page: Different First
   * Page), one with style:display="false" being none. A plain one (one line of text, at most two
   * tabs, at most one page number at the end of its part) is read as its left, centre and right
   * parts and the page number's place, as docx-read and rtf.ts read Word's; others as their
   * paragraphs. A file with none has no page numbers either.
   */
  private masterHf(stylesDoc: Document | null, content: Document, body: Element): HeaderFooter {
    if (!stylesDoc) return this.masterParts(null, content, body);
    return this.withStylesOf(stylesDoc, () => this.masterParts(stylesDoc, content, body));
  }

  /** `read` with the styles of styles.xml alone: a header's or footer's paragraphs name those, whose automatic ones can have the names that the text's own in content.xml have. */
  private withStylesOf<T>(stylesDoc: Document, read: () => T): T {
    const { styles, columnWidths, resolvedCache, listKinds, levelKinds, levels, schemes, listStarts, defaults, fonts } = this;
    Object.assign(this, { styles: new Map(), columnWidths: new Map(), resolvedCache: new Map(), listKinds: new Map(), levelKinds: new Map(), levels: new Map(), schemes: new Map(), listStarts: new Map(), fonts: new Map(fonts) });
    try {
      this.readStyles(stylesDoc);
      return read();
    } finally { Object.assign(this, { styles, columnWidths, resolvedCache, listKinds, levelKinds, levels, schemes, listStarts, defaults, fonts }); }
  }

  private masterParts(stylesDoc: Document | null, content: Document, body: Element): HeaderFooter {
    const hf = defaultHeaderFooter();
    hf.numbers = 'none';
    const master = this.startMaster(stylesDoc, content, body);
    if (!master) return hf;
    // (one with style:display="false" is none: LibreOffice writes an empty style:header-left so when
    // even pages share the odd pages' header, and style:header-first when the first page shares it)
    const shown = (name: string): Element | null => {
      const el = kid(master, name);
      return el && attr(el, 'style', 'display') !== 'false' ? el : null;
    };
    const part = (name: string): HfBody | null => {
      const el = shown(name);
      if (!el) return null;
      const into: Into = { runs: [], paras: [], holder: 'hf' };
      this.blocks(kids(el), { list: null }, into);
      return { runs: into.runs.length ? rt.normalizeRuns(into.runs) : [{ text: '' }], paras: into.paras.map((q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined)) as ParaStyle) };
    };
    const bodies: NonNullable<HeaderFooter['bodies']> = {};
    const places = ['left', 'center', 'right'] as const;
    const first: HfZones = { header: ['', '', ''], footer: ['', '', ''] }, even: HfZones = { header: ['', '', ''], footer: ['', '', ''] };
    const titlePg = !!(shown('header-first') || shown('footer-first'));
    const evenUsed = !!(shown('header-left') || shown('footer-left'));
    let firstUsed = false, numberedFirst = false;
    const size1 = new OneSize();
    for (const kind of ['header', 'footer'] as const) {
      const Kind = kind === 'header' ? 'Header' : 'Footer';
      const b = part(kind);
      let at: { zone: number; prefix: string } | null = null;
      if (b && !bodyEmpty(b)) {
        const p = this.plainHf(b, size1);
        // (one page number shows in a plain header or footer: a second one keeps its paragraphs)
        if (p && !(p.page && hf.numbers !== 'none')) {
          hf[kind] = p.zones;
          // (in a font of its own its paragraphs are what shows; its number and prefix are the pages' all the same, as in a Word file)
          if (p.rich) bodies[kind] = b;
          if (p.page) { hf.numbers = `${kind}-${places[p.page.zone]}` as NumberPlace; hf.prefix = p.page.prefix; at = p.page; }
        } else bodies[kind] = b;
      }
      if (titlePg) {
        // (a first page without its own header or footer of this kind shows the usual one there)
        const fb = shown(`${kind}-first`) ? part(`${kind}-first`) : b;
        const p = fb ? this.plainHf(fb, size1) : { zones: ['', '', ''] as [string, string, string], page: null, rich: false };
        const same = !!p && (!p.page || (!!at && p.page.zone === at.zone && p.page.prefix === at.prefix));
        if (p?.rich && p.page && same) numberedFirst = true;
        if (p && !p.rich && same) {
          first[kind] = p.zones;
          if (p.page) numberedFirst = true;
          if (p.zones.some((z) => z)) firstUsed = true;
        } else if (fb && !bodyEmpty(fb)) { bodies[`first${Kind}`] = fb; firstUsed = true; }
        // (the usual one there, or a first page's own, blank one where the others have one: a first page of its own)
        if (b && !bodyEmpty(b)) firstUsed = true;
      }
      if (shown(`${kind}-left`)) {
        const eb = part(`${kind}-left`);
        const p = eb ? this.plainHf(eb, size1) : { zones: ['', '', ''] as [string, string, string], page: null, rich: false };
        // (plain, with the page number, if any, on the other side from odd pages')
        const mirrored = !!p && !p.rich && ((!p.page && !at) || (!!p.page && !!at && p.page.zone === 2 - at.zone && p.page.prefix === at.prefix));
        if (p && mirrored) even[kind] = p.zones;
        else if (eb) bodies[`even${Kind}`] = eb;
      } else if (evenUsed && b && !bodyEmpty(b)) {
        // (even pages as odd ones: the same header or footer, as its paragraphs where its number would move)
        // (a header read as its paragraphs, with a picture or bold text, goes on even pages as it is)
        if (bodies[kind]) bodies[`even${Kind}`] = b;
        else if (!at || at.zone === 1) even[kind] = [...hf[kind]];
        else bodies[`even${Kind}`] = b;
      }
    }
    if (titlePg && hf.numbers !== 'none' && !numberedFirst) hf.onFirst = false;
    // a first page of its own, unless it is the others' without the number
    const sameAsOthers = !bodies.firstHeader && !bodies.firstFooter && !bodies.header && !bodies.footer && first.header.join('\u0000') === hf.header.join('\u0000') && first.footer.join('\u0000') === hf.footer.join('\u0000');
    if (titlePg && firstUsed && !sameAsOthers) { hf.firstPage = true; hf.first = first; hf.onFirst = numberedFirst; }
    if (evenUsed) { hf.oddEven = true; hf.even = even; }
    if (size1.full) hf.fullSize = true;
    if (Object.keys(bodies).length) hf.bodies = bodies;
    return hf;
  }

  /**
   * A header or footer as plain text, when that is all it is: one paragraph of unformatted text in
   * the text's font at Normal's size or 10 pt, the same as those read before it (`size1`), its parts after each tab (or at its alignment, with none), and at most one
   * page number, at the end of its part after its prefix ("S" for S1). Null when it is more; `rich` when it is more only for its font.
   */
  private plainHf(b: HfBody, size1: OneSize): { zones: [string, string, string]; page: { zone: number; prefix: string } | null; rich: boolean } | null {
    if (rt.plainText(b.runs).includes('\n')) return null;
    const ps = b.paras?.[0] ?? {};
    // (nor has a plain one a place for a bookmark: one that starts with _ is a program's own, which nothing shows)
    if (ps.marks?.some((m) => !m.startsWith('_'))) return null;
    // (a list item keeps its marker, and a paragraph the lines round it, the shading behind it and its indents: only its paragraphs say so)
    if (ps.list || ps.border || (ps.shade && ps.shade !== '#ffffff') || ps.indent || ps.indentRight || ps.firstLine) return null;
    let zone = ps.align === 'center' ? 1 : ps.align === 'right' ? 2 : 0;
    const texts: [string, string, string] = ['', '', ''];
    let page: { zone: number; prefix: string } | null = null, rich = false;
    const { size: normal, font: ours } = styleOf(this.b.doc, undefined), font = this.resolved('Standard', 'paragraph').text.font ?? ours, mine = new OneSize();
    for (const r of b.runs) {
      const full = r.size && (r.obj !== undefined || r.text.trim()) ? sizeKind(r.size, normal) : undefined;
      if (full === null || !mine.takes(full)) return null;
      // (the three places are in the font of the text, the file's own: words or a page number in another keep their paragraph)
      if (r.font && (r.obj !== undefined || r.text.trim()) && r.font !== font) rich = true;
      if (r.bold || r.italic || r.underline || r.strike || r.sub || r.sup || r.smallCaps || r.allCaps || r.highlight || r.link || (r.color && r.color.toLowerCase() !== '#000000')) return null;
      if (r.obj !== undefined) {
        const o = this.b.objects[r.obj];
        if (o?.kind !== 'field' || o.code !== 'page' || o.instr || page) return null;
        const m = /(\S*)$/.exec(texts[zone]);
        page = { zone, prefix: m ? m[1] : '' };
        texts[zone] = texts[zone].slice(0, texts[zone].length - page.prefix.length);
        continue;
      }
      for (const ch of r.text) {
        if (ch === '\t') { zone++; if (zone > 2) return null; continue; }
        // (text after the page number in its part)
        if (page?.zone === zone && ch.trim()) return null;
        texts[zone] += ch;
      }
    }
    if (!rich && !size1.takes(mine.full)) return null;
    return { zones: texts.map((x) => x.trim()) as [string, string, string], page, rich };
  }

  /**
   * The default tab stops apart (points), from the paragraphs' default style's
   * style:tab-stop-distance (on style:paragraph-properties: [MS-OODF] 2.1.688,
   * https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oodf/7edac324-0739-453d-ba38-9ae39fc62227);
   * null when not given or 0.5 in.
   */
  private defaultTab(d: Document): number | null {
    for (const el of Array.from(d.getElementsByTagNameNS(NS.style, 'default-style'))) {
      if (attr(el, 'style', 'family') !== 'paragraph') continue;
      const pp = Array.from(el.children).find((c) => c.namespaceURI === NS.style && c.localName === 'paragraph-properties');
      const v = points(attr(pp, 'style', 'tab-stop-distance'));
      return v !== null && v > 0 && Math.abs(v - 36) > 0.005 ? v : null;
    }
    return null;
  }

  private readStyles(d: Document): void {
    for (const f of Array.from(d.getElementsByTagNameNS(NS.style, 'font-face'))) {
      const n = attr(f, 'style', 'name'), fam = attr(f, 'svg', 'font-family');
      if (n && fam) this.fonts.set(n, fam.replace(/^['"]|['"]$/g, ''));
    }
    for (const s of Array.from(d.getElementsByTagNameNS(NS.style, 'default-style'))) {
      if (attr(s, 'style', 'family') === 'paragraph') {
        this.defaults = { text: textProps(kid(s, 'text-properties'), this.fonts), para: paraProps(kid(s, 'paragraph-properties')) };
        // (black as the default is automatic, as text with no color is here)
        if (this.defaults.text.color === '#000000') delete this.defaults.text.color;
      }
    }
    for (const s of Array.from(d.getElementsByTagNameNS(NS.style, 'style'))) {
      const name = attr(s, 'style', 'name');
      if (!name) continue;
      const family = attr(s, 'style', 'family') ?? 'paragraph';
      if (family === 'section') { const cols = columnsIn(kid(s, 'section-properties')); if (cols) this.sectionColumns.set(name, cols); }
      if (family === 'table-column') {
        const w = attr(kid(s, 'table-column-properties'), 'style', 'column-width');
        if (w) this.columnWidths.set(name, w);
      }
      // (by family as well as name: a paragraph style and a text style may share a name, ODF 1.3 Part 3 §16.2)
      this.styles.set(styleKey(family, name), {
        name, family, parent: attr(s, 'style', 'parent-style-name') ?? undefined, display: attr(s, 'style', 'display-name') ?? undefined,
        text: textProps(kid(s, 'text-properties'), this.fonts), para: { ...(family === 'table' ? breaks(kid(s, 'table-properties')) : paraProps(kid(s, 'paragraph-properties'))), ...pageStart(s) }, master: attr(s, 'style', 'master-page-name') ?? undefined, ...(family === 'table-row' ? { tall: rowTall(kid(s, 'table-row-properties')) } : {}), listStyle: attr(s, 'style', 'list-style-name') ?? undefined,
        ...(family === 'table-cell' ? { dir: cellFlow(kid(s, 'table-cell-properties')), cell: cellLook(kid(s, 'table-cell-properties'), this.own) } : {}),
        ...(family === 'table' || family === 'table-row' ? { cell: cellLook(kid(s, `${family}-properties`), this.own) } : {}),
        ...(family === 'graphic' && kid(s, 'graphic-properties') ? { graphic: kid(s, 'graphic-properties')! } : {}),
      });
    }
    // (the headings' numbering, text:outline-style, 16.34, as a list style with a name no file's has)
    for (const l of [...Array.from(d.getElementsByTagNameNS(NS.text, 'list-style')), ...Array.from(d.getElementsByTagNameNS(NS.text, 'outline-style')).slice(0, 1)]) {
      const outline = l.localName === 'outline-style', name = outline ? OUTLINE : attr(l, 'style', 'name');
      const LEVEL = outline ? /^outline-level-style$/ : /^list-level-style-/, isNumber = (k: Element) => outline || k.localName === 'list-level-style-number';
      const first = kids(l).find((k) => LEVEL.test(k.localName));
      if (name && first) this.listKinds.set(name, isNumber(first) ? 'number' : 'bullet');
      if (name) {
        const byLevel = new Map<number, 'bullet' | 'number'>();
        const written = new Map<number, OdLevel>();
        for (const lv of kids(l)) {
          const at = Number(attr(lv, 'text', 'level'));
          if (LEVEL.test(lv.localName) && at >= 1 && at <= 10) { byLevel.set(at, isNumber(lv) ? 'number' : 'bullet'); written.set(at, odLevel(lv, at)); }
        }
        this.levelKinds.set(name, byLevel);
        // (a number leaves out the levels above it that have none; a heading's, those the file says nothing of too)
        // (nor does one that shows only words, "Part", have a number to show below it, also in LibreOffice; a file saved here says where it does: levelFormat)
        const words = new Set([...written].flatMap(([k, lv]) => (lv.number && !/%\d/.test(lv.number.text) ? [k] : [])));
        const kept = (k: number, lv: OdLevel) => (words.has(k) ? this.own && (lv.format?.includes(`%${k}%`) ?? true) : outline ? !!written.get(k)?.number : !written.get(k)?.none);
        for (const lv of written.values()) if (lv.number) lv.number = { ...lv.number, text: lv.number.text.replace(/%(\d+)[.-]?/g, (m, k: string) => (kept(Number(k), lv) ? m : '')) };
        this.levels.set(name, written);
        this.schemes.set(name, schemeOfStyle(written, outline));
      }
      if (name) {
        // (text:start-value on a level's style, ODF 1.3 Part 3: the number its first item shows; 1 when not given)
        const starts = new Map<number, number>();
        for (const lv of kids(l)) {
          if (!isNumber(lv) || !LEVEL.test(lv.localName)) continue;
          const at = Number(attr(lv, 'text', 'level')), given = attr(lv, 'text', 'start-value'), v = Math.round(Number(given));
          if (at >= 1 && given !== null && Number.isFinite(v) && v >= 0) starts.set(at, Math.min(MAX_START, v));
        }
        if (starts.size) this.listStarts.set(name, starts);
      }
    }
  }

  /** The way the text of a cell in this style runs, from the style or the ones it is based on. */
  private cellDir(name: string | null): TableCell['textDir'] {
    let cur = name ? this.styles.get(styleKey('table-cell', name)) : undefined;
    for (let n = 0; cur && n < 20; n++) { if (cur.dir !== undefined) return cur.dir ?? undefined; cur = cur.parent ? this.styles.get(styleKey('table-cell', cur.parent)) : undefined; }
    return undefined;
  }

  /** The look of a cell's, row's or table's style, from it and the ones it is based on. */
  private lookOf(family: 'table-cell' | 'table-row' | 'table', name: string | null): CellLook {
    const chain: CellLook[] = [];
    let cur = name ? this.styles.get(styleKey(family, name)) : undefined;
    for (let n = 0; cur && n < 20; n++) { if (cur.cell) chain.unshift(cur.cell); cur = cur.parent ? this.styles.get(styleKey(family, cur.parent)) : undefined; }
    const pad = Object.assign({}, ...chain.map((c) => c.pad)) as Partial<CellMargins>;
    return { ...(Object.assign({}, ...chain) as CellLook), ...(Object.keys(pad).length ? { pad } : {}) };
  }

  /**
   * A table's lines, shading and cell margins as its cells' styles give them. Two cells that share an edge may each give its line
   * (LibreOffice gives it to one of them): the heavier is drawn. The grid, the ACS rules and no lines are kept as those.
   */
  private tableLook(t: TableData, looks: (CellLook | undefined)[][]): void {
    const rows = t.rows.length, cols = t.cols.length;
    if (!looks.some((row) => row.some((l) => l && SIDES.some((s) => l[s] !== undefined)))) return;
    const heavier = (a: BorderLine | null | undefined, b: BorderLine | null | undefined) => (!a ? b ?? null : !b ? a : b.w * (b.style === 'double' ? 3 : 1) > a.w * (a.style === 'double' ? 3 : 1) ? b : a);
    const h = Array.from({ length: rows + 1 }, () => new Array<BorderLine | null>(cols).fill(null)), v = Array.from({ length: rows }, () => new Array<BorderLine | null>(cols + 1).fill(null));
    looks.forEach((row, r) => row.forEach((l, c) => {
      if (!l || r >= rows || c >= cols || isCovered(t, r, c)) return;
      const down = Math.min(rows, r + (t.rows[r][c].rowSpan ?? 1)), across = Math.min(cols, c + (t.rows[r][c].span ?? 1));
      for (let k = c; k < across; k++) { h[r][k] = heavier(h[r][k], l.top); h[down][k] = heavier(h[down][k], l.bottom); }
      for (let k = r; k < down; k++) { v[k][c] = heavier(v[k][c], l.left); v[k][across] = heavier(v[k][across], l.right); }
    }));
    const as = (b: BorderLine | null | undefined) => (b && b.style !== 'none' ? `${b.style} ${b.w} ${b.color.toLowerCase()}` : '');
    const same = (a: (BorderLine | null)[][], b: (BorderLine | null)[][]) => a.every((row, r) => row.every((x, c) => as(x) === as(b[r][c])));
    for (const lines of ['grid', 'acs', 'none'] as const) {
      const res = resolveTable({ ...t, lines });
      if (same(h, res.h) && same(v, res.v)) { t.lines = lines; return; }
    }
    t.lines = 'none';
    t.rows.forEach((row, r) => row.forEach((cell, c) => {
      if (isCovered(t, r, c)) return;
      const down = Math.min(rows, r + (cell.rowSpan ?? 1)), across = Math.min(cols, c + (cell.span ?? 1));
      /** The line all along a side, where it is one: a joined cell beside several leaves the rest to them. */
      const one = (list: (BorderLine | null)[]) => (list[0] && list.every((x) => as(x) === as(list[0])) ? { ...list[0] } : undefined);
      const got = { top: one(h[r].slice(c, across)), bottom: one(h[down].slice(c, across)), left: one(v.slice(r, down).map((x) => x[c])), right: one(v.slice(r, down).map((x) => x[across])) };
      const borders = Object.fromEntries(Object.entries(got).filter(([, x]) => x)) as TableCell['borders'];
      if (Object.keys(borders!).length) cell.borders = borders;
    }));
  }

  /** The styles of styles.xml, kept to lay out the page of a master page a later style names (pageOfMaster). */
  private stylesDoc: Document | null = null;
  /** The master page the text is on: a style that names another starts a page laid out as that one says. */
  private masterNow = '';

  /**
   * The page a master page lays out, whole (style:master-page-name on a paragraph or table style, ODF 1.3 Part 3,
   * 19.505): null where the styles have no master page of that name. Each master page lays its own page out, so this
   * starts from the usual page here and not from the page the text is on.
   */
  private pageOfMaster(name: string): DocText['page'] | null {
    if (this.masterPages.has(name)) return this.masterPages.get(name) ?? null;
    const page = this.readMaster(name);
    this.masterPages.set(name, page);
    return page;
  }
  /** Each master page's own, read once (a file can name the same one over thousands of paragraphs). */
  private masterPages = new Map<string, DocText['page'] | null>();

  private readMaster(name: string): DocText['page'] | null {
    const d = this.stylesDoc;
    if (!d) return null;
    const master = Array.from(d.getElementsByTagNameNS(NS.style, 'master-page')).find((m) => attr(m, 'style', 'name') === name);
    if (!master) return null;
    // (one page of it and then another master page's, as LibreOffice's own First Page is, lays out no section here:
    // style:next-style-name, 19.510; it begins a page of its own, as it did before this was read)
    const next = attr(master, 'style', 'next-style-name');
    if (next && next !== name) return null;
    const page: Partial<DocText['page']> = {};
    if (!this.pageInto(d, master, page)) return null;
    this.pageAreas(d, master, page);
    return roomyPage({ ...this.b.doc.page, ...page });
  }

  /**
   * The page a style's master page begins here (style:master-page-name, ODF 1.3 Part 3, 19.505), where it is another
   * than the text is on and lays out a page of its own: the text from there on is on it, so its columns are the ones
   * counted from then. Null where a page break alone is what it begins.
   */
  private startsMaster(name: string): DocText['page'] | null {
    if (name === this.masterNow) return null;
    const page = this.pageOfMaster(name);
    if (!page) return null;
    this.masterNow = name;
    this.columns = page.cols ?? 1;
    this.column = 0;
    return page;
  }

  private readPage(d: Document, master: Element | null): void {
    this.pageInto(d, master, this.page);
    this.pageAreas(d, master, this.page);
  }

  /**
   * The page a master page lays out (style:master-page, ODF 1.3 Part 3, 16.9), read into `page`: its paper, margins and
   * columns. The room its header and footer take is added to the margins apart (pageAreas), because the margins this
   * leaves are where another master's page starts from.
   */
  private pageInto(d: Document, master: Element | null, page: Partial<DocText['page']>): boolean {
    // (the page layout the text's master page names, style:page-layout-name, ODF 1.3 Part 3, 16.9; the first layout when none is named or found)
    const layoutName = attr(master, 'style', 'page-layout-name');
    const layout = layoutName ? Array.from(d.getElementsByTagNameNS(NS.style, 'page-layout')).find((l) => attr(l, 'style', 'name') === layoutName) : undefined;
    const pl = (layout ? layout.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0] : undefined) ?? d.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0];
    if (!pl) return false;
    const fo = (n: string) => points(attr(pl, 'fo', n));
    const w = fo('page-width'), h = fo('page-height');
    // (a page smaller than the least paper can't be laid out, as docx-read.ts has it; a damaged file can give any size)
    // (nor is its other side taken then: the usual paper as a whole)
    if ((w === null || w >= MIN_PAPER) && (h === null || h >= MIN_PAPER)) {
      if (w !== null) page.w = Math.min(MOST_PAPER, w);
      if (h !== null) page.h = Math.min(MOST_PAPER, h);
    }
    const side = (n: string) => { const v = fo(n); return v === null ? null : Math.max(0, Math.min(MOST_PAPER, v)); };
    const ml = side('margin-left'), mr = side('margin-right'), mt = side('margin-top'), mb = side('margin-bottom');
    if (ml !== null) page.left = ml;
    if (mr !== null) page.right = mr;
    if (mt !== null) page.top = mt;
    if (mb !== null) page.bottom = mb;
    // its columns of text (ODF 1.3 Part 3, 17.12 style:columns): up to the four a page has here, with the space between them, which
    // may be given as each column's own room at its sides instead (17.13 style:column)
    const columns = columnsIn(pl);
    if (columns) {
      if (page === this.page) this.columns = columns.count;
      page.cols = columns.cols;
      page.colGap = columns.colGap;
    }
    return true;
  }

  /**
   * The room a master page's header and footer take, added to the margins of `page` (style:header-style and
   * style:footer-style, ODF 1.3 Part 3, 16.6 and 16.7): here the top margin is where the text starts, and the header's
   * own distance is kept beside it. (Their paragraphs name styles of styles.xml, as masterHf reads them.)
   */
  private pageAreas(d: Document, master: Element | null, page: Partial<DocText['page']>): void {
    const layoutName = attr(master, 'style', 'page-layout-name');
    const layout = layoutName ? Array.from(d.getElementsByTagNameNS(NS.style, 'page-layout')).find((l) => attr(l, 'style', 'name') === layoutName) : undefined;
    const pl = (layout ? layout.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0] : undefined) ?? d.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0];
    if (!pl) return;
    const areas = this.withStylesOf(d, () => (['header', 'footer'] as const).map((kind) => [kind, this.hfArea(master, kid(pl.parentElement, `${kind}-style`), kind)] as const));
    for (const [kind, area] of areas) {
      if (area === null) continue;
      const side = kind === 'header' ? 'top' : 'bottom';
      const margin = page[side] ?? this.b.doc.page[side];
      page[kind] = margin;
      page[side] = Math.round((margin + area) * 100) / 100;
    }
  }

  /**
   * How much of the page a header's or footer's area takes; null when the page has none. It is at least svg:height or
   * fo:min-height tall, which LibreOffice counts with the space between it and the text (fo:margin-bottom, or a footer's
   * fo:margin-top), and at least its own lines and that space.
   */
  private hfArea(master: Element | null, style: Element | null, kind: 'header' | 'footer'): number | null {
    const shown = kids(master).filter((e) => (e.localName === kind || e.localName === `${kind}-left` || e.localName === `${kind}-first`) && attr(e, 'style', 'display') !== 'false');
    if (!shown.length) return null;
    // (a file saved here before this was written: the margin was where the text starts)
    if (!style && this.own) return null;
    const pp = kid(style, 'header-footer-properties');
    const len = (n: string, ns: 'fo' | 'svg' = 'fo') => Math.max(0, points(attr(pp, ns, n)) ?? 0);
    const space = len(kind === 'header' ? 'margin-bottom' : 'margin-top') || len('margin');
    // (a file saved here says how much it takes)
    const lines = this.own ? 0 : maxOf(shown.map((e) => this.linesTall(e)));
    // (no more than half the page: a damaged file can give any)
    return Math.min((this.page.h ?? this.b.doc.page.h) / 2, Math.max(len('min-height'), len('height', 'svg'), lines + space));
  }

  /** How tall the lines under an element are, one for each paragraph, as tall as a picture in it: with those of its lists and sections, and of a table the tallest cell of each row with the room round its text, or the row's own height (a table inside a cell is not opened). */
  private linesTall(e: Element, depth = 0, inCell = false): number {
    // (a header has a few lines: no more are counted, nor any nested deeper than a table in a list in a section)
    if (depth > 8) return 0;
    // (a size in percent, of a default style that gives it so, is of the size the text has here)
    const sizeOf = (t: TextProps) => t.size ?? (t.sizeOf !== undefined ? overText(this.b.styleLook({}), t).size : undefined) ?? 12;
    let tall = 0;
    // (the cells over several rows, by the rows each has left: what it needs more than they have goes to the last)
    let over: { left: number; to: number }[] = [];
    for (const k of kids(e).filter((x) => isPara(x) || x.localName === 'table-row' || (LINES_IN.has(x.localName) && !(inCell && x.localName === 'table'))).slice(0, 100)) {
      if (isPara(k)) {
        // (a picture or text box in the line makes it as tall)
        const inLine = this.inLine(k).map((f) => points(attr(f, 'svg', 'height')) ?? points(attr(kid(f, 'text-box'), 'fo', 'min-height')) ?? 0);
        tall += maxOf([1.15 * sizeOf(this.resolved(attr(k, 'text', 'style-name'), 'paragraph').text), ...inLine]);
      } else if (k.localName === 'table-row') {
        // (what a style gives, or the nearest it inherits from; styles that go round in a circle, in a damaged file, end the search)
        const row = attr(k, 'table', 'style-name');
        let s = row ? this.styles.get(styleKey('table-row', row)) : undefined;
        for (let n = 0; s && s.tall === undefined && n < 20; n++) s = s.parent ? this.styles.get(styleKey('table-row', s.parent)) : undefined;
        // (each cell's column, those covered and repeated counted)
        let col = 0;
        const cells = kids(k).filter((c) => /^(?:covered-)?table-cell$/.test(c.localName)).slice(0, 100).map((c) => {
          const at = col;
          col += Math.max(1, Math.min(1000, Math.floor(Number(attr(c, 'table', 'number-columns-repeated'))) || 1));
          if (c.localName !== 'table-cell') return 0;
          // (a cell with no style of its own has the one its row gives its cells, or its column)
          const mine = attr(c, 'table', 'style-name') ?? attr(k, 'table', 'default-cell-style-name');
          // (one repeated over several columns: the most any of theirs gives)
          const room = maxOf((mine ? [mine] : [...new Set(this.columnStyles(k).slice(at, col)), null]).map((s) => { const pad = this.lookOf('table-cell', s).pad; return (pad?.top ?? 0) + (pad?.bottom ?? 0); }));
          const its = room + this.linesTall(c, depth + 1, true), rows = Number(attr(c, 'table', 'number-rows-spanned')) || 1;
          if (rows <= 1) return its;
          over.push({ left: rows, to: tall + its });
          return 0;
        });
        tall += maxOf([s?.tall ?? 0, ...cells]) * Math.max(1, Math.min(100, Number(attr(k, 'table', 'number-rows-repeated')) || 1));
        for (const o of over) if (--o.left <= 0) tall = Math.max(tall, o.to);
        over = over.filter((o) => o.left > 0);
      }
      else tall += this.linesTall(k, depth + 1, inCell);
    }
    return Math.max(tall, maxOf(over.map((o) => o.to)));
  }

  /** The style each column of a row's table gives its cells (table:default-cell-style-name), the first 1,000 columns. */
  private columnStyles(row: Element): (string | null)[] {
    let t: Element | null = row.parentElement;
    while (t && t.localName !== 'table') t = t.parentElement;
    if (!t) return [];
    let out = this.columnCells.get(t);
    if (!out) {
      this.columnCells.set(t, (out = []));
      const list = out, walk = (e: Element, depth: number): void => {
        for (const c of kids(e)) {
          if (c.localName === 'table-column') for (let n = Math.min(1000, Math.max(1, Math.floor(Number(attr(c, 'table', 'number-columns-repeated'))) || 1)); n > 0 && list.length < 1000; n--) list.push(attr(c, 'table', 'default-cell-style-name'));
          else if (/^table-(?:header-columns|columns|column-group)$/.test(c.localName) && depth < 8) walk(c, depth + 1);
        }
      };
      walk(t, 0);
    }
    return out;
  }
  private readonly columnCells = new WeakMap<Element, (string | null)[]>();

  /** The pictures, text boxes and shapes in the line of a paragraph: not what is inside one of them, nor one that floats. */
  private inLine(p: Element): Element[] {
    const out: Element[] = [];
    let at = p.firstElementChild;
    // (a damaged file can have any number: the first of them say how tall the line is)
    for (let n = 0; at && n < 1000; n++) {
      const shape = at.namespaceURI === NS.draw && at.localName !== 'a';
      if (shape && attr(at, 'text', 'anchor-type') === 'as-char') out.push(at);
      let next: Element | null = shape ? null : at.firstElementChild;
      while (!next && at && at !== p) { next = at.nextElementSibling; if (!next) at = at.parentElement; }
      at = next;
    }
    return out;
  }

  /** A style's look with what it inherits (its parents', nearest last). */
  private resolved(name: string | null | undefined, family: 'paragraph' | 'text' | 'table'): Resolved {
    const key = styleKey(family, name ?? '');
    let got = this.resolvedCache.get(key);
    if (!got) { got = this.resolve(name, family); this.resolvedCache.set(key, got); }
    return got;
  }

  private resolve(name: string | null | undefined, family: 'paragraph' | 'text' | 'table'): Resolved {
    const chain: OdStyle[] = [];
    let cur = name ? this.styles.get(styleKey(family, name)) : undefined;
    // (styles that go round in a circle, in a damaged file, count once each)
    for (let n = 0; cur && n < 20 && !chain.includes(cur); n++) { chain.unshift(cur); cur = cur.parent ? this.styles.get(styleKey(family, cur.parent)) : undefined; }
    // (a paragraph starts from the paragraphs' default style)
    const out: Resolved = { text: {}, own: {}, para: family === 'paragraph' ? { ...this.defaults.para } : {} };
    const fallback = this.defaults.text;
    for (const s of chain) {
      // (a size in percent is of the style's before it; a paragraph's first, of the paragraphs' default)
      const before = out.own.size ?? (family === 'paragraph' && fallback.sizeOf === undefined ? fallback.size ?? 12 : undefined), of = out.own.sizeOf ?? (family === 'paragraph' ? fallback.sizeOf : undefined) ?? 1;
      Object.assign(out.own, s.text);
      if (s.text.size !== undefined) out.own.sizeOf = undefined;
      if (s.text.sizeOf !== undefined) { if (before !== undefined) { out.own.size = shareOf(before, s.text.sizeOf); out.own.sizeOf = undefined; } else out.own.sizeOf = of * s.text.sizeOf; }
      Object.assign(out.para, s.para);
      if (s.master !== undefined) out.master = s.master;
      out.heading = styleIdOf(s.display) ?? styleIdOf(s.name) ?? out.heading;
      if (s.listStyle !== undefined) out.list = s.listStyle;
    }
    out.text = family === 'paragraph' ? { ...this.defaults.text, ...out.own } : out.own;
    return out;
  }

  /** How many levels of blocks are being read inside one another (MAX_DEPTH). */
  private depth = 0;
  /** How many levels of spans and links are being read inside one another in the paragraph being read (MAX_DEPTH): a paragraph starts at none, whatever level of blocks it is at. */
  private inlineDepth = 0;

  private blocks(els: Element[], ctx: { list: ListCtx | null }, into?: Into): void {
    if (this.depth >= MAX_DEPTH) { this.flat(els, ctx, into); return; }
    this.depth++;
    try { this.blocksIn(els, ctx, into); } finally { this.depth--; }
  }

  /** How many times blocks past MAX_DEPTH are being read flat inside one another (a table in flat text holds more of it): MAX_FLAT. */
  private flatLevel = 0;

  /**
   * Blocks nested past MAX_DEPTH, read as paragraphs of the level they are at: the text of every paragraph
   * in them, in order (a table in them is read as a table, a frame as a frame; not what a note, annotation or
   * tracked deletion inside one holds). Found without going down level by level, which is what overflows
   * the stack. Each paragraph is read from the middle of the depth count, not the end of it, so its own links,
   * line breaks, tabs and spans are read (the count still ends the reading of what nests deeper, and `flatLevel` ends this).
   */
  private flat(els: Element[], ctx: { list: ListCtx | null }, into?: Into): void {
    this.warnings.add(NESTED_LIST);
    const room = this.flatLevel < MAX_FLAT;
    const was = this.depth;
    if (room) { this.flatLevel++; this.depth = MAX_DEPTH / 2; }
    try {
      // (found by walking down with a list of what is left, not by calling itself: preorder, so in the order of the text)
      const todo: Element[] = [...els].reverse();
      for (let el = todo.pop(); el; el = todo.pop()) {
        const name = el.localName;
        // (a drawing's shapes, as at shallow depth: what they hold is not the body's text)
        if (el.namespaceURI === NS.draw) { this.pageShape(el, into); continue; }
        if (name === 'p' || name === 'h') { this.paragraph(el, ctx, into); continue; }
        // (what holds text of its own that is not the body's: left to the paragraph it is in, or tracked as a deletion)
        if (name === 'note' || name === 'annotation' || name === 'deletion' || name === 'tracked-changes') continue;
        if (name === 'table' && room && !(into && into.holder !== 'hf')) { this.table(el, undefined, undefined, into); continue; }
        // (elements of other namespaces that wrap paragraphs are followed)
        for (let c = el.lastElementChild; c; c = c.previousElementSibling) todo.push(c);
      }
    } finally {
      this.depth = was;
      if (room) this.flatLevel--;
    }
  }

  private blocksIn(els: Element[], ctx: { list: ListCtx | null }, into?: Into): void {
    // a table's title, read ahead of the table it is above (and where such paragraphs, not above a table, end: not looked at again)
    let title: TextRun[] | undefined;
    let titleBreak = false;
    let titlePage: ParaProps | null = null;
    let plainTo = 0;
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (el.namespaceURI === NS.draw) { this.pageShape(el, into); continue; }
      switch (el.localName) {
        case 'p': case 'h': {
          // paragraphs in this program's table title style just above a table are that table's title
          if (!into && i >= plainTo && this.inStyle(el, TITLE_STYLE)) {
            const got = this.captionParas(els, i, TITLE_STYLE);
            if (els[got.next]?.localName === 'table') {
              const first = this.resolved(attr(got.paras[0], 'text', 'style-name'), 'paragraph');
              titleBreak = !!first.para.pageBreak || (!!first.master && (!!this.b.paraCount || this.b.hasText));
              titlePage = first.para;
              title = this.captionRuns(got.paras);
              // (the pages that end among its lines, or between it and the table)
              if (got.breaks + got.before) this.newPage(got.breaks + got.before);
              i = got.next - 1;
              break;
            }
            plainTo = got.next;
          }
          this.paragraph(el, !into?.holder && !ctx.list && el.localName === 'h' ? { list: this.outlineOf(el) } : ctx, into);
          break;
        }
        case 'list': {
          const style = attr(el, 'text', 'style-name');
          // (a list with no list style of its own takes its surrounding list's, else the one its
          // paragraphs' style names, style:list-style-name: ODF 1.3 Part 3 §19.880 text:style-name, §19.509)
          const named = style ?? ctx.list?.style ?? this.paraListStyle(el);
          const level = ctx.list ? ctx.list.level + 1 : 0;
          // (numbered or bulleted as the list style's own level says: a list style's levels can differ)
          const kind: 'bullet' | 'number' = (named ? this.kindAt(named, level) : undefined) ?? ctx.list?.kind ?? 'bullet';
          const run = this.listRun(el, ctx.list, level, named, into ? (into.last ??= new Map()) : this.lastList);
          const first = this.listStarts.get(named ?? '')?.get(level + 1) ?? 1;
          const none = kind === 'number' && !!this.levels.get(named ?? '')?.get(level + 1)?.none;
          for (const item of kids(el)) {
            if (item.localName !== 'list-item' && item.localName !== 'list-header') continue;
            // (the number the item shows: text:start-value on it, else one more than the item before it
            // at this level, else where the level starts; a header has none: ODF 1.3 Part 3, 5.3.3)
            // (an item that holds only a list of the next level, which a level skipped or a list starting deeper is written
            // with, has no paragraph to number: it is not counted, nor is a header, whose paragraphs have no number)
            const header = item.localName === 'list-header';
            let want: number | undefined;
            if (kind === 'number' && !none && !header && isPara(kids(item).find((k) => ITEM_TEXT.has(k.localName)) ?? el)) {
              const given = attr(item, 'text', 'start-value'), sv = Math.round(Number(given));
              want = given !== null && Number.isFinite(sv) && sv >= 0 ? Math.min(MAX_START, sv) : run.n[level] === undefined ? first : run.n[level]! + 1;
              run.n[level] = want;
            }
            // (a paragraph after the item's first goes on in the item: no number or bullet of its own, OpenDocument 1.3 part 3, 5.3.3)
            let cont = false;
            const ks = kids(item);
            // (where title paragraphs that no table follows end: not looked at again, as outside a list)
            let plainTo = 0;
            for (let j = 0; j < ks.length; j++) {
              // (a table in the item is read with its title just above it and its notes just below, as one
              // outside a list is: they are its title and notes, not paragraphs of the item)
              let to = j + 1;
              if (!into && j >= plainTo && isPara(ks[j]) && this.inStyle(ks[j], TITLE_STYLE)) {
                const got = this.captionParas(ks, j, TITLE_STYLE);
                if (ks[got.next]?.localName === 'table') to = got.next + 1;
                else plainTo = got.next;
              }
              if (ks[to - 1].localName === 'table') to = this.captionParas(ks, to, NOTES_STYLE).to;
              const k = ks[j];
              this.blocks(ks.slice(j, to), { list: header ? null : { kind, level, run, ...(none ? { none } : {}), ...(named ? { style: named } : {}), ...(want !== undefined ? { want } : {}), ...(cont ? { cont: true } : {}) } }, into);
              if (to === j + 1 && (k.localName === 'p' || k.localName === 'h')) cont = true;
              j = to - 1;
            }
          }
          break;
        }
        case 'numbered-paragraph': this.numberedParagraph(el, ctx, into); break;
        case 'table': {
          // (a header's or footer's table is one of its paragraphs)
          if (into && into.holder !== 'hf') { this.warnings.add(into.holder === 'box' ? 'Tables inside text boxes were left out.' : into.holder === 'note' ? 'Tables inside notes were left out.' : 'Tables inside table cells were left out.'); break; }
          // (the paragraphs in the notes style just below it are its notes)
          const got = this.captionParas(els, i + 1, NOTES_STYLE);
          const notes = got.paras.length ? this.captionRuns(got.paras) : undefined;
          // (a page break before the table is on its title, where it has one)
          if (!into) {
            const t = this.resolved(attr(el, 'table', 'style-name'), 'table');
            // (one whose page numbers start again begins its page by that: table)
            if ((titlePage?.restart ?? t.para.restart) === undefined && (titleBreak || t.para.pageBreak || (t.master && (this.b.paraCount || this.b.hasText)))) this.b.pendingBreak = true;
            const soft = el.getElementsByTagNameNS(NS.text, 'soft-page-break').length;
            let ps = this.tableBegins(el, titlePage);
            // (a table whose style names another master page is on that page, as a paragraph whose style does is)
            const onMaster = t.master && (this.b.paraCount || this.b.hasText) ? this.startsMaster(t.master) : null;
            if (onMaster) ps = { ...ps, section: { kind: 'nextPage', ...ps.section, page: onMaster } };
            const more = this.goOn(el, ps, soft);
            // (a figure of the page it begins, where the text after it is on another: in a line of its own before it, 1 point high as split-tables.ts makes one)
            if (more || t.para.breakAfter || this.startsPage(els, got.to)) ps = this.shapesBefore(ps);
            if (more) this.newPage(more);
            titleBreak = false;
            this.table(el, title, notes, into, ps);
            if (t.para.breakAfter) this.b.pendingBreak = true;
            if (t.para.columnAfter) this.b.pendingColumn = true;
            if (got.breaks) this.newPage(got.breaks);
          } else this.table(el, title, notes, into);
          titlePage = null;
          title = undefined;
          i = got.to - 1;
          break;
        }
        // a table of contents of the headings: live again, worked out here (its title is kept, its lines are not, where all of them are headings here: contentsKept)
        case 'table-of-content': {
          const at = this.contentsMet++;
          const src = kid(el, 'table-of-content-source'), depth = Number(attr(src, 'text', 'outline-level') ?? '10');
          if (!into && !this.asLines.has(at) && src && depth >= 1 && attr(src, 'text', 'use-outline-level') !== 'false' && attr(src, 'text', 'use-index-source-styles') !== 'true' && !partOrMore(el, src)) {
            const inside = kid(el, 'index-body'), heading = kid(inside, 'index-title');
            this.contents.push({ at, levels: Math.min(3, Math.floor(depth)), lines: kids(inside).filter((k) => k !== heading).flatMap((k) => (isPara(k) ? [k] : Array.from(k.getElementsByTagNameNS(NS.text, 'p')))).map((k) => bodyText(k).map(([t]) => t).join('')) });
            if (heading) this.blocks(kids(heading), ctx);
            this.counter.step({});
            // (the pages its lines go on to; those of its heading are counted with that)
            const line = kid(inside, 'p'), soft = Array.from(inside?.getElementsByTagNameNS(NS.text, 'soft-page-break') ?? []).filter((x) => !heading?.contains(x)).length;
            let ps = this.contentsPara(line);
            const more = this.goOn(line ?? el, ps, soft);
            // (a figure of the page it is alone on, as for a table)
            if (more || this.startsPage(els, i + 1)) { const { marks, xe, ...begins } = ps; ps = { ...(marks ? { marks } : {}), ...(xe ? { xe } : {}), ...this.shapesBefore(begins) }; }
            this.b.object({ kind: 'toc', levels: Math.min(3, Math.floor(depth)), ...(src.getElementsByTagNameNS(NS.text, 'index-entry-link-start').length ? {} : { noLinks: true }) }, this.b.styleLook({}));
            this.b.endPara(ps);
            if (more) this.newPage(more);
            break;
          }
          if (src) this.warnings.add(ODT_CONTENTS_NOTE);
          this.blocks(kids(el).filter((k) => k.localName !== 'index-title-template' && !/-source$/.test(k.localName)), ctx, into);
          break;
        }
        case 'section': this.section(el, ctx, into); break;
        case 'index-body': case 'alphabetical-index': case 'illustration-index': case 'table-index': case 'object-index': case 'user-index': case 'bibliography': this.blocks(kids(el).filter((k) => k.localName !== 'index-title-template' && !/-source$/.test(k.localName)), ctx, into); break;
        case 'index-title': this.blocks(kids(el), ctx, into); break;
        // (tracked changes, ODF 1.3 Part 3, 5.5: the text reads as if they were accepted; deleted text, kept only in
        // text:deletion here, is left out, and said so, as .doc files' are)
        case 'tracked-changes': if (el.getElementsByTagNameNS(NS.text, 'deletion').length) this.warnings.add(TRACKED_DELETIONS_NOTE); break;
        case 'soft-page-break': if (!into) { this.newPage(); this.softBefore = true; } break;
        case 'sequence-decls': case 'variable-decls': case 'user-field-decls': case 'forms': break;
        default: break;
      }
    }
  }

  /** Whether a list style's level (0 the first) is numbered or bulleted: its own level's style, else its first level's. */
  private kindAt(style: string, level: number): 'bullet' | 'number' | undefined {
    return this.levelKinds.get(style)?.get(level + 1) ?? this.listKinds.get(style);
  }

  /**
   * A numbered paragraph (text:numbered-paragraph, ODF 1.3 Part 3, 5.3.6): a list item of its own, at
   * its text:level (from 1), in its list style (text:style-name, else its paragraph's style's), numbered
   * on from the numbered paragraphs with the same text:list-id, unless it has its own text:start-value.
   * It is read as a list paragraph. Its text:number is the number it showed, which is worked out here again.
   */
  private numberedParagraph(el: Element, ctx: { list: ListCtx | null }, into?: Into): void {
    const p = kids(el).find(isPara);
    if (!p) return;
    const level = Math.max(0, Math.min(9, Math.round(Number(attr(el, 'text', 'level') ?? '1')) - 1 || 0));
    const own = attr(el, 'text', 'style-name');
    const fromPara = this.resolved(attr(p, 'text', 'style-name'), 'paragraph').list;
    const named = own ?? (fromPara && this.listKinds.has(fromPara) ? fromPara : undefined) ?? ctx.list?.style;
    // (numbered, as its name says, unless its list style says it is bulleted)
    const kind = (named ? this.kindAt(named, level) : undefined) ?? 'number';
    // the numbered paragraphs of one list (text:list-id) count together; one without an id counts on its own
    const id = attr(el, 'text', 'list-id');
    const runs = into ? (into.numbered ??= new Map()) : this.numbered;
    let run = id ? runs.get(id) : undefined;
    if (!run) { run = { n: [] }; if (id) runs.set(id, run); }
    run.n.length = Math.min(run.n.length, level + 1);
    let want: number | undefined;
    if (kind === 'number') {
      const given = attr(el, 'text', 'start-value'), sv = Math.round(Number(given));
      const first = this.listStarts.get(named ?? '')?.get(level + 1) ?? 1;
      want = given !== null && Number.isFinite(sv) && sv >= 0 ? Math.min(MAX_START, sv) : run.n[level] === undefined ? first : run.n[level]! + 1;
      run.n[level] = want;
    }
    const none = kind === 'number' && !!this.levels.get(named ?? '')?.get(level + 1)?.none;
    this.blocks([p], { list: { kind, level, run, ...(none ? { none } : {}), ...(named ? { style: named } : {}), ...(want !== undefined ? { want } : {}) } }, into);
  }
  /** The numbering of a heading outside lists by the headings' own numbering (text:outline-style): null where its level has none, or it is not numbered (text:is-list-header, 19.832). */
  private outlineOf(el: Element): ListCtx | null {
    const level = Math.round(Number(attr(el, 'text', 'outline-level') ?? '1')) - 1;
    if (!(level >= 0 && level <= 8) || attr(el, 'text', 'is-list-header') === 'true') return null;
    // (nor where its style takes it out of every list, style:list-style-name="", 19.509)
    const named = this.resolved(attr(el, 'text', 'style-name'), 'paragraph').list;
    if (named === '') return null;
    // (nor where its style names a list style of its own: the headings' numbering is for a heading whose style names
    // none, 16.34, and LibreOffice shows such a heading without a number and without counting it)
    if (named !== undefined && named !== OUTLINE && (this.levelKinds.has(named) || this.listKinds.has(named))) return null;
    const { n } = this.outline;
    // (one with no number still starts the levels below it again)
    if (!this.levels.get(OUTLINE)?.get(level + 1)?.number) { n.length = Math.min(n.length, level); return null; }
    const given = attr(el, 'text', 'start-value'), sv = Math.round(Number(given)), first = this.listStarts.get(OUTLINE)?.get(level + 1) ?? 1;
    n.length = Math.min(n.length, level + 1);
    const want = attr(el, 'text', 'restart-numbering') === 'true' ? (given !== null && Number.isFinite(sv) && sv >= 0 ? Math.min(MAX_START, sv) : first) : n[level] === undefined ? first : n[level]! + 1;
    n[level] = want;
    return { kind: 'number', level, run: this.outline, style: OUTLINE, want };
  }
  /** The headings' count (outlineOf). */
  private outline: ListRun = { n: [] };
  /** Numbered paragraphs' lists in the body, by text:list-id. */
  private numbered = new Map<string, ListRun>();

  /**
   * The count a list numbers in. A list inside another goes on counting in it (its level starts
   * again, unless it says it goes on: text:continue-numbering); a list on its own starts again,
   * unless it goes on from the last list of its style (text:continue-numbering) or from the list it
   * names (text:continue-list, an xml:id): ODF 1.3 Part 3, 5.3.1 text:list.
   */
  private listRun(el: Element, outer: ListCtx | null, level: number, style: string | undefined, last: Map<string, ListRun>): ListRun {
    const goes = attr(el, 'text', 'continue-numbering') === 'true';
    const from = attr(el, 'text', 'continue-list');
    let run: ListRun;
    if (outer) {
      run = outer.run;
      if (!goes) run.n.length = Math.min(run.n.length, level);
    } else {
      run = (from ? this.listsById.get(from) : undefined) ?? (goes ? last.get(style ?? '') : undefined) ?? { n: [] };
      last.set(style ?? '', run);
    }
    const id = el.getAttributeNS(NS.xml, 'id');
    if (id) this.listsById.set(id, run);
    return run;
  }

  /** Is this paragraph in the paragraph style, or one based on it? */
  private inStyle(el: Element, name: string): boolean {
    let cur = attr(el, 'text', 'style-name') ?? undefined;
    for (let n = 0; cur && n < 20; n++) {
      if (cur === name) return true;
      cur = this.styles.get(styleKey('paragraph', cur))?.parent;
    }
    return false;
  }

  /**
   * The paragraphs in a style from `from` on, and where they end: a page break LibreOffice marks
   * between them (text:soft-page-break) is passed over. Scanning goes forward only once over each paragraph.
   */
  private captionParas(els: Element[], from: number, style: string): { to: number; next: number; paras: Element[]; breaks: number; before: number } {
    const paras: Element[] = [];
    let j = from, to = from, breaks = 0, before = 0;
    for (; j < els.length; j++) {
      if (els[j].localName === 'soft-page-break') { before++; continue; }
      if (!isPara(els[j]) || !this.inStyle(els[j], style)) break;
      paras.push(els[j]);
      breaks += before;
      before = 0;
      to = j + 1;
    }
    return { to, next: j, paras, breaks, before };
  }

  /**
   * The runs of a table's title or notes: the text of these paragraphs, one paragraph to a line. A page
   * number or page count shows the text it had; a picture, note or other object is left out, and said so.
   */
  private captionRuns(els: Element[]): TextRun[] {
    const inner: Into = { runs: [], paras: [], bare: true };
    this.inCaption = true;
    try { this.blocks(els, { list: null }, inner); } finally { this.inCaption = false; }
    if (inner.runs.some((r) => r.obj !== undefined)) this.warnings.add(ODT_CAPTION_NOTE);
    return rt.normalizeRuns(inner.runs.filter((r) => r.obj === undefined));
  }
  /** Reading a table's title or notes: fields show their text. */
  private inCaption = false;

  /** The list style named by the style of a list's first item paragraph that has one (style:list-style-name), if any. */
  private paraListStyle(list: Element): string | undefined {
    for (const item of kids(list)) {
      if (item.localName !== 'list-item' && item.localName !== 'list-header') continue;
      const p = kids(item).find((k) => k.localName === 'p' || k.localName === 'h');
      const named = p ? this.resolved(attr(p, 'text', 'style-name'), 'paragraph').list : undefined;
      if (named && this.listKinds.get(named)) return named;
    }
    return undefined;
  }

  /** What a live contents' paragraph has from its first line: the page or section begun there, and the bookmarks and index entries before its text. */
  private contentsPara(first: Element | null | undefined): ParaStyle {
    if (!first) return {};
    const p = this.resolved(attr(first, 'text', 'style-name'), 'paragraph').para, marks: string[] = [], outer = this.entries, xe: NonNullable<ParaStyle['xe']> = this.entries = [];
    for (const n of Array.from(first.childNodes)) {
      if ((n as Element).localName === 'alphabetical-index-mark') { this.indexEntry(n as Element, attr(n as Element, 'text', 'string-value') ?? ''); continue; }
      if ((n as Element).localName !== 'bookmark') break;
      // (one with no name, in a damaged file, is no bookmark)
      const name = attr(n as Element, 'text', 'name');
      if (name) marks.push(name);
    }
    this.entries = outer;
    return { ...(marks.length ? { marks } : {}), ...(xe.length ? { xe } : {}), ...this.pageBegun(p) };
  }

  /** The page a paragraph begins: where its page numbers start again, those of the document's start are its first page's, and further on a section's on a new page. */
  private pageBegun(p: ParaProps): Pick<ParaStyle, 'pageBreak' | 'colBreak' | 'section'> {
    if (p.restart === undefined) return p.pageBreak ? { pageBreak: true } : p.colBreak ? { colBreak: true } : {};
    if (this.b.paraCount) return { section: { kind: 'nextPage', restart: p.restart } };
    this.firstPage = p.restart;
    return p.pageBreak ? { pageBreak: true } : {};
  }

  /** An index entry of the paragraph being read: its text, under its keys (a second key's joined to the text with a comma, as Word's third level is: parseXe). */
  /** The index entries round some text that end somewhere in the file: the rest are not looked for. */
  private endedMarks = new Set<string | null>();
  private indexEntry(mark: Element, text: string): void {
    const term = text.replace(/\s+/g, ' ').trim();
    if (!term) return;
    const levels = [attr(mark, 'text', 'key1')?.trim(), attr(mark, 'text', 'key2')?.trim(), term].filter((x): x is string => !!x);
    const entry = { main: levels[0], ...(levels.length > 1 ? { sub: levels.slice(1).join(', ') } : {}) };
    this.entries.push(entry);
    this.lineOf.set(entry, this.line);
  }

  private paragraph(el: Element, ctx: { list: ListCtx | null }, into?: Into): void {
    const look = this.resolved(attr(el, 'text', 'style-name'), 'paragraph');
    const level = el.localName === 'h' ? Number(attr(el, 'text', 'outline-level') ?? '1') : 0;
    const style = level ? headingId(level) : look.heading;
    const p = look.para;
    const written = this.levels.get(ctx.list?.style ?? '')?.get((ctx.list?.level ?? 0) + 1);
    // (a level with no number at all: its paragraphs are plain ones, indented as the level is)
    // (nine levels here, as in Word, of ODF's ten and any list deeper in others: those are at the last, with their own numbers)
    const list = ctx.list?.none ? null : ctx.list && ctx.list.level > LAST_LEVEL ? { ...ctx.list, level: LAST_LEVEL } : ctx.list;
    const scheme = list?.kind === 'number' ? this.schemes.get(list.style ?? '') : undefined;
    const bullet = list?.kind === 'bullet' && written?.bullet && written.bullet !== defaultBullet(list.level) ? written.bullet : undefined;
    // (the border's room is inside the margins in ODF, and outside the indents here)
    const beside = (b: BorderLine | null | undefined, pad: number | undefined) => (b ? (pad ?? 0) + (b.style === 'double' ? 3 : 1) * b.w : 0);
    const indent = ctx.list?.none ? p.indent || written?.left : p.indent;
    // (a hair's difference is only the rounding of the file's own units)
    const whole = (v: number) => (Math.abs(v) < 0.05 ? 0 : r2(v));
    // (fo:margin-left is a right-to-left paragraph's start, at the right, as LibreOffice reads and writes it, and an indent is here; a border is on its own side of the page)
    const [bStart, bEnd] = p.rtl ? [beside(p.bRight, p.padRight), beside(p.bLeft, p.padLeft)] : [beside(p.bLeft, p.padLeft), beside(p.bRight, p.padRight)];
    const left = whole((indent ?? 0) + bStart), right = whole((p.indentRight ?? 0) + bEnd);
    // (a list's paragraph has its tab stops from the list level's margin, unless it has one of its own)
    const from = this.tabsFromIndent ? (list ? p.indent || (written?.left ?? 0) : left) : 0;
    // (its paragraph's own margin takes the place of its level's: how much further in it is, is its own indent)
    const further = list && written?.left !== undefined && p.indent ? whole(p.indent - written.left) : 0;
    // (left and right are the start and end of a right-to-left paragraph here: left there is its end; LibreOffice, as it reads and writes
    // them, has start and end the left and right of such a paragraph too)
    const align = p.rtl && (p.align === 'left' || p.align === 'right') && (!p.byEnd || this.libre) ? (p.align === 'left' ? 'right' : 'left') : p.align;
    const ps: ParaStyle = {
      ...(style ? { style } : {}), align: align === 'left' ? undefined : align, spaceBefore: p.spaceBefore, spaceAfter: p.spaceAfter, indent: left || undefined, firstLine: (!ctx.list?.none && p.firstLine) || undefined,
      indentRight: right || undefined, line: p.line, linePt: p.linePt, lineRule: p.lineRule, pageBreak: p.pageBreak, colBreak: p.colBreak || undefined, keepNext: p.keepNext, keepLines: p.keepLines || undefined, rtl: p.rtl || undefined,
      ...(p.tabs?.length ? { tabs: p.tabs.map((t) => ({ ...t, pos: r2(t.pos + from) })).sort((a, b) => a.pos - b.pos) } : {}), ...(p.shade ? { shade: p.shade } : {}), ...bordersOf(p),
      ...(list ? { list: list.kind, ...(list.level ? { level: list.level } : {}), ...(list.cont ? { cont: true } : {}), ...(scheme ? { scheme } : {}), ...(bullet ? { bullet } : {}), indent: further > 0 ? further : undefined, firstLine: undefined } : {}),
    };
    // a style that names a master page starts a new page of it (style:master-page-name, ODF 1.3 Part 3, 19.505), but where the text starts
    const master = !into && look.master && (this.b.paraCount || this.b.hasText) ? this.startsMaster(look.master) : null;
    if (!into && look.master && (this.b.paraCount || this.b.hasText)) {
      // (and where it is another master page, that page's paper, margins and columns are the new section's)
      if (master) ps.section = { kind: 'nextPage', page: master };
      else ps.pageBreak = true;
    }
    if (!into && p.restart !== undefined) {
      delete ps.pageBreak;
      Object.assign(ps, this.pageBegun(p));
      // (a style that names a master page and starts the page numbers again does both)
      if (master && ps.section) ps.section = { ...ps.section, page: master };
    }
    // a numbered item the standard numbers otherwise than counting here would (a list that starts again
    // or goes on from another, an item with its own start value): its number is its start (Restart Numbering)
    const counter = into ? (into.counter ??= new ListCounter()) : this.counter;
    if (list?.kind === 'number' && !list.cont && list.want !== undefined) {
      const { want, level, run } = list;
      const number = (): void => {
        if (counter.clone().step(ps).n === want) return;
        ps.startAt = want;
        // (the same start as the item before has does not count it again: checked, and restart set where it still isn't the number)
        if (counter.clone().step(ps).n !== want) ps.restart = true;
      };
      number();
      // (counting here starts again after a paragraph outside the list or a table, and the numbers of the levels above would show as 1:
      // where they are others, as the 2 of a heading 2.1 under some text, they are kept as words of the label)
      // budget: 8 at most (LAST_LEVEL, above)
      const { levels } = schemeOf(ps.scheme), above = [...Array.from({ length: level }, (_, i) => run.n[i] ?? 1), want];
      if (counter.clone().step(ps).marker !== schemeLabel(schemeOf(ps.scheme), level, above)) {
        const text = levels[level].text.replace(/%(\d)/g, (m, d: string) => (Number(d) === level + 1 ? m : schemeLabel({ id: '', name: '', levels: levels.map((l, i) => (i === level ? { ...l, text: m } : l)) }, level, above)));
        const kept = ownSchemeId(levels.map((l, i) => (i === level ? { ...l, text } : l)));
        if (kept) { ps.scheme = kept; delete ps.startAt; delete ps.restart; number(); }
      }
    }
    counter.step(ps);
    const base = overText(into?.bare ? {} : this.b.styleLook(ps), into?.bare ? look.own : look.text);
    const runs: TextRun[] = [];
    if (!into) {
      const more = this.goOn(el, ps, el.getElementsByTagNameNS(NS.text, 'soft-page-break').length);
      for (const f of this.shapesHere()) this.drawShapes(f, base, runs, undefined, false, true);
      if (more) this.newPage(more);
    }
    // (a note or text box in it has paragraphs with bookmarks of their own)
    const outerMarks = this.marks, outerSet = this.markSet, outerEntries = this.entries, outerLine = this.line, outerLineOf = this.lineOf;
    this.line = 0;
    this.lineOf = new Map();
    this.marks = [];
    this.entries = [];
    this.markSet = new Set();
    const outerInline = this.inlineDepth;
    this.inlineDepth = 0;
    try { this.inline(el, base, runs, undefined, !!into); } finally { this.inlineDepth = outerInline; }
    const breaks = runs.filter((r) => r.text === '\n' && r.obj === undefined).length;
    // (each with the line of the paragraph it is in)
    const { marks, entries } = this, lineAt = (x: string | object) => Math.min(breaks, this.lineOf.get(x) ?? 0);
    // (sorted by line in one pass: a small file can have very many of each)
    const byLine = <T extends string | object>(l: T[]): Map<number, T[]> => { const at = new Map<number, T[]>(); for (const x of l) { const k = lineAt(x), own = at.get(k); if (own) own.push(x); else at.set(k, [x]); } return at; };
    const marksOn = byLine(marks), entriesOn = byLine(entries);
    const onLine = (k: number, p: ParaStyle): ParaStyle => {
      const m = marksOn.get(k) ?? [], e = entriesOn.get(k) ?? [];
      if (!m.length && !e.length) return p;
      return { ...p, ...(m.length ? { marks: m } : {}), ...(e.length ? { xe: e } : {}) };
    };
    this.line = outerLine;
    this.lineOf = outerLineOf;
    this.marks = outerMarks;
    this.markSet = outerSet;
    this.entries = outerEntries;
    // a line break (text:line-break) starts the paragraph's next line: a soft paragraph of its own
    const { pageBreak: _pb, colBreak: _cb, startAt: _sa, restart: _rs, marks: _mk, xe: _xe, section: _se, ...rest } = ps;
    // (in a list, the next line is in the same item: no number or bullet of its own)
    const softPs: ParaStyle = { ...rest, soft: true, ...(ps.list ? { cont: true } : {}) };
    if (into) {
      // (a paragraph after the first is after a line break, even when the first was empty)
      if (into.paras.length) into.runs.push({ ...base, text: '\n' });
      pushAll(into.runs, runs);
      const { style: _s, ...cellPs } = ps;
      const { style: _t, ...cellSoft } = softPs;
      pushAll(into.paras, [onLine(0, cellPs), ...Array.from({ length: breaks }, (_, k) => onLine(k + 1, { ...cellSoft }))]);
      return;
    }
    let cur = onLine(0, ps), line = 0;
    for (const r of runs) {
      if (r.obj !== undefined) this.b.object(this.pending.get(r.obj)!, rt.styleOf(r));
      else if (r.text === '\n') { this.b.endPara(cur); cur = onLine(++line, softPs); }
      else this.b.text(r.text, rt.styleOf(r));
    }
    this.pending.clear();
    this.b.endPara(cur);
    if (p.breakAfter) this.b.pendingBreak = true;
    if (p.columnAfter) this.b.pendingColumn = true;
  }

  /** The references to caption numbers (text:sequence-ref) and the numbers they name. */
  private captions = new CaptionRefs();

  /** The bookmarks met in the paragraph being read. */
  private marks: string[] = [];
  /** The lines of the paragraph before the one being read (a line break ends each), and the line each bookmark and index entry met is in. */
  private line = 0;
  private lineOf = new Map<string | object, number>();
  /** The same names, to tell a name met before in the paragraph without walking the list (a paragraph can hold very many). */
  private markSet = new Set<string>();

  /** Frames, shape groups and other shapes anchored to the page met outside a paragraph, waiting for the next one. */
  private pageShapes = new Map<number, { el: Element; n: number }[]>();
  /** How many have been met, and the last page whose shapes were taken: each page is looked at once. */
  private shapesMet = 0;
  private shapesTo = 0;

  /**
   * A drawing's shape beside the paragraphs: one anchored to the page, which LibreOffice writes outside any paragraph
   * (ODF 1.3 Part 3, 10.4.2, and 19.874 text:anchor-type). It is put in the next paragraph, which is on its page, or in
   * one of its own at the end, and read there as one in a paragraph's text is (drawShapes): the pictures and text boxes
   * of a group too, and any other shape said to be left out.
   */
  private pageShape(el: Element, into?: Into): void {
    if (!into) this.holdShape(el);
    else {
      // (a group can hold frames and drawn shapes: each kind left out is said)
      const todo = [el];
      for (let c = todo.pop(); c; c = todo.pop()) {
        if (c.namespaceURI !== NS.draw) continue;
        if (c.localName === 'g' || c.localName === 'a') pushAll(todo, kids(c));
        else if (c.localName === 'frame') this.warnings.add('Pictures and text boxes anchored to the page inside a table cell, a note or a text box were left out.');
        else if (!DRAW_PARTS.has(c.localName)) this.warnings.add(ODT_SHAPES_NOTE);
      }
    }
  }

  /** The page the text read so far is on, as its page breaks and the places LibreOffice says its pages end (text:soft-page-break) tell it. */
  private pageAt = 1;
  /** The column of that page it is in (0 the first), as far as its column breaks tell; whether the file said just before that a page ends there; and how many sections of the text are being read (text:section, which can have columns of its own). */
  private column = 0;
  private softBefore = false;
  private sections = 0;
  /** The columns of each section style that has more than one (style:section-properties, ODF 1.3 Part 3, 17.11). */
  private sectionColumns = new Map<string, { cols: number; colGap: number }>();
  /** The paragraphs of the text in a section with columns of its own, on a page of one: from `at` up to `to`. */
  private inColumns: { at: number; to: number; cols: number; colGap: number }[] = [];
  private withinColumns = false;
  /** A section of the text (text:section): one with columns is a section on the same page here, and what comes after it another (columnSections). */
  private section(el: Element, ctx: { list: ListCtx | null }, into?: Into): void {
    // (in a page's own columns, a section's divide one of those, which no document here can; so do those of a section in one)
    const own = !into && this.columns < 2 && !this.withinColumns ? this.sectionColumns.get(attr(el, 'text', 'style-name') ?? '') : undefined, at = this.b.paraCount;
    this.sections++;
    if (own) this.withinColumns = true;
    try { this.blocks(kids(el), ctx, into); } finally {
      this.sections--;
      if (own) { this.withinColumns = false; if (this.b.paraCount > at) this.inColumns.push({ at, to: this.b.paraCount, cols: own.cols, colGap: own.colGap }); }
    }
  }
  /** The document with its sections that have columns: the first of them, where the text starts with it, by the document's own page. */
  private columnSections(doc: DocText): DocText {
    if (!this.inColumns.length) return doc;
    const paras = doc.paras.slice(), one = doc.page;
    let page = one;
    // (its page numbers are written as the document's, and its first page is none of its own)
    const own = { ...(doc.numFormat && doc.numFormat !== 'decimal' ? { format: doc.numFormat } : {}), ...(hasTitlePg(doc.hf) ? { titlePg: false } : {}) };
    const start = (p: number, its: DocText['page']) => {
      if (p === 0) page = its;
      else if (p < paras.length) {
        // (one whose first paragraph starts a page is a section on a new page)
        const { pageBreak, ...ps } = paras[p];
        paras[p] = { ...ps, section: { kind: pageBreak ? 'nextPage' : 'continuous', ...own, ...ps.section, page: its } };
      }
    };
    // (the page the text is on there, which a style's master page may have changed)
    const pageAt = (p: number): DocText['page'] => { for (let i = Math.min(p, doc.paras.length - 1); i >= 0; i--) { const its = doc.paras[i]?.section?.page; if (its) return its; } return one; };
    for (const { at, to, cols, colGap } of this.inColumns) { const its = pageAt(at); start(at, { ...its, cols, colGap }); start(to, pageAt(to)); }
    return { ...doc, page, paras };
  }
  private newPage(n = 1): void { this.pageAt += n; this.column = 0; }
  /**
   * What starts here with this formatting (`el`) goes on to a new page or column first, and to the page that a soft break at its very start
   * says (the same page, where it starts one itself). A column break in the last of a page's columns starts a page, and one on a page of
   * one column does nothing, as in LibreOffice, whose pages these figures are on; it writes no soft break for either. How many more pages its text goes on to.
   */
  private goOn(el: Element, ps: ParaStyle, soft: number): number {
    const said = this.softBefore, first = soft > 0 && startsSoft(el), cols = this.columns;
    this.softBefore = false;
    const own = (!!this.b.paraCount || this.b.hasText) && (ps.pageBreak || ps.section || this.b.pendingBreak || ((ps.colBreak || this.b.pendingColumn) && cols > 1 && !this.sections && ++this.column >= cols));
    if (first || (own && !said)) this.newPage();
    return soft - (first ? 1 : 0);
  }
  /** Whether the block at `i` starts a page, by its style, that of the first paragraph or table in it, or a soft break at its start. */
  private startsPage(els: Element[], i: number): boolean {
    let el: Element | undefined = els[i];
    // (paragraphs that are a table's title are part of it)
    if (el && isPara(el) && this.inStyle(el, TITLE_STYLE)) { const { next } = this.captionParas(els, i, TITLE_STYLE); if (els[next]?.localName === 'table' && this.startsPage(els, next)) return true; }
    while (el && !isPara(el) && el.localName !== 'table') { // bounded: one level further in each time
      if (el.localName === 'soft-page-break') return true;
      el = kids(el).find((k) => PAGE_PARTS.has(k.localName));
    }
    if (!el) return false;
    const { para, master } = isPara(el) ? this.resolved(attr(el, 'text', 'style-name'), 'paragraph') : this.resolved(attr(el, 'table', 'style-name'), 'table');
    return !!para.pageBreak || para.restart !== undefined || !!master || startsSoft(el);
  }
  /** The shapes whose page the text has come to, in a line of their own that starts the page or column a table would (`ps`): what is left of that for the table. */
  private shapesBefore(ps: ParaStyle): ParaStyle {
    const runs: TextRun[] = [];
    for (const f of this.shapesHere()) this.drawShapes(f, {}, runs, undefined, false, true);
    if (!runs.length) return ps;
    this.lineOfShapes(runs, { ...ps, lineRule: 'exact', linePt: 1, spaceBefore: 0, spaceAfter: 0 });
    return {};
  }
  private lineOfShapes(runs: TextRun[], ps: ParaStyle): void {
    for (const r of runs) this.b.object(this.pending.get(r.obj!)!, rt.styleOf(r));
    this.pending.clear();
    if (runs.length) this.b.endPara(ps);
  }
  private holdShape(el: Element): void {
    const { page } = pageShape(el), at = page > this.shapesTo ? page : 0, l = this.pageShapes.get(at), f = { el, n: this.shapesMet++ };
    if (l) l.push(f); else this.pageShapes.set(at, [f]);
  }
  /** The frames and shapes whose page the text has come to (`all`: every one still waiting), in the order of the file. */
  private shapesHere(all = false): Element[] {
    const got: { el: Element; n: number }[] = [];
    const take = (page: number) => { const l = this.pageShapes.get(page); if (l) { pushAll(got, l); this.pageShapes.delete(page); } };
    if (this.pageShapes.size) {
      take(0);
      if (all) for (const page of [...this.pageShapes.keys()]) take(page);
      else for (let page = this.shapesTo + 1; page <= this.pageAt; page++) take(page);
    }
    this.shapesTo = this.pageAt;
    return got.sort((a, b) => a.n - b.n).map((f) => f.el);
  }

  /** How many notes and text boxes the text being read is inside. */
  private nest = 0;

  /** Objects met in a paragraph's text (put in when the paragraph is), by a number of their own. */
  private pending = new Map<number, DocObject>();
  private pendingId = 1;

  private holdObject(o: DocObject, into: TextRun[], look: rt.RunStyle, cell: boolean, link?: string): void {
    const style = link ? { ...look, link } : look;
    if (cell) { into.push({ ...style, obj: this.b.reserve(o), text: '￼' }); return; }
    const id = this.pendingId++;
    this.pending.set(id, o);
    into.push({ ...style, obj: id, text: '￼' });
  }

  private inline(el: Element, look: rt.RunStyle, out: TextRun[], link: string | undefined, cell = false): void {
    if (this.inlineDepth >= MAX_DEPTH) {
      // (spans in spans past the limit: all their text at the look of the last level, found without going down level by level)
      this.warnings.add(NESTED_LIST);
      // (its tabs and line breaks are runs of their own, as inlineIn makes them)
      let text = '', textLink: string | undefined;
      const flush = () => { if (text) out.push({ ...look, ...(textLink ? { link: textLink } : {}), text }); text = ''; };
      // (a link in them goes on the words inside it, as at shallower levels)
      for (const [part, at] of bodyText(el, link, this.rawLinks)) {
        if (part === '\t') { flush(); out.push({ ...look, ...(at ? { link: at } : {}), text: '\t' }); } else if (part === '\n') { flush(); out.push({ ...look, text: '\n' }); this.line++; } else { if (text && at !== textLink) flush(); textLink = at; text += part; }
      }
      flush();
      return;
    }
    this.inlineDepth++;
    try { this.inlineIn(el, look, out, link, cell); } finally { this.inlineDepth--; }
  }

  private inlineIn(el: Element, look: rt.RunStyle, out: TextRun[], link: string | undefined, cell = false): void {
    for (let n = el.firstChild; n; n = n.nextSibling) {
      // (text, or a CDATA section, which is text too: XML 1.0, 2.7)
      if (n.nodeType === 3 || n.nodeType === 4) {
        const t = (n.textContent ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
        if (t) out.push({ ...look, ...(link ? { link } : {}), text: t });
        continue;
      }
      if (n.nodeType !== 1) continue;
      const c = n as Element;
      // (a drawing's shape in the text, ODF 1.3 Part 3, 10.3: a frame is a picture or a text box; a group, draw:g, and a link
      // round shapes, draw:a (10.4.12), are looked into for their frames; any other shape, draw:custom-shape, draw:rect and the
      // like, is left out with its own text, which is the shape's, not the paragraph's, and said so, as for Word files)
      if (c.namespaceURI === NS.draw && c.localName !== 'frame') { this.drawShapes(c, look, out, link, cell); continue; }
      switch (c.localName) {
        case 'span': this.inline(c, overText(look, this.resolved(attr(c, 'text', 'style-name'), 'text').text), out, link, cell); break;
        case 'a': this.inline(c, look, out, linkOfHref(attr(c, 'xlink', 'href'), this.rawLinks), cell); break;
        // (a damaged file can ask for any number of spaces: a thousand is more than any page holds)
        case 's': out.push({ ...look, ...(link ? { link } : {}), text: ' '.repeat(Math.min(1000, spaceCount(attr(c, 'text', 'c')))) }); break;
        case 'tab': out.push({ ...look, ...(link ? { link } : {}), text: '\t' }); break;
        case 'line-break': out.push({ ...look, text: '\n' }); this.line++; break;
        // a phonetic guide (text:ruby, ODF 1.3 Part 3, 6.4): the text it is on is read as any other, its small text left out
        case 'ruby-text': if (c.textContent?.trim()) this.warnings.add(GUIDES_NOTE); break;
        case 'note': {
          const body = kid(c, 'note-body'), cited = kid(c, 'note-citation');
          // (a mark of its own in place of a number: text:label, ODF 1.3 Part 3, 19.848)
          const mark = cited && attr(cited, 'text', 'label')?.trim();
          const inner: Into = { runs: [] as TextRun[], paras: [] as ParaStyle[], holder: 'note' };
          if (this.nest >= MAX_NEST) { this.warnings.add(NESTED_NOTE); break; }
          this.nest++;
          try { if (body) this.blocks(kids(body), { list: null }, inner); } finally { this.nest--; }
          const note: DocObject = { kind: 'note', ...(attr(c, 'text', 'note-class') === 'endnote' ? { end: true } : {}), runs: inner.runs.length ? rt.normalizeRuns(inner.runs) : [{ ...look, text: '' }], paras: inner.paras, ...(mark ? { mark: shortMark(mark) } : {}) };
          if (mark && mark.length > MAX_NOTE_MARK) this.warnings.add(LONG_MARK_NOTE);
          this.holdObject(note, out, look, cell);
          break;
        }
        case 'frame': this.frame(c, look, out, cell, link); break;
        case 'page-number': case 'page-count': {
          // the page number and the number of pages (text:page-number, text:page-count: ODF 1.3 Part 3, 7.7): live fields,
          // not the numbers they showed where they were saved. These show the text they had: a fixed one (text:fixed), the
          // number of the page before or after, one moved on by text:page-adjust, one in a table's title or notes, and one in
          // a number format that isn't the document's (pageFormatOf) and that this program can't show one field in
          const at = attr(c, 'text', 'select-page'), by = Number(attr(c, 'text', 'page-adjust') ?? '0');
          const fmt = attr(c, 'style', 'num-format');
          const format = fmt === null || fmt === '1' ? 'decimal' : PAGE_FORMATS.get(fmt);
          const kept = attr(c, 'text', 'fixed') === 'true' || this.inCaption || !format || (c.localName === 'page-number' && ((at && at !== 'current') || (by && Number.isFinite(by))));
          // (the page numbers' format is the document's; a number of pages in roman numerals is alone in it)
          const count = c.localName === 'page-count';
          if (!kept && this.pageFormat === undefined && !(count && format !== 'decimal')) this.pageFormat = format;
          // (one in a format of its own among numbers written 1, 2, 3 is shown so, as Word's PAGE \\* roman is)
          const own = !kept && format !== 'decimal' && (this.pageFormat === 'decimal' || (count && this.pageFormat !== format));
          if (kept || (this.pageFormat !== format && !own)) { this.inline(c, look, out, link, cell); break; }
          const code = count ? 'numpages' as const : 'page' as const;
          this.holdObject({ kind: 'field', code, ...(own ? { instr: `${code === 'page' ? 'PAGE' : 'NUMPAGES'} \\* ${PAGE_SWITCHES[format!]}` } : {}) }, out, look, cell, link);
          break;
        }
        // a caption number that counts on by one in plain numbers (text:sequence, ODF 1.3 Part 3, 7.4) and shows what it would here: live again;
        // any other (a formula of its own, a chapter's number before it, one in a table's title) keeps the text it showed
        case 'sequence': {
          const name = attr(c, 'text', 'name') ?? '', formula = (attr(c, 'text', 'formula') ?? '').replace(/\s/g, ''), to = attr(c, 'text', 'ref-name');
          if (!this.inCaption && SEQ_NAME.test(name) && (attr(c, 'style', 'num-format') ?? '1') === '1' && /^\d+$/.test((c.textContent ?? '').trim()) && (!formula || formula === `ooow:${name}+1`) && Number(c.textContent) === (this.sequences.get(name) ?? 0) + 1) {
            this.sequences.set(name, (this.sequences.get(name) ?? 0) + 1);
            const seq: DocObject = { kind: 'seq', name };
            if (to) this.captions.number(to, seq);
            this.holdObject(seq, out, look, cell, link);
          }
          else this.inline(c, look, out, link, cell);
          break;
        }
        // and a reference to one (text:sequence-ref): live where it shows the caption's label and number, or a compound's number
        case 'sequence-ref': {
          const to = attr(c, 'text', 'ref-name'), as = attr(c, 'text', 'reference-format');
          if (!to || this.inCaption || (as !== 'category-and-value' && as !== 'value')) { for (const r of this.shownRuns(c, look, link)) if (r.text) out.push(r); break; }
          this.holdObject(this.captions.add(to, this.shownRuns(c, look, link)).obj, out, look, cell, link);
          break;
        }
        // an index entry at a point (text:alphabetical-index-mark, ODF 1.3 Part 3): its paragraph's, as Word's XE field is
        // (8.1.10; text:key1 and text:key2 are the entries it goes under, text:string-value the text shown: 19.827, 19.828, 19.877)
        case 'alphabetical-index-mark': this.indexEntry(c, attr(c, 'text', 'string-value') ?? ''); break;
        // (one round some text, which is what it shows: 8.1.8 and 8.1.9, both in the same paragraph)
        case 'alphabetical-index-mark-start': this.indexEntry(c, this.endedMarks.has(attr(c, 'text', 'id')) ? textMarked(c) : ''); break;
        case 'alphabetical-index-mark-end': break;
        // a bookmark (text:bookmark, or where one starts: ODF 1.3 Part 3, 6.2.1) is a bookmark of its paragraph, where links to it (#name) go
        case 'bookmark': case 'bookmark-start': this.bookmark(c); break;
        case 'bookmark-end': case 'reference-mark': case 'reference-mark-start': case 'reference-mark-end': case 'soft-page-break': case 'annotation': case 'annotation-end': case 'change-start': case 'change-end': case 'change': break;
        default:
          // fields (page numbers, dates, references) and anything else: the text they show
          this.inline(c, look, out, link, cell);
      }
    }
  }

  private bookmark(c: Element): void {
    const name = attr(c, 'text', 'name');
    if (name && !this.markSet.has(name)) { this.markSet.add(name); this.marks.push(name); this.lineOf.set(name, this.line); }
  }

  /**
   * The words a field shows, each in its own look, in one piece where there is only one, with the bookmarks and index entries a file has
   * there put on the paragraph. Nothing else in it is read as in the text: a caption number there is not another caption. Its words are one piece in the
   * paragraph, so a line break in it, which starts no line there, is a space.
   */
  private shownRuns(el: Element, look: rt.RunStyle, link: string | undefined): TextRun[] {
    const got: TextRun[] = [];
    // (a link in it takes the place of the one round it, also one that can't be opened: said, as the first piece goes in the object's own look)
    const add = (text: string, l: rt.RunStyle, to: string | undefined) => { if (text) got.push({ ...l, ...(to || link ? { link: to } : {}), text }); };
    const mark = (e: Element, name: string) => { if (name === 'bookmark' || name === 'bookmark-start') this.bookmark(e); else if (name === 'alphabetical-index-mark') this.indexEntry(e, attr(e, 'text', 'string-value') ?? ''); else if (name === 'alphabetical-index-mark-start') this.indexEntry(e, this.endedMarks.has(attr(e, 'text', 'id')) ? textMarked(e) : ''); };
    // (found by walking down with a list of what is left, not by calling itself)
    const todo: [Node, rt.RunStyle, string | undefined][] = [[el, look, link]];
    for (let next = todo.pop(); next; next = todo.pop()) {
      const [n, l, to] = next;
      if (n.nodeType === 3 || n.nodeType === 4) { add((n.textContent ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' '), l, to); continue; }
      if (n.nodeType !== 1) continue;
      const e = n as Element, name = e.namespaceURI === NS.text ? e.localName : '';
      if (e !== el && NOT_WORDS(e)) continue;
      mark(e, name);
      if (name === 'tab') { add('\t', l, to); continue; }
      if (name === 's') { add(' '.repeat(Math.min(1000, spaceCount(attr(e, 'text', 'c')))), l, to); continue; }
      if (name === 'line-break') { add(' ', l, to); continue; }
      const own = name === 'span' ? overText(l, this.resolved(attr(e, 'text', 'style-name'), 'text').text) : l, here = name === 'a' && attr(e, 'xlink', 'href') !== null ? linkOfHref(attr(e, 'xlink', 'href'), this.rawLinks) : to;
      for (let c = n.lastChild; c; c = c.previousSibling) todo.push([c, own, here]);
    }
    return got.length ? got : [{ text: '' }];
  }

  /**
   * A drawing's shape met in a paragraph's text other than a frame (ODF 1.3 Part 3, 10.3): a group (draw:g, 10.3.15) or a
   * link (draw:a, 10.4.12) is looked into, at any depth, for the frames in it, which are read as pictures and text boxes in
   * the paragraph, in the order of the text; any other shape is left out (said once). Walked with a list of what is left,
   * not by calling itself, so deep groups in a damaged file can't overflow the stack. `onPage`: a shape anchored to the
   * page (pageShape), as the frames in a group are with it (only the group has an anchor of its own to say so).
   */
  private drawShapes(el: Element, look: rt.RunStyle, out: TextRun[], link: string | undefined, cell: boolean, onPage = false): void {
    // (each with its link, and the outermost group it is in, which is anchored for all in it: 10.3.15)
    const todo: [Element, string | undefined, Element | undefined][] = [[el, link, undefined]];
    for (let next = todo.pop(); next; next = todo.pop()) {
      const [c, at, group] = next;
      if (c.namespaceURI !== NS.draw) continue;
      if (c.localName === 'frame') { this.frame(c, look, out, cell, at, onPage, group); continue; }
      if (c.localName === 'g' || c.localName === 'a') {
        const to = c.localName === 'a' ? linkOfHref(attr(c, 'xlink', 'href'), this.rawLinks) : at;
        for (let k = c.lastElementChild; k; k = k.previousElementSibling) todo.push([k, to, group ?? (c.localName === 'g' ? c : undefined)]);
        continue;
      }
      // (what a shape holds of its own, not a shape: its glue points, its outline's geometry and the like)
      if (DRAW_PARTS.has(c.localName)) continue;
      if (c.localName === 'polyline' && el === c && this.ink(c, look, out, cell, at)) continue;
      this.warnings.add(ODT_SHAPES_NOTE);
    }
  }

  /** A line of ink saved from here (OdtWriter's ink): a line named "Ink N" of one color; false for any other line. */
  private ink(c: Element, look: rt.RunStyle, out: TextRun[], cell: boolean, link?: string): boolean {
    const w = points(attr(c, 'svg', 'width')), h = points(attr(c, 'svg', 'height'));
    const view = (attr(c, 'svg', 'viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
    // (a name already taken has a number after it: ownName)
    const said = penOfFileName((attr(c, 'draw', 'name') ?? '').replace(/^(.* \d+) \d+$/, '$1'));
    if (said === null || attr(c, 'draw', 'transform') || !w || !h || w <= 0 || h <= 0 || view.length !== 4 || !view.every(Number.isFinite) || !(view[2] > 0) || !(view[3] > 0)) return false;
    const g = this.graphicProps(attr(c, 'draw', 'style-name'));
    const get = (ns: keyof typeof NS, n: string) => { for (const e of g) { const v = attr(e, ns, n); if (v !== null) return v; } return null; };
    const color = get('svg', 'stroke-color') ?? '', wide = points(get('svg', 'stroke-width'));
    const nums = (attr(c, 'draw', 'points') ?? '').trim().split(/[\s,]+/);
    if (get('draw', 'stroke') !== 'solid' || !/^#[0-9a-f]{6}$/i.test(color) || nums.length < 2 || nums.length % 2 || nums.length > MOST_INK) return false;
    const width = Math.max(0.1, Math.min(INK_WIDEST, wide && wide > 0 ? wide : 0.75));
    const bw = boxLen(w, 1, 144), bh = boxLen(h, 1, 1), pts: { x: number; y: number }[] = [];
    for (let i = 0; i < nums.length; i += 2) {
      const x = (Number(nums[i]) - view[0]) / view[2], y = (Number(nums[i + 1]) - view[1]) / view[3];
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      pts.push({ x: x * bw, y: y * bh });
    }
    const seen = get('svg', 'stroke-opacity')?.trim() ?? '1', part = parseFloat(seen) / (seen.endsWith('%') ? 100 : 1);
    const clear = Number.isFinite(part) ? Math.round((1 - Math.max(0, Math.min(1, part))) * 100) / 100 : 0;
    const hRel = get('style', 'horizontal-rel'), vRel = get('style', 'vertical-rel');
    const o: InkObject = {
      kind: 'textbox', geo: inkId(width, pts, { x1: 0, y1: 0, x2: bw, y2: bh }), runs: [], w: bw, h: bh, fill: color.toLowerCase(), ...(clear ? { clear } : {}), ...(said ? pagePenField(said, clear) : {}),
      float: {
        wrap: get('style', 'run-through') === 'background' ? 'behind' : 'front', x: boxLen(points(attr(c, 'svg', 'x')), -BOX_MAX, 0), y: downLen(points(attr(c, 'svg', 'y'))),
        ...(hRel === 'page' ? { xFrom: 'page' as const } : {}), ...(vRel === 'page' ? { yFrom: 'page' as const } : vRel === 'page-content' ? { yFrom: 'margin' as const } : {}),
      },
    };
    this.holdFloat(o, c, out, look, cell, link);
    return true;
  }

  /** The figures that float in the text, in its order, each with its draw:z-index, which says what is drawn over what. */
  private stacked: { float: Float; z: number | null }[] = [];

  /** Which floating figure is over which, where it isn't the order of the text (those the file doesn't say it for keep their places in that order). */
  private stack(): void {
    const all = this.stacked;
    const said = all.filter((s) => s.z !== null);
    if (said.every((s, i) => !i || s.z! >= said[i - 1].z!)) return;
    const sorted = [...said].sort((a, b) => a.z! - b.z!);
    let k = 0;
    all.map((s) => (s.z === null ? s : sorted[k++])).forEach((s, i) => { s.float.z = i; });
  }

  /** Holds a figure that floats at its place; only the text's own can (in a table cell, header, note or text box a picture is in the line, as docx-read has it). */
  private holdFloat(o: Extract<DocObject, { kind: 'picture' | 'textbox' }>, frame: Element, out: TextRun[], look: rt.RunStyle, cell: boolean, link?: string, group?: Element): void {
    if (cell) { this.holdObject(o.kind === 'picture' ? withFloat(o, undefined) : o, out, look, cell, link); return; }
    if (o.float) {
      const z = attr(frame, 'draw', 'z-index') ?? attr(group, 'draw', 'z-index');
      this.stacked.push({ float: o.float, z: z !== null && /^\d{1,9}$/.test(z) ? Number(z) : null });
    }
    this.holdObject(o, out, look, cell, link);
  }

  /** A part of the package by its name: only the package's own (a name such as "constructor" or "__proto__" is no part). */
  private part(name: string): Uint8Array | undefined {
    return Object.hasOwn(this.files, name) ? this.files[name] : undefined;
  }

  /** Each picture file's data, once however many frames show it. */
  private srcs = new Map<string, string>();
  private pictureSrc(path: string, bytes: Uint8Array, mime: string): string {
    let src = this.srcs.get(path);
    if (src === undefined) this.srcs.set(path, (src = mime === 'image/bmp' ? dataUrl(bytes, mime) : `data:${mime};base64,${base64(bytes)}`));
    return src;
  }

  /** A frame (draw:frame, ODF 1.3 Part 3, 10.4.2): a picture (draw:image) or a text box (draw:text-box). */
  private frame(c: Element, look: rt.RunStyle, out: TextRun[], cell: boolean, link?: string, onPage = false, group?: Element): void {
    // (the same picture can be there in more than one format, the preferred one first: the first of them that can be shown here)
    let img: Element | null = null, path: string | undefined, bytes: Uint8Array | undefined, mime: string | null = null;
    for (const one of kids(c, 'image').slice(0, MAX_FORMATS)) {
      const raw = attr(one, 'xlink', 'href')?.replace(/^\.\//, '');
      let at = raw, got = raw ? this.part(raw) : undefined;
      if (raw && !got) {
        try {
          const decoded = decodeURIComponent(raw);
          got = this.part(decoded);
          if (got) at = decoded;
        } catch { /* malformed percent-encoding */ }
      }
      const kind = at ? pictureMime(at, got) : null, shown = !!(got && kind) && (kind === 'image/svg+xml' || !!imageSize(got, kind));
      if (!img || shown) { img = one; path = at; bytes = got; mime = kind; }
      if (shown) break;
    }
    // (a picture's size kept within a page's, as a text box's is: a damaged file can give any)
    const size = (v: number | null) => (v && v > 0 ? boxLen(v, 1, 0) : null);
    const w = size(points(attr(c, 'svg', 'width'))), h = size(points(attr(c, 'svg', 'height')));
    if (!img && kid(c, 'text-box')) { this.textBox(c, kid(c, 'text-box')!, look, out, cell, link, onPage, group); return; }
    if (!img || !bytes || !w || !h || !mime) { if (img) this.warnings.add('Some pictures could not be read and were left out.'); return; }
    const alt = kid(c, 'desc')?.textContent?.trim() || kid(c, 'title')?.textContent?.trim();
    const crop = this.clipOf(attr(c, 'draw', 'style-name'), bytes, mime);
    const px = crop ? imageSize(bytes, mime) : null;
    // (one with no anchor type said stays in the line, as before, but in a group is where the group is anchored; one in the line of text, as-char, is)
    const anchor = attr(c, 'text', 'anchor-type') ?? attr(group, 'text', 'anchor-type') ?? (onPage ? 'page' : null);
    const name = attr(c, 'draw', 'name');
    const float = anchor && anchor !== 'as-char' ? { ...this.pastPage(this.placeOf(c, w, h, onPage, group)), ...(name && !/^(Image|Picture|Graphics?|Object|Figure) ?\d+$/i.test(name) ? { name } : {}) } : null;
    this.holdFloat({ kind: 'picture', src: this.pictureSrc(path!, bytes, mime), w, h, ...(float ? { float } : {}), ...(alt ? { alt } : {}), ...(crop ? { crop } : {}), ...(px && mime !== 'image/svg+xml' ? { px } : {}) }, c, out, look, cell, link, group);
  }

  /**
   * A text box (draw:frame holding draw:text-box, ODF 1.3 Part 3, 10.4.2 and 10.4.3): its paragraphs,
   * its width, its height (fo:min-height on the text box, else the frame's svg:height) and its place
   * (svg:x and svg:y from the page, the margins or the paragraph, by its style's style:horizontal-rel
   * and style:vertical-rel, 20.290 and 20.387), its wrap (style:wrap and style:run-through, 20.393 and
   * 20.352) and its fill. One in the line of text (as-char) is placed at its paragraph.
   */
  private textBox(frame: Element, box: Element, look: rt.RunStyle, out: TextRun[], cell: boolean, link?: string, grouped = false, group?: Element): void {
    const inner: Into = { runs: [] as TextRun[], paras: [] as ParaStyle[], holder: 'box' };
    if (this.nest >= MAX_NEST) { this.warnings.add(NESTED_NOTE); return; }
    this.nest++;
    try { this.blocks(kids(box), { list: null }, inner); } finally { this.nest--; }
    const g = this.graphicProps(attr(frame, 'draw', 'style-name'));
    const get = (ns: keyof typeof NS, n: string) => { for (const e of g) { const v = attr(e, ns, n); if (v !== null) return v; } return null; };
    // (one in the line of text, as-char, stays in it)
    const inLine = (attr(frame, 'text', 'anchor-type') ?? attr(group, 'text', 'anchor-type')) === 'as-char';
    const fill = get('draw', 'fill') === 'none' ? null : get('draw', 'fill-color') ?? get('fo', 'background-color');
    // its line: a solid border, "width solid color" (ODF 1.3 Part 3, 20.183 fo:border, as XSL's)
    const border = (get('fo', 'border') ?? '').trim().split(/\s+/);
    const lineW = border.includes('solid') ? border.map((v) => points(v)).find((v) => v !== null) ?? null : null;
    const lineColor = border.find((v) => /^#[0-9a-f]{6}$/i.test(v));
    const lineLook = lineW !== null && lineW > 0 ? { frame: Math.min(lineW, 72), ...(lineColor && lineColor.toLowerCase() !== '#000000' ? { frameColor: lineColor.toLowerCase() } : {}) } : null;
    // its shadow ("color x y", with a blur as text-shadow has it, ODF 1.3 Part 3, 20.349 style:shadow): the soft one, as saved
    // here in a lighter gray than the hard one's, or one with a blur
    const sh = (get('style', 'shadow') ?? '').trim();
    const shade = /#([0-9a-f]{6})/i.exec(sh)?.[1] ?? '', lengths = sh.split(/\s+/).map((v) => points(v)).filter((v) => v !== null);
    const shadow = !sh || sh === 'none' || !lengths.some((v) => v !== 0) ? undefined
      : (lengths[2] ?? 0) > 0 || shade.toLowerCase() === SHADOW_GRAY.soft.slice(1) ? 'soft' as const : 'hard' as const;
    // (its size within a page's, and its place within a page's size either way of where it is measured from: a damaged file can give any)
    const w = boxLen(points(attr(frame, 'svg', 'width')) ?? points(attr(box, 'fo', 'min-width')), 1, 144);
    const h0 = points(attr(box, 'fo', 'min-height')) ?? points(attr(frame, 'svg', 'height'));
    const h = h0 !== null && h0 > 0 ? boxLen(h0, 1, 0) : null;
    const float = inLine
      ? { wrap: 'topBottom' as const, x: 0, y: 0, inline: true }
      : this.placeOf(frame, w, h ?? 0, grouped, group);
    const name = attr(frame, 'draw', 'name');
    const o: Extract<DocObject, { kind: 'textbox' }> = {
      kind: 'textbox', runs: inner.runs.length ? rt.normalizeRuns(inner.runs) : [{ ...look, text: '' }], w, ...(h ? { h } : {}),
      float: { ...float, ...(name && !/^Text Box \d+$/.test(name) ? { name } : {}) },
      ...(fill && /^#[0-9a-f]{6}$/i.test(fill) ? { fill: fill.toLowerCase() } : {}),
      ...(lineLook || shadow ? { look: { ...lineLook, ...(shadow ? { shadow } : {}) } } : {}),
      ...(inner.paras.some((p) => Object.values(p).some((v) => v !== undefined)) ? { paras: inner.paras } : {}),
    };
    // (inside a link, as a picture is: the box keeps the link it was in)
    this.holdFloat(o, frame, out, look, cell, link, group);
  }

  /** A picture's place, said to be past its page's bottom where it is: a drawing saved here on a later page than its anchor's. */
  private pastPage(f: Float): Float {
    const h = { ...this.b.doc.page, ...this.page }.h;
    return f.yFrom === 'page' && (f.wrap === 'front' || f.wrap === 'behind') && f.y >= h ? { ...f, past: true } : f;
  }

  /**
   * Where a frame that isn't in the line of text floats, `w` by `h` points: its place (svg:x and svg:y, or lined up as
   * style:horizontal-pos and style:vertical-pos say, ODF 1.3 Part 3, 20.299 and 20.397) from the page, the margins or its
   * paragraph (style:horizontal-rel and style:vertical-rel; one anchored to the page, or in a group
   * that is (`grouped`), is placed from the page unless its style says otherwise), its wrap (style:wrap and style:run-through) and the room round it (fo:margin).
   */
  private placeOf(frame: Element, w: number, h: number, grouped = false, group?: Element): Float {
    // (what a figure in a group doesn't say of its place is the group's to say; not how the group is lined up, which is of all of it)
    const own = this.graphicProps(attr(frame, 'draw', 'style-name')), g = group ? [...own, ...this.graphicProps(attr(group, 'draw', 'style-name'))] : own;
    const get = (ns: keyof typeof NS, n: string) => { for (const e of g) { const v = attr(e, ns, n); if (v !== null) return v; } return null; };
    const onPage = (attr(frame, 'text', 'anchor-type') ?? attr(group, 'text', 'anchor-type') ?? (grouped ? 'page' : null)) === 'page';
    const hRel = get('style', 'horizontal-rel'), vRel = get('style', 'vertical-rel');
    const mine = (n: string) => own.map((e) => attr(e, 'style', n)).find((v) => v !== null) ?? null, hPos = mine('horizontal-pos'), vPos = mine('vertical-pos');
    const wrapped = get('style', 'wrap');
    const wrap = wrapped === 'none' ? 'topBottom' : wrapped === 'run-through' ? (get('style', 'run-through') === 'background' ? 'behind' : 'front') : 'square';
    const page = roomyPage({ ...this.b.doc.page, ...this.page });
    const xFrom = hRel === 'page' || hRel === 'page-start-margin' || hRel === 'page-end-margin' || (hRel === null && onPage) ? 'page' : 'margin';
    const yFrom = vRel === 'page' || (vRel === null && onPage) ? 'page' : vRel === 'page-content' ? 'margin' : 'para';
    // (its place within a page's size either way of where it is measured from: a damaged file can give any)
    let x = boxLen(points(attr(frame, 'svg', 'x')), -BOX_MAX, 0), y = downLen(points(attr(frame, 'svg', 'y')));
    let align: Float['align'];
    const side = hPos === 'inside' || hPos === 'left' ? 'left' : hPos === 'outside' || hPos === 'right' ? 'right' : hPos === 'center' ? 'center' : null;
    if (side) {
      if (hRel !== 'page-start-margin' && hRel !== 'page-end-margin') align = side;
      const room = hRel === 'page-start-margin' ? page.left : hRel === 'page-end-margin' ? page.right : xFrom === 'page' ? page.w : page.w - page.left - page.right;
      x = side === 'left' ? 0 : side === 'right' ? room - w : (room - w) / 2;
    }
    if (hRel === 'page-end-margin') x += page.w - page.right;
    if (vPos === 'top' || vPos === 'middle' || vPos === 'bottom') {
      const room = yFrom === 'page' ? page.h : yFrom === 'margin' ? page.h - page.top - page.bottom : 0;
      y = vPos === 'top' || !room ? 0 : vPos === 'middle' ? (room - h) / 2 : room - h;
    }
    const out: Float = { wrap, ...(wrap === 'square' && (wrapped === 'left' || wrapped === 'right') ? { side: wrapped } : wrapped === 'parallel' ? { side: 'bothSides' } : {}), x: r2(x), y: r2(y), xFrom, yFrom, ...(align ? { align } : {}) };
    // (where the file says nothing of the room round it, the usual one)
    const room = (n: string) => { const v = points(get('fo', `margin-${n}`) ?? get('fo', 'margin')); return v === null ? null : boxLen(v, 0, 0); };
    const l = room('left'), t = room('top'), b = room('bottom'), r = room('right');
    if (l !== null && Math.abs(l - FLOAT_GAP) > 0.05) out.gap = l;
    const gap = out.gap ?? FLOAT_GAP;
    if (t !== null && Math.abs(t - gap) > 0.05) out.gapTop = t;
    if (b !== null && Math.abs(b - gap) > 0.05) out.gapBottom = b;
    if (r !== null && Math.abs(r - gap) > 0.05) out.gapRight = r;
    return out;
  }

  /**
   * A picture's cropping from its frame's style (fo:clip="rect(top, right, bottom, left)", ODF 1.3 Part 3,
   * 20.180: lengths cut off each side of the picture at its own size), as fractions of that size, which
   * is its pixels at the resolution the picture file gives (96 per inch when it gives none, as
   * LibreOffice takes it). The frame's size is the part left. Null when it isn't cropped, or when it
   * keeps next to nothing (as docx-read.ts reads such a crop); a negative side (a border) is read as 0.
   */
  private clipOf(style: string | null, bytes: Uint8Array, mime: string): { l: number; t: number; r: number; b: number } | null {
    let clip: string | null = null;
    for (const g of this.graphicProps(style)) { clip = attr(g, 'fo', 'clip'); if (clip !== null) break; }
    const m = /^\s*rect\(([^)]*)\)\s*$/.exec(clip ?? '');
    if (!m) return null;
    const sides = m[1].split(/\s*,\s*|\s+/).filter(Boolean);
    if (sides.length !== 4) return null;
    const [t, r, b, l] = sides.map((v) => (v === 'auto' ? 0 : Math.max(0, points(v) ?? 0)));
    const size = pictureSizePt(bytes, mime);
    if (!size) return null;
    const r4 = (v: number) => Math.round(v * 10000) / 10000;
    const crop = { l: r4(l / size.w), t: r4(t / size.h), r: r4(r / size.w), b: r4(b / size.h) };
    return cuts(crop) && cropKeeps(crop.l, crop.r) && cropKeeps(crop.t, crop.b) ? crop : null;
  }

  /** A frame style's graphic properties, its own first, then its parents'. */
  private graphicProps(name: string | null): Element[] {
    const out: Element[] = [];
    let cur = name ? this.styles.get(styleKey('graphic', name)) : undefined;
    for (let n = 0; cur && n < 20; n++) { if (cur.graphic) out.push(cur.graphic); cur = cur.parent ? this.styles.get(styleKey('graphic', cur.parent)) : undefined; }
    return out;
  }

  /** The page or column a table begins: the page whose number it starts again, by its own style or its title's; a page break alone is before it (blocksIn). */
  private tableBegins(el: Element, titlePage: ParaProps | null = null): ParaStyle {
    const { para } = this.resolved(attr(el, 'table', 'style-name'), 'table'), begun = [titlePage, para].find((p) => p?.restart !== undefined);
    return begun ? this.pageBegun(begun) : titlePage?.colBreak || para.colBreak ? { colBreak: true } : {};
  }

  private table(el: Element, title?: TextRun[], notes?: TextRun[], into?: Into, ps: ParaStyle = into ? {} : this.tableBegins(el)): void {
    // (a table ends a numbered list: what follows it counts again)
    // (of the header, footer, note, or cell it is in, where it is in one)
    (into ? (into.counter ??= new ListCounter()) : this.counter).step({});
    const cols: number[] = [];
    const colEls: Element[] = [], colStyles: (string | null)[] = [];
    const tableFill = this.lookOf('table', attr(el, 'table', 'style-name')).fill;
    /** Each cell's look, by the cell as it was read (a copy a repeat makes has its own cell with the same). */
    const looks = new WeakMap<TableCell, CellLook>(), styleLooks = new Map<string, CellLook>();
    const collect = (e: Element) => { for (const k of kids(e)) { if (k.localName === 'table-column') colEls.push(k); else if (/^table-(header-)?columns$|^table-column-group$/.test(k.localName)) collect(k); } };
    collect(el);
    // (no wider than Word's 63 columns, whatever a repeat count says; a table saved here, which
    // sets out each of its columns, as wide as it was made)
    const MAX_COLS = tableColumnLimit(this.own, colEls.length);
    for (const c of colEls) {
      const name = attr(c, 'table', 'style-name');
      const w = points(name ? this.columnWidths.get(name) : null);
      // (a whole number of at least 1: a damaged fraction would add a column too many; review of PR #1085)
      const asked = Math.floor(Number(attr(c, 'table', 'number-columns-repeated') ?? '1'));
      const rep = Math.min(MAX_COLS - cols.length, Number.isFinite(asked) && asked >= 1 ? asked : 1);
      for (let i = 0; i < rep; i++) { cols.push(w ?? 72); colStyles.push(attr(c, 'table', 'default-cell-style-name')); }
    }
    const rows: TableCell[][] = [];
    let head = 0;
    const rowEls: { el: Element; head: boolean }[] = [];
    const collectRows = (e: Element, h: boolean) => { for (const k of kids(e)) { if (k.localName === 'table-row') rowEls.push({ el: k, head: h }); else if (k.localName === 'table-header-rows') collectRows(k, true); else if (k.localName === 'table-rows' || k.localName === 'table-row-group') collectRows(k, h); } };
    collectRows(el, false);
    // (a cell or row written once for several the same, number-columns-repeated and number-rows-repeated,
    // ODF 1.3 Part 3 §19.675 and §19.678: each one put in, up to as many as a table here holds)
    const repeat = (e: Element, what: 'columns' | 'rows') => Math.max(1, Math.floor(Number(attr(e, 'table', `number-${what}-repeated`) ?? '1')) || 1);
    // (empty rows repeated after the last with anything in it, as a spreadsheet writes the rest of
    // its sheet, are left out: an empty row written once is kept)
    const filled = (e: Element) => !!e.textContent?.trim() || e.getElementsByTagNameNS('*', 'frame').length > 0;
    let last = rowEls.length - 1;
    while (last >= 0 && repeat(rowEls[last].el, 'rows') > 1 && !filled(rowEls[last].el)) last--;
    // (no more than a million cells, every row filled out to the widest so far: rows past that are
    // left out, and said so)
    const fit = new TableFit(this.tableCells);
    // (and no more than so much text in all, counting each repeated copy: a few bytes repeating a
    // long cell a million times would otherwise fill memory)
    // (the budget is the whole document's, so many tables each repeating a big cell stay bounded too)
    for (const r of rowEls.slice(0, last + 1)) {
      // (each table keeps its first row, as a later table met after the budget is spent would otherwise be left empty)
      if (this.tableRoom <= 0 && rows.length) { this.warnings.add(LONG_TEXT_TABLE_NOTE); break; }
      const row: TableCell[] = [];
      // (its cells as the file has them, each once)
      const own: TableCell[] = [];
      let rowWeight = 0, rowObjects = 0, covered = 0;
      for (const c of kids(r.el)) {
        // (cells past the last column left out: said so when they hold anything)
        if (row.length >= MAX_COLS) { if (c.textContent?.trim()) this.warnings.add(wideTableNote(MAX_COLS)); continue; }
        const times = Math.min(repeat(c, 'columns'), MAX_COLS - row.length);
        if (c.localName === 'covered-table-cell') { for (let i = 0; i < times; i++) row.push({ runs: [{ text: '' }] }); rowWeight += times * 22; covered++; continue; }
        if (c.localName !== 'table-cell') continue;
        const inner = { runs: [] as TextRun[], paras: [] as ParaStyle[] };
        this.blocks(kids(c), { list: null }, inner);
        const span = Number(attr(c, 'table', 'number-columns-spanned') ?? '1');
        const down = Number(attr(c, 'table', 'number-rows-spanned') ?? '1');
        const cell: TableCell = { runs: inner.runs.length ? rt.normalizeRuns(inner.runs) : [{ text: '' }], ...(inner.paras.some((p) => Object.values(p).some((v) => v !== undefined)) ? { paras: inner.paras } : {}), ...(span > 1 ? { span } : {}), ...(down > 1 ? { rowSpan: down } : {}) };
        // (its own style, else its row's or its column's for their cells: table:default-cell-style-name, ODF 1.3 Part 3, 19.615)
        const ownStyle = attr(c, 'table', 'style-name') ?? attr(r.el, 'table', 'default-cell-style-name');
        const dress = (to: TableCell, styleName: string | null): void => {
          const key = styleName ?? '';
          let look = styleLooks.get(key);
          if (!look) styleLooks.set(key, (look = this.lookOf('table-cell', styleName)));
          const dir = this.cellDir(styleName);
          looks.set(to, look);
          // (a cell with no shading of its own shows its row's, and a row its table's)
          const fill = look.fill ?? this.lookOf('table-row', attr(r.el, 'table', 'style-name')).fill ?? tableFill;
          if (fill) to.fill = fill; else delete to.fill;
          if (look.valign) to.valign = look.valign; else delete to.valign;
          if (dir) { to.textDir = dir; if (to.runs.some((x) => x.text)) this.warnings.add(TURNED_CELLS_NOTE); } else delete to.textDir;
        };
        dress(cell, ownStyle ?? colStyles[row.length] ?? null);
        // (the cell's own text counted once; each copy a repeat makes counts its pictures and other objects too, which are copied with it)
        const text = JSON.stringify(cell).length, copy = text + this.objectWeight(cell);
        // (and the objects they copy: a few bytes of text repeating a small picture would otherwise fill memory with objects, however little text it holds)
        const objects = this.objectCount(cell);
        const byText = Math.max(1, Math.min(times, 1 + Math.floor(Math.max(0, this.tableRoom - text) / copy)));
        const copies = objects ? Math.max(1, Math.min(byText, 1 + Math.floor(this.objectRoom / objects))) : byText;
        if (copies < times) this.warnings.add(copies < byText ? LONG_OBJECT_TABLE_NOTE : LONG_TEXT_TABLE_NOTE);
        this.objectRoom -= (copies - 1) * objects;
        rowObjects += copies * objects;
        own.push(cell);
        for (let i = 0; i < copies; i++) {
          const one = i ? this.cloneCell(cell) : cell;
          // (repeated over columns with looks of their own, each copy has its column's)
          if (i) dress(one, ownStyle ?? colStyles[row.length] ?? null);
          row.push(one);
        }
        // (the copies left out kept as empty cells, so the cells after them stay in their own columns)
        for (let i = copies; i < times; i++) row.push({ runs: [{ text: '' }] });
        this.tableRoom -= text + (copies - 1) * copy;
        rowWeight += copies * copy;
      }
      const weight = Math.max(1, rowWeight);
      const byText = 1 + Math.max(0, Math.floor(this.tableRoom / weight));
      const byObjects = rowObjects ? 1 + Math.floor(this.objectRoom / rowObjects) : Infinity;
      const asked = repeat(r.el, 'rows'), allowed = Math.min(asked, byText, byObjects);
      const times = fit.repeat(row.length, own.length + covered, allowed);
      if (times === allowed && allowed < asked) this.warnings.add(byObjects < byText ? LONG_OBJECT_TABLE_NOTE : LONG_TEXT_TABLE_NOTE);
      if (!times) break;
      this.tableRoom -= (times - 1) * weight;
      this.objectRoom -= (times - 1) * rowObjects;
      for (let i = 0; i < times; i++) {
        if (r.head) head++;
        // (the places a merged cell covers are not kept in a tight row, so it covers none)
        const like = (c: TableCell, was: TableCell) => { const l = looks.get(was); if (l) looks.set(c, l); return c; };
        rows.push(i ? row.map((c) => like(this.cloneCell(c), c)) : fit.tight ? own.map((was) => { const { span: _, ...c } = was; return like(c, was); }) : row);
      }
    }
    const n = fit.tight ? Math.max(1, rows[0].length) : fit.end(cols.length);
    cols.length = Math.min(cols.length, n);
    while (cols.length < n) cols.push(72);
    // (a merged cell reaches no further than the table, table:number-columns-spanned and table:number-rows-spanned, ODF 1.3 Part 3: a damaged file can give any)
    for (let r = 0; r < rows.length; r++) {
      rows[r].forEach((c, k) => {
        if (c.span !== undefined) { const a = Math.min(Math.floor(c.span), n - k); if (a > 1) c.span = a; else delete c.span; }
        if (c.rowSpan !== undefined) { const d = Math.min(Math.floor(c.rowSpan), rows.length - r); if (d > 1) c.rowSpan = d; else delete c.rowSpan; }
      });
    }
    const table: TableData = { cols, rows: rows.map((r) => Array.from({ length: n }, (_, i) => r[i] ?? { runs: [{ text: '' }] })), head, lines: 'grid', ...(title?.length ? { title } : {}), ...(notes?.length ? { notes } : {}) };
    const cellLooks = table.rows.map((row) => row.map((c) => looks.get(c)));
    this.tableLook(table, cellLooks);
    // (the margins most cells have are the table's, and a cell with others keeps its own; written out once for each look, as very many cells have the same)
    const keys = new Map<CellLook, string>(), counts = new Map<string, number>();
    for (const row of cellLooks) for (const l of row) {
      if (!l) continue;
      let key = keys.get(l);
      if (key === undefined) keys.set(l, (key = JSON.stringify({ ...DEFAULT_MARGINS, ...l.pad })));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const most = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (most) {
      const usual = JSON.parse(most) as CellMargins, others = new Map<CellLook, Partial<CellMargins>>();
      if (SIDES.some((s) => Math.abs(usual[s] - DEFAULT_MARGINS[s]) > 0.01)) table.pad = usual;
      for (const [l, key] of keys) {
        if (key === most) continue;
        const p = { ...DEFAULT_MARGINS, ...l.pad }, other = SIDES.filter((s) => Math.abs(p[s] - usual[s]) > 0.01);
        if (other.length) others.set(l, Object.fromEntries(other.map((s) => [s, p[s]])));
      }
      if (others.size) table.rows.forEach((row, r) => row.forEach((c, k) => { const own = others.get(cellLooks[r][k]!); if (own) c.pad = { ...own }; }));
    }
    if (!into) {
      this.b.table({ kind: 'table', table }, ps);
      return;
    }
    // (in a header or footer: a paragraph of its own there)
    if (into.paras.length) into.runs.push({ text: '\n' });
    into.runs.push({ obj: this.b.reserve({ kind: 'table', table }), text: '\uFFFC' });
    into.paras.push({});
  }

  /** Deep-copy a repeated table cell, reserving fresh ids for any objects it holds. */
  private cloneCell(cell: TableCell): TableCell {
    const copy = shareCopy(cell);
    const rebind = (runs: TextRun[]) => {
      for (const r of runs) {
        if (r.obj === undefined) continue;
        const orig = this.b.objects[r.obj];
        if (!orig) continue;
        const cloned = shareCopy(orig);
        this.captions.copied(orig, cloned);
        if ('runs' in cloned && Array.isArray(cloned.runs)) rebind(cloned.runs);
        else if (cloned.kind === 'table') {
          for (const row of cloned.table.rows) for (const c of row) rebind(c.runs);
          if (cloned.table.title) rebind(cloned.table.title);
          if (cloned.table.notes) rebind(cloned.table.notes);
        }
        r.obj = this.b.reserve(cloned);
      }
    };
    rebind(copy.runs);
    return copy;
  }

  /** How many objects (pictures, text boxes, nested tables and what they hold) a table cell holds, which a copy of the cell copies. */
  private objectCount(cell: TableCell): number {
    let n = 0;
    const seen = new Set<number>();
    const add = (runs: TextRun[]) => {
      for (const r of runs) {
        if (r.obj === undefined || seen.has(r.obj)) continue;
        seen.add(r.obj);
        const o = this.b.objects[r.obj];
        if (!o) continue;
        n++;
        if ('runs' in o && Array.isArray(o.runs)) add(o.runs);
        else if (o.kind === 'table') {
          for (const row of o.table.rows) for (const c of row) add(c.runs);
          if (o.table.title) add(o.table.title);
          if (o.table.notes) add(o.table.notes);
        }
      }
    };
    add(cell.runs);
    return n;
  }

  /** About how many characters the objects a table cell holds take (a picture its data's), which a copy of the cell copies. */
  private objectWeight(cell: TableCell): number {
    let w = 0;
    const seen = new Set<number>();
    const add = (runs: TextRun[]) => {
      for (const r of runs) {
        if (r.obj === undefined || seen.has(r.obj)) continue;
        seen.add(r.obj);
        const o = this.b.objects[r.obj];
        if (!o) continue;
        w += o.kind === 'picture' ? o.src.length : JSON.stringify(o).length + this.captions.weight(o);
        if ('runs' in o && Array.isArray(o.runs)) add(o.runs);
        else if (o.kind === 'table') {
          for (const row of o.table.rows) for (const c of row) add(c.runs);
          if (o.table.title) add(o.table.title);
          if (o.table.notes) add(o.table.notes);
        }
      }
    };
    add(cell.runs);
    return w;
  }

}

/**
 * A copy of plain data whose objects and arrays are new but whose strings are the same ones: a
 * picture's data, which may be many megabytes, is shared by every copy of a repeated cell, never
 * copied (strings can't be changed, so the copies stay apart).
 */
function shareCopy<T>(v: T, depth = 0): T {
  if (!v || typeof v !== 'object') return v;
  if (depth > 64) return structuredClone(v);
  if (Array.isArray(v)) return v.map((x) => shareCopy(x, depth + 1)) as T;
  if (Object.getPrototypeOf(v) !== Object.prototype) return structuredClone(v);
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) Object.defineProperty(out, k, { value: shareCopy(x, depth + 1), enumerable: true, writable: true, configurable: true });
  return out as T;
}

/** The most text (as characters of their cells' data) all the tables of a document read here hold, every repeated copy counted. */
const MAX_TABLE_TEXT = 64_000_000;
/** The most pictures and other objects the copies a repeated table cell or row makes hold, in all the tables of a document (the text budget counts their data, not how many there are). */
const MAX_TABLE_OBJECTS = 10_000;
/** Said when copies of a repeated cell or row past MAX_TABLE_OBJECTS were left out. */
const LONG_OBJECT_TABLE_NOTE = 'Tables repeating too many pictures or other objects were cut to fewer rows or cells.';
/** Said when table rows past MAX_TABLE_TEXT were left out. */
const LONG_TEXT_TABLE_NOTE = 'Tables holding too much text to open were cut to their first rows.';

/** An element in a text whose own text is not the paragraph's: a note's, a comment's, a deletion's, a phonetic guide's, or a drawing's, as inlineIn leaves them out. */
const NOT_WORDS = (e: Element): boolean => e.namespaceURI === NS.draw || /^(?:note|annotation|frame|deletion|ruby-text)$/.test(e.localName);

/** An element's own text, found without going down level by level, leaving out what a note, annotation, frame or tracked deletion in it holds. */
function bodyText(el: Element, inherited?: string, rawLinks = false): [string, string | undefined][] {
  const out: [string, string | undefined][] = [];
  const todo: [Node, string | undefined][] = [[el, inherited]];
  for (let it = todo.pop(); it; it = todo.pop()) {
    const [n, link] = it;
    if (n.nodeType === 3 || n.nodeType === 4) { out.push([(n.textContent ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' '), link]); continue; }
    if (n.nodeType !== 1) continue;
    const e = n as Element;
    const name = e.localName;
    if (n !== el && NOT_WORDS(e)) continue;
    // (a tab, spaces and a line break, which have no text of their own, as inlineIn reads them)
    if (e.namespaceURI === NS.text) {
      if (name === 'tab') { out.push(['\t', link]); continue; }
      if (name === 's') { out.push([' '.repeat(Math.min(1000, spaceCount(attr(e, 'text', 'c')))), link]); continue; }
      if (name === 'line-break') { out.push(['\n', link]); continue; }
    }
    const here = name === 'a' && e.namespaceURI === NS.text ? linkOfHref(attr(e, 'xlink', 'href'), rawLinks) : link;
    for (let c = n.lastChild; c; c = c.previousSibling) todo.push([c, here]);
  }
  return out;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** A paragraph's borders, one between paragraphs that share them where they aren't joined in one box (style:join-border). */
function bordersOf(p: ParaProps): { border?: ParaBorders } {
  const border = cleanBorders({ top: p.bTop ?? undefined, bottom: p.bBottom ?? undefined, left: p.bLeft ?? undefined, right: p.bRight ?? undefined, ...(p.join === false ? { between: p.bTop ?? p.bBottom ?? undefined } : {}) });
  return border ? { border } : {};
}

/** What a list item's text is made of: a page's end (text:soft-page-break), the number it showed (text:number) and marks of bookmarks and changes can stand before it. */
const ITEM_TEXT = new Set(['p', 'h', 'list', 'numbered-paragraph', 'table', 'section']);
/** A paragraph or heading. */
const isPara = (e: Element): boolean => e.localName === 'p' || e.localName === 'h';
/** What can hold the first paragraph or table of a list, a section or a table of contents, or say that a page ends before it. */
const PAGE_PARTS = new Set(['p', 'h', 'table', 'soft-page-break', 'list', 'list-item', 'list-header', 'numbered-paragraph', 'section', 'index-body', 'index-title', 'table-of-content', 'alphabetical-index', 'illustration-index', 'table-index', 'object-index', 'user-index', 'bibliography']);
/** Whether a paragraph or table starts with the end of a page (text:soft-page-break, ODF 1.3 Part 3, 5.6): before any of its text, or before its first row. */
const startsSoft = (el: Element): boolean => {
  const n = isPara(el) ? el.firstChild : kids(el).find((k) => k.localName !== 'table-column' && k.localName !== 'table-columns' && k.localName !== 'table-header-columns' && k.localName !== 'table-column-group') ?? null;
  return (n as Element | null)?.localName === 'soft-page-break';
};

/**
 * Whether a table of contents is one a live one here can't stand for: that of its chapter only (text:index-scope), one without page numbers, or one with more in it than its lines:
 * a picture or other drawing, a note, a comment, or a bookmark or index entry other than those that begin its first line (contentsPara). It is read as the lines it has.
 */
function partOrMore(toc: Element, source: Element): boolean {
  if (attr(source, 'text', 'index-scope') === 'chapter') return true;
  // (lines with no page numbers: a live one's have them)
  const lines = kids(source).filter((e) => e.localName === 'table-of-content-entry-template');
  if (lines.length && !lines.some((e) => kid(e, 'index-entry-page-number'))) return true;
  const body = kid(toc, 'index-body'), title = kid(body, 'index-title');
  if (!body) return false;
  const first = kid(body, 'p'), leading = new Set<Element>();
  // (before any text of the line, as contentsPara reads them)
  for (let n = first?.firstChild; n && /^(?:bookmark|alphabetical-index-mark)$/.test((n as Element).localName ?? ''); n = n.nextSibling) leading.add(n as Element);
  return Array.from(body.getElementsByTagName('*')).some((e) => (e.namespaceURI === NS.draw || (e.namespaceURI === NS.text && /^(?:bookmark|bookmark-start|note|alphabetical-index-mark(?:-start)?)$/.test(e.localName)) || e.localName === 'annotation')
    && !leading.has(e) && !title?.contains(e));
}

/** A style's key: its family and name (styles of different families may share a name). */
const styleKey = (family: string, name: string): string => `${family}\u0000${name}`;

/** A share of a text size, as Word can hold one (half points and up). */
const shareOf = (size: number, share: number): number => Math.min(MOST_SIZE, Math.max(1, Math.round(size * share * 100) / 100));

/** What a style sets (a switch set off as unset, so it overrides the paragraph style's), leaving out what it doesn't set. */
function cleanText(t: TextProps): rt.RunStyle {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) out[k] = v === false ? undefined : v;
  return out as rt.RunStyle;
}

/** `t`'s settings over `look`'s, and the kind and color of underline all of them give. */
function overText(look: rt.RunStyle, t: TextProps): rt.RunStyle {
  const out = { ...look, ...cleanText(t) } as rt.RunStyle & TextProps, c = out.uColor;
  if (t.sizeOf !== undefined) out.size = shareOf(look.size ?? 12, t.sizeOf);
  delete out.sizeOf;
  if (!out.strike) delete out.dstrike;
  if (out.uStyle === undefined) return out;
  out.ukind = out.underline ? underlineKind(out) : undefined;
  out.ucolor = out.underline && c && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : undefined;
  return out;
}

function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The picture types a document here holds: what a file's frame can show (PNG, JPEG, GIF, SVG, BMP and WebP). */
const PICTURE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/svg+xml', 'image/bmp', 'image/webp']);

/** The sizes a BMP's DIB header can have (OS/2 core 12, 64; Windows 40, 52, 56, 108, 124). */
const DIB_SIZES = new Set([12, 40, 52, 56, 64, 108, 124]);

/** Do these bytes start a BMP file: "BM", a file header ending at the picture's data, and a DIB header of a size that is one's? */
function looksBmp(b: Uint8Array): boolean {
  if (b.length < 26 || b[0] !== 0x42 || b[1] !== 0x4d) return false;
  const dib = b[14] | (b[15] << 8) | (b[16] << 16) | (b[17] << 24);
  return DIB_SIZES.has(dib);
}

/** A picture file's type, from its first bytes (so BMP and WebP are known by them, not only by their names), else from its name. */
function pictureMime(name: string, b?: Uint8Array): string | null {
  const got = sniffPicture(name, b ?? new Uint8Array());
  // ("BM" starts other things: a BMP's header has to fit too)
  if (got === 'image/bmp' && !(b && looksBmp(b))) return null;
  return got && PICTURE_TYPES.has(got) ? got : null;
}

/** The formats of one picture that are tried: LibreOffice writes two. */
const MAX_FORMATS = 4;

/** A picture's own size in points: its pixels at the resolution its file gives, else at 96 an inch; an SVG's own size (CSS pixels, 96 an inch). */
function pictureSizePt(b: Uint8Array, mime: string): { w: number; h: number } | null {
  const px = imageSize(b, mime);
  if (!px || px.w <= 0 || px.h <= 0) return null;
  const dpi = shownDpi(b, mime) ?? { x: 96, y: 96 };
  return { w: (px.w * 72) / dpi.x, h: (px.h * 72) / dpi.y };
}

/** Open an OpenDocument text as a document. */
export function readOdt(bytes: Uint8Array): { doc: DocText; warnings: string[] } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipPackage(bytes);
  } catch (e) {
    throw e instanceof PackageError ? e : new Error('This is not an OpenDocument text (or it is damaged).');
  }
  if (files['META-INF/manifest.xml'] && /encryption-data/.test(strFromU8(files['META-INF/manifest.xml']))) {
    throw new Error('This document is protected with a password. Open it in LibreOffice, take the password off, and save it again.');
  }
  const reader = new OdtReader(files), got = reader.read();
  // (read again with the contents that list more than the headings as their lines: which ones is known only with the whole text read)
  const kept = reader.contentsKept(got.doc);
  return kept.size ? new OdtReader(files, kept).read() : got;
}

// ---------------------------------------------------------------- writing

/** The media type (in the manifest) of each picture file extension written. */
const PICTURE_MEDIA: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', bmp: 'image/bmp', webp: 'image/webp' };

/** Said when a later section's own headers and footers are left out of an OpenDocument file (the first section's go on its master page). */
/** What of a page's setup is in the file, to compare two. */
const samePage = (p: DocText['page']): string => [p.w, p.h, p.left, p.right, p.top, p.bottom].join(' ');
export const ODT_PAGE_NOTE = "A section's own paper size and margins were left out (the whole document uses the first section's): save as .docx to keep them.";
export const ODT_HF_NOTE = "A section's own headers and footers were left out (the whole document uses the first section's): save as .docx to keep them.";

/**
 * Whether a document has text in its headers or footers, or a header or footer of its own. (Page
 * numbers alone, which every new document has, are not said: else every OpenDocument file saved would say so.)
 */
function hasHeaderFooter(hf: HeaderFooter): boolean {
  const zones = (z?: HfZones) => !!z && [...z.header, ...z.footer].some((x) => x.trim());
  return [...hf.header, ...hf.footer].some((x) => x.trim()) || (!!hf.firstPage && zones(hf.first)) || (!!hf.oddEven && zones(hf.even))
    || Object.values(hf.bodies ?? {}).some((b) => !!b && !bodyEmpty(b));
}

/** Said when a picture whose data can't be read is left out of a saved OpenDocument file. */
export const ODT_PICTURE_NOTE = 'Some pictures could not be read and were left out.';
/** Said when a document's tracked changes (in its text, notes, text boxes, table cells, headers or footers) are accepted in a saved OpenDocument file. */
export const ODT_CHANGES_NOTE = 'Tracked changes were accepted in the OpenDocument file (the text is as it will read): save as .docx to keep them.';
/** Said when a text box's shape (Insert > Shapes) or gradient fill is saved as a plain box with one fill color in an OpenDocument file. */
export const ODT_BOX_NOTE = 'Shapes and gradient fills of text boxes were saved as plain boxes with one fill color: save as .docx to keep them.';
/** Said when a table of figures, index, table of authorities or empty table of contents is left out of a saved OpenDocument file (they aren't written as ODF's own indexes yet). */
export const ODT_TABLES_NOTE = 'Tables of figures, indexes, tables of authorities and tables of contents with no headings were left out: save as .docx to keep them.';
/** Said when an index entry's cross-reference, or its bold or italic page number, is left out of a saved OpenDocument file (its index marks have neither). */
export const ODT_ENTRY_NOTE = 'Index entries that refer to another entry ("See…"), and bold or italic page numbers of index entries, were left out: save as .docx to keep them.';
/** The page number a section break starts at (0 or more), where it begins a page and gives one. */
const pageRestart = (s: ParaStyle['section']): number | undefined => (s?.restart !== undefined && Number.isFinite(s.restart) && s.kind !== 'continuous' ? Math.max(0, Math.min(MAX_START, Math.round(s.restart))) : undefined);
/** Said when anything else can't be put in a saved OpenDocument file (a drawing that couldn't be made a picture, a table inside a table cell...). */
export const ODT_LEFT_OUT_NOTE = 'Some objects could not be saved in the OpenDocument file and were left out: save as .docx to keep them.';

export interface OdtDeps {
  /** A picture with its Picture Format effects worked in (Crop to Shape, Remove Background, recolor...), as PNG; null when it can't be made. */
  effectsPicture?(p: { src: string; fx?: PictureFx; crop?: { l: number; t: number; r: number; b: number }; px?: { w: number; h: number } }): Promise<Uint8Array | null>;
  /** A drawing's picture: PNG bytes and its size in points. */
  picture?(contents: Contents, style: DocStyle, frame?: { x: number; y: number; w: number; h: number }, want?: PictureWant): Promise<{ png: Uint8Array; w: number; h: number } | null>;
  /** The part of a cropped picture left, as PNG (turned and flipped as shown, with `turn`); without it (or when it fails) a cropped picture is left out, never saved whole. */
  cropPicture?(bytes: Uint8Array, mime: string, crop: { l: number; t: number; r: number; b: number }, turn?: { rot: number; flipH: boolean; flipV: boolean } | null, shown?: { w: number; h: number }): Promise<Uint8Array | null>;
  /** A picture Word and older versions of LibreOffice can't show (WebP) as PNG; null when it can't be read (it is then saved as it is). */
  pictureToPng?(bytes: Uint8Array, mime: string): Promise<Uint8Array | null>;
  /** An SVG picture as PNG, of this many pixels: a cropped SVG picture is drawn as PNG before it is cut down. */
  svgToPng?(svg: string, w: number, h: number): Promise<Uint8Array>;
  /** How each paragraph's page is labelled, and how many pages the text has, as laid out here (what a page count field shows in the saved file; 1 when not laid out). */
  pages?: string[];
  /** The pages of table rows and text boxes as laid out here, for a page reference to a bookmark in one. */
  innerPages?: InnerPages;
  pageCount?: number;
  /** Told what was left out of the file (each note once), to say so when it is saved. */
  warn?(note: string): void;
}

// (characters XML 1.0 can't hold are dropped, as in the Office files)
const esc = xml;
const pt = (v: number) => `${Math.round(v * 100) / 100}pt`;

/** Text as ODF writes it: runs of spaces as text:s, tabs as text:tab, Word's line break (U+000B) as text:line-break. */
function odText(t: string): string {
  return t.split('\u000B').map((part) => esc(part).replace(/\t/g, '<text:tab/>').replace(/ {2,}/g, (m) => ` <text:s text:c="${m.length - 1}"/>`).replace(/^ /, '<text:s/>')).join('<text:line-break/>');
}

/**
 * The lists open while paragraphs are written, outermost first (a deeper level is a list inside the item
 * above, each with an item open), and the number each open level has shown, as the file counts them: one
 * more than the item before it, from 1 in a list of its own. An item whose number is another gets it as
 * text:start-value (ODF 1.3 Part 3, 5.3.3 text:list-item). `info` is each paragraph's number as the
 * program counts it.
 */
class ListState {
  private open: { kind: ParaStyle['list']; style: string }[] = [];
  /** What each open list has open: an item, or a header (no number or bullet). */
  private items: ('list-item' | 'list-header')[] = [];
  private nat: (number | undefined)[] = [];
  /** The lists open where a section of the text began, which go on in it. */
  private held: { open: ListState['open']; nat: ListState['nat'] } | null = null;
  /** `styleOfList`: the list style a list paragraph's bullet or numbering is in. */
  constructor(private info: ListInfo[], private styleOfList: (ps: ParaStyle) => string) {}

  private closeTo(depth: number): string {
    let out = '';
    while (this.open.length > depth) { out += `</text:${this.items.pop()}></text:list>`; this.open.pop(); }
    this.nat.length = Math.min(this.nat.length, this.open.length);
    return out;
  }

  /** Every list closed. */
  close(): string { this.held = null; return this.closeTo(0); }

  /** Every list closed at the start of a section, which no list can go across: they go on after it (enter). */
  pause(): string {
    const held = { open: this.open.slice(), nat: this.nat.slice() }, out = this.close();
    this.held = held;
    return out;
  }

  /** What goes before paragraph `p` (`ps`): lists closed, and lists and items opened for it. */
  enter(ps: ParaStyle, p: number): string {
    if (!ps.list) return this.close();
    const { open, nat } = this;
    const depth = Math.max(0, Math.min(8, ps.level ?? 0)) + 1;
    let out = this.closeTo(depth);
    const held = this.held;
    this.held = null;
    // a list of another kind at this level starts a new list there
    // (or of another bullet or numbering; a line that goes on in the item above has none of its own to tell by)
    const style = this.styleOfList(ps), at = open[depth - 1];
    if (at && (at.kind !== ps.list || (!ps.cont && at.style !== style))) out += this.closeTo(depth - 1);
    // (the number this item shows, when it isn't the one counting from the item before gives it; from 0 to 32767)
    const given = ps.list === 'number' && !ps.cont ? this.info[p]?.n : undefined;
    const shown = given !== undefined && Number.isFinite(given) ? Math.max(0, Math.min(MAX_START, Math.round(given))) : undefined;
    const natural = nat[depth - 1] === undefined ? 1 : nat[depth - 1]! + 1;
    const item = shown !== undefined && shown !== natural ? `<text:list-item text:start-value="${shown}">` : '<text:list-item>';
    // a line that goes on in the item above (cont) stays in that item; with that item closed (a table
    // between them, which a list can't hold) it is in a list header, which has no number or bullet (ODF 1.3 Part 3, 5.3.4)
    if (open.length === depth && !ps.cont) { out += `</text:${this.items.pop()}>${item}`; this.items.push('list-item'); }
    while (open.length < depth) {
      // (a level above the item's that was open before a section goes on with its number, for 2.1 under it: text:continue-numbering, ODF 1.3 Part 3, 5.3.1)
      const at = open.length, on = at < depth - 1 ? held?.open[at] : undefined;
      const k = at === depth - 1 ? { kind: ps.list, style } : on ?? open[at - 1] ?? { kind: ps.list, style };
      if (on) nat[at] = held!.nat[at];
      out += `<text:list text:style-name="${k.style}"${on ? ' text:continue-numbering="true"' : ''}>${open.length < depth - 1 ? '<text:list-item>' : ps.cont ? '<text:list-header>' : item}`;
      this.items.push(open.length === depth - 1 && ps.cont ? 'list-header' : 'list-item');
      open.push(k);
    }
    if (!ps.cont) { nat.length = depth - 1; if (shown !== undefined) nat[depth - 1] = shown; }
    return out;
  }
}

/** A floating frame's style: its wrap, where it is placed from, and the room round it (ODF 1.3 Part 3, 20.393 style:wrap, 20.299 style:horizontal-pos, 20.300 style:horizontal-rel, 20.397 and 20.398 for the vertical ones). */
function placeProps(f: Float): string[] {
  const g = floatGaps(f);
  const len = (v: number) => pt(boxLen(v, 0, 0));
  return [
    // (text on both sides: parallel; on one side only: that side; not said, the wider one: biggest)
    `style:wrap="${f.wrap === 'square' ? (f.side === 'left' || f.side === 'right' ? f.side : f.side === 'bothSides' ? 'parallel' : 'biggest') : f.wrap === 'topBottom' ? 'none' : 'run-through'}"`,
    ...(f.wrap === 'behind' ? ['style:run-through="background"'] : f.wrap === 'front' ? ['style:run-through="foreground"'] : []),
    `style:horizontal-pos="${f.align ?? 'from-left'}"`, `style:horizontal-rel="${f.xFrom === 'page' ? 'page' : 'page-content'}"`,
    'style:vertical-pos="from-top"', `style:vertical-rel="${f.yFrom === 'page' ? 'page' : f.yFrom === 'margin' ? 'page-content' : 'paragraph'}"`,
    `fo:margin-left="${len(g.l)}" fo:margin-right="${len(g.r)}" fo:margin-top="${len(g.t)}" fo:margin-bottom="${len(g.b)}"`,
  ];
}
/** How far down from where it is measured a figure is placed (points): ink and drawings on a page with no text of its own are so many page heights down, so a long way is allowed; a damaged file's farther still is kept near, and its NaN is 0. */
const DOWN_MAX = BOX_MAX * 1000;
const downLen = (v: number | null | undefined): number => (typeof v === 'number' && Math.abs(v) <= DOWN_MAX ? v : boxLen(v, -BOX_MAX, 0));
/**
 * A picture placed past its page's bottom that isn't on a page further on (Float.past), as a Word file can have it: at the
 * bottom of its page, where it is shown here and in Word. As it is, it would be read back as one that is further on.
 */
const onOwnPage = (f: Float, h: number, pageH: number): Float => (!f.past && f.yFrom === 'page' && (f.wrap === 'front' || f.wrap === 'behind') && f.y >= pageH ? { ...f, y: Math.max(0, pageH - h) } : f);
/** A floating frame's own attributes: anchored to its paragraph, at its place. */
const placeAttrs = (f: Float): string => `text:anchor-type="paragraph" svg:x="${pt(boxLen(f.x, -BOX_MAX, 0))}" svg:y="${pt(downLen(f.y))}"`;

/** Paragraphs in one box with a line between them but none above or below it, which ODF has no border for: the line above each one after the first. */
const linesBetween = (paras: ParaStyle[]): ParaStyle[] => paras.map((p, i) => {
  const b = cleanBorders(p.border);
  return b?.between && !b.top && !b.bottom && !p.soft && joinsBox(paras, i) ? { ...p, border: { ...b, top: b.between } } : p;
});

/** How far each list level is further in than the one above, and its number or bullet hangs (points). */
const LIST_STEP = 18;
/** The last list level there is here (0 the first). */
const LAST_LEVEL = 8;

/** A numbered level's label as ODF has it: what goes before and after its number, and how many levels' numbers it shows, with dots between them. */
function levelLabel(l: SchemeLevel, level: number, levels: readonly SchemeLevel[] = []): { before: string; after: string; shown: number; fmt: string } {
  const at = [...l.text.matchAll(/%(\d)/g)];
  // (a label with no number in it: only its text)
  if (!at.length) return { before: l.text, after: '', shown: 1, fmt: '' };
  // (a level above with no number of its own is passed over, with its dot, as it shows nothing: 1.1 of the first and third levels)
  const numbers = (n: number) => Array.from({ length: n }, (_, k) => level - n + 1 + k).filter((k) => k === level || !levels[k - 1] || /%\d/.test(levels[k - 1].text) || l.text.includes(`%${k}`)).map((k) => `%${k}`).join('.');
  let shown = 1;
  for (let n = 2; n <= level && l.text.includes(numbers(n)); n++) if (numbers(n) !== numbers(shown)) shown = n;
  const mid = numbers(shown);
  const i = l.text.indexOf(mid);
  // (other levels' numbers written otherwise, "1-2", have no place in ODF 1.3: the level's own number is kept, without what joined it to them, but words)
  const words = (parts: string[], keep: number) => parts.filter((p, i) => i === keep || /[\p{L}\p{N}]/u.test(p)).join('');
  const [before, after] = i >= 0 ? [l.text.slice(0, i), l.text.slice(i + mid.length)] : [l.text.slice(0, at[0].index), l.text.slice(at[at.length - 1].index + 2)];
  const lead = before.split(/%\d/), tail = after.split(/%\d/);
  return { before: words(lead, 0), after: words(tail, tail.length - 1), shown, fmt: NUM_FORMAT_OF[l.fmt] };
}

/**
 * A numbered level's label with the levels it shows by their numbers, as LibreOffice writes it beside ODF's own ("%1%.%3%)"), where a level
 * above it shows only words: how many levels are shown (text:display-levels) doesn't tell whether that one is counted.
 */
function levelFormat(l: SchemeLevel, level: number, levels: readonly SchemeLevel[]): string {
  const at = [...l.text.matchAll(/%\d/g)];
  // (nor where they are parted by other signs than dots, 1-2)
  const dotted = at.every((m, k) => !k || l.text.slice(at[k - 1].index + 2, m.index) === '.');
  if (!at.length || (dotted && !levels.slice(0, level - 1).some((x) => x.text && !/%\d/.test(x.text)))) return '';
  return ` loext:num-list-format="${esc(l.text.replace(/%(\d)/g, '%$1%'))}"`;
}

/** The nine levels of a list numbered as one of PowerPoint's types (ParaStyle.numType). */
function numTypeLevels(type: string): SchemeLevel[] {
  const fmt: NumFormat = type.startsWith('alphaLc') ? 'lowerLetter' : type.startsWith('alphaUc') ? 'upperLetter' : type.startsWith('romanLc') ? 'lowerRoman' : type.startsWith('romanUc') ? 'upperRoman' : 'decimal';
  return Array.from({ length: 9 }, (_, i) => ({ fmt, text: type.endsWith('ParenBoth') ? `(%${i + 1})` : type.endsWith('ParenR') ? `%${i + 1})` : type.endsWith('Plain') ? `%${i + 1}` : `%${i + 1}.` }));
}

class OdtWriter {
  /** The parts of a run in formula style (formulaPartsOf), for the texts of this file. */
  private formulaParts = rt.formulaPartsOf();
  /** The list styles used, by the numbering scheme (n) or bullet (b) they have: the usual ones and the text's own. */
  private listStyles = new Map<string, string>([['n', 'Numbering'], ['b', 'Bullets']]);

  /** The name of the list style with a list paragraph's bullet or numbering. */
  private listStyle = (ps: ParaStyle): string => {
    const key = ps.list === 'number' ? (ps.numType && autoNumLabel(ps.numType, 1) !== null ? `t${ps.numType}` : `n${schemeOf(ps.scheme).id}`) : `b${ps.bullet ?? ''}`;
    let name = this.listStyles.get(key);
    if (!name) { name = `${ps.list === 'number' ? 'Numbering' : 'Bullets'}_${this.listStyles.size}`; this.listStyles.set(key, name); }
    return name;
  };

  /** The list styles as styles.xml has them (text:list-style, ODF 1.3 Part 3, 16.31), nine levels each. */
  private listStylesXml(): string {
    let out = '';
    for (const [key, name] of this.listStyles) {
      const rest = key.slice(1);
      out += `<text:list-style style:name="${name}">`;
      for (let i = 0; i < 9; i++) {
        const left = pt(LIST_STEP * (i + 1));
        const place = `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${left}" fo:text-indent="${pt(-LIST_STEP)}" fo:margin-left="${left}"/></style:list-level-properties>`;
        if (key[0] === 'b') { out += `<text:list-level-style-bullet text:level="${i + 1}" text:bullet-char="${esc([...rest][0] ?? defaultBullet(i))}"${[...rest].length > 1 ? ` style:num-suffix="${esc([...rest].slice(1).join(''))}" loext:num-list-format="${esc(rest)}"` : ''}>${place}</text:list-level-style-bullet>`; continue; }
        const all = key[0] === 't' ? [] : schemeOf(rest).levels, own = all[i] ?? numTypeLevels(rest)[i], l = levelLabel(own, i + 1, all);
        out += `<text:list-level-style-number text:level="${i + 1}"${l.before ? ` style:num-prefix="${esc(l.before)}"` : ''}${l.after ? ` style:num-suffix="${esc(l.after)}"` : ''} style:num-format="${l.fmt}"${/a/i.test(l.fmt) ? LETTER_SYNC : ''}${l.shown > 1 ? ` text:display-levels="${l.shown}"` : ''}${levelFormat(own, i + 1, all)}>${place}</text:list-level-style-number>`;
      }
      out += '</text:list-style>';
    }
    return out;
  }

  /** How many live caption numbers each sequence has so far. */
  private sequences = new Map<string, number>();
  private tocDepth = 0;

  /** A document's contents as OpenDocument's own index, which LibreOffice updates: its settings, and its lines as they are here now. */
  private contentsXml(o: Extract<DocObject, { kind: 'toc' }>, entries: ReturnType<typeof tocEntries>, ps: ParaStyle): string {
    const levels = Math.max(1, Math.min(3, Math.round(o.levels)));
    this.tocDepth = Math.max(this.tocDepth, levels);
    let source = `<text:table-of-content-source text:outline-level="${levels}" text:use-index-marks="false">`;
    for (let n = 1; n <= levels; n++) source += `<text:table-of-content-entry-template text:outline-level="${n}" text:style-name="Contents_20_${n}">${o.noLinks ? '' : '<text:index-entry-link-start/>'}<text:index-entry-chapter/><text:index-entry-text/><text:index-entry-tab-stop style:type="right" style:leader-char="."/><text:index-entry-page-number/>${o.noLinks ? '' : '<text:index-entry-link-end/>'}</text:table-of-content-entry-template>`;
    const start = this.bookmarksXml(ps);
    // (a page begun by the contents is begun by its first line)
    const brk = ps.pageBreak || ps.colBreak || (ps.section && ps.section.kind !== 'continuous');
    const styleAt = (e: { level: number }, i: number) => {
      const level = Math.min(levels, e.level), name = `Contents_20_${level}`;
      return !i && brk ? this.paraStyle({ pageBreak: ps.pageBreak, colBreak: ps.colBreak, section: ps.section, indent: (level - 1) * TOC_INDENT }, name) : name;
    };
    const lines = entries.map((e, i) => `<text:p text:style-name="${styleAt(e, i)}">${i ? '' : start}${odText(e.num ? `${e.num} ` : '')}${(e.runs ?? [{ text: e.text }]).map((r) => this.span(r)).join('')}<text:tab/>${odText(this.pageOf?.(e.para) ?? '')}</text:p>`);
    return `<text:table-of-content text:name="Contents${++this.contents}">${source}</text:table-of-content-source><text:index-body>${lines.join('')}</text:index-body></text:table-of-content>`;
  }
  private contents = 0;

  /** The declarations of the sequences the caption numbers count in, before the text (ODF 1.3 Part 3). */
  private get sequenceDecls(): string {
    return this.sequences.size ? `<text:sequence-decls>${[...this.sequences.keys()].map((n) => `<text:sequence-decl text:display-outline-level="0" text:name="${n}"/>`).join('')}</text:sequence-decls>` : '';
  }

  /** What the fields' look-ups work out from the whole text, once for all of a header's or footer's fields. */
  private fieldCache: { marks?: Map<string, number>; texts?: string[]; cells?: Map<string, string> } = {};
  /** The bookmark names written so far: a name is in the file once (ODF 1.3 Part 3, 6.2.1: text:name of text:bookmark names it, so two with one name would be one). */
  private markNames = new Set<string>();

  /**
   * A paragraph's bookmarks (ParaStyle.marks), where links to them (#name) go: text:bookmark at its start (ODF 1.3 Part 3, 6.2.1);
   * a name already written, or empty, is left out. A name is the same whatever its case (Word's bookmark names are not case-sensitive,
   * as the RTF writer's marksWritten has them), so Report and report are one.
   */
  private bookmarksXml(ps: ParaStyle): string {
    let out = '';
    // (its index entries go there too: a point, with no text of its own)
    // (OpenDocument's have no "See ..." and no bold or italic page number: an entry that only says where to look is left out, as it would list a page)
    if (ps.xe?.some((x) => x.see || x.bold || x.italic)) this.deps.warn?.(ODT_ENTRY_NOTE);
    for (const x of ps.xe ?? []) if (x.main && !x.see) out += `<text:alphabetical-index-mark text:string-value="${esc(x.sub || x.main)}"${x.sub ? ` text:key1="${esc(x.main)}"` : ''}/>`;
    for (const m of ps.marks ?? []) {
      const key = m.toLowerCase();
      if (!m || this.markNames.has(key)) continue;
      this.markNames.add(key);
      out += `<text:bookmark text:name="${esc(m)}"/>`;
    }
    return out;
  }

  private autoText = new Map<string, string>();
  private autoPara = new Map<string, string>();
  private fonts = new Set<string>();
  private pictures: Record<string, Uint8Array> = {};
  private pictureFiles = new MediaFiles();
  /** The text boxes' frame styles (family graphic), by what they set. */
  private autoGraphic = new Map<string, string>();
  private fields: Map<number, string>;
  private frame = 0;
  /** Each floating figure's draw:z-index, from back to front, above the figures in the line of text. */
  private zOf: Map<number, number>;
  /** Text boxes written with no name of their own. */
  private boxes = 0;
  /** The frames' names so far (draw:name), each its own. */
  private names = new Set<string>();

  /** How many pages the text has as laid out: what a header's or footer's page count shows (1 when not laid out). */
  private pageTotal = 1;

  constructor(private t: DocText, private deps: OdtDeps, refs?: Map<number, string>) {
    this.pageTotal = pageTotalOf(deps.pages, deps.pageCount) ?? 1;
    this.fields = fieldTexts(t, this.pageOf, this.pageTotal);
    for (const [id, s] of refs ?? []) this.fields.set(id, s);
    const count = Object.keys(t.objects).length;
    this.zOf = new Map(stackOrder(t).map((id, i) => [id, count + 1 + i]));
  }

  /** The page each paragraph is on as laid out here (what a PAGEREF shows in the saved file); none when not laid out. */
  private get pageOf(): PageOf | undefined {
    const pages = this.deps.pages;
    return pages ? pageOfPlace(pages, this.deps.innerPages) : undefined;
  }

  /** The named style (as this file has it) of the paragraph whose text is being written: what a run says nothing of is taken from it. */
  private under: NamedStyle | null = null;

  /** Text written inside a paragraph whose named style in the file is `parent`. */
  private async inStyle(parent: string, write: () => Promise<string>): Promise<string> {
    const was = this.under;
    const h = /^Heading_20_(\d)$/.exec(parent);
    const s = this.t.styles;
    // (a table's title and notes are in styles of no look; the rest are Normal, or based on it)
    this.under = parent === TITLE_STYLE || parent === NOTES_STYLE ? null : (h ? s[headingId(Number(h[1]))] : parent === 'Title' || parent === 'Caption' ? s[parent] : undefined) ?? styleOf(this.t, {});
    try { return await write(); } finally { this.under = was; }
  }

  private textStyle(r: TextRun): string | null {
    const p: string[] = [];
    const u = this.under;
    if (r.font) { this.fonts.add(r.font); p.push(`style:font-name="${esc(r.font)}"`); }
    if (r.size) p.push(`fo:font-size="${pt(r.size)}"`);
    // (bold, italic and a color the paragraph's style has and the text doesn't are set back: left out, they would be taken from the style)
    if (r.bold) p.push('fo:font-weight="bold"'); else if (u?.bold) p.push('fo:font-weight="normal"');
    if (r.italic) p.push('fo:font-style="italic"'); else if (u?.italic) p.push('fo:font-style="normal"');
    if (r.underline) {
      const k = r.ukind && Object.hasOwn(ODF_UNDERLINES, r.ukind) ? ODF_UNDERLINES[r.ukind] : undefined;
      p.push(`style:text-underline-style="${k?.style ?? 'solid'}"${k?.double ? ' style:text-underline-type="double"' : ''} style:text-underline-width="${k?.bold ? 'bold' : 'auto'}" style:text-underline-color="${r.ucolor && /^#[0-9a-f]{6}$/i.test(r.ucolor) ? r.ucolor.toLowerCase() : 'font-color'}"${k?.words ? ' style:text-underline-mode="skip-white-space"' : ''}`);
    }
    if (r.strike) p.push(`style:text-line-through-style="solid"${r.dstrike ? ' style:text-line-through-type="double"' : ''}`);
    if (r.sub) p.push('style:text-position="sub 58%"');
    if (r.sup) p.push('style:text-position="super 58%"');
    if (r.color) p.push(`fo:color="${esc(r.color)}"`); else if (u?.color) p.push('style:use-window-font-color="true"');
    if (r.highlight) p.push(`fo:background-color="${esc(r.highlight)}"`);
    if (r.smallCaps) p.push('fo:font-variant="small-caps"');
    if (r.allCaps) p.push('fo:text-transform="uppercase"');
    if (!p.length) return null;
    const key = p.join(' ');
    let name = this.autoText.get(key);
    if (!name) { name = `${this.prefix}T${this.autoText.size + 1}`; this.autoText.set(key, name); }
    return name;
  }

  private paraStyle(ps: ParaStyle, parent: string): string {
    const p: string[] = [];
    // (a setting a paragraph doesn't hold is left, 0, single or off, whatever its style has, as docx-write.ts takes it)
    // (a right-to-left paragraph's left is its start, at the right: written by the side of the page, as LibreOffice takes start and end for left and right)
    const start = ps.rtl ? 'right' : 'start', end = ps.rtl ? 'left' : 'end';
    p.push(`fo:text-align="${ps.align === 'center' ? 'center' : ps.align === 'right' ? end : ps.align === 'justify' ? 'justify' : start}"`);
    p.push(`fo:margin-top="${pt(ps.spaceBefore ?? 0)}" fo:margin-bottom="${pt(ps.spaceAfter ?? 0)}"`);
    // borders (fo:border-top and the rest, ODF 1.3 Part 3, 20.183 on): their room is inside the margins there, and outside the indents here
    const b = cleanBorders(ps.border) ?? {};
    const beside = (l: BorderLine | undefined) => (l ? BORDER_SPACE.x + (l.style === 'double' ? 3 : 1) * l.w : 0);
    // (left there is the start of a right-to-left paragraph, at the right of the page, as LibreOffice takes it; its borders are where they are on the page)
    const [bStart, bEnd] = ps.rtl ? [b.right, b.left] : [b.left, b.right];
    const li = (ps.indent ?? 0) - beside(bStart), right = (ps.indentRight ?? 0) - beside(bEnd);
    // (a list's paragraph is where its level puts it, further in by its own indent)
    const step = LIST_STEP * (Math.max(0, Math.min(8, ps.level ?? 0)) + 1);
    if (ps.list) {
      if (ps.indent) p.push(`fo:margin-left="${pt(step + ps.indent)}" fo:text-indent="${pt(ps.cont ? 0 : -LIST_STEP)}"`);
      if (right) p.push(`fo:margin-right="${pt(right)}"`);
    } else if (li || ps.firstLine || right) p.push(`fo:margin-left="${pt(li)}" fo:margin-right="${pt(right)}" fo:text-indent="${pt(ps.firstLine ?? 0)}"`);
    if (ps.linePt && ps.linePt > 0) p.push(ps.lineRule === 'exact' ? `fo:line-height="${pt(ps.linePt)}"` : `style:line-height-at-least="${pt(ps.linePt)}"`);
    else p.push(`fo:line-height="${Math.round((ps.line ?? 1) * 100)}%"`);
    // (page numbers start again only on a page of its own, begun by a style that names its master page: ODF 1.3 Part 3)
    const sect = this.prefix ? undefined : ps.section, restart = pageRestart(sect);
    if (restart !== undefined) p.push(`style:page-number="${restart}"`);
    else if (ps.pageBreak || (sect && sect.kind !== 'continuous')) p.push('fo:break-before="page"');
    else if (ps.colBreak && !this.prefix) p.push('fo:break-before="column"');
    if (ps.keepNext) p.push('fo:keep-with-next="always"');
    if (ps.keepLines) p.push('fo:keep-together="always"');
    if (ps.rtl) p.push('style:writing-mode="rl-tb"');
    if (ps.shade && /^#[0-9a-f]{6}$/i.test(ps.shade)) p.push(`fo:background-color="${ps.shade.toLowerCase()}"`);
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      const l = b[side];
      if (!l) continue;
      const w = pt(l.w), color = /^#[0-9a-f]{6}$/i.test(l.color) ? l.color.toLowerCase() : '#000000';
      p.push(`fo:border-${side}="${l.style === 'double' ? pt(3 * l.w) : w} ${{ single: 'solid', double: 'double', dotted: 'dotted', dashed: 'dashed', none: 'none' }[l.style]} ${color}" fo:padding-${side}="${pt(side === 'left' || side === 'right' ? BORDER_SPACE.x : BORDER_SPACE.y)}"`);
      if (l.style === 'double') p.push(`style:border-line-width-${side}="${w} ${w} ${w}"`);
    }
    // (a line between paragraphs that share a box: each has its own box, style:join-border)
    if (b.between && (b.top || b.bottom)) p.push('style:join-border="false"');
    // tab stops (style:tab-stops, ODF 1.3 Part 3, 17.7), from the paragraph's indent, with their leaders
    const from = ps.list ? step + (ps.indent ?? 0) : ps.indent ?? 0;
    const tabs = ps.tabs?.length ? `<style:tab-stops>${ps.tabs.map((tb) => `<style:tab-stop style:position="${pt(tb.pos - from)}"${tb.kind === 'center' ? ' style:type="center"' : tb.kind === 'right' ? ' style:type="right"' : tb.kind === 'decimal' ? ' style:type="char" style:char="."' : ''}${tb.leader ? ` style:leader-style="${{ dot: 'dotted', hyphen: 'dash', underscore: 'solid' }[tb.leader]}" style:leader-text="${{ dot: '.', hyphen: '-', underscore: '_' }[tb.leader]}"` : ''}/>`).join('')}</style:tab-stops>` : '';
    const key = `${parent}|${p.join(' ')}${tabs ? `\u0000${tabs}` : ''}`;
    let name = this.autoPara.get(key);
    if (!name) { name = `${this.prefix}P${this.autoPara.size + 1}`; this.autoPara.set(key, name); }
    return name;
  }

  private async runs(rs: TextRun[]): Promise<string> {
    let out = '';
    for (const r of rs) {
      if (r.obj !== undefined) { out += await this.object(r); continue; }
      if (!r.text) continue;
      if (r.formula && !r.sub && !r.sup) { for (const part of this.formulaParts(rs, r)) out += this.span({ ...r, formula: undefined, sub: part.pos === 'sub' || undefined, sup: part.pos === 'sup' || undefined, text: part.text }); continue; }
      out += this.span(r);
    }
    return out;
  }

  private span(r: TextRun): string {
    const name = this.textStyle(r);
    const body = odText(r.text);
    const inner = name ? `<text:span text:style-name="${name}">${body}</text:span>` : body;
    return r.link ? `<text:a xlink:type="simple" xlink:href="${esc(odfHref(r.link))}">${inner}</text:a>` : inner;
  }

  /** The caption numbers written live, by their objects. */
  private liveSeqs = new Set<number>();

  /**
   * A caption's number (text:sequence, ODF 1.3 Part 3, 7.4) or a reference to one (text:sequence-ref) as a live field with the text it shows; null when it is written
   * as its text. A number is live when it is the one a program that counts the live ones written before it would show; a reference can come before its number
   * is written, so it is written live here and as its text once all are known (settledRefs).
   */
  private captionField(id: number, shown: string): string | null {
    if (this.prefix) return null;
    const o = this.t.objects[id];
    if (o?.kind === 'seq') {
      const n = (this.sequences.get(o.name) ?? 0) + 1;
      if (o.switches || o.hidden || !SEQ_NAME.test(o.name) || shown !== String(n)) return null;
      this.sequences.set(o.name, n);
      this.liveSeqs.add(id);
      return `<text:sequence text:name="${o.name}" text:ref-name="seq${id}" text:formula="ooow:${o.name}+1" style:num-format="1">${n}</text:sequence>`;
    }
    const to = o?.kind === 'ref' ? this.t.objects[o.target] : undefined;
    if (o?.kind !== 'ref' || to?.kind !== 'seq' || !shown.trim()) return null;
    // (a compound's number is shown alone, a figure's or table's with its label)
    return `<text:sequence-ref text:ref-name="seq${o.target}" text:reference-format="${to.name === COMPOUND ? 'value' : 'category-and-value'}">${esc(shown)}</text:sequence-ref>`;
  }

  /** The text written, with each reference to a caption number that was not written live as its text. */
  private settledRefs(body: string): string {
    return body.replace(/<text:sequence-ref text:ref-name="seq(\d+)" [^<>]*>([^<]*)<\/text:sequence-ref>/g, (all, id: string, shown: string) => (this.liveSeqs.has(Number(id)) ? all : shown));
  }

  private async object(r: TextRun): Promise<string> {
    const o = this.t.objects[r.obj!];
    if (!o) return '';
    const z = this.zOf.get(r.obj!);
    // (a caption number that is shown as nothing is written as nothing: its count is in the numbers written after it, and a zero width space would be text)
    if (o.kind === 'seq' && o.hidden) return '';
    // (a header's page number made for the writing has no text worked out: the first page's)
    // (and any other field in a header or footer: what it shows on the first page, as a body's fields show theirs)
    const shown = this.fields.get(r.obj!) ?? (o.kind === 'field' ? hfFieldText(o, this.t, '1', this.pageTotal, this.pageOf, this.fieldCache, 0, this.fields) : undefined);
    // (the words that stand for an embedded part not shown here, which only a Word file can hold)
    if (chunkKey(o)) this.deps.warn?.(chunkLostNote(this.t, o));
    if (shown !== undefined && o.kind !== 'note') {
      // the page number and the number of pages stay live fields (text:page-number, text:page-count: ODF 1.3 Part 3, 7.7), with
      // what they show where saved (the first page: the pages aren't laid out here) as their text
      if (o.kind === 'field' && (o.code === 'page' || o.code === 'numpages')) {
        const name = this.textStyle(r);
        // (in the document's page number format, when it isn't 1, 2, 3: style:num-format, as the cached number is shown)
        // (one from Word with a format of its own, PAGE \* roman: in that)
        const doc = this.t.numFormat && this.t.numFormat !== 'decimal' ? this.t.numFormat : null;
        // (1, 2, 3 of its own among i, ii, iii is shown as the document's: pageNumberAs)
        const own = o.instr ? pageSwitchFormat(o.instr) : undefined;
        const fmt = own && own !== 'decimal' ? own : doc;
        const numFmt = fmt ? ` style:num-format="${NUM_FORMAT_OF[fmt]}"${/a/i.test(NUM_FORMAT_OF[fmt]) ? LETTER_SYNC : ''}` : '';
        const text = fmt && /^\d+$/.test(shown) ? formatNumber(Number(shown), fmt) : shown;
        const tag = o.code === 'page' ? 'page-number' : 'page-count';
        const field = `<text:${tag}${o.code === 'page' ? ' text:select-page="current"' : ''}${numFmt}>${esc(text)}</text:${tag}>`;
        const inner = name ? `<text:span text:style-name="${name}">${field}</text:span>` : field;
        return r.link ? `<text:a xlink:type="simple" xlink:href="${esc(odfHref(r.link))}">${inner}</text:a>` : inner;
      }
      const caption = this.captionField(r.obj!, shown);
      if (caption) {
        const name = this.textStyle(r);
        const inner = name ? `<text:span text:style-name="${name}">${caption}</text:span>` : caption;
        return r.link ? `<text:a xlink:type="simple" xlink:href="${esc(odfHref(r.link))}">${inner}</text:a>` : inner;
      }
      return this.span({ ...r, obj: undefined, text: shown });
    }
    if (o.kind === 'note') {
      const paras = splitParagraphs(o.runs);
      const body = await this.paragraphs(paras, fitParas(o.paras, paras.length), o.end ? 'Endnote' : 'Footnote');
      return `<text:note text:id="ftn${r.obj}" text:note-class="${o.end ? 'endnote' : 'footnote'}"><text:note-citation${o.mark ? ` text:label="${esc(o.mark)}">${esc(o.mark)}</text:note-citation>` : '/>'}<text:note-body>${body}</text:note-body></text:note>`;
    }
    if (o.kind === 'picture') {
      const float = o.float && onOwnPage(o.float, o.h * pictureScale(o.scale), this.t.page.h);
      // base64 or not, with or without parameters such as ;charset=utf-8 (a failed PDF page's stand-in has both)
      let got: { mime: string; bytes: Uint8Array };
      // (a chart's picture drawn from its data now, not the one kept with it, which is old once the chart was changed another way)
      // (drawn at the size it is placed at, so its text is the size it is shown)
      // (and drawn whole into its box, as on the page: a crop or settings left on it are not worked into the new picture)
      const now = o.chart ? { ...o, ...chartPictureAs(o.chart, o.w * pictureScale(o.scale), o.h * pictureScale(o.scale), o.src) } : o;
      const shown = await shownSrc(now, this.deps);
      if (shown === null) return '';
      const crop = now.crop;
      try { got = fromDataUrl(shown.src); } catch { this.deps.warn?.(ODT_PICTURE_NOTE); return ''; }
      // (by its usual name: image/pjpeg is a JPEG, image/x-ms-bmp a BMP)
      const mime = canonicalPicture(got.mime);
      const m = /^image\/(png|jpeg|jpg|gif|svg\+xml|bmp|webp)$/i.exec(mime);
      if (!m || brokenBitmap(mime, got.bytes)) { this.deps.warn?.(ODT_PICTURE_NOTE); return ''; }
      // (a packed DIB, image/dib, gets the file header a .bmp has)
      let bytes = asPictureFile(mime, got.bytes), ext = m[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      // turned or flipped (Arrange > Rotate): the picture as it is seen, in its turned bounding box, cropped too (as rtf.ts)
      const turn = turnOf(o);
      if (turn) {
        const part = await croppedPart(bytes, `image/${m[1].toLowerCase()}`, crop ?? NO_CROP, o.w * pictureScale(o.scale), o.h * pictureScale(o.scale), this.deps, turn);
        if (part) { const box = turnedSize(o.w * pictureScale(o.scale), o.h * pictureScale(o.scale), turn.rot); return this.image(part, 'png', box.w, box.h, o.alt, r.link, float, z); }
        // (a crop that can't be made leaves the picture out, as below; a turn that can't be made leaves it upright)
        if (cuts(crop)) { this.deps.warn?.(CROP_PICTURE_NOTE); return ''; }
        this.deps.warn?.(TURN_PICTURE_NOTE);
      }
      // cropped: only the part shown goes in the file (fo:clip would keep the rest in it, to be uncropped by anyone)
      if (cuts(crop)) {
        const part = await croppedPart(bytes, `image/${m[1].toLowerCase()}`, crop, o.w * pictureScale(o.scale), o.h * pictureScale(o.scale), this.deps);
        if (!part) { this.deps.warn?.(CROP_PICTURE_NOTE); return ''; }
        return this.image(part, 'png', o.w * pictureScale(o.scale), o.h * pictureScale(o.scale), o.alt, r.link, float, z);
      }
      // WebP as PNG, which Word and older versions of LibreOffice show (as the Word files do); where it can't be made one, it is saved as it is
      if (ext === 'webp' && this.deps.pictureToPng) {
        let png: Uint8Array | null = null;
        try { png = await this.deps.pictureToPng(bytes, 'image/webp'); } catch { png = null; }
        if (png) { bytes = png; ext = 'png'; }
      }
      if (ext === 'jpg' || ext === 'png') {
        const up = await uprightPicture({ mime: ext === 'jpg' ? 'image/jpeg' : 'image/png', bytes }, this.deps.svgToPng);
        bytes = up.bytes;
        if (up.mime === 'image/png') ext = 'png';
      }
      return this.image(bytes, ext, o.w * pictureScale(o.scale), o.h * pictureScale(o.scale), o.alt, r.link, float, z);
    }
    // (a turned or flipped drawing goes upright: said so)
    if (o.kind === 'drawing' && turnOf(o) && !emptyContents(o.contents)) this.deps.warn?.(TURN_PICTURE_NOTE);
    if (o.kind === 'drawing' && this.deps.picture) {
      // (a drawing that can't be drawn is a gray box with the note below, never an aborted save)
      let pic: Awaited<ReturnType<NonNullable<OdtDeps['picture']>>> = null;
      try { pic = await this.deps.picture(o.contents, this.t.drawingStyle, o.frame, { svg: false, emf: false }); } catch { pic = null; }
      // (a drawing with something in it whose picture can't be made: a light gray box in its place, and said so; a figure with nothing in it yet has nothing to show)
      if (!pic && !emptyContents(o.contents)) { this.deps.warn?.(PICTURE_STANDIN_FLAT_NOTE); pic = placeholderPicture(o.contents, o.frame); }
      if (pic) return this.image(pic.png, 'png', pic.w * pictureScale(o.scale), pic.h * pictureScale(o.scale), o.alt, r.link, o.float, z);
    }
    // (a figure with nothing in it yet: nothing to show and nothing left out, so no note)
    if (o.kind === 'drawing' && emptyContents(o.contents)) return '';
    if (o.kind === 'math') return this.span({ ...r, obj: undefined, text: o.tex });
    // a bibliography in a line with other text, a table cell or a note: its entries on lines of their own (a paragraph of its own is written by body(), an entry to a paragraph)
    if (o.kind === 'bib') return (await this.bibEntries(r)).join('<text:line-break/>');
    if (o.kind === 'textbox') {
      const box = await this.textBox(o, z);
      return r.link && box ? `<text:a xlink:type="simple" xlink:href="${esc(odfHref(r.link))}">${box}</text:a>` : box;
    }
    // (nothing above was written: said so, rather than left out without a word)
    this.deps.warn?.(o.kind === 'toc' || o.kind === 'tof' || o.kind === 'index' || o.kind === 'toa' ? ODT_TABLES_NOTE : ODT_LEFT_OUT_NOTE);
    return '';
  }

  /** The bibliography's entries, each its number or label, a tab and its text as the citation style prints it (as rtf.ts writes them). */
  private async bibEntries(r: TextRun): Promise<string[]> {
    const base: TextRun = { ...r, obj: undefined, link: undefined };
    const out: string[] = [];
    for (const e of bibliography(this.t, undefined, r.obj)) {
      out.push(await this.runs([{ ...base, text: `${e.label}\t` }, ...e.pieces.map((p): TextRun => ({ ...base, bold: p.bold, italic: p.italic, underline: p.underline, smallCaps: p.smallCaps, sup: p.sup, sub: p.sub, link: p.link, text: p.text }))]));
    }
    return out;
  }

  /**
   * A text box as a frame holding its paragraphs (draw:frame with draw:text-box, ODF 1.3 Part 3,
   * 10.4.2 and 10.4.3), anchored to its paragraph and placed from the page, the margins or the
   * paragraph as it floats (style:horizontal-rel, style:vertical-rel, 20.290 and 20.387), with
   * its wrap (style:wrap, 20.393): at least `h` tall (fo:min-height, 19.236), growing with its text.
   */
  private async textBox(o: Extract<DocObject, { kind: 'textbox' }>, z?: number): Promise<string> {
    if (isInkObject(o)) return this.ink(o, z);
    const paras = splitParagraphs(o.runs);
    const body = await this.paragraphs(paras, fitParas(o.paras ?? [], paras.length), 'Standard');
    const f = o.float;
    const lw = o.look?.frame;
    const line = lw !== undefined && Number.isFinite(lw) && lw > 0 ? { w: Math.min(lw, 72), color: /^#[0-9a-f]{6}$/i.test(o.look?.frameColor ?? '') ? o.look!.frameColor!.toLowerCase() : '#000000' } : null;
    // (a shape's outline and a gradient fill have no place here: the box is saved as a box, in the gradient's first color, and said so)
    if (o.geo || o.wfill) this.deps.warn?.(ODT_BOX_NOTE);
    // (one read in the line of text and still where it was: in the line again, text:anchor-type as-char, its top on the line's baseline)
    const inLine = !!f.inline && f.wrap === 'topBottom' && !f.x && !f.y && !f.xFrom && !f.yFrom && !f.align;
    const g: string[] = [
      ...(inLine ? ['style:vertical-pos="top" style:vertical-rel="baseline"'] : placeProps(f)),
      o.fill ? `draw:fill="solid" draw:fill-color="${esc(o.fill)}" fo:background-color="${esc(o.fill)}"` : 'draw:fill="none"',
      // its line (Format > Line) as the frame's border and stroke (ODF 1.3 Part 3, 20.183 fo:border, 20.155 draw:stroke), and its shadow (20.349 style:shadow)
      ...(line ? [`draw:stroke="solid" svg:stroke-width="${pt(line.w)}" svg:stroke-color="${esc(line.color)}" fo:border="${pt(line.w)} solid ${esc(line.color)}"`] : ['draw:stroke="none" fo:border="none"']),
      ...(o.look?.shadow ? [`style:shadow="${SHADOW_GRAY[o.look.shadow]} ${pt(SHADOWS[o.look.shadow].off)} ${pt(SHADOWS[o.look.shadow].off)}"`] : []),
      `fo:padding-left="${pt(BOX_PAD.x)}" fo:padding-right="${pt(BOX_PAD.x)}" fo:padding-top="${pt(BOX_PAD.y)}" fo:padding-bottom="${pt(BOX_PAD.y)}"`,
    ];
    const style = this.graphicStyle(g);
    const n = ++this.frame;
    // (each frame's name its own, ODF 1.3 Part 3, 19.197 draw:name: a second box of the same name is numbered)
    const name = esc(this.ownName(f.name || `Text Box ${++this.boxes}`));
    const h = o.h ? boxLen(o.h, 1, 0) : 0;
    return `<draw:frame draw:style-name="${style}" draw:name="${name}" ${inLine ? 'text:anchor-type="as-char"' : placeAttrs(f)} svg:width="${pt(boxLen(o.w, 1, 144))}" draw:z-index="${z ?? n}"><draw:text-box${h ? ` fo:min-height="${pt(h)}"` : ''}>${body}</draw:text-box></draw:frame>`;
  }

  /** The frame style (family graphic) that sets these. */
  private graphicStyle(g: string[]): string {
    const key = g.join(' ');
    let style = this.autoGraphic.get(key);
    if (!style) { style = `${this.prefix}fr${this.autoGraphic.size + 1}`; this.autoGraphic.set(key, style); }
    return style;
  }

  /** A line of ink as a line through its points (draw:polyline, ODF 1.3 Part 3, 10.3.4), as wide as the pen, with round ends. */
  private ink(o: InkObject, z?: number): string {
    const w = boxLen(o.w, 1, 1), h = boxLen(o.h, 1, 1);
    const { width, pts } = inkObjectLine(o, { x: 0, y: 0, w, h });
    const style = this.graphicStyle([
      ...placeProps(o.float), 'draw:fill="none"',
      `draw:stroke="solid" svg:stroke-width="${pt(width)}" svg:stroke-color="${esc(o.fill ?? '#000000')}" svg:stroke-opacity="${Math.round((1 - (o.clear ?? 0)) * 100)}%" draw:stroke-linejoin="round" svg:stroke-linecap="round"`,
    ]);
    // (the points in hundredths of a point: draw:points and svg:viewBox are whole numbers, 19.202 and 19.570)
    const line = inkSteps(pts).map((s) => `${Math.round((s[1] as number) * 100)},${Math.round((s[2] as number) * 100)}`).join(' ');
    const n = ++this.frame;
    return `<draw:polyline draw:style-name="${style}" draw:name="${esc(this.ownName(inkFileName(o, n)))}" text:anchor-type="paragraph" svg:x="${pt(boxLen(o.float.x, -BOX_MAX, 0))}" svg:y="${pt(downLen(o.float.y))}" svg:width="${pt(w)}" svg:height="${pt(h)}" svg:viewBox="0 0 ${Math.round(w * 100)} ${Math.round(h * 100)}" draw:points="${line}" draw:z-index="${z ?? n}"/>`;
  }

  /** A frame's name not yet used (draw:name, each its own: ODF 1.3 Part 3, 19.197): the name wanted, else it with a number after it. */
  private ownName(want: string): string {
    let name = want;
    for (let k = 2; this.names.has(name); k++) name = `${want} ${k}`;
    this.names.add(name);
    return name;
  }

  /** A picture as a frame (draw:frame, ODF 1.3 Part 3, 10.4.2): in the line of text, or where `float` places it. */
  private image(bytes: Uint8Array, ext: string, w: number, h: number, alt?: string, link?: string, float?: Float, z?: number): string {
    const n = ++this.frame;
    // (a picture shown in many places is stored once, as in Word files)
    let path = this.pictureFiles.find(bytes, ext);
    if (!path) {
      path = `Pictures/image${n}.${ext}`;
      this.pictures[path] = bytes;
      this.pictureFiles.note(bytes, ext, path);
    }
    const name = esc(this.ownName(float?.name || `Image${n}`));
    const style = float ? this.graphicStyle([...placeProps(float), 'fo:border="none" fo:padding="0pt"']) : '';
    const frame = `<draw:frame ${float ? `draw:style-name="${style}" ` : ''}draw:name="${name}" ${float ? placeAttrs(float) : 'text:anchor-type="as-char"'} svg:width="${pt(w)}" svg:height="${pt(h)}" draw:z-index="${z ?? n}"><draw:image xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${alt ? `<svg:desc>${esc(alt)}</svg:desc>` : ''}</draw:frame>`;
    return link ? `<text:a xlink:type="simple" xlink:href="${esc(odfHref(link))}">${frame}</text:a>` : frame;
  }

  /** A table's title and notes as paragraphs just above and below it, in styles that say which they are (read back as its title and notes). */
  private async caption(runs: TextRun[] | undefined, style: string, at: ParaStyle = {}): Promise<string> {
    if (!runs?.length) return '';
    // (text only: a page number or count is the text it shows, a picture or note is left out, and said so)
    const text: TextRun[] = [];
    for (const r of runs) {
      if (r.obj === undefined) { text.push(r); continue; }
      const o = this.t.objects[r.obj];
      if (o?.kind === 'field') text.push({ ...r, obj: undefined, text: hfFieldText(o, this.t, this.pageOf?.(0) || '1', this.pageTotal, this.pageOf, this.fieldCache, 0, this.fields) });
      else this.deps.warn?.(ODT_CAPTION_NOTE);
    }
    let out = '';
    for (const p of splitParagraphs(text)) out += `<text:p text:style-name="${this.paraStyle(out ? {} : { pageBreak: at.pageBreak, colBreak: at.colBreak, section: at.section }, style)}">${await this.inStyle(style, () => this.runs(p))}</text:p>`;
    return out;
  }

  /** `marks`: the bookmarks and index entries of the paragraph the table stands in (a table has no paragraph of its own here: they go at the start of its first cell). */
  private async table(tb: TableData, n: number, marks: Pick<ParaStyle, 'marks' | 'xe'> = {}, at: ParaStyle = {}): Promise<string> {
    // (a page begun by the table is begun by its title, where it has one)
    const title = await this.caption(tb.title, TITLE_STYLE, at);
    return title + (await this.tableOnly(tb, n, marks, title ? {} : at)) + (await this.caption(tb.notes, NOTES_STYLE));
  }

  private async tableOnly(tb: TableData, n: number, marks: Pick<ParaStyle, 'marks' | 'xe'> = {}, at: ParaStyle = {}): Promise<string> {
    let carry = marks.marks?.length || marks.xe?.length ? marks : null;
    let out = `<table:table table:name="Table${n}"${this.tableStyle(at)}>`;
    tb.cols.forEach((w, i) => { out += `<table:table-column table:style-name="Tc${n}_${i}"/>`; this.colWidths.push([`Tc${n}_${i}`, w]); });
    const head = Math.min(tb.head ?? 0, tb.rows.length), res = resolveTable(tb, this.t.tableStyles);
    /** The text with what the table's style gives it (its own wins), as the .rtf writer has it. */
    const styled = (runs: TextRun[], look: CellText | undefined): TextRun[] => (look ? runs.map((x) => ({ ...x, bold: x.bold ?? look.bold, italic: x.italic ?? look.italic, color: x.color ?? look.color })) : runs);
    const owner = ownersOf(tb);
    for (let r = 0; r < tb.rows.length; r++) {
      if (r === 0 && head) out += '<table:table-header-rows>';
      out += '<table:table-row>';
      for (let k = 0; k < tb.cols.length; k++) {
        // a place under a merged cell is a covered cell (OpenDocument 1.3, 9.1.5 <table:covered-table-cell>)
        if (isCovered(tb, r, k)) { out += '<table:covered-table-cell/>'; continue; }
        const c = tb.rows[r][k] ?? { runs: [{ text: '' }] };
        const paras = splitParagraphs(styled(c.runs, res.text[r]?.[k]));
        const ca = docCellAlign(tb, r, k);
        const cellParas = fitParas(c.paras, paras.length).map((ps) => ({ ...ps, align: ps.align ?? ca }));
        if (carry && cellParas.length) { cellParas[0] = { ...cellParas[0], marks: [...(carry.marks ?? []), ...(cellParas[0].marks ?? [])], xe: [...(carry.xe ?? []), ...(cellParas[0].xe ?? [])] }; carry = null; }
        const inner = await this.paragraphs(paras, cellParas, 'Table_20_Contents');
        // (a merge reaches no further than the table: ODF 1.3 Part 3, table:number-columns-spanned and table:number-rows-spanned)
        const across = Math.min(Math.floor(c.span ?? 1), tb.cols.length - k), down = Math.min(Math.floor(c.rowSpan ?? 1), tb.rows.length - r);
        out += `<table:table-cell table:style-name="${this.cellStyle(tb, res, r, k, owner)}" office:value-type="string"${across > 1 ? ` table:number-columns-spanned="${across}"` : ''}${down > 1 ? ` table:number-rows-spanned="${down}"` : ''}>${inner}</table:table-cell>`;
      }
      out += '</table:table-row>';
      if (r === head - 1) out += '</table:table-header-rows>';
    }
    // (a table with no cell to take the bookmarks of its paragraph: they go on an empty paragraph before it)
    const left = carry ? this.bookmarksXml(carry) : '';
    return (left ? `<text:p text:style-name="Standard">${left}</text:p>` : '') + out + '</table:table>';
  }

  private colWidths: [string, number][] = [];
  /** The styles of the tables that begin a page, by what they say. */
  private pageTables = new Map<string, string>();
  /** A table's style attribute, for one that begins a page: with its page number, or a plain break (style:page-number and fo:break-before, ODF 1.3 Part 3, 17.15). */
  private tableStyle(at: ParaStyle): string {
    const sect = this.prefix ? undefined : at.section, restart = pageRestart(sect);
    const props = restart !== undefined ? `style:page-number="${restart}"` : !this.prefix && (at.pageBreak || (sect && sect.kind !== 'continuous')) ? 'fo:break-before="page"' : !this.prefix && at.colBreak ? 'fo:break-before="column"' : '';
    if (!props) return '';
    if (!this.pageTables.has(props)) this.pageTables.set(props, `Tp${this.pageTables.size + 1}`);
    return ` table:style-name="${this.pageTables.get(props)!}"`;
  }

  /** Written into styles.xml (a master page's headers and footers): its automatic styles' names start with this, apart from content.xml's. */
  private prefix = '';

  /**
   * The master page's headers and footers (style:master-page, ODF 1.3 Part 3, 16.9: style:header and
   * style:footer, style:header-left and style:footer-left for even pages, style:header-first and
   * style:footer-first for the first page), each as its paragraphs, a plain one as its left, centre
   * and right parts at a centre and a right tab stop with the page number a live field
   * (text:page-number); and the automatic styles they use, which go in styles.xml with them.
   */
  async masterParts(): Promise<{ parts: string; auto: string }> {
    const t = this.t, hf = t.hf;
    const textW = Math.max(36, t.page.w - t.page.left - t.page.right);
    const newField = (): number => {
      const id = Object.keys(t.objects).reduce((m, k) => Math.max(m, Number(k) || 0), 0) + 1;
      t.objects[id] = { kind: 'field', code: 'page' };
      return id;
    };
    const bodyOf = (key: HfKey): HfBody | null => {
      const b = hf.bodies?.[key] ?? zonesAsBody(t, hf, key, textW, newField);
      return bodyEmpty(b) ? null : b;
    };
    const saved = { text: this.autoText, para: this.autoPara, graphic: this.autoGraphic, cols: this.colWidths, cells: this.cellStyles };
    this.autoText = new Map(); this.autoPara = new Map(); this.autoGraphic = new Map(); this.colWidths = []; this.cellStyles = new Map();
    this.prefix = 'M';
    try {
      const parts: Record<string, string> = {};
      const put = async (tag: string, b: HfBody | null) => { parts[tag] = `<style:${tag}>${b ? await this.hfBody(b) : '<text:p/>'}</style:${tag}>`; };
      for (const kind of ['header', 'footer'] as const) {
        // (each with what it has and, for one that is another without its page number, that one: its text boxes are without it too)
        const own: [string, HfBody | null, HfBody?][] = [[kind, bodyOf(kind)]];
        if (hf.oddEven) own.push([`${kind}-left`, bodyOf(kind === 'header' ? 'evenHeader' : 'evenFooter')]);
        if (hf.firstPage) own.push([`${kind}-first`, bodyOf(kind === 'header' ? 'firstHeader' : 'firstFooter')]);
        else if (!hf.onFirst && hf.numbers !== 'none') {
          // the first page as the others, without its number
          const text = hf.bodies?.[kind];
          const b = text ? withoutPageFields(text, t.objects) : bodyFromZones(zonesFor(hf, kind), -1, hf.prefix ?? '', plainLook(t, hf), textW, newField);
          own.push([`${kind}-first`, bodyEmpty(b) ? null : b, text]);
        }
        // (where one of them has something, each goes in, empty if need be: a first page or even pages without one, and the usual one, which the
        // others stand only after in the standard's schema and without which LibreOffice has none; where none has, only to say that the pages differ)
        const some = own.some(([, b]) => b), differ = !!hf.oddEven || !!hf.firstPage;
        if (some || (differ && kind === 'footer' && !Object.keys(parts).length)) for (const [tag, b, text] of own) {
          const whole = this.t;
          if (text) this.t = boxesWithoutPageFields(whole, text);
          try { await put(tag, b); } finally { this.t = whole; }
        }
      }
      // (in the standard's order: header, header-left, header-first, footer, footer-left, footer-first)
      const order = ['header', 'header-left', 'header-first', 'footer', 'footer-left', 'footer-first'];
      return { parts: order.map((k) => parts[k] ?? '').join(''), auto: this.autoStyles() };
    } finally {
      this.autoText = saved.text; this.autoPara = saved.para; this.autoGraphic = saved.graphic; this.colWidths = saved.cols; this.cellStyles = saved.cells;
      this.prefix = '';
    }
  }

  /** A header's or footer's paragraphs and tables. */
  private async hfBody(b: HfBody): Promise<string> {
    const runsOf = splitParagraphs(b.runs);
    const own = fitParas(b.paras, runsOf.length);
    // (its lines after a line break stay lines of their paragraph, as the body's)
    const paras = linesBetween(laidParas(own, ownParagraph({ runs: b.runs, objects: this.t.objects })));
    let out = '';
    // (its bulleted and numbered paragraphs in lists, as the body's: with no list written they would lose their bullets and numbers)
    const lists = new ListState(listInfo(paras), this.listStyle);
    const tableAt = (p: number) => {
      const only = runsOf[p].filter((r) => r.text);
      const o = only.length === 1 && only[0].obj !== undefined ? this.t.objects[only[0].obj] : undefined;
      return o?.kind === 'table' ? o : undefined;
    };
    for (const g of lineGroups(own, (p) => !!tableAt(p))) {
      const p = g[0], tb = tableAt(p);
      if (tb) { out += lists.close(); out += await this.table(tb.table, 1000 + ++this.hfTables, { marks: paras[p].marks, xe: paras[p].xe }); continue; }
      const ps = g.length > 1 ? { ...paras[p], spaceAfter: paras[g[g.length - 1]].spaceAfter } : paras[p];
      out += `${lists.enter(ps, p)}<text:p text:style-name="${this.paraStyle(ps, 'Standard')}">${this.bookmarksXml(ps)}${await this.inStyle('Standard', () => this.lines(g, runsOf, paras))}</text:p>`;
    }
    out += lists.close();
    return out || '<text:p/>';
  }
  private hfTables = 0;

  async body(): Promise<string> {
    const t = this.t;
    const runsOf = splitParagraphs(t.runs);
    const own = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
    // a line after a line break (Shift+Enter) that looks otherwise than the one above is a paragraph of its own here, with no space above it
    const paras = linesBetween(laidParas(own, ownParagraph(t)));
    let out = '';
    let tables = 0;
    const lists = new ListState(listInfo(paras), this.listStyle);
    // (page numbers that don't start at 1: on the first paragraph, or the table there)
    if (Number.isFinite(t.hf.start) && t.hf.start !== 1 && paras.length) paras[0] = { ...paras[0], section: { kind: 'nextPage', restart: t.hf.start } };
    const contents = new Map<number, ReturnType<typeof tocEntries>>();
    const blockAt = (p: number) => {
      const only = (runsOf[p] ?? []).filter((r) => r.text);
      const o = only.length === 1 && only[0].obj !== undefined ? t.objects[only[0].obj] : undefined;
      // (contents with no headings to list have nothing to save: left out below, and said so)
      if (o?.kind === 'toc') { if (!contents.has(p)) contents.set(p, tocEntries(t, o.levels)); return contents.get(p)!.length ? o : undefined; }
      return o?.kind === 'table' || o?.kind === 'bib' ? o : undefined;
    };
    const alone = ownParagraph(t), apart = this.columnsApart();
    let within = '';
    for (const g of lineGroups(own, alone)) {
      const p = g[0];
      // (a section with columns: what it holds, in a section of its own there)
      const starts = apart && g.find((k) => apart.has(k));
      if (starts !== undefined && starts !== null) { out += lists.pause() + within; const s = apart!.get(starts)!; out += s; within = s && '</text:section>'; }
      const rs = runsOf[p] ?? [];
      const only = rs.filter((r) => r.text);
      const tb = blockAt(p);
      if (tb?.kind === 'table') { out += lists.close(); out += await this.table(tb.table, ++tables, { marks: paras[p].marks, xe: paras[p].xe }, paras[p]); continue; }
      if (tb?.kind === 'toc') { out += lists.close(); out += this.contentsXml(tb, contents.get(p)!, paras[p]); continue; }
      // (a paragraph with lines after line breaks keeps the space below its last one)
      const ps = g.length > 1 ? { ...paras[p], spaceAfter: paras[g[g.length - 1]].spaceAfter } : paras[p];
      out += lists.enter(ps, p);
      // a bibliography on its own: each entry a paragraph of its own, in the paragraph's look
      if (tb?.kind === 'bib') {
        // (the paragraph's bookmarks, and the page, column or section it begins, go at the start of the first entry)
        const entries = await this.bibEntries(only[0]);
        const { pageBreak: _page, colBreak: _column, section: _section, ...rest } = ps;
        const name = this.paraStyle(ps, 'Standard'), after = entries.length > 1 ? this.paraStyle(rest, 'Standard') : name;
        let marks = this.bookmarksXml(ps);
        for (const [k, e] of entries.entries()) { out += `<text:p text:style-name="${k ? after : name}">${marks}${e}</text:p>`; marks = ''; }
        // (a bibliography with no entries: its bookmarks are on an empty paragraph, not recorded and then lost)
        if (marks) out += `<text:p text:style-name="${name}">${marks}</text:p>`;
        continue;
      }
      const h = /^Heading(\d)$/.exec(ps.style ?? '');
      const parent = h ? `Heading_20_${h[1]}` : ps.style === 'Title' ? 'Title' : ps.style === 'Caption' ? 'Caption' : 'Standard';
      const name = this.paraStyle(ps, parent);
      const inner = this.bookmarksXml(ps) + await this.inStyle(parent, () => this.lines(g, runsOf, paras));
      const el = h ? `<text:h text:style-name="${name}" text:outline-level="${h[1]}">${inner}</text:h>` : `<text:p text:style-name="${name}">${inner}</text:p>`;
      out += el;
    }
    return this.sequenceDecls + this.settledRefs(out + lists.close() + within);
  }

  /** The section styles written, by their properties. */
  private sectionStyles = new Map<string, string>();
  /**
   * Where the sections have other columns than the page, the start of each (by its first paragraph): text:section with a
   * style of its columns (ODF 1.3 Part 3, 5.4 and 17.11), nothing for one of a single column. The page itself has one then.
   */
  private columnsApart(): Map<number, string> | null {
    const all = sectionsOf(this.t), secs = all.map((s, k) => ({ first: s.first, last: all[k + 1]?.kind !== 'continuous', ...columnsOf(s.page, s.page.w - s.page.left - s.page.right) }));
    if (secs.every((s) => s.n === secs[0].n && s.gap === secs[0].gap)) return null;
    return new Map(secs.map((s, k) => {
      if (s.n < 2) return [s.first, ''];
      // (columns are made even only before a section on the same page: others are filled one after another, as a page's are)
      const props = `${s.last ? ' text:dont-balance-text-columns="true"' : ''}><style:columns fo:column-count="${s.n}" fo:column-gap="${pt(s.gap)}"/>`;
      let name = this.sectionStyles.get(props);
      if (!name) this.sectionStyles.set(props, (name = `Sect${this.sectionStyles.size + 1}`));
      return [s.first, `<text:section text:style-name="${name}" text:name="Section${k + 1}">`];
    }));
  }

  /** A paragraph's text with its lines (a group of lineGroups), each after a line break (text:line-break, ODF 1.3 Part 3, 6.1.5) and with its own bookmarks and index entries (the first line's are written before it). */
  private async lines(g: number[], runsOf: TextRun[][], paras: ParaStyle[]): Promise<string> {
    let out = '';
    for (let k = 0; k < g.length; k++) out += (k ? `<text:line-break/>${this.bookmarksXml(paras[g[k]])}` : '') + await this.runs(runsOf[g[k]] ?? []);
    return out;
  }

  /** Paragraphs of a note, table cell or text box, each with its lines, in their lists, in the named style `parent`. */
  private async paragraphs(paras: TextRun[][], given: ParaStyle[], parent: string): Promise<string> {
    const ps = linesBetween(given);
    const lists = new ListState(listInfo(ps), this.listStyle);
    let out = '';
    for (const g of lineGroups(ps)) out += `${lists.enter(ps[g[0]], g[0])}<text:p text:style-name="${this.paraStyle(ps[g[0]], parent)}">${this.bookmarksXml(ps[g[0]])}${await this.inStyle(parent, () => this.lines(g, paras, ps))}</text:p>`;
    return out + lists.close();
  }

  /** The looks of table cells so far (their lines, shading, margins and the way their text runs), each a style of its own. */
  private cellStyles = new Map<string, string>();
  /** Whether the lines along a table's joined cells' edges are the same all along (cellStyle). */
  private evenEdges = new WeakMap<ResolvedTable, Map<string, boolean>>();
  private cellStyle(tb: TableData, res: ResolvedTable, r: number, c: number, owner: Owners): string {
    const cell = tb.rows[r]?.[c], dir = cell?.textDir, flow = dir && Object.hasOwn(CELL_FLOWS, dir) ? CELL_FLOWS[dir] : '';
    const down = Math.min(tb.rows.length, r + Math.max(1, Math.floor(cell?.rowSpan ?? 1))), across = Math.min(tb.cols.length, c + Math.max(1, Math.floor(cell?.span ?? 1)));
    // (each edge once, as LibreOffice writes them: a cell's top and left, and the table's last lines by its last cells)
    const edge = (side: BorderSide, b: BorderLine | null | undefined): string => {
      if (!b || b.style === 'none') return ` fo:border-${side}="none"`;
      const w = Math.min(72, Math.max(0.05, b.w));
      // (a double line is two lines and the space between them, each as thick as the line here: style:border-line-width)
      return ` fo:border-${side}="${pt(b.style === 'double' ? 3 * w : w)} ${b.style === 'single' ? 'solid' : b.style} ${/^#[0-9a-f]{6}$/i.test(b.color) ? b.color.toLowerCase() : '#000000'}"${b.style === 'double' ? ` style:border-line-width-${side}="${pt(w)} ${pt(w)} ${pt(w)}"` : ''}`;
    };
    // (beside a joined cell, an edge that is not the same all along it is its neighbors', each with its part)
    const as = (b: BorderLine | null | undefined) => (b && b.style !== 'none' ? `${b.style} ${b.w} ${b.color.toLowerCase()}` : '');
    // (each edge looked along once: a tall cell is beside every row it spans)
    let known = this.evenEdges.get(res);
    if (!known) this.evenEdges.set(res, (known = new Map()));
    const once = (key: string, look: () => boolean): boolean => { let is = known.get(key); if (is === undefined) known.set(key, (is = look())); return is; };
    const evenTop = (y: number, x0: number, x1: number) => x1 - x0 < 2 || once(`h${y} ${x0} ${x1}`, () => { for (let x = x0 + 1; x < x1; x++) if (as(res.h[y]?.[x]) !== as(res.h[y]?.[x0])) return false; return true; });
    // duplicate-ok: the same along a column, where the lines are kept the other way round
    const evenLeft = (x: number, y0: number, y1: number) => y1 - y0 < 2 || once(`v${x} ${y0} ${y1}`, () => { for (let y = y0 + 1; y < y1; y++) if (as(res.v[y]?.[x]) !== as(res.v[y0]?.[x])) return false; return true; });
    // (any of the cells along the edge can be the one whose own edge isn't the same all along it, where this one's is)
    const unevenUnder = () => { for (let x = c, to; x < across; x = to) { const o = owner?.get(down * tb.cols.length + x); to = Math.max(x + 1, o?.c1 ?? 0); if (o && !evenTop(down, o.c, o.c1)) return x === c || evenTop(down, c, across); } return false; }; // bounded: x grows to across
    // duplicate-ok: the same along a column, where the lines are kept the other way round
    const unevenBeside = () => { for (let y = r, to; y < down; y = to) { const o = owner?.get(y * tb.cols.length + across); to = Math.max(y + 1, o?.r1 ?? 0); if (o && !evenLeft(across, o.r, o.r1)) return y === r || evenLeft(across, r, down); } return false; }; // bounded: y grows to down
    const top = r === 0 || evenTop(r, c, across) ? res.h[r]?.[c] : null, left = c === 0 || evenLeft(c, r, down) ? res.v[r]?.[c] : null;
    const bottom = down === tb.rows.length || unevenUnder() ? res.h[down]?.[c] : null, right = across === tb.cols.length || unevenBeside() ? res.v[r]?.[across] : null;
    const pad = cellMargins(tb, r, c), fill = res.fill[r]?.[c];
    const props = SIDES.map((s) => ` fo:padding-${s}="${pt(Math.max(0, boxLen(pad[s], 0, 0)))}"`).join('') +
      edge('top', top) + edge('bottom', bottom) + edge('left', left) + edge('right', right) +
      (fill && /^#[0-9a-f]{6}$/i.test(fill) ? ` fo:background-color="${fill.toLowerCase()}"` : '') + (cell?.valign ? ` style:vertical-align="${cell.valign === 'center' ? 'middle' : 'bottom'}"` : '') +
      (flow ? ` ${flow === 'bt-lr' ? 'loext' : 'style'}:writing-mode="${flow}"` : '');
    let name = this.cellStyles.get(props);
    if (!name) this.cellStyles.set(props, name = `${this.prefix}Cell${this.cellStyles.size + 1}`);
    return name;
  }

  autoStyles(): string {
    let out = '';
    for (const [key, name] of this.autoPara) {
      const [parent, all] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
      const [props, inner] = all.split('\u0000');
      out += `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${parent}"${props.includes('style:page-number=') ? ' style:master-page-name="Standard"' : ''}><style:paragraph-properties ${props}${inner ? `>${inner}</style:paragraph-properties>` : '/>'}</style:style>`;
    }
    for (const [props, name] of this.autoText) out += `<style:style style:name="${name}" style:family="text"><style:text-properties ${props}/></style:style>`;
    for (const [props, name] of this.autoGraphic) out += `<style:style style:name="${name}" style:family="graphic"><style:graphic-properties ${props}/></style:style>`;
    for (const [props, name] of this.pageTables) if (!this.prefix) out += `<style:style style:name="${name}" style:family="table"${props.startsWith('style:page-number') ? ' style:master-page-name="Standard"' : ''}><style:table-properties ${props}/></style:style>`;
    for (const [props, name] of this.sectionStyles) if (!this.prefix) out += `<style:style style:name="${name}" style:family="section"><style:section-properties${props}</style:section-properties></style:style>`;
    for (const [name, w] of this.colWidths) out += `<style:style style:name="${name}" style:family="table-column"><style:table-column-properties style:column-width="${pt(w)}"/></style:style>`;
    for (const [props, name] of this.cellStyles) out += `<style:style style:name="${name}" style:family="table-cell"><style:table-cell-properties${props}/></style:style>`;
    return out;
  }

  fontFaces(): string {
    return [...this.fonts].map((f) => `<style:font-face style:name="${esc(f)}" svg:font-family="${esc(/\s/.test(f) ? `'${f}'` : f)}"/>`).join('');
  }

  /** styles.xml: the named styles (Normal as Standard, the headings, title and caption), lists and the page. */
  stylesXml(master: { parts: string; auto: string } = { parts: '', auto: '' }): string {
    const t = this.t;
    // (what Normal has that a style doesn't is set back in it, as each is based on Normal)
    const base = styleOf(t, {});
    const text = (s: NamedStyle) => {
      this.fonts.add(s.font);
      return `<style:text-properties style:font-name="${esc(s.font)}" fo:font-size="${pt(s.size)}"${s.bold ? ' fo:font-weight="bold"' : base.bold ? ' fo:font-weight="normal"' : ''}${s.italic ? ' fo:font-style="italic"' : base.italic ? ' fo:font-style="normal"' : ''}${s.color ? ` fo:color="${esc(s.color)}"` : base.color ? ' style:use-window-font-color="true"' : ''}/>`;
    };
    const named = (name: string, display: string, s: NamedStyle, extra = '') =>
      `<style:style style:name="${name}" style:display-name="${esc(display)}" style:family="paragraph" style:parent-style-name="Standard"${extra}>${text(s)}</style:style>`;
    // (the default tab stops, when not 0.5 in, on the paragraphs' default style, as LibreOffice keeps them)
    let st = t.defaultTab !== undefined && t.defaultTab > 0 ? `<style:default-style style:family="paragraph"><style:paragraph-properties style:tab-stop-distance="${pt(t.defaultTab)}"/></style:default-style>` : '';
    st += `<style:style style:name="Standard" style:family="paragraph" style:class="text">${text(styleOf(t, {}))}</style:style>`;
    for (let n = 1; n <= 9; n++) {
      const s = t.styles[headingId(n)];
      if (s) st += named(`Heading_20_${n}`, `Heading ${n}`, s, ` style:default-outline-level="${n}" style:class="text"`);
    }
    if (t.styles.Title) st += named('Title', 'Title', t.styles.Title, ' style:class="chapter"');
    if (t.styles.Caption) st += named('Caption', 'Caption', t.styles.Caption, ' style:class="extra"');
    st += '<style:style style:name="Table_20_Contents" style:display-name="Table Contents" style:family="paragraph" style:parent-style-name="Standard" style:class="extra"/>';
    st += `<style:style style:name="${TITLE_STYLE}" style:display-name="Table Title" style:family="paragraph" style:class="extra"/>`;
    st += `<style:style style:name="${NOTES_STYLE}" style:display-name="Table Notes" style:family="paragraph" style:class="extra"/>`;
    st += '<style:style style:name="Footnote" style:family="paragraph" style:parent-style-name="Standard" style:class="extra"><style:text-properties fo:font-size="10pt"/></style:style>';
    st += '<style:style style:name="Endnote" style:family="paragraph" style:parent-style-name="Standard" style:class="extra"><style:text-properties fo:font-size="10pt"/></style:style>';
    st += this.listStylesXml();
    // (the lines of a table of contents: each level further in, its page number at the right after dots)
    for (let n = 1; n <= this.tocDepth; n++) st += `<style:style style:name="Contents_20_${n}" style:display-name="Contents ${n}" style:family="paragraph" style:parent-style-name="Standard" style:class="index"><style:paragraph-properties fo:margin-left="${pt((n - 1) * TOC_INDENT)}"><style:tab-stops><style:tab-stop style:position="${pt(Math.max(36, t.page.w - t.page.left - t.page.right - (n - 1) * TOC_INDENT))}" style:type="right" style:leader-style="dotted" style:leader-text="."/></style:tab-stops></style:paragraph-properties></style:style>`;
    const pg = t.page;
    // (with a header the page's margin runs to it, and its area is the rest of the way to where the text starts, a footer the
    // same way: ODF 1.3 Part 3, 16.6 style:header-style and 16.7 style:footer-style. Its space is in fo:min-height, not in
    // a margin of its own, which LibreOffice and the standard count differently)
    const len = (v: number) => Math.max(0, Number.isFinite(v) ? v : 0);
    const area = (kind: 'header' | 'footer', full: number, to: number) => (master.parts.includes(`<style:${kind}`) ? { margin: len(to), xml: `<style:${kind}-style><style:header-footer-properties fo:min-height="${pt(len(full - to))}"/></style:${kind}-style>` } : { margin: full, xml: '' });
    const top = area('header', pg.top, pg.header), bottom = area('footer', pg.bottom, pg.footer);
    const cols = columnsOf(pg, pg.w - pg.left - pg.right);
    const layout = `<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="${pt(pg.w)}" fo:page-height="${pt(pg.h)}" style:print-orientation="${pg.w > pg.h ? 'landscape' : 'portrait'}" fo:margin-top="${pt(top.margin)}" fo:margin-bottom="${pt(bottom.margin)}" fo:margin-left="${pt(pg.left)}" fo:margin-right="${pt(pg.right)}"${cols.n > 1 && !this.sectionStyles.size ? `><style:columns fo:column-count="${cols.n}" fo:column-gap="${pt(cols.gap)}"/></style:page-layout-properties>` : '/>'}${top.xml}${bottom.xml}</style:page-layout>`;
    return `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${nsDecl()} office:version="1.3"><office:font-face-decls>${this.fontFaces()}</office:font-face-decls><office:styles>${st}</office:styles><office:automatic-styles>${layout}${master.auto}</office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"${master.parts ? `>${master.parts}</style:master-page>` : '/>'}</office:master-styles></office:document-styles>`;
  }

  get files(): Record<string, Uint8Array> {
    return this.pictures;
  }
}

function nsDecl(): string {
  return ['office', 'style', 'text', 'table', 'draw', 'fo', 'xlink', 'svg', 'meta', 'ooow', 'loext'].map((k) => `xmlns:${k}="${NS[k as keyof typeof NS]}"`).join(' ');
}

/** The document as an OpenDocument text. */
export async function writeOdt(t: DocText, deps: OdtDeps = {}): Promise<Uint8Array> {
  // (tracked changes saved as the text will read, every one accepted: no revision marks are written here, and said so)
  // (the pages were found with the deleted text there: each paragraph left is on the page it was on)
  let pages = deps.pages;
  if (countChanges(t)) { deps.warn?.(ODT_CHANGES_NOTE); pages = pagesApart(pages, parasAfterCuts(t.runs)); deps = { ...deps, pageCount: pagesLeft(t, deps.pages, deps.pageCount, deps.innerPages?.sheets?.text) }; t = decideEverywhere(t, true); }
  // (a compound number whose own mention was deleted made real in the first one left, as docx-write and rtf do: the numbers after it stay fields)
  t = promoteCompoundMentions(t);
  // (the objects copied: a plain header's page number is made a field object here, for the writing)
  t = { ...t, objects: { ...t.objects } };
  // (a table sharing its paragraph with text is split from it: a text:p can't hold a table)
  const before = t, apart = tablesApart(t, false, () => fieldTexts(before, pages ? pageOfPlace(pages, deps.innerPages) : undefined, pageTotalOf(pages, deps.pageCount) ?? 1));
  t = marksOnce(pagedSections(apart.t));
  const w = new OdtWriter(t, { ...deps, pages: pagesApart(pages, apart.from) }, apart.refs);
  const body = await w.body();
  // the headers and footers, on the master page (a later section's own are not written here: said so)
  const master = await w.masterParts();
  // (nor one linked to the first that shows its first page another way)
  if (sectionsOf(t).some((s) => s.index > 0 && (!s.linked || !sameHf(s.hf, t.hf)) && hasHeaderFooter(s.hf))) deps.warn?.(ODT_HF_NOTE);
  if (sectionsOf(t).some((s) => s.index > 0 && samePage(s.page) !== samePage(t.page))) deps.warn?.(ODT_PAGE_NOTE);
  const styles = w.stylesXml(master);
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${nsDecl()} office:version="1.3"><office:font-face-decls>${w.fontFaces()}</office:font-face-decls><office:automatic-styles>${w.autoStyles()}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const pics = w.files;
  const manifest = `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="${NS.manifest}" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${MIME}"/>` +
    ['content.xml', 'styles.xml', 'meta.xml'].map((p) => `<manifest:file-entry manifest:full-path="${p}" manifest:media-type="text/xml"/>`).join('') +
    Object.keys(pics).map((p) => `<manifest:file-entry manifest:full-path="${p}" manifest:media-type="${PICTURE_MEDIA[p.split('.').pop() ?? ''] ?? 'image/jpeg'}"/>`).join('') + '</manifest:manifest>';
  const meta = `<?xml version="1.0" encoding="UTF-8"?><office:document-meta xmlns:office="${NS.office}" xmlns:meta="${NS.meta}" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.3"><office:meta><meta:generator>Chemweave</meta:generator>${t.props?.title ? `<dc:title>${esc(t.props.title)}</dc:title>` : ''}${LINKS_MARK}</office:meta></office:document-meta>`;
  // the mimetype first and uncompressed, as the standard asks
  return zipFiles([
    ['mimetype', strToU8(MIME), false],
    ['META-INF/manifest.xml', strToU8(manifest), true],
    ['content.xml', strToU8(content), true],
    ['styles.xml', strToU8(styles), true],
    ['meta.xml', strToU8(meta), true],
    ...Object.entries(pics).map(([k, v]): [string, Uint8Array, boolean] => [k, v, false]),
  ]);
}

/** A zip of files in this order, each compressed or stored as it is. Every entry's sizes are in its
 *  local header, with no data descriptor: LibreOffice refuses an OpenDocument file whose first entry,
 *  the stored mimetype, uses one (ODF 1.3 Part 2, §3.3: the mimetype is "not compressed" and
 *  readers find the media type at a fixed offset). */
export function zipFiles(files: [string, Uint8Array, boolean][]): Uint8Array {
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const [name, data, squeeze] of files) entries[name] = [data, { level: squeeze ? 6 : 0 }];
  return zipSync(entries);
}
