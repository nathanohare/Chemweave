// Rich Text Format (.rtf), as Microsoft published it (RTF 1.9.1): opened and saved in Document
// mode. Text with its fonts, sizes, bold and italic, underline, strikethrough, sub- and
// superscripts and colours; paragraphs with their alignment, indents, spacing and headings;
// page breaks, tabs, tables, pictures (PNG and JPEG), footnotes and the page's size and margins.
// What RTF can't hold of ours (live fields, citations) is saved as the text it shows; comments are left out.

import { marksOnce } from '../document/bookmarks';
import { addUnique } from './add-unique';
import { PICTURE_STANDIN_FLAT_NOTE } from './picture-note';
import { pictureScale, placeholderPicture } from './picture-placeholder';
import type { PictureWant } from './docx-write';
import * as rt from '../richtext';
import { acceptUnkept, markedWith, hasChanges, movedBetween, paraHeads, parasAfterCuts, parseRev, decideAt, revText } from '../document/revisions';
import type { AuthorityMark, BorderLine, BorderSide, CellBorders, IndexMark, Justify, ParaBorders, ParaStyle, TabStop, TableCell, TableData, TextRun } from '../model';
import type { BreakKind, PageNumFormat, PageSetup, SectionBreak } from '../document/document';
import { asLinked, atFirstColumn, hasFirst, hasTitlePg, linkedHf, linkedInFile, ownFirstPage, samePaper, sectionsOf, withKeptFirst, type Section } from '../document/sections';
import { COMPOUND, FORM_ITEMS_NOTE, formItems, emptyContents, fieldTexts, ownParagraph, savedFieldTexts, pruneObjects, styleOf, usedObjects, type DocObject, type DocText, type Float } from '../document/document';
import { isInkObject } from '../document/ink-objects';
import { fitParas, laidParas, lineGroups, paraCount, paragraphMarks, splitParagraphs } from '../text/paragraphs';
import { CaptionRefs, DocBuilder, wordsLevel, LONG_MARK_NOTE, MAX_NOTE_MARK, SIGN_FONT, cutRunsEnd, fromCp1252, headingId, shortMark, styleIdOf, symbolSign, toCp1252 } from './doc-build';
import type { Contents } from '../model';
import type { DocStyle } from '../style';
import { maxOf } from './min-max';
import { defaultTabTwips } from './docx-settings';
import { asPictureFile, canonicalPicture } from './picture-parts';
import { BORDER_SPACE } from '../document/para-borders';
import { coveringCell, isCovered, rowSpanOf, spanOf, tableColumnLimit, wideTableNote, CellRoom, TableFit, NOTE_SCALE } from '../table';
import { dataUrl, fromDataUrl, imageSize, pictureMime, turnedSize } from '../render/images';
import { bytesHash, sameBytes } from './ooxml';
import { eqLook, eqPos, type EqLook } from './eq-field';
import { equationText, eqWithin, isEq, isEqCode, plainOfEq } from './phonetic';
import { MOST_UNPACKED_IN_ALL, unpackBudget } from './inflate-capped';
import { bmpOfDib, dibInWmf, emfInWmf } from '../render/wmf-read';
import { uprightPicture } from '../render/upright';
import { hasFx, hidesPart, knownShape, tidyFx } from '../render/picture-fx';
import type { PictureFx } from '../model';
import { turnOf } from '../document/arrange';
import { cropFraction, cropKeeps } from '../render/crop';
import { chartPictureAs } from '../render/chart-box-paint';
import { linkFromTarget, officeLink } from '../links';
import { hyperlinkParts } from './field-link';
import { bibliography } from '../document/references';
import { bulletIn, defaultBullet, LIST_SCHEMES, ListCounter, formatNumber, listInfo, ownSchemeId, schemeOf, type NumFormat } from '../text/paragraphs';
import { TOC_INDENT, captionSwitch, entryMark, entryRuns, isPageLabel, listItems, listsAll, parseToc, tocEntries, tocIsPart, tocMark, tofEntries, headingLinkPara, withAndWithoutEquations, withEntryMarks, withoutEntryMarks, type TocEntry } from '../document/toc';
import { INDEX_INDENT, authorities, indexInstr, indexItems, indexMark, indexSep, listsPart, outsideQuotes, pageSep, parseIndex, parseTa, parseToa, parseXe, noteTableEntries, taInstr, toaInstr, toaItems, withTableMarks, xeInstr, type ListItem } from '../document/index-toa';
import { pagesLeft } from '../document/pages-left';
import { pagesApart, tablesApart } from '../document/split-tables';
import { pageOfPlace, type InnerPages, type PageOf } from '../document/inner-objects';
import { OneSize, bodyEmpty, bodyFromZones, hfFieldText, pageTotalOf, plainLook, sizeKind, boxesWithoutPageFields, withoutNumberOnce, withoutPageFields, zonesAsBody, zonesFor } from '../document/hf-bodies';
import { COL_GAP, MIN_PAPER, MOST_PAPER, MOST_SIZE, columnsOf as pageColumns, defaultHeaderFooter, roomyPage, flatRuns, type HeaderFooter, type HfBody, type HfKey, type HfZones, type NumberPlace } from '../document/document';
import { docCellAlign } from '../document/doc-layout';
import { ACS_LINE, GRID_LINE, line as ruleLine, resolveTable, type CellText, type StyleEdge } from '../document/table-styles';
import { keepDirectBorders, wordKind } from './docx-table-styles';
import { PAGE_SWITCHES, pageNumberAs, pageSwitchFormat, seqShowsOther, type FieldObj } from '../document/fields';
import { lookBudget, rowAheadIn } from './rtf-look';
import { linePoints } from '../text/line-spacing';
import { isRtf } from './doc-sniff';
import { chunkLostNote, TURNED_CELLS_NOTE, chunkKey } from './docx-base';

const TWIP = 20;
const twip = (pt: number) => Math.round(pt * TWIP);

/** A margin or a header's or footer's distance in twips as points: not negative (as docx-read reads Word's, Math.abs) and at most 22 inches, RTF's longest page. */
const pageTwips = (n: number | null, dflt: number): number => Math.min(Math.abs(n ?? dflt), 31680) / TWIP;
/** The byte that two hex digits give (\'hh); NaN when they are not two hex digits. hexLen: how many characters it takes (a brace or a backslash is not part of a damaged one). */
const hexLen = (s: string, at: number): number => (/[\\{}]/.test(s[at] ?? '') ? 0 : /[\\{}]/.test(s[at + 1] ?? '') ? 1 : 2);
const hexByte = (s: string, at: number): number => (/^[0-9a-f]{2}$/i.test(s.slice(at, at + 2)) ? parseInt(s.slice(at, at + 2), 16) : NaN);
/** A paper's width or height in points, 3 m at most (a poster is wider than 22 inches; a damaged file can give any): 0 when it is smaller than the least paper, on which nothing can be laid out (see onPaper). */
const paperTwips = (n: number | null, dflt: number): number => { const v = Math.min(MOST_PAPER, Math.abs(n ?? dflt) / TWIP); return v < MIN_PAPER ? 0 : v; };
/** A page with settings of its own put on it; but where one gives a side no paper can have, neither side of it: the page's paper as a whole. */
const onPaper = (page: PageSetup, own: Partial<PageSetup>): PageSetup => {
  const { cols, colGap, ...rest } = own;
  return { ...page, ...rest, ...(own.w === 0 || own.h === 0 ? { w: page.w, h: page.h } : {}), ...(cols ? { cols, colGap: colGap ?? COL_GAP } : {}) };
};
/** A column break before a table: in a paragraph 1 point high, as docx-write's. */
const COLUMN_GAP = '\\pard\\plain\\sl-20\\slmult0\\fs2{\\column}\\par\n';
/** A section's columns of text (RTF 1.9.1, Section Formatting Properties: \\cols and \\colsx); none said for one. */
const colsWords = (pg: PageSetup): string => { const { n, gap } = pageColumns(pg, Math.max(36, pg.w - pg.left - pg.right)); return n > 1 ? `\\cols${n}\\colsx${Math.round(gap * 20)}` : ''; };

/** Page number formats, as RTF's section words give them (RTF 1.9.1, Section Formatting Properties: \\pgndec, \\pgnucrm...). */
const PGN_FORMATS: Record<string, PageNumFormat> = { pgndec: 'decimal', pgnucrm: 'upperRoman', pgnlcrm: 'lowerRoman', pgnucltr: 'upperLetter', pgnlcltr: 'lowerLetter' };
const PGN_WORDS: Record<PageNumFormat, string> = { decimal: 'pgndec', upperRoman: 'pgnucrm', lowerRoman: 'pgnlcrm', upperLetter: 'pgnucltr', lowerLetter: 'pgnlcltr' };
/** The bookmark round a caption number that a cross-reference points at (docx-write.ts names it the same way). */
const refMark = (id: number): string => `_Ref${100000000 + id}`;

// ---------------------------------------------------------------- reading

/** A plain header or footer as its three places' text and where its page number is, with the size it needs (OneSize). */
interface PlainHf { zones: [string, string, string]; page: { zone: number; prefix: string } | null; full: boolean | undefined }
interface CharState {
  bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; dstrike?: boolean; sub?: boolean; sup?: boolean;
  /** Raised (or lowered, below 0) from the line in points (\\upN, \\dnN): read in an equation field's instruction. */
  raise?: number;
  /** The underline's kind by Word's name (none for a single line), and its color by number (\\ulcN). */
  ukind?: string; ucolor?: number;
  font?: number; size?: number; color?: number; highlight?: number; smallCaps?: boolean; allCaps?: boolean; hidden?: boolean;
  /**
   * A tracked change (RTF 1.9.1, Character Formatting Properties, and the Revision Table, \revtbl):
   * \deleted and \revised text, by its author (\revauthdelN, \revauthN: their place in \revtbl) and
   * when (\revdttmdelN, \revdttmN: a DTTM).
   */
  deleted?: boolean; revised?: boolean; authDel?: number; auth?: number; dttmDel?: number; dttm?: number;
  /** \ucN: how many characters after a \uN stand in for it. */
  uc: number;
  /** In a shape's own picture (its pib property). */
  inPib?: boolean;
  /** A footnote nested too deep (MAX_NOTE_NESTING), read as the text of the one round it: its \\ftnalt is not that one's. */
  flatNote?: boolean;
  /** In a group of shapes (\\shpgrp). */
  grouped?: boolean;
  /** What the group's text goes to. */
  dest: 'text' | 'skip' | 'bkmk' | 'bkmkend' | 'formfield' | 'ffname' | 'ffl' | 'listtxt' | 'fonttbl' | 'colortbl' | 'stylesheet' | 'pict' | 'footnote' | 'fldinst' | 'fldrslt' | 'listtbl' | 'leveltxt' | 'shpbody' | 'revtbl' | 'sp' | 'sn' | 'sv' | 'pib' | 'object' | 'nestprops' | 'xe' | 'txe';
}

interface ParaState {
  align?: Justify; spaceBefore?: number; spaceAfter?: number; indent?: number; firstLine?: number; indentRight?: number;
  line?: number; linePt?: number; lineRule?: 'exact' | 'atLeast'; /** \\slN and \\slmultN as read (lineSpacing). */ sl?: number; slmult?: boolean; style?: number; outline?: number; intbl?: boolean; keepNext?: boolean; list?: 'bullet' | 'number'; pageBreak?: boolean;
  /** Tab stops (\\txN), and the kind and leader (\\tqc, \\tldot...) of the next one. */
  tabs?: TabStop[]; tabKind?: TabStop['kind']; tabLeader?: TabStop['leader'];
  /** \\lsN and \\ilvlN: the list (by its override's number) and the level the paragraph is in. */
  ls?: number; ilvl?: number;
  /** Its lines (\\brdrt...), and its shading as a cell's: the background (\\cbpatN) and pattern (\\cfpatN) colors by number, and the pattern's hundredths of a percent (\\shadingN). */
  border?: ParaBorders; /** How far from the text each of them is, in points (\\brspN), where it says so. */ space?: Partial<Record<keyof ParaBorders, number>>; back?: number; fore?: number; shade?: number;
}
/** Which side of a paragraph a border word starts (RTF 1.9.1, Paragraph Borders); \\box is all four. */
const PARA_SIDES: Record<string, keyof ParaBorders> = { brdrt: 'top', brdrb: 'bottom', brdrl: 'left', brdrr: 'right', brdrbtw: 'between' };
/** The kinds of underline by Word's names (ECMA-376 Part 1, 17.18.99 ST_Underline), by RTF's words for them (RTF 1.9.1, Associated Character Properties: \\uld...). */
const UNDERLINES: Record<string, string> = {
  uld: 'dotted', uldash: 'dash', uldashd: 'dotDash', uldashdd: 'dotDotDash', uldb: 'double', ulhwave: 'wavyHeavy', ulldash: 'dashLong', ulth: 'thick', ulthd: 'dottedHeavy',
  ulthdash: 'dashedHeavy', ulthdashd: 'dashDotHeavy', ulthdashdd: 'dashDotDotHeavy', ulthldash: 'dashLongHeavy', ululdbwave: 'wavyDouble', ulw: 'words', ulwave: 'wave',
};
/** RTF's word for each kind, Excel's double accounting underline a plain double one. */
const UNDERLINE_WORDS = new Map([...Object.entries(UNDERLINES).map(([w, k]): [string, string] => [k, w]), ['doubleAccounting', 'uldb']]);
/** The most Word lets a paragraph's line stand from its text, in points (ECMA-376 Part 1, 17.3.1.24: w:space). */
const MAX_BORDER_SPACE = 31;
/** The usual distance of a side's line from the text, in points. */
const usualSpace = (side: string): number => (side === 'left' || side === 'right' ? BORDER_SPACE.x : BORDER_SPACE.y);
/** A paragraph's lines' distances from its text as docx-read keeps them with it (ParaStyle.wpx), where one isn't the usual. */
function spaceKept(b: ParaBorders, space: ParaState['space']): string | undefined {
  const own = Object.entries(space ?? {}).filter(([side, n]) => b[side as keyof ParaBorders] && n !== undefined);
  if (!own.some(([side, n]) => n !== usualSpace(side))) return undefined;
  return JSON.stringify({ bsp: JSON.stringify(Object.fromEntries(own.map(([side, n]) => [side, String(n)]))) });
}
/** The distances kept so with a paragraph, by its side; none for one that is no distance. */
function borderSpace(ps: ParaStyle): Partial<Record<string, number>> {
  const out: Partial<Record<string, number>> = {};
  try {
    const kept = JSON.parse((JSON.parse(ps.wpx ?? '{}') as Record<string, string>).bsp ?? '{}') as Record<string, unknown>;
    for (const side of Object.values(PARA_SIDES)) {
      const n = Object.hasOwn(kept, side) ? Number(kept[side]) : NaN;
      if (Number.isFinite(n)) out[side] = Math.min(MAX_BORDER_SPACE, Math.max(0, n));
    }
  } catch { return {}; }
  return out;
}
/** The lines of a paragraph read, each its own object, as the row's are used (withLines): those that are drawn, or none. */
function paraLines(b: ParaBorders | undefined): ParaBorders | undefined {
  const out: ParaBorders = {};
  for (const side of Object.values(PARA_SIDES)) { const x = b?.[side]; if (x && x.style !== 'none') out[side] = { ...x }; }
  return Object.keys(out).length ? out : undefined;
}
const clonePs = (p: ParaState): ParaState => (p.tabs ? { ...p, tabs: [...p.tabs] } : { ...p });

/** Destinations whose text isn't the document's. */
const SKIP = new Set(['info', 'xmlnstbl', 'sp', 'rsidtbl', 'generator', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'mmathPr', 'pgdsctbl', 'filetbl', 'objdata', 'objclass', 'objname', 'objalias', 'objsect', 'objtime', 'nonshppict', 'bkmkstart', 'bkmkend', 'annotation', 'atnid', 'atnauthor', 'pntext', 'pntxta', 'pntxtb', 'listtext', 'wgrffmtfilter', 'docvar', 'tc', 'tcn', 'userprops', 'fchars', 'lchars', 'falt', 'panose', 'template', 'operator']);
/** What a look ahead for a row passes over: those, and an embedded object, whose \result is read as its own. */
const PAST = new Set([...SKIP, 'object']);

/** The Windows code page of each font character set (\\fcharsetN, RTF 1.9.1's font table). */
// (0, ANSI, is left out: it means the file's own \\ansicpgN, not always 1252)
const CHARSET_CP: Record<number, number> = {
  128: 932, 129: 949, 130: 1361, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250, 77: 10000,
};

/** TextDecoder's names (the WHATWG Encoding Standard) for the code pages RTF names with \\ansicpgN. */
function cpLabel(cp: number): string | null {
  if (cp >= 1250 && cp <= 1258) return `windows-${cp}`;
  return ({ 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 65001: 'utf-8', 20866: 'koi8-r', 28591: 'iso-8859-1', 28592: 'iso-8859-2', 28595: 'iso-8859-5' } as Record<number, string>)[cp] ?? null;
}

/** The characters 80 to FF of the IBM PC's code pages 437 and 850 (Unicode's own tables of them, CP437.TXT and CP850.TXT), which TextDecoder doesn't have. */
const PC_CP = new Map([
  [437, 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0'],
  [850, 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0'],
]);

const decoders = new Map<number, TextDecoder | null>();
/** Bytes in a code page as text (cp1252 when the code page is one the browser can't decode). */
export function fromCodePage(bytes: number[], cp: number): string {
  const pc = PC_CP.get(cp);
  if (pc) return bytes.map((b) => (b < 0x80 ? String.fromCharCode(b) : pc[b - 0x80])).join('');
  if (cp !== 1252) {
    if (!decoders.has(cp)) {
      const label = cpLabel(cp);
      let d: TextDecoder | null = null;
      try { d = label ? new TextDecoder(label) : null; } catch { d = null; }
      decoders.set(cp, d);
    }
    const d = decoders.get(cp);
    if (d) return d.decode(new Uint8Array(bytes));
  }
  return bytes.map(fromCp1252).join('');
}

/** Said when a table in a table cell, a text box or a note is read as text: such a table is not kept as one. */
const NESTED_TABLE_NOTE = 'A table inside a table cell, a text box or a note was read as its text, with a tab after each cell.';
/** Said when an embedded object (\\object) came in as the picture it showed, as the text it showed, and when it had neither. */
const OBJECT_PICTURE_NOTE = 'Embedded objects (such as spreadsheets or equations) came in as the picture they showed: they can\'t be edited as objects, and saving keeps only the picture.';
const OBJECT_TEXT_NOTE = 'Embedded objects (such as spreadsheets or equations) came in as the text they showed: they can\'t be edited as objects, and saving keeps only the text.';
const OBJECT_LOST_NOTE = 'Some embedded objects (such as spreadsheets or equations) had no picture that can be shown here and were left out.';
const objectNote = (o: { shown: boolean; picture: boolean }): string => (o.picture ? OBJECT_PICTURE_NOTE : o.shown ? OBJECT_TEXT_NOTE : OBJECT_LOST_NOTE);
/** Said when a bitmap in a Windows Metafile is too large to work out, or the file's pictures have taken all the room there is for them. */
const WMF_LARGE_NOTE = 'Some pictures in the older Windows Metafile (WMF) format were too large to unpack: they show as gray boxes, and are saved back unchanged.';
/** Said when a picture is a Windows Metafile (WMF), kept but not drawn here (as docx-read's). */
const WMF_NOTE = 'Some pictures are in the older Windows Metafile (WMF) format, which can\'t be shown here yet: they show as gray boxes, and are saved back unchanged.';
/** Said when a table's cells could not be lined up by their edges. */
const JAGGED_TABLE_NOTE = 'A table whose rows have their column lines in too many different places was read with each row\'s cells side by side from the left: some cells may stand under another column.';
/**
 * The most notes and text boxes read inside one another (Word puts neither in a footnote or a text box
 * of its own; RTF can write any number). One deeper is read as text of the one round it: a document
 * of thousands of them, one in the next, overflowed the stack when it was read.
 */
const MAX_NOTE_NESTING = 8;
const DEEP_NOTES_NOTE = `Notes and text boxes nested more than ${MAX_NOTE_NESTING} levels deep were read as the text of the one round them.`;

const SYMBOLS: Record<string, string> = {
  emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', '~': '\u00a0', '-': '', _: '‑', zwj: '\u200d', zwnj: '\u200c',
};

/** Open an RTF file as a document. */
export function readRtf(bytes: Uint8Array): { doc: DocText; warnings: string[] } {
  // one character per byte, a block at a time (not one string append per byte)
  let src = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) src += String.fromCharCode(...bytes.subarray(i, i + CH));
  if (!isRtf(bytes)) throw new Error('Not an RTF file');
  // (what stands before its first brace, a UTF-8 mark say, is no text)
  src = src.slice(src.indexOf('{'));
  const reader = new RtfReader(src), got = reader.read();
  // (read again with the lists that can be worked out here in place of their lines: which ones is known only with the whole text read)
  const live = reader.liveLists(got.doc);
  return live.size ? new RtfReader(src, live).read() : got;
}

export { isRtf };

/** A note's or text box's paragraphs with the index entries and citations read in it (`cut`: how many paragraphs were taken off its start). */
function withListed(paras: ParaStyle[], listed: NoteState['listed'], cut = 0): ParaStyle[] {
  if (!listed || !paras.length) return paras;
  const out = paras.map((p) => ({ ...p }));
  for (const m of listed) {
    const p = out[Math.min(out.length - 1, Math.max(0, m.para - cut))];
    if (m.xe) (p.xe ??= []).push(m.xe);
    if (m.ta) (p.ta ??= []).push(m.ta);
  }
  return out;
}

/** Lists being counted: as they are shown here, and as Word counts each (by its key, the number each level has reached). */
interface ListCount { shown: ListCounter; words: Map<string, (number | undefined)[]> }
interface NoteState {
  /** The lists its paragraphs are counted in (countIn). */
  count?: ListCount;
  runs: TextRun[]; depth: number; end: boolean; ps: ParaState; soft: boolean;
  /** A footnote with Word's number in it (\chftn), so not a mark of its own. */
  numbered?: boolean;
  /** A text box's text (\shptxt), not a footnote's: its paragraphs' formatting. */
  box?: boolean; paras: ParaStyle[];
  /** Its paragraph breaks so far, and the index entries and marked citations in it, each with the paragraph it is in. */
  breaks?: number; listed?: { para: number; xe?: IndexMark; ta?: AuthorityMark }[];
  /** A header's or footer's text (\header, \footerf...): which one, and the bookmarks of the text's paragraph read before it. */
  hf?: HfKey; marks?: string[];
  /** A header or footer with a \\trowd of its own further on: its \\intbl paragraphs before the row are its cells. */
  rowAhead?: boolean;
  /** The index and authority entries read in the body's paragraph before a header or footer began: they stay the body's. */
  heldMarks?: { xe: IndexMark[]; ta: AuthorityMark[] };
  /** How many runs a header or footer had after its last table, and after a small paragraph that only keeps two tables apart. */
  tableEnd?: number; gapEnd?: number;
  /** The body's rows as they were where the note began: a table in a note is the note's, and the body's go on as they were. */
  body?: { rowDefined: boolean; rowEver: boolean; maybe: RtfReader['maybe']; held: ParaStyle[]; def: RowDef; noSect: boolean };
}
interface ShapeState {
  depth: number; l: number; t: number; r: number; b: number; xFrom?: 'page' | 'margin'; yFrom?: 'page' | 'margin' | 'para'; wr: number; behind: boolean; hadText: boolean; /** Its picture as its properties give it (pib), its turn and flips, and whether it is hidden. */ pib?: RtfReader['pict']; rot?: number; flipH?: boolean; flipV?: boolean; hidden?: boolean; /** A picture was read in its result. */ shown?: boolean;
  /** A picture shape's cropping (its cropFromLeft... properties), as fractions of the picture's size. */
  crop?: { l?: number; t?: number; r?: number; b?: number };
}

/** A cell of a row's definition (RTF 1.9.1, Table Definitions): its merges, lines, shading and where its text sits. */
interface CellDef {
  across?: 'first' | 'more'; down?: 'first' | 'more'; valign?: 'center' | 'bottom'; textDir?: TableCell['textDir']; borders?: CellBorders;
  /** Its shading: the background (\\clcbpatN) and pattern (\\clcfpatN) colors by number, and the pattern's hundredths of a percent (\\clshdngN). */
  back?: number; fore?: number; shade?: number;
}
/** A row's definition (\\trowd to the last \\cellxN): its left edge, its cells and their right edges (points), its own lines, and whether it is a heading (\\trhdr). */
interface RowDef { left: number; cellx: number[]; cells: CellDef[]; next: CellDef; borders: Partial<Record<StyleEdge, BorderLine>>; head: boolean }
const newRowDef = (): RowDef => ({ left: 0, cellx: [], cells: [], next: {}, borders: {}, head: false });

/** The way a cell's text runs (RTF 1.9.1, <cellflow>), by its word; \\cltxlrtb is across, as with none. */
const CELL_FLOWS: Record<string, TableCell['textDir']> = { cltxtbrl: 'tbRl', cltxbtlr: 'btLr', cltxlrtbv: 'lrTbV', cltxtbrlv: 'tbRlV' };
/** The word for each way (Word's tbLrV has none of its own in RTF 1.9.1: the nearest, text from top to bottom). */
const FLOW_WORDS: Record<NonNullable<TableCell['textDir']>, string> = { tbRl: '\\cltxtbrl', btLr: '\\cltxbtlr', lrTbV: '\\cltxlrtbv', tbRlV: '\\cltxtbrlv', tbLrV: '\\cltxtbrl' };
/** Which side of a cell (\\clbrdrt...) or a row (\\trbrdrt..., \\trbrdrh and \\trbrdrv between its cells) a border word starts. */
const CELL_SIDES: Record<string, BorderSide> = { clbrdrt: 'top', clbrdrl: 'left', clbrdrb: 'bottom', clbrdrr: 'right' };
const ROW_SIDES: Record<string, StyleEdge> = { trbrdrt: 'top', trbrdrl: 'left', trbrdrb: 'bottom', trbrdrr: 'right', trbrdrh: 'insideH', trbrdrv: 'insideV' };
/** The kinds of line (RTF 1.9.1, Paragraph Borders: \\brdrs...) as those drawn here. */
const BORDER_KINDS: Record<string, BorderLine['style']> = {
  brdrs: 'single', brdrth: 'single', brdrsh: 'single', brdrhair: 'single', brdrinset: 'single', brdroutset: 'single', brdremboss: 'single', brdrengrave: 'single', brdrwavy: 'single', brdrframe: 'single',
  brdrdb: 'double', brdrtriple: 'double', brdrwavydb: 'double', brdrdot: 'dotted', brdrdash: 'dashed', brdrdashsm: 'dashed', brdrdashd: 'dashed', brdrdashdd: 'dashed', brdrdashdot: 'dashed', brdrdashdotdot: 'dashed', brdrdashdotstr: 'dashed',
  brdrnone: 'none', brdrnil: 'none', brdrtbl: 'none',
};
const borderKind = (w: string): BorderLine['style'] | undefined => (Object.hasOwn(BORDER_KINDS, w) ? BORDER_KINDS[w] : /^brdr(tnth|thtn)/.test(w) ? 'double' : undefined);
/** The kinds of line kept by Word's name for them (BorderLine.word; ECMA-376 Part 1, 17.18.2 ST_Border). */
const WORD_BORDERS: Record<string, string> = {
  brdrdashdot: 'dotDash', brdrdashdotdot: 'dotDotDash', brdrtriple: 'triple', brdrdashsm: 'dashSmallGap', brdrdashd: 'dotDash', brdrdashdd: 'dotDotDash', brdrdashdotstr: 'dashDotStroked', brdrwavy: 'wave', brdrwavydb: 'doubleWave',
  brdremboss: 'threeDEmboss', brdrengrave: 'threeDEngrave', brdrinset: 'inset', brdroutset: 'outset',
  brdrtnthsg: 'thinThickSmallGap', brdrthtnsg: 'thickThinSmallGap', brdrtnthtnsg: 'thinThickThinSmallGap', brdrtnthmg: 'thinThickMediumGap', brdrthtnmg: 'thickThinMediumGap', brdrtnthtnmg: 'thinThickThinMediumGap',
  brdrtnthlg: 'thinThickLargeGap', brdrthtnlg: 'thickThinLargeGap', brdrtnthtnlg: 'thinThickThinLargeGap',
};
/** RTF's word for each of those kinds (the last of two that mean one). */
const BORDER_WORDS = new Map(Object.entries(WORD_BORDERS).map(([w, k]): [string, string] => [k, w]));
/** Two rows' edges no farther apart than this (points) are one column's, as Word takes them. */
const EDGE_NEAR = 6;
/** The width a cell is given where the file gives it none (its edge is not past the one before). */
const NO_WIDTH = 12;

/** The longest raised text before a note and at its start that is taken as its mark (cut to MAX_NOTE_MARK): longer is text. */
const MOST_MARK = 60;
/** An index entry's or a marked citation's instruction (Word's XE and TA fields). */
const MARK_FIELD = /^\s*(XE|TA)\b/i;
interface ListLines { at: number; o: Extract<DocObject, { kind: 'toc' | 'tof' | 'index' | 'toa' }>; /** Its paragraphs: the first, and the one after the last. */ from: number; to: number }
/** The most list fields looked at to be made live (each is worked out from the whole text); the rest keep their lines. */
const MAX_LISTS = 100;

/** Spaces a field's result starts with, and the look they were read in, with those of fields in it that ended, each field's as its own list (Field.lead): joined
 *  without a copy, so that many fields, side by side or one in another, are read in step with their number. */
interface LeadPiece { text: string; st: CharState }
type Lead = (LeadPiece | Lead)[];
/** The pieces of such spaces in order. */
function leadPieces(lead: Lead): LeadPiece[] {
  const out: LeadPiece[] = [], open: { of: Lead; at: number }[] = [{ of: lead, at: 0 }];
  // bounded: each list is gone through once
  while (open.length) {
    const top = open[open.length - 1];
    if (top.at >= top.of.length) { open.pop(); continue; }
    const x = top.of[top.at++];
    if (Array.isArray(x)) open.push({ of: x, at: 0 }); else out.push(x);
  }
  return out;
}
/** Whether blank text of a field that begins in `outer` waits after spaces there, or in a field round that (Field.lead). */
const leadWaits = (outer: Field | null): boolean => !!outer && !outer.shown && (!!outer.lead || !!outer.waits);

interface Field {
  inst: string; depth: number; link?: string; outer: Field | null;
  /** Its result showed something (text or an object). */
  shown?: boolean;
  /** Whether it is an EQ field (found once), and the spaces its result starts with, shown once something follows them. */
  eq?: boolean; lead?: Lead;
  /** Whether a field round it that has shown nothing yet had such spaces (lead) when this one began: they change only once something is shown (outerLead), so
   *  the fields round it, thousands in a crafted file, are not gone through for every space. */
  waits?: boolean;
  /** Its instruction is an EQ field's (isEqCode). */
  eqCode?: boolean;
  /** Its result has hidden text. */
  hidden?: boolean;
  /** Its instruction, read so far, is inside a quoted argument. */
  quoted?: boolean;
  /** In the instruction of another field (or in that field's result): what it shows belongs to that instruction, not to the text. */
  inCode?: boolean;
  /** Its instruction starts in text deleted with Track Changes: the field is deleted whole. */
  gone?: boolean;
  /** How the text of an EQ field's instruction looks (eqLook). */
  looks?: EqLook[];
  /** One in an index entry's own text (\\xe). */
  entry?: boolean;
  /** A cross-reference to a caption's label and number (a REF field), put in the text with its first words, which it gathers. */
  ref?: { name: string; /** What it shows is all gathered, or can't be. */ over?: boolean };
  /** A drop-down form field's settings (\\formfield): its name, its entries as written, and the one chosen and the one to begin with, by their places. */
  drop?: { name: string; entries: string[]; res?: number; def?: number };
  /** A page number field in a header or footer: the field (in the look of its result's text), not its text. */
  page?: { code: 'page' | 'numpages'; placed: boolean; /** Its code, when it has a number format of its own. */ instr?: string; /** Its result is hidden text (\\v), so it shows nothing. */ hid?: boolean };
  /** Its place in the file. */
  at: number;
  /** Its result has begun, or it was put in as a list (listField): it isn't asked again at the field's end. */
  asked?: boolean;
  /** A contents, an index or another list whose lines are being read as text (listField). */
  list?: ListLines;
  /** A caption's or a compound's number (a SEQ field): the number, as this program's own, in the look of its result's text. */
  seq?: { name: string; placed: boolean; /** Counted but shown as nothing (a \\h field, or one whose result is hidden text). */ hid?: boolean; /** The number the hidden result cached, which a later \\s or \\r reads. */ cache?: string; /** The switches as written. */ switches: string; /** One kept as Word had it (DocObject seq's switches): the object, gathering the text it showed. */ kept?: Extract<DocObject, { kind: 'seq' }> };
}

/**
 * The hidden bookmarks (_Ref and the like: a cross-reference's, in Word and here) that have a SEQ field begin inside them, in lower
 * case, found before the text is read as a reference can come before its caption. One pass: a SEQ takes all that are open.
 */
function captionMarksIn(src: string): Set<string> {
  const out = new Set<string>(), open = new Set<string>();
  // (in small letters only in a field's instruction: "RNA-seq" in a heading is a word)
  let instruction = false;
  for (const m of src.matchAll(/\\bkmk(start|end) ?(_[^{}\\\r\n]*)|\\(fldinst|fldrslt|par)(?![a-z])|\b[Ss][Ee][Qq]\b/g)) {
    if (m[3]) { instruction = m[3] === 'fldinst'; continue; }
    if (!m[1] && m[0] !== 'SEQ' && !instruction) continue;
    const name = m[2]?.trim().toLowerCase();
    if (!name) { for (const o of open) out.add(o); open.clear(); } else if (m[1] === 'start') open.add(name); else open.delete(name);
  }
  return out;
}

/** One level of a list in the list table (\listlevel): its number format (\levelnfc), start (\levelstartat) and text. */
interface LevelDef { nfc: number; start: number; text: string; /** The font of its number or bullet (\f). */ font?: number }

/** The words a placeable metafile's file starts with ([MS-WMF] 2.3.2.3, META_PLACEABLE), and how many bytes that header takes. */
const PLACEABLE = [0xd7, 0xcd, 0xc6, 0x9a], PLACEABLE_SIZE = 22;
const isPlaceable = (b: Uint8Array): boolean => PLACEABLE.every((x, i) => b[i] === x);

/**
 * A WMF file of the metafile in an RTF picture (\\wmetafileN), `w` by `h` points: RTF leaves out the placeable header the
 * file starts with ([MS-WMF] 2.3.2.3: its key, its box in units of so many to the inch, and a checksum of its words), which
 * other programs take its size from. Null when it is not a metafile (2.3.2.2, META_HEADER: type 1 or 2, a header of 9 words).
 */
function wmfFile(b: Uint8Array, w: number, h: number): Uint8Array | null {
  const at = isPlaceable(b) ? PLACEABLE_SIZE : 0;
  if (b.length < at + 18 || (b[at] !== 1 && b[at] !== 2) || b[at + 1] !== 0 || b[at + 2] !== 9 || b[at + 3] !== 0) return null;
  if (at) return b;
  const out = new Uint8Array(PLACEABLE_SIZE + b.length), v = new DataView(out.buffer);
  out.set(PLACEABLE);
  // (twips, or fewer to the inch for a picture too large for a 16-bit number of them)
  const inch = Math.min(1440, Math.max(1, Math.floor((32767 * 72) / Math.max(w, h, 1))));
  v.setUint16(10, Math.max(1, Math.round((w * inch) / 72)), true);
  v.setUint16(12, Math.max(1, Math.round((h * inch) / 72)), true);
  v.setUint16(14, inch, true);
  let sum = 0;
  for (let k = 0; k < 20; k += 2) sum ^= v.getUint16(k, true);
  v.setUint16(20, sum, true);
  out.set(b, PLACEABLE_SIZE);
  return out;
}

/** A page break before the first paragraph of a table's first cell (\\pagebb), which Word starts the table on a new page for: the table's own, taken off the cell. */
function takePageBreak(t: TableData): ParaStyle {
  const cell = t.rows[0]?.[0], first = cell?.paras?.[0];
  if (!first?.pageBreak) return {};
  const { pageBreak: _p, ...rest } = first;
  const paras = [rest, ...cell.paras!.slice(1)];
  if (paras.some((p) => Object.values(p).some((v) => v !== undefined))) cell.paras = paras;
  else delete cell.paras;
  return { pageBreak: true };
}

/**
 * A device-dependent bitmap's pixels (RTF 1.9.1, Pictures: \\wbitmapN, its bits a pixel \\wbmbitspixelN, 1 when not given, and
 * its bytes a row \\wbmwidthbytesN) as a packed DIB, stored top down with rows of whole 4 bytes. Null for one that says
 * nothing of its colors (4, 8 and 16 bits a pixel, which the screen it came from gave), or whose bytes are not its size.
 */
function dibOfDdb(b: Uint8Array, p: { w?: number; h?: number; planes?: number; bits?: number; stride?: number }): Uint8Array | null {
  const { w = 0, h = 0, planes = 1, bits = 1 } = p;
  if (!w || !h || planes !== 1 || ![1, 24, 32].includes(bits)) return null;
  const row = Math.ceil(w * bits / 8), stride = p.stride ?? row + row % 2;
  if (stride < row || stride * h > b.length) return null;
  const full = Math.ceil(row / 4) * 4, start = bits === 1 ? 48 : 40;
  const out = new Uint8Array(start + full * h);
  const v = new DataView(out.buffer);
  v.setUint32(0, 40, true); v.setInt32(4, w, true); v.setInt32(8, -h, true); v.setUint16(12, 1, true); v.setUint16(14, bits, true);
  // (a one-color bitmap: 0 is black and 1 white)
  if (bits === 1) out.set([0, 0, 0, 0, 255, 255, 255, 0], 40);
  for (let i = 0; i < h; i++) out.set(b.subarray(i * stride, i * stride + row), start + i * full);
  return out;
}

/**
 * A tracked change's date and time from RTF's DTTM (RTF 1.9.1, Character Formatting Properties: \revdttmN; the DTTM
 * structure, [MS-DOC] 2.9.75): minutes in bits 0 to 5, the hour in 6 to 10, the day of the month in
 * 11 to 15, the month in 16 to 19 and the year less 1900 in 20 to 28; '' when not given or not a date.
 * It is the writer's local clock time, kept as docx-read.ts keeps Word's w:date, which is that time
 * too though it ends in Z (docx-base.ts, toWordDate): the same change has the same date from either file.
 */
function dttmDate(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n) || n === 0) return '';
  const v = n >>> 0;
  const min = v & 0x3f, hr = (v >>> 6) & 0x1f, day = (v >>> 11) & 0x1f, mon = (v >>> 16) & 0xf, yr = 1900 + ((v >>> 20) & 0x1ff);
  if (!day || !mon || mon > 12 || hr > 23 || min > 59) return '';
  // (a day the month doesn't have, February 31, is no date)
  if (new Date(Date.UTC(yr, mon - 1, day)).getUTCDate() !== day) return '';
  const two = (k: number) => String(k).padStart(2, '0');
  return `${yr}-${two(mon)}-${two(day)}T${two(hr)}:${two(min)}:00Z`;
}

