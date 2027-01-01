// Opening Word files (.docx) as documents, from the published Office Open XML standard
// (ECMA-376 part 1, WordprocessingML).
//
// Files saved here come back as they were: each structure from the drawing kept with its
// picture, each table as made here (unless its text was changed in Word). Files from Word come
// in with their text and its formatting (worked out through the named styles, as Word does),
// lists, tables, pictures, captions and cross-references, page setup, header, footer and page
// numbers; ChemDraw objects in them keep their look and become structures when opened. What has no
// place here yet is noted in warnings (shown to the person, never refused). Citations and the
// bibliography saved here come back live (the references are in our own part), and so do
// Zotero's, Mendeley's and EndNote's (their items read into the references: live-cites.ts).
// Footnotes and endnotes come in as notes
// typed into here, and a table of figures (a TOC field for captions) as one worked out here.

import { readInkXml } from './ink-xml';
import { contentPartInk, inkChoice, type OfficeInk } from './inkml';
import { COVER_END_MARK, COVER_FIRST_OFF_MARK, COVER_MARK } from '../document/quick-parts';
import { readDefaultTab, readKeptSettings } from './docx-settings';
import { Doc } from '../model';
import { chiralShown } from '../chem/shown-configuration';
import { groupNumberSource, keptName, MAX_KEPT_NAME } from '../group-numbers';
import type { Arrow, AuthorityMark, CellBorders, Contents, IndexMark, Justify, ParaBorders, ParaStyle, PictureFx, RowHeight, TabStop, TableCell, TableData, TextRun } from '../model';
import { listsPart, outsideQuotes, parseIndex, parseTa, parseToa, parseXe } from '../document/index-toa';
import { listItems, listsAll, parseToc, tocEntries, tocIsPart, tocSwitches, tofEntries, withAndWithoutEquations, withoutEntryMarks } from '../document/toc';
import { ALG_SIDS, type ProtectKind, type Protection } from '../document/protect';
import { tidyFx } from '../render/picture-fx';
import { readPictureFx, withLayerFx } from './picture-xml';
import { DEFAULT_MARGINS, builtInStyle, resolveTable, type TableStyleDef } from '../document/table-styles';
import { atMost, keepDirectBorders, readBorder, readBorders, readLook as readTableLook, readMargins, readRowHeight, readTableFloat, readTableStyle, readTableWidth, sameStyle, styleIsRich, WIDEST_LINE, WORD_WIDEST } from './docx-table-styles';
import { cleanBorders } from '../document/para-borders';
import { gradFirst, gradientOk } from './docx-write';
import { ACS_1996, type DocStyle } from '../style';
import * as rt from '../richtext';
import { NS, PackageReader, REL, type EmbeddedRoom, bytesHash, isMadeAlt, kid, kids, rAttr, fromEmu, fromEmuOr, emuOf, EMU } from './ooxml';
import { descendants, PartTooDeep } from './xml';
import { hashDistance, pngAverageHash, pngLookHash } from './png-hash';
import { embeddable, isObfuscatedWith, obfuscate } from './font-embed';
import { dataUrl, fromDataUrl, imageSize, pictureDataUrl, pictureMime } from '../render/images';
import { placedSrc } from '../render/upright';
import { rasterSize } from '../render/image-header';
import { PICTURE_EXT, cleanExt, picturePart } from './picture-parts';
import { drawingInEmf } from '../render/emf';
import { bulletIn, defaultBullet, LIST_SCHEMES, ListCounter, cleanPara, ownSchemeId, splitParagraphs, type NumFormat } from '../text/paragraphs';
import { SINGLE, type Measure } from '../text/layout';
import { arialWidth } from '../text-metrics';
import { documentMeasure } from '../text/font-measure';
import { fontClass, hintFontClass, wordFontClass } from '../text/font-standins';
import {
  OBJECT_CHAR, COMPOUND, compoundSeqs, fieldTexts, shortLabels, defaultCharStyles, defaultHeaderFooter, defaultPage, defaultStyles,
  COL_GAP, FLOAT_GAP, columnsOf, contentsPrint, lookExtent, usedObjects,
  type WordLook, type BreakKind, type CharStyle, type DocObject, type DocText, type Embedded, type TocLook, type PageBorder, type Watermark, type FigureLook, type Float, type HeaderFooter, type HfBody, type HfZones, type LineNumbers, type NamedStyle, type NoteFormat, type NoteFormats, type NumberPlace, type PageNumFormat, type PageSetup, type SectionBreak,
  samePageBorder, roomyPage, MIN_PAPER, MOST_PAPER, MOST_SIZE,
  type WordPane, withFloat,
  type FromPicture,
} from '../document/document';
import { asLinked, linkedHf, linkedInFile, samePaper, withKeptFirst } from '../document/sections';
import { OneSize, sizeKind, withoutNumberOnce } from '../document/hf-bodies';
import { markedInside, parseFieldInstr, seqShowsOther, type DocProps } from '../document/fields';
import { shownSize } from '../document/doc-layout';
import { NOTE_SCALE, coveringCell, layoutTable, tableColumnLimit, wideTableNote, CellRoom, TableFit, MAX_TABLE_CELLS, WORD_MAX_COLS } from '../table';
import { chemdrawCdx, isChemDraw, readEmbedded } from './ole-object';
import { RepeatRoom, xmlCost } from './repeat-room';
import { ObjectNotes } from './chemdraw-object';
import { cleanNoteRuns, cmtIds, cmtString, type CommentNote, type CommentThread, type NoteRun } from '../document/comments';
import { BIB_MARK, CHART_NAME, CHUNK_FIELD, CHUNK_REL, CHUNK_TEXT, CITE_FIELD, SI_FIELD, OWN_MARK, WORD_HIGHLIGHTS, DOCX_REL, W14_FX, badW14, W14_NS, W15_NS, W16CID_NS, W16CEX_NS, fromWordDate, textDirection, w14Look, DRAWING_NAME, FORMULA_STYLE, MODEL_NS, TABLE_MARK, TABLE_NAME, W_NS, type DocxModel } from './docx-base';
import { wordTablePrintMatches, wordChangedCells, chartPrintMatches } from './native-print';
import { citationNumbers, citationTexts, cleanRef, type Piece as BibPiece, type Reference } from '../document/references';
import { bibFieldApp, placeRef, readCiteField, readMendeleyTag, styleFromCsl, zoteroStyleOf, MANAGERS, type CiteLive, type CiteManager, type ManagerCite } from '../document/live-cites';
import { soundChart, soundStyle, soundTable, storedContents } from './clip-check';
import { storedFromPicture } from '../document/own-clip';
import { MAX_PLACE } from './far-places';
import { retypedDiagram } from '../design/diagrams';
import { fmtText, parseRev, revText } from '../document/revisions';
import { parseDesign } from '../document/themes';
import { linkFromTarget, linkOnceSaved, officeTarget } from '../links';
import { hyperlinkParts } from './field-link';
import { MATH_STRUCTURES, mathText, ommlToTex, toOmml } from '../document/math';
import { cleanOptions, knownStyle } from '../document/cite-styles';
import { diagramShapePrints, groupHasOtherShapes, listIndent, sameShapeLook, wspPrint, ownStyleXml, tableText, usedControlIds } from './docx-write';
import { effectsIn } from './pptx-effects';
import { chartLostWarning, ownChart, readChart, sameAsPart, themeColorsOf, withFileBook } from './office-chart';
import { applyColorMods, customDash, dmlFraction, opacityOf, whollyClear, partsColorHex, systemColorHex, themeColorHex, wordTintShade } from './dml-color';
import { freshBox, sizedBox } from '../sheet/chart-box';
import { chartBoxPng } from '../render/chart-box-paint';
import { contentsAlt } from '../accessibility';
import { DAMAGED_KEPT, NO_TYPES_NOTE, DEEP_KEPT, elementXml, readKeptParts, readTree, type ContentControl, type KeptParts } from './kept-parts';
import { cmlGuid } from './cml';
import { shownSig } from '../document/shown-figure';
import { GEOS, GEO_BY_ID, compoundPathId, freeformId } from '../design/geo';
import { pagePenField } from '../design/ink';
import { wordOutlines, wordShapePaths } from './word-shape-path';
import { chordLocal } from '../objects';
import { maxOf, minOf, pushAll } from './min-max';
import { equationText, eqWithin, GUIDES_NOTE, isEq, isEqCode, overlaidText, plainOfEq, shownOfEq, withoutGuides } from './phonetic';
import { presetColorHex } from '../css-colors';
import { cropFraction, cropKeeps } from '../render/crop';
import { trimEndWhere } from '../text/space-runs';
import { hashOf } from '../text/hash';
import { linePoints } from '../text/line-spacing';
import { eqLook, eqPos, withLooks, type EqLook } from './eq-field';
import { fromCp1252, LONG_MARK_NOTE, MAX_NOTE_MARK, SIGN_FONT, wordsLevel, shortMark, symbolSign } from './doc-build';
import { chunkCopy, chunkPieces, chunkSays, chunkText, isZip, type ChunkText } from './alt-chunk';

export interface DocxReadDeps {
  /**
   * The faces of a font embedded in the file (TrueType, their embedding allowed), all of one
   * font's at once, for showing the document where the font isn't installed.
   */
  embeddedFont?(family: string, faces: { bold: boolean; italic: boolean; data: Uint8Array }[]): void;
  /** A ChemDraw object's drawing (CDX data, or CDXML text) in the document's style, with what there is to say about it added to `notes`; null when it can't be read. */
  chemdraw?(cdx: Uint8Array, style: DocStyle, notes?: ObjectNotes): Contents | null;
  /**
   * Turn ChemDraw objects into drawings as the file opens (redrawn here, in the document's
   * drawing style). Otherwise they are kept as they came, with Word's picture of them, and
   * become drawings only when opened to be changed.
   */
  convertChemDraw?: boolean;
  /** A drawing saved as CDXML (from inside a picture copied out of Chemweave) in the document's style. */
  cdxml?(text: string, style: DocStyle): Contents | null;
  /** A Chem4Word structure (its CML) as a drawing in the document's style; null when it can't be read. */
  cml?(text: string, style: DocStyle): Contents | null;
  /** A drawing's own size in points (so it keeps the size it had in Word). */
  drawingSize?(contents: Contents, style: DocStyle): { w: number; h: number } | null;
  /** A table as a drawing, laid out with the fonts on screen (else with published font widths). */
  tableDrawing?(t: TableData, style: DocStyle): Contents;
  /**
   * The document has a reference manager's bibliography (EndNote, Mendeley or Zotero): true keeps
   * it and the citations' text exactly as Word showed them, until a citation is changed here; false
   * works them out here in the document's citation style. Without it they are worked out here.
   */
  keepBibliography?(app: CiteManager): boolean | Promise<boolean>;
}

/**
 * A lookup table with no prototype: its keys come from names in the file (a style name, a w:jc or
 * w:val value, a picture's extension), and one such as "constructor" or "__proto__" must find
 * nothing rather than an Object property.
 */
const lookup = <T>(o: Record<string, T>): Record<string, T> => Object.assign(Object.create(null) as Record<string, T>, o);
/** Word's text font and size when a file gives none. */
const WORD_FONT = 'Times New Roman';
const WORD_SIZE = 10;
/** The standard styles, by the names Word gives them (in every language). */
const BUILT_IN: Record<string, string> = lookup({ normal: 'Normal', title: 'Title', caption: 'Caption', ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`heading ${n}`, `Heading${n}`])) });
const OUTLINE: Record<string, number> = lookup(Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`Heading${n}`, n])));
/** Word's character styles that are part of how something works (not a look to keep as a style here; our formula style neither). */
const WORD_INNER_CHAR = new Set(['DefaultParagraphFont', 'FootnoteReference', 'EndnoteReference', 'CommentReference', 'PageNumber', 'LineNumber', 'PlaceholderText']);
const TAB_KINDS: Record<string, TabStop['kind']> = lookup({ left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', decimal: 'decimal' });
const TAB_LEADERS: Record<string, TabStop['leader']> = lookup({ dot: 'dot', middleDot: 'dot', hyphen: 'hyphen', underscore: 'underscore', heavy: 'underscore' });
/** VML's named colours a watermark may use. */
const VML_COLOURS: Record<string, string> = lookup({ silver: '#c0c0c0', gray: '#808080', grey: '#808080', black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0000ff', green: '#008000', yellow: '#ffff00', navy: '#000080', maroon: '#800000', teal: '#008080', purple: '#800080', olive: '#808000', lime: '#00ff00', aqua: '#00ffff', fuchsia: '#ff00ff' });
const JUSTIFY: Record<string, Justify> = lookup({ left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' });
/** VML (Word 2003's drawings, and the fallback Word writes for its newer shapes): the elements that draw something. */
const VML_NS = 'urn:schemas-microsoft-com:vml';
const VML_SHAPES = new Set(['shape', 'rect', 'roundrect', 'oval', 'line', 'polyline', 'arc', 'curve', 'image']);
/** Word's building blocks kept in the file (Quick Parts: its glossary document), and the people who wrote its comments. */
const GLOSSARY_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/glossaryDocument';
const PEOPLE_REL = 'http://schemas.microsoft.com/office/2011/relationships/people';
const EXT_MIME: Record<string, string> = lookup({ wmf: 'image/x-wmf', emf: 'image/x-emf', tif: 'image/tiff', tiff: 'image/tiff' });

/**
 * The most levels of tables inside table cells read as tables (a real file has a few). A table
 * deeper is read as its paragraphs, one after another: reading a table in a cell goes through the
 * levels by calling itself, so a hostile file of hundreds of them overflowed the stack.
 */
const MAX_TABLE_NESTING = 64;
/**
 * The most styles read one based on another (a real file's go a few deep): a damaged file can base
 * tens of thousands each on the next, and each paragraph and style looks through all of its own.
 */
const MAX_STYLE_LEVELS = 100;

/**
 * The most levels of blocks and text read inside one another (content controls, custom XML, tracked
 * changes, links, smart tags, text boxes: each calls the reading of what is in it; a real file has a
 * few dozen). Deeper, the paragraphs are read one after another and their text as plain text, found
 * without calling itself, so a hostile file nested thousands deep never overflows the stack.
 */
const MAX_READ_NESTING = 200;

/** The parts of a document that are found by what they are, and the names Word gives them. */
const USUAL_PARTS: readonly (readonly [type: string, name: string])[] = [
  [DOCX_REL.styles, 'styles.xml'], [DOCX_REL.settings, 'settings.xml'], [DOCX_REL.numbering, 'numbering.xml'], [DOCX_REL.theme, 'theme/theme1.xml'], [DOCX_REL.fontTable, 'fontTable.xml'],
  [DOCX_REL.footnotes, 'footnotes.xml'], [DOCX_REL.endnotes, 'endnotes.xml'], [DOCX_REL.comments, 'comments.xml'], [DOCX_REL.commentsExtended, 'commentsExtended.xml'], [DOCX_REL.commentsIds, 'commentsIds.xml'],
  [DOCX_REL.commentsExtensible, 'commentsExtensible.xml'], [REL.vbaProject, 'vbaProject.bin'],
];
/** The parts the package's own list names, by the names Word gives them. */
const PACKAGE_PARTS: readonly (readonly [type: string, name: string])[] = [[REL.officeDocument, 'word/document.xml'], [REL.coreProps, 'docProps/core.xml'], [REL.extendedProps, 'docProps/app.xml'], [REL.customProps, 'docProps/custom.xml']];
/** The largest number line numbers start at or count by: a signed 16-bit whole number, as Word keeps short counts. */
const MOST_NUMBER = 32767;

const WARN = {
  links: 'Links were kept as plain text.',
  deepPart: 'A part of this file (such as its styles, settings or notes) is nested too deeply to be read and was left out; the text was read.',
  missingSettings: 'The settings of this file are missing from it; the text was read.',
  damagedSettings: 'The settings of this file were damaged, or nested too deeply to be read, and were left out; the text was read. If the document had an editing restriction (Restrict Editing), it has none now.',
  damagedPart: 'A part of this file that holds its properties or settings was damaged and was left out; the text was read.',
  damagedStyles: 'The styles of this file were damaged or missing and were left out; the text was read.',
  damagedParts: 'The list of the parts of this file was damaged, so its text and properties were found by their usual names.',
  damagedLinks: 'The list of links and pictures of this file, or of a part of it (notes, a header or a footer), was damaged, so those in it were left out; the text was read.',
  damagedNumbering: 'The list numbering of this file was damaged or missing and was left out; the text was read.',
  damagedTheme: 'The theme of this file (its theme fonts and colors) was damaged or missing and was left out; the text was read.',
  damagedNotes: 'The footnotes or endnotes of this file were damaged or missing and were left out; the text was read.',
  damagedComments: 'The comments of this file (or their replies and Resolved marks) were damaged or missing and were left out; the text was read.',
  damagedCommentTimes: 'The exact (UTC) times and lasting IDs of this file\'s comments were damaged or missing and were left out; the comments, their replies and Resolved marks were read.',
  damagedHeaders: 'A header or footer of this file was damaged and was left out; the text was read.',
  missingHeaders: 'A header or footer is missing from this file; the rest was read.',
  damagedKept: DAMAGED_KEPT,
  damagedTypes: NO_TYPES_NOTE,
  deepKept: DEEP_KEPT,
  damagedFonts: 'The font list of this file was damaged or missing and was left out (the fonts it names are used as the system has them); the text was read.',
  notes: 'Footnotes and endnotes inside table cells were left out.',
  cmtWhole: 'Comments on text in a table, a text box, a footnote or an endnote were kept on the whole table or text box, or on the note\'s number.',
  cmtMoved: 'Comments on an empty paragraph were kept on the text next to it.',
  cmtLost: 'Comments on empty paragraphs in a file with no text were left out.',
  equations: 'Equations in table cells were kept as plain text.',
  shapes: 'SmartArt and drawn shapes were left out.',
  fills: 'Some fills on Word text boxes and shapes are not supported, so they came in unfilled.',
  boxes: 'Some Word shapes came in as boxes.',
  upright: 'Rotated or flipped text boxes and shapes in this file were automatically aligned upright.',
  pathsCut: 'Some Word shapes have more detail than can be kept here, so part of their outline was left out.',
  pathsThinned: 'Some Word shapes have more detail than can be kept here, so their outlines were kept with less detail.',
  chartParts: 'Some charts mix chart types (a line over columns, a second axis): they show as one type.',
  chartCut: 'Some charts have more data than can be kept here, so some of their numbers were left out.',
  chartBook: 'Some charts have a data workbook over 32 MB, which is not kept, so saving writes a new one made from the chart\'s numbers.',
  vmerge: 'Table cells merged down a column were split (merging across a row is kept).',
  nested: 'A table inside a table cell was kept as text.',
  deepTables: `Tables nested more than ${MAX_TABLE_NESTING} levels deep were read as paragraphs: their text is kept, their cells are not.`,
  deepText: `Text nested more than ${MAX_READ_NESTING} levels deep (in content controls, links, tracked changes or text boxes) was read as plain text.`,
  deepStyles: `Styles based on others more than ${MAX_STYLE_LEVELS} levels deep were read with the settings of the nearest ${MAX_STYLE_LEVELS}.`,
  cellObjects: 'Pictures and structures inside table cells were left out.',
  siLinks: 'Compound numbers were added or removed since this file was saved, so their links to the SI were dropped. References ▸ Linked SI links them again.',
  cellBoxes: 'Text boxes inside table cells were left out.',
  cellBib: 'Reference lists inside table cells were left out.',
  wmf: 'Some pictures are in the older Windows Metafile (WMF) format, which can\'t be shown here yet. They are kept, and saved back to Word unchanged.',
  pictureFx: 'Some picture effects (artistic effects, saturation, color temperature) were left off.',
  pictureShape: 'Some pictures are cut to a shape (Crop to Shape) that Chemweave doesn\'t draw, so they show as rectangles.',
  numbering: 'Some numbered lists use numbering that shows here as 1., a., i.',
  citations: 'Citations from a reference manager were kept as plain text.',
  pageText: 'Text after the page number in the header or footer was left out.',
  ole: 'Linked objects (and embedded ones that could not be read) came in as pictures.',
  hfPictures: 'Pictures and tables in the header and footer were left out.',
  pictureWatermark: 'A picture watermark was left out (text watermarks are kept).',
  drawingTooLarge: 'Some drawings, tables or charts saved in this file are too large or damaged to open as they were made, so they came in as Word shows them.',
  drawingOriginalDamaged: 'The picture some drawings were made from is damaged in this file, so those drawings came in without it.',
  drawingOriginal: 'Some drawings made from a picture are shown many times in this file. Their last copies came in without the picture they were made from.',
  drawingChanged: 'Some structures were changed in Word (Change Picture) or copied in from another file, so they came in as pictures.',
  drawingUnsure: 'Some structures may have been changed in Word (Change Picture). Their pictures could not be read, so they came in as they were before that: check them.',
  diagramChanged: 'Some diagrams were changed in Word (a shape\'s fill, outline or geometry, or a shape added or taken out), so they came in as text boxes and shapes, as Word has them.',
  mirrored: 'Some structures are flipped in Word, so they are shown mirrored, as Word shows them: where one is chiral, the picture shows the other enantiomer of the structure it holds.',
  drawingCrop: 'Cropping and color changes made in Word to some structures aren\'t shown here (the structures stay editable). They are saved back to Word while those structures are unchanged.',
  macros: 'This document has macros (VBA). They are never run here, and they are left out when it is saved.',
  fields: 'Some fields were kept as the text they showed.',
  contentsLines: 'A table of contents or figures that is made up differently from one inserted here (its levels, styles, captions, marked entries or page numbers) was kept as the lines it showed. It no longer updates.',
  hidden: 'Hidden text is kept and saved back to Word, but isn\'t shown here.',
  hiddenCells: 'Hidden text in table cells and notes was left out.',
  drawingsAgain: 'Some large structures are shown many times in this file. Past a limit, they came in as pictures, or were left out where they had none.',
  fontsMany: 'The fonts embedded in this file are very large together. Past a limit, they were left out (the fonts it names are used as the system has them).',
  notesAgain: 'Some footnotes or endnotes are used by many reference marks in this file. Past a limit, the repeats were left out.',
  headersAgain: 'Many sections of this file use the same large headers or footers. Past a limit, sections took those of the section before.',
  noteObjects: 'Some pictures, structures, equations, fields (such as page numbers and caption numbers) and other objects inside footnotes and endnotes were left out.',
  manyColumns: 'Sections with more than four columns are shown as one column.',
  pictureKinds: 'Some pictures were left out: their file is missing, or is no picture.',
  pictureKept: 'Some pictures are in a format that can\'t be shown here (such as HEIC). They are kept and saved back as they were.',
  moves: 'Text moved while changes were tracked, without a name for the move, shows as a deletion and an insertion.',
  propChanges: 'Tracked changes to paragraph, section and table formatting were accepted (changes to text and its formatting are kept).',
  embedded: 'Text embedded in this file from another format (a web page, Rich Text or another Word file) was read into the document. Its headers, footers, comments and page setup were left out.',
  embeddedPictures: 'Pictures in a web page embedded in this file were left out.',
  embeddedTables: 'Tables in a web page embedded in this file were read as lines of text.',
  embeddedLost: 'Content embedded in this file from another format could not be read here, so it was left out.',
  embeddedKept: `Content embedded in this file from another format could not be read here. "${CHUNK_TEXT}" stands in its place, and saving as a Word document keeps the content.`,
  rowControls: 'Content controls around whole table rows or cells were left out. The rows and cells in them were kept.',
  turnedCells: 'Vertical text in table cells is shown across the cell here. It stays vertical in the Word file when saved.',
  turnedLost: 'Vertical text in the cells of some tables was turned to run across the cell.',
};

type Pos = 'base' | 'sub' | 'sup';

/**
 * `els` pushed onto a stack last first, so the first is taken off first; one at a time, as a list
 * spread into push (`stack.push(...els)`) overflows the stack past about 100,000 (a hostile file's
 * content control can hold more).
 */
function pushReversed(stack: Element[], els: Element[]): void {
  for (let i = els.length - 1; i >= 0; i--) stack.push(els[i]);
}

/** The choice of contents (mc:AlternateContent) that is all a branch of one holds, or null. */
function soleChoice(branch: Element | null): Element | null {
  const only = branch?.firstElementChild;
  return only && only === branch.lastElementChild && only.localName === 'AlternateContent' ? only : null;
}

/** Text formatting as a file gives it (only what it gives). `color` null is "automatic". */
/**
 * Run properties not read here, by their place in w:rPr (CT_RPr, ECMA-376 part 1, 17.3.2.28): a
 * after strike (17.3.2.23 outline, 17.3.2.31 shadow, emboss, imprint), b after noProof
 * (snapToGrid), c after vanish (webHidden), d after spacing (17.3.2.43 w, character scale),
 * e after u (effect, 17.3.2.4 bdr), f after shd (fitText), g after vertAlign (rtl, cs, 17.3.2.12
 * em), h after lang (eastAsianLayout, specVanish). The legacy shadow is also shown as a shadow.
 */
const KEPT_RPR: Record<string, string> = lookup({
  outline: 'a', shadow: 'a', emboss: 'a', imprint: 'a', snapToGrid: 'b', webHidden: 'c', w: 'd', effect: 'e', bdr: 'e',
  fitText: 'f', rtl: 'g', cs: 'g', em: 'g', eastAsianLayout: 'h', specVanish: 'h',
});

/**
 * Paragraph properties not read here, by their place in w:pPr (CT_PPrBase, ECMA-376 part 1,
 * 17.3.1.26): a after pageBreakBefore (17.3.1.11 framePr: a text frame or a drop cap), c before
 * spacing (East Asian line breaking, 17.3.1.6 bidi, adjustRightInd, snapToGrid), d after ind
 * (mirrorIndents, suppressOverlap), e after jc (textDirection, textAlignment, textboxTightWrap,
 * 17.3.1.20 outlineLvl). The paragraph's own, written back with it (ParaStyle.wpx).
 */
const KEPT_PPR: Record<string, string> = lookup({
  framePr: 'a', kinsoku: 'c', wordWrap: 'c', overflowPunct: 'c', topLinePunct: 'c', autoSpaceDE: 'c', autoSpaceDN: 'c', bidi: 'c', adjustRightInd: 'c', snapToGrid: 'c',
  mirrorIndents: 'd', suppressOverlap: 'd', textDirection: 'e', textAlignment: 'e', textboxTightWrap: 'e', outlineLvl: 'e',
});

/** The link on each character of runs (UTF-16 unit), undefined where there is none. */
function linkChars(runs: TextRun[]): (string | undefined)[] {
  const out: (string | undefined)[] = [];
  for (const r of runs) for (let i = 0; i < r.text.length; i++) out.push(r.link);
  return out;
}

/** True when two runs lists have no link that differs, or are not of one length of text (nothing to relink); compared run against run, not character by character. */
function sameLinks(a: TextRun[], b: TextRun[]): boolean {
  let i = 0, j = 0, ao = 0, bo = 0, differ = false;
  // bounded: each pass takes at least one character off one of the lists, or returns
  for (;;) {
    while (i < a.length && ao >= a[i].text.length) { i++; ao = 0; }
    while (j < b.length && bo >= b[j].text.length) { j++; bo = 0; }
    if (i >= a.length || j >= b.length) return !(i >= a.length && j >= b.length && differ);
    if (a[i].link !== b[j].link) differ = true;
    const n = Math.min(a[i].text.length - ao, b[j].text.length - bo);
    ao += n; bo += n;
  }
}

/**
 * `model`'s runs with the links `theirs` has (the same text, read from Word, where a link address may have been changed);
 * null when the links are the same.
 */
function relinked(model: TextRun[], theirs: TextRun[]): TextRun[] | null {
  // (the saved links as the file gives them back: a character a relationship target can't hold is not an edit)
  // (each run's link once, not once per character; a link that is not text, from a damaged model, is no link)
  const done = new Map<string, string>(), before = new Map<string, string>();
  const back = (l: unknown): string | undefined => {
    if (typeof l !== 'string') return undefined;
    if (l.startsWith('#')) return l;
    let t = done.get(l);
    if (t === undefined) {
      done.set(l, t = linkFromTarget(officeTarget(l)));
      const once = linkOnceSaved(l);
      if (once !== undefined && once !== t) before.set(once, t);
    }
    return t;
  };
  const mine = model.map((r) => ({ ...r, link: back(r.link) }));
  // (a place in another file as earlier versions saved it, as part of the file's name, is not an edit either)
  if (before.size) theirs = theirs.map((r) => (r.link && before.has(r.link) ? { ...r, link: before.get(r.link)! } : r));
  const want = linkChars(theirs);
  if (sameLinks(mine, theirs)) return null;
  const out: TextRun[] = [];
  let at = 0;
  for (const r of model) {
    let from = 0;
    for (let k = 1; k <= r.text.length; k++) {
      if (k < r.text.length && want[at + k] === want[at + from]) continue;
      const piece: TextRun = { ...r, text: r.text.slice(from, k) };
      const l = want[at + from];
      if (l === undefined) delete piece.link; else piece.link = l;
      out.push(piece);
      from = k;
    }
    if (!r.text) out.push(r);
    at += r.text.length;
  }
  return out;
}

/** The bookmarks of paragraphs folded into one (a drawn table's title lines), each name once, in order; none: undefined. */
function foldedMarks(paras: { ps: ParaStyle }[]): string[] | undefined {
  const names = new Set<string>();
  for (const q of paras) for (const n of q.ps.marks ?? []) names.add(n);
  return names.size ? [...names] : undefined;
}

/** A paragraph's kept properties (ParaStyle.wpx) with more added. */
function withKept(wpx: string | undefined, more: Record<string, string>): string {
  let k: Record<string, string> = {};
  try { k = wpx ? JSON.parse(wpx) as Record<string, string> : {}; } catch { k = {}; }
  return JSON.stringify({ ...k, ...more });
}

/** Theme attributes of an element as written (` w:themeColor="accent1" w:themeShade="BF"`). */
function themeAttrs(el: Element, ns: string, names: string[]): string {
  return names.map((n) => { const v = el.getAttributeNS(ns, n); return v === null ? '' : ` w:${n}="${v.replace(/[&"<]/g, (ch) => (ch === '&' ? '&amp;' : ch === '"' ? '&quot;' : '&lt;'))}"`; }).join('');
}

interface RProps { /** The toggles (bold, italic, capitals...) a run's character style turns on, not set on the run itself: one the text under it has too is off (mergeR). */ tog?: Toggle[]; /** A theme colour's and a theme font's attributes as written, and the colour and font they gave. */ thc?: string; thcv?: string; thf?: string; thfv?: string; /** Word 2010's text effects as written (see TextRun.wfx). */ wfx?: string; /** Run properties not read here, as written (see TextRun.wrx). */ wrx?: string; lang?: string; noProof?: boolean; raise?: number; font?: string; size?: number; bold?: boolean; italic?: boolean; underline?: boolean; ukind?: string; ucolor?: string; dstrike?: boolean; /** A single strikethrough is under the double one, from another style: it is what stays with the double one turned off (false: none, as the style with the double one turns it off itself). */ under?: boolean; color?: string | null; highlight?: string | null; pos?: Pos; hidden?: boolean; formula?: boolean; strike?: boolean; smallCaps?: boolean; allCaps?: boolean; cstyle?: string; spacing?: number; /** Word's kerning: letters kerned at this size (points) and larger, 0 for none (w:kern, in half points). */ kern?: number; noFill?: boolean; transparency?: number; outline?: string; outlineW?: number; shadow?: boolean }
/** Paragraph formatting as a file gives it, in points. */
interface PProps {
  align?: Justify; before?: number; after?: number; line?: { v: number; rule: string };
  left?: number; right?: number; first?: number; keepNext?: boolean; keepLines?: boolean; /** Widow/Orphan control (on in Word unless a file turns it off). */ widow?: boolean; pageBreak?: boolean; outline?: number; noLineNumbers?: boolean; noHyphen?: boolean;
  numId?: string; ilvl?: number; contextual?: boolean;
  /** Right to left (w:bidi). */
  bidi?: boolean;
  /** Paragraph borders (w:pBdr) and shading (w:shd's fill). */
  border?: ParaBorders; shade?: string | null;
  /** Tab stops set (and cleared: kind null) here, added to those of the style it is based on. */
  tabs?: { pos: number; kind: TabStop['kind'] | null; leader?: TabStop['leader'] }[];
}

/** Paragraph settings one over another (later ones win), their tab stops added up. */
function mergeP(...ps: (PProps | undefined)[]): PProps {
  const out = merge<PProps>(...ps);
  const tabs = ps.flatMap((p) => p?.tabs ?? []);
  if (tabs.length) out.tabs = tabs; else delete out.tabs;
  // (borders side by side, as Word takes them: a style's or paragraph's own side over the one it is
  // based on, the others its; a side turned off is "none" until the end, where cleanBorders drops it)
  const borders = ps.flatMap((p) => (p?.border ? [p.border] : []));
  if (borders.length) out.border = Object.assign({}, ...borders);
  return out;
}

/** The tab stops a paragraph ends up with: each set in turn, a cleared one taken away. */
function finalTabs(p: PProps): TabStop[] | undefined {
  const out: TabStop[] = [];
  for (const t of p.tabs ?? []) {
    const at = out.findIndex((x) => Math.abs(x.pos - t.pos) < 0.5);
    if (at >= 0) out.splice(at, 1);
    if (t.kind) out.push(t.leader ? { pos: t.pos, kind: t.kind, leader: t.leader } : { pos: t.pos, kind: t.kind });
  }
  out.sort((a, b) => a.pos - b.pos);
  return out.length ? out : undefined;
}
/** What a table's style gives the paragraphs and text in its cells. */
interface CellLook { p: PProps; r: RProps }
interface WStyle { id: string; type: string; name: string; basedOn?: string; next?: string; isDefault: boolean; p: PProps; r: RProps; el: Element }
/** A list level: its number format and text, its indents, its start value and the level after which it starts again (lvlRestart, 1-based; 0 never). */
interface Level { fmt: string; text: string; p: PProps; start: number; restart?: number; /** Its number's or bullet's font, bold and italic (w:lvl/w:rPr). */ font?: string; r?: { bold?: boolean; italic?: boolean } }
/** The levels of elements in a header's paragraph that are gone through to see if it is plain text. */
const MAX_HF_DEPTH = 200;
interface Piece { runs: TextRun[]; pageBreak: boolean; soft: boolean; colBreak?: boolean; /** The tracked change of the break before it. */ rev?: string; /** Index entries and marked citations in it (XE and TA fields). */ xe?: IndexMark[]; ta?: AuthorityMark[] }
interface Ctx { base: RProps; pieces: Piece[]; cell: boolean; /** Comments on a point with no character before them in their line, and where they are (cmtSettle). */ pend?: { id: number; piece: Piece; at: number; moved?: boolean }[] }
/**
 * A table of contents that may list more than headings 1 to 3: which it is (counted from 0), its levels here, whether it lists a part of the
 * text only, whether it asks for other styles or marked entries, whether its lines have Word's styles (toc 1 to toc 9) and one is past the third level, and its lines as Word last wrote them.
 */
interface ContentsLines { at: number; levels: number; part: boolean; others: boolean; styled: boolean; deep: boolean; lines: string[]; /** The label of a table of figures ('' for every caption); left out for a table of contents. */ figures?: string }
interface Field { /** How its instruction's text looks (eqLook). */ looks?: EqLook[]; /** It is an EQ field's (isEqCode). */ eqCode?: boolean; /** The first field in the instruction of the one round it. */ firstInner?: boolean; /** What it is inside of (openField): text not shown, the innermost table of contents (`toc`: with its object), and the innermost whose lines are gathered. */ around?: { swallowed: boolean; toc?: Field; contents?: Field; list?: Field }; /** The part of its instruction deleted with Track Changes. */ lost?: string; /** A caption number kept as Word had it whose result is hidden text (w:vanish): its text is the cached number, shown as nothing. */ hid?: boolean; /** Its result held hidden text (and the text of it that was not deleted), and shown text that is more than spaces. */ hidSeen?: boolean; hidText?: string; visSeen?: boolean; instr: string; phase: 'instr' | 'result'; swallow: boolean; /** The field's own data (w:fldData, base64): EndNote's citations. */ data?: string; text: string; props: RProps; /** How its result's first text looks, which is what Word shows (EndNote sets superscript only there). */ shown?: RProps; done: boolean; ref?: { id: number; mark: string; text: string; above?: boolean; page?: boolean; number?: string }; toc?: boolean; /** A table of contents (TOC \\o): its object, which takes the look of its lines as Word last wrote them. */ tocId?: number; /** The lines a table of contents shows, where they may be more than the headings (contentsKept). */ list?: ContentsLines; /** A form field's settings (w:ffData), and the form field made of it. */ ff?: Element; form?: number; /** A HYPERLINK field: the link open before it, put back at its end. */ before?: { link: string | undefined }; /** A manager's citation (its object) whose shown text is kept; a manager's bibliography (its object) whose entries are kept. */ cite?: number; bib?: number; /** Its separator (where its result starts). */ sep?: Element; /** Another field inside its instruction. */ inner?: boolean; /** A field kept as Word had it: the object made of it (its result is gathered into it). */ kept?: number; /** The field of ours made of it, which is worked out here: its result is only looked at. */ ours?: number; /** The field itself was deleted while Word tracked changes (its result is kept as it was, deleted text and all). */ gone?: boolean }
/** Word's lists as counted so far in one text: the number each level has reached, start overrides still to come, and the lists met. */
interface WordCount { counters: Map<string, (number | undefined)[]>; pending: Map<string, (number | undefined)[]>; used: Set<string> }
const wordCount = (): WordCount => ({ counters: new Map(), pending: new Map(), used: new Set() });
/** A list item in a table cell: Word's list, and the cell paragraph it is (`idx` in `at.cell`'s paragraphs, the cell set once read). */
interface CellNum { num: { id: string; abs: string; ilvl: number }; at: { cell?: TableCell }; idx: number }
interface OutPara { ps: ParaStyle; runs: TextRun[]; mark: rt.RunStyle; style: string; contextual: boolean; table?: boolean; bib?: string; markRev?: string; /** A list item: Word's list (numId), the levels it uses (abstractNumId) and its level. */ num?: { id: string; abs: string; ilvl: number }; /** A list item's own w:ind as written (empty: none). */ ind?: string; /** A table's: the list items in its cells, in order, which Word counts with the rest (F2b-R05). */ cellNums?: CellNum[] }

/** The change a paragraph's end is in (`end`), as that of the empty list before it (`rev`) where the two are one change: a move's name is on the list only. */
const withList = (end: string | undefined, rev: string | undefined): string | undefined => (end && rev && parseRev(rev)?.kind === parseRev(end)?.kind && parseRev(rev)?.author === parseRev(end)?.author ? rev : end);

/** Open a Word file. Throws only when the file is not a Word file at all. */
export async function readDocx(bytes: Uint8Array, deps: DocxReadDeps = {}): Promise<{ doc: DocText; warnings: string[] }> {
  const reader = new DocxReader(bytes, deps);
  const app = deps.keepBibliography ? reader.bibliographyApp() : null;
  if (app) reader.keepBib = await deps.keepBibliography!(app);
  return readContents(reader, (asLines) => Object.assign(new DocxReader(bytes, deps, asLines), { keepBib: reader.keepBib }));
}

/** The file as `reader` reads it, or, where a table of contents lists more than the headings, as a second reader does that keeps its lines: which ones is known only with the whole text read. */
function readContents(reader: DocxReader, again: (asLines: ReadonlySet<number>) => DocxReader): { doc: DocText; warnings: string[] } {
  const got = reader.read(), kept = reader.contentsKept(got.doc);
  return kept.size ? again(kept).read() : got;
}

/**
 * Whether a text is these pieces in order, with anything between them: from its start to its end. Pieces of only spaces say
 * nothing (one beside a field that shows nothing isn't saved), and with no others any text would do: false. `room`: how
 * many characters are at least between each and the one before, as some fields always show something.
 */
function hasPieces(text: string, pieces: string[], room: readonly number[] = []): boolean {
  if (!pieces.some((x) => x.trim())) return false;
  const first = pieces[0].trimStart(), last = pieces[pieces.length - 1].trimEnd();
  if (!text.startsWith(first) || !text.endsWith(last)) return false;
  let at = first.length, need = 0;
  for (const [k, x] of pieces.entries()) {
    if (!k) continue;
    need += room[k] ?? 0;
    if (k === pieces.length - 1 || !x.trim()) continue;
    const i = text.indexOf(x, at + need);
    if (i < 0) return false;
    at = i + x.length;
    need = 0;
  }
  return at + need <= text.length - last.length;
}
/** A line's text as Word showed it, and where in it the text of its fields is. */
interface LineShown { text: string; fields: [number, number][] }
/**
 * Whether a text is a part of a line only, which starts or ends beside a field and not inside one ("See Run 1234" of "See Run 1234 1"): then
 * a reference that showed it is to that part, not to the whole line. (One inside a field's text says nothing: the field can show
 * another number now than when the reference was last updated.)
 */
function isPartOf(text: string, line: LineShown): boolean {
  const all = line.text.trim(), lead = line.text.length - line.text.trimStart().length;
  if (!text || all.length <= text.length) return false;
  const amid = (at: number) => line.fields.some(([from, to]) => at > from && at < to);
  return [all.startsWith(text) ? 0 : -1, all.endsWith(text) ? all.length - text.length : -1, all.indexOf(text)].some((i) => i >= 0 && !amid(lead + i) && !amid(lead + i + text.length));
}
/** Whether a field always shows something: a page number, a date. */
const alwaysShows = (o: DocObject | undefined): boolean => o?.kind === 'field' && ['page', 'numpages', 'pageref', 'date', 'time'].includes(o.code);
/** Whether a field kept as Word has it shows nothing. */
const showsNothing = (o: DocObject | undefined): boolean => o?.kind === 'field' && o.code === 'word' && !o.text;

/**
 * Word kerns letters only where kerning is set (w:kern) and the text is at least that size, so
 * text without it is not kerned (TextRun.noKern).
 */
function noKernOf(r: RProps): true | undefined {
  return !r.kern || (r.size ?? WORD_SIZE) < r.kern ? true : undefined;
}

/** An on/off attribute that is there and on. */
const yes = (v: string | null): boolean => v !== null && /^(1|true|on)$/i.test(v);
/**
 * How many of a picture's look bits may change while it is the same picture compressed again
 * (png-hash): of the 256 written now, and of the 64 of a file saved before. (Measured on line
 * drawings: benzene and cyclohexane drawn the same size differ in 5 of 64 bits but 21 of 256, and
 * one picture made smaller and compressed again in 2 of 256.)
 */
const LOOK_BITS_CHANGED = 12, OLD_LOOK_BITS_CHANGED = 6;
const merge = <T extends object>(...xs: (T | undefined)[]): T => Object.assign({}, ...xs.filter(Boolean)) as T;
/**
 * Run properties over the ones they are based on (a style's, the paragraph's…), the later winning.
 * A double strikethrough turned off (dstrike false, with no strikethrough of its own) takes off the
 * double one it is over, and leaves a single one, also one under it from another style (`under`; ECMA-376 Part 1, 17.3.2.9 and 17.3.2.37).
 * Bold, italic and the like set both in the paragraph's style and in the run's character style (`tog`)
 * cancel, as Word shows them: Emphasis in an italic style is upright (17.7.3, toggle properties).
 */
type Toggle = 'bold' | 'italic' | 'allCaps' | 'smallCaps' | 'strike' | 'hidden';
/** The run settings in a file that are toggles (a double strikethrough takes the place of a single one). */
const RUN_TOGGLES: Readonly<Record<string, Toggle | undefined>> = { b: 'bold', i: 'italic', caps: 'allCaps', smallCaps: 'smallCaps', strike: 'strike', dstrike: 'strike', vanish: 'hidden' };
const TOGGLES: readonly Toggle[] = ['bold', 'italic', 'allCaps', 'smallCaps', 'strike', 'hidden'];
function mergeR(...xs: (RProps | undefined)[]): RProps {
  const out: RProps = {};
  for (const x of xs) {
    if (!x) continue;
    const had = out.dstrike, single = had ? out.under : out.strike;
    const off = x.tog?.filter((k) => out[k] && !(k === 'strike' && out.dstrike));
    Object.assign(out, x);
    delete out.tog;
    // (a double one turned off stays so under a single one)
    if (had === false && out.dstrike === undefined) out.dstrike = false;
    // (a single strikethrough turned off under a style's double one)
    const keeps = had && x.strike === false && !('dstrike' in x);
    if (keeps) { out.strike = out.dstrike = true; out.under = false; }
    for (const k of off ?? []) out[k] = false;
    if (x.dstrike === false && x.strike === undefined && had) { out.strike = !!single; out.dstrike = false; }
    if (!out.dstrike) delete out.under; else if (single && x.under === undefined && !keeps) out.under = true;
  }
  return out;
}
/** The code pages of the font character sets with letters of their own (w:charset, as Windows numbers them): Turkish, Baltic, Greek, Vietnamese, Hebrew, Arabic, Cyrillic, Thai, Central European; and Japanese (its half-width kana are single bytes), Korean and Chinese. */
const CHARSET_PAGES: Readonly<Record<number, string | undefined>> = { 0x80: 'shift_jis', 0x81: 'euc-kr', 0x86: 'gbk', 0x88: 'big5', 0xa1: 'windows-1253', 0xa2: 'windows-1254', 0xa3: 'windows-1258', 0xb1: 'windows-1255', 0xb2: 'windows-1256', 0xba: 'windows-1257', 0xcc: 'windows-1251', 0xde: 'windows-874', 0xee: 'windows-1250' };
const EAST_ASIAN: ReadonlySet<number> = new Set([0x80, 0x81, 0x82, 0x86, 0x88]);
/** The character at a code of a font's character set. */
function inCharset(code: number, charset: number): string {
  if (code < 0x80) return String.fromCharCode(code);
  const page = CHARSET_PAGES[charset];
  const ch = page ? new TextDecoder(page).decode(new Uint8Array([code])) : '\ufffd';
  // (half of a two-byte character there, or a code with no letter, so none by itself: the font's own sign)
  if (/[\ufffd\u0080-\u009f]/.test(ch) && (page || EAST_ASIAN.has(charset))) return String.fromCharCode(0xf000 + code);
  return ch === '\ufffd' ? fromCp1252(code) : ch;
}
const round = (v: number, k = 100) => Math.round(v * k) / k;
const NO_RELS: ReturnType<PackageReader['rels']> = new Map();
/** A table's gridSpan or gridBefore: Word allows 63 columns (`most`: a table made here, as wide as it was made), so a damaged count is held to that. */
const gridCount = (v: string | null, least: number, most = WORD_MAX_COLS): number => Math.min(most, Math.max(least, Math.trunc(Number(v ?? least)) || least));

/** The most things made from pictures, ChemDraw objects and notes used in more than one place, all those after each one's first together; and the most from headers and footers. */
const MOST_AGAIN = 100_000, MOST_HEADERS_AGAIN = 100_000;
/** The most that the Word files embedded in one unpack to together, in bytes; the most XML read in them, in letters; and the most that its fonts take, in bytes. */
const MOST_EMBEDDED = 512 * 1024 * 1024, MOST_EMBEDDED_XML = 64 * 1024 * 1024, MOST_FONTS = 256 * 1024 * 1024;
/** And the most of a font file used under more than one name, all those after each one's first together, in bytes. */
const MOST_FONTS_AGAIN = 32 * 1024 * 1024;
/** About how many things a drawing holds, for those. */
const thingsIn = (c: Contents | null): number => (c ? c.atoms.length + c.bonds.length + c.captions.length + c.arrows.length + c.shapes.length : 0);

type KeptDrawing = DocxModel['drawings'][number];

/** What a copy of a value read from JSON costs: the characters of its texts and names, and some for each value, list and object in it (a short one takes far more memory than its text). */
export function copyCost(value: unknown): number {
  const todo: unknown[] = [value];
  let cost = 0;
  // bounded: each value inside once
  while (todo.length) {
    const x = todo.pop();
    cost += 10;
    if (typeof x === 'string') cost += x.length;
    else if (x && typeof x === 'object') { cost += 40; for (const [k, v] of Object.entries(x)) { if (!Array.isArray(x)) cost += k.length; todo.push(v); } }
  }
  return cost;
}

/** A header or footer as the three places show it (hfPart). */
interface HfPart { zones: [string, string, string]; page: { zone: number; prefix: string } | null; rich: boolean; full?: boolean }
/** What a plain row of text is made of (plainRow): gone into, or of its own cell's look only. A paragraph with a style is none (it may be in a list). */
const PLAIN_ROW = new Map<string, 'in' | 'whole'>([
  ...['tc', 'p', 'r', 'pPr'].map((n) => [n, 'in'] as const),
  ...['trPr', 'tblPrEx', 'tcPr', 'rPr', 't', 'tab', 'jc', 'spacing', 'ind', 'keepNext', 'keepLines', 'widowControl', 'contextualSpacing', 'lastRenderedPageBreak', 'proofErr'].map((n) => [n, 'whole'] as const),
]);

/** What a field's result in plain text may have in a run, and beside its runs. */
const RESULT_RUN = new Set(['rPr', 't', 'tab', 'ptab', 'noBreakHyphen', 'softHyphen', 'sym', 'lastRenderedPageBreak']);
const RESULT_BESIDE = new Set(['bookmarkStart', 'bookmarkEnd', 'proofErr', 'permStart', 'permEnd', 'commentRangeStart', 'commentRangeEnd']);
/**
 * What comes after a field's mark, in the same paragraph: whether it is plain text up to the next mark, and that ends a field; whether some text
 * is shown, or hidden, before the next end of a field; and the first run with text, for how the result looks (its own run, or one before another mark).
 */
interface ResultAfter { plain: boolean; text: boolean; hidden: boolean; look?: Element }

/** The most bytes of a web page, Rich Text or plain text embedded in a file that are read (some with pictures in them are large; no text is). */
const MOST_CHUNK_TEXT = 50_000_000;
/** An embedded font's key (w:fontKey), a GUID. */
const FONT_KEY = /^\{?[0-9A-F]{8}(-?[0-9A-F]{4}){3}-?[0-9A-F]{12}\}?$/i;

class DocxReader {
  private pkg: PackageReader;
  private W = W_NS;
  private main = 'word/document.xml';
  private warnings = new Set<string>();
  private tableCells = new CellRoom(this.warnings);
  /** For the tables inside rows that are left out: they take none of the file's room, and say nothing. */
  private leftOutCells = Object.assign(new CellRoom(new Set()), { left: 0 });
  /** The room for copies of a drawing or table of our own part met more than once (a header's, in each section), as copyCost counts them. */
  private againRoom = { left: 50_000_000 };
  /** The same for copies of the pictures drawings were made from. */
  private originalsRoom = { left: 50_000_000 };
  /** What is made again from drawings, headers and notes used in more than one place (atoms, bonds, shapes and the like). */
  private again = new RepeatRoom(MOST_AGAIN);
  private headersAgain = new RepeatRoom(MOST_HEADERS_AGAIN);
  /** What the Word files embedded in this one may take together, and the fonts of them all, in bytes. */
  private embeddedRoom = { unpacked: MOST_EMBEDDED, xml: MOST_EMBEDDED_XML };
  private fontRoom = { left: MOST_FONTS };
  private fontsAgain = new RepeatRoom(MOST_FONTS_AGAIN);
  /** What a copy of each drawing, table and picture of our own part used so far costs: 0 while it was used once. */
  private usedOnce = new Map<object, number>();
  /** What the document's ChemDraw objects had to say when they were read, added up and said once. */
  private oleNotes = new ObjectNotes();
  private theme = { major: '', minor: '' };
  /** The theme's colours, for showing charts in them (read when the first chart is; null without a theme). */
  private chartTheme: Record<string, string> | null | undefined;
  /** Whether the theme has been looked for (a file with none is looked through once, not for each cell or chart). */
  private themeTried = false;
  private colorMap: Record<string, string> | null | undefined;

  /** The document's theme colors (null without a theme part), found once. */
  private themeColors(): Record<string, string> | null {
    if (!this.themeTried) { this.themeTried = true; this.chartTheme = themeColorsOf(this.pkg, this.main); }
    return this.chartTheme ?? null;
  }

  /** The document's color map (settings.xml's w:clrSchemeMapping: bg1, t1, bg2, t2, the accents and the links, each on one of the theme's colors), read once. */
  private schemeMap(): Record<string, string> {
    if (this.colorMap === undefined) {
      this.colorMap = null;
      const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
      const el = path ? this.pkg.xml(path)?.getElementsByTagNameNS('*', 'clrSchemeMapping')[0] : null;
      if (el) {
        const map: Record<string, string> = {};
        for (const k of ['bg1', 't1', 'bg2', 't2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hyperlink', 'followedHyperlink']) { const v = this.a(el, k); if (v) map[k] = v; }
        this.colorMap = Object.keys(map).length ? map : null;
      }
    }
    return this.colorMap ?? {};
  }
  private dmlMap: Record<string, string> | undefined;

  /**
   * The document's color map as DrawingML's scheme color names (tx1, bg1, accent1, hlink…) on the theme's own (dk1, lt1, accent1, hlink…), for themeColorHex:
   * Word's text and background colors are the theme's dark 1, light 1, dark 2 and light 2 unless the map says other, and a map's value may be any theme color.
   */
  private schemeNames(): Record<string, string> {
    if (!this.dmlMap) {
      const word = this.schemeMap();
      const theme = new Map([['dark1', 'dk1'], ['light1', 'lt1'], ['dark2', 'dk2'], ['light2', 'lt2'], ['hyperlink', 'hlink'], ['followedHyperlink', 'folHlink']]);
      const out: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
      for (const [dml, key] of [['bg1', 'bg1'], ['tx1', 't1'], ['bg2', 'bg2'], ['tx2', 't2'], ['accent1', 'accent1'], ['accent2', 'accent2'], ['accent3', 'accent3'], ['accent4', 'accent4'], ['accent5', 'accent5'], ['accent6', 'accent6'], ['hlink', 'hyperlink'], ['folHlink', 'followedHyperlink']] as const) {
        const v = Object.hasOwn(word, key) ? word[key] : undefined;
        if (v) out[dml] = theme.get(v) ?? v;
      }
      this.dmlMap = out;
    }
    return this.dmlMap;
  }
  private wstyles = new Map<string, WStyle>();
  private defaultPara = 'Normal';
  /** Word's default table style (the one a table that names none is in), if the file has one. */
  private defaultTable: string | null = null;
  private docDefaults: { p: PProps; r: RProps } = { p: {}, r: {} };
  /** Word's style ids to ours (Word's default paragraph style is our Normal, and so on). */
  private idMap = new Map<string, string>();
  private used = new Set<string>();
  private abstracts = new Map<string, Level[]>();
  private nums = new Map<string, string>();
  /** Each list's own changes to its levels (w:lvlOverride): numbers it starts again from, and levels it defines afresh. */
  private numOverrides = new Map<string, { starts: Map<number, number>; levels: Map<number, Level> }>();
  /** The file's own list definitions (abstractNum, num), kept to write back for lists not changed here (audit G2-13). */
  private keptNumbering: NonNullable<KeptParts['numbering']> = { abs: [], nums: [] };
  private model: DocxModel | null = null;
  private objects: Record<number, DocObject> = {};
  private nextId = 1;
  private out: OutPara[] = [];
  private drawingStyle: DocStyle = { ...ACS_1996 };
  private page: PageSetup = defaultPage();
  /** The first section's page, the document's own (this.page follows the section being read). */
  private docPage: PageSetup = defaultPage();
  private textW = 468;
  private fields: Field[] = [];
  /** The tracked change the text being read is in (w:ins or w:del), as stored on runs. */
  private rev: string | undefined;
  /** The moves whose ranges are open (moved from, moved to): their names, and the range ids that end them. */
  private moving: { from?: string; fromId?: string; to?: string; toId?: string } = {};
  /** The formatting change (w:rPrChange) on the run being read, as stored on runs. */
  private fmt: string | undefined;
  /** Word's comments whose range the text being read is in, and those met so far. */
  private cmtOpen = new Set<number>();
  private cmtMet = new Set<number>();
  /** The same in the order they were met, for those met since a place (its length there). */
  private cmtMetList: number[] = [];
  /** Word's comments given to some text here so far (a range with no text in it gives none). */
  private cmtCarried = new Set<number>();
  /** The paragraph being read holds a display equation (Word's equation paragraph): centred here. */
  private displayMath = false;
  private openMarks = new Map<string, string>();
  /** Every bookmark's name (lower case), for fields that refer to them. */
  private allMarks = new Set<string>();
  /** Each bookmark's caption number, by its name in lower case (Word's bookmark names are the same in any case). */
  private markSeq = new Map<string, number>();
  /** Where each open bookmark began (the next object's number then, by its id), and the caption number that ends the text read so far (none once other text follows it): a bookmark ending right after a number it was open for is that number's. */
  private markFrom = new Map<string, number>();
  /** The open bookmarks (by id) that no caption number has come into yet: the next one is theirs. */
  private markWait = new Set<string>();
  private endSeq: number | null = null;
  private refs: { id: number; mark: string; text: string; above?: boolean; page?: boolean; /** Its instruction, when it shows a paragraph's number (\\n, \\r or \\w). */ number?: string }[] = [];
  /** The section the next paragraph starts (after a section break). */
  private breakNext: SectionBreak | null = null;
  /** Whether that section is on another paper than the one before it, so that it starts a page also when it is a Continuous one. */
  private newPaper = false;
  /** The file's section properties in order (the last is the body's own, for the last section). */
  private sects: Element[] = [];
  /** The header and footer of the section read last (a section without its own links to it). */
  private lastHf: HeaderFooter = defaultHeaderFooter();
  /** The last linked section with only a first page header and footer of its own, as it looks (none since the last section with its own header and footer). */
  private lastFirst?: HeaderFooter;
  /** The data URL of each picture file shown, by its path, and each SVG original read (svgOriginal), by its own. */
  private urls = new Map<string, string>();
  private svgRead = new Map<string, { bytes: Uint8Array; mime: string; url: string } | null>();
  /** The part each type of header and footer ("header first") was last read from: a section with none of a type takes the one before's (17.10.5). */
  private hfFrom = new Map<string, { path: string; part: ReturnType<DocxReader['hfPart']>; body?: HfBody }>();
  /** Whether a section linked to that one has shown a first page of its own (for one kept by the section it is linked to). */
  private shownFirst = false;
  /** The first section's header and footer (the document's own). */
  private firstHf: HeaderFooter | null = null;
  /** The bibliography bookmark open, and the one met in the paragraph being read. */
  private bibOpen: string | null = null;
  private bibMet: string | null = null;
  /** A table's notes, written after it as a paragraph, to leave out when the table comes from our own part. */
  private pendingNotes: string[] | null = null;
  /** The drawn table (object `id`) whose notes are being read from the lines after it, and the runs of those lines so far. */
  private notesLinks: { id: number; table: TableData; got: TextRun[]; lines: number } | null = null;
  private measure: Measure = documentMeasure((t, size, _f, style) => arialWidth(t, size, /bold/.test(style)));
  /** How the footnotes and endnotes are numbered, where not Word's own way. */
  private noteFormats: NoteFormats = {};
  /** The link the text being read is in (a w:hyperlink or a HYPERLINK field). */
  private link: string | undefined;
  /** The part whose relationships links are looked up in (the document, or the notes being read). */
  private part = '';
  /** Bookmarks met since the last paragraph was read: they go on the next one. */
  private pendingMarks = new Set<string>();
  /** The references: those in our part, then those read from Zotero's, Mendeley's and EndNote's citations. */
  private liveRefs: Reference[] = [];
  /** The reference manager whose citations or bibliography the file has (the first met). */
  private manager: CiteManager | undefined;
  /** Other programs' data in the file (custom XML, custom properties, add-in settings), kept to save back. */
  private kept: KeptParts | undefined;
  /** Chem4Word's CML parts, by the structure's id (c4w:customXmlPartGuid). */
  private cml = new Map<string, string>();
  /** Other programs' content controls met so far, by the id given them here. */
  private controls: Record<string, ContentControl> = {};
  /** The content control round the text being read, and the one round the paragraphs being read. */
  private ccRun: string | undefined;
  private ccBlock: string | undefined;
  /** A Chem4Word content control being read: its structure goes in place of the first picture in it. */
  private c4w: { guid: string; done: boolean } | null = null;
  /** The notes in footnotes.xml and endnotes.xml, by Word's id (read when first needed). */
  private noteEls: Partial<Record<'foot' | 'end', Map<string, Element>>> = {};

  /** Keep reference managers' citations and bibliographies as Word showed them (asked on open). */
  keepBib = false;
  /** A manager's bibliography being kept: the runs of each of its paragraphs, as read. */
  private capture: { id: number; paras: TextRun[][]; /** For a content control's: the tracked changes its text is in. */ revs?: Set<string | undefined> } | null = null;
  /** Citations and bibliographies kept as Word showed them, by object id. */
  private keptCites: number[] = [];
  private keptBibs: number[] = [];

  /** `asLines`: the tables of contents (counted from 0) kept as the lines the file has; none on a first reading (contentsKept). */
  constructor(bytes: Uint8Array, private deps: DocxReadDeps, private asLines: ReadonlySet<number> = new Set(), room?: EmbeddedRoom) {
    this.pkg = new PackageReader(bytes, room);
  }

  /** How many tables of contents were met, and those read as live ones that may ask for more than headings 1 to 3. */
  private contentsMet = 0;
  private contents: ContentsLines[] = [];

  /**
   * The tables of contents a live one would lose lines of: those that ask for other styles (TOC \t) or marked entries (\f) and show a
   * line that is no heading here, those with a line of a level past the third (its style, toc 4 to toc 9, or no heading where the lines have no such styles), and those of one part of the text
   * (\b). Any other is live whatever its lines say, as headings may have changed since Word last updated it.
   */
  contentsKept(doc: DocText): Set<number> {
    const known = new Map<number, ReadonlySet<string>>(), docs = withAndWithoutEquations(doc);
    const items = (n: number): ReadonlySet<string> => {
      const got = known.get(n) ?? listItems(docs.flatMap((d) => tocEntries(d, n)).flatMap((e) => [e.text, `${e.num ?? ''} ${e.text}`]));
      known.set(n, got);
      return got;
    };
    // (a label's table of figures is live again, whatever its lines said; one of the Caption style, only where its lines are captions with a number here)
    const figures = (name: string, lines: string[]): boolean => !name && !listsAll(lines.filter((l) => !/no table of figures entries/i.test(l)), listItems(docs.flatMap((d) => tofEntries(d, name)).map((e) => e.text)));
    return new Set(this.contents.filter((c) => (c.figures !== undefined && !c.part ? figures(c.figures, c.lines) : c.part ? c.lines.some((l) => l.trim()) : c.deep || ((c.others || !c.styled) && !listsAll(c.lines, items(c.levels))))).map((c) => c.at));
  }

  /** The reference manager whose bibliography the document has (EndNote, Mendeley, Zotero), or null. */
  bibliographyApp(): CiteManager | null {
    const main = this.mainPart();
    const root = this.pkg.xml(main)?.documentElement;
    if (!root) return null;
    // a field's instruction can be split over runs: all of them joined, each field's apart
    const joined = (name: string): string => Array.from(root.getElementsByTagNameNS('*', name)).map((e) => e.textContent ?? '').join('');
    // (then that of one deleted with Track Changes, which is still there until the change is accepted)
    const instr = joined('instrText')
      + Array.from(root.getElementsByTagNameNS('*', 'fldSimple')).map((e) => ` ${e.getAttributeNS(this.W, 'instr') ?? e.getAttribute('w:instr') ?? ''} `).join('') + ` ${joined('delInstrText')}`;
    for (const m of instr.matchAll(/ADDIN\s+(?:EN\.REFLIST|ZOTERO_BIBL|Mendeley\s+Bibliography)\b/gi)) {
      const app = bibFieldApp(m[0]);
      if (app) return app;
    }
    const tagged = Array.from(root.getElementsByTagNameNS('*', 'tag')).some((t) => (t.getAttributeNS(this.W, 'val') ?? t.getAttribute('w:val')) === 'MENDELEY_BIBLIOGRAPHY');
    return tagged ? 'mendeley-cite' : null;
  }

  /** The document's own part. Where the package's list is damaged, it and the file's properties are found by the names Word gives them. */
  private mainPart(): string {
    try { this.pkg.rels(''); } catch { this.pkg.relsAre('', PACKAGE_PARTS); this.warn('damagedParts'); }
    return this.pkg.relOfType('', REL.officeDocument) ?? 'word/document.xml';
  }

  read(): { doc: DocText; warnings: string[] } {
    const pkg = this.pkg;
    this.main = this.mainPart();
    this.part = this.main;
    // (its list of parts and links is damaged: the text is read without the links and pictures, with the styles, settings, notes and comments found by the names Word gives them)
    // (one that lists nothing where such parts are there, or that is not there itself, is damaged too)
    let damaged = false;
    const dir = this.main.slice(0, this.main.lastIndexOf('/') + 1), usual = USUAL_PARTS.map(([type, name]): [string, string] => [type, dir + name]);
    try { damaged = !pkg.rels(this.main).size && usual.some(([, path]) => pkg.has(path)); } catch { damaged = true; }
    if (damaged) {
      this.listLost = true;
      pkg.relsAre(this.main, usual);
      this.warn('damagedLinks');
    }
    const doc = this.textPart(pkg.xml(this.main));
    const root = doc?.documentElement;
    const body = root && kid(root, 'body');
    if (!root || !body) throw new Error('This is not a Word document');
    this.W = root.namespaceURI ?? W_NS;
    // (the properties and the settings are optional: a damaged one, an unclosed comment or an entity, costs them, not the document)
    const settingsPath = pkg.relOfType(this.main, DOCX_REL.settings);
    // (they hold Restrict Editing: not found, it is said)
    if (damaged && !settingsPath) this.warn('missingSettings');
    for (const path of [pkg.relOfType('', REL.coreProps), pkg.relOfType('', REL.extendedProps), pkg.relOfType('', REL.customProps), settingsPath]) {
      if (!path) continue;
      // (the settings hold Restrict Editing: its loss is said when the damaged part had one, as it is not only a property)
      if (path === settingsPath && !pkg.has(path)) this.warn('missingSettings');
      try { pkg.xml(path); } catch (e) {
        const restricted = path === settingsPath && (pkg.text(path) ?? '').indexOf('documentProtection') >= 0;
        pkg.drop(path);
        this.warn(restricted ? 'damagedSettings' : e instanceof PartTooDeep ? 'deepPart' : 'damagedPart');
      }
    }
    if (!pkg.typesSound()) this.warn(pkg.typesDeep ? 'deepKept' : 'damagedTypes');
    this.readTheme();
    this.readStyles();
    this.readNumbering();
    this.readModel();
    this.readKept();
    // a .docm's (or macro-enabled template's) macros, which a .docx can't hold
    if ([...pkg.rels(this.main).values()].some((r) => r.type === REL.vbaProject)) this.warn('macros');
    // the sections: each paragraph's section properties end a section, the body's the last
    // (not those kept in a tracked change's record of what they were, nor one in a table's cell or a text box, where no section can end)
    const cells = new Map<Element, boolean>();
    /** Whether it is in a table's cell or a text box (each element round the ones asked about gone through once, however deep a file nests them). */
    const inCell = (e: Element): boolean => {
      const up: Element[] = [];
      let at: Element | null = e, is: boolean | undefined;
      while (at && (is = cells.get(at)) === undefined) { if (at.localName === 'tc' || at.localName === 'txbxContent') { is = true; break; } up.push(at); at = at.parentElement; }
      for (const x of up) cells.set(x, !!is);
      return !!is;
    };
    const sects = Array.from(root.getElementsByTagNameNS(this.W, 'sectPr')).filter((e) => e.parentElement?.localName !== 'sectPrChange' && !inCell(e));
    const last = kids(body, 'sectPr')[0] ?? null;
    this.sects = [...sects.filter((e) => e !== last), ...(last ? [last] : [])];
    const first = this.sects[0] ?? null;
    this.readPage(first);
    this.docPage = this.page;
    this.docBorder = this.pageBorderOf(first);
    const hf = this.readHeaderFooter(first).hf;
    this.lastHf = hf;
    this.firstHf = hf;
    this.blocks(kids(body));
    this.settleNotes();
    // (comments on a point in empty paragraphs, with no text anywhere to put them on)
    // (in a document of empty paragraphs only: on the first paragraph's mark, its break, as a comment on just that break)
    if (this.cmtNext.length && this.out.length > 1 && this.out.every((p) => !p.runs.length && !p.table)) {
      const first = this.out[0];
      first.mark = { ...first.mark, cmt: cmtString([...new Set([...cmtIds(first.mark.cmt), ...this.cmtNext])]) };
      for (const id of this.cmtNext) this.cmtCarried.add(id);
      this.cmtNext = [];
    }
    if (this.cmtNext.length) { this.warn('cmtLost'); this.cmtNext = []; }
    this.trackedOthers(root);
    this.resolveRefs();
    this.joinBibliographies();
    const out = this.assemble(hf, first);
    this.keptValidFor(out);
    this.readPageLook(out, root, first);
    keepUsedMarks(out);
    withoutEntryMarks(out);
    const props = this.readProps();
    if (props) out.props = props;
    for (const n of this.oleNotes.texts()) this.warnings.add(n);
    return { doc: out, warnings: [...this.warnings] };
  }

  /** The document's properties: title, subject, author and keywords (docProps/core.xml), and company (docProps/app.xml). */
  private readProps(): DocProps | null {
    const out: DocProps = {};
    const text = (root: Element | null | undefined, name: string) => {
      const el = root ? Array.from(root.getElementsByTagNameNS('*', name))[0] : undefined;
      const v = el?.textContent?.trim();
      return v || undefined;
    };
    const corePath = this.pkg.relOfType('', REL.coreProps);
    const core = corePath ? this.pkg.xml(corePath)?.documentElement : null;
    const appPath = this.pkg.relOfType('', REL.extendedProps);
    const app = appPath ? this.pkg.xml(appPath)?.documentElement : null;
    const got: [keyof DocProps, string | undefined][] = [
      ['title', text(core, 'title')], ['subject', text(core, 'subject')], ['author', text(core, 'creator')],
      ['keywords', text(core, 'keywords')], ['created', text(core, 'created')], ['saved', text(core, 'modified')], ['company', text(app, 'Company')],
    ];
    for (const [k, v] of got) if (v) out[k] = v;
    return Object.keys(out).length ? out : null;
  }

  /** Word was set to track changes in this document (settings.xml's w:trackRevisions). */
  private trackOn(): boolean {
    const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
    const st = path ? this.pkg.xml(path) : null;
    const el = st?.getElementsByTagNameNS('*', 'trackRevisions')[0];
    return !!el && this.on(el);
  }

  /** Word's hyphenation settings (settings.xml), or null when it has none. */
  private hyphenRead(): DocText['hyphen'] | null {
    const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
    const st = path ? this.pkg.xml(path) : null;
    if (!st) return null;
    const el = (n: string) => st.getElementsByTagNameNS('*', n)[0];
    const val = (n: string) => { const v = Number(el(n)?.getAttributeNS(this.W, 'val') ?? el(n)?.getAttribute('w:val') ?? undefined); return Number.isFinite(v) ? v : undefined; };
    const auto = !!el('autoHyphenation') && this.on(el('autoHyphenation'));
    const limit = val('consecutiveHyphenLimit');
    const zone = val('hyphenationZone');
    const caps = el('doNotHyphenateCaps') ? !this.on(el('doNotHyphenateCaps')) : undefined;
    if (!auto && !limit && zone === undefined && caps === undefined) return null;
    return { auto, ...(limit ? { limit } : {}), ...(zone !== undefined ? { zone: atMost(zone / 20) } : {}), ...(caps === false ? { caps } : {}) };
  }

  /** Restrict Editing (settings.xml's w:documentProtection, when enforced), with the password's hash as Word keeps it. */
  private protection(): Protection | null {
    const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
    const el = path ? this.pkg.xml(path)?.getElementsByTagNameNS('*', 'documentProtection')[0] : null;
    if (!el) return null;
    const edit = this.a(el, 'edit');
    const enforced = this.a(el, 'enforcement');
    if (!enforced || !['1', 'true', 'on'].includes(enforced) || !edit || !(['readOnly', 'comments', 'trackedChanges', 'forms'] as string[]).includes(edit)) return null;
    const p: Protection = { edit: edit as ProtectKind };
    // Word 2010's attribute names, or those of the standard's second edition
    const hash = this.a(el, 'hash') ?? this.a(el, 'hashValue');
    const salt = this.a(el, 'salt') ?? this.a(el, 'saltValue');
    if (hash && salt) {
      const sid = Number(this.a(el, 'cryptAlgorithmSid'));
      const named = this.a(el, 'algorithmName');
      const alg = named ?? Object.keys(ALG_SIDS).find((k) => ALG_SIDS[k] === sid) ?? 'SHA-1';
      // (a spin count of 0 is one: only one not given, or not a count, is Word's 100000)
      const spinText = this.a(el, 'cryptSpinCount') ?? this.a(el, 'spinCount');
      const spin = spinText === null || spinText.trim() === '' ? NaN : Number(spinText);
      Object.assign(p, { hash, salt, alg, spin: Number.isInteger(spin) && spin >= 0 ? spin : 100000 });
    }
    return p;
  }

  /** Tracked changes kept only in part: moves (as a deletion and an insertion), and formatting changes other than to text (accepted). */
  private trackedOthers(root: Element): void {
    const has = (name: string) => root.getElementsByTagNameNS(this.W, name).length > 0;
    // (a move's two ends are paired by the name on their ranges)
    if ((has('moveFrom') && !has('moveFromRangeStart')) || (has('moveTo') && !has('moveToRangeStart'))) this.warn('moves');
    if (['pPrChange', 'sectPrChange', 'tblPrChange', 'trPrChange', 'tcPrChange', 'tblGridChange', 'numberingChange', 'tblPrExChange'].some(has)) this.warn('propChanges');
  }

  private warn(k: keyof typeof WARN): void {
    this.warnings.add(WARN[k]);
  }

  // ---------------------------------------------------------------- attributes

  private a(el: Element | null | undefined, name = 'val'): string | null {
    if (!el) return null;
    return el.getAttributeNS(this.W, name) ?? el.getAttribute('w:' + name);
  }

  /**
   * The color a shading element (w:shd) shows, as six hex digits, or null: its fill, and over it, for a pattern that is a share of
   * its other color (w:val pct5 to pct95, or solid for all of it: ECMA-376 Part 1, 17.18.78 ST_Shd), that much of w:color (black
   * when it is auto) mixed in, on white when there is no fill. Stripes and grids show as their fill.
   */
  private shadeFill(shd: Element | null | undefined): string | null {
    if (!shd) return null;
    const fill = this.shadeColor(shd, 'fill', 'themeFill');
    const val = this.a(shd) ?? '';
    const pct = /^pct(\d{1,2})$/.exec(val);
    if (!pct && val !== 'solid') return fill;
    // (12, 37, 62 and 87 stand for a half more: 12.5% and so on, 17.18.78)
    const share = pct ? (Number(pct[1]) + (['12', '37', '62', '87'].includes(pct[1]) ? 0.5 : 0)) / 100 : 1;
    const front = this.shadeColor(shd, 'color', 'theme') ?? '000000', back = fill ?? 'ffffff';
    return [0, 2, 4].map((i) => Math.round(parseInt(front.slice(i, i + 2), 16) * share + parseInt(back.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('');
  }

  /**
   * One of a shading element's two colors, or null for auto: the attribute itself when it is a color (Word writes the color it
   * worked out there, beside the theme's: tint and shade done, through the document's color map), else its theme color
   * (w:themeFill with w:themeFillTint and w:themeFillShade, or w:themeColor with w:themeTint and w:themeShade: 17.3.4).
   */
  private shadeColor(shd: Element, plain: 'fill' | 'color', themed: 'themeFill' | 'theme'): string | null {
    const ok = (v: string | null | undefined) => (v && /^[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
    const explicit = ok(this.a(shd, plain));
    const tf = explicit ? null : this.a(shd, themed === 'theme' ? 'themeColor' : themed);
    const theme = tf ? this.themeColors() : null;
    if (!tf || !theme) return explicit;
    // (text and background colors, the accents and the links go through the document's color map: w:clrSchemeMapping; dark and light colors are the theme's own)
    const named = new Map([['dark1', 'dk1'], ['light1', 'lt1'], ['dark2', 'dk2'], ['light2', 'lt2'], ['text1', 'tx1'], ['background1', 'bg1'], ['text2', 'tx2'], ['background2', 'bg2'], ['hyperlink', 'hlink'], ['followedHyperlink', 'folHlink']]);
    const base = ok(themeColorHex(theme, named.get(tf) ?? tf, this.schemeNames()));
    const part = (name: string) => { const v = this.a(shd, name); return v && /^[0-9a-f]{1,2}$/i.test(v) ? parseInt(v, 16) / 255 : 1; };
    return base && wordTintShade(base, part(`${themed}Tint`), part(`${themed}Shade`)).toLowerCase();
  }

  /** A switch (bold, keep with next): on unless it says 0, false or off. */
  private on(el: Element | null | undefined): boolean {
    const v = this.a(el);
    return v === null || !/^(0|false|off|none)$/i.test(v);
  }

  /**
   * A cell's width (w:tcW) in points: twentieths of a point (dxa, or no type), or a share of the
   * text's width (pct: fiftieths of a percent, or "50%"; ECMA-376 part 1, 17.18.107 ST_TblWidth).
   * Undefined for auto and nil.
   */
  private cellWidth(el: Element | null | undefined): number | undefined {
    const type = this.a(el, 'type');
    if (type === null || type === 'dxa') return this.tw(el, 'w');
    if (type !== 'pct') return undefined;
    const v = this.a(el, 'w') ?? '';
    const n = parseFloat(v);
    if (!Number.isFinite(n) || n <= 0) return undefined;
    return (this.cellRoom ?? this.textW) * (v.trim().endsWith('%') ? n / 100 : n / 5000);
  }
  /** The width of the table cell being read (a table inside it is measured by it), or null outside a table. */
  private cellRoom: number | null = null;

  /** The parts and links a part names (its .rels); none when that list is damaged: its text is read, without them. */
  private partRels(part = this.part): ReturnType<PackageReader['rels']> {
    try { return this.pkg.rels(part); } catch { this.warn('damagedLinks'); return NO_RELS; }
  }

  /** A space, an indent or a tab's place in points: no more than Word's own most, 22 inches, either way (a damaged file can say anything). */
  private space(el: Element | null | undefined, name: string): number | undefined {
    const v = this.tw(el, name);
    return v === undefined ? undefined : atMost(v);
  }

  /** A measure in twentieths of a point, in points. */
  private tw(el: Element | null | undefined, name: string): number | undefined {
    const v = this.a(el, name);
    if (v === null) return undefined;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n / 20 : undefined;
  }

  // ---------------------------------------------------------------- theme, styles, lists, our part

  /** A part whose text is read, its phonetic guides left out (and said so): withoutGuides. */
  private textPart(doc: Document | null): Document | null {
    if (doc && withoutGuides(doc)) this.warnings.add(GUIDES_NOTE);
    return doc;
  }

  /**
   * An optional part as XML: a damaged one (an unclosed comment, an entity, nested too deep) costs what it holds, said with
   * `note`, not the document, as the properties and settings are read; null when there is none.
   */
  private optionalXml(path: string | null | undefined, note: keyof typeof WARN): Document | null {
    if (!path) return null;
    // (one the file names but doesn't have is as lost as a damaged one; a header's note is given where it is asked for, missingHeaders)
    if (note !== 'damagedHeaders' && !this.pkg.has(path) && !this.damaged.has(path)) this.warn(note);
    // (one nested too deep may be whole all the same)
    try { return this.textPart(this.pkg.xml(path)); } catch (e) { this.pkg.drop(path); this.damaged.add(path); this.warn(e instanceof PartTooDeep ? 'deepPart' : note); return null; }
  }
  /** The parts found damaged, which the package has no more. */
  private readonly damaged = new Set<string>();

  private readTheme(): void {
    const th = this.optionalXml(this.pkg.relOfType(this.main, DOCX_REL.theme), 'damagedTheme');
    if (!th) return;
    const fs = th.getElementsByTagNameNS('*', 'fontScheme')[0];
    this.theme.major = kid(kid(fs, 'majorFont'), 'latin')?.getAttribute('typeface') ?? '';
    this.theme.minor = kid(kid(fs, 'minorFont'), 'latin')?.getAttribute('typeface') ?? '';
  }

  private readRPr(el: Element | null, direct = true): RProps {
    const out: RProps = {};
    const fx: string[] = [];
    const raw: Record<string, string> = {};
    for (const c of kids(el)) {
      // Word's run properties not read here (emboss, a text border, character scale...), kept as
      // written by their place among the others (TextRun.wrx)
      const slot = c.namespaceURI === this.W ? KEPT_RPR[c.localName] : undefined;
      if (direct && slot) {
        raw[slot] = (raw[slot] ?? '') + elementXml(c).replace(/ xmlns:w="[^"]*"/g, '');
        if (c.localName !== 'shadow') continue;
      }
      // Word 2010's text effects (glow, reflection, 3-D...) set on the text itself, kept as Word
      // wrote them, with what is drawn here read from them (a style's, such as ligatures for
      // the whole document, aren't put on every run)
      if (direct && c.namespaceURI === W14_NS && c.prefix === 'w14' && (W14_FX as readonly string[]).includes(c.localName) && !badW14(c)) {
        fx.push(elementXml(c).replaceAll(` xmlns:w14="${W14_NS}"`, ''));
        continue;
      }
      switch (c.localName) {
        case 'rFonts': {
          const th = this.a(c, 'asciiTheme') ?? this.a(c, 'hAnsiTheme');
          const f = th ? (/^major/.test(th) ? this.theme.major : this.theme.minor) : null;
          const font = f || this.a(c, 'ascii') || this.a(c, 'hAnsi');
          if (font) out.font = font;
          // the theme's font named (17.3.2.26, 17.18.96), kept beside the font it gives
          out.thf = th ? themeAttrs(c, this.W, ['asciiTheme', 'hAnsiTheme', 'eastAsiaTheme', 'cstheme']) : undefined;
          out.thfv = th ? font || undefined : undefined;
          break;
        }
        case 'b': out.bold = this.on(c); break;
        case 'i': out.italic = this.on(c); break;
        case 'u': {
          // the underline's kind and colour (17.3.2.40; single and none are the model's own)
          const v = this.a(c) ?? 'single';
          out.underline = v !== 'none';
          out.ukind = v !== 'none' && v !== 'single' ? v : undefined;
          const uc = this.a(c, 'color');
          out.ucolor = uc && /^[0-9a-f]{6}$/i.test(uc) ? `#${uc.toLowerCase()}` : undefined;
          break;
        }
        case 'sz': { const v = parseFloat(this.a(c) ?? ''); if (v > 0) out.size = Math.min(MOST_SIZE, v / 2); break; }
        case 'color': {
          const v = this.a(c) ?? 'auto';
          out.color = /^[0-9a-f]{6}$/i.test(v) ? `#${v.toLowerCase()}` : null;
          // a theme colour (17.3.2.6), kept beside the colour Word wrote with it
          const tc = this.a(c, 'themeColor');
          out.thc = tc ? themeAttrs(c, this.W, ['themeColor', 'themeTint', 'themeShade']) : undefined;
          out.thcv = tc ? out.color ?? undefined : undefined;
          break;
        }
        case 'vertAlign': { const v = this.a(c); out.pos = v === 'subscript' ? 'sub' : v === 'superscript' ? 'sup' : 'base'; break; }
        case 'vanish': out.hidden = this.on(c); break;
        // the proofing language (its Latin text's), and text marked not to be checked
        case 'lang': { const v = this.a(c); if (v) out.lang = v; break; }
        case 'noProof': out.noProof = this.on(c); break;
        // raised or lowered from the line (half-points)
        case 'position': { const v = parseFloat(this.a(c) ?? ''); if (Number.isFinite(v)) out.raise = atMost(v / 2); break; }
        case 'rStyle': {
          const id = this.a(c) ?? '';
          const st = this.charStyle(id);
          Object.assign(out, st);
          // (what the document's defaults turn on stays on, 17.7.3)
          // (a double strikethrough is no toggle: with either there, the text stays struck)
          out.tog = TOGGLES.filter((k) => st[k] && !this.docDefaults.r[k] && !(k === 'strike' && st.dstrike));
          // a character style of the person's (or Word's Emphasis, Strong…) is kept as one
          if (direct && this.keptCharStyle(id)) { out.cstyle = id; this.usedChar.add(id); }
          break;
        }
        case 'highlight': { const v = this.a(c) ?? 'none'; out.highlight = Object.hasOwn(WORD_HIGHLIGHTS, v) ? WORD_HIGHLIGHTS[v] : null; break; }
        case 'shd': {
          // shading behind the text: kept as a highlight unless a real highlight is set too
          const f = this.a(c) === 'nil' ? null : this.shadeFill(c);
          const highlighted = !!out.highlight;
          if (!highlighted) out.highlight = f ? `#${f}` : null;
          // a patterned or theme shading (17.3.2.32, 17.18.78): shown as its fill, written back as
          // it was while that is the run's colour behind the text (TextRun.wrx 'shd')
          const pattern = this.a(c) ?? 'clear';
          if (direct && (!['clear', 'nil', 'solid'].includes(pattern) || c.getAttributeNS(this.W, 'themeFill') !== null || c.getAttributeNS(this.W, 'themeColor') !== null) && !highlighted && out.highlight) {
            raw.shd = elementXml(c).replace(/ xmlns:w="[^"]*"/g, '');
            raw.shdFill = out.highlight;
          } else if (direct && highlighted && pattern !== 'nil') {
            // (under a highlight, which covers it: kept with it)
            raw.shd = elementXml(c).replace(/ xmlns:w="[^"]*"/g, '');
            raw.shdUnder = out.highlight!;
          }
          break;
        }
        // (one of the two is on at a time, 17.3.2.9: the later one read wins)
        // (off, it leaves a double strikethrough on, its own or a style's: mergeR)
        case 'strike':
          if (this.on(c)) { out.strike = true; if (out.dstrike !== false) out.dstrike = undefined; delete out.under; } else if (out.dstrike) out.under = false;
          // (turned off again, one that took the place of a double one is as if it never had: a style's double one stays)
          else { if (out.dstrike === undefined) delete out.dstrike; out.strike = false; }
          break;
        // (turned off, it takes off only a double strikethrough: a single one beside it stays; one
        // it is over, from a style, is taken off when the two are put together: mergeR)
        case 'dstrike':
          if (this.on(c)) { if (out.strike === false) out.under = false; else if (out.strike && !out.dstrike) out.under = true; out.strike = true; out.dstrike = true; } else if (out.dstrike) { if (out.under !== undefined) out.strike = out.under; else delete out.strike; out.dstrike = false; } else out.dstrike = false;
          break;
        case 'smallCaps': out.smallCaps = this.on(c); break;
        case 'caps': out.allCaps = this.on(c); break;
        // character spacing (twentieths of a point) and kerning taken off
        case 'spacing': { const v = parseFloat(this.a(c) ?? ''); out.spacing = Number.isFinite(v) && v ? Math.round(atMost(v / 20) * 100) / 100 : undefined; break; }
        case 'kern': { const v = Number(this.a(c) ?? 0); out.kern = Number.isFinite(v) && v > 0 ? v / 2 : 0; break; }
        // Word 2010's text effects (w14)
        case 'shadow': out.shadow = c.namespaceURI?.includes('2010') ? true : this.on(c) || undefined; break;
        case 'textOutline': {
          const clr = c.getElementsByTagNameNS('*', 'srgbClr')[0];
          const v = clr ? (clr.getAttributeNS(clr.namespaceURI, 'val') || clr.getAttribute('w14:val')) : null;
          const none = c.getElementsByTagNameNS('*', 'noFill').length > 0;
          if (v && !none && /^[0-9a-f]{6}$/i.test(v)) {
            out.outline = `#${v.toLowerCase()}`;
            const w = Number(c.getAttributeNS(c.namespaceURI, 'w') || c.getAttribute('w14:w') || 0);
            if (w > 0 && w <= 20116800 && Math.abs(w / 12700 - 0.75) > 0.01) out.outlineW = Math.round((w / 12700) * 100) / 100;
          }
          break;
        }
        case 'textFill': {
          if (c.getElementsByTagNameNS('*', 'noFill').length) { out.noFill = true; break; }
          const al = c.getElementsByTagNameNS('*', 'alpha')[0];
          const v = al ? Number(al.getAttributeNS(al.namespaceURI, 'val') || al.getAttribute('w14:val') || 0) : 0;
          if (v > 0 && v <= 100000) out.transparency = Math.round((v / 100000) * 100) / 100;
          break;
        }
      }
    }
    // (one set on the run itself is as it says)
    if (out.tog) {
      // (a double strikethrough set off says nothing of a single one)
      const own = new Set(kids(el).filter((c) => c.localName !== 'dstrike' || this.on(c)).map((c) => RUN_TOGGLES[c.localName]));
      out.tog = out.tog.filter((k) => !own.has(k));
      if (!out.tog.length) delete out.tog;
    }
    if (fx.length) {
      out.wfx = fx.join('');
      Object.assign(out, w14Look(out.wfx));
    }
    // (the run's own theme colour and font, with what they give)
    if (direct && out.thc) { raw.thc = out.thc; raw.thcv = out.thcv ?? ''; }
    if (direct && out.thf) { raw.thf = out.thf; raw.thfv = out.thfv ?? ''; }
    if (Object.keys(raw).length) out.wrx = JSON.stringify(raw);
    return out;
  }

  private readPPr(el: Element | null): PProps {
    const out: PProps = {};
    for (const c of kids(el)) {
      switch (c.localName) {
        case 'jc': { const j = JUSTIFY[this.a(c) ?? '']; if (j) out.align = j; break; }
        case 'framePr': {
          // a text frame set at the right or in the middle of the margins (a page number in a footer, as older Words made it): its paragraph is aligned there
          // (a drop cap: w:dropCap "drop" or "margin"; "none" is none, ECMA-376 part 1, 17.18.20)
          if (isDropCap(c.getAttributeNS(this.W, 'dropCap') ?? c.getAttribute('w:dropCap'))) break;
          const x = c.getAttributeNS(this.W, 'xAlign') ?? c.getAttribute('w:xAlign');
          const shown = x === 'right' || x === 'outside' ? 'right' as const : x === 'center' ? 'center' as const : null;
          if (shown && !kid(el, 'jc')) out.align = shown;
          break;
        }
        case 'spacing': {
          const b = this.space(c, 'before'), af = this.space(c, 'after'), line = this.a(c, 'line');
          // "automatic" spacing (from web pages) is 14 pt
          if (yes(this.a(c, 'beforeAutospacing'))) out.before = 14;
          else if (b !== undefined) out.before = b;
          if (yes(this.a(c, 'afterAutospacing'))) out.after = 14;
          else if (af !== undefined) out.after = af;
          if (line !== null && Number.isFinite(parseFloat(line))) out.line = { v: Math.min(20 * WORD_WIDEST, parseFloat(line)), rule: this.a(c, 'lineRule') ?? 'auto' };
          break;
        }
        case 'ind': {
          const left = this.space(c, 'left') ?? this.space(c, 'start');
          if (left !== undefined) out.left = left;
          const right = this.space(c, 'right') ?? this.space(c, 'end');
          if (right !== undefined) out.right = right;
          const hang = this.space(c, 'hanging'), first = this.space(c, 'firstLine');
          if (hang !== undefined) out.first = -hang;
          else if (first !== undefined) out.first = first;
          break;
        }
        case 'keepNext': out.keepNext = this.on(c); break;
        case 'keepLines': out.keepLines = this.on(c); break;
        case 'widowControl': out.widow = this.on(c); break;
        case 'pageBreakBefore': out.pageBreak = this.on(c); break;
        case 'suppressLineNumbers': out.noLineNumbers = this.on(c); break;
        case 'suppressAutoHyphens': out.noHyphen = this.on(c); break;
        case 'outlineLvl': { const v = Number(this.a(c)); if (v >= 0 && v <= 9) out.outline = v + 1; break; } // (9: body text, which a style can set over a heading's level: 10 here)
        case 'contextualSpacing': out.contextual = this.on(c); break;
        case 'bidi': out.bidi = this.on(c); break;
        case 'pBdr': {
          const b: ParaBorders = {};
          for (const side of kids(c)) {
            const name = side.localName === 'start' ? 'left' : side.localName === 'end' ? 'right' : side.localName;
            if (!['top', 'bottom', 'left', 'right', 'between'].includes(name)) continue;
            const line = readBorder(side, (e, n) => this.a(e, n));
            // (one turned off, nil or none, is kept as such: it takes away the side of the style it is based on)
            b[name as keyof ParaBorders] = line ?? { style: 'none', w: 0, color: '#000000' };
          }
          out.border = b;
          break;
        }
        case 'shd': {
          // (w:val nil or none: no shading at all, whatever its fill says)
          const val = this.a(c);
          const fill = val === 'nil' || val === 'none' ? null : this.shadeFill(c);
          out.shade = fill ? `#${fill}` : null;
          break;
        }
        case 'tabs': {
          const tabs: NonNullable<PProps['tabs']> = [];
          for (const t of kids(c, 'tab')) {
            const pos = this.space(t, 'pos');
            const v = this.a(t) ?? 'left';
            if (pos === undefined) continue;
            if (v === 'clear') { tabs.push({ pos, kind: null }); continue; }
            const kind = TAB_KINDS[v];
            if (!kind || pos <= 0) continue;
            const leader = TAB_LEADERS[this.a(t, 'leader') ?? ''];
            tabs.push(leader ? { pos: round(pos), kind, leader } : { pos: round(pos), kind });
          }
          if (tabs.length) out.tabs = tabs;
          break;
        }
        case 'numPr': {
          const id = this.a(kid(c, 'numId'));
          if (id !== null) out.numId = id;
          const lvl = this.a(kid(c, 'ilvl'));
          if (lvl !== null) out.ilvl = Number(lvl) || 0;
          break;
        }
      }
    }
    return out;
  }

  private readStyles(): void {
    const st = this.optionalXml(this.pkg.relOfType(this.main, DOCX_REL.styles), 'damagedStyles');
    const root = st?.documentElement;
    if (!root) return;
    const latent = kid(root, 'latentStyles');
    if (latent) this.latentXml = elementXml(latent).replaceAll(` xmlns:w="${W_NS}"`, '');
    const dd = kid(root, 'docDefaults');
    this.docDefaults = { r: this.readRPrPlain(kid(dd, 'rPrDefault', 'rPr')), p: this.readPPr(kid(dd, 'pPrDefault', 'pPr')) };
    for (const s of kids(root, 'style')) {
      const id = this.a(s, 'styleId') ?? '';
      const type = this.a(s, 'type') ?? 'paragraph';
      const name = this.a(kid(s, 'name')) ?? id;
      const ws: WStyle = {
        id, type, name, basedOn: this.a(kid(s, 'basedOn')) ?? undefined, next: this.a(kid(s, 'next')) ?? undefined,
        isDefault: yes(this.a(s, 'default')), p: {}, r: {}, el: s,
      };
      this.wstyles.set(`${type}:${id}`, ws);
      if (type === 'paragraph' && ws.isDefault) this.defaultPara = id;
      if (type === 'table' && ws.isDefault) this.defaultTable = id;
    }
    // what each style gives, its own settings over those of the style it is based on
    for (const ws of this.wstyles.values()) {
      ws.p = this.readPPr(kid(ws.el, 'pPr'));
      ws.r = this.readRPrPlain(kid(ws.el, 'rPr'));
    }
    // Word's style ids to ours
    const taken = new Set<string>();
    for (const ws of this.wstyles.values()) {
      if (ws.type !== 'paragraph') continue;
      const ours = ws.id === this.defaultPara ? 'Normal' : BUILT_IN[ws.name.toLowerCase()];
      // (one style is Normal: the default one where there is one, whatever its name, else the first named so)
      if (ours === 'Normal' && ws.id !== this.defaultPara && this.wstyles.has(`paragraph:${this.defaultPara}`)) continue;
      if (ours && taken.has(ours)) continue;
      if (ours) { this.idMap.set(ws.id, ours); taken.add(ours); }
    }
    // (an id is one style's, whatever its kind: not one of the file's other styles', nor of those every file saved here has)
    const otherIds = new Set(['DefaultParagraphFont', 'NoList', 'TableNormal', FORMULA_STYLE, ...WORD_INNER_CHAR, ...Object.keys(defaultCharStyles())]);
    for (const ws of this.wstyles.values()) if (ws.type !== 'paragraph') otherIds.add(ws.id);
    for (const ws of this.wstyles.values()) {
      if (ws.type !== 'paragraph' || this.idMap.has(ws.id)) continue;
      let id = ws.id || 'Style';
      // ("__proto__" can't be a key of the document's styles)
      while (taken.has(id) || otherIds.has(id) || id === '__proto__' || Object.prototype.hasOwnProperty.call(BUILT_IN_IDS, id)) id += '_';
      this.idMap.set(ws.id, id);
      taken.add(id);
    }
  }

  /** The file's w:latentStyles, kept to write back. */
  private latentXml: string | undefined;

  /**
   * The file's styles that aren't styles here, as Word had them, to write back: every one but the
   * defaults (written afresh) and the paragraph styles read as styles here (`styles`, by our ids).
   */
  private keptStyles(styles: Record<string, unknown>): KeptParts['styles'] {
    const out: NonNullable<KeptParts['styles']> = [];
    for (const ws of this.wstyles.values()) {
      if (ws.isDefault || !ws.id) continue;
      if (ws.type === 'paragraph' && (ws.id === this.defaultPara || styles[this.idMap.get(ws.id) ?? ''])) continue;
      let xml = elementXml(ws.el).replaceAll(` xmlns:w="${W_NS}"`, '');
      // (a character style linked to a paragraph style read here under another id: linked to that id)
      const lk = ws.type === 'character' ? this.a(kid(ws.el, 'link')) : null;
      const ours = lk ? this.idMap.get(lk) : undefined;
      if (lk && ours && ours !== lk && styles[ours]) xml = xml.replace(/(<w:link w:val=")[^"]*(")/, (_m, a: string, b: string) => `${a}${ours.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}${b}`);
      if (ws.type === 'paragraph') {
        xml = xml.replace(/(<w:(?:basedOn|next) w:val=")([^"]*)(")/g, (m, a: string, v: string, b: string) => {
          const ours = this.idMap.get(v);
          return ours && ours !== v && styles[ours] ? `${a}${ours.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}${b}` : m;
        });
      }
      out.push({ type: ws.type, id: ws.id, xml });
    }
    return out.length ? out : undefined;
  }

  /** Text formatting without character styles (for the styles themselves). */
  private readRPrPlain(el: Element | null): RProps {
    if (!el) return {};
    const clone = el.cloneNode(true) as Element;
    for (const c of kids(clone, 'rStyle')) clone.removeChild(c);
    return this.readRPr(clone, false);
  }

  /** A style and those it is based on, the nearest first, each once: MAX_STYLE_LEVELS of them at most. */
  private styleLevels(type: string, id: string | null | undefined): WStyle[] {
    const list: WStyle[] = [];
    const seen = new Set<string>();
    for (let s = id ? this.wstyles.get(`${type}:${id}`) : undefined; s && !seen.has(s.id); s = s.basedOn ? this.wstyles.get(`${type}:${s.basedOn}`) : undefined) {
      if (list.length >= MAX_STYLE_LEVELS) { this.warn('deepStyles'); break; }
      seen.add(s.id);
      list.push(s);
    }
    return list;
  }

  /** A style's settings with those of the styles it is based on. */
  private chain(type: string, id: string | undefined): { p: PProps; r: RProps } {
    const list = this.styleLevels(type, id).reverse();
    return { p: mergeP(...list.map((s) => s.p)), r: mergeR(...list.map((s) => s.r)) };
  }

  /** Whether a paragraph style's chain (or lower/upper layers, up to any explicit `fill="auto"` reset) gives a non-white paragraph shading. */
  private styleHasShade(id: string | undefined, lower?: PProps, upper?: PProps): boolean {
    if (upper?.shade === null) return false;
    if (upper?.shade && upper.shade !== '#ffffff') return true;
    for (const s of this.styleLevels('paragraph', id)) {
      if (s.p.shade === null) return false;
      if (s.p.shade && s.p.shade !== '#ffffff') return true;
    }
    if (lower?.shade === null) return false;
    if (lower?.shade && lower.shade !== '#ffffff') return true;
    return !!this.docDefaults.p.shade && this.docDefaults.p.shade !== '#ffffff';
  }

  /** Character styles kept as styles here, met in the text. */
  private usedChar = new Set<string>();

  /** A character style to keep as one (not Word's working ones, nor those linked to a paragraph style). */
  private keptCharStyle(id: string): boolean {
    const ws = this.wstyles.get(`character:${id}`);
    // ("__proto__" can't be a key of the document's styles: its look goes on the text)
    return !!ws && id !== '__proto__' && !WORD_INNER_CHAR.has(id) && id !== FORMULA_STYLE && ws.name !== 'Chemical Formula' && !kid(ws.el, 'link');
  }

  /** The character styles met, as styles here: what each sets. */
  private charStylesRead(kept: (id: string) => boolean): Record<string, CharStyle> | undefined {
    if (!this.usedChar.size) return undefined;
    const own = defaultCharStyles();
    const out: Record<string, CharStyle> = {};
    // (with the styles they are based on, all the way up, where those are kept as styles: a chain is of styles written here)
    const ids = new Set<string>();
    for (const id of this.usedChar) {
      // (Word's link styles only where some text kept is in them: not a contents list's, made again here)
      if (rt.LINK_STYLES.has(id) && !kept(id)) continue;
      for (let w: string | undefined = id; w && !ids.has(w) && this.keptCharStyle(w); w = this.wstyles.get(`character:${w}`)?.basedOn) ids.add(w);
    }
    for (const id of ids) {
      const ws = this.wstyles.get(`character:${id}`);
      const r = this.chain('character', id).r;
      const cs: CharStyle = { id, name: own[id]?.name ?? ws?.name ?? id };
      if (!own[id] && !rt.LINK_STYLES.has(id)) cs.custom = true;
      if (r.font) cs.font = r.font;
      if (r.size) cs.size = r.size;
      if (r.bold !== undefined) cs.bold = r.bold;
      if (r.italic !== undefined) cs.italic = r.italic;
      if (r.underline) cs.underline = true;
      if (r.underline && r.ukind) cs.ukind = r.ukind;
      if (r.color) cs.color = r.color;
      if (r.smallCaps) cs.smallCaps = true;
      if (r.allCaps) cs.allCaps = true;
      if (r.strike) cs.strike = true;
      if (r.strike && r.dstrike) cs.dstrike = true;
      if (r.thc || r.thf) cs.wth = JSON.stringify({ ...(r.thc ? { c: r.thc, cv: r.thcv ?? '' } : {}), ...(r.thf ? { f: r.thf, fv: r.thfv ?? '' } : {}) });
      if (ws?.basedOn && ws.basedOn !== id && ids.has(ws.basedOn)) cs.basedOn = ws.basedOn;
      out[id] = cs;
    }
    return Object.keys(out).length ? out : undefined;
  }

  private charCache = new Map<string, RProps>();
  /** What a character style gives; a formula style marks chemical formulas. */
  private charStyle(id: string): RProps {
    let r = this.charCache.get(id);
    if (r) return r;
    this.charCache.set(id, {});
    const ws = this.wstyles.get(`character:${id}`);
    r = { ...this.chain('character', id).r };
    if (id === FORMULA_STYLE || ws?.name === 'Chemical Formula') r.formula = true;
    this.charCache.set(id, r);
    return r;
  }

  private readNumbering(): void {
    const nb = this.optionalXml(this.pkg.relOfType(this.main, DOCX_REL.numbering), 'damagedNumbering');
    const root = nb?.documentElement;
    if (!root) return;
    const links = new Map<string, string>();
    for (const an of kids(root, 'abstractNum')) {
      const id = this.a(an, 'abstractNumId') ?? '';
      const levels: Level[] = [];
      for (const l of kids(an, 'lvl')) {
        const i = Number(this.a(l, 'ilvl') ?? levels.length);
        if (!Number.isInteger(i) || i < 0 || i > 8) continue;
        levels[i] = this.readLevel(l);
      }
      this.abstracts.set(id, levels);
      const link = this.a(kid(an, 'numStyleLink'));
      if (link) links.set(id, link);
      // kept as the file has it (17.9.1 abstractNum), unless it names a numbering style or a picture bullet, which aren't kept with it;
      // only one a word processor gave its id (w:nsid, 17.9.13): those written here have none, and are made again on saving
      if (kid(an, 'nsid') && !kid(an, 'numStyleLink') && !kid(an, 'styleLink') && !an.getElementsByTagNameNS(W_NS, 'lvlPicBulletId').length) this.keptNumbering.abs.push({ id, xml: elementXml(an).replaceAll(` xmlns:w="${W_NS}"`, '') });
    }
    for (const n of kids(root, 'num')) {
      const numId = this.a(n, 'numId') ?? '';
      this.nums.set(numId, this.a(kid(n, 'abstractNumId')) ?? '');
      const abs = this.a(kid(n, 'abstractNumId')) ?? '';
      if (this.keptNumbering.abs.some((a) => a.id === abs)) this.keptNumbering.nums.push({ id: numId, abs, xml: elementXml(n).replaceAll(` xmlns:w="${W_NS}"`, '') });
      // a list's own start values (Restart Numbering, Set Numbering Value) and levels
      const starts = new Map<number, number>(), own = new Map<number, Level>();
      for (const o of kids(n, 'lvlOverride')) {
        const i = Number(this.a(o, 'ilvl'));
        if (!Number.isInteger(i) || i < 0 || i > 8) continue;
        const so = Number(this.a(kid(o, 'startOverride')));
        if (kid(o, 'startOverride') && Number.isFinite(so)) starts.set(i, Math.round(so));
        const l = kid(o, 'lvl');
        if (l) own.set(i, this.readLevel(l));
      }
      if (starts.size || own.size) this.numOverrides.set(numId, { starts, levels: own });
    }
    // a list that takes its levels from a numbering style
    for (const [id, link] of links) {
      const numId = this.chain('numbering', link).p.numId;
      const target = numId ? this.abstracts.get(this.nums.get(numId) ?? '') : undefined;
      if (target?.length) this.abstracts.set(id, target);
    }
  }

  /** A list level (w:lvl). Its start value is 0 when the file gives none, as the standard says. */
  private readLevel(l: Element): Level {
    const start = Number(this.a(kid(l, 'start')) ?? 0);
    const restart = kid(l, 'lvlRestart') ? Number(this.a(kid(l, 'lvlRestart'))) : NaN;
    const rp = this.readRPr(kid(l, 'rPr'));
    const r = { ...(rp.bold !== undefined ? { bold: rp.bold } : {}), ...(rp.italic !== undefined ? { italic: rp.italic } : {}) };
    const fmt = this.a(kid(l, 'numFmt')) ?? 'decimal', text = this.a(kid(l, 'lvlText')) ?? '';
    // (one with no number but words, "Part": a numbered level that shows them)
    const words = fmt === 'none' ? wordsLevel(255, text, Number(this.a(l, 'ilvl')) || 0) : null;
    return {
      ...(Object.keys(r).length ? { r } : {}), ...(rp.font ? { font: rp.font } : {}),
      ...(words?.nfc === 0 ? { fmt: 'decimal', text: words.text } : { fmt, text }), p: this.readPPr(kid(l, 'pPr')),
      start: Number.isFinite(start) ? Math.round(start) : 0, ...(Number.isFinite(restart) ? { restart: Math.round(restart) } : {}),
    };
  }

  /** The levels a list (numId) uses: those of its abstractNum, with any it defines afresh. */
  private levelsOf(numId: string): Level[] | undefined {
    const levels = this.abstracts.get(this.nums.get(numId) ?? '');
    const own = this.numOverrides.get(numId)?.levels;
    if (!levels || !own?.size) return levels;
    const out = [...levels];
    for (const [i, l] of own) out[i] = l;
    return out;
  }

  /** The lists counted so far in the footnotes and in the endnotes, each one text to Word, whose lists go on from note to note. */
  private noteCounts = { foot: wordCount(), end: wordCount() };

  /**
   * Each numbered item's number as Word counts it (ECMA-376 §17.9): lists that share their levels
   * (an abstractNum) count on together, a list's start override applies where it is first used,
   * a level begins at its start value and starts again after a level above it is used (unless
   * its lvlRestart says otherwise). An item whose number here would differ keeps Word's as its own.
   */
  /**
   * A list item's paragraph, marked when it uses a list kept from the file: which list, its kind and
   * number's look as read, and its indents as read with the paragraph's own w:ind, to tell on saving
   * what was changed (G2-13). Others as they are.
   */
  private keptListMark(p: OutPara): ParaStyle {
    if (!p.num || !p.ps.list || p.ps.cont || !this.keptNumbering.nums.some((n) => n.id === p.num!.id)) return p.ps;
    const key = p.ps.list === 'bullet' ? `b${p.ps.bullet ?? ''}` : `n${p.ps.scheme ?? ''}`;
    return { ...p.ps, wpx: withKept(p.ps.wpx, { num: p.num.id, nk: key, nl: JSON.stringify(p.ps.numLook ?? null), ni: String(p.ps.indent ?? 0), nv: String(p.ps.level ?? 0), nr: String(p.ps.indentRight ?? 0), nd: p.ind ?? '' }) };
  }

  private listNumbers(out: OutPara[], { counters, pending, used }: WordCount = wordCount()): void {
    if (!out.some((p) => p.num || p.cellNums?.length)) return;
    // (the last item counted began a count: at a start override, Word's Restart Numbering, or at its
    // level's start, a list of other levels or a level begun again; kept as restart beside its start number)
    let began = false;
    const count = (nm: { id: string; abs: string; ilvl: number }) => {
      began = false;
      const levels = this.levelsOf(nm.id) ?? [];
      const c = counters.get(nm.abs) ?? [], pend = pending.get(nm.abs) ?? [];
      counters.set(nm.abs, c);
      pending.set(nm.abs, pend);
      if (!used.has(nm.id)) { used.add(nm.id); for (const [l, v] of this.numOverrides.get(nm.id)?.starts ?? []) pend[l] = v; }
      const L = nm.ilvl;
      // (a level whose count begins here, at a start override or at its own start, begins afresh in
      // Word even where the item before it here shows the same number: kept as restart too)
      if (pend[L] !== undefined) { c[L] = pend[L]; pend[L] = undefined; began = true; } else if (c[L] === undefined) { c[L] = levels[L]?.start ?? 0; began = true; } else c[L] = c[L]! + 1;
      for (let m = L + 1; m < 9; m++) {
        const r = levels[m]?.restart;
        const after = r === undefined || r > m ? m : r;
        if (after > 0 && L < after) c[m] = undefined;
      }
      return c[L];
    };
    // (in document order: a table's cells' items before what comes after the table)
    const inCells = new Map<TableCell, (number | undefined)[]>();
    const cellBegan = new Map<TableCell, Set<number>>(), bodyBegan = new Set<number>();
    const word = out.map((p, at) => {
      for (const e of p.cellNums ?? []) {
        const n = count(e.num);
        if (!e.at.cell) continue;
        const w = inCells.get(e.at.cell) ?? [];
        w[e.idx] = n;
        inCells.set(e.at.cell, w);
        if (began) cellBegan.set(e.at.cell, (cellBegan.get(e.at.cell) ?? new Set()).add(e.idx));
      }
      if (!p.num) return undefined;
      const n = count(p.num);
      if (began) bodyBegan.add(at);
      return n;
    });
    // each cell's items numbered as Word numbers them (a list carries on from cell to cell)
    for (const [cell, w] of inCells) {
      const ps = cell.paras;
      if (!ps) continue;
      // (counted once through: each item is tried on a copy of the count before it, and a change carries on to the items after it)
      const counter = new ListCounter();
      ps.forEach((q, i) => {
        const now = counter.clone().step(q).n;
        if (q.list === 'number' && !q.cont && w[i] !== undefined && w[i]! >= 0 && now !== w[i]) ps[i] = cleanPara({ ...q, startAt: w[i], restart: cellBegan.get(cell)?.has(i) });
        counter.step(ps[i]);
      });
    }
    // (each change carries on to the items after it, which the one count through them does; the count
    // starts again after a paragraph not in a list)
    const counter = new ListCounter();
    out.forEach((p, i) => {
      const now = counter.clone().step(p.ps).n;
      if (p.ps.list === 'number' && !p.ps.cont && word[i] !== undefined && word[i]! >= 0 && now !== word[i]) p.ps = cleanPara({ ...p.ps, startAt: word[i], restart: bodyBegan.has(i) });
      counter.step(p.ps);
    });
  }

  /**
   * Word's font table: what kind each font is (roman, swiss, modern), so a font this computer
   * doesn't have is drawn with a stand-in of the same kind, serif for serif, as Word does. The
   * table itself (with any fonts embedded in the file) is kept and saved back.
   */
  /** The fonts that are no symbol fonts, in lower case: Office's own text fonts, and those the file's font table says so of. */
  private plainFonts = new Map(['arial', 'aptos', 'calibri', 'cambria', 'cambria math', 'consolas', 'courier new', 'georgia', 'helvetica', 'segoe ui', 'tahoma', 'times', 'times new roman', 'verdana'].map((f) => [f, 0]));

  private readFontTable(): void {
    const path = this.pkg.relOfType(this.main, DOCX_REL.fontTable);
    const root = this.optionalXml(path, 'damagedFonts')?.documentElement;
    if (!root) return;
    // (its own list of parts damaged: the fonts embedded in the file are left out, and the table with them, as it names them)
    let parts: ReturnType<typeof this.pkg.rels> | null = null;
    try { if (path) parts = this.pkg.rels(path); } catch { this.pkg.drop(path!); this.warn('damagedFonts'); }
    for (const f of Array.from(root.getElementsByTagNameNS(W_NS, 'font'))) {
      const name = f.getAttributeNS(W_NS, 'name');
      if (!name) continue;
      const val = (tag: string) => f.getElementsByTagNameNS(W_NS, tag)[0]?.getAttributeNS(W_NS, 'val');
      // (its character set, 17.8.3.2: 02 is a symbol font's)
      const set = parseInt(val('charset') ?? '', 16);
      // (a font of signs is one whatever the file says: other programs write 00 for Wingdings)
      if (set === 2 || SIGN_FONT.test(name)) this.plainFonts.delete(name.toLowerCase()); else if (set >= 0) this.plainFonts.set(name.toLowerCase(), set);
      const alt = val('altName');
      const cls = wordFontClass(val('family')) ?? (alt ? fontClass(alt) : null);
      if (cls) hintFontClass(name, cls);
      // fonts embedded in the file (obfuscated with their key, ECMA-376 part 1, 17.8.1)
      if (!this.deps.embeddedFont || !parts) continue;
      const faces: { bold: boolean; italic: boolean; data: Uint8Array }[] = [];
      for (const [tag, bold, italic] of [['embedRegular', false, false], ['embedBold', true, false], ['embedItalic', false, true], ['embedBoldItalic', true, true]] as const) {
        const el = f.getElementsByTagNameNS(W_NS, tag)[0];
        const id = el ? rAttr(el, 'id') : null;
        const key = el?.getAttributeNS(W_NS, 'fontKey');
        const part = id ? parts.get(id) : undefined;
        const file = part && !part.external ? this.pkg.bytes(part.target) : undefined, size = file?.length ?? 0;
        // (one whose key is damaged, or another font's, takes no room from the others)
        if (!part || !key || !FONT_KEY.test(key) || !file || !size || !isObfuscatedWith(file, key) || this.fontsIn.get(`${part.target} ${key}`) === null) continue;
        // (any number of names may use one font file, each with a key of its own, and each is unpacked and loaded for itself: counted before it is)
        if (size > this.fontRoom.left || !this.fontsAgain.may(part.target, () => size)) { this.warn('fontsMany'); continue; }
        this.fontRoom.left -= size;
        const ttf = this.fontIn(part.target, key);
        if (!ttf) continue;
        faces.push({ bold, italic, data: ttf });
      }
      if (faces.length) this.deps.embeddedFont(name, faces);
    }
  }

  /** The fonts of the file, by part and key: null for one that is damaged, or whose maker restricts embedding (left to the computer's own). */
  private fontsIn = new Map<string, Uint8Array | null>();
  private fontIn(part: string, key: string): Uint8Array | null {
    const at = `${part} ${key}`;
    let ttf = this.fontsIn.get(at);
    if (ttf === undefined) {
      ttf = null;
      const bytes = this.pkg.bytes(part);
      try { if (bytes) { const got = obfuscate(bytes, key); if (embeddable(got)) ttf = got; } } catch { /* a damaged font is skipped */ }
      this.fontsIn.set(at, ttf);
    }
    return ttf;
  }

  /** Other programs' data, kept as it is; Chem4Word's structures by their id. */
  private readKept(): void {
    // (first, so a damaged font table, dropped as it is read, is not kept and written back)
    this.readFontTable();
    // (with Word's building blocks stored in the file, and its list of the people who commented)
    this.kept = readKeptParts(this.pkg, { main: this.main, ours: (root) => root.namespaceURI === MODEL_NS, ownProp: (name) => /^ZOTERO_PREF_\d+$/.test(name), theme: true, trees: [GLOSSARY_REL, PEOPLE_REL, DOCX_REL.fontTable], damaged: (note) => this.warn(note === DEEP_KEPT ? 'deepKept' : 'damagedKept') });
    for (const x of this.kept?.xml ?? []) {
      const guid = cmlGuid(x.xml);
      if (guid) this.cml.set(guid, x.xml);
    }
    // Word's document variables (settings.xml), which templates and add-ins keep values in
    const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
    const vars = path ? this.pkg.xml(path)?.getElementsByTagNameNS('*', 'docVars')[0] : undefined;
    if (vars && vars.children.length) this.kept = { ...this.kept, vars: elementXml(vars).replaceAll(` xmlns:w="${W_NS}"`, '') };
    // and its ids for the document (Word 2010's and 2013's), which it keeps from save to save
    const settings = path ? this.pkg.xml(path)?.documentElement : undefined;
    const idOf = (ns: string, re: RegExp) => { const v = settings?.getElementsByTagNameNS(ns, 'docId')[0]?.getAttributeNS(ns, 'val') ?? ''; return re.test(v) ? v.toUpperCase() : undefined; };
    const w14 = idOf(W14_NS, /^[0-9A-F]{8}$/i), w15 = idOf(W15_NS, /^\{[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}\}$/i);
    if (w14 || w15) this.kept = { ...this.kept, docIds: { ...(w14 ? { w14 } : {}), ...(w15 ? { w15 } : {}) } };
    // and the settings this program doesn't set, to write back
    const keptSettings = readKeptSettings(settings);
    if (keptSettings) this.kept = { ...this.kept, settings: keptSettings };
    this.defaultTab = readDefaultTab(settings);
  }

  /** The file's default tab stops apart (points), when not Word's 0.5 in. */
  private defaultTab: number | null = null;

  /**
   * Another program's content control (not a citation manager's): kept with its properties, and
   * given an id here that the runs or paragraphs inside carry. Its id (w:id) is left to be given
   * afresh on saving.
   */
  private control(el: Element): string {
    const pr = kid(el, 'sdtPr'), end = kid(el, 'sdtEndPr');
    const id = String(Object.keys(this.controls).length + 1);
    // (each element as text declares Word's namespace again: left off, the document declares it)
    const text = (c: Element) => elementXml(c).replaceAll(` xmlns:w="${W_NS}"`, '');
    const all = kids(pr).filter((c) => c.localName !== 'id');
    const isHead = (c: Element) => ['rPr', 'alias', 'tag'].includes(c.localName);
    this.controls[id] = {
      head: all.filter(isHead).map(text).join(''), rest: all.filter((c) => !isHead(c)).map(text).join(''),
      ...(end && end.children.length ? { end: kids(end).map(text).join('') } : {}),
    };
    return id;
  }

  /** The Chem4Word structure a content control shows (its tag is the structure's id, with no prefix), or ''. */
  private c4wGuid(el: Element): string {
    const tag = this.sdtTag(el);
    return tag && !tag.includes(':') && this.cml.has(tag) ? tag : '';
  }

  /**
   * In a Chem4Word content control, its structure in place of the picture Chem4Word drew for it
   * (Word's shapes, which aren't read here), at that picture's size. False when there is no
   * structure to put there, or the picture is one of our own drawings (saved here before: read
   * from our part, and linked to the structure as it is emitted), or the CML can't be read.
   */
  private c4wInstead(el: Element, r: RProps, ctx: Ctx): boolean {
    const c4w = this.c4w;
    if (!c4w || c4w.done || ctx.cell) return false;
    const ours = Array.from(el.getElementsByTagNameNS('*', 'docPr')).some((d) => {
      const m = new RegExp(`^${DRAWING_NAME} (\\d+)$`).exec(this.model?.floats?.[Number(d.getAttribute('id'))]?.was ?? d.getAttribute('name') ?? '');
      return !!m && !!this.model?.drawings?.[Number(m[1])]?.contents;
    });
    if (ours) return false;
    const text = this.cml.get(c4w.guid);
    // (any number of controls may name one structure, each making it again)
    const contents = text ? this.madeAgain(`cml ${c4w.guid}`, text.length / 64, () => this.deps.cml?.(text, this.drawingStyle) ?? null) : null;
    if (!contents) return false;
    const ext = Array.from(el.getElementsByTagNameNS('*', 'extent'))[0];
    const vml = Array.from(el.getElementsByTagNameNS('*', 'group')).concat(Array.from(el.getElementsByTagNameNS('*', 'shape')))[0];
    const shown = ext ? { w: fromEmuOr(ext.getAttribute('cx')), h: fromEmuOr(ext.getAttribute('cy')) } : vml ? vmlSize(vml.getAttribute('style') ?? '') : { w: 0, h: 0 };
    const own = this.deps.drawingSize?.(contents, this.drawingStyle);
    const scale = own && own.w > 0 && shown.w > 0 && Math.abs(shownSize(own, 1, this.textW).w - shown.w) > 0.01 * shown.w ? round(shown.w / own.w, 1e4) : undefined;
    this.emitObject(ctx, { kind: 'drawing', contents, scale }, r);
    return true;
  }

  private readModel(): void {
    for (const name of this.pkg.names()) {
      if (!/^customXml\/item\d+\.xml$/i.test(name)) continue;
      try {
        const d = this.pkg.xml(name)?.documentElement;
        if (!d || d.namespaceURI !== MODEL_NS) continue;
        const m = JSON.parse(d.textContent ?? '') as DocxModel;
        if (m?.app !== 'Chem Illustrator') continue;
        this.model = m;
        m.floats = soundFloats(m.floats);
        if (Array.isArray(m.references)) this.liveRefs = m.references.map((r) => cleanRef(r));
        if (m.drawingStyle && typeof m.drawingStyle === 'object') this.drawingStyle = { ...ACS_1996, ...soundStyle({ ...m.drawingStyle }, { ...ACS_1996 }) };
        return;
      } catch {
        // someone else's part, or ours damaged: the file is read as Word shows it
      }
    }
  }

  // ---------------------------------------------------------------- page

  /** A section's paper, margins and columns. */
  private pageOf(sect: Element | null): PageSetup {
    const sz = kid(sect, 'pgSz'), mar = kid(sect, 'pgMar');
    const d = defaultPage();
    const get = (el: Element | null, n: string, dflt: number) => Math.abs(this.tw(el, n) ?? dflt);
    let page: PageSetup = {
      w: Math.min(MOST_PAPER, get(sz, 'w', d.w)), h: Math.min(MOST_PAPER, get(sz, 'h', d.h)),
      top: get(mar, 'top', d.top), bottom: get(mar, 'bottom', d.bottom), left: get(mar, 'left', d.left), right: get(mar, 'right', d.right),
      header: get(mar, 'header', d.header), footer: get(mar, 'footer', d.footer),
    };
    // (a page smaller than Word's least paper can't be laid out)
    if (page.w < MIN_PAPER || page.h < MIN_PAPER) page = d;
    page = roomyPage(page);
    // columns (Word's equal columns; columns of their own widths are read as equal ones)
    const cols = kid(sect, 'cols');
    const n = Number(this.a(cols, 'num') ?? 1);
    if (n > 1 && n <= 4) {
      page.cols = Math.round(n);
      const gap = this.space(cols, 'space');
      if (gap !== undefined && Math.abs(gap - COL_GAP) > 0.5) page.colGap = gap;
    } else if (n > 4) this.warn('manyColumns');
    return page;
  }

  /** How a section starts: Word's section type (Next Page when not said). */
  private kindOf(sect: Element | null): BreakKind {
    const v = this.a(kid(sect, 'type')) ?? 'nextPage';
    return v === 'continuous' ? 'continuous' : v === 'evenPage' ? 'evenPage' : v === 'oddPage' ? 'oddPage' : 'nextPage';
  }

  /** A section's page number format (1, 2, 3 for those not kept here, such as 1-1 or Chinese numbers). */
  private numFormatOf(sect: Element | null): PageNumFormat {
    const v = this.a(kid(sect, 'pgNumType'), 'fmt');
    return v === 'lowerRoman' || v === 'upperRoman' || v === 'lowerLetter' || v === 'upperLetter' ? v : 'decimal';
  }

  /** A section's line numbers (at most Word's own largest start, 32,767, in a damaged file): Word counts its start from 0 (start="4" is numbered from 5). */
  private lineNumbersOf(sect: Element | null): LineNumbers | undefined {
    const el = kid(sect, 'lnNumType');
    const by = Number(this.a(el, 'countBy') ?? 0);
    if (!el || !(by >= 1)) return undefined;
    const start = Number(this.a(el, 'start') ?? 0);
    const r = this.a(el, 'restart');
    const out: LineNumbers = { start: Number.isFinite(start) ? Math.min(MOST_NUMBER, Math.max(0, Math.round(start)) + 1) : 1, countBy: Math.min(MOST_NUMBER, Math.round(by)), restart: r === 'continuous' ? 'continuous' : r === 'newSection' ? 'section' : 'page' };
    const d = this.tw(el, 'distance');
    if (d !== undefined && d > 0) out.distance = round(atMost(d));
    return out;
  }

  /** The section after a paragraph's section properties: how it starts and its own settings. */
  private sectionAfter(sect: Element): SectionBreak | null {
    const at = this.sects.indexOf(sect);
    const next = at >= 0 ? this.sects[at + 1] : undefined;
    if (!next) return null;
    const page = this.pageOf(next);
    const out: SectionBreak = { kind: this.kindOf(next), page };
    // the page the text after it is on: tables' widths in percent and pictures fitted to the text
    // are measured against this section's text width, not the first section's (coordinators #224)
    this.newPaper = !samePaper(this.page, page);
    this.page = page;
    this.textW = columnsOf(page, Math.max(36, page.w - page.left - page.right)).w;
    const prevHf = this.lastHf;
    const { hf, linked: none, titlePg } = this.readHeaderFooter(next, prevHf);
    // (one with only a first page header and footer of its own, which a linked section's own Different First
    // Page or Number the First Page can say, is linked, so later changes to the section before still show in it)
    const firstOnly = !none && !['header', 'footer'].some((k) => kids(next, `${k}Reference`).some((e) => this.a(e, 'type') !== 'first'));
    let as = firstOnly ? asLinked(prevHf, hf, titlePg, undefined, this.objects) : none ? linkedInFile(prevHf, this.lastFirst ?? prevHf, !!titlePg, this.objects) : null;
    // (or the first page header and footer the section it is linked to kept, where none between has shown another)
    const kept = !as && firstOnly && !this.shownFirst ? withKeptFirst(prevHf, hf) : null;
    if (kept && (as = asLinked(kept, hf, titlePg, undefined, this.objects))) Object.assign(prevHf, kept);
    this.shownFirst = !!as && (this.shownFirst || !!linkedHf(prevHf, as.titlePg, as.firstNumber).firstPage);
    const linked = none || !!as;
    if (!linked) out.hf = hf;
    else Object.assign(out, as);
    // each section has its own page border: kept where it isn't the document's (the first section's)
    const border = this.pageBorderOf(next);
    if (!samePageBorder(border, this.docBorder)) out.pageBorder = border;
    // (a linked section's header and footer are those of the last section with its own)
    if (!linked) { this.lastHf = hf; this.lastFirst = undefined; }
    else if (!none) this.lastFirst = hf;
    const start = Number(this.a(kid(next, 'pgNumType'), 'start'));
    if (this.a(kid(next, 'pgNumType'), 'start') !== null && Number.isFinite(start)) out.restart = Math.round(start);
    const fmt = this.numFormatOf(next);
    if (fmt !== 'decimal') out.format = fmt;
    const lines = this.lineNumbersOf(next);
    if (lines) out.lines = lines;
    return out;
  }

  private readPage(sect: Element | null): void {
    this.page = this.pageOf(sect);
    this.textW = columnsOf(this.page, Math.max(36, this.page.w - this.page.left - this.page.right)).w;
    // the notes' numbering: the section's, else the document's (settings.xml)
    const sp = this.pkg.relOfType(this.main, DOCX_REL.settings);
    const settings = sp ? this.pkg.xml(sp)?.documentElement ?? null : null;
    const FORMATS = ['decimal', 'lowerRoman', 'upperRoman', 'lowerLetter', 'upperLetter', 'chicago'];
    for (const [tag, key, def] of [['footnotePr', 'foot', 'decimal'], ['endnotePr', 'end', 'lowerRoman']] as const) {
      const v = this.a(kid(kid(sect, tag), 'numFmt')) ?? this.a(kid(kid(settings, tag), 'numFmt'));
      if (v && v !== def && FORMATS.includes(v)) this.noteFormats[key] = v as NoteFormat;
    }
  }

  /** A footnote (or endnote) of the file by Word's id. */
  private noteEl(end: boolean, id: string | null): Element | null {
    const k = end ? 'end' : 'foot';
    let m = this.noteEls[k];
    if (!m) {
      m = new Map();
      const path = this.pkg.relOfType(this.main, end ? DOCX_REL.endnotes : DOCX_REL.footnotes);
      const root = this.optionalXml(path, 'damagedNotes')?.documentElement ?? null;
      for (const n of root ? kids(root, end ? 'endnote' : 'footnote') : []) {
        const t = this.a(n, 'type');
        if (!t || t === 'normal') m.set(this.a(n, 'id') ?? '', n);
      }
      this.noteEls[k] = m;
    }
    return id === null ? null : m.get(id) ?? null;
  }

  /**
   * A footnote's or endnote's number in the text: a note here, with the note's text (read as a
   * text box's is, its paragraphs in their own look), less Word's number mark and the space after it.
   */
  private noteRef(el: Element, r: RProps, ctx: Ctx, end: boolean, own?: { text: string; whole: string } | null): boolean {
    if (this.swallowing()) return false;
    if (ctx.cell) { this.warn('notes'); return false; }
    // (a note's number inside a note, which Word does not make: left out, as a note inside a note's
    // text is; read, a note referring to itself twice, or each to the next twice, took time doubling
    // with each level a hostile file nested)
    if (this.inNote) { this.warn('noteObjects'); return false; }
    const id = this.a(el, 'id'), note = this.noteEl(end, id);
    if (!note) return false;
    if (!this.again.may(`${end ? 'end' : 'foot'}note ${id}`, () => note.getElementsByTagName('*').length + (note.textContent?.length ?? 0) / 64)) { this.warn('notesAgain'); return false; }
    // the note is read apart from the paragraph it is in (its own fields and comments)
    // (bookmarks round the note's number stay with the paragraph it is in: a NOTEREF field points at them)
    const fields = this.fields, cmt = this.cmtOpen, math = this.displayMath, part = this.part, link = this.link, marks = this.pendingMarks;
    this.fields = [];
    this.cmtOpen = new Set();
    this.part = this.pkg.relOfType(this.main, end ? DOCX_REL.endnotes : DOCX_REL.footnotes) ?? part;
    this.link = undefined;
    this.pendingMarks = new Set();
    const met = this.cmtMetList.length;
    this.inNote = true;
    let got: ReturnType<DocxReader['boxText']>;
    try { got = this.boxText(note, false, null, false, end ? this.noteCounts.end : this.noteCounts.foot); } finally { this.inNote = false; }
    this.fields = fields;
    this.cmtOpen = cmt;
    this.displayMath = math;
    this.part = part;
    this.link = link;
    this.pendingMarks = marks;
    // text and citations (note styles put them in footnotes); captions and pictures in notes keep no
    // place here, fields kept from Word keep the text they showed, and hidden text is left out
    let runs = got.runs.map((x) => {
      const o = x.obj !== undefined ? this.objects[x.obj] : undefined;
      // a cross-reference: the text Word showed (a note holds no reference of its own here)
      const ref = o?.kind === 'ref' ? this.refs.findIndex((f) => f.id === x.obj) : -1;
      if (ref >= 0) {
        const { obj: _o, ...style } = x;
        const text = this.refs[ref].text;
        if (this.refs[ref].number) this.warn('fields');
        this.refs.splice(ref, 1);
        delete this.objects[x.obj!];
        return { ...style, text };
      }
      if (o?.kind !== 'field' || (o.code !== 'word' && o.code !== 'hidden')) return x;
      const { obj: _o, ...style } = x;
      if (o.code === 'word') this.warn('fields');
      else this.warn('hiddenCells');
      return { ...style, text: o.code === 'word' ? o.text ?? '' : '' };
    }).filter((x) => {
      if (x.obj === undefined || this.objects[x.obj]?.kind === 'cite') return true;
      this.warn('noteObjects');
      return false;
    }).map(({ cmt: _c, ...x }) => x);
    // (a mark of its own is typed at the start of the note too, where the number would be)
    // (all of a long one, though only its first characters are kept as the mark)
    const mark = own?.text, said = rt.plainText(runs), first = said.length - said.trimStart().length, whole = own?.whole.trim() ?? '';
    const meant = own && said.startsWith(own.whole) ? own.whole.length : whole && said.startsWith(whole, first) ? first + whole.length : 0;
    // (not the start of a longer word of the note's own, in one run and look: "correspondingly" where the mark is "corresponding"; in writing
    // that puts no spaces between words nothing tells the two apart, and it is the mark)
    // (the text of the first run that shows some, all its pieces: "corresponding" and "ly" in one are one word)
    const words = (r: Element) => kids(r, 't').map((t) => t.textContent ?? '').join('').trim();
    const alone = words(Array.from(note.getElementsByTagNameNS(this.W, 'r')).find((x) => words(x) && !this.vanished(x)) ?? note) === whole;
    const inWord = meant > 0 && !alone && WORD_END.test(said[meant - 1]) && WORD_END.test(said[meant] ?? '') && rt.normalizeRuns(rt.sliceRuns(runs, meant - 1, meant + 1)).length === 1;
    const typed = inWord ? 0 : meant;
    if (typed) runs = rt.sliceRuns(runs, typed, rt.plainText(runs).length);
    // (empty paragraphs before the mark go with it, their own settings too)
    const paras = typed ? got.paras.slice(said.slice(0, typed).split('\n').length - 1) : got.paras;
    // (what comes between the number and the text: kept when it isn't Word's one space)
    const lead = /^[ \t]*/.exec(runs.map((x) => x.text).join(''))![0];
    while (runs.length && /^[ \t]/.test(runs[0].text)) {
      const text = runs[0].text.replace(/^[ \t]+/, '');
      if (text) { runs[0] = { ...runs[0], text }; break; }
      if (runs.length === 1) { runs[0] = { ...runs[0], text: '' }; break; }
      runs.shift();
    }
    this.emitObject(ctx, { kind: 'note', ...(end ? { end: true } : {}), runs: rt.normalizeRuns(ownFormulaPos(runs)), paras, ...(lead !== ' ' ? { lead } : {}), ...(mark ? { mark } : {}) }, { ...r, pos: 'sup' }, true);
    // comments on the note's text go on its number
    this.cmtOnObject(met, this.piece(ctx).runs);
    return true;
  }

  /** A note's own mark (Custom mark: 17.11.14 customMarkFollows), the text after its reference in the run: the elements it is in, the mark kept, and all of it as the file has it. */
  private customMark(ref: Element): { els: Set<Element>; text: string; whole: string } | null {
    if (!yes(this.a(ref, 'customMarkFollows'))) return null;
    const els = new Set<Element>();
    let text = '';
    for (let c = ref.nextElementSibling; c; c = c.nextElementSibling) {
      const s = c.localName === 'sym' ? this.symbol(c) : null;
      // (a mark in a font of pictures, such as Wingdings, has no character to number the note by: left as it was)
      // (w:delText: the mark of a note deleted with Track Changes on)
      if (c.localName !== 't' && c.localName !== 'delText' && (!s || s.font)) break;
      text += s ? s.text : c.textContent ?? '';
      els.add(c);
    }
    if (text.trim().length > MAX_NOTE_MARK) this.warnings.add(LONG_MARK_NOTE);
    return text.trim() ? { els, ...(text.length <= MAX_NOTE_MARK ? { text, whole: text } : { text: shortMark(text.trim()), whole: text.trim() }) } : null;
  }

  /** Whether a footnote's or endnote's text is being read (noteRef). */
  private inNote = false;

  // ---------------------------------------------------------------- the text

  /** How many levels of blocks and text are being read inside one another (MAX_READ_NESTING). */
  private readDepth = 0;

  /**
   * The paragraphs inside `els` (a table nested too deep, or blocks), in document order, those of
   * their tables and controls among them; found without calling itself. Of a choice of contents
   * (mc:AlternateContent) only the branch read anyway (alternate) is gone into, and a table row
   * deleted with tracked changes on is left out, as when the change is accepted.
   */
  private flatParas(els: Element[]): Element[] {
    const out: Element[] = [];
    const stack: Element[] = [];
    pushReversed(stack, els);
    while (stack.length) {
      const e = stack.pop()!;
      if (e.localName === 'p') { out.push(e); continue; }
      if (e.localName === 'AlternateContent') { pushReversed(stack, kids(this.alternate(e))); continue; }
      if (e.localName === 'tr' && kid(kid(e, 'trPr'), 'del')) continue;
      // (text deleted or moved away while Word tracked changes: left out, as blocksAt leaves it)
      if (e.localName === 'del' || e.localName === 'moveFrom') continue;
      for (let c = e.lastElementChild; c; c = c.previousElementSibling) stack.push(c);
    }
    return out;
  }

  /** Block content: paragraphs, tables and the containers round them. */
  private blocks(els: Element[]): void {
    // (nested too deep: the paragraphs, one after another, their text plain: inline)
    if (this.readDepth >= MAX_READ_NESTING) { this.warn('deepText'); for (const p of this.flatParas(els)) this.paragraph(p); return; }
    this.readDepth++;
    try { this.blocksAt(els); } finally { this.readDepth--; }
  }

  private blocksAt(els: Element[]): void {
    for (const el of els) {
      switch (el.localName) {
        // (a bookmark ending between paragraphs does not end the caption number of the one before)
        case 'p': this.paragraph(el); this.endSeq = null; break;
        case 'tbl': {
          // comments on text in its cells (which keep no comment marks here) go on the whole table
          const met = this.cmtMetList.length, n = this.out.length;
          // (points from an empty paragraph before it, waiting for text: the table is that text)
          const waiting = this.inCell ? [] : this.cmtNext;
          if (!this.inCell) this.cmtNext = [];
          this.table(el);
          if (!this.inCell) this.tableRanges(el);
          if (!this.inCell && this.out.length > n) this.cmtOnObject(met, this.out[this.out.length - 1].runs, waiting);
          else if (!this.inCell) this.cmtNext = pushAll(waiting, this.cmtNext);
          break;
        }
        case 'sdt': {
          if (!this.isChunk && this.sdtTag(el) === 'MENDELEY_BIBLIOGRAPHY') {
            const id = this.managedBibliography();
            // kept as Word had it: its paragraphs become the bibliography's entries
            // (and read for its tracked change, which its text and the ends of its paragraphs are in)
            if (!this.capture) {
              this.capture = { id, paras: [], revs: new Set() };
              this.blocks(kids(kid(el, 'sdtContent')));
              this.emptyBibRev(el, id);
              if (this.keepBib) this.keepEntries(); else this.capture = null;
            }
            break;
          }
          // another program's content control round paragraphs (Chem4Word's structure, a template's field): kept round them
          const before = this.ccBlock, c4w = this.c4w;
          this.ccBlock = this.control(el);
          const guid = this.c4wGuid(el);
          if (guid) this.c4w = { guid, done: false };
          this.blocks(kids(kid(el, 'sdtContent')));
          this.ccBlock = before;
          this.c4w = c4w;
          break;
        }
        case 'customXml': case 'ins': case 'moveTo': case 'smartTag': this.blocks(kids(el)); break;
        case 'moveFromRangeStart': case 'moveToRangeStart': case 'moveFromRangeEnd': case 'moveToRangeEnd': this.moveRange(el); break;
        case 'AlternateContent': this.blocks(kids(this.alternate(el))); break;
        case 'bookmarkStart': this.markStart(el); break;
        case 'bookmarkEnd': this.markEnd(el); break;
        case 'commentRangeStart': case 'commentRangeEnd': this.cmtRange(el); break;
        case 'altChunk': this.altChunk(el); break;
      }
    }
  }

  /**
   * After a table: the comment ranges that start or end between its rows or cells, which the
   * reading of its cells doesn't meet. An end anywhere in it is an end (ids are used once).
   */
  private tableRanges(tbl: Element): void {
    const ends = Array.from(tbl.getElementsByTagNameNS(this.W, 'commentRangeEnd'));
    const ended = new Set(ends.map((e) => this.a(e, 'id')));
    for (const e of Array.from(tbl.getElementsByTagNameNS(this.W, 'commentRangeStart'))) {
      let up = e.parentElement;
      while (up && (up.localName === 'sdtContent' || up.localName === 'sdt' || up.localName === 'customXml')) up = up.parentElement;
      if (up !== tbl && up?.localName !== 'tr') continue;
      this.cmtRange(e);
      if (ended.has(this.a(e, 'id'))) this.cmtOpen.delete(Number(this.a(e, 'id')));
    }
    for (const e of ends) this.cmtRange(e);
  }

  /** Reading a part embedded in another Word file: what is embedded in it in turn is left out. */
  private isChunk = false;
  /** The embedded parts not shown, kept for the save, by the key their stand-ins have; and each part's key. A part embedded in an embedded one is kept with the outer file's. */
  private chunksKept: NonNullable<KeptParts['chunks']> = {};
  private chunkKeys = new Map<string, string | null>();
  /** The embedded parts read, by path, and how much more of them is put in (a part can be embedded any number of times). */
  private chunks = new Map<string, ChunkText | null>();
  private chunkCost = new Map<ChunkText, number>();
  private chunkSize = new Map<ChunkText, number>();
  private chunkRoom = 20_000_000;
  /** How many more pieces of them (chunkPieces) are put in: a blank line or a run of one letter costs the reader and the page far more than its size. */
  private chunkLeft = 200_000;

  /** Content embedded from another format (w:altChunk, ECMA-376 Part 1, 17.17.2.1): its paragraphs, in its place. */
  private altChunk(el: Element): void {
    const path = this.relTarget(rAttr(el, 'id'));
    if (!path) { this.warn('embeddedLost'); return; }
    if (this.isChunk || this.chunkRoom <= 0) { this.keepChunk(el, path); return; }
    let t = this.chunks.get(path);
    if (t === undefined) {
      const bytes = this.pkg.bytes(path);
      // (a small file can hold hundreds of megabytes of blanks as a web page or plain text, which take minutes to read: kept as it is)
      if (bytes && bytes.length > MOST_CHUNK_TEXT && !isZip(bytes)) { this.keepChunk(el, path); return; }
      try {
        t = bytes && chunkText(bytes, (b) => {
          let last = this as DocxReader;
          // (the second reading of the same file, for its contents' lines, takes the place of the first: it unpacks no more, and has the room the first had)
          const rooms = [this.fontRoom, this.fontsAgain.room, this.again.room, this.headersAgain.room, this.againRoom, this.originalsRoom], had = rooms.map((x) => x.left);
          const chunk = (asLines?: ReadonlySet<number>) => (rooms.forEach((x, i) => { x.left = had[i]; }), last = Object.assign(new DocxReader(b, this.deps, asLines, asLines ? undefined : this.embeddedRoom), { isChunk: true, fontRoom: this.fontRoom, fontsAgain: this.fontsAgain.shared(), again: this.again.shared(), headersAgain: this.headersAgain.shared(), againRoom: this.againRoom, originalsRoom: this.originalsRoom }));
          const got = readContents(chunk(), chunk);
          Object.assign(this.chunksKept, last.chunksKept);
          for (const w of got.warnings) this.warnings.add(w);
          return got.doc;
        }, (w) => this.warnings.add(w), (what) => this.warn(what === 'tables' ? 'embeddedTables' : 'embeddedPictures'), chunkSays(path, this.pkg.contentType(path) ?? undefined));
      } catch { t = null; }
      this.chunkRoom -= bytes?.length ?? 0;
      this.chunks.set(path, t);
      // (reading one costs too, put in or not: a few of the largest and no more are read)
      if (t) {
        const n = Math.max(1, chunkPieces(t));
        this.chunkSize.set(t, n);
        this.chunkRoom -= 20 * n;
      }
    }
    if (!t) { this.keepChunk(el, path); return; }
    // (both counted before the copy is made; what it came to the first time says what it comes to again)
    const pieces = this.chunkSize.get(t)!;
    if (pieces > this.chunkLeft || (this.chunkCost.get(t) ?? 0) > this.chunkRoom) { this.keepChunk(el, path); return; }
    this.chunkLeft -= pieces;
    const got = chunkCopy(t, this.nextId);
    this.chunkCost.set(t, got.cost);
    this.chunkRoom -= got.cost;
    this.nextId = got.next;
    Object.assign(this.objects, got.objects);
    const { r } = this.chain('paragraph', this.defaultPara);
    const { font, size } = this.runStyle(mergeR(this.docDefaults.r, r));
    const lines = splitParagraphs(got.runs);
    // (the empty paragraph such a part often ends with)
    if (lines.length > 1 && !rt.plainText(lines[lines.length - 1])) lines.pop();
    this.warn('embedded');
    if (lines.length === 1 && !rt.plainText(lines[0])) return;
    this.settleNotes();
    lines.forEach((line, i) => {
      const runs = line.filter((q) => q.text).map((q) => ({ ...q, font: q.font ?? font, size: q.size ?? size }));
      const ps: ParaStyle = { ...got.paras[i], ...(this.ccBlock ? { cc: this.ccBlock } : {}) };
      if (i === 0) {
        if (this.pageNext) ps[this.pageNext] = true;
        this.pageNext = false;
        ps.section = this.takeBreak();
        // (its list right below a list of this file is a list of its own, not the next items of that one)
        if (ps.list === 'number' && !ps.cont && ps.startAt === undefined && this.out[this.out.length - 1]?.ps.list) ps.restart = true;
      }
      const table = runs.some((q) => q.obj !== undefined && this.objects[q.obj]?.kind === 'table');
      this.out.push({ ps: cleanPara(ps), runs, mark: { font, size }, style: ps.style ?? 'Normal', contextual: false, ...(table ? { table } : {}) });
    });
  }

  /** The embedded parts kept last, one after another: their places in the text read (`out`). */
  private keptRun: { out: object | null; from: number; to: number } = { out: null, from: 0, to: 0 };

  /** An embedded part that isn't shown: a line saying so in its place, and the part kept to write back there. */
  private keepChunk(el: Element, path: string): void {
    let key = this.chunkKeys.get(path);
    if (key === undefined) {
      const got = readTree(this.pkg, path, true);
      key = got ? hashOf(got.parts.map((p) => p.xml ?? p.data ?? '').join('\n')) : null;
      const pr = kid(el, 'altChunkPr');
      if (got && key) this.chunksKept[key] = { tree: { from: 'main', type: CHUNK_REL, path, ...got }, ...(pr?.children.length ? { pr: elementXml(pr).replaceAll(` xmlns:w="${W_NS}"`, '') } : {}) };
      this.chunkKeys.set(path, key);
    }
    if (!key) { this.warn('embeddedLost'); return; }
    this.warn('embeddedKept');
    this.settleNotes();
    const id = this.nextId++;
    this.objects[id] = { kind: 'field', code: 'word', instr: ` ${CHUNK_FIELD} ${key} `, text: CHUNK_TEXT };
    const base = mergeR(this.docDefaults.r, this.chain('paragraph', this.defaultPara).r);
    const ps = cleanPara({ ...this.takePage(), section: this.takeBreak(), ...(this.ccBlock ? { cc: this.ccBlock } : {}) });
    if (this.keptRun.out !== this.out || this.keptRun.to !== this.out.length) this.keptRun = { out: this.out, from: this.out.length, to: 0 };
    this.out.push({ ps, runs: [{ ...this.runStyle(base), obj: id, text: OBJECT_CHAR }], mark: this.runStyle(base), style: 'Normal', contextual: false });
    this.keptRun.to = this.out.length;
  }

  /** Mendeley Cite's bibliography (a content control of paragraphs): ours, worked out here, in a paragraph of its own. */
  private managedBibliography(): number {
    this.manager ??= 'mendeley-cite';
    const id = this.nextId++;
    this.objects[id] = { kind: 'bib' };
    const base = mergeR(this.docDefaults.r, this.chain('paragraph', this.defaultPara).r);
    const ps = cleanPara({ ...this.takePage(), section: this.takeBreak() });
    this.out.push({ ps, runs: [{ ...this.runStyle(base), obj: id, text: OBJECT_CHAR }], mark: this.runStyle(base), style: 'Normal', contextual: false });
    return id;
  }

  /** The tracked change of a bibliography of Mendeley Cite's with no entries saved here, which has no text to be in it: as it was saved. */
  private emptyBibRev(control: Element, id: number): void {
    const held = this.out[this.out.length - 1], at = (held?.runs.length ?? 0) - 1;
    if (!this.capture || this.capture.revs?.size || held?.runs[at]?.obj !== id || this.capture.paras.some((x) => x.some((r) => r.text))) return;
    const pr = kid(kid(control, 'sdtPr'), 'id'), sdt = pr ? Number(this.a(pr, 'val')) : NaN;
    const mine = Object.values(this.model?.bibliographies ?? {}).find((b) => b.sdt === sdt);
    if (typeof mine?.rev !== 'string') return;
    held.runs[at] = { ...held.runs[at], rev: mine.rev };
    held.markRev = withList(held.markRev, mine.rev);
  }

  /**
   * A manager's bibliography kept as Word had it: each paragraph read is an entry, its number (the
   * text before the first tab, when short) apart from its text, which keeps its italics, bold,
   * underlining, small capitals, raised and lowered text and links.
   */
  private keepEntries(): void {
    const cap = this.capture;
    this.capture = null;
    if (!cap) return;
    const o = this.objects[cap.id];
    if (o?.kind !== 'bib') return;
    const entries: { label: string; pieces: BibPiece[] }[] = [];
    for (const runs of cap.paras) {
      const text = runs.map((r) => r.text).join('');
      if (!text.trim()) continue;
      // the number before a tab ("1.", "(1)", "[1]"), or a number such as "(1)" before a space
      const tab = text.indexOf('\t');
      const spaced = /^\s*(\(\d+[a-z]?\)|\[\d+[a-z]?\]|\d+[a-z]?\.)[ \u00a0\t]+/.exec(text);
      const label = tab >= 0 && tab <= 12 ? text.slice(0, tab).trim() : spaced?.[1] ?? '';
      let skip = tab >= 0 && tab <= 12 ? tab + 1 : spaced?.[0].length ?? 0;
      const pieces: BibPiece[] = [];
      for (const r of runs) {
        let t = r.text;
        if (skip > 0) { const n = Math.min(skip, t.length); t = t.slice(n); skip -= n; }
        if (!t) continue;
        const pc: BibPiece = { text: t, ...(r.italic ? { italic: true } : {}), ...(r.bold ? { bold: true } : {}), ...(r.underline ? { underline: true } : {}), ...(r.smallCaps ? { smallCaps: true } : {}), ...(r.sup ? { sup: true } : {}), ...(r.sub ? { sub: true } : {}), ...(r.link ? { link: r.link } : {}) };
        const last = pieces[pieces.length - 1];
        if (last && !!last.italic === !!pc.italic && !!last.bold === !!pc.bold && !!last.underline === !!pc.underline && !!last.smallCaps === !!pc.smallCaps && !!last.sup === !!pc.sup && !!last.sub === !!pc.sub && last.link === pc.link) last.text += pc.text;
        else pieces.push(pc);
      }
      if (pieces.length) {
        pieces[0].text = pieces[0].text.replace(/^[ \t]+/, '');
        pieces[pieces.length - 1].text = trimEndWhere(pieces[pieces.length - 1].text, (c) => c === ' ' || c === '\t');
      }
      entries.push({ label, pieces: pieces.filter((pc) => pc.text) });
    }
    this.objects[cap.id] = { ...o, live: { ...o.live, entries, for: '' } };
    this.keptBibs.push(cap.id);
  }

  /** Kept citations and bibliographies stand while the document cites what it does now (every reference cited, in order). */
  private keptValidFor(t: DocText): void {
    if (!this.keptCites.length && !this.keptBibs.length) return;
    let all = [...citationNumbers(t).keys()].join(' ');
    // (a file saved in No Markup has the numbers its text has without what was deleted: they stand for those citations only)
    const gone = (r: TextRun): boolean => parseRev(r.rev)?.kind === 'del';
    const fresh = { ...t, objects: Object.fromEntries(Object.entries(t.objects).map(([k, o]) => [k, o.kind === 'cite' ? { ...o, live: undefined } : o])) };
    const accepted = [...citationNumbers(fresh, gone).keys()].join(' ');
    if (accepted !== all) {
      const nums = (s: string | undefined) => (s ?? '').match(/\d+/g)?.join(' ') ?? '';
      const whole = citationTexts(fresh), left = citationTexts(fresh, gone);
      const kept = this.keptCites.filter((id) => left.has(id));
      const fits = (texts: Map<number, string>) => kept.every((id) => { const o = t.objects[id]; return o?.kind === 'cite' && nums(o.live?.text) === nums(texts.get(id)); });
      // (or, where the citations' numbers fit both, its bibliography has an entry for each reference cited without what was deleted, and not for each cited with it)
      const count = (s: string) => s.split(' ').filter(Boolean).length;
      const listsLeft = this.keptBibs.length > 0 && this.keptBibs.every((id) => { const o = t.objects[id]; return o?.kind === 'bib' && o.live?.entries?.length === count(accepted); }) && count(accepted) !== count(all);
      if (fits(left) && (listsLeft || (kept.length && !fits(whole)))) all = accepted;
    }
    for (const id of this.keptCites) {
      const o = t.objects[id];
      if (o?.kind === 'cite' && o.live) t.objects[id] = { ...o, live: { ...o.live, all } };
    }
    for (const id of this.keptBibs) {
      const o = t.objects[id];
      if (o?.kind === 'bib' && o.live) t.objects[id] = { ...o, live: { ...o.live, for: all } };
    }
  }

  /** The part of a choice of contents (mc:AlternateContent) to read: the plain one meant for older programs. */
  private alternate(el: Element): Element | null {
    // ink drawn in Word: its lines (their fallback is a picture of them)
    const ink = inkChoice(el);
    // (in a table's cell, which holds no ink here, the picture is what shows)
    if (ink && !el.closest('tc') && this.wordInk(ink)) return ink.closest('Choice');
    // Word 2010's text boxes (wps) are read from the choice itself; their fallback is an older shape
    const choice = kid(el, 'Choice');
    // (so are its shapes without text: their fallback is a VML rect, line or oval, never read)
    if (choice && /(^|\s)wps(\s|$)/.test(choice.getAttribute('Requires') ?? '') && choice.getElementsByTagNameNS('*', 'wsp').length) return choice;
    // one of our diagrams as a group of shapes (Word puts an older shape in place of our picture when it saves)
    if (choice && /(^|\s)wpg(\s|$)/.test(choice.getAttribute('Requires') ?? '') && Array.from(choice.getElementsByTagNameNS('*', 'docPr')).some((d) => new RegExp(`^${DRAWING_NAME} \\d+$`).test(this.model?.floats?.[Number(d.getAttribute('id'))]?.was ?? d.getAttribute('name') ?? ''))) return choice;
    // Word's own group of pictures, shapes and text boxes: read from the group, where each is (the older shape keeps only the first well,
    // and the shape reader never sees a VML fallback)
    if (choice && /(^|\s)wpg(\s|$)/.test(choice.getAttribute('Requires') ?? '') && pictureGroup(choice)) return choice;
    // Word 2016's newer charts (histograms, box charts): their fallback is only a picture
    if (choice && /(^|\s)cx\d*(\s|$)/.test(choice.getAttribute('Requires') ?? '') && Array.from(choice.getElementsByTagNameNS('*', 'graphicData')).some((g) => /chartex/.test(g.getAttribute('uri') ?? ''))) return choice;
    return kid(el, 'Fallback') ?? choice;
  }

  /** The ink object a w14:contentPart shows; null for one that isn't ink floating over the page (one in line with the text is its picture). */
  private wordInk(part: Element): OfficeInk | null {
    const box = part.closest('anchor'), xfrm = kid(part, 'xfrm'), ext = kid(xfrm, 'ext') ?? kid(box, 'extent'), pr = kid(box, 'docPr');
    const said = { ...(pr?.getAttribute('descr') ? { descr: pr.getAttribute('descr')! } : {}), ...(pr?.getAttribute('title') ? { title: pr.getAttribute('title')! } : {}) };
    return box && this.partRels().size ? contentPartInk(this.pkg, this.part, part, { w: fromEmuOr(ext?.getAttribute('cx')), h: fromEmuOr(ext?.getAttribute('cy')), ...xfrmTurn(xfrm), ...said }) : null;
  }

  /**
   * Where a floating drawing (wp:anchor) is: its place from the margin, page or paragraph, and
   * how text wraps round it. Null for places that can't be kept (then it goes in the line).
   * `look` is its frame and shadow, which our place includes and Word's leaves out.
   */
  private floatOf(anchor: Element, look: FigureLook | null | undefined, w: number, h: number): Float | null {
    const [l, t] = lookExtent(look ?? undefined);
    const H = kid(anchor, 'positionH'), V = kid(anchor, 'positionV');
    const hFrom = H?.getAttribute('relativeFrom') ?? 'column';
    const vFrom = V?.getAttribute('relativeFrom') ?? 'paragraph';
    // (an offset that is no length, text or past ST_Coordinate's range, is none: the figure is aligned as one with no offset is)
    const off = (el: Element | null) => { const o = kid(el, 'posOffset'); const n = o ? fromEmu(o.textContent ?? '0') : NaN; return Number.isFinite(n) ? n : null; };
    const pg = this.page;
    let x = off(H);
    let align: Float['align'];
    if (x === null) {
      // aligned rather than placed: left, centre or right of the margins (or the page)
      const a = kid(H, 'align')?.textContent ?? 'left';
      if ((a === 'left' || a === 'center' || a === 'right') && (hFrom === 'margin' || hFrom === 'page' || hFrom === 'column')) align = a;
      const room = hFrom === 'page' ? pg.w : this.textW;
      x = a === 'center' ? (room - w) / 2 : a === 'right' || a === 'outside' ? room - w : 0;
    }
    // (Word's inside and outside margins down the page are its top and bottom ones, as on an odd page)
    const area = vFrom === 'insideMargin' ? 'topMargin' : vFrom === 'outsideMargin' ? 'bottomMargin' : vFrom;
    let y = off(V) ?? NaN;
    if (Number.isNaN(y)) {
      // aligned rather than placed: at the top, middle or bottom of the page, the margins or one of them (20.4.3.2 ST_AlignV)
      // (against the paragraph or a line: at its top, as near as the figure's place here can say)
      const tall = area === 'page' ? pg.h : area === 'margin' ? pg.h - pg.top - pg.bottom : area === 'topMargin' ? pg.top : area === 'bottomMargin' ? pg.bottom : null;
      const a = kid(V, 'align')?.textContent?.trim();
      y = tall === null ? 0 : a === 'center' ? (tall - h) / 2 : a === 'bottom' || a === 'outside' ? tall - h : 0;
    }
    const xFrom = hFrom === 'page' ? 'page' as const : undefined;
    // from the left of the margin (columns and characters are near enough to it)
    if (hFrom === 'leftMargin' || hFrom === 'insideMargin') x -= pg.left;
    if (hFrom === 'rightMargin' || hFrom === 'outsideMargin') x += pg.w - pg.right - pg.left;
    // (the top margin's area starts at the page's top edge, so an offset from it is from the page: 20.4.3.5 ST_RelFromV)
    let yFrom: Float['yFrom'] = area === 'page' || area === 'topMargin' ? 'page' : area === 'margin' ? 'margin' : undefined;
    if (area === 'bottomMargin') { yFrom = 'page'; y += pg.h - pg.bottom; }
    const kind = kids(anchor).map((k) => k.localName).find((n) => n.startsWith('wrap')) ?? 'wrapNone';
    const wrap = kind === 'wrapTopAndBottom' ? 'topBottom' as const
      : kind === 'wrapNone' ? (yes(anchor.getAttribute('behindDoc')) ? 'behind' as const : 'front' as const)
      : 'square' as const;
    const fl: Float = { wrap, x: round(x - l), y: round(y - t) };
    // the side the text goes (Word's wrapText): left out for the wider side, "largest", as laid out here
    const side = wrap === 'square' ? kids(anchor).find((k) => k.localName === kind)?.getAttribute('wrapText') : null;
    if (side === 'bothSides' || side === 'left' || side === 'right') fl.side = side;
    if (align) fl.align = align;
    const fx = effectBeyond(anchor, look ?? undefined);
    if (fx) fl.effect = fx;
    if (xFrom) fl.xFrom = xFrom;
    if (yFrom) fl.yFrom = yFrom;
    // the room kept from the text on each side (Word's own figures: 0.13 in at the sides, none above and below)
    const dist = (k: string) => Math.max(0, fromEmuOr(anchor.getAttribute(k) ?? '0'));
    const L = dist('distL');
    if (Math.abs(L - FLOAT_GAP) > 0.5) fl.gap = round(L);
    const g = fl.gap ?? FLOAT_GAP;
    const T = dist('distT'), B = dist('distB'), R = dist('distR');
    if (Math.abs(T - g) > 0.05) fl.gapTop = round(T);
    if (Math.abs(B - g) > 0.05) fl.gapBottom = round(B);
    if (Math.abs(R - g) > 0.05) fl.gapRight = round(R);
    // hidden in the Selection Pane; its group and name, kept with our data
    const pr = kid(anchor, 'docPr');
    Object.assign(fl, this.paneOf(pr, anchor));
    const kept = this.model?.floats?.[Number(pr?.getAttribute('id'))];
    if (kept?.group !== undefined) fl.group = kept.group;
    // (still on a page further on, unless it was moved in Word: Float.past)
    if (kept?.past && fl.yFrom === 'page' && (wrap === 'front' || wrap === 'behind') && fl.y >= pg.h) fl.past = true;
    // which is drawn over which: worked out once every figure is read
    const rh = Number(anchor.getAttribute('relativeHeight'));
    if (Number.isFinite(rh)) this.stack.push({ fl, rh, seq: this.stackSeq++, sub: 0 });
    return fl;
  }

  /**
   * A figure's name and hidden mark in Word's Selection Pane: its name as Word has it (renamed there
   * too), else as kept with our data; in a file not saved here, Word's own name, whatever it is.
   */
  private paneOf(pr: Element | null, box: Element): WordPane {
    const out: WordPane = {};
    if (yes(pr?.getAttribute('hidden') ?? null)) out.hidden = true;
    const kept = this.model?.floats?.[Number(pr?.getAttribute('id'))];
    const shown = pr?.getAttribute('name');
    if (kept?.was !== undefined && shown && shown !== kept.was) out.name = shown;
    else if (kept?.name) out.name = kept.name;
    // (in a file saved here, a name that isn't one this program gives: given or changed in Word)
    else if ((!kept || kept.was === undefined) && shown && (ownName(pr, box) || !this.model || !givenName(shown))) out.name = shown;
    return out;
  }

  /** The floating figures read, with their place in Word's stack (wp:anchor's relativeHeight). */
  private stack: { fl: Float; rh: number; seq: number; sub: number }[] = [];
  /** The anchors read so far (a tie in relativeHeight is the order of the text; a group's members stay together, in the group's own order). */
  private stackSeq = 0;

  /** The floating figures' order in the stack, kept only where it isn't the order of the text. */
  private restack(): void {
    const s = this.stack;
    // (by place in the stack, then anchor, then member: members of one group are never split by another anchor with the same relativeHeight)
    const by = (a: (typeof s)[number], b: (typeof s)[number]) => a.rh - b.rh || a.seq - b.seq || a.sub - b.sub;
    if (s.every((x, i) => i === 0 || by(s[i - 1], x) <= 0)) return;
    [...s].sort(by).forEach((x, z) => { x.fl.z = z; });
  }

  /**
   * A text box's paragraphs, read as the document's are. `styled` keeps each paragraph's style
   * (a table cell's or text box's); `look` is what the table's style gives a cell's paragraphs.
   */
  private boxText(content: Element, styled = false, look: CellLook | null = null, cell = false, count?: WordCount): { runs: TextRun[]; paras: ParaStyle[]; nums: CellNum[]; cmtLeft: number[] } {
    // (a stray section break inside doesn't change the page the body after it is measured on)
    // (and comments on a point waiting for text stay where they are: in the body, or in here)
    // (a text box or a note in a table cell is not measured by the cell: only the cell's own text is)
    // (nor is a content control round the paragraph, text or table holding it the box's, note's or
    // cell's own: its own controls are read in it, as a cell's are)
    const out = this.out, brk = this.breakNext, was = this.cellLook, page = this.page, textW = this.textW, next = this.cmtNext, room = this.cellRoom;
    const cc = { block: this.ccBlock, run: this.ccRun, c4w: this.c4w };
    // (nor is a link or a tracked change round a text box its text's: those are the box's own; a note's text is as its reference is)
    const round = { link: this.link, rev: this.rev, fields: this.fields.length };
    if (styled && !cell) { this.link = undefined; this.rev = undefined; }
    // (bookmarks and a clearing paragraph waiting for the next paragraph are the text's, not the box's or cell's)
    const wait = { marks: this.pendingMarks, clear: this.clearNext };
    // (and so are a drawn table's notes waiting to be told from the paragraphs after it: a text box's own lines are not them)
    const notesWait = this.pendingNotes, linksWait = this.notesLinks;
    this.pendingNotes = null;
    this.notesLinks = null;
    this.pendingMarks = new Set();
    this.clearNext = false;
    this.out = [];
    this.cmtNext = [];
    this.cellLook = look;
    this.ccBlock = undefined;
    this.ccRun = undefined;
    this.c4w = null;
    if (!cell) this.cellRoom = null;
    let cmtLeft: number[] = [];
    // (bookmarks still waiting for a paragraph at the end of the box: put on its last one, not dropped)
    let unplaced = new Set<string>();
    try { this.blocks(kids(content)); this.settleNotes(); } finally { this.pendingNotes = notesWait; this.notesLinks = linksWait; this.cellLook = was; cmtLeft = this.cmtNext; this.cmtNext = next; this.cellRoom = room; if (styled && !cell) { if (this.fields.length >= round.fields) this.link = round.link; this.rev = round.rev; } this.ccBlock = cc.block; this.ccRun = cc.run; this.c4w = cc.c4w; unplaced = this.pendingMarks; this.pendingMarks = wait.marks; this.clearNext = wait.clear; }
    const got = this.out;
    if (unplaced.size) {
      const last = got[got.length - 1];
      // (each list as a set: very many names in one paragraph are not scanned for each)
      if (last) { const have = new Set(last.ps.marks); last.ps = cleanPara({ ...last.ps, marks: [...(last.ps.marks ?? []), ...[...unplaced].filter((n) => !have.has(n))] }); }
      else { this.pendingMarks = new Set([...wait.marks, ...unplaced]); }
    }
    this.out = out;
    this.breakNext = brk;
    this.page = page;
    this.textW = textW;
    // (a note's, text box's or header's lists start where the file has them start, as the text's do; a cell's are counted with the text round its table)
    if (!cell) this.listNumbers(got, count);
    const runs: TextRun[] = [];
    got.forEach((p, i) => {
      if (i > 0) runs.push({ ...got[i - 1].mark, ...(got[i - 1].markRev ? { rev: got[i - 1].markRev } : {}), text: '\n' });
      for (const q of p.runs) runs.push(q);
    });
    if (!runs.length) runs.push({ ...(got[0]?.mark ?? {}), text: '' });
    // a table cell's list items, in order with those of tables in it, which Word counts with the
    // lists round the table (F2b-R05); and each item of a list kept from the file marked as in the text
    const at: CellNum['at'] = {}, nums: CellNum[] = [];
    if (cell) got.forEach((p, i) => {
      for (const n of p.cellNums ?? []) nums.push(n);
      if (p.num && p.ps.list && !p.ps.cont) { nums.push({ num: p.num, at, idx: i }); p.ps = this.keptListMark(p); }
    });
    return { cmtLeft, runs: rt.normalizeRuns(ownFormulaPos(runs)), nums, paras: got.map((p) => { const q = cleanPara(p.ps); if (!styled) delete q.style; delete q.pageBreak; delete q.section; return q; }) };
  }

  /** What the style of the table whose cell is being read gives its paragraphs (null outside a cell). */
  private cellLook: CellLook | null = null;
  /** Reading a table cell with a color under its paragraphs (its own fill, or its table style's). */
  private cellShaded = false;

  /** A paragraph's own properties not read here, as written, by their place (KEPT_PPR; undefined: none). */
  private keptPPr(pPr: Element | null, framed = false): string | undefined {
    const raw: Record<string, string> = {};
    for (const c of kids(pPr)) {
      if (c.namespaceURI !== this.W) continue;
      const slot = KEPT_PPR[c.localName];
      // (a frame read as ParaStyle.frame is written from it)
      if (framed && c.localName === 'framePr') continue;
      if (slot) raw[slot] = (raw[slot] ?? '') + elementXml(c).replace(/ xmlns:w="[^"]*"/g, '');
      // what is shown here another way, kept to write back as Word had it:
      switch (c.localName) {
        // automatic spacing (17.3.1.33), shown as 14 pt
        case 'spacing':
          if (yes(this.a(c, 'beforeAutospacing'))) raw.asb = '1';
          if (yes(this.a(c, 'afterAutospacing'))) raw.asa = '1';
          break;
        // an alignment shown as another (distribute as justified, 17.18.44)
        case 'jc': { const v = this.a(c) ?? ''; if (v && !['left', 'start', 'center', 'right', 'end', 'both'].includes(v)) raw.jc = v; break; }
        // bar tabs (17.3.1.37), which draw a line and aren't tab stops here
        case 'tabs': { const bars = kids(c, 'tab').filter((t) => this.a(t) === 'bar').map((t) => elementXml(t).replace(/ xmlns:w="[^"]*"/g, '')).join(''); if (bars) raw.bar = bars; break; }
        // each border's own distance from the text (17.3.1.24, in points)
        case 'pBdr': {
          const sp: Record<string, string> = {};
          for (const side of kids(c)) { const v = this.a(side, 'space'); const n = side.localName === 'start' ? 'left' : side.localName === 'end' ? 'right' : side.localName; if (v !== null) sp[n] = v; }
          if (Object.keys(sp).length) raw.bsp = JSON.stringify(sp);
          break;
        }
        case 'contextualSpacing': if (this.on(c)) raw.ctx = '1'; break;
      }
    }
    return Object.keys(raw).length ? JSON.stringify(raw) : undefined;
  }

  /** A paragraph's own and its style's formatting. */
  private paraProps(pPr: Element | null): { style: string; p: PProps; direct: PProps; base: RProps; mark: RProps } {
    const sid = this.a(kid(pPr, 'pStyle')) ?? this.defaultPara;
    const style = this.wstyles.has(`paragraph:${sid}`) ? sid : this.defaultPara;
    const ch = this.chain('paragraph', style);
    const direct = this.readPPr(pPr);
    // a table cell's: its table style's settings come after the document's defaults, before the paragraph style (ECMA-376 part 1, 17.7.2)
    const tbl = this.cellLook;
    const p = mergeP(this.docDefaults.p, tbl?.p, ch.p, direct);
    const base = mergeR(this.docDefaults.r, tbl?.r, ch.r);
    const mark = mergeR(base, this.readRPr(kid(pPr, 'rPr')));
    return { style, p, direct, base, mark };
  }

  /**
   * A list paragraph's style with its list level's settings in their place, lowest first: over the style's, but for a list the style
   * itself sets (`byStyle`), just under the style that sets it, whose own indents win (ECMA-376 Part 1, 17.9.23 pStyle and 17.7.2).
   */
  private withLevel(style: string, level: PProps, byStyle: boolean): PProps[] {
    const list = this.styleLevels('paragraph', style).map((s) => s.p);
    const by = byStyle ? list.findIndex((p) => p.numId !== undefined || p.ilvl !== undefined) : -1;
    list.splice(by + 1, 0, level);
    return list.reverse();
  }

  /** Whether a style with numbering, or a style between it and the one that sets the numbering, sets indents too. */
  private indentsNumbered(style: string): boolean {
    const list = this.styleLevels('paragraph', style).map((s) => s.p), by = list.findIndex((p) => p.numId !== undefined || p.ilvl !== undefined);
    return list.slice(0, by + 1).some((p) => p.left !== undefined || p.first !== undefined);
  }

  /**
   * The tracked change of a paragraph's mark (w:pPr/w:rPr): inserted, deleted, or moved with its text (Word's w:moveFrom and w:moveTo),
   * the move then the one its last text is in. One both inserted and deleted is deleted text that was put in (Revision.over).
   */
  private markChange(rPr: Element | null, pieces: readonly Pick<Piece, 'runs'>[]): string | undefined {
    const gone = kid(rPr, 'del') ?? kid(rPr, 'moveFrom'), put = kid(rPr, 'ins') ?? kid(rPr, 'moveTo'), el = gone ?? put;
    if (!el) return undefined;
    const who = (e: Element) => ({ author: this.a(e, 'author') ?? '', date: this.a(e, 'date') ?? '' });
    const kind = gone ? 'del' as const : 'ins' as const;
    const last = parseRev(pieces.flatMap((pc) => pc.runs).filter((r) => r.text).pop()?.rev);
    const move = last?.move && last.kind === kind && last.author === who(el).author ? last.move : undefined;
    return revText({ kind, ...who(el), ...(move ? { move } : {}), ...(gone && put ? { over: who(put) } : {}) });
  }

  /** The style of the paragraph being read. */
  private paraStyleNow = '';

  /** The level of the contents' line being read (Word's built-in "toc 1" to "toc 9", by its name, whatever the id in another language); 0 for any other style. */
  private tocLevel(): number {
    const name = this.wstyles.get(`paragraph:${this.paraStyleNow}`)?.name ?? this.paraStyleNow;
    return Number(/^toc\s*([1-9])$/i.exec(name)?.[1] ?? /^toc\s*([1-9])$/i.exec(this.paraStyleNow)?.[1] ?? 0);
  }

  /**
   * A line of a table of contents as Word last wrote it: the first text of each level gives how
   * that level looks (Word writes its entries with their own formatting, which shows until the
   * table is updated there).
   */
  private tocLook(text: string, r: RProps, para: RProps): void {
    const f = this.nearest((x) => x.tocId !== undefined, 'toc');
    const level = this.tocLevel();
    const o = f ? this.objects[f.tocId!] : undefined;
    const seen = `${f?.tocId}:${level}`;
    if (!level || o?.kind !== 'toc' || !text.trim() || r.hidden || this.tocSeen.has(seen)) return;
    this.tocSeen.add(seen);
    // only what the entry's own formatting changes from its style (none in contents saved here)
    const own: TocLook = {};
    if (r.font && r.font !== para.font) own.font = r.font;
    if (r.size && r.size !== para.size) own.size = r.size;
    if (!!r.bold !== !!para.bold) own.bold = !!r.bold;
    if (!!r.italic !== !!para.italic) own.italic = !!r.italic;
    if (!Object.keys(own).length) return;
    const look = [...(o.look ?? [])];
    // budget: level is one digit, 1 to 9
    while (look.length < level - 1) look.push(null);
    look[level - 1] = own;
    this.objects[f!.tocId!] = { ...o, look };
  }

  /** The levels of each table of contents whose look has been read. */
  private tocSeen = new Set<string>();

  /** A paragraph that only clears the figures floating beside it was met: the next paragraph starts below them (ParaStyle.clear). */
  private clearNext = false;

  private paragraph(el: Element): void {
    // (a bookmark ending in this paragraph's text does not end a caption number of the one before)
    this.endSeq = null;
    // a paragraph holding only Word's clearing break (as this program writes ParaStyle.clear, docx-write.ts CLEAR_PARA): the next one's `clear`
    if (!this.capture && !this.cellLook && isClearPara(el)) { this.clearNext = true; return; }
    // (and one holding only the page or column break of the table or list after it: docx-write.ts breakPara)
    const brkOnly = !this.capture && !this.cellLook ? breakParaOf(el) : null;
    if (brkOnly) { this.pageNext = brkOnly; return; }
    // (a page break the paragraph before ended with)
    const carried = this.pageNext;
    const pPr = kid(el, 'pPr');
    const { style, p: own, direct, base, mark } = this.paraProps(pPr);
    this.paraStyleNow = style;
    // a section ends with this paragraph: the next one starts a new page unless the section break says otherwise
    const sect = kid(pPr, 'sectPr'), waiting = !!this.breakNext;
    const ctx: Ctx = { base, pieces: [{ runs: [], pageBreak: false, soft: false }], cell: false };
    const bibBefore = this.bibOpen;
    this.bibMet = null;
    // a kept bibliography's paragraph: its text goes to the bibliography's entries
    if (this.capture) this.capture.paras.push([]);
    const inToc = !!this.nearest((f) => !!f.toc, 'contents') || !!this.capture;
    for (const f of this.listed()) f.list!.lines.push('');
    this.displayMath = false;
    if (this.cmtNext.length) { ctx.pend = this.cmtNext.map((id) => ({ id, piece: ctx.pieces[0], at: 0, moved: true })); this.cmtNext = []; }
    this.inline(kids(el), ctx);
    this.cmtSettle(ctx);
    // the contents' own lines (and the paragraph its field ends in): left out
    const sectionBreak = () => { if (sect) this.breakNext = this.sectionAfter(sect); };
    // a page break that ends the paragraph, with only its mark after it: Word (2013 on) keeps the
    // mark on the break's page, so the next page starts with the next paragraph, not an empty line
    const last = ctx.pieces[ctx.pieces.length - 1];
    let popped = false;
    if (ctx.pieces.length > 1 && last.pageBreak && !last.runs.length && !last.colBreak && !last.xe && !last.ta && !sect
      && el.nextElementSibling?.localName === 'p' && this.compatMode() >= 15) {
      ctx.pieces.pop();
      popped = true;
    }
    // (and a paragraph that holds only a page break: its empty line stays on the page before)
    else if (ctx.pieces.length === 1 && last.pageBreak && !last.runs.length && !last.soft && !last.colBreak && !last.xe && !last.ta && !sect
      && el.nextElementSibling?.localName === 'p' && this.compatMode() >= 15) {
      last.pageBreak = false;
      popped = true;
    }
    if (this.capture?.revs) for (const r of this.capture.paras[this.capture.paras.length - 1]) if (r.text) this.capture.revs.add(r.rev);
    if (inToc && ctx.pieces.every((pc) => !pc.runs.length)) {
      // (the end of the list's last line is the end of the paragraph the list is in here: the change that end is in, or none)
      const held = this.out[this.out.length - 1], listed = held?.runs[held.runs.length - 1]?.obj, kind = listed === undefined ? undefined : this.objects[listed]?.kind;
      if (kind === 'toc' || kind === 'tof' || kind === 'index' || kind === 'toa' || kind === 'bib') {
        const revs = this.capture?.revs, at = held.runs.length - 1;
        if (revs && kind === 'bib') held.runs[at] = { ...held.runs[at], rev: revs.size === 1 ? [...revs][0] : undefined };
        held.markRev = this.markChange(kid(pPr, 'rPr'), [held]);
      }
      // (a break after the contents' end in this paragraph: the text after it starts the page or column)
      const ended = !this.capture && !this.nearest((f) => !!f.toc, 'contents');
      const page = popped || !!own.pageBreak || ctx.pieces.some((pc) => pc.pageBreak), column = ctx.pieces.some((pc) => pc.colBreak);
      if (!ended || !(page || column)) { sectionBreak(); return; }
      if (nextBlock(el)?.localName === 'p') { this.pageNext = page ? 'pageBreak' : 'colBreak'; sectionBreak(); return; }
      // (before a table, or at the end: on an empty paragraph, as one after text is)
      if (popped) last.pageBreak = true;
      ctx.pieces = [{ runs: [], pageBreak: page, soft: false, colBreak: !page || undefined }];
    }
    const bib = bibBefore ?? this.bibMet ?? undefined;
    const text = ctx.pieces.map((pc) => rt.plainText(pc.runs)).join('\n');
    // (a text box or other object in a line of a table's notes isn't one of the notes' words)
    const noteText = ctx.pieces.map((pc) => rt.plainText(pc.runs.filter((q) => q.obj === undefined))).join('\n');
    // the empty paragraph Word needs after a table to hold a section break: the break is kept, the paragraph isn't
    // (not where such a paragraph's break is waiting already: the section between the two is a blank page of its own)
    if (sect && !text && !waiting && this.out[this.out.length - 1]?.table && ctx.pieces.length === 1) { this.breakNext = null; sectionBreak(); return; }
    // a table's notes written after it (by this program): the table has them already
    if (this.pendingNotes !== null) {
      const notes = this.pendingNotes;
      if (text !== notes[0] && noteText !== notes[0]) this.settleNotes();
      else {
        this.pendingNotes = null;
        // (each line of its notes is a paragraph: the rest are still to come)
        if (notes.length > 1) this.pendingNotes = notes.slice(1);
        const nl = this.notesLinks;
        if (nl) {
          if (nl.lines++) nl.got.push({ text: '\n' });
          for (const pc of ctx.pieces) for (const q of pc.runs) if (q.obj === undefined) nl.got.push(q);
          if (notes.length === 1) {
            this.notesLinks = null;
            const relink = nl.table.notes ? relinked(nl.table.notes, nl.got) : null;
            if (relink) {
              const contents = this.deps.tableDrawing?.({ ...nl.table, notes: relink }, this.drawingStyle) ?? this.tableDrawing({ ...nl.table, notes: relink });
              this.objects[nl.id] = { kind: 'drawing', contents };
            }
          }
        }
        // (a text box or other object in the line is not the notes' words, and not lost: it is a paragraph of its own after the table)
        if (text === notes[0]) { sectionBreak(); return; }
        ctx.pieces = ctx.pieces.map((pc) => ({ ...pc, runs: pc.runs.filter((q) => q.obj !== undefined) })).filter((pc) => pc.runs.length);
        if (!ctx.pieces.length) { sectionBreak(); return; }
      }
    }
    this.used.add(style);
    const ours = this.idMap.get(style) ?? 'Normal';
    const size = mark.size ?? WORD_SIZE;
    // the numbering's indents come between the style's and the paragraph's own
    const numId = own.numId;
    const levels = numId && numId !== '0' ? this.levelsOf(numId) : undefined;
    const ilvl = Math.max(0, Math.min(8, own.ilvl ?? 0));
    const level = levels?.[ilvl];
    // (indents of the style that sets the list win over its level's; saved, the list is on the paragraph itself, so they are written there too)
    const styled = !!level && direct.numId === undefined && this.indentsNumbered(style);
    const p = level ? mergeP(this.docDefaults.p, this.cellLook?.p, ...this.withLevel(style, level.p, direct.numId === undefined), direct) : own;
    let list: 'bullet' | 'number' | undefined;
    let scheme: string | undefined, bullet: string | undefined;
    if (level && levels && level.fmt !== 'none') {
      list = level.fmt === 'bullet' ? 'bullet' : 'number';
      if (list === 'number') {
        const sc = schemeFor(levels, ilvl);
        if (sc === null) this.warn('numbering');
        else if (sc) scheme = sc;
      } else {
        const b = bulletIn(level.text, level.font);
        if (b !== defaultBullet(ilvl)) bullet = b;
      }
    }
    // a paragraph that carries on the list item above (Shift+Enter), as written here: our hidden
    // bookmark (CONT_MARK) beside Word's "no numbering" (list 0, which is all it means for any
    // other paragraph: ECMA-376 Part 1, 17.9.18) and the indent it was written with, straight
    // after a list item (or after the embedded parts kept between the two). Its indent or numbering changed in Word since: a paragraph as Word has it.
    let cont = false;
    const dn = kid(pPr, 'numPr'), prev = this.out[(this.keptRun.out === this.out && this.keptRun.to === this.out.length ? this.keptRun.from : this.out.length) - 1], ind = kid(pPr, 'ind');
    const contAt = ownMark(this.a.bind(this), kids(el, 'bookmarkStart'), 'Cont');
    if (!list && contAt !== null && dn && this.a(kid(dn, 'numId')) === '0' && kid(dn, 'ilvl') && (this.a(ind, 'left') ?? this.a(ind, 'start')) === contAt
      && (this.a(ind, 'firstLine') ?? '0') === '0' && !this.a(ind, 'hanging') && prev && !prev.table && prev.ps.list) {
      list = prev.ps.list;
      scheme = prev.ps.scheme;
      bullet = prev.ps.bullet;
      cont = true;
    }
    const firstSize = ctx.pieces[0].runs.find((r) => r.obj === undefined)?.size ?? size;
    // (a negative indent, into the margin, as Word has it: Layout ▸ Indent Left below 0)
    let indent = p.left ?? 0;
    if (list) indent = Math.max(0, indent - listIndent({ list, level: ilvl }, firstSize).left);
    const brk = this.takeBreak();
    // a frame of paragraphs as this program writes them (ParaStyle.frame), in the body; others are kept as Word had them
    const fr = kid(pPr, 'framePr');
    const frame = !this.capture && !this.cellLook && inBody(el) ? frameOf(fr, (n) => this.a(fr, n)) : undefined;
    // (white shading kept only over a color it covers: a shaded cell's, or its style's; worked out only for white)
    const underShade = p.shade === '#ffffff' && (this.cellShaded || this.styleHasShade(style, this.cellLook?.p, level?.p));
    const ps: ParaStyle = {
      style: ours === 'Normal' ? undefined : ours,
      align: p.align && p.align !== 'left' ? p.align : this.displayMath && !p.align ? 'center' : undefined,
      spaceBefore: round(p.before ?? 0), spaceAfter: round(p.after ?? 0),
      // spacing in points stays in points for the paragraph (its style takes the nearest multiple)
      ...(p.line && p.line.rule !== 'auto' ? { linePt: linePoints(round(p.line.v / 20)), lineRule: p.line.rule === 'exact' ? 'exact' as const : 'atLeast' as const } : { line: this.lineOf(p, size) }),
      indent: round(indent), indentRight: p.right ? round(p.right) : undefined, firstLine: list ? undefined : round(p.first ?? 0), keepNext: p.keepNext,
      keepLines: p.keepLines || undefined, noWidow: p.widow === false || undefined, rtl: p.bidi || undefined,
      pageBreak: p.pageBreak, section: brk, list, level: list ? ilvl : undefined, noLineNumbers: p.noLineNumbers, noHyphen: p.noHyphen || undefined,
      tabs: finalTabs(p), scheme, bullet,
      border: cleanBorders(p.border), shade: p.shade && (p.shade !== '#ffffff' || underShade) ? p.shade : undefined,
      wpx: this.keptPPr(pPr, !!frame),
      clear: this.clearNext || undefined,
      frame,
    };
    this.clearNext = false;
    // the number as Word draws it: in the paragraph mark's bold and italic (its style's, unless the
    // mark sets its own), then the list level's; kept where that isn't the style's
    if (list === 'number' && level) {
      const bold = level.r?.bold ?? !!mark.bold, italic = level.r?.italic ?? !!mark.italic;
      const look = { ...(bold !== !!base.bold ? { bold } : {}), ...(italic !== !!base.italic ? { italic } : {}) };
      if (Object.keys(look).length) ps.numLook = look;
    }
    const markStyle = this.runStyle({ ...mark, cstyle: undefined });
    const markRevOf = this.markChange(kid(pPr, 'rPr'), ctx.pieces);
    // (starting a page already, by its own setting, the break before it or its section's, a page break first in it leaves that page empty)
    // (and so with a column break: a column break first on a new page leaves the page's first column empty)
    if ((ctx.pieces[0]?.pageBreak || ctx.pieces[0]?.colBreak) && (p.pageBreak || carried || (brk && (brk.kind !== 'continuous' || this.newPaper)))) ctx.pieces.unshift({ runs: [], pageBreak: false, soft: false });
    // (the breaks it starts with leave empty pages or columns, not empty items or headings: its number, bookmarks and look are on its text)
    let lead = 0;
    for (let next = ctx.pieces[1]; next && !ctx.pieces[lead].runs.length && !next.soft; next = ctx.pieces[lead + 1]) lead++; // bounded: lead grows to the last piece
    ctx.pieces.forEach((pc, i) => {
      // (in a list's level under another, they go on in the list, with no number: a plain paragraph would begin the levels above again)
      let q: ParaStyle = i < lead ? { section: ps.section, clear: ps.clear, pageBreak: ps.pageBreak, ...(list && ilvl > 0 ? { list, level: ps.level, scheme: ps.scheme, cont: true } : {}) } : { ...ps };
      if (i > 0) {
        q.pageBreak = pc.pageBreak || undefined;
        q.colBreak = pc.colBreak || undefined;
        // (the section break and the clearing break belong to the paragraph's start, not each of its lines)
        delete q.section;
        delete q.clear;
        if (pc.soft) {
          // a line break inside a paragraph: the next line as a paragraph of its own that carries on
          // this one (no space between them, and saved back in the same Word paragraph)
          q.soft = true;
          if (list) q.cont = true;
        }
      } else {
        if (pc.pageBreak || carried === 'pageBreak') q.pageBreak = true;
        if (pc.colBreak || carried === 'colBreak') q.colBreak = true;
      }
      if (i === lead) {
        if (cont) q.cont = true;
        if (this.pendingMarks.size) { q.marks = [...this.pendingMarks]; this.pendingMarks = new Set(); }
      }
      if (pc.xe) q.xe = pc.xe;
      if (pc.ta) q.ta = pc.ta;
      if (this.ccBlock) q.cc = this.ccBlock;
      q = cleanPara(q);
      // the paragraph mark inserted or deleted while Word tracked changes (on the last piece: the real mark; on another the break after it)
      const mr = i === ctx.pieces.length - 1 ? markRevOf : ctx.pieces[i + 1].rev;
      const num = i === lead && list && !cont && numId ? { id: numId, abs: this.nums.get(numId) ?? '', ilvl } : undefined;
      const indEl = num ? kid(pPr, 'ind') : null;
      this.out.push({ ps: q, runs: ownFormulaPos(pc.runs), mark: markStyle, style: i < lead ? 'Normal' : ours, contextual: !!p.contextual, bib, ...(mr ? { markRev: mr } : {}), ...(num ? { num, ind: styled ? indXml(p) : indEl ? elementXml(indEl).replaceAll(` xmlns:w="${W_NS}"`, '') : '' } : {}) });
    });
    this.pageNext = popped && 'pageBreak';
    sectionBreak();
  }

  /** A page (or column) break the paragraph before ended with, which starts this one's page. */
  private pageNext: 'pageBreak' | 'colBreak' | false = false;
  private takePage(): Pick<ParaStyle, 'pageBreak' | 'colBreak'> {
    const k = this.pageNext;
    this.pageNext = false;
    return k ? { [k]: true } : {};
  }

  /** Whether a table starts a page: Page Break Before on the first paragraph of its first cell, where Word takes it for the table (not a floating one). */
  private startsPage(tbl: Element): boolean {
    if (kid(kid(tbl, 'tblPr'), 'tblpPr')) return false;
    const row = this.rowsOf(tbl)[0], cell = row ? this.cellsOf(row)[0] : undefined;
    const first = kids(cell ?? null).find((c) => c.localName === 'p' || c.localName === 'tbl' || c.localName === 'sdt');
    return first?.localName === 'p' && !!this.paraProps(kid(first, 'pPr')).p.pageBreak;
  }

  /**
   * The tracked change of each row (deleted: 17.13.5.12; inserted: 17.13.5.16), and the table's own
   * when all its rows are deleted, or all inserted: a table here is deleted or inserted whole.
   */
  private rowRevs(rows: Element[]): { rows: (string | undefined)[]; table?: string } {
    const revs = rows.map((tr) => {
      const trPr = kid(tr, 'trPr'), gone = kid(trPr, 'del'), put = kid(trPr, 'ins'), el = gone ?? put;
      const who = (e: Element) => ({ author: this.a(e, 'author') ?? '', date: this.a(e, 'date') ?? '' });
      // (a row both inserted and deleted is a deleted one that was put in: Revision.over)
      return el ? revText({ kind: gone ? 'del' : 'ins', ...who(el), ...(gone && put ? { over: who(put) } : {}) }) : undefined;
    });
    // (with a row put in before it was deleted among them, the table's is a row's that was there: rejected, those come back, and the row
    // put in keeps its own change on its text, so that goes)
    const v = parseRev(revs.find((r) => r && !parseRev(r)?.over) ?? revs[0]);
    if (!v || !revs.every((r) => parseRev(r)?.kind === v.kind)) return { rows: revs };
    const move = v.kind === 'del' ? this.moving.from : this.moving.to;
    return { rows: revs, table: revText(move ? { ...v, move } : v) };
  }

  /** A cell of a table deleted or inserted whole: the text marked with the row's change (`rev`) is so with the table, and has no mark of its own. */
  private cellInRev(cell: TableCell, rev: string | undefined, table: string): TableCell {
    const v = parseRev(rev);
    if (!v) return cell;
    if (v.over && !parseRev(table)?.over) return { ...cell, runs: cell.runs.map((r) => { const x = parseRev(r.rev); return x?.over || (x && x.kind !== v.kind) ? r : { ...r, rev: rev! }; }) };
    const same = (r: TextRun) => { const x = parseRev(r.rev); return !!x && x.kind === v.kind && x.author === v.author && x.date === v.date && !x.over === !v.over; };
    return cell.runs.some(same) ? { ...cell, runs: rt.normalizeRuns(cell.runs.map((r) => { if (!same(r)) return r; const { rev: _r, ...rest } = r; return rest; })) } : cell;
  }

  /** Word's compatibility mode (settings.xml): 15 for Word 2013 and later, 12 for files that don't say. */
  private compatMode(): number {
    if (this.compat === null) {
      const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
      const set = path ? Array.from(this.pkg.xml(path)?.getElementsByTagNameNS('*', 'compatSetting') ?? []) : [];
      const mode = set.find((c) => c.getAttributeNS(this.W, 'name') === 'compatibilityMode' || c.getAttribute('w:name') === 'compatibilityMode');
      this.compat = Number(mode?.getAttributeNS(this.W, 'val') ?? mode?.getAttribute('w:val')) || 12;
    }
    return this.compat;
  }
  private compat: number | null = null;

  private takeBreak(): SectionBreak | undefined {
    const b = this.breakNext;
    this.breakNext = null;
    return b ?? undefined;
  }

  /** Line spacing as a multiple of single (Word's "exactly" and "at least" turned into the nearest multiple). */
  private lineOf(p: PProps, size: number): number | undefined {
    if (!p.line) return undefined;
    let m: number;
    if (p.line.rule === 'auto') m = p.line.v / 240;
    else {
      m = p.line.v / 20 / (SINGLE * size);
      if (p.line.rule === 'atLeast') m = Math.max(1, m);
    }
    m = round(Math.max(0.5, Math.min(5, m)));
    return m === 1 ? undefined : m;
  }

  /** The formatting of a run of text as this program keeps it (always with its font and size). */
  private runStyle(r: RProps): rt.RunStyle {
    const formula = !!r.formula;
    return rt.cleanStyle({
      font: r.font ?? WORD_FONT, size: r.size ?? WORD_SIZE, bold: r.bold, italic: r.italic, underline: r.underline,
      ukind: r.underline ? r.ukind : undefined, ucolor: r.underline ? r.ucolor : undefined,
      strike: r.strike, dstrike: r.strike && r.dstrike ? true : undefined, smallCaps: r.smallCaps, allCaps: r.allCaps, cstyle: r.cstyle,
      spacing: r.spacing, noKern: noKernOf(r), kernAt: r.kern && r.kern > 1 ? r.kern : undefined, noFill: r.noFill, transparency: r.transparency, outline: r.outline, outlineW: r.outlineW, shadow: r.shadow, wfx: r.wfx, wrx: withFillColor(r),
      lang: r.lang && r.lang.toLowerCase() !== (this.docDefaults.r.lang ?? 'en-US').toLowerCase() ? r.lang : undefined, noProof: r.noProof, raise: r.raise || undefined,
      color: r.color ?? undefined, highlight: r.highlight ?? undefined, formula: formula || undefined,
      // (in formula style too: a run's own subscript or superscript is kept where formula style
      // wouldn't put the text there, an isotope's mass or a charge's number raised by hand; see
      // ownFormulaPos, which takes it off again where formula style does the same; coordinators #224)
      sub: r.pos === 'sub' || undefined, sup: r.pos === 'sup' || undefined,
    });
  }

  private piece(ctx: Ctx): Piece {
    return ctx.pieces[ctx.pieces.length - 1];
  }

  /** Inside a field's instruction, or the result of a caption number or reference (which are worked out here). */
  private swallowing(skipTop = false): boolean {
    const top = this.fields[this.fields.length - 1];
    return !!top && ((!skipTop && (top.phase === 'instr' || top.swallow)) || !!top.around?.swallowed);
  }

  /** Open a field inside those open now. What it is inside is kept with it, as only the field opened last changes: a file can leave tens of thousands of them open. */
  private openField(f: Field): void {
    if (this.fields.length) f.around = { swallowed: this.swallowing(), toc: this.nearest((x) => x.tocId !== undefined, 'toc'), contents: this.nearest((x) => !!x.toc, 'contents'), list: this.nearest((x) => !!x.list, 'list') };
    this.fields.push(f);
  }

  /** The innermost open field that is one of these. */
  private nearest(is: (f: Field) => boolean, kind: 'toc' | 'contents' | 'list'): Field | undefined {
    const top = this.fields[this.fields.length - 1];
    return top && (is(top) ? top : top.around?.[kind]);
  }

  /** The open tables of contents whose lines are gathered, the innermost first. */
  private listed(): Field[] {
    const out: Field[] = [];
    for (let f = this.nearest((x) => !!x.list, 'list'); f; f = f.around?.list) out.push(f);
    return out;
  }

  /** Whether text read now is deleted text (Word's w:del or w:moveFrom while it tracked changes). */
  private revDeleted(): boolean {
    return this.rev !== undefined && parseRev(this.rev)?.kind === 'del';
  }

  private emitText(ctx: Ctx, text: string, r: RProps): void {
    if (!text) return;
    const top = this.fields[this.fields.length - 1];
    // (text deleted while Word tracked changes is no longer part of a field's result: it keeps its
    // mark in the text, but the result kept for the field is what Word shows once changes are accepted)
    // (a field deleted whole keeps its result, so rejecting the deletion brings it back as it was)
    const shown = !r.hidden && (!!top?.gone || !this.revDeleted());
    if (shown && top?.cite !== undefined && top.phase === 'result') top.text += text;
    let props = r;
    if (r.font && /^symbol$/i.test(r.font)) {
      // text in the Symbol font: the Greek letters and signs it shows
      const plain = text.replace(/[\uF000-\uF0FF]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xf000));
      text = rt.fromSymbolFont(plain);
      props = { ...r, font: ctx.base.font };
    }
    if (shown && (top?.ref || top?.form !== undefined || top?.kept !== undefined || top?.ours !== undefined) && top.phase === 'result') top.text += text;
    // (a caption number kept as Word had it, its result in hidden text: the number it cached is kept, and it stays hidden)
    // (hidden text is gathered apart, and is the number's only if no shown text comes with it: Word shows the shown text alone; text deleted while Word
    // tracked changes is not in it, and a result of nothing but such text is an empty one; spaces shown beside hidden text do not unhide it)
    if (top?.kept !== undefined && top.phase === 'result' && this.objects[top.kept]?.kind === 'seq') {
      if (r.hidden) { if (top.gone || !this.revDeleted()) { top.hidSeen = true; top.hidText = (top.hidText ?? '') + text; } }
      else if (shown && /\S/.test(text)) top.visSeen = true;
    }
    if (this.swallowing()) {
      if (shown) for (const { list } of this.listed()) if (list) { list.lines[list.lines.length - 1] += text; if (text.trim()) { list.styled ||= this.tocLevel() > 0; list.deep ||= this.tocLevel() > 3; } }
      this.tocLook(text, r, ctx.base);
      return;
    }
    this.endSeq = null;
    // (hidden text in a manager's bibliography being gathered is left out, as before)
    if (r.hidden) { if (!this.capture) this.hiddenText(ctx, text, props); return; }
    const run: TextRun = { ...this.runStyle(props), ...(this.rev ? { rev: this.rev } : {}), ...(this.fmt ? { fmt: this.fmt } : {}), ...this.cmtMark(ctx), ...(this.link ? { link: this.link } : {}), ...this.ccMark(ctx), text };
    if (this.capture) { this.capture.paras[this.capture.paras.length - 1]?.push(run); return; }
    this.piece(ctx).runs.push(run);
  }

  /** The hidden text met last (its object and look), which hidden text right after it joins. */
  private lastHidden: { id: number; key: string } | null = null;

  /**
   * Hidden text (Word's Hidden font setting, w:vanish): not shown here, but kept in the text as
   * a field of its own that shows nothing, so saving writes it back as hidden text.
   */
  private hiddenText(ctx: Ctx, text: string, r: RProps): void {
    if (ctx.cell) { this.warn('hiddenCells'); return; }
    const key = JSON.stringify([this.runStyle(r), this.rev, this.fmt, this.link, this.ccRun, [...this.cmtOpen]]);
    const runs = this.piece(ctx).runs;
    const last = runs[runs.length - 1];
    const prev = this.lastHidden && last?.obj === this.lastHidden.id && this.lastHidden.key === key ? this.objects[last.obj] : undefined;
    if (prev?.kind === 'field' && prev.code === 'hidden') { prev.text = (prev.text ?? '') + text; return; }
    const id = this.emitObject(ctx, { kind: 'field', code: 'hidden', text }, r, true);
    this.lastHidden = id === null ? null : { id, key };
    this.warn('hidden');
  }

  /** Where a Word link goes: a web page or file (through the part's relationships), or a bookmark here. */
  private hyperlinkOf(el: Element): string | undefined {
    const anchor = this.a(el, 'anchor');
    const id = rAttr(el, 'id');
    const rel = id ? this.partRels().get(id) : undefined;
    if (rel) return linkFromTarget(rel.target, anchor ?? '');
    return anchor ? `#${anchor}` : undefined;
  }

  // ---------------------------------------------------------------- comments

  private cmtMark(ctx: Ctx): { cmt?: string } {
    if (ctx.cell || !this.cmtOpen.size) return {};
    for (const id of this.cmtOpen) this.cmtCarried.add(id);
    return { cmt: cmtString(this.cmtOpen) };
  }

  private cmtMeet(id: number): void {
    if (this.cmtMet.has(id)) return;
    this.cmtMet.add(id);
    this.cmtMetList.push(id);
  }

  private cmtRange(el: Element): void {
    const id = Number(this.a(el, 'id'));
    if (!Number.isInteger(id) || id < 0) return;
    if (el.localName === 'commentRangeStart') { this.cmtOpen.add(id); this.cmtMeet(id); } else if (!this.cmtOpen.delete(id)) this.cmtEnds?.add(id);
  }
  /** Whether an element is in a branch of a choice of contents that isn't the one read (alternate); `read`: the branches of those met so far. */
  private unread(e: Element, read: Map<Element, Element | null>): boolean {
    for (let el = e, up = e.parentElement; up; el = up, up = up.parentElement) {
      if (up.localName !== 'AlternateContent') continue;
      if (!read.has(up)) read.set(up, this.alternate(up));
      if (read.get(up) !== el) return true;
    }
    return false;
  }
  /** Whether the text after `at` ends a comment: one that never ends, or only before it or in a part not read (mc:AlternateContent), does not go on to the end of the document. */
  private endsAfter(id: number, at: Element): boolean {
    const doc = at.ownerDocument;
    if (this.cmtEnded?.doc !== doc) {
      // (the last end of each)
      const ends = new Map<number, Element>(), read = new Map<Element, Element | null>();
      for (const e of Array.from(doc.getElementsByTagNameNS(this.W, 'commentRangeEnd'))) if (!this.unread(e, read)) ends.set(Number(this.a(e, 'id')), e);
      this.cmtEnded = { doc, ends };
    }
    const end = this.cmtEnded.ends.get(id);
    return !!end && !at.contains(end) && (at.compareDocumentPosition(end) & at.DOCUMENT_POSITION_FOLLOWING) !== 0;
  }
  private cmtEnded: { doc: Document; ends: Map<number, Element> } | null = null;
  /** While a text box's text is read: the comments that end in it and began before it. */
  private cmtEnds: Set<number> | null = null;

  /**
   * Comments met while reading a table's cells, a text box's or a note's text, which keep no marks of their own
   * here: put on the table's, the box's or the note's character in the text (`runs`, its last object run). `before`: how many were met before it.
   */
  private cmtOnObject(before: number, runs: TextRun[], carried: number[] = []): void {
    const met = this.cmtMetList.slice(before);
    const inside = [...met, ...carried];
    if (!inside.length) return;
    let i = runs.length - 1;
    while (i >= 0 && runs[i].obj === undefined) i--;
    if (i < 0) return;
    runs[i] = { ...runs[i], cmt: cmtString([...new Set([...cmtIds(runs[i].cmt), ...inside])]) };
    // (a point inside is an ordinary comment on the whole object now, not a point beside it)
    for (const id of inside) { this.cmtCarried.add(id); this.cmtSide.delete(id); }
    if (met.length) this.warn('cmtWhole');
    if (carried.length) this.warn('cmtMoved');
  }

  /**
   * A comment's mark in the text (Word's commentReference). One whose range held no text, Word's
   * comment on a point, goes on the character before the point; with none before it in the
   * paragraph's line (at its start, after a line or page break, in an empty paragraph), it waits
   * for the paragraph's end and goes on the character after it there (cmtSettle).
   */
  private cmtPoint(el: Element, ctx: Ctx): void {
    const id = Number(this.a(el, 'id'));
    if (!Number.isInteger(id) || id < 0 || this.cmtCarried.has(id)) return;
    this.cmtMeet(id);
    // (in a table cell: the comment goes on the whole table)
    if (ctx.cell) { this.cmtCarried.add(id); return; }
    const runs = this.piece(ctx).runs;
    const last = runs[runs.length - 1];
    // (a reference inside its own range, before the range's text: that text, still to come, takes
    // it, so nothing before the reference is marked; cmtSettle checks at the paragraph's end)
    if (!this.cmtOpen.has(id) && last?.text) {
      this.cmtOn(runs, runs.length - 1, [id], false, ctx);
      return;
    }
    (ctx.pend ??= []).push({ id, piece: this.piece(ctx), at: runs.length });
  }

  /**
   * Mark run `i`'s last character (or its first) with comments `ids`, as points after (before) it.
   * Points still waiting in `ctx` (cmtSettle) after the run split here move along with it.
   */
  private cmtOn(runs: TextRun[], i: number, ids: number[], first: boolean, ctx?: Ctx): void {
    const r = runs[i];
    // (the character whole: an emoji or other character past U+FFFF is two code units)
    const t = r.text;
    const n = first
      ? (/^[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(t) ? 2 : 1)
      : (/[\uDC00-\uDFFF]$/.test(t) && /[\uD800-\uDBFF]/.test(t.charAt(t.length - 2)) ? 2 : 1);
    const one = { ...r, text: first ? t.slice(0, n) : t.slice(-n), cmt: this.cmtWith(r, ids) };
    this.cmtTop.set(one, ids.reduce<[number, number]>(([lo, hi], id) => [Math.min(lo, id), Math.max(hi, id)], this.cmtTop.get(r) ?? [Infinity, -1]));
    const rest = first ? t.slice(n) : t.slice(0, -n);
    const parts = !rest ? [one] : first ? [one, { ...r, text: rest }] : [{ ...r, text: rest }, one];
    runs[i] = parts[0];
    if (parts.length > 1) runs.splice(i + 1, 0, parts[1]);
    if (parts.length > 1) for (const e of ctx?.pend ?? []) if (e.piece.runs === runs && e.at > i) e.at += parts.length - 1;
    for (const id of ids) { this.cmtCarried.add(id); this.cmtSide.set(id, first ? 'before' : 'after'); }
    // (hidden text after it is not joined to this run's: the point stays where it is)
    this.lastHidden = null;
  }

  /** The lowest and highest comment ids on a run marked by cmtOn. */
  private cmtTop = new WeakMap<TextRun, [number, number]>();
  /** A run's comments with `ids` too. One higher or lower than all of them is put at that end: thousands on the same words would else each go through all those before. */
  private cmtWith(r: TextRun, ids: number[]): string | undefined {
    let ends = this.cmtTop.get(r);
    if (!ends) this.cmtTop.set(r, ends = cmtIds(r.cmt).reduce<[number, number]>(([lo, hi], id) => [Math.min(lo, id), Math.max(hi, id)], [Infinity, -1]));
    if (ids.length === 1 && r.cmt && ids[0] > ends[1]) return `${r.cmt},${ids[0]}`;
    if (ids.length === 1 && r.cmt && ids[0] < ends[0]) return `${ids[0]},${r.cmt}`;
    return cmtString([...cmtIds(r.cmt), ...ids]);
  }

  /** Word's comments on a point, kept as a point (on which side of their one marked character it is). */
  private cmtSide = new Map<number, 'before' | 'after'>();
  /** Comments on a point in an empty paragraph with no text before it in the file: for the next paragraph's first character. */
  private cmtNext: number[] = [];

  /**
   * At a paragraph's end: the comments on a point that had no character before them in their line
   * go on the first character after the point in the paragraph, else the last one before it (in an
   * earlier line of it), else the last character of the text before (cmtBefore), else the next
   * paragraph's first. Never dropped while there is text to put them on. Done in one sweep from the
   * paragraph's end, so many points cost no more than the paragraph's length.
   */
  private cmtSettle(ctx: Ctx): void {
    const pend = ctx.pend ?? [];
    ctx.pend = undefined;
    // (marked by its own range's text after all, or a range that goes on into the next paragraph)
    const live = pend.filter((e) => !this.cmtCarried.has(e.id) && !this.cmtOpen.has(e.id));
    if (!live.length) return;
    const where = new Map(ctx.pieces.map((pc, k) => [pc, k]));
    const todo = live.map((e) => ({ ...e, p: where.get(e.piece) ?? 0 })).sort((a, b) => b.p - a.p || b.at - a.at);
    // the sweep, from the end: (p, i) is the next run to look at, below it; `next` the nearest text
    // at or after it. Nothing is marked until the sweep is done, each run once with all its comments.
    let p = ctx.pieces.length - 1, i = p >= 0 ? ctx.pieces[p].runs.length : 0;
    let next: { p: number; i: number; ids: number[] } | null = null;
    const ahead: { p: number; i: number; ids: number[] }[] = [], back: number[] = [];
    let moved = false;
    for (const e of todo) {
      const at = Math.min(e.at, ctx.pieces[e.p]?.runs.length ?? 0);
      while (p > e.p || (p === e.p && i > at)) {
        if (i > 0) { i--; if (ctx.pieces[p].runs[i].text) ahead.push(next = { p, i, ids: [] }); } else { p--; i = p >= 0 ? ctx.pieces[p].runs.length : 0; }
      }
      if (next) next.ids.push(e.id); else back.push(e.id);
      if (e.moved) moved = true;
    }
    // no text after these: on the paragraph's last text, else the text before it (an empty paragraph)
    if (back.length) {
      let runs: TextRun[] | undefined, j = -1;
      for (let q = ctx.pieces.length - 1; q >= 0 && j < 0; q--) {
        runs = ctx.pieces[q].runs;
        for (j = runs.length - 1; j >= 0 && !runs[j].text; j--);
      }
      if (j < 0) { moved = true; runs = this.cmtBefore(); j = runs ? runs.map((r) => !!r.text).lastIndexOf(true) : -1; }
      if (runs && j >= 0) this.cmtOn(runs, j, back, false);
      // (no text anywhere before either: for the next paragraph's first character, warned there)
      else { for (const b of back) this.cmtNext.push(b); moved = false; }
    }
    // (from the end, so marking one never moves another; the first character stays where it was)
    for (const t of ahead) if (t.ids.length) this.cmtOn(ctx.pieces[t.p].runs, t.i, t.ids, true);
    if (moved) this.warn('cmtMoved');
  }

  /** Where the last text before this point was, among the paragraphs read (`this.out`), found once. */
  private cmtLast: { out: OutPara[]; len: number; at: number } | null = null;

  /** The runs of the last paragraph read that has text (an object's character counts), if any. */
  private cmtBefore(): TextRun[] | undefined {
    const out = this.out, c = this.cmtLast;
    const stop = c && c.out === out && c.len <= out.length && (c.at < 0 || out[c.at]?.runs.some((r) => r.text)) ? c.len : 0;
    let at = -1;
    for (let k = out.length - 1; k >= stop && at < 0; k--) if (out[k].runs.some((r) => r.text)) at = k;
    if (at < 0 && stop > 0) at = c!.at;
    this.cmtLast = { out, len: out.length, at };
    return at >= 0 ? out[at].runs : undefined;
  }

  /**
   * Word's comments (comments.xml), with Word 2013's replies and Resolved marks
   * (commentsExtended.xml). Replies become their comment's replies here.
   */
  private readComments(): { comments: Record<number, CommentThread>; replies: Set<number> } | null {
    const path = this.pkg.relOfType(this.main, DOCX_REL.comments);
    const root = this.optionalXml(path, 'damagedComments')?.documentElement ?? null;
    if (!root) return null;
    const notes = new Map<number, CommentNote & { para: string }>();
    for (const c of kids(root, 'comment')) {
      const id = Number(this.a(c, 'id'));
      if (!Number.isInteger(id) || id < 0) continue;
      const paras = this.commentPieces(c, 'p');
      const texts = paras.map((p) => this.commentPieces(p).map((r) => this.commentWords(r)).join(''));
      const text = texts.join('\n');
      const last = paras[paras.length - 1];
      const kept = this.commentParas(c, path!);
      const runs = this.commentRuns(paras, text);
      // (the initials Word shows on it, as written: Word makes them only when the comment is made)
      const ini = this.a(c, 'initials');
      // (each paragraph's own text too, so the paragraphs left as they were keep their looks when another is changed)
      const word = { ...(kept ? { paras: kept.paras, text, ...(texts.length === kept.paras.length ? { texts } : {}), ...(runs ? { runs } : {}), ...(kept.links.length ? { links: kept.links } : {}) } : {}), ...(ini ? { initials: ini } : {}) };
      notes.set(id, { author: this.a(c, 'author') ?? '', date: fromWordDate(this.a(c, 'date') ?? ''), text, para: last?.getAttributeNS(W14_NS, 'paraId') ?? '', ...(runs ? { runs } : {}), ...(Object.keys(word).length ? { word } : {}) });
    }
    // Word 365 keeps each comment's time in UTC too, by a lasting id found from its paragraph id
    const part = (rel: string) => this.optionalXml(this.pkg.relOfType(this.main, rel), 'damagedCommentTimes')?.documentElement ?? null;
    const durable = new Map<string, string>(), utc = new Map<string, string>();
    for (const e of [...(part(DOCX_REL.commentsIds)?.getElementsByTagNameNS(W16CID_NS, 'commentId') ?? [])]) durable.set(e.getAttributeNS(W16CID_NS, 'paraId') ?? '', e.getAttributeNS(W16CID_NS, 'durableId') ?? '');
    for (const e of [...(part(DOCX_REL.commentsExtensible)?.getElementsByTagNameNS(W16CEX_NS, 'commentExtensible') ?? [])]) utc.set(e.getAttributeNS(W16CEX_NS, 'durableId') ?? '', e.getAttributeNS(W16CEX_NS, 'dateUtc') ?? '');
    for (const n of notes.values()) {
      const at = new Date(utc.get(durable.get(n.para) ?? '') ?? '');
      if (!isNaN(at.getTime())) n.date = at.toISOString();
      // (its lasting id, which Word keeps from save to save)
      const did = durable.get(n.para);
      if (did && /^[0-9A-F]{8}$/i.test(did)) n.word = { ...n.word, id: did };
    }
    // which comment each reply answers, and which are resolved
    const parent = new Map<string, string>(), done = new Set<string>();
    const exPath = this.pkg.relOfType(this.main, DOCX_REL.commentsExtended);
    const ex = this.optionalXml(exPath, 'damagedComments')?.documentElement ?? null;
    for (const e of ex ? [...ex.getElementsByTagNameNS(W15_NS, 'commentEx')] : []) {
      const pid = e.getAttributeNS(W15_NS, 'paraId') ?? '';
      const up = e.getAttributeNS(W15_NS, 'paraIdParent');
      if (up) parent.set(pid, up);
      if (/^(1|true)$/i.test(e.getAttributeNS(W15_NS, 'done') ?? '')) done.add(pid);
    }
    const byPara = new Map<string, number>();
    for (const [id, n] of notes) if (n.para) byPara.set(n.para, id);
    const comments: Record<number, CommentThread> = {};
    const replies = new Set<number>();
    for (const [id, n] of notes) {
      if (n.para && parent.has(n.para) && byPara.has(parent.get(n.para)!)) { replies.add(id); continue; }
      comments[id] = { author: n.author, date: n.date, text: n.text, ...(n.runs ? { runs: n.runs } : {}), ...(n.word ? { word: n.word } : {}), ...(done.has(n.para) ? { done: true } : {}) };
    }
    for (const id of [...notes.keys()].sort((a, b) => a - b)) {
      if (!replies.has(id)) continue;
      const n = notes.get(id)!;
      // (a reply to a reply belongs to the comment at the top)
      let top = byPara.get(parent.get(n.para)!)!;
      for (let k = 0; replies.has(top) && k < 50; k++) top = byPara.get(parent.get(notes.get(top)!.para)!)!;
      const c = comments[top];
      if (c) (c.replies ??= []).push({ author: n.author, date: n.date, text: n.text, ...(n.runs ? { runs: n.runs } : {}), ...(n.word ? { word: n.word } : {}) });
    }
    return { comments, replies };
  }

  /** The runs of a comment's paragraph (or a comment's paragraphs, those of a text box in one after it): of what is written in two ways the one shown, and none deleted or moved away with Track Changes on. */
  private commentPieces(p: Element, name: 'r' | 'p' = 'r'): Element[] {
    const out: Element[] = [], stack: Element[] = [];
    pushReversed(stack, kids(p));
    // bounded: each element once
    while (stack.length) {
      const e = stack.pop()!;
      const found = e.localName === name && e.namespaceURI === this.W;
      if (found) out.push(e);
      if (found && name === 'r') continue;
      if (e.localName !== 'del' && e.localName !== 'moveFrom') pushReversed(stack, kids(e.localName === 'AlternateContent' ? this.alternate(e) : e));
    }
    return out;
  }

  /** What a run of a comment says: its text, and the symbols put in it (Insert > Symbol) that are letters or signs in any font (a comment has no font of its own here). */
  private commentWords(r: Element): string {
    let out = '';
    const stack: Element[] = [];
    pushReversed(stack, kids(r));
    // bounded: each element once
    while (stack.length) {
      const e = stack.pop()!;
      // (an emoji, which Word writes in two ways, one for older versions)
      if (e.localName === 'AlternateContent') { pushReversed(stack, kids(this.alternate(e))); continue; }
      if (e.localName !== 'sym') { out += runChar(e); continue; }
      const s = this.symbol(e);
      if (s && !/[\ue000-\uf8ff]/.test(s.text)) out += s.text;
    }
    return out;
  }

  /**
   * A comment's words with their looks (bold, italic, underline, strikethrough, sub- and
   * superscript), its paragraphs on lines of their own; null when none has a look (or the pieces
   * don't say what its text says).
   */
  private commentRuns(paras: Element[], text: string): NoteRun[] | null {
    const W = this.W;
    const on = (e: Element | null) => !!e && !/^(0|false|off|none)$/.test(e.getAttributeNS(W, 'val') ?? '');
    const out: NoteRun[] = [];
    paras.forEach((p, i) => {
      if (i) out.push({ text: '\n' });
      for (const r of this.commentPieces(p)) {
        const pr = kid(r, 'rPr');
        const pos = kid(pr, 'vertAlign')?.getAttributeNS(W, 'val');
        const look: Omit<NoteRun, 'text'> = { bold: on(kid(pr, 'b')), italic: on(kid(pr, 'i')), underline: on(kid(pr, 'u')), strike: on(kid(pr, 'strike')), sub: pos === 'subscript', sup: pos === 'superscript' };
        const t = this.commentWords(r);
        if (t) out.push({ ...look, text: t });
      }
    });
    return out.map((r) => r.text).join('') === text ? cleanNoteRuns(out) : null;
  }

  /**
   * A comment's paragraphs as Word wrote them (bold, italics, subscripts, links in it), less their
   * paragraph ids (given afresh on saving), with the address of each link to a web page or file
   * (its r:id written "link:0", "link:1"... for the comments part's relationship made on saving).
   * Null when its text has no formatting or links, or it holds more than paragraphs, or anything
   * else that goes through the comments part's relationships (a picture).
   */
  private commentParas(c: Element, part: string): { paras: string[]; links: string[] } | null {
    const blocks = kids(c);
    if (!blocks.length || blocks.some((b) => b.localName !== 'p' || b.namespaceURI !== W_NS || b.prefix !== 'w')) return null;
    // (only when its text has formatting, symbols or links: plain text is written as it is)
    const looks = c.getElementsByTagNameNS(W_NS, 'sym').length > 0 || Array.from(c.getElementsByTagNameNS(W_NS, 'r')).some((r) => kid(r, 't') && kids(kid(r, 'rPr')).some((k) => k.localName !== 'rStyle'));
    if (!looks && !c.getElementsByTagNameNS(W_NS, 'hyperlink').length) return null;
    const out: string[] = [], links: string[] = [];
    const rels = this.partRels(part);
    for (const b of blocks) {
      const q = b.cloneNode(true) as Element;
      q.removeAttributeNS(W14_NS, 'paraId');
      q.removeAttributeNS(W14_NS, 'textId');
      // (a run style put straight in the paragraph's properties, as some programs write it against the standard, left out)
      for (const st of kids(kid(q, 'pPr'), 'rStyle')) st.parentNode?.removeChild(st);
      // (the relationships' prefix declared here, so links are written with it: the part declares it again)
      q.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:r', NS.r);
      for (const el of [q, ...Array.from(q.getElementsByTagName('*'))]) {
        for (const at of Array.from(el.attributes)) {
          if (at.namespaceURI !== NS.r) continue;
          const rel = el.localName === 'hyperlink' && el.namespaceURI === W_NS && at.localName === 'id' ? rels.get(at.value) : undefined;
          if (!rel?.external || rel.type !== REL.hyperlink) return null;
          el.setAttributeNS(NS.r, at.name, `link:${links.length}`);
          links.push(rel.target);
        }
      }
      const x = elementXml(q).replaceAll(` xmlns:w="${W_NS}"`, '').replaceAll(` xmlns:r="${NS.r}"`, '');
      if (x.includes(NS.r) || !x.startsWith('<w:p')) return null;
      out.push(x);
    }
    return { paras: out, links };
  }

  private emitObject(ctx: Ctx, o: DocObject, r: RProps, keepPos = false): number | null {
    if (ctx.cell) { if (o.kind !== 'seq' && o.kind !== 'ref') this.warn('cellObjects'); return null; }
    this.endSeq = null;
    const id = this.nextId++;
    // the first drawing in a Chem4Word content control is its structure: linked to the CML, to write afresh if changed here
    if (o.kind === 'drawing' && this.c4w && !this.c4w.done) {
      o = { ...o, c4w: { guid: this.c4w.guid, sig: shownSig(o) } };
      this.c4w.done = true;
    }
    this.objects[id] = o;
    // a structure flipped in Word (on its own, or with a group) is shown mirrored: said where it shows a configuration, as the PowerPoint reader says it
    if (o.kind === 'drawing' && !!o.flipH !== !!o.flipV && !this.warnings.has(WARN.mirrored)) {
      const d = new Doc();
      d.restoreContents(o.contents);
      if (chiralShown(d)) this.warn('mirrored');
    }
    const { formula: _f, sub, sup, ...style } = this.runStyle(r);
    // a citation, a field kept as Word had it, a page or caption number and a reference keep their sub- or superscript
    this.piece(ctx).runs.push({ ...style, ...(keepPos || o.kind === 'ref' || o.kind === 'seq' || o.kind === 'field' ? rt.cleanStyle({ sub, sup }) : {}), ...(this.rev ? { rev: this.rev } : {}), ...this.cmtMark(ctx), ...(this.link ? { link: this.link } : {}), ...this.ccMark(ctx), obj: id, text: OBJECT_CHAR });
    return id;
  }

  /** The content control round the text being read, for its runs (drawn tables' cells too, #758). */
  private ccMark(_ctx: Ctx): { cc?: string } {
    return this.ccRun ? { cc: this.ccRun } : {};
  }

  private pageBreak(ctx: Ctx, column = false): void {
    this.endSeq = null;
    if (ctx.cell) return;
    const pc = this.piece(ctx);
    if (!pc.runs.length && !pc.soft && !pc.colBreak && !pc.pageBreak) { if (column) pc.colBreak = true; else pc.pageBreak = true; }
    // (after text: the rest of the paragraph carries on after the break, on the next page, as
    // after a line break, and is saved back in the same Word paragraph; a second break straight
    // after the first: the page or column between them is empty)
    else ctx.pieces.push({ runs: [], pageBreak: !column, soft: pc.runs.length > 0, colBreak: column || undefined, ...(this.rev ? { rev: this.rev } : {}) });
  }

  private lineBreak(ctx: Ctx): void {
    this.endSeq = null;
    if (ctx.cell) { this.piece(ctx).runs.push({ ...this.runStyle(ctx.base), ...(this.rev ? { rev: this.rev } : {}), text: '\n' }); return; }
    ctx.pieces.push({ runs: [], pageBreak: false, soft: true, ...(this.rev ? { rev: this.rev } : {}) });
  }

  /** What sits in a paragraph: runs and the things round them. */
  private inline(els: Element[], ctx: Ctx): void {
    if (this.readDepth >= MAX_READ_NESTING) { this.warn('deepText'); this.plainRuns(els, ctx); return; }
    this.readDepth++;
    try { this.inlineAt(els, ctx); } finally { this.readDepth--; }
  }

  /**
   * Text nested past MAX_READ_NESTING, found without calling itself: the text, tabs and line breaks
   * of each run in it, in the run's own look (`look` for run content outside a run, a run's choice
   * of contents). Deleted text (w:del, w:moveFrom, w:delText) is left out; of a choice of contents
   * only the branch read anyway (alternate) is read. Pictures, text boxes, symbols and footnote marks
   * are not read; a field's begin, code, separator and end are, as runKids reads them, so a field
   * begun outside ends here (what it shows is read as plain text, and line breaks in what it
   * swallows are left out, as runKids leaves them).
   */
  private plainRuns(els: Element[], ctx: Ctx, look?: RProps): void {
    const stack: [Element, RProps | undefined][] = [];
    const push = (list: Element[], r: RProps | undefined) => { for (let i = list.length - 1; i >= 0; i--) stack.push([list[i], r]); };
    push(els, look);
    while (stack.length) {
      const [e, r] = stack.pop()!;
      switch (e.localName) {
        case 'del': case 'moveFrom': break;
        case 'AlternateContent': push(kids(this.alternate(e)), r); break;
        case 'r': push(kids(e), mergeR(ctx.base, this.readRPr(kid(e, 'rPr')))); break;
        case 't': if (r) this.emitText(ctx, e.textContent ?? '', r); break;
        case 'tab': if (r) this.emitText(ctx, '\t', r); break;
        case 'br': case 'cr': if (r && !this.swallowing()) this.lineBreak(ctx); break;
        case 'fldChar': if (r) this.fieldChar(e, r, ctx); break;
        case 'commentRangeStart': case 'commentRangeEnd': this.cmtRange(e); break;
        case 'instrText': case 'delInstrText': if (r) { const top = this.fields[this.fields.length - 1]; if (top?.phase === 'instr') this.toCode(top, e.textContent ?? '', r); } break;
        // (inside a run only its text is read; outside one, whatever holds runs is gone into)
        default: if (!r) push(kids(e), r);
      }
    }
  }

  private inlineAt(els: Element[], ctx: Ctx): void {
    for (const el of els) {
      switch (el.localName) {
        case 'r': this.run(el, ctx); break;
        case 'hyperlink': {
          const before = this.link;
          this.link = this.hyperlinkOf(el) ?? before;
          this.inline(kids(el), ctx);
          this.link = before;
          break;
        }
        case 'fldSimple': this.simpleField(el, ctx); break;
        case 'smartTag': case 'customXml': case 'dir': case 'bdo': this.inline(kids(el), ctx); break;
        case 'sdt': {
          // a Mendeley Cite citation: its content control's tag holds the citation
          const m = !ctx.cell && !this.isChunk && !this.swallowing() ? readMendeleyTag(this.sdtTag(el)) : null;
          const mid = m ? this.managedCite(m, ctx, mergeR(ctx.base, this.readRPr(kid(kid(el, 'sdtContent'), 'r', 'rPr')))) : null;
          if (mid !== null) {
            if (this.keepBib) this.keepCite(mid, runsText(kid(el, 'sdtContent')));
            break;
          }
          // another program's content control round text (Chem4Word's structure, a form field): kept round it
          const before = this.ccRun, c4w = this.c4w;
          this.ccRun = this.control(el);
          const guid = this.c4wGuid(el);
          if (guid) this.c4w = { guid, done: false };
          this.inline(kids(kid(el, 'sdtContent')), ctx);
          this.ccRun = before;
          this.c4w = c4w;
          break;
        }
        // tracked changes: the text keeps its mark, to be accepted or rejected here or in Word
        case 'ins': case 'moveTo': case 'del': case 'moveFrom': {
          const before = this.rev;
          const kind = el.localName === 'ins' || el.localName === 'moveTo' ? 'ins' : 'del';
          // moved text keeps its move's name, so its two ends stay one move
          const move = el.localName === 'moveFrom' ? this.moving.from : el.localName === 'moveTo' ? this.moving.to : undefined;
          // (deleted text that was itself put in: rejecting every change takes it away too)
          const put = kind === 'del' ? parseRev(before) : null;
          this.rev = revText({ kind, author: this.a(el, 'author') ?? '', date: this.a(el, 'date') ?? '', ...(move ? { move } : {}), ...(put?.kind === 'ins' ? { over: { author: put.author, date: put.date } } : {}) });
          this.inline(kids(el), ctx);
          this.rev = before;
          break;
        }
        case 'bookmarkStart': this.markStart(el); break;
        case 'bookmarkEnd': this.markEnd(el); break;
        case 'moveFromRangeStart': case 'moveToRangeStart': case 'moveFromRangeEnd': case 'moveToRangeEnd': this.moveRange(el); break;
        case 'commentRangeStart': case 'commentRangeEnd': this.cmtRange(el); break;
        case 'oMath': case 'oMathPara': this.math(el, ctx); break;
        case 'AlternateContent': this.inline(kids(this.alternate(el)), ctx); break;
      }
    }
  }

  /** A Word equation: kept as an equation (its LaTeX), or as its text in a table cell. */
  private math(el: Element, ctx: Ctx): void {
    if (this.swallowing()) return;
    // tracked changes inside the equation (Word marks each changed math run, m:r, with w:ins or
    // w:del in its w:rPr, and a structure, a fraction or a root, in its m:ctrlPr): kept as the
    // equation before them, deleted, and after them, inserted, so accepting or rejecting gives the
    // one or the other (coordinators #224)
    // (a structure marked so is there, or not, with all it holds; one Word marks inserted and
    // then deleted, w:del inside the w:ins, is in neither, as a run marked both is)
    const ins: Element[] = [], del: Element[] = [];
    const gone = { ins: new Set<Element>(), del: new Set<Element>() };
    for (const kind of ['ins', 'del'] as const) {
      for (const m of Array.from(el.getElementsByTagNameNS(this.W, kind))) {
        const pr = m.parentNode as Element | null, r = pr?.parentNode as Element | null;
        const what = mathStructureOf(m) ?? (pr?.localName === 'rPr' && r?.localName === 'r' ? r : null);
        if (!what) continue;
        gone[kind].add(what);
        (kind === 'ins' ? ins : del).push(m);
      }
    }
    const without = (drop: Set<Element>): Element => {
      if (!drop.size) return el;
      const copy = el.cloneNode(true) as Element;
      // (each run and structure to go found in its copy in one walk of both, in the same order)
      const all = elementsIn(el), copies = elementsIn(copy);
      const going = copies.filter((_, k) => drop.has(all[k]));
      for (const c of going) c.parentNode?.removeChild(c);
      // a fraction, script, root or other structure left with no text of its own goes too, so an
      // equation inserted whole has no empty "before" (innermost first: reverse document order)
      for (const s of elementsIn(copy).reverse()) {
        if (STRUCTURES.has(s.localName) && !Array.from(s.getElementsByTagNameNS('*', 't')).some((t) => t.textContent)) s.parentNode?.removeChild(s);
      }
      return copy;
    };
    const after = without(gone.del), afterTex = ommlToTex(after);
    const before = ins.length || del.length ? without(gone.ins) : after;
    const tex = afterTex, was = before === after ? afterTex : ommlToTex(before);
    // (all of it put in by one person and then deleted by another: there until either is decided)
    const both = !tex && !was && !ctx.cell && [...gone.del].some((x) => gone.ins.has(x));
    if (!tex && !was && !both) return;
    const revOf = (kind: 'ins' | 'del', m: Element | undefined) => revText({ kind, author: (m && this.a(m, 'author')) ?? '', date: (m && this.a(m, 'date')) ?? '' });
    const emit = (t: string, from?: Element, kind?: 'ins' | 'del') => {
      if (ctx.cell) { this.emitText(ctx, mathText(t), ctx.base); return; }
      // (each changed run's own author and time, where changes by several people are in it)
      const revs = from && kind ? this.mathRunRevs(from, t, kind) : undefined;
      this.emitObject(ctx, { kind: 'math', tex: t, ...(revs ? { revs } : {}) }, ctx.base);
    };
    if (ctx.cell) this.warn('equations');
    else if (el.localName === 'oMathPara') this.displayMath = true;
    // inside an outer insertion, the equation after the changes in it (what was deleted in what
    // was inserted is in neither view, as in Word); inside an outer deletion, the one before them
    const outer = parseRev(this.rev);
    if (both) {
      const all = ommlToTex(el), saved = this.rev;
      if (!all || outer) return;
      const who = (m: Element) => ({ author: this.a(m, 'author') ?? '', date: this.a(m, 'date') ?? '' });
      this.rev = revText({ kind: 'del', ...who(del[0]), over: who(ins[0]) });
      try { emit(all, el, 'del'); } finally { this.rev = saved; }
      return;
    }
    if (outer) { const shown = outer.kind === 'del' ? was : tex; if (shown) emit(shown); return; }
    if (was === tex) { emit(tex); return; }
    // else the equation before the changes, deleted, then after them, inserted
    const saved = this.rev;
    try {
      if (was) { this.rev = revOf('del', del[0] ?? ins[0]); emit(was, before, 'del'); }
      if (tex) { this.rev = revOf('ins', ins[0] ?? del[0]); emit(tex, after, 'ins'); }
    } finally { this.rev = saved; }
  }

  /**
   * The tracked change of each math run of an equation (`tex`, read from `from`), in the order
   * the equation's runs are written ('' for one with none of its own), when the runs carry
   * changes by different people or at different times; else undefined (the equation's own does).
   */
  private mathRunRevs(from: Element, tex: string, kind: 'ins' | 'del'): string[] | undefined {
    // each character's change, as read
    const chars: string[] = [];
    for (const r of Array.from(from.getElementsByTagNameNS('*', 'r'))) {
      const markOf = (k: 'ins' | 'del') => Array.from(r.getElementsByTagNameNS(this.W, k)).find((x) => (x.parentNode as Element | null)?.localName === 'rPr');
      const who = (x: Element) => ({ author: this.a(x, 'author') ?? '', date: this.a(x, 'date') ?? '' });
      // (one put in and then deleted keeps both)
      const m = markOf(kind), put = kind === 'del' ? markOf('ins') : undefined;
      const rev = m ? revText({ kind, ...who(m), ...(put ? { over: who(put) } : {}) }) : '';
      const text = Array.from(r.childNodes).filter((k): k is Element => k.nodeType === 1 && (k as Element).localName === 't').map((t) => t.textContent ?? '').join('');
      for (const _ of text) chars.push(rev);
    }
    if (new Set(chars.filter(Boolean)).size < 2) return undefined;
    // each run as written, by the characters it takes
    const out: string[] = [];
    let i = 0;
    for (const m of toOmml(tex).matchAll(/<m:r>[\s\S]*?<\/m:r>/g)) {
      const text = (/<m:t[^>]*>([\s\S]*?)<\/m:t>/.exec(m[0])?.[1] ?? '').replace(/&(lt|gt|quot|apos|amp);/g, (_, k: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[k]!);
      out.push(chars[i] ?? '');
      i += [...text].length;
    }
    return i === chars.length ? out : undefined;
  }

  private run(el: Element, ctx: Ctx): void {
    const r = mergeR(ctx.base, this.readRPr(kid(el, 'rPr')));
    // a tracked formatting change: how the run looked before
    const change = kid(kid(el, 'rPr'), 'rPrChange');
    this.fmt = change ? fmtText({ author: this.a(change, 'author') ?? '', date: this.a(change, 'date') ?? '', old: this.runStyle(mergeR(ctx.base, this.readRPr(kid(change, 'rPr')))) }) : undefined;
    try { this.runKids(el, ctx, r); } finally { this.fmt = undefined; }
  }

  private runKids(el: Element, ctx: Ctx, r: RProps): void {
    let mark: Set<Element> | null = null;
    for (const c of kids(el)) {
      if (mark?.has(c)) continue;
      switch (c.localName) {
        case 't': case 'delText': this.emitText(ctx, c.textContent ?? '', r); break;
        case 'tab': case 'ptab': this.emitText(ctx, '\t', r); break;
        case 'noBreakHyphen': this.emitText(ctx, '‑', r); break;
        // an optional hyphen: shown only where a line breaks at it
        case 'softHyphen': this.emitText(ctx, '\u00ad', r); break;
        case 'br': {
          if (this.swallowing()) break;
          const type = this.a(c, 'type');
          if (this.capture && type !== 'page' && type !== 'column') { this.emitText(ctx, ' ', r); break; }
          if (type === 'page') this.pageBreak(ctx);
          else if (type === 'column') this.pageBreak(ctx, true);
          else this.lineBreak(ctx);
          break;
        }
        case 'cr': if (!this.swallowing()) this.lineBreak(ctx); break;
        case 'sym': {
          const s = this.symbol(c), top = this.fields[this.fields.length - 1];
          // (a sign put in an equation field's instruction)
          if (s && top?.phase === 'instr' && isEqCode(top, top.instr) && !this.revDeleted()) { this.toCode(top, s.text.replace(/[\\(),;]/g, '\\$&'), { ...r, font: s.font }); break; }
          if (s) this.emitText(ctx, s.text, { ...r, font: s.font ?? ctx.base.font });
          break;
        }
        case 'fldChar': this.fieldChar(c, r, ctx); break;
        // (a part of the instruction deleted with Track Changes is no part of it now, but in a field deleted whole)
        case 'instrText': case 'delInstrText': { const top = this.fields[this.fields.length - 1]; if (top?.phase === 'instr') { if (top.gone || !this.revDeleted()) this.toCode(top, c.textContent ?? '', r); else top.lost = (top.lost ?? '') + (c.textContent ?? ''); } break; }
        case 'drawing': if (!this.swallowing() && !this.c4wInstead(c, r, ctx)) this.drawing(c, r, ctx); break;
        case 'pict': if (!this.swallowing() && !this.c4wInstead(c, r, ctx)) this.vml(c, r, ctx, null); break;
        case 'object': if (!this.swallowing() && !this.c4wInstead(c, r, ctx)) this.vml(c, r, ctx, c); break;
        case 'footnoteReference': case 'endnoteReference': {
          const own = this.customMark(c);
          if (this.noteRef(c, r, ctx, c.localName === 'endnoteReference', own) && own) mark = own.els;
          break;
        }
        case 'commentReference': this.cmtPoint(c, ctx); break;
        case 'AlternateContent': {
          if (!this.swallowing() && this.c4wInstead(c, r, ctx)) break;
          let alt = this.alternate(c);
          // (a choice holding nothing but another choice, as a hostile file nests thousands: gone
          // through in a loop, not by calling itself or copying each level)
          for (let only = soleChoice(alt); only; only = soleChoice(alt)) alt = this.alternate(only);
          // (nested past MAX_READ_NESTING otherwise: its text, plain)
          if (this.readDepth >= MAX_READ_NESTING) { this.warn('deepText'); this.plainRuns(kids(alt), ctx, r); break; }
          // a run's choice holds run content (a picture, a shape), read as the run's own, in its look
          // (read where it is, not from a copy: copying each level of a hostile file nested thousands
          // deep took time growing with the square of the depth)
          if (alt) {
            this.readDepth++;
            try { this.runKids(alt, ctx, r); } finally { this.readDepth--; }
          }
          break;
        }
      }
    }
  }

  /** A symbol (w:sym): its character, and its font when it needs that font to show it. */
  private symbol(c: Element): { text: string; font?: string } | null {
    const code = parseInt(this.a(c, 'char') ?? '', 16);
    if (!Number.isFinite(code)) return null;
    const font = this.a(c, 'font') ?? '';
    // a character of another symbol font (Wingdings' check mark): kept in that font, at the
    // code it has there (U+F020 to U+F0FF, as Word keeps such characters)
    // (one of an ordinary font, which has no such codes: the letter or sign itself, as Word shows it)
    if (font && !rt.isSymbolFont(font) && this.plainFonts.has(font.toLowerCase())) return { text: code >= 0xf020 && code <= 0xf0ff ? inCharset(code - 0xf000, this.plainFonts.get(font.toLowerCase())!) : String.fromCharCode(code), font };
    if (font && !/^symbol$/i.test(font)) return { text: String.fromCharCode(code >= 0x20 && code <= 0xff ? code + 0xf000 : code), font };
    const ch = String.fromCharCode(code >= 0xf000 ? code - 0xf000 : code);
    return { text: font ? rt.fromSymbolFont(ch) : ch };
  }

  // ---------------------------------------------------------------- fields and bookmarks

  private fieldChar(c: Element, r: RProps, ctx: Ctx): void {
    const type = this.a(c, 'fldCharType');
    if (type === 'begin') {
      const data = kid(c, 'fldData')?.textContent?.trim();
      const ff = kid(c, 'ffData');
      const outer = this.fields[this.fields.length - 1];
      const first = outer?.phase === 'instr' && !outer.inner;
      if (outer?.phase === 'instr') outer.inner = true;
      this.openField({ instr: '', phase: 'instr', swallow: false, text: '', props: r, done: false, ...(first ? { firstInner: true } : {}), ...(this.revDeleted() ? { gone: true } : {}), ...(data ? { data } : {}), ...(ff ? { ff } : {}) });
    }
    else if (type === 'separate') {
      const f = this.fields[this.fields.length - 1];
      if (!f) return;
      f.phase = 'result';
      f.shown = this.resultLook(c, ctx);
      f.sep = c;
      if (!this.eqInField(f, this.fields[this.fields.length - 2])) this.startField(f, ctx);
    } else if (type === 'end') {
      const f = this.fields.pop();
      if (!f) return;
      if (f.phase === 'instr') { f.phase = 'result'; if (!this.eqInField(f, this.fields[this.fields.length - 1])) this.startField(f, ctx); }
      // a field inside another's instruction (EndNote's EN.CITE.DATA): its data is the outer field's
      const outer = this.fields[this.fields.length - 1];
      if (f.data && outer?.phase === 'instr' && !outer.data) outer.data = f.data;
      this.fieldEnded(f);
    }
  }

  /** The last run a field's result starts in, and its look. */
  private lookOf?: { run: Element; rPr: Element | null };
  /** More of a field's instruction, in a run with look `r`. */
  private toCode(f: Field, text: string, r: RProps): void {
    eqLook((f.looks ??= []), f.instr.length, eqPos(r.pos === 'sup', r.pos === 'sub', r.raise), rt.isSymbolFont(r.font ?? ''));
    f.instr += text;
  }

  /** An EQ field with no result in the instruction of another field: a part of that equation, or of an index entry's text. Whether it was put there. */
  private eqInField(f: Field, outer: Field | undefined): boolean {
    if (outer?.phase !== 'instr' || f.gone || f.props.hidden || (f.sep && (this.hasResultText(f) || !this.plainResult(f)))) return false;
    const eq = isEqCode(outer, outer.instr), sign = eq ? symbolSign(f.instr, f.props.font ?? '') : null;
    const got = isEq(f.instr) && (eq || /^\s*(?:XE|TA)\b/i.test(outer.instr)) ? equationText(f.instr, f.looks) : null;
    if (sign ? sign.sign : !got || (!got.text && got.tex === undefined)) return false;
    if (eq) {
      const code = { inst: outer.instr, looks: (outer.looks ??= []) };
      eqWithin(code, { inst: f.instr, looks: f.looks ?? [] }, got, sign ? (rt.isSymbolFont(sign.font ?? f.props.font ?? '') ? rt.fromSymbolFont(sign.ch) : sign.ch) : undefined);
      outer.instr = code.inst;
    } else outer.instr += plainOfEq(got!).replace(/["\\:]/g, '\\$&');
    if (got?.note) this.warnings.add(got.note);
    // (it is no longer a field in that one's instruction)
    if (eq && f.firstInner) outer.inner = false;
    f.swallow = true;
    return true;
  }

  /**
   * A field's end, a long one's (fldChar end) or a simple one's (the end of w:fldSimple): what it
   * showed goes to what it became (a reference, a form field, a kept citation or field), a link
   * it opened is closed, and a bibliography kept as Word had it stops taking paragraphs (#760).
   */
  private fieldEnded(f: Field): void {
    if (f.ref) f.ref.text = f.text;
    if (f.form !== undefined) this.formEnded(f);
    if (f.ours !== undefined && f.text.trim()) this.showed.set(f.ours, f.text);
    if (f.before) this.link = f.before.link;
    if (f.cite !== undefined) this.keepCite(f.cite, f.text);
    if (f.bib !== undefined && this.capture?.id === f.bib) this.keepEntries();
    this.keptEnded(f);
  }

  /** A manager's citation kept as Word showed it: its text stands while it, and the document, cite what they do now. */
  private keepCite(id: number, text: string): void {
    const o = this.objects[id];
    if (o?.kind !== 'cite' || !o.live || !text.trim()) return;
    this.objects[id] = { ...o, live: { ...o.live, text, for: (o.refs ?? []).join(' ') } };
    this.keptCites.push(id);
  }

  /** A field kept as Word had it: what it showed is its result. */
  private keptEnded(f: Field): void {
    const o = f.kept !== undefined ? this.objects[f.kept] : undefined;
    if ((o?.kind === 'field' && o.code === 'word') || o?.kind === 'si' || (o?.kind === 'seq' && o.switches !== undefined)) o.text = o.kind === 'seq' ? f.text.trim() : f.text;
    // (a hidden result: it counts and shows nothing; the number Word cached for it is its text, which a plain one has not otherwise)
    // (its field hidden in Word, with no cached result or an empty one, is hidden as well; one with any shown text is not)
    if (o?.kind === 'seq' && (f.hid || (!f.visSeen && (f.hidSeen || f.props.hidden)))) { o.hidden = true; o.text = (f.hidText ?? f.text).trim(); }
  }

  /**
   * A field's result is text only, in the paragraph the field starts in (so it can be kept as a
   * field showing that text): no pictures, line breaks, fields or tracked changes in it. A field
   * with no result counts as plain.
   */
  private plainResult(f: Field, simple?: Element): boolean {
    if (simple) return kids(simple).every((k) => (k.localName === 'r' ? kids(k).every((x) => RESULT_RUN.has(x.localName)) : RESULT_BESIDE.has(k.localName)));
    if (!f.sep?.parentElement) return true;
    return this.resultAt(f.sep)?.plain ?? false;
  }

  /** What follows each field mark in a paragraph (or whatever holds its runs), found once for all its marks: a small file can have thousands of them, and a search from each goes through all the rest. */
  private results = new WeakMap<Element, Map<Element, ResultAfter>>();
  private resultAt(sep: Element): ResultAfter | undefined {
    const own = sep.parentElement, inside = own?.parentElement;
    if (!own || !inside || own.localName !== 'r') return undefined;
    let of = this.results.get(inside);
    if (!of) {
      this.results.set(inside, of = new Map());
      // (from the end to the start: what comes next is known at each mark)
      let next: ResultAfter = { plain: false, text: false, hidden: false };
      for (let el = inside.lastElementChild; el; el = el.previousElementSibling) {
        if (el.localName !== 'r') { if (!RESULT_BESIDE.has(el.localName)) next = { ...next, plain: false }; continue; }
        const ks = kids(el), gone = this.vanished(el), look = next.look;
        for (let i = ks.length - 1; i >= 0; i--) {
          const k = ks[i], name = k.localName;
          if (name === 'fldChar') {
            of.set(k, next);
            const end = this.a(k, 'fldCharType') === 'end';
            next = end ? { plain: true, text: false, hidden: false } : { ...next, plain: false };
          } else {
            const text = !gone && (name === 'sym' || (name === 't' && !!k.textContent?.trim())), hidden = gone && (name === 'sym' || name === 'tab' || (name === 't' && !!k.textContent));
            if (text || hidden || !RESULT_RUN.has(name)) next = { plain: next.plain && RESULT_RUN.has(name), text: next.text || text, hidden: next.hidden || hidden };
          }
        }
        // (a run with a mark in it says nothing of the look of a result before it)
        const marked = ks.some((k) => k.localName === 'fldChar'), texted = ks.some((k) => k.localName === 't');
        if (texted) for (const k of ks) { const at = k.localName === 'fldChar' ? of.get(k) : undefined; if (at) of.set(k, { ...at, look: el }); }
        else if (marked) for (const k of ks) { const at = k.localName === 'fldChar' ? of.get(k) : undefined; if (at) of.set(k, { ...at, look }); }
        next = { ...next, look: marked ? undefined : texted ? el : look };
      }
    }
    return of.get(sep);
  }

  /** Whether a run's text is hidden (w:vanish, which a val of 0 or false turns off). */
  private vanished(r: Element): boolean {
    const v = kid(kid(r, 'rPr'), 'vanish');
    return !!v && this.on(v);
  }

  /**
   * Whether a field shows some text of its own (its result, after the separator, up to its end in
   * the same paragraph): a field with no result, or an empty one, has none (review). `hidden`: whether it has hidden text
   * there instead, spaces too.
   */
  private hasResultText(f: Field, simple?: Element, hidden = false): boolean {
    const shown = (r: Element) => this.vanished(r) === hidden, says = (t: Element) => (t.localName === 't' ? !!(hidden ? t.textContent : t.textContent?.trim()) : t.localName === 'sym' || (hidden && t.localName === 'tab'));
    if (simple) return kids(simple, 'r').some((r) => shown(r) && kids(r).some(says));
    const at = f.sep && this.resultAt(f.sep);
    return at ? (hidden ? at.hidden : at.text) : false;
  }

  /**
   * Whether a field has text on its line beside it: before it (read so far: not before a line or
   * page break, and not an object such as another field) or after its end, up to a break (shown
   * text of the paragraph's own runs, not another field's, hidden text, an equation's or a text box's).
   */
  private amidText(f: Field, ctx: Ctx, simple?: Element): boolean {
    if (ctx.pieces[ctx.pieces.length - 1]?.runs.some((r) => r.obj === undefined && r.text.trim())) return true;
    // the runs after a place, in order, through the wrappers text sits in (a link, an insertion, a content control)
    const WRAP = new Set(['hyperlink', 'ins', 'moveTo', 'smartTag', 'sdt', 'sdtContent', 'customXml']);
    let depth = 0;
    /** true: text found; false: a break first; null: neither in these. */
    const scan = (els: Element[]): boolean | null => {
      for (const el of els) {
        if (WRAP.has(el.localName)) { const got = scan(kids(el)); if (got !== null) return got; continue; }
        if (el.localName !== 'r') continue;
        const shown = !this.vanished(el);
        const got = scanRun(kids(el), shown);
        if (got !== null) return got;
      }
      return null;
    };
    const scanRun = (ks: Element[], shown: boolean): boolean | null => {
      for (const k of ks) {
        if (k.localName === 'fldChar') { const ty = this.a(k, 'fldCharType'); if (ty === 'begin') depth++; else if (ty === 'end') depth = Math.max(0, depth - 1); continue; }
        if (depth > 0) continue;
        if (k.localName === 'br' || k.localName === 'cr') return false;
        if (k.localName === 't' && shown && k.textContent?.trim()) return true;
      }
      return null;
    };
    const after = (start: Element): Element[] => { const out: Element[] = []; for (let el = start.nextElementSibling; el; el = el.nextElementSibling) out.push(el); return out; };
    if (simple) return scan(after(simple)) === true;
    // (after the field's end, in the same paragraph: plainResult has checked the end is there)
    const sep = f.sep, own = sep?.parentElement;
    if (!sep || !own) return false;
    let el: Element | null = own, i = kids(own).indexOf(sep) + 1;
    for (; el; el = el.nextElementSibling, i = 0) {
      const ks = kids(el);
      const end = ks.findIndex((k, n) => n >= i && k.localName === 'fldChar' && this.a(k, 'fldCharType') === 'end');
      if (end < 0) continue;
      const shown = !this.vanished(el);
      const got = scanRun(ks.slice(end + 1), shown);
      if (got !== null) return got;
      return scan(after(el)) === true;
    }
    return false;
  }

  /** How a field's result looks: its first run of text after the separator, in the same paragraph. */
  private resultLook(sep: Element, ctx: Ctx): RProps | undefined {
    const run = this.resultAt(sep)?.look;
    // (looked for once in a run, which a damaged file can have thousands of fields in)
    if (run && this.lookOf?.run !== run) this.lookOf = { run, rPr: kid(run, 'rPr') };
    return run && mergeR(ctx.base, this.readRPr(this.lookOf!.rPr));
  }

  private simpleField(el: Element, ctx: Ctx): void {
    const firstRun = kid(el, 'r');
    const props = mergeR(ctx.base, this.readRPr(kid(firstRun, 'rPr')));
    const f: Field = { instr: this.a(el, 'instr') ?? '', phase: 'result', swallow: false, text: '', props, done: false, ...(this.revDeleted() ? { gone: true } : {}) };
    this.openField(f);
    this.startField(f, ctx, el);
    this.inline(kids(el), ctx);
    this.fields.pop();
    this.fieldEnded(f);
  }

  /** The separators of each part's fields that pastText says yes for, found in one pass over the part: a file can have thousands of fields. */
  private past = new WeakMap<Document, Set<Element>>();
  /** Whether a field's result, from its separator on, goes over a table, or never ends though the part's text does. */
  private pastText(sep: Element): boolean {
    const part = sep.ownerDocument;
    let found = this.past.get(part);
    if (!found) {
      this.past.set(part, found = new Set());
      let open: { sep?: Element; tables: number; rows: number; cols: number }[] = [], tables = 0, rows = 0, cols = 0;
      // (a table cut to the rows there is room for: the text past them is kept as the field's)
      const whole = (f: { rows: number; cols: number }): boolean => (rows - f.rows) * Math.min(cols - f.cols, WORD_MAX_COLS) <= MAX_TABLE_CELLS;
      const unended = (): void => { for (const f of open) if (f.sep) found!.add(f.sep); open = []; };
      for (const el of descendants(part.documentElement)) {
        if (el.namespaceURI !== this.W) continue;
        if (el.localName === 'tbl') tables++;
        else if (el.localName === 'tr') rows++;
        else if (el.localName === 'gridCol') cols++;
        // (each note's text is its own)
        else if (/^(?:footnote|endnote|comment)$/.test(el.localName)) unended();
        else if (el.localName === 'fldChar') {
          const type = this.a(el, 'fldCharType'), top = open[open.length - 1];
          if (type === 'begin') open.push({ tables, rows, cols });
          else if (type === 'separate' && top) Object.assign(top, { sep: el, tables, rows, cols });
          else if (type === 'end') { open.pop(); if (top?.sep && tables > top.tables && whole(top)) found.add(top.sep); }
        }
      }
      unended();
    }
    return found.has(sep);
  }

  /** A field's instruction is known: caption numbers and references become ours; other fields keep the text Word showed. */
  /** A field's look, raised or lowered as its shown result is. */
  private raisedAs(f: Field): RProps { return f.shown ? { ...f.props, pos: f.shown.pos, raise: f.shown.raise } : f.props; }

  private startField(f: Field, ctx: Ctx, simple?: Element): void {
    if (f.done) return;
    f.done = true;
    if (this.swallowing(true)) return;
    // (with nothing left of it but what is deleted, its characters outside the deletion: the field it was)
    if (!f.instr.trim() && f.lost) f.instr = f.lost;
    const ins = f.instr.trim();
    // (one over a table, or with no end at all, would take the cells' text and all after it: it is left as the text it shows)
    if (f.sep && !simple && !/^HYPERLINK\b/i.test(ins) && this.pastText(f.sep)) { this.warn('fields'); return; }
    const seq = /^SEQ\s+(?:"([^"]+)"|(\S+))([^]*)/i.exec(ins);
    // (one starting again (\r, \s), repeating the last number (\c), not in arabic numbers or with a numeric picture is kept
    // as Word had it, showing that text and still counting, as rtf.ts does; one hidden (\h, or whose result is hidden text) is
    // counted and shown as nothing, keeping the number Word cached for it)
    const hid = seq ? /\\h\b/i.test(seq[3]) : false;
    if (seq && !(hid && ctx.cell)) {
      const other = /\\[rs](?![a-z])/i.test(seq[3]) || seqShowsOther(seq[3]);
      if (ctx.cell) return;
      const id = this.emitObject(ctx, { kind: 'seq', name: seq[1] ?? seq[2], ...(other || hid ? { switches: seq[3].trim(), text: '' } : {}) }, this.raisedAs(f));
      if (id === null) return;
      // (each open bookmark takes the first caption number inside it, once: the set is emptied, so the work is not a bookmark for each caption)
      for (const open of this.markWait) {
        const name = this.openMarks.get(open);
        if (name !== undefined && !this.markSeq.has(name.toLowerCase())) this.markSeq.set(name.toLowerCase(), id);
      }
      this.markWait.clear();
      this.endSeq = id;
      f.swallow = true;
      // (every caption number gathers its result, to tell whether it is hidden text)
      f.kept = id;
      if (hid) f.hid = true;
      return;
    }
    // an index entry or a citation marked for a table of authorities: kept on its paragraph
    const xe = /^XE\b/i.test(ins) ? parseXe(ins) : null;
    if (xe || /^TA\b/i.test(ins)) {
      const ta = xe ? null : parseTa(ins);
      // (a table drawn as a figure keeps no marks in its cells: they go on its paragraph, which the index and the table of authorities read)
      const pc = ctx.cell ? this.figureMarks : this.piece(ctx);
      if (xe) (pc.xe ??= []).push(xe);
      if (ta) (pc.ta ??= []).push(ta);
      return;
    }
    // a list field (contents, figures, an index, authorities) in the middle of a paragraph's text, its
    // result in that paragraph: kept in its place as Word had it, showing that result, not made a list
    // of paragraphs of its own (office sampler F-W-016)
    if (/^(TOC|INDEX|TOA)\b/i.test(ins) && !ctx.cell && !f.inner && this.plainResult(f, simple) && this.hasResultText(f, simple) && this.amidText(f, ctx, simple)) {
      const id = this.emitObject(ctx, { kind: 'field', code: 'word', instr: f.instr, text: '' }, f.shown ?? f.props, true);
      if (id !== null) { f.kept = id; f.swallow = true; }
      return;
    }
    // an index or a table of authorities: ours again, its lines (Word's last update) left out, as they are worked out here
    // (one of only some entries or part of the text, INDEX \\f, \\b or \\p and TOA \\b, would list others here: the lines it showed, as rtf.ts keeps them)
    const index = parseIndex(ins), toa = index ? null : parseToa(ins), some = listsPart(ins);
    if ((index || toa) && !some && !ctx.cell) {
      const id = this.emitObject(ctx, index ? { kind: 'index', ...index } : { kind: 'toa', ...toa! }, f.props);
      if (id !== null) { f.swallow = true; f.toc = true; }
      return;
    }
    // a form field (a text box, check box or drop-down): its entry is its result
    const form = /^FORM(TEXT|CHECKBOX|DROPDOWN)\b/i.exec(ins);
    if (form && !ctx.cell) {
      const ff = f.ff;
      const type = form[1].toUpperCase() === 'TEXT' ? 'text' : form[1].toUpperCase() === 'CHECKBOX' ? 'check' : 'drop';
      const name = this.a(kid(ff, 'name')) ?? undefined;
      const help = this.a(kid(ff, 'helpText')) ?? this.a(kid(ff, 'statusText')) ?? undefined;
      const o: DocObject = { kind: 'form', type, ...(name ? { name } : {}), ...(help ? { help } : {}) };
      if (type === 'check') {
        const cb = kid(ff, 'checkBox');
        const checked = kid(cb, 'checked') ?? kid(cb, 'default');
        if (checked && this.on(checked)) o.checked = true;
      } else if (type === 'drop') {
        const dd = kid(ff, 'ddList');
        // (w:result is the index into the list as written, ECMA-376 Part 1, ddList: its result element counted before any empty entry is left out of the items kept)
        const entries = kids(dd, 'listEntry').map((x) => this.a(x) ?? '');
        const at = Number(this.a(kid(dd, 'result')) ?? this.a(kid(dd, 'default')) ?? 0) || 0;
        // (an empty entry stays in the list, as Word's has it, so a blank one chosen is shown and saved as chosen)
        o.items = entries;
        if (entries[at] !== undefined) o.value = entries[at];
      }
      const id = this.emitObject(ctx, o, f.props);
      if (id !== null) { f.swallow = true; if (type === 'text') f.form = id; }
      return;
    }
    // (its bookmark's name in quotes or not, as Word reads either; a name has no quote in it)
    const ref = /^(PAGE)?REF\s+"?([^\s"]+)/i.exec(ins);
    if (ref && !ctx.cell) {
      const id = this.emitObject(ctx, { kind: 'ref', target: -1 }, this.raisedAs(f));
      if (id === null) return;
      f.ref = { id, mark: ref[2], text: '', ...(ref[1] ? { page: true } : /\\p\b/i.test(ins) && !/\\[nrw]\b/i.test(ins) ? { above: true } : {}) };
      if (!ref[1] && /\\[nrw](?![a-z])/i.test(ins) && !f.inner && this.plainResult(f, simple)) f.ref.number = f.instr;
      this.refs.push(f.ref);
      f.swallow = true;
      return;
    }
    // the date, a document property, the file's name, a page number, a bookmark's page: fields of ours
    const fo = /^(PAGE)?REF\b/i.test(ins) ? null : parseFieldInstr(ins);
    if (fo && !ctx.cell) {
      const id = this.emitObject(ctx, fo, f.shown ?? f.props, true);
      if (id !== null) { f.swallow = true; f.ours = id; }
      return;
    }
    // (in a part embedded in another file: a citation and a bibliography stay the text they show there, as their references stay behind)
    if (this.isChunk && (bibFieldApp(ins) || ins.startsWith(CITE_FIELD) || (/^ADDIN\s/i.test(ins) && readCiteField(ins, f.data)))) return;
    // a citation from Zotero, Mendeley or EndNote: its items become the document's references
    const managed = /^ADDIN\s/i.test(ins) ? readCiteField(ins, f.data) : null;
    if (managed && !ctx.cell) {
      const id = this.managedCite(managed, ctx, f.shown ?? f.props);
      if (id !== null) { f.swallow = true; if (this.keepBib) f.cite = id; }
      return;
    }
    // a reference manager's bibliography: ours, worked out here, in its place
    const bibApp = bibFieldApp(ins);
    if (bibApp && !ctx.cell) {
      this.manager ??= bibApp;
      // Zotero's bibliography code (items added or left out of it by hand), kept for it
      const code = bibApp === 'zotero' ? ins.replace(/^ADDIN\s+ZOTERO_/i, '').trim() : '';
      const id = this.emitObject(ctx, { kind: 'bib', ...(/^BIBL\b/.test(code) ? { live: { code } } : {}) }, f.props);
      if (id === null) return;
      f.toc = true;
      // kept as Word had it: the field's paragraphs become the bibliography's entries
      if (this.keepBib && !this.capture) { f.bib = id; this.capture = { id, paras: [[]] }; } else f.swallow = true;
      return;
    }
    // something of the linked SI, saved here: its last text is its result
    const si = new RegExp(`^${SI_FIELD}\\s+(id|label|page)\\s+(\\S+)`).exec(ins);
    if (si && !ctx.cell) {
      const id = this.emitObject(ctx, { kind: 'si', what: si[1] as 'id' | 'label' | 'page', key: si[2], text: '' }, f.shown ?? f.props);
      if (id !== null) { f.kept = id; f.swallow = true; }
      return;
    }
    // a citation saved here: live again, citing the references in our part
    const cite = new RegExp(`^${CITE_FIELD}\\b(.*)$`).exec(ins);
    if (cite && this.model?.references && !ctx.cell) {
      const refs = cite[1].trim().split(/\s+/).filter(Boolean);
      const id = this.emitObject(ctx, { kind: 'cite', refs }, f.props, true);
      if (id !== null) f.swallow = true;
      return;
    }
    // a table of contents: ours again, its lines (Word's last update) left out, as they are worked out here
    const toc = parseToc(ins);
    if (toc && !ctx.cell) {
      const at = this.contentsMet++;
      if (this.asLines.has(at)) { this.warn('contentsLines'); return; }
      const id = this.emitObject(ctx, toc, f.props);
      if (id !== null) {
        f.swallow = true;
        f.toc = true;
        const part = tocIsPart(ins);
        if (toc.kind === 'tof') this.contents.push((f.list = { at, levels: 0, figures: toc.name, part, others: false, styled: false, deep: false, lines: [''] }));
        else {
          f.tocId = id;
          // (with no range of levels Word lists every one)
          const others = /\\[ft]\b/i.test(outsideQuotes(ins)), deepest = Number(/\\o[\s"]*\d+\s*-\s*(\d+)/i.exec(tocSwitches(ins))?.[1] ?? 9);
          if (part || others || deepest > 3) this.contents.push((f.list = { at, levels: toc.levels, part, others, styled: false, deep: false, lines: [''] }));
        }
      }
      return;
    }
    // an older Word's link: HYPERLINK "address" (or \l "bookmark"); the text it shows is the link's
    const hl = hyperlinkParts(ins);
    if (/^HYPERLINK\b/i.test(ins)) {
      const link = hl ? (hl.file ? linkFromTarget(hl.file, hl.mark) : hl.mark ? `#${hl.mark}` : '') : undefined;
      if (link) { f.before = { link: this.link }; this.link = link; }
      return;
    }
    if (/^ADDIN\s+(EN\.CITE|ZOTERO|CSL|Mendeley|RW)/i.test(ins) && !/^ADDIN\s+EN\.CITE\.DATA/i.test(ins)) this.warn('citations');
    if (!ins || /^ADDIN\b/i.test(ins)) return;
    // a SYMBOL field with no result, or a blank one: the character its instruction gives, in its font, as Word shows it
    // (and an EQ field that lays characters over one another, a phonetic guide of an older file: the text it is on)
    // (any other EQ field shows its equation in one line, (a)/(b): it is kept as the field it is, which Word draws)
    const shown = !f.inner && !f.props.hidden && !f.shown?.hidden ? shownOfEq(f.instr, f.looks) : null;
    // (in the instruction of a field that isn't read here, a contents entry's TC, it shows nothing)
    const over = shown && (!isEq(ins) || overlaidText(ins) || !this.fields.some((x) => x !== f && x.phase === 'instr')) ? shown : null;
    const signed = over ? { ch: over.text, font: undefined, size: undefined } : !f.inner && !f.props.hidden && !f.shown?.hidden ? symbolSign(ins, (f.shown ?? f.props).font ?? '') : null;
    if (signed && !this.hasResultText(f, simple) && !this.hasResultText(f, simple, true) && this.plainResult(f, simple)) {
      const at = f.shown ?? f.props, font = signed.font ?? at.font, greek = rt.isSymbolFont(font), letters = greek && !over;
      const look: RProps = { ...at, ...(greek ? { font: ctx.base.font } : signed.font ? { font: signed.font } : {}), ...(signed.size ? { size: signed.size } : {}) };
      const text = letters ? rt.fromSymbolFont(signed.ch) : signed.ch;
      f.swallow = true;
      // (kept as its field, but for one in a cell, which holds text only)
      if (over?.note && ctx.cell) this.warnings.add(over.note);
      if (ctx.cell && over?.parts) pushAll(this.piece(ctx).runs, over.parts.map((p) => ({ ...this.runStyle({ ...look, pos: p.at === 'up' ? 'sup' as const : 'sub' as const }), text: p.text })));
      else if (ctx.cell) this.piece(ctx).runs.push({ ...this.runStyle(look), text });
      else this.emitObject(ctx, { kind: 'field', code: 'word', instr: over ? withLooks(f.instr, f.looks ?? []) : f.instr, text }, look, true);
      return;
    }
    // any other field (a note's number, a heading's text, a calculation): kept as Word had it,
    // showing its last result, when that result is plain text; else its text is kept
    if (!ctx.cell && !f.inner && this.plainResult(f, simple)) {
      const note = /^NOTEREF\s+"?([^\s"]+)/i.exec(ins)?.[1];
      const id = this.emitObject(ctx, { kind: 'field', code: 'word', instr: f.instr, text: '', ...(note ? { target: note } : {}) }, f.shown ?? f.props, true);
      if (id !== null) { f.kept = id; f.swallow = true; return; }
    }
    this.warn('fields');
  }

  /** A text form field's end: what it showed is its entry (Word's five spaces for none). */
  private formEnded(f: Field): void {
    const o = this.objects[f.form!];
    if (o?.kind !== 'form') return;
    const v = f.text.replace(/^[\u2002\u00a0 ]+$/, '');
    if (v) o.value = v;
  }

  /** A reference manager's citation as ours, its items put in the document's references. Its object's id when it was put in, else null. */
  private managedCite(c: ManagerCite, ctx: Ctx, props: RProps): number | null {
    if (!c.items.length) return null;
    this.manager ??= c.app;
    const refs: string[] = [];
    const items: Record<string, Record<string, unknown>> = {};
    for (const it of c.items) {
      const id = placeRef(this.liveRefs, it.ref);
      refs.push(id);
      if (Object.keys(it.extra).length) items[id] = it.extra;
    }
    const live: CiteLive = { app: c.app, ...(c.id ? { id: c.id } : {}), ...(Object.keys(items).length ? { items } : {}) };
    // Zotero's code as it was, and what it showed when that is more than numbers (a note style's
    // or an author-date style's text; numbers are worked out here, so they follow edits)
    if (c.code) {
      live.code = c.code;
      live.for = refs.join(' ');
      if (c.shown !== undefined && /[^\d\s,;.\u2013\-[\]()]/.test(c.shown)) live.text = c.shown;
    }
    return this.emitObject(ctx, { kind: 'cite', refs, live }, props, true);
  }

  /** Zotero's document preferences: the ZOTERO_PREF_1, _2… custom document properties joined, or null. */
  private zoteroPrefs(): string | null {
    const path = this.pkg.relOfType('', REL.customProps);
    const root = path ? this.pkg.xml(path)?.documentElement : null;
    if (!root) return null;
    const parts: [number, string][] = [];
    for (const p of Array.from(root.children)) {
      const n = /^ZOTERO_PREF_(\d+)$/.exec(p.getAttribute('name') ?? '');
      if (n) parts.push([Number(n[1]), p.textContent ?? '']);
    }
    return parts.length ? parts.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('') : null;
  }

  /** A content control's tag (w:sdtPr/w:tag), or ''. */
  private sdtTag(el: Element): string {
    return this.a(kid(kid(el, 'sdtPr'), 'tag'), 'val') ?? '';
  }

  /** A move's range starting or ending (Word's moveFromRangeStart and the like): the name its moved text is paired by. */
  private moveRange(el: Element): void {
    const from = el.localName.startsWith('moveFrom');
    const id = this.a(el, 'id') ?? '';
    if (el.localName.endsWith('Start')) {
      const name = this.a(el, 'name') || undefined;
      if (from) this.moving = { ...this.moving, from: name, fromId: id };
      else this.moving = { ...this.moving, to: name, toId: id };
    } else if (from ? this.moving.fromId === id : this.moving.toId === id) {
      this.moving = from ? { ...this.moving, from: undefined, fromId: undefined } : { ...this.moving, to: undefined, toId: undefined };
    }
  }

  /** The bookmarks waiting for a paragraph, with the table's own title's (`carried`), for the table's paragraph: the table is the next thing they begin before. */
  private tableMarks(carried: string[] = []): string[] | undefined {
    const have = new Set(carried);
    const marks = [...carried, ...[...this.pendingMarks].filter((n) => !have.has(n))];
    this.pendingMarks = new Set();
    return marks.length ? marks : undefined;
  }

  private markStart(el: Element): void {
    const name = this.a(el, 'name');
    // (this program's own marks, read where they are: paragraph, table)
    if (name && OWN_MARK.test(name)) return;
    if (name && name !== '_GoBack') {
      this.openMarks.set(this.a(el, 'id') ?? name, name);
      this.markFrom.set(this.a(el, 'id') ?? name, this.nextId);
      if (!this.markSeq.has(name.toLowerCase())) this.markWait.add(this.a(el, 'id') ?? name);
    }
    if (name) this.allMarks.add(name.toLowerCase());
    // a bookmark links can go to: kept on its paragraph (hidden ones only if a link uses them: see keepUsedMarks)
    if (name && name !== '_GoBack' && !name.startsWith(BIB_MARK)) this.pendingMarks.add(name);
    if (name?.startsWith(BIB_MARK)) this.bibOpen = this.bibMet = name;
  }

  private markEnd(el: Element): void {
    const id = this.a(el, 'id') ?? '';
    if (this.openMarks.get(id)?.startsWith(BIB_MARK)) this.bibOpen = null;
    // (a bookmark that ends right after a caption number, which others began with it, is that number's: the label and number a reference shows)
    const name = this.openMarks.get(id);
    if (name !== undefined && this.endSeq !== null && this.endSeq >= (this.markFrom.get(id) ?? Infinity)) this.markSeq.set(name.toLowerCase(), this.endSeq);
    this.openMarks.delete(id);
    this.markFrom.delete(id);
    this.markWait.delete(id);
  }

  /**
   * A bibliography saved here comes back as one: its paragraphs (inside its bookmark) become
   * the bibliography again, unless their text was changed in Word (then they stay as typed).
   */
  private joinBibliographies(): void {
    const saved = this.model?.bibliographies;
    if (!saved || this.isChunk) return;
    const out: OutPara[] = [];
    for (let i = 0; i < this.out.length;) {
      const p = this.out[i];
      if (!p.bib) { out.push(p); i++; continue; }
      let j = i;
      while (j < this.out.length && this.out[j].bib === p.bib) j++;
      const group = this.out.slice(i, j);
      const mine = saved[Number(p.bib.slice(BIB_MARK.length))];
      const text = group.map((g) => rt.plainText(g.runs)).join('\n');
      if (mine && text === mine.text) {
        const id = this.nextId++;
        this.objects[id] = { kind: 'bib' };
        // (put in, taken out or moved while tracking: each of its runs is in the change)
        const revs = new Set(group.flatMap((g) => g.runs.map((r) => r.rev))), rev = revs.size === 1 ? [...revs][0] : revs.size === 0 && typeof mine.rev === 'string' ? mine.rev : undefined, end = group[group.length - 1].markRev;
        out.push({ ...p, ps: cleanPara(mine.ps ?? {}), runs: [{ ...p.mark, rev, obj: id, text: OBJECT_CHAR }], style: mine.ps?.style ?? 'Normal', bib: undefined, markRev: revs.size ? end : withList(end, rev) });
      } else for (const g of group) out.push(g);
      i = j;
    }
    this.out = out;
  }

  /**
   * What a reference of ours to each caption number shows (its label and number), to tell whether
   * that is what Word showed; and the whole text of each bookmarked paragraph (`held`, those in cells and
   * boxes too) with a caption number.
   */
  private refLabels(refText: ReadonlyMap<number, string>, held: readonly { marks: string[]; runs: TextRun[] }[]): { is: (seq: number, text: string) => boolean; paras: Map<string, string> } {
    const paras = new Map<string, string>();
    const targets = new Set(this.refs.filter((f) => !f.above && !f.page).map((f) => this.markSeq.get(f.mark.toLowerCase())).filter((x): x is number => x !== undefined));
    if (!targets.size) return { is: () => true, paras };
    const runs: TextRun[] = [], objects = { ...this.objects }, at = new Map<number, number>();
    for (const p of this.out) { for (const q of p.runs) runs.push(q); runs.push({ text: '\n' }); }
    let id = this.nextId;
    for (const target of targets) { objects[id] = { kind: 'ref', target }; runs.push({ text: OBJECT_CHAR, obj: id }); at.set(target, id++); }
    const shown = fieldTexts({ runs, objects });
    // (how many more references there are to each: they count toward the limit their labels are cut short at)
    const again = new Map<number, number>();
    for (const f of this.refs) { const x = f.above || f.page ? undefined : at.get(this.markSeq.get(f.mark.toLowerCase())!); if (x !== undefined) again.set(x, (again.get(x) ?? -1) + 1); }
    // (one text for all the bookmarks of a paragraph: a copy each took gigabytes)
    const texts = new Map<TextRun[], string | null>();
    for (const p of held) {
      let text = texts.get(p.runs);
      if (text === undefined) texts.set(p.runs, (text = p.runs.some((r) => r.obj !== undefined && this.objects[r.obj]?.kind === 'seq') ? p.runs.map((r) => (r.obj === undefined ? r.text : refText.get(r.obj) ?? shown.get(r.obj) ?? '')).join('').trim() : null));
      if (text !== null) for (const m of p.marks) if (!paras.has(m.toLowerCase())) paras.set(m.toLowerCase(), text);
    }
    const words = (s: string) => s.replace(/\s+/g, ' ').trim();
    // (each caption's label is read once: thousands of references can point to one long one; and as it is shown short, past a limit, if any is not the whole one)
    const labelled = new Map<string, string>();
    let short: Map<number, string> | undefined;
    const labelOf = (seq: number, cut: boolean) => {
      const key = `${seq}${cut ? ' short' : ''}`;
      let l = labelled.get(key);
      if (l === undefined) labelled.set(key, (l = words((cut ? (short ??= shortLabels({ runs, objects }, again)).get(at.get(seq)!) : undefined) ?? shown.get(at.get(seq)!) ?? '')));
      return l;
    };
    return {
      paras,
      is: (seq, text) => [false, true].some((cut) => {
        const label = labelOf(seq, cut), num = words(shown.get(seq) ?? ''), was = words(text);
        // (no text, or Word's own error, says nothing of what it was to show)
        if (!was || was === label || /^Error!/.test(was)) return true;
        // (another number of the same kind: Word had not brought it up to date)
        const digits = /^\d+$/.test(num), near = was.slice(-20);
        const run = digits || /^(?:[ivxlcdm]+|[a-z])$/i.test(num) ? near.slice(trimEndWhere(near, (c) => (digits ? /\d/ : /[ivxlcdm]/i).test(c)).length) : '';
        const end = run || (!digits && /^(?:[ivxlcdm]+|[a-z])$/i.test(num) && /[a-z]/i.test(near.slice(-1)) ? near.slice(-1) : '');
        if (!end || !label.endsWith(num)) return false;
        const lead = label.slice(0, -num.length), wasLead = was.slice(0, -end.length);
        // (after another caption number in its paragraph: the label since that one)
        return lead === wasLead || (!!wasLead && lead.endsWith(wasLead) && /\d/.test(lead.charAt(lead.length - wasLead.length - 1)));
      }),
    };
  }

  /** Fields of ours that showed something in Word, and what. */
  private showed = new Map<number, string>();
  /** What an object in a line showed in Word (null: not known). */
  private shownBy(id: number, refText: ReadonlyMap<number, string>): string | null {
    const o = this.objects[id];
    if (o?.kind === 'ref') return refText.get(id) ?? null;
    if (o?.kind === 'si') return o.text;
    if (o?.kind === 'form') return o.type === 'text' ? o.value ?? '' : null;
    if (o?.kind === 'field' && o.code === 'word') return o.text ?? '';
    if (o?.kind === 'cite') return o.live?.text ?? null;
    // (a reference shows no note's number nor an equation)
    if (o?.kind === 'note' || o?.kind === 'math' || (o?.kind === 'seq' && o.hidden)) return '';
    // (nor does it show a picture, a drawing or a text box)
    if (o && o.kind !== 'field' && o.kind !== 'seq' && !this.showed.has(id)) return '';
    // (one not noted showed nothing)
    return this.showed.get(id) ?? (o?.kind === 'field' && !alwaysShows(o) ? '' : null);
  }
  /** Whether an object in a line showed text in Word, which a reference to the whole line shows too. */
  private shows(id: number, refText: ReadonlyMap<number, string>): boolean {
    const o = this.objects[id];
    if (o?.kind === 'ref') return !!refText.get(id)?.trim();
    // (an empty entry shows spaces)
    if (o?.kind === 'form') return o.type !== 'text' || !!o.value?.trim();
    if (o?.kind === 'si') return !!o.text.trim();
    return alwaysShows(o) || this.showed.has(id) || o?.kind === 'cite' || (o?.kind === 'seq' && !o.hidden) || (o?.kind === 'field' && o.code === 'word' && !!o.text?.trim());
  }

  /** References point to the caption number inside their bookmark; one pointing elsewhere keeps the text Word showed. */
  private resolveRefs(): void {
    const plain = new Map<number, string>();
    // the text of the paragraph each bookmark is on (a REF field here shows a whole paragraph's)
    const markText = new Map<string, string>();
    // (then those in cells, text boxes and notes, and in headers and footers, as a REF field here looks for them)
    const held: { marks: string[]; runs: TextRun[] }[] = this.out.flatMap((p) => (p.ps.marks?.length ? [{ marks: p.ps.marks, runs: p.runs }] : []));
    if (this.refs.length) {
      const runs = this.out.flatMap((p, i): TextRun[] => (i ? [{ text: '\n' }, ...p.runs] : p.runs));
      for (const m of markedInside({ runs, paras: this.out.map((p) => p.ps), objects: this.objects, hf: this.firstHf ?? undefined })) held.push({ marks: [m.mark], runs: m.runs });
    }
    // (read once for each paragraph, however many bookmarks are on it: a copy each took gigabytes)
    const wordsOf = new Map<TextRun[], string>(), parts = new Map<TextRun[], { pieces: string[]; all: string; room: number[]; line: LineShown }>();
    for (const p of held) {
      for (const m of p.marks) {
        if (markText.has(m.toLowerCase())) continue;
        let words = wordsOf.get(p.runs);
        if (words === undefined) wordsOf.set(p.runs, (words = p.runs.filter((r) => r.obj === undefined).map((r) => r.text).join('').trim()));
        markText.set(m.toLowerCase(), words);
      }
    }
    // (one with fields in it, which the reference shows too: the words between them, as what a date or a page number showed is not kept)
    // (`said`: the whole of what one with only other references in it said, with what those did)
    const between = new Map<string, string[]>(), said = new Map<string, string>(), partly = new Map<string, number[]>(), lines = new Map<string, LineShown>(), refText = new Map(this.refs.map((f) => [f.id, f.text]));
    for (const p of held) {
      const marks = p.marks.filter((m) => !between.has(m.toLowerCase()));
      if (!marks.length) continue;
      let got = parts.get(p.runs);
      if (!got) {
        const pieces = [''];
        const room = [0];
        let whole = true, all: string | null = '';
        const line: LineShown = { text: '', fields: [] };
        for (const r of p.runs) {
          const kind = r.obj === undefined ? undefined : this.objects[r.obj]?.kind;
          if (all !== null) { const text = r.obj === undefined ? r.text : refText.get(r.obj); all = text === undefined ? null : all + text; }
          // (one whose text is not known stands as itself, which no reference's text has)
          const says = r.obj === undefined ? r.text : this.shownBy(r.obj, refText) ?? OBJECT_CHAR;
          if (r.obj !== undefined) line.fields.push([line.text.length, line.text.length + says.length]);
          line.text += says;
          if (r.obj === undefined) pieces[pieces.length - 1] += r.text;
          // (Word's field that shows nothing, an index entry's say, leaves its words together)
          else if (kind === 'field' && showsNothing(this.objects[r.obj])) continue;
          // (another reference too, which is not known yet itself: what it showed is part of what this one did)
          else if (kind === 'field' || kind === 'si' || kind === 'form' || kind === 'cite' || kind === 'ref') { pieces.push(''); room.push(this.shows(r.obj!, refText) ? 1 : 0); }
          else if (kind === 'seq') { whole = false; room.push(this.shows(r.obj!, refText) ? 1 : 0); }
        }
        parts.set(p.runs, (got = { pieces: whole && pieces.length > 1 ? pieces : [], all: all?.trim() ?? '', room, line }));
      }
      for (const m of marks) {
        between.set(m.toLowerCase(), got.pieces);
        lines.set(m.toLowerCase(), got.line);
        if (got.room.includes(1)) partly.set(m.toLowerCase(), got.room);
        if (got.all) said.set(m.toLowerCase(), got.all);
      }
    }
    const labels = this.refLabels(refText, held);
    for (const ref of this.refs) {
      const seq = this.markSeq.get(ref.mark.toLowerCase());
      // (a reference to the whole caption, or to just its number or its words, isn't one of ours, which shows the label and number)
      const target = seq !== undefined && !ref.above && !ref.page && !labels.is(seq, ref.text) ? undefined : seq;
      const marked = this.allMarks.has(ref.mark.toLowerCase());
      if (target !== undefined && !ref.above && !ref.page) this.objects[ref.id] = { kind: 'ref', target };
      // a bookmark's page, or "above" or "below" it: a field showing it
      else if (marked && (ref.page || ref.above)) this.objects[ref.id] = { kind: 'field', code: ref.page ? 'pageref' : 'abovebelow', target: ref.mark };
      // a bookmark's text, when it is its whole paragraph (else Word's text, as a bookmark here is a paragraph)
      else if (marked && ref.text.trim() && ([markText, labels.paras, said].some((m) => (m !== markText || !partly.has(ref.mark.toLowerCase())) && m.get(ref.mark.toLowerCase()) === ref.text.trim()) || (hasPieces(ref.text.trim(), between.get(ref.mark.toLowerCase()) ?? [], partly.get(ref.mark.toLowerCase())) && !isPartOf(ref.text.trim(), lines.get(ref.mark.toLowerCase())!)))) this.objects[ref.id] = { kind: 'field', code: 'ref', target: ref.mark };
      else { plain.set(ref.id, ref.text); delete this.objects[ref.id]; }
    }
    // (one showing a paragraph's number, a heading's say: Word's field, showing the number Word last gave it, so Word still updates it)
    for (const ref of this.refs) {
      if (!ref.number || !ref.text) continue;
      plain.delete(ref.id);
      this.objects[ref.id] = { kind: 'field', code: 'word', instr: ref.number, text: ref.text, target: ref.mark };
    }
    if ([...plain.values()].some((s) => s.trim())) this.warn('fields');
    if (!plain.size) return;
    const shown = (r: TextRun): TextRun => {
      const { obj: _o, ...style } = r;
      return { ...style, text: plain.get(r.obj!) ?? '' };
    };
    for (const p of this.out) p.runs = p.runs.map((r) => (r.obj === undefined || !plain.has(r.obj) ? r : shown(r)));
    // and in text held inside objects (table cells, text boxes) and headers and footers
    const seen = new WeakSet<object>();
    const walk = (v: unknown): void => {
      if (!v || typeof v !== 'object' || seen.has(v)) return;
      seen.add(v);
      if (Array.isArray(v)) {
        for (let i = 0; i < v.length; i++) {
          const r = v[i] as Partial<TextRun> | null;
          if (r && typeof r === 'object' && r.text === OBJECT_CHAR && typeof r.obj === 'number' && plain.has(r.obj)) v[i] = shown(r as TextRun);
          else walk(r);
        }
      } else for (const x of Object.values(v)) walk(x);
    };
    walk(this.objects);
    walk(this.out.map((p) => p.ps.section));
    walk(this.firstHf);
    walk(this.lastHf);
  }

  // ---------------------------------------------------------------- pictures and structures

  /**
   * A Word shape's outline as one of the library's: ours by its name ("Shape 3"), else Word's
   * preset of the same look (none for a plain rectangle, which is a text box).
   */
  private shapeGeo(spPr: Element | null, name: string): string | undefined {
    const mine = /^Shape (\d+)$/.exec(name);
    const kept = mine ? this.model?.geos?.[Number(mine[1])] : undefined;
    if (kept && GEO_BY_ID.has(kept)) return kept;
    const prst = kid(spPr, 'prstGeom')?.getAttribute('prst');
    if (!prst || prst === 'rect') return undefined;
    return GEOS.find((g) => g.prst === prst)?.id;
  }

  /**
   * A shape's solid fill as "#rrggbb": an RGB colour as given, a theme colour (a:schemeClr, Shape
   * Fill ▸ Theme Colors) from the document's theme with its lighter and darker changes (lumMod,
   * lumOff...: ECMA-376 part 1, 20.1.2.3), a system colour as last shown. Null when there is none to read.
   */
  private solidFillOf(spPr: Element | null): string | null {
    return this.colourOf(kids(kid(spPr, 'solidFill'))[0]);
  }

  /** A figure's outline and shadow (readLook), its outline's color a theme color too, as its fill's is. */
  private lookOn(spPr: Element | null): FigureLook | null {
    return readLook(spPr, (ln) => this.solidFillOf(ln));
  }

  /** A DrawingML colour element (a:srgbClr, a:schemeClr, a:sysClr) as "#rrggbb", as solidFillOf reads it. */
  private colourOf(c: Element | undefined): string | null {
    if (!c) return null;
    const ok = (v: string | null | undefined) => (v && /^[0-9a-f]{6}$/i.test(v) ? v : null);
    let hex: string | null = null;
    if (c.localName === 'srgbClr') hex = ok(c.getAttribute('val'));
    // (a system color without the color it last was: the window's is white, the rest black; a preset color by its name,
    // ST_PresetColorVal, ECMA-376 Part 1, 20.1.10.48)
    else if (c.localName === 'sysClr') hex = systemColorHex(c);
    else if (c.localName === 'prstClr') hex = presetColorHex(c.getAttribute('val') ?? '');
    else if (c.localName === 'scrgbClr' || c.localName === 'hslClr') hex = partsColorHex(c);
    else if (c.localName === 'schemeClr') {
      const theme = this.themeColors();
      const v = c.getAttribute('val') ?? '';
      // (the text and background names stand for the theme's dark and light colors as the document's color map has them, Word's own by default)
      hex = theme ? ok(themeColorHex(theme, v, this.schemeNames())) : null;
    }
    return hex ? applyColorMods(hex, kids(c)).toLowerCase() : null;
  }

  private drawing(el: Element, r: RProps, ctx: Ctx): void {
    const box = kid(el, 'inline') ?? kid(el, 'anchor');
    if (!box) return;
    const ext = kid(box, 'extent');
    const shown = { w: fromEmuOr(ext?.getAttribute('cx')), h: fromEmuOr(ext?.getAttribute('cy')) };
    // a figure named in the Selection Pane: which of ours it is goes by the name it would have had
    const pr = kid(box, 'docPr');
    const name = this.model?.floats?.[Number(pr?.getAttribute('id'))]?.was ?? ownName(pr, box) ?? pr?.getAttribute('name') ?? '';
    // alt text: a structure's own, not the description by SMILES written when it has none
    const descr = kid(box, 'docPr')?.getAttribute('descr')?.trim() ?? '';
    const alt = descr && !isMadeAlt(descr) ? { alt: descr } : {};
    // in the line: its own name and hidden mark (a floating figure keeps them on its float)
    const pane = box.localName === 'inline' ? this.paneOf(pr, box) : {};
    const wordPr = Object.keys(pane).length ? { wordPr: pane } : {};
    const data = kid(box, 'graphic', 'graphicData');
    const pic = kid(data, 'pic');
    const wsp = kid(data, 'wsp');
    // ink drawn in Word: each of its lines, where it is
    const part = kid(data, 'contentPart'), ink = part && this.wordInk(part);
    if (ink) {
      const base = this.floatOf(box, null, shown.w, shown.h), { align: _, ...float } = base ?? { wrap: 'front' as const, x: 0, y: 0 };
      // (each line takes the ink's place in the stack, in their order, not the ink itself)
      const own = base && this.stack[this.stack.length - 1]?.fl === base ? this.stack.pop()! : null;
      // (Word's own name for it is not one given in the Selection Pane)
      if (/^Ink \d+$/.test(float.name ?? '')) delete float.name;
      // (each line is given the name)
      if (float.name !== undefined) float.name = keptName(float.name);
      ink.pieces.forEach((p, k) => {
        const fl: Float = { ...float, x: round(float.x + p.x), y: round(float.y + p.y) };
        if (own) this.stack.push({ ...own, fl, sub: k });
        this.emitObject(ctx, { kind: 'textbox', geo: p.geo, runs: [], w: round(p.w), h: round(p.h), float: fl, fill: p.color, ...(p.transparency ? { clear: p.transparency } : {}), ...pagePenField(p.highlighter ? 'highlighter' : 'pen', p.transparency) }, r);
      });
      return;
    }
    // a text box, or a shape with no text in it (Word's Insert > Shapes)
    if (wsp && this.wordShape(wsp, name, shown, (look) => (box.localName === 'anchor' ? this.floatOf(box, look, shown.w, shown.h) : null) ?? { wrap: 'topBottom' as const, x: 0, y: 0, ...(box.localName === 'inline' ? { inline: true } : {}) }, r, ctx)) return;
    const chartEl = kid(data, 'chart');
    if (!pic && chartEl) {
      // a chart: Word's own (its numbers come from what Word cached), or ours when it charts the same numbers
      const path = this.relTarget(rAttr(chartEl, 'id'));
      const got = path ? readChart(this.pkg, path, shown.w, shown.h, this.themeColors()) : null;
      if (!got) { this.warn('shapes'); return; }
      const mine = new RegExp(`^${CHART_NAME} (\\d+)$`).exec(name);
      const stored = mine ? this.model?.charts?.[Number(mine[1])] : undefined;
      // (checked as a pasted chart is: with anything in it that isn't sound, the chart is read as Word has it)
      const kept = soundChart(stored) ? stored : undefined;
      if (stored && !kept) this.warn('drawingTooLarge');
      // (and, in files with its print, still the same type with the same look: not changed in Word)
      const print = mine ? this.model?.chartPrints?.[Number(mine[1])] : undefined;
      // (one with more points than are read of a chart is compared with our copy whole: sameAsPart)
      const own = kept ? ownChart(this.pkg, path!, String(Number(mine![1])), () => ({ ...kept, ...(print !== undefined ? { pr: print } : {}) }), this.themeColors(), undefined, shown.w, shown.h, () => {
        if (!sameAsPart(this.pkg, path!, kept, got) || (typeof print === 'string' && !chartPrintMatches(print, got))) return null;
        // (ours: with the workbook embedded beside it when that was the chart's original, coordinators #736)
        return withFileBook(freshBox(kept), kept, got);
      }) : null;
      const ours = !!own, chosen = own ?? sizedBox(got.box, shown.w, shown.h);
      // (Word's own chart, at whatever size it is shown: what of it can't be kept is said)
      if (!ours && got.partial) this.warn('chartParts');
      if (chosen.cut) this.warn('chartCut');
      for (const l of got.lost ?? []) this.warnings.add(chartLostWarning(l));
      if (got.bookTooBig) this.warn('chartBook');
      const float = box.localName === 'anchor' ? this.floatOf(box, null, shown.w, shown.h) : null;
      this.emitObject(ctx, { kind: 'picture', src: chartBoxPng(chosen, shown.w, shown.h), w: round(shown.w), h: round(shown.h), px: { w: chosen.chart.w, h: chosen.chart.h }, chart: chosen, ...(float ? { float } : {}), ...wordPr, ...alt }, r);
      return;
    }
    const group = kid(data, 'wgp');
    if (!pic && !group) { this.warn('shapes'); return; }
    const float = box.localName === 'anchor' ? this.floatOf(box, pic ? this.lookOn(kid(pic, 'spPr')) : null, shown.w, shown.h) : null;
    // one of our structures (or diagrams): its drawing from our part
    const ours = new RegExp(`^${DRAWING_NAME} (\\d+)$`).exec(name);
    const m = ours ? this.model?.drawings?.[Number(ours[1])] : undefined;
    const look = pic ? this.lookOn(kid(pic, 'spPr')) : null;
    // (checked before it is compared with the file's: a damaged one can't be drawn to compare)
    const damaged = !!m?.contents && !this.soundDrawing(m);
    const unchanged = !!m?.contents && !damaged && this.isOurDrawing(m, pic, descr, group);
    const mineNow = unchanged && this.mayUseDrawing(m);
    // one of ours by its name whose picture is no longer the one written: Word's picture
    if (m?.contents && !mineNow) this.warn(unchanged || damaged ? 'drawingTooLarge' : !pic && group ? 'diagramChanged' : 'drawingChanged');
    if (m?.contents && mineNow) {
      // cropped or recoloured in Word: the structure (whole, and in its colors), with them kept to save back to Word
      const wordLook = this.wordLookOf(pic, m);
      if (wordLook) this.warn('drawingCrop');
      // (the size it is shown at, uncropped)
      const c = wordLook?.crop;
      const fullW = c ? shown.w / cropFraction(c.l, c.r) : shown.w;
      const natural = shownSize({ w: m.w, h: m.h }, 1, this.textW);
      const scale = Math.abs(natural.w - fullW) < 0.75 || m.w <= 0 ? undefined : round(fullW / m.w, 1e4);
      // a diagram's shapes may have been typed into in Word: their words go back into its text
      const contents = group ? retypedDiagram(structuredClone(m.contents), groupTexts(group)) : structuredClone(m.contents);
      // turned and flipped as a whole (Arrange > Rotate), on the picture or on the group of shapes
      const turn = xfrmTurn(kid(pic ? kid(pic, 'spPr') : kid(group!, 'grpSpPr'), 'xfrm'));
      this.emitObject(ctx, { kind: 'drawing', contents, scale, ...(m.frame ? { frame: structuredClone(m.frame) } : {}), ...(look ? { look } : {}), ...(float ? { float } : {}), ...wordPr, ...altOf(contents, m.alt, descr), ...turn, ...(m.ole ? { ole: m.ole } : {}), ...this.originalOf(m), ...(wordLook ? { wordLook: { ...wordLook, print: contentsPrint(contents) } } : {}) }, r);
      return;
    }
    // Word's own group of pictures (pictures kept together, such as a trace over its table): each picture where the group puts it
    if (!pic && group) { this.wordGroup(group, box, shown, r, ctx, float); return; }
    if (!pic) { this.warn('shapes'); return; }
    this.wordPicture(pic, name, { ...alt, ...wordPr }, shown, r, ctx, look, float);
  }

  /**
   * A shape of Word's (wps:wsp) as one of ours: a text box with its text, fill, line and place, or
   * a shape with no text in it, empty; a line or connector as an arrow, a shape of its own geometry
   * as a freeform (wordPaths), one the library has no shape for as a box. False (nothing added) for
   * one not read here. `place` is where it goes, given its frame and shadow; `inGroup`: one of a
   * Word group's shapes, whose boxes keep their height. A line, connector or outline of its own is
   * turned and flipped with its group (`groupTurn`); a box or text box is placed where the group
   * puts it but stays upright, as one turned on its own does.
   */
  private wordShape(wsp: Element, name: string, shown: { w: number; h: number }, place: (look: FigureLook | null) => Float, r: RProps, ctx: Ctx, inGroup = false, /** The Word group's turn and flips, when it has any. */ groupTurn?: Turn): boolean {
    const spPr = kid(wsp, 'spPr');
    const content = kid(wsp, 'txbx', 'txbxContent');
    const ext = kid(spPr, 'xfrm', 'ext');
    const emu = { w: emuOf(ext?.getAttribute('cx')) || 0, h: emuOf(ext?.getAttribute('cy')) || 0 };
    // ink drawn here: ink again, as Word has it now (one turned in Word, or with text put in it, is read as Word's own shape)
    const ink = content || groupTurn || Number(kid(spPr, 'xfrm')?.getAttribute('rot')) ? null : readInkXml(name, spPr, shown.w, shown.h, (f) => this.colourOf(kids(f)[0]), xfrmTurn(kid(spPr, 'xfrm')));
    if (ink) {
      this.emitObject(ctx, { kind: 'textbox', geo: ink.geo, runs: [], w: round(shown.w), h: round(shown.h), float: place(null), fill: ink.look.color, ...(ink.look.transparency ? { clear: ink.look.transparency } : {}), ...(ink.pen ? { pen: ink.pen } : {}) }, r);
      return true;
    }
    // (its own turn and flips, with its group's round them: what a preset shape or its text would have to be turned by)
    const own = xfrmTurn(kid(spPr, 'xfrm'));
    const turn = groupTurn ? turnInGroup(own, groupTurn) : own;
    if (content) {
      // a text box: its text, fill, line and place (what it has none of its own of, from the shape style)
      const st = this.shapeStyle(wsp, spPr);
      const look = styledLook(this.lookOn(spPr), spPr, st);
      const fillClr = this.solidFillOf(spPr);
      const grad = gradOf(kid(spPr, 'gradFill'));
      // (its own solid fill with no color that can be read: none, as a freeform's has it, rather than white over what is behind it; said, fillUnread)
      const fill = whollyClear(spPr) ? undefined : fillClr ?? (kid(spPr, 'noFill') || kid(spPr, 'solidFill') ? undefined : grad?.fill) ?? st.fill ?? undefined;
      // (a fill it asks for that can't be read here, its own or its style's: the box comes in unfilled, and that is said)
      if (this.fillUnread(spPr, st, fill, fillClr)) this.warn('fills');
      const float = place(look);
      // (comments on its text, which keeps no comment marks of its own here, go on the text box; one round the box goes on
      // round it, up to its end, which files saved here before could have inside the box)
      const met = this.cmtMetList.length, open = this.cmtOpen, endsWas = this.cmtEnds;
      this.cmtOpen = new Set();
      this.cmtEnds = new Set();
      const { runs: marked, paras, cmtLeft } = this.boxText(content, true);
      const ends = this.cmtEnds, begun = this.cmtOpen;
      this.cmtOpen = open;
      this.cmtEnds = endsWas;
      const runs = marked.some((x) => x.cmt) ? rt.normalizeRuns(marked.map(({ cmt: _c, ...x }) => x)) : marked;
      let geo = groupTurn ? this.shapeGeo(spPr, name) : flippedArrow(this.shapeGeo(spPr, name), own);
      // (a preset the library has no shape for: a plain box, as a shape with no text is, and said so)
      const prst = kid(spPr, 'prstGeom')?.getAttribute('prst');
      // (nor one with no geometry at all)
      if (!geo && !kid(spPr, 'custGeom') && prst !== 'rect') this.warn('boxes');
      // a shape of its own geometry (one outline, not turned): that outline, flipped with its group, and
      // turned with it when the group's turn leaves the box as it is (half turns); a box can't be turned
      // by a quarter or less, so the outline then stays upright in it, and that is said
      const sideways = upright(groupTurn);
      // (a preset shape that points a way, an arrow or a triangle, in a turned or flipped group: it can't turn here)
      // (and any box in a group turned other than by half turns: it stays upright)
      // (and its text in a group where the shape and the group turn it upside down: Word turns the text with the shape, 180 degrees more under
      // a vertical flip, and not when the text is kept upright, bodyPr upright; ECMA-376 Part 1, 20.1.7.6 xfrm, 21.1.2.1.1 bodyPr; here it stays upright)
      // (also for a box of an outline of its own: the outline turns with the group, but its text can't, and the maintainer wants that said, tests/postmerge-1163)
      const keepsUpright = ['1', 'true'].includes(kid(wsp, 'bodyPr')?.getAttribute('upright') ?? '');
      const text = runs.some((q) => q.text.trim()) && !keepsUpright;
      if (sideways || upright(turn) || (geo && looksTurned(turn, geo === this.shapeGeo(spPr, name) ? geo : 'rect')) || (text && textUpsideDown(own, groupTurn))) this.warn('upright');
      if (!geo && kid(spPr, 'custGeom')) {
        // (one turned on its own is read unturned, upright in its box, and said; as is one in a quarter-turned group)
        const paths = own.rot ? null : wordShapePaths(spPr, shown.w, shown.h, emu, sideways ? { ...groupTurn, rot: 0 } : groupTurn);
        if (paths?.cut) this.warn(paths.thinnedOnly ? 'pathsThinned' : 'pathsCut');
        const one = paths ? wordOutlines(paths) : [];
        if (one.length === 1 && one[0].closed) geo = compoundPathId(one[0].all, { x1: 0, y1: 0, x2: shown.w, y2: shown.h });
        else if (!(paths?.cut && !paths.length)) this.warn('boxes');
      }
      // a box in a group (a diagram's, opened as Word has it): its height kept, and its text in
      // the middle when Word has it there, rather than the box shrinking to its text
      if (!geo && inGroup && kid(wsp, 'bodyPr')?.getAttribute('anchor') === 'ctr') geo = 'rect';
      const o: DocObject = { kind: 'textbox', runs, w: round(shown.w), float, ...(geo ? { geo, h: round(shown.h) } : inGroup ? { h: round(shown.h) } : {}), ...(paras.some((q) => Object.keys(q).length) ? { paras } : {}), ...(grad && !whollyClear(spPr) ? { wfill: grad.xml } : {}), ...(fill ? { fill } : {}), ...(look ? { look } : {}) };
      this.emitObject(ctx, o, r);
      for (const id of ends) if (this.cmtOpen.delete(id)) this.cmtSide.delete(id); else this.cmtEnds?.add(id);
      // (one that begins in it and ends further on goes on over the text up to there)
      for (const id of begun) if (this.endsAfter(id, wsp)) this.cmtOpen.add(id);
      // (and one on a point in a text box with no text; in a table's cell all go on the table)
      if (!ctx.cell) this.cmtOnObject(met, this.piece(ctx).runs, cmtLeft);
      return true;
    }
    // a shape with no text in it (Word's Insert > Shapes): one of ours, empty
    let bareGeo = spPr && (kid(spPr, 'prstGeom') || kid(spPr, 'custGeom')) ? this.shapeGeo(spPr, name) ?? (kid(spPr, 'prstGeom')?.getAttribute('prst') === 'rect' ? 'rect' : null) : null;
    // a line, connector or shape of its own geometry: as arrows and freeforms
    if (!bareGeo && this.wordPaths(wsp, spPr, shown, emu, place, r, ctx, groupTurn)) return true;
    // a shape of Word's the library has no shape for: a box, with its fill and outline (said so)
    if (!bareGeo && kid(spPr, 'prstGeom')) { bareGeo = 'rect'; this.warn('boxes'); }
    if (!bareGeo) return false;
    const st = this.shapeStyle(wsp, spPr);
    const look = styledLook(this.lookOn(spPr), spPr, st);
    const fillClr = this.solidFillOf(spPr);
    const grad = gradOf(kid(spPr, 'gradFill'));
    // (its own solid fill with no color that can be read: none, as in a text box)
    const fill = whollyClear(spPr) ? undefined : fillClr ?? (kid(spPr, 'noFill') || kid(spPr, 'solidFill') ? undefined : grad?.fill) ?? st.fill ?? undefined;
    if (this.fillUnread(spPr, st, fill, fillClr)) this.warn('fills');
    const float = place(look);
    // (a box in a group turned other than by half turns stays upright, and one that points a way stays as it was: said)
    if (upright(turn) || looksTurned(turn, bareGeo)) {
      const flipped = groupTurn ? bareGeo : flippedArrow(bareGeo, own);
      if (flipped === bareGeo) this.warn('upright'); else bareGeo = flipped;
    }
    this.emitObject(ctx, { kind: 'textbox', geo: bareGeo, runs: [], w: round(shown.w), h: round(shown.h), float, ...(grad && !whollyClear(spPr) ? { wfill: grad.xml } : {}), ...(fill ? { fill } : {}), ...(look ? { look } : {}) }, r);
    return true;
  }

  /**
   * What a Word shape's style (wps:style) gives it where it has no fill or line of its own: the fill's colour (a:fillRef; none for
   * index 0, ECMA-376 Part 1, 20.1.4.2.10; an index of 1001 or
   * more is one of the theme's background fills: backgroundFill), `fillLost` when it asks for one this reader can't give, and the line's colour (a:lnRef;
   * null for index 0, no line, undefined when the style says nothing: no reference, or one with no index, which is no reference).
   */
  private shapeStyle(wsp: Element, spPr: Element | null): { fill: string | null; fillLost: boolean; line: string | null | undefined } {
    const fillRef = kid(wsp, 'style', 'fillRef'), lnRef = kid(wsp, 'style', 'lnRef');
    const fi = styleIdx(fillRef), li = styleIdx(lnRef);
    const ownFill = ['solidFill', 'gradFill', 'pattFill', 'blipFill', 'noFill', 'grpFill'].some((n) => kid(spPr, n));
    let fill: string | null = null;
    // (index 1000 is no fill too, as 0 is)
    const asks = !ownFill && fi !== null && fi > 0 && fi !== 1000 && !(fi > 1000 && this.backgroundFills()[fi - 1001]?.localName === 'noFill');
    if (asks) fill = fi < 1000 ? this.colourOf(kids(fillRef)[0]) : this.backgroundFill(fi, kids(fillRef)[0]);
    const fillLost = asks && !fill;
    const line = li === null ? undefined : li === 0 ? null : this.colourOf(kids(lnRef)[0]) ?? '#000000';
    return { fill, fillLost, line };
  }

  /** The theme's background fills (a:bgFillStyleLst), in order. */
  private backgroundFills(): Element[] {
    return this.bgFills ??= (() => {
      const th = this.optionalXml(this.pkg.relOfType(this.main, DOCX_REL.theme), 'damagedTheme');
      return kids(th?.getElementsByTagNameNS('*', 'bgFillStyleLst')[0]);
    })();
  }
  private bgFills: Element[] | null = null;

  /**
   * The colour of the theme's background fill a style reference's index of 1001 or more names (ECMA-376 Part 1, 20.1.4.2.10
   * fillRef: 1001 is the first): a solid fill's, or a gradient's first, with `ref`, the reference's own colour, where it says
   * phClr (the placeholder colour, 20.1.10.54 ST_SchemeColorVal). Null for a picture or pattern, or one that isn't there.
   */
  private backgroundFill(idx: number, ref: Element | undefined): string | null {
    const f = this.backgroundFills()[idx - 1001];
    const c = f?.localName === 'solidFill' ? kids(f)[0] : f?.localName === 'gradFill' ? kids(kid(f, 'gsLst', 'gs'))[0] : undefined;
    if (c?.localName !== 'schemeClr' || c.getAttribute('val') !== 'phClr') return this.colourOf(c);
    const own = this.colourOf(ref);
    return own && applyColorMods(own.slice(1), kids(c)).toLowerCase();
  }

  /**
   * Whether a shape asks for a fill this reader can't give: the style's unreadable one (shapeStyle's fillLost), or its own (a pattern or picture, one it
   * couldn't read, or the group's, which isn't read: a:grpFill).
   */
  private asksFill(spPr: Element | null, st: { fillLost: boolean }): boolean {
    return st.fillLost || ['solidFill', 'gradFill', 'pattFill', 'blipFill', 'grpFill'].some((n) => kid(spPr, n));
  }

  /** Whether a shape that is kept came in without the fill it asks for (asksFill): its own solid fill whose color could not be read included. */
  private fillUnread(spPr: Element | null, st: { fillLost: boolean }, fill: string | null | undefined, fillClr: string | null): boolean {
    // (one that is wholly see-through is none)
    if (whollyClear(spPr)) return false;
    return (!fill && this.asksFill(spPr, st)) || (!fillClr && !kid(spPr, 'noFill') && !!kid(spPr, 'solidFill'));
  }

  /**
   * A line, connector or shape of its own geometry of Word's (wordShapePaths): each open path an
   * arrow (with Word's line ends, color, width and dashes) in a figure of its own, each closed one a
   * freeform shape with its fill and outline. False (nothing added) when it is none of these.
   */
  private wordPaths(wsp: Element, spPr: Element | null, shown: { w: number; h: number }, emu: { w: number; h: number }, place: (look: FigureLook | null) => Float, r: RProps, ctx: Ctx, groupTurn?: Turn): boolean {
    const paths = wordShapePaths(spPr, shown.w, shown.h, emu, groupTurn);
    if (!paths) return false;
    if (paths.cut) this.warn(paths.thinnedOnly ? 'pathsThinned' : 'pathsCut');
    const ln = kid(spPr, 'ln');
    // the line: its own, or the shape style's (wps:style's a:lnRef) when it gives none; a style line of index 0 is no line (20.1.4.2.19 lnRef idx)
    const st = this.shapeStyle(wsp, spPr);
    const ownLine = hasOwnLine(ln);
    // (a wholly see-through one is none, as is such a fill)
    const clearFill = whollyClear(spPr);
    const lineClr = ln && (kid(ln, 'noFill') || whollyClear(ln)) ? null : this.solidFillOf(ln) ?? (!ownLine && st.line === null ? null : st.line ?? (ln ? '#000000' : null));
    // the fill, when the shape gives none of its own: the shape style's (a:fillRef)
    const styleFill = st.fill;
    // (a fill it asks for, its own or the style's, that can't be read here: said where a shape is left unfilled or gone for it)
    const asksFill = this.asksFill(spPr, st);
    const width = ln?.getAttribute('w') ? fromEmuOr(ln.getAttribute('w'), 0.75) : 0.75;
    const dash = kid(ln, 'prstDash')?.getAttribute('val') ?? customDash(ln);
    const dashed = !!dash && dash !== 'solid';
    const shadow = readLook(spPr)?.shadow;
    const outlines = wordOutlines(paths);
    if (outlines.length > 1) {
      // (one shape's name on every figure it comes in as: as much of it as a name here has room for)
      const one = place;
      place = (look) => { const fl = one(look); if (fl.name !== undefined) fl.name = keptName(fl.name); return fl; };
    }
    for (const p of outlines) {
      const every = p.all.flat();
      const xs = every.map((q) => q.x), ys = every.map((q) => q.y);
      const box = { x1: minOf(xs), y1: minOf(ys), x2: maxOf(xs), y2: maxOf(ys) };
      const tail = p.pts[0], head = p.pts[p.pts.length - 1];
      const loop = Math.hypot(head.x - tail.x, head.y - tail.y) < 0.5;
      const closed = p.closed;
      if (closed || loop) {
        // a freeform shape (an open one that ends where it starts: its outline only)
        // (one with no height or no width is no shape here: said, as in a group of cy="0")
        if (box.x2 - box.x1 < 0.01 || box.y2 - box.y1 < 0.01) { if (closed && (box.x2 - box.x1 > 0.01 || box.y2 - box.y1 > 0.01)) this.warn('shapes'); continue; }
        const fill = closed && p.filled && !clearFill ? this.solidFillOf(spPr) ?? (kid(spPr, 'gradFill') ? gradOf(kid(spPr, 'gradFill'))?.fill : undefined) ?? styleFill ?? undefined : undefined;
        // (one kept for its outline is unfilled, and said so; one left out for having nothing else to show is said to be left out)
        if (closed && p.filled && !fill && asksFill && !clearFill) this.warn(lineClr ? 'fills' : 'shapes');
        if (!fill && !lineClr) continue;
        const look: FigureLook = { ...(lineClr ? { frame: round(width) } : {}), ...(lineClr && lineClr !== '#000000' ? { frameColor: lineClr } : {}), ...(shadow ? { shadow } : {}) };
        const fl = place(look);
        if (!fl.inline) { fl.x = round(fl.x + box.x1); fl.y = round(fl.y + box.y1); }
        this.emitObject(ctx, { kind: 'textbox', geo: closed ? compoundPathId(p.all, box) : freeformId(p.pts, box, false), runs: [], w: round(box.x2 - box.x1), h: round(box.y2 - box.y1), float: fl, ...(fill ? { fill } : {}), ...(look.frame || look.shadow ? { look } : {}) }, r);
        continue;
      }
      if (!lineClr) continue;
      // Word's "head end" is where the line starts, its "tail end" where it finishes
      const end = (n: string) => { const e = kid(ln, n); const t = e?.getAttribute('type'); return t && t !== 'none' ? e : null; };
      const atStart = end('headEnd'), atEnd = end('tailEnd');
      const pts = atStart && !atEnd ? [...p.pts].reverse() : p.pts;
      const one = atEnd ?? atStart;
      const size = (k: string | null | undefined) => (k === 'sm' ? 0.6 : k === 'lg' ? 1.5 : 1);
      const lw = Math.max(width, 0.5);
      const a = pts[0], b = pts[pts.length - 1];
      // (one straight segment is a straight arrow; anything else follows its path, as curves)
      const straight = pts.length === 4 && [pts[1], pts[2]].every((q) => Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) < 1e-6 * Math.max(1, Math.hypot(b.x - a.x, b.y - a.y) ** 2));
      const pad = 2 + lw * 4 * size(one?.getAttribute('w'));
      const frame = { x: round(box.x1 - pad), y: round(box.y1 - pad), w: round(box.x2 - box.x1 + 2 * pad), h: round(box.y2 - box.y1 + 2 * pad) };
      const arrow: Arrow = {
        id: 1, tail: { x: a.x, y: a.y }, head: { x: b.x, y: b.y }, headStyle: one ? 'full' : 'none', tailStyle: atStart && atEnd ? 'full' : 'none',
        headType: one?.getAttribute('type') === 'arrow' ? 'angle' : 'solid', line: dashed ? 'dashed' : 'solid', noGo: false, equilibrium: false, sweep: 0,
        headLength: lw * 10 * size(one?.getAttribute('len')), headWidth: lw * 2.5 * size(one?.getAttribute('w')), lineWidth: round(width),
        ...(lineClr !== '#000000' ? { color: lineClr } : {}),
        ...(straight ? {} : { bez: pts.slice(1, -1).map((q) => chordLocal(a, b, q)) }),
      };
      // (floating where the line is; one in line with the text stays in the line)
      const fl = place(null);
      if (!fl.inline) { fl.x = round(fl.x + frame.x); fl.y = round(fl.y + frame.y); }
      this.emitObject(ctx, { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [arrow], shapes: [] }, frame, ...(fl.inline ? {} : { float: fl }) }, r);
    }
    return true;
  }

  /**
   * A group of pictures Word made (Group, or pasted as one), not one of ours: each picture is a
   * figure of its own, placed where the group has it and grouped with the rest (as Arrange >
   * Group does), so they move together. A group in the line becomes figures above and below the
   * text at the paragraph. Its shapes and text boxes are read as text boxes and shapes of ours,
   * placed and grouped the same way (so one of our diagrams changed in Word opens as Word has it),
   * its lines and connectors as arrows; anything else in it is left out (and said so).
   */
  private wordGroup(group: Element, box: Element, shown: { w: number; h: number }, r: RProps, ctx: Ctx, float: Float | null): void {
    // (the group's place as the caller read it, once: reading it again would leave the first in the stack with no figure)
    const base: Float = float ?? { wrap: 'topBottom', x: 0, y: 0, gapTop: 0, gapBottom: 0 };
    // (each picture takes the group's place in the stack, not the group itself)
    const at = this.stack.findIndex((e) => e.fl === base);
    const base0 = at >= 0 ? this.stack.splice(at, 1)[0] : null;
    const rh = base0 ? base0.rh : null;
    const g = this.newGroup();
    const pics = groupPictures(group);
    if (pics.skipped) this.warn('shapes');
    // (written back as one group while its pictures stay together in this paragraph: audit G2-14)
    const root = groupSpace(kid(group, 'grpSpPr', 'xfrm'));
    // the group's own space to points on the page, at the size it is shown
    // (a group shown with no width or height where its children have one keeps their size on that side: points per EMU)
    const kx = root.ext.w > 0 ? (shown.w > 0 ? shown.w / root.ext.w : 1 / EMU) : 0, ky = root.ext.h > 0 ? (shown.h > 0 ? shown.h / root.ext.h : 1 / EMU) : 0;
    // the group turned or flipped as a whole (its own a:xfrm): each picture's middle flipped and
    // turned round the group's middle, and the picture turned and flipped with it
    const gt = xfrmTurn(kid(group, 'grpSpPr', 'xfrm'));
    // (the middle it turns about: of the size the group is drawn at, which is its children's where it has none of its own on a side, not the size it is shown at)
    const whole = gt.rot || gt.flipH || gt.flipV ? [{ x: root.ext.w / 2, y: root.ext.h / 2, turn: gt }] : [];
    // where a member's top left goes, in points, and the turn it takes with it: its middle flipped and turned about the middle of
    // each turned group it is in, the innermost first
    const placed = ({ x, y, w, h, turns }: { x: number; y: number; w: number; h: number; turns: GroupTurn[] }): { x: number; y: number; turn?: Turn } => {
      let cx = (x + w / 2) * kx, cy = (y + h / 2) * ky;
      let turn: Turn | undefined;
      for (const g of [...turns, ...whole]) {
        const a = ((g.turn.rot ?? 0) * Math.PI) / 180, mx = g.x * kx, my = g.y * ky;
        const dx = g.turn.flipH ? mx - cx : cx - mx, dy = g.turn.flipV ? my - cy : cy - my;
        cx = mx + dx * Math.cos(a) - dy * Math.sin(a);
        cy = my + dx * Math.sin(a) + dy * Math.cos(a);
        turn = turn ? turnInGroup(turn, g.turn) : g.turn;
      }
      return { x: cx - (w * kx) / 2, y: cy - (h * ky) / 2, turn };
    };
    let left = false;
    const onePicture = (found: (typeof pics.found)[number]): void => {
      const { pic, w, h } = found;
      const size = { w: round(w * kx), h: round(h * ky) };
      if (size.w <= 0 || size.h <= 0) { if (w > 0 || h > 0) left = true; return; }
      const at = placed(found);
      // (each picture where the group puts it, its own border drawn round it; the group's effects,
      // what of them its border doesn't take, kept clear of by the text)
      const look = this.lookOn(kid(pic, 'spPr'));
      const [pl, pt] = lookExtent(look ?? undefined);
      const fl: Float = { ...base, x: round(base.x + at.x - pl), y: round(base.y + at.y - pt), group: g };
      delete fl.name;
      delete fl.effect;
      // (a group aligned on the page, centered or on the right: each picture at its own place in
      // it, from the group's left as worked out, not aligned itself)
      delete fl.align;
      const fx = box.localName === 'anchor' ? effectBeyond(box, look ?? undefined) : null;
      if (fx) fl.effect = fx;
      // (each member just above the one before it in the group's drawing order, between the group's place in the stack and the next figure's: a picture in front of a shape stays in front)
      if (rh !== null) this.stack.push({ fl, rh, seq: base0!.seq, sub: found.order });
      const pr = kid(pic, 'nvPicPr', 'cNvPr');
      const pane = this.paneOf(pr, box);
      if (pane.name) fl.name = pane.name;
      // (hidden in the Selection Pane on its own cNvPr, besides the group's: ECMA-376 Part 1, DrawingML cNvPr hidden)
      if (pane.hidden) fl.hidden = true;
      const descr = pr?.getAttribute('descr')?.trim() ?? '';
      const name = this.model?.floats?.[Number(pr?.getAttribute('id'))]?.was ?? pr?.getAttribute('name') ?? '';
      this.wordPicture(pic, name, descr ? { alt: descr } : {}, size, r, ctx, look, fl, at.turn);
    };
    const oneShape = (found: (typeof pics.shapes)[number]): void => {
      const { sp, w, h } = found;
      const size = { w: round(w * kx), h: round(h * ky) };
      // where it goes in the group, in points (worked out in points, so a group with no height or width, all its
      // connectors in a line, still puts each where its turn has it)
      // (its outline turned with it in wordShape)
      const at = placed(found);
      // (a straight line or connector may have no width or no height: read as a line still)
      if (size.w < 0 || size.h < 0 || (size.w <= 0 && size.h <= 0)) { left = true; return; }
      const place = (look: FigureLook | null): Float => {
        const [pl, pt] = lookExtent(look ?? undefined);
        const fl: Float = { ...base, x: round(base.x + at.x - pl), y: round(base.y + at.y - pt), group: g };
        delete fl.name;
        delete fl.effect;
        delete fl.align;
        const fx = box.localName === 'anchor' ? effectBeyond(box, look ?? undefined) : null;
        if (fx) fl.effect = fx;
        // (hidden in the Selection Pane on the shape's own wps:cNvPr, besides the group's: as a picture's above)
        if (yes(kid(sp, 'cNvPr')?.getAttribute('hidden') ?? null)) fl.hidden = true;
        if (rh !== null) this.stack.push({ fl, rh, seq: base0!.seq, sub: found.order });
        return fl;
      };
      // (the name '' so a shape named Shape 3 in the group isn't taken for this file's own Shape 3)
      if (!this.wordShape(sp, '', size, place, r, ctx, true, at.turn)) left = true;
    };
    // (pictures and shapes in the order the group draws them: in an inline group, which has no place in the stack, the order they are put in the text is what puts one in front of another)
    if (rh === null) {
      const inOrder = [...pics.found.map((f) => ({ at: f.order, run: () => onePicture(f) })), ...pics.shapes.map((f) => ({ at: f.order, run: () => oneShape(f) }))].sort((x, y) => x.at - y.at);
      for (const m of inOrder) m.run();
    } else {
      for (const f of pics.found) onePicture(f);
      for (const f of pics.shapes) oneShape(f);
    }
    if (left && !pics.skipped) this.warn('shapes');
  }

  /**
   * A number for a new group of floating figures, not used by any group kept in the file: the next above the highest,
   * and below GROUP_LIMIT, as every new group number is (a kept one near the limit does not push a Word group's past it).
   */
  private newGroup(): number {
    this.groups ??= groupNumberSource(Object.values(this.model?.floats ?? {}).flatMap((f) => (typeof f?.group === 'number' ? [f.group] : [])));
    return this.groups();
  }
  private groups: (() => number) | null = null;

  /** A picture (pic:pic) of Word's: its file, cropping, effects and turn. */
  private wordPicture(pic: Element, name: string, alt: { alt?: string; wordPr?: WordPane }, shown: { w: number; h: number }, r: RProps, ctx: Ctx, look: FigureLook | null, float: Float | null, outer?: Turn): void {
    const blip = kid(pic, 'blipFill', 'blip');
    const svg = blip ? Array.from(blip.getElementsByTagNameNS('*', 'svgBlip'))[0] : undefined;
    // (an SVG that isn't in the file leaves the picture beside it)
    const drawn = this.relTarget(rAttr(svg, 'embed')), beside = this.relTarget(rAttr(blip, 'embed'));
    let target = drawn && (!beside || this.pkg.bytes(drawn)) ? drawn : beside;
    // Picture Format: Word's effects, and the original when sharpening or Remove Background is worked into the blip
    const got = readPictureFx(blip, kid(pic, 'spPr'), (c) => this.colourOf(c));
    if (got.dropped) this.warn('pictureFx');
    if (got.reshaped) this.warn('pictureShape');
    // (without the original, the layer's effects stay worked in and are not done again)
    let fx = got.fx;
    const layer = got.layerFx && got.layer && !svg ? this.relTarget(got.layer) : null;
    const all = layer ? withLayerFx(got) : null;
    // (an SVG original, which Word has only a bitmap of, from our part)
    const svgSrc = all && layer ? this.svgOriginal(name, layer, target) : null;
    // (an HD Photo (.wdp), which Office usually keeps the original as, isn't shown here: the picture with the effects worked in is)
    if (all && layer && (svgSrc || this.showable(layer))) { target = layer; fx = all; }
    const mine = /^Picture (\d+)$/.exec(name);
    const tol = mine ? this.model?.pictureTol?.[Number(mine[1])] : undefined;
    if (fx?.bg && typeof tol === 'number' && tol > 0 && tol <= 1) fx.bg.tol = tol;
    const sr = kid(kid(pic, 'blipFill'), 'srcRect');
    // a negative side (an inset, which srcRect allows) is read as 0 here: Document pictures and
    // their writers (Word, OpenDocument, Rich Text, PDF) only cut, so an inset would need all of
    // them changed; spreadsheet pictures draw insets (sheet-objects.ts, pictureCrop)
    const f = (k: string) => Math.max(0, dmlFraction(sr?.getAttribute(k), 0));
    const crop = sr ? { l: f('l'), t: f('t'), r: f('r'), b: f('b') } : null;
    // turned and flipped (a:xfrm's rot in 60000ths of a degree)
    // (and, in a group turned or flipped as a whole, the group's turn with it)
    const own = xfrmTurn(kid(kid(pic, 'spPr'), 'xfrm'));
    const turn = outer ? turnInGroup(own, outer) : own;
    const more = { ...(crop && (crop.l || crop.t || crop.r || crop.b) && cropKeeps(crop.l, crop.r) && cropKeeps(crop.t, crop.b) ? { crop } : {}), ...(tidyFx(fx) ? { fx: tidyFx(fx) } : {}), ...alt, ...turn };
    this.picture(target, shown, r, ctx, look, float, more, svgSrc);
  }

  /** Whether a part is a picture in a format shown here. */
  private showable(path: string): boolean {
    const bytes = this.pkg.bytes(path);
    return !!bytes && /^image\/(png|jpeg|gif|bmp|webp|x-emf)$/.test(pictureMime(path, bytes) ?? EXT_MIME[path.split('.').pop()?.toLowerCase() ?? ''] ?? '');
  }

  /**
   * The SVG a picture with effects worked in was made from (`svgOriginals` in our part), while the bitmap of the original
   * (`layer`) or the picture shown is still the one written: another picture put in its place has neither. Found by the
   * picture's name, or for a copy Word named afresh, by both prints.
   */
  private svgOriginal(name: string, layer: string, shown: string | null): { bytes: Uint8Array; mime: string; url: string } | null {
    const all = this.model?.svgOriginals;
    if (!all || typeof all !== 'object') return null;
    const print = (path: string | null) => (path ? this.pkg.hash(path) : null);
    const l = print(layer), s = print(shown);
    const id = /^Picture (\d+)$/.exec(name)?.[1];
    const mine = id !== undefined && Object.hasOwn(all, id) ? all[Number(id)] : undefined;
    const m = mine && ((l !== null && mine.layer === l) || (s !== null && mine.shown === s)) ? mine
      : l !== null && s !== null ? Object.values(all).find((x) => x?.layer === l && x.shown === s) : undefined;
    if (!m) return null;
    const src = m.src ?? (typeof m.same === 'number' && Object.hasOwn(all, m.same) ? all[m.same]?.src : undefined);
    if (typeof src !== 'string') return null;
    // (read once, however many pictures show it: a document can use one large original in thousands of places)
    let read = this.svgRead.get(src);
    if (read === undefined) {
      try {
        const got = fromDataUrl(src);
        read = got.mime === 'image/svg+xml' && got.bytes.length ? { ...got, url: dataUrl(got.bytes, got.mime) } : null;
      } catch { read = null; }
      this.svgRead.set(src, read);
    }
    return read;
  }

  /**
   * Whether a picture named as one of our drawings is that drawing, and not one Word copied in
   * from another of our files (Word keeps the name, so the copy's number can be one this file
   * uses for something else). The picture's bytes match what was written; or, when Word has
   * stored the picture afresh, its alt text (the structure's SMILES, unless typed) still does.
   * Files from before the fingerprints were kept are taken by the name.
   */
  /** The cropping and color changes Word made to one of our structure's pictures, if any (those it shows live; not effects worked in). */
  private wordLookOf(pic: Element | null, m: DocxModel['drawings'][number]): Omit<WordLook, 'print'> | null {
    if (!pic) return null;
    const sr = kid(pic, 'blipFill', 'srcRect');
    const f = (k: string) => Math.max(0, dmlFraction(sr?.getAttribute(k), 0));
    const crop = { l: f('l'), t: f('t'), r: f('r'), b: f('b') };
    const cropped = cropKeeps(crop.l, crop.r) && cropKeeps(crop.t, crop.b) && (crop.l || crop.t || crop.r || crop.b);
    const got = readPictureFx(kid(pic, 'blipFill', 'blip'), null, (c) => this.colourOf(c)).fx;
    const fx = got ? tidyFx({ ...(got.bright ? { bright: got.bright } : {}), ...(got.contrast ? { contrast: got.contrast } : {}), ...(got.recolor ? { recolor: got.recolor } : {}), ...(got.alpha ? { alpha: got.alpha } : {}), ...(got.clear ? { clear: got.clear } : {}) }) : undefined;
    if (!cropped && !fx) return null;
    return { ...(cropped ? { crop } : {}), ...(fx ? { fx } : {}), w: m.w, h: m.h };
  }

  /** Whether the document's list of its parts and links could not be read (relsAre). */
  private listLost = false;

  private isOurDrawing(m: DocxModel['drawings'][number], pic: Element | null, descr: string, group: Element | null = null): boolean {
    if (m.png === undefined && m.alt === undefined && m.svg === undefined) return true;
    // a diagram written as a group of its shapes (Word reads that, not the picture): ours while the
    // group holds the shapes as they would be written now, in their order, by their names, places,
    // sizes and text, whatever its alt text (the person's to change, #757). Names alone are
    // generic (Rectangle 1): a shape moved or retyped in Word, or another document's diagram
    // pasted in, leaves the alt text to tell. A shape's geometry, fill or outline
    // changed in Word, a shape added or taken out there, or a picture or other shape put in the
    // group, makes it Word's whatever the alt text says: the diagram here would draw it as it was
    if (!pic && group && m.contents) {
      const want = diagramShapePrints(m.contents, this.drawingStyle);
      const have = kids(group).filter((k) => k.localName === 'wsp').map(wspPrint);
      if (want && want.length) {
        if (groupHasOtherShapes(group) || want.length !== have.length) return false;
        if (want.some((n, i) => !sameShapeLook(n, have[i]))) return false;
        if (want.every((n, i) => n === have[i])) return true;
      }
    }
    // (which picture is shown isn't known without the list of parts: the structure is still read, as no picture could be, and it is said.
    // That its own picture is in the file says nothing: a copy of the structure can be what shows it)
    if (this.listLost && pic && this.part === this.main) { this.warn('drawingUnsure'); return true; }
    const blip = kid(pic, 'blipFill', 'blip');
    const path = this.relTarget(rAttr(blip, 'embed'));
    const bytes = path ? this.pkg.bytes(path) : null;
    // (Word shows the SVG where it has both: one changed there is the picture, whatever the PNG kept for other programs)
    const svgOf = () => { const at = this.relTarget(rAttr(Array.from(blip?.getElementsByTagNameNS('*', 'svgBlip') ?? [])[0], 'embed')); return at && this.pkg.bytes(at) ? this.pkg.hash(at) : null; };
    if (m.png !== undefined && bytes && this.pkg.hash(path!) === m.png) { const svg = m.svg !== undefined ? svgOf() : null; return !svg || svg === m.svg; }
    // the SVG, which Word keeps as written: the picture is ours exactly while it is the same (the
    // alt text is the person's to change, and stays with a picture changed by Change Picture).
    // With no SVG (a file saved again by a program that leaves it out), the PNG's look tells, when
    // the file kept it (#757); without it, the alt text Change Picture keeps can't
    if (m.svg !== undefined && pic) {
      const svg = svgOf();
      if (svg || !m.ahash) return svg === m.svg;
    }
    // a PNG alone, with other bytes: Word compressed it, or another picture was put in its place
    // (Change Picture keeps the name and alt text). Its look tells them apart: compressed, nearly
    // every bit of its average hash stays; another picture's, even of the same shape, doesn't
    if (m.png !== undefined && bytes && m.ahash) {
      const old = m.ahash.length === 16;
      // (a picture's look takes its pixels to tell: once for each file)
      const key = `${old}|${path}`;
      let now = this.pictureLooks.get(key);
      if (now === undefined) this.pictureLooks.set(key, (now = old ? pngAverageHash(bytes) : pngLookHash(bytes)));
      if (now) return hashDistance(now, m.ahash) <= (old ? OLD_LOOK_BITS_CHANGED : LOOK_BITS_CHANGED);
      // a picture whose look can't be worked out here (a JPEG, or one too big): another picture of
      // the same shape keeps the name and alt text, so neither can tell; it is Word's picture
      return false;
    }
    // (a file saved before the look was kept: Word compressing the picture keeps its shape, to a
    // pixel each way, which another picture seldom has)
    const px = m.png !== undefined && bytes && path ? imageSize(bytes, pictureMime(path, bytes) ?? '') : null;
    if (px && px.w > 1 && px.h > 1 && m.w > 0 && m.h > 0) {
      const k = m.w / m.h;
      if (k < (px.w - 1) / (px.h + 1) || k > (px.w + 1) / (px.h - 1)) return false;
    }
    return m.alt !== undefined && m.alt.trim() === descr;
  }

  private pictureLooks = new Map<string, string | null>();
  /** The drawings of our part already given to a ChemDraw object, the parts whose objects have theirs, and which each got. */
  private drawingsTaken = new Set<OurDrawing>();
  private drawingsGiven = new Set<Document>();
  private drawingOf = new Map<Element, OurDrawing>();

  private partsGiven = new Set<string>();
  /** What the ChemDraw objects of each part not read yet say they are, looked at once however many headers are read before it. */
  private laterSays = new Map<string, string[]>();

  /** The ChemDraw objects of a part (each w:object's first, as `vml` reads it), with their CDX's print and alt text. */
  private chemdrawsIn(doc: Document, part: string): OurOle[] {
    const out: OurOle[] = [];
    for (const object of Array.from(doc.getElementsByTagNameNS('*', 'object'))) {
      const ole = object.getElementsByTagNameNS('*', 'OLEObject')[0], id = ole && rAttr(ole, 'id');
      if (!id || !isChemDraw(ole.getAttribute('ProgID') ?? '') || object.closest('Fallback')) continue;
      const rel = this.pkg.rels(part).get(id), print = rel && !rel.external ? this.chemdrawIn(rel.target)?.print : undefined;
      if (print) out.push({ ole, print, alt: writtenAlt(object.getElementsByTagNameNS('*', 'shape')[0]?.getAttribute('alt')?.trim() ?? '') });
    }
    return out;
  }

  /** What a ChemDraw object says it is: its CDX and its alt text. */
  private static oleKey(o: Pick<OurOle, 'print' | 'alt'>): string { return `${o.print} ${o.alt}`; }

  /** What those of the parts whose objects have no drawings yet say they are (oleKey). */
  private laterChemdraws(): string[] {
    const types: string[] = [DOCX_REL.header, DOCX_REL.footer, DOCX_REL.footnotes, DOCX_REL.endnotes], out: string[] = [];
    const parts = new Set([this.main, ...[...this.pkg.rels(this.main).values()].filter((r) => !r.external && types.includes(r.type)).map((r) => r.target)]);
    for (const part of parts) {
      if (this.partsGiven.has(part)) continue;
      let says = this.laterSays.get(part);
      if (!says) {
        says = [];
        // (a part that can't be read is told of when its turn comes)
        try { const doc = this.pkg.xml(part); if (doc) says = this.chemdrawsIn(doc, part).map((o) => DocxReader.oleKey(o)); } catch { /* none of it */ }
        this.laterSays.set(part, says);
      }
      pushAll(out, says);
    }
    return out;
  }

  /**
   * Which of our drawings each ChemDraw object of a part is. The same structure saved twice has one CDX, so those are told apart by
   * their alt text where it says which (as many objects as drawings have it); the rest are, in order, the drawings left. Only with
   * more objects than drawings is one taken for a copy (of the drawing whose alt text it has), not for one whose alt text was changed.
   * The drawings that objects of parts not read yet (the text, read after its headers) say they are stay theirs.
   */
  private giveDrawings(of: Element): void {
    const doc = of.ownerDocument;
    if (this.drawingsGiven.has(doc)) return;
    this.drawingsGiven.add(doc);
    const group = <T>(list: T[], key: (x: T) => string): Map<string, T[]> => { const m = new Map<string, T[]>(); for (const x of list) { const k = key(x), at = m.get(k); if (at) at.push(x); else m.set(k, [x]); } return m; };
    const drawings = group(Object.values(this.model?.drawings ?? {}).filter((d): d is OurDrawing => !!d?.cdx && !!d.contents && !this.drawingsTaken.has(d)), (d) => d.cdx!);
    this.partsGiven.add(this.part);
    const oles = this.chemdrawsIn(doc, this.part), later = new Map<string, number>();
    if ([...drawings.values()].some((ds) => ds.length > 1)) for (const k of this.laterChemdraws()) later.set(k, (later.get(k) ?? 0) + 1);
    for (const [print, objects] of group(oles, (o) => o.print)) {
      // (without those that objects of other parts say they are)
      const mine = (drawings.get(print) ?? []).filter((d) => { const k = DocxReader.oleKey({ print, alt: writtenAlt(d.alt ?? '') }), n = later.get(k) ?? 0; if (n) later.set(k, n - 1); return !n; });
      const byAlt = group(mine, (d) => writtenAlt(d.alt ?? ''));
      const give = (o: OurOle, d: OurDrawing) => { this.drawingOf.set(o.ole, d); this.drawingsTaken.add(d); };
      for (const [alt, same] of group(objects, (o) => o.alt)) { const ds = byAlt.get(alt); if (ds?.length === same.length) same.forEach((o, i) => give(o, ds[i])); }
      let rest = objects.filter((o) => !this.drawingOf.has(o.ole));
      const left = mine.filter((d) => !this.drawingsTaken.has(d));
      if (rest.length > left.length) {
        let more = rest.length - left.length;
        const met = new Map<string, number>();
        for (const o of rest) {
          const ds = byAlt.get(o.alt), n = met.get(o.alt) ?? 0;
          if (!ds) continue;
          met.set(o.alt, n + 1);
          if (n < ds.length) give(o, ds[n]); else if (more-- > 0) this.drawingOf.set(o.ole, ds[0]);
        }
        rest = rest.filter((o) => !this.drawingOf.has(o.ole));
      }
      const free = left.filter((d) => !this.drawingsTaken.has(d));
      rest.slice(0, free.length).forEach((o, i) => give(o, free[i]));
    }
  }

  private relTarget(id: string | null): string | null {
    if (!id) return null;
    // (relative to the part being read: the document, a header or footer, the notes)
    const rel = this.partRels().get(id);
    return rel && !rel.external ? rel.target : null;
  }

  private picture(path: string | null, shown: { w: number; h: number }, r: RProps, ctx: Ctx, look?: FigureLook | null, float?: Float | null, more: { wordPr?: WordPane; crop?: { l: number; t: number; r: number; b: number }; fx?: PictureFx; embed?: Embedded; alt?: string; rot?: number; flipH?: boolean; flipV?: boolean } = {}, /** The picture itself, in place of the file at `path` (svgOriginal). */ from: { bytes: Uint8Array; mime: string; url: string } | null = null): void {
    const bytes = from?.bytes ?? (path ? this.pkg.bytes(path) : null);
    if (shown.w <= 0 || shown.h <= 0) return;
    // (one whose file is missing, or whose file is no picture: said so)
    if (!bytes) { this.warn('pictureKinds'); return; }
    const ext = (path ?? '').split('.').pop()?.toLowerCase() ?? '';
    // (a kind this program can't show (HEIC, .wdp, .emz) is kept as it is, under its own extension: picture-parts.ts)
    const part = picturePart(from?.mime ?? EXT_MIME[ext] ?? pictureMime(path ?? '', bytes) ?? (path ? this.pkg.contentType(path) : null) ?? undefined, ext, bytes);
    if (!part || part.type === 'application/octet-stream') { this.warn('pictureKinds'); return; }
    const mime = part.type;
    if (!part.byDefault) this.warn('pictureKept');
    if (mime === 'image/x-wmf') this.warn('wmf');
    // a picture pasted into Word from Chemweave: the drawing rides inside it
    let inside: string | null | undefined = null;
    if (mime === 'image/x-emf' && !more.embed) {
      inside = path ? this.emfRead.get(path) : undefined;
      if (inside === undefined) { inside = drawingInEmf(bytes); if (path) this.emfRead.set(path, inside); }
    }
    // (turned and flipped as Word shows the picture, as a picture pasted into PowerPoint is)
    // (with its alt text, Word's pane settings and its cropping, as one of ours keeps them)
    const turn = { ...(more.rot ? { rot: more.rot } : {}), ...(more.flipH ? { flipH: true } : {}), ...(more.flipV ? { flipV: true } : {}) };
    const keep = { ...(more.alt ? { alt: more.alt } : {}), ...(more.wordPr ? { wordPr: more.wordPr } : {}), ...(more.crop ? { crop: more.crop } : {}) };
    if (inside && this.drawingAt(this.drawingInside(inside, path ?? ''), shown, r, ctx, look, float, undefined, turn, keep)) return;
    // (one file used in many places is one string, not a copy for each)
    let url = from?.url ?? (path ? this.urls.get(path) : undefined);
    if (url === undefined) { url = pictureDataUrl(bytes, mime, PICTURE_EXT[mime] ? undefined : cleanExt(ext) ?? part.ext); if (path) this.urls.set(path, url); }
    const placed = placedSrc(url, more.rot);
    const px = (placed ? rasterSize(bytes, mime) : imageSize(bytes, mime)) ?? undefined;
    this.emitObject(ctx, { kind: 'picture', src: placed ?? url, w: round(shown.w), h: round(shown.h), px, ...more, ...(look ? { look } : {}), ...(float ? { float } : {}) }, r);
  }

  /** The drawing a picture from Chemweave carries, or null when it is damaged (the picture is then kept as a picture). */
  private drawingInside(cdxml: string, part: string): Contents | null {
    return this.madeAgain(part, cdxml.length / 64, () => this.deps.cdxml?.(cdxml, this.drawingStyle) ?? null);
  }
  /** The drawing in each metafile looked in (null: none), and in each ChemDraw object's part, with its print. */
  private emfRead = new Map<string, string | null>();
  private cdxOf = new Map<string, { cdx: Uint8Array; print: string } | null>();
  /** Each object's part as read. */
  private embeds = new Map<string, Embedded>();

  /** A drawing read from a part that any number of places may show, each making it again; null when it can't be read, or once there is no more room for copies. */
  private madeAgain(part: string, size: number, read: () => Contents | null): Contents | null {
    if (this.again.damaged.has(part)) return null;
    if (!this.again.may(part, () => size)) { this.warn('drawingsAgain'); return null; }
    let got: Contents | null = null;
    try { got = read(); } catch { /* a damaged one */ }
    if (got) this.again.made(part, size + thingsIn(got)); else this.again.damaged.add(part);
    return got;
  }

  /** The ChemDraw drawing in an object's part. */
  private chemdrawIn(path: string | null): { cdx: Uint8Array; print: string } | null {
    if (!path) return null;
    let got = this.cdxOf.get(path);
    if (got === undefined) {
      const bin = this.pkg.bytes(path), cdx = bin ? chemdrawCdx(bin) : null;
      this.cdxOf.set(path, (got = cdx && { cdx, print: bytesHash(cdx) }));
    }
    return got;
  }

  /** Older (VML) pictures, and embedded objects with their picture (ChemDraw's too, until opened to be changed). */
  private vml(el: Element, r: RProps, ctx: Ctx, object: Element | null): void {
    const shape = Array.from(el.getElementsByTagNameNS('*', 'shape'))[0];
    const img = shape ? Array.from(shape.getElementsByTagNameNS('*', 'imagedata'))[0] : undefined;
    const shown = vmlSize(shape?.getAttribute('style') ?? '');
    // (turned and flipped as Word shows it, the same on every path below)
    const turn = vmlTurn(shape?.getAttribute('style') ?? '');
    // (its alt text; not the description by SMILES written for a structure that has none of its own)
    const descr = shape?.getAttribute('alt')?.trim() ?? '';
    const alt = descr && !isMadeAlt(descr) ? { alt: descr } : {};
    let embed: Embedded | null = null;
    if (object) {
      const ole = Array.from(object.getElementsByTagNameNS('*', 'OLEObject'))[0];
      const prog = ole?.getAttribute('ProgID') ?? '';
      // one of our structures saved as a ChemDraw object, not changed in ChemDraw since: our drawing
      if (isChemDraw(prog) && ole && this.ourChemdraw(ole, shape, shown, r, ctx, turn)) return;
      // a ChemDraw object is kept with Word's picture of it unless asked to redraw it here (or it has no picture)
      if (isChemDraw(prog) && (this.deps.convertChemDraw || !img) && this.chemdraw(ole, shown, r, ctx, turn, alt)) return;
      // anything else is kept whole with its picture, and goes back into the Word file as it came
      embed = ole && img ? this.embedded(ole, prog) : null;
      if (ole && !embed) this.warn('ole');
    }
    // (VML's other shapes, and a group's pictures after the first, aren't read: say so)
    const drawn = Array.from(el.getElementsByTagNameNS(VML_NS, '*')).filter((k) => VML_SHAPES.has(k.localName));
    if (!img) {
      if (drawn.length || Array.from(el.getElementsByTagNameNS('*', 'textbox')).length) this.warn('shapes');
      return;
    }
    if (drawn.some((k) => k.localName !== 'shape') || el.getElementsByTagNameNS(VML_NS, 'imagedata').length > 1) this.warn('shapes');
    this.picture(this.relTarget(rAttr(img, 'id')), shown, r, ctx, null, null, { ...(embed ? { embed } : {}), ...turn, ...alt });
  }

  /** An embedded (not linked) object's part, kept as it is. */
  private embedded(ole: Element, prog: string): Embedded | null {
    if ((ole.getAttribute('Type') ?? 'Embed') !== 'Embed') return null;
    const id = rAttr(ole, 'id');
    const rel = id ? this.partRels().get(id) : undefined;
    if (!rel || rel.external) return null;
    const bytes = this.pkg.bytes(rel.target);
    if (!bytes?.length) return null;
    return readEmbedded(prog, bytes, rel.target, rel.type, ole.getAttribute('DrawAspect') === 'Icon', this.embeds);
  }

  /**
   * One of our structures saved as a ChemDraw object: the drawing from our part, while the object
   * still holds the CDX written (one changed in ChemDraw since is ChemDraw's). It is saved as the
   * setting says next time, unless it came from ChemDraw (`ole` in our part).
   */
  private ourChemdraw(ole: Element, shape: Element | undefined, shown: { w: number; h: number }, r: RProps, ctx: Ctx, turn: Turn = {}): boolean {
    const drawings = this.model?.drawings;
    if (!drawings) return false;
    const inside = this.chemdrawIn(this.relTarget(rAttr(ole, 'id')));
    if (!inside) return false;
    // (one that got none, as one more copy of a drawing also in another part: the one whose alt text it has, where one does)
    this.giveDrawings(ole);
    const descr = shape?.getAttribute('alt')?.trim() ?? '';
    let m = this.drawingOf.get(ole);
    if (!m) {
      const same = Object.values(drawings).filter((d) => d?.cdx === inside.print && d.contents);
      m = same.find((d) => d.alt !== undefined && plainAlt(d.alt) === plainAlt(descr)) ?? same[0];
    }
    if (!m) return false;
    if (!this.mayUseDrawing(m)) { this.warn('drawingTooLarge'); return false; }
    const natural = shownSize({ w: m.w, h: m.h }, 1, this.textW);
    const scale = Math.abs(natural.w - shown.w) < 0.75 || m.w <= 0 ? undefined : round(shown.w / m.w, 1e4);
    const contents = structuredClone(m.contents);
    const alt = altOf(contents, m.alt, descr);
    return this.emitObject(ctx, { kind: 'drawing', contents, scale, ...(m.ole ? { ole: m.ole } : {}), ...this.originalOf(m), ...alt, ...turn }, r) !== null || ctx.cell;
  }

  private chemdraw(ole: Element, shown: { w: number; h: number }, r: RProps, ctx: Ctx, turn: Turn = {}, keep: { alt?: string } = {}): boolean {
    if (!this.deps.chemdraw) return false;
    const path = this.relTarget(rAttr(ole, 'id'));
    const cdx = this.chemdrawIn(path)?.cdx;
    if (!cdx) return false;
    const notes = new ObjectNotes();
    const contents = this.madeAgain(path!, cdx.length / 64, () => this.deps.chemdraw!(cdx, this.drawingStyle, notes));
    const placed = this.drawingAt(contents, shown, r, ctx, null, null, ole.getAttribute('ProgID') || undefined, turn, keep);
    // (in a table cell the drawing is left out, which is said: nothing of it to tell of)
    if (placed && !ctx.cell) this.oleNotes.join(notes);
    return placed;
  }

  /** A drawing in place of a picture, kept at the size the picture had (saved as a ChemDraw object with `ole`, its program name). False when there is none. */
  private drawingAt(contents: Contents | null, shown: { w: number; h: number }, r: RProps, ctx: Ctx, look?: FigureLook | null, float?: Float | null, ole?: string, turn: Turn = {}, keep: { alt?: string; wordPr?: WordPane; crop?: { l: number; t: number; r: number; b: number } } = {}): boolean {
    if (!contents) return false;
    const own = this.deps.drawingSize?.(contents, this.drawingStyle);
    // (cropped in Word: the size it is shown at uncropped, as one of ours is read)
    const c = keep.crop;
    const fullW = c ? shown.w / cropFraction(c.l, c.r) : shown.w;
    let scale: number | undefined;
    if (own && own.w > 0 && fullW > 0) {
      const natural = shownSize(own, 1, this.textW);
      if (Math.abs(natural.w - fullW) > 0.01 * fullW) scale = round(fullW / own.w, 1e4);
    }
    const alt = altOf(contents, undefined, keep.alt ?? '');
    const wordLook = c && own && own.w > 0 && own.h > 0 ? { wordLook: { crop: c, print: contentsPrint(contents), w: own.w, h: own.h } } : {};
    return this.emitObject(ctx, { kind: 'drawing', contents, scale, ...(look ? { look } : {}), ...(float ? { float } : {}), ...(ole ? { ole } : {}), ...turn, ...(keep.wordPr ? { wordPr: keep.wordPr } : {}), ...alt, ...wordLook }, r) !== null || ctx.cell;
  }

  // ---------------------------------------------------------------- tables

  /**
   * Which of our tables a Word table is (its id in our part), or null: by the hidden bookmark at
   * the start of its first cell, or (files from before it) by its alt-text title.
   */
  private ourTableId(tbl: Element): number | null {
    const first = this.rowsOf(tbl)[0];
    // (its first paragraph may be inside a content control added in Word, round the cell or the paragraph)
    // (found without calling itself: a hostile file nests hundreds)
    const firstParas: Element[] = [];
    const stack = kids(first ? this.cellsOf(first)[0] ?? null : null).reverse();
    while (stack.length) {
      const k = stack.pop()!;
      if (k.localName === 'p') firstParas.push(k);
      else if (k.localName === 'sdt') pushReversed(stack, kids(kid(k, 'sdtContent')));
    }
    for (const p of firstParas) {
      for (const b of kids(p, 'bookmarkStart')) {
        const m = new RegExp(`^${TABLE_MARK}(\\d+)$`).exec(b.getAttributeNS(W_NS, 'name') ?? '');
        if (m) return Number(m[1]);
      }
    }
    const cap = new RegExp(`^${TABLE_NAME} (\\d+)$`).exec(this.a(kid(kid(tbl, 'tblPr'), 'tblCaption')) ?? '');
    return cap ? Number(cap[1]) : null;
  }

  /** The index entries and marked citations met in the cells of a table drawn as a figure, for its paragraph. */
  private figureMarks: Pick<ParaStyle, 'xe' | 'ta'> = {};

  /** How many tables are being read inside one another (MAX_TABLE_NESTING). */
  private tableDepth = 0;

  private table(tbl: Element): void {
    if (this.tableDepth >= MAX_TABLE_NESTING) { this.warn('deepTables'); this.blocks(this.flatParas(kids(tbl))); return; }
    this.tableDepth++;
    try { this.tableAt(tbl); } finally { this.tableDepth--; }
  }

  /** Whether a drawing or table of our own part may be used once more: the first time always, then while there is room for copies. */
  private mayUse(kept: object, copied: unknown = kept, room = this.againRoom): boolean {
    const was = this.usedOnce.get(kept);
    if (was === undefined) { this.usedOnce.set(kept, 0); return true; }
    const size = was || copyCost(copied);
    this.usedOnce.set(kept, size);
    if (size > room.left) return false;
    room.left -= size;
    return true;
  }

  /** The picture a drawing of our own part was made from, while there is room for copies of it (the drawing itself opens without). */
  private originalOf(m: KeptDrawing): { fromPicture?: FromPicture } {
    if (!m.fromPicture) return {};
    // (a damaged one is found at its first use, and takes none of the room of the others)
    if (this.damagedOriginals.has(m.fromPicture)) return {};
    if (this.mayUse(m.fromPicture, m.fromPicture, this.originalsRoom)) {
      const fromPicture = storedFromPicture(m.fromPicture);
      if (fromPicture) return { fromPicture };
      this.damagedOriginals.add(m.fromPicture);
      this.warn('drawingOriginalDamaged');
      return {};
    }
    this.warn('drawingOriginal');
    return {};
  }

  /** The source pictures of our own part that turned out damaged. */
  private readonly damagedOriginals = new Set<object>();

  /** Which drawings of our own part are sound, each checked once. */
  private readonly soundDrawings = new Map<KeptDrawing, boolean>();

  /** Whether a drawing of our own part is sound, checked field by field as a pasted one is (storedContents), with its size and its figure's area; its contents are then what the check gave. */
  private soundDrawing(m: KeptDrawing): boolean {
    const had = this.soundDrawings.get(m);
    if (had !== undefined) return had;
    const length = (v: unknown) => typeof v === 'number' && v >= 0 && v <= MAX_PLACE, place = (v: unknown) => typeof v === 'number' && Math.abs(v) <= MAX_PLACE;
    const contents = length(m.w) && length(m.h) && (!m.frame || (place(m.frame.x) && place(m.frame.y) && length(m.frame.w) && length(m.frame.h))) ? storedContents(m.contents) : null;
    if (contents) m.contents = contents;
    // (its alt text and the program it is saved for as an object are words, or left off)
    for (const k of ['alt', 'ole'] as const) if (m[k] !== undefined && typeof m[k] !== 'string') delete m[k];
    this.soundDrawings.set(m, !!contents);
    return !!contents;
  }

  /** Whether a drawing of our own part may be used as it was made: sound, its tables no larger than one read from a file, and room for the copy. */
  private mayUseDrawing(m: KeptDrawing): boolean {
    if (!this.soundDrawing(m)) return false;
    const inside: (Contents | undefined)[] = [m.contents];
    // bounded: each drawing once, those inside an energy diagram's species after the one they are in
    for (let i = 0; i < inside.length; i++) {
      const shapes = inside[i]?.shapes;
      if (!Array.isArray(shapes)) continue;
      for (const s of shapes) {
        if (s?.table && !this.tableCells.takes(s.table)) return false;
        for (const p of Array.isArray(s?.energy?.paths) ? s.energy.paths : []) for (const q of Array.isArray(p?.points) ? p.points : []) if (q?.drawn) inside.push(q.drawn as Contents);
      }
    }
    return this.mayUse(m, [m.contents, m.frame, m.ole]);
  }

  private tableAt(tbl: Element): void {
    this.settleNotes();
    const tblPr = kid(tbl, 'tblPr');
    // a table from Word (or one typed into here) is a table in the text; an ACS table drawn here
    // comes back as its drawing, and a table inside a cell as a drawn table
    const ourId = this.ourTableId(tbl);
    if (!(ourId !== null && this.model?.tables?.[ourId])) { this.textTable(tbl); return; }
    this.figureMarks = {};
    const rows = this.rowsOf(tbl);
    const page = { ...this.takePage(), ...(this.startsPage(tbl) ? { pageBreak: true } : {}) };
    const revs = this.rowRevs(rows);
    let cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => Math.min(WORD_WIDEST, this.tw(g, 'w') ?? 0));
    const gridW = cols;
    // (made here: as wide as it was made, past Word's 63 columns too, but no wider than the grid
    // the file sets out, nor than OWN_MAX_COLS whatever the part says)
    const made = this.model.tables[ourId].table?.cols;
    const most = tableColumnLimit(true, Array.isArray(made) ? Math.min(made.length, cols.length) : 0);
    // the cells, each with how many grid columns it spans
    type Cell = { cell: TableCell; span: number; vmerge: boolean; restart?: boolean; borders: Element | null; fill?: string };
    const grid: Cell[][] = [];
    // (rows past what is kept are read all the same, but for plain ones, so a field that ends in them ends)
    const fit = new TableFit(this.tableCells);
    let head = 0, counting = true;
    for (const [ri, tr] of rows.entries()) {
      if (fit.full && !this.fields.length && this.plainRow(tr)) continue;
      const trPr = kid(tr, 'trPr');
      if (counting && kid(trPr, 'tblHeader') && this.on(kid(trPr, 'tblHeader'))) head++;
      else counting = false;
      const row: Cell[] = [];
      const before = gridCount(this.a(kid(trPr, 'gridBefore')), 0, most);
      for (let i = 0; i < before && !fit.full; i++) row.push({ cell: { runs: [] }, span: 1, vmerge: false, borders: null });
      for (const tc of this.cellsOf(tr)) {
        const tcPr = kid(tc, 'tcPr');
        const span = gridCount(this.a(kid(tcPr, 'gridSpan')), 1, most);
        if (textDirection(this.a(kid(tcPr, 'textDirection')))) this.warn('turnedLost');
        const vm = kid(tcPr, 'vMerge');
        const vmerge = !!vm && this.a(vm) !== 'restart';
        const shd = this.shadeFill(kid(tcPr, 'shd'));
        row.push({ cell: vmerge ? { runs: [] } : revs.table ? this.cellInRev(this.cellText(tc), revs.rows[ri], revs.table) : this.cellText(tc), span, vmerge, restart: !!vm && !vmerge, borders: kid(tcPr, 'tcBorders'), ...(shd ? { fill: `#${shd}` } : {}) });
      }
      if (!fit.add(Math.min(most, row.reduce((n, c) => n + c.span, 0)), row.length - before)) continue;
      grid.push(fit.tight ? row.slice(before).map((c) => ({ ...c, span: 1 })) : row);
    }
    // (no wider than it was made, whatever a damaged or sparse file says: every row is filled out to it)
    const widest = Math.max(1, maxOf(grid.map((row) => row.reduce((n, c) => n + c.span, 0))));
    if (widest > most) this.warnings.add(wideTableNote(most));
    const width = fit.end(Math.min(most, cols.length));
    head = Math.min(head, grid.length);
    if (cols.length > width) cols = cols.slice(0, width);
    if (cols.length < width) {
      // no grid given: the first row's cell widths
      const first = rows[0] ? this.cellsOf(rows[0]).map((tc) => this.cellWidth(kid(kid(tc, 'tcPr'), 'tcW')) ?? 72) : [];
      cols = Array.from({ length: width }, (_, i) => cols[i] ?? first[i] ?? 72);
    }
    cols = cols.map((w) => round(Math.max(6, w)));
    const table: TableData = { cols, rows: [], head: 0, lines: 'none' };
    // each cell's shading, by its place (used only for our own tables shaded in Word)
    const shades: (string | undefined)[][] = [];
    // cells merged down a column (w:vMerge, as the writer puts them, #755): the cell each grid
    // column's merge started at, while it carries on, as textTable reads them
    // (a merge carries on only in a cell starting in its column and as wide as its first cell:
    // another is no part of it, and the merge ends there)
    const open = new Map<number, { cell: TableCell; span: number }>();
    for (const row of grid) {
      const out: TableCell[] = [];
      const shade: (string | undefined)[] = [];
      shades.push(shade);
      for (const c of row) {
        if (out.length >= cols.length) break;
        const at = out.length;
        shade[at] = c.fill;
        const was = c.vmerge ? open.get(at) : undefined;
        const top = was && was.span === c.span ? was.cell : undefined;
        if (top) top.rowSpan = (top.rowSpan ?? 1) + 1;
        else {
          if (c.vmerge) this.warn('vmerge');
          for (const [k, o] of [...open]) if (k < at + c.span && k + o.span > at) open.delete(k);
        }
        const cell = top ? { runs: [] } : c.span > 1 ? { ...c.cell, span: Math.min(c.span, cols.length - at) } : c.cell;
        out.push(cell);
        if (c.restart) open.set(at, { cell, span: c.span });
        for (let k = 1; k < c.span && out.length < cols.length; k++) out.push({ runs: [] });
      }
      for (const k of [...open.keys()]) if (k >= out.length) open.delete(k);
      while (out.length < cols.length) out.push({ runs: [] });
      table.rows.push(out);
    }
    // lines: the table's borders (its style's, then its own), and the cells'
    const style = this.a(kid(tblPr, 'tblStyle'));
    const styleBorders = style ? this.styleTableBorders(style) : new Map<string, boolean>();
    const own = this.borders(kid(tblPr, 'tblBorders'));
    const b = new Map([...styleBorders, ...own]);
    const cellSides = { v: false, h: false };
    let underRow = -1;
    grid.forEach((row, ri) => row.forEach((c) => {
      const cb = this.borders(c.borders);
      if (cb.get('left') || cb.get('right') || cb.get('start') || cb.get('end')) cellSides.v = true;
      if (cb.get('top') || cb.get('bottom')) cellSides.h = true;
      if (cb.get('bottom') && ri < grid.length - 1 && underRow < 0) underRow = ri;
    }));
    table.lines = b.get('insideV') || cellSides.v ? 'grid' : b.get('top') || b.get('bottom') || b.get('insideH') || cellSides.h ? 'acs' : 'none';
    table.head = head || (underRow >= 0 && underRow < 3 ? underRow + 1 : grid.length > 1 ? 1 : 0);
    // text size: the size most of the text has
    const sizes = new Map<number, number>();
    for (const row of table.rows) for (const c of row) for (const r of c.runs) sizes.set(r.size ?? WORD_SIZE, (sizes.get(r.size ?? WORD_SIZE) ?? 0) + r.text.length);
    const size = [...sizes.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? this.drawingStyle.captionSize;
    table.size = size;
    const font = this.drawingStyle.captionFont;
    for (const row of table.rows) {
      for (const c of row) {
        c.runs = c.runs.map((r) => {
          const out = { ...r };
          if (out.size === size) delete out.size;
          if (font && out.font === font) delete out.font;
          return out;
        });
      }
    }
    // each column lines up the way most of its cells do (columnAlign)
    table.align = cols.map((_, ci) => columnAlign(table.rows, ci));
    table.rows.forEach((row) => row.forEach((c, ci) => { if (c.align === table.align![ci]) delete c.align; }));

    // our own table: as it was made here, while its text is the same
    const mine = this.model?.tables?.[ourId];
    let final = table;
    // what the title's paragraph started with (a section or page break, bookmarks), for the table's own paragraph
    let carry: Pick<ParaStyle, 'section' | 'pageBreak' | 'colBreak' | 'marks'> = {};
    // (its size is the stored part's word, not the table's in the file: checked as that one's was)
    const same = !!mine?.table && mine.text === tableText(table);
    // (a title or notes of a damaged model: a run that is not text with text is left out, and a link that is not text is none)
    const sound = (rs: unknown): TextRun[] | undefined => (Array.isArray(rs)
      ? rs.filter((r): r is TextRun => !!r && typeof r === 'object' && typeof (r as TextRun).text === 'string').map((r) => { if (r.link !== undefined && typeof r.link !== 'string') { const { link: _l, ...rest } = r; return rest; } return r; })
      : undefined);
    const fits = same && soundTable({ ...mine.table, title: sound(mine.table.title), notes: sound(mine.table.notes) }) && this.tableCells.takes(mine.table) && this.mayUse(mine.table);
    if (same && !fits) this.warn('drawingTooLarge');
    if (mine?.table && fits) {
      final = structuredClone(mine.table);
      if (final.title !== undefined) final.title = sound(final.title);
      if (final.notes !== undefined) final.notes = sound(final.notes);
      // its text bolded, coloured, resized or shaded in Word (its words the same; files with a
      // print only): Word's text and lines in our table
      // (and content controls put round its text in Word, which the table as made here hasn't, #758)
      const controlled = table.rows.some((row) => row.some((c) => c.runs.some((r) => r.cc) || c.paras?.some((p) => p.cc)));
      const linkOf = (rid: string) => this.partRels().get(rid)?.target;
      const printed = typeof mine.pr === 'string' && !wordTablePrintMatches(mine.pr, tbl, linkOf);
      // (with a print for each cell: only the cells Word changed are Word's, the others stay as made here, with what Word's text lacks)
      // (content controls Word put round text are in the cells they are in: the other cells are Word's only where its print of them changed)
      const changed = (printed || controlled) && typeof mine.pr === 'string' ? wordChangedCells(mine.pr, mine.cp, tbl, linkOf) : null;
      const ccIn = (c: TableCell) => c.runs.some((r) => r.cc) || !!c.paras?.some((p) => p.cc);
      if ((controlled || printed) && final.rows.length === table.rows.length && final.cols.length === table.cols.length) {
        // (the size a cell kept as made here had: its runs with no size of their own had the table's, which is Word's now)
        const wasSize = final.size ?? this.drawingStyle.captionSize ?? WORD_SIZE;
        // (its title and notes, laid out at the table's size, keep the size they had: the notes at their share of it)
        const pin = (runs: TextRun[] | undefined, k: number) => runs?.map((r) => (r.size === undefined ? { ...r, size: wasSize * k } : r));
        if (table.size !== wasSize) {
          if (final.title) final.title = pin(final.title, 1);
          if (final.notes) final.notes = pin(final.notes, NOTE_SCALE);
        }
        final.rows = final.rows.map((row, ri) => row.map((c, ci) => {
          // (cells merged or split in Word are here too: empty ones leave the text as it was)
          if (printed) for (const k of ['span', 'rowSpan'] as const) { const n = table.rows[ri][ci][k]; if (n) c[k] = n; else delete c[k]; }
          if (changed && changed[ri]?.[ci] === false && !ccIn(table.rows[ri][ci])) {
            if (table.size !== wasSize) c.runs = c.runs.map((r) => (r.size === undefined ? { ...r, size: wasSize } : r));
            return c;
          }
          const theirs = table.rows[ri][ci];
          const out: TableCell = { ...c, runs: theirs.runs };
          if (theirs.paras) out.paras = theirs.paras; else delete out.paras;
          const align = theirs.align ?? table.align?.[ci];
          if (align && align !== (final.align?.[ci] ?? 'left')) out.align = align; else delete out.align;
          // (shading taken off in Word is taken off here too, for a table whose shading was written as
          // Word's: a file saved before that kept it only here)
          const fill = shades[ri]?.[ci];
          if (fill) out.fill = fill; else if (mine.shd) delete out.fill;
          // (cells merged or split in Word, empty ones too, whose text is the same)
          if (printed && (theirs.span ?? 1) !== (c.span ?? 1)) { if (theirs.span) out.span = theirs.span; else delete out.span; }
          if (printed && (theirs.rowSpan ?? 1) !== (c.rowSpan ?? 1)) { if (theirs.rowSpan) out.rowSpan = theirs.rowSpan; else delete out.rowSpan; }
          return out;
        }));
        final.size = table.size;
        if (printed) final.lines = table.lines;
      }
      // its title was written just before it as a paragraph for each of its lines, and its notes just after
      const lines = final.title?.length ? rt.plainText(final.title).split('\n') : null;
      const above = lines ? this.out.slice(Math.max(0, this.out.length - lines.length)) : [];
      const words = (q: { runs: TextRun[] }) => rt.plainText(q.runs.filter((r) => r.obj === undefined));
      if (lines && above.length === lines.length && above.every((q, i) => !q.table && words(q) === lines[i])) {
        this.out.length -= lines.length;
        carry = { section: above.find((q) => q.ps.section)?.ps.section, pageBreak: above[0].ps.pageBreak, colBreak: above[0].ps.colBreak, marks: foldedMarks(above) };
        // (a link address changed in Word in a title line is Word's)
        const relink = relinked(final.title!, above.flatMap((q, i) => { const rs = q.runs.filter((r) => r.obj === undefined); return i ? [{ text: '\n' }, ...rs] : rs; }));
        if (relink) final.title = relink;
        // (a text box or other object in a title line is not the title's words, and is kept: a paragraph of its own before the table)
        for (const q of above) {
          const objs = q.runs.filter((r) => r.obj !== undefined);
          if (!objs.length) continue;
          // (the first of them starts the page, section or column the title did; the title's bookmarks are the table's)
          this.out.push({ ...q, runs: objs, ps: { ...q.ps, section: carry.section, pageBreak: carry.pageBreak, colBreak: carry.colBreak, marks: undefined } });
          carry = { marks: carry.marks };
        }
      // (changed or deleted in Word: what Word has above the table stands, in the text)
      } else if (lines) delete final.title;
      // its columns made wider or narrower in Word (as many as before): as wide as Word has them
      const cw: unknown = mine.cw;
      if (Array.isArray(cw) && cw.length === final.cols.length && gridW.length === cw.length) final.cols = final.cols.map((w, i) => (typeof cw[i] === 'number' && gridW[i] > 0 && Math.abs(gridW[i] - cw[i]) >= 0.1 ? round(Math.max(6, gridW[i])) : w));
      this.pendingNotes = final.notes?.length ? rt.plainText(final.notes).split('\n') : null;
    }
    const jc = JUSTIFY[this.a(kid(tblPr, 'jc')) ?? 'left'] ?? 'left';
    const contents = this.deps.tableDrawing?.(final, this.drawingStyle) ?? this.tableDrawing(final);
    const normal = mergeR(this.docDefaults.r, this.chain('paragraph', this.defaultPara).r);
    const ctx: Ctx = { base: normal, pieces: [{ runs: [], pageBreak: false, soft: false }], cell: false };
    const outerRev = this.rev;
    this.rev = revs.table ?? outerRev;
    const drawn = this.emitObject(ctx, { kind: 'drawing', contents }, normal);
    this.rev = outerRev;
    // (its notes, written after it, are read from the lines after it: a link address changed in Word in one is Word's)
    if (mine?.table && this.pendingNotes && drawn !== null) this.notesLinks = { id: drawn, table: final, got: [], lines: 0 };
    const np = mergeP(this.docDefaults.p, this.chain('paragraph', this.defaultPara).p);
    this.used.add(this.defaultPara);
    this.out.push({
      ps: cleanPara({ align: jc === 'left' ? undefined : jc, spaceBefore: np.before, spaceAfter: np.after, ...carry, ...this.figureMarks, pageBreak: carry.pageBreak || page.pageBreak, colBreak: carry.colBreak || page.colBreak, marks: this.tableMarks(carry.marks), section: carry.section ?? this.takeBreak(), ...(this.ccBlock ? { cc: this.ccBlock } : {}) }),
      runs: ctx.pieces[0].runs, mark: this.runStyle(normal), style: 'Normal', contextual: false, table: true, ...this.takeCellNums(),
    });
  }

  /**
   * A drawn table's notes still looked for, where the text goes on without them: changed or
   * deleted in Word, so the table keeps only its lines found so far, and Word's text stands.
   */
  private settleNotes(): void {
    const left = this.pendingNotes, nl = this.notesLinks;
    this.pendingNotes = null;
    this.notesLinks = null;
    if (!left || !nl) return;
    const { notes, ...table } = nl.table;
    if (notes && nl.lines) {
      const kept = rt.plainText(notes).split('\n').slice(0, nl.lines).join('\n').length;
      const first = rt.sliceRuns(notes, 0, kept);
      (table as TableData).notes = relinked(first, nl.got) ?? first;
    }
    this.objects[nl.id] = { ...this.objects[nl.id], kind: 'drawing', contents: this.deps.tableDrawing?.(table, this.drawingStyle) ?? this.tableDrawing(table) } as DocObject;
  }

  /** Inside a table cell being read (a table in it becomes a drawn table). */
  private inCell = false;
  /** The list items in the cells of the table being read, in order (each table read starts its own). */
  private cellNums: CellNum[] = [];
  private takeCellNums(): Pick<OutPara, 'cellNums'> { return this.cellNums.length ? { cellNums: this.cellNums.splice(0) } : {}; }
  /** Word table styles the tables use that aren't built in here (or that Word changed), by id. */
  private tableStyles: Record<string, TableStyleDef> = {};

  /**
   * A Word table style the text's tables can be drawn in: one of ours by its id (unless the
   * file's differs), the file's own kept with the document, or null for a style that draws
   * nothing (the table's lines then stand for it, as before). A style that only draws lines
   * round cells (Word's Table Grid) is kept too, so the table still names it when saved, with
   * its lines the style's rather than its own.
   */
  private tableStyleOf(id: string): string | null {
    const levels = this.styleLevels('table', id);
    const chain = levels.map((st) => st.el).reverse();
    const name = levels[0]?.name || id;
    const ours = builtInStyle(id);
    if (!chain.length) return ours && styleIsRich(ours) ? id : null;
    const def = readTableStyle(id, name, chain, this.a.bind(this), this.on.bind(this), (shd) => this.shadeFill(shd));
    if (!styleIsRich(def) && !Object.values(def.parts.whole?.borders ?? {}).some((b) => b && b.style !== 'none')) return null;
    // (the file's default table style, whose id Word in other languages writes its own way: TableNormal here, so it is saved as the one default style)
    if (id === this.defaultTable && id !== 'TableNormal' && name.toLowerCase() === 'normal table' && !this.wstyles.has('table:TableNormal')) { this.tableStyles.TableNormal = { ...def, id: 'TableNormal' }; return 'TableNormal'; }
    if (!(ours && sameStyle(ours, def))) this.tableStyles[id] = def;
    return id;
  }

  /**
   * What a table's style (or Word's default table style, for a table that names none) gives the
   * paragraphs and text in its cells. A style drawn here (`drawn`) gives its bold, italic and
   * colour as the table is laid out, so those are left to it.
   */
  private cellLookOf(id: string | null, drawn: boolean): CellLook | null {
    const sid = id ?? this.defaultTable;
    if (!sid) return null;
    const ch = this.chain('table', sid);
    const r: RProps = { ...ch.r };
    if (drawn) { delete r.bold; delete r.italic; delete r.color; }
    return Object.keys(ch.p).length || Object.keys(r).length ? { p: ch.p, r } : null;
  }

  /** Word lays the table out to fit its contents (AutoFit): no fixed layout of its own, nor from its style. */
  private autofitOf(tblPr: Element | null, id: string | null): boolean {
    let el = kid(tblPr, 'tblLayout');
    if (!el) for (const st of this.styleLevels('table', id ?? this.defaultTable)) if ((el = kid(kid(st.el, 'tblPr'), 'tblLayout'))) break;
    return this.a(el, 'type') !== 'fixed';
  }

  /** A Word table as a table in the text: its cells read as text is (structures and pictures kept). */
  private textTable(tbl: Element): void {
    // (the list items in its cells, apart from those of a table round it)
    const outerNums = this.cellNums;
    this.cellNums = [];
    const tblPr = kid(tbl, 'tblPr');
    const rows = this.rowsOf(tbl);
    // (taken before its cells are read: the break is the table's)
    const page = { ...this.takePage(), ...(this.startsPage(tbl) ? { pageBreak: true } : {}) };
    const revs = this.rowRevs(rows);
    let cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => Math.min(WORD_WIDEST, this.tw(g, 'w') ?? 0));
    // (Word's tables have at most 63 columns; one saved here, whose file has this program's own part,
    // as wide as its grid, which sets out each of its columns)
    const most = tableColumnLimit(!!this.model, cols.length);
    type Cell = { cell: TableCell; span: number; borders: Element | null; vm: 'restart' | 'continue' | null; /** The table's own shading (w:tblPr/w:shd), which a cell with no fill of its own and none from the table's style takes. */ tfill?: string };
    const grid: Cell[][] = [];
    // heading rows: Repeat Header Rows on, or off as this program writes heading rows that don't repeat
    let head = 0, counting = true;
    // a Word table style that shades or picks out parts: drawn in it here too
    const style = this.a(kid(tblPr, 'tblStyle'));
    const styleId = style ? this.tableStyleOf(style) : null;
    // (a style that only draws lines, such as Table Grid, picks out no parts)
    const styleDef = styleId ? (this.tableStyles[styleId] ?? builtInStyle(styleId)) : undefined;
    const linesOnly = !!styleDef && !styleIsRich(styleDef);
    const styleShades = !!styleDef && Object.values(styleDef.parts).some((p) => !!p?.fill && p.fill.toLowerCase() !== '#ffffff');
    // what the table's style (or Word's default one) gives its cells' paragraphs
    const paraLook = this.cellLookOf(style, !!styleId);
    // each row's height, as Word sets it
    const heights: (RowHeight | null)[] = [];
    // (rows past what is kept are read all the same, but for plain ones, so a field that ends in them ends)
    const fit = new TableFit(this.tableCells);
    const was = this.inCell, cellsLeft = this.tableCells;
    this.inCell = true;
    try {
      for (const [ri, tr] of rows.entries()) {
        if (fit.full && !this.fields.length && this.plainRow(tr, paraLook)) continue;
        if (fit.full) this.tableCells = this.leftOutCells;
        const trPr = kid(tr, 'trPr');
        // (Repeat Header Rows: a row with it off is not a heading row, ECMA-376 Part 1, 17.4.49)
        const th = kid(trPr, 'tblHeader');
        if (counting && th && this.on(th)) head++;
        else counting = false;
        const row: Cell[] = [];
        const before = gridCount(this.a(kid(trPr, 'gridBefore')), 0, most);
        for (let i = 0; i < before && !fit.full; i++) row.push({ cell: { runs: [] }, span: 1, borders: null, vm: null });
        // (the column the next cell starts in, counted as they come: summed again for each cell, a
        // hostile row of 100,000 cells took time growing with the square of their number)
        let at = before;
        for (const tc of this.cellsOf(tr)) {
          // (a cell past the most columns kept is not read: the table is cut there, and said so)
          if (at >= most) { this.warnings.add(wideTableNote(most)); break; }
          const tcPr = kid(tc, 'tcPr');
          const span = gridCount(this.a(kid(tcPr, 'gridSpan')), 1, most);
          // merged down a column: the first cell starts it, the ones under it carry it on
          const vmEl = kid(tcPr, 'vMerge');
          const vm = !vmEl ? null : this.a(vmEl) === 'restart' ? 'restart' : 'continue';
          // (a table inside it takes a share of the cell's width, not the page's: its grid
          // columns, else its own width, else what the table it is in had)
          const grid = cols.length >= at + span ? cols.slice(at, at + span).reduce((x, y) => x + y, 0) : 0;
          const room = grid > 0 ? grid : this.cellWidth(kid(tcPr, 'tcW'));
          const outerRoom = this.cellRoom;
          if (room && room > 0) this.cellRoom = room;
          let cell: TableCell;
          // (the cell's own shading, else its row's exception (w:tblPrEx/w:shd), which are drawn over the table's style; the table's own
          // (w:tblPr/w:shd) is drawn under the cells (ECMA-376 Part 1, Table Shading and Table Style Conditional Formatting: the table is drawn first, the style over it, the cell last), so it only fills a cell the style gives no fill: tfill, below)
          const own = this.shadeFill(kid(tcPr, 'shd')) ?? this.shadeFill(kid(kid(tr, 'tblPrEx'), 'shd'));
          const tableFill = own ? null : this.shadeFill(kid(tblPr, 'shd'));
          const fill = own ?? tableFill;
          // (a cell with a color under its paragraphs, its own or its table style's: white paragraph shading in it shows)
          const outerShaded = this.cellShaded;
          this.cellShaded = outerShaded || styleShades || (!!fill && fill !== 'ffffff');
          try { cell = vm === 'continue' ? { runs: [] } : this.textCell(tc, paraLook); } finally { this.cellRoom = outerRoom; this.cellShaded = outerShaded; }
          if (revs.table) cell = this.cellInRev(cell, revs.rows[ri], revs.table);
          if (own && (own !== 'ffffff' || styleShades || outerShaded)) cell.fill = `#${own}`;
          const va = this.a(kid(tcPr, 'vAlign'));
          if (va === 'center' || va === 'bottom') cell.valign = va;
          const mar = readMargins(kid(tcPr, 'tcMar'), this.a.bind(this));
          if (vm !== 'continue' && Object.keys(mar).length) cell.pad = mar;
          const dir = textDirection(this.a(kid(tcPr, 'textDirection')));
          if (dir) { cell.textDir = dir; if (dir !== 'lrTbV' && cell.runs.length) this.warn('turnedCells'); }
          at += span;
          row.push({ cell, span, borders: kid(tcPr, 'tcBorders'), vm, ...(tableFill && vm !== 'continue' && (tableFill !== 'ffffff' || styleShades || outerShaded) ? { tfill: tableFill } : {}) });
        }
        if (!fit.add(Math.min(most, at), row.length - before)) continue;
        heights.push(readRowHeight(trPr, this.a.bind(this)));
        grid.push(fit.tight ? row.slice(before).map((c) => ({ ...c, span: 1 })) : row);
      }
    } finally { this.inCell = was; this.tableCells = cellsLeft; }
    // (no wider than that, whatever a damaged or sparse file says: every row is filled out to it)
    const widest = Math.max(1, maxOf(grid.map((row) => row.reduce((n, c) => n + c.span, 0))));
    if (widest > most) this.warnings.add(wideTableNote(most));
    const width = fit.end(Math.min(most, cols.length));
    head = Math.min(head, grid.length);
    if (cols.length > width) cols = cols.slice(0, width);
    if (cols.length < width) {
      const first = rows[0] ? this.cellsOf(rows[0]).map((tc) => this.cellWidth(kid(kid(tc, 'tcPr'), 'tcW')) ?? 72) : [];
      cols = Array.from({ length: width }, (_, i) => cols[i] ?? first[i] ?? 72);
    }
    cols = cols.map((w) => round(Math.max(6, w)));
    const table: TableData = { cols, rows: [], head: 0, lines: 'none' };
    // the cell each grid column's merge down started at (while it carries on)
    // (a merge carries on only in a cell starting in its column and as wide as its first cell, as
    // the drawn-table reader reads them: another is no part of it, and the merge ends there)
    const open = new Map<number, { cell: TableCell; span: number }>();
    // the cells the table's own shading (w:tblPr/w:shd) is for if its style gives them none
    const tableShade: { r: number; c: number; fill: string }[] = [];
    // each cell's own lines, where it sits in the table (a merged cell's from each of its rows)
    const own: (CellBorders | undefined)[][] = [];
    for (const row of grid) {
      const out: TableCell[] = [];
      const lines: (CellBorders | undefined)[] = [];
      own.push(lines);
      for (const c of row) {
        if (out.length >= cols.length) break;
        const at = out.length;
        if (c.borders) {
          const bs = readBorders(c.borders, this.a.bind(this));
          const cb: CellBorders = { ...(bs.top ? { top: bs.top } : {}), ...(bs.bottom ? { bottom: bs.bottom } : {}), ...(bs.left ? { left: bs.left } : {}), ...(bs.right ? { right: bs.right } : {}) };
          if (Object.keys(cb).length) lines[at] = cb;
        }
        const was = c.vm === 'continue' ? open.get(at) : undefined;
        const top = was && was.span === c.span ? was.cell : undefined;
        if (top) top.rowSpan = (top.rowSpan ?? 1) + 1;
        else for (const [k, o] of [...open]) if (k < at + c.span && k + o.span > at) open.delete(k);
        const cell = top ? { runs: [] } : c.span > 1 ? { ...c.cell, span: Math.min(c.span, cols.length - at) } : c.cell;
        if (c.tfill && !top) tableShade.push({ r: table.rows.length, c: at, fill: c.tfill });
        out.push(cell);
        if (c.vm === 'restart') open.set(at, { cell, span: c.span });
        for (let k = 1; k < c.span && out.length < cols.length; k++) out.push({ runs: [] });
      }
      // a column the row has no cell in ends any merge in it
      for (const k of [...open.keys()]) if (k >= out.length) open.delete(k);
      while (out.length < cols.length) out.push({ runs: [] });
      table.rows.push(out);
    }
    const b = new Map([...(style ? this.styleTableBorders(style) : new Map<string, boolean>()), ...this.borders(kid(tblPr, 'tblBorders'))]);
    let cellV = false, cellH = false, underRow = -1, sides = Infinity;
    grid.forEach((row, ri) => row.forEach((c) => {
      const cb = this.borders(c.borders);
      if (cb.get('left') || cb.get('right') || cb.get('start') || cb.get('end')) { cellV = true; sides = Math.min(sides, ri); }
      if (cb.get('top') || cb.get('bottom')) cellH = true;
      if (cb.get('bottom') && ri < grid.length - 1 && underRow < 0) underRow = ri;
    }));
    // the table's own lines say which (the cells' lines only when it has none; they are kept as the cells' own below)
    // (cells with lines at their sides too, there or above, are boxed: a line under them is no rule under heading rows)
    const boxed = sides <= underRow;
    if (b.size) cellV = cellH = false;
    table.lines = b.get('insideV') || cellV ? 'grid' : b.get('top') || b.get('bottom') || b.get('insideH') || cellH ? 'acs' : 'none';
    table.head = head || (table.lines === 'acs' && !boxed && underRow >= 0 && underRow < 3 ? underRow + 1 : 0);
    // heading rows that don't repeat, saved here in a table with no style and no rule under them
    // (HEAD_MARK in each one's first cell): the leading rows that still have theirs (a row inserted
    // in Word has none, a deleted one took its own), while Word shows no heading rows of its own
    // and nothing else says which (Repeat Header Rows set in Word, a style, a rule: those win)
    if (!head && !styleId && table.lines !== 'acs') {
      let marked = 0;
      for (const tr of rows) {
        const tc = this.cellsOf(tr)[0];
        if (!tc || ownMark(this.a.bind(this), [...kids(tc, 'bookmarkStart'), ...kids(kid(tc, 'p'), 'bookmarkStart')], 'Head') === null) break;
        marked++;
      }
      if (marked) table.head = Math.min(marked, table.rows.length);
    }
    // each column lines up the way most of its cells do (columnAlign)
    // (a Word cell lined up on the left has no alignment of its own here: it counts as on the left, and keeps that in a column that isn't)
    table.align = cols.map((_, ci) => columnAlign(table.rows, ci, 'left'));
    table.rows.forEach((row) => row.forEach((c, ci) => {
      if (c.runs.length && !c.align && table.align![ci] !== 'left') c.align = 'left';
      if (c.align === table.align![ci] || (!c.runs.length && c.align)) delete c.align;
    }));
    const look = readTableLook(kid(tblPr, 'tblLook'), this.a.bind(this));
    if (styleId) {
      table.style = styleId;
      if (look) table.look = look;
      if ((look?.header ?? true) && !table.head && !linesOnly) table.head = 1;
    } else if (look && Object.values(look).some(Boolean)) {
      // a table with no style keeps its Table Style Options for when it gets one (all off: none of its own)
      table.look = look;
    }
    // the table's own shading (w:tblPr/w:shd) is under the cells: a cell with no fill of its own gets it only where its style (the header row's, a band's) gives none
    if (tableShade.length) {
      const drawn = resolveTable(table, this.tableStyles).fill;
      for (const t of tableShade) {
        const cell = table.rows[t.r]?.[t.c];
        if (cell && !cell.fill && !drawn[t.r]?.[t.c]) cell.fill = `#${t.fill}`;
      }
    }
    // heading rows that only look like headings (no Repeat Header Rows in Word): not repeated when saved either
    if (!head && table.head) table.noRepeat = true;
    if (heights.some(Boolean)) table.rowH = heights;
    // where Word places it and how wide, kept for saving: floating, its width, its indent and AutoFit
    const float = readTableFloat(tblPr, this.a.bind(this));
    if (float) table.float = float;
    const wide = readTableWidth(tblPr, this.a.bind(this));
    if (wide) table.width = wide;
    const ind = kid(tblPr, 'tblInd');
    const indent = (this.a(ind, 'type') ?? 'dxa') === 'dxa' ? this.space(ind, 'w') : undefined;
    if (indent && Math.abs(indent) >= 0.05) table.indent = round(indent);
    if (this.autofitOf(tblPr, style)) table.autofit = true;
    // the cell margins, when not the standard ones: the table's own, else its style's (or Word's default table style's, Normal Table: none above and below)
    const mar = { ...this.styleCellMargins(style), ...readMargins(kid(tblPr, 'tblCellMar'), this.a.bind(this)) };
    if (Object.keys(mar).length) {
      const pad = { ...DEFAULT_MARGINS, ...mar };
      if (Object.entries(pad).some(([k, v]) => Math.abs(v - DEFAULT_MARGINS[k as keyof typeof DEFAULT_MARGINS]) > 0.01)) table.pad = pad;
    }
    // a cell merged down: its bottom line is the last row's
    for (let r = 0; r < table.rows.length; r++) {
      for (let c = 0; c < cols.length; c++) {
        const o = coveringCell(table, r, c);
        if (o.r === r || o.c !== c) continue;
        // (only the last row's counts: an earlier row's line, or the first's own, is inside the merged cell)
        const last = o.r + (table.rows[o.r][c].rowSpan ?? 1) - 1;
        if (r === last) {
          const b = own[r]?.[c]?.bottom;
          const { bottom: _b, ...rest } = own[o.r][c] ?? {};
          const next = b ? { ...rest, bottom: b } : rest;
          own[o.r][c] = Object.keys(next).length ? next : undefined;
        }
        if (own[r]) own[r][c] = undefined;
      }
    }
    // lines Word draws that the style (or the lines chosen) here doesn't: kept as the cells' own
    // (the table's own lines too, over a style that only draws lines)
    // (over any style's: only a part the style picks out, a heading row say, keeps a line of its own there)
    Object.assign(table, keepDirectBorders(table, readBorders(kid(tblPr, 'tblBorders'), this.a.bind(this)), own, this.tableStyles, linesOnly ? undefined : styleDef));
    const jc = JUSTIFY[this.a(kid(tblPr, 'jc')) ?? 'left'] ?? 'left';
    const normal = mergeR(this.docDefaults.r, this.chain('paragraph', this.defaultPara).r);
    const ctx: Ctx = { base: normal, pieces: [{ runs: [], pageBreak: false, soft: false }], cell: false };
    const outerRev = this.rev;
    this.rev = revs.table ?? outerRev;
    this.emitObject(ctx, { kind: 'table', table }, normal);
    this.rev = outerRev;
    this.used.add(this.defaultPara);
    this.out.push({
      ps: cleanPara({ align: jc === 'left' ? undefined : jc, spaceBefore: 0, spaceAfter: 0, ...page, marks: this.tableMarks(), section: this.takeBreak(), ...(this.ccBlock ? { cc: this.ccBlock } : {}) }),
      runs: ctx.pieces[0].runs, mark: this.runStyle(normal), style: 'Normal', contextual: false, table: true, ...this.takeCellNums(),
    });
    this.cellNums = outerNums;
  }

  /**
   * A cell of a table in the text: its paragraphs read as the text's are. Structures and
   * pictures stay (in their line); text boxes and the like inside a cell are left out.
   */
  private textCell(tc: Element, look: CellLook | null = null): TableCell {
    const { runs: read, paras, nums } = this.boxText(tc, true, look, true);
    // comments on the cell's text go on the whole table (Ctx.cell is off here to keep the cell's
    // other content), so its runs keep no marks of their own: with both, Word was given the
    // comment's range twice and called the saved file unreadable (laptop bench wd-551)
    const runs = read.map((r) => { if (!r.cmt) return r; const { cmt: _, ...rest } = r; return rest; });
    const kept = runs.filter((r) => {
      const o = r.obj !== undefined ? this.objects[r.obj] : undefined;
      if (!o) return true;
      if (o.kind === 'textbox' || o.kind === 'bib') { this.warn(o.kind === 'bib' ? 'cellBib' : 'cellBoxes'); return false; }
      if ((o.kind === 'drawing' || o.kind === 'picture') && o.float) this.objects[r.obj!] = withFloat(o, undefined);
      return true;
    });
    let clean = rt.normalizeRuns(ownFormulaPos(kept.length ? kept : runs.filter((r) => r.obj === undefined))).filter((r) => r.text);
    // the empty paragraph Word ends a cell with after a table in it (written again on saving)
    const end = clean[clean.length - 1], before = clean[clean.length - 2];
    if (end && before && end.text === '\n' && before.obj !== undefined && this.objects[before.obj]?.kind === 'table') {
      clean = clean.slice(0, -1);
      paras.pop();
    }
    const cell: TableCell = { runs: clean };
    // the first paragraph's alignment is the cell's; others keep their own when it differs
    const align = paras[0]?.align ?? 'left';
    const ps = paras.map((p) => { const q = { ...p }; if ((q.align ?? 'left') === align) delete q.align; else q.align ??= 'left'; return q; });
    if (ps.some((p) => Object.keys(p).length)) cell.paras = ps;
    if (align !== 'left') cell.align = align;
    for (const n of nums) n.at.cell ??= cell;
    // (one by one: spread into one call, a cell of 100,000 list items overflowed the stack)
    for (const n of nums) this.cellNums.push(n);
    return cell;
  }

  private tableDrawing(t: TableData): Contents {
    const lay = layoutTable(t, this.drawingStyle.captionSize, this.measure);
    return { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }] };
  }

  /**
   * Whether a row left out of its table (past the most cells one opens with) holds nothing but plain text, so nothing outside it
   * depends on it and it need not be read (but in a field that is open, whose result it is part of): no field, bookmark, comment, note, list item, change or control. Files have hundreds
   * of thousands of such rows.
   */
  private plainRow(tr: Element, look: CellLook | null = null): boolean {
    // (a list that the table's style, the default paragraph style or the document's defaults put its paragraphs in counts them)
    this.plainDefault ??= !this.docDefaults.p.numId && !this.chain('paragraph', this.defaultPara).p.numId;
    if (!this.plainDefault || look?.p.numId) return false;
    // (each element in order, without calling itself: a hostile file nests thousands of them)
    for (let el: Element | null = tr.firstElementChild; el;) {
      const known: 'in' | 'whole' | undefined = el.namespaceURI === this.W ? PLAIN_ROW.get(el.localName) : undefined;
      if (!known) return false;
      let on: Element | null = known === 'in' ? el.firstElementChild : null;
      for (let up: Element | null = el; !on && up && up !== tr; up = up.parentElement) on = up.nextElementSibling;
      el = on;
    }
    return true;
  }
  private plainDefault: boolean | undefined;

  /** A table's rows (some sit inside content controls or custom XML, ECMA-376 17.5.2.30 and 17.5.1.5). */
  private rowsOf(tbl: Element): Element[] {
    const out: Element[] = [];
    // (found without calling itself: a hostile file nests thousands of controls)
    const stack = kids(tbl).reverse();
    while (stack.length) {
      const c = stack.pop()!;
      if (c.localName === 'tr') out.push(c);
      // (a content control round rows: its rows are read, the control itself isn't kept)
      else if (c.localName === 'sdt') { this.warn('rowControls'); pushReversed(stack, kids(kid(c, 'sdtContent'))); }
      else if (c.localName === 'customXml') pushReversed(stack, kids(c));
    }
    return out;
  }

  /** A row's cells (some sit inside content controls or custom XML, at any depth, as rowsOf reads rows). */
  private cellsOf(tr: Element): Element[] {
    const out: Element[] = [];
    // (found without calling itself: a hostile file nests thousands of controls)
    const stack = kids(tr).reverse();
    while (stack.length) {
      const c = stack.pop()!;
      if (c.localName === 'tc') out.push(c);
      // (a content control round cells: its cells are read, the control itself isn't kept)
      else if (c.localName === 'sdt') { this.warn('rowControls'); pushReversed(stack, kids(kid(c, 'sdtContent'))); }
      else if (c.localName === 'customXml') pushReversed(stack, kids(c));
    }
    return out;
  }

  /**
   * A cell's text: its paragraphs one after another (text only), with other programs' content
   * controls round paragraphs or text in it (#758).
   */
  private cellText(tc: Element): TableCell {
    const runs: TextRun[] = [];
    const paras: ParaStyle[] = [];
    let align: Justify | undefined;
    // (a control round the whole table isn't the cells' own)
    const outer = { block: this.ccBlock, run: this.ccRun };
    this.ccBlock = undefined;
    this.ccRun = undefined;
    const walk = (els: Element[], tables = 0, depth = 0) => {
      for (const el of els) {
        if (el.localName === 'p') {
          const { p, base } = this.paraProps(kid(el, 'pPr'));
          const ctx: Ctx = { base, pieces: [{ runs: [], pageBreak: false, soft: false }], cell: true };
          this.inline(kids(el), ctx);
          if (paras.length) runs.push({ ...this.runStyle(base), text: '\n' });
          for (const q of ctx.pieces[0].runs) runs.push(q);
          const a = p.align ?? 'left';
          if (!paras.length) align = a;
          const ps = cleanPara({ align: a === align ? undefined : a, ...(this.ccBlock ? { cc: this.ccBlock } : {}) });
          // (each line after a line break in it is a paragraph here, with the same look)
          const lines = ctx.pieces[0].runs.reduce((n, r) => n + (r.obj === undefined ? r.text.split('\n').length - 1 : 0), 1);
          for (let i = 0; i < lines; i++) paras.push(ps);
        } else if (el.localName === 'tbl') {
          this.warn('nested');
          // (tables nested past MAX_TABLE_NESTING: their paragraphs, one after another)
          if (tables >= MAX_TABLE_NESTING) { this.warn('deepTables'); walk(this.flatParas(kids(el)), tables, depth); }
          else for (const tr of this.rowsOf(el)) walk(this.cellsOf(tr).flatMap((c) => kids(c)), tables + 1, depth + 1);
        } else if (el.localName === 'sdt') {
          const before = this.ccBlock;
          this.ccBlock = this.control(el);
          // (controls nested past MAX_READ_NESTING: their paragraphs, one after another)
          if (depth >= MAX_READ_NESTING) { this.warn('deepText'); walk(this.flatParas(kids(el)), tables, depth); }
          else walk(kids(kid(el, 'sdtContent')), tables, depth + 1);
          this.ccBlock = before;
        }
      }
    };
    try { walk(kids(tc)); } finally { this.ccBlock = outer.block; this.ccRun = outer.run; }
    const norm = rt.normalizeRuns(ownFormulaPos(runs));
    const cell: TableCell = { runs: norm };
    if (paras.some((p) => p.align || p.cc)) cell.paras = paras;
    if (align) cell.align = align;
    return cell;
  }

  /** Which sides of a table or cell have a line. */
  private borders(el: Element | null): Map<string, boolean> {
    const out = new Map<string, boolean>();
    for (const c of kids(el)) {
      const v = this.a(c) ?? 'nil';
      out.set(c.localName, !/^(nil|none)$/i.test(v));
    }
    return out;
  }

  /** The cell margins a table style gives (with those of the styles it is based on), or Word's default table style's. */
  private styleCellMargins(id: string | null | undefined): ReturnType<typeof readMargins> {
    const from = id ?? this.defaultTable;
    const list = this.styleLevels('table', this.wstyles.has(`table:${from}`) ? from : this.defaultTable).reverse();
    return Object.assign({}, ...list.map((s) => readMargins(kid(kid(s.el, 'tblPr'), 'tblCellMar'), this.a.bind(this))));
  }

  private styleTableBorders(id: string): Map<string, boolean> {
    const list = this.styleLevels('table', id).reverse();
    const out = new Map<string, boolean>();
    for (const s of list) for (const [k, v] of this.borders(kid(kid(s.el, 'tblPr'), 'tblBorders'))) out.set(k, v);
    return out;
  }

  // ---------------------------------------------------------------- header and footer

  /**
   * A section's header and footer. A later section (`prev` the one before's) with no header or
   * footer of its own takes the one before's (Word's Link to Previous: `linked`); one with only
   * a header of its own takes the footer before, and the other way round.
   */
  private readHeaderFooter(sect: Element | null, prev?: HeaderFooter): { hf: HeaderFooter; linked: boolean; titlePg?: boolean } {
    const hf = defaultHeaderFooter();
    hf.numbers = 'none';
    // (0 too: a title page numbered 0, so the page after it is 1)
    const from = this.a(kid(sect, 'pgNumType'), 'start'), start = Number(from);
    if (from !== null && from.trim() && Number.isFinite(start) && start >= 0) hf.start = Math.round(start);
    const titlePg = kid(sect, 'titlePg') !== null && this.on(kid(sect, 'titlePg'));
    const refEl = (kind: 'header' | 'footer', type: string) => kids(sect, `${kind}Reference`).find((e) => (this.a(e, 'type') ?? 'default') === type);
    /** The part of a type for this section: its own, or the section before's when it has none of that type (17.10.5 headerReference); null for neither. */
    const partOf = (kind: 'header' | 'footer', type: string) => {
      const key = `${kind} ${type}`;
      if (refEl(kind, type)) {
        const path = this.relTarget(rAttr(refEl(kind, type), 'id'));
        // (a first page's own that the section doesn't use is no loss)
        if ((type !== 'first' || titlePg) && (!path || (!this.pkg.has(path) && !this.damaged.has(path)))) this.warn('missingHeaders');
        if (path) this.hfFrom.set(key, { path, part: this.hfPart(path) });
        else this.hfFrom.delete(key);
      }
      return this.hfFrom.get(key) ?? null;
    };
    const bodyOf = (from: { path: string; body?: HfBody }) => (from.body ??= this.hfBody(from.path));
    const own = (kind: 'header' | 'footer') => !!refEl(kind, 'default');
    // (linked only with no reference of any type: a first-page or even-page one of its own is read, the rest taken from before)
    const anyOwn = (kind: 'header' | 'footer') => kids(sect, `${kind}Reference`).length > 0;
    if (prev && !anyOwn('header') && !anyOwn('footer')) return { hf: linkedHf(prev, titlePg), linked: true, titlePg };
    // (each section makes paragraphs of its own of the headers and footers it names, those for even pages only where the document has them)
    const oddEven = this.evenAndOdd();
    const named = (['headerReference', 'footerReference'] as const).flatMap((n) => kids(sect, n)).filter((e) => oddEven || this.a(e, 'type') !== 'even');
    const parts = [...new Set(named.map((e) => this.relTarget(rAttr(e, 'id'))).filter((p): p is string => !!p))];
    const room = this.headersAgain.mayAll(parts, (p) => xmlCost(this.pkg.bytes(p)));
    if (prev && !room) { this.warn('headersAgain'); return { hf: linkedHf(prev, titlePg), linked: true, titlePg }; }
    let numberedFirst = false;
    const bodies: NonNullable<HeaderFooter['bodies']> = {};
    const first: HfZones = { header: ['', '', ''], footer: ['', '', ''] }, even: HfZones = { header: ['', '', ''], footer: ['', '', ''] };
    let firstUsed = false, evenUsed = false;
    /** Even page headers or footers the same as the other pages', kept only where the other of the two has even pages of its own. */
    const sameEven: (() => void)[] = [];
    /** A first page header or footer of the file's own, under Different First Page, with the other pages' text. */
    let sameText = false;
    const unnumbered: ['firstHeader' | 'firstFooter', HfBody][] = [];
    // (a plain one in another size than those before it, those taken from the section before included, keeps its paragraphs)
    const taken = (kind: 'header' | 'footer') => !!prev && !own(kind) && (prev.numbers.startsWith(kind) || [prev, prev.first, prev.even].some((z) => z?.[kind].some((x) => x)));
    const size = new OneSize(taken('header') || taken('footer') ? !!prev?.fullSize : undefined);
    const sized = <P extends { rich: boolean; full?: boolean }>(got: P): P => { if (!got.rich && !size.takes(got.full)) got.rich = true; return got; };
    // (a plain header or footer shows the page number in the one place there is for both: where the other of the two has it,
    // or it is in another place on a first or even page, this one keeps its paragraphs, with its number in them)
    const inherited = prev && (['header', 'footer'] as const).find((k) => !own(k) && prev.numbers.startsWith(k));
    for (const kind of ['header', 'footer'] as const) {
      const Kind = kind === 'header' ? 'Header' : 'Footer';
      const elsewhere = (page: { zone: number } | null) => !!page && !hf.numbers.startsWith(kind);
      let part: { page: { zone: number; prefix: string } | null; rich: boolean };
      if (prev && !own(kind)) {
        hf[kind] = prev[kind];
        if (prev.numbers.startsWith(kind)) { hf.numbers = prev.numbers; hf.prefix = prev.prefix; }
        part = { page: prev.numbers.startsWith(kind) ? { zone: ['left', 'center', 'right'].indexOf(prev.numbers.split('-')[1]), prefix: prev.prefix ?? '' } : null, rich: !!prev.bodies?.[kind] };
        if (prev.bodies?.[kind]) bodies[kind] = prev.bodies[kind];
      } else {
        const from = partOf(kind, 'default');
        const got = sized(from?.part ?? this.hfPart(null));
        part = got;
        hf[kind] = got.zones;
        const taken = hf.numbers !== 'none' || (!!inherited && inherited !== kind);
        if (got.page && taken) got.rich = true;
        else if (got.page) {
          hf.numbers = `${kind}-${['left', 'center', 'right'][got.page.zone]}` as NumberPlace;
          hf.prefix = got.page.prefix;
        }
        // a logo, a table or formatted text: kept as Word's paragraphs
        if (from && got.rich) bodies[kind] = bodyOf(from);
      }
      // a first page header and footer: Word keeps them without Different First Page too (a later section linked to this one may show them)
      const fp = partOf(kind, 'first');
      if (fp || (titlePg && (prev || own(kind)))) {
        const f = sized(fp?.part ?? this.hfPart(null));
        if (f.page && !elsewhere(f.page)) numberedFirst = true;
        // (a formatted one the same as the other pages' but for its number: known below whether they have one)
        const moved = !!f.page && (elsewhere(f.page) || f.page.zone !== part.page?.zone || f.page.prefix !== part.page.prefix);
        if (moved) f.rich = true;
        const alike = titlePg && fp && bodies[kind] && !f.page ? bodyOf(fp) : null;
        if (alike && this.onlyWithoutNumber(alike, bodies[kind]!, this.objects)) unnumbered.push([`first${Kind}`, alike]);
        else if (fp && f.rich) { bodies[`first${Kind}`] = bodyOf(fp); firstUsed = true; }
        // (the other pages' text without its number, as written here for a first page only without
        // its number: that, not a first page of its own)
        else if (f.zones.some((z) => z)) { first[kind] = f.zones; if (!titlePg || f.page || bodies[kind] || f.zones.join('\u0000') !== (hf[kind] ?? []).join('\u0000')) firstUsed = true; else sameText = true; }
        // (an empty one, or none, under Different First Page where the other pages' has text: Word
        // shows a blank first page there, not their text without its number)
        else if (titlePg && (hf[kind].some((z) => z) || !!bodies[kind])) firstUsed = true;
      }
      if (oddEven) {
        const ep = partOf(kind, 'even');
        if (ep) {
          const e = sized(ep.part);
          // the same as odd pages' (a section without Different Odd & Even Pages, in a document
          // where another section has it): nothing of its own (coordinators #224)
          const same = !e.rich && !part.rich && e.zones.join('\u0000') === (hf[kind] ?? []).join('\u0000') && e.page?.zone === part.page?.zone && e.page?.prefix === part.page?.prefix;
          // plain text, with the page number (if any) on the other side from odd pages', as here
          const mirrored = (!e.page && !part.page) || (!!e.page && !!part.page && e.page.zone === 2 - part.page.zone && e.page.prefix === part.page.prefix);
          const keep = () => { if (e.rich || !mirrored || elsewhere(e.page)) bodies[`even${Kind}`] = bodyOf(ep); else even[kind] = e.zones; };
          // (kept for later all the same: if the other of header and footer has even pages of its own, these
          // are shown on even pages too, not left blank there)
          if (same) { sameEven.push(keep); continue; }
          evenUsed = true;
          keep();
        } else if (hf[kind].some((z) => z) || bodies[kind] || part.page) {
          // (none in the file, nor in the sections before: Word's even pages are blank there, 17.10.1 evenAndOddHeaders)
          evenUsed = true;
          if (part.page) bodies[`even${Kind}`] = { runs: [{ text: '' }] };
        }
      }
    }
    // (the other pages' text is a first page only without its number only where those pages have a
    // number: with none, the file's own first page header is a first page of its own)
    if ((sameText || unnumbered.length) && titlePg && hf.numbers === 'none') firstUsed = true;
    if (firstUsed) for (const [key, b] of unnumbered) bodies[key] = b;
    if (titlePg && hf.numbers !== 'none' && !numberedFirst) hf.onFirst = false;
    // a first page with a header or footer of its own (not just an empty one, which is a page without its number)
    if (titlePg && firstUsed) { hf.firstPage = true; hf.first = first; hf.onFirst = numberedFirst; }
    else if (firstUsed) hf.first = first;
    if (evenUsed) { for (const keep of sameEven) keep(); hf.oddEven = true; hf.even = even; }
    if (size.full) hf.fullSize = true;
    if (Object.keys(bodies).length) hf.bodies = bodies;
    return { hf, linked: false, titlePg };
  }

  /** Word's Different Odd & Even Pages (settings.xml's w:evenAndOddHeaders, for the whole document). */
  private evenAndOdd(): boolean {
    if (this.oddEvenOn !== undefined) return this.oddEvenOn;
    const path = this.pkg.relOfType(this.main, DOCX_REL.settings);
    const el = path ? this.pkg.xml(path)?.getElementsByTagNameNS('*', 'evenAndOddHeaders')[0] : null;
    return (this.oddEvenOn = !!el && this.on(el));
  }
  /** What evenAndOdd found (settings.xml is read once for it, however many sections there are). */
  private oddEvenOn: boolean | undefined;

  /** A header or footer read as paragraphs, with its pictures, tables and fields (its pictures from its own part). */
  private hfBody(path: string): HfBody {
    const root = this.optionalXml(path, 'damagedHeaders')?.documentElement;
    if (!root) return { runs: [{ text: '' }] };
    // (one walk: each step of a list of elements by name is slow in some XML engines)
    const named = descendants(root).filter((e) => e.namespaceURI === this.W);
    // Word's watermark shapes are the page's look, not the header's
    for (const pict of named.filter((e) => e.localName === 'pict')) {
      const id = Array.from(pict.getElementsByTagNameNS('*', 'shape')).map((e) => e.getAttribute('id') ?? '').join(' ');
      if (/PowerPlusWaterMarkObject|WordPictureWatermark/.test(id)) pict.parentNode?.removeChild(pict);
    }
    // a framed paragraph (a page number in a frame, w:framePr) floats over the paragraph after it,
    // taking no line of its own: it takes the place of that paragraph when that one is empty
    for (const p of named.filter((e) => e.localName === 'p')) {
      const fr = kid(kid(p, 'pPr'), 'framePr');
      const next = p.nextElementSibling;
      if (!fr || isDropCap(this.a(fr, 'dropCap')) || this.a(fr, 'vAnchor') === 'page' || next?.localName !== 'p' || next.namespaceURI !== this.W) continue;
      if (next.getElementsByTagNameNS(this.W, 't').length || next.getElementsByTagNameNS(this.W, 'drawing').length || next.getElementsByTagNameNS(this.W, 'fldChar').length) continue;
      next.parentNode?.removeChild(next);
    }
    const fields = this.fields, cmt = this.cmtOpen, math = this.displayMath, part = this.part, link = this.link, marks = this.pendingMarks;
    this.fields = [];
    this.cmtOpen = new Set();
    this.part = path;
    this.link = undefined;
    this.pendingMarks = new Set();
    const got = this.boxText(root);
    this.fields = fields;
    this.cmtOpen = cmt;
    this.displayMath = math;
    this.part = part;
    this.link = link;
    this.pendingMarks = marks;
    const paras = got.paras;
    return { runs: got.runs, ...(paras.some((q) => Object.keys(q).length) ? { paras } : {}) };
  }

  /** A header or footer: its text at the left, centre and right, and where its page number is (a part is read once for all the sections that name it; each has a copy to change). */
  private hfPart(path: string | null): HfPart {
    let got = path ? this.hfParts.get(path) : undefined;
    if (!got) {
      const root = this.optionalXml(path, 'damagedHeaders')?.documentElement ?? null;
      got = root ? this.readHfPart(root) : { zones: ['', '', ''], page: null, rich: false };
      if (path) this.hfParts.set(path, got);
      // (another section's paragraphs of it cost what it holds, however few bytes that is written in)
      if (path && root) this.headersAgain.made(path, descendants(root).length + (root.textContent?.length ?? 0) / 64);
    }
    return { ...got, zones: [...got.zones], page: got.page && { ...got.page } };
  }
  private hfParts = new Map<string, HfPart>();

  private onlyWithoutNumber = withoutNumberOnce();
  private readHfPart(root: Element): HfPart {
    const zones: [string, string, string] = ['', '', ''];
    let rich = false;
    // its text is at Normal's size, not at the 10 pt it has when saved here
    const size1 = new OneSize();
    let page: { zone: number; prefix: string } | null = null;
    let after = '';
    let lines = 0;
    // blank paragraphs above the first text (they move it down the page)
    let blankAbove = 0, texted = false;
    // and, in a footer, below the last (they lift it up from the bottom of the page)
    let blankBelow = 0;
    // how the three places' text is shown: in Normal's font, at 10 pt at most (as saved here), or all at Normal's size (as Word's header style has it)
    const normal = this.paraProps(null).base;
    const zoneFont = normal.font ?? WORD_FONT, normalSize = normal.size ?? WORD_SIZE;
    for (const p of descendants(root).filter((e) => e.localName === 'p' && e.namespaceURI === this.W)) {
      const pPr = kid(p, 'pPr');
      const { p: props } = this.paraProps(pPr);
      let zone = props.align === 'center' ? 1 : props.align === 'right' ? 2 : 0;
      // tracked formatting of text (w:rPrChange, 17.13.5.31): only Word's paragraphs can hold it, so Accept and Reject still see it
      if (Array.from(p.getElementsByTagNameNS(this.W, 'r')).some((r) => kid(kid(r, 'rPr'), 'rPrChange'))) rich = true;
      // a list item keeps its marker, which only its paragraph says
      if (props.numId && props.numId !== '0') rich = true;
      // tab stops other than the centre and right ones the three places use, or text that looks other than they show it
      // (Normal's font and size, plain; or hidden, w:vanish, which the three places can't hide): kept as Word's paragraphs, where they show
      if (kids(kid(pPr, 'tabs'), 'tab').some((t) => !['center', 'right'].includes(t.getAttributeNS(this.W, 'val') ?? t.getAttribute('w:val') ?? ''))) rich = true;
      // (lines round the paragraph and shading behind it are only its paragraph's)
      if (cleanBorders(props.border) || (props.shade && props.shade !== '#ffffff')) rich = true;
      const { base } = this.paraProps(pPr);
      if (!rich) {
        for (const r of Array.from(p.getElementsByTagNameNS(this.W, 'r'))) {
          const own = mergeR(base, this.readRPr(kid(r, 'rPr')));
          // (a hidden run with no text, a tab or a page number field's mark, would still move the
          // text or put a page number in the three places: kept as Word's paragraphs, where it stays hidden)
          if (own.hidden) { rich = true; break; }
          if (!kid(r, 't')) continue;
          // (spaces look the same in another font or size, near enough: they decide nothing)
          const seen = kids(r, 't').some((x) => x.textContent?.trim());
          const full = seen ? sizeKind(own.size ?? WORD_SIZE, normalSize) : undefined;
          if ((seen && (own.font ?? WORD_FONT) !== zoneFont) || full === null || !size1.takes(full) || own.bold || own.italic || own.underline || (own.color && own.color !== '#000000') || own.highlight || (own.pos && own.pos !== 'base') || ownEffects(own)) { rich = true; break; }
        }
      }
      // where each tab goes: the three places are a center and a right stop (its style's count too); with any
      // others, such as a right one alone, a tab goes elsewhere, and the header is kept as Word's paragraphs
      const stops = (finalTabs(props) ?? []).map((t) => t.kind);
      const threePlaces = stops[0] === 'center' && stops[1] === 'right';
      let tabNo = 0;
      const tabbed = () => {
        if (!threePlaces) rich = true;
        const to = stops[tabNo++];
        zone = Math.max(zone, to === 'right' ? 2 : to === 'center' ? 1 : Math.min(2, zone + 1));
      };
      const texts: [string, string, string] = ['', '', ''];
      const fields: { instr: string; result: boolean; hidden?: boolean; silent: boolean }[] = [];
      // (how many of the open ones show no text in the three places, in their instruction still or a page number: a small file can leave
      // tens of thousands open, and going through them for each piece of text took a minute)
      let silent = 0;
      // (a hidden run's text isn't the three places' text: the header is kept as Word's paragraphs, where it stays hidden)
      let hiddenRun = false;
      const add = (s: string) => {
        if (hiddenRun || silent) return;
        if (page && page.zone === zone) after += s;
        else texts[zone] += s;
      };
      const pageHere = () => {
        if (page) return;
        const m = /(\S*)$/.exec(texts[zone]);
        page = { zone, prefix: m ? m[1] : '' };
        texts[zone] = texts[zone].slice(0, texts[zone].length - page.prefix.length);
      };
      // (nested deeper than any program does it, in a damaged or hostile file: not walked by itself, and read as Word's paragraphs, which say so)
      let depth = 0;
      const visit = (el: Element) => {
        if (depth > MAX_HF_DEPTH) { rich = true; return; }
        depth++;
        for (const c of kids(el)) {
          switch (c.localName) {
            case 'pPr': case 'rPr': break;
            case 'r': {
              const was = hiddenRun;
              hiddenRun = !!mergeR(base, this.readRPr(kid(c, 'rPr'))).hidden;
              visit(c);
              hiddenRun = was;
              break;
            }
            case 't': add(c.textContent ?? ''); break;
            case 'noBreakHyphen': add('\u2011'); break;
            case 'softHyphen': add('\u00ad'); break;
            // (a line break, or a symbol in a font of its own: the three places hold one line of plain text)
            case 'br': case 'cr': add(' '); rich = true; break;
            case 'sym': rich = true; break;
            // (a hidden tab moves nothing, and a hidden page number puts none in, as Word shows them)
            case 'tab': if (!hiddenRun) tabbed(); break;
            case 'ptab': { if (hiddenRun) break; const al = c.getAttributeNS(this.W, 'alignment') ?? c.getAttribute('w:alignment'); zone = al === 'center' ? 1 : al === 'right' ? 2 : 0; break; }
            case 'fldSimple': {
              const instr = this.a(c, 'instr') ?? '';
              if (/^\s*PAGE\b/i.test(instr)) { if (!hiddenRun) pageHere(); if (hfField(instr)) rich = true; }
              else {
                // (written the short way, as other programs do: the same as below)
                if (hfField(instr)) rich = true;
                visit(c);
              }
              break;
            }
            case 'fldChar': {
              const t = this.a(c, 'fldCharType');
              if (t === 'begin') { fields.push({ instr: '', result: false, hidden: hiddenRun, silent: true }); silent++; }
              else if (t === 'separate' && fields.length) {
                const f = fields[fields.length - 1];
                f.result = true;
                if (f.silent && !/^PAGE\b/i.test(f.instr.trim())) { f.silent = false; silent--; }
                if (/^PAGE\b/i.test(f.instr.trim()) && !f.hidden) pageHere();
                // (any other field, such as a heading's text or the date, needs the header as it is, to stay a field)
                if (hfField(f.instr)) rich = true;
              } else if (t === 'end') {
                const f = fields.pop();
                if (f?.silent) silent--;
                if (f && !f.result && /^PAGE\b/i.test(f.instr.trim()) && !f.hidden) pageHere();
                if (f && !f.result && hfField(f.instr)) rich = true;
              }
              break;
            }
            case 'instrText': { const f = fields[fields.length - 1]; if (f && !f.result) f.instr += c.textContent ?? ''; break; }
            case 'pict': {
              // Word's watermarks: a text one is read with the page's look, a picture one is lost
              const id = Array.from(c.getElementsByTagNameNS('*', 'shape')).map((e) => e.getAttribute('id') ?? '').join(' ');
              if (/PowerPlusWaterMarkObject/.test(id)) break;
              if (/WordPictureWatermark/.test(id)) this.warn('pictureWatermark');
              else rich = true;
              break;
            }
            case 'drawing': case 'object': rich = true; break;
            // a bookmark somebody named: kept on its paragraph, which the three places have not
            case 'bookmarkStart': if (!(this.a(c, 'name') ?? '_').startsWith('_')) rich = true; break;
            // a tracked insertion or deletion (ECMA-376 Part 1, 17.13.5.18 ins, 17.13.5.14 del): the three places hold plain text only, so the header is kept as Word's paragraphs, where the change shows
            case 'ins': case 'del': case 'moveFrom': case 'moveTo': rich = true; visit(c); break;
            default: visit(c);
          }
        }
        depth--;
      };
      visit(p);
      const field = p.getElementsByTagNameNS(this.W, 'fldChar').length > 0 || p.getElementsByTagNameNS(this.W, 'fldSimple').length > 0;
      // (and its indents, where it has text to move)
      if ((field || texts.some((t) => t.trim())) && [props.left, props.right, props.first].some((v) => Math.abs(v ?? 0) > 0.05)) rich = true;
      if (texts.some((t) => t.trim())) { lines++; texted = true; blankBelow = 0; }
      else if (!field) { if (texted) blankBelow++; else blankAbove++; }
      else { texted = true; blankBelow = 0; }
      texts.forEach((t, i) => { const s = t.trim(); if (s) zones[i] = zones[i] ? `${zones[i]} ${s}` : s; });
    }
    // (text on more than one line is kept as it is, not run together on one)
    if (lines > 1 || root.getElementsByTagNameNS(this.W, 'tbl').length || root.getElementsByTagNameNS(this.W, 'altChunk').length || (texted && blankAbove > 0) || (texted && blankBelow > 0 && root.localName === 'ftr')) rich = true;
    if (after.trim() && !rich) this.warn('pageText');
    return { zones, page, rich, full: size1.full };
  }

  // ---------------------------------------------------------------- the document

  /**
   * Whether a style is one of this program's own for the lines of the contents, figures, index or
   * authorities exactly as it writes them for a document with none (docx-write's ownStyleXml): left
   * out of the document's styles, so they look as they did here and a file saved again writes each once, the same.
   */
  private ownStyle(wordId: string, ours: string, normal: NamedStyle | undefined): boolean {
    const el = this.wstyles.get(`paragraph:${wordId}`)?.el;
    const own = normal === undefined ? null : ownStyleXml(ours, normal);
    return !!own && !!el && elementXml(el).replace(/ xmlns(?::\w+)?="[^"]*"/g, '') === own;
  }

  private named(wordId: string, ours: string): NamedStyle {
    const ws = this.wstyles.get(`paragraph:${wordId}`);
    const lk = ws ? this.a(kid(ws.el, 'link')) : null;
    const linked = lk && this.wstyles.has(`character:${lk}`) ? lk : undefined;
    const ch = this.chain('paragraph', wordId);
    const p = mergeP(this.docDefaults.p, ch.p);
    const r = mergeR(this.docDefaults.r, ch.r);
    const size = r.size ?? WORD_SIZE;
    const all = defaultStyles(), dflt = Object.hasOwn(all, ours) ? all[ours] : undefined;
    const next = ws?.next ? this.idMap.get(ws.next) : undefined;
    // the style it is based on (read as a style too: see where the styles are made)
    const parent = ws?.basedOn && this.wstyles.has(`paragraph:${ws.basedOn}`) ? this.idMap.get(ws.basedOn) : undefined;
    // its numbering (its own, or from the styles it is based on)
    const numId = ch.p.numId;
    const ilvl = ch.p.ilvl ?? NaN;
    // (whether it, or a style between it and the one that sets the numbering, sets indents too: they win over the list level's, withLevel)
    return {
      id: ours,
      // (one named Normal beside the default style, which is saved under that name: Word takes one style of a name)
      name: dflt?.name ?? (ours !== 'Normal' && ws?.name.toLowerCase() === 'normal' ? `${ws.name} (${ours})` : ws?.name) ?? ours,
      font: r.font ?? WORD_FONT, size, bold: !!r.bold, italic: !!r.italic, color: r.color ?? undefined,
      align: p.align ?? 'left', spaceBefore: round(p.before ?? 0), spaceAfter: round(p.after ?? 0), line: this.lineOf(p, size) ?? 1,
      indent: round(p.left ?? 0), firstLine: round(p.first ?? 0), keepNext: !!p.keepNext,
      ...(p.keepLines ? { keepLines: true } : {}), ...(p.widow === false ? { noWidow: true } : {}), ...(p.bidi ? { rtl: true } : {}),
      // its lines and shading
      ...(cleanBorders(p.border) ? { border: cleanBorders(p.border) } : {}), ...(p.shade && (p.shade !== '#ffffff' || this.styleHasShade(wordId)) ? { shade: p.shade } : {}),
      next: next && next !== ours ? next : ours === 'Normal' ? undefined : dflt?.next,
      ...(parent && parent !== 'Normal' && parent !== ours && ours !== 'Normal' ? { basedOn: parent } : {}),
      ...(numId && /^\d+$/.test(numId) && numId !== '0' && ours !== 'Normal' ? { wnum: { num: numId, ...(ilvl >= 0 && ilvl <= 8 ? { ilvl } : {}), ...(!this.indentsNumbered(wordId) ? { ind: `${round(p.left ?? 0)},${round(p.first ?? 0)}` } : {}) } } : {}),
      outline: OUTLINE[ours] ?? (p.outline && p.outline <= 9 && ours !== 'Normal' ? p.outline : undefined),
      // its theme colour and font, written back while it has the colour and font they gave
      ...(r.thc || r.thf ? { wth: JSON.stringify({ ...(r.thc ? { c: r.thc, cv: r.thcv ?? '' } : {}), ...(r.thf ? { f: r.thf, fv: r.thfv ?? '' } : {}) }) } : {}),
      // the character style linked to it, where the file has it
      ...(linked ? { link: linked } : {}),
    };
  }

  /** The document's page border: the first section's (each later section's own is kept where it differs). */
  private docBorder: PageBorder | null = null;

  /** A section's page border (Design ▸ Page Borders), or null for none. */
  private pageBorderOf(sect: Element | null): PageBorder | null {
    const pb = kid(sect, 'pgBorders');
    const side = pb && (kid(pb, 'top') ?? kid(pb, 'left') ?? kid(pb, 'bottom') ?? kid(pb, 'right'));
    const val = this.a(side);
    if (!side || !val || val === 'none' || val === 'nil') return null;
    const style: PageBorder['style'] = /^thi(ck|n)Thi/.test(val) || val === 'thick' ? 'thick' : val === 'double' || val === 'triple' ? 'double' : /dot/i.test(val) && !/dash/i.test(val) ? 'dotted' : /dash/i.test(val) ? 'dashed' : 'single';
    return {
      style,
      width: Math.min(WIDEST_LINE, Math.max(0.25, (Number(this.a(side, 'sz') ?? 4) || 0) / 8)),
      color: colourOf(this.a(side, 'color')) ?? '#000000',
      from: this.a(pb, 'offsetFrom') === 'page' ? 'page' : 'text',
      space: Math.min(31, Math.max(0, Number(this.a(side, 'space') ?? 0) || 0)),
    };
  }

  /** Design > Page Background: the page colour, the first section's page border and its header's text watermark. */
  private readPageLook(t: DocText, root: Element, sect: Element | null): void {
    const bg = colourOf(this.a(kid(root, 'background'), 'color'));
    if (bg && bg !== '#ffffff') t.pageColor = bg;
    const border = this.pageBorderOf(sect);
    if (border) t.pageBorder = border;
    const head = this.relTarget(rAttr(kids(sect, 'headerReference').find((e) => (this.a(e, 'type') ?? 'default') === 'default'), 'id'));
    const hroot = this.optionalXml(head, 'damagedHeaders')?.documentElement ?? null;
    const shape = hroot ? Array.from(hroot.getElementsByTagNameNS('*', 'shape')).find((e) => /^PowerPlusWaterMarkObject/.test(e.getAttribute('id') ?? '')) : undefined;
    const tp = shape && Array.from(shape.getElementsByTagNameNS('*', 'textpath'))[0];
    const text = tp?.getAttribute('string');
    if (shape && tp && text) {
      const style = shape.getAttribute('style') ?? '';
      const font = /font-family:\s*(?:"\s*)?([^";\s][^";]*)/.exec(tp.getAttribute('style') ?? '')?.[1]?.trim();
      const fill = (shape.getAttribute('fillcolor') ?? 'silver').trim().toLowerCase();
      const color = colourOf(fill.replace(/^#/, '')) ?? VML_COLOURS[fill.split(/\s/)[0]] ?? '#c0c0c0';
      const op = Array.from(shape.getElementsByTagNameNS('*', 'fill'))[0]?.getAttribute('opacity');
      const wm: Watermark = { text, font: font || 'Calibri', color, layout: /rotation:\s*[+-]?\d/.test(style) && !/rotation:\s*[+-]?0(?:\.0*)?(?:fd)?\s*(?:;|$)/.test(style) ? 'diagonal' : 'horizontal', faded: !!op && parseFloat(op.replace(/f$/, '')) < (op.endsWith('f') ? 65536 : 1) };
      t.watermark = wm;
    }
  }

  private assemble(hf: HeaderFooter, sect: Element | null): DocText {
    // the empty paragraphs Word needs between tables and after a table at the end (after a
    // floating table, which Word keeps apart from the next without one, the paragraph is the text's own)
    const floats = (p: OutPara) => { const o = this.objects[p.runs.find((r) => r.obj !== undefined)?.obj ?? -1]; return o?.kind === 'table' && !!o.table.float; };
    const out = this.out.filter((p, i, all) => {
      if (p.runs.length || p.table) return true;
      // (one that holds a page, column or section break, a bookmark or an index entry is the text's own)
      const q = p.ps;
      if (q.pageBreak || q.colBreak || q.section || q.marks?.length || q.xe || q.ta) return true;
      const prev = all[i - 1], next = all[i + 1];
      return !(prev?.table && !floats(prev) && (!next || next.table));
    });
    // Word's "don't add space between paragraphs of the same style"
    for (let i = 0; i + 1 < out.length; i++) {
      const a = out[i], b = out[i + 1];
      if (a.style !== b.style) continue;
      // (shown so; the spacing as Word had it, and the setting, are written back: G2-11)
      if (a.contextual) a.ps = cleanPara({ ...a.ps, spaceAfter: 0, wpx: withKept(a.ps.wpx, { ctx: '1', ctxA: String(a.ps.spaceAfter ?? 0) }) });
      if (b.contextual) b.ps = cleanPara({ ...b.ps, spaceBefore: 0, wpx: withKept(b.ps.wpx, { ctx: '1', ctxB: String(b.ps.spaceBefore ?? 0) }) });
    }
    this.listNumbers(out);
    // each list item that uses a list kept from the file: which list, its kind and number's look as
    // read, and its indents as read with the paragraph's own w:ind, to tell on saving what was changed (G2-13)
    for (const p of out) p.ps = this.keptListMark(p);
    if (!this.isChunk && Object.keys(this.chunksKept).length) this.kept = { ...this.kept, chunks: this.chunksKept };
    if (this.keptNumbering.nums.length) this.kept = { ...this.kept, numbering: this.keptNumbering };
    // the standard styles (the file's, or ours where it has none) and the others the text uses
    const styles = defaultStyles();
    // (with the styles those are based on, all the way up: a chain is of styles written here, each with all its settings)
    const read = new Set<string>();
    for (const [wordId, ours] of this.idMap) {
      if (!BUILT_IN_IDS[ours] && !this.used.has(wordId)) continue;
      for (let w: string | undefined = wordId; w && !read.has(w) && this.wstyles.has(`paragraph:${w}`); w = this.wstyles.get(`paragraph:${w}`)?.basedOn) read.add(w);
    }
    for (const [wordId, ours] of this.idMap) if (read.has(wordId)) styles[ours] = this.named(wordId, ours);
    // (not this program's own styles for the contents', figures', index's and authorities' lines, as it
    // wrote them: written again on saving; kept when a paragraph of the text has one, as Word keeps the
    // lines of contents turned into plain text)
    // (not the paragraph a contents, figures, index or authorities list stands in: it has its first line's style)
    const lists = (p: OutPara) => p.runs.some((r) => { const k = r.obj !== undefined ? this.objects[r.obj]?.kind : undefined; return k === 'toc' || k === 'tof' || k === 'index' || k === 'toa'; });
    const inText = new Set(out.filter((p) => !lists(p)).map((p) => p.style));
    // (and the paragraphs of tables' cells, text boxes, notes and comments: any paragraph list held in the objects)
    const seen = new Set<object>();
    const collect = (v: unknown, depth: number): void => {
      if (!v || typeof v !== 'object' || depth > 12 || seen.has(v)) return;
      seen.add(v);
      if (Array.isArray(v)) { for (const x of v) collect(x, depth + 1); return; }
      for (const [k, x] of Object.entries(v)) {
        if (k === 'paras' && Array.isArray(x)) for (const p of x) if (p && typeof (p as ParaStyle).style === 'string') inText.add((p as ParaStyle).style!);
        collect(x, depth + 1);
      }
    };
    collect(this.objects, 0);
    collect(hf, 0);
    for (const [wordId, ours] of this.idMap) if (styles[ours] && !BUILT_IN_IDS[ours] && !inText.has(ours) && this.ownStyle(wordId, ours, styles.Normal)) delete styles[ours];
    if (!out.length) out.push({ ps: {}, runs: [], mark: this.runStyle(mergeR(this.docDefaults.r, this.chain('paragraph', this.defaultPara).r)), style: 'Normal', contextual: false });
    const runs: TextRun[] = [];
    out.forEach((p, i) => {
      if (i > 0) runs.push({ ...out[i - 1].mark, ...(out[i - 1].markRev ? { rev: out[i - 1].markRev } : {}), text: '\n' });
      for (const q of p.runs) runs.push(q);
    });
    // (with the structures in tables' cells)
    this.restack();
    const used = usedObjects({ runs, objects: this.objects, hf, paras: out.map((p) => p.ps) });
    const objects: Record<number, DocObject> = {};
    for (const [k, v] of Object.entries(this.objects)) if (used.has(Number(k))) objects[Number(k)] = v;
    const m = this.model;
    // Zotero's document preferences (its style), kept to save back
    const zoteroPrefs = this.zoteroPrefs();
    const zoteroStyle = zoteroPrefs ? styleFromCsl(zoteroStyleOf(zoteroPrefs) ?? '') : null;
    const manager = this.manager ?? (m?.citeManager && m.citeManager in MANAGERS ? m.citeManager : undefined) ?? (zoteroPrefs ? 'zotero' : undefined);
    // comments: the replies' ranges are their comment's; comments with no text go
    const cm = this.readComments();
    let comments: Record<number, CommentThread> | undefined;
    if (cm) {
      for (let i = 0; i < runs.length; i++) {
        if (!runs[i].cmt) continue;
        const { cmt: _, ...rest } = runs[i];
        const ids = cmtIds(runs[i].cmt).filter((id) => cm.comments[id]);
        runs[i] = ids.length ? { ...rest, cmt: cmtString(ids) } : rest;
      }
      const on = new Set(runs.flatMap((r) => cmtIds(r.cmt)));
      comments = {};
      for (const [id, c] of Object.entries(cm.comments)) if (on.has(Number(id))) comments[Number(id)] = c;
      // (Word's comments on a point: kept as points, to be saved back as points)
      for (const [id, side] of this.cmtSide) if (comments[id]) comments[id] = { ...comments[id], point: side };
      if (!Object.keys(comments).length) comments = undefined;
    } else for (let i = 0; i < runs.length; i++) if (runs[i].cmt) { const { cmt: _, ...rest } = runs[i]; runs[i] = rest; }
    // compound numbers linked to SI compounds: each by the bookmark round its own field
    const linkSeq = (id: number | undefined, si: unknown): void => {
      const o = id === undefined ? undefined : objects[id];
      if (o?.kind !== 'seq' || o.name !== COMPOUND || !si || typeof si !== 'object' || Array.isArray(si)) return;
      const links = Object.fromEntries(Object.entries(si).filter(([, v]) => typeof v === 'string'));
      if (Object.keys(links).length) objects[id!] = { ...o, si: links as Record<string, string> };
    };
    if (m?.siLinks && typeof m.siLinks === 'object' && !Array.isArray(m.siLinks)) {
      // (a bookmark Word gave to two numbers, or to none, links nothing)
      const seen = new Set<number>();
      for (const [name, si] of Object.entries(m.siLinks)) {
        const id = this.markSeq.get(name.toLowerCase());
        if (id === undefined || seen.has(id)) continue;
        seen.add(id);
        linkSeq(id, si);
      }
    } else if (Array.isArray(m?.siNumbers)) {
      // a file from before: by the order of the numbers, and only when none was added or taken
      // out since (else the links would land on other compounds: they are dropped, to link again)
      const seqs = compoundSeqs({ runs, objects });
      if (seqs.length === m.siNumbers.length) seqs.forEach((id, i) => linkSeq(id, m.siNumbers![i]));
      else this.warn('siLinks');
    }
    // Word's styles that aren't styles here (a journal template's unused ones...), kept as they were
    const wordStyles = this.keptStyles(styles);
    if (wordStyles || this.latentXml) this.kept = { ...this.kept, ...(wordStyles ? { styles: wordStyles } : {}), ...(this.latentXml ? { latentStyles: this.latentXml } : {}) };
    // (looked for run by run: not the whole document, pictures and all, made into one string)
    const charStyles = this.charStylesRead((id) => hasCharStyle([runs, comments, hf, objects], id));
    // (what each style of ours keeps as its own)
    for (const all of [styles, charStyles ?? {}]) for (const s of Object.values(all)) {
      const own = m?.ownStyles && Object.hasOwn(m.ownStyles, s.id) ? m.ownStyles[s.id] : null;
      if (Array.isArray(own) && own.every((k) => typeof k === 'string')) all[s.id] = { ...s, own: own.slice(0, 100) } as never;
    }
    return {
      runs: rt.normalizeRuns(runs),
      ...(comments ? { comments } : {}),
      paras: out.map((p) => cleanPara(p.ps)),
      justify: 'left',
      styles,
      page: this.docPage,
      hf,
      objects,
      drawingStyle: this.drawingStyle,
      ...(this.docDefaults.r.lang && !/^en-US$/i.test(this.docDefaults.r.lang) ? { lang: this.docDefaults.r.lang } : {}),
      ...(this.trackOn() ? { track: true } : {}),
      ...(this.hyphenRead() ? { hyphen: this.hyphenRead()! } : {}),
      ...(this.defaultTab !== null ? { defaultTab: this.defaultTab } : {}),
      ...(this.protection() ? { protect: this.protection()! } : {}),
      ...(charStyles ? { charStyles } : {}),
      ...(this.numFormatOf(sect) !== 'decimal' ? { numFormat: this.numFormatOf(sect) } : {}),
      ...(this.lineNumbersOf(sect) ? { lineNumbers: this.lineNumbersOf(sect) } : {}),
      ...(Object.keys(this.noteFormats).length ? { notes: this.noteFormats } : {}),
      ...(Object.keys(this.tableStyles).length ? { tableStyles: this.tableStyles } : {}),
      ...(this.liveRefs.length || Array.isArray(m?.references) ? { references: this.liveRefs } : {}),
      ...(parseDesign(m?.design) ? { design: parseDesign(m?.design)! } : {}),
      ...(m?.noFigureOffer === true ? { noFigureOffer: true } : {}),
      ...(m?.siLink && typeof m.siLink.path === 'string' && m.siLink.path ? { siLink: { path: m.siLink.path, title: typeof m.siLink.title === 'string' ? m.siLink.title : '' } } : {}),
      ...(typeof m?.citeStyle === 'string' && knownStyle(m.citeStyle) ? { citeStyle: m.citeStyle } : zoteroStyle ? { citeStyle: zoteroStyle } : {}),
      ...(manager ? { citeManager: manager } : {}),
      ...(zoteroPrefs ? { zoteroPrefs } : {}),
      // (a theme made here from a Design choice is written from that choice, not kept)
      ...(this.kept ? { kept: parseDesign(m?.design) && this.kept.theme ? { ...this.kept, theme: undefined } : this.kept } : {}),
      ...(usedControls(runs, out.map((p) => p.ps), this.controls, objects, [hf, ...out.map((p) => p.ps.section?.hf)]) ?? {}),
      ...(m?.citeOptions && Object.keys(cleanOptions(m.citeOptions)).length ? { citeOptions: cleanOptions(m.citeOptions) } : {}),
    };
  }
}

const BUILT_IN_IDS: Record<string, true> = lookup({ Normal: true, Title: true, Caption: true, ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`Heading${n}`, true as const])) });

/** A VML shape's size from its style ("width:120pt;height:36.5pt"), in points. */
function vmlSize(style: string): { w: number; h: number } {
  const get = (k: string): number => {
    const m = new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*\\+?([\\d.]+)\\s*(pt|in|cm|mm|px|pc)?`, 'i').exec(style);
    if (!m) return 0;
    const v = parseFloat(m[1]);
    const unit = (m[2] ?? 'px').toLowerCase();
    return v * ({ pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, px: 0.75, pc: 12 } as Record<string, number>)[unit];
  };
  return { w: get('width'), h: get('height') };
}

/** How a picture or drawing is turned (degrees clockwise, 0 to 360) and flipped: as an object keeps it. */
type Turn = { rot?: number; flipH?: boolean; flipV?: boolean };

/** Preset shapes that look the same flipped left to right. */
const SAME_FLIPPED_H = new Set(['rect', 'roundRect', 'ellipse', 'triangle', 'diamond', 'trapezoid', 'pentagon', 'hexagon', 'octagon', 'star5', 'plus', 'can', 'heart',
  'upArrow', 'downArrow', 'leftRightArrow', 'fcProcess', 'fcAltProcess', 'fcDecision', 'fcTerminator', 'fcPredefined', 'fcPreparation', 'fcDatabase', 'fcConnector', 'fcMerge',
  'labRbf', 'labRbf3', 'labErlenmeyer', 'labVial', 'labTestTube', 'labStirPlate', 'labBath']);
/** Preset shapes that look the same flipped top to bottom. */
const SAME_FLIPPED_V = new Set(['rect', 'roundRect', 'ellipse', 'diamond', 'hexagon', 'octagon', 'plus', 'leftArrow', 'rightArrow', 'leftRightArrow', 'chevron', 'homePlate', 'fcProcess', 'fcAltProcess', 'fcDecision', 'fcTerminator', 'fcPredefined', 'fcPreparation', 'fcConnector']);
/** Preset shapes that look the same turned half way round. */
const SAME_HALF_TURNED = new Set(['rect', 'roundRect', 'ellipse', 'diamond', 'parallelogram', 'hexagon', 'octagon', 'plus', 'leftRightArrow', 'fcProcess', 'fcAltProcess', 'fcDecision', 'fcTerminator', 'fcData', 'fcPredefined', 'fcPreparation', 'fcConnector']);

/**
 * Whether a preset shape `geo` in a group with turn and flips `t` would look different turned and flipped with it, which it
 * can't be here: the turn and flips taken together (a half turn is both flips), so two that undo each other change nothing.
 */
function looksTurned(t: Turn | undefined, geo: string): boolean {
  if (!t) return false;
  const half = !!t.rot && Math.abs((((t.rot % 360) + 360) % 360) - 180) < 0.01;
  const h = !!t.flipH !== half, v = !!t.flipV !== half;
  if (h && v) return !SAME_HALF_TURNED.has(geo);
  return (h && !SAME_FLIPPED_H.has(geo)) || (v && !SAME_FLIPPED_V.has(geo));
}

/** The arrows that are each other's mirror image. */
const MIRRORED: Record<string, string> = lookup({ leftArrow: 'rightArrow', rightArrow: 'leftArrow', upArrow: 'downArrow', downArrow: 'upArrow' });

/** A preset arrow flipped, or turned half way round, as the arrow pointing the other way; any other shape as it is. */
function flippedArrow<G extends string | null | undefined>(geo: G, t: Turn): G | string {
  return geo && MIRRORED[geo] && !upright(t) && looksTurned(t, geo) ? MIRRORED[geo] : geo;
}

/** A Word group's turn that a box in it can't take (anything but whole half turns): the box stays upright. */
function upright(t: Turn | undefined): boolean {
  return !!t?.rot && Math.abs(((t.rot % 180) + 180) % 180) > 0.01 && Math.abs((((t.rot % 180) + 180) % 180) - 180) > 0.01;
}

/** A style reference's (a:fillRef, a:lnRef) index: null when it has none, or none that is a whole number. */
function styleIdx(ref: Element | null): number | null {
  const v = ref?.getAttribute('idx')?.trim();
  return v && /^\+?\d{1,9}$/.test(v) ? Number(v) : null;
}

/** Whether a:ln says something about the line's look of its own (a fill, or none). */
function hasOwnLine(ln: Element | null): boolean {
  return !!ln && ['solidFill', 'gradFill', 'pattFill', 'noFill'].some((n) => kid(ln, n));
}

/** A shape's look with the shape style's line added where it has no line of its own (its width, a:ln w, else 0.75 pt). */
function styledLook(look: FigureLook | null, spPr: Element | null, st: { line: string | null | undefined }): FigureLook | null {
  const ln = kid(spPr, 'ln');
  if (hasOwnLine(ln) || !st.line) return look;
  const w = ln?.getAttribute('w') ? fromEmuOr(ln.getAttribute('w'), 0.75) : 0.75;
  if (!(w > 0)) return look;
  return { ...look, frame: Math.round(w * 100) / 100, ...(st.line !== '#000000' ? { frameColor: st.line } : {}) };
}

/**
 * Whether Word shows the text of a shape upside down for the shape's own turn and its group's: the turns add up to a half turn, or
 * (not both) one of the two flips it vertically, which turns the text half way round too.
 */
function textUpsideDown(own: Turn, group: Turn | undefined): boolean {
  const rot = ((((own.rot ?? 0) + (group?.rot ?? 0)) % 360) + 360) % 360;
  return (Math.abs(rot - 180) < 0.01) !== (!!own.flipV !== !!group?.flipV);
}

function turnOf(deg: number, flipH: boolean, flipV: boolean): Turn {
  const rot = round(((deg % 360) + 360) % 360);
  return { ...(rot && rot !== 360 ? { rot } : {}), ...(flipH ? { flipH: true } : {}), ...(flipV ? { flipV: true } : {}) };
}

/** A DrawingML a:xfrm's turn (rot, in 60000ths of a degree) and flips (ECMA-376 Part 1, 20.1.7.6). */
export function xfrmTurn(xf: Element | null | undefined): Turn {
  return turnOf(Number(xf?.getAttribute('rot') ?? 0) / 60000 || 0, yes(xf?.getAttribute('flipH') ?? null), yes(xf?.getAttribute('flipV') ?? null));
}

/**
 * A VML shape's turn and flips, from its style (ECMA-376 Part 4, 19.1.2.19 style: rotation in
 * degrees, or in 65536ths of one with "fd"; flip "x", "y" or both).
 */
export function vmlTurn(style: string): Turn {
  const rm = /(?:^|;)\s*rotation\s*:\s*([+-]?[\d.]+)\s*(fd)?/i.exec(style);
  const deg = rm ? parseFloat(rm[1]) / (rm[2] ? 65536 : 1) : 0;
  const fm = /(?:^|;)\s*flip\s*:\s*([^;]*)/i.exec(style);
  const flips = (fm?.[1] ?? '').toLowerCase().split(/\s+/);
  return turnOf(Number.isFinite(deg) ? deg : 0, flips.includes('x'), flips.includes('y'));
}

/**
 * A picture's turn inside a group that is itself turned and flipped (`outer`): flipped first, then
 * turned, as DrawingML draws a shape (ECMA-376 Part 1, 20.1.7.6). A flip across one axis turns the
 * picture's own turn the other way; flips across both axes are a half turn.
 */
export function turnInGroup(inner: Turn, outer: Turn): Turn {
  let deg = outer.rot ?? 0, h = !!outer.flipH, v = !!outer.flipV;
  if (h && v) { deg += 180; h = v = false; }
  const own = inner.rot ?? 0;
  return turnOf(deg + (h !== v ? -own : own), !!inner.flipH !== h, !!inner.flipV !== v);
}

/** Alt text as it is compared: its spaces one space each, without the characters no XML file can hold. */
/** A ChemDraw object in a Word file, with its CDX's print and its alt text. */
type OurOle = { ole: Element; print: string; alt: string };
type OurDrawing = NonNullable<DocxModel['drawings'][number]>;
const plainAlt = (t: string): string => t.replace(/\s+/g, ' ').replace(/\p{Cc}/gu, '').trim();
/** An alt text to compare, none for one made so. */
const writtenAlt = (t: string): string => (isMadeAlt(t) ? '' : plainAlt(t));
/**
 * The alt text one of our drawings has now, given what Word has for it (`descr`) and what was written (`written`, not in older
 * files). Its structures' own stays while Word has what was written; one changed or taken off in Word takes its place, so
 * theirs is taken off `contents`. The description by SMILES written for a structure with none is none.
 */
function altOf(contents: Contents, written: string | undefined, descr: string): { alt?: string } {
  const own = contentsAlt(contents), now = descr && !isMadeAlt(descr) ? { alt: descr } : {};
  if (!own) return now;
  // (a lone shape's, which older files didn't write: what they have for the drawing is its own)
  const lone = contents.atoms.length ? undefined : contents.shapes[0];
  if (written === undefined || plainAlt(written) === plainAlt(descr)) return plainAlt(descr) === plainAlt(own) || (written === undefined && !lone) ? {} : now;
  for (const a of contents.atoms) delete a.alt;
  if (lone) delete lone.alt;
  return now;
}

/** A picture's line and shadow (Word's Picture Format) as a frame and one of our two shadows. */
export function readLook(spPr: Element | null, colour?: (ln: Element) => string | null): FigureLook | null {
  if (!spPr) return null;
  const look: FigureLook = {};
  const ln = kid(spPr, 'ln');
  if (ln && !kid(ln, 'noFill')) {
    const w = fromEmu(ln.getAttribute('w') ?? '9525');
    const clr = (colour?.(ln) ?? kid(ln, 'solidFill', 'srgbClr')?.getAttribute('val'))?.replace('#', '');
    // (a line that is wholly see-through is none)
    if (kid(ln, 'solidFill') && w > 0 && opacityOf(kid(ln, 'solidFill')!.firstElementChild) > 0) {
      look.frame = Math.round(w * 100) / 100;
      if (clr && /^[0-9a-f]{6}$/i.test(clr) && clr.toLowerCase() !== '000000') look.frameColor = `#${clr.toLowerCase()}`;
    }
  }
  const sh = kid(effectsIn(spPr), 'outerShdw');
  if (sh) look.shadow = fromEmu(sh.getAttribute('blurRad') ?? '0') >= 1.5 ? 'soft' : 'hard';
  return look.frame || look.shadow ? look : null;
}

/** The paragraph or table after a paragraph, out of the content controls it ends (bookmarks and other marks passed over). */
function nextBlock(p: Element): Element | null {
  for (let e: Element | null = p; e; e = /^(?:sdtContent|sdt|customXml)$/.test(e.parentElement?.localName ?? '') ? e.parentElement : null) {
    for (let n = e.nextElementSibling; n; n = n.nextElementSibling) {
      let c: Element | null = n;
      while (c && /^(?:sdt|customXml)$/.test(c.localName)) c = c.localName === 'sdt' ? kid(c, 'sdtContent')?.firstElementChild ?? null : c.firstElementChild;
      if (c?.localName === 'p' || c?.localName === 'tbl') return c;
    }
  }
  return null;
}

/** The words in each named shape of a Word group (its paragraphs joined by line breaks), by name. */
function groupTexts(group: Element): Map<string, string> {
  const out = new Map<string, string>();
  for (const sp of Array.from(group.getElementsByTagNameNS('*', 'wsp'))) {
    const name = kid(sp, 'cNvPr')?.getAttribute('name');
    const content = kid(sp, 'txbx', 'txbxContent');
    if (!name || !content) continue;
    // (a line break typed in a shape, Shift+Enter, is a line of its own as a paragraph is)
    const paras = kids(content, 'p').map((p) => runsText(p, true));
    out.set(name, paras.join('\n'));
  }
  return out;
}

/**
 * Bookmarks kept on paragraphs: those named by people, and Word's hidden ones (_Toc…, _Ref…)
 * only where a link here goes to them, so a document's every heading doesn't carry Word's own.
 */
/** One of this program's own bookmarks (OWN_MARK) of a kind among `marks`: a continuation's indent, '' for a heading row's; null when there is none. */
function ownMark(a: (el: Element | null | undefined, name?: string) => string | null, marks: Element[], kind: 'Cont' | 'Head'): string | null {
  for (const b of marks) {
    const m = OWN_MARK.exec(a(b, 'name') ?? '');
    if (m && kind === 'Cont' && m[1]) return m[2];
    if (m && kind === 'Head' && m[3]) return '';
  }
  return null;
}

function keepUsedMarks(t: DocText): void {
  const bodies = [t.hf, ...t.paras.map((p) => p?.section?.hf)].flatMap((hf) => Object.values(hf?.bodies ?? {})).filter((b) => !!b);
  if (!t.paras.some((p) => p?.marks) && !bodies.some((b) => b.paras?.some((p) => p?.marks))) return;
  const used = new Set<string>();
  const note = (runs: TextRun[]) => { for (const r of runs) if (r.link?.startsWith('#')) used.add(r.link.slice(1).toLowerCase()); };
  note(t.runs);
  for (const o of Object.values(t.objects)) {
    if (o.kind === 'field' && o.target) used.add(o.target.toLowerCase());
    if (o.kind === 'note' || o.kind === 'textbox') note(o.runs);
    if (o.kind === 'table') for (const row of o.table.rows) for (const c of row) note(c.runs);
  }
  for (const b of bodies) note(b.runs);
  const usedOnly = (p: ParaStyle): ParaStyle => {
    if (!p?.marks) return p;
    // (a cover page's own mark stays: it says the page is one, which Remove Current Cover Page and a new cover need)
    const marks = p.marks.filter((m) => !m.startsWith('_') || m === COVER_MARK || m === COVER_FIRST_OFF_MARK || m === COVER_END_MARK || used.has(m.toLowerCase()));
    const { marks: _m, ...rest } = p;
    return marks.length ? { ...rest, marks } : rest;
  };
  t.paras = t.paras.map(usedOnly);
  for (const b of bodies) if (b.paras) b.paras = b.paras.map(usedOnly);
}

/**
 * A field in a header or footer other than its page number (a heading's text, the date, the
 * number of pages, a field none of ours stands for): the header is then read as Word's
 * paragraphs, so the field stays a field (with its last result) rather than becoming text.
 */
function hfField(instr: string): boolean {
  const s = instr.trim();
  // (a page number with a switch of its own, PAGE \* roman, too: a plain header's has the document's format)
  return !!s && (!/^PAGE\b/i.test(s) || !!parseFieldInstr(instr)?.instr);
}

/** A run's kept properties with the color it has beside Word's text fill (w14:textFill), so the writer can tell a color given to it since from the one it was read with. */
function withFillColor(r: RProps): string | undefined {
  if (!r.wfx?.includes('<w14:textFill')) return r.wrx;
  return JSON.stringify({ ...(r.wrx ? JSON.parse(r.wrx) as Record<string, string> : {}), fillBy: r.color ?? '' });
}

/** Whether a run's text has effects a header's three places can't show: capitals, a line through it, spacing, a raised position, an outline, a glow, a border, a scale. */
function ownEffects(r: RProps): boolean {
  if (r.allCaps || r.smallCaps || r.strike || r.dstrike || r.spacing || r.raise || r.outline || r.shadow || r.noFill || r.transparency || r.wfx) return true;
  // (kept as written: a, d and e hold its outline and relief, its scale, and its border and animation: KEPT_RPR)
  const raw = r.wrx ? JSON.parse(r.wrx) as Record<string, string> : {};
  return !!(raw.a || raw.d || raw.e);
}

/** A Word colour ("FF0000", "auto") as ours (null for automatic or none). */
function colourOf(v: string | null | undefined): string | null {
  return v && /^[0-9a-f]{6}$/i.test(v) ? `#${v.toLowerCase()}` : null;
}

/**
 * The multilevel scheme a numbered list's levels are (its id), '' for the usual 1. a. i., or
 * null when none here writes its numbers the way the file does. Levels the file leaves out
 * don't count; the level the paragraph is at must match.
 */
function schemeFor(levels: Level[], ilvl: number): string | null {
  const same = (l: Level | undefined, i: number, s: (typeof LIST_SCHEMES)[number]) => !!l && l.fmt === s.levels[i].fmt && l.text === s.levels[i].text;
  const fits = LIST_SCHEMES.filter((s) => same(levels[ilvl], ilvl, s));
  const whole = fits.find((s) => levels.every((l, i) => !l || l.fmt === 'bullet' || l.fmt === 'none' || i > 8 || same(l, i, s)));
  if (whole) return whole.id;
  // the list's own numbering (A. at the top, say): kept as Word has it, where each numbered level's format is one shown here
  const formats = new Set<string>(LIST_SCHEMES[0].levels.map((l) => l.fmt).concat(['upperLetter', 'upperRoman']));
  const lib = LIST_SCHEMES[0].levels;
  if (levels[ilvl] && formats.has(levels[ilvl].fmt)) {
    const own = ownSchemeId(lib.map((_d, i) => { const l = levels[i]; return l && formats.has(l.fmt) ? { fmt: l.fmt as NumFormat, text: l.text } : undefined; }));
    if (own) return own;
  }
  return fits[0]?.id ?? null;
}

/**
 * The content controls the text still has (those round runs or paragraphs), for DocText.controls:
 * in the text, and in its tables' cells, text boxes, notes and headers and footers (#758).
 */
function usedControls(runs: TextRun[], paras: ParaStyle[], all: Record<string, ContentControl>, objects: Record<number, DocObject> = {}, hfs: (HeaderFooter | undefined)[] = []): { controls: Record<string, ContentControl> } | null {
  const used = usedControlIds(runs, paras, objects, hfs);
  if (!used.size) return null;
  const controls: Record<string, ContentControl> = {};
  for (const id of used) if (all[id]) controls[id] = all[id];
  return { controls };
}

/**
 * The names and groups kept for floating figures (DocxModel.floats), each of its own type and a name no longer than
 * MAX_KEPT_NAME: every figure with that id is given them, and in a damaged file that can be a great many.
 */
function soundFloats(floats: unknown): DocxModel['floats'] {
  if (!floats || typeof floats !== 'object') return undefined;
  const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
  return Object.fromEntries(Object.entries(floats as Record<string, { group?: unknown; name?: unknown; was?: unknown; past?: unknown } | null>).map(([id, f]) => {
    const name = text(f?.name), was = text(f?.was);
    return [id, { ...(Number.isSafeInteger(f?.group) ? { group: f!.group as number } : {}), ...(name !== undefined ? { name: keptName(name) } : {}), ...(was !== undefined && was.length <= MAX_KEPT_NAME ? { was } : {}), ...(f?.past === true ? { past: true as const } : {}) }];
  }));
}

/**
 * One of our drawings named in the Selection Pane, whose wp:docPr id no longer names it in our
 * part (Word gave it a new id: copied, or numbered afresh): its picture's own name inside
 * (pic:cNvPr, which Word keeps as written while wp:docPr carries the name shown) says which of
 * ours it is. Null when wp:docPr's name says so itself, or the picture isn't named as ours.
 */
function ownName(pr: Element | null, box: Element): string | null {
  const ours = new RegExp(`^${DRAWING_NAME} \\d+$`);
  if (ours.test(pr?.getAttribute('name') ?? '')) return null;
  const inner = kid(box, 'graphic', 'graphicData', 'pic', 'nvPicPr', 'cNvPr')?.getAttribute('name') ?? '';
  return ours.test(inner) ? inner : null;
}

/** A group's space (a:xfrm): where it is and how big in its parent's units, and its children's units. */
function groupSpace(xf: Element | null): { off: { x: number; y: number }; ext: { w: number; h: number }; chOff: { x: number; y: number }; chExt: { w: number; h: number } } {
  const n = (el: Element | null, k: string) => emuOf(el?.getAttribute(k)) || 0;
  const off = kid(xf, 'off'), ext = kid(xf, 'ext'), chOff = kid(xf, 'chOff'), chExt = kid(xf, 'chExt');
  const e0 = { w: n(ext, 'cx'), h: n(ext, 'cy') };
  const ch = chExt ? { w: n(chExt, 'cx'), h: n(chExt, 'cy') } : e0;
  // (a group's size missing on one side, or one that can't be read, where its children have one: they keep their own size on that
  // side, as a group with no a:ext at all does. One given as 0 is a size: Word scales what is in the group to it, so a group of
  // cy="0" shows its shapes 0 pt high, seen in Word 16 with a file built for it)
  const none = (k: string) => emuOf(ext?.getAttribute(k) ?? 'none') === 0;
  const e = { w: e0.w > 0 || none('cx') ? e0.w : Math.max(0, ch.w), h: e0.h > 0 || none('cy') ? e0.h : Math.max(0, ch.h) };
  // (a place missing, on a side, is taken from the other one, as pptx-read's groups have it: a group with no children's place
  // has its children where it is, one with no place of its own sits where its children's place says; with neither, at 0)
  const at = (el: Element | null, k: string) => { const v = el?.getAttribute(k); if (v == null) return null; const e = emuOf(v); return Number.isFinite(e) ? e : null; };
  const ox = at(off, 'x') ?? at(chOff, 'x') ?? 0, oy = at(off, 'y') ?? at(chOff, 'y') ?? 0;
  const cx = at(chOff, 'x') ?? at(off, 'x') ?? 0, cy = at(chOff, 'y') ?? at(off, 'y') ?? 0;
  return { off: { x: ox, y: oy }, ext: e, chOff: { x: cx, y: cy }, chExt: chExt ? ch : e };
}

/** The turn and flips of a group inside a Word group, about its middle (in the outer group's units). */
interface GroupTurn { x: number; y: number; turn: Turn }

/** A picture's or shape's place in a Word group, before any turn, and the turns of the groups inside that group it is in, the innermost first. */
interface GroupMember { x: number; y: number; w: number; h: number; order: number; turns: GroupTurn[] }

/**
 * The pictures in a Word group (wpg:wgp), with groups inside it, each placed in the outer group's
 * own units (EMU, from its top left), and its shapes and text boxes (wps:wsp) placed the same way.
 * A group inside it that is turned or flipped on its own is scaled first and then turned about its
 * middle, as a shape is (ECMA-376 Part 1, 20.1.7.6 xfrm): `turns` has those, for the caller to apply
 * in points. `skipped`: anything else was in it (a chart, ink, a graphic frame).
 */
export function groupPictures(group: Element): { found: (GroupMember & { pic: Element })[]; shapes: (GroupMember & { sp: Element })[]; skipped: boolean } {
  const found: (GroupMember & { pic: Element })[] = [];
  const shapes: (GroupMember & { sp: Element })[] = [];
  let skipped = false;
  // each picture's and shape's place in the group's drawing order (the order of its children: a later one is in front of an earlier one)
  let order = 0;
  // a point in a group's children's units to the outer group's (an affine map per axis: v·k + d)
  type Map1 = { kx: number; dx: number; ky: number; dy: number };
  const walk = (g: Element, sp: ReturnType<typeof groupSpace>, outer: Map1, depth: number, turns: GroupTurn[]) => {
    const kx = sp.chExt.w ? sp.ext.w / sp.chExt.w : 1, ky = sp.chExt.h ? sp.ext.h / sp.chExt.h : 1;
    // children's units to this group's parent's, then on out
    const m: Map1 = {
      kx: kx * outer.kx, dx: (sp.off.x - sp.chOff.x * kx) * outer.kx + outer.dx,
      ky: ky * outer.ky, dy: (sp.off.y - sp.chOff.y * ky) * outer.ky + outer.dy,
    };
    for (const c of kids(g)) {
      const n = c.localName;
      if (n === 'cNvPr' || n === 'cNvGrpSpPr' || n === 'grpSpPr' || n === 'nvGrpSpPr' || n === 'extLst') continue;
      if (n === 'pic' || n === 'wsp') {
        const xf = kid(c, 'spPr', 'xfrm');
        const off = kid(xf, 'off'), ext = kid(xf, 'ext');
        const x = emuOf(off?.getAttribute('x')) || 0, y = emuOf(off?.getAttribute('y')) || 0;
        const w = emuOf(ext?.getAttribute('cx')) || 0, h = emuOf(ext?.getAttribute('cy')) || 0;
        const at = { x: x * m.kx + m.dx, y: y * m.ky + m.dy, w: w * m.kx, h: h * m.ky, turns };
        if (n === 'pic') found.push({ pic: c, ...at, order: order++ });
        else shapes.push({ sp: c, ...at, order: order++ });
      } else if (n === 'grpSp' && depth < 20) {
        const xf = kid(c, 'grpSpPr', 'xfrm'), inner = groupSpace(xf), turn = xfrmTurn(xf);
        const own = turn.rot || turn.flipH || turn.flipV
          ? [{ x: (inner.off.x + inner.ext.w / 2) * m.kx + m.dx, y: (inner.off.y + inner.ext.h / 2) * m.ky + m.dy, turn }] : [];
        walk(c, inner, m, depth + 1, own.length ? [...own, ...turns] : turns);
      }
      else skipped = true;
    }
  };
  // (the outer group itself sits at 0,0 of the figure: its own off is where Word puts the figure)
  const root = groupSpace(kid(group, 'grpSpPr', 'xfrm'));
  walk(group, { ...root, off: { x: 0, y: 0 } }, { kx: 1, dx: 0, ky: 1, dy: 0 }, 0, []);
  return { found, shapes, skipped };
}

/** Whether a choice of contents is a Word group of nothing but pictures, shapes and text boxes (read from the group itself). */
function pictureGroup(choice: Element): boolean {
  const groups = Array.from(choice.getElementsByTagNameNS('*', 'wgp'));
  return groups.length > 0 && groups.every((g) => { const got = groupPictures(g); return got.found.length + got.shapes.length > 0 && !got.skipped; });
}

/** The room Word's effects take round a figure (wp:effectExtent) beyond what its look here takes, in points; null when none. */
function effectBeyond(anchor: Element, look: FigureLook | undefined): Float['effect'] | null {
  const e = kid(anchor, 'effectExtent');
  if (!e) return null;
  const own = lookExtent(look);
  const side = (k: string, i: number) => round(Math.max(0, fromEmuOr(e.getAttribute(k) ?? '0') - own[i]));
  const fx = { l: side('l', 0), t: side('t', 1), r: side('r', 2), b: side('b', 3) };
  return fx.l > 0.05 || fx.t > 0.05 || fx.r > 0.05 || fx.b > 0.05 ? fx : null;
}

/**
 * The way most of a column's cells with text are lined up; on the left, as a new column is, when
 * that ties. `unset`: how a cell with no alignment of its own is lined up, when it counts.
 */
function columnAlign(rows: TableCell[][], ci: number, unset?: Justify): Justify {
  const count = new Map<Justify, number>();
  for (const row of rows) { const a = row[ci]?.align ?? unset; if (a && row[ci].runs.length) count.set(a, (count.get(a) ?? 0) + 1); }
  const most = Math.max(0, maxOf(count.values()));
  if (!most || (count.get('left') ?? 0) === most) return 'left';
  return [...count.entries()].find(([, n]) => n === most)![0];
}

/**
 * Whether a paragraph holds nothing but one text wrapping break that clears the floating figures
 * (w:br w:type="textWrapping" w:clear="all", "left" or "right"): how a following paragraph is
 * made to start below them (ParaStyle.clear).
 */
/** The attributes of a frame as docx-write.ts framePrXml writes it. */
const FRAME_ATTRS = new Set(['w', 'hSpace', 'wrap', 'vAnchor', 'hAnchor', 'xAlign']);

/** A paragraph in the document's body (or a content control there), not in a table, text box, note or header. */
function inBody(p: Element): boolean {
  const home = p.parentElement?.localName;
  return home === 'body' || (home === 'sdtContent' && p.parentElement?.parentElement?.parentElement?.localName === 'body');
}

export function isClearPara(p: Element): boolean {
  // (only the paragraph written for it, in the body, before a paragraph: any other is the file's own and stays)
  const next = p.nextElementSibling;
  if (!inBody(p) || next?.localName !== 'p') return false;
  const br = tinyBreak(p);
  return !!br && attrOf(br, 'type') === 'textWrapping' && attrOf(br, 'clear') === 'all';
}

/** The page or column break of the table or list after it, where `p` is the paragraph this program writes for one (docx-write.ts breakPara), in the body. */
function breakParaOf(p: Element): 'pageBreak' | 'colBreak' | null {
  const br = inBody(p) ? tinyBreak(p) : null;
  if (!br || !kid(kid(p, 'pPr'), 'spacing') || !nextBlock(p)) return null;
  const type = attrOf(br, 'type');
  return type === 'page' ? 'pageBreak' : type === 'column' ? 'colBreak' : null;
}

const attrOf = (e: Element, n: string): string | null => Array.from(e.attributes).find((x) => x.localName === n)?.value ?? null;

/** The break of a paragraph that holds nothing else, exactly 1 point high where its spacing is set, or null for any other paragraph. */
function tinyBreak(p: Element): Element | null {
  // (by its first children: listing all those of a paragraph of 100,000 pieces took minutes)
  const pPr = p.firstElementChild, r = pPr?.nextElementSibling;
  if (pPr?.localName !== 'pPr' || r?.localName !== 'r' || r.nextElementSibling) return null;
  for (const c of Array.from(pPr.children)) {
    if (!['keepNext', 'spacing', 'ind', 'jc', 'rPr'].includes(c.localName)) return null;
    if (c.localName === 'spacing' && (attrOf(c, 'line') !== '20' || attrOf(c, 'lineRule') !== 'exact')) return null;
  }
  const rk = Array.from(r.children).filter((k) => k.localName !== 'rPr');
  return rk.length === 1 && rk[0].localName === 'br' ? rk[0] : null;
}

/** Is a framePr's w:dropCap a drop cap (ST_DropCap: none, drop, margin)? */
const isDropCap = (v: string | null | undefined): boolean => v === 'drop' || v === 'margin';

/**
 * A text frame (w:framePr) read as a frame of paragraphs (ParaStyle.frame): one of a set width at
 * the left, center or right of the margins, its top at its paragraph, with the text round it or
 * above and below it. Others (drop caps, frames placed on the page or at a set place, of a set
 * height) are kept as Word had them (undefined).
 */
export function frameOf(fr: Element | null | undefined, a: (name: string) => string | null): ParaStyle['frame'] {
  if (!fr) return undefined;
  // (only the properties written for one: any other is the file's own frame)
  // (and w:dropCap="none", which is no drop cap: ST_DropCap, 17.18.20)
  if (!Array.from(fr.attributes).every((x) => x.name.startsWith('xmlns') || FRAME_ATTRS.has(x.localName) || (x.localName === 'dropCap' && x.value === 'none'))) return undefined;
  const w = parseFloat(a('w') ?? ''), wrap = a('wrap'), align = a('xAlign'), y = a('y');
  if (!(w > 0) || isDropCap(a('dropCap')) || a('h') || a('yAlign') || (y && parseFloat(y) !== 0) || a('x')) return undefined;
  if (a('vAnchor') !== 'text' || a('hAnchor') !== 'margin') return undefined;
  if (wrap !== 'around' && wrap !== 'notBeside') return undefined;
  if (align !== 'left' && align !== 'center' && align !== 'right') return undefined;
  const gap = parseFloat(a('hSpace') ?? '0');
  return { w: atMost(w / 20), align, wrap: wrap === 'around' ? 'square' : 'topBottom', gap: Number.isFinite(gap) ? atMost(gap / 20) : 0 };
}

/** A shape's gradient fill as written (kept to write back) and its first colour (shown here), where it is one a shape here can keep. */
function gradOf(el: Element | null): { xml: string; fill?: string } | null {
  if (!el) return null;
  const xml = elementXml(el).replace(/ xmlns:a="[^"]*"/g, '');
  if (!gradientOk(xml)) return null;
  const fill = gradFirst(xml);
  return { xml, ...(fill ? { fill } : {}) };
}

/** The names this program gives drawings in Word (wp:docPr name): its structures', charts', pictures', shapes', text boxes' and groups'. */
const GIVEN_KINDS = [DRAWING_NAME, CHART_NAME, 'Picture', 'Shape', 'Text Box', 'TextBox', 'Group'];
/** A name Word or Chemweave gives a drawing by itself: one of GIVEN_KINDS, a space and a number. */
const givenName = (s: string) => { const sp = s.lastIndexOf(' '); return sp > 0 && /^\d+$/.test(s.slice(sp + 1)) && GIVEN_KINDS.includes(s.slice(0, sp)); };

/** Indents as a paragraph's own in Word (w:ind). */
function indXml(p: PProps): string {
  const tw = (v: number | undefined) => Math.round((v ?? 0) * 20), first = tw(p.first);
  return `<w:ind w:left="${tw(p.left)}"${p.right ? ` w:right="${tw(p.right)}"` : ''} ${first < 0 ? `w:hanging="${-first}"` : `w:firstLine="${first}"`}/>`;
}

/**
 * A run's piece of text as a character: its text, a tab, a line break, and the hyphens Word writes
 * as elements of their own (w:noBreakHyphen, w:softHyphen), as this program writes them.
 */
function runChar(e: Element): string {
  switch (e.localName) {
    case 't': return e.textContent ?? '';
    case 'tab': return '\t';
    case 'br': return '\n';
    case 'noBreakHyphen': return '\u2011';
    case 'softHyphen': return '\u00ad';
    default: return '';
  }
}

/** Is a character style (a run's cstyle) used anywhere in this (runs, comments, headers, objects' text)? */
function hasCharStyle(v: unknown, id: string, seen = new WeakSet<object>()): boolean {
  if (!v || typeof v !== 'object' || seen.has(v)) return false;
  seen.add(v);
  if (Array.isArray(v)) return v.some((x) => hasCharStyle(x, id, seen));
  if ((v as { cstyle?: unknown }).cstyle === id) return true;
  for (const x of Object.values(v)) if (hasCharStyle(x, id, seen)) return true;
  return false;
}

/** The text of the runs in an element (w:t, and the hyphens Word writes as elements of their own); with `breaks` its tabs and line breaks too (a citation's shown text has none). */
function runsText(el: Element | null, breaks = false): string {
  if (!el) return '';
  return Array.from(el.getElementsByTagNameNS('*', '*')).filter((e) => breaks || (e.localName !== 'tab' && e.localName !== 'br')).map(runChar).join('');
}

/** OMML's structures (ECMA-376 Part 1, 22.1.2), as the writer marks them. */
const STRUCTURES = new Set(MATH_STRUCTURES);

/** A letter or digit of writing that puts spaces between its words. */
const WORD_END = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Devanagari}\p{N}]/u;

/** The elements inside one, in document order (a walk: jsdom's lists of every element are slow to read whole). */
function elementsIn(root: Element): Element[] {
  const out: Element[] = [];
  // (without calling itself: an equation may nest thousands deep)
  for (let e: Element | null = root.firstElementChild; e;) {
    out.push(e);
    if (e.firstElementChild) { e = e.firstElementChild; continue; }
    while (e && e !== root && !e.nextElementSibling) e = e.parentElement;
    e = e && e !== root ? e.nextElementSibling : null;
  }
  return out;
}

/**
 * The structure (a fraction, a root) a tracked change in its properties' m:ctrlPr marks, or null
 * (the change may sit inside the other kind there: inserted, then deleted).
 */
function mathStructureOf(mark: Element): Element | null {
  let ctrl = mark.parentNode as Element | null;
  if (ctrl && (ctrl.localName === 'ins' || ctrl.localName === 'del')) ctrl = ctrl.parentNode as Element | null;
  const pr = ctrl?.localName === 'ctrlPr' ? ctrl.parentNode as Element | null : null;
  const s = pr?.parentNode as Element | null;
  return pr && s && STRUCTURES.has(s.localName) && pr.localName === `${s.localName}Pr` ? s : null;
}

/**
 * A paragraph's runs (or several, joined by line breaks) with the subscript or superscript of a
 * formula-style run taken off where formula style puts that text there anyway (Word's runs that a
 * Chemical Formula run was written as, CH₃ as "CH" and a subscript "3"), and kept where it doesn't
 * (an isotope's mass or a charge's number raised by hand): formula style reads across the runs
 * around it (richtext.ts formulaReader).
 */
export function ownFormulaPos(runs: TextRun[]): TextRun[] {
  if (!runs.some((r) => r.formula && (r.sub || r.sup))) return runs;
  const partsOf = rt.formulaReader(runs);
  return runs.map((r, k) => {
    if (!r.formula || !(r.sub || r.sup)) return r;
    const want = r.sub ? 'sub' : 'sup';
    if (!partsOf(k).every((p) => p.pos === want || !p.text.trim())) return r;
    const { sub: _s, sup: _p, ...rest } = r;
    return rest;
  });
}