/** A picture shape's cropping properties (RTF 1.9.1, Drawing Object Properties; [MS-ODRAW] 2.3.23, Blip properties): 65536ths of the picture cut off each side. */
const SHAPE_PROPS = new Set(['cropFromLeft', 'cropFromTop', 'cropFromRight', 'cropFromBottom', 'rotation', 'fFlipH', 'fFlipV', 'fHidden']);

/** RTF's \levelnfc numbering formats as ours (RTF 1.9.1, List Table: 0 Arabic, 1 and 2 upper and lower Roman, 3 and 4 upper and lower letters). */
const NFC_FORMAT: Record<number, NumFormat> = { 0: 'decimal', 1: 'upperRoman', 2: 'lowerRoman', 3: 'upperLetter', 4: 'lowerLetter', 22: 'decimal' };
const FORMAT_NFC: Record<NumFormat, number> = { decimal: 0, upperRoman: 1, lowerRoman: 2, upperLetter: 3, lowerLetter: 4 };

/**
 * Where a HYPERLINK field goes (RTF 1.9.1, Fields): its quoted address, with \l's place in the file
 * after a # ("#name" alone for a bookmark here); null for any other field.
 */
export function hyperlinkOf(inst: string): string | undefined {
  const got = hyperlinkParts(inst, true);
  if (!got) return undefined;
  return got.file ? linkFromTarget(got.file, got.mark) : `#${got.mark}`;
}

/** A section as read (see RtfReader.first): where it starts (its first paragraph), how, and its own settings. */
interface SectState { at: number; kind: BreakKind; hfs: Map<HfKey, HfBody>; titlePg: boolean; pgnStart?: number; restart?: boolean; pgnFormat?: PageNumFormat; pageSwitch?: PageNumFormat; page: Partial<PageSetup> }
/** A section's properties (RTF 1.9.1, Section Formatting Properties) that are read here. */
const SECT_WORDS = new Set(['sectd', 'sbknone', 'sbkcol', 'sbkpage', 'sbkeven', 'sbkodd', 'titlepg', 'pgnstarts', 'pgnrestart', 'pgncont', ...Object.values(PGN_WORDS), 'pgwsxn', 'pghsxn', 'marglsxn', 'margrsxn', 'margtsxn', 'margbsxn', 'headery', 'footery', 'cols', 'colsx']);
/** What says that the properties of a section are over: a paragraph's end or a row's own. */
const SECT_ENDS = new Set(['par', 'cell', 'row', 'trowd', 'sect']);
const newSect = (at: number): SectState => ({ at, kind: 'nextPage', hfs: new Map(), titlePg: false, page: {} });

/**
 * How many bytes the character that starts with byte `b` takes in code page `cp`. Lead byte ranges are
 * those of the decoders in the WHATWG Encoding Standard: Shift_JIS (932) 81 to 9F and E0 to FC (A1 to DF
 * are single-byte katakana), GBK (936), EUC-KR (949) and Big5 (950) 81 to FE; UTF-8's lead bytes (C0 and up).
 */
function charLen(cp: number, b: number): number {
  if (cp === 65001) return b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
  if (cp === 932) return (b >= 0x81 && b <= 0x9f) || (b >= 0xe0 && b <= 0xfc) ? 2 : 1;
  if (cp === 936 || cp === 949 || cp === 950) return b >= 0x81 && b <= 0xfe ? 2 : 1;
  return 1;
}

/** How many bytes the last character of a run of bytes still needs (0 when it is whole). */
function pendingBytes(bytes: number[], cp: number): number {
  let need = 0;
  for (const b of bytes) need = need > 0 ? need - 1 : charLen(cp, Number.isNaN(b) ? 0x3f : b) - 1;
  return need;
}

/** A space or an indent in points, from twips: no more than Word's own most, 22 inches (a damaged file can say anything). */
const spaceOf = (twips: number): number => Math.max(-31680, Math.min(31680, twips)) / TWIP;

class RtfReader {
  private i = 0;
  private b = new DocBuilder();
  private warnings = new Set<string>();
  private tableCells = new CellRoom(this.warnings);
  private fonts = new Map<number, string>();
  /** Each font's code page, from its character set (\fcharset). */
  private fontCp = new Map<number, number>();
  /** The file's code page for \'hh characters (\ansicpg; Windows-1252 when it says none). */
  private cp = 1252;
  /** What the bitmaps in this file's Windows Metafiles may take in all, read 6 bytes a pixel (dibInWmf). */
  private wmfBudget = unpackBudget(MOST_UNPACKED_IN_ALL);
  /** The paragraph being read began after a line break (\line): a soft line of the one before. */
  private soft = false;
  /** The shape property being read (\sn, \sv). */
  private spName = '';
  private spValue = '';
  /** The authors of tracked changes (\revtbl), and the one being read. */
  private authors: string[] = [];
  private revName = '';
  private colors: (string | undefined)[] = [];
  private styles = new Map<number, string>();
  private st: CharState = { uc: 1, dest: 'text' };
  private stack: CharState[] = [];
  private ps: ParaState = {};
  private psStack: ParaState[] = [];
  /** Where in psStack the saved states in a table cell (intbl) are, lowest first: what a row's end clears. */
  private intblAt: number[] = [];
  /** How deep the stylesheet's group is (its entries are the groups just inside it). */
  private sheetDepth = -1;
  private defaultFont = 0;
  private page: Partial<DocText['page']> = {};
  /** \deftab: the default tab stops apart (points), when not 0.5 in. */
  private defaultTab: number | undefined;
  // the destination being collected
  private fontNum = 0;
  private name = '';
  private rgb: [number, number, number] | null = null;
  private styleNum = 0;
  private pict: { hex: string; bins: Uint8Array[]; type?: string; w?: number; h?: number; goalW?: number; goalH?: number; scaleX?: number; scaleY?: number; cropL?: number; cropR?: number; cropT?: number; cropB?: number; /** A Windows bitmap's planes, bits a pixel and bytes a row (\\wbmplanesN and the rest). */ planes?: number; bits?: number; stride?: number } | null = null;
  /** Footnotes and text boxes being read (one inside another stacks): their runs, kept apart from the text. */
  private notes: NoteState[] = [];
  private get note(): NoteState | null { return this.notes[this.notes.length - 1] ?? null; }
  /** Shapes being read (\shp), the innermost last. */
  private shapes: ShapeState[] = [];
  private get shape(): ShapeState | null { return this.shapes[this.shapes.length - 1] ?? null; }
  /** The stylesheet's alignment of each style (\sN), as its definition says. */
  private styleAlign = new Map<number, Justify>();
  private curStyleAlign: Justify | undefined;
  /** Normal's (style 0's) font and size in the stylesheet, when it gives them: else the file's default font (\\deff) at RTF's 12 pt. */
  private normalFont: number | undefined;
  private normalSize: number | undefined;
  /** Bookmarks (\bkmkstart) met in the paragraph being read. */
  private marks: string[] = [];
  /** Index entries and marked citations (XE and TA fields) met in the body paragraph being read. */
  private xe: IndexMark[] = [];
  private ta: AuthorityMark[] = [];
  private bkmkName = '';
  /** The text of a list item's number (\listtext) when its list isn't in the list table, put in the text. */
  private listText = '';
  private pendingText = '';
  /** What the list counter here would number the body's paragraphs, and what Word would, level by level, in each list. */
  private body: ListCount = { shown: new ListCounter(), words: new Map() };
  private footWords: ListCount['words'] = new Map();
  private endWords: ListCount['words'] = new Map();
  /** A field being read (a HYPERLINK field's result is the link's text), and the field it is in. */
  private field: Field | null = null;
  // the list table: each list's levels by its id, and which list each \lsN is
  private lists = new Map<number, LevelDef[]>();
  private overrides = new Map<number, { id: number; starts: Map<number, number | undefined> }>();
  private curOver: { id: number; starts: Map<number, number | undefined> } | null = null;
  private overLevel = -1;
  private listMode: 'list' | 'over' | null = null;
  private curLevels: LevelDef[] = [];
  private levelText = '';
  private schemeCache = new Map<LevelDef[], string | undefined>();
  // a table being read: rows of cells, each with its definition
  private row: TableCell[] = [];
  private rows: { cells: TableCell[]; def: RowDef; /** The tracked change its end is marked with (\\row in deleted or inserted text): the row's, as Word marks it. */ rev?: string }[] = [];
  /** The definition of the row being read, and the line of it being read (\\clbrdrt...). */
  private def: RowDef = newRowDef();
  private edge: BorderLine | null = null;
  /** `edge` of each group round the one being read. */
  private edges: (BorderLine | null)[] = [];
  /** The line last given as a thick one (\\brdrth). */
  /** The lines \\brdrth has made twice as thick (one can be left for a group inside it and gone on with). */
  private thickEdges = new WeakSet<BorderLine>();
  /** The embedded objects being read (\\object), the innermost last, and whether each has shown something, and a picture. */
  private objects: { depth: number; shown: boolean; picture: boolean }[] = [];
  /** A nested table's row has just ended (\\nestrow): the {\\nonesttables\\par} after it ends it again. */
  private nestEnded = false;
  /** Where the paragraphs of the text stand after the table put in last, and after the small paragraph that only keeps two tables apart (see isGap). */
  private tableEnd = -1;
  private gapEnd = -1;
  /** The font of a SYMBOL field's character, over the text's. */
  private signFont: string | undefined;
  /** The text read now is a SYMBOL field's own character (symbolField), kept though it is only a space. */
  private ownSign = false;
  /** A \\sect was read in a note or a row's cell, where no section begins: its properties right after it (SECT_WORDS) are not read either. */
  private noSect = false;
  /** A row has been set out (\\trowd) somewhere in the file: \\intbl means a table cell only after one. */
  private rowDefined = false;
  /** A \\trowd has been read in the body (a header's or note's own are not counted): a \\intbl after a table is closed may be a row's cell with no \\trowd of its own. */
  private rowEver = false;
  /**
   * A \\intbl read where no row is set out (before the first \\trowd, or after a table is closed): its paragraphs are kept
   * as cells until it is clear what they are. A \\trowd before the cells are over makes them a row's; a \\cell and then
   * a \\row, with a row set out earlier in the file, makes them a row too; anything else makes them ordinary paragraphs.
   */
  private maybe: { raw: { runs: TextRun[]; paras: ParaStyle[]; tail?: ParaStyle }[]; cells: number; /** A \\sect or \\page read in these cells, and where (the cell, and the paragraphs of it ended before): put in the body only if the cells are not a row's. */ breaks?: { kind: 'sect' | 'page'; cell: number; paras: number; /** The section a \\sect begins: what is said about it after the break is kept here. */ sec?: SectState }[]; /** The section before the first \\sect among them, and whether it was a later one: gone back to if the cells are a row's. */ was?: { sec: SectState; later: boolean } } | null = null;
  /** Empty paragraphs that stand between a row's cells, put after the table when it ends. */
  private held: ParaStyle[] = [];
  private cell: { runs: TextRun[]; paras: ParaStyle[]; /** Its lists as they are shown: each cell's are counted by themselves. */ shown?: ListCounter } = { runs: [], paras: [] };

  /** Saved here (writeRtf names this program as the file's generator): its tables as wide as they were made. */
  private own: boolean;
  /** A paragraph was begun (\\pard) since the last \\par or the end of a row: a \\sect after it ends an empty paragraph of a file saved here, and after a table's last \\row it ends none. */
  private pardBegun = false;
  /**
   * A row ended with no paragraph since: a \\pard right after it is not a paragraph begun (files saved by an earlier build ended each table with
   * `\\pard\\plain ` before \\sect) unless it carries paragraph settings, as the paragraph of a file saved now does (\\ql...).
   */
  private pardAfterRow = false;
  /** A \\pard met right after a row (see pardAfterRow), with no paragraph ended since. */
  private pardRowSeen = false;
  /**
   * Each section's headers and footers, Different First Page (\\titlepg), page numbers and how it
   * starts, as read: the first section's are the document's, each later one's (after a \\sect) its
   * own section break's. Different Odd & Even Pages (\\facingp) is the document's.
   */
  private first: SectState = newSect(0);
  private sec: SectState = this.first;
  private later: SectState[] = [];
  private facing = false;
  /** Past the first section (\\sect): a later section's page settings are not the document's. */
  private laterSect = false;
  /** The page number fields read in headers and footers. */
  private pageFields = new Set<number>();

  /** The cross-references to captions, settled at the end; the bookmarks round a caption number (lower case); those open here with no number met yet. */
  private captionRefs = new CaptionRefs();
  private captionMarks: Set<string>;
  private openCaptions = new Set<string>();
  /** Those begun and not ended yet, whether a caption number came or not, and all begun so far. */
  private captionsNow = new Set<string>();
  private captionsBegun = new Set<string>();
  /** The caption number right before what is read next, if one is. */
  private endSeq: DocObject | null = null;
  /** The cross-reference whose text is being gathered, and that text. */
  private openRef: { field: Field; shown: { runs: TextRun[] } } | null = null;
  /** Something else follows in the text (an object, a paragraph's or cell's end, a note, another field's text): what the reference shows after it stays there, as text. */
  private splitRef(): void {
    this.endSeq = null;
    if (!this.openRef) return;
    this.openRef.field.ref!.over = true;
    this.captionRefs.split(this.openRef.shown);
    this.openRef = null;
  }

  /** `live`: the list fields (by their place in the file) put in as this program's own; none on a first reading (see liveLists). */
  constructor(private src: string, private live: ReadonlySet<number> = new Set()) {
    this.lookWork = lookBudget(src.length);
    this.captionMarks = captionMarksIn(src);
    this.own = src.includes('{\\*\\generator Chemweave;}');
  }

  read(): { doc: DocText; warnings: string[] } {
    const s = this.src;
    while (this.i < s.length) {
      const c = s[this.i];
      if (c === '{') {
        this.stack.push({ ...this.st });
        if (this.ps.intbl) this.intblAt.push(this.psStack.length);
        this.psStack.push(clonePs(this.ps));
        // (a line's words in a group are that group's own)
        this.edges.push(this.edge);
        this.edge = null;
        this.i++;
        this.groupOpened();
      }
      else if (c === '}') {
        this.groupClosing();
        this.st = this.stack.pop() ?? this.st;
        this.edge = this.edges.pop() ?? null;
        // (the root group's end keeps the last paragraph's settings, for a last paragraph the file ends without \par)
        const inner = this.ps;
        this.ps = this.psStack.pop() ?? this.ps;
        if (!this.psStack.length) this.ps = inner;
        if (this.intblAt.length && this.intblAt[this.intblAt.length - 1] >= this.psStack.length) this.intblAt.pop();
        this.i++;
        if (this.pendingText) { const t = this.pendingText; this.pendingText = ''; this.chars(t, true); }
      }
      else if (c === '\\') this.control();
      else if (c === '\r' || c === '\n') this.i++;
      else {
        let j = this.i;
        while (j < s.length && !'{}\\\r\n'.includes(s[j])) j++;
        const text = s.slice(this.i, j);
        const bytes = this.st.dest !== 'pict' && /[\u0080-\u00ff]/.test(text) ? Array.from(text, (ch) => ch.charCodeAt(0) & 0xff) : null;
        // (a run that ends on a lead byte still waiting for its trail byte goes on past the break: \'hh, a line break or an escaped brace)
        if (bytes && pendingBytes(bytes, this.codePage()) > 0) {
          this.i = j;
          this.moreBytes(bytes);
          this.chars(fromCodePage(bytes.map((b) => (Number.isNaN(b) ? 0x3f : b)), this.codePage()));
        } else {
          this.chars(this.literal(text));
          this.i = j;
        }
      }
    }
    // (input that stops inside a note or a text box keeps what was read of it)
    while (this.note) this.endNote();
    for (const ob of this.objects) this.warnings.add(objectNote(ob));
    this.settleMaybe(true);
    // (a last paragraph the file ends without \\par keeps its own settings, as Word reads it)
    if (this.b.hasText && (!this.ps.intbl || this.marks.length || this.xe.length || this.ta.length)) this.par();
    // (input that ends inside a table cell, with no \\cell or \\row: the cell's text is kept as a cell of a last row, not lost)
    // (an open cell of only spaces or an empty paragraph, as after a row's \\row, is no cell: it makes no row of its own)
    if (this.cellHasContent() || this.row.length) { if (!this.cellHasContent()) this.cell = { runs: [], paras: [] }; this.endRow(); }
    this.flushTable();
    // (the document's paper, \\paperw and the like, that \\sectd puts back; the first section's own on it)
    const paper = onPaper(this.b.doc.page, this.page);
    const page = roomyPage(onPaper(paper, this.first.page));
    const hf = this.headerFooter(this.first);
    const numFormat = this.first.pgnFormat ?? this.first.pageSwitch;
    const doc = this.b.finish({ page, hf, ...(numFormat && numFormat !== 'decimal' ? { numFormat } : {}), ...(this.defaultTab !== undefined ? { defaultTab: this.defaultTab } : {}) });
    this.sections(doc, paper, page);
    // (finish kept the objects the text and the first section's headers use: a picture, table or
    // page number field only in a later section's header or footer is kept too)
    if (this.later.length) {
      const used = usedObjects({ ...doc, objects: this.b.objects });
      for (const id of used) if (this.b.objects[id] && !doc.objects[id]) doc.objects[id] = this.b.objects[id];
    }
    this.captionRefs.settle(doc);
    withoutEntryMarks(doc);
    return { doc, warnings: [...this.warnings] };
  }

  /**
   * The later sections read, each as the section break on its first paragraph: how it starts, its
   * paper and margins where it gives them, its page numbers, and its own headers and footers; a
   * section with none takes the section before's (Word's Link to Previous, as RTF has it), and one
   * with only some takes the others from the section before, as docx-read reads Word's.
   */
  private sections(doc: DocText, page: PageSetup, firstPage: PageSetup): void {
    let hfs = this.first.hfs, was = firstPage, owner = doc.hf, last = doc.hf, shownFirst = false;
    for (const [k, s] of this.later.entries()) {
      if (s.at <= 0 || s.at >= doc.paras.length) continue;
      // (one with no text before the next section begins is the next one's: how it starts, unless it starts on the same page; its headers and numbers, where that gives none)
      const after = this.later[k + 1];
      if (after?.at === s.at) {
        after.hfs = new Map([...s.hfs, ...after.hfs]);
        if (after.kind === 'continuous') after.kind = s.kind;
        // (one that says its numbers go on, \\pgncont, has said so)
        if (after.restart === undefined && s.restart) { after.restart = true; after.pgnStart ??= s.pgnStart; }
        continue;
      }
      const own = s.hfs.size > 0;
      // (one with only a first page header and footer of its own, which a linked section's own Different First
      // Page or Number the First Page can say, is linked, as docx-read reads Word's)
      const hf = own ? this.headerFooter({ ...s, hfs: new Map([...hfs, ...s.hfs]) }) : owner;
      const objects = this.b.objects, firstOnly = own && [...s.hfs.keys()].every((k) => k.startsWith('first'));
      let as = firstOnly ? asLinked(owner, hf, s.titlePg, undefined, objects) : own ? null : linkedInFile(owner, last, s.titlePg, objects);
      // (or the first page header and footer the section it is linked to kept, where none between has shown another)
      const kept = !as && firstOnly && !shownFirst ? withKeptFirst(owner, hf) : null;
      if (kept && (as = asLinked(kept, hf, s.titlePg, undefined, objects))) Object.assign(owner, kept);
      shownFirst = !!as && (shownFirst || !!linkedHf(owner, as.titlePg, as.firstNumber).firstPage);
      if (own) last = hf;
      // (a first page's of its own goes on to a later section without one, linked or not)
      if (own) hfs = new Map([...hfs, ...s.hfs]);
      if (!as) owner = hf;
      // (its paper and margins: the document's with its own on them; kept on the section only where
      // they differ from the section before's, which a section without its own takes)
      const pg = roomyPage(onPaper(page, s.page));
      const differs = (Object.keys({ ...was, ...pg }) as (keyof PageSetup)[]).some((k) => pg[k] !== was[k]);
      was = pg;
      const format = s.pgnFormat ?? s.pageSwitch;
      const brk: SectionBreak = {
        kind: s.kind,
        ...(differs ? { page: pg } : {}),
        ...(as ?? { hf }),
        ...(s.restart ? { restart: s.pgnStart !== undefined && s.pgnStart >= 0 && s.pgnStart < 1e6 ? Math.round(s.pgnStart) : 1 } : {}),
        ...(format && format !== 'decimal' ? { format } : {}),
      };
      doc.paras[s.at] = { ...doc.paras[s.at], section: brk };
    }
  }

  /**
   * A field that is a table of contents or of figures, an index or a table of authorities (TOC, INDEX, TOA), alone in its paragraph of the
   * body: this program's own, worked out here, as docx-read reads Word's. Its lines, as the file last had them, are left out.
   */
  private listField(): boolean {
    const f = this.field;
    if (!f || f.asked) return false;
    f.asked = true;
    if (f.outer || f.inCode || this.note || this.ps.intbl || this.st.hidden || this.row.length || this.b.hasText) return false;
    const ins = f.inst.trim();
    const index = parseIndex(ins), toa = index ? null : parseToa(ins);
    const o: ListLines['o'] | null = index ? { kind: 'index', ...index } : toa ? { kind: 'toa', ...toa } : parseToc(ins);
    // (one that lists something else than every heading, caption or entry: marked items (TOC \f), part of the text (\b), captions without
    // their numbers (TOC \a), some headings only (tocIsPart), some entries only (INDEX \f and \p))
    if (!o || (index || toa ? listsPart(ins) : /\\f\b/i.test(outsideQuotes(ins))) || (!index && !toa && tocIsPart(ins))) return false;
    // (a table before it is over: the list's paragraphs are counted from here)
    this.flushTable();
    if (!this.live.has(f.at)) {
      if (this.listFields.length < MAX_LISTS) this.listFields.push((f.list = { at: f.at, o, from: this.b.paraCount, to: this.b.paraCount }));
      return false;
    }
    const ps: ParaStyle = { ...(this.ps.pageBreak && !this.soft && !this.pageTaken ? { pageBreak: true } : {}), ...(this.marks.length ? { marks: this.marks } : {}), ...(this.xe.length ? { xe: this.xe } : {}), ...(this.ta.length ? { ta: this.ta } : {}) };
    this.marks = []; this.xe = []; this.ta = [];
    this.place(o, this.look());
    this.listPara = ps;
    return true;
  }
  /** The list fields met whose lines were read as text. */
  private listFields: ListLines[] = [];
  /** The paragraph being read holds a list field's object, and what the paragraph has: its indents and tab stops are its lines', not kept. */
  private listPara: ParaStyle | null = null;

  /** The list's paragraph is over where something other than a paragraph's end follows its field: the paragraph after it is one of its own. */
  private leaveList(): void {
    const ps = this.listPara;
    if (!ps) return;
    this.listPara = null;
    this.body.shown.step(ps);
    this.b.endPara(ps);
    this.soft = false;
  }

  /** The list fields (by their place in the file) that a live list can take the place of: every line they show is a heading, caption or entry in the text read. */
  liveLists(doc: DocText): Set<number> {
    const out = new Set<number>();
    if (!this.listFields.length) return out;
    const paras = splitParagraphs(doc.runs), inList = new Set<number>();
    for (const l of this.listFields) for (let p = l.from; p < l.to; p++) inList.add(p);
    const shown = fieldTexts(doc), none = () => '', known = new Map<string, ReadonlySet<string>>(), docs = withAndWithoutEquations(doc);
    const itemsOf = (o: ListLines['o']): string[] => {
      const entries = (es: ReturnType<typeof tocEntries>) => es.flatMap((e) => (inList.has(e.para) ? [] : [e.text, `${e.num ?? ''} ${e.text}`]));
      const items = (es: ListItem[]) => es.flatMap((e) => (e.paras.length && e.paras.every((p) => inList.has(p)) ? [] : [e.text, `${e.text} ${e.see ?? ''}`]));
      return o.kind === 'toc' ? entries(docs.flatMap((d) => tocEntries(d, o.levels))) : o.kind === 'tof' ? entries(docs.flatMap((d) => tofEntries(d, o.name, shown))) : items(o.kind === 'index' ? indexItems(doc, none, true) : toaItems(doc, o.cat, none));
    };
    // (an index's entries without its letter headings, which have no page: "a12" is no heading's line)
    let mains: ReadonlySet<string> | undefined;
    const entries = () => (mains ??= listItems(indexItems(doc, none).flatMap((e) => (e.paras.length && e.paras.every((p) => inList.has(p)) ? [] : [e.text]))));
    for (const { at, o, from, to } of this.listFields) {
      const key = o.kind === 'toc' ? `toc${o.levels}` : o.kind === 'tof' ? `tof${o.name}` : o.kind === 'toa' ? `toa${o.cat}` : 'index';
      let items = known.get(key);
      if (!items) known.set(key, (items = listItems(itemsOf(o))));
      const sep = o.kind === 'index' ? o.sep : undefined;
      const have = items;
      // (an index's own separator before its page numbers, as the comma listsAll knows: a space can stand in the entry and between the numbers too, so each
      // place it stands at with only page numbers after it, commas between them, can be the one)
      // (a page written among capital numbers: another capital one, or one of the kinds that are a page on their
      // own, the 1 of "aspirin II,1, IV-VI")
      const amongCapitals = (t: string): boolean => /^[IVXL]{1,10}$/.test(t) || /^(?:\d|S\d|[ivxl]{2,}\b|[ivx]\b|passim)/.test(t);
      /** A range of capital numbers, IV-VI. */
      const capitals = (t: string): boolean => /^[IVXL]{1,10}[-\u2013][IVXL]{1,10}$/.test(t);
      const listed = (line: string): boolean => {
        // (a comma can be left after the last number)
        const x = line.trimEnd().replace(/,$/, ''), places: number[] = [];
        // (from the end, each piece between two separators read once)
        let end = x.length, range = false, plain = false;
        for (let i = sep ? x.lastIndexOf(sep) : 0; i > 0; i = x.lastIndexOf(sep!, i - 1)) { // bounded: each step goes back in the line
          const piece = x.slice(i + sep!.length, end), whole = end < x.length ? piece.replace(/,$/, '') : piece;
          // (between two spaces a number's comma tells the pages from the entry's own numbers; another separator does by itself: "aspirin; 4; 5")
          if ((end < x.length && whole === piece && !sep!.trim()) || !whole.split(',').every((p) => isPageLabel(p.trim()))) break;
          // (after a space, a letter or a capital can be the entry's own: "vitamin C", "vitamin B12", "factor VIII")
          // (after another one, a capital that is no page number likely: "vitamin; C")
          // (a range of capital numbers is a page wherever it stands among the commas, "aspirin II,IV-VI" too, but for after what is the entry's own: "vitamin B12,IV-VI")
          const parts = whole.split(',').map((t) => t.trim());
          // (nor a letter with a number after it when a plain page number comes after: "vitamin; B12; 4", as pages with a letter come after the plain ones)
          if (sep!.trim() ? !/^\s*[CDLM]\s*$/.test(whole) && !(plain && /^\s*[A-RT-Z]\d+\s*$/.test(whole)) : /^(?:\d|S\d|[ivxl]{2,}\b|[ivx]\b|passim)/.test(whole) || (parts.some(capitals) && (capitals(parts[0]) || amongCapitals(parts[0]))) || (range && parts.every(amongCapitals))) places.push(i);
          // (a capital number before a range of them is a page too: "aspirin II, IV-VI", and so is one further
          // back with pages between, "aspirin II, IV, VI-VIII" or "aspirin II, 1, IV-VI": each ends in a comma)
          // (a range of capital numbers at both its ends, IV-VI: a mixed one, IV-2, is an entry's own numbering)
          plain ||= parts.some((t) => /^\d/.test(t));
          range = parts.some(capitals) || (range && piece.trimEnd().endsWith(','));
          end = i;
        }
        // (an entry that ends in numbers of its own has few of them)
        return places.slice(-20).concat(places.slice(0, 1)).some((i) => !!x.slice(0, i).trim() && listsAll([x.slice(0, i)], have)) || listsAll([line], have);
      };
      // (an index with a separator of its own between its page numbers, or none before them: all but the first page number are taken off, and with no
      // separator that one too, "aspirin4; 6")
      const ownPages = o.kind === 'index' && (o.between !== undefined || sep === ''), own = ownPages ? pageSep(o) : '';
      const before = o.kind === 'index' && o.right ? '\t' : sep ?? ', ';
      // (what stands before the first page number, there with a page after it: a line without it is one of the text's)
      const hasFirst = (t: string): boolean => { const i = t.lastIndexOf(before); return i > 0 && isPageLabel(t.slice(i + before.length).trim()); };
      const listedOwn = (line: string): boolean => {
        // (what is left as each number goes, the last few kept: with a space between the pages the entry's own number can go too)
        let x = line.trimEnd(), left = [x];
        for (let i = own ? x.lastIndexOf(own) : 0; i > 0; i = x.lastIndexOf(own)) { // bounded: the line gets shorter each time
          const page = x.slice(i + own.length).trim();
          // (a capital that is no page number likely, "vitamin; C", is the entry's own)
          if (!isPageLabel(page) || /^[CDLM]$/.test(page) || (before !== own && before.includes(own) && x.startsWith(before, i - before.lastIndexOf(own)))) break;
          x = x.slice(0, i).trimEnd();
          left = [x, ...left.slice(0, 2)];
        }
        return left.some((t, k) => {
          if (sep !== '') return (before === own || !k) && hasFirst(t) && listed(t);
          // (with nothing between them only a number, or an SI's S3, is told from the entry's own letters: "matrix" is no "matr" on page ix)
          for (let n = 1; n < t.length && n <= 14; n++) if (/^S?\d{1,6}(?:[-\u2013]S?\d{1,6})?$/.test(t.slice(-n)) && t.slice(0, -n).trim() && listsAll([t.slice(0, -n)], entries())) return true;
          return false;
        });
      };
      if (paras.slice(from, to).every((rs) => { const line = rt.plainText(rs); return listed(line) || (ownPages && listedOwn(line)); })) out.add(at);
    }
    return out;
  }

  /** How many more characters are looked at for the end of ANSI text that is there in Unicode too (a file of nothing but such groups inside one another stays quick). */
  private ansiLook = 2_000_000;
  /** Where the Unicode group found last starts, past its brace (pastAnsi). */
  private unicodeAt = -1;
  /** Where the Unicode of a \\upr group starts, past the same words in ANSI (RTF 1.9.1, Unicode RTF: {\\upr{ANSI}{\\*\\ud{Unicode}}}); null with none. `i`: where the group's own text starts. */
  private pastAnsi(i: number): number | null {
    const from = /^\\upr[\r\n ]{0,9}\{/.exec(this.src.slice(i, i + 20));
    if (!from) return null;
    let at = i + from[0].length;
    for (let depth = 1; at < this.src.length && depth > 0; at++) {
      if (--this.ansiLook < 0) return null;
      const c = this.src[at];
      if (c === '\\') at++; else if (c === '{') depth++; else if (c === '}') depth--;
    }
    return /^[\r\n ]{0,9}\{[\r\n]{0,9}\\\*[\r\n]{0,9}\\ud(?![a-zA-Z0-9])/.test(this.src.slice(at, at + 40)) ? at : null;
  }

  private groupOpened(): void {
    // (nothing in what isn't read is a destination of its own: a bookmark in a contents' line is not the text's)
    if (this.st.dest === 'skip') return;
    // (line breaks in the file are no text, RTF 1.9.1, Conventions of an RTF Reader: one can stand before the \* and after it)
    const pastBreaks = (at: number): number => { while (this.src[at] === '\n' || this.src[at] === '\r') at++; return at; };
    this.i = pastBreaks(this.i);
    const unicode = this.pastAnsi(this.i);
    if (unicode !== null) { this.i = unicode; this.unicodeAt = pastBreaks(this.src.indexOf('{', unicode) + 1); return; }
    // \*\dest: an optional destination we don't read
    if (this.src.startsWith('\\*', this.i)) {
      const at = pastBreaks(this.i + 2), m = /^\\([a-zA-Z]+)/.exec(this.src.slice(at, at + 40));
      const word = m?.[1] ?? '';
      // (the Unicode of a \\upr group: pastAnsi)
      if (word === 'ud' && this.i === this.unicodeAt) return;
      if (word === 'fldinst' || (word === 'result' && this.st.dest === 'object')) return;
      // a nested table's row (RTF 1.9.1, Nested Tables): only its end is read
      if (word === 'nesttableprops' && this.st.dest === 'text') { this.st.dest = 'nestprops'; return; }
      // a bookmark's name (RTF 1.9.1, Bookmarks: \bkmkstart)
      if (word === 'bkmkstart' || word === 'bkmkend') { this.st.dest = word === 'bkmkend' ? 'bkmkend' : 'bkmk'; this.bkmkName = ''; return; }
      // a drop-down form field's settings (RTF 1.9.1, Form Fields: \*\formfield, with its name and its entries, \*\ffname and \*\ffl, in it)
      if (word === 'formfield' && this.st.dest === 'fldinst' && this.field && !this.field.inCode) { this.st.dest = 'formfield'; this.field.drop = { name: '', entries: [] }; return; }
      if (this.st.dest === 'formfield' && (word === 'ffname' || word === 'ffl')) return;
      // a shape with no text of its own is a picture: its result (\shprslt) is the picture; with text, the result is another drawing of the same
      if (word === 'shprslt' && this.shape && !this.shape.hadText) { this.st.dest = 'text'; return; }
      // a shape's own group (RTF 1.9.1, Drawing Object Properties: \shpinst) holds its place and its text
      if (word === 'shpinst' || word === 'listtable' || word === 'listoverridetable' || word === 'revtbl') return;
      if (word === 'shppict' || word === 'blipuid') { if (word === 'blipuid') this.st.dest = 'skip'; return; }
      this.st.dest = 'skip';
    }
  }

  private groupClosing(): void {
    const d = this.st.dest;
    const parent = this.stack[this.stack.length - 1]?.dest;
    if (d === 'leveltxt' && parent !== 'leveltxt') this.endLevelText();
    if (d === 'fonttbl' && parent === 'fonttbl' && this.name) this.endFont();
    if (d === 'bkmk' && parent !== 'bkmk') { const nm = this.bkmkName.trim(); if (nm) { addUnique(this.marks, nm); const name = nm.toLowerCase(); if (this.captionMarks.has(name)) { this.openCaptions.add(name); if (!this.captionsBegun.has(name)) this.captionsNow.add(name); this.captionsBegun.add(name); } } }
    if (d === 'bkmkend' && parent !== 'bkmkend') {
      const name = this.bkmkName.trim().toLowerCase();
      this.openCaptions.delete(name);
      // (a bookmark that ends right after a caption number, which others in the paragraph began with it, is that number's, as docx-read reads Word's)
      if (this.captionsNow.delete(name) && this.endSeq) this.captionRefs.number(name, this.endSeq, true);
    }
    if (d === 'listtxt' && parent !== 'listtxt') this.pendingText = this.listText;
    if (d === 'colortbl') return;
    // (a style's entry ends at its own group's end, not at a group inside it)
    if (d === 'stylesheet' && parent === 'stylesheet' && this.stack.length === this.sheetDepth + 1) {
      const name = this.name.replace(/;\s*$/, '').trim();
      if (name) {
        this.styles.set(this.styleNum, name);
        if (this.curStyleAlign) this.styleAlign.set(this.styleNum, this.curStyleAlign);
      }
      this.name = ''; this.curStyleAlign = undefined; this.styleNum = 0;
    }
    if (d === 'pict' && parent !== 'pict') { if (this.shape && this.stack[this.stack.length - 1]?.inPib) { this.shape.pib ??= this.pict; this.pict = null; } else this.endPicture(); }
    if (d === 'xe' && parent !== 'xe') this.endEntry();
    if (d === 'sp' && parent !== 'sp') this.endShapeProperty();
    if (this.note && this.stack.length === this.note.depth) this.endNote();
    if (this.field && this.stack.length === this.field.depth) {
      this.dropDown(this.field);
      if (this.openRef?.field === this.field) this.openRef = null;
      // (one with hidden text in its result, and nothing else, shows nothing)
      if (!this.field.shown && !this.field.hidden) { this.symbolField(this.field.inst); this.overlaidField(this.field.inst); }
      // (blank all through: its spaces wait with those round it)
      if (!this.field.shown && !this.field.entry && this.field.lead && this.field.outer && !this.field.outer.shown) { (this.field.outer.lead ??= []).push(this.field.lead); this.field.waits = true; }
      if (this.field.shown && this.field.outer && !this.field.entry) this.field.outer.shown = true;
      if (this.field.hidden && this.field.outer) this.field.outer.hidden = true;
      // (a contents or an index with no result text)
      this.listField();
      if (this.field.list) this.field.list.to = this.b.paraCount + (this.b.hasText ? 1 : 0);
      // (a page number field with no result text: in the look round it)
      if (this.field.page && !this.field.page.placed && !this.field.page.hid && !this.st.hidden) this.pageField(this.field.page.code, this.field.page.instr);
      // (a caption number with no result text: in the look round it)
      if (this.field.seq && !this.field.seq.placed) this.place(this.seqObject(this.field.seq, !!this.st.hidden), this.look());
      // an index entry or a marked citation (Word's XE and TA fields, as written here and by Word): kept on its paragraph, a cell's too (the index
      // and table of authorities read the cells of a table on its paragraph's page), as docx-read keeps them
      const ins = this.field.inst.trim();
      if (!this.note?.hf && /^(XE|TA)\b/i.test(ins)) {
        const xe = /^XE\b/i.test(ins) ? parseXe(ins) : null, ta = xe ? null : parseTa(ins);
        // (in a footnote, endnote or text box, on the paragraph of its own text)
        const n = this.note;
        if (n && (xe || ta)) (n.listed ??= []).push({ para: n.breaks ?? 0, ...(xe ? { xe } : {}), ...(ta ? { ta } : {}) });
        else if (xe) this.xe.push(xe);
        else if (ta) this.ta.push(ta);
      }
      this.field = this.field.outer;
    }
    if (this.shape && this.stack.length === this.shape.depth) {
      // (a picture only its properties hold, {\\sp{\\sn pib}{\\sv ...}}: with no result to show it, \\shprslt, and not one of a group's, whose own result shows them all)
      // (nor of one that stands in another shape, but for one in that shape's own text, or in a note in it)
      const sh = this.shape, pib = sh.pib, outer = this.shapes[this.shapes.length - 2];
      if (pib && !sh.shown && !sh.hadText && !sh.hidden && (!outer || (this.note?.depth ?? -1) >= outer.depth) && !this.st.grouped) { sh.pib = null; this.pict = pib; this.endPicture(true); }
      this.shapes.pop();
    }
    const ob = this.objects[this.objects.length - 1];
    if (ob && this.stack.length === ob.depth) {
      this.objects.pop();
      this.warnings.add(objectNote(ob));
      const outer = this.objects[this.objects.length - 1];
      if (outer) { outer.shown ||= ob.shown; outer.picture ||= ob.picture; }
    }
  }

  /** The spaces that this field's result and those of the fields round it start with (Field.lead), now that something follows them: before it. */
  private outerLead(): void {
    const inner = this.field, st = this.st, waits: { of: Field; lead: Lead }[] = [];
    for (let f = inner, more = true; f && more && !f.shown; f = f.outer) {
      if (f.lead) { waits.push({ of: f, lead: f.lead }); f.lead = undefined; }
      more = !!f.waits;
      f.waits = false;
    }
    // (each with the look and the tracked change it was read with)
    for (const { of, lead } of waits.reverse()) for (const x of leadPieces(lead)) {
      of.shown = true;
      this.field = of;
      this.st = x.st;
      this.chars(x.text, true);
    }
    this.field = inner;
    this.st = st;
  }

  /** Something is shown where the text is read: in the field and the embedded object it is in, if any. */
  private showed(picture = false): void {
    if (this.field && !this.field.shown) { this.outerLead(); this.field.shown = true; }
    const ob = this.objects[this.objects.length - 1];
    if (ob) { ob.shown = true; ob.picture ||= picture; }
  }

  /**
   * A SYMBOL field with no result: the character its instruction gives (its code, decimal or 0x hex, in the font
   * after \\f, at the size after \\s; the code is the font's own, or Unicode with \\u), as Word shows it. In an index entry's or
   * a citation's own instruction, the character is part of that.
   */
  private symbolField(inst: string): void {
    const within = this.st.dest === 'fldinst' && this.field?.outer && !isEqCode(this.field.outer, this.field.outer.inst) && MARK_FIELD.test(this.field.outer.inst) ? this.field.outer : null;
    const got = this.st.dest === 'text' || within ? symbolSign(inst, this.fontName()) : null;
    if (!got) return;
    this.signFont = got.font;
    if (got.size && !within) this.st.size = got.size;
    const { ch, sign } = got;
    // (a sign of a font such as Wingdings has no letter an entry, which has no font, could show)
    if (!within) { this.ownSign = true; this.chars(ch); this.ownSign = false; }
    else if (!sign) within.inst += this.unSymbol(ch).replace(/["\\]/g, '\\$&');
    this.signFont = undefined;
  }

  /** An EQ field with no result: the text it is on where it lays characters over one another (Word's phonetic guides and enclosed characters), else its equation; one that can't be read is said to be left out (equationText). */
  private overlaidField(inst: string): void {
    const outer = this.st.dest === 'fldinst' ? this.field?.outer : null;
    if (outer && isEqCode(outer, outer.inst)) {
      if (this.field?.gone && !outer.gone) return;
      const sign = symbolSign(inst, this.fontName());
      eqWithin({ get inst() { return outer.inst; }, set inst(v) { outer.inst = v; }, looks: (outer.looks ??= []) }, { inst, looks: this.field?.looks ?? [] }, equationText(inst, this.field?.looks), sign && !sign.sign ? (rt.isSymbolFont(sign.font ?? this.fontName()) ? rt.fromSymbolFont(sign.ch) : sign.ch) : undefined);
      return;
    }
    const within = outer && MARK_FIELD.test(outer.inst) ? outer : null;
    // (an index entry is most often hidden text itself)
    const entry = this.st.dest === 'xe' || this.st.dest === 'txe';
    const got = within || entry || (this.st.dest === 'text' && !this.st.hidden) ? equationText(inst, this.field?.looks) : null;
    if (!got) return;
    if (this.field) this.field.lead = undefined;
    // (an entry of an index is text, and a header shows no equations)
    const plain = within || entry || this.note?.hf, text = plain ? plainOfEq(got) : got.text;
    if (got.note) this.warnings.add(got.note);
    // (nothing at all is no text: it would end the table before it)
    if (within) within.inst += this.unSymbol(text).replace(/["\\:]/g, '\\$&');
    else if (got.tex !== undefined && !plain) this.place({ kind: 'math', tex: got.tex }, this.look());
    else if (got.parts && !plain) {
      const was = this.st;
      for (const p of got.parts) { this.st = { ...was, sup: p.at === 'up', sub: p.at === 'do' }; this.chars(p.text); }
      this.st = was;
    // (a backslash of its own stays as it is: only one before a colon means anything in an entry's text, indexMark)
    } else if (text) this.chars(entry ? text.split(':').join('\\:') : text);
  }

  /** The font of the text being read, as the font table names it. */
  private fontName(): string {
    return this.signFont ?? this.fonts.get(this.st.font ?? this.defaultFont) ?? '';
  }

  /** More of a field's instruction: in an index entry's or a citation's, its quoted text in the Symbol font is the letters it shows (the field's own words are not). */
  private instruction(f: Field, t: string): void {
    if (!f.inst) f.gone = this.st.deleted;
    // (its first words too, which say what the whole field looks like)
    if (isEqCode(f, f.inst) || (f.inst.length < 4 && isEq(f.inst + t))) {
      // (a part of it deleted with Track Changes is no part of it now)
      if (this.st.deleted && !f.gone) return;
      eqLook((f.looks ??= []), f.inst.length, eqPos(this.st.sup, this.st.sub, this.st.raise), rt.isSymbolFont(this.fontName()));
      f.inst += t;
      return;
    }
    if (!rt.isSymbolFont(this.fontName())) {
      for (let k = t.indexOf('"'); k >= 0; k = t.indexOf('"', k + 1)) if ((k ? t[k - 1] : f.inst.slice(-1)) !== '\\') f.quoted = !f.quoted;
      f.inst += t;
      return;
    }
    // (piece by piece, as a quote in it starts or ends an argument)
    for (const part of t.split(/(")/)) {
      if (part === '"') { if (!f.inst.endsWith('\\')) f.quoted = !f.quoted; f.inst += part; }
      else f.inst += f.quoted && MARK_FIELD.test(f.inst) ? this.unSymbol(part) : part;
    }
  }

  /** Text in the Symbol font as the Greek letters and signs it shows (a character of it can be written from U+F000 too, as Word does). */
  private unSymbol(t: string): string {
    return rt.isSymbolFont(this.fontName()) ? rt.fromSymbolFont(t.replace(/[\uf000-\uf0ff]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xf000))) : t;
  }

  /** An index entry (RTF 1.9.1, Index Entries: {\\xe text}, with \\bxe and \\ixe for a bold or italic page number and {\\txe text} in place of one), as Word's XE field has it. */
  private entry: { text: string; see: string; bold?: boolean; italic?: boolean } = { text: '', see: '' };
  private endEntry(): void {
    const { text, see, bold, italic } = this.entry;
    const m = this.note?.hf ? null : indexMark(text, { ...(see.trim() ? { see: see.trim() } : {}), ...(bold ? { bold } : {}), ...(italic ? { italic } : {}) });
    // (in a footnote, endnote or text box, on the paragraph of its own text, as an XE field there is)
    if (m && this.note) (this.note.listed ??= []).push({ para: this.note.breaks ?? 0, xe: m });
    else if (m) this.xe.push(m);
  }

  /** A character given by its number (\\u): as it is, but one below U+0080 or in Word's symbol range (U+F000 to U+F0FF), which the Symbol font puts its own sign in place of. */
  private unicode(code: number): void {
    this.chars(String.fromCharCode(code), code >= 0x80 && (code < 0xf000 || code > 0xf0ff));
  }

  private endFont(): void {
    const name = this.name.replace(/;\s*$/, '').trim();
    if (name) this.fonts.set(this.fontNum, name);
    this.name = '';
  }

  private control(): void {
    const s = this.src;
    this.i++;
    const c = s[this.i];
    if (c === undefined) return;
    if (!/[a-zA-Z]/.test(c)) {
      this.i++;
      if (c === '\'') {
        // a run of bytes together, as a character of a multi-byte code page can take two or more: \'hh bytes and literal ones share one run
        const bytes = [hexByte(s, this.i)];
        this.i += hexLen(s, this.i);
        this.moreBytes(bytes);
        // the text's code page is its font's character set's, else the file's
        this.chars(fromCodePage(bytes.map((b) => (Number.isNaN(b) ? 0x3f : b)), this.codePage()));
      } else if (c === '\\' || c === '{' || c === '}') this.chars(c);
      else if (c === '\n' || c === '\r') this.par();
      // (\: between an index entry and its subentry, RTF 1.9.1, Special Characters)
      else if (c === ':' && this.st.dest === 'xe') this.chars(':');
      else if (SYMBOLS[c] !== undefined) this.chars(SYMBOLS[c]);
      else if (c === '*') { /* handled with the group */ }
      return;
    }
    let j = this.i;
    while (j < s.length && /[a-zA-Z]/.test(s[j])) j++;
    const word = s.slice(this.i, j);
    let k = j;
    // (a minus sign with no digits after it is no number: it ends the word and is text, as in {\super-})
    if (/\d/.test(s[s[k] === '-' ? k + 1 : k] ?? '')) { k++; while (k < s.length && /\d/.test(s[k])) k++; }
    // (no more than a 32-bit number, which some programs write unsigned: a damaged one of hundreds of digits would be Infinity)
    const num = k > j ? Math.max(-0x80000000, Math.min(0xffffffff, Number(s.slice(j, k)))) : null;
    if (s[k] === ' ') k++;
    this.i = k;
    this.word(word, num);
  }

  /**
   * Carry on a run of bytes of text from the source position: \'hh bytes and literal 8-bit bytes
   * alike go into the one run, so a character of a multi-byte code page (a lead byte and its trail
   * byte; UTF-8's lead byte and its continuation bytes) is read whole whichever way each of its
   * bytes is written (RTF 1.9.1, Character Sets and Code Pages: \'hh is a byte of the text in the
   * current code page, written literally or as an escape). A lead byte still waiting for its trail byte
   * takes a plain literal character as the trail (a Shift_JIS or GBK trail byte can be ASCII), skips
   * the line breaks in the file (RTF ignores a bare CR or LF) and, in a double-byte code page, takes
   * \\, \{ and \} as the bytes 5C, 7B and 7D (a raw brace or backslash would end the run).
   */
  private moreBytes(bytes: number[]): void {
    const s = this.src, cp = this.codePage();
    const dbcs = cp === 932 || cp === 936 || cp === 949 || cp === 950;
    // (how many bytes the character being read still needs; counted along the run)
    let need = pendingBytes(bytes, cp);
    // bounded: every pass takes at least one character of the source, and the run ends at the source's end or the first other character
    while (this.i < s.length) {
      if (s.startsWith('\\\'', this.i)) {
        const b = hexByte(s, this.i + 2);
        bytes.push(b);
        need = need > 0 ? need - 1 : charLen(cp, Number.isNaN(b) ? 0x3f : b) - 1;
        this.i += 2 + hexLen(s, this.i + 2);
        continue;
      }
      const ch = s[this.i], code = s.charCodeAt(this.i);
      if (this.st.dest === 'pict') return;
      if (need > 0 && (ch === '\r' || ch === '\n')) { this.i++; continue; }
      if (need > 0 && dbcs && ch === '\\') {
        const nx = s[this.i + 1];
        if (nx !== '\\' && nx !== '{' && nx !== '}') return;
        bytes.push(nx.charCodeAt(0));
        need--;
        this.i += 2;
        continue;
      }
      if ('{}\\\r\n'.includes(ch)) return;
      if (code < 0x80 && !(need > 0 && dbcs)) return;
      bytes.push(code & 0xff);
      need = need > 0 ? need - 1 : charLen(cp, code & 0xff) - 1;
      this.i++;
    }
  }

  /** The code page of the bytes being read: the text's font's character set's, else the file's. */
  private codePage(): number {
    if (this.st.dest !== 'text' && this.st.dest !== 'listtxt' && this.st.dest !== 'fldinst') return this.cp;
    // (the Symbol font's codes are its own, whatever the file's code page: read as Latin-1, which fromSymbolFont maps)
    return rt.isSymbolFont(this.fontName()) ? 1252 : this.fontCp.get(this.st.font ?? this.defaultFont) ?? this.cp;
  }

  /** Text as it stands in the file, one character to a byte: its 8-bit bytes (a character past ASCII written as itself, not as \'hh) in the code page, as \'hh's are. */
  private literal(t: string): string {
    if (!/[\u0080-\u00ff]/.test(t) || this.st.dest === 'pict') return t;
    return fromCodePage(Array.from(t, (c) => c.charCodeAt(0) & 0xff), this.codePage());
  }

  /** Text read; `mapped` when it is the letters the Symbol font shows already (a list's number, read in its own font). */
  private chars(t: string, mapped = false): void {
    const d = this.st.dest;
    if (d === 'skip' || d === 'nestprops' || d === 'listtbl' || d === 'shpbody' || d === 'object' || d === 'formfield') return;
    if (this.noSect && d === 'text' && t.trim()) this.noSect = false;
    if (d === 'ffname' || d === 'ffl') {
      const drop = this.field?.drop;
      if (drop && d === 'ffname') drop.name += t;
      else if (drop?.entries.length) drop.entries[drop.entries.length - 1] += t;
      return;
    }
    if (d === 'leveltxt') { this.levelText += t; return; }
    if (d === 'bkmk' || d === 'bkmkend') { this.bkmkName += t; return; }
    if (d === 'listtxt') { this.listText += mapped ? t : this.unSymbol(t); return; }
    if ((d === 'xe' || d === 'txe') && this.field?.entry && t.trim()) this.field.shown = true;
    if (d === 'xe') { this.entry.text += (mapped ? t : this.unSymbol(t)); return; }
    if (d === 'txe') { this.entry.see += (mapped ? t : this.unSymbol(t)); return; }
    if (d === 'fonttbl' || d === 'stylesheet') { this.name += t; if (d === 'fonttbl' && t.includes(';') && this.stack[this.stack.length - 1]?.dest !== 'fonttbl') this.endFont(); return; }
    if (d === 'colortbl') {
      for (const ch of t) if (ch === ';') { this.colors.push(this.rgb ? `#${this.rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}` : undefined); this.rgb = null; }
      return;
    }
    if (d === 'pict') { if (this.pict) this.pict.hex += t.replace(/[^0-9a-fA-F]/g, ''); return; }
    if (d === 'sn') { this.spName += t; return; }
    if (d === 'sv') { this.spValue += t; return; }
    if (d === 'sp' || d === 'pib') return;
    // the authors of tracked changes (\revtbl), each ending at a semicolon, in order: \revauthN is the Nth, from 0
    if (d === 'revtbl') {
      for (const ch of t) if (ch === ';') { this.authors.push(this.revName.trim()); this.revName = ''; } else this.revName += ch;
      return;
    }
    if (d === 'fldinst') { if (this.field) this.instruction(this.field, t); return; }
    // (hidden text isn't shown; a caption number whose result is hidden still counts, shown as nothing, as Word counts it)
    if (this.st.hidden) { if (this.field) this.field.hidden = true; if (this.field?.page) this.field.page.hid = true; const hs = this.field?.seq; if (hs) { hs.hid = true; hs.cache = (hs.cache ?? '') + t; } return; }
    if (!mapped) t = this.unSymbol(t);
    if (t) this.nestEnded = false;
    if (t.trim()) this.numberMet = false;
    // (a SYMBOL field whose result is only spaces, as some programs write it, shows its instruction's character: symbolField)
    if (!t.trim() && !this.ownSign && this.field && !this.field.shown && symbolSign(this.field.inst, '')) return;
    // (an EQ field's too, overlaidField; before other text they are text)
    if (this.field && !this.field.shown) {
      if (!t.trim() && ((this.field.eq ??= !!equationText(this.field.inst)) || this.field.lead || this.field.waits)) {
        const lead = (this.field.lead ??= []), last = lead[lead.length - 1];
        // (past a thousand pieces, which no program writes, the rest have the look of the last)
        if (lead.length < 1000 || Array.isArray(last)) lead.push({ text: t, st: { ...this.st } }); else last.text += t;
        return;
      }
    }
    if (t) this.endSeq = null;
    if (t.trim() || (t && this.field)) this.showed();
    // (a drop-down's choice is its own, from its entries, not the text it showed)
    if (this.field?.drop && this.isDropDown(this.field)) return;
    // (a cross-reference to a caption gathers what it shows, until something other than its own text comes)
    if (this.openRef && this.openRef.field !== this.field) this.splitRef();
    const rf = this.field?.ref;
    if (rf && !rf.over) {
      if (this.openRef) { this.openRef.shown.runs.push({ ...this.look(), text: t }); return; }
      if (t.trim()) {
        const { obj, shown } = this.captionRefs.add(rf.name, [{ ...this.look(), text: t }]);
        this.place(obj, this.look());
        this.openRef = { field: this.field!, shown };
        return;
      }
    }
    const pg = this.field?.page;
    if (pg) { if (!pg.placed && t.trim()) { pg.placed = true; this.pageField(pg.code, pg.instr); } return; }
    const sq = this.field?.seq;
    if (sq) {
      // (a hidden \\h field's result isn't shown: it is put in at the field's end, as a count only)
      if (sq.hid && sq.switches && /\\h\b/i.test(sq.switches)) { sq.cache = (sq.cache ?? '') + t; return; }
      if (sq.kept) sq.kept.text += t;
      if (!sq.placed && t.trim()) { sq.placed = true; this.place(sq.kept ?? { kind: 'seq', name: sq.name }, this.look()); }
      return;
    }
    // (no empty run in a note or a cell: an optional hyphen repeated many times would make every \page look back over all of them)
    if (t === '' && (this.note || this.ps.intbl)) return;
    const look = this.look();
    if (this.note && !this.hfCell()) {
      // (spaces between a header row's cells, each in a group of its own, do not end the row)
      if (this.note.hf && this.row.length && !t.trim()) return;
      this.flushHfTable();
      this.note.runs.push({ ...look, text: t });
      return;
    }
    if (this.ps.intbl) { this.cell.runs.push({ ...look, text: t }); return; }
    // (spaces between a row's cells, each in a group of its own, are not a paragraph before the table)
    if (this.row.length && !t.trim()) return;
    // (text after a row's last cell that is not in the row ends the row: the table is before it, not after)
    this.settleMaybe();
    if (this.row.length) this.endRow();
    this.flushTable();
    if (t.trim()) this.leaveList();
    this.b.text(t, look);
  }

  /** The object a caption number field ends as: this program's number, one kept as Word had it, or (hidden) one that counts and shows nothing. */
  private seqObject(sq: NonNullable<Field['seq']>, hiddenNow: boolean): Extract<DocObject, { kind: 'seq' }> {
    if (sq.hid || hiddenNow) return { kind: 'seq', name: sq.name, switches: sq.switches, text: (sq.cache ?? '').trim(), hidden: true };
    return sq.kept ?? { kind: 'seq', name: sq.name };
  }

  /** The link a field's result is in, except in a note or text box that stands in the link: the link is its mark's or the box's, not its text's. */
  private fieldLink(f: Field | null | undefined = this.field): string | undefined {
    return f && !(this.note && f.depth < this.note.depth) ? f.link : undefined;
  }

  private look(): rt.RunStyle {
    const s = this.st;
    let font = this.fontName();
    // (text in the Symbol font is the letters it shows by now, in the document's own font)
    if (rt.isSymbolFont(font)) { font = this.fonts.get(this.normalFont ?? this.defaultFont) ?? ''; if (rt.isSymbolFont(font)) font = ''; }
    return rt.cleanStyle({
      bold: s.bold, italic: s.italic, underline: s.underline, ukind: s.underline ? s.ukind : undefined, ucolor: s.underline && s.ucolor ? this.colors[s.ucolor] : undefined, strike: s.strike || s.dstrike, dstrike: s.dstrike, sub: s.sub, sup: s.sup, smallCaps: s.smallCaps, allCaps: s.allCaps,
      font: font || 'Times New Roman', size: s.size ?? 12, color: s.color ? this.colors[s.color] : undefined, highlight: s.highlight ? this.colors[s.highlight] : undefined, link: this.fieldLink(),
      // text deleted or inserted while changes were tracked: kept as the tracked change it is, as Word's own files are read (docx-read.ts, w:del and w:ins)
      rev: s.deleted ? revText({ kind: 'del', author: this.authors[s.authDel ?? 0] ?? '', date: dttmDate(s.dttmDel), ...(s.revised ? { over: { author: this.authors[s.auth ?? 0] ?? '', date: dttmDate(s.dttm) } } : {}) })
        : s.revised ? revText({ kind: 'ins', author: this.authors[s.auth ?? 0] ?? '', date: dttmDate(s.dttm) }) : undefined,
    });
  }

  /**
   * The look of the text round a note, text box or picture that is ending: its group's own character
   * formatting (a note's smaller size, say) is not the look of the anchor it leaves in the text.
   */
  private outerLook(): rt.RunStyle {
    const inner = this.st;
    this.st = this.stack[this.stack.length - 1] ?? inner;
    try { return this.look(); } finally { this.st = inner; }
  }

  /** A table cell's paragraph: its bookmarks read so far stay on it, not on the paragraph after the table. `kept`: false for one that ends the cell after a \\par and is left out (finishCell), so never counted in its list. */
  private cellParaStyle(kept = true): ParaStyle {
    // (a list goes on from cell to cell, and past the table, as Word counts it; cells that may be ordinary paragraphs are counted when that is known: settleMaybe)
    const ps = this.paraStyle(this.maybe || !kept ? null : { shown: (this.cell.shown ??= new ListCounter()), words: (this.note ? this.countIn(this.note) : this.body).words });
    if (this.marks.length) { ps.marks = this.marks; this.marks = []; }
    // (and its index and authority entries)
    if (this.xe.length) { ps.xe = this.xe; this.xe = []; }
    if (this.ta.length) { ps.ta = this.ta; this.ta = []; }
    return ps;
  }

  /** The paragraph's look; `count`: the lists it is counted in (the body's, or its note's), none for one not counted. */
  private paraStyle(count: ListCount | null = null): ParaStyle {
    const p = this.ps;
    const named = p.style !== undefined ? styleIdOf(this.styles.get(p.style)) : undefined;
    const style = named ?? (p.outline !== undefined && p.outline < 9 ? headingId(p.outline + 1) : undefined);
    // a value the paragraph says itself (\ql, \li0) stays when its style would say otherwise, and is left out when it is the style's own
    const st = styleOf(this.b.doc, { style });
    const lv = p.ls !== undefined ? this.listLevelOf(p.ls, p.ilvl ?? 0) : null;
    const list = lv ? (lv.nfc === 23 ? 'bullet' as const : lv.nfc === 255 ? undefined : 'number' as const) : p.list;
    const scheme = lv && list === 'number' ? this.schemeOf(lv.levels) : undefined;
    // a bullet that the level isn't given by default (as the Word reader keeps them: docx-read.ts)
    const shown = lv && list === 'bullet' ? bulletIn(lv.level.text, this.fonts.get(lv.level.font ?? -1)) : undefined;
    const bullet = shown !== defaultBullet(p.ilvl ?? 0) ? shown : undefined;
    // the paragraph's own alignment, else its style's in the file's stylesheet, else RTF 1.9.1's \ql default (where no style of ours says more)
    const own = p.align ?? this.styleAlign.get(p.style ?? 0) ?? (style ? undefined : 'left');
    const border = paraLines(p.border), shade = this.shading(p), space = border && spaceKept(border, p.space);
    const out: ParaStyle = {
      ...(style ? { style } : {}), align: own === 'left' && st.align === 'left' ? undefined : own, spaceBefore: p.spaceBefore, spaceAfter: p.spaceAfter,
      indent: p.indent === 0 && !st.indent ? undefined : p.indent, firstLine: p.firstLine === 0 && !st.firstLine ? undefined : p.firstLine, indentRight: p.indentRight === 0 ? undefined : p.indentRight,
      line: p.line, linePt: p.linePt, lineRule: p.lineRule, keepNext: p.keepNext, list,
      ...(p.tabs?.length ? { tabs: [...p.tabs].sort((a, b) => a.pos - b.pos) } : {}),
      ...(lv && list ? { level: Math.min(8, Math.max(0, p.ilvl ?? 0)) } : {}),
      ...(scheme ? { scheme } : {}),
      ...(bullet ? { bullet } : {}),
      ...(border ? { border } : {}), ...(shade ? { shade } : {}), ...(space ? { wpx: space } : {}),
      // a soft line (after \\line) goes on the paragraph's page and, in a list, in its item (no number of its own)
      ...(this.soft ? { soft: true, ...(list ? { cont: true } : {}) } : p.pageBreak && !this.pageTaken ? { pageBreak: true } : {}),
    };
    if (count) this.numbered(out, lv, p.ls, count);
    else if (this.maybe && lv) this.listOf.set(out, { lv, ls: p.ls });
    return out;
  }

  /**
   * A paragraph's list number as Word counts it (a list goes on past plain paragraphs, and a
   * list override may start it again), as a start number where counting here would give another;
   * then counted here, so the next paragraph is compared with this one.
   */
  private numbered(out: ParaStyle, lv: ReturnType<RtfReader['listLevelOf']>, ls: number | undefined, count: ListCount): void {
    if (lv && out.list === 'number' && !out.cont) {
      const key = lv.restart ? `ls${ls}` : `list${lv.listId}`;
      const level = out.level ?? 0;
      const seen = count.words.get(key) ?? [];
      const began = seen[level] === undefined;
      const want = began ? lv.start : seen[level]! + 1;
      seen[level] = want;
      seen.length = level + 1;
      count.words.set(key, seen);
      // (an item that begins a list or a level begins the count again, even where it has the start the item before had: Restart Numbering)
      if (count.shown.clone().step(out).n !== want) { out.startAt = want; if (began) out.restart = true; }
    } else if (lv && out.list === 'bullet' && !out.cont) {
      // (a bulleted item of the list starts its deeper levels' counts again, as a numbered one does: Word restarts a level after any item
      // above it, ECMA-376 Part 1, 17.9.10 lvlRestart, whatever that item shows)
      const seen = count.words.get(lv.restart ? `ls${ls}` : `list${lv.listId}`);
      if (seen) seen.length = Math.min(seen.length, (out.level ?? 0) + 1);
    }
    count.shown.step(out);
  }

  /** The lists a note's, a text box's or a header's paragraphs are counted in: the footnotes are one text to Word, whose lists go on from note to note, and so are the endnotes; what is shown is counted in each alone. */
  private countIn(n: NoteState): ListCount {
    return (n.count ??= { shown: new ListCounter(), words: n.box || n.hf ? new Map() : n.end ? this.endWords : this.footWords });
  }

  /** End the paragraph (\par); `soft` when it ends at a line break (\line), so the next one is its next line. */
  private par(soft = false): void {
    if (this.st.dest !== 'text') return;
    this.splitRef();
    this.nestEnded = false;
    this.pardBegun = false;
    this.pardAfterRow = false;
    this.pardRowSeen = false;
    if (this.note && !this.hfCell()) {
      this.flushHfTable(true);
      const ps = this.paraStyle(this.countIn(this.note)), gap = !!this.note.hf && !soft && this.note.tableEnd === this.note.runs.length && this.isGap(ps);
      this.note.runs.push({ ...this.look(), text: '\n' });
      this.note.breaks = (this.note.breaks ?? 0) + 1;
      // (its bookmarks are its paragraphs')
      if (this.marks.length) { ps.marks = this.marks; this.marks = []; }
      // (a line break is its next line, as in the body)
      this.note.paras.push(ps);
      this.soft = soft;
      if (gap) this.note.gapEnd = this.note.runs.length;
      return;
    }
    if (this.ps.intbl) { this.cell.runs.push({ ...this.look(), text: '\n' }); this.cell.paras.push(this.cellParaStyle()); this.soft = soft; return; }
    this.settleMaybe();
    // (an empty paragraph between a row's cells, as in {\\par} in a group of its own, does not end the row: it is put after the table)
    if (this.row.length) {
      const held = this.paraStyle(this.body);
      if (this.marks.length) { held.marks = this.marks; this.marks = []; }
      if (this.xe.length) { held.xe = this.xe; this.xe = []; }
      if (this.ta.length) { held.ta = this.ta; this.ta = []; }
      this.held.push(held);
      this.soft = soft;
      return;
    }
    this.flushTable();
    const ps = this.listPara ?? this.paraStyle(this.body);
    this.pageTaken = false;
    if (this.listPara) this.body.shown.step(ps);
    this.listPara = null;
    if (this.marks.length) { ps.marks = [...(ps.marks ?? []), ...this.marks]; this.marks = []; }
    if (this.xe.length) { ps.xe = [...(ps.xe ?? []), ...this.xe]; this.xe = []; }
    if (this.ta.length) { ps.ta = [...(ps.ta ?? []), ...this.ta]; this.ta = []; }
    // (the paragraph a file saved here has before a table for its column break: the break is the table's)
    if (this.own && !soft && !this.b.hasText && this.b.pendingColumn && this.isGap(ps)) { this.soft = soft; return; }
    const gap = !soft && !this.b.hasText && !this.b.pendingBreak && !this.b.pendingColumn && this.tableEnd === this.b.paraCount && this.isGap(ps);
    // (the mark is deleted or inserted only when \par itself is, as in the cell and note paths above)
    this.b.endPara(ps, this.look().rev);
    if (gap) this.gapEnd = this.b.paraCount;
    this.soft = soft;
  }

  /** Whether an empty paragraph with this look is the one that only keeps two tables apart (TABLE_GAP): a line exactly 1 point high at most, with nothing on it. */
  private isGap(ps: ParaStyle): boolean {
    return ps.lineRule === 'exact' && (ps.linePt ?? 99) <= 1 && !ps.soft && !ps.list && !ps.pageBreak && !ps.border && !ps.shade && !ps.marks && !ps.xe && !ps.ta;
  }

  /** Whether the paragraph being read, in the body, a note, a text box or a table cell, has text yet (an empty one is not split by \\page; one that stands after a \\line has its line). */
  private paraHasText(inCell = !!this.ps.intbl): boolean {
    const inNote = !!this.note && !this.hfCell();
    const runs = inNote ? this.note!.runs : inCell ? this.cell.runs : null;
    if (!runs) return this.b.hasText || this.soft;
    // (an empty run, an optional hyphen, is no text: the last run with text is the one that counts)
    let last: (typeof runs)[number] | undefined;
    for (let k = runs.length - 1; k >= 0 && !last; k--) if (runs[k].text !== '') last = runs[k];
    if (!last) return false;
    if (!last.text.endsWith('\n')) return true;
    // (a break that is a line break, \line, not a paragraph's end: the text before it is this paragraph's)
    return this.soft;
  }

  /** A note, header or text box begins: the body's rows are kept aside, and put back when it ends. */
  private leaveBody(): NonNullable<NoteState['body']> {
    const body = { rowDefined: this.rowDefined, rowEver: this.rowEver, maybe: this.maybe, held: this.held, def: this.def, noSect: this.noSect };
    // (words after a break in a cell that say nothing of the section: the note's own are read afresh, and the cell's go on after it)
    this.noSect = false;
    this.maybe = null;
    this.held = [];
    // (a note's or header's row is set out by its own \trowd: the body's cell edges stay as they were for the body's row)
    this.def = newRowDef();
    this.edge = null;
    return body;
  }

  private returnBody(n: NoteState): void {
    if (!n.body) return;
    this.rowDefined = n.body.rowDefined;
    this.rowEver = n.body.rowEver;
    this.maybe = n.body.maybe;
    this.held = n.body.held;
    this.def = n.body.def;
    this.noSect = n.body.noSect;
    this.edge = null;
  }

  /**
   * What a \\intbl read with no row set out was: if a \\trowd has not come, and no cell of it has ended (or no row was set
   * out in the file before), its paragraphs are ordinary ones and are put in the body now; else they are a row's cells.
   * True when they were put in the body. `closing`: where a \\row or the end of the input settles them, a last cell with no \\cell ends its paragraph.
   */
  private settleMaybe(closing = false): boolean {
    const m = this.maybe;
    if (!m || this.note) return false;
    this.maybe = null;
    // (the sections of these cells begin below, each where its break was: until then it is the section before them)
    if (m.was) { this.sec = m.was.sec; this.laterSect = m.was.later; }
    if (m.cells > 0 && this.rowEver) { this.rowDefined = true; this.cellsCounted(m); return false; }
    // (the cells' text, in the order it was read, as the paragraphs it is)
    // (a last cell with text and no \\cell ends its paragraph too where a \\row or the end of the input follows it, or it would run into the paragraph after it; where other text goes on in it, it is the same paragraph)
    const raw: NonNullable<RtfReader['maybe']>['raw'] = [...m.raw, closing && this.cell.runs.length ? { ...this.cell, tail: this.cellParaStyle() } : this.cell];
    this.row = [];
    this.cell = { runs: [], paras: [] };
    this.ps.intbl = undefined;
    // (the rows before them are a table that ends there)
    if (this.rows.length) this.flushTable();
    // (a group's end puts back the \intbl it saved: these paragraphs are not in a cell, nor are the ones after)
    this.clearSavedIntbl();
    const breaks = m.breaks ?? [];
    // (a section or page break read in the cells, made where it was: after the paragraph it ended)
    // (they are in the order they were read, so each is looked at once, however many there are)
    let next = 0;
    const breakAt = (cell: number, paras: number) => {
      for (; next < breaks.length; next++) {
        const b = breaks[next];
        if (b.cell > cell || (b.cell === cell && b.paras > paras)) return;
        if (!b.sec) { this.b.pendingBreak = true; continue; }
        // (with nothing before it, as newSection's)
        if (!this.b.paraCount) this.b.endPara({});
        this.laterSect = true;
        this.paperBefore = this.paper();
        this.sec = b.sec;
        this.sec.at = this.b.paraCount;
        this.later.push(this.sec);
      }
    };
    raw.forEach((c, ci) => {
      let k = 0;
      breakAt(ci, 0);
      for (const run of c.runs) {
        const { text, obj, ...look } = run;
        if (obj !== undefined) {
          const o = this.b.objects[obj];
          delete this.b.objects[obj];
          if (o) this.b.object(o, look);
        } else if (text === '\n') { this.b.endPara(this.counted(c.paras[k++] ?? {}), look.rev); breakAt(ci, k); }
        else if (text) this.b.text(text, look);
      }
      // (a cell that ended with no paragraph mark: a paragraph of its own, with its bookmarks)
      // (an empty cell, or one with marks after its last paragraph, is an empty paragraph that keeps them)
      if (c.tail) {
        const open = c.runs.length > 0 && c.runs[c.runs.length - 1].text !== '\n';
        if (open || c.tail.marks?.length || c.tail.xe?.length || c.tail.ta?.length) this.b.endPara(this.counted(c.tail));
      }
    });
    return true;
  }

  /** The list a paragraph read as a cell's that may be an ordinary one is in (see settleMaybe). */
  private listOf = new WeakMap<ParaStyle, { lv: ReturnType<RtfReader['listLevelOf']>; ls: number | undefined }>();

  /** A paragraph read as a cell's that is an ordinary one after all: its list number counted as the body's are. */
  private counted(ps: ParaStyle): ParaStyle {
    const at = this.listOf.get(ps);
    this.numbered(ps, at?.lv ?? null, at?.ls, this.body);
    return ps;
  }

  /** Paragraphs read as cells' that are a row's after all: their list numbers counted from cell to cell, as those of a row set out first are. */
  private cellsCounted(m: NonNullable<RtfReader['maybe']>): void {
    const words = (this.note ? this.countIn(this.note) : this.body).words, from = this.row.length - m.raw.length;
    if (from < 0) return;
    const count = (c: RtfReader['cell'], tail?: ParaStyle) => {
      const shown = (c.shown ??= new ListCounter());
      for (const p of tail ? [...c.paras, tail] : c.paras) { const at = this.listOf.get(p); this.numbered(p, at?.lv ?? null, at?.ls, { shown, words }); }
    };
    m.raw.forEach((c, i) => {
      const end = c.runs[c.runs.length - 1], over = !!end && endsPara(c.runs, end.text);
      count(c, over ? undefined : c.tail);
      this.row[from + i] = finishCell(c, c.tail ?? {});
    });
    count(this.cell);
  }

  /** A stray \\intbl with no cell ended yet is settled; cells already ended may still be a row's, so they are left (its \\trowd can follow). */
  private settleStray(): void {
    if (this.maybe && !this.maybe.cells) this.settleMaybe();
  }

  /**
   * A \\sect or \\page in a paragraph that may be a row's cell: its paragraph ends and the break is noted, not made yet. If the
   * cells turn out to be a row's (a \\trowd, or an earlier row, makes them one) the break was inside the cell; else settleMaybe
   * makes it where it was read. False when there are no such cells.
   */
  private deferBreak(kind: 'sect' | 'page'): boolean {
    const m = this.maybe;
    if (!m || this.note || !this.ps.intbl) return false;
    if (this.b.hasText && !m.raw.length && !this.cell.runs.length && !this.cell.paras.length && !m.breaks) {
      // (its \\intbl came after text of its own in the body, so the break ends a paragraph of the body, and is one there; what comes after it may still be a row's cells)
      const saved = [...this.intblAt];
      this.maybe = null;
      this.ps.intbl = undefined;
      this.par();
      if (kind === 'sect') this.newSection();
      else this.b.pendingBreak = true;
      this.ps.intbl = true;
      this.intblAt = saved;
      this.maybe = { raw: [], cells: 0 };
      return true;
    }
    if (this.paraHasText()) this.par();
    let sec: SectState | undefined;
    if (kind === 'sect') {
      // (the section it begins, its paper and margins as the one before's: \\sectd and the words after it are about this one)
      m.was ??= { sec: this.sec, later: this.laterSect };
      sec = this.nextSect(-1);
      this.sec = sec;
      this.laterSect = true;
    }
    (m.breaks ??= []).push({ kind, cell: m.raw.length, paras: this.cell.paras.length, ...(sec ? { sec } : {}) });
    return true;
  }

  /** The section after the one being read, with its properties until a \\sectd puts the document's back (its headers and footers are Link to Previous's). */
  private nextSect(at: number): SectState {
    const { kind, titlePg, pgnStart, restart, pgnFormat, page } = this.sec;
    return { ...newSect(at), kind, titlePg, pgnStart, restart, pgnFormat, page: { ...page } };
  }

  /** A section of the body begins at the next paragraph, on a new page unless it says otherwise. */
  private newSection(): void {
    this.laterSect = true;
    // (one with nothing in it is the next one's: the paper before it stays the one compared with)
    if (this.later.at(-1)?.at !== this.b.paraCount) this.paperBefore = this.paper();
    this.sec = this.nextSect(this.b.paraCount);
    this.later.push(this.sec);
  }

  /** The paper of the section being read, and of the one before it. */
  private paper(): Pick<PageSetup, 'w' | 'h'> { return onPaper(onPaper(this.b.doc.page, this.page), this.sec.page); }
  /** The paragraph being read has \\pagebb, and the page it starts has been started: before a column break (an empty paragraph, or the text before it). */
  private pageTaken = false;
  private paperBefore: Pick<PageSetup, 'w' | 'h'> | undefined;
  /** A section starts at this paragraph, and on a new page: any but a Continuous one on the same paper (sectionPageStarts). */
  private sectOnNewPage(): boolean {
    return this.laterSect && this.later.at(-1)?.at === this.b.paraCount && (this.sec.kind !== 'continuous' || (!!this.paperBefore && !samePaper(this.paperBefore, this.paper())));
  }

  /** The cell being read has something in it: an object, or text that is not only spaces and breaks. */
  private cellHasContent(): boolean {
    return this.cell.runs.some((r) => r.text.trim() !== '');
  }

  private setOuterList(kind: 'bullet' | 'number', keepExisting = false): void {
    // {\*\pn ...} marks the enclosing text paragraph's list kind, which survives its group closing
    for (let k = this.stack.length - 1; k >= 0; k--) {
      if (this.stack[k].dest === 'skip') continue;
      if (this.stack[k].dest === 'text' && (!keepExisting || !this.psStack[k].list)) this.psStack[k].list = kind;
      return;
    }
  }

  /** Is this a drop-down form field, with entries to choose from? */
  private isDropDown(f: Field): boolean {
    return !!f.drop?.entries.length && !f.inCode && /^\s*FORMDROPDOWN\b/i.test(f.inst);
  }

  /** A drop-down form field at its end, put in the text as one, as docx-read reads Word's (its result text is empty in Word's files). */
  private dropDown(f: Field): void {
    // (one in hidden text shows nothing)
    if (!this.isDropDown(f) || this.st.hidden) return;
    const { name, entries, res, def } = f.drop!;
    const value = entries[res ?? def ?? 0];
    this.place({ kind: 'form', type: 'drop', ...(name.trim() ? { name: name.trim() } : {}), items: entries, ...(value !== undefined ? { value } : {}) }, this.look());
  }

  private word(w: string, n: number | null): void {
    const st = this.st;
    const on = n !== 0;
    // inside what isn't read, only what moves through the file counts (and an old-style list's kind)
    if (st.dest === 'skip') {
      if (w === 'bin') this.skipBin(n);
      else if (w === 'u') this.skipFallback(st.uc);
      // (\\ucN still sets how many characters stand in for the \\u words after it in this group)
      else if (w === 'uc') st.uc = n ?? 1;
      else if (w === 'pnlvlblt') this.setOuterList('bullet');
      else if (w === 'pnlvlbody' || w === 'pndec') this.setOuterList('number', true);
      return;
    }
    if (st.dest === 'formfield' || st.dest === 'ffname' || st.dest === 'ffl') {
      const drop = this.field?.drop;
      if (w === 'ffname') st.dest = 'ffname';
      else if (w === 'ffl') { st.dest = 'ffl'; drop?.entries.push(''); }
      // (\\ffres25: none chosen, the one of \\ffdefres)
      else if (w === 'ffres' && drop && n !== null && n >= 0 && n !== 25) drop.res = n;
      else if (w === 'ffdefres' && drop && n !== null && n >= 0 && n !== 25) drop.def = n;
      else if (w === 'uc') st.uc = n ?? 1;
      else if (w === 'u') { this.chars(String.fromCharCode((n ?? 0) & 0xffff)); this.skipFallback(st.uc); }
      else if (w === 'bin') this.skipBin(n);
      else if (SYMBOLS[w] !== undefined) this.chars(SYMBOLS[w]);
      return;
    }
    if (st.dest === 'bkmk' || st.dest === 'bkmkend') {
      // (a bookmark's name: a \\u in it is its character, and what stands in for it is skipped)
      if (w === 'uc') st.uc = n ?? 1;
      else if (w === 'u') { const code = (n ?? 0) < 0 ? (n ?? 0) + 65536 : n ?? 0; this.unicode(code); this.skipFallback(st.uc); }
      else if (w === 'bin') this.skipBin(n);
      return;
    }
    if (st.dest === 'xe' || st.dest === 'txe') {
      if (w === 'txe') st.dest = 'txe';
      // (a field in the entry's text, a phonetic guide's: what it shows is part of it)
      else if (w === 'field') this.field = { inst: '', at: this.i, depth: this.stack.length, outer: this.field, waits: leadWaits(this.field), entry: true };
      else if (w === 'fldinst' && this.field?.entry) st.dest = 'fldinst';
      else if (w === 'bxe') this.entry.bold = on;
      else if (w === 'ixe') this.entry.italic = on;
      // (the bookmark of a range of pages, and an entry's pronunciation)
      else if (w === 'rxe' || w === 'yxe' || w === 'pxe' || SKIP.has(w)) st.dest = 'skip';
      else if (w === 'uc') st.uc = n ?? 1;
      else if (w === 'u') { const code = (n ?? 0) < 0 ? (n ?? 0) + 65536 : n ?? 0; this.chars(String.fromCharCode(code)); this.skipFallback(st.uc); }
      else if (w === 'bin') this.skipBin(n);
      else if (SYMBOLS[w] !== undefined) this.chars(SYMBOLS[w]);
      return;
    }
    // a style's own alignment in the stylesheet, kept for the paragraphs that name it
    // Normal's font and size (style 0, the one a paragraph with no \\sN has), which a plain header's text is shown in
    if (st.dest === 'stylesheet') {
      if (w === 's') this.styleNum = n ?? 0;
      else if (this.styleNum === 0 && w === 'f') this.normalFont = n ?? 0;
      else if (this.styleNum === 0 && w === 'fs' && n !== null && n > 0) this.normalSize = n / 2;
      else if (w === 'ql' || w === 'qc' || w === 'qr' || w === 'qj') this.curStyleAlign = ({ ql: 'left', qc: 'center', qr: 'right', qj: 'justify' } as const)[w];
      else if (w === 'uc') st.uc = n ?? 1;
      else if (w === 'u') { const code = (n ?? 0) < 0 ? (n ?? 0) + 65536 : n ?? 0; this.unicode(code); this.skipFallback(st.uc); }
      else if (w === 'bin') this.skipBin(n);
      else if (SKIP.has(w)) st.dest = 'skip';
      else if (SYMBOLS[w] !== undefined) this.chars(SYMBOLS[w]);
      return;
    }
    if (st.dest === 'listtbl') { this.listWord(w, n); return; }
    if (st.dest === 'shpbody') { this.shapeWord(w, n); return; }
    // an embedded object (RTF 1.9.1, Objects): its data are not read; its \\result, the picture or text it shows, is
    if (st.dest === 'object') {
      if (w === 'result') st.dest = 'text';
      else if (w === 'bin') this.skipBin(n);
      else if (w === 'uc') st.uc = n ?? 1;
      else if (w === 'u') this.skipFallback(st.uc);
      else if (SKIP.has(w)) st.dest = 'skip';
      return;
    }
    // the row of a table in a table cell, whose cells are read as text: its end is a line's, and the rest of its definition is not the outer row's
    if (st.dest === 'nestprops') {
      if (w === 'nestrow') { st.dest = 'text'; this.par(); st.dest = 'nestprops'; this.nestEnded = true; }
      else if (w === 'bin') this.skipBin(n);
      else if (w === 'uc') st.uc = n ?? 1;
      else if (w === 'u') this.skipFallback(st.uc);
      else if (SKIP.has(w)) st.dest = 'skip';
      return;
    }
    if (this.edge && this.borderWord(w, n)) return;
    // a shape property (RTF 1.9.1, Drawing Object Properties: {\sp{\sn name}{\sv value}}): only a picture's cropping is read
    if (st.dest === 'sp' || st.dest === 'sn' || st.dest === 'sv') {
      if (w === 'sn' && st.dest === 'sp') st.dest = 'sn';
      else if (w === 'sv' && st.dest === 'sp' && this.spName.trim() === 'pib' && this.shape && !this.shape.hadText) { st.dest = 'pib'; st.inPib = true; }
      else if (w === 'sv' && st.dest === 'sp') st.dest = SHAPE_PROPS.has(this.spName.trim()) ? 'sv' : 'skip';
      else if (w === 'bin') this.skipBin(n);
      else if (w === 'uc') st.uc = n ?? 1;
      else if (w === 'u') this.skipFallback(st.uc);
      return;
    }
    // (the picture property's value: its picture, and nothing else)
    if (st.dest === 'pib' && w !== 'pict') { if (w === 'bin') this.skipBin(n); else if (w === 'uc') st.uc = n ?? 1; else if (w === 'u') this.skipFallback(st.uc); else if (SKIP.has(w)) st.dest = 'skip'; return; }
    if (this.noSect && st.dest === 'text') {
      // (a \\pard may come between them, with the \\intbl after it that says the text is the cell's still)
      // (nor when the \\sect was in braces that gave the cell's \\intbl too, over by now: it began no section all the same)
      if (SECT_WORDS.has(w)) return;
      if (SECT_ENDS.has(w)) this.noSect = false;
    }
    switch (w) {
      case 'object': if (st.dest === 'text') { this.objects.push({ depth: this.stack.length, shown: false, picture: false }); st.dest = 'object'; } else st.dest = 'skip'; return;
      case 'listtable': case 'listoverridetable': st.dest = 'listtbl'; return;
      case 'shpgrp': st.grouped = true; return;
      case 'shp': this.shapes.push({ depth: this.stack.length, l: 0, t: 0, r: 0, b: 0, wr: 2, behind: false, hadText: false }); st.dest = 'shpbody'; return;
      // the number of a list item as typed (\listtext), kept as text where the list it names isn't in the file
      case 'listtext':
        if (this.ps.ls !== undefined && !this.listLevelOf(this.ps.ls, this.ps.ilvl ?? 0)) { st.dest = 'listtxt'; this.listText = ''; } else st.dest = 'skip';
        return;
      case 'ls': if (st.dest === 'text') this.ps.ls = n ?? 0; return;
      case 'ilvl': if (st.dest === 'text') this.ps.ilvl = n ?? 0; return;
      case 'fonttbl': st.dest = 'fonttbl'; return;
      case 'colortbl': st.dest = 'colortbl'; return;
      case 'stylesheet': st.dest = 'stylesheet'; this.sheetDepth = this.stack.length; return;
      case 'pict': st.dest = 'pict'; this.pict = { hex: '', bins: [] }; return;
      case 'xe': if (st.dest === 'text') { st.dest = 'xe'; this.entry = { text: '', see: '' }; } return;
      case 'field': this.field = { inst: '', at: this.i, depth: this.stack.length, outer: this.field, waits: leadWaits(this.field), ...(st.dest === 'fldinst' || this.field?.inCode ? { inCode: true } : {}) }; return;
      case 'fldinst': st.dest = 'fldinst'; return;
      // a HYPERLINK field's result is the text of a link (RTF 1.9.1, Fields: \fldrslt); another field in it is in the link too
      case 'fldrslt': {
        // (the result of a field inside another field's instruction is part of that instruction, shown nowhere)
        if (this.field?.inCode) { st.dest = 'skip'; return; }
        if (this.listField()) { st.dest = 'skip'; return; }
        st.dest = 'text';
        // a page number (PAGE) or the number of pages (NUMPAGES) in a header or footer: the field, not the number it showed when saved
        const pg = this.note?.hf && this.field ? /^\s*(PAGE|NUMPAGES)\b/i.exec(this.field.inst) : null;
        if (pg) {
          this.field!.page = { code: pg[1].toUpperCase() === 'PAGE' ? 'page' : 'numpages', placed: false };
          // (its number format, \\* roman and the like: the document's when the section gives none)
          // (another than the section's is the field's own, as Word has it: only that field is shown so)
          const fmt = pageSwitchFormat(this.field!.inst);
          const known = this.sec.pgnFormat ?? this.sec.pageSwitch;
          if (fmt && (known !== undefined || pg[1].toUpperCase() !== 'PAGE')) { if (fmt !== (known ?? 'decimal')) this.field!.page!.instr = this.field!.inst.trim(); }
          else if (fmt) this.sec.pageSwitch = fmt;
          return;
        }
        if (this.field) this.field.link = hyperlinkOf(this.field.inst) ?? this.fieldLink(this.field.outer);
        // a cross-reference to a caption's label and number, or a compound's number (REF, to a bookmark round one)
        const rf = this.field && /^\s*REF\s+"?([^\s"\\]+)/i.exec(this.field.inst);
        if (rf && this.captionMarks.has(rf[1].toLowerCase())) { this.field!.ref = { name: rf[1].toLowerCase() }; return; }
        // a caption's or a compound's number (SEQ, as docx-read reads Word's): this program's own number, not the text it showed;
        // one that starts again (\r, \s), repeats the last (\c), is not in arabic numbers or has a numeric
        // picture (\#) is kept as Word had it, showing that text and still counting in its sequence;
        // a hidden one (\h, or in hidden text) still counts, shown as nothing; one in a header or footer (not part of the text's sequence) keeps its text
        const sq = this.field && !this.note?.hf ? /^\s*SEQ\s+(?:"([^"]+)"|([^\s\\]+))([^]*)/i.exec(this.field.inst) : null;
        if (sq) {
          const name = sq[1] ?? sq[2];
          const hid = /\\h\b/i.test(sq[3]);
          const kept = /\\[rs](?![a-z])/i.test(sq[3]) || seqShowsOther(sq[3]);
          this.field!.seq = { name, placed: false, switches: sq[3].trim(), ...(hid ? { hid } : {}), ...(kept ? { kept: { kind: 'seq' as const, name, switches: sq[3].trim(), text: '' } } : {}) };
        }
        return;
      }
      // the page number in a header or footer, the old way (RTF 1.9.1, Special Characters: \chpgn)
      case 'chpgn': if (this.note?.hf && !st.hidden) this.pageField('page'); return;
      // a header or footer: its text kept apart, as a note's; the first section's only (each section may have its own)
      case 'header': case 'headerr': case 'headerl': case 'headerf': case 'footer': case 'footerr': case 'footerl': case 'footerf': {
        const kind = w.startsWith('header') ? 'header' : 'footer', which = w.slice(6);
        const key: HfKey = which === 'f' ? (kind === 'header' ? 'firstHeader' : 'firstFooter') : which === 'l' ? (kind === 'header' ? 'evenHeader' : 'evenFooter') : kind;
        this.settleMaybe();
        if (this.note || this.ps.intbl || this.sec.hfs.has(key)) { st.dest = 'skip'; return; }
        // (a table of the body's before it ends there: a table in the header is the header's)
        this.flushTable();
        this.notes.push({ runs: [], depth: this.stack.length, end: false, ps: clonePs(this.ps), soft: this.soft, paras: [], hf: key, marks: this.marks, body: this.leaveBody(), heldMarks: { xe: this.xe, ta: this.ta }, ...(this.rowAheadInGroup() ? { rowAhead: true } : {}) });
        this.xe = []; this.ta = [];
        // (a header's table is set out by its own \\trowd, not by the body's)
        this.rowDefined = false;
        this.ps = {};
        this.soft = false;
        this.marks = [];
        st.dest = 'text';
        return;
      }
      case 'titlepg': this.sec.titlePg = n !== 0; return;
      case 'facingp': this.facing = n !== 0; return;
      case 'pgnstarts': this.sec.pgnStart = n ?? 1; return;
      // a later section's page numbers start again, or carry on from the section before's (the default)
      case 'pgnrestart': this.sec.restart = true; return;
      case 'pgncont': this.sec.restart = false; return;
      case 'pgndec': case 'pgnucrm': case 'pgnlcrm': case 'pgnucltr': case 'pgnlcltr':
        this.sec.pgnFormat = PGN_FORMATS[w];
        return;
      case 'headery': (this.laterSect ? this.sec.page : this.page).header = pageTwips(n, 720); return;
      case 'footery': (this.laterSect ? this.sec.page : this.page).footer = pageTwips(n, 720); return;
      // a section's own paper and margins (RTF 1.9.1, Section Formatting Properties); the first
      // section's are the document's page, a later one's its section break's
      // its columns of text and the space between them, 720 when not given (\\colsN and \\colsxN); as many as a page has here
      case 'cols': this.sec.page.cols = n !== null && n > 1 ? Math.min(4, n) : undefined; return;
      case 'colsx': this.sec.page.colGap = pageTwips(n, 720); return;
      case 'pgwsxn': this.sec.page.w = paperTwips(n, 12240); return;
      case 'pghsxn': this.sec.page.h = paperTwips(n, 15840); return;
      case 'marglsxn': this.sec.page.left = pageTwips(n, 1440); return;
      case 'margrsxn': this.sec.page.right = pageTwips(n, 1440); return;
      case 'margtsxn': this.sec.page.top = pageTwips(n, 1440); return;
      case 'margbsxn': this.sec.page.bottom = pageTwips(n, 1440); return;
      // tab stops (RTF 1.9.1, Tabs): the kind and the leader come before the stop's place
      case 'tqc': this.ps.tabKind = 'center'; return;
      case 'tqr': this.ps.tabKind = 'right'; return;
      case 'tqdec': this.ps.tabKind = 'decimal'; return;
      case 'tldot': case 'tlmdot': this.ps.tabLeader = 'dot'; return;
      case 'tlhyph': this.ps.tabLeader = 'hyphen'; return;
      case 'tlul': case 'tlth': this.ps.tabLeader = 'underscore'; return;
      case 'tx':
        if (st.dest === 'text' && n !== null && n >= 0 && n <= 31680 && (this.ps.tabs?.length ?? 0) < 64) (this.ps.tabs ??= []).push({ pos: n / TWIP, kind: this.ps.tabKind ?? 'left', ...(this.ps.tabLeader ? { leader: this.ps.tabLeader } : {}) });
        this.ps.tabKind = undefined; this.ps.tabLeader = undefined;
        return;
      case 'tb': this.ps.tabKind = undefined; this.ps.tabLeader = undefined; return;
      case 'footnote': {
        this.splitRef();
        // (one deep inside others: its text is theirs)
        if (this.notes.length >= MAX_NOTE_NESTING) { this.warnings.add(DEEP_NOTES_NOTE); st.dest = 'text'; st.flatNote = true; return; }
        // the note's text, kept apart; its mark (\chftn) is already in the text
        this.notes.push({ runs: [], depth: this.stack.length, end: false, ps: clonePs(this.ps), soft: this.soft, paras: [], marks: this.marks, body: this.leaveBody(), ...(this.numberMet ? { numbered: true } : {}) });
        this.numberMet = false;
        this.marks = [];
        // (the note's own paragraphs: nothing carried in from the one its mark is in)
        this.ps = {};
        this.soft = false;
        st.dest = 'text';
        return;
      }
      // an endnote, which RTF writes as a footnote marked \ftnalt
      // (one in the text just before the note, with none at the note's own start, says the same)
      case 'chftn': if (this.note && !this.note.box && !this.note.hf) this.note.numbered = true; else this.numberMet = true; return;
      case 'ftnalt': if (this.note && !st.flatNote) this.note.end = true; return;
      case 'deff': this.defaultFont = n ?? 0; return;
      case 'ansicpg': this.cp = n ?? 1252; return;
      // the Macintosh character set (RTF 1.9.1, Character Sets: \\mac), Mac Roman for \'hh
      case 'mac': this.cp = 10000; return;
      // (and the IBM PC's: \\pc, code page 437, and \\pca, 850)
      case 'pc': this.cp = 437; return;
      case 'pca': this.cp = 850; return;
      case 'fcharset': if (st.dest === 'fonttbl' && n !== null && CHARSET_CP[n]) this.fontCp.set(this.fontNum, CHARSET_CP[n]); return;
      case 'f':
        if (st.dest === 'fonttbl') { if (this.name.trim()) this.endFont(); else this.name = ''; this.fontNum = n ?? 0; } else st.font = n ?? 0;
        return;
      case 'red': if (st.dest === 'colortbl') (this.rgb ??= [0, 0, 0])[0] = Math.max(0, Math.min(255, n ?? 0)); return;
      case 'green': if (st.dest === 'colortbl') (this.rgb ??= [0, 0, 0])[1] = Math.max(0, Math.min(255, n ?? 0)); return;
      case 'blue': if (st.dest === 'colortbl') (this.rgb ??= [0, 0, 0])[2] = Math.max(0, Math.min(255, n ?? 0)); return;
      case 's': this.ps.style = n ?? 0; return;
      case 'outlinelevel': this.ps.outline = n ?? 0; return;
      case 'b': st.bold = on || undefined; return;
      case 'i': st.italic = on || undefined; return;
      case 'ul': st.underline = on || undefined; st.ukind = undefined; return;
      case 'uld': case 'uldash': case 'uldashd': case 'uldashdd': case 'uldb': case 'ulhwave': case 'ulldash': case 'ulth': case 'ulthd': case 'ulthdash': case 'ulthdashd': case 'ulthdashdd': case 'ulthldash': case 'ululdbwave': case 'ulw': case 'ulwave':
        st.underline = on || undefined; st.ukind = on ? UNDERLINES[w] : undefined;
        return;
      case 'ulnone': st.underline = st.ukind = undefined; return;
      case 'ulc': st.ucolor = n || undefined; return;
      // (two settings, the last one on in place of the other)
      case 'strike': st.strike = on || undefined; if (on) st.dstrike = undefined; return;
      case 'striked': st.dstrike = on || undefined; if (on) st.strike = undefined; return;
      case 'sub': st.sub = true; st.sup = undefined; return;
      case 'super': st.sup = true; st.sub = undefined; return;
      case 'nosupersub': st.sub = st.sup = undefined; return;
      // (in half-points, 6 where it says none)
      case 'up': case 'dn': st.raise = ((n ?? 6) / 2) * (w === 'up' ? 1 : -1) || undefined; return;
      case 'scaps': st.smallCaps = on || undefined; return;
      case 'caps': st.allCaps = on || undefined; return;
      case 'v': st.hidden = on || undefined; return;
      case 'revtbl': st.dest = 'revtbl'; this.revName = ''; return;
      case 'deleted': st.deleted = on || undefined; return;
      case 'revised': st.revised = on || undefined; return;
      case 'revauthdel': st.authDel = n ?? 0; return;
      case 'revauth': st.auth = n ?? 0; return;
      case 'revdttmdel': st.dttmDel = n ?? undefined; return;
      case 'revdttm': st.dttm = n ?? undefined; return;
      case 'fs': st.size = n !== null && n > 0 ? Math.min(MOST_SIZE, n / 2) : 12; return;
      case 'cf': st.color = n ?? 0; return;
      case 'highlight': case 'cb': case 'chcbpat': st.highlight = n || undefined; return;
      case 'plain': Object.assign(st, { bold: undefined, italic: undefined, underline: undefined, ukind: undefined, ucolor: undefined, strike: undefined, dstrike: undefined, sub: undefined, sup: undefined, raise: undefined, font: undefined, size: undefined, color: undefined, highlight: undefined, smallCaps: undefined, allCaps: undefined, hidden: undefined, deleted: undefined, revised: undefined, authDel: undefined, auth: undefined, dttmDel: undefined, dttm: undefined }); return;
      case 'uc': st.uc = n ?? 1; return;
      case 'u': {
        const code = (n ?? 0) < 0 ? (n ?? 0) + 65536 : n ?? 0;
        this.unicode(code);
        this.skipFallback(st.uc);
        return;
      }
      case 'par': this.par(); return;
      case 'line': this.par(true); return;
      case 'tab': this.chars('\t'); return;
      // a page break after a table goes before the next paragraph, so the table is closed first
      // (in a note, a text box or a table cell it ends the paragraph but starts no page of the body: like \sect)
      case 'page': if (st.dest === 'text') { if (this.deferBreak('page')) return; this.settleStray(); if (this.paraHasText()) this.par(); if (!this.ps.intbl) { if (!this.note) this.flushTable(); else this.flushHfTable(); } if (!this.note && !this.ps.intbl) this.b.pendingBreak = true; } return;
      // a column break ends its paragraph, and what comes after it starts a column (none in a table's cell, a note or a box)
      // (not settled: the row it may be in can still follow, as the cells before a \\trowd do)
      case 'column':
        if (st.dest !== 'text') return;
        const begun = this.paraHasText(), top = this.ps.pageBreak && !this.pageTaken;
        if (begun) this.par();
        // (between a row's cells it is none: the row goes on)
        if (!this.note && !this.ps.intbl && !this.row.length && !this.maybe?.cells) {
          this.flushTable();
          // (first on a new page, it leaves the page's first column empty: a paragraph there with nothing of the text's own, as Word's files are read)
          if (this.b.pendingBreak || (!begun && (top || this.sectOnNewPage()))) this.b.endPara(top ? { pageBreak: true } : {});
          // (one right after another passes over a column: an empty paragraph has the first of them)
          else if (!begun && this.b.pendingColumn) this.b.endPara({});
          this.pageTaken = true;
          this.b.pendingColumn = true;
        }
        return;
      // a section break ends its paragraph, and starts a new page unless the section says not (\sbknone)
      case 'sect':
        // (in a note or a table cell it ends the paragraph and starts no section, as \page starts no page there)
        // (a stray \\intbl with no cell is settled first: it is not a row's cell, so the break goes through; cells that ended may be a row's, whose \\trowd can follow)
        if (st.dest === 'text') { if (this.deferBreak('sect')) return; this.settleStray(); }
        // (nor do its properties, which come right after it, say anything of the section round it)
        if (st.dest === 'text' && (this.note || this.ps.intbl)) { if (this.paraHasText()) this.par(); this.noSect = true; return; }
        if (st.dest === 'text' && !this.note && !this.ps.intbl) {
          // (a file saved here ends an empty paragraph before a section break with \\sect alone, as it ends the others: that paragraph is kept; another program's \\sect after text only ends its paragraph)
          if (this.b.hasText || (this.own && (this.pardBegun || (this.pardRowSeen && Object.keys(this.ps).some((k) => k !== 'intbl'))))) this.par();
          // (a line break just before it ends nothing more: the section's first paragraph is not a continuation of the line)
          else this.soft = false;
          this.flushTable();
          // (a section with nothing in it before the first break is an empty paragraph, as Word has it: the next one's settings are not the document's)
          if (!this.b.paraCount) this.par();
          this.newSection();
        }
        return;
      // the section's properties back to their defaults (RTF 1.9.1, Section Formatting Properties): how it starts, Different First Page, the first number and its format
      case 'sectd':
        this.sec.titlePg = false; this.sec.pgnStart = undefined; this.sec.restart = undefined; this.sec.pgnFormat = undefined;
        if (!this.laterSect) { delete this.sec.page.cols; delete this.sec.page.colGap; }
        if (this.laterSect) { this.sec.page = {}; this.sec.kind = 'nextPage'; }
        return;
      // how a later section starts (RTF 1.9.1: \\sbknone on the same page, \\sbkeven and \\sbkodd on the next even or odd one)
      case 'sbknone': if (this.laterSect) this.sec.kind = 'continuous'; return;
      case 'sbkeven': if (this.laterSect) this.sec.kind = 'evenPage'; return;
      case 'sbkodd': if (this.laterSect) this.sec.kind = 'oddPage'; return;
      case 'sbkpage': if (this.laterSect) this.sec.kind = 'nextPage'; return;
      // (in an embedded object's result in a cell, the text is the cell's still)
      case 'pard': this.pageTaken = false; this.ps = { intbl: (this.objects.length && this.ps.intbl) || undefined }; this.pardBegun = !this.pardAfterRow; this.pardRowSeen = this.pardAfterRow; return;
      case 'ql': this.ps.align = 'left'; return;
      case 'qc': this.ps.align = 'center'; return;
      case 'qr': this.ps.align = 'right'; return;
      case 'qj': this.ps.align = 'justify'; return;
      case 'sb': this.ps.spaceBefore = spaceOf(n ?? 0); return;
      case 'sa': this.ps.spaceAfter = spaceOf(n ?? 0); return;
      case 'li': this.ps.indent = spaceOf(n ?? 0); return;
      case 'ri': this.ps.indentRight = spaceOf(n ?? 0); return;
      case 'fi': this.ps.firstLine = spaceOf(n ?? 0); return;
      case 'keepn': this.ps.keepNext = true; return;
      // the paragraph's lines (their kind, width and color follow: borderWord) and its shading
      case 'brdrt': case 'brdrb': case 'brdrl': case 'brdrr': case 'brdrbtw':
        this.edge = ruleLine(GRID_LINE, '#000000', 'none');
        this.ps.border = { ...this.ps.border, [PARA_SIDES[w]]: this.edge };
        // (a line given again has only the distance said with it)
        if (this.ps.space) this.ps.space = { ...this.ps.space, [PARA_SIDES[w]]: undefined };
        return;
      case 'box': { const e = (this.edge = ruleLine(GRID_LINE, '#000000', 'none')); this.ps.border = { ...this.ps.border, top: e, left: e, bottom: e, right: e }; if (this.ps.space) this.ps.space = { ...this.ps.space, top: undefined, left: undefined, bottom: undefined, right: undefined }; return; }
      case 'cbpat': this.ps.back = n ?? 0; return;
      case 'cfpat': this.ps.fore = n ?? 0; return;
      case 'shading': this.ps.shade = n ?? 0; return;
      case 'pagebb': this.pageTaken = false; this.ps.pageBreak = true; return;
      case 'sl': this.ps.sl = n ?? 0; this.lineSpacing(); return;
      case 'slmult': this.ps.slmult = n === 1; this.lineSpacing(); return;
      case 'pnlvlblt': this.ps.list = 'bullet'; return;
      case 'pnlvlbody': case 'pndec': this.ps.list ??= 'number'; return;
      // (a paragraph in a table: only when a row was set out (\\trowd, RTF 1.9.1 Tables); a stray \\intbl with no row defined anywhere is a plain paragraph)
      // (cells written before their row's \\trowd are still its cells, and a row after a table, with no \\trowd of its own, is one too: see settleMaybe)
      case 'intbl':
        if (this.rowDefined || (this.note && !this.note.hf && this.rowEver) || this.note?.rowAhead) this.ps.intbl = true;
        else if (!this.note) { this.ps.intbl = true; this.maybe ??= { raw: [], cells: 0 }; }
        return;
      case 'trowd':
        // (paragraphs read before it with no cell ended are not this row's, nor is a break in an empty one)
        if (this.maybe && !this.maybe.cells && !this.note && (this.cell.runs.length || this.maybe.breaks)) {
          // (the paragraph being read, with no text yet, is still the row's, in the groups round it too: a \\trowd is often in a group of its own)
          // (so is it where that group's \\pard, or one round it, put off the \\intbl, {\\pard{\\trowd ...}}: the paragraph round the groups is still in the cell)
          const here = !!this.ps.intbl, round = this.intblAt.length > 0;
          const inRow = (here || round) && !this.paraHasText(true), saved = inRow ? [...this.intblAt] : [];
          this.settleMaybe();
          if (inRow) {
            this.ps.intbl = here || undefined;
            for (const k of saved) { const p = this.psStack[k]; if (p) p.intbl = true; }
            this.intblAt = saved;
          }
        }
        // (cells that are this row's: a \\sect in them began no section)
        if (this.maybe?.was) { this.sec = this.maybe.was.sec; this.laterSect = this.maybe.was.later; }
        if (this.maybe) this.cellsCounted(this.maybe);
        this.maybe = null;
        this.rowDefined = true;
        if (!this.note) this.rowEver = true;
        this.def = newRowDef();
        this.edge = null;
        return;
      case 'trhdr': this.def.head = on; return;
      case 'trleft': this.def.left = (n ?? 0) / TWIP; return;
      case 'cellx': this.def.cellx.push((n ?? 0) / TWIP); this.def.cells.push(this.def.next); this.def.next = {}; this.edge = null; return;
      case 'clmgf': this.def.next.across = 'first'; return;
      case 'clmrg': this.def.next.across = 'more'; return;
      case 'clvmgf': this.def.next.down = 'first'; return;
      case 'clvmrg': this.def.next.down = 'more'; return;
      case 'clvertalc': this.def.next.valign = 'center'; return;
      case 'clvertalb': this.def.next.valign = 'bottom'; return;
      case 'clvertalt': this.def.next.valign = undefined; return;
      // the way its text runs (RTF 1.9.1, <cellflow>), kept as docx-read keeps it
      case 'cltxlrtb': case 'cltxtbrl': case 'cltxbtlr': case 'cltxlrtbv': case 'cltxtbrlv': this.def.next.textDir = CELL_FLOWS[w]; return;
      case 'clcbpat': this.def.next.back = n ?? 0; return;
      case 'clcfpat': this.def.next.fore = n ?? 0; return;
      case 'clshdng': this.def.next.shade = n ?? 0; return;
      // a cell's or a row's line: its kind, width and color follow (see borderWord)
      case 'clbrdrt': case 'clbrdrl': case 'clbrdrb': case 'clbrdrr':
        (this.def.next.borders ??= {})[CELL_SIDES[w]] = this.edge = ruleLine(GRID_LINE, '#000000', 'none');
        return;
      case 'trbrdrt': case 'trbrdrl': case 'trbrdrb': case 'trbrdrr': case 'trbrdrh': case 'trbrdrv':
        this.def.borders[ROW_SIDES[w]] = this.edge = ruleLine(GRID_LINE, '#000000', 'none');
        return;
      case 'nesttableprops': st.dest = st.dest === 'text' ? 'nestprops' : 'skip'; return;
      case 'nestrow': if (st.dest === 'text') { this.par(); this.nestEnded = true; } return;
      // (what a program without nested tables shows for a row's end: read where no \\nestrow ended it)
      case 'nonesttables': if (this.nestEnded) st.dest = 'skip'; this.nestEnded = false; return;
      // the end of a cell of a table in a table cell (\\itap2 and deeper), read as text: a tab
      case 'nestcell':
        if (st.dest === 'text') { this.warnings.add(NESTED_TABLE_NOTE); this.chars('\t'); }
        return;
      // (a table in a text box or a note stays as its text, a tab after each cell and a line after each row; one in a header or footer is its table)
      case 'cell':
        if (this.note && !this.hfCell()) { this.warnings.add(NESTED_TABLE_NOTE); this.note.runs.push({ ...this.look(), text: '\t' }); return; }
        this.endCell(); return;
      case 'row':
        // (cells read with no row set out that no \\trowd, or earlier row, makes a row: their paragraphs, and no row)
        if (this.settleMaybe(true)) return;
        if (this.note && !(this.note.hf && (this.ps.intbl || this.row.length || this.cell.runs.length))) {
          this.note.runs.push({ ...this.look(), text: '\n' });
          this.note.breaks = (this.note.breaks ?? 0) + 1;
          // (a bookmark in the row's last cell is on the row's paragraph)
          this.note.paras.push(this.withOwnMarks(this.paraStyle(this.countIn(this.note))));
          this.marks = [];
          this.ps.intbl = undefined;
          return;
        }
        this.endRow(this.look().rev);
        // (the next \\intbl is a cell only when a \\cell follows, as after a table: see settleMaybe)
        if (!this.note) this.rowDefined = false;
        return;
      case 'paperw': this.page.w = paperTwips(n, 12240); return;
      case 'paperh': this.page.h = paperTwips(n, 15840); return;
      case 'margl': this.page.left = pageTwips(n, 1440); return;
      case 'margr': this.page.right = pageTwips(n, 1440); return;
      case 'margt': this.page.top = pageTwips(n, 1440); return;
      case 'margb': this.page.bottom = pageTwips(n, 1440); return;
      // the default tab width in twips, 720 when not given (RTF 1.5 specification, Document
      // Formatting Properties: https://techshelps.github.io/MSDN/SPECS/newrtf/documentformattingproperties.htm)
      case 'deftab': this.defaultTab = n !== null && n > 0 && n <= 31680 && n !== 720 ? n / TWIP : undefined; return;
      case 'pngblip': if (this.pict) this.pict.type = 'image/png'; return;
      case 'jpegblip': if (this.pict) this.pict.type = 'image/jpeg'; return;
      // a device-independent bitmap (RTF 1.9.1, Pictures: \dibitmapN, a packed DIB) opens as the BMP file it is the body of
      case 'dibitmap': if (this.pict) this.pict.type = 'dib'; return;
      case 'emfblip': if (this.pict) this.pict.type = 'emf'; return;
      case 'wmetafile': if (this.pict) this.pict.type = 'wmf'; return;
      case 'wbitmap': if (this.pict) this.pict.type = 'ddb'; return;
      case 'wbmplanes': if (this.pict) this.pict.planes = n ?? 0; return;
      case 'wbmbitspixel': if (this.pict) this.pict.bits = n ?? 0; return;
      case 'wbmwidthbytes': if (this.pict) this.pict.stride = n ?? 0; return;
      case 'macpict': if (this.pict) this.pict.type = 'other'; return;
      // (a size that is 0 or less is none, and a scale that is 0 or less is 100%: a damaged file can give any; a
      // size past 22 inches is 22 inches, the most [MS-DOC] 2.9.193 PICMID allows, and a scale past 1000% is 1000%)
      case 'picw': if (this.pict) this.pict.w = n !== null && n > 0 ? Math.min(n, 31680) : undefined; return;
      case 'pich': if (this.pict) this.pict.h = n !== null && n > 0 ? Math.min(n, 31680) : undefined; return;
      case 'picwgoal': if (this.pict) this.pict.goalW = n !== null && n > 0 ? Math.min(n, 31680) / TWIP : undefined; return;
      case 'pichgoal': if (this.pict) this.pict.goalH = n !== null && n > 0 ? Math.min(n, 31680) / TWIP : undefined; return;
      case 'picscalex': if (this.pict) this.pict.scaleX = n !== null && n > 0 ? Math.min(n, 1000) / 100 : undefined; return;
      case 'picscaley': if (this.pict) this.pict.scaleY = n !== null && n > 0 ? Math.min(n, 1000) / 100 : undefined; return;
      // cropping, in twips from each side of the picture's own size (RTF 1.9.1, Pictures: \piccroplN and the rest, "a
      // positive value crops toward the center of the picture; a negative value crops away from the center, adding a
      // space border around picture": a border, which pictures here can't have, is read as no cropping)
      case 'piccropl': if (this.pict) this.pict.cropL = Math.max(0, (n ?? 0) / TWIP); return;
      case 'piccropr': if (this.pict) this.pict.cropR = Math.max(0, (n ?? 0) / TWIP); return;
      case 'piccropt': if (this.pict) this.pict.cropT = Math.max(0, (n ?? 0) / TWIP); return;
      case 'piccropb': if (this.pict) this.pict.cropB = Math.max(0, (n ?? 0) / TWIP); return;
      // binary picture data (RTF 1.9.1, Pictures: \binN, then N bytes), as the hex digits it stands for
      case 'bin': if (st.dest === 'pict' && this.pict) this.readBin(n); else this.skipBin(n); return;
      default:
        if (SKIP.has(w)) { st.dest = 'skip'; return; }
        if (SYMBOLS[w] !== undefined) this.chars(SYMBOLS[w]);
    }
  }

  /**
   * \binN in a picture: its N bytes (each a character of the source), copied as they are. The
   * count is checked against where the data ends (the group's closing brace): a count that is too
   * large would swallow the rest of the file, so then the data is taken up to the first brace.
   */
  private readBin(n: number | null): void {
    const s = this.src;
    let len = Math.min(s.length - this.i, Math.max(0, n ?? 0));
    if (len > 0) {
      let k = this.i + (n ?? 0);
      while (k < s.length && (s[k] === '\r' || s[k] === '\n' || s[k] === ' ')) k++;
      // (the data ends at a brace or a control word: past the end of the file, or in the middle of other text, the count is wrong)
      if (k > s.length || (k < s.length && s[k] !== '}' && s[k] !== '\\' && s[k] !== '{')) {
        const close = s.indexOf('}', this.i);
        if (close >= 0) len = close - this.i;
      }
    }
    const bytes = new Uint8Array(len);
    for (let k = 0; k < len; k++) bytes[k] = s.charCodeAt(this.i + k) & 0xff;
    if (this.pict) {
      if (this.pict.hex) { this.pict.bins.push(hexBytes(this.pict.hex)); this.pict.hex = ''; }
      this.pict.bins.push(bytes);
    }
    this.i += len;
  }

  /** Skip \binN's N bytes; a count below 1 (damaged) skips nothing, and never past the end. */
  private skipBin(n: number | null): void {
    this.i = Math.min(this.src.length, this.i + Math.max(0, n ?? 0));
  }

  /** Skip the characters after a \uN that stand in for it in programs without Unicode. */
  private skipFallback(n: number): void {
    const s = this.src;
    while (n > 0 && this.i < s.length) {
      const c = s[this.i];
      if (c === '{' || c === '}') return;
      if (c === '\\') {
        if (s[this.i + 1] === '\'') { this.i += 4; n--; continue; }
        // another control word counts as one character
        const m = /^\\[a-zA-Z]+(?:-?\d+)? ?/.exec(s.slice(this.i, this.i + 32));
        this.i += m ? m[0].length : 2;
        n--;
        continue;
      }
      if (c !== '\r' && c !== '\n') n--;
      this.i++;
    }
  }

  /** A word of the line being read (RTF 1.9.1, Paragraph Borders: its kind, \\brdrwN, its width in twips, and \\brdrcfN, its color); false, and the line is over, at any other word. */
  private borderWord(w: string, n: number | null): boolean {
    const e = this.edge!;
    if (w === 'brdrw') { e.w = Math.min(12, Math.max(0.25, (n ?? 0) / TWIP)) * (this.thickEdges.has(e) ? 2 : 1); return true; }
    if (w === 'brdrcf') { e.color = (n ? this.colors[n] : undefined) ?? '#000000'; return true; }
    if (w === 'brsp') {
      // (none given, in a damaged file: the usual one)
      if (n === null) return true;
      const sides = Object.entries(this.ps.border ?? {}).filter(([, l]) => l === e).map(([side]) => [side, Math.min(MAX_BORDER_SPACE, Math.max(0, (n ?? 0) / TWIP))]);
      if (sides.length) this.ps.space = { ...this.ps.space, ...Object.fromEntries(sides) as ParaState['space'] };
      return true;
    }
    const kind = borderKind(w);
    if (!kind) { this.edge = null; return false; }
    // (\\brdrsh, a shadow, goes with a line's kind and is not one in its place)
    if (w === 'brdrsh' && e.style !== 'none') return true;
    e.style = kind;
    // (a kind not drawn here is kept by Word's name, as from a Word file)
    if (Object.hasOwn(WORD_BORDERS, w)) e.word = WORD_BORDERS[w]; else delete e.word;
    // (\\brdrth, a line twice as thick as its width says; the width can come after)
    const thick = this.thickEdges.has(e);
    if (w === 'brdrth' && !thick) { this.thickEdges.add(e); e.w *= 2; } else if (w !== 'brdrth' && thick) { this.thickEdges.delete(e); e.w /= 2; }
    return true;
  }

  /** A word of the list table (RTF 1.9.1, List Table: \list, \listlevel, \listoverride...). */
  private listWord(w: string, n: number | null): void {
    const last = this.curLevels[this.curLevels.length - 1];
    switch (w) {
      case 'list': this.listMode = 'list'; this.curLevels = []; return;
      case 'listoverride': this.listMode = 'over'; this.curOver = { id: -1, starts: new Map() }; this.overLevel = -1; return;
      case 'listid':
        if (this.listMode === 'list') this.lists.set(n ?? 0, this.curLevels);
        else if (this.curOver) this.curOver.id = n ?? -1;
        return;
      case 'ls': if (this.listMode === 'over' && this.curOver) this.overrides.set(n ?? 0, this.curOver); return;
      // a list override's levels (\lfolevel, one for each level from the top): one that starts again (\listoverridestartat) at its own number
      case 'lfolevel': if (this.listMode === 'over') this.overLevel++; return;
      // (at the list's own start, where no \levelstartat follows)
      case 'listoverridestartat': if (this.listMode === 'over' && this.curOver && this.overLevel >= 0 && !this.curOver.starts.has(this.overLevel)) this.curOver.starts.set(this.overLevel, undefined); return;
      case 'listlevel': if (this.listMode === 'list') this.curLevels.push({ nfc: 0, start: 1, text: '' }); return;
      case 'f': if (this.listMode === 'list' && last) last.font = n ?? 0; return;
      case 'levelnfc': case 'levelnfcn': if (this.listMode === 'list' && last) Object.assign(last, wordsLevel(n ?? 0, last.text, this.curLevels.length - 1)); return;
      case 'levelstartat':
        if (this.listMode === 'list' && last) last.start = n ?? 1;
        else if (this.listMode === 'over' && this.curOver && this.overLevel >= 0) this.curOver.starts.set(this.overLevel, n ?? 1);
        return;
      case 'leveltext': this.st.dest = 'leveltxt'; this.levelText = ''; return;
      case 'levelnumbers': this.st.dest = 'skip'; return;
      case 'bin': this.skipBin(n); return;
      case 'uc': this.st.uc = n ?? 1; return;
      case 'u': this.skipFallback(this.st.uc); return;
    }
  }

  /** A level's text (\leveltext: its length, then its characters, a number's place one of \'00 to \'08), as "%1." */
  private endLevelText(): void {
    const lv = this.curLevels[this.curLevels.length - 1];
    if (!lv || this.listMode !== 'list') return;
    let rest = this.levelText.slice(1);
    if (rest.endsWith(';')) rest = rest.slice(0, -1);
    let text = '';
    for (const ch of rest) text += ch.charCodeAt(0) < 9 ? `%${ch.charCodeAt(0) + 1}` : ch;
    Object.assign(lv, wordsLevel(lv.nfc, text, this.curLevels.length - 1));
  }

  /** The level a paragraph's \lsN and \ilvlN name, with the list's levels. */
  private listLevelOf(ls: number, ilvl: number): { nfc: number; level: LevelDef; levels: LevelDef[]; listId: number; start: number; restart: boolean } | null {
    const over = this.overrides.get(ls);
    const levels = over ? this.lists.get(over.id) : undefined;
    const at = Math.min(ilvl, (levels?.length ?? 1) - 1);
    const level = levels?.[at];
    return over && levels && level ? { nfc: level.nfc, level, levels, listId: over.id, start: over.starts.get(at) ?? level.start, restart: over.starts.size > 0 } : null;
  }

  /** The numbering scheme of ours (the library's, or a list's own) with a list's formats and texts, or none for the usual 1. a. i. */
  private schemeOf(levels: LevelDef[]): string | undefined {
    if (this.schemeCache.has(levels)) return this.schemeCache.get(levels);
    const mine = LIST_SCHEMES[0].levels.map((d, i) => {
      const l = levels[i];
      return l && NFC_FORMAT[l.nfc] ? { fmt: NFC_FORMAT[l.nfc], text: l.text || d.text } : d;
    });
    // (a level of bullets, or one the list leaves out, says nothing of the scheme of numbers that show the levels above them: 1.1.1 under two of bullets is the legal one's)
    const silent = (i: number) => !levels[i] || levels[i].nfc === 23 || levels[i].nfc === 255;
    // (nine levels, as Word's: a damaged file's further ones say nothing)
    const showsAbove = levels.slice(0, 9).some((l, i) => !silent(i) && i > 0 && Array.from({ length: Math.min(i, 9) }, (_, k) => `%${k + 1}`).some((t) => l.text.includes(t)));
    const known = LIST_SCHEMES.find((sc) => sc.levels.every((d, i) => (showsAbove && silent(i)) || (d.fmt === mine[i].fmt && d.text === mine[i].text)));
    const id = known ? known.id || undefined : ownSchemeId(mine.map((l, i) => (silent(i) ? undefined : l))) ?? undefined;
    this.schemeCache.set(levels, id);
    return id;
  }

  /** The line spacing \\slN and \\slmultN give, whichever came first (each holds until \\pard or its next): a multiple of single spacing, or points, exact when negative; none for 0. */
  private lineSpacing(): void {
    const { sl, slmult } = this.ps;
    // (\\slmultN alone: nothing said about the spacing)
    if (sl === undefined) return;
    const pt = linePoints(Math.abs(sl) / TWIP) ?? 0;
    this.ps.line = pt && slmult ? Math.round((pt * TWIP / 240) * 100) / 100 : undefined;
    this.ps.linePt = pt && !slmult ? pt : undefined;
    this.ps.lineRule = pt && !slmult ? (sl < 0 ? 'exact' : 'atLeast') : undefined;
  }

  /** A word inside a shape's group (RTF 1.9.1, Drawing Object Properties: \shpleft, \shpwr...): its place and its text. */
  private shapeWord(w: string, n: number | null): void {
    const sh = this.shape;
    if (!sh) return;
    switch (w) {
      case 'shpleft': sh.l = n ?? 0; return;
      case 'shptop': sh.t = n ?? 0; return;
      case 'shpright': sh.r = n ?? 0; return;
      case 'shpbottom': sh.b = n ?? 0; return;
      case 'shpbxpage': sh.xFrom = 'page'; return;
      case 'shpbxmargin': case 'shpbxcolumn': sh.xFrom = 'margin'; return;
      case 'shpbypage': sh.yFrom = 'page'; return;
      case 'shpbymargin': sh.yFrom = 'margin'; return;
      case 'shpbypara': sh.yFrom = 'para'; return;
      case 'shpwr': sh.wr = n ?? 2; return;
      case 'shpfblwtxt': sh.behind = n === 1; return;
      case 'sp': this.st.dest = 'sp'; this.spName = ''; this.spValue = ''; return;
      // its result, written with \* or without (RTF 1.9.1, Drawing Objects: {\shprslt ...}), as groupOpened reads it
      case 'shprslt': this.st.dest = sh.hadText ? 'skip' : 'text'; return;
      case 'shptxt':
        sh.hadText = true;
        if (this.notes.length >= MAX_NOTE_NESTING) { this.warnings.add(DEEP_NOTES_NOTE); this.st.dest = 'text'; return; }
        this.notes.push({ runs: [], depth: this.stack.length, end: false, ps: clonePs(this.ps), soft: this.soft, box: true, paras: [], marks: this.marks, body: this.leaveBody() });
        this.marks = [];
        // (the box's own paragraphs: nothing carried in from the one the shape is in)
        this.ps = {};
        this.soft = false;
        // (nor a tracked change round the shape, which is the box's own)
        this.st.deleted = undefined; this.st.revised = undefined;
        this.st.dest = 'text';
        return;
      case 'bin': this.skipBin(n); return;
      case 'uc': this.st.uc = n ?? 1; return;
      case 'u': this.skipFallback(this.st.uc); return;
    }
  }

  /** The shape property just read: a picture's cropping (cropFromLeft..., in 65536ths of its size; a negative one, a border, is read as none). */
  private endShapeProperty(): void {
    const name = this.spName.trim(), v = Number(this.spValue.trim());
    const sh = this.shape;
    if (!sh || !SHAPE_PROPS.has(name) || !Number.isFinite(v)) return;
    if (name === 'rotation') { sh.rot = v; return; }
    if (name === 'fFlipH') { sh.flipH = v !== 0; return; }
    if (name === 'fFlipV') { sh.flipV = v !== 0; return; }
    if (name === 'fHidden') { sh.hidden = v !== 0; return; }
    const side = ({ cropFromLeft: 'l', cropFromTop: 't', cropFromRight: 'r', cropFromBottom: 'b' } as const)[name as 'cropFromLeft'];
    (sh.crop ??= {})[side] = Math.max(0, v / 65536);
  }

  /** The picture just read, put in the text. `ofShape`: the one a shape's properties hold. */
  private endPicture(ofShape = false): void {
    const p = this.pict;
    this.pict = null;
    if (!p) return;
    const older = 'Pictures in RTF\'s older picture formats (metafiles, bitmaps) were left out.';
    if (!p.type || p.type === 'other') { this.warnings.add(older); return; }
    const tail = p.hex ? hexBytes(p.hex) : null;
    const parts = tail ? [...p.bins, tail] : p.bins;
    let bytes: Uint8Array | null = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
    let at = 0;
    for (const part of parts) { bytes.set(part, at); at += part.length; }
    if (!bytes.length) return;
    let type = p.type;
    // (a metafile's \\picwN and \\pichN are hundredths of a millimeter, RTF 1.9.1, Pictures, not pixels)
    const meta = type === 'emf' || type === 'wmf', unit = meta ? 72 / 2540 : 0.75;
    let px = p.w && p.h ? { w: p.w, h: p.h } : undefined;
    if (meta) {
      // (a Windows metafile that holds an enhanced one, or a bitmap alone, is read as that; any other is kept as it is)
      const emf = type === 'wmf' ? emfInWmf(bytes) : bytes;
      // (a bitmap drawn whole on the page is worked out as the picture, as CDXML's are, but what
      // every such picture of the file takes is kept to one budget: 6 bytes a pixel read, about
      // what it takes while it is worked out, so a file of many large ones can't hold the window
      // for a minute. Past it, those pictures are left out and said once.)
      let large = false;
      const dib = type === 'wmf' && !emf
        ? dibInWmf(bytes, Math.min(50e6, Math.max(0, this.wmfBudget.left) / 6), (pixels) => { this.wmfBudget.left -= pixels * 6; }, () => { large = true; this.warnings.add(WMF_LARGE_NOTE); })
        : null;
      const got = emf && pictureMime('', emf) === 'image/x-emf' ? { bytes: emf, type: 'image/x-emf' } : dib && bmpOfDib(dib);
      const file = got || type !== 'wmf' ? null : wmfFile(bytes, p.goalW ?? (p.w ?? 100) * unit, p.goalH ?? (p.h ?? 100) * unit);
      if (got) { ({ bytes, type } = got); px = imageSize(bytes, type) ?? undefined; }
      else if (file) { if (!large) this.warnings.add(WMF_NOTE); bytes = file; type = 'image/x-wmf'; px = undefined; }
      else { this.warnings.add(older); return; }
    } else if (type === 'dib' || type === 'ddb') {
      const dib = type === 'ddb' ? dibOfDdb(bytes, p) : bytes;
      const bmp = dib && bmpOfDib(dib);
      if (!bmp) { this.warnings.add(older); return; }
      ({ bytes, type } = bmp);
    }
    const src = dataUrl(bytes, type);
    // its own size (\picwgoal, \pichgoal: the size before cropping or scaling, as [MS-DOC] 2.9.193 PICMID's dxaGoal, which
    // they are written from), less what is cropped off each side, then scaled (\picscalex, \picscaley): what the page shows
    const fullW = p.goalW ?? (p.w ? p.w * unit : (px?.w ?? 100) * 0.75), fullH = p.goalH ?? (p.h ? p.h * unit : (px?.h ?? 100) * 0.75);
    // (a floating picture's cropping may be its shape's instead, cropFromLeft...: read when the picture has none of its own)
    const own = p.cropL || p.cropT || p.cropR || p.cropB, sc = this.shape?.crop;
    const crop = !own && sc ? { l: sc.l ?? 0, t: sc.t ?? 0, r: sc.r ?? 0, b: sc.b ?? 0 }
      : fullW > 0 && fullH > 0 ? { l: (p.cropL ?? 0) / fullW, t: (p.cropT ?? 0) / fullH, r: (p.cropR ?? 0) / fullW, b: (p.cropB ?? 0) / fullH } : NO_CROP;
    // (a crop that leaves next to nothing, as only a damaged file has, is read as none, as docx-read.ts does)
    const cut = cuts(crop) && cropKeeps(crop.l, crop.r) && cropKeeps(crop.t, crop.b);
    const w = fullW * (cut ? 1 - crop.l - crop.r : 1) * (p.scaleX ?? 1), h = fullH * (cut ? 1 - crop.t - crop.b : 1) * (p.scaleY ?? 1);
    const r4 = (v: number) => Math.round(v * 10000) / 10000;
    const o: Extract<DocObject, { kind: 'picture' }> = { kind: 'picture', src, w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100, ...(px ? { px } : {}), ...(cut ? { crop: { l: r4(crop.l), t: r4(crop.t), r: r4(crop.r), b: r4(crop.b) } } : {}) };
    const sh = this.shape;
    // (as large as its shape, up to the most a picture is read as; half a turn leaves the box as it is; one turned by another angle keeps its own size, as its shape's box is the turned one's)
    if (ofShape && sh && !(((sh.rot ?? 0) / 65536) % 180) && sh.r > sh.l && sh.b > sh.t) { o.w = Math.round((Math.min(sh.r - sh.l, 31680) / TWIP) * 100) / 100; o.h = Math.round((Math.min(sh.b - sh.t, 31680) / TWIP) * 100) / 100; }
    // (a quarter turn: the shape's box is that of the picture turned)
    if (ofShape && sh?.rot && (sh.rot / 65536) % 180 && !((sh.rot / 65536) % 90) && sh.r > sh.l && sh.b > sh.t) { o.w = Math.round((Math.min(sh.b - sh.t, 31680) / TWIP) * 100) / 100; o.h = Math.round((Math.min(sh.r - sh.l, 31680) / TWIP) * 100) / 100; }
    // (its shape's turn, in 65536ths of a degree, and flips: the picture its properties hold is as it was before them, one read as the shape's result is not)
    if (ofShape && sh) {
      const rot = Math.round(((((sh.rot ?? 0) / 65536) % 360 + 360) % 360) * 100) / 100;
      if (rot && rot < 360) o.rot = rot;
      if (sh.flipH) o.flipH = true;
      if (sh.flipV) o.flipV = true;
    }
    if (sh) sh.shown = true;
    this.place(o, this.outerLook());
  }

  /** An object in the text where it is read: in the note or text box being read, else the table cell, else the body. */
  private place(o: DocObject, look: rt.RunStyle): void {
    this.splitRef();
    this.showed(o.kind === 'picture');
    if (o.kind === 'seq') { for (const name of this.openCaptions) this.captionRefs.number(name, o); this.openCaptions.clear(); this.endSeq = o; }
    const outer = this.hfCell() ? null : this.note;
    if (outer) { this.flushHfTable(); outer.runs.push({ ...look, obj: this.b.reserve(o), text: '￼' }); return; }
    if (this.ps.intbl) { this.cell.runs.push({ ...look, obj: this.b.reserve(o), text: '￼' }); return; }
    this.flushTable();
    this.leaveList();
    this.b.object(o, look);
  }

  /** A text box (the text of a shape, \shptxt) at its place in the text. */
  /** A paragraph of a note, text box or header with the bookmarks read in it. */
  private withOwnMarks(p: ParaStyle): ParaStyle { return this.marks.length ? { ...p, marks: this.marks } : p; }

  /** The paragraphs of a note, text box, header or footer that ends with a \\par, with the bookmarks after it on the last. */
  private withLateMarks(paras: ParaStyle[]): ParaStyle[] {
    const last = paras[paras.length - 1];
    return this.marks.length && last ? [...paras.slice(0, -1), { ...last, marks: [...(last.marks ?? []), ...this.marks] }] : paras;
  }

  private endBox(): void {
    const n = this.notes.pop()!;
    this.returnBody(n);
    let runs = rt.normalizeRuns(n.runs);
    let text = rt.plainText(runs);
    let paras = [...n.paras];
    // (text after the last \par is a paragraph too)
    if (endsPara(runs, text)) { runs = rt.sliceRuns(runs, 0, text.length - 1); paras = this.withLateMarks(paras); }
    else paras.push(this.withOwnMarks(this.paraStyle(this.countIn(n))));
    text = rt.plainText(runs);
    this.ps = n.ps;
    this.soft = n.soft;
    this.marks = n.marks ?? [];
    const sh = this.shape;
    const count = paraCount(text);
    // (a box's paragraphs are left aligned unless they say more)
    const clean = withListed(fitParas(paras, count), n.listed).map((p) => Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== undefined && v !== false && !(k === 'align' && v === 'left'))) as ParaStyle);
    const float: Float = {
      wrap: !sh || sh.wr === 2 || sh.wr === 4 || sh.wr === 5 ? 'square' : sh.wr === 1 ? 'topBottom' : sh.behind ? 'behind' : 'front',
      x: sh ? boxLen(sh.l / TWIP, -BOX_MAX, 0) : 0, y: sh ? boxLen(sh.t / TWIP, -BOX_MAX, 0) : 0,
      ...(sh?.xFrom === 'page' ? { xFrom: 'page' as const } : {}),
      ...(sh?.yFrom === 'page' || sh?.yFrom === 'margin' ? { yFrom: sh.yFrom } : {}),
    };
    const o: DocObject = { kind: 'textbox', runs: runs.length ? runs : [{ ...this.look(), text: '' }], w: sh && sh.r > sh.l ? boxLen(Math.round((sh.r - sh.l) / TWIP * 100) / 100, 1, 144) : 144, ...(sh && sh.b > sh.t ? { h: boxLen(Math.round((sh.b - sh.t) / TWIP * 100) / 100, 1, 72) } : {}), float, ...(clean.some((p) => Object.keys(p).length) ? { paras: clean } : {}) };
    this.place(o, this.outerLook());
  }

  /** A page number or number-of-pages field in the header or footer being read. */
  private pageField(code: 'page' | 'numpages', instr?: string): void {
    const id = this.b.reserve({ kind: 'field', code, ...(instr ? { instr } : {}) } satisfies FieldObj);
    if (this.hfCell()) this.cell.runs.push({ ...this.look(), obj: id, text: '￼' });
    else { this.flushHfTable(); this.note?.runs.push({ ...this.look(), obj: id, text: '￼' }); }
    if (code === 'page' && !instr) this.pageFields.add(id);
  }

  /** A header or footer read: its paragraphs, kept for the document's (the first of each kind). */
  private endHf(): void {
    // (a header or footer that ends inside a table's row or cell, with no \\cell or \\row, keeps that cell as the last row of its table)
    if (this.cellHasContent() || this.row.length) { if (!this.cellHasContent()) this.cell = { runs: [], paras: [] }; this.endRow(); }
    this.flushHfTable();
    // (a cell of only a paragraph break is not carried into the body's next table, and the header's rows are not the body's)
    this.cell = { runs: [], paras: [] };
    this.ps.intbl = undefined;
    const n = this.notes.pop()!;
    this.returnBody(n);
    if (n.heldMarks) { this.xe = n.heldMarks.xe; this.ta = n.heldMarks.ta; }
    let runs = rt.normalizeRuns(n.runs);
    const text = rt.plainText(runs);
    let paras = [...n.paras];
    // (text after the last \par is a paragraph too)
    if (endsPara(runs, text)) { runs = rt.sliceRuns(runs, 0, text.length - 1); paras = this.withLateMarks(paras); }
    else paras.push(this.withOwnMarks(this.paraStyle(this.countIn(n))));
    this.ps = n.ps;
    this.soft = n.soft;
    this.marks = n.marks ?? [];
    const clean = fitParas(paras, paraCount(rt.plainText(runs))).map((p) => Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== undefined && v !== false && k !== 'soft')) as ParaStyle);
    if (!this.sec.hfs.has(n.hf!)) this.sec.hfs.set(n.hf!, { runs: runs.length ? runs : [{ ...this.look(), text: '' }], ...(clean.some((p) => Object.keys(p).length) ? { paras: clean } : {}) });
  }

  /**
   * A header or footer as plain text (left, centre and right, and where its page number is), as
   * docx-read reads Word's: one line of unformatted text in Normal's font, all at Normal's size or
   * all at 10 pt (as saved here), and the same size as those read before it (`size1`), its parts at the paragraph's alignment and after each tab, at most one
   * page number, at the end of its part after its prefix ("S" for S1), and no blank paragraph
   * above it (or below it, in a footer). Null when it is more, and is kept as its paragraphs.
   */
  private plainHf(b: HfBody, footer: boolean, size1: OneSize): { zones: [string, string, string]; page: { zone: number; prefix: string } | null } | null {
    // (read once for each: thousands of sections can go on with the same one)
    const known = this.plainHfs[footer ? 1 : 0];
    let got = known.get(b);
    if (got === undefined) known.set(b, (got = this.readPlainHf(b, footer)));
    if (!got || !size1.takes(got.full)) return null;
    return { zones: [...got.zones], page: got.page && { ...got.page } };
  }
  private onlyWithoutNumber = withoutNumberOnce();
  private plainHfs = [new WeakMap<HfBody, PlainHf | null>(), new WeakMap<HfBody, PlainHf | null>()];
  private readPlainHf(b: HfBody, footer: boolean): PlainHf | null {
    // how the three places' text is shown, as docx-read has Word's: in Normal's font, at 10 pt at most (as saved here) or all at Normal's size
    const normalFont = this.fonts.get(this.normalFont ?? this.defaultFont) || 'Times New Roman', normalSize = this.normalSize ?? 12;
    const mine = new OneSize();
    const texts: [string, string, string] = ['', '', ''];
    let page: { zone: number; prefix: string } | null = null;
    // (as docx-read: one line of text; a blank paragraph above it moves it down, and in a footer one below lifts it up, so those stay as they are)
    let lines = 0, blankAbove = 0, blankBelow = 0, texted = false;
    const runsOf = splitParagraphs(b.runs);
    for (let p = 0; p < runsOf.length; p++) {
      const ps = b.paras?.[p] ?? {};
      for (const [k, v] of Object.entries(ps)) {
        if (k === 'align' || k === 'style') continue;
        if (k === 'tabs' && (v as TabStop[]).every((tb) => (tb.kind === 'center' || tb.kind === 'right') && !tb.leader)) continue;
        if ((k === 'spaceBefore' || k === 'spaceAfter' || k === 'indent' || k === 'firstLine' || k === 'indentRight') && v === 0) continue;
        if (k === 'line' && v === 1) continue;
        return null;
      }
      let zone = ps.align === 'center' ? 1 : ps.align === 'right' ? 2 : 0;
      const own: [string, string, string] = ['', '', ''];
      let field = false;
      for (const r of runsOf[p]) {
        // (a tracked insertion or deletion keeps its paragraphs, so Accept and Reject still see it)
        if (r.rev || r.bold || r.italic || r.underline || r.strike || r.sub || r.sup || r.smallCaps || r.allCaps || r.highlight || r.link || (r.color && r.color !== '#000000')) return null;
        if (r.obj !== undefined) {
          if (!this.pageFields.has(r.obj) || page) return null;
          field = true;
          const m = /(\S*)$/.exec(own[zone]);
          page = { zone, prefix: m ? m[1] : '' };
          own[zone] = own[zone].slice(0, own[zone].length - page.prefix.length);
          continue;
        }
        // (text in another font or size than the three places show)
        if (r.text.trim()) {
          const full = sizeKind(r.size ?? 12, normalSize);
          if ((r.font ?? normalFont) !== normalFont || full === null || !mine.takes(full)) return null;
        }
        for (const ch of r.text) {
          if (ch === '\t') { zone++; if (zone > 2) return null; continue; }
          // (text after the page number in its part)
          if (page?.zone === zone && ch.trim()) return null;
          own[zone] += ch;
        }
      }
      if (own.some((x) => x.trim())) { lines++; texted = true; blankBelow = 0; } else if (!field) { if (texted) blankBelow++; else blankAbove++; } else { texted = true; blankBelow = 0; }
      own.forEach((x, i) => { if (x.trim()) texts[i] = x; });
    }
    if (lines > 1 || (texted && blankAbove > 0) || (texted && blankBelow > 0 && footer)) return null;
    return { zones: texts.map((x) => x.trim()) as [string, string, string], page, full: mine.full };
  }


  /**
   * The document's header and footer from those read, as docx-read makes Word's: plain ones as
   * their parts and the page number's place, others as their paragraphs; the first page's when
   * the section has Different First Page (\titlepg), even pages' when the document has Different
   * Odd & Even Pages (\facingp). A file with none has no page numbers either (as docx-read reads
   * Word's): not this program's own, which would show on each page and be written in the file's next save.
   */
  private headerFooter(sec: SectState): HeaderFooter {
    const got = sec.hfs;
    const hf = defaultHeaderFooter();
    hf.numbers = 'none';
    // (0 too: the first page number can be 0, as Format Page Numbers allows)
    if (sec.pgnStart !== undefined && sec.pgnStart >= 0 && sec.pgnStart < 1e6) hf.start = Math.round(sec.pgnStart);
    const bodies: NonNullable<HeaderFooter['bodies']> = {};
    const first: HfZones = { header: ['', '', ''], footer: ['', '', ''] }, even: HfZones = { header: ['', '', ''], footer: ['', '', ''] };
    let firstUsed = false, evenUsed = false, numberedFirst = false;
    /** First page headers and footers the same as the other pages' but for the number, and the kinds with something else in it. */
    const unnumbered: ['firstHeader' | 'firstFooter', HfBody][] = [], ownFirst = new Set<'header' | 'footer'>();
    // (a later section whose even pages have the same header and footer as its others has no even ones of its own: how a section
    // without Different Odd & Even Pages is written in a document where another has it, as docx-read reads Word's)
    const same = (a?: HfBody, b?: HfBody) => (!a || bodyEmpty(a) ? !b || bodyEmpty(b) : !!b && this.hfPrint(a) === this.hfPrint(b));
    // (the first section too, where a later one does have even ones: alone, or with sections all alike, it is the setting itself, on)
    const evenAs = (of: SectState['hfs']) => same(of.get('header'), of.get('evenHeader')) && same(of.get('footer'), of.get('evenFooter'));
    const evens = this.facing && !(evenAs(got) && (sec !== this.first || this.later.some((s) => !evenAs(s.hfs))));
    const size1 = new OneSize();
    const places = ['left', 'center', 'right'] as const;
    for (const kind of ['header', 'footer'] as const) {
      const Kind = kind === 'header' ? 'Header' : 'Footer';
      // (an even pages' one alone, without Different Odd & Even Pages, is every page's)
      const b = got.get(kind) ?? (this.facing ? undefined : got.get(`even${Kind}`));
      let page: { zone: number; prefix: string } | null = null;
      if (b) {
        const p = this.plainHf(b, kind === 'footer', size1);
        // (one page number shows in a plain header or footer: a second one keeps its paragraphs)
        if (p && !(p.page && hf.numbers !== 'none')) {
          hf[kind] = p.zones;
          if (p.page) { hf.numbers = `${kind}-${places[p.page.zone]}` as NumberPlace; hf.prefix = p.page.prefix; page = p.page; }
        } else bodies[kind] = b;
      }
      const fb = got.get(`first${Kind}`);
      // (Different First Page without the first page's own header or footer, or with a blank one,
      // where the other pages have one: a blank one there, as Word shows it)
      if (sec.titlePg && b && !bodyEmpty(b)) firstUsed = true;
      // (kept without Different First Page too, as docx-read does: a section linked to this one may show it)
      if (fb) {
        const b0 = bodies[kind];
        const alike = !!sec.titlePg && !!b0 && this.onlyWithoutNumber(fb, b0, this.b.objects);
        const p = alike ? null : this.plainHf(fb, kind === 'footer', size1);
        if (alike) unnumbered.push([`first${Kind}`, fb]);
        else if (p && (!p.page || (page && p.page.zone === page.zone && p.page.prefix === page.prefix))) {
          first[kind] = p.zones;
          if (p.page) numberedFirst = true;
          if (p.zones.some((z) => z)) { firstUsed = true; ownFirst.add(kind); }
        } else if (!bodyEmpty(fb)) { ownFirst.add(kind); bodies[`first${Kind}`] = fb; firstUsed = true; }
      }
      const eb = evens ? got.get(`even${Kind}`) : undefined;
      if (eb) {
        evenUsed = true;
        const p = this.plainHf(eb, kind === 'footer', size1);
        // (plain, with the page number, if any, on the other side from odd pages')
        const mirrored = !!p && ((!p.page && !page) || (!!p.page && !!page && p.page.zone === 2 - page.zone && p.page.prefix === page.prefix));
        if (p && mirrored) even[kind] = p.zones;
        else bodies[`even${Kind}`] = eb;
      } else if (evens && b && !bodyEmpty(b)) {
        // (none in the file, nor in the sections before: even pages are blank there, as docx-read reads Word's)
        evenUsed = true;
        if (page) bodies[`even${Kind}`] = { runs: [{ text: '' }] };
      }
    }
    if (sec.titlePg && hf.numbers !== 'none' && !numberedFirst) hf.onFirst = false;
    // a first page of its own, unless it is the others' without the number
    // (only where the other pages have a number to leave off: with none, it is a first page of its own, as docx-read reads it)
    const others = (kind: 'header' | 'footer', key: 'firstHeader' | 'firstFooter') => unnumbered.some(([k]) => k === key) || (!bodies[key] && !bodies[kind] && first[kind].join('\u0000') === hf[kind].join('\u0000'));
    const sameAsOthers = hf.numbers !== 'none' && others('header', 'firstHeader') && others('footer', 'firstFooter');
    if (sec.titlePg && firstUsed && !sameAsOthers) { hf.firstPage = true; hf.first = first; hf.onFirst = numberedFirst; for (const [key, b] of unnumbered) bodies[key] = b; }
    else if (!sec.titlePg && ownFirst.size) hf.first = first;
    if (evenUsed) { hf.oddEven = true; hf.even = even; }
    if (size1.full) hf.fullSize = true;
    if (Object.keys(bodies).length) hf.bodies = bodies;
    return hf;
  }

  /** A note's number (\\chftn) has just been read, with no text after it. */
  private numberMet = false;

  /**
   * A note's own mark (Custom mark), which RTF has as plain superscript text both before the note and at
   * its start, where a numbered one has \\chftn: it is taken out of the text before the note. '' for none.
   */
  private ownMark(runs: TextRun[], intbl: boolean): string {
    let own = '';
    for (const r of runs) {
      // (up to the space after it: text raised after that, a mass number's ¹³, is the note's own)
      if (r.obj !== undefined || (!r.sup && (r.text.trim() || own.trim()))) break;
      own += r.text;
    }
    own = own.trim();
    if (!own || own.length > MOST_MARK || own.includes('\n')) return '';
    const outer = this.hfCell() ? null : this.note;
    const into = outer ? outer.runs : intbl ? this.cell.runs : null;
    const before = into ?? this.b.lastRuns;
    let text = '';
    for (let i = before.length - 1; i >= 0 && text.trimEnd().length < own.length; i--) {
      const r = before[i];
      if (r.obj !== undefined || r.text.endsWith('\n') || (r.text.trim() && !r.sup)) break;
      text = r.text + text;
    }
    if (!text.trimEnd().endsWith(own)) return '';
    const cut = own.length + text.length - text.trimEnd().length;
    if (into) cutRunsEnd(into, cut); else this.b.cutEnd(cut);
    if (own.length > MAX_NOTE_MARK) this.warnings.add(LONG_MARK_NOTE);
    return own;
  }

  /** What a header or footer holds, its objects by what they are and not their numbers, to tell two apart. */
  private hfPrint(b: HfBody): string {
    // (once for each: thousands of sections can go on with the same one)
    const known = this.hfPrints.get(b);
    if (known !== undefined) return known;
    const print = JSON.stringify([rt.normalizeRuns(b.runs), b.paras ?? []], (k, v) => (k === 'obj' && typeof v === 'number' ? this.b.objects[v] ?? v : v));
    this.hfPrints.set(b, print);
    return print;
  }
  private hfPrints = new WeakMap<HfBody, string>();

  private endNote(): void {
    if (this.note!.hf) { this.endHf(); return; }
    if (this.note!.box) { this.endBox(); return; }
    const n = this.notes.pop()!;
    this.returnBody(n);
    // the note's own mark at its start is shown by the note, not typed in it
    let runs = rt.normalizeRuns(n.runs);
    // (all of a long mark goes from the note's start, though only its first characters are kept as the mark)
    const whole = n.numbered ? '' : this.ownMark(runs, !!n.ps.intbl), mark = whole.length > MAX_NOTE_MARK ? shortMark(whole) : whole;
    if (whole) runs = rt.sliceRuns(runs, rt.plainText(runs).indexOf(whole) + whole.length, rt.plainText(runs).length);
    let text = rt.plainText(runs);
    // (text after the last \par is a paragraph too)
    const all = endsPara(runs, text) ? this.withLateMarks(n.paras) : [...n.paras, this.withOwnMarks(this.paraStyle(this.countIn(n)))];
    // the text's paragraph goes on as it was before the note
    this.ps = n.ps;
    this.soft = n.soft;
    this.marks = n.marks ?? [];
    // (the space after the mark, and blank paragraphs, but for one that is a tracked change)
    const start = text.slice(0, Math.min(/^\s*/.exec(text)![0].length, trackedEnd(runs))), lead = start.length;
    runs = rt.sliceRuns(runs, lead, text.length);
    text = rt.plainText(runs);
    if (endsPara(runs, text)) runs = rt.sliceRuns(runs, 0, text.length - 1);
    const count = paraCount(rt.plainText(runs)), from = start.split('\n').length - 1;
    // (the blank paragraphs at its start are cut, so its first is the one after them; one in a note has no style or page of its own)
    const paras = all.slice(from, from + count).map((p, k) => {
      const { style: _s, pageBreak: _p, ...rest } = p;
      if (!k) delete rest.soft;
      return Object.fromEntries(Object.entries(rest).filter(([key, v]) => v !== undefined && v !== false && !(key === 'align' && v === 'left'))) as ParaStyle;
    });
    const o: DocObject = { kind: 'note', runs: runs.length ? runs : [{ ...this.look(), text: '' }], paras: withListed(fitParas(paras, count), n.listed, from), ...(n.end ? { end: true } : {}), ...(mark ? { mark } : {}) };
    this.place(o, { ...this.outerLook(), sup: undefined });
  }

  private endCell(): void {
    this.splitRef();
    const before = this.cell.runs, end = before[before.length - 1];
    const last = this.cellParaStyle(!end || !endsPara(before, end.text));
    if (this.maybe) { this.maybe.raw.push({ ...this.cell, tail: last }); this.maybe.cells++; }
    this.row.push(finishCell(this.cell, last));
    this.cell = { runs: [], paras: [] };
    this.soft = false;
  }

  private endRow(rev?: string): void {
    // (a last cell with no \\cell: one with only a bookmark or index entry too, or that would go on to the paragraph after the table)
    if (this.cell.runs.length || ((this.marks.length || this.xe.length || this.ta.length) && this.row.length < (this.def?.cells?.length ?? 0))) this.endCell();
    this.rows.push({ cells: this.row, def: this.def, rev });
    this.row = [];
    // (the row is over in the groups round this one too: a \\row in a group of its own, {\\row}, ends it there)
    this.ps.intbl = undefined;
    this.pardBegun = false;
    this.pardAfterRow = true;
    this.pardRowSeen = false;
    // (only those saved in a cell: each row's end costs no more however deep the groups are)
    this.clearSavedIntbl();
  }

  /** No paragraph state saved in a group (to come back at its end) is in a table cell any more. */
  private clearSavedIntbl(): void {
    for (const k of this.intblAt) { const p = this.psStack[k]; if (p) p.intbl = undefined; }
    this.intblAt.length = 0;
  }

  /** Where the last look ahead for a \\trowd ended with none found (so a header that begins inside that stretch has none either). */
  private noRowIn: { from: number; to: number } | null = null;

  /** What the look aheads may still go through in all. */
  private lookWork: { left: number };

  /**
   * Whether a \\trowd comes before the group being read ends (a header's cells may be written before the row they are
   * in). \\binN data and nested destinations (a text box's table, \\*) are not looked into, as the reader itself skips
   * them, and a stretch already looked over with none found is not looked over again.
   */
  private rowAheadInGroup(): boolean {
    const s = this.src;
    const at = this.noRowIn;
    if (at && this.i >= at.from && this.i < at.to) return false;
    // (nor an embedded object's own content: a table in its picture's text is not the header's row)
    const r = rowAheadIn(s, this.i, this.lookWork, PAST);
    if (r.found) return true;
    this.noRowIn = { from: this.i, to: Math.min(s.length, r.end) + 1 };
    return false;
  }

  /** In a header's or footer's table cell (\\intbl in \\header...): its text is the cell's. */
  private hfCell(): boolean {
    return !!this.note?.hf && !!this.ps.intbl;
  }

  /** A table read in a header or footer, ended: a paragraph of the header's of its own, as in the body. */
  private flushHfTable(keepRow = false): void {
    const n = this.note;
    if (!n?.hf) return;
    // (a row whose last cell has ended with no \\row is over where content begins; an empty paragraph between its cells leaves it open)
    if (this.row.length && !this.ps.intbl && !keepRow) this.endRow();
    if (!this.rows.length) return;
    const rev = this.tableRev(), table = this.takeTable();
    // (the small paragraph between this table and the one before only kept them apart)
    if (n.gapEnd === n.runs.length) { n.runs.pop(); n.paras.pop(); }
    n.runs.push({ obj: this.b.reserve({ kind: 'table', table }), text: '￼', ...(rev ? { rev } : {}) }, { text: '\n' });
    n.paras.push({});
    n.tableEnd = n.runs.length;
  }

  private flushTable(): void {
    this.settleMaybe();
    // (a row whose last cell has ended with no \\row is over where something else begins)
    if (this.row.length) this.endRow();
    if (!this.rows.length) { this.putHeld(); return; }
    this.leaveList();
    const rev = this.tableRev(), table = this.takeTable();
    // (the small paragraph between this table and the one before only kept them apart: not one a section starts after)
    if (this.gapEnd === this.b.paraCount && !this.b.hasText && !(this.laterSect && this.sec.at === this.b.paraCount)) this.b.dropPara();
    this.b.table({ kind: 'table', table }, takePageBreak(table), rev ? { rev } : {});
    this.tableEnd = this.b.paraCount;
    this.putHeld();
    // (the table is over: a \\intbl after it is a cell only when a \\cell and a \\row follow: see settleMaybe)
    this.rowDefined = false;
  }

  /** The empty paragraphs that stood between a row's cells, after the table they were in. */
  private putHeld(): void {
    const held = this.held;
    this.held = [];
    for (const p of held) this.b.endPara(p);
    // (a line break read among them does not make the paragraph after the table a line of one before it)
    if (held.length) this.soft = false;
  }

  /**
   * The tracked change of the table read so far: its first row's when every row is deleted, or every row inserted (a table here is
   * deleted or inserted whole, as docx-read.ts reads Word's). Its text marked with the same change is so with the table, and has no mark of its own.
   */
  private tableRev(): string | undefined {
    const first = parseRev(this.rows[0]?.rev);
    if (!first || !this.rows.every((r) => parseRev(r.rev)?.kind === first.kind)) return undefined;
    // (the mark on a row's end can be one left on from text before the table: the cells' text is marked too where the table is)
    // (a picture or a note with no mark says so only where no text is marked: files saved here before had none on them)
    const inCells = this.rows.flatMap((row) => row.cells.flatMap((c) => c.runs));
    // (a non-breaking space typed alone in a cell is text of it: trim would take it for none)
    const textMarked = inCells.some((r) => r.rev && r.obj === undefined && /[^ \t\n\r]/.test(r.text));
    if (inCells.some((r) => !r.rev && (r.obj !== undefined ? !textMarked : /[^ \t\n\r]/.test(r.text)))) return undefined;
    // (a row another person put in or deleted keeps that person's mark on its text)
    // (a row put in and then deleted keeps its own mark too, for it goes when the deletion is rejected: the table's is then a row's that was there)
    const whole = this.rows.find((r) => !parseRev(r.rev)?.over)?.rev ?? this.rows[0].rev;
    for (const row of this.rows) {
      if (row.cells.some((c) => c.runs.some((r) => r.rev === whole))) row.cells = row.cells.map((c) => ({ ...c, runs: rt.normalizeRuns(c.runs.map((r) => { if (r.rev !== whole) return r; const { rev: _rev, ...rest } = r; return rest; })) }));
    }
    return whole;
  }

  /** The table read so far, ended. */
  private takeTable(): TableData {
    // (a table ends a list, as a paragraph that isn't an item does)
    this.body.shown.step({});
    const got = this.rows;
    this.rows = [];
    // (no wider than Word's 63 columns: every row is filled out to the widest, so one damaged row can't
    // make every row huge; a table saved here as wide as its columns, each set out in the file)
    const made = maxOf(got.map((r) => r.def.cellx.length));
    const most = tableColumnLimit(this.own, made);
    const plan = columnsOf(got, most);
    if (plan.n > most) this.warnings.add(wideTableNote(most));
    else if (plan.jagged) this.warnings.add(JAGGED_TABLE_NOTE);
    // (every row is filled out to the width, so a few bytes for each row's end could ask for any number of cells)
    const fit = new TableFit(this.tableCells);
    const cellsIn = (row: { cells: TableCell[]; def: RowDef }) => Math.max(row.cells.length, row.def.cells.length);
    const over = got.findIndex((row, r) => !fit.add(cellsIn(row) ? Math.min(most, plan.place(r, cellsIn(row) - 1).to) : 1, Math.min(most, row.cells.length)));
    if (over >= 0) got.length = over;
    const n = fit.end(over < 0 ? Math.min(most, plan.n) : 1);
    const cols = Array.from({ length: n }, (_, i) => plan.cols[i] ?? 72);
    const rows: TableCell[][] = got.map(() => Array.from({ length: n }, () => ({ runs: [{ text: '' }] })));
    // the cell of its row's definition that is at each place, and the places where one begins
    const defs: (CellDef | undefined)[][] = got.map(() => new Array<CellDef | undefined>(n));
    const spans: number[][] = got.map(() => new Array<number>(n).fill(0));
    got.forEach((row, r) => {
      const count = cellsIn(row);
      for (let k = 0; k < count; k++) {
        const { at, to } = fit.tight ? { at: k, to: k + 1 } : plan.place(r, k);
        if (at >= n) break;
        if (row.cells[k]) rows[r][at] = row.cells[k];
        spans[r][at] = Math.min(n, to) - at;
        for (let c = at; c < to && c < n; c++) defs[r][c] = row.def.cells[k];
      }
    });
    mergeCells(rows, defs, spans);
    // the leading heading rows (\\trhdr)
    let head = 0;
    while (head < got.length && got[head].def.head) head++;
    let table: TableData = { cols, rows, head, lines: 'none' };
    // each cell's shading, and where its text sits
    rows.forEach((row, r) => row.forEach((cell, c) => {
      const d = spans[r][c] ? defs[r][c] : undefined;
      if (!d || isCovered(table, r, c)) return;
      const fill = this.shading(d);
      if (d.textDir && d.textDir !== 'lrTbV' && cell.runs.some((x) => x.text)) this.warnings.add(TURNED_CELLS_NOTE);
      if (fill || d.valign || d.textDir) row[c] = { ...cell, ...(fill ? { fill } : {}), ...(d.valign ? { valign: d.valign } : {}), ...(d.textDir ? { textDir: d.textDir } : {}) };
    }));
    // (a new list of rows: the merges worked out for the one above are kept by it)
    table = { ...table, rows: [...rows] };
    return withLines(table, defs, got.map((r) => r.def.borders));
  }

  /** A cell's or paragraph's shading as one color: its background, with its pattern's color over it as far as the pattern says; none for automatic. */
  private shading(d: Pick<CellDef, 'back' | 'fore' | 'shade'>): string | undefined {
    const back = d.back ? this.colors[d.back] : undefined;
    const k = Math.min(1, Math.max(0, (d.shade ?? 0) / 10000));
    if (!k) return back;
    const over = (d.fore ? this.colors[d.fore] : undefined) ?? '#000000', under = back ?? '#ffffff';
    return `#${[1, 3, 5].map((i) => Math.round(parseInt(over.slice(i, i + 2), 16) * k + parseInt(under.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('')}`;
  }
}

/**
 * A table's columns from every row's cell edges, and the columns each cell stands over: Word writes a merged cell as one
 * wide cell (RTF 1.9.1, Table Definitions: \\cellxN is each cell's right edge), so cells are lined up by their edges, not
 * by their number. Edges of different rows a few points apart are one column's, farther apart where there would be more than
 * `most` columns; by number (`jagged`) when even that makes too many (a damaged file, whose text is kept).
 */
function columnsOf(rows: { cells: TableCell[]; def: RowDef }[], most: number): { cols: number[]; n: number; jagged?: boolean; place(r: number, k: number): { at: number; to: number } } {
  // each definition's edges, its left one first, and how many rows have it (Word's rows mostly share a few)
  const seen = new Map<RowDef, { xs: number[]; rows: number }>();
  for (const { def: d } of rows) {
    if (!d.cellx.length) continue;
    const had = seen.get(d);
    if (had) { had.rows++; continue; }
    let x = Number.isFinite(d.left) ? Math.min(BOX_MAX, Math.max(-BOX_MAX, d.left)) : 0;
    const xs = [x];
    for (const e of d.cellx) xs.push(x = e >= x + 0.05 ? Math.min(e, Math.max(1e6, x + 0.05)) : x + NO_WIDTH);
    seen.set(d, { xs, rows: 1 });
  }
  // every place an edge is at, the definitions that have it and the rows they are of
  const at = new Map<number, { defs: RowDef[]; rows: number }>();
  for (const [d, e] of seen) for (const x of e.xs) {
    const had = at.get(x);
    if (had) { had.defs.push(d); had.rows += e.rows; } else at.set(x, { defs: [d], rows: e.rows });
  }
  const all = [...at].sort((a, b) => a[0] - b[0]);
  const widest = maxOf(rows.map((r) => Math.max(r.cells.length, r.def.cellx.length)));
  const limit = Math.max(most, widest);
  const edges: number[] = [], colAt = new Map<number, number>();
  // bounded: `near` doubles from 6 to past the width of a page, 9 times
  for (let near = EDGE_NEAR; near === EDGE_NEAR || (edges.length - 1 > limit && near < 2000); near *= 2) {
    edges.length = 0;
    let from = 0, best = 0, within = new Set<RowDef>();
    for (const [x, e] of all) {
      // (two edges of one row are never one: a narrow column stays)
      if (!edges.length || x - from > near || e.defs.some((d) => within.has(d))) { edges.push(x); from = x; best = 0; within = new Set(); }
      // (the column's edge is where most of its rows have it)
      if (e.rows > best) { best = e.rows; edges[edges.length - 1] = x; }
      for (const d of e.defs) within.add(d);
      colAt.set(x, edges.length - 1);
    }
  }
  if (edges.length - 1 > limit) {
    const wide = rows.reduce((a, r) => (r.def.cellx.length > a.length ? r.def.cellx : a), [] as number[]);
    return { cols: wide.map((x, i) => Math.max(12, x - (i ? wide[i - 1] : 0))), n: widest, jagged: true, place: (_r, k) => ({ at: k, to: k + 1 }) };
  }
  // (cells past the last one its row defines stand in the next columns, one each; a row with no edges at all fills them from the first)
  const place = (r: number, k: number) => {
    const xs = seen.get(rows[r].def)?.xs ?? [];
    if (k < xs.length - 1) return { at: colAt.get(xs[k])!, to: colAt.get(xs[k + 1])! };
    const at = xs.length ? colAt.get(xs[xs.length - 1])! + k - (xs.length - 1) : k;
    return { at, to: at + 1 };
  };
  const n = Math.max(edges.length - 1, maxOf(rows.map((r, i) => (r.cells.length ? place(i, r.cells.length - 1).to : 0))));
  const cols = seen.size ? edges.slice(1).map((x, i) => Math.max(0.05, Math.round((x - edges[i]) * 100) / 100)) : Array.from({ length: n }, () => 100);
  return { cols, n, place };
}

/**
 * Merged cells as RTF marks them (RTF 1.9.1: \\clmgf starts cells merged across and \\clmrg goes on
 * with it; \\clvmgf starts cells merged down and \\clvmrg goes on with it), and wide cells over several
 * columns, as spans on the first cell. `spans`: how many columns each cell stands over, where it begins.
 */
function mergeCells(rows: TableCell[][], defs: (CellDef | undefined)[][], spans: number[][]): void {
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (!spans[r][c] || defs[r][c]?.across !== 'first') continue;
      let to = c + spans[r][c];
      // bounded: each cell taken in stands over one column at least, so `to` grows to the row's end
      while (to < row.length && spans[r][to] && defs[r][to]?.across === 'more') { const s = spans[r][to]; spans[r][to] = 0; to += s; }
      spans[r][c] = to - c;
    }
  });
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const span = spans[r][c];
      if (span > 1) row[c] = { ...row[c], span };
      if (!span || defs[r][c]?.down !== 'first') continue;
      // (carried on by the cells under it as wide as it, as docx-read reads Word's)
      let k = 1;
      while (r + k < rows.length && defs[r + k][c]?.down === 'more' && spans[r + k][c] === span) k++;
      if (k > 1) row[c] = { ...row[c], rowSpan: k };
    }
  });
}

/**
 * A table's lines from its cells' (`defs`, the definition at each place) and its rows' own (for a side its cell gives no line for): every cell
 * boxed or the ACS rules where they are just those drawn here, else none or a grid with the cells' own over it.
 */
function withLines(t: TableData, defs: (CellDef | undefined)[][], rowLines: Partial<Record<StyleEdge, BorderLine>>[]): TableData {
  const n = t.rows.length, m = t.cols.length;
  const cells: (CellBorders | undefined)[][] = [];
  let any = false;
  for (let r = 0; r < n; r++) {
    cells.push(new Array<CellBorders | undefined>(m));
    for (let c = 0; c < m; c++) {
      if (isCovered(t, r, c) || !defs[r][c]) continue;
      const lastR = r + rowSpanOf(t, r, c) - 1, lastC = c + spanOf(t, r, c) - 1;
      const own: CellBorders = {};
      const put = (side: BorderSide, d: CellDef | undefined, row: BorderLine | undefined) => {
        const x = d?.borders?.[side] ?? row;
        if (x && x.style !== 'none') own[side] = { ...x };
      };
      put('top', defs[r][c], rowLines[r][r === 0 ? 'top' : 'insideH']);
      put('left', defs[r][c], rowLines[r][c === 0 ? 'left' : 'insideV']);
      put('bottom', defs[lastR][c], rowLines[lastR][lastR === n - 1 ? 'bottom' : 'insideH']);
      put('right', defs[r][lastC], rowLines[r][lastC === m - 1 ? 'right' : 'insideV']);
      if (Object.keys(own).length) { cells[r][c] = own; any = true; }
    }
  }
  if (!any) return t;
  const is = (x: BorderLine | null, w: number) => !!x && x.style === 'single' && x.color === '#000000' && Math.abs(x.w - w) < 0.1;
  // each edge's line: the heavier of the two cells' on it (undefined inside a merged cell)
  const drawn = (a: { r: number; c: number } | null, b: { r: number; c: number } | null, sa: BorderSide, sb: BorderSide): BorderLine | null | undefined => {
    if (a && b && a.r === b.r && a.c === b.c) return undefined;
    const x = (a && cells[a.r][a.c]?.[sa]) || null, y = (b && cells[b.r][b.c]?.[sb]) || null;
    return x && y ? (y.w > x.w ? y : x) : x ?? y;
  };
  let edges = 0, grid = 0, upright = 0, rules = 0;
  // the rows with the ACS rule under all their cells, and whether any row has part of a line under it
  const under: number[] = [];
  let part = false;
  const cellAt = (r: number, c: number) => (r < 0 || c < 0 || r >= n || c >= m ? null : coveringCell(t, r, c));
  for (let r = 0; r <= n; r++) {
    let ruled = 0, lined = 0;
    for (let c = 0; c < m; c++) {
      const x = drawn(cellAt(r - 1, c), cellAt(r, c), 'bottom', 'top');
      if (x === undefined) continue;
      edges++;
      if (is(x, GRID_LINE)) { grid++; ruled++; }
      if (x) lined++;
      if ((r === 0 || r === n) && is(x, ACS_LINE)) rules++;
    }
    if (r > 0 && r < n) { if (ruled === m) under.push(r); else if (lined) part = true; }
    if (r < n) for (let c = 0; c <= m; c++) {
      const x = drawn(cellAt(r, c - 1), cellAt(r, c), 'right', 'left');
      if (x === undefined) continue;
      edges++;
      if (is(x, GRID_LINE)) grid++;
      if (x) upright++;
    }
  }
  if (grid === edges) return { ...t, lines: 'grid' };
  // (the rule under the headings says which they are, where no row is marked as one: rows that only look like headings, as docx-read has them)
  const heads = under[0] ?? 0;
  if (!upright && !part && rules === 2 * m && under.length < 2 && (t.head ? heads === (t.head < n ? t.head : 0) : heads <= 3)) {
    return { ...t, lines: 'acs', ...(t.head || !heads ? {} : { head: heads, noRepeat: true }) };
  }
  const none = ruleLine(0, '#000000', 'none');
  return grid * 2 > edges
    ? keepDirectBorders({ ...t, lines: 'grid' }, { top: none, left: none, bottom: none, right: none, insideH: none, insideV: none }, cells)
    : keepDirectBorders(t, {}, cells);
}

/** The value of each hex digit's character code (-1 for what isn't one). */
const HEX_VALUE = (() => {
  const v = new Int8Array(128).fill(-1);
  for (let i = 0; i < 16; i++) { v['0123456789abcdef'.charCodeAt(i)] = i; v['0123456789ABCDEF'.charCodeAt(i)] = i; }
  return v;
})();

/** Hex digits (only digits: the reader keeps no others) as bytes, in one pass. */
export function hexBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length >> 1);
  for (let k = 0, j = 0; k < out.length; k++, j += 2) out[k] = (HEX_VALUE[hex.charCodeAt(j)] << 4) | HEX_VALUE[hex.charCodeAt(j + 1)];
  return out;
}

/** Each byte's two hex digits. */
const HEX2 = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
/** Bytes as a picture's text: two hex digits a byte, 64 bytes a line, joined once. */
function hexLines(bytes: Uint8Array): string {
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 64) {
    const end = Math.min(bytes.length, i + 64);
    let line = '';
    for (let k = i; k < end; k++) line += HEX2[bytes[k]];
    lines.push(line);
  }
  return lines.join('\n') + (bytes.length % 64 === 0 && bytes.length ? '\n' : '');
}

/** Whether the last \\par read ends the last paragraph: one that is a tracked change is kept, with an empty paragraph after it. */
const endsPara = (runs: TextRun[], text: string): boolean => text.endsWith('\n') && !runs[runs.length - 1].rev;
/** Where the first paragraph end that is a tracked change is; Infinity with none. */
function trackedEnd(runs: TextRun[]): number {
  let at = 0;
  for (const r of runs) { const k = r.rev ? r.text.indexOf('\n') : -1; if (k >= 0) return at + k; at += r.text.length; }
  return Infinity;
}

function finishCell(c: { runs: TextRun[]; paras: ParaStyle[] }, last: ParaStyle): TableCell {
  let runs = rt.normalizeRuns(c.runs);
  const text = rt.plainText(runs);
  // (one that is a tracked change is kept: the cell's last paragraph is empty)
  const ends = endsPara(runs, text);
  if (ends) runs = rt.sliceRuns(runs, 0, text.length - 1);
  const count = paraCount(rt.plainText(runs));
  // (a cell ending in \par before \cell, as pandoc writes it: that \par's paragraph is the last one, its marks, index entries and citations kept)
  const ended = ends ? c.paras[count - 1] : undefined;
  const tail: ParaStyle = { ...last };
  // (nor is that paragraph's list number the one after it)
  if (ended && ended.list === last.list) { delete tail.startAt; delete tail.restart; if (ended.startAt !== undefined) tail.startAt = ended.startAt; if (ended.restart) tail.restart = true; }
  for (const k of ['marks', 'xe', 'ta'] as const) {
    const got = [...(ended?.[k] ?? []), ...(last[k] ?? [])];
    if (got.length) (tail as Record<string, unknown>)[k] = got;
  }
  const paras = [...c.paras.slice(0, count - 1), tail].map(({ style: _s, ...p }) => p);
  return { runs: runs.length ? runs : [{ text: '' }], ...(paras.some((p) => Object.values(p).some((v) => v !== undefined)) ? { paras } : {}) };
}

// ---------------------------------------------------------------- writing

export const EFFECTS_PICTURE_NOTE = 'Some pictures with a shape or background cut away were left out: save as .docx to keep them.';
/** Said when a picture's color changes couldn't be worked in (it goes in as it was). */
export const EFFECTS_LOST_NOTE = 'Some pictures were saved without their Picture Format changes.';

/**
 * A Document picture's data as it is shown: with its Picture Format effects worked in (as PNG, or JPEG for a photo),
 * so a part cut away by Crop to Shape or Remove Background isn't in the file. Null (and said) when
 * such a cut can't be made; a picture whose effects only change its colors goes in as it is then.
 */
export async function shownSrc(o: { src: string; fx?: PictureFx; crop?: { l: number; t: number; r: number; b: number }; px?: { w: number; h: number } }, deps: { effectsPicture?: RtfDeps['effectsPicture']; warn?(note: string): void }): Promise<{ src: string; worked: boolean } | null> {
  if (!hasFx(o.fx)) return { src: o.src, worked: false };
  // a shape the library can't cut would come back whole, cut-away part and all: left out like an unmade picture
  const shape = tidyFx(o.fx)?.shape;
  if (shape && !knownShape(shape)) { deps.warn?.(EFFECTS_PICTURE_NOTE); return null; }
  let png: Uint8Array | null = null;
  // (the crop too: a shape is cut to the part of the picture shown, as on the page; the crop itself is made afterwards)
  try { png = deps.effectsPicture ? await deps.effectsPicture({ src: o.src, fx: o.fx, crop: o.crop, px: o.px }) : null; } catch { png = null; }
  // (a photo comes back a JPEG: fxPng)
  if (png) return { src: dataUrl(png, png[0] === 0xff && png[1] === 0xd8 ? 'image/jpeg' : 'image/png'), worked: true };
  if (hidesPart(o.fx)) { deps.warn?.(EFFECTS_PICTURE_NOTE); return null; }
  deps.warn?.(EFFECTS_LOST_NOTE);
  return { src: o.src, worked: false };
}


/** A smaller copy made of a picture that is in the file too often to go in whole each time. */
interface SmallerCopy { bytes: Uint8Array; kind: 'png' | 'jpeg' }

export interface RtfDeps {
  /** A picture with its Picture Format effects worked in (Crop to Shape, Remove Background, recolor...), as PNG; null when it can't be made. */
  effectsPicture?(p: { src: string; fx?: PictureFx; crop?: { l: number; t: number; r: number; b: number }; px?: { w: number; h: number } }): Promise<Uint8Array | null>;
  /** A drawing's picture: PNG bytes and its size in points. */
  picture?(contents: Contents, style: DocStyle, frame?: { x: number; y: number; w: number; h: number }, want?: PictureWant): Promise<{ png: Uint8Array; w: number; h: number } | null>;
  /** A picture RTF can't hold (GIF, BMP, WebP...) as PNG; null when it can't be read. */
  pictureToPng?(bytes: Uint8Array, mime: string): Promise<Uint8Array | null>;
  /** A PNG of an SVG picture (w × h pixels). */
  svgToPng?(svg: string, w: number, h: number): Promise<Uint8Array>;
  /** The same as a JPEG, for a picture with no see-through part; null when it can't be made. */
  svgToJpeg?(svg: string, w: number, h: number): Promise<Uint8Array | null>;
  /** The part of a cropped picture left, as PNG (turned and flipped as shown, with `turn`); without it (or when it fails) a cropped picture is left out, never saved whole. */
  cropPicture?(bytes: Uint8Array, mime: string, crop: { l: number; t: number; r: number; b: number }, turn?: { rot: number; flipH: boolean; flipV: boolean } | null, shown?: { w: number; h: number }): Promise<Uint8Array | null>;
  /** How each paragraph's page is labelled, and how many pages the text has, as laid out here (what a NUMPAGES field shows in the saved file; 1 when not laid out). */
  pages?: string[];
  /** The pages of table rows and text boxes as laid out here, for a page reference to a bookmark in one. */
  innerPages?: InnerPages;
  pageCount?: number;
  /** Which text the markup view shown leaves out (deleted text in No Markup): it takes no number in the file either. */
  gone?: (r: TextRun) => boolean;
  /** Told what was left out of the file (each note once), to say so when it is saved. */
  warn?(note: string): void;
  /** The most text for pictures shown again and for all of them, when not AGAIN_TEXT and PICTURE_TEXT (a small file made to check them). */
  room?: { again: number; all: number };
}

/** Said when a picture can't be put in the RTF file. */
export const RTF_PICTURE_NOTE = 'Some pictures in a format RTF can\'t hold were left out: save as .docx to keep them.';

/** The most text written for pictures shown again: RTF has no way to keep a picture once, so each place has all of it, two letters a byte. Past this one goes in smaller, where a smaller copy can be made (not of a metafile). */
const AGAIN_TEXT = 100_000_000;
/** The most text written for all pictures (a browser's text can't hold much over 500 million letters, and the save would fail). */
const PICTURE_TEXT = 400_000_000;
/** The resolution a picture made smaller has at the size it is shown (dots to the inch), which prints well. */
const SMALLER_DPI = 150;
/** Said when large pictures shown again were written at a lower resolution. */
export const RTF_SMALLER_NOTE = 'Some large pictures were saved at a lower resolution, as an RTF file holds a whole copy of a picture for each place it is shown: save as .docx to keep them as they are.';
/** Said when a picture was left out for the file's size. */
export const RTF_TOO_LARGE_NOTE = 'Some pictures were left out, as the RTF file would be too large: save as .docx to keep them.';

/** Said when a cropped picture can't be cut down to the part shown (the whole picture isn't saved, so what was cropped away stays out of the file). */
/**
 * The part of a cropped picture shown (`w` by `h` points), as PNG, or null when it can't be cut
 * down (turned and flipped as shown, with `turn`). An SVG picture is drawn as PNG first (whole, at 300 dpi), as a picture to cut needs to be
 * one the browser reads as a bitmap, which an SVG file isn't.
 */
export async function croppedPart(bytes: Uint8Array, mime: string, crop: { l: number; t: number; r: number; b: number }, w: number, h: number,
  deps: { cropPicture?(bytes: Uint8Array, mime: string, crop: { l: number; t: number; r: number; b: number }, turn?: { rot: number; flipH: boolean; flipV: boolean } | null, shown?: { w: number; h: number }): Promise<Uint8Array | null>; svgToPng?(svg: string, w: number, h: number): Promise<Uint8Array> },
  /** Turned and flipped as shown (Arrange > Rotate): the PNG is then the turned picture's whole bounding box (turnedSize). */ turn?: { rot: number; flipH: boolean; flipV: boolean } | null): Promise<Uint8Array | null> {
  if (!deps.cropPicture) return null;
  try {
    if (/^image\/svg\+xml$/i.test(mime)) {
      if (!deps.svgToPng) return null;
      const fw = w / cropFraction(crop.l, crop.r), fh = h / cropFraction(crop.t, crop.b);
      // (300 dpi, or less for a picture cropped to a sliver, so the whole one drawn stays a size a
      // canvas can hold: at most 16,384 pixels a side and 16 million in all)
      const k = Math.min(300 / 72, 16384 / Math.max(fw, fh, 1), Math.sqrt(16e6 / Math.max(1, fw * fh)));
      const png = await deps.svgToPng(new TextDecoder().decode(bytes), Math.max(1, Math.round(fw * k)), Math.max(1, Math.round(fh * k)));
      return await deps.cropPicture(png, 'image/png', crop, turn, { w, h });
    }
    return await deps.cropPicture(bytes, mime, crop, turn, { w, h });
  } catch {
    return null;
  }
}

export const CROP_PICTURE_NOTE = 'Some cropped pictures could not be cut down to the part shown and were left out: save as .docx to keep them.';

/** Said when a turned or flipped picture could not be made as shown (it is saved upright instead). */
export const TURN_PICTURE_NOTE = 'Some turned or flipped pictures or drawings were saved upright: save as .docx to keep them as shown.';

/** No cropping. */
export const NO_CROP = { l: 0, t: 0, r: 0, b: 0 };

/** A crop that cuts something off. */
export const cuts = (c: { l: number; t: number; r: number; b: number } | undefined): c is { l: number; t: number; r: number; b: number } => !!c && (c.l > 0 || c.t > 0 || c.r > 0 || c.b > 0);

/** Text for RTF: its special characters escaped, characters past ASCII as cp1252 or \uN. */
export function rtfText(t: string): string {
  let out = '';
  for (const ch of t) {
    if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
    else if (ch === '\t') out += '\\tab ';
    else if (ch === '\u00a0') out += '\\~';
    // (a control character from a damaged file, a form feed and the delete character among them, is a space: written
    // as it is it would be a control byte in the file, which no reader takes for text. A line break of its own is
    // left as it is, as the writers put their own ends of paragraph round it)
    else if ((ch < ' ' || ch === '\u007f') && ch !== '\n' && ch !== '\r') out += ' ';
    else {
      const c = ch.codePointAt(0)!;
      if (c < 0x80) out += ch;
      else {
        const b = toCp1252(ch);
        if (b !== null) out += `\\'${b.toString(16).padStart(2, '0')}`;
        else if (c > 0xffff) for (const u of [0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff)]) out += `\\u${u - (u > 32767 ? 65536 : 0)}?`;
        else out += `\\u${c > 32767 ? c - 65536 : c}?`;
      }
    }
  }
  return out;
}

/** The tables inserted or deleted with tracked changes whose rows the file marks so: those of the text and of its headers and footers (one in a note, a text box or a cell is left out of the file). */
function markedTables(t: DocText): ReadonlySet<number> {
  const out = new Set<number>();
  const add = (runs: readonly TextRun[]) => { for (const r of runs) if (r.rev && r.obj !== undefined && t.objects[r.obj]?.kind === 'table') out.add(r.obj); };
  add(t.runs);
  for (const hf of [t.hf, ...t.paras.map((p) => p?.section?.hf)]) for (const b of Object.values(hf?.bodies ?? {})) if (b) add(b.runs);
  return out;
}

/** The tracked change of each paragraph's end in a text. */
function endRevs(runs: TextRun[]): (string | undefined)[] {
  return paragraphMarks(runs).slice(0, -1).map((r) => r?.rev);
}

/** The paragraph marks of a text that RTF has no \par for: beside a table, whose rows end it, and before a section's start (\sect). */
function looseEnds(x: { runs: TextRun[]; paras?: ParaStyle[] }, objects: DocText['objects']): Set<number> {
  const out = new Set<number>();
  let at = 0, end = -1, table = false;
  splitParagraphs(x.runs).forEach((rs, p) => {
    const here = rs.some((r) => r.obj !== undefined && objects[r.obj]?.kind === 'table');
    if (end >= 0 && (table || here || x.paras?.[p]?.section)) out.add(end);
    end = at + rs.reduce((n, r) => n + r.text.length, 0);
    at = end + 1;
    table = here;
  });
  return out;
}

/**
 * The document with each section break kept that Track Changes has as deleted (the paragraph mark before a section): RTF has
 * no \par there to mark, and accepted, the break and its section's page settings would go.
 */
function keepSections(t: DocText): DocText {
  const at: { n: number; move?: string }[] = [], moved = new Set<string>();
  let n = 0, p = 0;
  for (const r of t.runs) for (let k = 0; k < r.text.length; k++, n++) {
    const rev = r.text[k] === '\n' && t.paras[++p]?.section ? parseRev(r.rev) : null;
    if (rev?.kind === 'ins' && rev.move) moved.add(rev.move);
    // (not one that was put in with Track Changes too: it is in neither the text before the changes nor the one after)
    if (rev?.kind === 'del' && !rev.over) at.push({ n, move: rev.move });
  }
  // (nor one that was moved: it is where it went)
  return decideAt(t, false, at.filter((x) => !x.move || !moved.has(x.move)).map((x) => [x.n, x.n + 1] as const));
}

/** The document as RTF. */
export async function writeRtf(t: DocText, deps: RtfDeps = {}): Promise<Uint8Array> {
  // tracked insertions and deletions of text and paragraph marks are written as RTF's revision marks (\revised,
  // \deleted), in headers and footers as in the body, and so are a table's there: its rows are marked, as Word marks a table
  // deleted or inserted whole; another changed object, a paragraph mark that has no \par in the
  // file (looseEnds), and formatting changes, which aren't written, are accepted, and said so (a deleted section break is kept)
  const whole = keepSections(t);
  if (whole !== t) deps.warn?.(RTF_SECTION_NOTE);
  t = whole;
  const loose = new WeakMap<object, Set<number>>(), objects = t.objects, tables = markedTables(t);
  const marked = (r: TextRun, ch: string, at: number, x: { runs: TextRun[]; paras?: ParaStyle[] }): boolean => {
    if (r.obj !== undefined) return tables.has(r.obj);
    if (ch !== '\n') return true;
    let ends = loose.get(x);
    if (!ends) loose.set(x, (ends = looseEnds(x, objects)));
    return !ends.has(at);
  };
  const listed = t, settled = acceptUnkept(t, marked);
  // (the pages were found with the deleted text there: each paragraph left is on the page it was on)
  const stays = (r: TextRun, ch: string, at: number): boolean => marked(r, ch, at, listed), from = parasAfterCuts(t.runs, stays), pages = pagesApart(deps.pages, from);
  deps = { ...deps, pageCount: pagesLeft(t, deps.pages, deps.pageCount, deps.innerPages?.sheets?.text, stays) };
  // (only the objects the text still uses, and a compound number whose own mention was deleted made real in the first one left, as docx-write does: a
  // reference to a number no longer in the text is not a REF to a bookmark that is never written)
  t = pruneObjects(settled.t);
  if (settled.accepted) deps.warn?.(RTF_CHANGES_NOTE);
  // (the objects copied: a plain header's page number is made a field object here, for the writing)
  t = atFirstColumn(t);
  t = { ...t, objects: { ...t.objects } };
  // (a table sharing its paragraph with text is split from it: RTF has tables only between paragraphs)
  const before = t, apart = tablesApart(t, false, () => savedFieldTexts(before, pages ? pageOfPlace(pages, deps.innerPages) : undefined, pageTotalOf(pages, deps.pageCount) ?? 1, deps.gone));
  t = marksOnce(apart.t);
  const w = new RtfWriter(t, { ...deps, pages: pagesApart(pages, apart.from) }, listed, apart.refs);
  const body = await w.body();
  const hf = await w.headersFooters();
  const s = `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1\n${w.fontTable()}\n${w.colorTable()}\n${w.styleSheet()}\n${w.listTable()}${w.revTable()}{\\*\\generator Chemweave;}\n` +
    `${t.defaultTab !== undefined ? `\\deftab${defaultTabTwips(t.defaultTab)}` : ''}\\paperw${twip(t.page.w)}\\paperh${twip(t.page.h)}\\margl${twip(t.page.left)}\\margr${twip(t.page.right)}\\margt${twip(t.page.top)}\\margb${twip(t.page.bottom)}${hf}\n${body}}`;
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/** The lists made from one another by splitting at a deeper level, in the order they were made; `seq` counts the items written, and `low[l]` is the count at the last item above level l. */
interface ListFamily { lists: ListInst[]; seq: number; low: number[]; /** The list of the last item at each level. */ at: (ListInst | undefined)[] }

/** A list being written: each separate list (numbering that goes on past nothing) has its own number in the list table. */
interface ListInst { no: number; /** Its family (this list included): an item carries on the nearest list of it that holds its level, whichever it is after. */ family: ListFamily; /** The count of its family's items at the last item it has at each level. */ seen: Map<number, number>; /** The level a list was split off at (an item above it is in an earlier list of its family). */ splitLevel?: number; /** The numbers of the items above the level it was split off at, which its own numbers can show. */ above?: (number | undefined)[]; kind: 'bullet' | 'number'; scheme?: string; levels: Map<number, { kind: 'bullet' | 'number'; bullet?: string; start: number }> }

/**
 * What keeps two tables with nothing between them apart, as rows one after another are one table in RTF (RTF 1.9.1, Table
 * Definitions): an empty paragraph exactly 1 point high, taken off again when the file is read (RtfReader.isGap); '' where a
 * footnote or a title stands between them.
 */
const TABLE_GAP = '\\pard\\plain\\ql\\sl-20\\slmult0\\fs2\\par\n';
const tableGap = (above: TableData, below: TableData): string => (above.notes?.some((r) => r.text) || below.title?.some((r) => r.text) ? '' : TABLE_GAP);

/** What a paragraph's settings are where it gives none, as the page shows it (doc-layout.ts) and Word's files are written (docx-write.ts): not its style's, which it was given when made. */
const PLAIN_PARA = { align: 'left' as Justify, spaceBefore: 0, spaceAfter: 0, indent: 0, firstLine: 0, line: 1, keepNext: false };

/** Said when anything else can't be put in a saved RTF file (a drawing that couldn't be made a picture...). */
export const RTF_LEFT_OUT_NOTE = 'Some objects could not be saved in the RTF file and were left out: save as .docx to keep them.';

/** The largest a text box is, and the farthest it is put from where it is measured from, either way (points): 22 inches, the largest page Word allows. */
export const BOX_MAX = 1584;
/** A text box's length or place kept within [lo, BOX_MAX]; `or` when it isn't a number (a damaged file's NaN or Infinity). */
export const boxLen = (v: number | null | undefined, lo: number, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(BOX_MAX, Math.max(lo, v)) : or);

/** Said when tracked changes RTF can't mark (formatting changes, and changes to a paragraph mark with no \par or an object that isn't a table) are accepted in a saved RTF file. */
export const RTF_CHANGES_NOTE = 'Tracked formatting changes, and tracked changes to objects other than tables in the text and to paragraph marks beside a table or a section break, were accepted in the RTF file: save as .docx to keep them.';

/** Said when a section break deleted with Track Changes, which RTF can't mark, is kept in a saved RTF file. */
export const RTF_SECTION_NOTE = 'A section break deleted with Track Changes was kept in the RTF file, without its mark: save as .docx to keep the change.';

/**
 * A tracked change's date and time as RTF's DTTM (RTF 1.9.1, Character Formatting Properties: \revdttmN;
 * [MS-DOC] 2.9.75 DTTM), read from the stored date's own digits, as dttmDate reads one back; null when it
 * has none, or its year is outside the DTTM's (1900 to 2411).
 */
export function dttmOf(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(date);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (y < 1900 || y > 2411 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  // (a day its month doesn't have, such as 31 February, is no date, as dttmDate reads one)
  if (new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d) return null;
  return mi + (h << 6) + (d << 11) + (mo << 16) + (y - 1900) * (1 << 20);
}

/** Said when ink is left out of a saved RTF file. */
export const RTF_INK_NOTE = 'Ink was left out of the RTF file: save as .docx to keep it.';
/** Said when a note, a text box or a table is inside another one: RTF keeps one level. */
export const RTF_NESTED_NOTE = 'Notes, text boxes and tables inside a note, a text box or a table cell were left out of the file: save as .docx to keep them.';

class RtfWriter {
  /** The parts of a run in formula style (formulaPartsOf), for the texts of this file. */
  private formulaParts = rt.formulaPartsOf();
  /** What the fields' look-ups work out from the whole text, once for all of a header's or footer's fields. */
  private fieldCache: { marks?: Map<string, number>; texts?: string[]; cells?: Map<string, string> } = {};
  private fonts: string[] = [];
  private colors: string[] = [];
  private fields: Map<number, string>;
  /** Lists used so far (written in the list table, once the body is): each has its own \lsN and \listidN, which are its number. */
  private lists: ListInst[] = [];
  /** Inside a footnote or a text box (neither holds another). */
  private nested = 0;
  /** Writing a table cell's paragraphs: a contents' or an index's lines in it are the cell's too (\\intbl). */
  private inCell = false;
  /** Text boxes written so far (each shape's id). */
  private boxes = 0;
  /** The tracked changes' authors, in the order met (\revtbl). */
  private authors: string[] = [];

  /** The headings and captions a contents, a table of figures or a link goes to: each gets the hidden bookmark (tocMark) the link names, as docx-write gives them. */
  private tocTargets = new Set<number>();
  /** The bookmark names given here to those headings and captions (tocMark), each on its own paragraph only. */
  private freshMarks = new Set<string>();
  /** Bookmark names a link or a field here goes to (in lower case, as Word compares them), and those written so far: each name once in the file. */
  private usedMarks = new Set<string>();
  private marksWritten = new Set<string>();
  /** The bookmarks of text moved with Track Changes on: written where it was and where it is, as docx-write does, until that is accepted or rejected. */
  private readonly movedMarks: Set<string>;
  /** The caption numbers (SEQ) a cross-reference points at: each is written inside a bookmark, as docx-write.ts does, so the reference can be a REF field. */
  private refTargets = new Set<number>();
  /** Caption numbers whose bookmark paragraph() has started and the number's field has not yet ended, and those done. */
  private refOpen = new Set<number>();
  private refDone = new Set<number>();
  /** The count each caption number reached (a hidden one with no cached number is written as this). */
  private seqCounts = new Map<number, number>();
  private isCompound(id: number): boolean { const o = this.t.objects[id]; return o?.kind === 'seq' && o.name === COMPOUND; }

  /** How many pages the text has as laid out: what a header's or footer's NUMPAGES field shows (1 when not laid out). */
  private pageTotal = 1;

  /** The page each paragraph is on as laid out here (what a PAGEREF shows in the saved file); none when not laid out. */
  private get pageOf(): PageOf | undefined {
    const pages = this.deps.pages;
    return pages ? pageOfPlace(pages, this.deps.innerPages) : undefined;
  }

  /** What the text leaves out, for an index or a table of authorities made of `listed`. */
  private notListed: (r: TextRun) => boolean;
  /** `listed`: the document before its changed paragraph marks are accepted, whose index and citation entries are listed (a deleted paragraph hidden in the view has none). */
  constructor(private t: DocText, private deps: RtfDeps, private listed: DocText = t, refs?: Map<number, string>) {
    // (nothing in a deleted table, box or note is listed, whether deletions are shown or not: a box or note isn't in the file, and a table goes when its deletion is accepted)
    this.notListed = (r) => !!deps.gone?.(r) || (r.obj !== undefined && parseRev(r.rev)?.kind === 'del');
    this.movedMarks = movedBetween(t);
    const heads = hasChanges(t.runs) && t.paras.some((p) => p?.marks) ? paraHeads(t.runs) : [], met = new Set<string>(), put = new Set<string>();
    t.paras.forEach((p, i) => { for (const m of heads.length ? p?.marks ?? [] : []) { const k = m.toLowerCase(); if (met.has(k) && (heads[i] === 'ins' || put.has(k))) this.movedMarks.add(k); met.add(k); if (heads[i] === 'ins') put.add(k); } });
    this.pageTotal = pageTotalOf(deps.pages, deps.pageCount) ?? 1;
    this.fields = savedFieldTexts(t, this.pageOf, this.pageTotal, deps.gone, this.seqCounts);
    for (const [id, s] of refs ?? []) this.fields.set(id, s);
    for (const o of Object.values(t.objects)) if (o.kind === 'ref' && t.objects[o.target]?.kind === 'seq') this.refTargets.add(o.target);
    this.font(styleOf(t, {}).font);
    const inCells: TocEntry[] = [];
    for (const o of Object.values(t.objects)) {
      if (o.kind === 'toc' && !o.noLinks) for (const e of tocEntries(t, o.levels, this.fields)) this.tocTargets.add(e.para);
      if (o.kind === 'tof') for (const e of tofEntries(t, o.name, this.fields)) { if (e.line === undefined) this.tocTargets.add(e.para); else { inCells.push(e); this.usedMarks.add(entryMark(e).toLowerCase()); } }
    }
    this.t = t = withEntryMarks(t, inCells);
    // (a link to a heading by its paragraph, as the link window picks one: to the same bookmark)
    for (const r of flatRuns(t)) { const p = headingLinkPara(r.link); if (p >= 0) this.tocTargets.add(p); }
    // (the headers and footers of the later sections too, each section's own)
    const sectionHfs = [t.hf, ...t.paras.flatMap((ps) => (ps?.section?.hf ? [ps.section.hf] : []))];
    for (const h of sectionHfs) for (const b of Object.values(h.bodies ?? {})) for (const r of flatRuns({ runs: b?.runs ?? [], objects: t.objects })) { const p = headingLinkPara(r.link); if (p >= 0) this.tocTargets.add(p); }
    for (const p of this.tocTargets) this.freshMarks.add(tocMark(p));
    // (the bookmarks links here go to by name: a contents' old _Toc one that none goes to is left out, as docx-read's keepUsedMarks)
    const note = (runs: TextRun[]) => { for (const r of runs) if (r.link?.startsWith('#')) this.usedMarks.add(r.link.slice(1).toLowerCase()); };
    note(flatRuns(t));
    for (const o of Object.values(t.objects)) if (o.kind === 'field' && o.target) this.usedMarks.add(o.target.toLowerCase());
    for (const h of sectionHfs) for (const b of Object.values(h.bodies ?? {})) note(flatRuns({ runs: b?.runs ?? [], objects: t.objects }));
  }

  /**
   * Is this bookmark name one this program gives a caption number: _Ref and 100000000 plus the number (refMark), or the same with a count
   * before it, as markOf makes where a link has the usual one (_Ref, a count of 1 or more with no leading zero, then the nine digits)? The number is
   * under a million (a document has no more objects); Word's own names, which are other nine digit numbers, are not taken for these.
   */
  private ownRefName(name: string): boolean {
    const m = /^_Ref(?:[1-9]\d*)?(1\d{8})$/i.exec(name);
    return !!m && Number(m[1]) - 100000000 < 1000000;
  }

  /** The bookmark name of each caption number a reference points at (see markOf). */
  private refNames = new Map<number, string>();

  /**
   * The bookmark a caption number a reference points at is written in: the name docx-write.ts gives it (refMark), unless a bookmark kept for a link
   * (one of this program's own earlier naming, a caption's of another number now) has it, when it is a name nothing else here has.
   */
  private markOf(id: number): string {
    let name = this.refNames.get(id);
    if (name === undefined) {
      name = refMark(id);
      for (let k = 1; this.usedMarks.has(name.toLowerCase()); k++) name = `_Ref${k}${100000000 + id}`;
      this.refNames.set(id, name);
    }
    return name;
  }

  private font(f: string): number {
    let i = this.fonts.indexOf(f);
    if (i < 0) { i = this.fonts.length; this.fonts.push(f); }
    return i;
  }

  /** A color's number in the color table; 0, the automatic color, for one that can't be read (its caller then writes none). */
  private color(c: string): number {
    // (a short #rgb in full, and #rrggbbaa without its opacity, as the color table takes them)
    const lc = c.toLowerCase();
    const hex = /^#[0-9a-f]{6}/.test(lc) ? lc.slice(0, 7) : /^#[0-9a-f]{3}$/.test(lc) ? `#${lc[1]}${lc[1]}${lc[2]}${lc[2]}${lc[3]}${lc[3]}` : '';
    if (!hex) return 0;
    let i = this.colors.indexOf(hex);
    if (i < 0) { i = this.colors.length; this.colors.push(hex); }
    return i + 1;
  }

  fontTable(): string {
    const kind = (f: string) => (/mono|courier/i.test(f) ? 'fmodern' : /serif|times|georgia|garamond|baskerville|merriweather|cambria|palatino/i.test(f) && !/sans/i.test(f) ? 'froman' : /symbol/i.test(f) ? 'ftech' : 'fswiss');
    return `{\\fonttbl${this.fonts.map((f, i) => `{\\f${i}\\${kind(f)}\\fcharset${/^symbol(?: ?mt)?$/i.test(f) || SIGN_FONT.test(f) ? 2 : 0} ${rtfText(f)};}`).join('')}}`;
  }

  /** An author's place in the revision table (\revtbl, RTF 1.9.1), from 1: the first, 0, is "Unknown", as Word writes it; 0 for no author. */
  private author(name: string): number {
    if (!name) return 0;
    let i = this.authors.indexOf(name);
    if (i < 0) { this.authors.push(name); i = this.authors.length - 1; }
    return i + 1;
  }

  /** The revision table (RTF 1.9.1, Revision Marks: \revtbl), the tracked changes' authors; '' when there are none. */
  revTable(): string {
    if (!this.authors.length) return '';
    // (a semicolon ends a name in the table: one in a name is written as a comma)
    return `{\\*\\revtbl {Unknown;}${this.authors.map((a) => `{${rtfText(a.replace(/;/g, ','))};}`).join('')}}\n`;
  }

  colorTable(): string {
    return `{\\colortbl;${this.colors.map((c) => `\\red${parseInt(c.slice(1, 3), 16)}\\green${parseInt(c.slice(3, 5), 16)}\\blue${parseInt(c.slice(5, 7), 16)};`).join('')}}`;
  }

  /** The heading styles (so Word and others know them as headings). */
  styleSheet(): string {
    // (Normal's size, which a plain header's text is shown at or below, as read back)
    const ns = styleOf(this.t, {}).size;
    const out = [`{\\s0${ns > 0 ? `\\fs${Math.round(ns * 2)}` : ''} Normal;}`];
    for (let n = 1; n <= 9; n++) if (this.t.styles[headingId(n)]) out.push(`{\\s${n}\\outlinelevel${n - 1} heading ${n};}`);
    if (this.t.styles.Title) out.push('{\\s15 Title;}');
    // (Word's name for its Caption style, which a table of figures without a label lists: TOC \\t "Caption,1")
    if (this.t.styles.Caption) out.push('{\\s16 caption;}');
    return `{\\stylesheet${out.join('')}}`;
  }

  private styleNum(ps: ParaStyle): number {
    const h = /^Heading(\d)$/.exec(ps.style ?? '');
    return h ? Number(h[1]) : ps.style === 'Title' ? 15 : ps.style === 'Caption' && this.t.styles.Caption ? 16 : 0;
  }

  /**
   * Which list each paragraph is in (its number, \lsN, in the list table) and its marker. Each
   * separate list has its own: one after a paragraph that isn't an item, one starting again at its
   * first item or at a new Start At; a level under an item stays in its list (Word counts on
   * through one \lsN, past other paragraphs too, and ignores the markers typed in the text).
   */
  private listing(paras: ParaStyle[]): (p: number) => { no: number; marker: string | null } {
    const info = listInfo(paras);
    let cur: ListInst | null = null;
    // (the kind and Start At of the last item at each level, as listInfo keeps them)
    const kinds: (string | undefined)[] = [], ats: (number | undefined)[] = [], nums: (number | undefined)[] = [];
    return (p) => {
      const ps = paras[p], m = info[p];
      if (!ps.list) { cur = null; kinds.length = 0; ats.length = 0; nums.length = 0; return { no: 0, marker: null }; }
      // (a line carried on in an item has no marker and no number of its own)
      if (m.marker === null) return { no: 0, marker: null };
      const level = Math.max(0, Math.min(8, ps.level ?? 0));
      const scheme = ps.list === 'number' ? ps.scheme ?? '' : undefined;
      // (a level has one kind of item, one bullet and one start in the list table, which every item at it shows: an item that is another
      // kind, or another bullet, or has a Start At of its own, is in a list of its own, split off at its level from the one before)
      // (an item above such a split carries on the list it was split from: 1, bullet, bullet, 2; 1, a, bullet, bullet, b, 2)
      const want = ps.list === 'number' && ps.startAt !== undefined && ps.startAt >= 0 && ps.startAt !== 1 ? Math.round(ps.startAt) : 1;
      // (a nested item that starts the numbering again, by Restart Numbering or a Start At the item before it at its level doesn't share, as listInfo counts it:
      // it is in a list of its own, as a level has one start in the list table)
      // (so is one after an item of another kind at its level: 1, a, bullet, a, as ListCounter counts it, where Word would go on to b)
      const at = ps.list === 'number' && ps.startAt !== undefined && ps.startAt >= 0 ? ps.startAt : undefined;
      const kind = ps.list === 'number' ? `n${ps.scheme ?? ''}${ps.numType ?? ''}` : 'b';
      const restarts = level > 0 && ps.list === 'number' && kinds[level] !== undefined && (kinds[level] !== kind || !!ps.restart || (at !== undefined && at !== ats[level]));
      // (the first item at its level after one above it begins at its own start, 1 where it has none, not at that of the items before: 1, c, 2, a)
      const holds = (o: ListInst) => level >= (o.splitLevel ?? 0);
      // (a list has one numbering scheme, which its first numbered item gives it)
      const schemed = (o: ListInst) => ps.list !== 'number' || scheme === (o.scheme ?? '') || ![...o.levels.values()].some((l) => l.kind === 'number');
      const fitsIn = (o: ListInst) => {
        const had = o.levels.get(level);
        if (level > 0 && !schemed(o)) return false;
        return level === 0 ? o.kind === ps.list && !(ps.list === 'number' && (m.start || scheme !== (o.scheme ?? ''))) && !(ps.list === 'bullet' && had && had.bullet !== m.marker)
          : !had || (had.kind === ps.list && (ps.list !== 'bullet' || had.bullet === m.marker) && !restarts && !(ps.list === 'number' && (ps.startAt !== undefined || kinds[level] === undefined) && had.start !== want));
      };
      // (the list the item is in: the one before if it fits there; else the nearest of its family that has this level and fits, as 1, bullet, a, bullet, b
      // goes back to the list of a, but not after an item above this level, which starts the level again: 1, bullet, a, 2, a is a new list; else, if the
      // one before has no room for this level, the nearest that has)
      let found: ListInst | undefined = cur && holds(cur) && fitsIn(cur) ? cur : undefined;
      if (cur && !found) {
        const fam = cur.family.lists;
        // (the last 64 lists of a family, the one of its last item at this level and its first are looked at, so a document of many splits costs no more for each item)
        const near = (ok: (o: ListInst) => boolean): ListInst | undefined => {
          // bounded: at most 64 lists
          for (let k = fam.length - 1; k >= Math.max(0, fam.length - 64); k--) if (ok(fam[k])) return fam[k];
          const last = cur!.family.at[level];
          return fam.length > 64 ? [last, fam[0]].find((o) => o && ok(o)) : undefined;
        };
        const low = cur.family.low[level] ?? -1;
        found = near((o) => holds(o) && (level === 0 || (o.levels.has(level) && (o.seen.get(level) ?? -1) > low)) && fitsIn(o));
        if (!found && !holds(cur)) found = near((o) => holds(o) && fitsIn(o) && !(o.levels.has(level) && level > 0));
      }
      if (found) cur = found;
      else {
        const from = level > 0 && cur ? cur : undefined;
        const made: ListInst = { no: this.lists.length + 1, kind: ps.list, scheme: scheme || undefined, levels: new Map(), family: from ? from.family : { lists: [], seq: 0, low: [], at: [] }, seen: new Map(), splitLevel: from ? level : undefined, above: from ? nums.slice(0, level) : undefined };
        made.family.lists.push(made);
        cur = made;
        this.lists.push(cur);
      }
      if (ps.list === 'number' && ![...cur.levels.values()].some((l) => l.kind === 'number')) cur.scheme = scheme || undefined;
      if (!cur.levels.has(level)) cur.levels.set(level, { kind: ps.list, bullet: ps.list === 'bullet' ? m.marker : undefined, start: want });
      // (what the family has had since: this item is above every deeper level, and is the last at its own in this list)
      const fam = cur.family;
      fam.seq++;
      for (let l = level + 1; l <= 8; l++) fam.low[l] = fam.seq;
      cur.seen.set(level, fam.seq);
      fam.at[level] = cur;
      kinds[level] = kind; ats[level] = ps.startAt; nums[level] = m.count; kinds.length = level + 1; ats.length = level + 1; nums.length = level + 1;
      return { no: cur.no, marker: m.marker };
    };
  }

  /** The list table and its overrides (RTF 1.9.1, List Table): each list with nine levels, in its numbering scheme's formats and texts. */
  listTable(): string {
    if (!this.lists.length) return '';
    const hex2 = (v: number) => v.toString(16).padStart(2, '0');
    // (a level's text is at most 255 UTF-16 units, its length one byte: a longer one is cut, never through an emoji)
    const MAX = 255;
    const upTo = (s: string, n: number) => { const cut = s.slice(0, Math.max(0, n)); return /[\uD800-\uDBFF]$/.test(cut) && cut.length < s.length ? cut.slice(0, -1) : cut; };
    const level = (l: ListInst, i: number): string => {
      const seen = l.levels.get(i);
      const kind = seen?.kind ?? l.kind;
      let nfc = 23, text: string, nums = '';
      if (kind === 'bullet') {
        const b = upTo(seen?.bullet ?? '•', MAX);
        text = `\\'${hex2(b.length)}${rtfText(b)}`;
      } else {
        const d = schemeOf(l.scheme).levels[i];
        nfc = FORMAT_NFC[d.fmt];
        // the text of the level: its length, then its characters, each number's place one of \'00 to \'08;
        // \levelnumbers: where each of those places is in the text (counting the length as 0, so the first character is 1)
        let len = 0, body = '';
        const parts = d.text.split('%');
        // (room kept for the number places still to come, so a long literal text never pushes them out)
        const ahead: number[] = [];
        for (let k = parts.length - 1, c = 0; k >= 0; k--) { ahead[k] = c; if (k > 0 && /^[1-9]/.test(parts[k])) c++; }
        parts.forEach((part, k) => {
          if (len >= MAX) return;
          let rest = part;
          if (k > 0 && /^[1-9]/.test(part)) {
            body += `\\'0${Number(part[0]) - 1}`;
            len++;
            nums += `\\'${hex2(len)}`;
            rest = part.slice(1);
          } else if (k > 0) { if (len + 1 + ahead[k] > MAX) return; body += '%'; len++; }
          rest = upTo(rest, MAX - len - Math.min(ahead[k], MAX - len));
          body += rtfText(rest);
          len += rest.length;
        });
        text = `\\'${hex2(len)}${body}`;
      }
      // (a level above the one the list was split off at has no item in it: it starts at the number it has reached, which a number like 2.1 shows)
      const start = kind === 'number' && seen ? seen.start : kind === 'number' ? Math.min(l.above?.[i] ?? 1, 32767) : 1;
      return `{\\listlevel\\levelnfc${nfc}\\levelnfcn${nfc}\\leveljc0\\leveljcn0\\levelfollow0\\levelstartat${start}\\levelspace0\\levelindent0{\\leveltext${text};}{\\levelnumbers${nums};}\\fi-360\\li${360 * (i + 1)}}`;
    };
    const lists = this.lists.map((l) => `{\\list\\listtemplateid${l.no}${Array.from({ length: 9 }, (_, i) => level(l, i)).join('')}\\listid${l.no}}`).join('');
    const over = this.lists.map((l) => `{\\listoverride\\listid${l.no}\\listoverridecount0\\ls${l.no}}`).join('');
    return `{\\*\\listtable${lists}}{\\*\\listoverridetable${over}}\n`;
  }

  private paraProps(ps: ParaStyle, inTable = false, list?: number): string {
    const st = PLAIN_PARA;
    const align = ps.align ?? st.align;
    const out = [`\\pard\\plain${inTable ? '\\intbl' : ''}`];
    if (list) out.push(`\\ls${list}\\ilvl${Math.max(0, Math.min(8, ps.level ?? 0))}`);
    const sn = this.styleNum(ps);
    if (sn) out.push(`\\s${sn}${sn <= 9 ? `\\outlinelevel${sn - 1}` : ''}`);
    out.push(align === 'center' ? '\\qc' : align === 'right' ? '\\qr' : align === 'justify' ? '\\qj' : '\\ql');
    const sb = ps.spaceBefore ?? st.spaceBefore, sa = ps.spaceAfter ?? st.spaceAfter;
    if (sb) out.push(`\\sb${twip(sb)}`);
    if (sa) out.push(`\\sa${twip(sa)}`);
    const li = ps.indent ?? st.indent, fi = ps.firstLine ?? st.firstLine;
    if (li) out.push(`\\li${twip(li)}`);
    if (fi) out.push(`\\fi${twip(fi)}`);
    if (ps.indentRight) out.push(`\\ri${twip(ps.indentRight)}`);
    if (ps.linePt && ps.linePt > 0) out.push(`\\sl${ps.lineRule === 'exact' ? -twip(ps.linePt) : twip(ps.linePt)}\\slmult0`);
    else {
      const line = ps.line ?? st.line;
      if (line && line !== 1) out.push(`\\sl${Math.round(240 * line)}\\slmult1`);
    }
    // tab stops (RTF 1.9.1, Tabs: the kind and the leader, then \\txN)
    for (const tb of ps.tabs ?? []) out.push(`${tb.kind === 'center' ? '\\tqc' : tb.kind === 'right' ? '\\tqr' : tb.kind === 'decimal' ? '\\tqdec' : ''}${tb.leader === 'dot' ? '\\tldot' : tb.leader === 'hyphen' ? '\\tlhyph' : tb.leader === 'underscore' ? '\\tlul' : ''}\\tx${twip(tb.pos)}`);
    if (ps.keepNext ?? st.keepNext) out.push('\\keepn');
    if (ps.pageBreak) out.push('\\pagebb');
    // its lines, each as far from the text as the file it came from had it, else as here (\\brspN), and its shading
    const space = ps.border ? borderSpace(ps) : {};
    for (const [word, side] of Object.entries(PARA_SIDES)) {
      const line = this.cellLine(word, ps.border?.[side]);
      if (line) out.push(`${line}\\brsp${twip(space[side] ?? usualSpace(side))}`);
    }
    const back = ps.shade ? this.color(ps.shade) : 0;
    if (back) out.push(`\\cbpat${back}`);
    return out.join('') + ' ';
  }

  private runProps(r: TextRun): string {
    const out: string[] = [];
    if (r.font) out.push(`\\f${this.font(r.font)}`);
    if (r.size) out.push(`\\fs${Math.round(r.size * 2)}`);
    if (r.bold) out.push('\\b');
    if (r.italic) out.push('\\i');
    if (r.underline) out.push(`\\${UNDERLINE_WORDS.get(r.ukind ?? '') ?? 'ul'}`);
    if (r.strike) out.push(r.dstrike ? '\\striked1' : '\\strike');
    if (r.sub) out.push('\\sub');
    if (r.sup) out.push('\\super');
    if (r.smallCaps) out.push('\\scaps');
    if (r.allCaps) out.push('\\caps');
    const cf = r.color ? this.color(r.color) : 0, back = r.highlight ? this.color(r.highlight) : 0;
    if (cf) out.push(`\\cf${cf}`);
    if (back) out.push(`\\chcbpat${back}`);
    const under = r.underline && r.ucolor ? this.color(r.ucolor) : 0;
    if (under) out.push(`\\ulc${under}`);
    return out.join('') + this.revWords(r.rev);
  }

  /** A tracked change: its kind, author (its place in \revtbl) and date (RTF 1.9.1, Character Formatting Properties). */
  private revWords(v: string | undefined): string {
    const rev = parseRev(v);
    if (!rev) return '';
    // (deleted text that was itself put in has both)
    if (rev.over) return this.revWords(revText({ kind: 'ins', ...rev.over })) + this.revWords(revText({ ...rev, over: undefined }));
    const del = rev.kind === 'del', a = this.author(rev.author), when = dttmOf(rev.date);
    return (del ? '\\deleted' : '\\revised') + (a ? `\\revauth${del ? 'del' : ''}${a}` : '') + (when !== null ? `\\revdttm${del ? 'del' : ''}${when}` : '');
  }

  /** A picture or a note in a table put in or deleted whole: the group round it says so, as its text's runs do (alone in a text one is accepted, acceptUnkept). */
  private tracked(r: TextRun, body: string): string {
    const words = body && this.revWords(r.rev);
    return words ? `{${words}${body}}` : body;
  }

  /** A paragraph's end (or a line break in it), put in or deleted with Track Changes on where `rev` says so. */
  private end(rev: string | undefined, word: 'par' | 'line' = 'par'): string {
    const words = this.revWords(rev);
    return words ? `{${words}\\${word}}` : `\\${word} `;
  }

  /** A run's text (a formula's digits as subscripts), inside a group with its look. */
  private run(r: TextRun, para?: readonly TextRun[]): string {
    if (!r.text) return '';
    if (r.formula && !r.sub && !r.sup) return this.formulaParts(para, r).map((p) => this.run({ ...r, formula: undefined, sub: p.pos === 'sub' || undefined, sup: p.pos === 'sup' || undefined, text: p.text })).join('');
    const props = this.runProps(r);
    return `{${props}${props ? ' ' : ''}${rtfText(r.text)}}`;
  }

  /**
   * Content as a HYPERLINK field (RTF 1.9.1, Fields): a place in this file as \l's bookmark, a
   * file or web address as it is in other Office files. A backslash in the address is doubled,
   * as field codes write it, and a quote can't be in one.
   */
  private hyperlink(link: string, result: string): string {
    const quoted = (v: string) => rtfText(v.split('\\').join('\\\\').split('"').join('%22'));
    const head = headingLinkPara(link);
    if (head >= 0) link = `#${tocMark(head)}`;
    const { target, place } = link.startsWith('#') ? { target: '', place: link.slice(1) } : officeLink(link);
    const inst = `HYPERLINK${target ? ` "${quoted(target)}"` : ''}${place ? ` \\\\l "${quoted(place)}"` : ''}`;
    return `{\\field{\\*\\fldinst{${inst}}}{\\fldrslt{${result}}}}`;
  }

  /** How the page numbers of the section being written are written (the document's until a later section's start). */
  private get pageFormat(): PageNumFormat | undefined {
    return this.sectFormat === null ? this.t.numFormat : this.sectFormat;
  }
  /** A later section's own format (undefined for 1, 2, 3), once its start is written; null before. */
  private sectFormat: PageNumFormat | undefined | null = null;
  /** The document's sections, worked out once. */
  private secsOf?: Section[];
  /** The section of the text being written. */
  private get at(): Section { return this.secs[this.inSec] ?? this.secs[0]; }
  private inSec = 0;
  private get secs(): Section[] { return (this.secsOf ??= sectionsOf(this.t)); }

  /** A page number's format switch (\\* roman...), when the section's page numbers aren't 1, 2, 3. */
  private pageSwitch(): string {
    const f = this.pageFormat;
    return f && f !== 'decimal' ? `\\* ${PAGE_SWITCHES[f]} ` : '';
  }

  /** A field (RTF 1.9.1, Fields): its code as Word writes it (escaped here), and its result as it is shown now. */
  private field(instr: string, result: string, dirty = false): string {
    // (\\flddirty: to be worked out again when the file is opened, as docx-write's w:dirty, for a list with no page numbers yet)
    return `{\\field${dirty ? '\\flddirty' : ''}{\\*\\fldinst{${rtfText(instr)}}}{\\fldrslt{${result}}}}`;
  }

  /**
   * A table of contents or of figures (Word's TOC field), an index (INDEX) or a table of
   * authorities (TOA, one for each category) with the field codes docx-write gives them, and the
   * lines shown here as their result, each a paragraph: Word works them out again with Update
   * Field. A contents' and a figure list's lines link to their headings and captions, as Word's do
   * (\h). Without the layout here there are no page numbers in them until Word updates them.
   */
  private listObject(o: Extract<DocObject, { kind: 'toc' | 'tof' | 'index' | 'toa' }>, r: TextRun): string {
    const t = this.t;
    // (raised, lowered or a formula where the list's own mark is: not its lines)
    const base: TextRun = { ...r, obj: undefined, link: undefined, sup: undefined, sub: undefined, formula: undefined, text: '' };
    // (as wide as the text is where the list stands: its section's page, and one column of it)
    const { page } = this.at, textW = Math.max(36, pageColumns(page, Math.max(36, page.w - page.left - page.right)).w);
    // (each line a paragraph of the table cell the contents is in, if it is in one: \\intbl, as the cell's other paragraphs)
    const lead = (indent: number, right: boolean) => `\\pard\\plain${this.inCell ? '\\intbl' : ''}\\ql${indent ? `\\li${twip(indent)}` : ''}${right ? `\\tqr\\tldot\\tx${twip(textW)}` : ''} `;
    // (the last line is ended by the paragraph the field is in, after the field's group, where a reader such
    // as Word goes back to that paragraph's properties: the last line's are given again after the field)
    let last = '';
    const lines = (items: { indent: number; right: boolean; body: string }[]) => {
      last = lead(0, false);
      return items.map((it, i) => (i ? '\\par ' : '') + (last = lead(it.indent, it.right)) + it.body).join('');
    };
    // (no page numbers here, so the field is marked to be worked out again, \\flddirty, as docx-write's w:dirty)
    const fieldAt = (instr: string, result: string) => this.field(instr, result, true) + last;
    if (o.kind === 'toc' || o.kind === 'tof') {
      const entries = o.kind === 'toc' ? tocEntries(t, o.levels, this.fields) : tofEntries(t, o.name, this.fields);
      const links = o.kind === 'tof' || !o.noLinks;
      const instr = o.kind === 'toc' ? ` TOC \\o "1-${o.levels}"${links ? ' \\h' : ''} \\z \\u ` : o.name ? ` TOC \\h \\z \\c "${captionSwitch(o.name)}" ` : ' TOC \\h \\z \\t "Caption,1" ';
      return fieldAt(instr, lines(entries.map((e) => {
        // (the tab in the last piece's own group, where that is on its line)
        const runs: TextRun[] = entryRuns(e, base), end = runs[runs.length - 1];
        if (end.sub || end.sup) runs.push({ ...base, text: '\t' }); else end.text += '\t';
        const shown = runs.map((x) => this.run(x)).join('');
        return { indent: o.kind === 'toc' ? (e.level - 1) * TOC_INDENT : 0, right: true, body: links ? this.hyperlink(`#${entryMark(e)}`, shown) : shown };
      })));
    }
    const item = (it: ListItem, right: boolean, sep = ', ', between = ', '): { indent: number; right: boolean; body: string } => {
      let body = this.run({ ...base, bold: it.level === 0 || base.bold, text: it.text });
      if (it.level) {
        it.pages.forEach((pg, k) => { body += this.run({ ...base, text: k === 0 ? (right ? '\t' : sep) : between }) + this.run({ ...base, bold: pg.bold || base.bold, italic: pg.italic || base.italic, text: pg.label }); });
        if (it.see) { const w = it.see.split(/\s+/)[0]; body += this.run({ ...base, text: it.pages.length || !right ? '. ' : '\t' }) + this.run({ ...base, italic: true, text: w }) + this.run({ ...base, text: it.see.slice(w.length) }); }
      }
      return { indent: it.level > 1 ? INDEX_INDENT * (it.level - 1) : 0, right: right && it.level > 0, body };
    };
    if (o.kind === 'index') return fieldAt(indexInstr(o), lines(indexItems(this.listed, () => '', o.letters, this.notListed).map((it) => item(it, !!o.right, indexSep(o), pageSep(o)))));
    const cats = o.cat ? [o.cat] : [...new Set(authorities(this.listed, this.notListed).map((a) => a.cat))].sort((a, b) => a - b);
    if (!cats.length) cats.push(1);
    return cats.map((c, k) => (k ? '\\par ' : '') + fieldAt(toaInstr(c, o.passim), lines(toaItems(this.listed, c, () => '', o.passim, this.notListed).map((it) => item(it, true))))).join('');
  }

  private async object(r: TextRun): Promise<string> {
    const id = r.obj!;
    const o = this.t.objects[id];
    if (!o) return '';
    const shown = this.fields.get(id);
    // a page number, or the number of pages, as Word's PAGE and NUMPAGES fields (worked out by Word on each page), what it shows here as their result
    if (o.kind === 'field' && (o.code === 'page' || o.code === 'numpages')) {
      // (the page number in the document's format, i, ii, iii and the like: shown so, as odt.ts shows it)
      // (one from Word with a switch of its own, PAGE \\* roman: that instruction, and the number in its format)
      if (o.instr) return this.field(o.instr, this.run({ ...r, obj: undefined, text: shown || pageNumberAs(o, o.code === 'numpages' ? String(this.pageTotal) : '1') }));
      const fmt = o.code === 'page' && this.pageFormat && this.pageFormat !== 'decimal' ? this.pageFormat : null;
      const raw = shown || (o.code === 'numpages' ? String(this.pageTotal) : '1');
      const text = fmt && /^\d+$/.test(raw) ? formatNumber(Number(raw), fmt) : raw;
      return this.field(o.code === 'page' ? ` PAGE ${this.pageSwitch()}` : ' NUMPAGES ', this.run({ ...r, obj: undefined, text }));
    }
    // a caption's or a compound's number: Word's SEQ field as docx-write writes it, the number shown here as its result (a table of figures counts them)
    if (o.kind === 'seq') {
      const name = /\s/.test(o.name) ? `"${o.name}"` : o.name;
      // (one kept as Word had it: its own switches, so Word's Update Field gives what it gave)
      // (a hidden one, which Word counts but does not show: its cached number as the result, in hidden text (\\v) so Update Field keeps it hidden)
      const result = this.run({ ...r, obj: undefined, text: (o.hidden ? o.text || String(this.seqCounts.get(id) ?? '') : shown) ?? '' });
      const field = this.field(` SEQ ${name} ${o.switches !== undefined ? `${o.switches} ` : '\\* ARABIC \\* CHARFORMAT '}`, result);
      const seq = o.hidden ? `{\\v ${field}}` : field;
      if (!this.refTargets.has(id)) return seq;
      // (one a cross-reference points at is in a bookmark, the name docx-write.ts gives it: RTF 1.9.1, Bookmarks; the caption's own, which
      // paragraph() started before its label, ends here; a compound's number, or one with no caption paragraph start, is bookmarked alone)
      const mark = this.markOf(id);
      if (this.refOpen.delete(id)) { this.refDone.add(id); return `${seq}{\\*\\bkmkend ${mark}}`; }
      if (this.refDone.has(id) || this.marksWritten.has(mark.toLowerCase())) return seq;
      this.marksWritten.add(mark.toLowerCase());
      return `{\\*\\bkmkstart ${mark}}${seq}{\\*\\bkmkend ${mark}}`;
    }
    // a cross-reference to a caption number: Word's REF field to that bookmark, showing the text it shows here
    if (o.kind === 'ref' && this.refTargets.has(o.target)) {
      return this.field(` REF ${this.markOf(o.target)} \\h \\* CHARFORMAT `, this.run({ ...r, obj: undefined, text: shown ?? '' }));
    }
    // a drop-down form field: Word's, with its entries (up to the 25 Word's can have, formItems; one whose choice is none of them is the text it shows)
    if (o.kind === 'form' && o.type === 'drop' && o.items?.length) {
      const items = formItems(o), at = o.value === undefined ? 0 : items.indexOf(o.value);
      if (at >= 0) {
        if (o.items.length > items.length) this.deps.warn?.(FORM_ITEMS_NOTE);
        const name = (o.name ?? '').replace(/[^\w]/g, '').slice(0, 20);
        const settings = `\\fftype2\\ffres${at}\\ffhaslistbox1${name ? `{\\*\\ffname ${name}}` : ''}\\ffdefres0${items.map((s) => `{\\*\\ffl ${rtfText(s)}}`).join('')}`;
        return `{\\field{\\*\\fldinst{FORMDROPDOWN }{\\*\\formfield{${settings}}}}{\\fldrslt{${this.run({ ...r, obj: undefined, text: shown ?? '' })}}}}`;
      }
    }
    // (the words that stand for an embedded part not shown here, which only a Word file can hold)
    if (chunkKey(o)) this.deps.warn?.(chunkLostNote(this.t, o));
    if (shown !== undefined && o.kind !== 'note') return this.run({ ...r, obj: undefined, text: shown });
    // (another field in a header or footer: what it shows on the first page)
    if (o.kind === 'field') return this.run({ ...r, obj: undefined, text: hfFieldText(o, this.t, '1', this.pageTotal, this.pageOf, this.fieldCache, 0, this.fields, this.deps.gone) });
    // a bibliography: each entry on a line of its own (a plain newline is nothing in RTF), its number or label before it, its text as the style prints it
    if (o.kind === 'bib') {
      const base: TextRun = { ...r, obj: undefined, link: undefined };
      const entries: string[] = [];
      for (const e of bibliography(this.t, this.deps.gone, r.obj)) {
        entries.push(await this.runs([{ ...base, text: `${e.label}\t` }, ...e.pieces.map((p): TextRun => ({ ...base, bold: p.bold, italic: p.italic, underline: p.underline, smallCaps: p.smallCaps, sup: p.sup, sub: p.sub, link: p.link, text: p.text }))]));
      }
      // (plain text, every one: Word's BIBLIOGRAPHY field would be redone from Word's own source list, empty
      // here, and a reference manager's (Zotero's, Mendeley's, EndNote's) from citation fields RTF doesn't keep)
      return entries.join('\\line ');
    }
    // a table of contents, a table of figures, an index or a table of authorities: Word's field, its lines as shown here as its result
    if (o.kind === 'toc' || o.kind === 'tof' || o.kind === 'index' || o.kind === 'toa') return this.listObject(o, r);
    if (o.kind === 'note') {
      // (a note's own pictures and citations are in it, as the text they show; another note or a text box can't be)
      if (this.nested) { this.deps.warn?.(RTF_NESTED_NOTE); return ''; }
      this.nested++;
      // (its own mark, not \\chftn's number, which would be counted: RTF 1.9.1, Footnotes)
      const mark = o.mark ? ` ${rtfText(o.mark)}` : '\\chftn';
      let inner = '';
      try {
        const paras = splitParagraphs(o.runs), ends = endRevs(o.runs);
        // (its paragraphs with their own settings, but no page of their own, which a note's are not read with)
        const ps = fitParas(o.paras, paras.length).map(({ style: _s, pageBreak: _p, ...p }): ParaStyle => p);
        const at = this.listing(ps);
        const groups = lineGroups(ps);
        for (let k = 0; k < groups.length; k++) inner += (k ? this.end(ends[groups[k][0] - 1]) : '') + await this.lines(groups[k], paras, ps, at(groups[k][0]), at, ends, false, undefined, k ? '' : `{\\super${mark}} `);
      } finally { this.nested--; }
      return `{${this.runProps({ ...r, sup: true, obj: undefined, text: '' })}${mark}}${this.tracked(r, `{\\footnote${o.end ? '\\ftnalt' : ''}${inner}}`)}`;
    }
    if (o.kind === 'textbox') return await this.textBox(o, r);
    if (o.kind === 'picture') {
      // (a chart's picture drawn from its data now: the one kept with it is old once the chart was changed another way)
      // (drawn at the size it is placed at, so its text is the size it is shown; its pixel size is its own)
      const pw = o.w * pictureScale(o.scale), ph = o.h * pictureScale(o.scale);
      // (and drawn whole into its box, as on the page: a crop or settings left on it are not worked into the new picture)
      const shown = o.chart ? { ...o, ...chartPictureAs(o.chart, pw, ph, o.src) } : o;
      const got = await shownSrc(shown, this.deps);
      return got === null ? '' : this.tracked(r, await this.picture(got.src, pw, ph, got.worked ? undefined : shown.px, shown.crop, turnOf(o)));
    }
    // (a turned or flipped drawing goes upright: said so)
    if (o.kind === 'drawing' && turnOf(o) && !emptyContents(o.contents)) this.deps.warn?.(TURN_PICTURE_NOTE);
    if (o.kind === 'drawing' && this.deps.picture) {
      // (a drawing that can't be drawn is a gray box with the note below, never an aborted save)
      let pic: Awaited<ReturnType<NonNullable<RtfDeps['picture']>>> = null;
      try { pic = await this.deps.picture(o.contents, this.t.drawingStyle, o.frame, { svg: false, emf: false }); } catch { pic = null; }
      // (a drawing with something in it whose picture can't be made: a light gray box in its place, and said so; a figure with nothing in it yet has nothing to show)
      if (!pic && !emptyContents(o.contents)) { this.deps.warn?.(PICTURE_STANDIN_FLAT_NOTE); pic = placeholderPicture(o.contents, o.frame); }
      if (pic) return this.tracked(r, await this.pictureBytes(pic.png, 'png', pic.w * pictureScale(o.scale), pic.h * pictureScale(o.scale)));
    }
    // (a figure with nothing in it yet: nothing to show and nothing left out, so no note)
    if (o.kind === 'drawing' && emptyContents(o.contents)) return '';
    if (o.kind === 'math') return this.run({ ...r, obj: undefined, text: o.tex });
    if (o.kind === 'table') this.deps.warn?.(RTF_NESTED_NOTE);
    // (nothing above was written: said so, rather than left out without a word)
    else this.deps.warn?.(RTF_LEFT_OUT_NOTE);
    return '';
  }

  /** A picture: PNG and JPEG as they are, others (GIF, BMP, WebP, SVG) as PNG when they can be made one. */
  private async picture(src: string, w: number, h: number, px?: { w: number; h: number }, crop?: { l: number; t: number; r: number; b: number }, turn?: { rot: number; flipH: boolean; flipV: boolean } | null): Promise<string> {
    let got: { mime: string; bytes: Uint8Array };
    try { got = fromDataUrl(src); } catch { this.deps.warn?.(RTF_PICTURE_NOTE); return ''; }
    // (by its usual name: image/pjpeg is a JPEG)
    const mime = canonicalPicture(got.mime);
    got.bytes = asPictureFile(mime, got.bytes);
    // turned or flipped (Arrange > Rotate): the picture as it is seen, in its turned bounding box (RTF's \pict has no turn of its own)
    if (turn) {
      const part = await croppedPart(got.bytes, mime, crop ?? NO_CROP, w, h, this.deps, turn);
      if (part) { const box = turnedSize(w, h, turn.rot); return this.pictureBytes(part, 'png', box.w, box.h); }
      // (a crop that can't be made leaves the picture out, as below; a turn that can't be made leaves it upright)
      if (cuts(crop)) { this.deps.warn?.(CROP_PICTURE_NOTE); return ''; }
      this.deps.warn?.(TURN_PICTURE_NOTE);
    }
    // cropped: only the part shown goes in the file (\piccrop would keep the rest in it, to be uncropped by anyone)
    if (cuts(crop)) {
      const part = await croppedPart(got.bytes, mime, crop, w, h, this.deps);
      if (!part) { this.deps.warn?.(CROP_PICTURE_NOTE); return ''; }
      return this.pictureBytes(part, 'png', w, h, px && { w: Math.max(1, Math.round(px.w * (1 - crop.l - crop.r))), h: Math.max(1, Math.round(px.h * (1 - crop.t - crop.b))) });
    }
    if (mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png') {
      const up = await uprightPicture({ ...got, mime }, this.deps.svgToPng);
      return this.pictureBytes(up.bytes, up.mime === 'image/png' ? 'png' : 'jpeg', w, h, up.bytes === got.bytes ? px : undefined);
    }
    // (a metafile a PNG can't be made of goes in as it is, a WMF without its file's placeable header, which RTF has no place for)
    if (mime === 'image/x-wmf') return this.pictureBytes(isPlaceable(got.bytes) ? got.bytes.subarray(PLACEABLE_SIZE) : got.bytes, 'wmf', w, h);
    let png: Uint8Array | null = null;
    try {
      if (mime === 'image/svg+xml') {
        const k = 300 / 72;
        png = this.deps.svgToPng ? await this.deps.svgToPng(new TextDecoder().decode(got.bytes), Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))) : null;
        px = undefined;
      } else png = this.deps.pictureToPng ? await this.deps.pictureToPng(got.bytes, mime) : null;
    } catch {
      png = null;
    }
    if (!png && mime === 'image/x-emf') return this.pictureBytes(got.bytes, 'emf', w, h);
    if (!png) { this.deps.warn?.(RTF_PICTURE_NOTE); return ''; }
    return this.pictureBytes(png, 'png', w, h, px);
  }

  /** The large pictures written, by their print, with their text; how much text all pictures take, and those shown again; and the smaller copies made. */
  private written = new Map<string, { bytes: Uint8Array; hex: string }>();
  private pictureText = 0;
  private againText = 0;
  private smaller = new Map<string, { of: Uint8Array; small: SmallerCopy | null; /** A JPEG's copy was tried as a PNG too. */ png?: boolean }>();
  /** The picture a print was first met with, so the smaller copies of one picture at many sizes hold it once. */
  private met = new Map<string, Uint8Array>();

  /** A picture's bytes as text, or those of a smaller copy (`px`) when there is no room for it whole; null when there is none for either. */
  private async pictureHex(bytes: Uint8Array, kind: 'png' | 'jpeg' | 'emf' | 'wmf', w: number, h: number): Promise<{ hex: string; as?: SmallerCopy['kind']; px?: { w: number; h: number } } | null> {
    const size = bytes.length * 2 + Math.ceil(bytes.length / 64), print = bytesHash(bytes), was = this.written.get(print);
    const again = !!was && sameBytes(was.bytes, bytes);
    const room = this.deps.room ?? { again: AGAIN_TEXT, all: PICTURE_TEXT };
    const fits = this.pictureText + size <= room.all;
    if (!fits || (again && this.againText + size > room.again)) {
      const px = { w: Math.max(1, Math.round((w * SMALLER_DPI) / 72)), h: Math.max(1, Math.round((h * SMALLER_DPI) / 72)) }, key = `${print} ${px.w}x${px.h}`;
      let made = this.smaller.get(key);
      const first = this.met.get(print), of = first && sameBytes(first, bytes) ? first : again ? was.bytes : bytes;
      if (!first) this.met.set(print, of);
      if (!made || !sameBytes(made.of, bytes)) this.smaller.set(key, (made = { of, small: await this.smallerCopy(bytes, kind, px) }));
      const goesIn = (c: SmallerCopy | null) => !!c && c.bytes.length < bytes.length && this.pictureText + c.bytes.length * 2.1 <= room.all;
      // (no room for the copy as a JPEG: a drawing or a flat color can be smaller as a PNG)
      if (made.small?.kind === 'jpeg' && !made.png && !goesIn(made.small)) {
        made.png = true;
        const png = await this.smallerCopy(bytes, kind, px, true);
        if (png && png.bytes.length < made.small.bytes.length) made.small = png;
      }
      const { small } = made;
      if (small && goesIn(small)) {
        this.deps.warn?.(RTF_SMALLER_NOTE);
        this.pictureText += small.bytes.length * 2.1;
        return { hex: hexLines(small.bytes), as: small.kind, px };
      }
      if (!fits) { this.deps.warn?.(RTF_TOO_LARGE_NOTE); return null; }
    }
    this.pictureText += size;
    if (again) { this.againText += size; return { hex: was.hex }; }
    const hex = hexLines(bytes);
    if (!was) this.written.set(print, { bytes, hex });
    return { hex };
  }

  /** A picture at `px` pixels, a JPEG as a JPEG (as a PNG a photo is often larger than it was), or null when it can't be made (a metafile, which goes in as it is only when it can't be drawn here, or no page to draw on). */
  private async smallerCopy(bytes: Uint8Array, kind: 'png' | 'jpeg' | 'emf' | 'wmf', px: { w: number; h: number }, asPng = false): Promise<SmallerCopy | null> {
    if (!this.deps.svgToPng || (kind !== 'png' && kind !== 'jpeg') || px.w * px.h > 12e6 || Math.max(px.w, px.h) > 8000) return null;
    try {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px.w}" height="${px.h}" viewBox="0 0 ${px.w} ${px.h}"><image width="${px.w}" height="${px.h}" preserveAspectRatio="none" href="${dataUrl(bytes, `image/${kind}`)}"/></svg>`;
      const jpeg = kind === 'jpeg' && !asPng ? await this.deps.svgToJpeg?.(svg, px.w, px.h) : null;
      return jpeg ? { bytes: jpeg, kind: 'jpeg' } : { bytes: await this.deps.svgToPng(svg, px.w, px.h), kind: 'png' };
    } catch { return null; }
  }

  private async pictureBytes(bytes: Uint8Array, kind: 'png' | 'jpeg' | 'emf' | 'wmf', w: number, h: number, px?: { w: number; h: number }): Promise<string> {
    const got = await this.pictureHex(bytes, kind, w, h);
    if (!got) return '';
    const { hex } = got;
    if (got.px) px = got.px;
    if (got.as) kind = got.as;
    // (a metafile's size is in hundredths of a millimeter; 8 is MM_ANISOTROPIC, stretched to the size given: RTF 1.9.1, Pictures)
    if (kind === 'emf' || kind === 'wmf') return `{\\pict\\${kind === 'emf' ? 'emfblip' : 'wmetafile8'}\\picw${Math.round((w * 2540) / 72)}\\pich${Math.round((h * 2540) / 72)}\\picwgoal${twip(w)}\\pichgoal${twip(h)}\n${hex}}`;
    const pw = px?.w ?? Math.round(w / 0.75), ph = px?.h ?? Math.round(h / 0.75);
    return `{\\pict\\${kind}blip\\picw${pw}\\pich${ph}\\picwgoal${twip(w)}\\pichgoal${twip(h)}\n${hex}}`;
  }

  /** A text box as a shape with its text (RTF 1.9.1, Drawing Object Properties: \shp, \shpinst, \shptxt). */
  private async textBox(o: Extract<DocObject, { kind: 'textbox' }>, anchor: TextRun): Promise<string> {
    if (isInkObject(o)) { this.deps.warn?.(RTF_INK_NOTE); return ''; }
    if (this.nested) { this.deps.warn?.(RTF_NESTED_NOTE); return ''; }
    this.nested++;
    let body = '';
    try {
      // (the text in the document's font and size where it has none of its own, as a box shows it)
      const N = styleOf(this.t, {});
      const runs = o.runs.map((r) => (r.font && r.size ? r : { ...r, font: r.font ?? N.font, size: r.size ?? N.size }));
      const paras = splitParagraphs(runs), ends = endRevs(runs);
      const ps = fitParas(o.paras ?? [], paras.length);
      const at = this.listing(ps);
      for (const g of lineGroups(ps)) body += await this.lines(g, paras, ps, at(g[0]), at, ends) + this.end(ends[g[g.length - 1]]).trimEnd() + '\n';
    } finally { this.nested--; }
    const f = o.float;
    // (its size and place within a page's, as a damaged file's needn't be)
    const x = twip(boxLen(f.x, -BOX_MAX, 0)), y = twip(boxLen(f.y, -BOX_MAX, 0));
    const w = boxLen(o.w, 1, 144);
    // (a box with no height of its own is as tall as its lines)
    const h = boxLen(o.h ?? Math.round(splitParagraphs(o.runs).length * (o.runs.find((r) => r.size)?.size ?? 12) * 1.4 + 7.2), 1, 72);
    const wr = f.wrap === 'topBottom' ? 1 : f.wrap === 'square' ? 2 : 3;
    this.boxes++;
    const shape = `{\\shp{\\*\\shpinst\\shpleft${x}\\shptop${y}\\shpright${x + twip(w)}\\shpbottom${y + twip(h)}\\shpfhdr0\\shpbx${f.xFrom === 'page' ? 'page' : 'margin'}\\shpby${f.yFrom === 'page' ? 'page' : f.yFrom === 'margin' ? 'margin' : 'para'}\\shpwr${wr}\\shpwrk0\\shpfblwtxt${f.wrap === 'behind' ? 1 : 0}\\shpz0\\shplid${1024 + this.boxes}{\\sp{\\sn shapeType}{\\sv 202}}{\\sp{\\sn fFilled}{\\sv 0}}{\\shptxt ${body}}}}`;
    // (the anchor in the look of the text it stands in, as a note's mark is: the shape's group read back takes its enclosing group's formatting)
    const props = this.runProps({ ...anchor, obj: undefined, text: '' });
    return props ? `{${props} ${shape}}` : shape;
  }

  /**
   * One paragraph's start and text (not its end): its properties, its bookmarks, its number or
   * bullet (in its list, with the typed marker and the old-style marking for programs that read
   * neither), then its runs.
   */
  private async paragraph(ps: ParaStyle, rs: TextRun[], li: { no: number; marker: string | null }, inTable = false, own?: string, start = '', end?: string, before?: string): Promise<string> {
    const named = this.namedMarks(ps, own);
    const lead = li.no ? `{\\*\\pn${ps.list === 'bullet' ? '\\pnlvlblt' : '\\pnlvlbody\\pndec'}}{\\listtext ${rtfText(li.marker!)}\\tab}` : '';
    const props = this.paraProps(ps.list ? { ...ps, indent: ps.indent ?? 18 * ((ps.level ?? 0) + 1), firstLine: ps.firstLine ?? -18 } : ps, inTable, li.no);
    // a caption a cross-reference points at: its bookmark starts here, before the label, and ends after the number (as docx-write.ts does), so
    // the REF field shows the label and the number, as it does here; a compound's number alone is bookmarked where it is (object)
    const open = this.refStarts(rs);
    // (a column break before it, as Word has it in the text: in the body only)
    const column = ps.colBreak && !inTable && !this.nested ? '{\\column}' : '';
    return props + column + start + named.map((m) => `{\\*\\bkmkstart ${rtfText(m)}}`).join('') + lead + this.markFields(ps, markedWith(rs, end, before)) + open + await this.runs(rs) + named.map((m) => `{\\*\\bkmkend ${rtfText(m)}}`).join('');
  }

  /**
   * The bookmarks of the captions a cross-reference points at, started at the start of a line (a paragraph's first, or one after a line break) for
   * each caption number in it, ended by object() after its number: the label and the number, as REF shows them (a second number in the line has
   * the line's text before it too, as the reference's own text has it).
   */
  private refStarts(rs: TextRun[]): string {
    let open = '';
    for (const r of rs) {
      const id = r.obj;
      if (id === undefined || !this.refTargets.has(id) || this.isCompound(id) || this.refOpen.has(id) || this.refDone.has(id) || this.marksWritten.has(this.markOf(id).toLowerCase())) continue;
      this.refOpen.add(id);
      this.marksWritten.add(this.markOf(id).toLowerCase());
      open += `{\\*\\bkmkstart ${this.markOf(id)}}`;
    }
    return open;
  }

  /** A table's paragraph's bookmarks (moved onto it as a file was read), written just before the table, empty, so links to them still find it. `own`: the one a table of figures' line for a caption in the table goes to. */
  private tableMarks(ps: ParaStyle, own?: string): string {
    return this.namedMarks(own ? { ...ps, marks: [...new Set([...(ps.marks ?? []), own])] } : ps, own).map((m) => `{\\*\\bkmkstart ${rtfText(m)}}{\\*\\bkmkend ${rtfText(m)}}`).join('');
  }

  /** The tracked change of the table being written, where it is deleted or put in whole. */
  private cutTable: string | undefined;
  /** The index entries and citations of tables' own paragraphs, each with its table's tracked change, if any (docx-write.ts has the same). */
  private tableEntries = new Map<object, string | undefined>();

  /** A paragraph's (or a line's) index entries and marked citations: Word's XE and TA fields, with no result, as docx-write writes them (so Update Field finds them for an INDEX or a TOA). */
  private markFields(ps: ParaStyle, cut = this.cutTable): string {
    // (those of a paragraph or a table deleted or put in whole are part of the change: Word would list them again)
    // (and those of a table's own paragraph, in its first cell, are in the table's change, not in that of the cell's text)
    const field = (m: object, instr: string) => { const by = this.tableEntries.has(m) ? this.tableEntries.get(m) : cut, f = this.field(instr, ''); return by ? `{${this.revWords(by)}${f}}` : f; };
    return [...(ps.xe ?? []).map((m) => field(m, xeInstr(m))), ...(ps.ta ?? []).map((m) => field(m, taInstr(m)))].join('');
  }

  /** A paragraph's bookmarks to write: each name once in the file (but movedMarks); an old contents' _Toc mark no link goes to, or one now another heading's (not `own`), left out. */
  private namedMarks(ps: ParaStyle, own?: string): string[] {
    return (ps.marks ?? []).filter((m) => {
      if (!m || (this.marksWritten.has(m.toLowerCase()) && !this.movedMarks.has(m.toLowerCase()))) return false;
      // (a caption mark of this program's own naming, read back from an earlier save: written fresh round the caption where one is pointed at, else not at all, unless a link here goes to it)
      // (or its fallback name, with a count before the number, where a link kept the usual one: ownRefName)
      if (this.ownRefName(m) && !this.usedMarks.has(m.toLowerCase())) return false;
      if (m !== own && (this.freshMarks.has(m) || (/^_Toc/i.test(m) && !this.usedMarks.has(m.toLowerCase())))) return false;
      this.marksWritten.add(m.toLowerCase());
      return true;
    });
  }

  private async runs(rs: TextRun[]): Promise<string> {
    let out = '';
    for (let i = 0; i < rs.length;) {
      const r = rs[i];
      if (r.link) {
        // the content of one link (text, and a picture or other object in it), together
        let j = i, result = '';
        for (; j < rs.length && rs[j].link === r.link; j++) {
          const x = rs[j];
          result += x.obj !== undefined ? await this.object(x) : this.run(x, rs);
        }
        out += this.hyperlink(r.link, result);
        i = j;
        continue;
      }
      out += r.obj !== undefined ? await this.object(r) : this.run(r, rs);
      i++;
    }
    return out;
  }

  /** Text above or below a table (its title, its footnotes), as paragraphs of their own. */
  private async tableText(runs: TextRun[], k = 1, base = 12, pageBreak = false, rev?: string): Promise<string> {
    let out = '';
    // (those of a table inserted or deleted with tracked changes are so with it, their paragraph marks too, as Word's writer saves them)
    const end = this.end(rev).trimEnd();
    if (rev) runs = runs.map((r) => ({ ...r, rev: r.rev ?? rev }));
    // (a run with no size of its own is at RTF's default, 12 pt: \\fsN is 24 when not given, RTF 1.9.1)
    for (const rs of splitParagraphs(runs)) out += `\\pard\\plain\\ql${pageBreak && !out ? '\\pagebb' : ''} ${await this.runs(k === 1 ? rs : rs.map((r) => ({ ...r, size: (r.size ?? base) * k })))}${end}\n`;
    return out;
  }

  /** One side of a cell's or paragraph's lines (RTF 1.9.1, Table Definitions and Paragraph Borders); '' for none. */
  private cellLine(word: string, b: BorderLine | null | undefined): string {
    if (!b || b.style === 'none') return '';
    const w = Math.max(5, Math.round(b.w * TWIP) || 0);
    // (\\brdrwN is at most 75: a thicker single line is \\brdrth, twice as thick as its N says)
    const thick = b.style === 'single' && w > 75;
    // (its own kind as a Word file or an .rtf had it, while it is still drawn as read; not a single line too thick to be given with its kind)
    const own = thick ? undefined : BORDER_WORDS.get(wordKind(b));
    const kind = own ? `\\${own}` : thick ? '\\brdrth' : { single: '\\brdrs', double: '\\brdrdb', dotted: '\\brdrdot', dashed: '\\brdrdash' }[b.style];
    const color = this.color(b.color);
    return `\\${word}${kind}\\brdrw${Math.min(75, thick ? Math.round(w / 2) : w)}${color ? `\\brdrcf${color}` : ''}`;
  }

  /** A table; `pageBreak` when it starts a new page (its first paragraph's \\pagebb: its title's, else its first cell's, as Word has it); `of`: the paragraph it stands in; `rev`: its tracked change, on its text and each row's end, where Word keeps the mark of a row deleted or inserted. */
  private async table(tb: TableData, pageBreak = false, of?: ParaStyle, rev?: string): Promise<string> {
    const forget = noteTableEntries(this.tableEntries, of, rev ?? this.cutTable);
    // its lines, shading and text as its style, its cells' own and its lines (grid, ACS, none) draw them
    const res = resolveTable(tb, this.t.tableStyles);
    const rowMark = this.revWords(rev);
    const marked = (runs: TextRun[]): TextRun[] => (rowMark ? runs.map((r) => ({ ...r, rev: r.rev ?? rev })) : runs);
    // (in the document's font and size where they have none of their own, as they are shown: with no \\fs a reader takes 12 pt)
    const N = styleOf(this.t, {}), sized = (runs: TextRun[], ps?: ParaStyle): TextRun[] => { const st = ps?.style ? styleOf(this.t, ps) : N; return runs.map((r) => (r.font && r.size ? r : { ...r, font: r.font ?? st.font, size: r.size ?? st.size })); };
    const styled = (cell: TableCell, look: CellText | undefined): TextRun[] => marked(look ? cell.runs.map((r) => ({ ...r, bold: r.bold ?? look.bold, italic: r.italic ?? look.italic, color: r.color ?? look.color })) : cell.runs);
    // its title above it and its footnotes below it, as Word's writer saves them (at NOTE_SCALE of the size)
    let out = tb.title?.some((r) => r.text) ? await this.tableText(sized(tb.title), 1, N.size, pageBreak, rev) : '';
    const cellBreak = pageBreak && !out;
    for (let r = 0; r < tb.rows.length; r++) {
      const row = tb.rows[r];
      let x = 0;
      // (the heading rows, which Word repeats on each page: \\trhdr)
      out += `\\trowd\\trgaph108${r < tb.head && !tb.noRepeat ? '\\trhdr' : ''}`;
      // merged cells (RTF 1.9.1: \\clmgf / \\clmrg across, \\clvmgf / \\clvmrg down)
      tb.cols.forEach((w, c) => {
        x += w;
        const o = coveringCell(tb, r, c);
        const cell = row[c];
        let merge = '';
        if (o.r === r && o.c === c) {
          if ((cell?.span ?? 1) > 1) merge += '\\clmgf';
          if ((cell?.rowSpan ?? 1) > 1) merge += '\\clvmgf';
        } else {
          if (o.c < c) merge += '\\clmrg';
          else if ((tb.rows[o.r]?.[o.c]?.span ?? 1) > 1) merge += '\\clmgf';
          if (o.r < r) merge += '\\clvmrg';
        }
        // (in the order of RTF 1.9.1's <celldef>: merges, alignment, lines, shading)
        const va = tb.rows[o.r]?.[o.c]?.valign, dir = tb.rows[o.r]?.[o.c]?.textDir, shade = res.fill[o.r]?.[o.c], fill = shade ? this.color(shade) : 0;
        out += merge + (va === 'center' ? '\\clvertalc' : va === 'bottom' ? '\\clvertalb' : '') +
          this.cellLine('clbrdrt', res.h[r][c]) + this.cellLine('clbrdrl', res.v[r][c]) + this.cellLine('clbrdrb', res.h[r + 1][c]) + this.cellLine('clbrdrr', res.v[r][c + 1]) +
          `${fill ? `\\clcbpat${fill}` : ''}${dir && Object.hasOwn(FLOW_WORDS, dir) ? FLOW_WORDS[dir] : ''}\\cellx${twip(x)}`;
      });
      out += '\n';
      for (let c = 0; c < tb.cols.length; c++) {
        const cell = row[c] ?? { runs: [{ text: '' }] };
        const words = styled(cell, res.text[r]?.[c]), paras = splitParagraphs(words), ends = endRevs(words);
        const ca = docCellAlign(tb, r, c);
        // (the index entries and marked citations of the table's own paragraph, `of`, in its first cell: a table has no paragraph of its own in the file)
        let ps = withTableMarks(fitParas(cell.paras, paras.length).map((p) => ({ ...p, align: p.align ?? ca })), r || c ? undefined : of);
        if (cellBreak && !r && !c) ps = [{ ...ps[0], pageBreak: true }, ...ps.slice(1)];
        paras.forEach((rs, k) => { paras[k] = sized(rs, ps[k]); });
        const at = this.listing(ps);
        const was = this.inCell, cut = this.cutTable;
        this.inCell = true;
        this.cutTable = rev ?? cut;
        try {
          const groups = lineGroups(ps);
          for (let k = 0; k < groups.length; k++) out += (k ? this.end(ends[groups[k][0] - 1]) : '') + await this.lines(groups[k], paras, ps, at(groups[k][0]), at, ends, true);
        } finally { this.inCell = was; this.cutTable = cut; if (!r && !c) forget(); }
        out += '\\cell ';
      }
      out += rowMark ? `{${rowMark}\\row}\n` : '\\row\n';
    }
    // (no \\pard here: every paragraph after the table starts with its own, and one with nothing after it would read back as an empty paragraph before a section break)
    if (tb.notes?.some((r) => r.text)) out += '\n' + await this.tableText(tb.notes.map((r) => (r.font ? r : { ...r, font: N.font })), NOTE_SCALE, tb.size ?? N.size, false, rev);
    return out;
  }

  /**
   * The section's page settings and its headers and footers (RTF 1.9.1, Headers and Footers):
   * \\header and \\footer, or \\headerr and \\footerr for odd pages with \\headerl and \\footerl for
   * even ones (\\facingp, Different Odd & Even Pages), and \\headerf and \\footerf for the first page
   * (\\titlepg, Different First Page, also how a first page goes without its number). A plain one
   * as Word's paragraph: its left, centre and right text at the tab stops, the page number a PAGE field.
   */
  async headersFooters(): Promise<string> {
    const t = this.t, hf = t.hf;
    // (written after the body: the first section's page numbers are the document's, not the last section's)
    this.sectFormat = null;
    const { groups, titlepg } = await this.hfGroups(hf, t.page);
    const start = Number.isFinite(hf.start) && hf.start !== 1 ? `\\pgnstarts${Math.round(hf.start)}\\pgnrestart` : '';
    // (1, 2, 3 is said too where a field has a format of its own, or a reader could take that one for the document's)
    const ownFormat = Object.values(t.objects).some((o) => o.kind === 'field' && o.code === 'page' && !!o.instr);
    const fmt = t.numFormat && t.numFormat !== 'decimal' ? `\\${PGN_WORDS[t.numFormat]}` : ownFormat ? '\\pgndec' : '';
    // (Different Odd & Even Pages is the document's in RTF: on when any section has it)
    const facing = this.facing;
    return `${facing ? '\\facingp' : ''}\\sectd${colsWords(t.page)}\\headery${twip(t.page.header ?? 36)}\\footery${twip(t.page.footer ?? 36)}${start}${fmt}${titlepg ? '\\titlepg' : ''}${groups.length ? '\n' : ''}${groups.join('\n')}`;
  }

  /**
   * A later section's start (RTF 1.9.1, Section Formatting Properties): \\sectd and how it starts
   * (\\sbknone, \\sbkeven, \\sbkodd, else a new page), its paper and margins (\\pgwsxn ...),
   * its page numbers started again (\\pgnrestart, \\pgnstarts) or carried on (\\pgncont) and their
   * format, and its own headers and footers; a section with none of its own takes the section
   * before's (Word's Link to Previous), with its own Different First Page (\\titlepg).
   */
  private async sectionStart(s: SectionBreak, sec: Section): Promise<string> {
    const page = sec.page;
    const out = ['\\sectd', s.kind === 'continuous' ? '\\sbknone' : s.kind === 'evenPage' ? '\\sbkeven' : s.kind === 'oddPage' ? '\\sbkodd' : '\\sbkpage'];
    // (always its paper and margins: \\sectd puts the document's back, where a section here without
    // its own takes the section before's)
    out.push(`\\pgwsxn${twip(page.w)}\\pghsxn${twip(page.h)}\\marglsxn${twip(page.left)}\\margrsxn${twip(page.right)}\\margtsxn${twip(page.top)}\\margbsxn${twip(page.bottom)}`);
    if (page.w > page.h) out.push('\\lndscpsxn');
    out.push(colsWords(page));
    out.push(`\\headery${twip(page.header ?? 36)}\\footery${twip(page.footer ?? 36)}`);
    out.push(s.restart !== undefined && Number.isFinite(s.restart) ? `\\pgnrestart\\pgnstarts${Math.max(0, Math.round(s.restart))}` : '\\pgncont');
    if (s.format && s.format !== 'decimal') out.push(`\\${PGN_WORDS[s.format]}`);
    else if (Object.values(this.t.objects).some((o) => o.kind === 'field' && o.code === 'page' && !!o.instr)) out.push('\\pgndec');
    // (its page number fields, in its headers and footers and its text, in its own format)
    this.sectFormat = s.format;
    let groups: string[] = [];
    if (s.hf) {
      const got = await this.hfGroups(s.hf, page, true);
      groups = got.groups;
      if (got.titlepg) out.push('\\titlepg');
    } else {
      if (hasTitlePg(sec.hf)) out.push('\\titlepg');
      // (a first page of its own, where the one it is linked to shows something else: that alone, the rest still linked)
      if (ownFirstPage(this.secs, sec)) groups = (await this.hfGroups(sec.hf, page, true, true)).groups;
    }
    return `${out.join('')}${groups.length ? '\n' : ' '}${groups.map((g) => `${g}\n`).join('')}`;
  }

  /**
   * A section's header and footer groups, and whether its first page has its own (\\titlepg). A
   * later section's own (`own`) writes a blank one too: left out, it would be the section before's.
   */
  private async hfGroups(hf: HeaderFooter, page: PageSetup, own = false, firstOnly = false): Promise<{ groups: string[]; titlepg: boolean }> {
    const t = this.t;
    const textW = Math.max(36, page.w - page.left - page.right);
    const newField = (): number => {
      const id = Object.keys(t.objects).reduce((m, k) => Math.max(m, Number(k) || 0), 0) + 1;
      t.objects[id] = { kind: 'field', code: 'page' };
      return id;
    };
    const bodyOf = (key: HfKey, of = hf): HfBody | null => {
      const b = of.bodies?.[key] ?? zonesAsBody(t, of, key, textW, newField);
      return bodyEmpty(b) ? null : b;
    };
    const groups: string[] = [];
    // (a first page's empty header still goes in: it is a first page without one)
    const put = async (word: string, b: HfBody | null, always = false) => { if (b || always) groups.push(`{\\${word} ${await this.hfBody(b ?? { runs: [{ text: '' }] })}}`); };
    // (a section without Different Odd & Even Pages in a document where another has it: its own on even pages too, or the
    // even ones of the section before would show there, as docx-write has it)
    const sameEven = !firstOnly && !hf.oddEven && this.facing;
    if (!firstOnly) for (const kind of ['header', 'footer'] as const) await put(hf.oddEven || sameEven ? `${kind}r` : kind, bodyOf(kind), own);
    let titlepg = false;
    if (hf.firstPage) {
      titlepg = true;
      for (const kind of ['header', 'footer'] as const) await put(`${kind}f`, bodyOf(kind === 'header' ? 'firstHeader' : 'firstFooter'), true);
    } else if (!hf.onFirst && hf.numbers !== 'none') {
      // the first page as the others, without its number
      titlepg = true;
      for (const kind of ['header', 'footer'] as const) {
        // (a formatted one without its page number fields, as such a first page shows it here)
        const own = hf.bodies?.[kind];
        const b = own ? withoutPageFields(own, t.objects) : bodyFromZones(zonesFor(hf, kind), -1, hf.prefix ?? '', plainLook(t, hf), textW, newField);
        const whole = this.t;
        if (own) this.t = boxesWithoutPageFields(whole, own);
        try { await put(`${kind}f`, bodyEmpty(b) ? null : b, true); } finally { this.t = whole; }
      }
    }
    // (a first page header and footer kept without Different First Page, as Word keeps them: a section linked to
    // this one may show them. A later section's blank ones too, or it would have those of a section before)
    if (!titlepg && (hasFirst(hf) || (own && this.secs.some((x) => hasTitlePg(x.hf) || hasFirst(x.hf))))) {
      // (as those show it: without this section's page number)
      const kept = { ...hf, onFirst: false };
      for (const kind of ['header', 'footer'] as const) await put(`${kind}f`, bodyOf(kind === 'header' ? 'firstHeader' : 'firstFooter', kept), true);
    }
    if (hf.oddEven && !firstOnly) for (const kind of ['header', 'footer'] as const) await put(`${kind}l`, bodyOf(kind === 'header' ? 'evenHeader' : 'evenFooter'), own);
    if (sameEven) for (const kind of ['header', 'footer'] as const) await put(`${kind}l`, bodyOf(kind), own);
    return { groups, titlepg };
  }

  /** Different Odd & Even Pages is the document's in RTF (\\facingp): on when any section has it. */
  private get facing(): boolean { return !!this.t.hf.oddEven || this.t.paras.some((p) => p.section?.hf?.oddEven); }

  /** A header's or footer's paragraphs (and tables), each ended. */
  private async hfBody(b: HfBody): Promise<string> {
    // (a note or a text box can't be in one here)
    this.nested++;
    try {
      const runsOf = splitParagraphs(b.runs), ends = endRevs(b.runs);
      // (as they are: a plain one's no space after is its own, not Normal's)
      const paras = Array.from({ length: runsOf.length }, (_, i): ParaStyle => b.paras?.[i] ?? {});
      const at = this.listing(paras);
      let out = '', after: TableData | null = null;
      for (let p = 0; p < runsOf.length; p++) {
        const rs = runsOf[p], li = at(p);
        const only = rs.filter((r) => r.text);
        const tb = only.length === 1 && only[0].obj !== undefined ? this.t.objects[only[0].obj] : undefined;
        if (tb?.kind === 'table') { out += (after ? tableGap(after, tb.table) : '') + this.tableMarks(paras[p]) + await this.table(tb.table, false, paras[p], only[0].rev); after = tb.table; continue; }
        after = null;
        out += `${await this.paragraph(paras[p], rs, li, false, undefined, '', ends[p])}${this.end(ends[p])}`;
      }
      return out;
    } finally { this.nested--; }
  }

  async body(): Promise<string> {
    const t = this.t;
    const runsOf = splitParagraphs(t.runs), ends = endRevs(t.runs);
    const own = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
    // a line after a line break (Shift+Enter) that looks otherwise than the one above is a paragraph of its own here, with no space above it
    const paras = laidParas(own, ownParagraph(t));
    let out = '';
    // each item's list, and its number or bullet as shown here (levels, Start At, restarts, numbering schemes)
    const at = this.listing(paras);
    const tableAt = (p: number) => {
      const only = (runsOf[p] ?? []).filter((r) => r.text);
      const tb = only.length === 1 && only[0].obj !== undefined ? t.objects[only[0].obj] : undefined;
      return tb?.kind === 'table' ? tb : null;
    };
    // a heading a contents or a link goes to: the bookmark its link names, round it
    const ownOf = (p: number) => this.tocTargets.has(p) ? tocMark(p) : undefined;
    // each later section's start: the paragraph before it ends with \\sect in place of \\par (a
    // table before it, with \\sect after it), then the section's own settings
    const secs = this.secs;
    // (the table just written, when nothing has come after it)
    let after: TableData | null = null;
    // (nor does a line go on from a contents or reference list)
    const alone = ownParagraph(t);
    for (const g of lineGroups(own, alone)) {
      const p = g[0];
      const sec = p > 0 ? secs.find((x) => x.index > 0 && x.first === p) : undefined;
      const brk = sec ? paras[p].section ?? own[p].section : undefined;
      if (sec) this.inSec = secs.indexOf(sec);
      if (sec && brk) {
        if (out.endsWith('\\par\n')) out = out.slice(0, -'\\par\n'.length);
        // (a paragraph end put in or deleted with Track Changes too, {\deleted…\par}: \sect ends the paragraph in its place)
        else if (out.endsWith('\\par}\n')) { const at = out.lastIndexOf('{'); if (/^\{\\(?:deleted|revised)/.test(out.slice(at, at + 9)) && !out.slice(at, -2).includes('}')) out = out.slice(0, at); }
        out += `\\sect\n${await this.sectionStart(brk, sec)}`;
        after = null;
      }
      const li = at(p);
      // a table is a paragraph of its own
      const tb = tableAt(p);
      // (a column break before it is in a paragraph a point high: a table has none of its own)
      if (tb) { out += (paras[p].colBreak && !paras[p].pageBreak && p > 0 ? COLUMN_GAP : after ? tableGap(after, tb.table) : '') + this.tableMarks(paras[p], ownOf(p)) + await this.table(tb.table, !!paras[p].pageBreak && p > 0, paras[p], runsOf[p].find((r) => r.text)?.rev); after = tb.table; continue; }
      after = null;
      out += `${await this.lines(g, runsOf, paras, li, at, ends, false, ownOf)}${this.end(ends[g[g.length - 1]]).trimEnd()}\n`;
    }
    return out;
  }

  /**
   * One paragraph with its lines (a group of lineGroups): the first paragraph's start and text, then
   * each line after it after a line break (RTF 1.9.1, Special Characters: \\line), with its own
   * bookmarks. The paragraph keeps the space below its last line. `at` is called for each line, in order.
   * `ends`: the tracked change of each paragraph's end. `ownOf`: a line's own contents bookmark (tocMark), first among its marks. `start`: what stands before its text (a note's own mark).
   */
  private async lines(g: number[], runsOf: TextRun[][], paras: ParaStyle[], li: { no: number; marker: string | null }, at: (p: number) => unknown, ends: (string | undefined)[], inTable = false, ownOf?: (p: number) => string | undefined, start = ''): Promise<string> {
    // (first, so no other paragraph's old mark of that name comes before it)
    const withOwn = (q: number): [ParaStyle, string | undefined] => {
      const own = ownOf?.(q);
      return [own ? { ...paras[q], marks: [own, ...(paras[q].marks ?? []).filter((m) => m !== own)] } : paras[q], own];
    };
    const [first, own] = withOwn(g[0]);
    const last = paras[g[g.length - 1]];
    const ps = g.length > 1 ? { ...first, spaceAfter: last.spaceAfter } : first;
    let out = await this.paragraph(ps, runsOf[g[0]] ?? [], li, inTable, own, start, ends[g[0]], ends[g[0] - 1]);
    for (const q of g.slice(1)) {
      at(q);
      const [qs, qOwn] = withOwn(q);
      const named = this.namedMarks(qs, qOwn);
      // (each line's own index entries and marked citations too, as paragraph() writes the first's)
      out += this.end(ends[q - 1], 'line') + named.map((m) => `{\\*\\bkmkstart ${rtfText(m)}}`).join('') + this.markFields(qs, markedWith(runsOf[q] ?? [], ends[q], ends[q - 1])) + this.refStarts(runsOf[q] ?? []) + await this.runs(runsOf[q] ?? []) + named.map((m) => `{\\*\\bkmkend ${rtfText(m)}}`).join('');
    }
    return out;
  }
}
